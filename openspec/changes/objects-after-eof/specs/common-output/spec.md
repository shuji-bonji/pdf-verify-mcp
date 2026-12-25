## ADDED Requirements

### Requirement: SPEC-VERIFY-COMMON-OUTPUT-006 最後の %%EOF より後ろにあるバイトとオブジェクトの数を scope に書く

7 ツールとも、`scope.afterEof` に、`@normativepdf/recover` の `openDocument` が返した値（`{ bytes, objects }` か `null`）をそのまま書く（SHALL）。起点は、ファイルの中で最後の `startxref` の後ろにある最初の `%%EOF` の直後で、`bytes` は最初の空白でないバイトからファイルの末尾までの長さ、`objects` はそこにある `N G obj` の数である。`objects` が 0 のときは、`scope.afterEof` のほかの項目を、この値によって変えない（SHALL）。根拠は ISO 32000-2 §7.5.5（ファイルの最後の行は `%%EOF` だけ）。これは観測で、適合の判定ではない。

#### Scenario: 壊れていない文書

- **WHEN** 壊れていない署名付きの文書を 7 ツールに渡す
- **THEN** どれも `scope.afterEof` は `{ bytes: 0, objects: 0 }`

#### Scenario: 増分更新の途中で切れたファイル

- **WHEN** 署名を増分更新で足した文書を、足した分の 2 つ目の `startxref` より前で切って 7 ツールに渡す
- **THEN** どれも `scope.afterEof.objects` は 1 以上、`scope.recovered` は `false`

#### Scenario: オブジェクトでないバイトが後ろにあるファイル

- **WHEN** 壊れていない無署名の文書の末尾に `SomeData` を足して `verify_integrity` と `evaluate_policy` に渡す
- **THEN** `scope.afterEof` は `{ bytes: 8, objects: 0 }`、`signatureCount` は `0`、`revisionChain.status` は `complete`、`firedRules` に `POL-CAUTION-UNSIGNED` がある

### Requirement: SPEC-VERIFY-COMMON-OUTPUT-007 最後の %%EOF の後ろにオブジェクトがあり、署名が見つからなかったときは、署名の数を null にする

`scope.afterEof.objects` が 1 以上で、署名の辞書（`/ByteRange` と `/Contents` を持つ辞書）が 1 つも見つからなかったときは、`signatureCount`・`documentTimestampCount`（`verify_integrity` の最上位と `evaluate_policy` の `facts`）と、`verify_integrity` の `signaturesWithLaterChanges` を、`0`・`[]` ではなく `null` にする（SHALL）。`verify_integrity` の `notes` に「Document contains no signatures」と書かず、最後の `%%EOF` の後ろにオブジェクトの定義があり、増分更新が途中で切れた見込みがあるので、署名を探しきれなかったことを書く（SHALL）。

#### Scenario: verify_integrity の数

- **WHEN** 署名を増分更新で足した文書を、足した分の途中で切って `verify_integrity` に渡す
- **THEN** `signatureCount`・`documentTimestampCount`・`signaturesWithLaterChanges` は `null`、`notes` に `contains no signatures` が無く、`scope.afterEof` を名指しする文がある

#### Scenario: 壊れていない無署名の文書は今までどおり

- **WHEN** 壊れていない無署名の文書を `verify_integrity` に渡す
- **THEN** `signatureCount` は `0`
