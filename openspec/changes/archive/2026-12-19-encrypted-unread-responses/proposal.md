---
approved: 2026-12-19
pr: 61
implementation: required
targets: [validate-conformance, evaluate-policy]
---

# Proposal

## Why

暗号化文書に対する応答で、読めなかったことや判定していないことが、値の上では「無い」「不適合」と区別できない箇所が 2 つあります。

1. **shuji-bonji/pdf-verify-mcp#41**: `validate_conformance` の説明文は「permission-encrypted PDFs (empty user password) are decrypted automatically」と書いていますが、復号して判定するのは PDF/UA だけです。PDF/A は、鍵を導けても veraPDF を使う場面では `ENCRYPTED_PDF` で断ります（SPEC-VERIFY-VALIDATE-CONFORMANCE-010）。その `hint` は `engine: "native"` を勧めますが、native の応答の `compliant: false` が「暗号化だけで必ず `false` になる」ことと「native は部分集合の規則しか見ていない」ことを、`hint` からは読み取れません。また、鍵を導けた場合と導けなかった場合の `ENCRYPTED_PDF` を、`code` では区別できません（writer は `detail.keyDerived` で分けています）。0.38.0 の説明文にも同じ文が残っていることを 2026-12-19 に確認しました。
2. **shuji-bonji/pdf-verify-mcp#43**: 鍵を導けない文書の `evaluate_policy` は、署名の 3 項目を `null` にする一方で（SPEC-VERIFY-EVALUATE-POLICY-001）、`facts.hasDss` を `false`、`facts.padesLevels` を `[]`、`facts.content` の件数を `0`（`objectsRead: 0`）で返します。説明文は「facts.content is null when the inventory could not be taken … never 0」と書いています。

どちらも pdf-agent-stack#64（読めなかったファイルを「無い」と答えない）と同じ種類の件です。

## What Changes

- validate-conformance（ADDED 018）: PDF/A の `ENCRYPTED_PDF` は `detail.keyDerived`（真偽値）を返す。鍵を導けたときの `hint` は、native の結果が部分集合の規則の結果で、`no-encryption` の違反で必ず `compliant: false` になることを書く。説明文の「自動で復号する」は flavour ごとに書き分ける（PDF/UA は復号した写しを判定する。PDF/A は暗号化そのものが違反なので、受け取ったファイルとしては判定しない）。
- evaluate-policy（ADDED 003）: 鍵を導けないときは `facts.hasDss` と `facts.padesLevels` を `null` にする。
- evaluate-policy（ADDED 004）: 内容の目録で 1 つのオブジェクトも読めなかった（`objectsRead` が 0 で `unreadableObjects` が 1 以上）ときは、`facts.content` を `null` にし、advisory を「not counted」にする。一部だけ読めたときは、今までどおり件数を返し、advisory で「下限」と書く。

## 人が判断すること

1. **`hint` が `engine: "native"` を勧め続けるか**（#41 の「期待すること」の 2）。案は「勧め続け、部分集合であることと `no-encryption` で必ず落ちることを書く」です。暗号化された PDF/A を受け取ったときに、ほかに何が欠けているかを知る手段は native しかないためです。
2. **`facts.hasDss`・`facts.padesLevels` を `null` にする条件**。案は「鍵を導けないとき」（署名の 3 項目と同じ条件）です。カタログがオブジェクトストリームの外にあれば DSS の有無は読めることもありますが、署名の 3 項目と条件を揃えたほうが、受け側の分岐が 1 つで済みます。
3. **`objectsRead: 0` のとき、`facts.content` 全体を `null` にするか、件数だけを `null` にするか**（#43 の 2）。案は「全体を `null`」です。説明文がすでにそう書いており、受け側は `content === null` の 1 つで分けられます。
4. **版**: 応答の値が変わる（`false`・`[]`・`0` が `null` になる）ので minor の案です。

ID について: validate-conformance の 017 は、別の仕様 PR（shuji-bonji/pdf-verify-mcp#60、`ua-fonts-embedded`）が使っているので、この変更は 018 にしています。

## Impact

- `evaluate_policy` の `facts.hasDss`・`facts.padesLevels`・`facts.content` を読む受け側は、`null` を扱う必要がある（pdf-trust の Trust Report が該当する。`references/contract.md` の確認が要る）
- `verdict` は変わらない（鍵を導けない文書は今も `human_review_required`）
- `validate_conformance` の成功の応答は変わらない。変わるのは説明文と `ENCRYPTED_PDF` の `hint`・`detail`
