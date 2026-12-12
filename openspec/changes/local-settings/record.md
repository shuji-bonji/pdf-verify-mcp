# record: local-settings

PDF family の OpenSpec + spec-ids 導入（pdf-agent-stack `docs/specs/31`）のもとでの記録です。書式は計画 §8 です。時刻は JST です。

| 項目 | 記録 |
| --- | --- |
| きっかけ | pdf-reader-mcp `read_url` と pdf-writer-mcp `attach_file` の外部報告（2026-12-11）への対応で、別の変更として残した 3 件（trust_anchors の廃止・失効確認の接続先検査・file_path の制限） |
| 版 | OpenSpec 1.14.1 / pdf-verify-mcp 0.35.1 → 0.36.0（提案）/ Claude（claude.ai、モデル claude-opus-5-5）/ 2026-12-12 |
| PR の切り方 | 3 件を 1 本のブランチ `fix/local-settings` にまとめた。提案は人の決定（2026-12-12 11:42、許可フォルダーは必須）の後に書き、実装まで進めた。`approved`・`pr` の記入と archive は人が行う |
| 人が判断した箇所 | (1) 許可フォルダーを必須にする（案 A）。(2) 設定ファイルのキーを 3 サーバーで共有する。(3) 版を 0.36.0 にする。(4) `trusted_ocsp_responders` も同時に外す（提案に書いた。未確認） |
| 仕様と実装のずれ | 0 件 |
| テスト | `tests/unit/local-settings.test.ts` 18 件。許可フォルダーの判定を外すと 4 件、IP アドレスの判定を外すと 2 件が落ちることを確かめた。既存のテストは、テストの準備で許可フォルダーを設定し、127.0.0.1 のテスト用サーバーを使う 2 ファイルで `PDF_VERIFY_PRIVATE_HOSTS` を設定した。`registry.test.ts` は引数の一覧から 2 つを外した |
| ゲート | check:engines（engines.node を >=20.18.1 に上げた）・check・typecheck・test（Node 22 で 310 件通過・25 件スキップ）・build・check:public-types・openspec validate --all・spec-ids check が終了コード 0。Node 20 では未実行 |
