# 記録: reject-legacy-arguments

- 版: 実装の時点で pdf-verify-mcp 0.39.0（main `c1db6f9`）。OpenSpec 1.14.1。版は proposal の案どおり 0.40.0（リリース時に決める）
- きっかけ: pdf-agent-stack#75 の第 2 段。仕様 PR は #71（2026-12-19 承認・マージ）。pdf-reader-mcp の同じ変更（reader#113・実装 reader#116）と同じ作り
- 人が判断した箇所（2026-12-19、#71 の承認）: 旧名は同じ値で新しい名前と一緒に渡されても断る。`next_actions[0].example` に新しい名前に置き換えた引数を入れる。応答の項目 `file_path` は変えない
- 受入テスト: `tests/unit/argument-names.test.ts`。002・003 のテストを外し、005 の Scenario 4 件をテストにした。004 は RENAMED_ARGUMENT を確かめる形に直した
- 実装を外して（`src/` を main に戻して）受入テストが落ちることを確かめた: 7 件のうち 5 件（005 の 4 件と 004）が落ちる。001 の 2 件は元の実装でも通る
- 実装の形: SDK はハンドラより先に `.strict()` のスキーマで引数を検査するので、旧名は「知らないキー」として断られ、新しい名前を案内できない。そのため Standard Schema の `validate` を包み、旧名があれば検査を通さずに印を付け、ハンドラの前で `RENAMED_ARGUMENT` を返す
- テスト: `npm test` は 362 件通過（36 件は veraPDF などの前提が無く skip）
- 仕様と実装のずれ: 無し
