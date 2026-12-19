## 1. 前提

- [ ] 1.1 提案の承認（`approved`・`pr` は人が書く）
- [ ] 1.2 pkijs 3.x に、ハッシュを先に渡して署名を検証する口が無いことを、型定義と実装で確かめる。あれば使い、proposal の「人が判断すること」1 にその旨を書く

## 2. 受入テストを先に書く

- [ ] 2.1 検体を足す: ECDSA P-256 の署名、RSA-PSS の署名、署名属性の無い `adbe.pkcs7.detached`、署名タイムスタンプ付きの署名。今の main（0.40.0）で、それぞれの改ざん前・後の `verdict`・`signatureVerified`・`digestMatches`・`notes` を記録する
- [ ] 2.2 005〜007 と COMMON-ERRORS-007 の Scenario をテストにする。describe / it の名前に仕様 ID と Scenario 名を書く。読んだ範囲は、テストで差し込む読み口（読んだ回数と長さを記録するもの）で測る。落ちることを確かめる

## 3. 実装

- [ ] 3.1 `src/services/file-byte-source.ts`: ファイルの読み口（64 KiB の塊、最近の 64 個を保存、開いたときの大きさと更新時刻を記録し、塊を読む前に `fstat` で比べる）
- [ ] 3.2 `parsePdf` に読み口で開く道を足し、`verify_signatures` はその道を使う
- [ ] 3.3 `cms-verifier.ts`: 塊ごとのハッシュ（`node:crypto` の `createHash`）、署名属性の DER に対する署名の検証（WebCrypto。今の `WEBCRYPTO_HASHES` 以外は `node:crypto`）、署名属性の無い署名の `createVerify` への塊ごとの `update`、TSTInfo の `messageImprint` の照合と TSA の署名の検証
- [ ] 3.4 `verification-service.ts`・`detect_pades_level` の照合から `extractSignedBytes` を外す
- [ ] 3.5 `src/utils/error-handler.ts` に `FILE_CHANGED` を足す。README（英・日）のエラーの表
- [ ] 3.6 CHANGELOG の `## [Unreleased]`
- [ ] 3.7 実装を元に戻して、受入テストが落ちることを確かめる

## 4. 確かめる

- [ ] 4.1 既存の受入テストがすべて通る。2.1 で記録した値と同じ
- [ ] 4.2 200 MiB 近い署名付きの検体で、`verify_signatures` の最大の常駐メモリー（`/usr/bin/time -v` の Maximum resident set size）を 0.40.0 と比べる。値を PR に書く
- [ ] 4.3 `npx openspec validate --all --strict && npx spec-ids check` が通る
- [ ] 4.4 `openspec archive range-read-signatures --yes`
