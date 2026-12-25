---
approved: 2026-12-26
pr: 95
implementation: required
targets: [verify-integrity]
---

# Proposal

## Why

公開版（pdf-verify-mcp 0.48.0）で、増分更新の途中で切れた PDF を pdf-trust の手順どおりに監査したところ、`verify_integrity` の markdown の本文に、その文書に当てはまらない原因が出ていました。

```
- Revision history: **PARTIAL** — the newest revision (the last "startxref" was unreadable, so an older entry point was used) is not in the list below
```

この文書では、最後の `startxref` は読めています（`scope.newestSectionUnreadable` は `false`）。一覧が完全でない理由は、最後の `%%EOF` の後ろにオブジェクトの定義があること（`scope.afterEof.objects` が 1 以上。SPEC-VERIFY-VERIFY-INTEGRITY-004）です。同じ応答の `Notes` と、JSON の `notes` は正しい理由を書いています。

`src/utils/formatter.ts` の `revisionChainLine` は、`revisionChain.missing` に `newest` があると、いつもこの文を書きます。0.47.x までは `newest` が入るのは最後の `startxref` が読めなかったときだけでしたが、0.48.0 で 2 つ目の場合（`scope.afterEof.objects` が 1 以上）が足され、文が追随していませんでした。この行は `openspec/specs/` に要求がありません。

## What Changes

- **SPEC-VERIFY-VERIFY-INTEGRITY-005**（ADDED）: `verify_integrity` の markdown の `Revision history` の行は、`revisionChain.missing` に `newest` があるとき、その理由を `scope` から書く。最後の `startxref` が読めなかった（`scope.newestSectionUnreadable` が `true`）ときだけ、そう書く。`scope.afterEof.objects` が 1 以上のときは、最後の `%%EOF` の後ろにオブジェクトの定義があり、最後に足された分を読んでいないことを書く。両方が当てはまるときは両方を書く。
- `src/utils/formatter.ts` の `revisionChainLine` に `scope` を渡し、上のとおりに文を選ぶ。

`scope.afterEof.objects` が 1 以上のときの文の案:

```
- Revision history: **PARTIAL** — the newest revision (object definitions follow the last %%EOF marker, so the last append was not read) is not in the list below
```

### 変わらない振る舞い

- JSON の応答（`revisionChain`・`revisionCountAgreement`・`notes`）は 1 バイトも変わらない。
- 最後の `startxref` が読めなかった文書、`missing` が `oldest` だけの文書、`complete`・`unwalkable` の文書の markdown は、今までどおりの文になる。
- markdown の `scope` の節の行（SPEC-VERIFY-COMMON-OUTPUT-008）と `Notes`。

### 対象外

- markdown の `scope` の節の「chain complete」（`scope.chainStop.kind`）と、すぐ下の `Revision history: **PARTIAL**`（`revisionChain.status`）が並ぶこと。2 つは別の項目で、どちらも正しい値です。言い回しを変えるなら別の変更にします。

## 人が判断すること

1. **理由を書くか、端だけを書くか**: `revisionChainLine` のコメントは「どちらの端が無いかを書き、原因は `notes` に置く」としていますが、いまの文は原因も書いています。原因を消して端だけにする案もあります。その場合、最後の `startxref` が読めなかった文書の文も変わります。今までの文を変えずに済む「理由を `scope` から選ぶ」案をおすすめします。
2. **markdown の文の固定の度合い**: Scenario は文の全体ではなく、`follow the last %%EOF marker` があること、`was unreadable` が無いことを確かめます（COMMON-OUTPUT-008 と同じ決め方）。
3. **版**: markdown の文だけが変わる修正なので、patch（0.48.1）の案です。

## Impact

- `openspec/specs/verify-integrity/spec.md` に要求が 1 つ増える。
- `src/utils/formatter.ts`（`revisionChainLine` と、その呼び出し）。
- `tests/unit/objects-after-eof.test.ts` に受入テストを足す。
- `CHANGELOG.md` の `[Unreleased]`。
- pdf-trust-skill の本文は、この行の文に依存していません（`revisionChain` の値で分岐するよう書いてあります）。マージの順番の制約はありません。
