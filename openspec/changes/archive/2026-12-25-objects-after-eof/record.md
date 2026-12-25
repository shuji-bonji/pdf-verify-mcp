# record: objects-after-eof

書式は PDF family の計画（pdf-agent-stack `docs/specs/31`）§8 です。時刻は JST です。

| 項目 | 記録 |
| --- | --- |
| 版 | pdf-verify-mcp 0.47.1 → 版は人が決める（案 0.48.0）/ @normativepdf/recover 0.2.3 → 0.3.0 / @shuji-bonji/pdf-constraints 0.11.1 → 0.11.2 / normativepdf 0.15.0（変えない）/ Claude Code（モデル claude-fable-5-2）/ 2026-12-26 |
| きっかけ | pdf-reader-mcp#151。増分更新の途中で切れたファイルを、0.47.1 が署名 0 個・`revisionChain: complete`・`POL-CAUTION-UNSIGNED` と答えた |
| PR の切り方 | 1 本（#93）。提案 → 承認 → 実装 → archive。前段は recover#8（`scope.afterEof`）と pdf-constraints#15（recover の追随） |
| 人が判断した箇所 | (1) 判定は `human_review_required`（2026-12-26）。(2) 提案の 5 点（署名が見つかったときも `human_review_required`・規則 ID は既存の `POL-REVIEW-SIGNATURES-NOT-READ`・`revisionChain.missing` は `newest`・`bytes` だけなら値を返すだけ・版の案）は案のまま承認。(3) `approved`・`pr` の記入 |
| 仕様の確認 | Mac の pdf-spec-mcp 0.15.0 で ISO 32000-2 の §7.5.5・§7.5.6・§7.5.8・Annex C.4・§12.8.1 を引いた。`%%EOF` の後ろにバイトがあるファイルを、読む側がどう扱うかを定めた文は無い。`human_review_required` は方針で、条文の要求ではない。未読: §12.8.2.2、EC3 版の正誤表 |
| 仕様と実装のずれ | 0 件 |
| エージェントが仕様に無い振る舞いを実装した件数 | 1 件。Markdown の「Scope of this reading」に、`afterEof.objects` が 1 以上のときと `bytes` だけが正のときの 1 行を足した（仕様は JSON の `scope.afterEof` と、`verify_signatures` の Markdown に `No signature` と書かないことだけを定めている）。`evaluate_policy` の `facts.note` に、署名が見つかったときの文も入れた（仕様は `verify_signatures` の `note` を定めている） |
| テスト | 478 → 508 件（`tests/unit/objects-after-eof.test.ts` の 30 件）。recover 0.3.0 を入れた変更前の `src/` で 10 件が落ちた。落ちなかった 20 件は、`scope.afterEof` がそのまま出ること（recover を上げるだけで通る 15 件）と、「今までどおり」を固定する 5 件 |
| 検体 | `tests/fixtures/incremental-signed.pdf`（87,750 バイト。無署名の 1 つ目の版に pyHanko が署名を増分更新で足したもの。鍵はこの検体のためだけに作った）。テストの中で切る |
| 公開版との比較 | 0.47.1（npm）とこの版で、検体 97 個 × 7 ツールの JSON を比べた（検証時刻と `scope.afterEof` を除く）。679 応答のうち 599 が同じ。違う 80 は、`afterEof.objects` が 1 以上の 20 個 × 4 ツール（`verify_signatures`・`verify_integrity`・`detect_pades_level`・`evaluate_policy`）で、ほかの 77 個は 7 ツールとも同じ。20 個には、相互参照ストリームの増分と、暗号化した文書の増分を切ったものが入っている |
| 署名が見つかった場合 | 提案の時点では測っていなかった。切っていない署名付きの検体の後ろにオブジェクトの定義を 2 個足したもので確かめた: 署名は 1 件で `verdict` は足す前と同じ、`POL-REVIEW-SIGNATURES-NOT-READ` が発火し、判定は `trust_and_use` でも `use_with_caution` でもない |
| 🔴 分からないままのこと | 前の版の `%%EOF` ちょうどで切れたファイルは `{ bytes: 0, objects: 0 }` で、完全なファイルと見分けられない。後ろのオブジェクトは数えるだけで、読んでいない |
| CI の一覧 | check:engines・check・typecheck・test・build・check:public-types・`openspec validate --all`・`spec-ids check`・`spec-ids pr-scope` が終了コード 0。`npm ls` で recover 0.3.0 と normativepdf 0.15.0 が 1 つずつ |
| 確かめていないこと | Acrobat での表示。veraPDF を使う経路（`validate_conformance` の `engine: "verapdf"`）での比較 |
