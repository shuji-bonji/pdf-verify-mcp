---
approved: 2026-12-19
pr: 64
implementation: required
targets: [verify-integrity]
---

# Proposal

## Why

署名の後に DSS（長期検証の情報。ISO 32000-2 §12.8.4.3）を足した PDF で、`verify_integrity` のリビジョン差分が、DSS の部品を「何か分からない」「内容の変更」と分類します（shuji-bonji/pdf-verify-mcp#42）。

- DSS の `/Certs` と VRI の `/Cert` が参照する証明書のストリーム（辞書の鍵は `/Length` だけ）が `changeClass: unknown`
- `/Type /VRI` の辞書が `changeClass: content`

原因（`src/services/revision-diff.ts` の `classifyChange`）: 分類はオブジェクト自身の `/Type` と鍵だけで決めています。`/Type` を持つ辞書は、知らない型をすべて `content` にするので `VRI` は `content` になり、`/Type` も特徴的な鍵も無いストリームは `unknown` になります。DSS の辞書そのもの（`/Certs` などの鍵を持つ）だけが `signature` に分類されます。

影響: `content` は DocMDP の P=2・P=3 で許されない変更の種類なので、証明署名（P=2・P=3）の文書に DSS を足しただけで `violationAssessment` が `violated` になりえます。`unknown` は `indeterminate` になります。§12.8.2.2 は DSS と文書タイムスタンプの増分更新を許しています（P=1 の文書ではすでに `laterChangesAppearLtvOnly` として扱っている）。

## What Changes

- verify-integrity（ADDED 003）: カタログの `/DSS` から辿れるオブジェクト（`/Certs`・`/OCSPs`・`/CRLs` の要素、`/VRI` の値の辞書と、その `/Cert`・`/OCSP`・`/CRL`・`/TS` の要素）を、オブジェクト自身の `/Type` ではなく DSS からの参照で、`changeClass: signature`・`role: "DSS / validation-related data"` に分類する。

## 人が判断すること

1. **分類の値**。案は、DSS の辞書と同じ `signature` です。新しい値（例 `validation-data`）を作ると、`evaluate_policy` と DocMDP の判定の両方に足す箇所が増えます。
2. **どのリビジョンの DSS から辿るか**。案は「そのリビジョンで書かれたカタログ（無ければ、それより前で最後に書かれたカタログ）の `/DSS`」です。後のリビジョンで DSS から外されたオブジェクトを、前のリビジョンでは DSS の部品として扱えます。
3. **条文の確認**。§12.8.4.3（DSS）と §12.8.4.4（VRI）を pdf-spec-mcp で読み、`/TS` が VRI の鍵であることと、DSS の各配列がストリームの配列であることを、実装の PR で確かめて記録します（このクラウド環境に仕様 PDF が無いため、この仕様 PR では読んでいません）。
4. **版**: 分類が変わり、`violationAssessment` が `violated` から `permitted` に変わる文書があるので minor の案です。

## Impact

- DSS を足しただけの証明署名の文書で、`violationAssessment` が `violated`・`indeterminate` から `permitted` に変わる
- `evaluate_policy` の判定は、DSS を足しただけの文書では厳しくならなくなる
