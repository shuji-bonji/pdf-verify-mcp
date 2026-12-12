## MODIFIED Requirements

### Requirement: SPEC-VERIFY-COMMON-ERRORS-002 同じ状況には family の共通語彙の code を返す

ファイルと引数の失敗には、houki-hub family の共通語彙の `code` を返す（SHALL）。渡したパスにファイルが無いときは `DOC_NOT_FOUND`、引数の誤り（パスが無い・パスが通常のファイルでない・不正な flavour・読んでよい場所の外）は `INVALID_ARGUMENT` で、細かい理由を `detail.reason`（`MISSING_PATH`・`NOT_A_FILE`・`INVALID_FLAVOUR`・`OUTSIDE_LOCATIONS` など。場所の理由は locations）に書く（SHALL）。相対パスは 0.36.0 から読んでよい場所を基準に解決し、見つからなければ `DOC_NOT_FOUND`（`detail.reason: NOT_FOUND_IN_LOCATIONS`）とする（SHALL）。サイズの上限を超えたときは `FILE_TOO_LARGE`、暗号化のため判定しないときは `ENCRYPTED_PDF` にする（SHALL）。サーバー固有のコードは `INVALID_BYTE_RANGE`・`WRONG_PASSWORD`・`VERAPDF_NOT_FOUND`・`VERAPDF_NOT_AVAILABLE`・`VERAPDF_NO_RESULT` だけで、共通語彙と同じ意味の別名を返さない（SHALL）。

#### Scenario: 存在しないパスは DOC_NOT_FOUND

- **WHEN** 存在しない絶対パスを渡す
- **THEN** `code` は `DOC_NOT_FOUND`

#### Scenario: 相対パスは INVALID_ARGUMENT

- **WHEN** `..` を含む相対パスを渡す
- **THEN** `code` は `INVALID_ARGUMENT`、`detail.reason` は `OUTSIDE_LOCATIONS`（0.35.1 までは、相対パスはすべて `RELATIVE_PATH` で断っていた）

#### Scenario: 見つからない相対パスは DOC_NOT_FOUND

- **WHEN** 読んでよい場所のどこにも無い相対パスを渡す
- **THEN** `code` は `DOC_NOT_FOUND`、`detail.reason` は `NOT_FOUND_IN_LOCATIONS`

#### Scenario: 読んでよい場所の外は INVALID_ARGUMENT

- **WHEN** 読んでよい場所の外の絶対パスを渡す
- **THEN** `code` は `INVALID_ARGUMENT`、`detail.reason` は `OUTSIDE_LOCATIONS`

#### Scenario: フォルダーは INVALID_ARGUMENT

- **WHEN** フォルダーの絶対パスを渡す
- **THEN** `code` は `INVALID_ARGUMENT`、`detail.reason` は `NOT_A_FILE`

#### Scenario: 不正な flavour は INVALID_ARGUMENT

- **WHEN** `validate_conformance` に `flavour: "pdfa-4b"` を渡す
- **THEN** `code` は `INVALID_ARGUMENT`、`detail.reason` は `INVALID_FLAVOUR`

### Requirement: SPEC-VERIFY-COMMON-ERRORS-004 7 ツールは同じパスの失敗に同じ code を返す

7 ツール（`verify_signatures`・`verify_integrity`・`detect_pades_level`・`identify_conformance`・`validate_conformance`・`validate_clauses`・`evaluate_policy`）は、文書を開く前に同じパスの検査（パスが有る・読んでよい場所の中・ファイルが有る・通常のファイル・サイズの上限）を通し、同じ入力に同じ `code` を返す（SHALL）。ファイルが無いことを `INVALID_PDF`（文書についての所見）として返さない（SHALL）。

#### Scenario: validate_clauses も存在しないパスは DOC_NOT_FOUND

- **WHEN** `validate_clauses` に存在しない絶対パスを渡す
- **THEN** `code` は `DOC_NOT_FOUND` で、`INVALID_PDF` ではない

#### Scenario: 7 ツールとも存在しないパスは DOC_NOT_FOUND

- **WHEN** 7 ツールのそれぞれに存在しない絶対パスを渡す
- **THEN** どのツールも `code` は `DOC_NOT_FOUND`

#### Scenario: validate_clauses も相対パスは INVALID_ARGUMENT

- **WHEN** `validate_clauses` に `..` を含む相対パスを渡す
- **THEN** `code` は `INVALID_ARGUMENT`、`detail.reason` は `OUTSIDE_LOCATIONS`

#### Scenario: validate_clauses も見つからない相対パスは DOC_NOT_FOUND

- **WHEN** `validate_clauses` に、読んでよい場所のどこにも無い相対パスを渡す
- **THEN** `code` は `DOC_NOT_FOUND`、`detail.reason` は `NOT_FOUND_IN_LOCATIONS`

### Requirement: SPEC-VERIFY-COMMON-ERRORS-005 retryable は code ごとに 1 つの値にする

`retryable` は、引数・フラグ・環境を変えれば同じ判定が成功しうるかを表し、`code` ごとに 1 つの値に決める（SHALL）。`INVALID_ARGUMENT`・`ENCRYPTED_PDF`・`WRONG_PASSWORD`・`VERAPDF_NOT_FOUND`・`VERAPDF_NOT_AVAILABLE` は `true`、`DOC_NOT_FOUND`・`INVALID_PDF`・`FILE_TOO_LARGE`・`INVALID_BYTE_RANGE`・`VERAPDF_NO_RESULT`・`INTERNAL_ERROR` は `false` にする（SHALL）。

#### Scenario: 引数の誤りは再試行できる

- **WHEN** 読んでよい場所の外の絶対パスを渡す
- **THEN** `retryable` は `true`

#### Scenario: 文書の所見は再試行できない

- **WHEN** PDF でないファイルを渡す
- **THEN** `retryable` は `false`

#### Scenario: すべての code に値が決まっている

- **WHEN** サーバーが返しうる `code` を 1 つずつ確かめる
- **THEN** どの `code` にも `retryable` の値が 1 つ決まっている
