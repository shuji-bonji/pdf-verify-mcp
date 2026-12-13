---
approved: 2026-12-14
pr: 49
implementation: required
targets: [common-errors]
---

# Proposal

## Why

大きさの上限を超えたときの応答が、3 サーバーでそろっていません（pdf-agent-stack#67）。pdf-verify-mcp 0.36.2 は次の 3 項目だけを返します。

```json
{ "error": "File too large: 209716037 bytes (limit 104857600)", "code": "FILE_TOO_LARGE", "retryable": false }
```

- 上限は定数（`src/constants.ts` の `MAX_FILE_SIZE`、100 MiB）で、変える手段がありません。pdf-reader-mcp が読める 100〜200 MiB のファイルを、verify は判定できず、次の手が応答から分かりません。
- pdf-reader-mcp は 0.24.0 から上限を環境変数で変えられ、`hint`・`next_actions`・`detail` を返します。

2026-12-13 に、family の規約（pdf-agent-stack の `docs/specs/06` §2.3「`FILE_TOO_LARGE` の形」「`detail` の項目名」）として次が決まりました。この変更は、それを verify に入れます。

- 上限は環境変数で変えられるようにし、`retryable` は `true`
- 既定の値は 3 サーバーでそろえて 200 MiB
- `error` はバイト数（3 桁ごとのコンマ）+ 括弧の MiB
- `detail` の項目名は camelCase（`sizeBytes`・`limitBytes`・`envVar`）

## What Changes

- 環境変数 `PDF_VERIFY_MAX_FILE_SIZE_MB`（MiB）を足す。設定が無いとき・正の数でない値のときは 200 MiB。
- `FILE_TOO_LARGE` の `retryable` を `true` にし、`hint`・`next_actions`（`raise_size_limit`）・`detail`（`sizeBytes`・`limitBytes`・`envVar`）を返す。
- `error` の文を family の形にする。

### 変わる振る舞い

- 既定の上限（104,857,600 → 209,715,200 バイト）。100 MiB を超え 200 MiB 以下のファイルは、`FILE_TOO_LARGE` ではなく判定の結果が返る。
- `FILE_TOO_LARGE` の `retryable`（`false` → `true`）、`error` の文、`hint`・`next_actions`・`detail` が付くこと。
- README（英・日）の環境変数の表とエラーの表。

### 変わらない振る舞い

- 上限を当てる順（パスの検査、ファイルがあること、通常のファイルであることの後。中身を読む前）。
- ほかの `code` の `retryable`。成功の応答。`tools/list`。

### 対象外

- veraPDF に渡すファイルの大きさ（veraPDF は別プロセスで、メモリーの上限は Java の設定で決まる）。
- 信頼アンカーなど、設定で渡すファイルの大きさ。

## 測ったこと（2026-12-13）

公開版 0.36.2 の `dist` の `MAX_FILE_SIZE` だけを 4 GiB に書き替え、Linux x64・Node 22.23.5 で測りました。呼び出し 1 回ごとにサーバーを起動し直し、呼び出しの後に `VmHWM`（最大の常駐メモリー）を読んでいます。検体は、無圧縮の画像 XObject を 1 個または 2,000 個持つ 1 ページの PDF です。起動直後は約 98 MiB です。

| ツール | 99 MiB（画像 1 個 / 2,000 個） | 199 MiB（画像 1 個 / 2,000 個） |
| --- | --- | --- |
| `verify_signatures`・`verify_integrity`・`identify_conformance`・`detect_pades_level` | 394〜401 / 366〜382 MiB | 696〜699 / 562〜582 MiB |
| `evaluate_policy`・`validate_conformance`（`engine: native`、`pdfua-1`） | 496〜497 / 368〜378 MiB | 896〜899 / 569〜573 MiB |

起動直後の値を引くと、入力の大きさの約 2.3〜4 倍です。200 MiB の既定では、最大で約 900 MiB を使います。今の既定（100 MiB）でも、99 MiB の検体で 366〜497 MiB を使っています。

## Capabilities

- `common-errors`（ADDED: 006、MODIFIED: 005）

## 人が判断すること

1. **既定を 200 MiB にすること。** 2026-12-13 に決定済み（上の測定を見たうえで、3 サーバーでそろえる）。
2. **環境変数の名前。** `PDF_VERIFY_MAX_FILE_SIZE_MB`（2026-12-13 に決定済み）。
3. **版。** 案は 0.37.0（既定の振る舞いと `retryable` が変わる）。
4. **README に、メモリーの目安を書くか。** 案は、上の表を「上限を上げると何が増えるか」として書く（pdf-reader-mcp の README の「What raising the size limit costs」と同じ置き方）。

## 確かめていないこと

- 測っていない範囲: 署名のある文書、タグ付きの文書、veraPDF を使う検証、ページを多く持つ文書、`validate_clauses`、Node 24。
- pdf-trust（Skill）の `references/` が、`FILE_TOO_LARGE` をどう読んでいるか（`retryable: false` を前提にした手順があるか）。
