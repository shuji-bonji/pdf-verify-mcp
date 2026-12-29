## ADDED Requirements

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
