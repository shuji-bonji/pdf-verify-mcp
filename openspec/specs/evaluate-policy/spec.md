---
spec_id: VERIFY
kind: tool
introduced_by: unauthenticated-encrypted-document
---
# evaluate-policy Specification

## Purpose
`evaluate_policy` ツールが、署名・改ざん・長期保存などの事実から決定論的な規則で判定（`verdict`）を下すときの規則を定めます。この初版には、鍵を導けない暗号化文書で署名フィールドを探せなかったことを「署名が無い」と数えず、`null` と `note` で示し、読めなかった文書を `trust_and_use` にしない振る舞いだけを書きます。規則の全体は既存のテスト（`tests/unit/evaluate-policy.test.ts`）が固定しています。

## Requirements

### Requirement: SPEC-VERIFY-EVALUATE-POLICY-001 鍵を導けない文書では、署名を探せなかったことを null と note で示す

文書が暗号化されていて鍵を導けない（`scope.authenticated: false`）ときは、成功の応答のまま、`facts.signatures`・`facts.signatureCount`・`facts.documentTimestampCount` を `[]` や `0` ではなく `null` にし、`facts.note` に「鍵を導けないので署名フィールドを探せなかった。署名の無い文書ではない」という趣旨の英語の文を書く（SHALL）。根拠は ISO 32000-2 §7.6.4.3.2（鍵の導出）と、pdf-reader-mcp の `inspect_signatures` が同じ文書に返す形。

#### Scenario: 利用者パスワード付きの文書
- **WHEN** 利用者パスワード付きの暗号化文書を `password` なしで `profile: "general"` で評価する
- **THEN** `facts.signatures` は `null`、`facts.signatureCount` は `null`、`facts.note` が空でない文字列

#### Scenario: password を渡せば数える
- **WHEN** 同じ文書を正しい `password` で評価する
- **THEN** `facts.signatureCount` は数（`0` 以上の整数）で、`facts.note` が無い

### Requirement: SPEC-VERIFY-EVALUATE-POLICY-002 署名が無いという規則は、無いと観測できたときだけ発火させる

`POL-CAUTION-UNSIGNED` と `POL-REVIEW-UNSIGNED-REQUIRED` は、署名フィールドを探して 1 つも無いと観測できたときだけ発火させる（SHALL）。署名を探せなかったときは、代わりに `POL-REVIEW-SIGNATURES-NOT-READ`（`human_review_required`）を発火させる（SHALL）。読めなかった文書の `verdict` を `trust_and_use` にしない（SHALL）。

#### Scenario: 探せなかった文書に No signatures を言わない
- **WHEN** 利用者パスワード付きの暗号化文書を `password` なしで `profile: "general"` で評価する
- **THEN** `firedRules` に `POL-CAUTION-UNSIGNED` が無く、`POL-REVIEW-SIGNATURES-NOT-READ` があり、`verdict` は `human_review_required`

#### Scenario: 署名を要する profile でも同じ
- **WHEN** 同じ文書を `profile: "contract"` で評価する
- **THEN** `firedRules` に `POL-REVIEW-UNSIGNED-REQUIRED` が無く、`POL-REVIEW-SIGNATURES-NOT-READ` がある

#### Scenario: 読めた無署名の文書は今までどおり
- **WHEN** 暗号化されていない無署名の文書を `profile: "general"` で評価する
- **THEN** `firedRules` に `POL-CAUTION-UNSIGNED` があり、`POL-REVIEW-SIGNATURES-NOT-READ` が無い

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

### Requirement: SPEC-VERIFY-EVALUATE-POLICY-005 参照先が欠けて署名が見つからなかったときは、署名を探せなかった規則を発火させる

`scope.missingObjects`（SPEC-VERIFY-COMMON-OUTPUT-004）が 1 件以上あり、署名の辞書が 1 つも見つからなかったときは、`facts.signatures`・`facts.padesLevels` を `null` にし、`POL-CAUTION-UNSIGNED`・`POL-REVIEW-UNSIGNED-REQUIRED` を発火させず、`POL-REVIEW-SIGNATURES-NOT-READ`（`human_review_required`）を発火させる（SHALL）。その `reason` には、暗号化ではなく、参照先のオブジェクトがファイルに無いので署名を探しきれなかったことを書く（SHALL）。

