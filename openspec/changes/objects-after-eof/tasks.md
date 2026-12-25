# Tasks

## 0. 前提

- [x] 0.1 測定（pdf-reader-mcp#151）: 増分更新の途中で切れた検体（相互参照表・相互参照ストリーム・暗号化）で、verify 0.47.1 の 3 ツールの値を確かめた
- [x] 0.2 条文の確認（pdf-spec-mcp 0.15.0、ISO 32000-2 §7.5.5・§7.5.6）
- [x] 0.3 recover の `afterEof` を返す版の公開（recover#8）
- [ ] 0.4 pdf-constraints を recover の新しい版に上げて公開する

## 1. 承認（人が判断する）

- [x] 1.1 人が `proposal.md` の front matter に `approved: YYYY-MM-DD` と `pr: N` を書く

## 2. 受入テスト

- [x] 2.1 検体をテストの中で組む（署名を足した増分を途中で切る・2 つ目の署名を足した増分を途中で切る・末尾に `SomeData`・最後の `%%EOF` だけ無い）
- [x] 2.2 COMMON-OUTPUT-006・007、VERIFY-SIGNATURES-010、DETECT-PADES-LEVEL-003、EVALUATE-POLICY-006、VERIFY-INTEGRITY-004 の Scenario
- [x] 2.3 変更前の `src/` で落ちることを確かめる

## 3. 実装

- [ ] 3.1 `package.json`: recover と pdf-constraints を上げる。`npm ls` で recover と normativepdf が 1 つずつ
- [x] 3.2 `src/services/pdf-parser.ts`: 署名を探しきれなかった理由に「最後の `%%EOF` の後ろのオブジェクト」を足す
- [x] 3.3 `src/services/policy-engine.ts`・`src/tools/evaluate-policy.ts`: 規則の発火と `reason`
- [x] 3.4 `src/services/verification-service.ts`: `revisionChain`・`revisionCountAgreement`・`notes`
- [x] 3.5 `src/tools/*.ts`: 説明文（`scope.afterEof`、`revisionChain.missing` の `newest`）

## 4. 確かめる

- [x] 4.1 公開版 0.47.1 とこの版で、壊れていない検体の応答を比べる。差は `scope.afterEof` の追加だけ
- [x] 4.2 pdf-reader-mcp#151 の検体 7 個と、暗号化した検体を切ったもので、応答を確かめる
- [ ] 4.3 CI の一覧が終了コード 0
- [x] 4.4 CHANGELOG（`[Unreleased]`）・README（英・日）

## 5. 取り込み

- [ ] 5.1 `openspec archive objects-after-eof`
- [ ] 5.2 `record.md`
