---
approved: 2026-12-26
pr: 93
implementation: required
targets: [common-output, verify-signatures, detect-pades-level, evaluate-policy, verify-integrity]
---

# Proposal

## Why

pdf-reader-mcp#151 の verify の分です。増分更新（ISO 32000-2 §7.5.6）の途中で切れたファイルは、最後の `startxref` が前の版のものになるので、前の版としてエラーなく読めます。足しかけの分に入っていた署名は読まれず、verify は「署名の無い文書」と同じ値を返します。`scope` にも、壊れていない文書と違う値はありません。

### 今の公開版での測定（pdf-verify-mcp 0.47.1、2026-12-26 JST）

1 つ目の版に pyHanko で署名を足した 87,750 バイトのファイルを、足した分の途中の 6 か所で切りました。相互参照ストリームの形の増分（42,173 バイト）と、暗号化された文書の増分（2 個）も、それぞれ 3 か所で切りました。結果はどれも同じです。

| ツール | 返った値 |
| --- | --- |
| `verify_signatures` | `signatures: []` |
| `verify_integrity` | `signatureCount: 0`、`revisionCount: 1`、`revisionChain: { status: "complete", missing: [] }` |
| `evaluate_policy` | `verdict: use_with_caution`、`POL-CAUTION-UNSIGNED`（No signatures） |
| 全ツールの `scope` | `recovered: false`、`chainStop.kind: complete`、`missingObjects: []` |

最後の `%%EOF` だけが無いファイルは、足した分の相互参照節まで読めるので、署名を `invalid`、判定を `reject`（`POL-REJECT-INVALID`）と答えます。こちらは今のままで正しい答えです。

### 手がかり

`@normativepdf/recover` の次の版（recover#8、案 0.3.0）が、`scope.afterEof: { bytes, objects } | null` を返します。起点は「ファイルの中で最後の `startxref` の後ろにある最初の `%%EOF` の直後」で、`bytes` は最初の空白でないバイトから末尾までの長さ、`objects` はそこにある `N G obj` の数です。切った検体はどれも `objects` が 1 以上、normativepdf のコーパス 2,914 個には `objects` が 1 以上のものが 0 個、バイトだけのものが 2 個（PDF/A 6.1.3 の不適合の検体）でした。

### 条文（Mac の pdf-spec-mcp 0.15.0 で確認）

- §7.5.5 は、ファイルの最後の行が `%%EOF` だけであることを shall で求めます（主語はファイル）。
- §7.5.6 は、足した trailer がそれぞれ自分の `%%EOF` で終わることを shall で求めます。
- `%%EOF` の後ろにバイトがあるファイルや、完結していない更新を、読む側がどう扱うかを定めた文はありません。

そのため、応答の根拠は「最後の `%%EOF` の後ろにオブジェクトの定義がある」という観測に置きます。「増分更新が途中で切れた」は原因の見立てとして文に書きます。`human_review_required` は規格から導かれる判定ではなく、family の方針です（読めていない署名があるかもしれないので、「署名なし」と言い切らない。2026-12-26 に本人が決定）。

## What Changes

前例は変更 `missing-objects-not-absent`（0.44.0。参照先が欠けて署名が見つからなかったときは `null` にする）です。同じ形を、`scope.afterEof.objects` が 1 以上のときにも当てます。

- **`scope.afterEof` を 7 ツールが返す**（COMMON-OUTPUT-006）。recover の値をそのまま写す。`bytes` だけが正のとき（`objects` は 0）は、値を返すだけで、ほかの項目を変えない。
- **`scope.afterEof.objects` が 1 以上で、署名の辞書が 1 つも見つからなかったとき**:
  - `verify_integrity` の `signatureCount`・`documentTimestampCount`・`signaturesWithLaterChanges` と、`evaluate_policy` の `facts` の同じ項目を `null` にする（COMMON-OUTPUT-007）。
  - `verify_signatures` の `signatures` を `null` にし、`note` に理由を書く（VERIFY-SIGNATURES-010）。
  - `detect_pades_level` の `levels` を `null` にし、`note` に理由を書く（DETECT-PADES-LEVEL-003）。
  - `evaluate_policy` は `POL-CAUTION-UNSIGNED`・`POL-REVIEW-UNSIGNED-REQUIRED` を発火させず、`POL-REVIEW-SIGNATURES-NOT-READ`（`human_review_required`）を発火させる（EVALUATE-POLICY-006）。
