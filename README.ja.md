# pdf-verify-mcp

[English](./README.md)

PDF の**真正性・準拠性検証**に特化した MCP サーバ — 電子署名の暗号学的検証、改ざん検知、PAdES ベースラインレベル判定、PDF/A（ISO 19005）・PDF/UA（ISO 14289）の準拠検証を行います。

[pdf-reader-mcp](https://github.com/shuji-bonji/pdf-reader-mcp)（構造解析）、[pdf-spec-mcp](https://github.com/shuji-bonji/pdf-spec-mcp)（仕様参照）と同じ PDF family の一員です。`pdf-reader-mcp` が「何があるか」を読むのに対し、`pdf-verify-mcp` は「それが本物か」を検証します。

## ツール

| ツール | 役割 |
|--------|------|
| `verify_signatures` | 暗号学的検証＋トラストアンカーによるチェーン信頼評価＋失効確認（埋め込み OCSP/CRL またはオンライン照会）＋RFC 3161 タイムスタンプ検証 |
| `verify_integrity` | 改ざん検知: 増分更新、署名後の変更、**DocMDP（証明署名）の権限違反を P の値ごとに判定**（下記）、および**リビジョン間のオブジェクト単位差分**（各更新が何を追加・書き換え・削除したか）。増分更新は PDF で合法なので、差分は「何を見るべきか」を示すだけで **verdict は動かさない**。そのオブジェクトがページのどこにあるかは [pdf-reader-mcp](https://github.com/shuji-bonji/pdf-reader-mcp) の `locate_objects` |
| `detect_pades_level` | PAdES ベースラインレベル（B-B / B-T / B-LT / B-LTA）判定（LTV データの内容検証付き） |
| `identify_conformance` | XMP メタデータ上の PDF/A・PDF/UA 準拠宣言の識別 |
| `validate_conformance` | PDF/A（ISO 19005）・PDF/UA（ISO 14289）の準拠検証: veraPDF があれば委譲、なければ内蔵ルールサブセット |
| `validate_clauses` | ISO 32000-1/-2 の条文から写像した制約の検査 — PDF/A・PDF/UA のプロファイルが見ない「仕様本体」の領域 |
| `evaluate_policy` | 検証ファクトを固定ルール表に通す決定論的 4 値判定（trust_and_use / use_with_caution / human_review_required / reject）。ドメインプロファイル（contract・financial・legal・medical・government）対応。ジャッジはコード、ナラティブは LLM |

## 判定（verdict）

| verdict | 意味 |
|---------|------|
| `valid` | ByteRange ダイジェストが一致し、CMS 署名が暗号学的に有効 |
| `invalid` | ダイジェスト不一致または署名検証失敗（改ざんの疑い） |
| `indeterminate` | 未対応形式、または検証を完了できなかった |

## DocMDP（証明署名）の権限判定（v0.14）

証明署名の `P` は「**どんな変更を許すか**」を定めます（ISO 32000-2 **Table 257**）。
`verify_integrity` は署名後の変更をオブジェクト単位で分類し、その `P` が許す種類と突き合わせます。

| P | 許される変更 | 例: 注釈の追加は |
|---|---|---|
| 1 | 何も許さない（DSS / 文書タイムスタンプの増分更新は §12.8.2.2 の例外） | **違反** |
| 2 | フォームへの記入・ページテンプレートの実体化・署名 | **違反**（注釈は 3 から） |
| 3 | 2 に加えて注釈の作成・削除・変更 | 違反でない |

許される変更に**必ず付随して動くもの**（`/Annots` が増えたページ・カタログ・`/Info`・XMP）は
`housekeeping` として違反に数えません。これを違反に数えると、正当な P=3 の注釈追加でも
これらが必ず動くため、**すべての証明署名付き文書が違反になります**。

書き直されたページ・ページツリーの節点・カタログは、前の版の同じオブジェクトと項目ごとに比べ、許された変更に伴う項目だけが変わっているときに限って `housekeeping` にします（#100）。

| オブジェクト | 変わっても `housekeeping` のままの項目 | ほかの項目が変わったとき |
|---|---|---|
| ページ | `/Annots`・`/Tabs` | `content`（`/Contents`・`/Resources`・`/MediaBox`・`/CropBox`・`/Rotate` など） |
| ページツリーの節点 | なし | `/Kids`・`/Count` だけなら `unknown`、ほかの項目（継承される `/Resources`・`/Rotate` など）は `content` |
| カタログ | `/AcroForm`・`/DSS`・`/Extensions`・`/Metadata`・`/Version` と、前の版に無かった `/Perms` | `content`（`/Pages`・`/OpenAction`・`/OCProperties`、`/Perms` の削除など） |

`content` と `unknown` のときは、`role` に変わった項目を書きます（例: `page object (changed: /Contents, /Resources)`）。増分が足した新しいページとページツリーの節点は `unknown` です。Table 257 は P=2 からページテンプレートの実体化を許しますが、ページの追加と見分けられないためです。前の版のオブジェクトを読めないときは `unknown` にし、`housekeeping` にはしません。暗号化した文書で、前の版のページがオブジェクトストリームの中にある場合もこれに当たります（リビジョン差分は復号しません）。値は書き方ではなく中身で比べます（`612` と `612.0`、項目の順序）。対象外: 間接参照の `/Resources` の辞書や `/Annots` の配列だけを書き直した場合（今も `unknown`）。

trailer はオブジェクトではないので、trailer の `/Root` を別のカタログに向け直すだけの増分は、オブジェクトの一覧に何も出ません。そのため、リビジョンごとに `trailerChanges` も返します。trailer の `/Root`・`/Info`・`/Encrypt` のうち、値が前のリビジョンの trailer と違うものを `{ key, before, after, role, changeClass }` で並べます（`before`・`after` は `"7 0 R"`、`"direct object"`、項目が無いときは `null`）。DocMDP の評価は、これをオブジェクトの変更と同じ規則で読みます（#103）。

| trailer の項目 | `changeClass` |
|---|---|
| `/Root` | 前のカタログと今のカタログを、上のカタログの規則で比べます。`housekeeping` か、`content`（`role` に違う項目を書きます）。どちらかを読めないとき、増分の trailer に `/Root` が無いときは `unknown` |
| `/Info` | `housekeeping` |
| `/Encrypt` | `content` |

`changes` と `changeCount` に trailer の項目は入りません。`/ID` は報告しません（2 つ目の要素は増分更新のたびに変わります）。

カタログの `/DSS` から辿れるもの（DSS の辞書、その配列の証明書・OCSP の応答・CRL、`/VRI` の辞書、署名ごとの VRI 辞書とその `/Cert`・`/OCSP`・`/CRL`・`/TS`）は、オブジェクト自身の `/Type` にかかわらず `signature`（役割は `DSS / validation-related data`）に分類します。証明書のストリームは `/Length` しか持たず、VRI 辞書は `/Type /VRI` なので、それだけで分類すると `unknown` と `content` になり、P=2・P=3 の文書に DSS を足しただけで違反と報告していました（#42）。Table 257 は、DSS と文書タイムスタンプを足すだけの増分更新を変更と見なしません。

Widget 以外の注釈の `/AP` から届くもの（外観ストリームと、その `/Resources`）は、同じ増分がその注釈を足したか書き直したときに `annotation` に分類します。役割は `annotation appearance` で始まります。外観ストリームは `/Type /XObject /Subtype /Form` なので、それだけで分類すると `content` になり、P=3 の文書に外観付きの注釈を足しただけで違反と報告していました（#96）。許されない変更を通さないために、次のとおりにしています。

- ページの内容からも描けるオブジェクト（ページツリーの節点の `/Contents`・`/Resources` から届くもの。その増分の時点と、最後の増分の後の両方で調べます）は、オブジェクト自身の分類（`content`）のままです。
- ページの側を最後まで読めなかったときは `unknown` にするので、評価は `indeterminate` になります。
- 注釈を書き直さずに外観ストリームだけを書き直した場合、どの注釈からも参照されないオブジェクト、構造要素と OCG は `content` のままです。

**タグ付き**の文書に注釈を足す書き手は、注釈を構造木にも載せます（PDF/UA が注釈のタグ付けを求めるため）。そのとき書かれるオブジェクトは、同じ増分が足した注釈にタグを付けるだけのものに限って `annotation` に分類します（`role` は `annotation structure` で始まります。pdf-writer-mcp#106）。

| オブジェクト | 対象になる条件 |
|---|---|
| 新しい構造要素と、その `OBJR` | `/K` の項目がすべて、その増分が足した Widget 以外の注釈を `/Obj` で指すオブジェクト参照（`OBJR`）である |
| 書き直された構造要素 | 変わったのが `/K` だけで、上の新しい構造要素が増えただけである（前からある項目は同じ順で残っている） |
| 書き直された構造木の根 | 変わったのが `/K`（上と同じ条件）・`/ParentTree`・値が増えた `/ParentTreeNextKey` だけである |
| 親ツリーの節点 | 増えた鍵の値が上の新しい構造要素だけで、前からある鍵の値が変わっていない |

構造木のほかの変更は今までの分類のままで、P=3 でも `violated` です。既にある構造要素の `/S`・`/Alt`・`/Pg` の変更、足した注釈と関係のない構造要素の追加（マーク付き内容を持つ、`/K` が空、前からある注釈を指す）、子の削除や並べ替え、`/RoleMap` の変更がこれに当たります。この増分か前の増分の親ツリーを読めないときは、その節点が `unknown` になり、評価は `indeterminate` です。

**これは規格の規定ではなく、pdf-verify-mcp の読み方です。** ISO 32000-2 の Table 257 は、P=3 で注釈の作成・削除・変更を許すと書いていて、構造木には触れていません。この読み方で `permitted` になったときは、`assessmentReason` にその旨を書きます。P=3 の認証署名つきのタグ付きの文書に、pdf-writer-mcp 0.45.1 で Text 注釈を足したファイルを、2026-12-30 に測った結果は次のとおりです。

| 検証ソフト | そのファイル | 既にある構造要素の `/S` を書き換えたもの | 注釈と関係のない構造要素を足したもの |
|---|---|---|---|
| iText 9.2.0（`DocumentRevisionsValidator`） | VALID | INVALID | INVALID |
| EU DSS 6.5.2 | 通過。ページに足された `/Tabs` を理由に警告が 2 件（署名の前から `/Tabs` があれば警告なし） | 警告あり | 警告なし |
| pyHanko 0.38.2 | 断る | 断る | 断る |

iText の線引きは pdf-verify-mcp と同じです。DSS は構造木の根の下への追加をどれも通します。pyHanko は、タグの有無に関係なく P=3 の文書へのフォーム以外の注釈をすべて断り、差分の規則が P=3 向けに作られていないと自分で警告します。Acrobat は測っていません。対象外: 注釈の削除に伴って取り除かれた構造要素は `content` のままです。

Widget の `/AP` から届くオブジェクトは、その増分が**署名か記入をした** Widget のもので、その増分が**足した**オブジェクトに限って、`form-fill` に分類します（`role` は `form field appearance` で始まります。#99）。外観ストリームは、自身だけを見ると `content` なので、P=2 の文書に見える署名を足すと違反と報告していました。

| その増分が書いた Widget | 対象になる条件 |
|---|---|
| 署名フィールド（`/FT /Sig`）。新しいものと、前からある空のもの | 前の版ではフィールドに `/V` が無く、今の `/V` がその増分が足した署名の辞書を指す |
| ボタン・テキスト・選択のフィールド（`/FT` が `Btn`・`Tx`・`Ch`） | Widget が前の版からある |

前からある Widget は、変わった項目が `/AP`・`/AS`・`/V`・`/M` だけのときに限ります（`/Rect` と注釈フラグ `/F` が同じ）。次のものは今までの分類のままで、P=2・P=3 で `permitted` になりません。値の入っていた署名フィールドの外観、新しく足した署名以外のフィールドの外観、`/V` が前からある署名を指す新しい署名フィールドの外観、Widget を書かずに足した外観ストリーム、同じ番号で書き直した外観ストリーム、その増分が書いたほかの Widget の `/AP` からも届くオブジェクト、ページの内容からも届くオブジェクト（注釈の場合と同じ）。署名の辞書が暗号として正しいかは `verify_signatures` の結果で、ここでは見ません。

対象外: どこからも参照されない外観ストリームを残す書き手の出力（pyHanko で `append_signature_field` と署名を同じ書き手で続けた場合）は、今も `violated` です。新しく足した見える署名フィールドは、`/Rect` がどこでも受け入れます。Table 257 は署名を許し、見える署名と見えない署名を分けていません。

### `violationAssessment` は 3 値です

| 値 | 意味 |
|---|---|
| `permitted` | 署名後の変更はすべて `P` が許す種類だった |
| `violated` | `P` が許さない変更が 1 つ以上あった |
| `indeterminate` | **判定できなかった**（xref チェーンを辿れない／変更されたオブジェクトの種類が読めない） |

> ⚠️ **`indeterminate` は「問題なし」ではありません。** このサーバは**反証する**側であり、
> 「反証できなかった」と「問題ない」は別の主張です（`validate_clauses` が
> `needs_external_fact` を返すのと同じ規律）。
>
> 互換のため残している `violatedByLaterChanges`（boolean）は
> **`indeterminate` を `false` に潰します**。「判定できなかった」を
> 「問題なし」と読み違えてはいけない場面では、必ず `violationAssessment` を読んでください。
> `evaluate_policy` は `indeterminate` でも `human_review_required` に上げます。

なお `/Type` を持たない裸のストリームは `content` ではなく **判定不能**として扱います ——
同じバイトが、フォームフィールドの外観ストリーム（P=2 で許される）にも
ページの内容ストリーム（どの P でも許されない）にもなりうるためです。

## 応答の大きさ（v0.29.0）

`responseFormat: "json"` の応答は、文字数では切りません。配列に件数の上限を掛け、切ったときは配列の隣に `{ returned, total }` を出します。`signatures` / `levels` は 32 件（`verify_signatures` は上限を超えた署名を検証しません。`evaluate_policy` は全署名を検証し、`facts.signatures` の一覧だけを切ります）、`revisions` は 32 件、`violations` / `results` は 200 件（`compliant`・`failedRules`・`violations`・`notDecided` の数は全件で数えます）。markdown の応答は 50,000 文字で切り、切ったことを本文に示します。

## 途中で切れたファイルを「署名の無い文書」と答えない（0.44.0、pdf-agent-stack#79）

相互参照表を作り直して読んだとき（`scope.reconstructed: true`）、7 ツールとも、ファイルの中から参照されているのにファイルに無いオブジェクトの番号を `scope.missingObjects` に書きます（最大 32 件。超えたときは `scope.missingObjectsTruncated` を置きます）。署名フィールドの前で切れたファイルでは、たとえば `missingObjects: [4]` になります。このとき署名の辞書が 1 つも見つからなければ、署名についての答えを空ではなく `null` にします。`signatures`・`levels`・`signatureCount`・`documentTimestampCount`・`signaturesWithLaterChanges` が `null` になり、「署名の無い文書ではない」という注記が付きます。`evaluate_policy` は `POL-CAUTION-UNSIGNED` の代わりに `POL-REVIEW-SIGNATURES-NOT-READ`（`human_review_required`）を発火させます。カタログまで辿れないファイルは、これまでどおり `INVALID_PDF` で断ります。

7 ツールとも、`scope.afterEof: { bytes, objects }` も返します。最後の `startxref` の後ろにある `%%EOF` より後ろについて、最初の空白でないバイトからファイルの末尾までの長さと、そこにある `N G obj` の数です（測る起点になる `%%EOF` が無いときは `null`）。ISO 32000-2 §7.5.5 は、ファイルの最後の行が `%%EOF` だけであることを求めています。増分更新の途中で切れたファイルは、その更新の前の版としてエラーなく読めるので、`scope` のほかの項目には何も出ません。`afterEof.objects` が 1 以上になることで分かります。このとき署名が 1 つも見つからなければ、上と同じ項目が `null` になり、注記が付きます。署名が見つかったときは、見つかった署名を並べたうえで、後から足された署名や変更が欠けているかもしれないことを `note` に書きます。どちらの場合も `evaluate_policy` は `POL-REVIEW-SIGNATURES-NOT-READ`（`human_review_required`）を発火させます。これは ISO 32000-2 の要求ではなく、このサーバーの方針です。`verify_integrity` は `revisionChain: { status: "partial", missing: ["newest"] }` を返します。オブジェクトの定義を含まないバイト（`objects: 0`）は、数を返すだけで、ほかの項目を変えません。前の版の末尾ちょうどで切れたファイルは、`%%EOF` の後ろに何も無いので、完全なファイルと見分けられません。

## `evaluate_policy` の内容目録（v0.30.0）

`evaluate_policy` は、文書が持っている「動くもの」と「途中のもの」も数え、`facts.content` に
出します。数えるのは ISO 32000-2 §12.8.7 Table 264（legal content attestations）の項目 —
`JavaScriptActions`・`LaunchActions`・`URIActions`・`GoToRemoteActions`・`HideAnnotationActions`・
`MovieActions`・`SoundActions` — と、表にはない `SubmitFormActions`、URI のホスト、`/OpenAction` と
文書の `/AA` の有無、注釈の数、ファイルに残っている `/Subtype /Redact` 注釈の数です。入れ子の
（直接オブジェクトの）アクション辞書も歩くので、リンクに直書きされた `/A` も数に入ります。
これを読むルールが 2 つあります。

- `POL-CAUTION-REDACT-PENDING` — Redact 注釈が残っている（ISO 32000-2 §12.5.6.23）。適用済みの
  黒塗りは注釈を残さないので、注釈が示す内容はファイルから取り除かれていません。`use_with_caution`。
- `POL-CAUTION-ACTIVE-CONTENT` — ECMAScript・Launch・リモート Go-To・SubmitForm/ImportData の
  アクションがある。理由文に、`/OpenAction` / `/AA` によって開いたときに走るかを書きます。
  `use_with_caution`。URI アクションは判定を変えず、ホストを advisory に出します。

目録は観測であって判定ではありません。`null`（取れなかった）は「数えていない」と報告し、0 とは
書きません。読めなかったオブジェクトがあれば、数は下限になります。Table 264 のうち数えていない
項目: AlternateImages・ExternalStreams・TrueTypeFonts・ExternalRefXobjects・ExternalOPIdicts・
NonEmbeddedFonts・DevDepGS_*。

## 読めるフォルダーと起動時の設定（0.36.0 から必須）

このサーバーは、**利用者が設定したフォルダーの中の PDF だけ**を読みます。0.36.0 から、この設定は**必須**です。フォルダーは目的ごとに 2 種類あり、同じ設定を pdf-reader-mcp・pdf-verify-mcp・pdf-writer-mcp の 3 つで共有します。

- **入力の置き場所**（`PDF_INPUT_DIRS`・`inputDirs`）: 確かめたい PDF を置くフォルダーです。サーバーは読むだけで、書き込みません。複数指定できます。
- **出力先**（`PDF_OUTPUT_DIR`・`outputDir`）: pdf-writer-mcp が結果を書くフォルダーです。このサーバーも読めるので、pdf-writer-mcp が作った PDF をファイル名だけで検証できます。

`filePath` には絶対パスと相対パスのどちらも渡せます。

- **絶対パス:** シンボリックリンクを解いた実際のパスが、上のどちらかのフォルダーの中に無ければ、ファイルを開く前に（ファイルがあるかどうかも確かめずに）`INVALID_ARGUMENT`（`detail.reason: "OUTSIDE_LOCATIONS"`）で断ります。
- **相対パス**（例: `contracts/2026/signed.pdf`）: 入力の置き場所と出力先のそれぞれを基準に探します。1 か所で見つかればそのファイルを読み、応答の `file_path` に実際に読んだ絶対パスを返します。2 か所以上で見つかったときは `detail.reason: "AMBIGUOUS_PATH"` で断り、候補を `detail.candidates` に返します。どこにも無ければ `DOC_NOT_FOUND`（`detail.reason: "NOT_FOUND_IN_LOCATIONS"`）を返します。`..` を含む相対パスは断ります。

場所と信頼に関わる値は、ツールの引数ではなく、サーバーを起動する人が決めます。環境変数か、設定ファイル `~/.config/pdf-agent-stack/config.json`（`$XDG_CONFIG_HOME/pdf-agent-stack/config.json`。`PDF_AGENT_STACK_CONFIG` で別の場所を指せます）に書きます。両方あれば環境変数が優先します。設定ファイルは 3 つのサーバーで共有するので、`inputDirs`・`outputDir`・`privateHosts` は 1 か所に書けば 3 つのサーバーに効きます。**plugin として入れたときは設定ファイルを使ってください**（plugin のホストはサーバーに環境変数を渡しません）。

| 設定 | 環境変数 | 設定ファイルのキー | 書き方 |
| --- | --- | --- | --- |
| 入力の置き場所（読むだけ） | `PDF_INPUT_DIRS` | `inputDirs` | 絶対パスのフォルダー。環境変数は `:`（Windows は `;`）で区切る |
| 出力先 | `PDF_OUTPUT_DIR` | `outputDir` | 絶対パスのフォルダーを 1 つ |
| 信頼アンカー | `PDF_VERIFY_TRUST_ANCHORS` | `trustAnchors` | 証明書のファイルか、証明書を置いたフォルダー（`*.pem` `*.crt` `*.cer` `*.der`）。環境変数は `:`（Windows は `;`）で区切る |
| 信頼する OCSP レスポンダー | `PDF_VERIFY_TRUSTED_OCSP_RESPONDERS` | `trustedOcspResponders` | 同上 |
| 失効確認で接続してよい社内ホスト | `PDF_VERIFY_PRIVATE_HOSTS` | `privateHosts` | ホスト名か IP アドレス。環境変数はカンマ区切り |
| 失効確認の応答の上限 | `PDF_VERIFY_MAX_REVOCATION_BYTES` | — | バイト数（既定 33554432 = 32 MiB） |
| ツールが開く PDF の大きさの上限 | `PDF_VERIFY_MAX_FILE_SIZE_MB` | — | MiB（既定 200）。下の「大きさの上限を上げると増えるもの」を参照（v0.37.0） |
| `allowLargeFile` で開くファイルの天井 | `PDF_VERIFY_MAX_FILE_SIZE_CEILING_MB` | — | MiB（既定 1024）。上限より小さい値は上限として扱います（v0.44.0） |

```json
{
  "inputDirs": ["/Users/me/Documents/pdf-in"],
  "outputDir": "/Users/me/Documents/pdf-out",
  "trustAnchors": ["/Users/me/.config/pdf-agent-stack/anchors"],
  "privateHosts": ["ocsp.intra.example"]
}
```

- **どちらのフォルダーも設定していないとき:** サーバーは起動しますが、標準エラーに目立つ告知を出し、`instructions` の先頭に `IMPORTANT — NOT CONFIGURED` を置き、すべての呼び出しを断ります（`detail.reason: "LOCATIONS_NOT_SET"`）
- **pdf-writer-mcp 0.34.0 の `allowedDirs` は読みません。** そのフォルダーを `inputDirs` と `outputDir` に移してください。`allowedDirs` が残っている間は、起動時に標準エラーへ警告を出します
- 0.35.1 までの `trust_anchors`・`trusted_ocsp_responders` 引数は削除しました。渡すと引数の誤りになります
- `checkRevocation: "online"` は、公開でないアドレス（ループバック・社内ネットワーク・リンクローカル・クラウドのメタデータなど）に接続しません。その接続先の失効確認の結果は `unknown` になり、`detail` に理由が出ます。社内 CA の OCSP・CRL を使うときは `privateHosts` に書いてください
- 対象外: 確かめてから読むまでの間にシンボリックリンクを差し替えること（同じマシンでプロセスを動かせる相手）

理由: ツールを呼ぶのは LLM で、LLM が読んだ文書の中の指示が引数を左右しえます。0.35.1 までは、引数で渡した証明書が信頼アンカーになり、攻撃者の署名を「信頼できる」と判定させることができました。また、PDF の証明書に書かれた URL へ検査なしに接続し、`file_path` には任意のパスを渡せました。

## 信頼評価と失効確認（v0.2）

信頼アンカー（環境変数 `PDF_VERIFY_TRUST_ANCHORS` か設定ファイルの `trustAnchors`。上の節）を設定すると、署名者のチェーンを評価します。結果は `trusted` / `untrusted` / `not_evaluated` と証明書パスで報告されます。検証時刻は、検証できた署名タイムスタンプ、この署名を覆う文書タイムスタンプ、現在時刻の順に選びます（v0.27.0）。CMS の `signingTime` 属性は署名者が書く値なので使いません。選んだ時刻は `validationTime` に出ます。

`checkRevocation` で失効確認を制御します: `embedded`（デフォルト — DSS、CMS の `SignedData.crls`、CMS 署名属性 `adbe-revocationInfoArchival` の OCSP/CRL。置き場所は `revocation.origin`）、`online`（さらに OCSP レスポンダ・CRL 配布点へ HTTP 照会）、`none`（`revocation.status: not_checked`）。署名を検証できない CRL / OCSP 応答、`nextUpdate` が検証時刻より前のもの、`thisUpdate` が検証時刻より `revocationFreshness` 秒（既定 86400）以上前のものは `unknown` になります（v0.28.0）。発行 CA とは別の CA が発行した OCSP 応答者を信頼するときは、その証明書を `PDF_VERIFY_TRUSTED_OCSP_RESPONDERS` か設定ファイルの `trustedOcspResponders` に書きます。中間 CA ごとの失効確認の結果は `trust.chainRevocation` に出ます。署名者証明書が失効している場合、タイムスタンプが失効日時より前を証明していれば `revoked_after_validation_time`（verdict は変わりません）、それ以外は `revoked` で verdict は `indeterminate` です。online モードでは、発行者証明書が未同梱の場合に AIA caIssuers から取得してチェーンを補完します（v0.4）。アンカー指定時は RFC 3161 タイムスタンプの TSA 証明書チェーンも評価します（`tsaTrust`）。

| 段 | 確かめること | 通信 |
| --- | --- | --- |
| 完全性 | `/ByteRange` のハッシュと CMS の `messageDigest` の一致 | なし |
| 署名値 | 署名者証明書の公開鍵による署名値の検証 | なし |
| 証明書チェーン | トラストアンカーまでたどれるか | `online` のときだけ AIA caIssuers から発行者証明書を取得 |
| 失効 | 署名者証明書の OCSP / CRL | `embedded` はなし。`online` は埋め込みで答えが出ないときに HTTP で照会 |
| タイムスタンプ | RFC 3161 トークンと TSA 署名の検証 | なし |

`verdict: valid` は完全性と署名値が通ったことを表します（失効が `revoked` なら `indeterminate`）。`online` の結果は問い合わせた時点の CA の状態で、日をおくと変わることがあります。各段の詳細とモードの選び方は[サイトの解説](https://shuji-bonji.github.io/pdf-agent-stack/ja/mcp/pdf-verify#署名の検証で確かめること)にあります。

> トラストアンカー未指定時は `trust: not_evaluated` のままです。その場合の `valid` は「暗号学的な完全性」であり、署名者の身元保証ではありません。

暗号化PDFは、権限制御型（user password 空）なら自動復号します。閲覧パスワード型は `password` を渡してください。対応: RC4（R2–R4）、AES-128、AES-256（R6）。復号により文字列メタデータ（フィールド名・/M・/Reason・/Location）と XMP を復元します。署名の `/Contents` は暗号化対象外なので、検証は復号の成否に依存しません。`validate_conformance` は暗号化文書を flavour ごとに分けて扱います。PDF/UA は復号した文書を判定します。PDF/A は暗号化そのものが違反（ISO 19005-1 6.1.3）なので、受け取ったファイルとしては判定せず `ENCRYPTED_PDF` を返します。鍵を導けたかどうかは `detail.keyDerived` で分かります。`evaluate_policy` は、鍵を導けない文書の `facts.hasDss`・`facts.padesLevels`・`facts.content` を `null` で返します。読めなかったことと、無いことを区別するためです。`password` を渡しても鍵を導けないときは、`verify_signatures` の `note` と、`evaluate_policy` の `facts.note`・規則 `POL-REVIEW-SIGNATURES-NOT-READ` の reason に、渡した `password` が文書に合わないことを書きます（`password` を渡すように求める文は書きません）。応答は成功のままで、`signatures` は `null` です。`verify_integrity` は、鍵を導けない文書の `notes` に「署名が無い」とは書かず、署名を探せなかったことを書きます。

対応 SubFilter: `ETSI.CAdES.detached`（PAdES）、`adbe.pkcs7.detached`、`ETSI.RFC3161`。RFC 3161 タイムスタンプは imprint 照合＋TSA 署名まで完全検証します。レガシー MD5/SHA-1 署名は node:crypto で検証し、弱アルゴリズムとして注記します。

## PDF/A 準拠検証（v0.3）

`validate_conformance` はハイブリッドエンジンです。veraPDF がインストール済み（`PDF_VERIFY_VERAPDF` 環境変数 or PATH）なら委譲して正式な判定を得ます。未導入なら内蔵の主要ルールサブセット（約15ルール: 暗号化・trailer /ID・LZW・フォント埋め込み・JavaScript/禁止アクション・OutputIntent・A-1 の透明性・XFA 等）をネイティブ実行し、各違反に ISO 19005 の条項参照を付けて報告します。

ネイティブ判定の限界は明示します: 違反検出=確定的な不適合、全ルール通過=「チェック範囲内で違反なし」であり適合証明ではありません。

PDF/A-4（`pdfa-4` / `pdfa-4e` / `pdfa-4f`）も指定できます。**PDF/A-4 は conformance レベルを持たない**ため `pdfa-4b` は存在せず、`e` / `f` はレベルではなく variant です。ネイティブ規則は ISO 19005-1/-2 から起こしたもので ISO 19005-4 で検証していないため、PDF/A-4 のレポートには「native の判定は veraPDF に劣後する」と明記されます。part 4 は veraPDF で検証してください。

### XMP 拡張スキーマと TDMRep（v0.31.0）

ISO 19005 は、XMP のプロパティを「スキーマが定義済み（XMP 仕様・pdfaid）」か「パケット内の `pdfaExtension:schemas` で記述されている」ときだけ受けます（19005-1 6.7.8、19005-2/-3/-4 6.6.2.3）。veraPDF は違反を「XMP property is either not predefined, or is not defined in any XMP extension schema」と報告し、名前空間は check の context にしか書きません。v0.31.0 から `validate_conformance` はその名前空間を違反の `detail` に運びます（例: `http://www.w3.org/ns/tdmrep/ (tdm:reservation, tdm:policy) — W3C TDM Reservation Protocol (TDMRep): …`）。あわせて、PDF/A と TDMRep はパケットが TDMRep のスキーマを記述していれば両立する（reservation は Integer、policy は URL）と書きます。`identify_conformance` はパケットが宣言する全名前空間を「定義済み / 記述あり / 既知」の印付きで一覧し、PDF/A を宣言していれば未記述のものを note に書きます。`evaluate_policy` は advisory に原因名を繰り返します。veraPDF 1.28.2 での実測: TDMRep 付き・拡張スキーマ無しの PDF/A-3B は 6.6.2.3.1 test1・test2 が両プロパティで落ち、記述を足した同じパケットでは XMP の違反が出ません。

## ISO 32000 条文制約の検査（v0.9）

`validate_clauses` が見るのは別の領域 — PDF/A や PDF/UA のプロファイルではなく、**PDF 仕様そのものの本体**です。veraPDF が COMPLIANT と判定したファイルが ISO 32000 に違反していることは実際にあります（CFF フォントプログラムを `/FontFile2` で埋め込む Table 124 違反が、ビューアの警告としてしか表に出ていなかった実例があります）。

条文 → 構造上の条件への写像と、その評価は [@shuji-bonji/pdf-constraints](https://www.npmjs.com/package/@shuji-bonji/pdf-constraints) が持ちます。制約が増えれば規則も変わるため、**どの版が判定したか**を毎回レポートに明記します。

各制約は 4 状態のどれかになります。

| 状態 | 意味 |
|---|---|
| `pass` | この制約では反証できなかった |
| `fail` | 反証できた（根拠として fact 名と実測値を返す） |
| `not_applicable` | この文書には適用されない条文 |
| `needs_external_fact` | ファイル外の事実が供給されず、**判定に到達しなかった** |

レポートが意図的に区別している点が 2 つあります。

- **`needs_external_fact` は pass ではありません。** 「サブセットか否か」は作った側だけが知っており PDF には書かれていません。`given: { isSubset: true }` で供給してください。渡さなければ既定値で埋めずに縮退します（沈黙合格を作らないため）。
- **一部の失敗は「違反」ではなく「痕跡」です。** 条文の主語が PDF processor（書き込み行為）である場合、ファイルから分かるのは誰かが破ったことまでです — §14.3.4 は既存の不整合をそのまま残すことを明示的に許しているので、直近の書き手が悪いとは限りません。

これらは T1 の条文なので、失敗は条文 ID を引用して断定できます（原文は pdf-spec-mcp の `get_requirements` で取得してください）。

## PDF/UA 検証（v0.6）

`flavour: "pdfua-1"`（または `"pdfua-2"`）を指定すると、ISO 14289 に対するアクセシビリティ準拠を検証します。veraPDF があれば `--flavour ua1` で委譲し、無ければ 13 のネイティブルールを実行します: `MarkInfo`/`Marked`・`StructTreeRoot`・`pdfuaid` 宣言・`/Lang`・`DisplayDocTitle`・文書タイトル・Figure の `/Alt`・画像のタグ付け・見出し階層・表の `TH`/`TR`・Link の `/Contents`・フォントの埋め込み（ISO 14289-1 の 7.21.4.1、ISO 14289-2 の 8.4.5.5.1）・暗号化。タグは `/RoleMap` を解決した上で判定します。

PDF/UA のネイティブ違反には `severity` が付きます。`error` のみが不適合を確定でき、`warning` は人間の確認が必要な項目です。アクセシビリティは機械だけでは判定しきれません（alt テキストが**あるか**は検査できても、**適切か**は判定できません）。

ネイティブ規則は pdf-lib で検査できる範囲に留めています。コンテンツストリーム解析が必要な規則 — 7.1-3（コンテンツの Artifact / タグ付け）・7.2-34（ページ内容の自然言語）・7.18.1-1（注釈の `Annot` タグ内包）・7.18.3-1（`/Tabs`）— は近似せず veraPDF に委ねます。アクセシビリティを重視する場合は veraPDF を導入してください。

> flavour 未指定時は、PDF/A を宣言せず PDF/UA のみを宣言する文書に限り PDF/UA を自動選択します。構造ツリーそのものの調査は pdf-reader-mcp の `inspect_tags` を、準拠の判定は本サーバを使ってください。

## 大きさの上限を上げると増えるもの（v0.37.0）

ツールは、200 MiB を超える PDF を `FILE_TOO_LARGE` で断ります。上限を変えるには、サーバーを起動する設定で `PDF_VERIFY_MAX_FILE_SIZE_MB`（単位は MiB）を設定します。`verify_integrity`・`validate_conformance`・`validate_clauses`・`evaluate_policy` はファイル全体をメモリーに読むので、使うメモリーはファイルの大きさとともに増えます。

**上限を超えるファイルは、`allowLargeFile: true` を付けた呼び出しに限り処理します（v0.44.0）。** 7 ツールとも引数 `allowLargeFile`（真偽値、既定 `false`）を受け取ります。`allowLargeFile: true` のとき、上限を超えるファイルを天井まで処理します。天井は、`PDF_VERIFY_MAX_FILE_SIZE_CEILING_MB` を設定しなければ 1 GiB です。承諾はその 1 回の呼び出しだけに当て、サーバーは覚えません。上限を超えるファイルをこの方法で処理したときは、JSON の応答の最上位に `largeFile: { sizeBytes, limitBytes, ceilingBytes, consent: "argument" }` を置き、markdown の応答の先頭にそのことを 1 行で書きます。天井を超えるファイルは、`allowLargeFile: true` でも断ります（`FILE_TOO_LARGE`、`detail.reason: "OVER_CEILING"`）。範囲ごとに読むツールでは、相互参照表を組み直すときだけこの扱いになります。MCP の elicitation で利用者に尋ねる方法は、まだ入れていません。

**`detect_pades_level` と `identify_conformance` も、`verify_signatures` と同じく範囲ごとに読みます（v0.43.0）。** 大きさで断るのは、相互参照表を組み直すときだけです。300 MiB の署名付きの検体で、最大の常駐メモリーは 453 → 227〜237 MiB、437 → 164〜208 MiB になりました。

**`verify_signatures` は、範囲ごとに読めるファイルを大きさで断りません（v0.42.0）。** 上限と比べるのは、相互参照表を組み直す（ISO 32000-2 Annex C）ためにファイル全体を読むときだけで、そのときは読む前に断ります。300 MiB の署名付きの検体を既定の上限のまま検証でき、最大の常駐メモリーは 127〜191 MiB でした。

**`verify_signatures` は、ファイルを範囲ごとに読みます（v0.41.0）。** 読み口でファイルを開いて要るオブジェクトだけを読み、署名の対象（`/ByteRange`）は複製せずに 65,536 バイト以下の塊でハッシュに渡します。190 MiB の署名付きの検体で測った最大の常駐メモリーは 151〜162 MiB で、0.40.0 の 1,027 MiB から下がりました（Linux x64・Node 22.23.5。サービスを直接呼んで測った）。相互参照表を組み直す文書（ISO 32000-2 Annex C）は、今も全体を読みます。読んでいる途中でファイルが書き換わったときは、`INVALID_ARGUMENT`・`detail.reason: "FILE_CHANGED"` を返します。

この変更の前に、0.36.2 の上限の定数だけを書き替えて測った、最大の常駐メモリーは次のとおりです（Linux x64・Node 22.23.5。呼び出し 1 回ごとにサーバーを起動し直した。起動直後は約 98 MiB）。

| ツール | 99 MiB のファイル | 199 MiB のファイル |
|---|---|---|
| `verify_signatures`・`verify_integrity`・`identify_conformance`・`detect_pades_level` | 366〜401 MiB | 562〜699 MiB |
| `evaluate_policy`・`validate_conformance`（`engine: "native"`、`pdfua-1`） | 368〜497 MiB | 569〜899 MiB |

検体は、無圧縮の画像 XObject を 1 個または 2,000 個持つ 1 ページの PDF です。測っていないのは、署名のある文書、タグ付き PDF、veraPDF を使う検証（別のプロセス）、ページの多い文書です。

## エラー（v0.33.0。旧い名前は v0.34.0 で外した）

失敗した呼び出しは `isError: true` で、本文は PDF family の形の JSON です。分岐には文ではなく `code` を使ってください。

```json
{
  "error": "File not found: /path/to/no-such-file.pdf",
  "code": "DOC_NOT_FOUND",
  "retryable": false,
  "hint": "Check that the file exists and the path is correct"
}
```

| `code` | 返す状況 | `retryable` |
|---|---|---|
| `INVALID_ARGUMENT` | パスが無い・相対パス・通常のファイルでない・知らない `flavour`、または `verify_signatures` が読んでいる途中でファイルが書き換わった（`FILE_CHANGED`。`detail.path` と `detail.cause` を返す。v0.41.0）。理由は `detail.reason` | `true` |
| `DOC_NOT_FOUND` | パスにファイルが無い | `false` |
| `INVALID_PDF` | ファイルが ISO 32000 の構造の条文に反している（条文は `error` にあります。テキストのファイルや 0 バイトのファイルは §7.5.2 に反します）。**サーバーの故障ではなく、文書についての所見です** | `false` |
| `ENCRYPTED_PDF` | 暗号化のため判定を進めない。`password` を渡してください。鍵を導けない文書の PDF/A の判定は、エンジンにかかわらずこのコードになります（0.35.0）。鍵を導ける文書なら `engine: "native"` で内蔵の規則を当てられます | `true` |
| `WRONG_PASSWORD` | 渡したパスワードが違う | `true` |
| `FILE_TOO_LARGE` | ファイルが大きさの上限を超えた。上限は、`PDF_VERIFY_MAX_FILE_SIZE_MB` を設定しなければ 200 MiB です。`error` に大きさと上限をバイト数で、`detail` に `sizeBytes`・`limitBytes`・`envVar` を、`next_actions` に `allow_large_file`（`allowLargeFile: true` で呼び直す）と `raise_size_limit`（このファイルが通る値）をこの順に返し、`detail.ceilingBytes` に天井を返します（v0.44.0）。天井を超えたときは、`detail.reason` が `OVER_CEILING` で、`detail` に `ceilingBytes`・`ceilingEnvVar` を足し、`next_actions` は `raise_size_ceiling` だけです。上限はこのサーバーの設定で、PDF の形式の制限ではありません（v0.37.0。0.36.x までは上限が 100 MiB の固定で、`retryable` は `false` でした） | `true` |
| `INVALID_BYTE_RANGE` | 署名の `/ByteRange` が壊れている | `false` |
| `VERAPDF_NOT_FOUND` / `VERAPDF_NOT_AVAILABLE` | `engine: "verapdf"` を指定したが veraPDF を使えない | `true` |
| `VERAPDF_NO_RESULT` | veraPDF は動いたが判定の結果を返さなかった | `false` |
| `INTERNAL_ERROR` | このサーバーの故障だけ | `false` |

**0.34.0 で旧い名前を外しました。** 0.32.x までの本文は `{ error: true, code, message, suggestion }` で、コードは `FILE_NOT_FOUND`・`PARSE_FAILED`・`MISSING_PATH`・`RELATIVE_PATH`・`NOT_A_FILE`・`INVALID_FLAVOUR` でした。移行の版の 0.33.x は `detail.legacyCode`・`message`・`suggestion` も返していましたが、0.34.0 で外しました。`message` の代わりに `error`、`suggestion` の代わりに `hint`、旧いコードの代わりに `code`（`INVALID_ARGUMENT` の細かい理由は `detail.reason`）を読んでください。対応は `FILE_NOT_FOUND` → `DOC_NOT_FOUND`、`PARSE_FAILED` → `INVALID_PDF`、`MISSING_PATH`・`RELATIVE_PATH`・`NOT_A_FILE`・`INVALID_FLAVOUR` → `INVALID_ARGUMENT` です。

MCP SDK がハンドラより前に拒む入力（スキーマに無いキーなど）は、SDK の文言のまま返ります。

## 引数の名前（0.38.0 から camelCase）

0.38.0 から、snake_case だった 4 つの引数を、pdf-writer-mcp・pdf-reader-mcp 0.39.0 と同じ camelCase にしました: `file_path` → `filePath`、`response_format` → `responseFormat`、`check_revocation` → `checkRevocation`、`revocation_freshness` → `revocationFreshness`。1 語の引数（`password`・`policy`・`flavour` など）は変わりません。`tools/list` には新しい名前だけが出ます。**JSON の応答の最初の項目 `file_path` は、0.38.0 では変えていません。**

**0.40.0 から旧名を断ります。** 0.38.0・0.39.0 は旧名も受け付けていました。

- 旧名を 1 つでも渡すと、新しい名前を同じ値で一緒に渡していても、ファイルを開かずに `INVALID_ARGUMENT`（`retryable: true`）で断ります。`detail.reason` は `"RENAMED_ARGUMENT"`、`detail.argument` は新しい名前、`detail.legacyArgument` は旧名（2 つ以上あれば最初の 1 つ）です。`error` の文には、旧名と新しい名前の組をすべて書きます。
- `next_actions[0].example` には、渡した引数のキーを新しい名前に置き換えたものが入ります。そのまま呼び直せます。
- stderr に、ツール名と旧名を 1 行で書きます。
- エラーの `detail.argument` と `next_actions[].example` のキーには、常に新しい名前を書きます。応答の項目 `file_path` は変わりません。

## インストール

Plugin として（[shuji-bonji/claude-plugins](https://github.com/shuji-bonji/claude-plugins) marketplace 経由、推奨）:

```bash
/plugin marketplace add shuji-bonji/claude-plugins
/plugin install pdf-verify-mcp@shuji-bonji
```

または MCP 設定に直接追加:

```json
{
  "mcpServers": {
    "pdf-verify": {
      "command": "npx",
      "args": ["-y", "@shuji-bonji/pdf-verify-mcp@latest"],
      "env": { "PDF_INPUT_DIRS": "/absolute/folder", "PDF_OUTPUT_DIR": "/absolute/output-folder" }
    }
  }
}
```

`PDF_INPUT_DIRS` と `PDF_OUTPUT_DIR` の少なくとも一方（または設定ファイルの `inputDirs`・`outputDir`）を設定してください。0.36.0 から、設定が無いとすべての呼び出しを断ります。[読めるフォルダーと起動時の設定](#読めるフォルダーと起動時の設定0360-から必須)を参照してください。

> **`@latest` を付ける（またはバージョンを固定する）ことを推奨します。** バージョン指定なしの `npx -y <pkg>` は**最初にキャッシュした版を使い続けます**（`-y` はインストール確認を省くだけで、更新確認はしません）。キャッシュを消すには `rm -rf ~/.npm/_npx`。

## 使用例

- 「/path/to/契約書.pdf の署名を検証して。署名後に改変されていない？」
- 「この証明署名付き PDF は認証後に変更された？」
- 「この署名は LTV 対応（B-LT / B-LTA）になっている？」
- 「この文書は PDF/A-2b を宣言している？」

## 開発

```bash
npm install
npm test               # vitest（フィクスチャはメモリ上で生成）
npm run build
npm run check          # biome lint + format
npm run test:fixtures  # 署名済み/改ざん済みサンプル PDF を tests/fixtures/generated/ に出力
```

テストフィクスチャ（自己署名証明書＋署名済み PDF）は pkijs + WebCrypto でプログラム生成します。リポジトリにバイナリ資産は持ちません。

## ライセンス

MIT © shuji-bonji

依存: pkijs / asn1js（BSD-3-Clause）、pdf-lib（MIT）、normativepdf（MIT）、@shuji-bonji/pdf-constraints（MIT）、@modelcontextprotocol/sdk（MIT）、zod（MIT）。

相互参照セクションの読み取りは [normativepdf](https://github.com/shuji-bonji/normativepdf) が担当します。すべての挙動を ISO 32000 の条項に紐づけたライブラリで、読めないセクションはエラーとして扱う厳格な設計です。壊れたファイルに対する回復方針（古い `startxref` への後退・巡回する `/Prev` の打ち切り・線形化ファイルの 2 セクションを 1 セーブに畳み戻す）は、条文の読み取りではなく法医学的な判断なので本サーバに残しています。
