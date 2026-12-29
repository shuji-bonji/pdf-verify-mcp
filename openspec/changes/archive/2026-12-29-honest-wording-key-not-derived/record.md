# Record

- 見つけた経緯: 公開版の試用（2026-12-27〜29 JST）。#97 と #98 の 2
- 本人の承認: a14afa3（2026-12-29 JST）。「人が判断すること」の 3 点はおすすめの案のまま
- 実装: `ParsedPdf.passwordSupplied`（空でない `password` を渡したか）を足し、`signaturesNotReadNote` と規則 `POL-REVIEW-SIGNATURES-NOT-READ` の reason を、鍵を導けず `password` を渡していたときに分ける（`src/services/pdf-parser.ts`・`policy-engine.ts`・`src/tools/evaluate-policy.ts`）。`verify_integrity` の `notes` は、鍵を導けないときに「署名を探せなかった」と書く（`src/services/verification-service.ts`）。`parseVeraPdfReport` は `ruleSummaries` を規格の名前・条項（数として比べる）・テストの番号の順に並べ替えてから `violations` を作る（`src/services/verapdf.ts`）
- 分からないまま残したこと: 鍵を導けない理由が「`password` が誤っている」のか「この実装が扱えない暗号化」なのかは区別していない。文は「渡した `password` が合わない」と書く
- `violations` の順が呼び出しごとに違うという報告（#98 の 2）は再現していない。並べ替えは、再現の有無にかかわらず同じ規則の組に同じ順を返すためのもの。上限（200 件）で切る前に並べるので、切られる項目も呼び出しの間で同じになる
- 確認: 受入テスト 8 件（tests/unit/encrypted-unread-responses.test.ts）のうち 5 件は修正前の `src` で落ち、修正後に 8 件とも通った。落ちない 3 件は「今までどおり」の Scenario。暗号化の検体は qpdf で作る（qpdf が無い環境では 6 件が skip になる）。`npm test` は 578 件が通過（クラウド、qpdf 11.9.0 あり、veraPDF なし）。veraPDF の実物での確認はしていない（並べ替えは報告の JSON を読む関数で確かめた）
- 仕様 ID の振り直し: 提案と承認の時点では `verify_integrity` の要求を SPEC-VERIFY-VERIFY-INTEGRITY-012 としていた。実装の間に main へ 012〜019（verify#105・#106）が入ったので、main を取り込むときに 020 に振り直した。要求と Scenario の文は変えていない
