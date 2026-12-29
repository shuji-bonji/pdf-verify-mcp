---
spec_id: VERIFY
kind: tool
introduced_by: unauthenticated-encrypted-document
---
# verify-signatures Specification

## Purpose
`verify_signatures` ツールが、署名の暗号学的な検証と、信頼・失効の評価を報告するときの規則を定めます。この初版には、鍵を導けない暗号化文書で署名フィールドを探せなかったことを、空の一覧ではなく `signatures: null` と `note` で示す振る舞いだけを書きます。検証の中身は既存のテスト（`tests/unit/verify-signatures.test.ts`）が固定しています。

## Requirements

### Requirement: SPEC-VERIFY-VERIFY-SIGNATURES-001 鍵を導けない文書では、署名を探せなかったことを null と note で示す

文書が暗号化されていて鍵を導けない（`scope.authenticated: false`）ときは、成功の応答のまま、`signatures` を `[]` ではなく `null` にし、`note` に「鍵を導けないので署名フィールドを探せなかった。署名の無い文書ではない」という趣旨の英語の文を書く（SHALL）。markdown でも「No signatures」と書かない（SHALL）。

#### Scenario: 利用者パスワード付きの文書
- **WHEN** 利用者パスワード付きの暗号化文書を `password` なしで `verify_signatures` に渡す
- **THEN** `signatures` は `null`、`note` が空でない文字列

#### Scenario: markdown で No signatures と書かない
- **WHEN** 同じ文書を `responseFormat: "markdown"` で渡す
- **THEN** 本文に `No signature` の文字列が無く、署名を探せなかったことが書いてある

#### Scenario: 暗号化されていない無署名の文書は空の一覧
- **WHEN** 暗号化されていない無署名の文書を渡す
- **THEN** `signatures` は `[]` で、`note` が無い

### Requirement: SPEC-VERIFY-VERIFY-SIGNATURES-002 信頼の根拠は引数で受け取らず、起動時の設定から読む

`verify_signatures` と `evaluate_policy` は、信頼アンカーと信頼する OCSP レスポンダーをツールの引数で受け取らない（SHALL）。inputSchema に `trust_anchors`・`trusted_ocsp_responders` を置かず、渡されたら引数の誤りとして断る（SHALL）。信頼アンカーは環境変数 `PDF_VERIFY_TRUST_ANCHORS` か設定ファイルの `trustAnchors`、信頼する OCSP レスポンダーは環境変数 `PDF_VERIFY_TRUSTED_OCSP_RESPONDERS` か設定ファイルの `trustedOcspResponders` から読む（SHALL）。環境変数は OS のパスの区切り文字でフォルダーとファイルを並べられ、設定ファイルより優先する（SHALL）。

#### Scenario: 引数で渡すと断る

- **WHEN** `verify_signatures` と `evaluate_policy` に `trust_anchors` か `trusted_ocsp_responders` を渡す
- **THEN** 4 通りとも isError である

#### Scenario: 設定ファイルの trustAnchors を読む

- **WHEN** 設定ファイルに `trustAnchors` として CA 証明書のパスを書き、その CA が発行した証明書で署名した PDF を検証する
- **THEN** `trust.status` は `trusted` である

#### Scenario: 環境変数は区切り文字で並べられ、設定ファイルより優先する

- **WHEN** 設定ファイルの `trustAnchors` に存在しないパスを書き、`PDF_VERIFY_TRUST_ANCHORS` に存在しないフォルダーと CA 証明書のファイルを区切り文字で並べる
- **THEN** `trust.status` は `trusted` である

#### Scenario: 設定が無ければ not_evaluated

- **WHEN** 環境変数も設定ファイルも無いまま検証する
- **THEN** `trust.status` は `not_evaluated` である

### Requirement: SPEC-VERIFY-VERIFY-SIGNATURES-003 オンラインの失効確認は、公開でないアドレスに接続しない

