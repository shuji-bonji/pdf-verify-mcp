---
approved: 2026-12-20
pr: 77
implementation: required
targets: [detect-pades-level, identify-conformance, common-errors]
---

# Proposal

## Why

pdf-agent-stack#74 の段取りは「範囲ごとに読む経路から上限を外す → 全体を読まなくてよいツールを範囲ごとの読みに替える → 残った全体を読む経路に 2 段の上限（`allowLargeFile` と天井）」です。2026-12-20 に本人が、この 2 つ目の段に進むよう指示しました。

`detect_pades_level` と `identify_conformance` は、今は `parsePdf` で `readFile` を使い、ファイル全体をメモリーに読みます。ところが、どちらも全体のバイト列（`parsed.bytes`）を使いません。

- `detect_pades_level` が使うのは、署名辞書・DSS・`/ByteRange` の範囲（`signedContentOf(parsed.input, …)`、塊ごとに読む）だけです。
- `identify_conformance` が使うのは、XMP（カタログの `/Metadata`）と版だけです。

`verify_signatures` が 0.41.0 から使っている `parsePdfSource`（SPEC-VERIFY-VERIFY-SIGNATURES-005・008）に替えれば、全体を読まずに同じ答えを返せます。試しに替えて 300 MiB の署名付きの検体で測ると、最大の常駐メモリーは `detect_pades_level` が 403 → 154 MiB、`identify_conformance` が 399 → 104 MiB でした（Linux x64・Node 22.23.5。1 回に読んだ最大の長さはどちらも 65,536 バイト）。

## What Changes

- detect-pades-level（新しい capability、ADDED 001）: `detect_pades_level` は、相互参照表を組み直さずに読める文書を、65,536 バイト以下の塊で読み、ファイル全体を 1 度に読まない。大きさの上限は SPEC-VERIFY-VERIFY-SIGNATURES-008 と同じに当てる（組み直す文書だけ、全体を読む前に `FILE_TOO_LARGE`）。結果は全体を読んだ場合と同じ。読んでいる途中でファイルが変われば COMMON-ERRORS-007 の `FILE_CHANGED`。
- identify-conformance（新しい capability、ADDED 001）: `identify_conformance` も同じ。
- common-errors（MODIFIED 006）: 上限を中身を読む前に当てるのは、残りの 4 ツール（`verify_integrity`・`validate_conformance`・`validate_clauses`・`evaluate_policy`）にする。Scenario「7 ツールが同じ上限で断る」は、範囲ごとに読む 3 ツールに相互参照表を組み直す PDF を渡す形にする。

変えないもの: 2 つのツールの応答の形と値、ほかの 4 ツール、`FILE_TOO_LARGE` の形、環境変数の名前と既定。

版の案: 0.43.0（minor。断っていたファイルが通るようになる）。

## 人が判断すること

1. **上限を外すところまで含めるか。** 範囲ごとに読むなら、`verify_signatures` と同じく上限で断る理由がなくなるので、008 と同じ扱いにする案です。読み方だけを替えて上限を残すこともできますが、その場合は 2 段の上限の段で改めて外すことになります。
2. **capability の初版。** 2 つのツールには、まだ `openspec/specs/` がありません。この変更で、この要求 1 件だけの初版を起こします（ほかの振る舞いは既存のテストが固定している、と Purpose に書く）。

## 次の段（この変更の後）

残る全体を読む経路は、`verify_integrity`・`validate_conformance`・`validate_clauses`・`evaluate_policy`（verify）、reader の全体を読むツール、writer の全体を書き直す編集です。そこに 2 段の上限（基準を超えたら `allowLargeFile: true` で 1 回ごとに承諾、天井 1 GiB）を入れる仕様 PR を、3 サーバーそれぞれに出します。
