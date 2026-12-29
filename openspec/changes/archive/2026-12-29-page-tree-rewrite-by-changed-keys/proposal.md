---
approved: 2026-12-29
pr: 102
implementation: required
targets: [verify-integrity]
---

# Proposal

## Why

DocMDP の `P=2`・`P=3` で認証された文書で、増分更新がページの辞書だけを書き直し、`/Contents` や `/Resources` の参照先を文書に前からある別のオブジェクトに変えても、`verify_integrity` の `certification.violationAssessment` は `permitted` になります（#100）。ページに描かれる内容が変わるので、Table 257 が許す変更ではありません。

`src/services/revision-diff.ts` の `classifyChange` は、`/Type` が `Page`・`Pages`・`Catalog` のオブジェクトを、書き直しの中身を見ずに `housekeeping` にします。注釈を足すとページの `/Annots` が増え、署名を足すとカタログの `/AcroForm` が変わるので、これらの辞書が書き直されること自体は許された変更に伴って起きます。しかし、変わったのがその項目だけかどうかは見ていません。

0.49.0 で確かめた、`permitted` になる書き直し（P=3 の検体。どれも書き直すのは 1 オブジェクトだけ）:

| 書き直すオブジェクト | 変える項目 |
| --- | --- |
| ページ | `/Contents`・`/Resources`・`/MediaBox`・`/CropBox`・`/Rotate`・`/UserUnit`・`/Parent` |
| ページツリーの節点 | 継承される `/Rotate`、`/Kids` と `/Count`（ページの追加） |
| カタログ | `/Pages`・`/OpenAction`・`/OCProperties`、`/Perms` の削除 |

## What Changes

書き直されたページ・ページツリーの節点・カタログを、前の版の同じオブジェクトと項目ごとに比べ、変わった項目で分類します。

- **SPEC-VERIFY-VERIFY-INTEGRITY-009**（ADDED）: ページ。変わった項目が `/Annots`・`/Tabs` だけなら `housekeeping`。ほかの項目が変わっていれば `content`。
- **SPEC-VERIFY-VERIFY-INTEGRITY-010**（ADDED）: ページツリーの節点。何も変わっていなければ `housekeeping`。変わった項目が `/Kids`・`/Count` だけなら `unknown`。ほかの項目（継承される `/Resources`・`/MediaBox`・`/CropBox`・`/Rotate` など）が変わっていれば `content`。増分が足した新しいページと節点は `unknown`。
- **SPEC-VERIFY-VERIFY-INTEGRITY-011**（ADDED）: カタログ。変わった項目が `/AcroForm`・`/DSS`・`/Extensions`・`/Metadata`・`/Version` と、新しく足された `/Perms` だけなら `housekeeping`。ほかの項目が変わっていれば `content`。trailer の `/Root` が別のオブジェクトに変わったときは、前の版のカタログと比べる。

3 つに共通の決めごと:

- `content` と `unknown` にしたときは、`role` の後ろに変わった項目を書く（例: `page object (changed: /Contents, /Resources)`）。
- 前の版か今の版のオブジェクトを読めないときは `unknown` にする（`role` は `... (previous revision not readable)`）。`housekeeping` にしない。
- 値は書き方ではなく中身で比べる（`612` と `612.0`、項目の順序、リテラル文字列と 16 進文字列、項目が無いことと `null`）。参照は番号で比べ、参照先はたどらない。参照先のオブジェクトが書き直されていれば、それ自身が変更の一覧に出る。

実装は `src/services/revision-diff.ts` の中だけです。`verification-service.ts` の `assessDocMdp` は変えません。

### 正しい変更を `violated` にしないことの確認（手元の試作）

- 0.49.0 で `permitted` になった注釈の追加（writer 0.43.2 の `add_annotation` + pyHanko の P=3 の認証署名）は `permitted` のままです。
- pyHanko の認証署名・承認署名、writer の増分、切れた PDF、暗号化した PDF の検体 55 個で、0.49.0 と応答を比べました。50 個は 1 バイトも変わりません。変わった 5 個は下の「分かっている後退」です。`violationAssessment` が変わった検体はありません。
- 既存のテスト 512 件はすべて通ります。新しい受入テストは 21 件で、変更前の `src/` では 16 件が落ちます。

