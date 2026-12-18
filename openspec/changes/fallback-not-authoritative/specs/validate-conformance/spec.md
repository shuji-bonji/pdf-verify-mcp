## MODIFIED Requirements

### Requirement: SPEC-VERIFY-VALIDATE-CONFORMANCE-014 veraPDF で判定しなかったことを、結果の前に報告する

veraPDF で判定しなかったときは、`authoritativeValidation` に `performed: false`・`validator: "verapdf"`・理由を入れる（SHALL）。理由は `not_installed`（見つからない）・`configured_path_unusable`（設定したパスが使えない）・`native_engine_requested`（`engine: "native"` を渡された）・`encrypted_without_key`（鍵を導けない暗号化文書で、veraPDF に渡せる平文が無い）・`decrypted_copy_unavailable`（平文の写しを書き出せなかった）のどれかにする（SHALL）。veraPDF が見つかっていても、native の規則の結果を返すときは `performed: true` にしない（SHALL）。`notes` にも、判定が行われなかったこと（`NOT performed`）と、native の結果では適合を証明できないこと（`cannot certify`）を書き、設定したパスが使えなかったときはそのパスを書く（SHALL）。veraPDF を入れるよう勧める文（`Install veraPDF`）は、理由が `not_installed` のときだけ書く（SHALL）。PDF/UA の判定でも同じように報告する（SHALL）。`engine: "native"` を渡されたときの理由は `native_engine_requested` で、veraPDF が無いようには書かない（SHALL）。

#### Scenario: 設定したパスが使えず native で判定した
- **WHEN** `PDF_VERIFY_VERAPDF` が存在しないパスを指す状態で `engine: "auto"` で判定する
- **THEN** `engine` は `native`、`authoritativeValidation` は `performed: false`・`reason: "configured_path_unusable"` で、`notes` にそのパスと `NOT performed`・`cannot certify` が出る

#### Scenario: native を求められた
- **WHEN** `engine: "native"` で判定する
- **THEN** `authoritativeValidation` は `performed: false`・`reason: "native_engine_requested"`

#### Scenario: veraPDF があっても、鍵を導けない暗号化文書は native で判定したと報告する
- **WHEN** veraPDF が見つかる状態で、利用者パスワード付きの暗号化文書を `password` なしで `flavour: "pdfua-1"`・`engine: "auto"` で判定する
- **THEN** `engine` は `native`、`authoritativeValidation` は `performed: false`・`reason: "encrypted_without_key"` で、`notes` に `Install veraPDF` が無い

#### Scenario: 平文の写しを書き出せなければ、native で判定したと報告する
- **WHEN** veraPDF が見つかる状態で、鍵を導ける暗号化文書の平文の写しを書き出せずに native で判定する
- **THEN** `authoritativeValidation` は `performed: false`・`reason: "decrypted_copy_unavailable"`
