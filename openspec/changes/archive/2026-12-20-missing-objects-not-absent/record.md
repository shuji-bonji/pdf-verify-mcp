# 記録: missing-objects-not-absent

- 版: 実装の時点で pdf-verify-mcp 0.43.1（main `42735c3`）。版は proposal の案どおり 0.44.0（リリース時に決める）
- きっかけ: pdf-agent-stack#79（途中で切れたファイルを「無い」と答えない）。仕様 PR は #83（2026-12-20 承認・マージ）。reader 側は pdf-reader-mcp#126（仕様）・#127（実装）
- 受入テスト: `tests/unit/missing-objects-not-absent.test.ts` の 29 件。検体は `createSignedPdf` の出力を `4 0 obj` の前（署名フィールドの前）と `\nxref` の前（署名辞書の後）で切ったものと、カタログが 40 個の無いオブジェクトを指す手書きのファイル
- 実装を外して（`src/` を変更前に戻して）落ちることを確かめた: 29 件のうち 24 件が落ちる。落ちない 5 件は、壊れていない無署名の文書と署名辞書の後で切れたファイルで、今までどおりの値を確かめる対照
- 既存のテストの変更: `document-scope.test.ts`・`pades-conformance.test.ts` は `toReadingScope(parsed.scope)` を `readingScopeOf(parsed.scope, parsed.missingObjects)` に、`validate-clauses.test.ts`・`verapdf-version.test.ts` の手書きの scope に `missingObjects: []` を足した（期待値は変えていない）
- 実装の形: 表に無い参照先は `findMissingObjects` 1 か所で数える。`scope.reconstructed` のときだけ、トレーラーと、表にある各オブジェクトの先頭のオブジェクト（ストリームは辞書まで。中身は読まない）を字句として読み、`ref` の番号が表に無いか free のものを集める。オブジェクトストリームの中のものは `getObject` で読む。null にする条件は `missingObjects` が 1 件以上で署名の辞書（`/ByteRange` と `/Contents` を持つもの）が 0 件（`signaturesUnreachable`）
- `evaluate_policy` の `facts.hasDss` は、鍵を導けないときだけ null のまま（参照先が欠けても読めたカタログの `/DSS` の有無は観測できるので、proposal の表の「正しい」に合わせた）
- 公開版との比較（`/tmp` に作った検体、dist を MCP で呼んだ）: 署名付きの先頭 200 バイトは `signatures: null`・`signatureCount: null`・`levels: null`・`human_review_required`（`POL-REVIEW-SIGNATURES-NOT-READ` だけ）、`missingObjects: [4]`。50%・90% は 0.43.1 と同じ（1 件 invalid・`reject`、`missingObjects: []`）。切っていない検体も同じ（valid）
- 条文: proposal の判断 1 で引いた ISO 32000-2 §7.3.10（定義されていないオブジェクトへの参照は null オブジェクト）は、この実装の時点でもクラウドから pdf-spec-mcp を引けず、原文では確かめていない。normativepdf の `PdfDocument.get` の説明は同じ読み方をしている
- 仕様と実装のずれ: 無し
