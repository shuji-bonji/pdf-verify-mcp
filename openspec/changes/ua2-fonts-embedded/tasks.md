## 1. 前提

- [ ] 1.1 提案の承認（`approved`・`pr` は人が書く）。「人が判断すること」の 1〜4
- [ ] 1.2 pdf-spec-mcp で ISO 14289-2 §8.4.5.5.1 を引き、要求の文言を record.md に残す
- [ ] 1.3 実装 PR #66（SPEC-VERIFY-VALIDATE-CONFORMANCE-017）がマージされている

## 2. 受入テストを先に書く

- [ ] 2.1 PDF/UA-2 を宣言し、埋め込みの無い Helvetica を描画モード 0 で使う文書で、`clause` が ISO 14289-2 の違反が出ることを確かめる（今は落ちる）
- [ ] 2.2 PDF/UA-2 で、埋め込んだフォントだけの文書は違反にならないことを確かめる
- [ ] 2.3 PDF/UA-1 の違反の `clause` が変わらないことを確かめる

## 3. 実装

- [ ] 3.1 `pdfua-validator.ts` の `ua-fonts-embedded` の `appliesToParts` を `[1, 2]` にし、`clause` を版で分ける
- [ ] 3.2 説明文（validate-conformance）、README（英・日）、CHANGELOG
- [ ] 3.3 実装を戻して 2 のテストが落ちることを確かめる

## 4. 確かめる

- [ ] 4.1 CI と同じ一覧、`openspec validate --all`、`spec-ids check`
- [ ] 4.2 pdf-writer-mcp の `create_markdown_pdf`（`tagged: true`・`pdfVersion: "2.0"`・`fontPath` なし）の出力で、公開版と実装ブランチの結果を比べる
