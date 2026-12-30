# pdf-verify-mcp

[![CI](https://github.com/shuji-bonji/pdf-verify-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/shuji-bonji/pdf-verify-mcp/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/@shuji-bonji/pdf-verify-mcp.svg)](https://www.npmjs.com/package/@shuji-bonji/pdf-verify-mcp)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

[日本語](./README.ja.md)

MCP server for PDF **authenticity and conformance verification** — cryptographic digital signature verification, tamper detection, PAdES baseline level detection, and PDF/A (ISO 19005) / PDF/UA (ISO 14289) validation.

Part of the PDF family alongside [pdf-reader-mcp](https://github.com/shuji-bonji/pdf-reader-mcp) (structure analysis) and [pdf-spec-mcp](https://github.com/shuji-bonji/pdf-spec-mcp) (specification reference). Where `pdf-reader-mcp` tells you *what is in* a PDF, `pdf-verify-mcp` tells you *whether it is genuine*.

## Tools

| Tool | Purpose |
|------|---------|
| `verify_signatures` | Cryptographic verification, trust chain evaluation against trust anchors, revocation checking (embedded OCSP/CRL or online), RFC 3161 timestamp verification |
| `verify_integrity` | Tamper detection: incremental updates, changes after signing, **DocMDP certification violations assessed per P value** (below), and an object-level diff of the revision chain (which objects each update added, rewrote or freed). Incremental updates are legal, so the diff says what to review — no verdict rests on it. Where those objects sit on the page is [pdf-reader-mcp](https://github.com/shuji-bonji/pdf-reader-mcp) `locate_objects` |
| `detect_pades_level` | PAdES baseline level (B-B / B-T / B-LT / B-LTA) with content-validated LTV data |
| `identify_conformance` | Declared PDF/A / PDF/UA conformance from XMP metadata |
| `validate_conformance` | PDF/A (ISO 19005) and PDF/UA (ISO 14289) validation: veraPDF when installed, built-in rule subset otherwise |
| `validate_clauses` | Constraints mapped from ISO 32000-1/-2 clauses — the specification body itself, which the PDF/A and PDF/UA profiles do not cover |
| `evaluate_policy` | Deterministic 4-value trust verdict (trust_and_use / use_with_caution / human_review_required / reject) from a fixed rule table over the verification facts, with domain profiles (contract, financial, legal, medical, government). The judge is code; the narrative is the LLM |

## Verdicts

| Verdict | Meaning |
|---------|---------|
| `valid` | ByteRange digest matches and the CMS signature is cryptographically valid |
| `invalid` | Digest mismatch or signature verification failure — possible tampering |
| `indeterminate` | Unsupported format or verification could not complete |

## DocMDP certification permissions (v0.14)

A certification signature's `P` value states **which kinds of change are allowed**
(ISO 32000-2 **Table 257**). `verify_integrity` classifies the changes made after signing at the
object level and compares them against what that `P` permits.

| P | Permitted changes | Is adding an annotation a violation? |
|---|---|---|
| 1 | none (DSS / document-timestamp incremental updates are the §12.8.2.2 exception) | **yes** |
| 2 | filling in forms, instantiating page templates, signing | **yes** — annotations start at 3 |
| 3 | as for 2, plus annotation creation, deletion and modification | no |

Objects that a permitted change **necessarily drags along** — the page whose `/Annots` grew, the
catalog, `/Info`, the XMP stream — are classified as `housekeeping` and are not counted as
violations. Counting them would make *every* certified document violate, since a lawful P=3
annotation addition moves all four.

A rewritten page, page-tree node or catalog is `housekeeping` only when the rewrite changed nothing
but the entries such a change carries along. It is compared, entry by entry, with the same object
in the previous revision (#100):

| Object | Changed entries that stay `housekeeping` | Anything else |
|---|---|---|
| page | `/Annots`, `/Tabs` | `content` — e.g. `/Contents`, `/Resources`, `/MediaBox`, `/CropBox`, `/Rotate` |
| page-tree node | none | `/Kids`, `/Count` only → `unknown`; other entries (inherited `/Resources`, `/Rotate`, …) → `content` |
| catalog | `/AcroForm`, `/DSS`, `/Extensions`, `/Metadata`, `/Version`, and a `/Perms` that was not there before | `content` — e.g. `/Pages`, `/OpenAction`, `/OCProperties`, a removed `/Perms` |

`role` then names what changed, e.g. `page object (changed: /Contents, /Resources)`. A page or
page-tree node that the update added is `unknown`: Table 257 permits instantiating page templates
from P=2, and that cannot be told apart from inserting a page. When the previous revision of the
object cannot be read the class is `unknown`, never `housekeeping` — this includes an encrypted
document whose earlier page sits inside an object stream, since the diff does not decrypt.
Values are compared by content, not by spelling (`612` and `612.0`, key order). Not covered: an
indirect `/Resources` dictionary or `/Annots` array rewritten on its own (still `unknown`).

A trailer is not an object, so an update that only points the trailer's `/Root` at another
catalog writes nothing the object list can show. Each revision therefore also reports
`trailerChanges`: the trailer entries `/Root`, `/Info` and `/Encrypt` whose value differs from the
previous revision's trailer, as `{ key, before, after, role, changeClass }` (`before` / `after`
are `"7 0 R"`, `"direct object"`, or `null` when the entry is absent). The DocMDP assessment reads
them like object changes (#103):

| Trailer entry | `changeClass` |
|---|---|
| `/Root` | the previous catalog and the new one are compared with the catalog rule above: `housekeeping`, or `content` with the differing entries in `role`; `unknown` when either cannot be read or the update's trailer has no `/Root` |
| `/Info` | `housekeeping` |
| `/Encrypt` | `content` |

`changes` and `changeCount` do not include trailer entries. `/ID` is not reported: its second
element changes on every update.

Everything the catalog's `/DSS` reaches — the DSS dictionary, the certificates, OCSP responses
and CRLs in its arrays, the `/VRI` dictionary, each VRI dictionary and its `/Cert`, `/OCSP`, `/CRL`
and `/TS` — is classified as `signature` with the role `DSS / validation-related data`, whatever
its own `/Type` says. A certificate stream carries only `/Length`, and a VRI dictionary says
`/Type /VRI`, so classified on their own they read as `unknown` and `content`, and a DSS added to
a P=2 or P=3 document was reported as a violation (#42). Table 257 does not count an update that
only adds a DSS and document timestamps as a change.

What the `/AP` of a non-Widget annotation reaches — its appearance stream and that stream's
resources — is classified as `annotation` when the same update added or rewrote the annotation;
the role starts with `annotation appearance`. An appearance stream says
`/Type /XObject /Subtype /Form`, so classified on its own it read as `content`, and an annotation
with an appearance added to a P=3 document was reported as a violation (#96). Three things keep
this from letting a real change through:

- an object that page content can also draw — reached from the `/Contents` or `/Resources` of a
  page-tree node, in that revision or after the newest one — keeps its own class (`content`);
- when the page side cannot be read to the end, the object is `unknown`, so the assessment is
  `indeterminate`;
- an appearance stream rewritten without its annotation being rewritten, an object no annotation
  references, and structure elements or optional-content groups stay `content`.

On a **tagged** document, a writer that adds an annotation also writes into the structure tree,
because PDF/UA wants the annotation tagged. Those objects are classified as `annotation` — role
`annotation structure` — when they do nothing but tag an annotation the same update added
(pdf-writer-mcp#106):

| Object | Counts when |
|---|---|
| a new structure element, and its `OBJR` | every kid in `/K` is an object reference (`OBJR`) whose `/Obj` is a non-Widget annotation this update added |
| a rewritten structure element | nothing changed but `/K`, which only gained such new elements; the kids it had are all there, in the same order |
| the rewritten structure tree root | nothing changed but `/K` (as above), `/ParentTree` and a larger `/ParentTreeNextKey` |
| a parent-tree node | the tree only gained keys whose value is such a new element; no key it had changed |

Everything else in the structure tree keeps its class, so it is still `violated` at P=3: an
existing element whose `/S`, `/Alt` or `/Pg` changed, a new element that is not about an added
annotation (it has marked content, no kids, or points at an annotation that was already there),
kids removed or reordered, a changed `/RoleMap`. When the parent tree of this or the previous
revision cannot be read, its nodes are `unknown` and the assessment is `indeterminate`.

**This is a reading, not a rule of the standard.** Table 257 of ISO 32000-2 lets P=3 create,
delete and modify annotations and does not mention the structure tree. When the assessment is
`permitted` on this ground, `assessmentReason` says so. Measured on 2026-12-30 with a P=3
certified, tagged file to which pdf-writer-mcp 0.45.1 added a text annotation:

| Validator | That file | An existing element's `/S` rewritten | A new element unrelated to any annotation |
|---|---|---|---|
| iText 9.2.0 (`DocumentRevisionsValidator`) | VALID | INVALID | INVALID |
| EU DSS 6.5.2 | passes, with two warnings caused by the page's new `/Tabs` entry (none when `/Tabs` was there before signing) | warnings | no warning |
| pyHanko 0.38.2 | rejected | rejected | rejected |

iText draws the same line as this server. DSS accepts any addition under the structure tree root.
pyHanko rejects every non-form annotation on a P=3 file, tagged or not, and warns that its diff
policy was not designed for P=3. Acrobat was not measured. Not covered: the structure elements
removed along with a deleted annotation stay `content`.

What the `/AP` of a Widget reaches is classified as `form-fill` — role `form field appearance` —
only for a Widget the same update **signed or filled in**, and only for objects that update
**added** (#99). Classified on its own the appearance stream read as `content`, so a visible
signature added to a P=2 document was reported as a violation.

| Widget the update wrote | Counts when |
|---|---|
| signature field (`/FT /Sig`), new or previously empty | the field had no `/V` before, and `/V` now points at a signature dictionary this update added |
| button, text or choice field (`/FT` `Btn`, `Tx`, `Ch`) | the Widget already existed |

A Widget that already existed must have changed nothing but `/AP`, `/AS`, `/V` and `/M` — its
`/Rect` and its annotation flags (`/F`) stay. Everything else keeps its own class, so it is not
`permitted` at P=2 or P=3: the appearance of a signature field that already had a value, of a
newly added field that is not a signature field, of a new signature field whose `/V` points at a
signature that was already there; an appearance stream written without its Widget, or rewritten
under the same object number; an object the `/AP` of another Widget the update wrote also
reaches; and an object page content can draw (as for annotations above). Whether the signature
dictionary is cryptographically valid is `verify_signatures`' answer, not this one.

Not covered: a writer that leaves an unreferenced appearance stream behind (pyHanko, when
`append_signature_field` and the signing run on the same writer) still reads `violated`, and a
newly added visible signature field is accepted whatever its `/Rect` — Table 257 permits signing
and does not distinguish visible from invisible signatures.

### `violationAssessment` is three-valued

| Value | Meaning |
|---|---|
| `permitted` | every change after signing is of a kind `P` allows |
| `violated` | at least one change is outside it |
| `indeterminate` | **it could not be determined** (the xref chain could not be walked, or a changed object's kind could not be read) |

> ⚠️ **`indeterminate` is not a pass.** This server disproves, and "could not be disproved" is a
> different statement from "is fine" — the same discipline as `validate_clauses` returning
> `needs_external_fact` rather than defaulting a check into a pass.
>
> `violatedByLaterChanges` (boolean) is kept for compatibility and **collapses `indeterminate` to
> `false`**. Read `violationAssessment` wherever "could not tell" must not be mistaken for
> "fine". `evaluate_policy` raises `indeterminate` to `human_review_required` as well.

A bare stream with no `/Type` is treated as *not determined* rather than as `content`: the same
bytes could be a form field's appearance stream (which P=2 permits) or a page's content stream
(which no P permits).

## Response size (v0.29.0)

A JSON response is never cut by length. Lists are capped instead, and every cut is reported next to the list as `{ returned, total }`: `signatures` / `levels` at 32 (`verify_signatures` does not verify the fields beyond the cap; `evaluate_policy` verifies all and caps only `facts.signatures`), `revisions` at 32, `violations` / `results` at 200 (counts such as `compliant`, `failedRules`, `violations`, `notDecided` cover all entries). A markdown response is cut at 50,000 characters with a visible marker.

## A file cut short is not reported as unsigned (0.44.0, pdf-agent-stack#79)

When the cross-reference table had to be rebuilt (`scope.reconstructed: true`), every tool lists in `scope.missingObjects` the objects that the file refers to but no longer holds (at most 32, with `scope.missingObjectsTruncated` past that). A file cut before its signature field typically shows `missingObjects: [4]`. If such a file yields no signature dictionary, the signature answers are `null`, not empty: `signatures`, `levels`, `signatureCount`, `documentTimestampCount` and `signaturesWithLaterChanges` are `null` with a note saying this is not a document without signatures, and `evaluate_policy` fires `POL-REVIEW-SIGNATURES-NOT-READ` (`human_review_required`) instead of `POL-CAUTION-UNSIGNED`. A file whose catalog cannot be reached is still refused with `INVALID_PDF`.

Every tool also returns `scope.afterEof: { bytes, objects }` — what follows the `%%EOF` after the last `startxref`: the length from the first non-white-space byte to the end of the file, and the number of `N G obj` found there (`null` when there is no such `%%EOF` to measure from). ISO 32000-2 §7.5.5 requires the last line of a file to contain only `%%EOF`. A file cut off in the middle of an incremental update reads cleanly as the revision before that update, so nothing else in `scope` shows it; `afterEof.objects` of 1 or more does. Then, if no signature was found, the same answers as above are `null` with a note; if signatures were found they are listed and `note` says a later signature or change may be missing. Either way `evaluate_policy` fires `POL-REVIEW-SIGNATURES-NOT-READ` (`human_review_required`) — a policy of this server, not a requirement of ISO 32000-2 — and `verify_integrity` returns `revisionChain: { status: "partial", missing: ["newest"] }`. Bytes with no object definition among them (`objects: 0`) are reported and change nothing else. A file cut exactly at the end of an earlier revision has nothing after `%%EOF` and cannot be told from a complete one.

## Content inventory in `evaluate_policy` (v0.30.0)

`evaluate_policy` also counts what the document carries that acts, or that is unfinished, and
reports it under `facts.content` — the counts of ISO 32000-2 §12.8.7 Table 264 (legal content
attestations): `JavaScriptActions`, `LaunchActions`, `URIActions`, `GoToRemoteActions`,
`HideAnnotationActions`, `MovieActions`, `SoundActions`, plus `SubmitFormActions`, the URI hosts,
whether `/OpenAction` or a document `/AA` is present, the annotation count, and the number of
`/Subtype /Redact` annotations still in the file. Nested (direct) action dictionaries are walked,
so an inline `/A` on a link counts. Two rules read it:

- `POL-CAUTION-REDACT-PENDING` — a redaction annotation is still present (ISO 32000-2
  §12.5.6.23). An applied redaction leaves no annotation behind, so the content it marks has
  not been removed from the file. `use_with_caution`.
- `POL-CAUTION-ACTIVE-CONTENT` — ECMAScript, Launch, remote go-to, or SubmitForm/ImportData
  actions are present; the reason says whether `/OpenAction` / `/AA` makes some of it run on
  open. `use_with_caution`. URI actions never change the verdict; their hosts go to an advisory.

The inventory is an observation, not a verdict: `null` (could not be taken) is reported as
"not counted", never as 0, and unreadable objects make the counts lower bounds. Keys of
Table 264 that are not counted: AlternateImages, ExternalStreams, TrueTypeFonts,
ExternalRefXobjects, ExternalOPIdicts, NonEmbeddedFonts, DevDepGS_*.

## Readable folders and startup settings (required since 0.36.0)

This server reads **only PDFs inside the folders you set**. Since 0.36.0 this setting is **required**. The folders are set by purpose, and the same settings are shared by pdf-reader-mcp, pdf-verify-mcp and pdf-writer-mcp:

- **Input folders** (`PDF_INPUT_DIRS` / `inputDirs`): where the PDFs you want to check are. The servers only read them.
- **Output folder** (`PDF_OUTPUT_DIR` / `outputDir`): where pdf-writer-mcp writes its results. This server can read it too, so a PDF that pdf-writer-mcp just made can be verified by name.

`filePath` may be absolute or relative:

- **Absolute:** the real path (symbolic links resolved) must be inside one of the folders above. Otherwise the call is refused with `INVALID_ARGUMENT` (`detail.reason: "OUTSIDE_LOCATIONS"`) before the file is opened (its existence is not checked either).
- **Relative** (for example `contracts/2026/signed.pdf`): it is looked up in each input folder and in the output folder. One match is read, and the response's `file_path` shows the absolute path that was read. Several matches are refused with `detail.reason: "AMBIGUOUS_PATH"` and the candidates in `detail.candidates`. No match returns `DOC_NOT_FOUND` (`detail.reason: "NOT_FOUND_IN_LOCATIONS"`). A relative path with `..` is refused.

Values that decide locations and trust are set by whoever starts the server, not by tool arguments: in environment variables, or in the config file `~/.config/pdf-agent-stack/config.json` (`$XDG_CONFIG_HOME/pdf-agent-stack/config.json`; `PDF_AGENT_STACK_CONFIG` points elsewhere). The environment variable wins when both are set. Because the config file is shared, `inputDirs`, `outputDir` and `privateHosts` written once apply to all three servers. **Use the config file when the server is installed as a plugin** (plugin hosts do not pass environment variables to the server).

| Setting | Environment variable | Config file key | Format |
| --- | --- | --- | --- |
| Input folders (read only) | `PDF_INPUT_DIRS` | `inputDirs` | Absolute folder paths; the env var separates them with `:` (`;` on Windows) |
| Output folder | `PDF_OUTPUT_DIR` | `outputDir` | One absolute folder path |
| Trust anchors | `PDF_VERIFY_TRUST_ANCHORS` | `trustAnchors` | Certificate files or folders of certificates (`*.pem` `*.crt` `*.cer` `*.der`); the env var separates them with `:` (`;` on Windows) |
| Trusted OCSP responders | `PDF_VERIFY_TRUSTED_OCSP_RESPONDERS` | `trustedOcspResponders` | Same as above |
| Private hosts that revocation checks may contact | `PDF_VERIFY_PRIVATE_HOSTS` | `privateHosts` | Host names or IP addresses; the env var is comma-separated |
| Maximum revocation response size | `PDF_VERIFY_MAX_REVOCATION_BYTES` | — | Bytes (default 33554432 = 32 MiB) |
| Maximum size of a PDF the tools open | `PDF_VERIFY_MAX_FILE_SIZE_MB` | — | MiB (default 200). See "What raising the size limit costs" below (v0.37.0) |
| Ceiling for a file opened with `allowLargeFile` | `PDF_VERIFY_MAX_FILE_SIZE_CEILING_MB` | — | MiB (default 1024). A value below the size limit means the size limit (v0.44.0) |

```json
{
  "inputDirs": ["/Users/me/Documents/pdf-in"],
  "outputDir": "/Users/me/Documents/pdf-out",
  "trustAnchors": ["/Users/me/.config/pdf-agent-stack/anchors"],
  "privateHosts": ["ocsp.intra.example"]
}
```

- **When neither folder is set:** the server starts, prints a prominent notice on stderr, puts `IMPORTANT — NOT CONFIGURED` at the top of `instructions`, and refuses every call (`detail.reason: "LOCATIONS_NOT_SET"`).
- **`allowedDirs` of pdf-writer-mcp 0.34.0 is no longer read.** Move its folders to `inputDirs` and `outputDir`. While it is still set, the server prints a warning on stderr.
- The `trust_anchors` and `trusted_ocsp_responders` arguments of 0.35.1 and earlier are removed. Passing them is an argument error.
- `checkRevocation: "online"` does not connect to non-public addresses (loopback, private networks, link-local, cloud metadata and so on). The result for that endpoint becomes `unknown` and `detail` says why. List internal OCSP / CRL hosts in `privateHosts`.
- Out of scope: swapping a symbolic link between the check and the read (an attacker who can run processes on the same machine).

Why: tools are called by an LLM, and instructions inside a document it reads can steer the arguments. Up to 0.35.1, a certificate passed as an argument became a trust anchor, so an attacker's signature could be reported as trusted; URLs written in the PDF's certificates were contacted without any check; and `file_path` accepted any path.

## Trust & revocation (v0.2)

Configure trust anchors (`PDF_VERIFY_TRUST_ANCHORS` or `trustAnchors` in the config file; see the section above) to evaluate the signer's chain: results are `trusted` / `untrusted` / `not_evaluated` with the certificate path. The validation time is a verified signature timestamp, else the earliest document timestamp covering the signature, else the current time (v0.27.0); the CMS `signingTime` attribute is written by the signer and is not used. The chosen time is reported as `validationTime`.

`checkRevocation` controls revocation checking: `embedded` (default — OCSP/CRL data in the DSS, CMS `SignedData.crls`, or the CMS signed attribute `adbe-revocationInfoArchival`; reported as `revocation.origin`), `online` (additionally query OCSP responders and CRL distribution points over HTTP), or `none` (`revocation.status: not_checked`). CRLs and OCSP responses whose signatures cannot be verified, whose `nextUpdate` is before the validation time, or whose `thisUpdate` is more than `revocationFreshness` seconds (default 86400) before it give `unknown` (v0.28.0). To trust an OCSP responder issued by another CA, list its certificate in `PDF_VERIFY_TRUSTED_OCSP_RESPONDERS` or `trustedOcspResponders` in the config file. Each intermediate CA's result is reported in `trust.chainRevocation`. A revoked signer certificate gives `revoked_after_validation_time` (verdict unchanged) when a timestamp proves the signature predates the revocation; otherwise `revoked` with verdict `indeterminate`. In online mode, missing issuer certificates are fetched via AIA caIssuers to complete the chain (v0.4). When anchors are provided, TSA certificate chains of RFC 3161 timestamps are evaluated too (`tsaTrust`).

| Step | What is checked | Network |
| --- | --- | --- |
| Integrity | `/ByteRange` hash matches the CMS `messageDigest` | none |
| Signature value | Signature value verifies with the signer certificate's public key | none |
| Certificate chain | Chains up to a trust anchor | `online` only: issuer certificates fetched via AIA caIssuers |
| Revocation | OCSP / CRL for the signer certificate | none under `embedded`; under `online`, HTTP queries when embedded data gives no answer |
| Timestamp | RFC 3161 token and TSA signature | none |

`verdict: valid` means integrity and signature value passed (`revoked` turns it into `indeterminate`). `online` results reflect the CA's state at query time and can change later. See the [site guide](https://shuji-bonji.github.io/pdf-agent-stack/mcp/pdf-verify#what-signature-verification-checks) for each step and how to choose a mode.

> Without trust anchors, `trust` stays `not_evaluated` and a `valid` verdict asserts cryptographic integrity, not signer identity.

Encrypted PDFs are decrypted automatically when permission-encrypted (empty user password); pass `password` for reader-password PDFs. Supported: RC4 (R2–R4), AES-128, AES-256 (R6). Decryption recovers string metadata (field name, /M, /Reason, /Location) and XMP — a signature's `/Contents` is exempt from encryption, so verification never depends on it. `validate_conformance` treats encrypted files differently per flavour: PDF/UA judges the decrypted document, while PDF/A counts encryption itself as a violation (ISO 19005-1, 6.1.3) and never judges the file as received — it returns `ENCRYPTED_PDF`, with `detail.keyDerived` telling whether the key could be derived. In `evaluate_policy`, a document whose key cannot be derived gets `null` for `facts.hasDss`, `facts.padesLevels` and `facts.content`: not read is not the same as absent. When a `password` was passed and the key still cannot be derived, `verify_signatures` (`note`) and `evaluate_policy` (`facts.note` and the reason of `POL-REVIEW-SIGNATURES-NOT-READ`) say that the password does not match, instead of asking for one; the response is still a success with `signatures: null`. `verify_integrity` does not write "Document contains no signatures" for a document whose key cannot be derived: its `notes` say that the signatures could not be looked for.

Supported SubFilters: `ETSI.CAdES.detached` (PAdES), `adbe.pkcs7.detached`, `ETSI.RFC3161` (document timestamps). RFC 3161 signature timestamps are fully verified (imprint + TSA signature). Legacy MD5/SHA-1 signatures are verified via node:crypto and flagged as weak.

## PDF/A validation (v0.3)

`validate_conformance` uses a hybrid engine. With veraPDF installed (`PDF_VERIFY_VERAPDF` env var or on PATH) validation is delegated for authoritative results. Otherwise a built-in subset of ~15 high-value ISO 19005 rules runs natively (encryption, trailer /ID, LZW, font embedding, JavaScript/prohibited actions, OutputIntent, transparency for A-1, XFA, and more), each reported with its clause reference.

Native results are honest about their limits: violations mean definitively non-compliant; all-passed means "no violations in the checked subset" — never certification.

PDF/A-4 (`pdfa-4`, `pdfa-4e`, `pdfa-4f`) is accepted. Note that **PDF/A-4 has no conformance level** — there is no `pdfa-4b`; `e` and `f` are variants. The native rules were written from ISO 19005-1/-2 and have not been checked against ISO 19005-4, so a PDF/A-4 report says outright that the native verdict ranks below veraPDF. Validate part 4 with veraPDF.

### XMP extension schemas and TDMRep (v0.31.0)

ISO 19005 accepts an XMP property only when its schema is predefined (XMP Specification, pdfaid) or described in the packet by `pdfaExtension:schemas` (19005-1 6.7.8, 19005-2/-3/-4 6.6.2.3). veraPDF reports a breach as "XMP property is either not predefined, or is not defined in any XMP extension schema" and names the namespace only in the check context. From v0.31.0 `validate_conformance` carries that name into the violation `detail` — e.g. `http://www.w3.org/ns/tdmrep/ (tdm:reservation, tdm:policy) — W3C TDM Reservation Protocol (TDMRep): …` — and says how the two coexist: PDF/A and TDMRep are compatible when the packet describes the TDMRep schema (reservation as Integer, policy as URL). `identify_conformance` lists every namespace the packet declares, marked predefined / described / known, and notes the undescribed ones when PDF/A is declared. `evaluate_policy` repeats the named cause in an advisory. Measured with veraPDF 1.28.2: a PDF/A-3B packet with TDMRep and no extension schema fails 6.6.2.3.1 test1 and test2 on both properties; the same packet with the description raises no XMP failure.

## ISO 32000 clause constraints (v0.9)

`validate_clauses` covers different ground: the **body of the PDF specification**, not the PDF/A or PDF/UA profiles. A file can be judged COMPLIANT by veraPDF and still violate ISO 32000 — embedding a CFF font program under `/FontFile2` (Table 124) is a real example that surfaced only as a viewer warning.

The mapping from clauses to structural conditions, and its evaluation, live in [@shuji-bonji/pdf-constraints](https://www.npmjs.com/package/@shuji-bonji/pdf-constraints). Every report names the version that decided it, because the rules move as constraints are added.

Each constraint resolves to one of four states:

| State | Meaning |
|---|---|
| `pass` | Nothing in this constraint could be disproved |
| `fail` | Disproved, with the fact and its measured value as evidence |
| `not_applicable` | The clause does not apply to this document |
| `needs_external_fact` | A fact outside the file was not supplied, so the constraint was **not decided** |

Two things the report distinguishes deliberately:

- **`needs_external_fact` is not a pass.** Whether a font is a *subset* is known only to whoever made it — the PDF does not say. Supply it with `given: { isSubset: true }`; without it the constraint degrades rather than defaulting into silent approval.
- **Some failures are traces, not violations.** Where a clause addresses the PDF *processor* (the act of writing), a file can only show that someone broke it — §14.3.4 explicitly allows leaving an existing inconsistency alone, so the last writer is not necessarily at fault.

Because these are T1 clauses, a failure can be stated plainly and its clause ID quoted — retrieve the wording with pdf-spec-mcp's `get_requirements`.

## PDF/UA validation (v0.6)

Pass `flavour: "pdfua-1"` (or `"pdfua-2"`) to validate accessibility conformance against ISO 14289. veraPDF is delegated to with `--flavour ua1` when installed; otherwise 13 native rules run: `MarkInfo`/`Marked`, `StructTreeRoot`, `pdfuaid` declaration, `/Lang`, `DisplayDocTitle`, document title, Figure `/Alt`, image tagging, heading hierarchy, table `TH`/`TR`, Link `/Contents`, font embedding (ISO 14289-1 7.21.4.1, ISO 14289-2 8.4.5.5.1), and encryption barriers. Tags are resolved through `/RoleMap`.

PDF/UA native violations carry a `severity`: only `error` rules can prove non-conformance, while `warning` rules flag what needs human review. Accessibility is not fully machine-decidable — whether alt text is *present* is checkable, whether it is *meaningful* is not.

The native subset stops where pdf-lib does. Rules needing content-stream analysis — 7.1-3 (content marked as artifact or tagged), 7.2-34 (language of page content), 7.18.1-1 (annotations nested in `Annot` tags), 7.18.3-1 (`/Tabs`) — are left to veraPDF rather than approximated. Install veraPDF when accessibility matters.

> Without an explicit flavour, PDF/UA is selected only when the document declares PDF/UA and not PDF/A. Use pdf-reader-mcp's `inspect_tags` to examine the structure tree itself; conformance judgment lives here.

## What raising the size limit costs (v0.37.0)

The tools refuse a PDF larger than 200 MiB with `FILE_TOO_LARGE`. Set `PDF_VERIFY_MAX_FILE_SIZE_MB` (in MiB) where the server is started to change the limit. `verify_integrity`, `validate_conformance`, `validate_clauses` and `evaluate_policy` read the whole file into memory, so memory use grows with the file.

**A file over the limit can be processed for one call with `allowLargeFile: true` (v0.44.0).** All 7 tools take `allowLargeFile` (boolean, default `false`). With `allowLargeFile: true`, a file over the limit is processed up to the ceiling, 1 GiB unless `PDF_VERIFY_MAX_FILE_SIZE_CEILING_MB` is set. The consent covers that call only; the server does not remember it. When a file over the limit was processed this way, the JSON response has `largeFile: { sizeBytes, limitBytes, ceilingBytes, consent: "argument" }` at the top level, and the markdown response starts with one line saying so. A file over the ceiling is refused even with `allowLargeFile: true` (`FILE_TOO_LARGE` with `detail.reason: "OVER_CEILING"`). The tools that read in parts apply this only when the cross-reference table has to be rebuilt. Asking the user through MCP elicitation is not implemented yet.

**`detect_pades_level` and `identify_conformance` read the file in parts, like `verify_signatures` (v0.43.0).** They refuse a file by its size only when the cross-reference table has to be rebuilt. On a 300 MiB signed specimen the peak resident memory went from 453 to 227–237 MiB and from 437 to 164–208 MiB.

**`verify_signatures` does not refuse a file by its size when it can read the file in parts (v0.42.0).** The limit applies only when the cross-reference table has to be rebuilt (ISO 32000-2 Annex C), which reads the whole file; such a file over the limit is refused before it is read. A 300 MiB signed specimen was verified with the default limit at a peak resident memory of 127–191 MiB.

**`verify_signatures` reads the file in parts (v0.41.0).** It opens the file through a byte source, reads only the objects it needs, and hashes the signed `/ByteRange` in pieces of at most 65,536 bytes without copying it. On a 190 MiB signed specimen (Linux x64, Node 22.23.5, the service called directly) the peak resident memory was 151–162 MiB, against 1,027 MiB on 0.40.0. A file whose cross-reference table has to be rebuilt (ISO 32000-2 Annex C) is still read whole. If the file changes while it is being read, the call returns `INVALID_ARGUMENT` with `detail.reason: "FILE_CHANGED"`.

Peak resident memory measured on 0.36.2, before that change, with only the limit constant changed (Linux x64, Node 22.23.5, one call per server process; about 98 MiB right after start):

| Tool | 99 MiB file | 199 MiB file |
|---|---|---|
| `verify_signatures`, `verify_integrity`, `identify_conformance`, `detect_pades_level` | 366–401 MiB | 562–699 MiB |
| `evaluate_policy`, `validate_conformance` (`engine: "native"`, `pdfua-1`) | 368–497 MiB | 569–899 MiB |

The specimens were one-page PDFs holding one or 2,000 uncompressed image XObjects. Not measured: signed documents, Tagged PDF, validation through veraPDF (a separate process), documents with many pages.

## Errors (v0.33.0, legacy names removed in v0.34.0)

A failed call returns `isError: true` with a JSON body in the PDF family shape. Branch on `code`, not on the sentence.

```json
{
  "error": "File not found: /path/to/no-such-file.pdf",
  "code": "DOC_NOT_FOUND",
  "retryable": false,
  "hint": "Check that the file exists and the path is correct"
}
```

| `code` | When | `retryable` |
|---|---|---|
| `INVALID_ARGUMENT` | Missing or relative path, a path that is not a regular file, an unknown `flavour`, or a file that changed while `verify_signatures` was reading it (`FILE_CHANGED`, with `detail.path` and `detail.cause`; v0.41.0). The reason is in `detail.reason` | `true` |
| `DOC_NOT_FOUND` | No file at the path | `false` |
| `INVALID_PDF` | The file breaks an ISO 32000 structural clause named in `error` (a text file or an empty file breaks §7.5.2). **A finding about the file, not a server failure** | `false` |
| `ENCRYPTED_PDF` | Encryption stops the check. Supply `password`. A PDF/A check of a document whose key cannot be derived returns this whatever the engine (0.35.0); for a document whose key can be derived, `engine: "native"` runs the subset | `true` |
| `WRONG_PASSWORD` | The supplied password is wrong | `true` |
| `FILE_TOO_LARGE` | The file is over the size limit: 200 MiB unless `PDF_VERIFY_MAX_FILE_SIZE_MB` is set. `error` gives the size and the limit in bytes, `detail` has `sizeBytes`, `limitBytes` and `envVar`, and `next_actions` has `allow_large_file` (call again with `allowLargeFile: true`) followed by `raise_size_limit` with a value that lets this file through; `detail.ceilingBytes` gives the ceiling (v0.44.0). Over the ceiling, `detail.reason` is `OVER_CEILING`, `detail` adds `ceilingBytes` and `ceilingEnvVar`, and `next_actions` has only `raise_size_ceiling`. The limit is this server's setting, not a limit of the PDF format (v0.37.0; through 0.36.x the limit was a fixed 100 MiB and `retryable` was `false`) | `true` |
| `INVALID_BYTE_RANGE` | A signature's `/ByteRange` is malformed | `false` |
| `VERAPDF_NOT_FOUND` / `VERAPDF_NOT_AVAILABLE` | `engine: "verapdf"` was asked for and veraPDF cannot be used | `true` |
| `VERAPDF_NO_RESULT` | veraPDF ran and returned no validation result | `false` |
| `INTERNAL_ERROR` | A failure of this server only | `false` |

**The legacy names are gone from 0.34.0.** Up to 0.32.x the body was `{ error: true, code, message, suggestion }` with the codes `FILE_NOT_FOUND`, `PARSE_FAILED`, `MISSING_PATH`, `RELATIVE_PATH`, `NOT_A_FILE` and `INVALID_FLAVOUR`. 0.33.x, the transition release, also returned `detail.legacyCode`, `message` and `suggestion`; 0.34.0 removed them. Read `error` instead of `message`, `hint` instead of `suggestion`, and `code` (with `detail.reason` for `INVALID_ARGUMENT`) instead of the old code: `FILE_NOT_FOUND` → `DOC_NOT_FOUND`, `PARSE_FAILED` → `INVALID_PDF`, `MISSING_PATH` / `RELATIVE_PATH` / `NOT_A_FILE` / `INVALID_FLAVOUR` → `INVALID_ARGUMENT`.

Input that the MCP SDK rejects before the handler runs (for example a key the schema does not declare) keeps the SDK's own message.

## Argument names (camelCase since 0.38.0)

Since 0.38.0 the four snake_case arguments are camelCase, the same as pdf-writer-mcp and pdf-reader-mcp 0.39.0: `file_path` → `filePath`, `response_format` → `responseFormat`, `check_revocation` → `checkRevocation`, `revocation_freshness` → `revocationFreshness`. One-word arguments (`password`, `policy`, `flavour` …) are unchanged. `tools/list` shows only the new names. **The field `file_path` at the top of every JSON response is not renamed** in 0.38.0.

**Since 0.40.0 the old names are rejected.** 0.38.0 and 0.39.0 still accepted them.

- A call that uses any old name is refused before the file is opened, also when the new name is given with the same value: `INVALID_ARGUMENT` (`retryable: true`) with `detail.reason: "RENAMED_ARGUMENT"`, `detail.argument` (the new name) and `detail.legacyArgument` (the old name; the first one when there are several). The `error` text lists every old name with its new name.
- `next_actions[0].example` holds the same arguments with the new names, so the call can be repeated as it is.
- The server writes one line to stderr with the tool name and the old names.
- Error details (`detail.argument`) and the keys of `next_actions[].example` always use the new names. The response field `file_path` is unchanged.

## Installation

As a plugin (via the [shuji-bonji/claude-plugins](https://github.com/shuji-bonji/claude-plugins) marketplace, recommended):

```bash
/plugin marketplace add shuji-bonji/claude-plugins
/plugin install pdf-verify-mcp@shuji-bonji
```

Or add directly to your MCP config:

```json
{
  "mcpServers": {
    "pdf-verify": {
      "command": "npx",
      "args": ["-y", "@shuji-bonji/pdf-verify-mcp@latest"],
      "env": { "PDF_INPUT_DIRS": "/absolute/folder", "PDF_OUTPUT_DIR": "/absolute/output-folder" }
    }
  }
}
```

Set `PDF_INPUT_DIRS` and/or `PDF_OUTPUT_DIR` (or `inputDirs` / `outputDir` in the config file) — since 0.36.0 every call is refused without them. See [Readable folders and startup settings](#readable-folders-and-startup-settings-required-since-0360).

> **Use `@latest` (or pin a version).** `npx -y <pkg>` without a version keeps running whatever it cached the first time — `-y` only skips the install prompt, it does not check for updates. To clear a stale cache: `rm -rf ~/.npm/_npx`.

## Usage examples

- "Verify the signatures in /path/to/contract.pdf — has it been altered since signing?"
- "Was this certified PDF modified after certification?"
- "Is this signature LTV-enabled (B-LT or B-LTA)?"
- "Does this document declare PDF/A-2b conformance?"

## Development

```bash
npm install
npm test           # vitest (fixtures are generated in-memory)
npm run build
npm run check      # biome lint + format
npm run test:fixtures  # write sample signed/tampered PDFs to tests/fixtures/generated/
```

Test fixtures (self-signed certificate + signed PDFs) are generated programmatically with pkijs + WebCrypto — no binary assets in the repository.

## License

MIT © shuji-bonji

Dependencies: pkijs / asn1js (BSD-3-Clause), pdf-lib (MIT), normativepdf (MIT), @shuji-bonji/pdf-constraints (MIT), @modelcontextprotocol/sdk (MIT), zod (MIT).

Cross-reference sections are read by [normativepdf](https://github.com/shuji-bonji/normativepdf), a clause-driven PDF library in which every behaviour is tied to an ISO 32000 clause. It is strict — an unreadable section is an error there. The recovery policy for damaged files (falling back to an older `startxref`, capping a cyclic `/Prev` chain, folding a linearised file's two sections back into one save) stays in this server, because it is a forensic judgement rather than a reading of the specification.