#### Scenario: 署名フィールドの前で切れたファイル

- **WHEN** 署名フィールドの前で切れていて `startxref` の無いファイルを `profile: "general"` で評価する
- **THEN** `firedRules` に `POL-CAUTION-UNSIGNED` が無く、`POL-REVIEW-SIGNATURES-NOT-READ` があり、その `reason` に `encrypted` が無い。`verdict` は `human_review_required`、`facts.signatures` は `null`

#### Scenario: 署名を要する profile でも同じ

- **WHEN** 同じファイルを `profile: "contract"` で評価する
- **THEN** `firedRules` に `POL-REVIEW-UNSIGNED-REQUIRED` が無く、`POL-REVIEW-SIGNATURES-NOT-READ` がある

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

### Requirement: SPEC-VERIFY-EVALUATE-POLICY-007 署名が見つかり、最後の %%EOF の後ろにオブジェクトがあるときは、facts.note に読んでいない分があることを書く

`scope.afterEof.objects`（SPEC-VERIFY-COMMON-OUTPUT-006）が 1 以上で、署名の辞書が 1 つ以上見つかったときは、`facts.note` に、最後の `%%EOF` の後ろにオブジェクトの定義があること（`scope.afterEof`）、並べた署名はその前の版のものであること、後から足された署名や変更がこの一覧に欠けているかもしれないこと、完全なファイルを入手することを、英語の文で書く（SHALL）。この文は、`verify_signatures` が同じときに `note` に書く文（SPEC-VERIFY-VERIFY-SIGNATURES-010）と同じにする（SHALL）。署名の辞書が 1 つも見つからなかったときの `facts.note` は、署名を探せなかった理由（SPEC-VERIFY-EVALUATE-POLICY-006）のままとする（SHALL）。`scope.afterEof.objects` が 0 で、署名を探せているときは、`facts.note` を置かない（SHALL）。

#### Scenario: 2 つ目の署名を足した増分の途中で切れたファイル

- **WHEN** 署名付きの文書に 2 つ目の署名を増分更新で足し、足した分の途中で切って `responseFormat: "json"` で評価する
- **THEN** `facts.signatures` は 1 件、`facts.note` に `scope.afterEof` と `may be missing` があり、`not a document without signatures` が無い

#### Scenario: 壊れていない署名付きの文書には facts.note が無い

- **WHEN** 壊れていない署名付きの文書を評価する
- **THEN** `facts` に `note` が無い

#### Scenario: 署名が見つからなかったときの facts.note は、署名を探せなかった理由のまま

- **WHEN** 無署名の文書に署名を増分更新で足し、足した分の途中で切って評価する
- **THEN** `facts.signatures` は `null`、`facts.note` に `not a document without signatures` がある

### Requirement: SPEC-VERIFY-EVALUATE-POLICY-008 渡した password が合わないときは、note と規則の reason にそう書く

`password` を渡した呼び出しで鍵を導けなかったときは、001 と同じ形のまま、`facts.note` と、規則 `POL-REVIEW-SIGNATURES-NOT-READ` の reason に、渡した `password` が文書に合わなかったことを書く（SHALL）。どちらにも、`password` を渡すように求める文と、`password` を渡さなかったと読める文を書かない（SHALL）。判定と、発火する規則の組は変えない（SHALL）。

#### Scenario: 誤った password を渡す

- **WHEN** 利用者パスワード付きの暗号化文書を、`password: "wrong"` 付きで `evaluate_policy` に渡す
- **THEN** 判定は `human_review_required`、`POL-REVIEW-SIGNATURES-NOT-READ` が発火し、その reason と `facts.note` に `does not match` があり、`without a password` と `Supply the password` が無い

#### Scenario: password を渡さないときは今までどおり

- **WHEN** 同じ文書を `password` なしで渡す
- **THEN** `POL-REVIEW-SIGNATURES-NOT-READ` の reason に `without a password` がある
