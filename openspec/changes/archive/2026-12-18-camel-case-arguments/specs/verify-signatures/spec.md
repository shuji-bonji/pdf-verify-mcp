## MODIFIED Requirements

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
