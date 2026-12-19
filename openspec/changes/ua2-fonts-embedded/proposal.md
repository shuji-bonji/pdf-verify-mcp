---
approved: 2026-12-19
pr: 69
implementation: required
targets: [validate-conformance]
---

# Proposal

## Why

native エンジンの PDF/UA の規則 `ua-fonts-embedded`（SPEC-VERIFY-VALIDATE-CONFORMANCE-017、仕様 PR #60、実装 PR #66）は、PDF/UA-1 だけに当てています。#60 の時点では ISO 14289-2 の対応する条項を確かめられなかったためです。

その後の確認（2026-12-19、pdf-spec-mcp で ISO 14289-2 を引いた別の作業）で、ISO 14289-2 §8.4.5.5.1 に同じ要求（描画に使うフォントのフォントプログラムを埋め込む。標準 14 書体も例外にしない）があることが分かりました。#60 にこの追記を足しましたが、マージの後の push だったので main に入っていません。

PDF/UA-2 の文書（pdf-writer-mcp の `tagged: true`・`pdfVersion: "2.0"`、`ensure_pdfa` の PDF/A-4 と組み合わせる経路）でも、埋め込まれていないフォントは pdf-lib で届く範囲で見つけられます。今は `flavour: "pdfua-2"`・`engine: "native"` で判定すると、この規則は走らず違反 0 件になります。

## What Changes

- validate-conformance（ADDED 019）: `ua-fonts-embedded` を PDF/UA-2 にも当てる。PDF/UA-2 の違反の `clause` は ISO 14289-2 §8.4.5.5.1 とする。判定の中身（描画モード 3 だけのフォントを除く・Type0 は子孫フォント・Type3 は対象外・観測できなかったフォントは違反にしない）は 017 と同じ。

## 人が判断すること

1. **条項の根拠**。ISO 14289-2 §8.4.5.5.1 は、この環境では原文を引けていません（仕様の PDF が無い）。実装 PR の前に、手元の pdf-spec-mcp で `get_section` を引いて確かめる案です。
2. **`ruleId`**。PDF/UA-1 と同じ `ua-fonts-embedded` を使い、`clause` だけを版ごとに変える案です（ほかの native 規則も PDF/UA-1・-2 で `ruleId` を分けていません）。
3. **順番**。実装 PR #66（017）のマージの後に、この変更の実装 PR を作ります。
4. **版**。PDF/UA-2 の native 判定で違反が出るようになるので minor の案です。#66 と同じ版に入れてもかまいません。

## Impact

- PDF/UA-2 の native 判定で、埋め込まれていないフォントを持つ文書の `compliant` が `null` から `false` に変わる。veraPDF のある環境では変わらない
- 説明文と README の「PDF/UA-1 only」の記述を直す
