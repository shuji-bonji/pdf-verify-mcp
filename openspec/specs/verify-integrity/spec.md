---
spec_id: VERIFY
kind: tool
introduced_by: revision-diff-reads-past-contents
---
# verify-integrity Specification

## Purpose
`verify_integrity` ツールが、署名の後の増分更新と改ざんを報告するときの規則を定めます。この初版には、リビジョン差分で変わったオブジェクトの種類（`type`・`role`・`changeClass`）を、辞書のキーの順序や文字列の長さにかかわらず読む振る舞いと、`/Type` の無い署名の辞書を ISO 32000-2 Table 255 の必須の項目で見分ける振る舞いだけを書きます。DocMDP の評価・`revisionChain`・`revisionCountAgreement` は既存のテスト（`tests/unit/verify-integrity.test.ts`）が固定していて、ここでは起こしていません。

## Requirements

### Requirement: SPEC-VERIFY-VERIFY-INTEGRITY-001 リビジョン差分は、キーの順序と文字列の長さにかかわらず辞書の /Type を読む

リビジョン差分で変わったオブジェクトの `/Type`・`/Subtype` とキーを読むとき、16 進文字列とリテラル文字列は閉じる記号まで読み飛ばし、辞書が閉じるまで読む（SHALL）。`/Contents` のような長い文字列が `/Type` より前にあっても、`/Type` を読めなかったことにしない（SHALL）。辞書のキーの順序は ISO 32000-2 §7.3.7 で決まっていないので、どの順序の文書にも同じ答えを返す。閉じない辞書に備えて 1 オブジェクトあたりの走査に上限（1 MiB）を置き、上限までに読めたキーで見分ける（SHALL）。

#### Scenario: Contents の後ろに Type がある署名の辞書

- **WHEN** 増分更新が、`/Contents` の 16 進文字列（10,000 文字）を `/Type /Sig` より前に置いた署名の辞書を足す
- **THEN** その変更の `type` は `Sig`、`role` は `signature dictionary`、`changeClass` は `signature`

#### Scenario: Contents の後ろに Type がある文書タイムスタンプの辞書

- **WHEN** 増分更新が、`/Contents` の 16 進文字列（10,000 文字）を `/Type /DocTimeStamp` より前に置いた辞書を足す
- **THEN** その変更の `type` は `DocTimeStamp`、`role` は `document timestamp`、`changeClass` は `signature`

#### Scenario: P=2 の文書に足した署名は許された変更になる

- **WHEN** DocMDP の P=2 で証明された文書に、`/Contents` を `/Type` より前に置いた署名の辞書を増分更新で足す
- **THEN** `certification.violationAssessment` は `permitted`（`indeterminate` ではない）

### Requirement: SPEC-VERIFY-VERIFY-INTEGRITY-002 /Type の無い署名の辞書を、Table 255 の必須の項目で見分ける

`/Type` を持たない辞書が `/Filter`・`/ByteRange`・`/Contents` の 3 つを持つときは、署名の辞書として `role` を `signature dictionary`、`changeClass` を `signature` にする（SHALL）。根拠は ISO 32000-2 §12.8.1 Table 255（署名の辞書の `Type` は Optional で既定値は `Sig`、`Filter`・`Contents` は Required、`ByteRange` は署名フィールドの署名で Required）。`type` は書かれていたとおり `null` で返す（SHALL）。3 つのどれかが欠けた untyped の辞書は、ほかのキーで見分けられなければ今までどおり `unknown` にする（SHALL）。

#### Scenario: Type の無い署名の辞書

- **WHEN** 増分更新が、`/Type` を持たず `/Filter`・`/ByteRange`・`/Contents` を持つ辞書を足す
- **THEN** その変更の `type` は `null`、`role` は `signature dictionary`、`changeClass` は `signature`

#### Scenario: ByteRange の無い untyped の辞書は署名と見なさない

- **WHEN** 増分更新が、`/Filter` と `/Contents` だけを持つ untyped の辞書を足す
- **THEN** その変更の `changeClass` は `unknown`

### Requirement: SPEC-VERIFY-VERIFY-INTEGRITY-003 DSS から辿れるオブジェクトを検証の情報として分類する

リビジョン差分は、カタログの `/DSS` から辿れるオブジェクト（`/Certs`・`/OCSPs`・`/CRLs` の配列の要素、`/VRI` の値の辞書、その辞書の `/Cert`・`/OCSP`・`/CRL`・`/TS` の要素）を、オブジェクト自身の `/Type` や鍵ではなく DSS からの参照で、`changeClass: "signature"`・`role: "DSS / validation-related data"` に分類する（SHALL）。DSS から参照されないオブジェクトの分類は変えない（SHALL）。根拠は ISO 32000-2 §12.8.4.3（DSS）・§12.8.4.4（VRI）と、DSS の増分更新を許す §12.8.2.2。

#### Scenario: 署名の後に DSS を足した文書

- **WHEN** 署名済みの文書に、`/Certs` の証明書のストリームと `/Type /VRI` の辞書を持つ DSS を増分で足し、`verify_integrity` を呼ぶ
- **THEN** 足したオブジェクトの `changeClass` はすべて `signature` で、`unknown` と `content` が無い

