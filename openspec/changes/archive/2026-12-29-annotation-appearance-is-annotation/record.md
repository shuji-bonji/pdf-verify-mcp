# record: annotation-appearance-is-annotation

書式は PDF family の計画（pdf-agent-stack `docs/specs/31`）§8 です。時刻は JST です。

| 項目 | 記録 |
| --- | --- |
| 版 | pdf-verify-mcp 0.48.1 の次（minor の案）/ Claude Code（モデル claude-fable-5-2）/ 2026-12-29 |
| きっかけ | Grok Build による試用の所見 G-18（#96）。P=3 の認証署名の文書に pdf-writer-mcp の `add_annotation` で注釈を足すと、`verify_integrity` が `violated` を返した |
| PR の切り方 | 1 本（#101）。提案 → 承認 → 受入テスト → 実装 → archive |
| 人が判断した箇所 | `proposal.md` の 5 点（案 A、Widget を含めない、外観ストリームだけの書き直しは `content` のまま、最後の増分の後の文書も調べる、版）を、提案のとおりで承認（`approved`・`pr` の記入） |
| 仕様と実装のずれ | 0 件 |
| エージェントが仕様に無い振る舞いを実装した件数 | 0 件 |
| 実装 | `src/services/revision-diff.ts`。`reachableFrom`（参照をたどる）、`appearanceObjectNumbers`（書き直された Widget 以外の注釈の `/AP` から届く番号）、`pageContentObjectNumbers`（ページツリーの節点の `/Contents`・`/Resources` から届く番号）。ページの側は、候補があるときだけ読む |
| テスト | `tests/unit/annotation-appearance.test.ts` に 12 件。変更前の `src/` では 3 件（006 の 2 件、007 の「最後まで読めない」）が落ち、変更後は全件が通る。残りの 9 件は、変更の前後で `violated`・`content` のままであることを固定する |
| 実物での確認 | pyHanko の P=3 の認証署名 + pdf-writer-mcp 0.43.2 の `add_annotation`。0.48.1 は `violated`（obj 14 XObject/Form が `content`）、変更後は `permitted`（同じオブジェクトが `annotation`） |
| 検体の誤り | `tests/helpers/signed-pdf.ts` の `appendObjectRevision` が、trailer の `/Size` を「この増分の最大の番号 + 1」にしていた。番号の小さいオブジェクトだけを書き直す増分を重ねると、前の版の署名が読めなくなった。前の版の `/Size` より小さくしないよう直した |
| 条文 | ISO 32000-2 Table 257・§12.5.5 の原文は、この変更では読み直していない（クラウドの環境に仕様書の PDF が無い） |
| 対象の外に残したもの | Widget の外観（#99）、ページの辞書の `/Contents`・`/Resources` の差し替え（#100）、オブジェクトストリームの中の注釈の辞書、`/Type` の無い注釈の辞書 |
| 承認の後に分かったこと | タグ付きの文書では、writer の `add_annotation` が構造木（StructTreeRoot、Document の構造要素、親ツリー、`Annot` の構造要素、`OBJR`）も書き直す。これらは 008 のとおり `content` のままなので、タグ付きの P=3 の文書への注釈の追加は、この変更の後も `violated`（pdf-writer-mcp#106。受入テストを 1 件足した）。#96 の再現はタグの無い文書だった。pyHanko 0.38.2 が同じ増分を `docmdp_ok: False` にするのは、既定の差分の規則がフォーム以外の注釈を扱わないためで、タグの無い文書でも同じ結果になる |
| CI の一覧 | check・typecheck・build・test・`openspec validate --all`・`spec-ids check`・`spec-ids pr-scope` |
