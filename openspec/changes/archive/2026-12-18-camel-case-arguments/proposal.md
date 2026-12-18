---
approved: 2026-12-19
pr: 52
implementation: required
targets: [argument-names, common-output, locations, verify-signatures]
---

# Proposal

## Why

ツールの引数の名前の書き方が、サーバーで違います（shuji-bonji/pdf-agent-stack#75）。verify は 10 の引数のうち 4 つが snake_case（`file_path`・`response_format`・`check_revocation`・`revocation_freshness`）で、writer は 2 語以上の引数がすべて camelCase です。family の方針は「項目・引数は camelCase」です（2026-12-13）。

## What Changes

verify の引数を camelCase にし、0.38.0 のあいだは旧名も受け付けます。旧名を受け付ける期間の目的は、名前を固定で書いている場所（`next_actions[].example`・Skill の本文・サイト・計器・pdf-agent-pipeline・学習用のデータ）を新しい名前に移し、漏れを見つけることです（#75 の 2026-12-14 の決定）。そのため、旧名で呼ばれたことを応答と stderr の両方に出します。作りは pdf-reader-mcp の同じ名前の変更（`camel-case-arguments`）とそろえます。

| 0.37.0 まで | 0.38.0 から |
| --- | --- |
| `file_path` | `filePath` |
| `response_format` | `responseFormat` |
| `check_revocation` | `checkRevocation` |
| `revocation_freshness` | `revocationFreshness` |

- argument-names（新設）: 001 名前と `tools/list`、002 旧名だけのときは受け付けて印を出す、003 両方渡されたとき、004 エラーの文は新しい名前。
- common-output・locations・verify-signatures（MODIFIED）: 本文と Scenario の中の引数の名前を新しい名前にする。

```mermaid
flowchart LR
  A["0.37.0<br/>snake_case だけ"] --> B["0.38.0（この変更）<br/>camelCase を公開<br/>旧名も受け付け、印を出す"]
  B --> C["0.39.0（次の変更）<br/>旧名を断り、新しい名前を文で案内する"]
```

## 決まっていること（2026-12-14・2026-12-18 の決定）

| # | 決めること | 決定 |
| --- | --- | --- |
| 1 | 変えるか | 変える |
| 2 | 旧名の扱い | 1 つの版のあいだ受け付ける。次の minor で断る |
| 3 | 単語が 1 つの引数 | そのまま |
| 4 | #74 との順 | この変更を先にする |
| 5 | 旧名で呼ばれたときの印 | 応答と stderr の両方。`content` の最後に text の項目を 1 つ足す（本文の JSON を変えないため） |
| 6 | 両方渡されたとき | 値が同じなら受け付け、違えば `INVALID_ARGUMENT` |
| 7 | 版 | verify 0.38.0 で受け付け、0.39.0 で断る |

## 人が判断すること

1. **成功の応答の項目 `file_path`（SPEC-VERIFY-COMMON-OUTPUT-001）は、この変更では変えません。** #75 は引数だけを対象にしており、応答の項目名は範囲の外です。引数が `filePath` で応答が `file_path` という食い違いが 0.38.0 で残ります。4 つの MCP に共通する命名規則（引数名と応答の項目名）を別に提案しているので、応答の項目名はそちらで決めてから直す案です。この変更で一緒に変える場合は、応答の項目も 1 つの版のあいだ両方の名前で返す、などの移り方を決める必要があります。
2. **要求と Scenario の見出しは変えていません。** 見出しはテストの名前と結び付いているので、本文だけを新しい名前にしました（common-output 001 の要求名と Scenario 名は、応答の項目 `file_path` のことなので、そもそも変えません）。

## Impact

- 公開の引数の名前が変わる（0.38.0 は旧名も通る）。Skill（pdf-trust・pdf-publish）・pdf-specialist・サイト・pdf-agent-pipeline は、0.38.0 のあいだに新しい名前へ移す
- locations の Purpose の文に引数の名前があれば、archive のときに手で直す
