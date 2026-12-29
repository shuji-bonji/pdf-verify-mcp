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

SPEC-VERIFY-VERIFY-INTEGRITY-006 の注釈は、その増分が足したか書き直した Widget 以外の注釈に限る（SHALL）。書き直されていない注釈の外観ストリームだけを書き直した増分、どの注釈からも参照されないオブジェクト、Widget の `/AP` から届くオブジェクトは、今までの分類のままにする（SHALL）。`/AP` から届いても、`/Type` が `StructTreeRoot`・`StructElem`・`OCG`・`OCMD` のオブジェクトは `content` のままにする（SHALL）。`/AP` からたどるときは `/Parent`・`/OC`・`/Properties`・`/Metadata`・`/PieceInfo`・`/Ref`・`/AF` をたどらない（SHALL）。

#### Scenario: 書き直されていない注釈の外観ストリームだけを書き直す

- **WHEN** 注釈と外観ストリームを足した増分の後に、外観ストリームだけを書き直す増分を足す
- **THEN** 最後の増分のストリームは `change: "modified"`・`changeClass: "content"`、`violationAssessment` は `violated`

#### Scenario: どの注釈からも参照されない Form

- **WHEN** P=3 の証明署名の文書に、どこからも参照されない `/Type /XObject /Subtype /Form` のストリームを増分で足す
- **THEN** ストリームの `changeClass` は `content`、`violationAssessment` は `violated`

#### Scenario: Widget の外観ストリームは content のまま

- **WHEN** P=3 の証明署名の文書に、Widget 注釈と、その `/AP /N` が指す `/Type /XObject /Subtype /Form` のストリームを増分で足す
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

### Requirement: SPEC-VERIFY-VERIFY-INTEGRITY-012 鍵を導けない文書の notes に、署名が無いと書かない

文書が暗号化されていて鍵を導けない（`scope.authenticated: false`）ときは、`notes` に、署名の無い文書であると読める文を書かない（SHALL）。そのときの `notes` には、鍵を導けないので署名を探せなかったこと、署名の無い文書ではないこと、`password` を受け取る `verify_signatures` で読めることを書く（SHALL）。暗号化されていない無署名の文書の `notes` は変えない（SHALL）。

#### Scenario: 利用者パスワード付きの文書

- **WHEN** 利用者パスワード付きの暗号化文書を `verify_integrity` に渡す
- **THEN** `signatureCount` は `null` で、`notes` に `contains no signatures` が無く、`not a document without signatures` と `verify_signatures` がある

#### Scenario: 暗号化されていない無署名の文書は今までどおり

- **WHEN** 暗号化されていない無署名の文書を渡す
- **THEN** `notes` に `Document contains no signatures` がある
