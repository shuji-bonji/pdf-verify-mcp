---
spec_id: VERIFY
kind: common
introduced_by: local-settings
---
# allowed-dirs Specification

## Purpose

7 ツールに共通する、読んでよいフォルダーの決め方を定めます。どこを読むかは利用者が起動時に決めるもので、LLM が `file_path` に書いたパスで決まってはいけません。pdf-writer-mcp 0.34.0 の allowed-dirs と同じ規則です。

## ADDED Requirements

### Requirement: SPEC-VERIFY-ALLOWED-DIRS-001 許可したフォルダーの外のファイルを読まない

許可するフォルダーに使える項目が 1 つ以上あるとき、`file_path` は、シンボリックリンクを解いた実際のパスが、一覧のどれかのフォルダー（これも実際のパス）と同じか、その下にあるときだけ読む（SHALL）。そうでなければ、ファイルを開かず、ファイルがあるかどうかも確かめずに `INVALID_ARGUMENT`（`detail.reason: OUTSIDE_ALLOWED_DIRS`）を返す（SHALL）。

#### Scenario: 外のファイルを読まずに断る

- **WHEN** `PDF_VERIFY_ALLOWED_DIRS` を `<tmp>/work` にして、`<tmp>/work-other/signed.pdf` を `verify_integrity` に渡す
- **THEN** `code` は `INVALID_ARGUMENT`、`detail.reason` は `OUTSIDE_ALLOWED_DIRS`、`detail.argument` は `file_path` である

#### Scenario: 外の存在しないパスも有無を明かさない

- **WHEN** 外の存在しないパスを `verify_signatures` に渡す
- **THEN** `detail.reason` は `OUTSIDE_ALLOWED_DIRS` で、`DOC_NOT_FOUND` ではない

#### Scenario: 中のシンボリックリンクが外を指していれば断る

- **WHEN** 許可したフォルダーの中に、外のファイルを指すシンボリックリンクを置き、そのパスを `detect_pades_level` に渡す
- **THEN** `detail.reason` は `OUTSIDE_ALLOWED_DIRS` で、本文にリンクの先のパスが無い

#### Scenario: 中のファイルは今までどおり読む

- **WHEN** 許可したフォルダーの中の PDF を `verify_integrity` に渡す
- **THEN** isError ではない

### Requirement: SPEC-VERIFY-ALLOWED-DIRS-002 断るときは、引数とパスと許可したフォルダーを返す

001・003 で断るときの本文は、`detail.argument` に `file_path`、`detail.path` に渡された文字列、`detail.allowedDirs` に使える項目の一覧を書き、`hint` に `PDF_VERIFY_ALLOWED_DIRS` を書く（SHALL）。

#### Scenario: hint に環境変数の名前がある

- **WHEN** 外のパスを `verify_integrity` に渡す
- **THEN** `hint` に `PDF_VERIFY_ALLOWED_DIRS` がある

### Requirement: SPEC-VERIFY-ALLOWED-DIRS-003 設定は必須とし、設定ファイルからも読む

許可するフォルダーは、環境変数 `PDF_VERIFY_ALLOWED_DIRS`（OS のパスの区切り文字で区切る）か、それが無いか空のときは設定ファイル（`$XDG_CONFIG_HOME/pdf-agent-stack/config.json`。`PDF_AGENT_STACK_CONFIG` で場所を変えられる）の `allowedDirs` から読む（SHALL）。どちらにも無いときは、すべての呼び出しを `INVALID_ARGUMENT`（`detail.reason: ALLOWED_DIRS_NOT_SET`、`detail.allowedDirs` は空の配列）で断る（SHALL）。

#### Scenario: 設定が無ければ断る

- **WHEN** 環境変数も設定ファイルも無いまま `validate_clauses` を呼ぶ
- **THEN** `detail.reason` は `ALLOWED_DIRS_NOT_SET`、`detail.allowedDirs` は空の配列である

#### Scenario: 設定ファイルの allowedDirs を読む

- **WHEN** 環境変数を設定せず、設定ファイルに `{"allowedDirs": ["<tmp>/work"]}` を書いて、中の PDF を `verify_integrity` に渡す
- **THEN** isError ではない

### Requirement: SPEC-VERIFY-ALLOWED-DIRS-004 設定が無いことを、起動時とクライアントへの説明で知らせる

使える項目が 1 つも無いとき、サーバーは起動を止めず（SHALL）、起動時に標準エラーへ断ることと設定の方法を書き（SHALL）、`initialize` の応答の `instructions` の先頭に `IMPORTANT — NOT CONFIGURED` で始まる文を置く（SHALL）。使える項目があるときは、この文を置かない（SHALL）。

#### Scenario: 設定が無いとき instructions の先頭で知らせる

- **WHEN** 設定が無いままサーバーを組み立てて `initialize` を受ける
- **THEN** `instructions` は `IMPORTANT — NOT CONFIGURED` で始まる

#### Scenario: 設定があれば知らせる文は無い

- **WHEN** 設定ファイルに `allowedDirs` を書いてサーバーを組み立てる
- **THEN** `instructions` に `NOT CONFIGURED` が無い
