# 記録: lift-size-limit-range-read

- 版: 提案の時点で pdf-verify-mcp 0.41.0。minor の案（0.42.0）
- きっかけ: pdf-agent-stack#74。2026-12-20 11:1x JST に本人がカードで「範囲ごとに読む経路から上限を外してから 2 段に進む」を選んだ。仕様 PR #75 は本人がマージした（2026-12-20 11:23 JST）
- 作り: 大きさは開く前に比べず、読み口（`FileByteSource`）が上限より長い範囲を 1 度に求められたときに `FILE_TOO_LARGE` で止める。壊れていない文書の経路は 65,536 バイト以下の塊でしか読まない（005）ので、長い読みが来るのは recover の `wholeOf`（相互参照表の組み直し、Annex C）か `parsed.bytes` の参照だけ。recover が例外を受け止めることがあるので、`FILE_CHANGED` と同じく `failure` に残して `assertUnchanged` で投げ直す
- 受入テスト: `tests/unit/file-size-limit.test.ts`。008 の 3 件と、006 の例を `verify_integrity` に替えた 3 件、「7 ツールが同じ上限で断る」（`verify_signatures` には `startxref` が 999999999 を指す PDF）。main の実装では 008 の「上限を超える壊れていない署名付きの PDF を検証する」が落ちる。読み口の上限の比較を外すと「相互参照表を組み直す文書は上限で断る」と「7 ツールが同じ上限で断る」の 2 件が落ちる
- メモリー（Linux x64・Node 22.23.5、MCP の InMemoryTransport 経由で 1 回ずつ。起動直後は約 95 MiB）: 314,590,176 バイト（300 MiB）の署名付きの検体を上限 200 MiB のまま `verify_signatures` に渡すと `valid`、最大の常駐メモリーは 127〜191 MiB・1.3〜1.5 秒。同じ検体の `startxref` を壊したものは `FILE_TOO_LARGE`（107 MiB・23 ms。全体を読む前に止まる）。`verify_integrity` は今までどおり `FILE_TOO_LARGE`
- 仕様と実装のずれ: 無し
- 確かめていないこと: 実物の PAdES 検体での確認、Mac での実行
