# record: revision-history-line-cause

書式は PDF family の計画（pdf-agent-stack `docs/specs/31`）§8 です。時刻は JST です。

| 項目 | 記録 |
| --- | --- |
| 版 | pdf-verify-mcp 0.48.0 の次（patch の案）/ Claude Code（モデル claude-fable-5-2）/ 2026-12-26 |
| きっかけ | 公開版 0.48.0 で、増分更新の途中で切れた PDF を pdf-trust の手順どおりに監査し、`verify_integrity` の markdown の `Revision history` の行が、当てはまらない理由（最後の `startxref` が読めなかった）を書いているのを見つけた |
| PR の切り方 | 1 本（#95）。提案 → 承認 → 受入テスト → 実装 → archive |
| 人が判断した箇所 | (1) 原因を消して端だけを書くのではなく、原因を実際の状態に合わせて書き分ける（#95 のコメント）。(2) `approved`・`pr` の記入 |
| 仕様と実装のずれ | 0 件 |
| エージェントが仕様に無い振る舞いを実装した件数 | 0 件 |
| 実装 | `src/utils/formatter.ts` の `revisionChainLine` に `scope` を渡し、`newestMissingReason` が理由の文を選ぶ。`scope.afterEof.objects` が 0（または `afterEof` が `null`）のときは今までの文のまま |
| テスト | `tests/unit/objects-after-eof.test.ts` に 3 件。変更前の `src/` では「増分更新の途中で切れたファイル」の 1 件が落ち、変更後は 58 件が通る。`startxref` が読めない検体は `appendIncrementalUpdate`（`startxref 0` の増分）で作る |
| 対象の外に残したもの | markdown の `scope` の節の「chain complete」と `Revision history: **PARTIAL**` が並ぶこと（2 つは別の項目） |
| CI の一覧 | check・typecheck・build・test・`openspec validate --all`・`spec-ids check`・`spec-ids pr-scope` |
