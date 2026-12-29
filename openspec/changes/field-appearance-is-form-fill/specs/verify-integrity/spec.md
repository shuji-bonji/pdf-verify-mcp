## ADDED Requirements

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

## MODIFIED Requirements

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
