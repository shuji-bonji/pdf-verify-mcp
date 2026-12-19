## 1. 前提

- [x] 1.1 提案の承認（`approved`・`pr` は人が書く）。「人が判断すること」の 1〜3
- [ ] 1.2 pdf-spec-mcp で ISO 14289-1 §7.21.4.1 と、ISO 14289-2 の対応する条項を引く（クラウドの環境に仕様の PDF が無く、未実施。提案どおり pdfua-1 だけに当てた。record.md 参照）

## 2. 受入テストを先に書く

- [x] 2.1 `validate-pdfua.test.ts` の作り方で、埋め込みの無い Helvetica を描画モード 0 で使う文書を組み、`ua-fonts-embedded` の違反（`error`）を確かめる
- [x] 2.2 埋め込まれたフォントだけの文書、描画モード 3 だけで使う未埋め込みのフォントの文書は違反にならないことを確かめる

## 3. 実装

- [x] 3.1 `checkFontsEmbedded` を PDF/A と PDF/UA で共有できる場所へ移す
- [x] 3.2 `pdfua-validator.ts` に `ua-fonts-embedded` を足す
- [x] 3.3 説明文の規則の数と一覧（12 → 13）、README（英・日）、CHANGELOG（CLAUDE.md の「native 12 規則」は 2026-07-16 の実測の記録なので変えない）
- [x] 3.4 実装を戻して 2 のテストが落ちることを確かめる

## 4. 確かめる

- [x] 4.1 CI と同じ一覧、`openspec validate --all`、`spec-ids check`
