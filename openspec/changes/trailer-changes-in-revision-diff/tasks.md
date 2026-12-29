# Tasks

## 1. 承認（人が判断する）

- [ ] 1.1 人が `proposal.md` の front matter に `approved: YYYY-MM-DD` と `pr: N` を書く

## 2. 受入テスト

- [ ] 2.1 `tests/unit/trailer-changes.test.ts` を足し、いまの `src/` で落ちることを確かめる
- [ ] 2.2 `tests/helpers/signed-pdf.ts` の `appendObjectRevision` に `trailer` を足す

## 3. 実装

- [ ] 3.1 `src/services/revision-diff.ts` で、リビジョンごとに trailer の `/Root`・`/Info`・`/Encrypt` を前のリビジョンと比べる
- [ ] 3.2 `src/services/verification-service.ts` の `assessDocMdp` が `trailerChanges` を読む
- [ ] 3.3 `src/utils/formatter.ts` に trailer の変化の行を足す
- [ ] 3.4 公開版と応答を比べ、`trailerChanges` を除いて変わる検体が無いことを確かめる
- [ ] 3.5 `src/tools/verify-integrity.ts` の説明文、`src/types.ts` のコメント、README（英日）、CHANGELOG の `[Unreleased]` を直す

## 4. 取り込み

- [ ] 4.1 `record.md` を書き、`npx openspec archive trailer-changes-in-revision-diff -y`
- [ ] 4.2 `openspec validate --all`・`spec-ids check`・`spec-ids pr-scope`
