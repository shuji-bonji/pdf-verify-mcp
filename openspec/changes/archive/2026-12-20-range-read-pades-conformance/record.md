# 記録: range-read-pades-conformance

- 版: 実装の時点で pdf-verify-mcp 0.42.0（main `41469de`）。版は proposal の案どおり 0.43.0（リリース時に決める）
- きっかけ: pdf-agent-stack#74 の 2 つ目の段。仕様 PR は #77（2026-12-20 承認・マージ）
- 受入テスト: `tests/unit/range-read-pades-conformance.test.ts`（2 件。サービスを読み口から呼び、1 回の読みの最大が 65,536 バイト以下で、結果が全体を渡したときと同じ）と、`tests/unit/file-size-limit.test.ts` の 4 件（2 つのツールのそれぞれで、上限 1 MiB でも壊れていない署名付きの PDF を判定し、上限を上げた場合と同じ本文になる・組み直す PDF は断る）
- 実装を外して（`src/` を main に戻して）落ちることを確かめた: 上の 6 件のうち 2 件（「上限を超えても範囲ごとに読める文書は判定する／識別する」）が落ちる。`range-read-pades-conformance.test.ts` の 2 件は、サービスを読み口から直接呼ぶので、ツールが `parsePdf` のままでも通る（サービスが `parsed.bytes` を使わないことを確かめるテストである）。「組み直す PDF は断る」は、全体を読む元の実装でも断るので通る
- 測定（300 MiB の署名付きの検体 314,590,176 バイト、Linux x64・Node 22.23.5、tsx で `buildServer` を InMemory でつなぎ 1 回呼んだプロセスの `maxRSS`）: `detect_pades_level` は main（上限 400 MiB）453 MiB → 227〜237 MiB、`identify_conformance` は 437 MiB → 164〜208 MiB。既定の上限（200 MiB）のまま通る。仕様 PR の試験の値（403 → 154・399 → 104 MiB）とは測り方（tsx の分）が違う
- 読んだ量: 5 MiB の詰め物の検体で、読み口から読んだバイト数の合計は、`detect_pades_level` が約 10.5 MB、`identify_conformance` が約 5.3 MB（どちらもファイルより多い。64 個の塊を保つ読み口なので、同じ塊を読み直す）。1 回の長さは 65,536 バイト以下で、メモリーはファイルの大きさとともに増えない
- 仕様と実装のずれ: 無し
