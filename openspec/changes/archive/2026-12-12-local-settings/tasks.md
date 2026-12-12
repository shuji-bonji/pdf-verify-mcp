# Tasks

## 0. 前提

- [x] 0.1 方針は人が決めている（2026-12-12。読める場所の設定は必須、設定ファイルのキーは 3 サーバーで共有、版は 0.36.0）。ブランチは `fix/local-settings`
- [x] 0.2 同日、人が場所の決め方を改めた（第 2 版。s1000d-stack にそろえ、`allowedDirs` をやめて入力の置き場所 `PDF_INPUT_DIRS`・`inputDirs` と出力先 `PDF_OUTPUT_DIR`・`outputDir` に分ける。相対パスはこの 2 つを基準に解決する。pdf-writer-mcp 0.34.0 の `allowedDirs` は読み替えず警告だけ出す）

## 1. 受入テスト

- [x] 1.1 `tests/unit/local-settings.test.ts` を足す。名前を「SPEC-VERIFY-<機能>-<3 桁> <Scenario 名>」で始める。ツールは McpServer に登録した実物を in-memory の transport で呼ぶ
- [x] 1.2 検査を外した `src/` で落ちることを確かめる（場所の判定を外すと 6 件、IP アドレスの判定を外すと 2 件が落ちた）

## 2. 実装

- [x] 2.1 `src/services/local-config.ts`（環境変数と設定ファイルの読み方）と `src/services/locations.ts`（reader・writer と同じファイル）を足し、ツールの入口で相対パスを解決し、`assertReadablePdf` からも呼ぶ。`instructions` の先頭と起動時の標準エラーで知らせる
- [x] 2.2 `trust_anchors`・`trusted_ocsp_responders` を inputSchema から外し、`trust-store.ts` が環境変数と設定ファイルから読む
- [x] 2.3 `src/services/destination-check.ts`（reader 0.34.0 の写し）と `src/services/revocation-fetch.ts`（undici、転送を自分で追う、応答の上限）を足し、`revocation.ts` の取得を置き換える
- [x] 2.4 テストの準備（`tests/helpers/locations-setup.ts`）で一時ディレクトリとリポジトリを入力の置き場所にする。127.0.0.1 のテスト用サーバーを使う 2 つのテストで `PDF_VERIFY_PRIVATE_HOSTS` を設定する。`registry.test.ts` の引数の一覧から 2 つを外す
- [x] 2.5 README（英語・日本語）、`SECURITY.md`、CHANGELOG

## 3. 確認

- [x] 3.1 CI の一覧（check:engines・check・typecheck・test・build・check:public-types）と `openspec validate --all`・`spec-ids check` が終了コード 0
- [x] 3.2 人が proposal.md に `approved` と `pr` を書き、`openspec archive local-settings` の commit を足す
- [ ] 3.3 `npm version minor`（0.36.0）、署名、push、タグ、公開は人が行う
