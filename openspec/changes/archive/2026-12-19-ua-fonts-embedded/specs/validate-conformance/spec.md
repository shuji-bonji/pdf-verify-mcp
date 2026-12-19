## ADDED Requirements

### Requirement: SPEC-VERIFY-VALIDATE-CONFORMANCE-017 native エンジンは PDF/UA で埋め込まれていないフォントを見つける

native エンジンで PDF/UA-1 を判定するときは、描画に使われるフォント（描画モード 3 以外で使われるフォント）のうち、FontDescriptor に `FontFile`・`FontFile2`・`FontFile3` のどれも無いものを、`ruleId: "ua-fonts-embedded"`（ISO 14289-1 §7.21.4.1）・`severity: "error"` の違反にし、`detail` にそのフォントの `BaseFont` の名前を書く（SHALL）。Type0 フォントは子孫フォントで判定し、Type3 フォントは対象にしない（SHALL）。描画モード 3 だけで使われるフォントは違反にしない（SHALL）。内容ストリームを読み切れず、使われ方を観測できなかったフォントは違反にせず、観測できなかったことを `detail` に書く（SHALL）。

#### Scenario: 埋め込まれていないフォントで描いた文書
- **WHEN** 埋め込みの無い Helvetica を描画モード 0 で使うタグ付き文書を `flavour: "pdfua-1"`・`engine: "native"` で判定する
- **THEN** `violations` に `ruleId: "ua-fonts-embedded"`・`severity: "error"` があり、`detail` に `Helvetica` が出て、`compliant` は `false`

#### Scenario: フォントがすべて埋め込まれている文書
- **WHEN** 埋め込んだフォントだけで描いたタグ付き文書を `flavour: "pdfua-1"`・`engine: "native"` で判定する
- **THEN** `ua-fonts-embedded` の違反は無い

#### Scenario: 描画モード 3 だけで使うフォント
- **WHEN** 埋め込みの無いフォントを描画モード 3（描かない）だけで使う文書を `flavour: "pdfua-1"`・`engine: "native"` で判定する
- **THEN** `ua-fonts-embedded` の違反は無い
