---
spec_id: VERIFY
kind: common
introduced_by: family-error-contract
---
# common-errors Specification

## Purpose

7 ツールに共通する、失敗の返し方を定めます。ツール結果 `isError: true` の本文の形（PDF family の規約 pdf-agent-stack `docs/specs/06` §2.3）、状況ごとの `code`（houki-hub family の共通語彙と verify 固有のコード）、`retryable` の値、パスの検査をどのツールも同じ順で通すこと、次の手を `next_actions` で案内することを扱います。0.33.x が移行のために返していた旧い名前（`message`・`suggestion`・`detail.legacyCode`）は、0.34.0 で外しました。
受け側の Skill（pdf-trust など）は `code` で分岐し、`INVALID_PDF` を「文書についての所見」、`DOC_NOT_FOUND`・`INVALID_ARGUMENT`・`INTERNAL_ERROR` を「判定できなかった」として扱います。SDK がハンドラより前に拒む入力検証の失敗は、この capability の対象外です（§2.11）。

## Requirements

### Requirement: SPEC-VERIFY-COMMON-ERRORS-001 エラー応答の本文は family の平らな形にする

7 ツールのハンドラが返す失敗は、ツール結果の `isError: true` で返し、`content` の text を JSON のオブジェクトにする（SHALL）。最上位には `error`（英語の 1 文。空でない文字列）・`code`（文字列）・`retryable`（真偽値）を必ず書き、任意で `hint`（英語の文字列）・`next_actions`（`action`・`reason`・任意の `example` を持つオブジェクトの配列）・`detail`（オブジェクト）を書く（SHALL）。最上位にこれ以外の項目を置かない（SHALL）。0.33.x が移行のために置いていた `message`・`suggestion` と `detail.legacyCode` は置かない（SHALL）。根拠は pdf-agent-stack `docs/specs/06` §2.3。

#### Scenario: 存在しないパスのエラーが形どおり

- **WHEN** `identify_conformance` に存在しない絶対パスを渡す
- **THEN** `isError` が `true` で、本文の `error` は空でない文字列、`retryable` は真偽値、最上位の項目は `error`・`code`・`retryable`・`hint`・`next_actions`・`detail` のどれか

#### Scenario: 故障のエラーも形どおり

- **WHEN** ハンドラの中で `PdfVerifyError` でない例外が投げられる
- **THEN** `code` は `INTERNAL_ERROR`、`error` は例外の文、`retryable` は `false`

#### Scenario: 移行の版の旧い名前を返さない

- **WHEN** 存在しないパス・PDF でないファイル・相対パスをそれぞれ渡す
- **THEN** どの本文にも `message`・`suggestion` が無く、`detail` があっても `legacyCode` が無い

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

### Requirement: SPEC-VERIFY-COMMON-ERRORS-003 構造の条文に反して読めない文書は INVALID_PDF の所見として返す

文書が ISO 32000 の構造の条文に反していて書かれたとおりに読めないときは `code: "INVALID_PDF"` を返し、`error` に条文の節番号を含める（SHALL）。`hint` に、これは文書についての所見であってサーバーの故障ではないこと（"This is a finding about the file, not a failure of this server"）を書く（SHALL）。`INTERNAL_ERROR` で返さない（SHALL）。PDF でないファイルと 0 バイトのファイルは ISO 32000-2 §7.5.2（ファイルは `%PDF-` で始まる）に反するので、ここに入る。

#### Scenario: PDF でないファイルは INVALID_PDF

- **WHEN** 中身が英文のテキストのファイルを渡す
- **THEN** `code` は `INVALID_PDF`、`error` は `§7.5.2` を含み、`hint` は所見であることを書いている

#### Scenario: 0 バイトのファイルは INVALID_PDF

- **WHEN** 0 バイトのファイルを渡す
- **THEN** `code` は `INVALID_PDF`、`error` は `§7.5.2` を含む

#### Scenario: 組み直す材料の無い文書は INVALID_PDF

