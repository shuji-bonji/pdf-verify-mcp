## 1. 前提

- [x] 1.1 提案の承認（`approved`・`pr` は人が書く）。「人が判断すること」の 1〜4
- [x] 1.2 §12.8.4.3・§12.8.4.4 を pdf-spec-mcp で読み、DSS と VRI の鍵を記録する（2026-12-19、このプロジェクトの別スレッドが手元の pdf-spec-mcp で確認した。record.md 参照）

## 2. 受入テストを先に書く

- [x] 2.1 `tests/helpers/signed-pdf.ts` の署名済み文書に、`/Certs` のストリーム 2 本と `/VRI` の辞書を持つ DSS を増分で足し、足したオブジェクトがすべて `signature` に分類されることを確かめる（今は落ちる）
- [x] 2.2 同じ増分を P=2 の証明署名の文書に足し、`violationAssessment` が `permitted` になることを確かめる（今は `violated`）
- [x] 2.3 DSS から参照されない、鍵が `/Length` だけのストリームは、今までどおり `unknown` のままであることを確かめる

## 3. 実装

- [x] 3.1 `revision-diff.ts`: リビジョンごとに DSS から辿れるオブジェクト番号の集合を作り、`classifyChange` と役割の名前で使う
- [x] 3.2 README（英・日）、CHANGELOG
- [x] 3.3 実装を戻して 2 のテストが落ちることを確かめる

## 4. 確かめる

- [x] 4.1 `npm test`・`npm run typecheck`・`npm run check`、`openspec validate --all`、`spec-ids check`
