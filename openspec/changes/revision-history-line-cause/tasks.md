# Tasks

## 1. 承認（人が判断する）

- [ ] 1.1 人が `proposal.md` の front matter に `approved: YYYY-MM-DD` と `pr: N` を書く

## 2. 受入テスト

- [ ] 2.1 `tests/unit/objects-after-eof.test.ts` に VERIFY-INTEGRITY-005 の Scenario を足し、いまの `src/` で「増分更新の途中で切れたファイル」が落ちることを確かめる

## 3. 実装

- [ ] 3.1 `src/utils/formatter.ts` の `revisionChainLine` に `scope` を渡し、理由の文を選ぶ
- [ ] 3.2 CHANGELOG の `[Unreleased]` に書く

## 4. 取り込み

- [ ] 4.1 `record.md` を書き、`npx openspec archive revision-history-line-cause -y`
- [ ] 4.2 `openspec validate --all`・`spec-ids check`・`spec-ids pr-scope`
