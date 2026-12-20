## MODIFIED Requirements

### Requirement: SPEC-VERIFY-COMMON-ERRORS-006 大きさの上限は環境変数で変えられ、FILE_TOO_LARGE は大きさと上限と変え方を書く

7 ツールが開くファイルの大きさの上限は、環境変数 `PDF_VERIFY_MAX_FILE_SIZE_MB`（単位は MiB = 1,048,576 バイト）の値にし、設定が無いとき・正の数でない値のときは 200 MiB（209,715,200 バイト）にする（SHALL）。`verify_integrity`・`validate_conformance`・`validate_clauses`・`evaluate_policy` は、上限を超えるファイルを、中身を読む前に `FILE_TOO_LARGE` で断る（SHALL）。範囲ごとに読む `verify_signatures`・`detect_pades_level`・`identify_conformance` は SPEC-VERIFY-VERIFY-SIGNATURES-008・DETECT-PADES-LEVEL-001・IDENTIFY-CONFORMANCE-001 に従う（相互参照表を組み直す文書だけを、全体を読む前に断る）。`error` に大きさと上限をバイト数（3 桁ごとのコンマ）で書いて MiB の概数を括弧で添え、`hint` に環境変数の名前を書き、`detail` に `sizeBytes`・`limitBytes`・`envVar` を、`next_actions` に `raise_size_limit`（`example.env` に、このファイルが通る値）を書く（SHALL）。

#### Scenario: 上限を超えるファイルは、大きさと上限をバイト数で書く

- **WHEN** `PDF_VERIFY_MAX_FILE_SIZE_MB` を `1` にして、1 MiB を超える PDF を `verify_integrity` に渡す
- **THEN** `code` は `FILE_TOO_LARGE`、`retryable` は `true`、`detail` は `{ "sizeBytes": ファイルのバイト数, "limitBytes": 1048576, "envVar": "PDF_VERIFY_MAX_FILE_SIZE_MB" }`、`error` は `1,048,576 bytes (1 MiB)` とファイルのバイト数をコンマで区切った数を含み、`hint` は `PDF_VERIFY_MAX_FILE_SIZE_MB` を含む

#### Scenario: 上限を 1 バイトだけ超えるファイルでも、文の中の大きさと上限は別の数になる

- **WHEN** `PDF_VERIFY_MAX_FILE_SIZE_MB` を `1` にして、1,048,577 バイトの PDF を `verify_integrity` に渡す
- **THEN** `error` は `1,048,577 bytes` と `1,048,576 bytes` の両方を含み、`next_actions` の `raise_size_limit` の `example.env` は `{ "PDF_VERIFY_MAX_FILE_SIZE_MB": "2" }`

#### Scenario: 案内された値にすると同じファイルを判定できる

- **WHEN** 上のエラーの `example.env` の値を `PDF_VERIFY_MAX_FILE_SIZE_MB` に設定して、同じファイルを `verify_integrity` に渡す
- **THEN** `FILE_TOO_LARGE` にならない

#### Scenario: 7 ツールが同じ上限で断る

- **WHEN** `PDF_VERIFY_MAX_FILE_SIZE_MB` を `1` にして、1 MiB を超える PDF を 7 ツールのそれぞれに渡す（`verify_signatures`・`detect_pades_level`・`identify_conformance` には、相互参照表を組み直す PDF を渡す）
- **THEN** どのツールも `code` は `FILE_TOO_LARGE`、`detail.limitBytes` は 1048576

#### Scenario: 設定が無いときの上限は 200 MiB

- **WHEN** `PDF_VERIFY_MAX_FILE_SIZE_MB` を設定しない
- **THEN** 上限は 209715200 バイト

#### Scenario: 正の数でない値は既定として扱う

- **WHEN** `PDF_VERIFY_MAX_FILE_SIZE_MB` を `abc`・`0`・`-5`・空文字列のそれぞれにする
- **THEN** 上限は 209715200 バイト
