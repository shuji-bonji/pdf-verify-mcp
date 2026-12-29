## ADDED Requirements

### Requirement: SPEC-VERIFY-EVALUATE-POLICY-008 渡した password が合わないときは、note と規則の reason にそう書く

`password` を渡した呼び出しで鍵を導けなかったときは、001 と同じ形のまま、`facts.note` と、規則 `POL-REVIEW-SIGNATURES-NOT-READ` の reason に、渡した `password` が文書に合わなかったことを書く（SHALL）。どちらにも、`password` を渡すように求める文と、`password` を渡さなかったと読める文を書かない（SHALL）。判定と、発火する規則の組は変えない（SHALL）。

#### Scenario: 誤った password を渡す

- **WHEN** 利用者パスワード付きの暗号化文書を、`password: "wrong"` 付きで `evaluate_policy` に渡す
- **THEN** 判定は `human_review_required`、`POL-REVIEW-SIGNATURES-NOT-READ` が発火し、その reason と `facts.note` に `does not match` があり、`without a password` と `Supply the password` が無い

#### Scenario: password を渡さないときは今までどおり

- **WHEN** 同じ文書を `password` なしで渡す
- **THEN** `POL-REVIEW-SIGNATURES-NOT-READ` の reason に `without a password` がある
