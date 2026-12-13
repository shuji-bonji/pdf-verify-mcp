# 記録: file-size-limit-from-env

- 版: 提案の時点で pdf-verify-mcp 0.36.2（main `2c76fb7`）
- きっかけ: pdf-agent-stack#67（3 サーバーの `FILE_TOO_LARGE` をそろえる）。規約は pdf-agent-stack の `docs/specs/06` §2.3（2026-12-13 の追記）
- 人が判断した箇所（2026-12-13）: `detail` の項目名は camelCase。上限は環境変数で変えられるようにする。既定は 3 サーバーでそろえて 200 MiB（メモリーの測定を見たうえで）。環境変数の名前は `PDF_VERIFY_MAX_FILE_SIZE_MB`
- 提案を書く前に測ったこと: proposal.md の「測ったこと」
- 仕様の確認: この変更は上限の値とエラーの形だけで、PDF の条文に当たる点は無い。上限が PDF の形式の制限でないこと（ISO 32000-2 Annex C）は、`hint` に書く
