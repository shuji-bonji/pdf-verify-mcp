## ADDED Requirements

### Requirement: SPEC-VERIFY-COMMON-OUTPUT-008 markdown の scope に、最後の %%EOF の後ろにあるものを 1 行で書く

7 ツールとも、`responseFormat: "markdown"` の応答の `scope` の節に、`scope.afterEof`（SPEC-VERIFY-COMMON-OUTPUT-006）の内容を次のとおり書く（SHALL）。`objects` が 1 以上のときは、オブジェクトの定義の数、バイト数、増分更新が途中で切れた見込みがあること、読んだのはその前の版で後ろのオブジェクトは読んでいないことを、英語の 1 行で書く（SHALL）。`objects` が 0 で `bytes` が 1 以上のときは、空白でないバイトの数と、その中にオブジェクトの定義が無いことを、英語の 1 行で書き、途中で切れたとは書かない（SHALL）。`bytes` が 0 のときと `afterEof` が `null` のときは、この行を書かない（SHALL）。「増分更新が途中で切れた」は原因の見立てで、ISO 32000-2 から導かれる判定ではない。

#### Scenario: 増分更新の途中で切れたファイル

- **WHEN** 署名を増分更新で足した文書を、足した分の 2 つ目の `startxref` より前で切り、7 ツールに `responseFormat: "markdown"` で渡す
- **THEN** どの本文にも、`N object definition(s) (M byte(s)) follow the last %%EOF marker` の形の行と `probably cut short` がある

#### Scenario: オブジェクトでないバイトが後ろにあるファイル

- **WHEN** 壊れていない無署名の文書の末尾に `SomeData` を足し、7 ツールに `responseFormat: "markdown"` で渡す
- **THEN** どの本文にも `8 byte(s) that are not white space follow the last %%EOF marker` と `no object definition` があり、`cut short` が無い

#### Scenario: 壊れていない文書

- **WHEN** 壊れていない署名付きの文書を、7 ツールに `responseFormat: "markdown"` で渡す
- **THEN** どの本文にも `follow the last %%EOF marker` が無い
