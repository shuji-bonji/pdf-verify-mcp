---
spec_id: VERIFY
kind: tool
introduced_by: camel-case-arguments
---
# argument-names Specification

## Purpose
すべてのツールの引数の名前の書き方（camelCase）と、0.37.0 までの名前（snake_case）から移るあいだの扱いを定めます。0.38.0 は旧名も受け付けて応答と stderr に印を出し、0.39.0 で旧名を断ります。応答の項目の名前（`file_path` など）は、ここでは定めません。

## Requirements

### Requirement: SPEC-VERIFY-ARGUMENT-NAMES-001 引数の名前は camelCase で書く

ツールの引数の名前は camelCase で書き、`tools/list` の `inputSchema` には新しい名前だけを出す（SHALL）。単語が 1 つの引数（`password`・`policy` など）は変えない（SHALL）。0.37.0 までの 4 つの名前は、`filePath`・`responseFormat`・`checkRevocation`・`revocationFreshness` にする（SHALL）。

#### Scenario: tools/list に snake_case の引数が無い

- **WHEN** サーバーに `tools/list` を送る
- **THEN** どのツールの `inputSchema.properties` のキーにも `_` が無く、`verify_signatures` には `filePath`・`responseFormat`・`checkRevocation`・`revocationFreshness` がある

#### Scenario: 新しい名前で呼べる

- **WHEN** 署名付きの検体を `verify_integrity` に `filePath` と `responseFormat: "json"` で渡す
- **THEN** エラーにならず、JSON の最初の項目 `file_path` は渡したパスと同じ

### Requirement: SPEC-VERIFY-ARGUMENT-NAMES-002 0.37.0 までの名前だけを渡されたときは、新しい名前として受け付けて印を出す

0.37.0 までの名前（001 の元の名前）だけを渡されたときは、新しい名前に渡されたものとして扱う（SHALL）。応答の `content` の最後に text の項目を 1 つ足し、旧名と新しい名前と、次の minor の版から旧名を受け付けないことを英語で書く（SHALL）。最初の項目（本文）は変えない（SHALL）。stderr に、ツール名と旧名を 1 行で書く（SHALL）。

#### Scenario: 旧名で呼ぶと結果は同じで、最後の項目に新しい名前がある

- **WHEN** 署名付きの検体を `verify_integrity` に `file_path` と `response_format: "json"` で渡す
- **THEN** 最初の項目は新しい名前で呼んだときと同じ JSON で、最後の text の項目に `file_path`・`filePath`・`response_format`・`responseFormat` がある

#### Scenario: 新しい名前で呼んだときは項目を足さない

- **WHEN** 署名付きの検体を `verify_integrity` に `filePath` で渡す
- **THEN** `content` は 1 項目だけ

### Requirement: SPEC-VERIFY-ARGUMENT-NAMES-003 新しい名前と旧名を両方渡されたときは、値が同じなら受け付け、違えば断る

新しい名前と旧名を両方渡され、値が同じときは、002 と同じく受け付けて印を出す（SHALL）。値が違うときは、ファイルを開かずに `INVALID_ARGUMENT`（`retryable: true`）で断り、`detail.reason` に `CONFLICTING_ARGUMENTS`、`detail.argument` に新しい名前、`detail.legacyArgument` に旧名を書く（SHALL）。

#### Scenario: 値が違えば CONFLICTING_ARGUMENTS で断る

- **WHEN** `verify_integrity` に `filePath` と、別のファイルを指す `file_path` を渡す
- **THEN** `code` は `INVALID_ARGUMENT`、`detail.reason` は `CONFLICTING_ARGUMENTS`、`detail.argument` は `filePath`、`detail.legacyArgument` は `file_path`

#### Scenario: 値が同じなら受け付ける

- **WHEN** `verify_integrity` に、同じパスを `filePath` と `file_path` の両方で渡す
- **THEN** エラーにならず、最後の text の項目に `file_path` と `filePath` がある

### Requirement: SPEC-VERIFY-ARGUMENT-NAMES-004 エラーと案内の文は、旧名で呼ばれたときも新しい名前を書く

エラーの `detail.argument` と `next_actions[].example` のキーに書く引数の名前は、旧名で呼ばれたときも新しい名前にする（SHALL）。

#### Scenario: 旧名で呼んでも detail.argument は新しい名前

- **WHEN** 読んでよい場所の外の絶対パスを、`verify_integrity` に `file_path` で渡す
- **THEN** `detail.reason` は `OUTSIDE_LOCATIONS`、`detail.argument` は `filePath`
