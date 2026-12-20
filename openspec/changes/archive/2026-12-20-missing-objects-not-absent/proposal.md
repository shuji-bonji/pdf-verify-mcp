---
approved: 2026-12-20
pr: 83
implementation: required
targets: [common-output, verify-signatures, detect-pades-level, evaluate-policy]
---

# Proposal

## Why

pdf-agent-stack#79 の verify の分です。途中で切れた PDF で、署名辞書の手前で切れていると、verify は相互参照表を作り直して読めた範囲で署名を探し、1 つも見つからなければ「署名の無い文書」と同じ値を返します。`scope.reconstructed: true` は付いていますが、`scope` を読まないホストには `signatures: []` と `POL-CAUTION-UNSIGNED`（No signatures）がそのまま答えになります。

方針は本人が決めています（2026-12-19）。文書のカタログまで辿れないときは断る（`INVALID_PDF`）、辿れたときは読めた範囲を返し、欠けていて確かめられなかった項目は `null` にして理由を書く、です。鍵を導けない暗号化文書では、すでに同じ形にしています（SPEC-VERIFY-VERIFY-SIGNATURES-001、EVALUATE-POLICY-001〜003、COMMON-OUTPUT-003）。

### 今の公開版での測定（pdf-verify-mcp 0.43.1、2026-12-20 JST）

検体は 2 つです。署名付きの検体（オブジェクトの順はカタログ・ページの木・ページ・署名フィールド・署名辞書…、37,368 バイト）と、pdf-reader-mcp の `tests/fixtures/tagged.pdf`（カタログが末尾にある、1,594 バイト）。それぞれを先頭 200 バイト・50%・90% で切りました。どれも `startxref` がありません。

| 検体 | 7 ツールの結果 |
| --- | --- |
| tagged の 50%・90% | すべて `INVALID_PDF`（`no startxref keyword found (§7.5.5) (at byte 797)` のような位置を書く）。方針の 1 はすでに満たしている |
| 署名付きの 50%・90% | 署名辞書まで読め、署名は 1 つ、`verdict: invalid`（署名の範囲がファイルの外まで続くため）、`evaluate_policy` は `reject`（`POL-REJECT-INVALID`）。正しい |
| 署名付きの 200 バイト | 下の表 |

署名付きの 200 バイト（カタログ・ページの木の辞書は読める。カタログの `/AcroForm /Fields [4 0 R]` の 4 番と、署名辞書は無い。`scope.reconstructed: true`、`scope.objects: 3`）:

| ツール | 応答 | 正しいか |
| --- | --- | --- |
| `verify_signatures` | `signatures: []` | **直す** |
| `verify_integrity` | `signatureCount: 0`・`documentTimestampCount: 0`・`signaturesWithLaterChanges: []`、`notes` に「Document contains no signatures」 | **直す** |
| `detect_pades_level` | `levels: []` | **直す** |
| `evaluate_policy` | `verdict: use_with_caution`、`firedRules` は `POL-CAUTION-UNSIGNED` だけ | **直す** |
| `identify_conformance` | `hasXmp: false` | 正しい。読めたカタログに `/Metadata` が無い |
| `verify_integrity` の `hasDss` | `false` | 正しい。読めたカタログに `/DSS` が無い |
| `validate_clauses` | `INVALID_PDF` | 断っているので変えない |

## What Changes

- common-output（ADDED 004）: 相互参照表を作り直して読み（`scope.reconstructed: true`）、読めたオブジェクトの中の間接参照が指すオブジェクトが作り直した表に無いときは、7 ツールとも `scope.missingObjects`（見つからなかったオブジェクト番号の昇順、最大 32 件）と、32 件を超えたときの `scope.missingObjectsTruncated: { returned, total }` を書く。
- common-output（ADDED 005）: その状態で署名が 1 つも見つからなかったときは、`signatureCount`・`documentTimestampCount`（`verify_integrity` の最上位と `evaluate_policy` の `facts`）と `verify_integrity` の `signaturesWithLaterChanges` を `null` にし、`notes` に「Document contains no signatures」と書かない。
- verify-signatures（ADDED 009）: 同じ状態で、`signatures` を `null` にし、`note` に「署名を探しきれなかった。署名の無い文書ではない」と書く。markdown にも No signatures と書かない。
- detect-pades-level（ADDED 002）: 同じ状態で、`levels` を `null` にする。
- evaluate-policy（ADDED 005）: 同じ状態で、`facts.signatures`・`facts.padesLevels` を `null` にし、`POL-CAUTION-UNSIGNED`・`POL-REVIEW-UNSIGNED-REQUIRED` の代わりに `POL-REVIEW-SIGNATURES-NOT-READ` を発火させる。その `reason` は、暗号化ではなく、参照先のオブジェクトがファイルに無いことを書く。

変えないもの: 断る条件（カタログまで辿れないときの `INVALID_PDF`）、署名が 1 つ以上見つかったときの一覧と判定、読めたカタログに項目が無いときの `false`（`hasXmp`・`hasDss`）、相互参照表を作り直さずに読めたファイル。

版の案: 0.44.0（minor。`scope` に項目が増え、値が `null` になりうる）。

## 人が判断すること

1. **`null` にする条件を「作り直した表に、参照先が無い」にする。** ISO 32000-2 §7.3.10 は、定義されていないオブジェクトを指す参照を null オブジェクトとして扱うよう求めています（この文は手元の pdf-spec-mcp で確かめていません。クラウドから条文を引けないため、実装 PR の前に確かめます）。正しく書かれたファイルの参照先が無いことは、欠けたことになりません。このため、作り直したときに限る案です。
2. **署名が 1 つ以上見つかったときは、一覧を `null` にしない。** 見つかった署名の判定（切れたファイルでは `invalid`）は正しく、`POL-REJECT-INVALID` で `reject` になるので、`scope.missingObjects` で「ほかにもあるかもしれない」ことを示すだけにする案です。
3. **`scope.missingObjects` を 7 ツールすべてに置く。** 署名を扱わない `validate_conformance` などでも、どこまで読めたかの手がかりになるためです。
