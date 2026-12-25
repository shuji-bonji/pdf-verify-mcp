---
spec_id: VERIFY
kind: tool
introduced_by: range-read-pades-conformance
---
# detect-pades-level Specification

## Purpose
`detect_pades_level` ツールが、PAdES ベースラインのどの水準の構造に合うかを観測するときの規則を定めます。この初版には、ファイルを範囲ごとに読み、全体を 1 度に読まないことだけを書きます（0.43.0、pdf-agent-stack#74）。判定の中身は既存のテストが固定しています。

## Requirements

### Requirement: SPEC-VERIFY-DETECT-PADES-LEVEL-001 detect_pades_level はファイル全体を 1 度に読まない

`detect_pades_level` は、相互参照表を組み直さずに読める文書を、65,536 バイト以下の塊で読み、ファイル全体を 1 度に読まない（SHALL）。大きさの上限は SPEC-VERIFY-VERIFY-SIGNATURES-008 と同じに当てる（相互参照表を組み直す文書だけを、全体を読む前に `FILE_TOO_LARGE` で断る）（SHALL）。返す `levels`・`scope` は、ファイル全体を読んだ場合と同じである（SHALL）。読んでいる途中でファイルが変われば、SPEC-VERIFY-COMMON-ERRORS-007 の `FILE_CHANGED` で止める（SHALL）。

#### Scenario: 大きな署名付きの PDF を塊で読む

- **WHEN** 4 MiB を超える署名付きの PDF を `detect_pades_level` に渡す
- **THEN** 1 回に読む長さは 65,536 バイト以下で、`levels` はファイル全体を読んで判定した場合と同じ

#### Scenario: 上限を超えても範囲ごとに読める文書は判定する

- **WHEN** `PDF_VERIFY_MAX_FILE_SIZE_MB` を `1` にして、1 MiB を超える、相互参照表が壊れていない署名付きの PDF を渡す
- **THEN** `FILE_TOO_LARGE` にならず、`levels` は上限を上げて渡した場合と同じ

#### Scenario: 相互参照表を組み直す文書は上限で断る

- **WHEN** `PDF_VERIFY_MAX_FILE_SIZE_MB` を `1` にして、1 MiB を超え、`startxref` がどこも指していない PDF を渡す
- **THEN** `code` は `FILE_TOO_LARGE`、`detail.limitBytes` は 1048576

### Requirement: SPEC-VERIFY-DETECT-PADES-LEVEL-002 参照先が欠けて署名が見つからなかったときは、水準を null にする

`scope.missingObjects`（SPEC-VERIFY-COMMON-OUTPUT-004）が 1 件以上あり、署名の辞書が 1 つも見つからなかったときは、`levels` を `[]` ではなく `null` にし、`note` に、署名を探しきれなかったことを書く（SHALL）。

#### Scenario: 署名フィールドの前で切れたファイル

- **WHEN** 署名フィールドの前で切れていて `startxref` の無いファイルを `detect_pades_level` に渡す
- **THEN** `levels` は `null`、`note` が空でない文字列

#### Scenario: 壊れていない無署名の文書は今までどおり

- **WHEN** 壊れていない無署名の文書を渡す
- **THEN** `levels` は `[]`

### Requirement: SPEC-VERIFY-DETECT-PADES-LEVEL-003 最後の %%EOF の後ろにオブジェクトがあり、署名が見つからなかったときは、levels を null にする

`scope.afterEof.objects`（SPEC-VERIFY-COMMON-OUTPUT-006）が 1 以上で、署名の辞書が 1 つも見つからなかったときは、`levels` を `[]` ではなく `null` にし、`note` に、最後の `%%EOF` の後ろにオブジェクトの定義があり、署名を探しきれなかったことを書く（SHALL）。

#### Scenario: 署名を足した増分の途中で切れたファイル

- **WHEN** 無署名の文書に署名を増分更新で足し、足した分の途中で切って渡す
- **THEN** `levels` は `null`、`note` に `scope.afterEof` がある

#### Scenario: 壊れていない無署名の文書は今までどおり

- **WHEN** 壊れていない無署名の文書を渡す
- **THEN** `levels` は `[]`
