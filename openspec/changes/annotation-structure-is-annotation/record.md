# Record

- 見つけた経緯: pdf-verify-mcp#96 の調査（2026-12-29 JST）。タグ無しの検体は直ったが、タグ付きの文書では writer の `add_annotation` が構造木も書くので `violated` のままだった（pdf-writer-mcp#106）
- 本人の判断: 「A 案でいいと思うけど、他の検証が気になる」（2026-12-30 01:51 JST）。ほかの検証ソフトと比べた結果を添えて提案し、承認は 94cc9a2（2026-12-30 JST）。「人が判断すること」の 5 点は提案のまま
- 条文: ISO 32000-2 Table 257 は構造木に触れていない（2026-12-29 に Mac の pdf-spec-mcp 0.15.0 で確認。今回は読み直していない）。021〜024 は条文の要求ではなく pdf-verify-mcp の読み方で、README・CHANGELOG・`assessmentReason` にそう書いた。ISO 14289-1 の原文は読んでいない
- ほかの検証ソフト（2026-12-30 JST、クラウド。検体・道具・元の出力は共有フォルダーの `trials/2026-12-30/writer-106-other-validators/`）: iText 9.2.0 は writer の出力を VALID、既にある構造要素の書き換えと注釈に関係のない構造要素の追加を INVALID。EU DSS 6.5.2 は構造木の根の下への追加を通し、writer の出力にはページの `/Tabs` を理由に警告 2 件。pyHanko 0.38.2 は P=3 の文書へのフォーム以外の注釈をすべて断る（自分で P=3 は対象外と警告する）。Acrobat・Foxit・MuPDF は測っていない
- 実装: `src/services/revision-diff.ts` の `annotationStructure`（021〜024）と `flattenNumberTree`。`src/services/verification-service.ts` の `assessDocMdp` は、どの分類を P が許すかを変えず、`permitted` の理由に 1 文を足すだけ（提案の判断 3）
- 提案の文と実装の対応で決めたこと
  - 親ツリーの節点は、前からある鍵の値が変わったか消えたときに `content` にする（024 の 2 つ目の Scenario）。変更の前は型が無いので `unknown` だった。増えた鍵の値が足した構造要素でないだけのときは、前と同じ `unknown` のまま（025）
  - 書き直された構造要素で、前の版と違いが無いものは、前と同じ `content` のまま
  - 足した構造要素の世代番号は 0 だけを見る。0 でなければ `annotation` にならない（安全な側）
  - 親ツリーに増えた鍵が、足した注釈の `/StructParent` の値と同じかは見ていない（値が足した構造要素であることだけを見る）
- 受入テスト: `tests/unit/annotation-structure.test.ts` の 16 件。実装の前の `src/` で 5 件が落ち（021 の 1・022 の 1・023 の 1・024 の 2）、実装の後に 16 件とも通った。落ちない 11 件は「今までどおり」の Scenario と、P=1・P=2。検体のために `tests/helpers/signed-pdf.ts` の `createSignedPdf` に `tagged` を足した
- 既存のテストで変えたもの: `tests/unit/annotation-appearance.test.ts` の 1 件（「注釈と一緒に足した構造木のオブジェクトは content のまま」）。この変更が逆にする期待そのものなので、`annotation`・`permitted` に書き換え、名前から 008 の ID を外した（008 の Scenario ではなかった）
- 「前の版の親ツリーを読めない」のテストは、親ツリーを読めない中身に書き直す増分を先に足して作る。その増分だけで `violated` になるので、このテストが確かめているのは節点の分類が `unknown` になることまで
- 共有フォルダーの検体（writer 0.45.1 と pyHanko で作った 12 個）: T1・T5（writer の出力）が `violated` から `permitted` に変わり、ほかの 10 個は変更の前と同じ（T3・T4・T6・U4 は `violated`、T0・T2・T5-0・U0・U1・U2 は `permitted`）
