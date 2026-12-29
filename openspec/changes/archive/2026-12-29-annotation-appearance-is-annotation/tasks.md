# Tasks

## 1. 承認（人が判断する）

- [x] 1.1 人が `proposal.md` の front matter に `approved: YYYY-MM-DD` と `pr: N` を書く

## 2. 受入テスト

- [x] 2.1 `tests/unit/annotation-appearance.test.ts` を足し、いまの `src/` で 006 の 2 件と 007 の 1 件が落ちることを確かめる
- [x] 2.2 `tests/helpers/signed-pdf.ts` の `appendObjectRevision` の `/Size` を直す

## 3. 実装

- [x] 3.1 `src/services/revision-diff.ts` に、注釈の `/AP` から届くオブジェクトと、ページの内容から届くオブジェクトを集める処理を足す
- [x] 3.2 公開版の pdf-writer-mcp と pyHanko で作った検体で、`violationAssessment` が `permitted` になることを確かめる
- [x] 3.3 `src/types.ts` の `DocMdpChangeClass` のコメント、README、CHANGELOG の `[Unreleased]` を直す

## 4. 取り込み

- [x] 4.1 `record.md` を書き、`npx openspec archive annotation-appearance-is-annotation -y`
- [x] 4.2 `openspec validate --all`・`spec-ids check`・`spec-ids pr-scope`
