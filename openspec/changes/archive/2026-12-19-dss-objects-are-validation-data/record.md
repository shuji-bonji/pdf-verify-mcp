# 記録: dss-objects-are-validation-data

- 版: 提案の時点で pdf-verify-mcp 0.38.0。版は人が決める（提案の案は minor）
- きっかけ: pdf-verify-mcp#42（署名の後に DSS を足した PDF で、証明書のストリームが `unknown`、VRI 辞書が `content` になる）
- 人が判断した箇所（2026-12-19）: 提案をそのまま承認（PR#64）。分類の値は `signature`。辿る DSS はそのリビジョンの見え方（trailer の `/Root` が指すカタログ）のもの
- 条文（tasks 1.2）: このプロジェクトの別スレッドが、手元の pdf-spec-mcp で §12.8.4.4 Table 262 と Table 257 を確かめた（PR#64 に後から push された a41fc76。マージには入っていない）。VRI 辞書の `/Cert`・`/CRL`・`/OCSP` はストリームへの間接参照の配列、`/TS` はストリーム、`/TU` は日付。DSS の `/VRI` の値は署名ごとの VRI 辞書を値に持つ辞書で、間接オブジェクトのこともある（例 1）。Table 257 の P の行は、DSS と文書タイムスタンプを足すために必要なデータだけの増分更新を変更と見なさない。実装はこの入れ物の辞書も DSS の部品として数える（承認された文の「`/VRI` の値の辞書」に当たる）
- 受入テスト（`tests/unit/dss-objects-are-validation-data.test.ts`、5 件）を先に書き、実装の前に 3 件（部品がすべて `signature`・P=2 で `permitted`・オブジェクトストリームの中の DSS）が落ちることを確かめた。`src` だけを戻しても同じ 3 件が落ちる。残り 2 件（DSS から参照されないストリーム・DSS の無い文書）は、広げすぎないための歯止め
- 実装: `revision-diff.ts` に `RevisionView`（そのリビジョンの相互参照の見え方でオブジェクトを読む。オブジェクトストリームの中も読む）と `dssObjectNumbers` を足した。読めないオブジェクトは DSS の部品に数えず、今までどおりの分類に戻る。`forEach` を `for…of` に変えた（オブジェクトストリームの展開が非同期のため）
- 実物での確認: P=2 の証明署名の検体に同じ DSS を足したファイルを MCP 越しに判定し、公開版 0.38.0 は `unknown` 4・`content` 1・`violated`、このブランチは `signature` 6・`permitted` を返すことを確かめた
- 範囲外として残したこと: オブジェクトストリームの中のカタログは今も型を読めず `unknown`（`indeterminate`）。テストの検体ではカタログをストリームの外に置いた
- 仕様と実装のずれ: 無し