- **WHEN** 相互参照表も間接オブジェクトも無い文書を `validate_clauses` に渡す
- **THEN** `code` は `INVALID_PDF` で、`INTERNAL_ERROR` ではない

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

`retryable` は、引数・フラグ・環境を変えれば同じ判定が成功しうるかを表し、`code` ごとに 1 つの値に決める（SHALL）。`INVALID_ARGUMENT`・`ENCRYPTED_PDF`・`WRONG_PASSWORD`・`VERAPDF_NOT_FOUND`・`VERAPDF_NOT_AVAILABLE`・`FILE_TOO_LARGE` は `true`、`DOC_NOT_FOUND`・`INVALID_PDF`・`INVALID_BYTE_RANGE`・`VERAPDF_NO_RESULT`・`INTERNAL_ERROR` は `false` にする（SHALL）。

#### Scenario: 引数の誤りは再試行できる

- **WHEN** 読んでよい場所の外の絶対パスを渡す
- **THEN** `retryable` は `true`

#### Scenario: 文書の所見は再試行できない

- **WHEN** PDF でないファイルを渡す
- **THEN** `retryable` は `false`

#### Scenario: すべての code に値が決まっている

- **WHEN** サーバーが返しうる `code` を 1 つずつ確かめる
- **THEN** どの `code` にも `retryable` の値が 1 つ決まっている

#### Scenario: 大きさの上限は環境変数で変えられるので再試行できる

- **WHEN** 大きさの上限を超えるファイルを渡す
- **THEN** `code` は `FILE_TOO_LARGE`、`retryable` は `true`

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

### Requirement: SPEC-VERIFY-COMMON-ERRORS-007 読んでいる途中でファイルが書き換わったら FILE_CHANGED で返す

ファイルを範囲ごとに読むとき、開いたときのファイルの大きさと更新時刻を記録し、保存していない塊を読む前にもう一度確かめる（SHALL）。大きさか更新時刻が変わっていたとき、または読もうとした範囲がファイルの終わりを越えて短く読めたときは、`code` を `INVALID_ARGUMENT`、`retryable` を `true` にし、`error` に入力のパスを書き、`detail` に `reason: "FILE_CHANGED"`・`path`・`cause`（何が変わったか）を書く（SHALL）。`INTERNAL_ERROR` にしない（SHALL）。前半と後半が別のファイルから読まれた結果で判定しないためである。

#### Scenario: 開いた後で中身が書き換わったら FILE_CHANGED

- **WHEN** ファイルを読み口で開き、1 つ目の塊を読んだ後で、長さを変えずに中身と更新時刻を書き換え、別の塊を読む
- **THEN** `code` は `INVALID_ARGUMENT`、`retryable` は `true`、`detail.reason` は `FILE_CHANGED`、`detail.path` と `error` に入力のパスがある

#### Scenario: 開いた後で短くなったら FILE_CHANGED

- **WHEN** ファイルを読み口で開いた後でファイルを短くし、終わりの近くの塊を読む
- **THEN** `code` は `INVALID_ARGUMENT`、`detail.reason` は `FILE_CHANGED`

#### Scenario: 書き換わらなければ答えは変わらない

- **WHEN** 書き換えないファイルを、読み口で開いた場合とファイル全体を渡した場合で `verify_signatures` に渡す
- **THEN** どちらも同じ応答になる

### Requirement: SPEC-VERIFY-COMMON-ERRORS-008 基準を超えるファイルは allowLargeFile で 1 回ごとに承諾して処理する

7 ツールは引数 `allowLargeFile`（真偽値、既定 `false`）を受け取る（SHALL）。SPEC-VERIFY-COMMON-ERRORS-006 の基準を超えるファイル（範囲ごとに読むツールでは、全体を読む直前の相互参照表の組み直し）を、`allowLargeFile: true` の呼び出しに限り、SPEC-VERIFY-COMMON-ERRORS-009 の天井まで処理する（SHALL）。そのときの応答は、JSON の最上位に `largeFile: { sizeBytes, limitBytes, ceilingBytes, consent: "argument" }` を置き、markdown の先頭に、基準を超えるファイルを承諾のうえで処理したことを 1 行で書く（SHALL）。基準を超えずに処理したときは `largeFile` を置かない（SHALL）。承諾はその 1 回の呼び出しだけに当て、サーバーは覚えない（SHALL）。