#### Scenario: P=2 の証明署名の文書に DSS を足す

- **WHEN** P=2 の証明署名の文書に、同じ形の DSS を増分で足す
- **THEN** `violationAssessment` は `permitted`

#### Scenario: DSS から参照されないストリーム

- **WHEN** DSS から参照されない、鍵が `/Length` だけのストリームを増分で足す
- **THEN** そのオブジェクトの `changeClass` は `unknown` のまま

### Requirement: SPEC-VERIFY-VERIFY-INTEGRITY-004 最後の %%EOF の後ろにオブジェクトがあるときは、リビジョンの一覧を完全と言わない

`scope.afterEof.objects`（SPEC-VERIFY-COMMON-OUTPUT-006）が 1 以上のときは、`revisionChain.status` を `complete` にせず `partial` にし、`revisionChain.missing` に `newest` を入れる（SHALL）。`revisionCountAgreement.causes` に `chain-incomplete` を入れる（SHALL）。`notes` に、最後の `%%EOF` の後ろにオブジェクトの定義があり、最後に足された分が一覧に無い見込みがあることを書く（SHALL）。`revisions` と `revisionCount` は、読めた相互参照節から作った今までどおりの値にする（SHALL）。

#### Scenario: 増分更新の途中で切れたファイル

- **WHEN** 署名を増分更新で足した文書を、足した分の途中で切って渡す
- **THEN** `revisionChain` は `{ status: "partial", missing: ["newest"] }`、`revisionCountAgreement.causes` に `chain-incomplete` があり、`revisionCount` は切る前より 1 小さい

#### Scenario: 壊れていない文書は今までどおり

- **WHEN** 増分更新が完結している署名付きの文書を渡す
- **THEN** `revisionChain` は `{ status: "complete", missing: [] }`

### Requirement: SPEC-VERIFY-VERIFY-INTEGRITY-005 markdown の Revision history の行は、一覧に最後の追記が無い理由を scope から書く

`responseFormat: "markdown"` の応答の `Revision history` の行は、`revisionChain.missing` に `newest` があるとき、その理由を `scope` の値から英語で書く（SHALL）。最後の `startxref` が読めなかったと書くのは、`scope.newestSectionUnreadable` が `true` のときだけにする（SHALL）。`scope.afterEof.objects`（SPEC-VERIFY-COMMON-OUTPUT-006）が 1 以上のときは、最後の `%%EOF` の後ろにオブジェクトの定義があり、最後に足された分を読んでいないことを書く（SHALL）。両方が当てはまるときは両方を書く（SHALL）。JSON の応答は変えない（SHALL）。

#### Scenario: 増分更新の途中で切れたファイル

- **WHEN** 署名を増分更新で足した文書を、足した分の途中で切り、`responseFormat: "markdown"` で渡す
- **THEN** `Revision history` の行に `**PARTIAL**` と `follow the last %%EOF marker` があり、`was unreadable` が無い

#### Scenario: 最後の startxref が読めない文書は今までどおり

- **WHEN** 増分更新の `startxref` が読める相互参照節を指していない文書を、`responseFormat: "markdown"` で渡す
- **THEN** `Revision history` の行に `the last "startxref" was unreadable` があり、`follow the last %%EOF marker` が無い

#### Scenario: 壊れていない文書は今までどおり

- **WHEN** 増分更新が完結している署名付きの文書を、`responseFormat: "markdown"` で渡す
- **THEN** `Revision history` の行は `Revision history: complete (walked back to the original revision)`

### Requirement: SPEC-VERIFY-VERIFY-INTEGRITY-006 Widget 以外の注釈の /AP から届くオブジェクトを注釈の変更として分類する

リビジョン差分は、その増分が足したか書き直した Widget 以外の注釈（`changeClass` が `annotation` のオブジェクト）の `/AP` から届くオブジェクトのうち、その増分が足したか書き直したものを、オブジェクト自身の `/Type` ではなく注釈からの参照で `changeClass: "annotation"` に分類する（SHALL）。`role` は `annotation appearance` で始める（SHALL）。対象は、自身の分類が `content` か `unknown` のオブジェクトに限る（SHALL）。根拠は ISO 32000-2 Table 257 の P=3 の行（注釈の作成・削除・変更を許す）。

#### Scenario: P=3 の文書に外観ストリーム付きの注釈を足す

- **WHEN** P=3 の証明署名の文書に、Text 注釈と、その `/AP /N` が指す `/Type /XObject /Subtype /Form` のストリームと、その `/Resources` が指すフォントを増分で足す
- **THEN** ストリームとフォントの `changeClass` は `annotation`、ストリームの `role` は `annotation appearance: external object (Form)`、`violationAssessment` は `permitted`

#### Scenario: Type の無い外観ストリーム

- **WHEN** P=3 の証明署名の文書に、Text 注釈と、その `/AP /N` が指す鍵が `/Length` だけのストリームを増分で足す
- **THEN** ストリームの `changeClass` は `annotation`、`violationAssessment` は `permitted`

#### Scenario: P=1 と P=2 の文書に同じ注釈を足すと violated のまま

