## ADDED Requirements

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
