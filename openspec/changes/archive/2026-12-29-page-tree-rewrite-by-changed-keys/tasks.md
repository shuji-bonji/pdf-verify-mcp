# Tasks

## 1. 承認（人が判断する）

- [x] 1.1 人が `proposal.md` の front matter に `approved: YYYY-MM-DD` と `pr: N` を書く

## 2. 受入テスト

- [x] 2.1 `tests/unit/page-tree-rewrite.test.ts` を足し、いまの `src/` で 16 件が落ちることを確かめる
- [x] 2.2 `tests/helpers/signed-pdf.ts` の `appendObjectRevision` に `root` を足す

## 3. 実装

- [x] 3.1 `src/services/revision-diff.ts` で、書き直されたページ・ページツリーの節点・カタログを前の版と項目ごとに比べる
- [x] 3.2 公開版と応答を比べ、`violationAssessment` が変わる検体が無いことを確かめる
- [x] 3.3 `src/types.ts` のコメント、README（英日）、CHANGELOG の `[Unreleased]` を直す

## 4. 取り込み

- [x] 4.1 `record.md` を書き、`npx openspec archive page-tree-rewrite-by-changed-keys -y`
- [x] 4.2 `openspec validate --all`・`spec-ids check`・`spec-ids pr-scope`
