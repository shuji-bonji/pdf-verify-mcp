## ADDED Requirements

### Requirement: SPEC-VERIFY-VERIFY-SIGNATURES-009 参照先が欠けて署名が見つからなかったときは、一覧を null にする

`scope.missingObjects`（SPEC-VERIFY-COMMON-OUTPUT-004）が 1 件以上あり、署名の辞書が 1 つも見つからなかったときは、`signatures` を `[]` ではなく `null` にし、`note` に「参照先のオブジェクトがファイルに無いので署名を探しきれなかった。署名の無い文書ではない」という趣旨の英語の文を書く（SHALL）。markdown でも `No signature` と書かない（SHALL）。署名の辞書が 1 つ以上見つかったときは、見つかった署名を今までどおり並べて検証する（SHALL）。

#### Scenario: 署名フィールドの前で切れたファイル

- **WHEN** 署名フィールドの前で切れていて `startxref` の無いファイルを `verify_signatures` に渡す
- **THEN** `signatures` は `null`、`note` に `not a document without signatures` がある

#### Scenario: markdown で No signatures と書かない

- **WHEN** 同じファイルを `responseFormat: "markdown"` で渡す
- **THEN** 本文に `No signature` が無い

#### Scenario: 署名辞書の後で切れたファイル

- **WHEN** 同じ署名付きの PDF を、署名辞書の後で切って渡す
- **THEN** `signatures` は 1 件で、その `verdict` は `invalid`
