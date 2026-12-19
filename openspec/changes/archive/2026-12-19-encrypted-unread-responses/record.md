# 記録: encrypted-unread-responses

- 版: 提案の時点で pdf-verify-mcp 0.38.0。版は人が決める（提案の案は minor。応答の値が `false`・`[]`・`0` から `null` に変わるため）
- きっかけ: pdf-verify-mcp#41（PDF/A の `ENCRYPTED_PDF` と説明文）・#43（`evaluate_policy` の facts）。どちらも pdf-agent-stack#64 と同じ種類の件
- 人が判断した箇所（2026-12-19）: 提案をそのまま承認（PR#61）。`hint` は `engine: "native"` を勧め続け、部分集合であることと `no-encryption` で必ず落ちることを書く。`hasDss`・`padesLevels` は鍵を導けないときに `null`（署名の 3 項目と同じ条件）。`objectsRead: 0` のときは `facts.content` 全体を `null`
- 受入テスト（`tests/unit/encrypted-unread-responses.test.ts`、9 件）を先に書き、実装の前に 6 件が落ちることを確かめた。`src` だけを戻しても同じ 6 件が落ちる。残り 3 件（native の結果が `compliant: false`、`password` を渡せば値で返る 2 件）は、実装で壊さないための歯止め
- 実装: 鍵を導けたときの `ENCRYPTED_PDF` に `next_actions`（`engine: "native"` で呼び直す）も足した。仕様は求めていないが、`hint` が勧める呼び方を機械が読める形でも出すため。markdown の報告は `DSS: unknown` と書く（`yesNo(null)`）
- pdf-trust-skill の確認（tasks 4.2）: Trust Report は `facts.content` の `null` を「数えていない」と書く指示がすでにあり、PAdES レベルは `detect_pades_level` から読み、`facts.hasDss` は読んでいない。Issue は立てていない
- 仕様と実装のずれ: 無し
