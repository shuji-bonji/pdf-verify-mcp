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
- **WHEN** 同じ文書を `response_format: "markdown"` で渡す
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

`check_revocation: "online"` で OCSP・CRL・caIssuers の URL に接続するとき、名前解決したアドレスと、IP アドレスで書かれたホストを、IANA の IPv4 / IPv6 Special-Purpose Address Registry で `Globally Reachable` が False のブロックとマルチキャストに当たらないか確かめ、当たれば接続しない（SHALL）。転送先も同じ検査を受ける（SHALL）。`PDF_VERIFY_PRIVATE_HOSTS`（カンマ区切り）か設定ファイルの `privateHosts` に書いたホストは検査しない（SHALL）。接続しなかった接続先の結果は `unknown` とし、`detail` に `not a public address` を書く（SHALL）。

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
