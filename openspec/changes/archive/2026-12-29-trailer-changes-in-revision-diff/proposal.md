---
approved: 2026-12-29
pr: 105
implementation: required
targets: [verify-integrity]
---

# Proposal

## Why

DocMDP の `P=2`・`P=3` で認証された文書で、増分更新が trailer の `/Root` を、文書に前からある別のカタログに向け直すと、読み手が開くページ木が丸ごと入れ替わります。`verify_integrity` のリビジョン差分は、増分が書いたオブジェクトだけを並べます。trailer はオブジェクトではないので、この変更はどこにも出ません（#103）。

再現しました（pdf-verify-mcp 0.50.0、pyHanko 0.38.2 の P=2 の認証署名、poppler 26 の `pdftotext`）。カタログを 2 つ持つ 1 ページの PDF で、署名のときに使われていたカタログのページは「Pay 100 yen」、もう 1 つのカタログのページは「Pay 1,000,000 yen」です。

| 認証署名の後の増分 | `pdftotext` が読む文字 | `violationAssessment` |
| --- | --- | --- |
| （なし） | Pay 100 yen | `permitted` |
| `/Root` を向け直すだけ（オブジェクトを書かない） | Pay 1,000,000 yen | `indeterminate`（`revisions[].changes` は空） |
| `/Root` を向け直し、`/Producer`・`/ModDate` を持つ辞書を 1 つ足す | Pay 1,000,000 yen | **`permitted`** |

3 行目は Issue を書いたときの見込みより悪い結果です。足した辞書が `housekeeping` に分類され、変更の一覧が空でなくなるので、「どの変更も P=2 が許す種類」と判定されます。

0.50.0（#100）は、書き直されたカタログを前の版のカタログと項目ごとに比べるようにしました。カタログが書き直されていないときは、比べる対象が一覧に無いので、この規則が働きません。

## What Changes

リビジョンごとに、trailer の `/Root`・`/Info`・`/Encrypt` が前のリビジョンの trailer から変わったかを報告し、DocMDP の評価に入れます。

- **SPEC-VERIFY-VERIFY-INTEGRITY-012**（ADDED）: `revisions[].trailerChanges` を足す。項目は `key`（`Root`・`Info`・`Encrypt`）、`before`・`after`（`"7 0 R"` の形。直接オブジェクトは `"direct object"`、項目が無いときは `null`）、`role`、`changeClass`。最初のリビジョンは `null`、変わっていなければ空の配列。
- **SPEC-VERIFY-VERIFY-INTEGRITY-013**（ADDED）: `/Root` が変わったときは、前のカタログと今のカタログを項目ごとに比べ、書き直されたカタログと同じ規則（SPEC-VERIFY-VERIFY-INTEGRITY-011）で分類する。どちらかを読めないとき、増分の trailer に `/Root` が無いときは `unknown`。
- **SPEC-VERIFY-VERIFY-INTEGRITY-014**（ADDED）: `/Info` の変化は `housekeeping`、`/Encrypt` の変化は `content`。
- **SPEC-VERIFY-VERIFY-INTEGRITY-015**（ADDED）: DocMDP の評価は、認証署名より後のリビジョンの `trailerChanges` を、オブジェクトの変更と同じ規則で読む。`content` があれば `violated`、`unknown` があれば `indeterminate`。`assessmentReason` には `trailer /Root (...)` の形で書く。
- **SPEC-VERIFY-VERIFY-INTEGRITY-016**（ADDED）: markdown の応答は、リビジョンの見出しの下に trailer の変化を 1 行ずつ書く。

`revisions[].changes`・`changeCount` は変えません（trailer の変化を数に入れません）。

### 試作で確かめたこと

試作の差分は、プロジェクトの共有フォルダの `patches/verify-103-trailer-changes-prototype.patch`（main 0.50.0 に `git apply`）、検体は `specimens/verify-103/` にあります。

- 上の表の 2 行目と 3 行目は、どちらも `violated`（`1 change(s) outside what P=2 permits: trailer /Root (document catalog replaced (changed: /AcroForm, /Extensions, /Pages, /Perms))`）になります。
- 既存のテスト 533 件は通ります。新しい受入テストは 14 件で、変更前の `src/` では 13 件が落ちます。
- 公開版 0.50.0 と `verify_integrity` の応答を比べました。プロジェクトの検体 52 個（pyHanko の認証署名・承認署名、writer の増分、切れた PDF、暗号化した PDF）と、normativepdf のコーパス 2,914 個（うちリビジョンが 2 つ以上のもの 171 個）で、`trailerChanges` を除いた応答はすべて同じです。`violationAssessment` が変わった検体はありません。
- コーパスで `trailerChanges` が空でなかったのは 125 個、154 件で、すべて `/Info` の参照先の変化（`housekeeping`）でした。`/Root`・`/Encrypt` が増分で変わる文書は 1 個もありません。pyHanko の署名は、`/Info` の無い文書に `/Info` を足します（`housekeeping`）。

