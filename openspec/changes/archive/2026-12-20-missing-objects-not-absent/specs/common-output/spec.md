## ADDED Requirements

### Requirement: SPEC-VERIFY-COMMON-OUTPUT-004 作り直した相互参照表に無い参照先を scope に書く

相互参照表を作り直して読み（`scope.reconstructed: true`）、読めたオブジェクトの中の間接参照が、作り直した表に無いオブジェクトを指すときは、7 ツールとも `scope.missingObjects` に、見つからなかったオブジェクト番号を昇順で最大 32 件書く（SHALL）。32 件を超えたときは `scope.missingObjectsTruncated: { returned, total }` を隣に置く（SHALL）。作り直さずに読めたとき、または参照先がすべてあるときは、`scope.missingObjects` を `[]` にする（SHALL）。

#### Scenario: 署名フィールドの前で切れたファイル

- **WHEN** カタログに `/AcroForm << /Fields [4 0 R] >>` を持ち、4 番のオブジェクトの前で切れていて `startxref` の無いファイルを `verify_signatures` に渡す
- **THEN** `scope.reconstructed` は `true`、`scope.missingObjects` に `4` がある

#### Scenario: 壊れていない文書

- **WHEN** 壊れていない署名付きの文書を渡す
- **THEN** `scope.missingObjects` は `[]`

### Requirement: SPEC-VERIFY-COMMON-OUTPUT-005 参照先が欠けて署名が見つからなかったときは、署名の数を null にする

`scope.missingObjects` が 1 件以上あり、署名の辞書（`/ByteRange` と `/Contents` を持つ辞書）が 1 つも見つからなかったときは、`signatureCount`・`documentTimestampCount`（`verify_integrity` の最上位と `evaluate_policy` の `facts`）と、`verify_integrity` の `signaturesWithLaterChanges` を、`0`・`[]` ではなく `null` にする（SHALL）。`verify_integrity` の `notes` に「Document contains no signatures」と書かず、署名を探しきれなかったことを書く（SHALL）。

#### Scenario: verify_integrity の数

- **WHEN** 署名フィールドの前で切れていて `startxref` の無いファイルを `verify_integrity` に渡す
- **THEN** `signatureCount`・`documentTimestampCount`・`signaturesWithLaterChanges` は `null`、`notes` に `contains no signatures` が無い

#### Scenario: 壊れていない無署名の文書は今までどおり

- **WHEN** 壊れていない無署名の文書を `verify_integrity` に渡す
- **THEN** `signatureCount` は `0`
