## 1. 前提

- [ ] 1.1 提案の承認（`approved`・`pr` は人が書く）。「人が判断すること」の 1〜3
- [ ] 1.2 pdf-spec-mcp で ISO 14289-1 §7.21.4.1 と、ISO 14289-2 の対応する条項を引く

## 2. 受入テストを先に書く

- [ ] 2.1 `validate-pdfua.test.ts` の作り方で、埋め込みの無い Helvetica を描画モード 0 で使う文書を組み、`ua-fonts-embedded` の違反（`error`）を確かめる
- [ ] 2.2 埋め込まれたフォントだけの文書、描画モード 3 だけで使う未埋め込みのフォントの文書は違反にならないことを確かめる

## 3. 実装

- [ ] 3.1 `checkFontsEmbedded` を PDF/A と PDF/UA で共有できる場所へ移す
- [ ] 3.2 `pdfua-validator.ts` に `ua-fonts-embedded` を足す
- [ ] 3.3 説明文の規則の数と一覧（12 → 13）、README（英・日）、CLAUDE.md の数字、CHANGELOG
- [ ] 3.4 実装を戻して 2 のテストが落ちることを確かめる

## 4. 確かめる

- [ ] 4.1 CI と同じ一覧、`openspec validate --all`、`spec-ids check`