`checkRevocation: "online"` で OCSP・CRL・caIssuers の URL に接続するとき、名前解決したアドレスと、IP アドレスで書かれたホストを、IANA の IPv4 / IPv6 Special-Purpose Address Registry で `Globally Reachable` が False のブロックとマルチキャストに当たらないか確かめ、当たれば接続しない（SHALL）。転送先も同じ検査を受ける（SHALL）。`PDF_VERIFY_PRIVATE_HOSTS`（カンマ区切り）か設定ファイルの `privateHosts` に書いたホストは検査しない（SHALL）。接続しなかった接続先の結果は `unknown` とし、`detail` に `not a public address` を書く（SHALL）。

#### Scenario: CRL 配布点が 127.0.0.1 なら接続しない

- **WHEN** CRL 配布点が `http://127.0.0.1:<port>/ca.crl` の証明書で署名した PDF を `online` で検証する
- **THEN** そのポートへの接続は無く、`revocation.status` は `unknown`、`revocation.detail` に `not a public address` がある

#### Scenario: 名前解決の結果が公開でなければ接続しない

- **WHEN** 名前解決が `127.0.0.1` を返すホストの URL を取得する
- **THEN** `not a public address` で失敗する

#### Scenario: privateHosts のホストには接続し、転送先は改めて検査する

- **WHEN** `PDF_VERIFY_PRIVATE_HOSTS` を `127.0.0.1` にして、`10.0.0.1` へ転送する URL を取得する
- **THEN** 最初の接続は行い、転送先の `10.0.0.1` で失敗する

#### Scenario: 特別用途のアドレスを公開でないと判定する

- **WHEN** `127.0.0.1`・`10.1.2.3`・`169.254.169.254`・`::1`・`::ffff:127.0.0.1`・`fd00::1` と `8.8.8.8` を判定する
- **THEN** 前の 6 つは公開でなく、`8.8.8.8` は公開である

### Requirement: SPEC-VERIFY-VERIFY-SIGNATURES-004 オンラインの失効確認の応答は上限までしか読まない

OCSP・CRL・caIssuers の応答の本文は、`PDF_VERIFY_MAX_REVOCATION_BYTES`（既定 33554432 バイト）を超えたところで読むのをやめ、その接続先の結果を `unknown` とする（SHALL）。

#### Scenario: 上限を超える応答を読まない

- **WHEN** `PDF_VERIFY_MAX_REVOCATION_BYTES` を 1024 にして、4096 バイトの応答を返す URL を取得する
- **THEN** `larger than 1024` で失敗する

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

### Requirement: SPEC-VERIFY-VERIFY-SIGNATURES-008 範囲ごとに読める文書は、大きさの上限で断らない

`verify_signatures` は、相互参照表を組み直さずに読める文書を、SPEC-VERIFY-COMMON-ERRORS-006 の大きさの上限で断らない（SHALL）。相互参照表を組み直す文書（ISO 32000-2 Annex C）では、ファイル全体を読む前にファイルの大きさを上限と比べ、超えていれば 006 と同じ `error`・`hint`・`detail`・`next_actions` の `FILE_TOO_LARGE` で断る（SHALL）。パスの検査（SPEC-VERIFY-COMMON-ERRORS-004）は、大きさにかかわらず、中身を読む前に行う（SHALL）。

#### Scenario: 上限を超える壊れていない署名付きの PDF を検証する

- **WHEN** `PDF_VERIFY_MAX_FILE_SIZE_MB` を `1` にして、1 MiB を超える、相互参照表が壊れていない署名付きの PDF を `verify_signatures` に渡す
- **THEN** `FILE_TOO_LARGE` にならず、署名ごとの `verdict` は上限を上げて渡した場合と同じ

#### Scenario: 相互参照表を組み直す文書は上限で断る

- **WHEN** `PDF_VERIFY_MAX_FILE_SIZE_MB` を `1` にして、1 MiB を超え、`startxref` がどこも指していない PDF を `verify_signatures` に渡す
- **THEN** `code` は `FILE_TOO_LARGE`、`detail.limitBytes` は 1048576

#### Scenario: 上限を超えても、パスの検査は先に行う

- **WHEN** `PDF_VERIFY_MAX_FILE_SIZE_MB` を `1` にして、存在しないパスを `verify_signatures` に渡す
- **THEN** `code` は `DOC_NOT_FOUND`

### Requirement: SPEC-VERIFY-VERIFY-SIGNATURES-009 参照先が欠けて署名が見つからなかったときは、一覧を null にする

