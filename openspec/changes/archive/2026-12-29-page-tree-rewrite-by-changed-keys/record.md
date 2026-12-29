# record: page-tree-rewrite-by-changed-keys

書式は PDF family の計画（pdf-agent-stack `docs/specs/31`）§8 です。時刻は JST です。

| 項目 | 記録 |
| --- | --- |
| 版 | pdf-verify-mcp 0.49.0 の次（minor の案）/ Claude Code（モデル claude-fable-5-2）/ 2026-12-29 |
| きっかけ | #96 の調査で、ページの辞書だけを書き直して `/Contents`・`/Resources` を前からあるオブジェクトに向け直した増分が `permitted` になるのを見つけた（#100） |
| PR の切り方 | 1 本（#102）。提案 → 承認 → 受入テスト → 実装 → archive |
| 人が判断した箇所 | `proposal.md` の 6 点（ページのほかの項目・ページツリー・カタログも入れる、ページで許す項目は `/Annots`・`/Tabs`、カタログで許す項目、`/Kids`・`/Count` と足されたページは `unknown`、暗号化した文書の後退を受け入れる、版）を、提案のとおりで承認（`approved`・`pr` の記入） |
| 仕様と実装のずれ | 0 件 |
| エージェントが仕様に無い振る舞いを実装した件数 | 0 件 |
| 実装 | `src/services/revision-diff.ts`。増分ごとに、前の版の文書（`previousView`）と今の版の文書でオブジェクトを読み、`changedKeys` が値を 1 つの書き方に直して比べる。`classifyTreeObject` が変わった項目から `changeClass` と `role` を決める。DSS から届くオブジェクトの分類（003）が先、注釈の外観（006）は後 |
| テスト | `tests/unit/page-tree-rewrite.test.ts` に 21 件。変更前の `src/` では 16 件が落ち、変更後は全 533 件が通る。落ちない 5 件は、変更の前後で `housekeeping` のままであることを固定する |
| 実物での確認 | 検体 55 個（pyHanko の認証署名・承認署名、pdf-writer-mcp の増分、切れた PDF、暗号化した PDF）で、公開版 0.49.0 と `verify_integrity` の JSON を比べた。50 個は同一。5 個（暗号化 + 相互参照ストリーム）は、ページの書き直しが `housekeeping` から `unknown` になった。`violationAssessment` が変わった検体は無い |
| 試作で直したこと | (1) pyHanko の認証署名はカタログに `/Perms` を足すので、前の版に無かった `/Perms` の追加を許す項目に入れた。(2) 値を書かれたとおりに比べると `612` と `612.0` が別の値になるので、数は値で比べる |
| 条文 | ISO 32000-2 Table 257、ページの項目の表、カタログの項目の表の原文は、この変更では読み直していない（クラウドの環境に仕様書の PDF が無い） |
| 対象の外に残したもの | trailer の `/Root` を、書き直されていない別のカタログに向け直した場合（#103）。間接参照の `/Resources` の辞書・`/Annots` の配列だけの書き直し。`/Annots` から注釈が外されたことの判定。暗号化した文書を復号してから比べること |
| CI の一覧 | check・typecheck・build・test・`openspec validate --all`・`spec-ids check`・`spec-ids pr-scope` |
