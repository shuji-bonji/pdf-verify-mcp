## 1. 前提

- [x] 1.1 提案の承認（`approved`・`pr` は人が書く）

## 2. 受入テストを先に書く

- [x] 2.1 `tests/unit/file-size-limit.test.ts` に COMMON-ERRORS-008 の Scenario 4 件（allowLargeFile で処理する・無ければ allow_large_file を先に案内する・承諾を持ち越さない・基準以下には largeFile を置かない）と、markdown の 1 行・7 ツール・範囲ごとに読むツールの組み直しのテスト
- [x] 2.2 同じファイルに COMMON-ERRORS-009 の Scenario 3 件（天井を超えると断る・既定 1 GiB・基準より小さい天井は基準）と、案内された天井で通る・範囲ごとに読むツールも組み直す前に断る・正の数でない値は既定のテスト
- [x] 2.3 006 と VERIFY-SIGNATURES-008 の既存テストを、`detail.ceilingBytes` と `next_actions` の順（`allow_large_file` → `raise_size_limit`）に合わせる。`registry.test.ts` の引数の一覧に `allowLargeFile` を足す

## 3. 実装

- [x] 3.1 `src/services/large-file.ts`（1 回の呼び出しの承諾と、処理した大きさを AsyncLocalStorage に持つ）
- [x] 3.2 `src/constants.ts` に天井の環境変数と `maxFileSizeCeilingBytes()`、`src/utils/error-handler.ts` の `checkFileSize` を 2 段に、`overCeilingError` を足す
- [x] 3.3 `src/services/file-byte-source.ts` は作ったときの承諾を持ち、全体を読む直前に同じ検査をする
- [x] 3.4 `src/schemas/common.ts` に `allowLargeFile`、`src/tools/index.ts` で承諾の範囲を作り、応答に `largeFile`（JSON）と 1 行（markdown）を足す
- [x] 3.5 README（英・日）、CHANGELOG の `## [Unreleased]`
- [x] 3.6 実装を元に戻して、受入テストが落ちることを確かめる

## 4. 確かめる

- [x] 4.1 `npx openspec validate --all && npx spec-ids check` が通る
- [x] 4.2 `openspec archive two-stage-size-limit --yes`
