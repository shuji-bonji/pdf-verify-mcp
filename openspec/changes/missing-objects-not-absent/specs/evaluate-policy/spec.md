## ADDED Requirements

### Requirement: SPEC-VERIFY-EVALUATE-POLICY-005 参照先が欠けて署名が見つからなかったときは、署名を探せなかった規則を発火させる

`scope.missingObjects`（SPEC-VERIFY-COMMON-OUTPUT-004）が 1 件以上あり、署名の辞書が 1 つも見つからなかったときは、`facts.signatures`・`facts.padesLevels` を `null` にし、`POL-CAUTION-UNSIGNED`・`POL-REVIEW-UNSIGNED-REQUIRED` を発火させず、`POL-REVIEW-SIGNATURES-NOT-READ`（`human_review_required`）を発火させる（SHALL）。その `reason` には、暗号化ではなく、参照先のオブジェクトがファイルに無いので署名を探しきれなかったことを書く（SHALL）。

#### Scenario: 署名フィールドの前で切れたファイル

- **WHEN** 署名フィールドの前で切れていて `startxref` の無いファイルを `profile: "general"` で評価する
- **THEN** `firedRules` に `POL-CAUTION-UNSIGNED` が無く、`POL-REVIEW-SIGNATURES-NOT-READ` があり、その `reason` に `encrypted` が無い。`verdict` は `human_review_required`、`facts.signatures` は `null`

#### Scenario: 署名を要する profile でも同じ

- **WHEN** 同じファイルを `profile: "contract"` で評価する
- **THEN** `firedRules` に `POL-REVIEW-UNSIGNED-REQUIRED` が無く、`POL-REVIEW-SIGNATURES-NOT-READ` がある
