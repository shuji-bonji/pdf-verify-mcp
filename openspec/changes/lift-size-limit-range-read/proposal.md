---
approved: 2026-12-20
pr: 75
implementation: required
targets: [common-errors, verify-signatures]
---

# Proposal

## Why

`verify_signatures` は 0.41.0（変更 `range-read-signatures`、SPEC-VERIFY-VERIFY-SIGNATURES-005）から、相互参照表を組み直さずに読める文書を 65,536 バイト以下の塊で読み、ファイル全体をメモリーに持ちません（199 MB の検体で最大の常駐メモリーが 1,027 MiB から 151〜162 MiB）。それでも、その仕様 PR で「大きさの上限は変えない」と決めていたので、今も `parsePdfSource` の先頭の `assertReadablePdf` が、200 MiB（または `PDF_VERIFY_MAX_FILE_SIZE_MB`）を超えるファイルを `FILE_TOO_LARGE` で断ります。

pdf-agent-stack#74 は、2026-12-14 に「範囲ごとの読みが入った経路では、上限そのものが要らなくなる」と整理し、範囲ごとの読みを先に入れて、2 段の上限（基準と天井）はその後に残った全体を読む経路に当てると決めました。2026-12-20 に全体を読む経路を数え直し（pdf-agent-stack の設計メモ `stack-74-two-stage-limit.md`）、本人が「範囲ごとに読む経路から上限を外してから 2 段に進む」を選びました。

## What Changes

- verify-signatures（ADDED 008）: `verify_signatures` は、相互参照表を組み直さずに読める文書を、大きさの上限で断らない。相互参照表を組み直す文書（ISO 32000-2 Annex C）では、全体を読む前に上限と比べ、超えていれば `FILE_TOO_LARGE` で断る。断る形は 006 と同じ。
- common-errors（MODIFIED 006）: 上限を中身を読む前に当てるのは、`verify_signatures` 以外の 6 ツールにする。`verify_signatures` は 008 に従う。Scenario の例は、上限で断るツール（`verify_integrity`）に替える。Scenario「7 ツールが同じ上限で断る」は、`verify_signatures` に相互参照表を組み直す文書を渡す形にする。

変えないもの: ほかの 6 ツールの上限（2 段の上限は #74 の次の段）、`evaluate_policy` の中で行う署名の検証（`parsePdf` で全体を読むので、上限を当てたまま）、`FILE_TOO_LARGE` の文・`detail`・`next_actions` の形、環境変数の名前と既定。

版の案: 0.42.0（minor。断っていたファイルが通るようになる）。

## 何が変わるか

| 入力 | 0.41.0 | この変更の後 |
| --- | --- | --- |
| 上限を超える、壊れていない署名付きの PDF を `verify_signatures` に渡す | `FILE_TOO_LARGE` | 検証する（メモリーはファイルの大きさに左右されない） |
| 上限を超える、相互参照表を組み直す PDF を `verify_signatures` に渡す | `FILE_TOO_LARGE` | `FILE_TOO_LARGE`（変わらない） |
| 上限を超える PDF をほかの 6 ツールに渡す | `FILE_TOO_LARGE` | `FILE_TOO_LARGE`（変わらない） |

## 影響

- pdf-trust の手順は、`verify_signatures` の後に `verify_integrity` などを呼ぶので、上限を超えるファイルでは `verify_signatures` だけが通り、ほかは断られます。Skill の側の案内（「大きさで断られたら」）は、2 段の上限が入ったときにまとめて見直します。
- 相互参照表を組み直すかどうかは、開いてみないと分かりません。組み直しで全体を読む直前（読み口に、上限を超える長さの読みが来たとき）に比べます。reader の `file-byte-source.ts` と同じ作りです。
