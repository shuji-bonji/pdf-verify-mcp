# 記録: ua2-fonts-embedded

- 版: 提案の時点で pdf-verify-mcp 0.38.0。実装は #66（017）の上に積む。minor の案（#66 と同じ版でもよい）
- きっかけ: #58 の続き。ISO 14289-2 §8.4.5.5.1 に ISO 14289-1 §7.21.4.1 と同じ要求があると分かった（2026-12-19）
- 人が判断した箇所: 2026-12-19 12:01 JST、本人が「続く仕様 PR で PDF/UA-2 にも」を選んだ。2026-12-19 12:35 JST、本人が「承認待ちの仕様 PR は全て承認済み」と書いた（会話）。仕様 PR #69 の `approved`・`pr` の行は、この PR を作った時点で空のまま（人が書く）
- 受入テスト: `tests/unit/ua-fonts-embedded.test.ts` に 019 の 4 件（PDF/UA-1 の clause が変わらない、PDF/UA-2 の違反、埋め込みのある文書、描画モード 3）。017 の「PDF/UA-2 にはまだ当てない」は 019 と矛盾するので外した。#66 の実装に戻すと 019 の「埋め込まれていないフォントで描いた文書」が落ちる。ほか 3 件は #66 でも通る歯止め
- 実装: 規則に `clauseByPart`（版ごとの条項）を足し、`ua-fonts-embedded` を `appliesToParts: [1, 2]`、PDF/UA-2 の clause を `ISO 14289-2, 8.4.5.5.1` にした。ほかの native 規則の clause は ISO 14289-1 のまま（今回の範囲外）
- 公開版との比較（stdio、2026-12-19）: pdf-writer-mcp 0.37.1 の `create_markdown_pdf`（`tagged: true`・`pdfVersion: "2.0"`・`fontPath` なし）の出力を `flavour: "pdfua-2"`・`engine: "native"` で判定。0.38.0 は 12 規則・違反 0・`compliant: null`、このブランチは 13 規則・`ua-fonts-embedded`（ISO 14289-2, 8.4.5.5.1）・`compliant: false`。writer の警告も「PDF/UA-2 (8.4.5.5) requires all fonts to be embedded」と書いている
- 仕様と実装のずれ: 無し
- 確かめていないこと: tasks 1.2（pdf-spec-mcp で ISO 14289-2 §8.4.5.5.1 の原文を引いて文言を残す。仕様 PDF がクラウドに無い）。veraPDF の ua2 との突き合わせ
