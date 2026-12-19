# 記録: ua-fonts-embedded

- 版: 提案の時点で pdf-verify-mcp 0.38.0（main `7567268` の次）。版は人が決める（提案の案は minor の 0.39.0）
- きっかけ: pdf-verify-mcp#58（writer が 7.21.4.1 を警告した出力を、native の PDF/UA が違反 0 件と答えた。2026-12-19 の試用で見つけた）
- 人が判断した箇所（2026-12-19）: 提案をそのまま承認（PR#60）。PDF/UA-1 だけに当てる。観測が欠けたときは違反にせず「判定していない」にする
- 受入テスト（`tests/unit/ua-fonts-embedded.test.ts`、6 件）を先に書き、実装の前に 2 件（違反を見つける・規則の数が 13）が落ちることを確かめた。残り 4 件（埋め込み済み・モード 3 だけ・使っていない・PDF/UA-2）は、見つけすぎないための歯止め
- 実装: PDF/A の `checkFontsEmbedded` を `src/services/font-embedding.ts` へ移し、PDF/A と PDF/UA で共有した。違いは standard-14 の注記の規格名だけ。PDF/UA の規則の結果に `checked: false` を返せるようにし、`notes` で「復号できず飛ばした規則」と「観測が足りず決められなかった規則」を分けた
- 既存のテストの期待値を 2 か所直した（暗号化文書の検体で `checkedRules` 12 → 13、`skippedRules` 11 → 12）。規則が 1 つ増えた分だけの変化
- 未実施: tasks 1.2 の条文の確認。クラウドの環境に仕様の PDF が無く、pdf-spec-mcp で ISO 14289-1 §7.21.4.1 と ISO 14289-2 の対応条項を引けなかった。規則の文は veraPDF の 7.21.4.1 の規則の文に合わせた。PDF/UA-2 に当てるかは、条項を確かめてから別の変更で決める
- 実物での確認: writer 0.37.1 の `create_markdown_pdf`（`tagged: true`・`fontPath` なし）の出力を MCP 越しに判定し、公開版 0.38.0 は `checkedRules: 12`・違反 0 件・`compliant: null`、このブランチは `checkedRules: 13`・`ua-fonts-embedded`（Helvetica）・`compliant: false` を返すことを確かめた
- 仕様と実装のずれ: 無し
