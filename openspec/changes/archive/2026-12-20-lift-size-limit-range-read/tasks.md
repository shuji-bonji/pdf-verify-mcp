## 1. 前提

- [x] 1.1 提案の承認（`approved`・`pr` は人が書く）

## 2. 受入テストを先に書く

- [x] 2.1 VERIFY-SIGNATURES-008 の 3 つの Scenario と、COMMON-ERRORS-006 の Scenario の替えた例（`verify_integrity`・相互参照表を組み直す文書）をテストにする。main の実装で落ちることを確かめる

## 3. 実装

- [x] 3.1 `assertReadablePdf` に、パスだけを確かめて大きさを比べない形（`sizeLimit: false`）を足す
- [x] 3.2 `FileByteSource` に `wholeReadLimit` を足す。上限より長い範囲を 1 度に求められたら `FILE_TOO_LARGE` を `failure` に残して投げる
- [x] 3.3 `parsePdfSource` は `sizeLimit: false` でパスを確かめ、上限を `wholeReadLimit` として読み口に渡す
- [x] 3.4 README（英・日）・CHANGELOG の `## [Unreleased]`

## 4. 確かめる

- [x] 4.1 既存のテストがすべて通る
- [x] 4.2 上限を超える署名付きの検体で、最大の常駐メモリーを測る（record.md）
- [x] 4.3 `npx openspec validate --all --strict && npx spec-ids check`
- [x] 4.4 `openspec archive lift-size-limit-range-read --yes`
