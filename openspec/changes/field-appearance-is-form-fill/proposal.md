---
approved: 2026-12-29
pr: 106
implementation: required
targets: [verify-integrity]
---

# Proposal

## Why

DocMDP の `P=2`（フォームの記入と署名を許す）で認証された文書に、見える署名を増分更新で足すと、`verify_integrity` の `certification.violationAssessment` が `violated` になります（#99）。Table 257 は P=2 で署名を許しています。認証署名の後に承認の署名を重ねる使い方で起きます。

リビジョン差分は、Widget の `/AP` が指す外観ストリーム（`/Type /XObject /Subtype /Form`）と、その `/Resources` のフォント記述子を、どこから参照されているかを見ずに `content` に分類します。#96（0.49.0）は Widget 以外の注釈の外観を `annotation` にしましたが、Widget は対象から外しました。Widget にそのまま広げると、**署名済みの署名フィールドの外観を差し替える変更**まで `permitted` になるためです。

再現（pdf-verify-mcp 0.50.0、pyHanko 0.38.2。検体は共有フォルダの `specimens/verify-99/`）:

| P=2 の認証署名の後の増分 | `violationAssessment` |
| --- | --- |
| 見えない承認署名を足す | `permitted` |
| 見える承認署名を足す | `violated`（外観ストリームとフォント記述子が `content`） |
| 認証の前から置いてあった空の署名フィールドに、見える署名をする | `violated`（同上） |

## What Changes

その増分が**署名か記入をした** Widget に限って、その `/AP` から届く、その増分が**足した**オブジェクトを `form-fill` に分類します。

- **SPEC-VERIFY-VERIFY-INTEGRITY-017**（ADDED）: 署名。署名フィールド（`/FT /Sig`）の Widget で、前の版ではフィールドに値（`/V`）が無く、今の `/V` がその増分が足した署名の辞書を指すもの。新しく足したフィールドと、前からある空のフィールドの両方。
- **SPEC-VERIFY-VERIFY-INTEGRITY-018**（ADDED）: 記入。前の版からあるボタン・テキスト・選択のフィールド（`/FT` が `Btn`・`Tx`・`Ch`）の Widget を書き直したもの。
- **SPEC-VERIFY-VERIFY-INTEGRITY-019**（ADDED）: 対象にしないもの（下の一覧）。今までの分類のままにする。
- **SPEC-VERIFY-VERIFY-INTEGRITY-008**（MODIFIED）: 「Widget の `/AP` から届くオブジェクトは今までの分類のまま」を、「017・018 に当たらない Widget」に改める。

前からある Widget は、前の版と項目ごとに比べ、変わった項目が `/AP`・`/AS`・`/V`・`/M` だけのときに限ります。`/Rect`（位置と大きさ）と注釈フラグ（`/F`。表示・非表示）が変わっていれば対象にしません。外観ストリームは `/Rect` の中に収めて描かれるので、位置が同じなら、描ける範囲は認証のときに置かれたフィールドの枠の中です。

対象にしないもの（`content` か `unknown` のまま。P=2・P=3 で `permitted` になりません）:

| 変更 | 理由 |
| --- | --- |
| 前の版で値が入っていた署名フィールドの Widget の外観 | 署名済みの署名の見た目の差し替え |
| 新しく足した、署名以外のフィールドの外観 | フィールドの追加は記入ではない |
| 値が前からある署名の辞書を指す、新しい署名フィールドの外観 | その増分は署名をしていない |
| Widget を書き直さずに、外観ストリームだけを足すか書き直した増分 | どのフィールドの変更かを Widget から決められない |
| 番号を使い回して書き直した（`modified` の）外観ストリーム | 前の版でほかの Widget が同じストリームを使っていた場合を見分けない |
| 対象でない Widget の `/AP` からも届くオブジェクト | 署名済みの Widget と新しい Widget に同じ外観を持たせる回り道を塞ぐ |
| ページの `/Contents`・`/Resources` からも届くオブジェクト | SPEC-VERIFY-VERIFY-INTEGRITY-007 と同じ（読み切れないときは `unknown`） |
| Widget 以外の注釈の `/AP` からも届くオブジェクト | SPEC-VERIFY-VERIFY-INTEGRITY-006 の `annotation` を先に当てる（P=2 では許されない） |

