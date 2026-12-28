## ADDED Requirements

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
