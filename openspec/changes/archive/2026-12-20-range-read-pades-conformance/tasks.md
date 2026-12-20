## 1. 前提

- [x] 1.1 提案の承認（`approved`・`pr` は人が書く）

## 2. 受入テストを先に書く

- [x] 2.1 `tests/unit/range-read-pades-conformance.test.ts` に DETECT-PADES-LEVEL-001・IDENTIFY-CONFORMANCE-001 の「大きな PDF を塊で読む」
- [x] 2.2 `tests/unit/file-size-limit.test.ts` に、2 つのツールの「上限を超えても範囲ごとに読める文書は判定する／識別する」と「相互参照表を組み直す文書は上限で断る」。COMMON-ERRORS-006 の 7 ツールの Scenario を、範囲ごとに読む 3 ツールに組み直す PDF を渡す形にする。COMMON-ERRORS-005 のテストを `verify_integrity` に替える

## 3. 実装

- [x] 3.1 `src/tools/detect-pades-level.ts`・`src/tools/identify-conformance.ts` を `parsePdfSource` に替え、判定の後に `assertUnchanged`、最後に読み口を閉じる
- [x] 3.2 README（英・日）、CHANGELOG の `## [Unreleased]`
- [x] 3.3 実装を元に戻して、受入テストが落ちることを確かめる
- [x] 3.4 300 MiB の署名付きの検体で、最大の常駐メモリーを main と比べる

## 4. 確かめる

- [x] 4.1 `npx openspec validate --all && npx spec-ids check` が通る
- [x] 4.2 `openspec archive range-read-pades-conformance --yes`。新しい capability の Purpose を書く
