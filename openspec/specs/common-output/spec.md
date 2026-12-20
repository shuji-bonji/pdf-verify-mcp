---
spec_id: VERIFY
kind: common
introduced_by: signature-count-and-file-path
---
# common-output Specification

## Purpose
7 ツールに共通する、成功の応答の項目を定めます。応答がどのファイルについての答えか（`file_path`）と、署名の数（`signatureCount`・`documentTimestampCount`）が何を数えたものかを、ツールによらず同じ意味にします。鍵を導けない暗号化文書では、数えられなかった数を `0` ではなく `null` で返します。エラーの本文の形は `common-errors` が扱います。

## Requirements

### Requirement: SPEC-VERIFY-COMMON-OUTPUT-001 成功の応答は受け取った file_path を返す

7 ツールの成功の応答は、受け取った引数 `filePath`（旧名 `file_path` で受け取ったときはその値）をそのまま返す（SHALL）。JSON では最上位の最初の項目 `file_path` に（応答の項目名はこの変更では変えない）、markdown では最初の見出しの次の行に `File: <パス>` として書く（SHALL）。値を正規化しない（SHALL）。同じツールを複数のファイルに並べて呼んだとき、応答だけからどのファイルの結果かを読めるようにするためである。エラーの本文には足さない（common-errors の形を変えない）。

#### Scenario: 7 ツールの JSON が file_path を返す

- **WHEN** 7 ツールのそれぞれに、署名付きの検体の絶対パスを `responseFormat: "json"` で渡す
- **THEN** 本文の JSON の最初の項目は `file_path` で、値は渡したパスと同じ

#### Scenario: markdown も file_path を書く

- **WHEN** `evaluate_policy` を `responseFormat: "markdown"` で呼ぶ
- **THEN** 本文に `File: <渡したパス>` の行がある

### Requirement: SPEC-VERIFY-COMMON-OUTPUT-002 signatureCount は文書タイムスタンプを除いた署名の数にする

`signatureCount` という名前の項目は、どのツールでも、`/ByteRange` と `/Contents` を持つ署名の辞書のうち文書タイムスタンプ（`/Type /DocTimeStamp`。ISO 32000-2 §12.8.5）を除いた数にする（SHALL）。文書タイムスタンプの数は `documentTimestampCount` として同じ階層に返す（SHALL）。同じ名前の項目がツールによって違うものを数えないようにするためである。

#### Scenario: 署名 1 本と文書タイムスタンプ 1 本の文書（verify_integrity）

- **WHEN** 署名 1 本の後に文書タイムスタンプ 1 本を増分更新で足した文書を `verify_integrity` で読む
- **THEN** `signatureCount` は 1、`documentTimestampCount` は 1

#### Scenario: 署名 1 本と文書タイムスタンプ 1 本の文書（evaluate_policy）

- **WHEN** 同じ文書を `evaluate_policy` で読む
- **THEN** `facts.signatureCount` は 1、`facts.documentTimestampCount` は 1、`facts.signatures` は 2 件

#### Scenario: 文書タイムスタンプの無い文書

- **WHEN** 署名 1 本だけの文書を `verify_integrity` で読む
- **THEN** `signatureCount` は 1、`documentTimestampCount` は 0

### Requirement: SPEC-VERIFY-COMMON-OUTPUT-003 鍵を導けない文書では、署名の数を null にする

文書が暗号化されていて鍵を導けない（`scope.authenticated: false`）ときは、`signatureCount` と `documentTimestampCount` を `0` ではなく `null` にする（SHALL）。署名を探せなかったことと、署名が 0 本であることを同じ値で返さないためである。対象は `verify_integrity` の最上位と `evaluate_policy` の `facts`。

#### Scenario: verify_integrity の数
- **WHEN** 利用者パスワード付きの暗号化文書を `verify_integrity` に渡す
- **THEN** `signatureCount` は `null`、`documentTimestampCount` は `null`

### Requirement: SPEC-VERIFY-COMMON-OUTPUT-004 作り直した相互参照表に無い参照先を scope に書く

相互参照表を作り直して読み（`scope.reconstructed: true`）、読めたオブジェクトの中の間接参照が、作り直した表に無いオブジェクトを指すときは、7 ツールとも `scope.missingObjects` に、見つからなかったオブジェクト番号を昇順で最大 32 件書く（SHALL）。32 件を超えたときは `scope.missingObjectsTruncated: { returned, total }` を隣に置く（SHALL）。作り直さずに読めたとき、または参照先がすべてあるときは、`scope.missingObjects` を `[]` にする（SHALL）。

#### Scenario: 署名フィールドの前で切れたファイル

- **WHEN** カタログに `/AcroForm << /Fields [4 0 R] >>` を持ち、4 番のオブジェクトの前で切れていて `startxref` の無いファイルを `verify_signatures` に渡す
- **THEN** `scope.reconstructed` は `true`、`scope.missingObjects` に `4` がある

#### Scenario: 壊れていない文書

- **WHEN** 壊れていない署名付きの文書を渡す
- **THEN** `scope.missingObjects` は `[]`

### Requirement: SPEC-VERIFY-COMMON-OUTPUT-005 参照先が欠けて署名が見つからなかったときは、署名の数を null にする

`scope.missingObjects` が 1 件以上あり、署名の辞書（`/ByteRange` と `/Contents` を持つ辞書）が 1 つも見つからなかったときは、`signatureCount`・`documentTimestampCount`（`verify_integrity` の最上位と `evaluate_policy` の `facts`）と、`verify_integrity` の `signaturesWithLaterChanges` を、`0`・`[]` ではなく `null` にする（SHALL）。`verify_integrity` の `notes` に「Document contains no signatures」と書かず、署名を探しきれなかったことを書く（SHALL）。

#### Scenario: verify_integrity の数

- **WHEN** 署名フィールドの前で切れていて `startxref` の無いファイルを `verify_integrity` に渡す
- **THEN** `signatureCount`・`documentTimestampCount`・`signaturesWithLaterChanges` は `null`、`notes` に `contains no signatures` が無い

#### Scenario: 壊れていない無署名の文書は今までどおり

- **WHEN** 壊れていない無署名の文書を `verify_integrity` に渡す
- **THEN** `signatureCount` は `0`