- **WHEN** P=1 または P=2 の証明署名の文書に、同じ注釈と外観ストリームを増分で足す
- **THEN** `violationAssessment` は `violated`

### Requirement: SPEC-VERIFY-VERIFY-INTEGRITY-007 ページの内容からも届くオブジェクトは注釈の変更にしない

注釈の `/AP` から届くオブジェクトが、ページツリーの節点の `/Contents` か `/Resources` からも届くときは、SPEC-VERIFY-VERIFY-INTEGRITY-006 を当てず、オブジェクト自身から決まる分類のままにする（SHALL）。ページの側は、その増分の時点の文書と、最後の増分の後の文書の両方で調べる（SHALL）。どちらかを最後まで読めなかったとき（読めないオブジェクトがある、たどる数の上限に達した）は、そのオブジェクトを `changeClass: "unknown"` にし、`annotation` にしない（SHALL）。

#### Scenario: 同じ増分でページの Resources からも参照される Form

- **WHEN** P=3 の証明署名の文書に、注釈と外観ストリームを足し、同じ増分でページの `/Resources` の `/XObject` からも同じストリームを参照する
- **THEN** ストリームと、その `/Resources` のフォントの `changeClass` は `content`、`violationAssessment` は `violated`

#### Scenario: 後の増分でページの Resources から参照されるようになった Form

- **WHEN** 注釈と外観ストリームを足した増分の後に、ページの `/Resources` から同じストリームを参照する増分を足す
- **THEN** 注釈を足した増分のストリームの `changeClass` は `content`、`violationAssessment` は `violated`

#### Scenario: ページの内容の側を最後まで読めない

- **WHEN** 注釈と外観ストリームを足した増分で、ページの `/Resources` が、相互参照表にはあるが読めないオブジェクトを指している
- **THEN** ストリームの `changeClass` は `unknown`、`role` は `annotation appearance (use by page content not determined)`、`violationAssessment` は `permitted` ではない

### Requirement: SPEC-VERIFY-VERIFY-INTEGRITY-008 注釈の /AP から届かないオブジェクトの分類は変えない

SPEC-VERIFY-VERIFY-INTEGRITY-006 の注釈は、その増分が足したか書き直した Widget 以外の注釈に限る（SHALL）。書き直されていない注釈の外観ストリームだけを書き直した増分、どの注釈からも参照されないオブジェクトは、今までの分類のままにする（SHALL）。Widget の `/AP` から届くオブジェクトは、SPEC-VERIFY-VERIFY-INTEGRITY-017・018 に当たる Widget のものを除いて、今までの分類のままにする（SHALL）。`/AP` から届いても、`/Type` が `StructTreeRoot`・`StructElem`・`OCG`・`OCMD` のオブジェクトは `content` のままにする（SHALL）。`/AP` からたどるときは `/Parent`・`/OC`・`/Properties`・`/Metadata`・`/PieceInfo`・`/Ref`・`/AF` をたどらない（SHALL）。

#### Scenario: 書き直されていない注釈の外観ストリームだけを書き直す

- **WHEN** 注釈と外観ストリームを足した増分の後に、外観ストリームだけを書き直す増分を足す
- **THEN** 最後の増分のストリームは `change: "modified"`・`changeClass: "content"`、`violationAssessment` は `violated`

#### Scenario: どの注釈からも参照されない Form

- **WHEN** P=3 の証明署名の文書に、どこからも参照されない `/Type /XObject /Subtype /Form` のストリームを増分で足す
- **THEN** ストリームの `changeClass` は `content`、`violationAssessment` は `violated`

#### Scenario: Widget の外観ストリームは content のまま

- **WHEN** P=3 の証明署名の文書に、新しいテキストフィールドの Widget 注釈と、その `/AP /N` が指す `/Type /XObject /Subtype /Form` のストリームを増分で足す
- **THEN** Widget の `changeClass` は `form-fill`、ストリームの `changeClass` は `content`

#### Scenario: 外観から届く構造要素は content のまま

- **WHEN** 注釈の外観ストリームの `/Resources` が `/Type /StructElem` の辞書を指している
- **THEN** その辞書の `changeClass` は `content`、`violationAssessment` は `violated`

### Requirement: SPEC-VERIFY-VERIFY-INTEGRITY-009 書き直されたページは、変わった項目で分類する

リビジョン差分は、増分が書き直した `/Type /Page` のオブジェクトを、前の版の同じオブジェクトと項目ごとに比べる（SHALL）。変わった項目が `/Annots`・`/Tabs` だけのとき、または何も変わっていないときは `changeClass: "housekeeping"` にする（SHALL）。ほかの項目が変わっていれば `content` にし、`role` に変わった項目を書く（SHALL）。値は書き方ではなく中身で比べる（SHALL）。前の版か今の版を読めないときは `unknown` にする（SHALL）。

#### Scenario: Contents と Resources を前からあるオブジェクトに向け直す

- **WHEN** P=2 または P=3 の証明署名の文書で、ページの辞書だけを書き直し、`/Contents` と `/Resources` の参照先を文書に前からあるオブジェクトに変える
- **THEN** ページの `changeClass` は `content`、`role` は `page object (changed: /Contents, /Resources)`、`violationAssessment` は `violated`

