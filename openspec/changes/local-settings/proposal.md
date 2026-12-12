---
approved: 2026-12-12
pr: 45
implementation: required
targets: [locations, verify-signatures, common-errors]
---

# Proposal

場所と信頼に関わる値を、ツールの引数ではなく、サーバーを起動した人が決める設定に移します。次の 3 点を 0.36.0 で変えます。

1. `verify_signatures` と `evaluate_policy` の引数 `trust_anchors`・`trusted_ocsp_responders` を外し、環境変数と設定ファイルから読む
2. `check_revocation: "online"` の接続先（OCSP・CRL・caIssuers）を検査し、公開でないアドレスには接続しない。応答の大きさに上限を設ける
3. 7 ツールの `file_path` を、起動時に目的ごとに決めた場所（入力の置き場所 `PDF_INPUT_DIRS`・出力先 `PDF_OUTPUT_DIR`）の中に限る。相対パスはそれらを基準に解決する（設定は必須）

方針は 2026-12-12 に人が決めました（pdf-reader-mcp の `read_url` と pdf-writer-mcp の `attach_file` の報告への対応のとき、別の変更として残したもの）。3 は、最初は pdf-writer-mcp 0.34.0 と同じ `allowedDirs`（目的を持たない柵）で実装しましたが、同じ日に人が s1000d-stack（core 0.32.0）の設計にそろえると決め、目的ごとの場所に作り直しました（判断の資料は pdf-agent-stack の外、プロジェクトの `locations-comparison.md`。4 章の 1〜4 をすべて案のとおり）。

## Why

ツールを呼ぶのは LLM です。LLM が読んだ文書の中の指示に従うと、引数は文書を書いた人が決めた値になります。

| 引数・入力 | 0.35.1 の動作 | 起きること |
| --- | --- | --- |
| `trust_anchors` | 渡されたパスの証明書を信頼アンカーにする | 攻撃者が自分の CA 証明書を手元に置かせ（または既にある証明書を指し）、そのパスを渡させると、攻撃者の署名が `trust: trusted` になり、`evaluate_policy` が `trust_and_use` を返しうる |
| `trusted_ocsp_responders` | 渡されたパスの証明書を、信頼する OCSP レスポンダーにする | 攻撃者のレスポンダーが署名した「good」の応答が受け入れられる |
| `trust_anchors` などのパス | 存在しなければ note にエラーを書く | 手元のファイルの有無が分かる |
| 証明書の AIA・CRLDistributionPoints の URL（`check_revocation: "online"`） | Node の `fetch` で検査なしに接続し、転送も追う。応答を全部読む | 細工した PDF で、ループバック・社内ネットワーク・クラウドのメタデータ（169.254.169.254）へ GET・POST を送らせられる。大きな応答でメモリを使い切らせられる |
| `file_path` | 任意の絶対パスを開く | 利用者が意図しない PDF（ほかの案件の契約書など）を読んで結果を返す。存在しないパスは `DOC_NOT_FOUND` なので、ファイルの有無も分かる |

## What Changes

- **BREAKING** `verify_signatures`・`evaluate_policy` の inputSchema から `trust_anchors`・`trusted_ocsp_responders` を外す。`.strict()` のため、渡すと引数の誤りになる
- 信頼アンカーは環境変数 `PDF_VERIFY_TRUST_ANCHORS` か設定ファイルの `trustAnchors` から読む。0.35.1 まで `PDF_VERIFY_TRUST_ANCHORS` はフォルダー 1 つだったが、OS のパスの区切り文字でフォルダーとファイルを並べられるようにする（フォルダー 1 つの書き方はそのまま使える）
- 信頼する OCSP レスポンダーは、新しい環境変数 `PDF_VERIFY_TRUSTED_OCSP_RESPONDERS` か設定ファイルの `trustedOcspResponders` から読む
- オンラインの失効確認は undici で接続し、名前解決したアドレスを接続のたびに判定する（pdf-reader-mcp 0.34.0 の `destination-check.ts` を写す）。例外は `PDF_VERIFY_PRIVATE_HOSTS` か設定ファイルの `privateHosts`（reader と共有）。転送は 5 回まで自分で追い、転送先も検査する。接続しなかったときは、その接続先の結果を `unknown` にし、`detail` に理由を書く
- 応答の本文は `PDF_VERIFY_MAX_REVOCATION_BYTES`（既定 32 MiB）まで読む
- **BREAKING** `file_path` は、入力の置き場所（`PDF_INPUT_DIRS`・`inputDirs`、読むだけ）か出力先（`PDF_OUTPUT_DIR`・`outputDir`、pdf-writer-mcp が書く）の中だけ読む。どちらも reader・writer と共有する。相対パスはそれらを基準に解決し、2 か所で見つかれば候補を示して断る。設定が無ければ、すべての呼び出しを断る。起動時の標準エラーと `instructions` の先頭で知らせる
- pdf-writer-mcp 0.34.0 の `allowedDirs`（`PDF_WRITER_ALLOWED_DIRS`）は読み替えず、書かれていれば起動時に警告する
- 3 サーバー共通の `src/services/locations.ts` を置く（3 つのリポジトリで同じ内容）
- 依存に `undici`（7.30.5、reader と同じ）を足す

設定ファイルは `$XDG_CONFIG_HOME/pdf-agent-stack/config.json`（無ければ `~/.config/...`、`PDF_AGENT_STACK_CONFIG` で場所を変えられる）。環境変数が設定ファイルより優先します。

### 変わる振る舞い

| 呼び出し | 0.35.1 | 0.36.0 |
| --- | --- | --- |
| `verify_signatures` に `trust_anchors` を渡す | 信頼アンカーに加える | 引数の誤り（isError） |
| 場所の外の `file_path` | 読む | `INVALID_ARGUMENT`（`detail.reason: OUTSIDE_LOCATIONS`） |
| 場所の設定が無い | 読む | `INVALID_ARGUMENT`（`detail.reason: LOCATIONS_NOT_SET`） |
| 相対パスの `file_path` | `INVALID_ARGUMENT`（`RELATIVE_PATH`） | 場所を基準に解決する。見つからなければ `DOC_NOT_FOUND`（`NOT_FOUND_IN_LOCATIONS`） |
| CRL 配布点が `http://127.0.0.1/...` の証明書で `online` | 接続する | 接続せず `unknown`、`detail` に `not a public address` |

## 移行

```json
{
  "inputDirs": ["/Users/you/Documents/pdf"],
  "outputDir": "/Users/you/Documents/pdf-out",
  "trustAnchors": ["/Users/you/.config/pdf-agent-stack/anchors"],
  "trustedOcspResponders": ["/Users/you/.config/pdf-agent-stack/ocsp/responder.pem"],
  "privateHosts": ["ocsp.intra.example"]
}
```

pdf-writer-mcp 0.34.0 で `allowedDirs` を書いた利用者は、そのフォルダーを `inputDirs`（読む）と `outputDir`（writer が書く）に移す必要があります。`allowedDirs` は読み替えません。

## 対象外

- 確かめてから読むまでの間に、シンボリックリンクの先を差し替えること（同じマシンで別のプロセスを動かせる相手）
- veraPDF の場所（`PDF_VERIFY_VERAPDF`）。起動した人が決める値で、引数ではない
