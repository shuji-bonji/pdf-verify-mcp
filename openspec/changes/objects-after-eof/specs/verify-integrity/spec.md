## ADDED Requirements

### Requirement: SPEC-VERIFY-VERIFY-INTEGRITY-004 最後の %%EOF の後ろにオブジェクトがあるときは、リビジョンの一覧を完全と言わない

`scope.afterEof.objects`（SPEC-VERIFY-COMMON-OUTPUT-006）が 1 以上のときは、`revisionChain.status` を `complete` にせず `partial` にし、`revisionChain.missing` に `newest` を入れる（SHALL）。`revisionCountAgreement.causes` に `chain-incomplete` を入れる（SHALL）。`notes` に、最後の `%%EOF` の後ろにオブジェクトの定義があり、最後に足された分が一覧に無い見込みがあることを書く（SHALL）。`revisions` と `revisionCount` は、読めた相互参照節から作った今までどおりの値にする（SHALL）。

#### Scenario: 増分更新の途中で切れたファイル

- **WHEN** 署名を増分更新で足した文書を、足した分の途中で切って渡す
- **THEN** `revisionChain` は `{ status: "partial", missing: ["newest"] }`、`revisionCountAgreement.causes` に `chain-incomplete` があり、`revisionCount` は切る前より 1 小さい

#### Scenario: 壊れていない文書は今までどおり

- **WHEN** 増分更新が完結している署名付きの文書を渡す
- **THEN** `revisionChain` は `{ status: "complete", missing: [] }`
