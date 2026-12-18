## 1. 前提

- [ ] 1.1 提案の承認（`approved`・`pr` は人が書く）。「人が判断すること」の 1〜4

## 2. 受入テストを先に書く

- [ ] 2.1 鍵を導けた暗号化文書を veraPDF ありの場面（`engine: "auto"`）で PDF/A 判定し、`ENCRYPTED_PDF` の `detail.keyDerived` が `true`、`hint` に `no-encryption` と `subset` があることを確かめる（veraPDF の有無はテストで差し替える）
- [ ] 2.2 鍵を導けない暗号化文書の PDF/A 判定で、`detail.keyDerived` が `false` であることを確かめる
- [ ] 2.3 `validate_conformance` の説明文が、PDF/UA と PDF/A の暗号化文書の扱いを分けて書いていることを確かめる（`tools/list` の `description` を読む）
- [ ] 2.4 鍵を導けない文書の `evaluate_policy` で、`facts.hasDss`・`facts.padesLevels`・`facts.content` が `null` で、advisory に `not counted` があることを確かめる（今は落ちる）
- [ ] 2.5 正しい `password` を渡すと、3 項目が値で返ることを確かめる

## 3. 実装

- [ ] 3.1 `conformance-validation.ts`: 2 か所の `ENCRYPTED_PDF` に `detail.keyDerived` を渡し、鍵を導けたときの `hint` を書き直す
- [ ] 3.2 `tools/validate-conformance.ts`: 説明文と `password` の説明を flavour ごとに書き分ける
- [ ] 3.3 `tools/evaluate-policy.ts`: `signaturesObserved` が偽のとき `hasDss`・`padesLevels` を `null` にし、`content.objectsRead === 0 && content.unreadableObjects > 0` のとき `content` を `null` にする
- [ ] 3.4 README（英・日）、CHANGELOG（`[Unreleased]`）
- [ ] 3.5 実装を戻して 2 のテストが落ちることを確かめる

## 4. 確かめる

- [ ] 4.1 `npm test`、`npm run typecheck`、`npm run check`、`openspec validate --all`、`spec-ids check`
- [ ] 4.2 pdf-trust-skill の `references/contract.md` が `facts.hasDss`・`facts.padesLevels` の `null` を扱っているかを確かめ、扱っていなければ Issue を立てる
