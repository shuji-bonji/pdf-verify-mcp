---
approved: 2026-12-30
pr: 107
implementation: required
targets: [verify-integrity]
---

# Proposal

## Why

DocMDP の `P=3`（注釈の作成・削除・変更を許す）で認証されたタグ付きの文書に、注釈を増分更新で足すと、`verify_integrity` の `certification.violationAssessment` が `violated` になります（pdf-writer-mcp#106）。タグ無しの文書に同じ注釈を足すと `permitted` です。

タグ付きの文書では、注釈を構造木に載せないと PDF/UA に適合しません（veraPDF の PDF/UA-1 の規則 7.18.1-1。ISO 14289-1 の原文は読んでいません）。pdf-writer-mcp の `add_annotation` は、注釈と一緒に次のものを書きます。pdf-verify-mcp 0.52.1 は、このうち構造木の 5 つを `content` か `unknown` に分類します。

```
obj 28 Annot/Text       annotation
obj 27 XObject/Form     annotation   ← 外観（SPEC-VERIFY-VERIFY-INTEGRITY-006）
obj 29 StructElem       content      ← 足した Annot の構造要素
obj 30 OBJR             content      ← 構造要素から注釈への参照
obj 10 StructElem       content      ← 親の構造要素（/K に obj 29 が増えた）
obj 9  StructTreeRoot   content      ← /ParentTreeNextKey が進んだ
obj 16 （親ツリー）       unknown      ← 注釈の /StructParent の鍵が増えた
```

ISO 32000-2 Table 257 は、P=3 で注釈の作成・削除・変更を許し、列挙していない変更は署名を無効にすると書いています。構造木には触れていません（2026-12-29 に pdf-spec-mcp 0.15.0 で確認。記録は pdf-writer-mcp#106 のコメント）。注釈に伴う構造木の追加を「注釈の作成」に含めるかどうかは、条文からは決まりません。**この変更は条文の要求ではなく、pdf-verify-mcp の読み方として決めるものです。**

### ほかの検証ソフトの判定（2026-12-30 JST に測定）

検体・道具・元の出力は、共有フォルダーの `trials/2026-12-30/writer-106-other-validators/` にあります。

| 検体（P=3 の認証署名のあとの増分） | pdf-verify-mcp 0.52.1 | iText 9.2.0 | EU DSS 6.5.2 | pyHanko 0.38.2 |
| --- | --- | --- | --- | --- |
| タグ無し＋注釈 | permitted | VALID | 警告なし | 断る |
| タグ付き＋注釈だけ（構造木に触れない） | permitted | VALID | 警告なし | 断る |
| **タグ付き＋注釈＋構造木（writer の出力）** | **violated** | **VALID** | 警告あり（理由はページの `/Tabs`） | 断る |
| 同上。`/Tabs` は署名の前からある | violated | VALID | 警告なし | 断る |
| 既にある構造要素の `/S` を書き換える | violated | INVALID | 警告あり | 断る |
| 注釈と関係のない構造要素を足す | violated | INVALID | 警告なし | 断る |
| ページの内容ストリームを差し替える | violated | INVALID | 警告あり | 断る |

- iText の `DocumentRevisionsValidator` は、足した注釈を指す構造要素の追加だけを通し、既にある構造要素の変更と、注釈を指さない構造要素の追加を INVALID にします。この提案と同じ線引きです。
- DSS は構造木の根の `/K` の下への追加・`/ParentTree`・`/ParentTreeNextKey`・`/IDTree` を通します（ソースのコメントに、iText 9.2.0 に合わせたとあります）。注釈と関係のない構造要素の追加も通すので、この提案より緩い線引きです。writer の出力に付く警告の理由は、ページに `/Tabs` が足されたことだけです。
- pyHanko は、タグの有無に関係なく、フォーム以外の注釈の追加をすべて断ります。実行時に自分で「DocMDP の 3 を扱うように作られていない」と警告します。比較の根拠にしていません。
- Acrobat は測っていません。

## What Changes

