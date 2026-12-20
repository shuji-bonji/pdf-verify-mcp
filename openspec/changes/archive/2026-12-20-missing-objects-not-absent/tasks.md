## 1. 前提

- [x] 1.1 提案の承認（`approved`・`pr` は人が書く）

## 2. 受入テストを先に書く

- [x] 2.1 `tests/unit/missing-objects-not-absent.test.ts` に COMMON-OUTPUT-004 の Scenario 2 件を 7 ツールそれぞれで（署名フィールドの前で切れたファイルは `missingObjects` に 4、壊れていない文書は `[]`）と、32 件を超えたときの `missingObjectsTruncated`・markdown の 1 行
- [x] 2.2 同じファイルに COMMON-OUTPUT-005（`verify_integrity` の 3 項目・`evaluate_policy` の facts の 2 項目が null、壊れていない無署名は 0）、VERIFY-SIGNATURES-009（null と note・markdown に No signature が無い・署名辞書の後で切れたら 1 件 invalid・無署名は []）、DETECT-PADES-LEVEL-002（null と note・markdown・無署名は []）、EVALUATE-POLICY-005（general と contract・無署名は今までどおり POL-CAUTION-UNSIGNED）

## 3. 実装

- [x] 3.1 `src/services/pdf-parser.ts` に `findMissingObjects`（作り直したときだけ、トレーラーと各オブジェクトの先頭から参照を集め、表に無い番号を返す）・`readingScopeOf`（32 件で切る）・`signaturesUnreachable`・`signaturesNotReadNote`。`ParsedPdf.missingObjects`
- [x] 3.2 7 ツールの `scope` を `readingScopeOf` で作る（`validate_clauses` は自分で開いた文書から数える）。`src/types.ts` の `ReadingScope` に `missingObjects`・`missingObjectsTruncated`
- [x] 3.3 `verify_signatures`・`detect_pades_level`・`verify_integrity`・`evaluate_policy`（`signaturesNotReadCause: 'missing-objects'` で NOT-READ の reason を分ける）と markdown
- [x] 3.4 README（英・日）、CHANGELOG の `## [Unreleased]`
- [x] 3.5 実装を元に戻して、受入テストが落ちることを確かめる

## 4. 確かめる

- [x] 4.1 `npx openspec validate --all && npx spec-ids check` が通る
- [x] 4.2 `openspec archive missing-objects-not-absent --yes`