#### Scenario: 描画を変える項目を変える

- **WHEN** P=3 の証明署名の文書で、ページの `/MediaBox`・`/CropBox`・`/Rotate`・`/UserUnit`・`/Parent` のどれか 1 つを変える
- **THEN** ページの `changeClass` は `content`、`violationAssessment` は `violated`

#### Scenario: Annots と Tabs だけが変わったページ

- **WHEN** P=3 の証明署名の文書に注釈を足し、ページの `/Annots` に注釈を足して `/Tabs /S` を足す
- **THEN** ページの `changeClass` は `housekeeping`、`role` は `page object`、`violationAssessment` は `permitted`

#### Scenario: 書き方だけが違う同じ中身のページ

- **WHEN** ページの辞書を、項目の順序と空白を変え、`612` を `612.0` と書いて書き直す
- **THEN** ページの `changeClass` は `housekeeping`

#### Scenario: 前の版のページを読めない

- **WHEN** 前の版で辞書が閉じていない `/Type /Page` のオブジェクトを、増分で書き直す
- **THEN** その `changeClass` は `unknown`、`role` は `page object (previous revision not readable)`、`violationAssessment` は `permitted` ではない

### Requirement: SPEC-VERIFY-VERIFY-INTEGRITY-010 書き直されたページツリーの節点と、足されたページを分類する

リビジョン差分は、増分が書き直した `/Type /Pages` のオブジェクトを、前の版と項目ごとに比べる（SHALL）。何も変わっていなければ `housekeeping`、変わった項目が `/Kids`・`/Count` だけなら `unknown`、ほかの項目が変わっていれば `content` にし、`role` に変わった項目を書く（SHALL）。増分が足した新しい `/Type /Page`・`/Type /Pages` のオブジェクトは `unknown` にする（SHALL）。`unknown` にするのは、Table 257 が P=2 から許すページテンプレートの実体化と、許さないページの追加・削除・並べ替えを見分けられないためである。

#### Scenario: 継承される Rotate を親の節点に足す

- **WHEN** P=3 の証明署名の文書で、ページツリーの節点だけを書き直して `/Rotate 90` を足す
- **THEN** 節点の `changeClass` は `content`、`role` は `page tree node (changed: /Rotate)`、`violationAssessment` は `violated`

#### Scenario: Kids と Count だけが変わった節点と、足されたページ

- **WHEN** P=3 の証明署名の文書に新しいページのオブジェクトを足し、節点の `/Kids` と `/Count` を書き直す
- **THEN** 節点と新しいページの `changeClass` は `unknown`、`violationAssessment` は `indeterminate`

#### Scenario: 中身が変わっていない節点

- **WHEN** ページツリーの節点を、同じ中身で書き直す
- **THEN** 節点の `changeClass` は `housekeeping`、`violationAssessment` は `permitted`

### Requirement: SPEC-VERIFY-VERIFY-INTEGRITY-011 書き直されたカタログは、変わった項目で分類する

リビジョン差分は、増分が書いた `/Type /Catalog` のオブジェクトを、前の版のカタログと項目ごとに比べる（SHALL）。trailer の `/Root` がそのオブジェクトを指すときは、前の版の `/Root` が指していたカタログと比べる（SHALL）。変わった項目が `/AcroForm`・`/DSS`・`/Extensions`・`/Metadata`・`/Version` と、前の版に無かった `/Perms` だけのときは `housekeeping` にする（SHALL）。ほかの項目が変わっていれば `content` にし、`role` に変わった項目を書く（SHALL）。前の版か今の版を読めないときは `unknown` にする（SHALL）。

#### Scenario: Pages・OpenAction・OCProperties を変える、Perms を外す

- **WHEN** P=3 の証明署名の文書で、カタログだけを書き直し、`/Pages` の参照先を変えるか、`/OpenAction` か `/OCProperties` を足すか、`/Perms` を外す
- **THEN** カタログの `changeClass` は `content`、`role` は `document catalog (changed: /<項目>)`

#### Scenario: OpenAction を足したカタログは violated

- **WHEN** P=2 の証明署名の文書で、カタログだけを書き直して `/OpenAction` を足す
- **THEN** `violationAssessment` は `violated`

#### Scenario: 署名と DSS に伴う項目だけが変わったカタログ

- **WHEN** P=2 の証明署名の文書で、カタログの `/AcroForm` の中身を変え、`/DSS`・`/Extensions`・`/Version` を足す
- **THEN** カタログの `changeClass` は `housekeeping`、`role` は `document catalog`、`violationAssessment` は `permitted`

#### Scenario: trailer の Root を新しいカタログに向け直す

- **WHEN** 前のカタログに `/PageMode` を足した新しいカタログのオブジェクトを足し、trailer の `/Root` をそれに向ける
- **THEN** 新しいカタログは `change: "added"`・`changeClass: "content"`、`role` は `document catalog (changed: /PageMode)`

#### Scenario: Perms を足したカタログ

- **WHEN** `/Perms` の無いカタログに、増分で `/Perms` を足す
- **THEN** カタログの `changeClass` は `housekeeping`

