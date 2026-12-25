## ADDED Requirements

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
