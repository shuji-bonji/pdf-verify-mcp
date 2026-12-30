## ADDED Requirements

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
