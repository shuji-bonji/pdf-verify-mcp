## ADDED Requirements

### Requirement: SPEC-VERIFY-VALIDATE-CONFORMANCE-018 PDF/A の ENCRYPTED_PDF は、鍵を導けたかと native の結果の意味を書く

PDF/A の判定で返す `ENCRYPTED_PDF` のエラーの本文には、`detail.keyDerived` に鍵を導けたかどうかを真偽値で置く（SHALL）。鍵を導けたとき（veraPDF を使う場面で断るとき）の `hint` は、`engine: "native"` の結果が内蔵の規則の部分集合の結果であることと、暗号化そのものが `no-encryption` の違反になるので `compliant` は必ず `false` になることを書く（SHALL）。ツールの説明文は、暗号化文書について PDF/UA（復号した写しを判定する）と PDF/A（受け取ったファイルとしては判定しない）を分けて書く（SHALL）。

#### Scenario: 鍵を導けた文書を veraPDF の場面で判定する
- **WHEN** veraPDF が使える状態で、空の利用者パスワードで開ける暗号化文書を `pdfa-2b`・`engine: "auto"` で判定する
- **THEN** `code` は `ENCRYPTED_PDF`、`detail.keyDerived` は `true`、`hint` に `no-encryption` がある

#### Scenario: 鍵を導けない文書
- **WHEN** 利用者パスワード付きの暗号化文書を、`password` なし・`flavour: "pdfa-2b"` で判定する
- **THEN** `code` は `ENCRYPTED_PDF`、`detail.keyDerived` は `false`

#### Scenario: 説明文
- **WHEN** `tools/list` で `validate_conformance` の `description` を読む
- **THEN** 暗号化文書の扱いが PDF/UA と PDF/A で分けて書かれ、PDF/A の暗号化文書を自動で復号して判定するとは書かれていない
