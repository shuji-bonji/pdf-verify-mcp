## ADDED Requirements

### Requirement: SPEC-VERIFY-VERIFY-INTEGRITY-003 DSS から辿れるオブジェクトを検証の情報として分類する

リビジョン差分は、カタログの `/DSS` から辿れるオブジェクト（`/Certs`・`/OCSPs`・`/CRLs` の配列の要素、`/VRI` の値の辞書、その辞書の `/Cert`・`/OCSP`・`/CRL`・`/TS` の要素）を、オブジェクト自身の `/Type` や鍵ではなく DSS からの参照で、`changeClass: "signature"`・`role: "DSS / validation-related data"` に分類する（SHALL）。DSS から参照されないオブジェクトの分類は変えない（SHALL）。根拠は ISO 32000-2 §12.8.4.3（DSS）・§12.8.4.4（VRI）と、DSS の増分更新を許す §12.8.2.2。

#### Scenario: 署名の後に DSS を足した文書

- **WHEN** 署名済みの文書に、`/Certs` の証明書のストリームと `/Type /VRI` の辞書を持つ DSS を増分で足し、`verify_integrity` を呼ぶ
- **THEN** 足したオブジェクトの `changeClass` はすべて `signature` で、`unknown` と `content` が無い

#### Scenario: P=2 の証明署名の文書に DSS を足す

- **WHEN** P=2 の証明署名の文書に、同じ形の DSS を増分で足す
- **THEN** `violationAssessment` は `permitted`

#### Scenario: DSS から参照されないストリーム

- **WHEN** DSS から参照されない、鍵が `/Length` だけのストリームを増分で足す
- **THEN** そのオブジェクトの `changeClass` は `unknown` のまま
