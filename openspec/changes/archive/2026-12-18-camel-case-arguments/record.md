# 記録: camel-case-arguments

- 版: 提案の時点で pdf-verify-mcp 0.37.0（main `0a7ded3`）。実装は 0.38.0 の案。旧名を断るのは 0.39.0
- きっかけ: pdf-agent-stack#75（family の引数の名前の書き方がサーバーごとに違う）。pdf-reader-mcp の同名の変更（0.39.0。reader#104）と同じ作り
- 人が判断した箇所（2026-12-19）: 1 語の引数はそのまま。#74 より #75 を先にする。旧名を使ったときの印は `content` の最後の text の項目と stderr の 1 行。新しい名前と旧名を両方渡されたら、値が同じなら受け付け、違えば `INVALID_ARGUMENT`（`CONFLICTING_ARGUMENTS`）。0.38.0 で受け付け、次の minor で断る。応答の項目 `file_path` は今回は変えない（命名規則の側で扱う）
- 受入テスト（`tests/unit/argument-names.test.ts`）を先に書き、実装の前に 7 件すべてが落ちることを確かめた。旧名の層だけを外すと 002〜004 の 4 件が落ちる
- 実装: zod スキーマは `.strict()` で、SDK はハンドラより先に `~standard.validate` で引数を検査する。そのため旧名の層は `registerTool` に渡すスキーマの `~standard.validate` を包み、検査の前に旧名を新しい名前に移す（`src/tools/legacy-arguments.ts`）。`~standard.jsonSchema` は元のものを使うので、`tools/list` には旧名が出ない。包みはパスの解決（`withLocations`）より先に動く。stderr は `logger.warn` で書く
- 応答の項目 `file_path`（`src/utils/formatter.ts`）と、説明文の「Every report begins with file_path」は変えていない。テストでも応答の項目を見る箇所は `file_path` のまま
- 仕様と実装のずれ: 無し
