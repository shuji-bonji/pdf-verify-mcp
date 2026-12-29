# Tasks

## 1. 承認（人が判断する）

- [x] 1.1 人が `proposal.md` の front matter に `approved: YYYY-MM-DD` と `pr: N` を書く

## 2. 受入テスト

- [x] 2.1 `tests/unit/field-appearance.test.ts` を足し、いまの `src/` で 4 件が落ちることを確かめる
- [x] 2.2 条件を外した `src/` で、対象にしないもののテストが落ちることを確かめる

## 3. 実装

- [x] 3.1 `src/services/revision-diff.ts` で、署名か記入をした Widget の `/AP` から届く、その増分が足したオブジェクトを `form-fill` にする
- [x] 3.2 公開版と応答を比べ、`violationAssessment` が変わるのが意図した検体だけであることを確かめる
- [x] 3.3 `src/types.ts` のコメント、`src/tools/verify-integrity.ts` の説明文、README（英日）、CHANGELOG の `[Unreleased]` を直す

## 4. 取り込み

- [x] 4.1 `record.md` を書き、`npx openspec archive field-appearance-is-form-fill -y`
- [x] 4.2 `openspec validate --all`・`spec-ids check`・`spec-ids pr-scope`
