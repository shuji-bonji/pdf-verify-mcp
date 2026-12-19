---
approved: 2026-12-19
pr: 59
implementation: required
targets: [validate-conformance]
---

# Proposal

## Why

veraPDF が入っている環境で、`validate_conformance` が native の規則で判定したのに `authoritativeValidation.performed: true`（veraPDF のパスと版つき）を返す経路があります（shuji-bonji/pdf-verify-mcp#40）。同じ応答の `engine` は `native`、件数は native の 12 規則のもので、`notes` は「veraPDF を入れよ」と書きます。利用者は `performed: true` を見て「権威ある判定が出た」と読みます。判定の出どころを偽る応答で、このサーバーの価値（正直さ）に反します。

SPEC-VERIFY-VALIDATE-CONFORMANCE-014 は「veraPDF で判定しなかったときは `performed: false`」と定めていますが、理由の値は `not_installed`・`configured_path_unusable`・`native_engine_requested` の 3 つしかなく、veraPDF が入っていても使えなかった場合の理由がありません。

`src/services/conformance-validation.ts` を読んで確かめた経路（0.38.0）は 2 つです。どちらも PDF/UA の判定で、`veraPath = null` にして native に落ちますが、先に作った `status`（`performed: true`）を書き換えていません。

| 経路 | 今の応答 |
| --- | --- |
| 鍵を導けない暗号化文書で、`password` を渡していない | `engine: native`・`performed: true`。veraPDF は起動していない |
| 鍵を導けた暗号化文書で、veraPDF に渡す平文の写しを書き出せなかった | 同上。`notes` に `A decrypted copy for veraPDF could not be written` は出る |

あわせて、native の結果の `notes` が、veraPDF の有無にかかわらず `Install veraPDF for authoritative validation.` で終わります（`pdfa-validator.ts`・`pdfua-validator.ts`）。veraPDF が入っている環境でこの文を出すと、入れれば直ると誤って読まれます。

## What Changes

- validate-conformance（MODIFIED 014）: 理由に `encrypted_without_key`（鍵を導けず、veraPDF に渡せる平文が無い）と `decrypted_copy_unavailable`（平文の写しを書き出せなかった）を足す。native の結果を返すときは、veraPDF が見つかっていても必ず `performed: false` にする。`Install veraPDF` の文は、理由が `not_installed` のときだけ出す。

## 人が判断すること

1. 理由の名前（`encrypted_without_key`・`decrypted_copy_unavailable`）。
2. 版。応答の値が正しくなるだけで形は変わらないので patch（0.38.1）の案です。理由の列挙に値が増えるので minor とする考え方もあります。

## Impact

- `authoritativeValidation.reason` の値が 2 つ増える。理由で分岐している利用者（Skill は `performed` だけを読んでいる）への影響は無い見込み
- pdf-trust の Phase 2（`engine` と `authoritativeValidation` を読む箇所）は変更不要
