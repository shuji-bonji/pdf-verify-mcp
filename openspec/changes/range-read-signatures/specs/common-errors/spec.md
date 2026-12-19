## ADDED Requirements

### Requirement: SPEC-VERIFY-COMMON-ERRORS-007 読んでいる途中でファイルが書き換わったら FILE_CHANGED で返す

ファイルを範囲ごとに読むとき、開いたときのファイルの大きさと更新時刻を記録し、保存していない塊を読む前にもう一度確かめる（SHALL）。大きさか更新時刻が変わっていたとき、または読もうとした範囲がファイルの終わりを越えて短く読めたときは、`code` を `INVALID_ARGUMENT`、`retryable` を `true` にし、`error` に入力のパスを書き、`detail` に `reason: "FILE_CHANGED"`・`path`・`cause`（何が変わったか）を書く（SHALL）。`INTERNAL_ERROR` にしない（SHALL）。前半と後半が別のファイルから読まれた結果で判定しないためである。

#### Scenario: 開いた後で中身が書き換わったら FILE_CHANGED

- **WHEN** ファイルを読み口で開き、1 つ目の塊を読んだ後で、長さを変えずに中身と更新時刻を書き換え、別の塊を読む
- **THEN** `code` は `INVALID_ARGUMENT`、`retryable` は `true`、`detail.reason` は `FILE_CHANGED`、`detail.path` と `error` に入力のパスがある

#### Scenario: 開いた後で短くなったら FILE_CHANGED

- **WHEN** ファイルを読み口で開いた後でファイルを短くし、終わりの近くの塊を読む
- **THEN** `code` は `INVALID_ARGUMENT`、`detail.reason` は `FILE_CHANGED`

#### Scenario: 書き換わらなければ答えは変わらない

- **WHEN** 書き換えないファイルを、読み口で開いた場合とファイル全体を渡した場合で `verify_signatures` に渡す
- **THEN** どちらも同じ応答になる