実装は `src/services/revision-diff.ts` の中だけです。

### 試作で確かめたこと

試作の差分は、プロジェクトの共有フォルダの `patches/verify-99-field-appearance-prototype.patch` です（main に `git apply`）。

- 上の表の 2 行目と 3 行目は `permitted` になります。
- 受入テストは 14 件。変更前の `src/` で 4 件が落ちます（`permitted` になるべきもの）。残りの 10 件は対象にしないものの確認で、条件を外した `src/` では 7 件が落ちます。既存のテストはすべて通ります。
- 公開版 0.50.0 と比べ、検体 58 個のうち `violationAssessment` が変わったのは、上の 2 個（`violated` → `permitted`）だけです。

### 直らないもの

- pyHanko で `append_signature_field` を呼んでから同じ書き手で署名すると、最初に書かれた空の外観ストリームが、どこからも参照されずに増分に残ります。これは `content` のままで、`violated` です（SPEC-VERIFY-VERIFY-INTEGRITY-008 の「どの注釈からも参照されない Form は content」）。`sign_pdf` にフィールドの仕様を渡す書き方では残りません。
- 記入のときに Widget を書き直さず、外観ストリームの番号を使い回して書き直す書き手の出力。手元に検体がありません。
- タグ付きの文書で、署名に伴って構造木を書き直す書き手の出力（pdf-writer-mcp#106 と同じ形）。

## 人が判断すること

1. **認証の後に足した、見える署名フィールドを P=2 で `permitted` にするか**。新しい Widget は `/Rect` を自由に決められるので、ページ全体を覆う外観を持つ「署名」も `permitted` になります。Table 257 は「署名」を許すとだけ書き、見える・見えないを分けていません。pyHanko の既定の規則は、認証の後の見える署名フィールドの追加を断ります（`allow_new_visible_after_certify=False`）。おすすめは `permitted`（Issue の趣旨どおり）ですが、前からある空のフィールドへの署名だけを対象にする案もあります。
2. **記入（018）を今回入れるか**。Issue は署名の話ですが、P=2 の主な用途は記入で、同じ誤判定が起きます。手元の検体は手で組んだものだけです（family の writer の `fill_form` は増分更新に対応していません）。おすすめは入れる。
3. **前からある Widget で変わってよい項目は `/AP`・`/AS`・`/V`・`/M`**。pyHanko の規則は `/F`・`/DA`・`/Q`・`/Ff` も許します。`/F` を入れると、隠してあったフィールドを見えるようにする変更が通ります。
4. **署名の辞書は形だけを見る**（`/Type /Sig`、または `/Filter`・`/ByteRange`・`/Contents` を持つ辞書）。暗号として正しいかは `verify_signatures` の結果で、ここでは見ません。今の `signature` の分類と同じです。
5. **どこからも参照されないオブジェクト**（「直らないもの」の 1 つ目）を今回は扱わない。
6. **版**: `changeClass`・`role`・`violationAssessment` の値が変わるので、minor の案です。#103（未公開）と同じ版にまとめることもできます。

## 条文

- ISO 32000-2 §12.8.2.2・Table 257 は、2026-12-29 に pdf-spec-mcp 0.15.0 で読んだ結果があります（pdf-writer-mcp#101 の調査）。P=2 はフォームの記入・ページテンプレートのインスタンス化・署名を許します。外観ストリームという語は §12.8.2.2 と Table 257 に無く、どのオブジェクトの変化を「記入」「署名」に数えるかは仕様が決めていません。この提案の分類は pdf-verify-mcp の読み方です。
- フォームのフィールドと Widget（§12.7）、外観ストリームを `/Rect` に収める手順（§12.5.5）、フィールドの項目の継承（§12.7.4）の原文は、**読んでいません**。条項番号は記憶によるものです。

## Impact

- `openspec/specs/verify-integrity/spec.md` に要求が 3 つ増え、1 つを改める。
- `src/services/revision-diff.ts`。
- `tests/unit/field-appearance.test.ts`（新規）。`tests/unit/annotation-appearance.test.ts` は変えない。
- `src/types.ts` の `DocMdpChangeClass` のコメント、`src/tools/verify-integrity.ts` の説明文、README（英日）、`CHANGELOG.md` の `[Unreleased]`。
