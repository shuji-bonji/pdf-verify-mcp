---
approved: 2026-12-29
pr: 101
implementation: required
targets: [verify-integrity]
---

# Proposal

## Why

DocMDP の `P=3`（注釈の作成・削除・変更を許す）で認証された文書に、外観ストリーム付きの注釈を増分更新で足すと、`verify_integrity` の `certification.violationAssessment` が `violated` になります（#96）。`evaluate_policy` は `POL-REVIEW-DOCMDP-VIOLATION` を発火し、verdict が `human_review_required` になります。

公開版（pdf-verify-mcp 0.48.1）で、pyHanko で P=3 の認証署名を付けた文書に、pdf-writer-mcp 0.43.2 の `add_annotation`（`type: "text"`、`preserveSignatures: true`）で注釈を足して確かめました。

```
obj 4  Page            housekeeping
obj 14 XObject/Form    content      ← 注釈の /AP /N が指す外観ストリーム
obj 15 Annot/Text      annotation
assessmentReason: 1 object(s) outside what P=3 permits: obj 14 (external object (Form))
```

`src/services/revision-diff.ts` の `classifyChange` は、`/Type /XObject`・`/Font`・`/ExtGState` を、どこから参照されているかを見ずに `content` にします。外観ストリームは注釈の辞書の `/AP` が指す、その注釈の見た目です。注釈を足す書き手の多くは外観ストリームも足すので、P=3 の文書への注釈の追加が、ほぼいつも違反と判定されます。

`changeClass` の分類は、DSS から届くオブジェクト（SPEC-VERIFY-VERIFY-INTEGRITY-003）を除いて `openspec/specs/` に要求がありません。

## What Changes

- **SPEC-VERIFY-VERIFY-INTEGRITY-006**（ADDED）: その増分が足したか書き直した、Widget 以外の注釈の `/AP` から届くオブジェクトを、`changeClass: "annotation"` に分類する。`role` は先頭に `annotation appearance` を付ける。
- **SPEC-VERIFY-VERIFY-INTEGRITY-007**（ADDED）: ただし、同じオブジェクトがページの内容（ページツリーの各節点の `/Contents`・`/Resources`）からも届くときは、今までの分類のままにする。ページの内容は、その増分の時点の文書と、最後の増分の後の文書の両方で調べる。ページの側を最後まで読めなかったときは `unknown` にする。
- **SPEC-VERIFY-VERIFY-INTEGRITY-008**（ADDED）: 上の 2 つに当てはまらないオブジェクトの分類は変えない。

実装は `src/services/revision-diff.ts` の中だけです。DSS の分類（003）と同じ形で、増分ごとの文書を読んで参照をたどります。`verification-service.ts` の `assessDocMdp`（どの `changeClass` を P が許すか）は変えません。

### 変更の後の、同じ検体の応答（手元の試作で確認）

```
obj 14 XObject/Form    annotation   role: "annotation appearance: external object (Form)"
violationAssessment: permitted / evaluate_policy: use_with_caution（自己署名の証明書のため）
```

### 逆の誤りを作らないための決めごと

監査の判定なので、許されない変更を `permitted` にしないことを先に決めました。どれも受入テストにします。

| 場合 | 変更の後の判定 |
| --- | --- |
| P=1・P=2 の文書に同じ注釈を足す | `violated` のまま（注釈そのものが P=3 でしか許されない） |
| 同じ Form XObject を、同じ増分でページの `/Resources` からも参照する | `content`・`violated` のまま |
| 注釈を足した後の増分で、ページの `/Resources` から参照する | 注釈を足した増分の Form が `content`・`violated` |
| ページの `/Resources` が読めないオブジェクトを指している | `unknown`・`indeterminate`（`permitted` にしない） |
| 書き直されていない注釈の外観ストリームだけを書き直す | `content`・`violated` のまま |
| どの注釈からも参照されない Form XObject を足す | `content`・`violated` のまま |
| 外観から届く構造要素・OCG | `content` のまま |
| Widget の外観ストリーム | `content` のまま（対象外。下の 2） |

