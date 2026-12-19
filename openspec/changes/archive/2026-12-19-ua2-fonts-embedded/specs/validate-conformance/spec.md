## ADDED Requirements

### Requirement: SPEC-VERIFY-VALIDATE-CONFORMANCE-019 native エンジンは PDF/UA-2 でも埋め込まれていないフォントを見つける

native エンジンで PDF/UA-2 を判定するときも、SPEC-VERIFY-VALIDATE-CONFORMANCE-017 と同じ判定で `ruleId: "ua-fonts-embedded"`・`severity: "error"` の違反を出す（SHALL）。PDF/UA-2 の違反の `clause` は `ISO 14289-2, 8.4.5.5.1` とし、PDF/UA-1 の違反の `clause`（`ISO 14289-1, 7.21.4.1`）は変えない（SHALL）。描画モード 3 だけで使われるフォント、Type3 フォント、使われ方を観測できなかったフォントの扱いは 017 と同じとする（SHALL）。

#### Scenario: PDF/UA-2 で埋め込まれていないフォントで描いた文書
- **WHEN** 埋め込みの無い Helvetica を描画モード 0 で使う、PDF/UA-2 を宣言したタグ付き文書を `flavour: "pdfua-2"`・`engine: "native"` で判定する
- **THEN** `violations` に `ruleId: "ua-fonts-embedded"`・`severity: "error"`・`clause: "ISO 14289-2, 8.4.5.5.1"` があり、`compliant` は `false`

#### Scenario: PDF/UA-2 でフォントがすべて埋め込まれている文書
- **WHEN** 埋め込んだフォントだけで描いた、PDF/UA-2 を宣言したタグ付き文書を `flavour: "pdfua-2"`・`engine: "native"` で判定する
- **THEN** `ua-fonts-embedded` の違反は無い