- **SPEC-VERIFY-VERIFY-INTEGRITY-021**（ADDED）: その増分が足した構造要素のうち、`/K` が指す先が「その増分が足した Widget 以外の注釈を `/Obj` で指す OBJR」だけのものと、その OBJR を、`changeClass: "annotation"` に分類する。
- **SPEC-VERIFY-VERIFY-INTEGRITY-022**（ADDED）: 書き直された構造要素は、前の版と比べて、`/K` に 021 の構造要素が増えただけなら `annotation` に分類する。
- **SPEC-VERIFY-VERIFY-INTEGRITY-023**（ADDED）: 書き直された構造木の根は、変わった項目が `/ParentTreeNextKey`・`/ParentTree`・`/K`（022 と同じ条件）だけなら `annotation` に分類する。
- **SPEC-VERIFY-VERIFY-INTEGRITY-024**（ADDED）: 親ツリー（数値ツリー）の節点は、前の版と比べて増えた鍵の値が 021 の構造要素だけで、ほかの鍵の値が変わっていなければ `annotation` に分類する。
- **SPEC-VERIFY-VERIFY-INTEGRITY-025**（ADDED）: 021〜024 に当たらない構造木の変更は、今までどおり `content`（読めなければ `unknown`）のままにする。

`verification-service.ts` の `assessDocMdp`（どの `changeClass` を P が許すか）は変えません。`annotation` は P=3 でだけ許されるので、P=1・P=2 の文書は `violated` のままです。

### 逆の誤りを作らないための決めごと

| 場合 | 変更の後の判定 |
| --- | --- |
| P=1・P=2 の文書に同じ注釈と構造要素を足す | `violated` のまま |
| 既にある構造要素の `/S`・`/Alt`・`/Pg` などを書き換える | `content`・`violated` のまま |
| 注釈を指さない構造要素を足す（MCID を持つ、`/K` が空、ほかの構造要素を持つ） | `content`・`violated` のまま |
| 足した構造要素が、前の版からある注釈を指す | `content`・`violated` のまま |
| 親の `/K` から、前の版にあった子が減る・順が変わる | `content`・`violated` のまま |
| 親ツリーで、前の版からある鍵の値が変わる | `content`・`violated` のまま |
| 構造木の根の `/RoleMap`・`/ClassMap`・`/Namespaces` が変わる | `content`・`violated` のまま |
| 前の版の構造要素か親ツリーを読めない | `unknown`・`indeterminate`（`permitted` にしない） |

### 対象外

- 注釈の削除に伴う構造要素の除去。Table 257 は注釈の削除も許していますが、writer に注釈を消すツールは無く、検体もありません。今回は `content` のままです。
- 構造木の根の `/IDTree`。writer は構造要素に `/ID` を書きません。
- Widget（フォームのフィールド）の構造要素（`Form`）。`tag_form_fields` は認証署名つきの文書を断ります。

## 人が判断すること

1. **注釈に伴う構造木の追加を `annotation` にする（案 A）**: おすすめします。iText が同じ線引きで VALID とし、DSS も構造木の追加を通します。案 B（writer が断るか、構造木に載せない）だと、タグ付きの P=3 の文書に PDF/UA を保ったまま注釈を足す手段が無くなります。
2. **線引きは iText と同じ「足した注釈を指す構造要素だけ」にする**: DSS の線引き（`/K` の下への追加は何でも通す）は採りません。注釈と関係のない構造要素を足せば、読み上げの内容を変えられるからです。
3. **ほかの検証ソフトと判定が違いうることを、応答で知らせるか**: 知らせる案をおすすめします。021〜024 を当てて `permitted` になったとき、`certification.assessmentReason` に「注釈に伴う構造木の追加を注釈の作成として数えた。ISO 32000-2 Table 257 は構造木に触れておらず、これは pdf-verify-mcp の読み方である」と 1 文を足します。README の制限の節にも、pyHanko が断ることと、DSS がページの `/Tabs` で警告することを書きます。知らせない案では、応答は今の `permitted` と同じ形になります。
4. **注釈の削除に伴う構造要素の除去は今回入れない**: 上の対象外のとおりです。
5. **版**: 判定が変わるので minor（案 0.53.0）。

## 関連して分かったこと（この変更には入れません）

- writer の `add_annotation` は、注釈を足したページに `/Tabs /S` を書きます（veraPDF の PDF/UA-1 の規則 7.18.3-1 が求めるため）。署名の前のページに `/Tabs` が無いと、DSS 6.5.2 はこの 1 項目で警告を出します。iText は P=3 で `/Tabs` の変更を通し、pdf-verify-mcp も `housekeeping` に分類します。writer の側で何かを変えるかは、pdf-writer-mcp#106 で決めます。
