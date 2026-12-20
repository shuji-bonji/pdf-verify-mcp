## ADDED Requirements

### Requirement: SPEC-VERIFY-VERIFY-SIGNATURES-008 範囲ごとに読める文書は、大きさの上限で断らない

`verify_signatures` は、相互参照表を組み直さずに読める文書を、SPEC-VERIFY-COMMON-ERRORS-006 の大きさの上限で断らない（SHALL）。相互参照表を組み直す文書（ISO 32000-2 Annex C）では、ファイル全体を読む前にファイルの大きさを上限と比べ、超えていれば 006 と同じ `error`・`hint`・`detail`・`next_actions` の `FILE_TOO_LARGE` で断る（SHALL）。パスの検査（SPEC-VERIFY-COMMON-ERRORS-004）は、大きさにかかわらず、中身を読む前に行う（SHALL）。

#### Scenario: 上限を超える壊れていない署名付きの PDF を検証する

- **WHEN** `PDF_VERIFY_MAX_FILE_SIZE_MB` を `1` にして、1 MiB を超える、相互参照表が壊れていない署名付きの PDF を `verify_signatures` に渡す
- **THEN** `FILE_TOO_LARGE` にならず、署名ごとの `verdict` は上限を上げて渡した場合と同じ

#### Scenario: 相互参照表を組み直す文書は上限で断る

- **WHEN** `PDF_VERIFY_MAX_FILE_SIZE_MB` を `1` にして、1 MiB を超え、`startxref` がどこも指していない PDF を `verify_signatures` に渡す
- **THEN** `code` は `FILE_TOO_LARGE`、`detail.limitBytes` は 1048576

#### Scenario: 上限を超えても、パスの検査は先に行う

- **WHEN** `PDF_VERIFY_MAX_FILE_SIZE_MB` を `1` にして、存在しないパスを `verify_signatures` に渡す
- **THEN** `code` は `DOC_NOT_FOUND`
