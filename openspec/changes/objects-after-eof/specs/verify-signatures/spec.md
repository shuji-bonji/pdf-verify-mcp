## ADDED Requirements

### Requirement: SPEC-VERIFY-VERIFY-SIGNATURES-010 最後の %%EOF の後ろにオブジェクトがあるときは、読んでいない分があることを書く

`scope.afterEof.objects`（SPEC-VERIFY-COMMON-OUTPUT-006）が 1 以上で、署名の辞書が 1 つも見つからなかったときは、`signatures` を `[]` ではなく `null` にし、`note` に「最後の `%%EOF` の後ろにオブジェクトの定義があり、増分更新が途中で切れた見込みがある。読んだのは前の版で、署名の無い文書ではない」という趣旨の英語の文を書く（SHALL）。markdown でも `No signature` と書かない（SHALL）。署名の辞書が 1 つ以上見つかったときは、見つかった署名を今までどおり並べて検証し、`note` に、最後の `%%EOF` の後ろに読んでいないオブジェクトの定義があることを書く（SHALL）。

#### Scenario: 署名を足した増分の途中で切れたファイル

- **WHEN** 無署名の文書に署名を増分更新で足し、足した分の途中で切って渡す
- **THEN** `signatures` は `null`、`note` に `not a document without signatures` と `scope.afterEof` がある

#### Scenario: markdown で No signatures と書かない

- **WHEN** 同じファイルを `responseFormat: "markdown"` で渡す
- **THEN** 本文に `No signature` が無い

#### Scenario: 2 つ目の署名を足した増分の途中で切れたファイル

- **WHEN** 署名付きの文書に 2 つ目の署名を増分更新で足し、足した分の途中で切って渡す
- **THEN** `signatures` は 1 件で、その `verdict` は切る前の 1 つ目の署名と同じ。`note` に `scope.afterEof` がある

#### Scenario: 最後の %%EOF だけが無いファイルは今までどおり

- **WHEN** 署名を増分更新で足した文書の、最後の `%%EOF` だけを取り除いて渡す
- **THEN** `scope.afterEof` は `null`、`signatures` は 1 件で、その `verdict` は `invalid`
