---
approved: 2026-12-19
pr: 60
implementation: required
targets: [validate-conformance]
---

# Proposal

## Why

native エンジンの PDF/UA の判定には、フォントの埋め込みを見る規則がありません（shuji-bonji/pdf-verify-mcp#58）。pdf-writer-mcp が「PDF/UA-1 (7.21.4.1) requires all fonts to be embedded」と警告した出力（`create_markdown_pdf`・`tagged: true`・`fontPath` なし）でも、`validate_conformance`（`pdfua-1`、veraPDF なし）は `checkedRules: 12`・違反 0 件・`compliant: null` を返しました（2026-12-19、writer 0.37.0・verify 0.38.0）。

`compliant` は `true` にならないので判定を誤ってはいませんが、pdf-lib で届く範囲の違反を見逃しています。PDF/A の native 規則には同じ判定（`fonts-embedded`、`checkFontsEmbedded`）があり、FontDescriptor の `FontFile`・`FontFile2`・`FontFile3` と、内容ストリームの描画モード（モード 3 だけで使われるフォントは描画に使われていない）まで見ています。CLAUDE.md の落とし穴 3（native ルールは pdf-lib で届く範囲に限る）の範囲に入ります。

## What Changes

- validate-conformance（ADDED 017）: native の PDF/UA の規則に `ua-fonts-embedded`（ISO 14289-1 §7.21.4.1）を足す。描画に使われる（描画モード 3 以外で使われる）フォントで、フォントプログラムが埋め込まれていないものがあれば、`severity: "error"` の違反にし、`detail` にフォントの `BaseFont` の名前を書く。判定は PDF/A の `checkFontsEmbedded` と同じ処理を使う。Type0 は子孫フォントで、Type3 はフォントプログラムを持たないので対象外（PDF/A の規則と同じ）。
- native の PDF/UA の規則は 12 から 13 になる。説明文の規則の数と一覧も直す。

## 人が判断すること

1. **PDF/UA-2 にも当てるか。** ISO 14289-2 で同じ要求がどの条項にあるかは、この環境に仕様の PDF が無いため確かめていません。確かめるまでは `pdfua-1` だけに当て、`pdfua-2` では規則を走らせない案です（PDF/UA-2 の判定は今も veraPDF に任せる範囲が広い）。
2. **観測が欠けたとき**（内容ストリームを読み切れず、使われているか分からないフォントがある）の扱い。PDF/A の規則と同じく、違反にせず `detail` で「観測できなかった」と書く案です。
3. 版。規則が増え、今まで違反 0 件だった文書に違反が出るので minor（0.39.0。#75 の旧名を断る版と同じ）の案です。

## Impact

- native の PDF/UA の判定で、埋め込まれていないフォントを持つ文書の `compliant` が `null` から `false` に変わる。veraPDF のある環境では変わらない
- pdf-publish の Publish Report（native の結果を写す箇所）は変更不要
