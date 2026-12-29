## ADDED Requirements

### Requirement: SPEC-VERIFY-VALIDATE-CONFORMANCE-020 veraPDF の violations は、条項とテストの番号の順に並べる

engine が `verapdf` のとき、`violations` を、規格の名前、条項の番号、テストの番号の順に並べて返す（SHALL）。条項の番号は `.` で区切った数を数として比べ、`6.2` を `6.10` より前にする（SHALL）。veraPDF の出力の順が呼び出しごとに違っても、同じ規則の組には同じ順を返す（SHALL）。`compliant`・`passedRules`・`failedRules` と、各項目の中身は変えない（SHALL）。

#### Scenario: 出力の順が違っても同じ順で返す

- **WHEN** 同じ規則の組を、違う順で並べた veraPDF の報告 2 つを読む
- **THEN** 2 つの `violations` の `ruleId` の並びは同じ

#### Scenario: 条項の番号は数として比べる

- **WHEN** 条項 `6.10`・テスト 1 と、条項 `6.2`・テスト 2、条項 `6.2`・テスト 1 の違反を、この順で持つ報告を読む
- **THEN** `violations` の順は `6.2`-1、`6.2`-2、`6.10`-1