#### Scenario: allowLargeFile を付けると基準を超えるファイルを処理する

- **WHEN** `PDF_VERIFY_MAX_FILE_SIZE_MB` を `1` にして、1 MiB を超える PDF を `allowLargeFile: true` で `verify_integrity` に渡す
- **THEN** `FILE_TOO_LARGE` にならず、`largeFile` は `{ "sizeBytes": ファイルのバイト数, "limitBytes": 1048576, "ceilingBytes": 1073741824, "consent": "argument" }`、ほかの項目は基準を上げて渡した場合と同じ

#### Scenario: allowLargeFile が無ければ、呼び直す手を先に案内して断る

- **WHEN** 同じ設定で、同じ PDF を `allowLargeFile` 無しで `verify_integrity` に渡す
- **THEN** `code` は `FILE_TOO_LARGE`、`next_actions` の 1 つ目は `allow_large_file`（`example.arguments` は `{ "allowLargeFile": true }`）、2 つ目は `raise_size_limit`、`detail.ceilingBytes` は 1073741824

#### Scenario: 承諾は次の呼び出しに持ち越さない

- **WHEN** `allowLargeFile: true` で処理した後に、同じ PDF を `allowLargeFile` 無しで同じツールに渡す
- **THEN** `code` は `FILE_TOO_LARGE`

#### Scenario: 基準以下のファイルには largeFile を置かない

- **WHEN** 基準以下の PDF を `allowLargeFile: true` で `verify_integrity` に渡す
- **THEN** 応答に `largeFile` は無い

### Requirement: SPEC-VERIFY-COMMON-ERRORS-009 天井は環境変数で決め、allowLargeFile でも超えない

天井は、環境変数 `PDF_VERIFY_MAX_FILE_SIZE_CEILING_MB`（単位は MiB）の値にし、設定が無いとき・正の数でない値のときは 1,024 MiB（1,073,741,824 バイト）にする（SHALL）。値が基準より小さいときは、基準を天井とする（SHALL）。天井を超えるファイルは、`allowLargeFile: true` でも、中身を読む前に（範囲ごとに読むツールでは全体を読む前に）`FILE_TOO_LARGE` で断る（SHALL）。このときの `detail` は、006 の項目に `reason: "OVER_CEILING"` と `ceilingBytes` と `ceilingEnvVar` を足し、`next_actions` は `raise_size_ceiling`（`example.env` に、このファイルが通る天井の値）だけにする（SHALL）。

#### Scenario: 天井を超えるファイルは allowLargeFile でも断る

- **WHEN** `PDF_VERIFY_MAX_FILE_SIZE_MB` を `1`、`PDF_VERIFY_MAX_FILE_SIZE_CEILING_MB` を `1` にして、1 MiB を超える PDF を `allowLargeFile: true` で `verify_integrity` に渡す
- **THEN** `code` は `FILE_TOO_LARGE`、`detail.reason` は `OVER_CEILING`、`detail.ceilingBytes` は 1048576、`detail.ceilingEnvVar` は `PDF_VERIFY_MAX_FILE_SIZE_CEILING_MB`、`next_actions` は `raise_size_ceiling` の 1 つだけ

#### Scenario: 設定が無いときの天井は 1 GiB

- **WHEN** `PDF_VERIFY_MAX_FILE_SIZE_CEILING_MB` を設定しない
- **THEN** 天井は 1073741824 バイト

#### Scenario: 基準より小さい天井は基準にそろえる

- **WHEN** `PDF_VERIFY_MAX_FILE_SIZE_MB` を `300`、`PDF_VERIFY_MAX_FILE_SIZE_CEILING_MB` を `100` にする
- **THEN** 天井は 314572800 バイト
