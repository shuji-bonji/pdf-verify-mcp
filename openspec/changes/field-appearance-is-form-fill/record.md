# record: field-appearance-is-form-fill

書式は PDF family の計画（pdf-agent-stack `docs/specs/31`）§8 です。時刻は JST です。

| 項目 | 記録 |
| --- | --- |
| 版 | pdf-verify-mcp 0.51.0 の次（minor の案。提案の時点では 0.50.0 の次で、途中で 0.51.0 が出た）/ Claude Code（モデル claude-fable-5-2）/ 2026-12-29 |
| きっかけ | #96 の調査で、P=2 の認証署名の後に見える署名を足すと `violated` になるのを見つけた（#99）。#96 の直し方を Widget に広げると、署名済みの署名フィールドの外観の差し替えが `permitted` になるので、条件を決めてから直すことにした |
| PR の切り方 | 1 本（#106）。提案 → 承認 → 受入テスト → 実装 → archive |
| 人が判断した箇所 | `proposal.md` の 6 点（認証の後に足した見える署名フィールドを `permitted` にする、記入も入れる、前からある Widget で変わってよい項目は `/AP`・`/AS`・`/V`・`/M`、署名の辞書は形だけを見る、参照されないオブジェクトは扱わない、版）を、提案のとおりで承認（`approved`・`pr` の記入） |
| 仕様と実装のずれ | 0 件 |
| エージェントが仕様に無い振る舞いを実装した件数 | 0 件 |
| 実装 | `src/services/revision-diff.ts`。`isSignedOrFilledWidget` が、その増分が書いた Widget を前の版と今の版で読み、署名か記入に当たるかを決める（`/FT`・`/V` は `/Parent` をたどって継承を読む）。当たる Widget の `/AP` から届く、その増分が足したオブジェクトを `form-fill` にする。当たらない Widget の `/AP` からも届くもの、Widget 以外の注釈の `/AP` からも届くもの（006）、ページの内容からも届くもの（007）は外す |
| テスト | `tests/unit/field-appearance.test.ts` に 14 件。変更前の `src/` では 4 件が落ちる。残りの 10 件は対象にしないものの確認で、条件を外した `src/`（どの Widget も当たるとし、足したオブジェクトに限らない）では 7 件が落ちる。変更後は全 561 件が通る |
| 実物での確認 | pyHanko 0.38.2 の P=2 の認証署名の後に、見える承認署名を新しいフィールドに足した検体と、認証の前から置いた空のフィールドに署名した検体が、`violated` から `permitted` になる。公開版 0.50.0 と比べ、検体 58 個で `violationAssessment` が変わったのはこの 2 個だけ |
| 試作で分かったこと | pyHanko で `append_signature_field` の後に同じ書き手で署名すると、最初に書かれた空の外観ストリームが参照されないまま増分に残る。これは `content` のままで `violated`（008 の「どの注釈からも参照されない Form」）。`sign_pdf` にフィールドの仕様を渡す書き方では残らない |
| 条文 | §12.8.2.2・Table 257 は、同じ日に別の作業（pdf-writer-mcp#101）が pdf-spec-mcp 0.15.0 で読んだ結果を使った（外観ストリームの語は無い）。§12.7・§12.5.5 の原文は読んでいない |
| 対象の外に残したもの | 参照されないオブジェクト。Widget を書き直さずに外観ストリームの番号を使い回す書き手。タグ付きの文書で署名に伴って構造木を書き直す書き手（pdf-writer-mcp#106）。新しい見える署名フィールドの `/Rect` の大きさ |
| CI の一覧 | check・typecheck・build・test・`openspec validate --all`・`spec-ids check`・`spec-ids pr-scope` |
