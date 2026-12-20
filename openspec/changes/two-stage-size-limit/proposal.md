---
approved: 2026-12-20
pr: 78
implementation: required
targets: [common-errors]
---

# Proposal

## Why

pdf-agent-stack#74 の最後の段です。範囲ごとに読むツール（`verify_signatures`・`detect_pades_level`・`identify_conformance`）は、大きさの上限から外しました（#75・#77）。残りの 4 ツール（`verify_integrity`・`validate_conformance`・`validate_clauses`・`evaluate_policy`）は、今もファイル全体を読みます。基準（200 MiB、または `PDF_VERIFY_MAX_FILE_SIZE_MB`）を超えるファイルは `FILE_TOO_LARGE` で断るので、処理するには、サーバーを起動する設定を変えて起動し直すしかありません。

#74 で 2026-12-14 に決まったこと:

| 項目 | 決定 |
| --- | --- |
| 天井 | 設定が無ければ 1 GiB。利用者が環境変数で決め、その値を超えない |
| 確認の取り方 | elicitation と引数の両方 |
| 引数の名前 | 3 サーバーとも `allowLargeFile` |
| 承諾の範囲 | 1 回の呼び出しごと |
| 応答 | 「基準を超えるファイルを、確認のうえで処理した」と書く |

この変更は、そのうち**引数の方法**と天井を入れます。elicitation は、Claude のデスクトップで手元の stdio のサーバーからの質問が表示されるかを確かめてから、別の変更で足します（本人が 2026-12-20 13:26 JST に選んだ順）。

測定（#74 の 2026-12-14 のコメント）: 999 MiB のファイルで、verify の最大の常駐メモリーは 2.1〜3.1 GiB、時間は 4〜5 秒でした（その後の #51 で 1 GiB 減っています）。天井 1 GiB では、空きメモリーが約 3.5 GiB あれば通ります。

## What Changes

- common-errors（ADDED 008）: 7 ツールに引数 `allowLargeFile`（真偽値、既定 `false`）を足す。基準を超え天井以下のファイルを、`allowLargeFile: true` の呼び出しに限り処理し、応答の `largeFile` に「基準を超えるファイルを、引数による承諾で処理した」ことを書く。`allowLargeFile` が無いときの `FILE_TOO_LARGE` は、`next_actions` の先頭に `allow_large_file`（同じツールを `allowLargeFile: true` で呼び直す）を置き、`detail` に `ceilingBytes` を足す。
- common-errors（ADDED 009）: 天井は環境変数 `PDF_VERIFY_MAX_FILE_SIZE_CEILING_MB`（MiB）。設定が無いとき・正の数でないときは 1,024 MiB。基準より小さい値なら基準を天井とする。天井を超えるファイルは、`allowLargeFile` があっても `FILE_TOO_LARGE`（`detail.reason: "OVER_CEILING"`、`next_actions` は `raise_size_ceiling`）。

変えないもの: 基準の環境変数と既定、範囲ごとに読むツールの扱い（組み直すときだけ当てる）、`allowLargeFile` が無いときに断るかどうか。

版の案: 0.44.0（minor。引数が増える）。

## 人が判断すること

1. **応答の項目。** `largeFile: { sizeBytes, limitBytes, ceilingBytes, consent: "argument" }` を JSON の最上位に、基準を超えて処理したときだけ置く案です。markdown は先頭に 1 行。`consent` は、elicitation を足したときに `"elicitation"` を加えるための項目です。
2. **範囲ごとに読むツールの組み直し。** 相互参照表を組み直すときに全体を読む場面も、同じ 2 段にする案です（`allowLargeFile: true` なら天井まで組み直す）。
3. **`evaluate_policy` の承諾。** 1 回の呼び出しの中で署名・完全性・適合を続けて見るので、1 つの `allowLargeFile` で全部に当てる案です。