### 分かっている後退

暗号化した文書で、前の版のページがオブジェクトストリームの中にあるときは、ページの書き直しが `housekeeping` から `unknown` になります（リビジョン差分は復号しないので、前の版を読めません）。その文書が P=2・P=3 で認証されていれば、注釈や署名を足しただけで `indeterminate` になります。暗号化していない文書と、暗号化していてもページがオブジェクトストリームの外にある文書は変わりません。復号してから比べるのは、別の変更にします。

### 対象外

- trailer の `/Root` が、**書き直されていない**前からある別のカタログに向け直された場合。変更の一覧に載せるオブジェクトが無いので、この提案の形では報告できません。trailer の変化を報告する項目が要ります（別の Issue にします）。
- ページが間接参照で持つ `/Resources` の辞書や `/Annots` の配列そのものの書き直し。`/Type` が無いので今も `unknown`（`indeterminate`）です。
- `/Annots` から注釈が**外された**ことの判定、`/AcroForm` の中身の判定。
- オブジェクトストリームの中のページ・カタログ（型を読めず、今も `unknown`）。
- Widget の外観（#99）、注釈に伴う構造木の変更（pdf-writer-mcp#106）。

## 人が判断すること

1. **範囲**: Issue はページの `/Contents`・`/Resources` ですが、ページのほかの項目、ページツリーの節点、カタログも同じ見逃しでした。同じ仕組みで直るので、1 つの提案に入れることをおすすめします。カタログだけを直さないと、`/Pages` を別のページツリーに向け直すことで、ページの検査を素通りできます。
2. **ページで許す項目は `/Annots` と `/Tabs`**: `/Tabs` は注釈をたどる順序で、描かれる内容を変えません。writer はタグ付きの文書に注釈を足すとき `/Tabs /S` を足します（PDF/UA の要求）。pyHanko の差分の規則は `/Annots` だけを許します。`/Annots` だけにする案もあります。
3. **カタログで許す項目**: `/AcroForm`・`/DSS`・`/Extensions`・`/Metadata`・`/Version` と、新しく足された `/Perms`。pyHanko の規則（`/AcroForm`・`/DSS`・`/Extensions`・`/Metadata`・`/MarkInfo`・`/Version`）から `/MarkInfo` を外し、`/Perms` の追加を足したものです。pyHanko の認証署名は `/AcroForm`・`/Extensions`・`/Perms` を書き直します。ほかの書き手（Acrobat など）が署名や記入のときに別の項目を書き直す場合は、`violated` になります。手元に検体が無く、確かめていません。
4. **`/Kids`・`/Count` の変更と、足されたページは `unknown`（`indeterminate`）**: Table 257 は P=2 からページテンプレートの実体化を許しますが、ページの追加・削除・並べ替えと見分けられません。`content`（`violated`）にする案もあります。
5. **暗号化した文書の後退**を受け入れるか。受け入れない場合は、復号の対応を先に行います。
6. **版**: `changeClass`・`role`・`violationAssessment` の値が変わるので、minor（0.50.0）の案です。

## 条文

ISO 32000-2 Table 257（§12.8.2.2.2）、ページの項目（§7.7.3.3 Table 31）、継承（§7.7.3.4）、カタログの項目（§7.7.2 Table 29）の原文は、**今回は読み直していません**（クラウドの環境に仕様書の PDF がありません）。条項番号は記憶によるものです。どの項目が描画を変えるかの判断は、原文で確かめる必要があります。

## Impact

- `openspec/specs/verify-integrity/spec.md` に要求が 3 つ増える。
- `src/services/revision-diff.ts`。
- `tests/unit/page-tree-rewrite.test.ts`（新規 21 件）。`tests/helpers/signed-pdf.ts` の `appendObjectRevision` に、trailer の `/Root` を指定する引数を足す。
- `src/types.ts` の `DocMdpChangeClass` のコメント、README（英日）、`CHANGELOG.md` の `[Unreleased]`。
- pdf-trust-skill は `violationAssessment` の値で分岐していて、文の変更は要らない見込みです（承認の後に確かめます）。
- 試作の差分は、プロジェクトの共有フォルダの `patches/verify-100-page-tree-rewrite-prototype.patch` にあります。
