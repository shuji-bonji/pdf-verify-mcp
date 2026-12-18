## ADDED Requirements

### Requirement: SPEC-VERIFY-EVALUATE-POLICY-003 鍵を導けない文書では、DSS と PAdES の水準も null にする

文書が暗号化されていて鍵を導けない（`scope.authenticated: false`）ときは、`facts.hasDss` を `false` ではなく `null`、`facts.padesLevels` を `[]` ではなく `null` にする（SHALL）。署名の 3 項目（SPEC-VERIFY-EVALUATE-POLICY-001）と同じ条件で、読めなかったことを「無い」と区別できるようにするためである。

#### Scenario: 利用者パスワード付きの文書
- **WHEN** 利用者パスワード付きの暗号化文書を `password` なしで `profile: "general"` で評価する
- **THEN** `facts.hasDss` は `null`、`facts.padesLevels` は `null`

#### Scenario: password を渡せば値で返す
- **WHEN** 同じ文書を正しい `password` で評価する
- **THEN** `facts.hasDss` は真偽値、`facts.padesLevels` は配列

### Requirement: SPEC-VERIFY-EVALUATE-POLICY-004 1 つも読めなかった内容の目録は null にする

内容の目録で 1 つのオブジェクトも読めなかった（`objectsRead` が 0 で `unreadableObjects` が 1 以上）ときは、`facts.content` を件数 `0` の目録ではなく `null` にし、advisories に「not counted」と書く（SHALL）。一部だけ読めたとき（`objectsRead` が 1 以上で `unreadableObjects` も 1 以上）は、件数を返し、advisories でその件数が下限であることを書く（SHALL）。

#### Scenario: 鍵を導けない文書
- **WHEN** 利用者パスワード付きの暗号化文書を `password` なしで `profile: "general"` で評価する
- **THEN** `facts.content` は `null`、advisories に `not counted` を含む文がある

#### Scenario: password を渡せば数える
- **WHEN** 同じ文書を正しい `password` で評価する
- **THEN** `facts.content` は目録で、`objectsRead` は 1 以上
