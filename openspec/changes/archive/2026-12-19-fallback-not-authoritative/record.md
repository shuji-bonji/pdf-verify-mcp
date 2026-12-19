# 記録: fallback-not-authoritative

- 版: 提案の時点で pdf-verify-mcp 0.38.0（main `4af2693`）。版は人が決める（提案の案は patch の 0.38.1。理由の値が増えるので minor とする考え方もある）
- きっかけ: pdf-verify-mcp#40（veraPDF が入っている環境で、native で判定したのに `performed: true` を返す）
- 人が判断した箇所（2026-12-19）: 提案をそのまま承認（PR#59）。理由の名前は `encrypted_without_key`・`decrypted_copy_unavailable`
- 受入テスト（`tests/unit/fallback-not-authoritative.test.ts`、9 件）を先に書き、実装の前に 6 件が落ちることを確かめた（暗号化文書の 2 件、`Install veraPDF` を出さない 4 件）。残り 3 件（veraPDF が無いときは `not_installed` のまま、`not_installed` では勧める）は、実装で壊さないための歯止め
- veraPDF が「見つかる」状態は `PDF_VERIFY_VERAPDF` に `exit 3` だけのシェルを置いて作った。誤って veraPDF に渡せばテストは別の形で落ちる。平文の写しを書き出せない経路は `decryptedCopy` を `null` を返すように差し替えて作った
- 実装: `validatePdfua` の 2 か所（鍵を導けない・写しを書き出せない）で、veraPDF のパスを捨てるときに状態も `performed: false` に置き換え、`notPerformedNote` を `notes` に足す。veraPDF がもともと見つかっていないときは理由を `not_installed` のまま残す（見つからないことのほうが、利用者が直せる理由だから）
- `Install veraPDF` の文は native の 2 つの検証器の要約から外し、`notPerformedNote` の `not_installed` の場合だけに書く。文の位置は `notes` の後ろから先頭に移った
- 仕様と実装のずれ: 無し。README は理由の一覧を載せていないので変更していない
