## ADDED Requirements

### Requirement: SPEC-VERIFY-DETECT-PADES-LEVEL-003 最後の %%EOF の後ろにオブジェクトがあり、署名が見つからなかったときは、levels を null にする

`scope.afterEof.objects`（SPEC-VERIFY-COMMON-OUTPUT-006）が 1 以上で、署名の辞書が 1 つも見つからなかったときは、`levels` を `[]` ではなく `null` にし、`note` に、最後の `%%EOF` の後ろにオブジェクトの定義があり、署名を探しきれなかったことを書く（SHALL）。

#### Scenario: 署名を足した増分の途中で切れたファイル

- **WHEN** 無署名の文書に署名を増分更新で足し、足した分の途中で切って渡す
- **THEN** `levels` は `null`、`note` に `scope.afterEof` がある

#### Scenario: 壊れていない無署名の文書は今までどおり

- **WHEN** 壊れていない無署名の文書を渡す
- **THEN** `levels` は `[]`