### Requirement: SPEC-VERIFY-VERIFY-INTEGRITY-012 リビジョンごとに、trailer の項目の変化を trailerChanges に書く

`revisions[]` の各要素は `trailerChanges` を持つ（SHALL）。最初のリビジョンでは `null`、それ以外では、trailer の `/Root`・`/Info`・`/Encrypt` のうち、値が前のリビジョンの trailer と違うものを並べた配列にする（SHALL）。要素は `key`・`before`・`after`・`role`・`changeClass` を持つ（SHALL）。`before` と `after` は、間接参照なら `"7 0 R"` の形、直接オブジェクトなら `"direct object"`、項目が無ければ `null` にする（SHALL）。`changes` と `changeCount` に trailer の変化を入れない（SHALL）。

#### Scenario: オブジェクトを書かずに Root を向け直す

- **WHEN** P=2 または P=3 の証明署名の文書に、オブジェクトを 1 つも書かず、trailer の `/Root` を文書に前からある別のオブジェクトに変えた増分を足す
- **THEN** 最後のリビジョンの `changes` は空の配列、`trailerChanges` は `key: "Root"`・`before: "1 0 R"`・`after: "2 0 R"` の 1 件

#### Scenario: trailer が変わっていない増分

- **WHEN** 証明署名の文書に、オブジェクトを 1 つ足し、trailer の `/Root` を変えない増分を足す
- **THEN** 最初のリビジョンの `trailerChanges` は `null`、最後のリビジョンの `trailerChanges` は空の配列

### Requirement: SPEC-VERIFY-VERIFY-INTEGRITY-013 Root の変化は、前のカタログと今のカタログを比べて分類する

`/Root` が変わったときは、前のリビジョンのカタログと、このリビジョンの `/Root` が指すカタログを項目ごとに比べ、SPEC-VERIFY-VERIFY-INTEGRITY-011 の規則で `changeClass` を決める（SHALL）。`role` は `document catalog replaced` で始め、`content` のときは変わった項目を書く（SHALL）。どちらかのカタログを読めないときは `unknown` にする（SHALL）。増分の trailer に `/Root` が無いときは、`after: null`・`changeClass: "unknown"` にする（SHALL）。

#### Scenario: 別のページ木を持つカタログに向け直す

- **WHEN** 証明署名の文書に、別のページ木を指すカタログを足す増分と、trailer の `/Root` をそのカタログに変えるだけの増分を足す
- **THEN** 最後のリビジョンの `trailerChanges` の `changeClass` は `content`、`role` は `/Pages` を含む

#### Scenario: 項目が同じカタログに向け直す

- **WHEN** 証明署名の文書に、カタログと同じ項目を持つ別の番号のオブジェクトを足す増分と、trailer の `/Root` をそのオブジェクトに変えるだけの増分を足す
- **THEN** 最後のリビジョンの `trailerChanges` は `changeClass: "housekeeping"`・`role: "document catalog replaced"`

#### Scenario: 向け直した先を読めない

- **WHEN** 証明署名の文書に、trailer の `/Root` を文書に無い番号に変えた増分を足す
- **THEN** `trailerChanges` の `changeClass` は `unknown`、`violationAssessment` は `indeterminate`

#### Scenario: trailer に Root が無い増分

- **WHEN** 証明署名の文書に、trailer に `/Root` を書かない増分を足す
- **THEN** `trailerChanges` は `key: "Root"`・`after: null`・`changeClass: "unknown"`、`violationAssessment` は `indeterminate`

### Requirement: SPEC-VERIFY-VERIFY-INTEGRITY-014 Info の変化は housekeeping、Encrypt の変化は content にする

`/Info` の変化（追加・削除・別のオブジェクトへの向け直し）は `changeClass: "housekeeping"`、`role: "document information dictionary"` にする（SHALL）。`/Encrypt` の変化（追加・削除・別の値への変更）は `changeClass: "content"`、`role: "encryption dictionary"` にする（SHALL）。

#### Scenario: Info を足した増分

- **WHEN** P=2 の証明署名の文書に、文書情報の辞書を足し、trailer に `/Info` を足した増分を足す
- **THEN** `trailerChanges` は `key: "Info"`・`before: null`・`changeClass: "housekeeping"`、`violationAssessment` は `permitted`

#### Scenario: Encrypt を足した増分

- **WHEN** 証明署名の文書に、trailer に `/Encrypt` の辞書を直接書いた増分を足す
- **THEN** `trailerChanges` は `key: "Encrypt"`・`before: null`・`after: "direct object"`・`changeClass: "content"`

### Requirement: SPEC-VERIFY-VERIFY-INTEGRITY-015 DocMDP の評価は trailer の変化をオブジェクトの変更と同じ規則で読む

`certification.violationAssessment` は、証明署名より後のリビジョンの `trailerChanges` を、オブジェクトの変更と同じ規則で読む（SHALL）。P が許さない `changeClass` があれば `violated`、無くて `unknown` があれば `indeterminate` にする（SHALL）。`assessmentReason` には、該当する trailer の変化を `trailer /Root (...)` の形で書く（SHALL）。オブジェクトの変更も trailer の変化も無いときは、今までどおり `indeterminate` にする（SHALL）。

