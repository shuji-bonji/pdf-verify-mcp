---
approved: 2026-12-20
pr: 73
implementation: required
targets: [verify-signatures, common-errors]
---

# Proposal

## Why

`verify_signatures` は、ファイル全体を `readFile` でメモリーに載せ（`parsePdf`）、さらに `/ByteRange` の 2 つの範囲を `extractSignedBytes` で 1 つの配列に複製してから、ハッシュと pkijs の `SignedData.verify({ data })` に渡しています。署名の対象はファイルのほぼ全体なので、ファイルの約 2 倍の大きさの配列を同時に持ちます。

shuji-bonji/pdf-agent-stack#74 の 2026-12-14 の決定（[コメント](https://github.com/shuji-bonji/pdf-agent-stack/issues/74#issuecomment-7682198701)）で、「範囲ごとの読みへの切り替えを先に進める（verify の署名の検証、writer の増分更新）。2 段の上限はその後」となりました。この変更はその 1 番目です。設計の文書（2026-12-19）の案 A に沿います。

pkijs の `SignedData.verify` は、切り離された署名（PAdES はすべてこれ）では `data` に対象のバイト列全体を求めます。範囲ごとに読むには、pkijs の `verify` を使わず、次の 2 つを自分で行います。

1. 対象のハッシュを塊ごとに取り、署名属性 `messageDigest` と比べる（今も `digestMatches` として独立に比べている）。
2. 署名属性（`signedAttrs`）の DER（RFC 5652 §5.4 で、`[0] IMPLICIT` を `SET OF` に置き換えたもの）に対する署名を、署名者の証明書の公開鍵で検証する。署名属性は数 KB です。

## What Changes

- verify-signatures（ADDED 005）: `verify_signatures` は、ファイルを読み口（`ByteSource`）で開き、壊れていない文書ではファイル全体を 1 度に読まない。`/ByteRange` の範囲は複製せず、64 KiB 以下の塊で読んでハッシュに渡す。
- verify-signatures（ADDED 006）: 署名属性のある署名は、`messageDigest` との一致と、署名属性の DER に対する署名の検証の両方が成り立つときだけ `signatureVerified: true` にする。署名属性の無い署名は、対象のバイト列を塊ごとに署名の検証へ渡す。応答の `verdict`・`signatureVerified`・`digestMatches`・`notes` は 0.40.0 と同じにする。
- verify-signatures（ADDED 007）: 文書タイムスタンプ（`ETSI.RFC3161`）と、署名タイムスタンプの照合を、TSTInfo の `messageImprint` と塊ごとのハッシュを比べ、TSA の署名を TSTInfo の上で検証する形にする。
- common-errors（ADDED 007）: 範囲ごとに読んでいる途中でファイルが書き換わったら、`INVALID_ARGUMENT`・`detail.reason: "FILE_CHANGED"` で返す（pdf-reader-mcp の SPEC-READER-COMMON-ERRORS-010 と同じ形）。

変えないもの:

- 応答の形と項目名。`cms.error` の文は pkijs の文ではなくなるので変わる（分岐に使う値ではない）。
- 大きさの上限（SPEC-VERIFY-COMMON-ERRORS-006、既定 200 MiB）。上限の見直しは #74 の 2 段の上限で、範囲ごとの読みに切り替えた後に決める。
- `verify_integrity`（リビジョンの差分）・`validate_conformance`・`evaluate_policy` の内容の目録は、今のまま全体を読む。設計の文書の順で、この後に替える。

## 人が判断すること

1. **案 A で進めてよいか。** pkijs の `verify` を外し、署名属性の検証を自分で書きます。pkijs 3.x に、ハッシュを先に渡して検証する口が無いことは、実装 PR の最初に型定義と実装で確かめ、あればそちらを使います（その場合も 005〜007 の要求は変わりません）。
2. **`detect_pades_level` と `evaluate_policy` の扱い。** どちらも同じ `extractSignedBytes` を使っています。この変更で照合の部品（塊ごとのハッシュ）を共通にするので、`detect_pades_level` の文書タイムスタンプの照合も同じ部品に替える案です。ただし両ツールは `parsePdf` で全体を読むままなので、メモリーの要求（005）は `verify_signatures` だけに書きます。
3. **壊れた文書の扱い。** 相互参照表を組み直す文書（ISO 32000-2 Annex C）は、recover がファイル全体を 1 度に読みます。この道は今のまま全体を読み、上限（006）で守ります。#74 の 2 段の上限で扱いを決めます。
4. **版。** 新しいエラーの理由（`FILE_CHANGED`）が増えるので minor（0.41.0）の案です。

## Impact

- `src/services/pdf-parser.ts`: 読み口で開く `parsePdf` の道（`ParsedPdf.bytes` を持たない形）。
- `src/services/file-byte-source.ts`（新規）: reader の同名のファイルと同じ形の読み口（塊の保存、`FILE_CHANGED` の確認）。
- `src/services/cms-verifier.ts`: `verifyCms`・`verifyTimestampToken` が、バイト列の代わりに「範囲を塊で渡す関数」を受け取る。署名属性の DER に対する署名の検証を足す。
- `src/services/verification-service.ts`: `extractSignedBytes` を使わない。
- テスト: 既存の受入テストはそのまま通ること。ECDSA P-256・RSA-PSS・署名属性の無い `adbe.pkcs7.detached` の検体を足す。
