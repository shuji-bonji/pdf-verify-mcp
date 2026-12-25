## ADDED Requirements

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
