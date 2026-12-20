## ADDED Requirements

### Requirement: SPEC-VERIFY-DETECT-PADES-LEVEL-002 参照先が欠けて署名が見つからなかったときは、水準を null にする

`scope.missingObjects`（SPEC-VERIFY-COMMON-OUTPUT-004）が 1 件以上あり、署名の辞書が 1 つも見つからなかったときは、`levels` を `[]` ではなく `null` にし、`note` に、署名を探しきれなかったことを書く（SHALL）。

#### Scenario: 署名フィールドの前で切れたファイル

- **WHEN** 署名フィールドの前で切れていて `startxref` の無いファイルを `detect_pades_level` に渡す
- **THEN** `levels` は `null`、`note` が空でない文字列

#### Scenario: 壊れていない無署名の文書は今までどおり

- **WHEN** 壊れていない無署名の文書を渡す
- **THEN** `levels` は `[]`
