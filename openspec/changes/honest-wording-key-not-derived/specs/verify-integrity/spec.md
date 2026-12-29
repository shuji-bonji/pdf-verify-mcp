## ADDED Requirements

### Requirement: SPEC-VERIFY-VERIFY-INTEGRITY-012 鍵を導けない文書の notes に、署名が無いと書かない

文書が暗号化されていて鍵を導けない（`scope.authenticated: false`）ときは、`notes` に、署名の無い文書であると読める文を書かない（SHALL）。そのときの `notes` には、鍵を導けないので署名を探せなかったこと、署名の無い文書ではないこと、`password` を受け取る `verify_signatures` で読めることを書く（SHALL）。暗号化されていない無署名の文書の `notes` は変えない（SHALL）。

#### Scenario: 利用者パスワード付きの文書

- **WHEN** 利用者パスワード付きの暗号化文書を `verify_integrity` に渡す
- **THEN** `signatureCount` は `null` で、`notes` に `contains no signatures` が無く、`not a document without signatures` と `verify_signatures` がある

#### Scenario: 暗号化されていない無署名の文書は今までどおり

- **WHEN** 暗号化されていない無署名の文書を渡す
- **THEN** `notes` に `Document contains no signatures` がある
