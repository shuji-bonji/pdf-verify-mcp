## ADDED Requirements

### Requirement: SPEC-VERIFY-EVALUATE-POLICY-006 最後の %%EOF の後ろにオブジェクトがあるときは、署名を探せなかった規則を発火させる

`scope.afterEof.objects`（SPEC-VERIFY-COMMON-OUTPUT-006）が 1 以上のときは、`POL-REVIEW-SIGNATURES-NOT-READ`（`human_review_required`）を発火させる（SHALL）。その `reason` には、暗号化でも参照先の欠けでもなく、最後の `%%EOF` の後ろにオブジェクトの定義があること、増分更新が途中で切れた見込みがあること、完全なファイルを入手することを書く（SHALL）。このとき署名の辞書が 1 つも見つからなかったなら、`facts.signatures`・`facts.padesLevels` を `null` にし、`POL-CAUTION-UNSIGNED`・`POL-REVIEW-UNSIGNED-REQUIRED` を発火させない（SHALL）。署名の辞書が 1 つ以上見つかったなら、`facts.signatures` は見つかった署名を今までどおり並べ、署名についてのほかの規則も今までどおり評価する（SHALL）。`human_review_required` は ISO 32000-2 から導かれる判定ではなく、読めていない署名があるかもしれないときに「署名なし」と言い切らないための方針である。

#### Scenario: 署名を足した増分の途中で切れたファイル

- **WHEN** 無署名の文書に署名を増分更新で足し、足した分の途中で切って `profile: "general"` で評価する
- **THEN** `firedRules` に `POL-CAUTION-UNSIGNED` が無く、`POL-REVIEW-SIGNATURES-NOT-READ` があり、その `reason` に `%%EOF` があって `encrypted` が無い。`verdict` は `human_review_required`、`facts.signatures` は `null`

#### Scenario: 署名を要する profile でも同じ

- **WHEN** 同じファイルを `profile: "contract"` で評価する
- **THEN** `firedRules` に `POL-REVIEW-UNSIGNED-REQUIRED` が無く、`POL-REVIEW-SIGNATURES-NOT-READ` がある

#### Scenario: 2 つ目の署名を足した増分の途中で切れたファイル

- **WHEN** 署名付きの文書に 2 つ目の署名を増分更新で足し、足した分の途中で切って評価する
- **THEN** `facts.signatures` は 1 件、`firedRules` に `POL-REVIEW-SIGNATURES-NOT-READ` があり、`verdict` は `trust_and_use` でも `use_with_caution` でもない

#### Scenario: オブジェクトでないバイトが後ろにあるだけのファイルでは発火しない

- **WHEN** 壊れていない無署名の文書の末尾に `SomeData` を足して評価する
- **THEN** `firedRules` に `POL-REVIEW-SIGNATURES-NOT-READ` が無い