#### Scenario: Root の向け直しと一緒に許されるオブジェクトを書く

- **WHEN** P=2 の証明署名の文書に、trailer の `/Root` を別のオブジェクトに変え、`/Producer` と `/ModDate` を持つ辞書を 1 つ足した増分を足す
- **THEN** 足した辞書の `changeClass` は `housekeeping`、`violationAssessment` は `violated`、`assessmentReason` は `trailer /Root` を含む

#### Scenario: オブジェクトを書かずに Info だけを向け直す

- **WHEN** P=2 の証明署名の文書に、オブジェクトを書かず、trailer の `/Info` だけを変えた増分を足す
- **THEN** `violationAssessment` は `permitted`

#### Scenario: オブジェクトも trailer も変わっていない増分

- **WHEN** P=2 の証明署名の文書に、オブジェクトを書かず、trailer も変えない増分を足す
- **THEN** `violationAssessment` は `indeterminate`、`assessmentReason` は `bytes were appended after the certified range but no changed object could be listed`

### Requirement: SPEC-VERIFY-VERIFY-INTEGRITY-016 markdown の応答に trailer の変化を 1 行ずつ書く

`responseFormat: "markdown"` の応答は、リビジョンの見出しの下に、`trailerChanges` の要素を 1 行ずつ、オブジェクトの変更より前に書く（SHALL）。行は `- trailer /Root: 1 0 R → 7 0 R — <role>` の形にし、項目が無い側は `(absent)` と書く（SHALL）。

#### Scenario: Root を向け直した増分

- **WHEN** 証明署名の文書に、trailer の `/Root` を `2 0 R` に変えるだけの増分を足し、`responseFormat: "markdown"` で渡す
- **THEN** 応答に `- trailer /Root: 1 0 R → 2 0 R — document catalog replaced (changed: ` で始まる行がある

### Requirement: SPEC-VERIFY-VERIFY-INTEGRITY-017 署名をした署名フィールドの Widget の /AP から届くオブジェクトを form-fill に分類する

リビジョン差分は、その増分が足したか書き直した署名フィールド（継承を含めて `/FT /Sig`）の Widget のうち、前の版ではフィールドに `/V` が無く、今の `/V` がその増分が足した署名の辞書を指すものについて、その `/AP` から届く、その増分が足したオブジェクトを `changeClass: "form-fill"` に分類する（SHALL）。`role` は `form field appearance` で始める（SHALL）。対象は、自身の分類が `content` か `unknown` のオブジェクトに限る（SHALL）。前の版からある Widget は、変わった項目が `/AP`・`/AS`・`/V`・`/M` だけのときに限る（SHALL）。

#### Scenario: P=2 または P=3 の文書に見える署名を足す

- **WHEN** P=2 または P=3 の証明署名の文書に、新しい署名フィールドの Widget、その `/AP /N` が指す `/Type /XObject /Subtype /Form` のストリーム、その `/Resources` が指すフォント記述子、`/V` が指す署名の辞書を増分で足す
- **THEN** ストリームとフォント記述子の `changeClass` は `form-fill`、ストリームの `role` は `form field appearance: external object (Form)`、`violationAssessment` は `permitted`

#### Scenario: 空の署名フィールドに後から署名する

- **WHEN** 値の無い署名フィールドの Widget がある文書で、その Widget に `/AP` と `/V` を足して書き直し、外観ストリームと署名の辞書を足す
- **THEN** 外観ストリームの `changeClass` は `form-fill`、`violationAssessment` は `permitted`

#### Scenario: P=1 の文書に見える署名を足すと violated のまま

- **WHEN** P=1 の証明署名の文書に、同じ見える署名を増分で足す
- **THEN** `violationAssessment` は `violated`

### Requirement: SPEC-VERIFY-VERIFY-INTEGRITY-018 記入をしたフィールドの Widget の /AP から届くオブジェクトを form-fill に分類する

リビジョン差分は、前の版からあるボタン・テキスト・選択のフィールド（継承を含めて `/FT` が `Btn`・`Tx`・`Ch`）の Widget をその増分が書き直し、変わった項目が `/AP`・`/AS`・`/V`・`/M` だけのとき、その `/AP` から届く、その増分が足したオブジェクトを `changeClass: "form-fill"` に分類する（SHALL）。`role` と対象のオブジェクトは SPEC-VERIFY-VERIFY-INTEGRITY-017 と同じにする（SHALL）。

#### Scenario: 前からあるテキストフィールドに値と外観を足す

- **WHEN** P=2 の証明署名の文書にテキストフィールドの Widget を足した増分の後に、その Widget に `/V` と `/AP` を足して書き直し、外観ストリームとフォント記述子を足す増分を足す
- **THEN** 最後の増分の Widget・外観ストリーム・フォント記述子の `changeClass` は `form-fill`

#### Scenario: 記入と一緒に Rect を変える

- **WHEN** 前からあるテキストフィールドの Widget を、`/V`・`/AP` を足し、`/Rect` も変えて書き直す
- **THEN** 外観ストリームの `changeClass` は `content`、`violationAssessment` は `violated`

#### Scenario: 新しく足したテキストフィールド