`scope.missingObjects`（SPEC-VERIFY-COMMON-OUTPUT-004）が 1 件以上あり、署名の辞書が 1 つも見つからなかったときは、`signatures` を `[]` ではなく `null` にし、`note` に「参照先のオブジェクトがファイルに無いので署名を探しきれなかった。署名の無い文書ではない」という趣旨の英語の文を書く（SHALL）。markdown でも `No signature` と書かない（SHALL）。署名の辞書が 1 つ以上見つかったときは、見つかった署名を今までどおり並べて検証する（SHALL）。

#### Scenario: 署名フィールドの前で切れたファイル

- **WHEN** 署名フィールドの前で切れていて `startxref` の無いファイルを `verify_signatures` に渡す
- **THEN** `signatures` は `null`、`note` に `not a document without signatures` がある

#### Scenario: markdown で No signatures と書かない

- **WHEN** 同じファイルを `responseFormat: "markdown"` で渡す
- **THEN** 本文に `No signature` が無い

#### Scenario: 署名辞書の後で切れたファイル

- **WHEN** 同じ署名付きの PDF を、署名辞書の後で切って渡す
- **THEN** `signatures` は 1 件で、その `verdict` は `invalid`

### Requirement: SPEC-VERIFY-VERIFY-SIGNATURES-010 最後の %%EOF の後ろにオブジェクトがあるときは、読んでいない分があることを書く

`scope.afterEof.objects`（SPEC-VERIFY-COMMON-OUTPUT-006）が 1 以上で、署名の辞書が 1 つも見つからなかったときは、`signatures` を `[]` ではなく `null` にし、`note` に「最後の `%%EOF` の後ろにオブジェクトの定義があり、増分更新が途中で切れた見込みがある。読んだのは前の版で、署名の無い文書ではない」という趣旨の英語の文を書く（SHALL）。markdown でも `No signature` と書かない（SHALL）。署名の辞書が 1 つ以上見つかったときは、見つかった署名を今までどおり並べて検証し、`note` に、最後の `%%EOF` の後ろに読んでいないオブジェクトの定義があることを書く（SHALL）。

#### Scenario: 署名を足した増分の途中で切れたファイル

- **WHEN** 無署名の文書に署名を増分更新で足し、足した分の途中で切って渡す
- **THEN** `signatures` は `null`、`note` に `not a document without signatures` と `scope.afterEof` がある

#### Scenario: markdown で No signatures と書かない

- **WHEN** 同じファイルを `responseFormat: "markdown"` で渡す
- **THEN** 本文に `No signature` が無い

#### Scenario: 2 つ目の署名を足した増分の途中で切れたファイル

- **WHEN** 署名付きの文書に 2 つ目の署名を増分更新で足し、足した分の途中で切って渡す
- **THEN** `signatures` は 1 件で、その `verdict` は切る前の 1 つ目の署名と同じ。`note` に `scope.afterEof` がある

#### Scenario: 最後の %%EOF だけが無いファイルは今までどおり

- **WHEN** 署名を増分更新で足した文書の、最後の `%%EOF` だけを取り除いて渡す
- **THEN** `scope.afterEof` は `null`、`signatures` は 1 件で、その `verdict` は `invalid`

### Requirement: SPEC-VERIFY-VERIFY-SIGNATURES-011 渡した password が合わないときは、note にそう書く

`password` を渡した呼び出しで鍵を導けなかったときは、001 と同じ形（成功の応答、`signatures: null`）のまま、`note` に、渡した `password` が文書に合わなかったことを書く（SHALL）。その `note` に、`password` を渡すように求める文と、空の利用者パスワードだけを試したと読める文を書かない（SHALL）。`password` を渡さなかった呼び出しの `note` は変えない（SHALL）。

#### Scenario: 誤った password を渡す

- **WHEN** 利用者パスワード付きの暗号化文書を、`password: "wrong"` 付きで `verify_signatures` に渡す
- **THEN** `isError` は無く、`signatures` は `null` で、`note` に `does not match` があり、`Supply the password` が無い

#### Scenario: password を渡さないときは今までどおり

- **WHEN** 同じ文書を `password` なしで渡す
- **THEN** `note` に `Supply the password` がある
