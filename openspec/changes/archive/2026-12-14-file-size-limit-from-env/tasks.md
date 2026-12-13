## 1. 前提

- [x] 1.1 提案の承認（`approved`・`pr` は人が書く）。「人が判断すること」の 3・4

## 2. 受入テストを先に書く

- [x] 2.1 1 MiB を超える PDF と、1,048,577 バイトの PDF を作る
- [x] 2.2 SPEC-VERIFY-COMMON-ERRORS-006 の 6 件と 005 の 1 件を書き、落ちることを確かめる

## 3. 実装

- [x] 3.1 `src/constants.ts` の `MAX_FILE_SIZE` を、環境変数を読む関数にする（既定 200 MiB）
- [x] 3.2 `src/utils/error-handler.ts` の `FILE_TOO_LARGE`（文・`hint`・`next_actions`・`detail`）と `retryable` の表
- [x] 3.3 README（英・日）の環境変数の表・エラーの表・メモリーの目安、CHANGELOG
- [x] 3.4 実装を元に戻して、受入テストが落ちることを確かめる

## 4. 確かめる

- [x] 4.1 `tools/list` が変わらないこと
- [x] 4.2 CI と同じ一覧、`openspec validate --all`、`spec-ids check`
- [x] 4.3 `openspec archive file-size-limit-from-env --yes`（実装の PR で）
