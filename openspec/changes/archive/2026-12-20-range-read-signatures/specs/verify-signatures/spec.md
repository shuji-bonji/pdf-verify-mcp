## ADDED Requirements

### Requirement: SPEC-VERIFY-VERIFY-SIGNATURES-005 verify_signatures はファイル全体を 1 度に読まず、署名の対象を複製しない

`verify_signatures` は、ファイルを読み口（`ByteSource`）で開き、相互参照表を組み直さずに読める文書では、ファイル全体を 1 度に読まない（SHALL）。`/ByteRange` の 2 つの範囲は 1 つの配列に複製せず、65,536 バイト以下の塊で読んでハッシュと署名の検証に渡す（SHALL）。相互参照表を組み直す文書（ISO 32000-2 Annex C）は、この要求の対象外とする。

#### Scenario: 1 度に読む長さは 65,536 バイト以下

- **WHEN** 4 MiB を超える署名付きの PDF を、読んだ回数と長さを記録する読み口で開いて `verify_signatures` の検証を行う
- **THEN** 1 回の読み取りの長さはどれも 65,536 バイト以下である

#### Scenario: 署名の対象の範囲を読み、結果は全体を渡したときと同じ

- **WHEN** 同じ PDF を、読み口で開いた場合とファイル全体の配列で開いた場合で検証する
- **THEN** 読み口では `/ByteRange` の 2 つの範囲のすべてのバイトが読まれ、2 つの場合の `verdict`・`cms.signatureVerified`・`cms.digestMatches`・`notes` は同じである

### Requirement: SPEC-VERIFY-VERIFY-SIGNATURES-006 署名の検証は、ハッシュの一致と署名属性に対する署名の両方で決める

署名属性（`signedAttrs`）のある署名では、`/ByteRange` の範囲のハッシュが署名属性 `messageDigest` と一致し、かつ署名属性の DER（RFC 5652 §5.4）に対する署名が署名者の証明書の公開鍵で検証できるときだけ、`cms.signatureVerified` を `true` にする（SHALL）。ハッシュが一致しないときは `cms.digestMatches` を `false`、`cms.signatureVerified` を `false` にする（SHALL）。署名属性の無い署名では、`/ByteRange` の範囲を塊ごとに署名の検証へ渡す（SHALL）。0.40.0 で検証できた署名のアルゴリズムは、同じ `verdict`・`cms.signatureVerified`・`cms.digestMatches`・`notes` を返す（SHALL）。`cms.error` の文は変わってよい。

#### Scenario: 改ざんの無い署名は 0.40.0 と同じ

- **WHEN** RSA（PKCS#1 v1.5）・RSA-PSS・ECDSA P-256 で署名した `ETSI.CAdES.detached` と `adbe.pkcs7.detached` の PDF を検証する
- **THEN** どれも `verdict` は `valid`、`cms.signatureVerified` は `true`、`cms.digestMatches` は `true` である

#### Scenario: 署名の対象を書き換えると無効

- **WHEN** 上の PDF の、`/ByteRange` の範囲の中の 1 バイトを書き換えて検証する
- **THEN** `verdict` は `invalid`、`cms.digestMatches` は `false`、`cms.signatureVerified` は `false` である

#### Scenario: 署名属性を書き換えると署名の検証が通らない

- **WHEN** 署名属性の中の `signingTime` の値を書き換え、`messageDigest` は変えずに検証する
- **THEN** `cms.digestMatches` は `true`、`cms.signatureVerified` は `false`、`verdict` は `invalid` である

#### Scenario: 署名属性の無い署名

- **WHEN** 署名属性を持たない `adbe.pkcs7.detached` の PDF を、改ざん前と、`/ByteRange` の範囲の 1 バイトを書き換えた後で検証する
- **THEN** 改ざん前は `cms.signatureVerified` が `true`、書き換えた後は `false` である

### Requirement: SPEC-VERIFY-VERIFY-SIGNATURES-007 タイムスタンプは messageImprint と塊ごとのハッシュを比べ、TSA の署名を TSTInfo の上で検証する

文書タイムスタンプ（`ETSI.RFC3161`）では、TSTInfo の `messageImprint` を、`/ByteRange` の範囲を塊ごとにハッシュした値と比べ、TSA の署名は封入された TSTInfo の上で検証する（SHALL）。対象のバイト列全体を TSA の署名の検証に渡さない（SHALL）。署名タイムスタンプ（署名の非署名属性の `signatureTimeStampToken`）も、`messageImprint` を署名の値のハッシュと比べる今の照合を変えない（SHALL）。

#### Scenario: 文書タイムスタンプは 0.40.0 と同じ

- **WHEN** 文書タイムスタンプの付いた PDF を、改ざん前と、`/ByteRange` の範囲の 1 バイトを書き換えた後で検証する
- **THEN** 改ざん前は `verdict` が `valid`、書き換えた後は `verdict` が `invalid` で、`notes` に `messageImprint does not match` がある

#### Scenario: 署名タイムスタンプの照合は変わらない

- **WHEN** 署名タイムスタンプの付いた署名の PDF を検証する
- **THEN** `cms.signatureTimestamp.imprintMatches` と `cms.signatureTimestamp.signatureVerified` は 0.40.0 と同じ値である
