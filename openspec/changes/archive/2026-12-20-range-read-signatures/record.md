# 記録: range-read-signatures

- 版: 提案の時点で pdf-verify-mcp 0.40.0。minor の案（0.41.0）
- きっかけ: pdf-agent-stack#74（範囲ごとの読み）。2026-12-14 の本人のコメントで「範囲読みを先に、2 段の上限は後」と決まった
- 人が判断した箇所: 2026-12-20 00:0x JST、本人が「案 A（pkijs の verify を外し、messageDigest と signedAttrs の署名を自前で検証する）」を妥当とした（会話）。仕様 PR #73 は本人がマージした
- 0.40.0 との比較: 鍵 3 種（RSA PKCS#1 v1.5・RSA-PSS・ECDSA P-256）× SubFilter（adbe.pkcs7.detached・ETSI.CAdES.detached）× 正常・範囲内の改ざん・signingTime の書き換え、signedAttrs なし、文書タイムスタンプ、署名タイムスタンプの 28 通りで、0.40.0 の `verify_signatures` の応答（verdict・digestMatches・signatureVerified・timestamp）を記録し、このブランチと同じであることを確かめた
- 受入テスト: `tests/unit/range-read-signatures.test.ts` の 28 件（005 の 1 回の読みが 65,536 バイト以下・ファイル全体を複製しない、006 の各組み合わせ、007、COMMON-ERRORS-007 の書き換え・短縮・変化なし）。main の実装に戻すと 4 件落ちる
- 壊して確かめたこと: digest の比較を飛ばす → 6 件、signedAttrs の署名を常に真にする → 6 件、TST の imprint 比較を飛ばす → 1 件、読みの塊を大きくする → 1 件、fstat の確認を外す → 1 件、それぞれ落ちる
- メモリ（199 MB の検体、署名 1 件）: 0.40.0 は最大常駐 1,027〜1,028 MiB・1.7〜1.8 秒、このブランチの `verify_signatures` は 151〜162 MiB・0.9 秒。ほかのツール（ファイル全体を読む経路）は 271 MiB
- 仕様と実装のずれ: 無し。挙動の差は 1 点、MD5 で signedAttrs を持つ署名は digest の一致まで確かめるようになった（0.40.0 は pkijs が node の経路に落として比較していなかった）。CHANGELOG に書いた
- 確かめていないこと: 実物の PAdES 検体（veraPDF コーパス等）での比較、Mac での実行
