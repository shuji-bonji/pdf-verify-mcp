## ADDED Requirements

### Requirement: SPEC-VERIFY-VERIFY-SIGNATURES-011 渡した password が合わないときは、note にそう書く

`password` を渡した呼び出しで鍵を導けなかったときは、001 と同じ形（成功の応答、`signatures: null`）のまま、`note` に、渡した `password` が文書に合わなかったことを書く（SHALL）。その `note` に、`password` を渡すように求める文と、空の利用者パスワードだけを試したと読める文を書かない（SHALL）。`password` を渡さなかった呼び出しの `note` は変えない（SHALL）。

#### Scenario: 誤った password を渡す

- **WHEN** 利用者パスワード付きの暗号化文書を、`password: "wrong"` 付きで `verify_signatures` に渡す
- **THEN** `isError` は無く、`signatures` は `null` で、`note` に `does not match` があり、`Supply the password` が無い

#### Scenario: password を渡さないときは今までどおり

- **WHEN** 同じ文書を `password` なしで渡す
- **THEN** `note` に `Supply the password` がある
