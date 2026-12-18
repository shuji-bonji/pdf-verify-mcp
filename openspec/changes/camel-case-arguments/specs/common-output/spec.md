## MODIFIED Requirements

### Requirement: SPEC-VERIFY-COMMON-OUTPUT-001 成功の応答は受け取った file_path を返す

7 ツールの成功の応答は、受け取った引数 `filePath`（旧名 `file_path` で受け取ったときはその値）をそのまま返す（SHALL）。JSON では最上位の最初の項目 `file_path` に（応答の項目名はこの変更では変えない）、markdown では最初の見出しの次の行に `File: <パス>` として書く（SHALL）。値を正規化しない（SHALL）。同じツールを複数のファイルに並べて呼んだとき、応答だけからどのファイルの結果かを読めるようにするためである。エラーの本文には足さない（common-errors の形を変えない）。

#### Scenario: 7 ツールの JSON が file_path を返す

- **WHEN** 7 ツールのそれぞれに、署名付きの検体の絶対パスを `responseFormat: "json"` で渡す
- **THEN** 本文の JSON の最初の項目は `file_path` で、値は渡したパスと同じ

#### Scenario: markdown も file_path を書く

- **WHEN** `evaluate_policy` を `responseFormat: "markdown"` で呼ぶ
- **THEN** 本文に `File: <渡したパス>` の行がある