- **WHEN** P=2 の証明署名の文書に、テキストフィールドの Widget と外観ストリームを同じ増分で足す
- **THEN** 外観ストリームの `changeClass` は `content`、`violationAssessment` は `violated`

### Requirement: SPEC-VERIFY-VERIFY-INTEGRITY-019 署名か記入に当たらない Widget の外観は form-fill にしない

SPEC-VERIFY-VERIFY-INTEGRITY-017・018 に当たらない Widget の `/AP` から届くオブジェクトは、今までの分類のままにする（SHALL）。当たる Widget の `/AP` から届いても、その増分が書き直した（`modified` の）オブジェクトと、当たらない Widget の `/AP` からも届くオブジェクトは、今までの分類のままにする（SHALL）。Widget 以外の注釈の `/AP` からも届くオブジェクトは SPEC-VERIFY-VERIFY-INTEGRITY-006 で分類する（SHALL）。ページの内容からも届くオブジェクトは SPEC-VERIFY-VERIFY-INTEGRITY-007 と同じに扱う（SHALL）。

#### Scenario: 署名済みの署名フィールドの外観を差し替える

- **WHEN** P=2 の証明署名の文書で、値の入っている署名フィールドの Widget に `/AP` を足して書き直し、外観ストリームを足す
- **THEN** 外観ストリームの `changeClass` は `content`、`violationAssessment` は `violated`

#### Scenario: 署名済みの Widget と新しい署名の Widget が同じ外観を指す

- **WHEN** 見える署名を足す増分で、値の入っている署名フィールドの Widget も書き直し、同じ外観ストリームを `/AP` から指す
- **THEN** 外観ストリームの `changeClass` は `content`、`violationAssessment` は `violated`

#### Scenario: 値が前からある署名を指す新しい署名フィールド

- **WHEN** 新しい署名フィールドの Widget と外観ストリームを足し、`/V` は文書に前からある署名の辞書を指す
- **THEN** 外観ストリームの `changeClass` は `content`、`violationAssessment` は `violated`

#### Scenario: 空の署名フィールドに署名するときに Rect を変える

- **WHEN** 値の無い署名フィールドの Widget を、`/AP`・`/V` を足し、`/Rect` も変えて書き直す
- **THEN** 外観ストリームの `changeClass` は `content`、`violationAssessment` は `violated`

#### Scenario: 番号を使い回して書き直した外観ストリーム

- **WHEN** 見える署名を足した増分の後に、その Widget と外観ストリームを同じ番号で書き直す増分を足す
- **THEN** 最後の増分のストリームは `change: "modified"`・`changeClass: "content"`、`violationAssessment` は `violated`

#### Scenario: ページの Resources からも参照される外観

- **WHEN** 見える署名を足す増分で、ページの `/Resources` の `/XObject` からも同じ外観ストリームを参照する
- **THEN** 外観ストリームの `changeClass` は `content`、`violationAssessment` は `violated`

#### Scenario: Widget を書き直さずに外観だけを足す

- **WHEN** P=2 の証明署名の文書に、Widget を書かず、`/Type /XObject /Subtype /Form` のストリームだけを増分で足す
- **THEN** ストリームの `changeClass` は `content`、`violationAssessment` は `violated`

### Requirement: SPEC-VERIFY-VERIFY-INTEGRITY-020 鍵を導けない文書の notes に、署名が無いと書かない

文書が暗号化されていて鍵を導けない（`scope.authenticated: false`）ときは、`notes` に、署名の無い文書であると読める文を書かない（SHALL）。そのときの `notes` には、鍵を導けないので署名を探せなかったこと、署名の無い文書ではないこと、`password` を受け取る `verify_signatures` で読めることを書く（SHALL）。暗号化されていない無署名の文書の `notes` は変えない（SHALL）。

#### Scenario: 利用者パスワード付きの文書

- **WHEN** 利用者パスワード付きの暗号化文書を `verify_integrity` に渡す
- **THEN** `signatureCount` は `null` で、`notes` に `contains no signatures` が無く、`not a document without signatures` と `verify_signatures` がある

#### Scenario: 暗号化されていない無署名の文書は今までどおり

- **WHEN** 暗号化されていない無署名の文書を渡す
- **THEN** `notes` に `Document contains no signatures` がある

### Requirement: SPEC-VERIFY-VERIFY-INTEGRITY-021 足した注釈だけを指す構造要素と OBJR を注釈の変更として分類する

リビジョン差分は、その増分が足した構造要素のうち、`/K` の項目がすべて「その増分が足した Widget 以外の注釈を `/Obj` で指すオブジェクト参照（OBJR）」であるものと、その OBJR を、`changeClass: "annotation"` に分類する（SHALL）。`role` は `annotation structure` で始める（SHALL）。ISO 32000-2 Table 257 は構造木に触れていないので、これは条文の要求ではなく pdf-verify-mcp の読み方である。

#### Scenario: P=3 のタグ付きの文書に、注釈と Annot の構造要素を足す

- **WHEN** P=3 の証明署名のタグ付きの文書に、Text 注釈と、その注釈を OBJR で指す `Annot` の構造要素を増分で足し、親の構造要素の `/K`・親ツリー・`/ParentTreeNextKey` を合わせて書き直す
- **THEN** 足した構造要素と OBJR の `changeClass` は `annotation`、`violationAssessment` は `permitted`