- **`scope.afterEof.objects` が 1 以上で、署名の辞書が 1 つ以上見つかったとき**: 見つかった署名は今までどおり並べて検証する。そのうえで `verify_signatures` の `note` に、読んでいない分があることを書き、`evaluate_policy` は `POL-REVIEW-SIGNATURES-NOT-READ` を発火させる（`reject` の規則が発火していれば、判定は `reject` のまま）。
- **`verify_integrity` の `revisionChain`** は、`scope.afterEof.objects` が 1 以上のとき `status: "partial"`、`missing` に `"newest"` を入れる。`revisionCountAgreement.causes` に `chain-incomplete` を入れ、`notes` に理由を書く（VERIFY-INTEGRITY-004）。
- 依存の `@normativepdf/recover` を、`afterEof` を返す版（案 0.3.0）に上げる。

### 変わらない振る舞い

- `scope.afterEof` が `{ bytes: 0, objects: 0 }` の文書（コーパスの 2,912 個）と、`objects` が 0 の文書の応答は、`scope.afterEof` が増えるほかは変わらない。
- 最後の `%%EOF` だけが無いファイル（`afterEof: null`）は、今までどおり署名を `invalid` と答える。
- 既存の要求（COMMON-OUTPUT-004・005、VERIFY-SIGNATURES-009、DETECT-PADES-LEVEL-002、EVALUATE-POLICY-005）。

### 対象外

- 後ろにあるオブジェクトを読んで、署名を探すこと。相互参照節に載っていないオブジェクトで、署名の対象（`/ByteRange`）も欠けている。
- 1 つ目の版の `%%EOF` ちょうどで切れたファイル。後ろにバイトが無いので、壊れていない 1 版のファイルと見分けられない。
- `validate_conformance`・`validate_clauses`・`identify_conformance` の判定。`scope.afterEof` を返すだけにする。§7.5.5 への適合を pdf-constraints の制約にするかは別の変更。
- pdf-reader-mcp と pdf-trust-skill の対応（それぞれ別の提案）。

## 前提

- recover#8 のマージと公開（案 0.3.0）。
- `@shuji-bonji/pdf-constraints` 0.11.1 は recover 0.2.3 に固定している。verify だけを上げると recover が 2 つ入るので、pdf-constraints を先に、recover の新しい版に上げて公開する（振る舞いは変えない版上げ）。

## Capabilities

- `common-output`（ADDED: 006・007）
- `verify-signatures`（ADDED: 010）
- `detect-pades-level`（ADDED: 003）
- `evaluate-policy`（ADDED: 006）
- `verify-integrity`（ADDED: 004）

## 人が判断すること

1. **署名が 1 つ以上見つかったときも `human_review_required` にすること。** 案は「する」。切れた分に、後から足された署名や変更が入っていた見込みがあり、見つかった署名が有効でも、手元のファイルは完全ではない。「しない」案では、見つかった署名だけで判定し、`note` と `scope` にだけ書く。この場合は測定していない（実装のときに検体を作って確かめる）。
2. **規則の ID。** 案は既存の `POL-REVIEW-SIGNATURES-NOT-READ` に理由の文を足す。新しい ID（例 `POL-REVIEW-OBJECTS-AFTER-EOF`）を作る案もある。新しい ID にすると、pdf-trust-skill の規則の表に 1 行増える。
3. **`revisionChain.missing` の値。** 案は既存の `"newest"`（最後に足された分が一覧に無い）を使う。いまの説明文は「最後の `startxref` が読める節を指していなかった」ときの値と書いているので、説明文に「または、最後の `%%EOF` の後ろにオブジェクトの定義がある」を足す。新しい値を作る案もある。
4. **`bytes` だけが正のとき（`objects` は 0）は、値を返すだけにすること。** 案は「返すだけ」。コーパスの 2 個は PDF/A の不適合の検体で、署名を読めていない見込みを示すものではない。
5. **版。** 案は 0.48.0。
