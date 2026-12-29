## ADDED Requirements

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
