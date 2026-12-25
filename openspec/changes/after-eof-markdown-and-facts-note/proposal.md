---
approved: 2026-12-26
pr: 94
implementation: required
targets: [common-output, evaluate-policy]
---

# Proposal

## Why

変更 `objects-after-eof`（pdf-verify-mcp#93、0.48.0）の実装には、仕様に書いていない動作が 2 つ入りました。#93 の本文と記録には書きましたが、`openspec/specs/` には要求が無く、受入テストもありません。この 2 つを要求として書き、公開版 0.48.0 の動作をテストで固定します。

1. **markdown の `scope` の行**: `responseFormat: "markdown"` の応答の `scope` の節に、最後の `%%EOF` の後ろにあるものを 1 行で書いている。SPEC-VERIFY-COMMON-OUTPUT-006 は `scope.afterEof` の値（JSON）だけを定めていて、markdown には触れていない。
2. **`evaluate_policy` の `facts.note`**: 署名が見つかり、かつ最後の `%%EOF` の後ろにオブジェクトの定義があるとき、`facts.note` に「読んでいない分がある」という文を書いている。SPEC-VERIFY-EVALUATE-POLICY-006 は規則の発火と `facts.signatures` を定めていて、`facts.note` には触れていない（`verify_signatures` の `note` は SPEC-VERIFY-VERIFY-SIGNATURES-010 に書いてある）。

## What Changes

`src/` は変えません。要求を 2 つ足し、受入テストを足します。

- **SPEC-VERIFY-COMMON-OUTPUT-008**（ADDED）: 7 ツールの markdown の応答は、`scope.afterEof.objects` が 1 以上のとき、オブジェクトの定義の数・バイト数・「増分更新が途中で切れた見込みがあり、読んだのはその前の版である」ことを `scope` の節に 1 行で書く。`objects` が 0 で `bytes` が 1 以上のときは、バイト数と、オブジェクトの定義が無いことを 1 行で書く。`bytes` が 0 のときと `afterEof` が `null` のときは、行を書かない。
- **SPEC-VERIFY-EVALUATE-POLICY-007**（ADDED）: `scope.afterEof.objects` が 1 以上で、署名の辞書が 1 つ以上見つかったとき、`facts.note` に、並べた署名は前の版のもので、後から足された署名や変更が欠けているかもしれないことを書く。

### 変わらない振る舞い

- 公開版 0.48.0 の応答は 1 バイトも変わらない（`src/` を変えないため）。
- 既存の要求（COMMON-OUTPUT-006・007、EVALUATE-POLICY-006、VERIFY-SIGNATURES-010）。

### 対象外（いまの動作を書いておきます）

- `evaluate_policy` の markdown は、署名が見つかったときの `facts.note` を本文に出しません（出すのは `facts.signatures` が `null` のときだけ）。同じ内容は、発火した `POL-REVIEW-SIGNATURES-NOT-READ` の `reason` と、`scope` の節の行（COMMON-OUTPUT-008）に出ます。markdown にも出すなら `src/` の変更になるので、別の変更にします。

## 人が判断すること

1. **要求の分け方**: 既存の 006 を書き換えず、新しい ID（COMMON-OUTPUT-008・EVALUATE-POLICY-007）で足す案です。006 を MODIFIED にする案もありますが、006 のテスト名と Scenario を変えずに済む ADDED をおすすめします。
2. **markdown の文の固定の度合い**: Scenario は、文の全体ではなく、`follow the last %%EOF marker`・`probably cut short`・`no object definition` という語句があることを確かめます。言い回しを直せる余地を残すためです。
3. **版**: `src/` を変えないので、公開は要らないと見ています（仕様とテストだけの変更）。

## Impact

- `openspec/specs/common-output/spec.md`・`openspec/specs/evaluate-policy/spec.md` に要求が 1 つずつ増える。
- `tests/unit/objects-after-eof.test.ts` に受入テストが 24 件増える（7 ツール × 3 場合 + 3 件）。手元では、いまの `src/` で 24 件とも通り、該当の実装を外すと 15 件が落ちることを確かめてあります（落ちない 9 件は「行を書かない」「`facts.note` が無い・今までどおり」を固定するテスト）。