#### Scenario: P=1 と P=2 の文書では violated のまま

- **WHEN** P=1 または P=2 の証明署名のタグ付きの文書に、同じ増分を足す
- **THEN** `violationAssessment` は `violated`

### Requirement: SPEC-VERIFY-VERIFY-INTEGRITY-022 書き直された構造要素は、/K に足した注釈の構造要素が増えただけなら注釈の変更にする

書き直された構造要素は、前の版と比べて、`/K` に SPEC-VERIFY-VERIFY-INTEGRITY-021 の構造要素が増えたほかに違いが無いとき、`changeClass: "annotation"` に分類する（SHALL）。前の版にあった `/K` の項目は、同じ順で残っていなければならない（SHALL）。

#### Scenario: 親の構造要素の /K に Annot の構造要素が増える

- **WHEN** 021 の増分で、親の構造要素の `/K` の末尾に足した構造要素への参照が増え、ほかの項目は前の版と同じ
- **THEN** 親の構造要素の `changeClass` は `annotation`

#### Scenario: /K のほかに /S も変わっている

- **WHEN** 同じ増分で、親の構造要素の `/S` も `P` から `H1` に変わっている
- **THEN** 親の構造要素の `changeClass` は `content`、`violationAssessment` は `violated`

### Requirement: SPEC-VERIFY-VERIFY-INTEGRITY-023 書き直された構造木の根は、変わった項目で分類する

書き直された構造木の根（`/Type /StructTreeRoot`）は、前の版と比べて変わった項目が `/ParentTreeNextKey`・`/ParentTree`・`/K` だけで、`/K` の変化が SPEC-VERIFY-VERIFY-INTEGRITY-022 と同じ条件を満たすとき、`changeClass: "annotation"` に分類する（SHALL）。

#### Scenario: ParentTreeNextKey だけが進む

- **WHEN** 021 の増分で、構造木の根の `/ParentTreeNextKey` が 1 進み、ほかの項目は前の版と同じ
- **THEN** 構造木の根の `changeClass` は `annotation`

#### Scenario: RoleMap も変わっている

- **WHEN** 同じ増分で、構造木の根の `/RoleMap` も変わっている
- **THEN** 構造木の根の `changeClass` は `content`、`violationAssessment` は `violated`

### Requirement: SPEC-VERIFY-VERIFY-INTEGRITY-024 親ツリーの節点は、足した注釈の鍵が増えただけなら注釈の変更にする

構造木の根の `/ParentTree` から届く数値ツリーの節点は、前の版の親ツリーと比べて、増えた鍵の値がすべて SPEC-VERIFY-VERIFY-INTEGRITY-021 の構造要素で、前の版からある鍵の値が変わっていないとき、`changeClass: "annotation"` に分類する（SHALL）。

#### Scenario: 注釈の StructParent の鍵が増える

- **WHEN** 021 の増分で、親ツリーの `/Nums` に、足した注釈の `/StructParent` の鍵と、足した構造要素への参照の組が増える
- **THEN** 親ツリーの節点の `changeClass` は `annotation`

#### Scenario: 前の版からある鍵の値が変わる

- **WHEN** 同じ増分で、親ツリーの、前の版からある鍵の値が別の構造要素に変わっている
- **THEN** 親ツリーの節点の `changeClass` は `content`、`violationAssessment` は `violated`

### Requirement: SPEC-VERIFY-VERIFY-INTEGRITY-025 足した注釈に伴わない構造木の変更の分類は変えない

SPEC-VERIFY-VERIFY-INTEGRITY-021〜024 に当たらない構造木のオブジェクトは、この変更の前と同じ `changeClass` にする（SHALL）。前の版の構造要素か親ツリーを読めず、021〜024 の条件を確かめられないときは `changeClass: "unknown"` にし、`annotation` にしない（SHALL）。

#### Scenario: 既にある構造要素の種類を書き換える

- **WHEN** P=3 の証明署名のタグ付きの文書に、既にある構造要素の `/S` を `P` から `H1` に書き換える増分を足す
- **THEN** その構造要素の `changeClass` は `content`、`violationAssessment` は `violated`

#### Scenario: 注釈を指さない構造要素を足す

- **WHEN** P=3 の証明署名のタグ付きの文書に、`/K` を持たない `P` の構造要素を足し、親の `/K` に入れる増分を足す
- **THEN** 足した構造要素と親の構造要素の `changeClass` は `content`、`violationAssessment` は `violated`

#### Scenario: 前の版からある注釈を指す構造要素を足す

- **WHEN** P=3 の証明署名のタグ付きの文書に、署名の前からある注釈を OBJR で指す構造要素を足す増分を足す
- **THEN** 足した構造要素の `changeClass` は `content`、`violationAssessment` は `violated`

#### Scenario: 前の版の親ツリーを読めない

- **WHEN** 021 の増分で、前の版の親ツリーの節点が、相互参照表にはあるが読めない
- **THEN** 親ツリーの節点の `changeClass` は `unknown`、`violationAssessment` は `permitted` ではない
