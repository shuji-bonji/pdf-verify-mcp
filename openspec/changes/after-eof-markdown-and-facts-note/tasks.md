# Tasks

## 1. 承認（人が判断する）

- [ ] 1.1 人が `proposal.md` の front matter に `approved: YYYY-MM-DD` と `pr: N` を書く

## 2. 受入テスト

- [x] 2.1 手元で書き、いまの `src/` で通ること、該当の実装を外すと落ちることを確かめる（承認の前）
- [ ] 2.2 `tests/unit/objects-after-eof.test.ts` に COMMON-OUTPUT-008・EVALUATE-POLICY-007 の Scenario を足す

## 3. 実装

- [ ] 3.1 `src/` は変えない。CHANGELOG の `[Unreleased]` に、仕様とテストを足したことを書く

## 4. 取り込み

- [ ] 4.1 `record.md` を書き、`npx openspec archive after-eof-markdown-and-facts-note -y`
- [ ] 4.2 `openspec validate --all`・`spec-ids check`・`spec-ids pr-scope`
