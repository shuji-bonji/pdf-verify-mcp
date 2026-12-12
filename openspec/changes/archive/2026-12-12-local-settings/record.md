# record: local-settings

PDF family の OpenSpec + spec-ids 導入（pdf-agent-stack `docs/specs/31`）のもとでの記録です。書式は計画 §8 です。時刻は JST です。

| 項目 | 記録 |
| --- | --- |
| きっかけ | pdf-reader-mcp `read_url` と pdf-writer-mcp `attach_file` の外部報告（2026-12-11）への対応で、別の変更として残した 3 件（trust_anchors の廃止・失効確認の接続先検査・file_path の制限） |
| 版 | OpenSpec 1.14.1 / pdf-verify-mcp 0.35.1 → 0.36.0（提案）/ Claude（claude.ai、モデル claude-opus-5-5）/ 2026-12-12 |
| PR の切り方 | 3 件を 1 本のブランチ `fix/local-settings` にまとめた。提案は人の決定（2026-12-12 11:42、読める場所の設定は必須）の後に書き、実装まで進めた。同日、人の決定（第 2 版、s1000d-stack にそろえる）で、場所の規則を `allowedDirs` から入力の置き場所・出力先の 2 つに作り直した（PR #45 は未承認だったので同じブランチに commit を重ねた）。`approved`・`pr` の記入と archive は人が行う |
| 人が判断した箇所 | (1) 読める場所の設定を必須にする（案 A）。(1b) 場所を目的別に分け（`PDF_INPUT_DIRS`・`PDF_OUTPUT_DIR`、3 サーバー共通）、相対パスはその 2 つを基準に解決し、0.34.0 の `allowedDirs` は読み替えない（第 2 版）。(2) 設定ファイルのキーを 3 サーバーで共有する。(3) 版を 0.36.0 にする。(4) `trusted_ocsp_responders` も同時に外す（提案に書いた。未確認） |
| 仕様と実装のずれ | 0 件 |
| テスト | `tests/unit/local-settings.test.ts` 23 件と `error-contract.test.ts` の追加 3 件。絶対パスの場所の判定を外すと 6 件、IP アドレスの判定を外すと 2 件が落ちることを確かめた。既存のテストは、テストの準備で入力の置き場所を設定し、127.0.0.1 のテスト用サーバーを使う 2 ファイルで `PDF_VERIFY_PRIVATE_HOSTS` を設定した。`registry.test.ts` は引数の一覧から 2 つを外した |
| ゲート | check:engines（engines.node を >=20.18.1 に上げた）・check・typecheck・test（Node 22 で 318 件通過・25 件スキップ）・build・check:public-types・openspec validate --all・spec-ids check が終了コード 0。Node 20 では未実行 |
