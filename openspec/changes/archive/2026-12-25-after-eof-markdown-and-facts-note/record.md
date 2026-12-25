# record: after-eof-markdown-and-facts-note

書式は PDF family の計画（pdf-agent-stack `docs/specs/31`）§8 です。時刻は JST です。

| 項目 | 記録 |
| --- | --- |
| 版 | pdf-verify-mcp 0.48.0（`src/` を変えないので、版は上げない案）/ Claude Code（モデル claude-fable-5-2）/ 2026-12-26 |
| きっかけ | 変更 `objects-after-eof`（#93、0.48.0）に、仕様に書いていない動作が 2 つ入っていた。人から、仕様に書くよう依頼があった |
| PR の切り方 | 1 本（#94）。提案 → 承認 → 受入テスト → archive |
| 人が判断した箇所 | (1) 仕様に無い動作は仕様に書く。(2) 提案の 3 点（新しい ID で足す・markdown は語句で固定する・公開は要らない）は案のまま承認。(3) `approved`・`pr` の記入 |
| 仕様と実装のずれ | 0 件（この変更で、#93 の 2 件のずれを要求にした） |
| エージェントが仕様に無い振る舞いを実装した件数 | 0 件。`src/` は変えていない |
| テスト | `tests/unit/objects-after-eof.test.ts` に 25 件（COMMON-OUTPUT-008 が 7 ツール × 3 場合の 21 件、EVALUATE-POLICY-007 が 4 件）。いまの `src/` で全部通る。markdown の行と `facts.note` の実装を外すと、提案の時点の 24 件のうち 15 件が落ちた |
| 対象の外に残したもの | `evaluate_policy` の markdown は、署名が見つかったときの `facts.note` を本文に出さない |
| CI の一覧 | check・typecheck・build・test・`openspec validate --all`・`spec-ids check`・`spec-ids pr-scope` |
