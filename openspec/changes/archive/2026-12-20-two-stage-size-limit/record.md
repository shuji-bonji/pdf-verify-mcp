# 記録: two-stage-size-limit

- 版: 実装の時点で pdf-verify-mcp 0.42.0（main `41b9147`）。範囲読みの #79（0.43.0 の案、未マージ）の上に積んだ。版は proposal の案どおり 0.44.0（リリース時に決める）
- きっかけ: pdf-agent-stack#74 の最後の段（引数の方法と天井）。仕様 PR は #78（2026-12-20 承認・マージ）。elicitation は本人が 2026-12-20 13:26 JST に後回しを選んだ
- 受入テスト: `tests/unit/file-size-limit.test.ts` の COMMON-ERRORS-008 の 8 件（Scenario 4 件・markdown の 1 行・7 ツール・範囲ごとに読むツールの組み直し・範囲ごとに読めた文書には largeFile を置かない）と COMMON-ERRORS-009 の 6 件（Scenario 3 件・案内された天井で通る・範囲ごとに読むツールも組み直す前に断る・正の数でない値は既定）
- 実装を外して（`src/` を変更前に戻して）落ちることを確かめた: 上の 14 件はすべて落ちる。ほかに、006 と VERIFY-SIGNATURES-008 の既存テストを新しい `detail`・`next_actions` に合わせた 3 件と、`registry.test.ts` の引数の一覧 7 件も落ちる（合計 24 件）
- 既存の要求の文: SPEC-VERIFY-COMMON-ERRORS-006 の Scenario は `detail` を `sizeBytes`・`limitBytes`・`envVar` の 3 項目、`next_actions` を `raise_size_limit` と書いている。この変更は 006 を MODIFIED にせず、008 が `detail.ceilingBytes` と `allow_large_file` を先に置くことを足した。006 のテストは 008 に合わせて直した（006 の文は 008 と矛盾しない範囲で読む）
- 実装の形: 承諾と、処理した大きさは `src/services/large-file.ts` の AsyncLocalStorage に 1 回の呼び出しごとに持つ。大きさの検査は `checkFileSize` 1 か所（全体を読むツールは `assertReadablePdf`、範囲ごとに読むツールは `FileByteSource` が全体を読む直前）。読み口は作ったときの承諾を持つ。`evaluate_policy` は 1 つの `allowLargeFile` で署名・完全性・適合のすべてに当てる（proposal の判断 3）
- 仕様と実装のずれ: 無し
- 測定: していない（処理の経路は 0.42.0 で上限を上げたときと同じ。メモリーは README の 0.36.2 の表のとおりファイルの大きさとともに増える）
