# Tasks

## 1. 仕様

- [x] 1.1 ADDED verify-signatures 011、evaluate-policy 008、verify-integrity 020（提案時は 012。main に 012〜019 が先に入ったので振り直した）、validate-conformance 020
- [x] 1.2 承認のコミット（`approved`・`pr`）

## 2. 実装

- [x] 2.1 `password` を渡したかを `ParsedPdf` に持たせ、`note` と `POL-REVIEW-SIGNATURES-NOT-READ` の reason を分ける
- [x] 2.2 `verify_integrity` の `notes` を、鍵を導けないときに分ける
- [x] 2.3 `verapdf.ts` で `violations` を並べ替える
- [x] 2.4 受入テスト（4 つの要求の Scenario）。修正前のコードで落ちることを確かめる
- [x] 2.5 README（英語・日本語）、CHANGELOG（[Unreleased]）

## 3. 取り込み

- [ ] 3.1 承認の後に `openspec archive honest-wording-key-not-derived`