### 判定が変わる場合

- オブジェクトを書かずに `/Info` だけを向け直した増分は、`indeterminate`（変更を並べられない）から `permitted` になります。`/Info` の辞書を書き直した増分が今も `permitted` なので、それに揃います。
- 増分の trailer に `/Root` が無い文書は、`indeterminate` になります（今は前の `/Root` を引き継いだものとして読みます）。コーパスと検体に、この形の文書はありませんでした。

### 対象外

- trailer の `/ID` の変化。増分更新のたびに 2 つ目の要素が変わるのが普通なので、報告すると全部のリビジョンに 1 件ずつ出ます。
- `P=1` の文書。今も、DSS か文書タイムスタンプがあるかどうかだけで決めていて、オブジェクトの変更も trailer の変化も読みません（応答の notes にそう書いています）。
- 認証署名の無い文書の判定（`evaluate_policy` の規則）。`trailerChanges` は報告しますが、規則は足しません。
- `/Encrypt` が指す辞書そのものの書き直し（今も `unknown`）。
- Widget の外観（#99）。この変更の後に、別の提案にします。

## 人が判断すること

1. **報告する項目は `/Root`・`/Info`・`/Encrypt` の 3 つ**（`/ID` を入れない）。`/ID` も入れる案があります。その場合、`housekeeping` として全部の増分に出ます。
2. **`/Info` の変化は `housekeeping`**。向け直した先が文書情報の辞書の形をしているかは見ません。見て、違えば `unknown` にする案もあります。
3. **`/Encrypt` の変化は `content`**（どの P でも `violated`）。暗号化の辞書が足された文書は、今は鍵を導けず署名を読めないので、DocMDP の評価まで進みません。分類だけを決めておく形です。
4. **増分の trailer に `/Root` が無いときは `unknown`**（`indeterminate`）。今までどおり前の `/Root` を引き継いで読み、報告だけする案もあります。
5. **応答の項目の名前と形**: `revisions[].trailerChanges`、要素は `{ key, before, after, role, changeClass }`。
6. **版**: 応答に項目が増え、`violationAssessment` が変わる場合があるので、minor（0.51.0）の案です。

## 条文

- ISO 32000-2 §12.8.2.2・Table 257 は、2026-12-29 に pdf-spec-mcp 0.15.0 で読んだ結果があります（pdf-writer-mcp#101 の調査。この提案の作業では読み直していません）。P=2 はフォームの記入・ページテンプレートのインスタンス化・署名を許し、P=3 はそれに注釈の作成・削除・変更を加え、どちらも「ほかの変更は署名を無効にする」と定めます（shall）。trailer・カタログ・文書情報の辞書という語は、§12.8.2.2 と Table 257 にありません。どのオブジェクトの変化をどの変更に数えるかは、仕様が決めていないので、この提案の分類は pdf-verify-mcp の読み方です。
- trailer の項目（§7.5.5 Table 15）と、増分更新の trailer が前の trailer の項目を引き継ぐこと（§7.5.6）の原文は、**読んでいません**（クラウドの環境に仕様書の PDF がありません）。条項番号は記憶によるものです。とくに「増分の trailer に `/Root` が無い」ことを仕様がどう扱うかは、原文で確かめる必要があります。

## Impact

- `openspec/specs/verify-integrity/spec.md` に要求が 5 つ増える。
- `src/services/revision-diff.ts`・`src/services/verification-service.ts`（`assessDocMdp`）・`src/types.ts`（`RevisionTrailerChange`）・`src/utils/formatter.ts`。
- `tests/unit/trailer-changes.test.ts`（新規）。`tests/helpers/signed-pdf.ts` の `appendObjectRevision` に、trailer の項目を指定する引数を足す。
- `src/tools/verify-integrity.ts` の説明文、README（英日）、`CHANGELOG.md` の `[Unreleased]`。
- pdf-trust-skill は `violationAssessment` の値で分岐していて、文の変更は要らない見込みです（承認の後に確かめます）。
