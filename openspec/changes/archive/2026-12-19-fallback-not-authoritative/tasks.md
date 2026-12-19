## 1. 前提

- [x] 1.1 提案の承認（`approved`・`pr` は人が書く）。「人が判断すること」の 1・2

## 2. 受入テストを先に書く

- [x] 2.1 鍵を導けない暗号化文書（利用者パスワード付き）を、veraPDF が「見つかる」状態（`PDF_VERIFY_VERAPDF` に実行できるダミー）で `pdfua-1`・`engine: auto` で判定し、`performed: false`・`reason: "encrypted_without_key"` を確かめる（今は落ちる）
- [x] 2.2 平文の写しを書き出せない経路を作り、`reason: "decrypted_copy_unavailable"` を確かめる
- [x] 2.3 `reason` が `not_installed` 以外のとき、`notes` に `Install veraPDF` が無いことを確かめる

## 3. 実装

- [x] 3.1 `AuthoritativeValidation` の理由に 2 つの値を足す
- [x] 3.2 `validatePdfua` で `veraPath = null` にする 2 か所で、`status` を `performed: false` に置き換える
- [x] 3.3 native の `notes` の `Install veraPDF` を、`not_installed` のときだけにする
- [x] 3.4 説明文（`validate-conformance.ts`）の理由の一覧、CHANGELOG（README は理由の一覧を載せていないので変更なし）
- [x] 3.5 実装を戻して 2 のテストが落ちることを確かめる

## 4. 確かめる

- [x] 4.1 CI と同じ一覧、`openspec validate --all`、`spec-ids check`
