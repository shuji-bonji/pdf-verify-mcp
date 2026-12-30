# Tasks

## 1. 承認（人が判断する）

- [x] 1.1 人が `proposal.md` の front matter に `approved: YYYY-MM-DD` と `pr: N` を書く

## 2. 受入テスト

- [x] 2.1 `tests/unit/annotation-structure.test.ts` を足し、いまの `src/` で 021〜024 の「permitted になる」Scenario が落ちることを確かめる
- [x] 2.2 025 の Scenario（今までどおり violated）が、変更の前後で通ることを確かめる

## 3. 実装

- [x] 3.1 `src/services/revision-diff.ts` に、足した注釈を指す構造要素・OBJR、親の `/K`、構造木の根、親ツリーの節点を前の版と比べる処理を足す
- [x] 3.2 共有フォルダーの検体（`trials/2026-12-30/writer-106-other-validators/specimens/`）で、T1・T5 が `permitted`、T3・T4・T6・U4 が `violated` のままになることを確かめる
- [x] 3.3 README（英日）の制限の節、CHANGELOG の `[Unreleased]` を直す

## 4. 取り込み

- [x] 4.1 `record.md` を書き、`npx openspec archive annotation-structure-is-annotation -y`
- [x] 4.2 `openspec validate --all`・`spec-ids check`・`spec-ids pr-scope`
