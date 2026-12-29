# record: trailer-changes-in-revision-diff

書式は PDF family の計画（pdf-agent-stack `docs/specs/31`）§8 です。時刻は JST です。

| 項目 | 記録 |
| --- | --- |
| 版 | pdf-verify-mcp 0.50.0 の次（minor の案）/ Claude Code（モデル claude-fable-5-2）/ 2026-12-29 |
| きっかけ | #100 の調査で、trailer の `/Root` を書き直されていない別のカタログに向け直した増分が、変更の一覧に出ないと見込んだ（#103）。再現すると、同じ増分に `/Producer`・`/ModDate` の辞書を 1 つ足しただけで `permitted` になった |
| PR の切り方 | 1 本（#105）。提案 → 承認 → 受入テスト → 実装 → archive |
| 人が判断した箇所 | `proposal.md` の 6 点（報告する項目は `/Root`・`/Info`・`/Encrypt`、`/Info` は `housekeeping`、`/Encrypt` は `content`、trailer に `/Root` が無い増分は `unknown`、項目の名前と形、版）を、提案のとおりで承認（`approved`・`pr` の記入） |
| 仕様と実装のずれ | 0 件 |
| エージェントが仕様に無い振る舞いを実装した件数 | 0 件 |
| 実装 | `src/services/revision-diff.ts` の `trailerChangesOf` が、リビジョンごとに前の trailer と値を比べる。`/Root` は `classifyTreeObject`（011 の規則）に前のカタログと今のカタログを渡す。`src/services/verification-service.ts` の `assessDocMdp` が、証明署名より後の `trailerChanges` をオブジェクトの変更と同じ規則で読む。`src/utils/formatter.ts` に 1 行 |
| テスト | `tests/unit/trailer-changes.test.ts` に 14 件。変更前の `src/` では 13 件が落ちる（落ちない 1 件は、何も変わっていない増分が `indeterminate` のままであることを固定する）。変更後は全 547 件が通る |
| 実物での確認 | pyHanko 0.38.2 の P=2 の認証署名を付けたカタログ 2 つの PDF で、`/Root` の向け直しが `violated` になる。公開版 0.50.0 と `verify_integrity` の JSON を比べ、プロジェクトの検体 52 個と normativepdf のコーパス 2,914 個（リビジョン 2 つ以上は 171 個）で、`trailerChanges` を除いた応答はすべて同じ。コーパスの `trailerChanges` は 125 個・154 件で、すべて `/Info` の参照先の変化 |
| 試作で直したこと | trailer に `/Encrypt` を足した検体は、鍵を導けず署名を読めないので `certification` が `null` になる。受入テストは `trailerChanges` の分類だけを見る形にした |
| 条文 | §12.8.2.2・Table 257 は、同じ日に別の作業（pdf-writer-mcp#101）が pdf-spec-mcp 0.15.0 で読んだ結果を使った（trailer の語は無い）。§7.5.5 Table 15・§7.5.6 の原文は読んでいない |
| 対象の外に残したもの | `/ID` の変化。P=1 の文書（DSS か文書タイムスタンプの有無だけで決めている）。認証署名の無い文書の `evaluate_policy` の規則。`/Encrypt` が指す辞書そのものの書き直し。Widget の外観（#99） |
| CI の一覧 | check・typecheck・build・test・`openspec validate --all`・`spec-ids check`・`spec-ids pr-scope` |