`/AP` からたどるときは、外観の外へ出る項目（`/Parent`・`/OC`・`/Properties`・`/Metadata`・`/PieceInfo`・`/Ref`・`/AF`）をたどりません。たどるオブジェクトの数には上限を置きます（外観の側 2,000、ページの側 100,000）。外観の側が上限に達したときは、届かなかったオブジェクトが今までの分類のままになります。ページの側が上限に達したときは `unknown` です。

### 対象外

- Widget の `/AP`（#99）。P=2 の文書に見える署名を足すと `violated` になる誤判定があり、原因は同じです。ただし Widget に広げると、署名済みの署名フィールドの外観の差し替えが `permitted` になるので、条件を決めてから別の変更にします。
- ページの辞書の `/Contents`・`/Resources` の差し替えが `housekeeping` になること（#100）。この変更の前からある見逃しです。
- オブジェクトストリームの中の注釈の辞書。型を読めず `unknown` のままです（003 のときからの制限）。
- `/Type` の無い注釈の辞書（`/Type` は注釈の辞書で省略できます）。`unknown` のままです。

## 人が判断すること

1. **分類を変える（Issue の案 A）か、`indeterminate` にとどめる（案 B）か**: 案 A をおすすめします。Table 257 は P=3 で注釈の作成と変更を許していて、外観ストリームは注釈の辞書の項目が指す注釈の一部です。案 B は、P=3 の文書への注釈の追加がいつも「判定できない」になります。
2. **Widget を今回は含めない**: 上の理由で #99 に分けました。今回に含める場合は、署名済みの署名フィールドを外す条件を足します。
3. **書き直されていない注釈の外観ストリームだけを書き直す場合を `content` のままにする**: Table 257 の「注釈の変更」に当たると読めますが、注釈の辞書が同じ増分に無いと、どの注釈の変更かをその増分から言えません。安全な側に倒して今回は変えません。ここを `annotation` にする場合は、全ページの `/Annots` を読む実装になります。
4. **最後の増分の後の文書も調べる**: 注釈を足した増分では注釈だけから届き、後の増分でページからも届くようになる場合を `content` にするためです。そのぶん、過去の増分の分類が後の増分で変わります。
5. **版**: `changeClass`・`role`・`violationAssessment` の値が変わるので、minor（0.49.0）の案です。

## 条文

- ISO 32000-2 Table 257（§12.8.2.2.2）の P=3 の行は、`src/services/verification-service.ts` のコメントにある引用（"annotation creation, deletion, and modification; other changes shall invalidate the signature"）に基づいています。**今回、原文は読み直していません**（クラウドの環境に仕様書の PDF が無いため）。
- 外観ストリームが注釈の辞書の `/AP` から指されること（§12.5.5）も、原文は読み直していません。条項番号は記憶によるものです。承認の前に、手元の pdf-spec-mcp で確かめてください。必要なら、こちらで引く手段をご用意いただければ確かめます。

## Impact

- `openspec/specs/verify-integrity/spec.md` に要求が 3 つ増える。
- `src/services/revision-diff.ts`。
- `tests/unit/annotation-appearance.test.ts`（新規 11 件）。`tests/helpers/signed-pdf.ts` の `appendObjectRevision` が書く `/Size` を、前の版の値より小さくしないよう直す（検体の誤り。番号の小さいオブジェクトだけを書き直す増分で、署名が読めなくなっていた）。
- `CHANGELOG.md` の `[Unreleased]`。
- pdf-writer-mcp の変更は要りません。pdf-trust-skill の本文は `violationAssessment` の値で分岐していて、文の変更は要らない見込みです（承認の後に確かめます）。
- 試作の差分は、プロジェクトの共有フォルダの `patches/verify-96-annotation-appearance-prototype.patch` にあります。変更前の `src/` では新しいテストのうち 3 件が落ち、試作では全 511 件が通ります。
