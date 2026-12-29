---
approved: 2026-12-29
pr: 104
implementation: required
targets: [verify-signatures, evaluate-policy, verify-integrity, validate-conformance]
---

# Proposal

## Why

2026-12-27〜29 の試用（公開版 0.48.1）で、応答の文が実際に起きたことと合わない点が見つかりました（#97、#98 の 2）。

1. **誤った `password` を渡しても、渡さなかったときと同じ文になる（#97 の 1）。** 利用者パスワードが空でない暗号化文書（AES-256、R=6）に、`verify_signatures`・`evaluate_policy` を `password: "wrong"` で呼ぶと、`note` は「could not be derived from the empty user password … Supply the password parameter to read them.」、`POL-REVIEW-SIGNATURES-NOT-READ` の reason は「without a password … supply the password」です。パスワードは渡しています。同じ入力に `validate_conformance` は `WRONG_PASSWORD` を返します。SPEC-VERIFY-VERIFY-SIGNATURES-001 と SPEC-VERIFY-EVALUATE-POLICY-001 は、`password` を渡さない場面だけを定めています。
2. **`verify_integrity` の notes が「署名が無い」と書く（#97 の 2）。** 同じ文書に `verify_integrity` を呼ぶと、`signatureCount` は `null`、`scope.authenticated` は `false` なのに、`notes` は `Document contains no signatures; integrity analysis is structural only.` です。`parsed.signatures.length === 0` だけを見ているためです。相互参照表を作り直したとき（`signaturesUnreachable`）と、最後の `%%EOF` の後ろにオブジェクトがあるときは、同じ箇所が「探せなかった」と書きます。`verify_integrity` に `password` の引数はありません。
3. **`validate_conformance`（engine `verapdf`）の `violations` の順が、呼び出しごとに変わることがある、という報告（#98 の 2）。** veraPDF 1.30.0 で、同じ入力・同じ引数の 3 回のうち 1 回だけ順が違いました（`ruleId` と `detail` の組は同じ）。クラウドの veraPDF 1.28.2 では再現していません。`src/services/verapdf.ts` は並べ替えをせず、veraPDF の出力の順のまま返します。ツールは `idempotentHint: true` を宣言しています。

## What Changes

- verify-signatures（ADDED 011）・evaluate-policy（ADDED 008）: `password` を渡して鍵を導けなかったときは、応答の形は今のまま（成功の応答、`signatures: null`）にし、`note` と規則の reason に、渡した `password` が合わなかったことを書く。「`password` を渡す」とは書かない。
- verify-integrity（ADDED 012）: 鍵を導けない文書では、`notes` に「署名が無い」と書かず、署名を探せなかったことと、`password` を受け取る `verify_signatures` で読めることを書く。
- validate-conformance（ADDED 020）: engine `verapdf` の `violations` を、条項の番号・テストの番号の順に並べて返す。

変えないもの: `code`・`isError`・`signatures` と数の項目の値、`scope.refusal`（normativepdf の文）、`password` を渡さなかったときの文、判定（`compliant`・`passedRules`・`failedRules`・verdict）、engine `native` の `violations` の順。

版の案: patch（文と、一覧の順だけが変わる）。

## 人が判断すること

本人はまだ次の点を選んでいません。おすすめの案で書きました。

1. **誤った `password` のときの応答（#97 の 1）。** おすすめ（Issue の案 A）: 成功の応答のまま、文だけを「渡した `password` が合わない」にする。
   - 別案 B: `validate_conformance` と同じく `WRONG_PASSWORD` のエラーにする。ツールの間で揃いますが、`evaluate_policy` が判定（`human_review_required`）を返さなくなり、受け側の Skill（pdf-trust）の流れが変わります。
2. **`violations` を並べ替えるか（#98 の 2）。** おすすめ: 並べ替える。再現していない報告ですが、並べ替えは判定を変えず、同じ入力に同じ順を返せます。
   - 別案: 今のまま（veraPDF の出力の順）にし、Issue の項目を閉じる。
3. **並べ替えの鍵。** おすすめ: 規格の名前、条項の番号（`.` で区切った数を数として比べる）、テストの番号の順。`ruleId` の文字列の順だと `6.10` が `6.2` より前に来ます。

1 本の PR で、仕様 → 承認 → 実装 → archive の順に進めます（AGENTS.md）。同じ PR に、仕様に関わらない文の修正（#98 の 1、§7.6.4.3.2 の引用）を入れています。
