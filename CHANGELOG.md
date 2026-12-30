# Changelog

All notable changes to this project will be documented in this file.

## [0.53.0] - 2026-12-30

### Changed

- `verify_integrity` / `evaluate_policy`: an annotation added to a **tagged** document certified
  with DocMDP P=3 is no longer reported as a violation only because the writer also tagged it
  (pdf-writer-mcp#106). What an update writes into the structure tree to tag an annotation it added
  is now classified as `annotation`, with a role that starts with `annotation structure`: the new
  structure element whose kids are all object references (`OBJR`) to such annotations, those
  `OBJR`s, a parent element whose `/K` only gained that element, the structure tree root when only
  `/K`, `/ParentTree` and a larger `/ParentTreeNextKey` changed, and parent-tree nodes that only
  gained keys for those elements.
  - Before: these were `content` (the untyped parent tree: `unknown`), so the assessment was
    `violated` and `evaluate_policy` returned `human_review_required`. The same annotation on an
    untagged document was `permitted`.
  - **This is a reading, not a rule of the standard.** ISO 32000-2 Table 257 lets P=3 create,
    delete and modify annotations and does not mention the structure tree. When the assessment is
    `permitted` on this ground, `assessmentReason` now says so. Other validators differ: iText
    9.2.0 draws the same line and reports such a file VALID; EU DSS 6.5.2 accepts any addition
    under the structure tree root and warns only about a `/Tabs` entry added to the page; pyHanko
    0.38.2 rejects every non-form annotation on a P=3 file. Acrobat was not measured.
  - What can still not pass at P=3: an existing structure element whose `/S`, `/Alt` or `/Pg`
    changed; a new element that has marked content, no kids, or points at an annotation that was
    already there; kids removed or reordered; a changed `/RoleMap`; a parent-tree key of the
    previous revision changed or removed (now `content` instead of `unknown`). A parent tree that
    cannot be read in this or the previous revision is `unknown`, so the assessment is
    `indeterminate`. At P=1 and P=2 the annotation itself is outside the permission, as before.
  - Not covered: structure elements removed along with a deleted annotation stay `content`.

## [0.52.1] - 2026-12-29

### Fixed

- `evaluate_policy`: the advisory written when the content inventory could not be taken read as if
  ISO 32000-2 §12.8.7 Table 264 listed redaction annotations. Table 264 lists the script and action
  counts; redaction annotations (§12.5.6.23) are counted in addition to it. The sentence now says
  so (#98). The counts and the verdict are unchanged.
- `verify_signatures` / `evaluate_policy`: the text written when the key of an encrypted document
  cannot be derived cited "ISO 32000-2 §7.6.4.3.2" whatever the revision. §7.6.4.3.2 is the
  algorithm for revision 4 and earlier; revision 6 uses §7.6.4.3.3. The revision is not read at
  that point, so the text now cites §7.6.4.3.
- `verify_signatures` / `evaluate_policy`: a call that passed a wrong `password` was told "Supply
  the password parameter" and "the key could not be derived without a password" (#97). When a
  password was passed and the key still cannot be derived, `note`, `facts.note` and the reason of
  `POL-REVIEW-SIGNATURES-NOT-READ` now say that the password does not match. The response is still
  a success with `signatures: null`, the verdict is still `human_review_required`, and the same
  rules fire. What it still cannot tell: whether the password is wrong or the document uses an
  encryption this server does not handle.
- `verify_integrity`: a document whose key cannot be derived got the note "Document contains no
  signatures; integrity analysis is structural only." next to `signatureCount: null` (#97). The
  note now says that the signature fields could not be looked for, that this is not a document
  without signatures, and that `verify_signatures` takes a `password`. `verify_integrity` itself
  still takes no password. An unencrypted unsigned document gets the same note as before.

### Changed

- `validate_conformance` (engine `verapdf`): `violations` are returned in a fixed order —
  specification, clause (dot-separated parts compared as numbers, so `6.2` precedes `6.10`), test
  number — instead of the order veraPDF wrote them in (#98). `compliant`, `passedRules`,
  `failedRules` and the content of each entry are unchanged. The report of a differing order
  between two runs was not reproduced; the sort makes the order independent of it either way.

## [0.52.0] - 2026-12-29

### Fixed

- `verify_integrity`: a visible signature added to a document certified with DocMDP `P=2` or
  `P=3` is no longer reported as `violated` (#99). The appearance stream a Widget's `/AP` points
  at (`/Type /XObject /Subtype /Form`) and its font descriptor were classified as `content`
  whatever referenced them. 0.49.0 fixed this for non-Widget annotations and left Widgets out on
  purpose: widening it as it stood would have accepted a replaced appearance on a field that was
  already signed. Not caught earlier because the certified fixtures only ever gained invisible
  signatures.
  - What the `/AP` of a Widget reaches is now `form-fill` (role `form field appearance: ...`)
    when the same update **signed** that field — a signature field with no `/V` before, whose
    `/V` now points at a signature dictionary the update added
    (SPEC-VERIFY-VERIFY-INTEGRITY-017) — or **filled it in** — a button, text or choice field
    that already existed (-018). Only objects the update added count, and a Widget that already
    existed must have changed nothing but `/AP`, `/AS`, `/V` and `/M`.
  - Still `content`, so still `violated`: the appearance of a signature field that already had a
    value, of a newly added non-signature field, of a new signature field whose `/V` points at
    an older signature; an appearance stream written without its Widget or rewritten under the
    same object number; an object another Widget the update wrote also reaches; an object page
    content can draw (-019).
  - Verified with pyHanko 0.38.2: a visible approval signature after a `P=2` certification, in a
    new field and in a field that was empty at certification, both read `permitted`.
  - Not fixed: pyHanko leaves an unreferenced empty appearance stream behind when
    `append_signature_field` and the signing run on the same writer; that object is still
    `content`. A newly added visible signature field is accepted whatever its `/Rect`. ISO
    32000-2 §12.7 and §12.5.5 were not re-read; Table 257 does not mention appearance streams.

## [0.51.0] - 2026-12-29

### Fixed

- `verify_integrity`: a certified document (DocMDP `P=2` or `P=3`) whose trailer `/Root` was
  pointed at another catalog already in the file is no longer reported as `permitted` or as
  `indeterminate` with an empty change list (#103). The revision diff listed only the objects an
  update wrote, and a trailer is not an object: an update that wrote nothing and only changed
  `/Root` showed no change at all (`indeterminate`), and the same update with one permitted-looking
  object beside it (a dictionary with `/Producer` and `/ModDate`) read `permitted`, while a viewer
  opened a different page tree. Reproduced with a pyHanko-certified `P=2` file: `pdftotext` went
  from "Pay 100 yen" to "Pay 1,000,000 yen". Not caught earlier because 0.50.0 compared catalogs
  only when the update rewrote one, and no test changed the trailer without writing the catalog.
  - Both cases now read `violated`, with `assessmentReason` naming the entry:
    `trailer /Root (document catalog replaced (changed: /Pages, ...))`
    (SPEC-VERIFY-VERIFY-INTEGRITY-013, -015).

### Added

- `verify_integrity`: `revisions[].trailerChanges` lists the trailer entries `/Root`, `/Info` and
  `/Encrypt` whose value differs from the previous revision's trailer, as
  `{ key, before, after, role, changeClass }`. `null` for the first revision, an empty array when
  nothing changed. `changes` and `changeCount` are unchanged
  (SPEC-VERIFY-VERIFY-INTEGRITY-012).
  - `/Root`: the previous catalog and the new one are compared entry by entry with the rule a
    rewritten catalog gets (SPEC-VERIFY-VERIFY-INTEGRITY-011). `unknown` when either cannot be
    read, or when the update's trailer has no `/Root` (-013).
  - `/Info` is `housekeeping`; `/Encrypt` is `content` (-014).
  - The markdown response writes one line per entry under the revision heading:
    `- trailer /Root: 1 0 R → 7 0 R — document catalog replaced (changed: /Pages)` (-016).

### Changed

- `verify_integrity`: an update that writes no object and only changes the trailer's `/Info` now
  reads `permitted` instead of `indeterminate`, in line with an update that rewrites the `/Info`
  dictionary. An update whose trailer has no `/Root` reads `indeterminate`; it was read with the
  previous `/Root` before. Neither shape occurs in the 2,914-file corpus.

### Still not covered

- `/ID` is not reported. A `P=1` document is still judged from the presence of a DSS or document
  timestamp alone; neither object changes nor trailer entries are read there.
- ISO 32000-2 Table 15 and §7.5.6 were not re-read for this change. §12.8.2.2 and Table 257 do
  not mention the trailer; which change a trailer entry counts as is this server's reading.

## [0.50.0] - 2026-12-29

### Fixed

- `verify_integrity`: a certified document (DocMDP `P=2` or `P=3`) whose page dictionary was
  rewritten to point `/Contents` or `/Resources` at other existing objects is no longer reported as
  `permitted` (#100). Objects of `/Type` `Page`, `Pages` and `Catalog` were classified as
  `housekeeping` whatever the rewrite changed, because a permitted change does rewrite them (an
  added annotation grows `/Annots`, a signature changes `/AcroForm`). The same miss covered a
  page's `/MediaBox`, `/CropBox`, `/Rotate`, `/UserUnit` and `/Parent`, a page-tree node's
  inherited entries and `/Kids`, and the catalog's `/Pages`, `/OpenAction`, `/OCProperties` and a
  removed `/Perms`. Not caught earlier because no test rewrote one of these objects without also
  adding something else.
  - A rewritten page is now compared, entry by entry, with the same object in the previous
    revision. Only `/Annots` and `/Tabs` changed → `housekeeping`; anything else → `content`, and
    `role` names the entries (`page object (changed: /Contents, /Resources)`)
    (SPEC-VERIFY-VERIFY-INTEGRITY-009).
  - A rewritten page-tree node: nothing changed → `housekeeping`; only `/Kids` and `/Count` →
    `unknown`; anything else → `content`. A page or node the update **added** is `unknown`. Table
    257 permits instantiating page templates from `P=2`, which cannot be told apart from inserting,
    deleting or reordering pages, so these read `indeterminate`, not `violated`
    (SPEC-VERIFY-VERIFY-INTEGRITY-010).
  - A catalog written by the update is compared with the catalog that was in force (also when the
    trailer `/Root` moved to a new object). Only `/AcroForm`, `/DSS`, `/Extensions`, `/Metadata`,
    `/Version`, and a `/Perms` that was not there before → `housekeeping`; anything else →
    `content` (SPEC-VERIFY-VERIFY-INTEGRITY-011).
  - When the previous revision of the object cannot be read, the class is `unknown`, never
    `housekeeping`.
  - Unchanged: adding an annotation to a `P=3` document (0.49.0) still reads `permitted`. Across 55
    specimens (pyHanko certification and approval signatures, pdf-writer-mcp updates, cut files,
    encrypted files) no `violationAssessment` differs from 0.49.0.
  - **Regression, accepted**: in an encrypted document whose earlier page sits inside an object
    stream, a rewritten page is now `unknown` instead of `housekeeping`, because the diff does not
    decrypt and so cannot read the previous revision. If such a document is certified, adding an
    annotation or a signature reads `indeterminate`.
  - Still not detected: a trailer `/Root` pointed at another catalog that the update did not write
    (#103); an indirect `/Resources` dictionary or `/Annots` array rewritten on its own (`unknown`,
    as before); an annotation removed from `/Annots`; what changed inside `/AcroForm`.
  - Writers other than pyHanko and pdf-writer-mcp were not measured. One that rewrites another
    catalog entry while signing or filling in a form will now read `violated`.
  - The clause text (ISO 32000-2 Table 257, the page and catalog entry tables) was not re-read for
    this change.

## [0.49.0] - 2026-12-29

### Fixed

- `verify_integrity`: an annotation with an appearance stream added to a document certified with
  DocMDP `P=3` is no longer reported as a violation (#96). The appearance stream (`/AP /N`, a
  `/Type /XObject /Subtype /Form` stream) and its resources were classified as `content` from their
  own `/Type`, without looking at what references them, so `certification.violationAssessment` was
  `violated` and `evaluate_policy` fired `POL-REVIEW-DOCMDP-VIOLATION` (`human_review_required`).
  Reproduced with pdf-writer-mcp 0.43.2 `add_annotation` on a pyHanko-certified file. Not caught
  earlier because every annotation fixture in the tests had no `/AP`.
  - What the `/AP` of a non-Widget annotation reaches is now `changeClass: "annotation"` when the
    same revision added or rewrote that annotation; `role` starts with `annotation appearance`
    (SPEC-VERIFY-VERIFY-INTEGRITY-006). `P=1` and `P=2` documents still read `violated`.
  - An object that page content can also draw — reached from the `/Contents` or `/Resources` of a
    page-tree node, in that revision or after the newest one — keeps its own class. When the page
    side cannot be read to the end the object is `unknown`, so the assessment is `indeterminate`,
    never `permitted` (SPEC-VERIFY-VERIFY-INTEGRITY-007).
  - Unchanged: an appearance stream rewritten without its annotation, an object no annotation
    references, structure elements and optional-content groups stay `content`
    (SPEC-VERIFY-VERIFY-INTEGRITY-008).
  - Still `violated`: an annotation added to a **tagged** `P=3` document. The writer also rewrites
    the structure tree (an `Annot` structure element, an `OBJR`, the parent tree), and those stay
    `content`. Whether Table 257 lets them ride along with the annotation is undecided
    (pdf-writer-mcp#106). The specimen in #96 was untagged.
  - Still not detected or still wrong: a Widget's appearance stays `content`, so a visible
    signature added to a `P=2` document is still reported as a violation (#99); a page dictionary
    whose `/Contents` or `/Resources` were pointed at other existing objects is still
    `housekeeping` and reads `permitted` (#100); an annotation dictionary inside an object stream
    or without `/Type` is still `unknown`.
  - The clause text (ISO 32000-2 Table 257, §12.5.5) was not re-read for this change; the reading
    of Table 257 is the one already quoted in `verification-service.ts`.

## [0.48.1] - 2026-12-26

### Fixed

- `verify_integrity` (Markdown): the `Revision history` line no longer says `the last "startxref" was
  unreadable` for a file whose incremental update was cut short. Since 0.48.0 `revisionChain.missing`
  also holds `newest` when object definitions follow the last `%%EOF` marker
  (`scope.afterEof.objects` ≥ 1), but the line still gave the older reason. The reason is now read
  from `scope` (SPEC-VERIFY-VERIFY-INTEGRITY-005): `object definitions follow the last %%EOF marker,
  so the last append was not read` in that case, the `startxref` wording only when
  `scope.newestSectionUnreadable` is true, and both when both hold. JSON is unchanged, and so is the
  Markdown for every other file. Not caught earlier because the acceptance tests for 0.48.0 read the
  JSON `revisionChain` and the `scope` line, not this line.

### Changed

- Specification and tests only; no behaviour change. Two behaviours that shipped in 0.48.0 without a
  requirement are now written down and covered by acceptance tests: the Markdown `scope` line about
  what follows the last `%%EOF` marker (SPEC-VERIFY-COMMON-OUTPUT-008), and `evaluate_policy`'s
  `facts.note` when signatures were found and object definitions follow the last `%%EOF`
  (SPEC-VERIFY-EVALUATE-POLICY-007). `evaluate_policy`'s Markdown still does not print that
  `facts.note`; the fired rule's reason and the `scope` line carry the same information.

## [0.48.0] - 2026-12-26

### Fixed

- **A file cut off in the middle of an incremental update is no longer reported as an unsigned
  document** (change `objects-after-eof`, pdf-reader-mcp#151).
  - Symptom: a document signed by an incremental update, cut anywhere before the update's
    `startxref`, came back as `signatures: []`, `signatureCount: 0`,
    `revisionChain: { status: "complete" }` and `use_with_caution` with `POL-CAUTION-UNSIGNED`.
    The same held for updates written as cross-reference streams and for encrypted documents.
  - Cause: the last `startxref` left in such a file belongs to the revision before the update,
    so that revision is read without error and the unfinished update is never looked at.
  - Why it went unnoticed: `scope` had nothing that differed from an intact file
    (`recovered: false`, `chainStop.kind: complete`, `missingObjects: []`), and the cut files in
    the tests were all cut where the cross-reference table had to be rebuilt.
  - Now: `scope.afterEof.objects` of 1 or more — object definitions after the `%%EOF` that
    follows the last `startxref` — makes `evaluate_policy` fire `POL-REVIEW-SIGNATURES-NOT-READ`
    (`human_review_required`) and `verify_integrity` return
    `revisionChain: { status: "partial", missing: ["newest"] }` with `chain-incomplete` in
    `revisionCountAgreement.causes`. If no signature was found, `signatures`, `levels`,
    `signatureCount`, `documentTimestampCount`, `signaturesWithLaterChanges` and the matching
    `facts` are `null` with a note, and `POL-CAUTION-UNSIGNED` /
    `POL-REVIEW-UNSIGNED-REQUIRED` stay silent. If signatures were found they are verified and
    listed as before, and `note` says a later signature or change may be missing.
  - `human_review_required` here is this server's policy, not a requirement of ISO 32000-2:
    §7.5.5 requires the last line of a file to contain only `%%EOF`, and says nothing about how
    a reader treats bytes after it.

### Added

- **`scope.afterEof: { bytes, objects } | null`** in all seven tools, as returned by
  `@normativepdf/recover` 0.3.0. Bytes with no object definition among them (`objects: 0`) are
  reported and change nothing else.

### Changed

- `@normativepdf/recover` 0.2.3 → 0.3.0 and `@shuji-bonji/pdf-constraints` 0.11.1 → 0.11.2 (the
  same tables and checks, on recover 0.3.0); `npm ls` shows one copy of recover and of
  normativepdf.

### Still not detected

- A file cut exactly at the end of an earlier revision: nothing follows its `%%EOF`, so it
  cannot be told from a complete file.
- The objects after the last `%%EOF` are counted, not read.

## [0.47.1] - 2026-12-24

### Changed

- **`validate_clauses` uses `@shuji-bonji/pdf-constraints` 0.11.1** (was 0.11.0), with
  `normativepdf` 0.15.0 (was 0.14.0) and `@normativepdf/recover` 0.2.3 (was 0.2.2); `npm ls`
  shows one copy of each. pdf-constraints 0.11.1 reads the structure tree through normativepdf's
  `readStructTree` instead of its own walk.
- **No change in what is detected.** The tables still hold 4 domains and 35 constraints, and
  pdf-constraints 0.11.1 gave the same results as 0.11.0 on 2,936 files (its fixtures, veraPDF-corpus, pdf20examples and S1000D Issue 4.2).

## [0.47.0] - 2026-12-24

### Changed

- **`validate_clauses` uses `@shuji-bonji/pdf-constraints` 0.11.0** (was 0.9.0). `normativepdf`
  0.14.0 and `@normativepdf/recover` 0.2.2 stay; `npm ls` shows one copy of each. The bundled
  tables now hold 4 domains and 35 constraints (logical-structure 4 → 7), and the plugin
  description says so.
- **What it now detects (#85):**
  - **CT-STRUCT-5** (ISO 32000-2 §14.7.2 Table 355): a structure element whose `/K` holds a
    marked-content identifier and that has no `/Pg`.
  - **CT-STRUCT-6** (§14.7.5.2 Table 357): a marked-content reference for which neither it nor
    its structure element has `/Pg`.
  - The `/Pg` of an ancestor element is not applied: an element under a `Sect` that has `/Pg`
    still fails CT-STRUCT-5 when it holds an MCID and has no `/Pg` of its own.
  - **CT-STRUCT-7** (§14.7.5.4): a structure element that holds an MCID in `/K` while the
    structural parent tree names another element at that MCID. This is the form of several
    structure elements holding the same MCID of one content stream (S1000D Issue 4.2 has 3,028
    such content items on two pages). No clause forbids that form in so many words; the
    constraint is derived from the parent tree array having to name the parent structure element
    of each marked-content sequence, and the failure says so in its note.
- **What it still does not detect:** the other direction of CT-STRUCT-7 (a parent tree array
  element naming a structure element whose `/K` does not hold that MCID); whether `/Pg` points at
  a page, or the MCID exists in that page's content stream; `/Pg` and `/StructParent` of an
  object reference (Table 358).
- **A CT-STRUCT-7 pass can mean that nothing was compared.** A content item is not compared, and
  is not a failure, when no `/Pg` decides its page (CT-STRUCT-5, -6), when the content stream has
  no `/StructParents`, or when the key is not in the parent tree (CT-STRUCT-1 fails for that).
- A tagged document is now walked once over its whole structure tree, so `validate_clauses` with
  the `logical-structure` domain takes longer on large tagged files (S1000D Issue 4.2, 202,559
  structure elements: about 0.4 s → 1.1 s).

## [0.46.1] - 2026-12-24

### Fixed

- **The plugin description counted the `validate_clauses` constraints of an older
  pdf-constraints.** `.claude-plugin/plugin.json` said 3 domains and 26 constraints
  (font embedding, metadata, annotation). pdf-constraints 0.9.0, which this server uses,
  bundles 4 domains and 32 constraints: font-embedding 5, document-metadata 6,
  annotation 17, logical-structure 4. Only the text changed; no tool behaves differently.

## [0.46.0] - 2026-12-21

### Changed

- **`validate_clauses` uses `@shuji-bonji/pdf-constraints` 0.9.0** (was 0.8.0), with
  `normativepdf` 0.14.0 (was 0.12.0) and `@normativepdf/recover` 0.2.2 (was 0.2.1). `npm ls`
  shows one copy of each; pdf-constraints 0.9.0 pins the same two versions.
- **What it now detects (#48):**
  - **CT-ANNOT-17** (ISO 32000-2 §12.7.5.2.3 and §12.7.5.2.4): a check box or radio button
    widget whose appearance state `/AS` does not match the field's value `/V`. `/FT`, `/Ff` and
    `/V` are read through the field's `/Parent` chain (they are inheritable, Table 226). When
    `/V` is absent, the value is `Off` (§12.7.5.2.4), so a widget whose `/AS` is an on state
    fails. Push buttons are not applicable.
- **What it still does not detect:** an `/AS` that is not a key of the `/N` appearance
  subdictionary, `RadiosInUnison`, and `NoToggleToOff`. When the parent chain cannot be read
  (an unreadable `/Parent`, a repeated reference, or more than 256 levels), CT-ANNOT-17 is not
  applicable rather than a fail.

### Acceptance

- `npm test` 442 passed (36 skipped), `npm run typecheck`, `npm run check`.
- pdf-constraints' fixtures through `validateClauses`: `synthetic-annot-bad.pdf` has one
  CT-ANNOT-17 fail and 19 violations in total; `synthetic-annot-good.pdf` has 3 passes and
  no violations.

## [0.45.0] - 2026-12-21

### Changed

- **`validate_clauses` uses `@shuji-bonji/pdf-constraints` 0.8.0** (was 0.7.4). The other
  dependencies are unchanged (`normativepdf` 0.12.0, `@normativepdf/recover` 0.2.1; `npm ls`
  shows one copy of each).
- **What it now detects:**
  - **CT-ANNOT-16** (ISO 32000-2 §12.5.5, Table 170 `N`): an annotation whose appearance
    dictionary `/AP` has no normal appearance `/N` — for example one with only `/R` and `/D`.
    CT-ANNOT-3 only checks that `/AP` exists, so these passed before.
  - **New domain `logical-structure`** (§14.7.5.4, the structural parent tree; #44). It is
    applied when `domains` is omitted, so the domain list in the tool description now has four
    entries.
    - CT-STRUCT-1: a `StructParents` / `StructParent` key reached from a page that has no entry
      in the parent tree. `actual` is the count, separately for pages, annotations and
      XObjects, so "almost every key is gone" and "one key is missing" read differently.
    - CT-STRUCT-2: `ParentTreeNextKey` that is not an integer greater than every key in use
      (not applicable when absent).
    - CT-STRUCT-3: an object with both `StructParent` and `StructParents`.
    - CT-STRUCT-4: a key held both by a content stream (`StructParents`) and by an object
      (`StructParent`), whose values would have to be an array and a reference at once.
- **What it still does not detect:** keys shared by two content streams or by two objects
  (§14.7.5.4 does not say keys are unique; the count is not in the response yet); objects that
  no page reaches; annotation appearance streams; whether the elements the parent tree points
  to match a downward walk of the structure tree (#85).

## [0.44.0] - 2026-12-20

All 7 tools. Added `SPEC-VERIFY-COMMON-OUTPUT-004`, `SPEC-VERIFY-COMMON-OUTPUT-005`,
`SPEC-VERIFY-VERIFY-SIGNATURES-009`, `SPEC-VERIFY-DETECT-PADES-LEVEL-002` and
`SPEC-VERIFY-EVALUATE-POLICY-005`. OpenSpec change `missing-objects-not-absent` (spec PR #83,
pdf-agent-stack#79).

### Changed

- **A file cut short before its signature is no longer reported as unsigned**
  (pdf-agent-stack#79).
  - Before: a file cut before the signature field, with no `startxref`, was read over a
    rebuilt cross-reference table. The catalog's `/AcroForm /Fields [4 0 R]` pointed at an
    object the file no longer holds, no signature dictionary was found, and the answers were
    the ones for an unsigned document: `signatures: []`, `signatureCount: 0`, `levels: []`,
    "Document contains no signatures", and `POL-CAUTION-UNSIGNED` (`use_with_caution`).
  - Now all 7 tools put `scope.missingObjects` in the scope: the object numbers that objects
    read from the file refer to and that the rebuilt table does not hold (ascending, at most
    32, with `scope.missingObjectsTruncated: { returned, total }` past 32). It is `[]` when
    the table was not rebuilt or nothing is missing. The markdown scope lines name them too.
  - When `scope.missingObjects` is not empty and no signature dictionary was found:
    `verify_signatures` returns `signatures: null` with a `note` ("... This is not a document
    without signatures ..."); `detect_pades_level` returns `levels: null` with a `note`;
    `verify_integrity` returns `signatureCount`, `documentTimestampCount` and
    `signaturesWithLaterChanges` as `null` and does not say "contains no signatures";
    `evaluate_policy` returns `facts.signatures`, `facts.signatureCount`,
    `facts.documentTimestampCount` and `facts.padesLevels` as `null`, and fires
    `POL-REVIEW-SIGNATURES-NOT-READ` (`human_review_required`) instead of
    `POL-CAUTION-UNSIGNED` or `POL-REVIEW-UNSIGNED-REQUIRED`. Its reason names the missing
    objects, not encryption.
  - What does not change: a file whose catalog cannot be reached is still refused with
    `INVALID_PDF`; a signature found in a truncated file is still listed and verified (it comes
    out `invalid`, and `evaluate_policy` rejects); `hasXmp` and `hasDss` still answer from the
    catalog that was read; files read without rebuilding the table are not affected.
  - What still cannot be said: when at least one signature is found, `scope.missingObjects`
    is the only sign that other signatures may have been in the missing part.

## [0.43.1] - 2026-12-20

### Fixed

- **The `FILE_TOO_LARGE` hint named the wrong tools as reading the whole file** (#81).
  - Symptom: the hint said "Every tool of this server except verify_signatures reads the whole
    file into memory". Since 0.43.0, `detect_pades_level` and `identify_conformance` also read
    only the ranges they need.
  - Now the hint names the four tools that read the whole file (`verify_integrity`,
    `validate_conformance`, `validate_clauses`, `evaluate_policy`) and the three that read in
    parts and stop only when the cross-reference table has to be rebuilt from the whole file.
  - Why it was missed: the tests checked only that the hint names the environment variable.
    The test now also checks the list of tools that read in parts.

## [0.43.0] - 2026-12-20

All 7 tools. Added `SPEC-VERIFY-COMMON-ERRORS-008` and `SPEC-VERIFY-COMMON-ERRORS-009`. OpenSpec
change `two-stage-size-limit` (spec PR #78, pdf-agent-stack#74).

### Added

- **`allowLargeFile` processes a file over the size limit for one call** (pdf-agent-stack#74).
  - Before: a file over the limit (200 MiB, or `PDF_VERIFY_MAX_FILE_SIZE_MB`) was refused with
    `FILE_TOO_LARGE`, and the only way through was to change the server's settings and restart
    it.
  - Now all 7 tools take `allowLargeFile` (boolean, default `false`). With `allowLargeFile: true`,
    a file over the limit is processed up to the ceiling. The consent covers that call only.
    The JSON response then has `largeFile: { sizeBytes, limitBytes, ceilingBytes, consent:
    "argument" }` at the top level, and the markdown response starts with one line saying the
    file was processed with the caller's consent. A file under the limit gets no `largeFile`.
  - The ceiling is `PDF_VERIFY_MAX_FILE_SIZE_CEILING_MB` (MiB), 1,024 MiB when unset or not a
    positive number; a value below the limit means the limit. A file over the ceiling is refused
    even with `allowLargeFile: true`: `FILE_TOO_LARGE` with `detail.reason: "OVER_CEILING"`,
    `detail.ceilingBytes` and `detail.ceilingEnvVar`, and `next_actions` with only
    `raise_size_ceiling`.
  - `FILE_TOO_LARGE` without `allowLargeFile` now lists `allow_large_file` before
    `raise_size_limit` in `next_actions`, and adds `detail.ceilingBytes`.
  - `verify_signatures`, `detect_pades_level` and `identify_conformance` apply this only when the
    cross-reference table has to be rebuilt, as for the limit.
  - Not yet: asking the user through MCP elicitation. That comes in a later change.

`detect_pades_level` and `identify_conformance`. Added the capabilities `detect-pades-level`
(`SPEC-VERIFY-DETECT-PADES-LEVEL-001`) and `identify-conformance`
(`SPEC-VERIFY-IDENTIFY-CONFORMANCE-001`); modified `SPEC-VERIFY-COMMON-ERRORS-006`. OpenSpec
change `range-read-pades-conformance` (spec PR #77, pdf-agent-stack#74).

### Changed

- **`detect_pades_level` and `identify_conformance` read the file in parts** (pdf-agent-stack#74).
  - Before: both read the whole file with `readFile`, although neither uses the whole bytes, and
    refused a file over 200 MiB (`PDF_VERIFY_MAX_FILE_SIZE_MB`) before reading it.
  - Now both open the file through the byte source that `verify_signatures` uses (blocks of at
    most 65,536 bytes). The size limit is checked only when the cross-reference table has to be
    rebuilt (ISO 32000-2 Annex C), as for `verify_signatures`. If the file changes while it is
    read, the call returns `FILE_CHANGED`. The results do not change.
  - Measured on a 300 MiB signed specimen (Linux x64, Node 22.23.5, one call through MCP with
    tsx): peak resident memory 453 → 227–237 MiB (`detect_pades_level`) and 437 → 164–208 MiB
    (`identify_conformance`), with the default limit.
  - Not changed: `verify_integrity`, `validate_conformance`, `validate_clauses` and
    `evaluate_policy` still read the whole file and refuse a file over the limit before reading.

## [0.42.0] - 2026-12-20

`verify_signatures`. Added `SPEC-VERIFY-VERIFY-SIGNATURES-008`; modified
`SPEC-VERIFY-COMMON-ERRORS-006`. OpenSpec change `lift-size-limit-range-read` (spec PR #75,
pdf-agent-stack#74).

### Changed

- **`verify_signatures` no longer refuses a file by its size when the file can be read in
  parts** (pdf-agent-stack#74). Since 0.41.0 it reads such a file in blocks of at most 65,536
  bytes, but the 200 MiB limit (`PDF_VERIFY_MAX_FILE_SIZE_MB`) was still checked before opening.
  - The limit is now checked only when the whole file would be read at once: when the
    cross-reference table has to be rebuilt (ISO 32000-2 Annex C). Such a file over the limit is
    refused with the same `FILE_TOO_LARGE` (`error`, `hint`, `detail`, `next_actions`) before it
    is read. The path checks still come first.
  - Measured on a 300 MiB signed specimen with the default limit (Linux x64, Node 22.23.5, one
    call through MCP): `valid`, peak resident memory 127–191 MiB, 1.3–1.5 s. Up to 0.41.0 the
    call returned `FILE_TOO_LARGE`. The same file with a broken `startxref` is refused in 23 ms
    at 107 MiB.
  - Not changed: the other six tools, and the signature verification inside `evaluate_policy`,
    still refuse a file over the limit before reading it, because they read the whole file.

## [0.41.0] - 2026-12-20

`verify_signatures`. Added `SPEC-VERIFY-VERIFY-SIGNATURES-005`, `-006`, `-007` and
`SPEC-VERIFY-COMMON-ERRORS-007`. OpenSpec change `range-read-signatures` (spec PR #73,
pdf-agent-stack#74).

### Changed

- **`verify_signatures` reads the file in parts instead of holding it whole** (pdf-agent-stack#74).
  - The file is opened through a byte source (64 KiB blocks, the latest 64 kept). For a file
    whose cross-reference sections can be read as written, no read asks for more than 65,536
    bytes, and the signed `/ByteRange` is hashed in pieces of that size without being copied
    into one array. Up to 0.40.0 the whole file was read with `readFile`, then the two ranges
    were copied into a second array of nearly the same size.
  - Signature fields and signature dictionaries are found by reading only the dictionary at the
    head of each indirect object and loading the ones with `/ByteRange` and `/Contents` (or `/FT`
    and `/V`). Up to 0.40.0 every object, stream contents included, was loaded and kept.
  - Measured on a 190 MiB signed specimen (Linux x64, Node 22.23.5, the service called
    directly): peak resident memory 151–162 MiB against 1,027 MiB on 0.40.0, and 0.9 s against
    1.7–1.8 s. The other tools still read the whole file; with the second change above, their
    peak on the same file went from 1,027 to 271 MiB when they verify signatures
    (`evaluate_policy`).
  - Still read whole: a file whose cross-reference table has to be rebuilt (ISO 32000-2
    Annex C). The size limit (`PDF_VERIFY_MAX_FILE_SIZE_MB`, 200 MiB) is unchanged; whether it
    should still apply to `verify_signatures` is decided in pdf-agent-stack#74.
- **The signature is verified without pkijs `SignedData.verify`** (`SPEC-VERIFY-VERIFY-SIGNATURES-006`).
  pkijs wants the whole detached content in memory. The same checks, in the same order, are now
  made here: the signer certificate is looked up as pkijs does (issuer and serial number, or the
  SHA-1 of the public key), the content digest is compared with the `messageDigest` attribute,
  and the signature over the DER of the signed attributes (RFC 5652 §5.4) is checked with pkijs
  `verifyWithPublicKey`. A signature without signed attributes is checked with `node:crypto`
  `createVerify`, fed in pieces (RSA PKCS#1 v1.5, RSA-PSS, ECDSA).
  - `verdict`, `cms.signatureVerified`, `cms.digestMatches` and `notes` are the same as 0.40.0
    for RSA, RSA-PSS and ECDSA P-256 signatures with `ETSI.CAdES.detached` and
    `adbe.pkcs7.detached`, with and without signed attributes, untouched, with a byte of the
    signed range changed, and with the signing time changed; and for document and signature
    timestamps (28 cases recorded on 0.40.0 before the change). The text of `cms.error` changes
    where it was pkijs's.
  - One change: an MD5 signature with signed attributes now needs the digest to match before
    `cms.signatureVerified` can be `true`. 0.40.0 checked only the signature over the
    attributes on that path (the digest was compared separately, in `digestMatches`).
- **Timestamps** (`SPEC-VERIFY-VERIFY-SIGNATURES-007`). For a document timestamp, the TSTInfo
  `messageImprint` is compared with the digest computed in pieces, and the TSA signature is
  checked over the encapsulated TSTInfo; the digest of the signed range is computed once for
  both.

### Added

- **`FILE_CHANGED`** (`SPEC-VERIFY-COMMON-ERRORS-007`). If the file changes size or modification
  time while `verify_signatures` is reading it, or a read comes back short, the call returns
  `INVALID_ARGUMENT` (`retryable: true`) with `detail.reason: "FILE_CHANGED"`, `detail.path` and
  `detail.cause`, instead of a verdict computed from two different files. The same shape as
  pdf-reader-mcp's `SPEC-READER-COMMON-ERRORS-010`.

## [0.40.0] - 2026-12-19

Every tool. Added `SPEC-VERIFY-ARGUMENT-NAMES-005`, removed `-002` and `-003`, and changed `-004`.
OpenSpec change `reject-legacy-arguments` (spec PR #71, pdf-agent-stack#75).

### Removed

- **The argument names used up to 0.37.0 are rejected** (pdf-agent-stack#75). 0.38.0 and 0.39.0
  accepted them with a note at the end of `content`.
  - A call that uses any old name (`file_path`, `response_format`, `check_revocation`,
    `revocation_freshness`) is refused before the handler runs and before the file is opened,
    also when the new name is given with the same value: `INVALID_ARGUMENT` (`retryable: true`)
    with `detail.reason: "RENAMED_ARGUMENT"`, `detail.argument` (the new name) and
    `detail.legacyArgument` (the first old name). The `error` text lists every old name with its
    new name, and `next_actions[0].example` holds the same arguments with the new names. One line
    with the tool name and the old names goes to stderr.
  - `detail.reason: "CONFLICTING_ARGUMENTS"` is no longer returned: an old name is refused whatever
    its value.
  - The check runs before the schema check of the SDK. Without it, an old name would be refused by
    the strict schema as an unknown key, and the caller would not learn the new name.
  - The response field `file_path` is unchanged.

## [0.39.0] - 2026-12-19

### Added

- `validate_conformance` (native engine, `pdfua-1`): new rule `ua-fonts-embedded`
  (ISO 14289-1, 7.21.4.1, `severity: "error"`). A font that renders text (any rendering mode
  other than 3) without an embedded font program is now a violation, with its `BaseFont` in
  `detail` (#58, `SPEC-VERIFY-VALIDATE-CONFORMANCE-017`, OpenSpec change `ua-fonts-embedded`).
  - **What could not be detected before**: a tagged document drawn with an unembedded
    Helvetica got 12 checked rules, 0 violations and `compliant: null`, although pdf-writer-mcp
    had already warned that PDF/UA-1 requires embedding. `compliant` was never `true`, so the
    verdict was not wrong, but a violation within pdf-lib's reach was missed.
  - The check is the one PDF/A's `fonts-embedded` already used, moved to
    `src/services/font-embedding.ts` and shared: Type0 fonts are judged through their
    descendants, Type3 fonts are skipped, and a font used only in rendering mode 3 or not at all
    is not a violation. When the content streams could not be read far enough to tell whether an
    unembedded font is used, the rule is reported as not decided (`checked: false`, counted in
    `skippedRules`) and `notes` says why, instead of passing or failing.
  - The native PDF/UA-1 subset is 13 rules (was 12).
  - **What still cannot be detected**: whether an embedded program actually contains every glyph
    that is used, and the other font rules of 7.21. These stay with veraPDF.
- `validate_conformance` (native engine, `pdfua-2`): `ua-fonts-embedded` now runs for PDF/UA-2
  too, with `clause: "ISO 14289-2, 8.4.5.5.1"` (`SPEC-VERIFY-VALIDATE-CONFORMANCE-019`, OpenSpec
  change `ua2-fonts-embedded`). ISO 14289-2 §8.4.5.5.1 asks the same as ISO 14289-1 §7.21.4.1:
  the font programs of the fonts used for rendering are embedded, the standard 14 fonts
  included. The check itself is the one PDF/UA-1 uses; the PDF/UA-1 `clause` is unchanged.
  - **What could not be detected before**: a PDF/UA-2 document drawn with an unembedded font
    (pdf-writer-mcp's `tagged: true`, `pdfVersion: "2.0"` without `fontPath`) got no violation
    from the native engine and `compliant: null`. It now gets `compliant: false`.
  - The native PDF/UA-2 subset is 13 rules (was 12). With veraPDF installed nothing changes.
- PDF/UA `notes` now tell apart rules skipped because the document could not be decrypted from
  rules that could not be decided for another reason.

### Changed

- `evaluate_policy`: for an encrypted document whose key could not be derived,
  `facts.hasDss` and `facts.padesLevels` are now `null` instead of `false` and `[]`, and
  `facts.content` is `null` instead of an inventory of zeros with `objectsRead: 0`; the
  advisories then say "not counted" (#43, `SPEC-VERIFY-EVALUATE-POLICY-003` / `-004`, OpenSpec
  change `encrypted-unread-responses`). The condition for `hasDss` / `padesLevels` is the same as
  for the three signature facts (`SPEC-VERIFY-EVALUATE-POLICY-001`). When some objects were read,
  `facts.content` still carries the counts and the advisory says they are lower bounds.
  `verdict` does not change (such a document is still `human_review_required`).
  - **Why it went unseen**: the description already promised "null … never 0" for
    `facts.content`, but no test called `evaluate_policy` on a document whose key could not be
    derived and read the facts.
  - Callers that read these facts need to handle `null`. The markdown report prints
    `DSS: unknown` instead of `DSS: no`.
- `validate_conformance`, PDF/A: `ENCRYPTED_PDF` now carries `detail.keyDerived` (#41,
  `SPEC-VERIFY-VALIDATE-CONFORMANCE-018`). `false` = no key could be derived, nothing was read;
  `true` = the file was readable but veraPDF was not given it, because encryption itself is a
  PDF/A violation. In the `true` case the hint now says that `engine: "native"` returns the
  built-in rule subset's result and that `compliant` is always `false` there because
  `no-encryption` fails, and `next_actions` names that call.
- `validate_conformance` description: encrypted documents are described per flavour. It used to
  say "permission-encrypted PDFs (empty user password) are decrypted automatically" for both,
  although only PDF/UA judges the decrypted document.
- **The server `instructions` now fit in 2,033 characters, with the rules first**
  (pdf-agent-stack#66). Grok Build 1.0.104 cuts `instructions` and tool descriptions
  at 2,033 characters (`… [truncated]`). The 0.38.0 `instructions` were 3,186
  characters, and everything after "A \"valid\" verdict without trust_anc…" — the
  trust, revocation and not-performed rules — never reached the model. The rules
  for stating results (veraPDF wording, PAdES as observation, not performed, trust,
  revocation, `null`, advisories, branch on `code`) are now a list near the top;
  even with the "NOT CONFIGURED" notice in front, they end before character 2,033.
- **Every tool description puts its purpose and `Args:` first** (pdf-agent-stack#65,
  #66). Six descriptions are longer than 2,033 characters (after this change:
  `verify_integrity` 6,299, `validate_conformance` 5,025, `evaluate_policy` 4,898,
  `verify_signatures` 4,811, `validate_clauses` 3,761, `detect_pades_level` 2,250), and their `Args:` came after
  the long explanations. The `Args:` section now follows the first paragraph. The
  first sentence of `verify_integrity` now says "integrity" and "tampering" (it began
  "Analyze a PDF for modifications after signing", and neither word of the tool's
  name appeared in its first 2,033 characters); `evaluate_policy`, `validate_clauses`
  and `detect_pades_level` likewise open with the verb of their name. No text was
  removed from the descriptions.
- `tests/unit/registry.test.ts` checks both: the rules are inside the first 2,033
  characters of `instructions` with the not-configured notice in front, and every
  description's first paragraph and `Args:` end before character 2,033.

### Fixed

- `validate_conformance` no longer reports `authoritativeValidation.performed: true` for a
  result that came from the native rule subset (#40, `SPEC-VERIFY-VALIDATE-CONFORMANCE-014`,
  OpenSpec change `fallback-not-authoritative`).
  - **Symptom**: with veraPDF installed, a PDF/UA validation of an encrypted document fell back
    to native in two cases (no key could be derived and no `password` was given; or the
    decrypted copy for veraPDF could not be written), yet the report still said
    `performed: true` with the veraPDF path and version, next to `engine: "native"` and the
    native rule counts.
  - **Cause**: `validatePdfua` set the veraPDF path to null for the fallback but kept the
    status built before it, when veraPDF had been found.
  - **Now**: the status is replaced with `performed: false` and one of two new reasons,
    `encrypted_without_key` or `decrypted_copy_unavailable`, and `notes` says
    `NOT performed` / `cannot certify` the same way as for the other reasons. When veraPDF was
    not installed to begin with, the reason stays `not_installed`.
  - **Why it went unseen**: the tests that cover a found veraPDF never combined it with an
    encrypted document; every encrypted-document test ran with `engine: "native"`.
- The advice `Install veraPDF` now appears only when the reason is `not_installed`. The native
  validators used to end their summary note with it whatever the reason, which told a user
  whose veraPDF was configured, or who had asked for `engine: "native"`, to install something
  they already had. The advice now sits in the not-performed note at the top of `notes`.
- **Reading a file no longer makes a second copy of it** (#51). `parsePdf` read the
  file with `readFile` and then wrote `new Uint8Array(buffer)`, which copies the whole
  content into a new region; `validate_clauses` did the same before opening the
  document. Both now view the `Buffer` in place (`asBytes`, with its `byteOffset` and
  `byteLength`, because a `Buffer` can be a slice of Node's pool). Measured on a
  300 MiB one-page PDF with an uncompressed stream, the peak resident memory of
  `parsePdf` fell from 949 MiB to 649 MiB (the #51 report measured 3,097 → 2,098 MiB
  on 999 MiB). No reader of the bytes assumed `byteOffset` 0: every `.buffer` use in
  `src` and in `@normativepdf/recover` already passes the offset. Responses do not
  change. `tests/unit/read-without-copy.test.ts` checks that the parsed bytes share
  the `readFile` buffer; it fails with the copy put back.
- `verify_integrity`: objects reached from the catalog's `/DSS` are now classified as
  `changeClass: "signature"` with the role `DSS / validation-related data`, whatever their own
  `/Type` or keys say (#42, `SPEC-VERIFY-VERIFY-INTEGRITY-003`, OpenSpec change
  `dss-objects-are-validation-data`). That covers the DSS dictionary, the elements of `/Certs`,
  `/OCSPs` and `/CRLs`, the `/VRI` dictionary, each VRI dictionary, and its `/Cert`, `/OCSP`,
  `/CRL` and `/TS`.
  - **Symptom**: adding a DSS after signing classified the certificate streams (whose only key is
    `/Length`) as `unknown` and the `/Type /VRI` dictionary as `content`. On a P=2 or P=3
    certified document that made `violationAssessment` `violated` (or `indeterminate`), although
    ISO 32000-2 Table 257 does not count an update that only adds a DSS and document timestamps
    as a change.
  - **Cause**: `classifyChange` looked only at each object's own `/Type` and keys. Only the DSS
    dictionary itself, recognised by `/Certs` / `/OCSPs` / `/CRLs`, came out as `signature`.
  - **Now**: each revision's DSS is read through that revision's cross-reference view (the
    catalog named by its trailer `/Root`), including DSS dictionaries stored inside object
    streams, and the objects it reaches are classified by that reference. Objects the DSS does not
    reach are classified as before.
  - **What still cannot be judged**: an object stream's members other than the DSS are still not
    typed, so a catalog written inside an object stream remains `unknown` and keeps the
    assessment `indeterminate`.

## [0.38.0] - 2026-12-19

Minor release. Every tool. Added the capability `argument-names` with
`SPEC-VERIFY-ARGUMENT-NAMES-001` to `-004`, and changed the argument names in the requirements of
`common-output`, `locations` and `verify-signatures`. OpenSpec change `camel-case-arguments`
(#52, pdf-agent-stack#75).

### Changed

- **Argument names are camelCase** (pdf-agent-stack#75): `file_path` → `filePath`,
  `response_format` → `responseFormat`, `check_revocation` → `checkRevocation`,
  `revocation_freshness` → `revocationFreshness`. One-word arguments are unchanged. `tools/list`
  shows only the new names.
  - Why: the family servers used different styles for argument names (pdf-writer-mcp camelCase,
    this server and pdf-reader-mcp snake_case). pdf-reader-mcp makes the same change in 0.39.0.
  - Error details (`detail.argument`) and the keys of `next_actions[].example` now name the new
    arguments, also when the call used an old name.
  - Not changed: the field `file_path` at the top of every JSON response
    (`SPEC-VERIFY-COMMON-OUTPUT-001`). Response field names will be handled together with the
    family's naming rule.

### Deprecated

- **The old names are still accepted in 0.38.0 and will be rejected from 0.39.0.**
  - A call that uses only old names is treated as if the new names were given. The first content
    item is unchanged; one text item is appended at the end of `content` naming the old and new
    names and the version that rejects the old ones, and one line with the tool name and the old
    names is written to stderr.
  - When a new name and its old name are both given with the same value, the call is accepted the
    same way. With different values the call is refused before the file is opened:
    `INVALID_ARGUMENT` (`retryable: true`) with `detail.reason: "CONFLICTING_ARGUMENTS"`,
    `detail.argument` (the new name) and `detail.legacyArgument` (the old name).
  - The tool schemas reject unknown keys and the MCP SDK validates arguments before calling the
    handler, so the old names are moved to the new ones inside the schema's validation step
    (`src/tools/legacy-arguments.ts`, the same as pdf-reader-mcp); the JSON Schema shown by
    `tools/list` is the original one.

## [0.37.0] - 2026-12-14

Minor release. The size limit and the `FILE_TOO_LARGE` response. Added `SPEC-VERIFY-COMMON-ERRORS-006`; changed `-005`. OpenSpec
change `file-size-limit-from-env` (pdf-agent-stack#67).

### Changed

- **The size limit is 200 MiB by default and can be changed** with the environment variable
  `PDF_VERIFY_MAX_FILE_SIZE_MB` (in MiB). Through 0.36.x it was a fixed 100 MiB.
  - What a caller may notice: a PDF between 100 and 200 MiB now gets a result instead of
    `FILE_TOO_LARGE`. Memory use grows with the file — a 199 MiB specimen took 562–899 MiB of
    resident memory (README, "What raising the size limit costs"). To keep the earlier limit, set
    `PDF_VERIFY_MAX_FILE_SIZE_MB=100`.
  - A value that is not a positive number (`abc`, `0`, `-5`, empty) is read as the default.
- **`FILE_TOO_LARGE` has the family's shape** (pdf-agent-stack `docs/specs/06` §2.3):
  - `retryable` is `true` (was `false`) — the limit can be raised.
  - `error` gives the size and the limit in bytes with the rounded MiB figure in parentheses:
    `The file is 209,716,037 bytes (200 MiB), over this server's limit of 104,857,600 bytes
    (100 MiB).` Before: `File too large: 209716037 bytes (limit 104857600)`.
  - `hint` names the environment variable and says the limit is this server's setting, not a
    limit of the PDF format.
  - `detail` has `sizeBytes`, `limitBytes` and `envVar`.
  - `next_actions` has `raise_size_limit`, whose `example.env` holds a value that lets the file
    through.

### Not verified

- Memory use for signed documents, Tagged PDF, validation through veraPDF and documents with
  many pages.

## [0.36.2] - 2026-12-13

Patch release. Dependency update only: **normativepdf 0.10.0 → 0.12.0**, **@normativepdf/recover 0.2.0 → 0.2.1** and
**@shuji-bonji/pdf-constraints 0.7.3 → 0.7.4**. No tool, argument or verdict changes. No OpenSpec
change.

### Changed

- The three are pinned exactly and raised together, so `npm ls normativepdf` shows a single,
  deduped 0.12.0. This makes `readNumberTree` / `readParentTree` (normativepdf 0.11.0 and later)
  usable here, which the parent-tree check of #44 needs. Nothing calls them yet.
- `validate_clauses` reports the version of the package that decided: its `Decided by` line and
  `constraintsVersion` now say 0.7.4. The tables are unchanged (font-embedding v1,
  document-metadata v1, annotation v1).

### Acceptance

- Golden A/B (`scripts/golden.mjs`; `tests/fixtures/generated`, veraPDF-corpus and pdf20examples;
  2,922 specimens × 7 tools = 20,454 calls; only the three dependencies swapped):
  - `--format json`: 12 differences, all in `verify_signatures`, and all 12 are the
    `validationTime.time` of the run (the clock at the moment of the call) and nothing else.
  - `--format markdown`: the same 12 (`Validation time:` line), plus the `Decided by` line of
    `validate_clauses` in every specimen (`0.7.3` → `0.7.4`) and nothing else.
  - No verdict, count or `isError` differs. veraPDF was not installed where this was measured, so
    `validate_conformance` ran its built-in rules on both sides. The `.golden/specimens` and
    `_wout` sets were not at hand; without a specimen that returns `isError`, one of the
    instrument's self-checks (`golden.mjs t3`, "unreadable → readable") could not run.
- The CI list (`check:engines`, `check`, `typecheck`, `build`, `check:public-types`, `test`) and
  `openspec validate --all` / `spec-ids check` pass on Node 22.23.5; 345 tests pass.

## [0.36.1] - 2026-12-12

Proposed version: 0.36.1 (the maintainer decides). Clearer refusal; nothing new is refused and
nothing refused before is now allowed. Changed `SPEC-VERIFY-LOCATIONS-002`. OpenSpec change
`clearer-refusals`.

### Changed

- A relative `file_path` that leads outside the input folders and the output folder through a
  symbolic link inside them is refused with `INVALID_ARGUMENT` (`detail.reason:
  OUTSIDE_LOCATIONS`) instead of `DOC_NOT_FOUND` (`NOT_FOUND_IN_LOCATIONS`). The link target is
  neither checked for existence nor written in the response. `src/services/locations.ts` is the
  same file in pdf-reader-mcp, pdf-verify-mcp and pdf-writer-mcp.

## [0.36.0] - 2026-12-12

Proposed version: 0.36.0 (the maintainer decides). **Breaking: the folders this server may read
must now be set, and trust anchors / trusted OCSP responders are no longer tool arguments.** See
*Migration* below first. OpenSpec change `local-settings` (new capability `locations`,
`SPEC-VERIFY-LOCATIONS-001`–`005`; `SPEC-VERIFY-VERIFY-SIGNATURES-002`–`004`;
`SPEC-VERIFY-COMMON-ERRORS-002`, `004`, `005`).

The folders are set by purpose and shared by pdf-reader-mcp 0.35.0, pdf-verify-mcp 0.36.0 and
pdf-writer-mcp 0.35.0: **input folders** (`PDF_INPUT_DIRS` / `inputDirs`, read only) and **one
output folder** (`PDF_OUTPUT_DIR` / `outputDir`, where pdf-writer-mcp writes). This server reads
from both. The single `allowedDirs` setting of pdf-writer-mcp 0.34.0 is replaced and is **not**
read any more.

### Migration (do this before upgrading)

1. Pick the folders whose PDFs the server should read (input folders), and the folder where
   pdf-writer-mcp writes its results (output folder), if you use it.
2. Either add them to the server's `env` in your MCP client configuration:

   ```json
   "env": {
     "PDF_INPUT_DIRS": "/absolute/path/to/pdf-in",
     "PDF_OUTPUT_DIR": "/absolute/path/to/pdf-out"
   }
   ```

   (separate input folders with `:`, or `;` on Windows), **or**, if you installed the server as a
   plugin (plugin hosts do not pass environment variables), write them to
   `~/.config/pdf-agent-stack/config.json`. The file is shared with pdf-reader-mcp and
   pdf-writer-mcp, so one file configures all three.

   ```json
   {
     "inputDirs": ["/absolute/path/to/pdf-in"],
     "outputDir": "/absolute/path/to/pdf-out",
     "trustAnchors": ["/absolute/path/to/anchors"],
     "trustedOcspResponders": ["/absolute/path/to/responder.pem"],
     "privateHosts": ["ocsp.intra.example"]
   }
   ```

   If you wrote `allowedDirs` for pdf-writer-mcp 0.34.0, move those folders to `inputDirs` (read)
   and `outputDir` (write) and delete `allowedDirs`. It is not reinterpreted; while it is still
   there, the server prints a warning on stderr.
3. If you passed `trust_anchors` or `trusted_ocsp_responders` in tool calls, move those paths to
   `PDF_VERIFY_TRUST_ANCHORS` / `PDF_VERIFY_TRUSTED_OCSP_RESPONDERS` or to `trustAnchors` /
   `trustedOcspResponders` in the config file. A single folder in `PDF_VERIFY_TRUST_ANCHORS` works
   as before.
4. If `check_revocation: "online"` must reach an OCSP responder or CRL distribution point on your
   own network, list its host in `PDF_VERIFY_PRIVATE_HOSTS` (comma-separated) or `privateHosts`.
5. Restart the client. The server's stderr names the folders and how many trust anchors it loaded;
   without a folder setting it prints a banner and `initialize` returns instructions that start
   with `IMPORTANT — NOT CONFIGURED`.

### Security

- **A trust decision could be changed by a tool argument.** Up to 0.35.1, `verify_signatures` and
  `evaluate_policy` accepted `trust_anchors` and `trusted_ocsp_responders`. An LLM steered by a
  document could pass the path of an attacker's CA certificate and have the attacker's signature
  reported as `trusted` (and `evaluate_policy` return `trust_and_use`), or have an attacker's OCSP
  responder accepted. Both arguments are removed; the values are read from the environment or the
  config file only.
- **Online revocation checks connected to any address written in the PDF.** With
  `check_revocation: "online"`, the OCSP, CRL and caIssuers URLs come from certificates embedded in
  the PDF, so whoever made the PDF chose them. Up to 0.35.1 they were fetched with no check and
  redirects were followed, so a crafted PDF could make the server send GET and POST requests to
  loopback, private networks or cloud metadata addresses, and responses were read without a size
  limit. Now every resolved address (and every redirect target) is checked against the IANA
  special-purpose registries at connection time, using the same table as pdf-reader-mcp 0.34.0's
  `read_url`; non-public destinations are not contacted and that source reports `unknown` with
  `not a public address` in `detail`. Responses are read up to `PDF_VERIFY_MAX_REVOCATION_BYTES`
  (default 32 MiB).
- **`file_path` accepted any path.** The 7 tools now read only inside the input folders and the
  output folder. The real path (symbolic links resolved) must be one of those folders or inside
  one; a sibling folder that only shares a name prefix is outside. Outside paths are refused before
  the file is opened or its existence checked, so the response no longer tells whether a file
  exists there.

### Added

- `PDF_INPUT_DIRS` / `inputDirs` and `PDF_OUTPUT_DIR` / `outputDir` (at least one is required),
  `PDF_VERIFY_TRUSTED_OCSP_RESPONDERS` / `trustedOcspResponders`, `trustAnchors`,
  `PDF_VERIFY_PRIVATE_HOSTS` / `privateHosts`, `PDF_VERIFY_MAX_REVOCATION_BYTES`. The config file
  is `$XDG_CONFIG_HOME/pdf-agent-stack/config.json` (`~/.config` by default;
  `PDF_AGENT_STACK_CONFIG` points elsewhere); the environment variable wins; the file is read on
  every call.
- `file_path` may be relative. It is looked up in each input folder and in the output folder:
  one match is read (the response's `file_path` is the resolved absolute path); several matches
  are refused with `detail.reason: "AMBIGUOUS_PATH"` and `detail.candidates`; no match is
  `DOC_NOT_FOUND` with `detail.reason: "NOT_FOUND_IN_LOCATIONS"`. A relative path with `..` is
  refused.
- Refusals are `INVALID_ARGUMENT` with `detail.reason` `OUTSIDE_LOCATIONS` (or
  `LOCATIONS_NOT_SET`, with `detail.configPath`), `detail.argument` (`file_path`), `detail.path`
  as given, `detail.inputDirs` and `detail.outputDir`.
- Startup notes on stderr (input and output folders, loaded trust anchors and responders, a
  warning when `allowedDirs` or `PDF_WRITER_ALLOWED_DIRS` is still set) and an
  `IMPORTANT — NOT CONFIGURED` notice at the top of the `initialize` instructions.
- `SECURITY.md`. Dependency `undici` 7.30.5.

### Changed

- `engines.node` is `>=20.18.1` (was `>=20`), the minimum `undici` 7 supports.
- `PDF_VERIFY_TRUST_ANCHORS` accepts several folders and files separated by the OS path delimiter.
- A relative `file_path` used to be refused with `INVALID_ARGUMENT`; it is now resolved as above.

### Removed

- The `trust_anchors` and `trusted_ocsp_responders` arguments of `verify_signatures` and
  `evaluate_policy`.

## [0.35.1] - 2026-12-05

Proposed version: 0.35.1 (the maintainer decides). Dependency update only:
**normativepdf 0.9.1 → 0.10.0**, **@normativepdf/recover 0.1.3 → 0.2.0** and
**@shuji-bonji/pdf-constraints 0.7.2 → 0.7.3**. The tools, their schemas and their verdicts are
unchanged.

### Changed

- **normativepdf 0.10.0** adds a byte source (`ByteSource`) that the parser and the xref readers
  accept in place of a `Uint8Array`. This server still reads every input into a `Uint8Array`.
- **@normativepdf/recover 0.2.0**: `openDocument` and `walkXrefChain` (used by the revision diff
  in `verify_integrity`) try the trailing `startxref` first and gather every `startxref` only
  when the chain stops. What `walkXrefChain` returns — the sections, `stop`,
  `newestSectionUnreadable`, `truncated`, `linearized`, `continuedPastStop` — is the same as in
  0.1.3.
- **@shuji-bonji/pdf-constraints 0.7.3** carries the same two versions, so `npm ls normativepdf`
  shows a single, deduped 0.10.0. Its tables and verdicts are unchanged. The Markdown body of
  `validate_clauses` names it ("Decided by: @shuji-bonji/pdf-constraints 0.7.3").

### Acceptance

- Golden A/B (`scripts/golden.mjs`, 2,955 specimens × 7 tools, JSON and Markdown, same `dist/`,
  only the three dependencies swapped): no verdict, observation or error changed. The only
  differences are the `validationTime` of `verify_signatures` (the clock at the time of the run;
  17 files) and, in Markdown, the constraints version in the "Decided by" line of
  `validate_clauses` (2,953 files). Every differing file was compared in full after replacing
  those two values, and none differed further.
- The CI list (`check:engines`, `check`, `typecheck`, tests on Node 22 and Node 20, `build`,
  `check:public-types`) passes; 317 tests pass.

## [0.35.0] - 2026-11-06

Proposed version: 0.35.0 (the maintainer decides). OpenSpec changes
`revision-diff-reads-past-contents` (SPEC-VERIFY-VERIFY-INTEGRITY-001–002, new capability),
`signature-count-and-file-path` (SPEC-VERIFY-COMMON-OUTPUT-001–002, new capability) and
`unauthenticated-encrypted-document` (SPEC-VERIFY-VALIDATE-CONFORMANCE-010 modified, -016;
SPEC-VERIFY-COMMON-ERRORS-001 modified; SPEC-VERIFY-EVALUATE-POLICY-001–002 and
SPEC-VERIFY-VERIFY-SIGNATURES-001, new capabilities; SPEC-VERIFY-COMMON-OUTPUT-003).

### Changed (breaking)

- **`signatureCount` no longer counts document timestamps in `verify_integrity`** (#34, F-17).
  It now means the same in every tool: signed signature dictionaries other than
  `/Type /DocTimeStamp`. Document timestamps are counted in the new `documentTimestampCount`,
  in `verify_integrity` and in `evaluate_policy` `facts`. A file with one signature and one
  document timestamp used to report `signatureCount: 2` from `verify_integrity` and `1` from
  `evaluate_policy`; both now report `1`, with `documentTimestampCount: 1`.
- **An encrypted document whose key cannot be derived is no longer reported as unsigned or as
  failing PDF/A rules it could not read** (#31, F-02, F-03). Without a `password`:
  - `validate_conformance` (PDF/A) returns `ENCRYPTED_PDF` (`retryable: true`) whatever the
    engine. 0.34.0 returned the error only when veraPDF was present, and otherwise listed
    "no pdfaid in XMP" and "no OutputIntent" as violations. The error carries
    `next_actions: [{ action: "validate_conformance", example: { file_path, password } }]`.
    PDF/UA validation is unchanged (structure rules are reported as not checked).
  - `verify_signatures` returns `signatures: null` with a `note`, not `[]`.
  - `evaluate_policy` returns `facts.signatures`, `facts.signatureCount` and
    `facts.documentTimestampCount` as `null` with `facts.note`. `POL-CAUTION-UNSIGNED` and
    `POL-REVIEW-UNSIGNED-REQUIRED` no longer fire; the new rule
    `POL-REVIEW-SIGNATURES-NOT-READ` (`human_review_required`) fires instead, so the verdict
    moves from `use_with_caution` to `human_review_required`.
  - `verify_integrity` returns `signatureCount` and `documentTimestampCount` as `null`.

### Added

- **Every successful response starts with `file_path`**, the path as received (#34, F-29), so
  answers to calls made side by side can be matched to their inputs. Markdown shows it as
  `File: <path>` under the heading. Error bodies are unchanged.
- Error bodies may carry `next_actions` (`action`, `reason`, `example`), as in pdf-reader-mcp
  and pdf-writer-mcp. Only the `ENCRYPTED_PDF` above uses it.

### Fixed

- **`verify_integrity` reads `/Type` after a long `/Contents`** (#33, F-24). The revision diff
  scanned only the first 4,096 bytes of a changed object, so a signature dictionary that
  wrote its `/Contents` hex string before `/Type` came out as `type: null`,
  `changeClass: "unknown"`, and a lawful signature added to a P=2 / P=3 certified document
  was assessed `indeterminate`. The scan now skips strings and reads until the dictionary
  closes (capped at 1 MiB). An untyped dictionary with `/Filter`, `/ByteRange` and
  `/Contents` is read as a signature dictionary (ISO 32000-2 Table 255: `Type` is optional
  with the default `Sig`).
- `openspec/changes/remove-legacy-error-names/` (left behind on `main` after the 0.34.0 archive)
  is removed; `npx openspec validate --all` failed on it.

## [0.34.0] - 2026-11-05

Target version: 0.34.0. OpenSpec change `remove-legacy-error-names`
(SPEC-VERIFY-COMMON-ERRORS-001 modified, -006 removed).

### Removed (breaking for callers that still read the 0.32.x names)

- **The transition fields of 0.33.x are gone** (pdf-agent-stack#48). Error bodies no longer
  carry `message` (same as `error`), `suggestion` (same as `hint`) or `detail.legacyCode` (the
  0.32.x code). `detail` is present only when there is something to say — the `detail.reason`
  of `INVALID_ARGUMENT`. Read `error`, `hint` and `code`: `FILE_NOT_FOUND` → `DOC_NOT_FOUND`,
  `PARSE_FAILED` → `INVALID_PDF`, `MISSING_PATH` / `RELATIVE_PATH` / `NOT_A_FILE` /
  `INVALID_FLAVOUR` → `INVALID_ARGUMENT` with the old name in `detail.reason`. The receiving
  Skills already read the new names (pdf-trust v0.8.4, pdf-publish v0.7.2). The
  `StructuredError` type loses the three fields and its `detail` becomes optional;
  `PdfVerifyError.legacyCode` is removed.

## [0.33.0] - 2026-11-05

### Changed (breaking for callers that branch on error codes)

- **Error responses now use the PDF family shape and vocabulary** (#37, pdf-agent-stack#48,
  `docs/specs/06` §2.3; SPEC-VERIFY-COMMON-ERRORS-001–006). The body of an `isError: true`
  result is `{ error, code, retryable, hint?, detail }`: `error` is the English sentence that
  used to be `message`, `hint` is what used to be `suggestion`, and `retryable` is always
  present, with one value per `code`.
  - `FILE_NOT_FOUND` → `DOC_NOT_FOUND`
  - `PARSE_FAILED` → `INVALID_PDF` (still a finding about the file, not a server failure; the
    hint is unchanged)
  - `MISSING_PATH`, `RELATIVE_PATH`, `NOT_A_FILE`, `INVALID_FLAVOUR` → `INVALID_ARGUMENT`, with
    the old name in `detail.reason`
  - `ENCRYPTED_PDF`, `FILE_TOO_LARGE`, `INTERNAL_ERROR` and the verify-specific codes
    (`INVALID_BYTE_RANGE`, `WRONG_PASSWORD`, `VERAPDF_NOT_FOUND`, `VERAPDF_NOT_AVAILABLE`,
    `VERAPDF_NO_RESULT`) keep their names.
- **Transition.** For this minor only, every error also carries `detail.legacyCode` (the code
  0.32.x returned for the same case), `message` (same as `error`) and `suggestion` (same as
  `hint`). The next minor removes them. pdf-trust-skill 0.8.4 reads both the old and the new
  names.

### Fixed

- **`validate_clauses` no longer reports a missing file as a structural violation** (#32). It
  returned `PARSE_FAILED` with a hint telling the caller to record a structural violation. It now
  checks the path the same way as the other six tools before opening the file, so a missing path
  is `DOC_NOT_FOUND`, a relative path is `INVALID_ARGUMENT`, and an oversized file is
  `FILE_TOO_LARGE`.

### Unchanged

- `tools/list` (the responses of 0.32.2 and this build, taken over stdio, are identical).
- Successful output: only the error body and the path check at the start of `validate_clauses`
  changed. The golden A/B over the corpus was not rerun for this change.
- Which inputs fail (apart from `validate_clauses` above), and the wording of `error` and `hint`.
- Input that the MCP SDK rejects before the handler runs (an undeclared key, for example) still
  carries the SDK's own message (§2.11).

## [0.32.2] - 2026-11-03

### Changed

- **Dependencies: normativepdf 0.9.0 → 0.9.1, @normativepdf/recover 0.1.2 → 0.1.3,
  @shuji-bonji/pdf-constraints 0.6.1 → 0.7.2.** No tool changes its inputs, its verdicts or
  its JSON. The only visible change is the version that `validate_clauses` names in its
  Markdown (`Decided by: @shuji-bonji/pdf-constraints 0.7.2 …`) and in `constraintsVersion`.
  - normativepdf 0.9.1 decodes a UTF-16 surrogate that is not part of a pair as U+FFFD when it
    reads a text string (§7.9.2.2). recover 0.1.3 carries the same normativepdf, so the three
    packages now share one copy (`npm ls normativepdf` shows a single, deduped 0.9.1). With
    only normativepdf raised, recover 0.1.2 would have kept 0.9.0 next to it.
  - pdf-constraints 0.7.0–0.7.2 changed the CLI's exit code (2 when nothing was decided) and its
    own dependencies. The library API and the report that `validate_clauses` reads are unchanged.

  Acceptance (golden A/B, `scripts/golden.mjs`, 2,955 specimens × 7 tools = 20,685 calls, same
  `dist/`, only the three dependencies swapped), both `--format json` and `--format markdown`:
  after normalising two things — the pdf-constraints version in the Markdown and the validation
  time (`validationTime.time`, `source: current_time`, which is the moment of the call) — **0
  differences remain**. Of the 31,429 strings in the corpus none contains an unpaired surrogate,
  so the corpus does not exercise the normativepdf change itself.

## [0.32.1] - 2026-11-02

### Documentation

- **`validate_conformance` now names both error codes for `engine: "verapdf"`.** When
  veraPDF cannot be used the call fails rather than falling back to native, with
  `VERAPDF_NOT_AVAILABLE` when `PDF_VERIFY_VERAPDF` is set but unusable (already described)
  and **`VERAPDF_NOT_FOUND`** when veraPDF is in none of `PDF_VERIFY_VERAPDF`, PATH or the
  well-known install locations (returned since 0.13.0, but not in the tool description).
  The codes, messages and hints are unchanged; only the `tools/list` description text
  changed. Specified as `SPEC-VERIFY-VALIDATE-CONFORMANCE-013`.

### Tests

- The `VERAPDF_NOT_FOUND` test no longer returns early on a machine that has veraPDF. It
  empties `PDF_VERIFY_VERAPDF`, PATH and the well-known locations (via the new internal
  `setWellKnownPathsForTesting`, not exported from the package) and checks the error
  `code`, not just the message.

## [0.32.0]　- 2026-11-02

### Fixed

- **Installing veraPDF into a running server is now seen on the next call** (#24). The
  lookup result was remembered for the life of the process — `not_installed` and
  `configured_path_unusable` included — so after putting `verapdf` on PATH (or fixing
  `PDF_VERIFY_VERAPDF`) `validate_conformance` kept running the native subset and kept
  reporting `reason: "not_installed"` with `detail: "… no executable is on PATH"`, a
  statement about the PATH at the first call presented as one about now. MCP hosts keep one
  server process for the whole conversation, so this lasted until a restart.
  - Only a lookup that **found** veraPDF is remembered now, together with the env value it
    answered and the executable's size and modification time (one `stat` per call). A miss,
    a changed file or a removed file is looked up again (one `which` and a few `access`
    calls).
  - The version read from `verapdf --version` is keyed on the same fingerprint. Upgrading
    veraPDF keeps the path (`/opt/homebrew/bin/verapdf`) but changes the file it resolves
    to; the report no longer carries the old build as the provenance of a verdict the new
    build made.
  - Measured on 0.31.0 (npm): veraPDF missing → put on PATH while running → call again
    still said `not_installed`; with this change the second call finds it, as a restart did.

### Changed

- `scripts/sync-plugin-version.mjs` (run by the `npm version` hook) now also keeps
  `server.json` — the MCP Registry manifest — at the package version, in both places it
  appears (`version` and `packages[].version`), and `--check` reports either file when it
  drifts. Without this, `mcp-publisher publish` fails with "cannot publish duplicate
  version" after a release, as happened to pdf-spec-mcp 0.6.2 on 2026-10-13. No change to
  the server's behaviour.

## [0.31.0]　- 2026-10-12

**PDF/A の XMP 拡張スキーマ違反の原因を、名前空間で名指しするようになった（#23）。**
`identify_conformance` の出力に `xmpNamespaces` が増えるので 0.31.0。

### Added

- **`validate_conformance`（veraPDF 経路）: 拡張スキーマ違反の `detail` に名前空間を書く。** veraPDF は
  ISO 19005-2/-3/-4 6.6.2.3.x（19005-1 は 6.7.8）の違反を「not predefined, or not defined in any
  XMP extension schema」としか言わず、どのプロパティかは check の context
  （`Properties[n](<namespace> - <prefix:name>)`）にしか無い。これを読んで `detail` に
  「Properties whose schema is neither predefined nor described in the packet: <namespace>
  (<properties>) — <known name>: <note>」と書く。W3C TDMRep（`http://www.w3.org/ns/tdmrep/`、
  Report の EPUB 節の綴り `…tdmrep#` も）と pdfuaid は名前と対処を添える。
- **`identify_conformance`: `xmpNamespaces`。** パケットが宣言する全名前空間を、`predefined`
  （XMP 仕様 / ISO 19005 が定義）・`describedByExtensionSchema`（`pdfaSchema:namespaceURI` が
  名指ししている）・`known`（この family が何か言える）の印付きで返す。PDF/A を宣言していて
  未定義・未記述の名前空間があれば、note にその URI を書く（宣言の観測であって判定ではない、と明記）。
- **`evaluate_policy`: advisory に原因名。** 長期保存プロファイルで PDF/A 違反の advisory が出るとき、
  拡張スキーマ違反の `detail` を advisory にも繰り返す。判定は変わらない。
- `evaluate_policy` / `identify_conformance` のツール説明文に、0.30.0 の `facts.content`・2 ルールと
  今回の項目を書いた（0.30.0 では説明文を更新していなかったので、サイトの自動生成リファレンスに
  出ていなかった）。
- 実測（veraPDF 1.28.2・2026-10-12）: TDMRep 付き・拡張スキーマ無しの PDF/A-3B は 6.6.2.3.1 test1・
  test2 が `tdm:reservation` / `tdm:policy` で落ちる。`pdfaExtension:schemas` に tdmrep の記述
  （reservation: Integer / policy: URL、category external）を足すと XMP の違反は出ない。
  この 2 つの報告を `tests/fixtures/verapdf/` に保存し、CI（veraPDF 無し）はそれで解析を試験する。
- `parseVeraPdfReport` を `runVeraPdf` から分離（保存した報告で試験するため）。

### 依然できないこと

- native 経路は XMP 拡張スキーマを検査しない（パケット全体の走査は veraPDF に委ねる）。
- 拡張スキーマを補う側は pdf-writer-mcp（shuji-bonji/pdf-writer-mcp#4）。verify は書かない。

## [0.30.0]　- 2026-10-12

**`evaluate_policy` が、文書が持っている「動くもの」と「途中のもの」を数えて判定に使うようになった（#20, #21）。**
出力の項目（`facts.content`）とルールが増えるので 0.30.0。

### Added

- **`facts.content` — content inventory.** ISO 32000-2 §12.8.7 Table 264（legal content
  attestations）の数え方で、`JavaScriptActions`・`LaunchActions`・`URIActions`・
  `GoToRemoteActions`（GoToR / GoToE）・`HideAnnotationActions`・`MovieActions`・`SoundActions` と、
  表には無い `SubmitFormActions`（SubmitForm / ImportData）を数える。あわせて `/JS` の総バイト数、
  URI のホスト（32 件まで）、カタログの `/OpenAction` / `/AA` の有無、注釈の数、`/Subtype /Redact`
  注釈の残存数（`/OverlayText` / `/RO` 付きの数も）、埋め込みファイルの数、歩いたオブジェクト数と
  読めなかった数を出す。入れ子の直接辞書・配列も歩くので、リンクに直書きされた `/A` も数に入る。
  PDF/A の `no-javascript` / `no-prohibited-actions` 規則は PDF/A を検査するときしか走らず、普通の
  PDF については何も言っていなかった。
- **`POL-CAUTION-REDACT-PENDING`（#20）** — Redact 注釈が 1 本以上残っていれば `use_with_caution`。
  §12.5.6.23 により、適用済みの黒塗りは注釈を残さない。残っているなら、注釈が示す内容はファイルから
  取り除かれておらず、取り出せる。理由文に本数と、overlay が用意されていた本数を書く。
  medical プロファイルでは他の caution と同じく `human_review_required` に上がる。
- **`POL-CAUTION-ACTIVE-CONTENT`（#21）** — ECMAScript・Launch・リモート Go-To・SubmitForm/ImportData
  のどれかがあれば `use_with_caution`。理由文に種類ごとの件数と条文番号、`/OpenAction` / `/AA` が
  あれば「開いたときに走る」と書く。URI アクションは判定を変えず、件数とホストを advisory に出す。
- advisory: 目録が取れなかったときは「数えていない（0 ではない）」、読めなかったオブジェクトが
  あれば「数は下限」と書く。

### 依然できないこと

- Table 264 の AlternateImages・ExternalStreams・TrueTypeFonts・ExternalRefXobjects・
  ExternalOPIdicts・NonEmbeddedFonts・DevDepGS_* は数えていない。
- スクリプトの中身は読まない。「何をするか」は言えず、「ある」「何バイトある」までを言う。
- Redact 注釈が覆っている内容は取り出さない（露出の経路を増やさない）。

## [0.29.0]　- 2026-09-18

**JSON の応答を文字数で切らなくなった（#18）。** ほかに golden.mjs の落ち（#17）と
`evaluate_policy` の `openWorldHint`（#19）を直した。出力の項目が増えるので 0.29.0。

### Changed

- **`response_format: "json"` は文字数で切らない（#18）。** 0.28.0 までは全ツールが本文を
  25,000 文字で切っていて、JSON が構造の途中で切れ、`isError: false` のまま `JSON.parse`
  できない本文が届いていた（esig/dss の `51sigs.pdf` で 3 ツール、`lt-short.pdf` で 2 ツール）。
  JSON の大きさは、配列ごとの件数上限で抑える。切ったときは配列の隣に
  `{ returned, total }` を出す（先頭から残す）。

  | ツール                 | 配列               | 上限           | 切ったときの印              | 上限の先                                 |
  | ---------------------- | ------------------ | -------------- | --------------------------- | ---------------------------------------- |
  | `verify_signatures`    | `signatures`       | 32             | `signaturesTruncated`       | **検証しない**（重いため）               |
  | `evaluate_policy`      | `facts.signatures` | 32             | `facts.signaturesTruncated` | **全件検証して判定**。一覧だけ切る       |
  | `detect_pades_level`   | `levels`           | 32             | `levelsTruncated`           | 一覧だけ切る                             |
  | `verify_integrity`     | `revisions`        | 32（新しい順） | `revisionsTruncated`        | `revisionCount` / `revisionChain` は全件 |
  | `validate_conformance` | `violations`       | 200            | `violationsTruncated`       | `compliant` / `failedRules` は全件       |
  | `validate_clauses`     | `results`          | 200            | `resultsTruncated`          | `violations` / `notDecided` は全件       |

  上限の根拠: 検体 209 件で署名は最大 6 件（51 件は検証器のテスト用）、署名 1 件の報告は
  約 2,000 字なので、32 件で 100 KB を超えない。

- **markdown の上限を 25,000 → 50,000 文字にした。** 切ったときの印に
  「use response_format: "json" for the complete report」を添える。
- **`evaluate_policy` の `openWorldHint` を `true` にした（#19）。** `check_revocation: "online"`
  で OCSP / CRL / AIA に問い合わせるので、`verify_signatures` と同じ。`registry.test.ts` は
  手書きの表ではなく「`check_revocation` を受け取るか」から期待値を導くようにした。

### Fixed

- **`scripts/golden.mjs` が `validate_conformance` の `skippedRules`（数値）を配列として読み、
  `take` が落ちていた（#17）。** 数値のまま凍結する。既存のゴールデンとの diff では
  `validate_conformance.kept.skipped` が `[]` → `0` で全件差になる（判定の差ではない）。

### 実測

検体 209 件で 0.28.0 と A/B。判定（verdict・trust・revocation・compliant・byStatus）が
動いた検体は 0。差は次の 3 種類だけ。

- `validate_conformance` 207 件: `skipped` の形（#17）
- 0.28.0 で JSON が切れて読めなかった 24 応答が読めるようになった
  （`51sigs.pdf` / `lt-short.pdf` / `DSS-2601.pdf` / `pades-signed-filled-form.pdf` など）
- 上限に達した一覧: `verify_signatures` 1 件、`verify_integrity` 2 件、`validate_clauses` 10 件
  （`pades-signed-filled-form.pdf` は `results` 16,981 件）

単体 238 件（Node 20 / 22）・`check`・`typecheck`・`build`・`check:public-types` は緑。

### まだできないこと

- 件数上限は定数で、引数からは変えられない
- `verify_signatures` で 33 件目以降の署名を個別に見る手段は無い（`evaluate_policy` の判定に
  含まれるだけ）

## [0.28.0]　- 2026-09-17

**失効情報の鮮度と、失効情報に署名した証明書を確かめるようにした（#16）。**
`verify_signatures` と `evaluate_policy` に引数を 2 つ足した。

### Added

- **引数 `revocation_freshness`（秒、既定 86400）。** CRL / OCSP 応答の `thisUpdate` が、
  検証時刻からこの秒数より前なら `good` の根拠にしない（`unknown`、`detail` に「too old」）。
  `0` にすると、検証時刻以降に発行された失効情報だけを使う。失効（`revoked`）の判定には
  効かない（失効の記録は古くなっても正しい）。
- **引数 `trusted_ocsp_responders`（証明書ファイルのパス配列）。** RFC 6960 §4.2.2.2 の
  「ローカルに設定した信頼できる応答者」。指定した証明書で署名された OCSP 応答は、
  発行 CA との関係を問わず検証済みとする。
- **`trust.chainRevocation`。** 経路上の中間 CA ごとの失効確認の結果
  （`subject`・`status`・`source`・`origin`・`revocationTime`・`thisUpdate`・`nextUpdate`・`detail`）。
  `check_revocation: "online"` では中間 CA の OCSP / CRL にも問い合わせる。
  トラストアンカーが無い、経路が組めない、`check_revocation: "none"` のときは `null`。
- **`revocation.thisUpdate` / `revocation.nextUpdate`。** 判定に使った失効情報の発行時刻と次回更新時刻。

### Changed

- **失効情報に署名した証明書の確認。**
  - CRL：発行者証明書が CRL の `thisUpdate` の時点で有効期間内でなければ `unknown`
  - OCSP の委任応答者：`producedAt` の時点で有効期間内でなければ `unknown`。
    `id-pkix-ocsp-nocheck` 拡張が無い委任応答者は、その証明書自体の失効も確かめ、
    `producedAt` 以前に失効していれば応答を使わない（確認できなかったときは使う）
- **`check_revocation: "none"` では中間 CA の失効も確かめない。** 0.27.0 では
  `none` でも埋め込みデータで中間 CA を確かめていた。

### 実測

公開検体 209 件（0.27.0 のときの 61 件に、esig/dss の PAdES 検証用 PDF 140 件と
normativepdf コーパスの署名付き 8 件を足した）で 0.27.0 と A/B。判定が動いたのは 3 署名で、
予測（24 時間を超える失効情報だけで `good` になっていた署名）と一致した。

| 検体                                              | 0.27.0 | 0.28.0    | 理由                                                                                                |
| ------------------------------------------------- | ------ | --------- | --------------------------------------------------------------------------------------------------- |
| `dss-2058-QC-LTA-test.pdf` の 2 番目の署名        | `good` | `unknown` | CRL が検証時刻の約 26 時間前                                                                        |
| `pades-ocsp-archiveCutOff-invalid.pdf` Signature3 | `good` | `unknown` | `nextUpdate` の無い OCSP 応答が現在時刻の約 15 か月前                                               |
| `selfmade-pades-crl.pdf` Sig1                     | `good` | `unknown` | CRL が署名タイムスタンプの約 46 時間前。pdf-agent-stack のサイトが `trust_and_use` の例に使っている |

残りの差は、項目の追加（`chainRevocation`・`thisUpdate`・`nextUpdate`）、`detail` の文言、
現在時刻で検証した署名の `validationTime` だった。

`good` になっていた 82 署名の内訳（`thisUpdate` と検証時刻の差）：検証時刻以降 51、
1 時間以内 17、1〜24 時間 11、24 時間超 3。既定の 24 時間はこの分布から決めた。

単体 233 件（Node 20 / 22）・`check`・`typecheck`・`build`・`check:public-types` は緑。

### まだできないこと

- 中間 CA の失効情報に署名した証明書の、さらに上の確認（深さ 2 で打ち切る）
- 鮮度の許容幅を、失効情報の種類（CRL / OCSP）ごとに分けること
- OCSP の `archiveCutoff` 拡張（RFC 6960 §4.4.4）を読むこと

## [0.27.0]　- 2026-09-17

**失効と検証時刻の扱いを ISO 32000-2 §12.8.3.4.5・§12.8.3.4.6 に合わせた。**
`verify_signatures` と `evaluate_policy` の判定が変わる（#12 / #13 / #14 / #15）。

### Changed

- **検証時刻（#12）。** 証明書の有効期間と失効の判定に使う時刻を、次の順で選ぶ。
  検証できた署名タイムスタンプの `genTime` → この署名を覆う文書タイムスタンプのうち
  最も早い `genTime` → 現在時刻。CMS の `signingTime` 属性は署名者が書く値なので
  使わない（出力の `cms.signingTimeAttribute` には残る）。トラストアンカーを渡したときは、
  TSA の証明書チェーンが `trusted` のタイムスタンプだけを使う。
  選んだ時刻は各署名の `validationTime`（`{ time, source }`）に出る。
  タイムスタンプが無く、証明書がすでに期限切れの署名は `trust: untrusted` になる
  （`verdict` は変わらない）。

- **失効した署名者証明書（#13）。** これまでは `revoked` なら常に `verdict: invalid` だった。
  - タイムスタンプが失効日時より前を証明している →
    `revocation.status: revoked_after_validation_time`、`verdict` は変わらない
  - それ以外（タイムスタンプが無い、失効日時より後、失効日時が読めない）→
    `revocation.status: revoked`、`verdict: indeterminate`
    （ETSI EN 319 102-1 の REVOKED_NO_POE と同じ扱い。タイムスタンプは署名時刻の
    上限しか示さないので、「失効後に署名した」とは言えない。`invalid` は主張しない）
  - `revocation.revocationTime` を追加した

- **署名を検証できない失効情報は `unknown`（#13）。** CRL は発行者証明書で署名を検証する。
  発行者証明書が無いときも、これまでのように状態を返さず `unknown` にする。
  OCSP 応答は応答者の署名を検証する（応答者が発行 CA 自身、または発行 CA が署名し
  `id-kp-OCSPSigning` を持つ委任応答者であること。RFC 6960 §4.2.2.2）。
  検証できなかったデータが「失効」と言っていて、別の検証済みデータが `good` を返したときは、
  `detail` にその旨を残す。

- **期限切れの失効情報は `good` の根拠にしない（#13）。** CRL / OCSP の `nextUpdate` が
  検証時刻より前なら `unknown`。`thisUpdate` と検証時刻の前後関係はまだ見ていない（#16）。

- **中間 CA の失効確認を pkijs のチェーン検証から外した。** pkijs は失効日時を見ずに
  「失効」と判定し、どれかの証明書に失効情報が無いとチェーン全体を不合格にしていた。
  チェーンの構築と有効期間の確認は pkijs に任せ、中間 CA の失効は署名者と同じ規則で
  このサーバが確認する（埋め込みデータのみ）。失効情報が無いことを理由に `untrusted`
  にはしなくなった。

- **`check_revocation: "none"` で `revocation.status: not_checked` を返す（#14）。**
  これまでは `revocation: null` で、ツール説明に書いてある `not_checked` は一度も出ていなかった。

- **`evaluate_policy`：`POL-CAUTION-REVOKED-AFTER-SIGNING` を追加。**
  `revoked_after_validation_time` の署名は `use_with_caution`。`revoked` は従来どおり
  `POL-REJECT-REVOKED`（`verdict` が `indeterminate` になるので `POL-REVIEW-INDETERMINATE` も出る）。

### Added

- **CMS 署名属性 `adbe-revocationInfoArchival` の CRL / OCSP 応答を読む（#15）。**
  DSS が無く、この属性に失効情報を持つ署名は、`embedded` のまま判定できる。
- **`revocation.origin`**：埋め込み失効情報の置き場所
  （`dss` / `cms_signed_data` / `cms_revocation_info_archival`）。`source` の値は変えていない。
  `detail` の「(DSS/CMS)」も実際の置き場所に直した（OCSP は DSS からしか読んでいなかった）。

### Fixed

- **`detect_pades_level` の「DSS の失効情報が署名者を覆うか」が、CMS の CRL も数えていた（#15）。**
  DSS に署名者の失効情報が無くても B-LT と判定されることがあった。DSS の中身だけで判定する。

### 実測

公開検体 61 件（`.golden/specimens`・`tests/fixtures/generated`・pdf-agent-stack の
`docs/specimens`・`docs/training/specimens-signed`）で 0.26.1 と A/B。
判定（`kept`）が動いたのは `dss-pades-5sigs-doctimestamp.pdf` の 1 件だけで、残り 35 件は
項目の追加と `detail` の文言だった。

- Signature1：`invalid / revoked` → `valid / good`。`revoked` の根拠だった DSS の OCSP 応答は、
  署名者の発行 CA（SNCA2）ではなく別の CA（SNCA3）が発行した応答者の署名で、
  RFC 6960 の委任の条件を満たさない。しかも失効日時（2011-12-31）は署名タイムスタンプ
  （2011-05-05）より後。`evaluate_policy` は `reject` → `use_with_caution`
- Signature3・4：`good` → `unknown`。検証時刻は文書タイムスタンプ（2019-12-05）で、
  DSS の CRL の `nextUpdate`（2019-09-01）はそれより前

単体 222 件（Node 20 / 22）・`check`・`typecheck`・`build`・`check:public-types` は緑。

### まだできないこと

- `thisUpdate` と検証時刻の前後関係（署名直前に取得した OCSP 応答をどこまで許すか）— #16
- 中間 CA の失効を `online` で問い合わせること、`revocation` に中間 CA の結果を出すこと
- 失効情報の署名者（CRL 発行者・OCSP 応答者）の証明書自体の失効確認

## [0.26.1] - 2026-09-16

**暗号化文書の PDF/A + veraPDF が `INTERNAL_ERROR` を出さなくなった。**
Grok Build UC10（官報、`validate_conformance` flavour=`pdfa-3b`）で、veraPDF が
空の報告を返し、素の `Error`（`veraPDF report contains no validation result`）が
`INTERNAL_ERROR` になっていた。

### Fixed

- **`validate_conformance` の PDF/A + veraPDF は、`/Encrypt` があるファイルを
  veraPDF に渡さない。** 応答は `ENCRYPTED_PDF`。PDF/A は暗号化そのものが規格外
  （ISO 19005-1, 6.1.3）。復号写しを採点すると別ファイルの判定になるので、
  PDF/UA 経路のような写しは作らない。

- **veraPDF の報告に `validationResult` が無いとき、素の `Error` ではなく
  `VERAPDF_NO_RESULT` を返す。** 呼び出し側はこれを pass にも `INTERNAL_ERROR`
  にもしない。暗号化なら先の `ENCRYPTED_PDF` が先に立つ。

- **`engine: "native"` の `no-encryption` はそのまま。** 規格外として fail する。
  投げない。

stack #38 / pdf-agent-stack UC10。単体は暗号化 PDF/A（veraPDF 経路で
`ENCRYPTED_PDF`、native で `no-encryption`）を見る。`check` / 単体 / `build` は緑

## [0.26.0] - 2026-08-30

**コーパス 2,953 件に残っていた唯一の `isError` が消えた。**
`ua-broken-startxref.pdf`（`startxref` がファイル長の外を指す）で全 7 ツールが
`PARSE_FAILED` を返していた。

### Changed

- **依存: `@normativepdf/recover` 0.1.1 -> 0.1.2 /
  `@shuji-bonji/pdf-constraints` 0.6.0 -> 0.6.1**

  recover 0.1.2 は、`startxref` がどれも読めないとき**相互参照節そのものを
  ファイルの中から探す**（§7.5.8.1 —— 相互参照ストリームは `N G obj` で書かれた
  普通の間接オブジェクトなので走査で見つかる）。読むのはファイルが持っている表
  そのもので、組み直しの推測ではない。

  🔴 **pdf-constraints も一緒に上げないと効かない。** 0.6.0 は recover を
  `"0.1.1"` に完全一致で固定していたので、npm は pdf-constraints の下に 0.1.1 を
  入れ子で置く。`validate_clauses` だけが古い読み口を通り続ける。実測してある
  （入れ子に 0.1.1 を置くと `ParseError`、外すと 11 オブジェクト・ページツリー到達）。

### Added

- **`.golden/specimens/ua-no-objects.pdf` / `ua-no-header.pdf`**（新スクリプト
  `scripts/golden-specimens-unreadable.mjs`）。

  🔴 `isError` が 0 件になった結果、**計器の T-3 が「読めない -> 読めた」を
  試す先を失った**。壊す先が集合に無い検査は「通った」のではなく何も測っていない
  （実際には落ちた）。読めるようになったのは良いことなので、**読めない側の軸を
  検体で持ち直す**。回復方針の入口をすべて塞いだ 2 形（間接オブジェクトが 1 つも
  無い / `%PDF-` が無い）で、どちらも 7 ツールとも `PARSE_FAILED` になる。

### Fixed

- **計器が「壊す先が無い」検査で落ちていた。** 警告は出していたが、そのあと
  `undefined.tools` で例外になり、残りの検査も回らなかった。回らなかった検査を
  `🔴 NG ... 壊す先が無くて回らなかった` と出して次へ進む。

- **`verify-integrity` の「両端が欠けている」テストは前提が動いた。**
  `startxref` を潰せば `unwalkable` になる、という前提だった。0.1.2 は節を探して
  読むので、その文書はもう `partial` /`missing: ['newest']` である。2 件に分けた:

  ```
  入口が読めないだけ        -> partial    / missing ['newest']
  節がどこにも無い          -> unwalkable / missing ['oldest','newest']
  ```

  後者は `xref` キーワードも潰して作る。`unwalkable` が `partial` の一種ではない
  という元の主張は、後者が引き続き担う。

### 受入（A/B・検体 2,955 件・json と markdown の 2 軸）

```
json      after-pc060.json <-> after-0.26.0.json
  🔴 pass -> fail / 読めた -> 読めない / 行が消えた : 0 件
  検体が増えた                                     :  2 件（上記の読めない検体）
  B  読めない -> 読めた                            :  7 件（1 検体 × 7 ツール）
  F  観測できた対象が増えた                        :  1 件
  G  帰属が要る                                    :  6 件
  H  出力が切り詰められて JSON にならない          :  1 件

markdown  md-pc060.json <-> md-0.26.0.json
  B  読めない -> 読めた                            :  7 件
  K/L 本文の行が入れ替わった                       : 2,958 件
```

**帰属**

- **B 7** —— `ua-broken-startxref.pdf` が 7 ツールとも読めるようになった。
  11 オブジェクト（うち 7 件はオブジェクトストリームの中）・ページツリー到達。
  `evaluate_policy` は `use_with_caution`（署名が無いため）で、
  「末尾のバイトは代表されていない」を射程の行に出す。
- **F 1 / G 6** —— veraPDF `PDF_A-1b/6.1.2 File header/6-1-2-t01-fail-a.pdf` の
  7 ツール。`reconstructed: true -> false` / `objects: 17 -> 18` /
  `sections: 0 -> 1` / `chainStop: unreadable -> complete`。
  **推測で組み直していたのをやめ、ファイルが持っている表を読むようになった。**
  `verify_integrity` はさらに `revisions: null -> [1 件]`、
  `revisionChain: unwalkable -> partial`、`revisionCountAgreement: accounted -> agree`
  （`listed === startxrefCount` が成り立った）。
- **H 1** —— `Isartor test suite manual.pdf`。前から切り詰められて JSON にならない
  検体で、28,705 バイトのうち動いたのは `constraintsVersion` の 1 か所だけ
  （前後で同じ長さ）。
- **markdown 2,951 件**は `Decided by` の版番号の行だけ。全件をプログラムで
  突き合わせて確かめた。残り 14 件は上の 2 検体 × 7 ツール。

**verdict は 2,952 件で 1 つも動いていない。** 動いたのは拒否していた 1 件だけで、
`(拒否) -> use_with_caution` である。

計器の T-3 は json 14 件・markdown 10 件とも差を報告した。単体 203 件（+1）。
`check` / `typecheck` / `build` は緑。

## [0.25.0] - 2026-08-30

`@shuji-bonji/pdf-constraints` を 0.4.0 から **0.6.0** に上げた。
**条文に反する文書 20 件が `PARSE_FAILED` を返さなくなり**、そのうち 2 件は
「読めた」ではなく「判定できない」と答えるようになった。

### Changed

- **依存: `@shuji-bonji/pdf-constraints` 0.4.0 -> 0.6.0**

  0.5.0 で `parsePdf` から `openDocument`（`@normativepdf/recover`）に変わり、
  条文に反する文書を拒否せず回復方針で読むようになった。0.24.0 では
  `validate_clauses` がこれらに `PARSE_FAILED` を返し、**制約を 1 つも
  当てていなかった**。コーパス 2,953 件のうち 20 件がこれにあたる。

  0.6.0 で、**鍵が導けない暗号化文書が `pass` を出さなくなった**。
  `/Encrypt` があり空パスワードで file key が導けない文書では、
  `openDocument` は文書を返すがオブジェクトを渡さない（ADR-0008）。
  すべての fact が null になり、`onlyWhen: exists` で守られた assert が
  飛ばされ、違反 0 = `pass` になっていた。26 制約すべてが
  `needs_external_fact` / `missing: given.password` になる。

  `validate_clauses` の応答に `observation.scope` が乗る（2,927 件・追加のみ）。
  **判定ではない。** `reconstructed` が true のときは相互参照表を
  ファイルから読んだのではなく組み直している。

- **`validate_clauses` の markdown の `Result:` 行**。26 制約のうち 26 件が
  `needs_external_fact` のとき、`no failures in the constraints checked` と
  書いていた。当てられた制約は 0 件なので、この文は何も言っていない。

  ```
  - Result: **no failures in the constraints checked**, 26 not decided   （0.24.0）
  - Result: **no constraint was decided**, 26 not decided                （0.25.0）
  ```

  🔴 `checked` が 2 つを指していた —— **表に載っている制約**と、
  **実際に当てられた制約**である。一部だけ未判定の 848 件では文言を変えない。
  該当は 2 件（`ua-enc-aesv3-pw.pdf` / `ua-enc-aesv2-pw.pdf`）。

### 受入（A/B・検体 2,953 件・json と markdown の 2 軸）

```
json      after-0.24.0-final.json <-> after-pc060.json
  🔴 pass -> fail / 読めた -> 読めない / 行が消えた : 0 件
  B  読めない -> 読めた                            : 20 件
  F  観測できた対象が増えた                        :  1 件
  G  帰属が要る                                    :  3 件
  H  出力が切り詰められて JSON にならない          :  1 件
  J  項目が増えただけ（判定は動いていない）        : 2,927 件

markdown  md-0.25.0.json <-> md-pc060.json
  B  読めない -> 読めた                            : 20 件
  K/L 本文の行が入れ替わった                       : 2,932 件
```

**帰属**

- **J 2,927 / K・L 2,928** —— `observation.scope` が全件に乗った（json）、
  `Decided by` の版番号が動いた（markdown）。行の追加と版の文字列だけで、
  1 行も判定は動いていない。プログラムで全件を突き合わせて確かめた。
- **B 20** —— `PARSE_FAILED` を返していた 20 件。うち 2 件（`-pw`）は
  26 制約すべてが `needs_external_fact`。残り 18 件は回復方針で読めた。
- **F 1 / G 3** —— `dss-pades-5sigs-doctimestamp-w2.pdf`（subject 1 -> 10）、
  `xref-cyclic.pdf` / `xref-malformed-prev.pdf` / veraPDF `6-1-4-t01-fail-a.pdf`。
  いずれもチェーンが止まったあと読み進めてページツリーに到達し、
  `objects` と `pages` が増えた。最後の 1 件は `not_applicable -> pass` が 2 行。
  **観測できていなかった対象が観測できるようになった差**であって、
  反証できなくなった差ではない。
- **H 1** —— `Isartor test suite manual.pdf`。**前から**切り詰められて JSON に
  ならない検体で、28,705 バイトのうち動いたのは `constraintsVersion` の
  1 か所だけ（前後で同じ長さ）。新しい問題ではない。

計器の T-3 は json 14 件・markdown 10 件とも差を報告した。
単体 202 件（+3）。`check` / `typecheck` / `build` は緑。

## [0.24.0] - 2026-08-29

**`fonts-embedded` が、文書に在るフォント辞書を数えていた。**
PDF/A が埋め込みを求めるのは**描画に使われたフォント**である。
独立オラクル（veraPDF 1.30.2）と突き合わせて、106 件中 87 件で
こちらだけが違反と言っていたことが分かった。

### Changed

- **`validate_conformance` の PDF/A `fonts-embedded` が、フォントの使われ方を見る。**

  コンテンツストリームを演算子まで読み、`Tf` で選んだフォントが `Tj`/`TJ`/`'`/`"`
  するときのテキストレンダリングモード（ISO 32000-2 §9.3.6）を記録する。
  走る範囲はページのコンテンツ・フォーム XObject（深さ 4 まで）・
  注釈の外観ストリーム `/AP /N`（§12.5.5。フォーム欄の値はここにある）。

  ```
  fail         埋め込まれていないフォントが、モード 3 以外で文字を出している
  違反なし      すべて未使用かモード 3 だけ
  skippedRules 観測が完全でない（読めない・深すぎる・未対応の経路）
  ```

  **判定していない規則は pass にも violation にも数えない** ——
  PDF/UA 側の `skippedRules`（Issue #7）と同じ扱いをここでも使う。
  `RuleResult` に `checked` が増えた。

  **走っていない経路**（`skippedRules` に落ちる）: Type3 の CharProcs・
  タイリングパターン・ExtGState の `/SMask` が指すグループ・深さ 4 より深いフォーム。

- 回復方針の 3 ファイルを `@normativepdf/recover` に切り出した（0.22.0）ぶんの
  依存を **0.1.1** に上げた。`has()` が ISO 32000-2 §7.3.7
  「値が `null` のエントリは、エントリが存在しないのと同じものとして扱う」を
  当てていなかったのを直した版である。`/FontFile3 null` の文書に
  「埋め込まれている」と答えていた。

### 受入

**この 2 つは別々に測ってある。**

```
recover 0.1.0 -> 0.1.1（has だけ）
  差 2 件。どちらも veraPDF の 6-2-10-4-1-t01-{pass,fail}-a.pdf で
  /FontFile3 null を「埋め込まれていない」と読むようになったもの

fonts-embedded を使われ方で見る（0.24.0 の本体）
  差 105 件（validate_conformance のみ）。全件の帰属:
    87  fail -> 違反なし   probe がすべて「どこでも文字を出していない」と分類
    16  fail のまま・文言だけ変わった
     2  fail のまま・挙げるフォントが減った（描画していないフォントが落ちた）
  🔴 fail のまま残った 19 件は、probe が全件「モード 3 以外で出している」と分類。
     緩んだ 87 件に visible は 1 件も無い
  veraPDF が PASS と言う 6-2-10-4-1-t01-pass-a.pdf は、こちらも違反なしになった
```

markdown のゴールデンも同じ 105 件で一致。単体 198 件（+6）。
検体を 3 件足した（`.golden/specimens/nullentry-*.pdf`。同じ組み立てで
`/FontFile2` の値と `Tr` だけが違う 3 つ組）。

### Fixed

- 検体を作るときにオブジェクト番号を飛ばしていて、相互参照表の `0 N` が
  1 節で連番を前提にしているため `/Contents` が別のオブジェクトを指していた。
  検体が「文字を出していない」ことになり、狙った軸を測っていなかった。

## [0.23.0] - 2026-08-29

**`validate_clauses` の markdown で、同じ見出しが 2 つの違うものを指していた。**
JSON の出力は変わっていない。

### Changed

- `validate_clauses` の markdown の 2 行目の見出しを
  `Scope of this reading` から **`Scope pdf-constraints observed`** に変えた。

  ```diff
  - - Scope of this reading: 1 cross-reference section(s), 11 object(s), chain complete
    - Decided by: @shuji-bonji/pdf-constraints 0.4.0 (...)
  - - Scope of this reading: revision chain complete, 11 object(s), 1 page(s) reached
  + - Scope pdf-constraints observed: revision chain complete, 11 object(s), 1 page(s) reached
  ```

  2 行は違うものを測っている —— 1 本目は verify がこの文書をどこまで読めたか
  （`ReadingScope`）、2 本目は pdf-constraints が制約を当てるときに観測できた範囲。
  同じ名前だと、数字が食い違ったときに読み手がどちらを読めばいいか分からない。
  検体 2,950 件のうち **2,929 件**でこの 2 行が並んでいた。

  **移行**: markdown を文字列で読んでいるなら 2 本目の見出しが変わる。
  JSON（`response_format: 'json'`）は 1 バイトも変わっていない。

### Fixed

- **`scripts/golden.mjs` が markdown の出力を一度も測っていなかった。**
  `take` は毎回 `response_format: 'json'` を付けていたので、20,650 回の呼び出しの
  どれにも既定の本文が入っていなかった。上の 2 行が並んでいたのは 0.20.0 からで、
  A/B は 3 回とも「差 0 件」を返し続けていた。

  `--format json|markdown` を足した（既定は json）。markdown のゴールデンは
  本文をそのまま持ち、行の消滅・追加・並べ替え・空を分類する。
  🔴 **形式の違うゴールデン同士は突き合わせられない**（全件差になって信号が埋まる）。
  版を持たない古いゴールデンは json として扱う。

  `report` は markdown のとき、ツールごとに「`Scope of this reading` が本文に
  何行あるか」の分布を出す。0 行 = 射程を出していない、2 行 = 違うものが同じ見出しで
  並んでいる。この計器があれば 0.20.0 の時点で見えていた。

### 受入

```
markdown  .golden/md-0.22.0.json <-> .golden/md-after-split.json
          差 2,929 件。すべて validate_clauses の 5 行目 1 行だけ。ほかの 6 ツールは 0 件
json      .golden/after-0.22.0.json <-> .golden/after-split.json  差 0 件
T-3       json 14 件 / markdown 10 件とも差を報告
report    「Scope of this reading」の行数が 7 ツールとも 1 になった（前は clauses が 2）
単体      192 件（+1 = 2 つの射程が別の名前で出ることの検査。直す前は落ちることを実測）
```

## [0.22.0] - 2026-08-29

**出力も判定も変わっていない。実行時依存が 1 つ増えた。**

### Changed

- 回復方針の 3 ファイル（`src/services/{cos,xref-walk,document}.ts`・1,189 行）を
  `@normativepdf/recover` に切り出し、14 ファイルの import 元を替えた（ADR-0010）。
  `ReadingScope` と `XrefKind` の定義もあちらに移り、`src/types.ts` は再 export で受ける。

  **なぜ**: 同じ「消費者側に残した回復方針」を、消費者がそれぞれ独立に書いていた
  （verify 1,189 行 / pdf-constraints の `src/facts/cos.ts` 141 行 / reader はまだ
  pdf-lib の上）。reader の撤去で 3 通りになる前に 1 つに寄せる。

  **移行**: 公開しているのは bin だけなので、利用者に影響は無い。

- `DEBUG` を立てたときの stderr 出力は変わらない。パッケージ側は届け先を持たないので、
  `openDocument` / `walkXrefChain` に `onDebug: logger.debug` を渡している。

### 受入

- A/B は **差 0 件**（`.golden/after-0.21.1.json` ↔ `.golden/after-0.22.0.json`・
  2,950 検体 × 7 ツール = 20,650 呼び出し）。計器自身の T-3 は 14 件とも差を報告する
  （0 件が空振りでないことの対）。
  後者は **npm から取った `@normativepdf/recover` 0.1.0** で採ってある
  （integrity `sha512-jYxS4I+5...`）。手で置いた写しで先に採った
  `.golden/after-recover.json` とも差 0 件。
- `scripts/probe-scope.mjs` の分布も同じ —— `chainStop` 5 値・`reconstructed` 7 件・
  `sections` の 0 が 7 件。
- 単体テスト 191 件（`document-scope` 15 件を含む）が緑。

### Fixed

- `scripts/golden.mjs` の `depVersions()` が `@normativepdf/recover` の版を見ていなかった。
  ヘッダに版が出ない依存は、上がっても計器がその日から何も言わない。

## [0.21.0] - 2026-08-29

**破壊的変更が 1 つある。** `verify_signatures` と `detect_pades_level` の JSON は
最上位が配列から辞書になった。0.20.0 で始めた「7 ツールが同じことを言う」を
ここで完了する。

### Changed

- **BREAKING — `verify_signatures` の JSON**

  ```jsonc
  // 0.20.0 まで
  [ { "fieldName": "...", "verdict": "valid", ... } ]
  // 0.21.0
  { "scope": { ... }, "signatures": [ { "fieldName": "...", ... } ] }
  ```

- **BREAKING — `detect_pades_level` の JSON**: 同じ形で `{ scope, levels: [...] }`。

  **移行**: 配列を直接読んでいたなら `.signatures` / `.levels` を挟む。
  一覧の中身は 1 要素も 1 鍵も変わっていない —— 実測で、2,950 検体すべてにおいて
  包む前と包んだあとの一覧が**バイト単位で同一**である。

  **なぜ形を変えるのか**: 署名の一覧が「ファイルにある署名の全部」だとは限らない。
  相互参照表を組み直した文書（`scope.reconstructed`）では、組み直しに入らなかった
  署名は一覧に出ない。**一覧と同じ場所で射程を読めないと、欠けていることが
  分からない。** 0.20.0 は 5 本に `scope` を載せたが、いちばん要るこの 2 本が
  配列だったために残っていた。

- **markdown も射程を出す。署名が 0 本のときも出す。**
  「署名が無い」と「読めた範囲に署名が無い」は別で、後者は表を組み直した文書で
  起きる。0 本の分岐で射程を落とすと、その 2 つが同じ文になる。

### Notes

- **判定は 1 件も動いていない。** 2,950 検体 × 7 ツール = 20,650 呼び出しで A/B を
  採り、差 5,898 件を全件帰属した:
  - 差はすべて `verify_signatures` と `detect_pades_level`。**ほかの 5 本は 1 件も
    動いていない**
  - 5,898 件すべてで、抽出した判定（`kept`）が完全に同じで、一覧の中身が
    1 バイトも変わっていない
  - 25,000 字（`CHARACTER_LIMIT`）で切り詰められる呼び出しは 3 件のまま。増えていない
- 空振り検査の対は `node scripts/golden.mjs t3` の 14 件。
- 🔴 計器が 1 度誤報した。`golden.mjs` の抽出が最上位の配列しか読まず、
  一覧が変わっていないのに 48 件を「観測できた対象が減った」と分類した。
  両方の形を読むよう直してから採り直した（`kept` は take のときに確定する）。
- `engines.node` は変わらない: `>=20`。

### 追随（別リポジトリ・同日）

- `pdf-trust-skill` 0.8.0 —— 判定の前に射程を読む手順（Phase 1.5）と、
  **条文を名指しする `PARSE_FAILED` を「未実施項目」に入れない**規則
- `pdf-publish-skill` 0.6.0 —— 読み戻しで `reconstructed: true` なら
  **こちらの出力の欠陥**として扱う
- `pdf-agent-pipeline` —— Trust Report の表に「読んだ範囲」の行

## [0.21.1] - 2026-08-29

### Changed

- **7 ツールの `description` が `scope` を説明するようになった**（`tools/list` の応答）。
  0.20.0 / 0.21.0 で出力の形は変わっていたのに、**ツール自身の説明が古い契約のまま**
  だった。ツールを呼ぶ側（LLM）がまず読むのはこの文で、サイトのリファレンスも
  ここから生成される。とくに `verify_signatures` と `detect_pades_level` は
  「最上位が v0.21.0 で配列から辞書に変わった」を説明に書いた。
- 判定も引数も出力の形も変えていない。ゴールデンの A/B は 0 件。

## [0.20.0] - 2026-08-29

> **この版は npm に出ていない。** tag `v0.20.0` は残っているが publish は走らず、
> npm の版は 0.19.0 の次が 0.21.0 になっている。0.19.0 から上げると、この節の
> 変更も 0.21.0 にまとめて入る。

判定の射程を出力に載せた。計画と実測は `docs/handoff/scope-in-output.md`。

**ツールの引数も判定の規則も変えていない。** 変わったのは 2 つ ——
報告に項目が 1 つ増えたことと、条文を名指しする失敗の `code` である。

### Added

- **7 ツールのうち 5 本が `scope` を返すようになった**（`verify_integrity` /
  `identify_conformance` / `validate_conformance` / `validate_clauses` /
  `evaluate_policy`）。**判定ではなく、判定の射程**である。報告の先頭、
  markdown では判定より前の `Scope of this reading` に置く。

  | 項目                                   | 意味                                                               |
  | -------------------------------------- | ------------------------------------------------------------------ |
  | `recovered`                            | ライブラリがそのまま読んだのではなく、verify が組み立てた          |
  | `refusal`                              | 回復に入った理由（条文を名指しする文面）。**文面で分岐しないこと** |
  | `chainStop`                            | チェーンの歩きがどこで止まったか（§7.5.6・5 値）                   |
  | `newestSectionUnreadable`              | 末尾のバイトが代表されていない                                     |
  | `sections` / `objects`                 | 読めた相互参照節の数 / 表に載っているオブジェクト数                |
  | `continuedPastStop` / `filledFromScan` | 止まったあと読み進めた / 表に無い分を数え上げて埋めた              |
  | `reconstructed`                        | 🔴 **相互参照表を組み直した。ファイルが持っている表ではない**      |
  | `encrypted` / `authenticated`          | `/Encrypt` がある / 鍵が導けた                                     |

  🔴 いちばん重いのは `reconstructed` である。この文書の「違反なし」は
  **verify が推測した表の上での違反なし**であって、ファイルが持っている表の
  上での話ではない。監査の読み手に伏せてよい事実ではないので載せた。
  実測で 2,950 検体のうち 7 件がこれに当たる。

  配列を返す `verify_signatures` と `detect_pades_level` は、最上位が配列なので
  `scope` を並べられない。**形の変更（破壊的）になるため 0.21.0 に分けた。**

### Changed

- **条文を名指しする失敗の `code` が `PARSE_FAILED` に揃った。**
  0.19.0 では `isError` 26 件すべてがメッセージで条文を名指ししているのに、
  20 件の `code` は `INTERNAL_ERROR` だった —— 「この文書は §7.5.4 に反する」を
  **サーバの故障として**返していた。受け側がこれを「取得失敗」に分類すると、
  条文違反が「調べられませんでした」になり、下手な文書ほど無罪になる。
  `suggestion` に「これはファイルについての所見であって、このサーバの失敗では
  ない」を書くようにした（27 件すべてに付く。以前は 6 件）。

  **`INTERNAL_ERROR` で分岐していた呼び出し側は、`PARSE_FAILED` を見ること。**
  `INTERNAL_ERROR` は本当に内部で落ちたときだけに戻った。

- **`sections` の意味が経路によらなくなった。** 0.19.0 まではライブラリが
  そのまま読んだ経路で節を数えておらず、**健全な文書がすべて `0`** を返して
  いた（2,947 件のうち 2,931 件）。読み手はそれを「節が 0 個」と読む。
  数えるようにし、数えられないときは `null` にした。`0` は「節が 1 つも
  読めなかった」という観測結果のときだけ使う。

### Notes

- **判定は 1 件も動いていない。** 検体 2,950 × ツール 7 = 20,650 呼び出しで
  A/B を採り、差 14,737 件を段ごとに帰属した:
  - S0 検体 3 件を足した（出力は動かない。共有する 2,947 件の差は 0 件）
  - S1 `sections`（出力は動かない。差 0 件）
  - S2 `scope` を載せた —— 差 14,725 件のうち **14,722 件が「鍵が増えただけ」**。
    残り 3 件は 25,000 字の上限で切り詰められる報告で、切り詰め後の文字列が
    変わったもの。**新たに読めなくなった呼び出しは無い**（切り詰めは前から同じ 3 件）
  - S4 `code` —— 差 27 件、**すべて `isError` の payload**。それ以外は動いていない
- 空振り検査の対は `node scripts/golden.mjs t3` の 14 件（各段で実施）。
- 検体を 3 件足した（`XrefChainStop` の 5 値のうち `cyclic` と `malformed` は
  0.19.0 の集合で 1 件も踏まれていなかった）。いま 5 値すべてが出る。
- `engines.node` は変わらない: `>=20`。

## [0.19.0] - 2026-08-29

トラック B（pdf-lib 撤去）。`docs/handoff/pdflib-removal.md` §10〜§14。

受入は 3 面で採った。

- **撤去** — `src` の pdf-lib import は 5 → 0、`npm ls --omit=dev pdf-lib` は
  `(empty)`。テストは引き続き pdf-lib を使う（`devDependencies`）
- **出力の A/B** — 撤去前に検体 2,947 件 × ツール 7 本 = 20,629 呼び出しを凍結し、
  段階ごとに差を採って 1 件ずつ帰属した。差は L1 43 件・L2+L3 25 件・L4+L5 0 件。
  **`fail` から `pass` に動いたのは 3 件で、いずれも pdf-lib の誤報の訂正である**
  （UTF-8 のバイト順マーク付き日付 1 件、`fonts-embedded` 2 件）
- **独立オラクル** — 暗号化 8 検体で、この版が書く平文の写しと `qpdf --decrypt` の
  出力に veraPDF が同じ判定を出すことを確認した。1 回目は欠陥を 1 つ捕まえた
  （写しのヘッダが `%PDF-2.0` になり ISO 14289-1 §6.1 に触れていた）。
  A/B は両側が同じ写しを作るので、この差は A/B からは見えない

### Added

- **`validate_clauses` が判定の射程を返す**（`observation`: `xrefChain` /
  `objects` / `pagesReached` / `pages`）。**判定ではなく判定の射程**である。
  リビジョンチェーンを最後まで歩けなかった文書、ページツリーに届かなかった文書では
  `notes` にもそう書き、markdown は `Scope of this reading` を subject の数より前に置く。
  これが無いと「制約に違反していない」と「その対象を観測していない」が同じ顔をする ——
  実測で、`/Prev 0` の打ち切りにより subject が 10 から 1 に減った文書が
  「違反なし」として報告されていた。

### Removed

- **`pdf-lib` を実行時依存から落とした**（`devDependencies` へ移動・テストは引き続き使う）。
  `npm ls --omit=dev pdf-lib` は `(empty)` を返す。
- 全文書の復号を前処理として回す経路（`decrypt-document.ts`）を撤去した。
  読み取りは §7.6 の復号込みで開かれるので前処理が要らない —— 暗号化 4 方式 ×
  構造規則が落ちる文書 4 通りで、前処理あり・なしが同じ答えを出すことを実測した。
  veraPDF は暗号化文書を読めないので、**そこに渡す平文の写しを書く経路だけ**残した。

### Changed

- **`validate_conformance` が veraPDF に渡すものを報告に書くようにした。** 暗号化文書では
  veraPDF が判定するのは受け取ったファイルではなく**復号した 1 リビジョンの写し**である。
  写しを作れなかったときは、その旨と「読み取り自体は行われた」ことを書く。
- **構造の読み取りを normativepdf に移した**（`src` の pdf-lib import は 5 → 0）。
  ツールの引数も規則も変えていないが、**壊れた文書の読み方が変わる**:
  - 相互参照節や `startxref` が ISO 32000 に反する文書は、まず条文どおりに拒まれ、
    そのうえで verify の回復方針（古い入口を試す / `startxref` の値も頼りに読み進める /
    節が 1 つも読めなければオブジェクトを数え上げて組み直す）が当たる。
    どの段が当たったかは内部で申告する（出力に載せるかは次の版で決める）
  - **リビジョンチェーンが途中で切れた文書で、見えていなかった署名が見えるようになった。**
    `/Prev 0` の実検体で署名 6 本のうち 5 本と DSS の失効情報が読めておらず、
    `revocation: revoked` が `unknown` に、`evaluate_policy` の判定が
    `reject` に届かない状態だった
  - `origin > 0`（ヘッダが 0 バイト目に無い）文書の `pdfVersion` が読めるようになった
  - パスワードの分からない暗号化文書で、XMP に暗号文が入ることが無くなった
  - `fonts-embedded` の誤報が消えた。pdf-lib の `PDFDict.has` が
    オブジェクトストリーム由来の辞書で鍵を見つけられず、埋め込み済みのフォントを
    「埋め込まれていない」と報告していた（veraPDF の _pass_ 検体にも出ていた）
  - trailer に `/ID` が無い文書で `file-id` が違反を出すようになった
- 依存を上げた: `normativepdf` 0.2.0 → **0.9.0**、
  `@shuji-bonji/pdf-constraints` 0.3.0 → **0.4.0**。
  ツールの引数も判定の規則も変わっていないが、**読める文書と読めない文書が変わる**:
  - 空のユーザパスワードで暗号化された文書を `validate_clauses` が読めるようになった
    （0.3.0 は pdf-lib が `PDFDocument.load is encrypted` で拒んでいた）。
    パスワード付きの文書は読めないままだが、エラーが条文（§7.6.4.4）を名指しする
  - **相互参照節や `stream` キーワードが ISO 32000 に反する文書を受け取らなくなった。**
    エラーは条文を名指しする。コーパス 2,947 件のうち 17 件が該当し、14 件は
    veraPDF / Isartor の _fail_ 検体である
  - UTF-8 のバイト順マーク付きテキスト文字列（R-7.9.2.2.1-4・PDF 2.0）を扱えるようになった。
    0.3.0 は適合している日付に「文法に合わない」と誤報していた

## [0.18.0] - 2026-08-27

Infrastructure only: no tool gained or lost a capability, and no verdict
changed. Three things reach callers — read **Changed** before upgrading.

### Changed

- **MCP SDK v1 → v2** (`@modelcontextprotocol/sdk@^1.6.1` →
  `@modelcontextprotocol/server@^2.0.0`). One difference reaches callers: a
  `tools/call` naming a tool this server does not have now comes back as a
  **JSON-RPC error** (code `-32602`), where v1 returned a tool result with
  `isError: true`. Client code that only reads `isError` will not see it, and
  `await client.callTool(...)` throws instead of resolving. Failures of input
  validation — a missing required argument, a key the schema does not declare —
  still arrive as `isError: true`. This one was found by `registry.test.ts`
  going red, not by the migration guide, which does not mention it.
- **Arguments the input schema does not declare are now rejected.** All 7 tools
  take a `.strict()` object, so an undeclared key fails the call with
  `-32602 Unrecognized key`. Until now such a key was silently dropped and the
  call ran: `tools/list` already stated `additionalProperties: false`, but that
  statement was produced by zod 3's JSON Schema conversion and nothing enforced
  it — zod 3's default for an object is _strip_, not _strict_. Measured on 0.17.0
  with `{file_path, response_format, no_such_arg}`: the call returned a result.
  The statement and the behaviour now agree.
- **`inputSchema` in `tools/list`**: `$schema` is now
  `https://json-schema.org/draft/2020-12/schema` (was draft-07) for all 7 tools.
  `additionalProperties: false` is unchanged in the response — what changed is
  that it is now true of the running server. Tool names, descriptions and
  `required` are unchanged — measured tool by tool against 0.17.0 with
  `scripts/tools-list-snapshot.mjs`, which speaks raw JSON-RPC over stdio rather
  than using an SDK client.
- `zod` moves from `^3.23.8` to `^4.2.0` — the version all four servers in the
  family now share.

### Added

- `npm run check:public-types` fails if a type from the MCP SDK or from zod
  appears in the published `.d.ts`. The published surface must not force a
  consumer onto our versions of those.

### Notes

- `engines.node` is unchanged: `>=20`.
- `pdf-lib` is still a dependency. Removing it is tracked in
  `docs/handoff/pdflib-removal.md`.

## [0.17.0] - 2026-08-18

### Added

- **`verify_integrity` now says why the two revision counts differ, as a field (V-F7).**
  `revisionCountAgreement: { status, causes }`:

  | `status`      | meaning                                                |
  | ------------- | ------------------------------------------------------ |
  | `agree`       | `revisionCount` and `revisions.length` are equal       |
  | `accounted`   | they differ, and every entry in `causes` says why      |
  | `unaccounted` | they differ and nothing read from the file explains it |

  `causes` holds `'linearised'` (the file is linearised, so its first-page and main
  cross-reference sections were folded back into the one save they describe) and/or
  `'chain-incomplete'` (the chain did not reach every section). **Which end of the history is
  absent is not repeated here** — that is `revisionChain.missing`.

  `causes` states facts about the file rather than about the subtraction, so it can be
  non-empty while `status` is `agree`.

  **What was wrong.** The two counts measure different things and differ lawfully:
  `revisionCount` counts `startxref` keywords in the byte stream, `revisions` lists the
  cross-reference sections the chain reached. The walker determined which of the two lawful
  causes applied and then dropped it at the exit — `linearized` was computed in
  `diffRevisions` and never reached `IntegrityReport`. All a caller got was one sentence in
  `notes` naming **both** causes and claiming neither:

  > The two counts differ legitimately in linearised files and in files carrying a
  > cross-reference section no chain points at.

  🔴 `unaccounted` is the state that had nowhere to live. A caller could not distinguish
  "this file is linearised, so the higher count is expected" from "this file holds a
  `startxref` the walked chain does not reach", which is the one worth opening the file over.

- **The note now names the cause it determined**, and says "nothing read from the file accounts
  for the difference" only when that is true. The linearisation note is unchanged: prose
  carries the cause, the field carries the consequence, the same split as 0.16.0.

- The markdown report prints the reconciliation **directly under the revision count**, and only
  when the counts differ.

### Fixed

- **The linearisation branch had no test fixture.** Nothing under `tests/` or `docs/` contained
  the string `Linearized`, so the code that folds a linearised file's two cross-reference
  sections into one revision — the code the field above reports on — had never been executed by
  a test. Two fixtures now cover it:
  - `tests/helpers/linearized-pdf.ts` builds a one-page linearised PDF byte by byte, in the part
    order of ISO 32000-2 Annex F, with every entry of Table F.1 filled in from measured offsets.
    It runs everywhere. The primary hint stream's **contents** are a placeholder and are
    documented as such — nothing in this server reads hint data (`qpdf --check` reports
    `File is linearized` and warns only about the hint table).
  - `qpdf --linearize` output is read in the same test file where qpdf is installed (CI installs
    it), so this repository's reading of Annex F is checked against a real linearizer.

- Linearisation is cited as **ISO 32000-2** Annex F rather than ISO 32000-1, matching the edition
  the rest of the server quotes. The clause is unchanged between the two.

## [0.16.0] - 2026-08-18

### Added

- **`verify_integrity` now says whether the revision list is the whole history, as a field
  (V-F6).** `revisionChain: { status, missing }`:

  | `status`     | meaning                                                                      |
  | ------------ | ---------------------------------------------------------------------------- |
  | `complete`   | walked from the newest cross-reference section back to the original revision |
  | `partial`    | a list came back, but `missing` names the end that is absent                 |
  | `unwalkable` | no section could be read at all; `revisions` is `null`                       |

  `missing` holds `'oldest'` when the chain ended before the original revision (a damaged or
  cyclic `/Prev`, or the revision cap) and `'newest'` when the last `startxref` did not point
  at a parseable section, so an older entry point was used and the last append is not listed.
  Both can be absent at once; `missing` is empty **only** when `status` is `complete`, and
  `unwalkable` names both, because saying `missing: []` there would read as "nothing is missing".

  **Why this is a minor release and not a patch.** 0.15.2 corrected the tool _description_ to
  warn that a returned list may be partial, but left the only signal in English prose —
  `pdf-trust`'s `legal` and `medical` profiles decided whether they could promise a full
  history by matching sentences in `notes`. A dependent that starts requiring this field
  cannot rest on a patch.

  🔴 **Only `complete` makes "no such change appears in the list" mean "that change was not
  made".** With a cut chain the surviving revision is reported as the original one —
  `changeCount: 0`, `changes: null`, `objectChangesAfterLastSignature` empty — so every other
  machine-readable field reads as "nothing was appended" about a file that demonstrably had one.

  The status is derived in one place (`chainCoverage`). Recomputing "is this the whole history"
  anywhere else would be a second source of truth for the same fact, which is what the prose
  matching already was.

- The markdown report carries the same statement **directly under the revision count**, not in
  `## Notes` at the bottom. A reader who meets `Revisions: 2` first has already formed a view
  by the time a footnote says the chain was cut, and the object-level section is skipped
  entirely when the cut leaves a single revision — so this line is the only place it appears.

### Unchanged

- **The two `notes` sentences stay.** They carry the _cause_ (a damaged or cyclic `/Prev`, the
  revision cap, an unparseable newest section); the field carries the consequence. A human
  reads the first, a machine branches on the second.
- No verdict moves. `evaluate_policy` already reached `violationAssessment: 'indeterminate'`
  through the same flags internally, and no `POL-*` rule was added: whether a profile promises
  a full history is the `pdf-trust` skill's judgement, not this server's.
- No `inputSchema` changed.

## [0.15.2] - 2026-08-18

### Changed

- **`verify_integrity`'s tool description now says that a returned `revisions` list can be
  a part of the history rather than all of it.** It warned only about `revisions: null`, so a
  non-null list read as the whole file. Two things put a short list there: the chain ending
  before it reaches the original revision (a damaged or cyclic `/Prev`), which drops the
  **oldest** revisions; and the last `startxref` not pointing at a parseable cross-reference
  section, so an older entry point is used and whatever was appended **last** is dropped.

  **0.15.0 made this consequential.** That release started reporting an unfollowable `/Prev`
  as what it is instead of swallowing it, so more files now report a cut chain. Correcting the
  signal without correcting the description left the wrong reading in the place a caller reads
  first — a tool description is read _before_ the tool is called, `notes` only after.

  🔴 **There is no boolean to test.** Both cases reach the caller through `notes` alone, and
  no note says the chain WAS complete — completeness is the _absence_ of those two notes. The
  description now sends the reader to `notes` rather than naming a field that does not exist.
  Making them machine-readable is filed as **V-F6**.

  No `inputSchema` changed.

- A regression test pins what a cut chain actually returns. `revisions` comes back **non-null
  and non-empty**, and the single revision that survives is treated as the original one:
  `changeCount: 0`, `changes: null`, `objectChangesAfterLastSignature: []`. Every
  machine-readable field says "nothing was appended" about a file that demonstrably had an
  append — which is why the description has to carry the warning.

## [0.15.1] - 2026-08-18

### Added

- **`validate_conformance` now reports which veraPDF build produced the verdict.**
  `authoritativeValidation` gained a `version` field, and the provenance line reads
  `Validated by veraPDF (<path>, version 1.30.0) — authoritative result.`

  A rule count is only comparable across runs of the _same_ build. Without the version,
  a change from `146 / 146` to anything else cannot be attributed to the document rather
  than to the validator, and the reports this server feeds
  (`pdf-writer-mcp`'s `docs/CONFORMANCE.md`) carry exactly such counts.

  **The executable path is not a substitute.** Measured on the development machine
  (2026-08-18): Homebrew's Cellar directory says `1.30.2` while veraPDF itself answers
  `1.30.0`.

  The version is read from `verapdf --version` and cached per executable — one extra
  process per server lifetime, not per file. It is **not the first line** of that output:
  the JVM writes warnings ahead of it, and which stream they land on is JVM-dependent,
  so both are read. A build whose output carries no recognisable version line is recorded
  as `version: null` and described as `version unknown` — never guessed, because
  "could not be read" and "was not validated" are different statements.

### Fixed

- **The version reached the reader after the numbers it qualifies.** In the default
  markdown output the provenance line was printed under `## Notes` at the bottom, so a
  reader met `Rules: 146 checked, 146 passed` first and had already formed a verdict by
  the time the build appeared. The formatter already placed the _not performed_ case
  above the counts for that exact reason; the performed case now gets the same position.

  The line is moved rather than duplicated — it no longer appears in `## Notes`.
  JSON output is unchanged: `authoritativeValidation` was always structured there.

## [0.15.0] - 2026-08-13

### Changed

- **Cross-reference sections are now read by [normativepdf](https://www.npmjs.com/package/normativepdf) 0.2.0 instead of by this server.**
  `revision-diff.ts` carried its own reader for classic tables (§7.5.4), cross-reference
  streams (§7.5.8), hybrid `XRefStm` files (§7.5.8.4), the PNG predictors (§7.4.4.4) and
  the Flate decoding underneath — 366 lines of it, written only because pdf-lib merges the
  whole chain into one view and this module has to keep the revisions apart. That work now
  lives in a library whose every behaviour is tied to a clause.

  **The recovery policy stays here**, because it is a forensic policy rather than a reading
  of the specification: falling back to an older `startxref` when the newest one is a lie,
  `MAX_REVISIONS`, cycle detection, and the linearised-file fix-up. normativepdf is strict
  by design — an unreadable section is an error there — and this server turns that error
  into `truncated` / `newestSectionUnreadable` rather than refusing to answer.

  A minor rather than a patch release: `normativepdf` is a new runtime dependency, and the
  strictness trade below removes something. No tool schema changed.

### Fixed

- **`/Prev 0` was being read as "there is no previous cross-reference section".** ISO 32000-2
  §7.5.5 Table 15 defines `Prev` as the byte offset of the previous section, and offset 0 is
  the file header — it is a link that cannot be followed, not the end of the chain. The old
  walker took the `0` and let a `next > 0` loop guard drop it silently, leaving the chain
  marked complete. **A file with older revisions was therefore reported as having exactly
  one.** Measured on `docs/specimens/dss-pades-5sigs-doctimestamp.pdf`: 8 `startxref`
  sections, 5 signatures, reported as a single revision with the chain marked intact.

  Scope, stated precisely: on a **certified** document both the old and the new code reach
  `violationAssessment: 'indeterminate'`, so no DocMDP verdict flips. What changes is the
  reason, and the reason is the part that was false — the old one read "no changed object
  could be listed" (i.e. _we looked and found nothing_) where the truth is "the chain could
  not be followed" (i.e. _there is more file to go and look at_). On a document with no
  DocMDP certification the revision list simply came back one entry long with nothing
  saying so.

- **Files whose `%PDF-` header is not at byte 0 can now be walked.** §7.5.2: "byte offsets
  shall be calculated from the PERCENT SIGN", so a file may carry bytes in front of its
  header and still be well formed. Every `startxref` value was previously treated as an
  absolute file position, so the walk landed short of the section and gave up: `revisions`
  came back `null` — "not determined" — for a perfectly valid document. Offsets in the
  report remain absolute, which is what a reviewer opening the file in an editor needs.

### Known regressions

- **A cross-reference table that deviates from §7.5.4 now yields "not determined" where it
  previously yielded a diff.** normativepdf enforces the clause: entries exactly 20 bytes
  with a 2-character EOL, subsection headers separated by a single SPACE, `xref` on a line
  of its own. The old token-based reader did not care.

  Measured over the 2,987 PDFs in this repository: **6 files affected, all of them veraPDF
  corpus _fail_ specimens** (deliberately malformed cross-references). Causes: `xref` not on
  a line of its own (3), a subsection header whose entry count is not a number (1), 19-byte
  entries (1), and a section that is neither a table nor a cross-reference stream (1).

  **The direction of the loss is always toward `indeterminate`, never toward a false pass.**
  Of these, 19-byte entries are the one shape that also occurs in the wild from lenient
  producers; if a real damaged specimen demands it, the recovery belongs here, in this
  server's policy layer, and not in the library.

### Tests

- Three regression tests pin the two fixes, with the fixtures synthesised in-test:
  `blankNewestPrev` rewrites the newest trailer's `/Prev N` to `/Prev 0` padded so no byte
  offset moves, and `shiftOrigin` puts bytes in front of the header. Neither case was
  reachable by the existing suite, whose fixtures are all well-formed pdf-lib files walked
  from byte 0.

- The replacement was verified by A/B: the previous implementation was rebuilt from git and
  run against the new one over all 2,987 PDFs in the repository. **2,974 identical, 13
  differences** — 4 files that are now walkable at all (including the origin fix), 3 where a
  chain that cannot be followed is now marked `truncated` / `newestSectionUnreadable` instead
  of passing as complete, and the 6 regressions above. Both fixes in this release were found
  by this comparison; the unit tests, all green before and after, showed nothing.

### Internal

- `diffRevisions` and `analyzeIntegrity` are now `async` (a cross-reference stream must be
  inflated before its entries exist). `verify_integrity` and `evaluate_policy` are unaffected
  from the outside.

- The server `instructions` now open with the running build's name and version, so a stale
  install is visible without a tool call.

  **Correction (2026-08-13).** This entry as published said "matching pdf-spec-mcp 0.4.5,
  reader 0.9.2 and writer 0.15.1". That was false: those three releases are where each
  server began _sending_ `instructions` at all, which is a different thing from naming its
  own version inside them. At the time this shipped, **this server was the only one that
  named its version** — the other three had the change written but unreleased. writer
  followed in 0.19.0, reader in 0.11.2 and spec in 0.4.6.

## [0.14.2] - 2026-08-11

### Fixed

- **Document timestamps (ETSI.RFC3161) are now actually verified.** `verify_signatures`
  passed no external data to pkijs when the CMS content was encapsulated — but pkijs
  re-checks the TSTInfo messageImprint against `data` even for encapsulated tokens
  (RFC 3161 §2.4.2: eContent is the DER TSTInfo) and threw
  `Missed detached data input array`. So **every document timestamp came back
  INDETERMINATE, whoever produced it** — reproduced with three independent producers
  (pyHanko, esig/dss test corpus, and the Japanese official gazette's AMANO TSA).
  The signature-timestamp branch already passed the imprint data, which is why signature
  timestamps from the very same TSA verified fine. The ByteRange bytes are now passed
  for timestamp tokens.

- **A TSA signature that computes false is INVALID, not INDETERMINATE.** The
  document-timestamp branch now applies the same rule as ordinary signatures: a
  signature that was measured and failed is a disproof; only "could not measure"
  stays INDETERMINATE.

### Tests

- `tests/helpers/signed-pdf.ts` can now build document-timestamped fixtures
  (`subFilter: 'ETSI.RFC3161'`, `mutateCms` for negative cases); three regression
  tests cover valid / content-tampered / TSA-signature-false.

## [0.14.0] - 2026-08-04

### Fixed

- **DocMDP violations are now assessed against what the permission actually grants, not only
  against P=1.** The check was a single expression —

  ```ts
  violatedByLaterChanges: permission === 1 &&
    laterChanges &&
    !laterChangesAppearLtvOnly;
  ```

  — so **P=2 and P=3 could never be reported as violated, whatever was appended.** A document
  certified with P=2 that gained an annotation after certification read as clean, although
  ISO 32000-2 **Table 257** grants annotation creation only from P=3 and says of everything else
  that it "shall invalidate the signature".

  This failed open rather than closed: `evaluate_policy`'s `POL-REVIEW-DOCMDP-VIOLATION` fires on
  this field, so such a document was not raised to `human_review_required` either — it came back
  `use_with_caution`, which is the verdict for an ordinary unverified-signer document.

  The fix is not a stricter threshold but a different question — **what kind of change was it**,
  which the object-level diff (0.10.0) already had the material to answer. Each changed object now
  carries a machine-readable `changeClass` (`form-fill` / `signature` / `annotation` /
  `housekeeping` / `bookkeeping` / `content` / `unknown`) and the assessment compares those against
  the classes the P value permits.

  Objects that a _permitted_ change necessarily drags along are classified as `housekeeping` and do
  not by themselves constitute a violation: measured on a lawful P=3 annotation addition, the page
  (whose `/Annots` grew), the catalog, the `/Info` dictionary and the XMP stream all move. Counting
  those as changes in their own right would make **every** certified document violate.

### Added

- **`certification.violationAssessment`** — three-valued: `permitted` / `violated` /
  `indeterminate`, with `certification.assessmentReason` giving the one-line why.

  **`indeterminate` is not a pass.** It is returned when bytes were appended but the
  cross-reference chain could not be walked, the chain is incomplete, or a changed object's kind
  could not be read (objects inside an object stream, for instance). This is the same discipline as
  `validate_clauses` returning `needs_external_fact` rather than defaulting a check into a pass:
  this server disproves, and "could not be disproved" is a different statement from "is fine".

  `violatedByLaterChanges` (boolean) is kept for compatibility and equals
  `violationAssessment === 'violated'` — note that it therefore **collapses `indeterminate` to
  `false`**. Read `violationAssessment` when "could not tell" must not be mistaken for "fine".

- **`POL-REVIEW-DOCMDP-INDETERMINATE`** in `evaluate_policy`: an undetermined DocMDP assessment now
  raises the verdict to `human_review_required` too. Reviewing a handful of unreadable files is the
  cheaper error.

- **`RevisionObjectChange.changeClass`** — the machine-readable counterpart to `role`. `role` is
  prose for a reader and may be reworded; rules read `changeClass`.

### Notes

- Found by the C-3b signature-specimen corpus (PDFfamily `specs/25` §4.1.1): specimens certified at
  P=1 / P=2 / P=3 with the _same_ annotation appended afterwards. The 43-case boundary eval carries
  only a P=1 specimen, so 26 full runs never touched this path.

## [0.13.0] - 2026-07-29

### Fixed

- **A configured-but-unusable veraPDF is no longer treated as found (V-A3).** `PDF_VERIFY_VERAPDF`
  was accepted without checking that it points at something executable, while every other
  candidate location was checked with `access(X_OK)`. A stale path — the ordinary consequence of
  moving or upgrading veraPDF — therefore passed the lookup and only failed later inside
  `execFile`, so `validate_conformance` returned `veraPDF execution failed: spawn … ENOENT` and
  no report at all. The honest answer is "the validator you configured is not there, and nothing
  authoritative was run"; that is what it says now.

  A wrong setting is **not** silently replaced by another executable found on PATH. A verdict
  from a validator nobody chose is worse than no verdict: with `engine: "auto"` the report falls
  back to the native subset and states the non-execution, and with `engine: "verapdf"` it fails
  with the new code **`VERAPDF_NOT_AVAILABLE`** (`VERAPDF_NOT_FOUND` still means "not installed
  anywhere").

  Found by the family's boundary eval (`Document-Note/mcps/PDFfamily/evals/boundary`), whose E-6
  case could never be scored because the fallback it was written to observe did not exist.

### Added

- **`validate_conformance` reports whether the authoritative validation actually ran.** The
  report carries `authoritativeValidation`: `{ performed: true, validator, path }`, or
  `{ performed: false, reason, detail }` with `reason` one of `not_installed`,
  `configured_path_unusable` or `native_engine_requested`. In markdown it appears **above** the
  rule counts, not in the notes at the bottom — a reader who meets "13 checked, 13 passed" first
  has already formed a verdict by the time a footnote says veraPDF never spoke.

  `engine: "native"` said this implicitly before. Implicitly is the problem: a subset result is a
  weaker claim than a veraPDF result, not a lighter version of the same one, and "no violations
  detected" reads as a pass to anyone who does not already know the difference.

- **`evaluate_policy` carries the non-execution into its advisories.** When the archival check
  ran without veraPDF, an advisory says long-term preservation suitability is undetermined rather
  than confirmed. **The verdict is unchanged** — advisories never move it (this is the same shape
  as the V-A1 / V-A2 fixes in 0.7.1).

## [0.12.0] - 2026-07-28

### Added

- **`validate_clauses` now covers annotations (ISO 32000-2 §12.5).** The bundled constraint
  package moves from `@shuji-bonji/pdf-constraints` 0.1.0 to **0.3.0**, which adds a third
  domain, `annotation` (CT-ANNOT-1〜15): the appearance dictionary a writer owes, paragraph
  breaks in `Contents`, the syntax of `C` / `BM` / `F`, `QuadPoints` winding, the `Popup` and
  `IRT` relationships, and the rule that an annotation dictionary belongs to exactly one page.

  `AP` is the reason the domain was worth adding. ISO 32000-1 left the appearance dictionary
  optional and 32000-2 made it a `shall` for writers, so a validator built on 32000-1 — which is
  what PDF/UA-1 validation is — never asks the question. This is the same ground the font domain
  occupies: **things veraPDF is not looking for.**

  The domain list is read from the package, so `domains` and the tool description pick it up
  without a code change here.

- **Failures can now carry a Context line.** A constraint may attach a note explaining why its
  failure needs reading with care, and that note travels with the failure into the report.

  The case that forced it: R-12.5.6.10-5 requires `QuadPoints` vertices in counterclockwise
  order, and virtually every writer in existence uses Z order instead — deliberately, because
  following the clause literally breaks rendering in major viewers. Reported bare, that failure
  says "the vertex order is wrong" about almost every annotated PDF ever produced. It is true
  and it is misleading. **Context that does not travel with the failure does not exist.**

## [0.11.0] - 2026-07-27

### Added

- **PDF/A-4 can now be asked for (M-9).** `validate_conformance(flavour: "pdfa-4")` used to come
  back `INVALID_FLAVOUR`: the flavour parser accepted parts 1-3 only, so the family had no way
  to put a question about the newest part of ISO 19005 to veraPDF at all. `pdfa-4`, `pdfa-4e`
  and `pdfa-4f` are now accepted and mapped to veraPDF's profile ids `4` / `4e` / `4f`.

  The trap here is that **PDF/A-4 has no conformance level.** `4b` does not exist, and the old
  code defaulted an absent level to `b` — applied to part 4 that would have sent veraPDF a
  profile id no profile answers to. `E` and `F` are _variants_, not levels, and they are carried
  in the same field because they occupy the same slot in both places that name them: the
  `pdfaid:conformance` property and the veraPDF profile id. Combinations that name nothing real
  (`pdfa-4b`, `pdfa-2e`) are rejected here rather than passed downstream, and an XMP declaration
  that pairs part 4 with `B`, or part 2 with `F`, has the stray token dropped.

  Two native rules move, and **only two** — the native rule set was written from ISO 19005-1/-2,
  and ISO 19005-4 is outside this family's corpus (T2), so anything not visible from PDF 2.0
  itself is left to the oracle rather than guessed at:
  - `pdf-version` takes no range for part 4. PDF/A-4 is built on ISO 32000-2, so the file either
    carries a 2.0 header or it does not.
  - `output-intent` no longer applies to part 4. Whether -4 requires one unconditionally cannot
    be read from any text on hand, and asserting the -1..-3 requirement would have manufactured
    a failure out of a guess.

  Every native PDF/A-4 result now carries a note saying it ranks below veraPDF. Native rules
  passing on a PDF/A-4 file means less here than it does for the older parts, and the report
  says so rather than leaving the reader to know it.

  Measured against veraPDF 1.30.0: `pdfa-4` and `pdfa-4e` check 109 rules, `pdfa-4f` fails one
  more than either, and the violations come back with `ISO 19005-4:2020` rule ids — which is the
  evidence that the -4 profile is the one running, rather than a 1.7-era profile answering to a
  new name. `pdfa-4b` is still refused. PDF/UA-1 is unmoved at 106/106.

  Note on what this does _not_ change: PDF/A-4 remains **T2**. veraPDF having a profile for it is
  not the same as this family being able to read ISO 19005-4, so a -4 result is still "veraPDF
  judged this", never "conforms to ISO 19005-4".

## [0.10.0] - 2026-07-27

### Added

- **`verify_integrity` now says _which objects_ an incremental update wrote (V-F2 / Issue #8).**
  The tool could say "574 bytes were added after this signature" but not whether those bytes
  were an annotation, a form field value, or a page's content — which is the difference between
  a countersignature and a rewritten payment amount. It now walks the cross-reference chain in
  the raw bytes (`startxref` → `/Prev`, classic tables, cross-reference streams and
  hybrid-reference files) and reports, per revision, the objects added / rewritten / freed, each
  with the `/Type` written _in that revision_ and a plain-language role. Objects written after
  the last signed range are also collected into `objectChangesAfterLastSignature`, the shortlist
  UC-10 hands on for locating.

  **No verdict moves.** Incremental updates are legal (ISO 32000-2 §7.5.6), so this is facts,
  not judgement — `evaluate_policy` reads the same fields it always did and its rule table is
  untouched. The diff is deliberately not built on pdf-lib: pdf-lib merges the whole chain into
  one view of the document, which is precisely the information that has to be kept apart here.

  Three ways the naive version would have lied, and what was done about each:
  - **A linearised file** (ISO 32000-1 Annex F) carries two cross-reference sections for a
    single save. Following the chain turns that into "revision 2 added every object". The
    giveaway is that the newer section sits at a _lower_ offset; the two are merged back into
    the one revision they belong to. Measured on the reader's `linearized.pdf`: 2 revisions and
    10 phantom additions before, 1 revision after.
  - **A full save** ("Save As" rather than an incremental update) can rewrite six figures of
    objects — 224,065 in one 30 MB specimen. The listing is capped, `changeCount` keeps the
    true total, and the cut drops cross-reference/object-stream bookkeeping before content.
  - **A chain that cannot be walked returns `null`, never an empty list.** The two are
    indistinguishable to a reader otherwise, and "no diff" must not be readable as "nothing
    changed". A file whose last `startxref` points nowhere is reported explicitly as such: the
    bytes appended last are then not represented by any listed revision.

  Verified against 128 PDFs on hand (ISO specifications, generated fixtures, encrypted and
  linearised files, and a real sign-then-annotate specimen): 0 errors, 1 refusal — the
  deliberately corrupted one. On the sign-then-annotate specimen the diff separates the signing
  revision (signature dictionary, widget, AcroForm) from what followed it (a `Highlight`
  annotation and the page that now references it), which is the UC-10 question stated exactly.

  Object types are read from the raw bytes rather than from a parsed document, so they stay
  revision-accurate and keep working on encrypted files — dictionary keys and name values are
  not encrypted (ISO 32000-1 §7.6.2). Objects stored inside an object stream are the exception:
  they are flagged `inObjectStream` with no type rather than guessed at.

  A trial run against ISO 32000-2 itself set the last two numbers: at a cap of 200 the JSON
  response overran the 25,000-character limit and was cut mid-structure, and most of what filled
  it was object-stream members carrying nothing but their number. The cap is 25 per revision, and
  what survives the cut is ranked by how much it tells a reviewer — objects whose type could be
  read first, then object-stream members, then bookkeeping. Measured across the same 128 files,
  the largest `revisions` payload is now 11 KB.

## [0.9.0] - 2026-07-26

### Fixed

- **Roughly one signature in 256 was reported as unparseable (V-P1).** `/Contents` holds the CMS
  in a fixed-size slot padded with zero bytes, and the parser removed _every_ trailing zero to
  get the CMS back. But a DER blob may legitimately end with `0x00` — measured at 0.7% of
  signatures here — and cutting that byte truncates the structure. `fromBER` then rejects it,
  so a valid signature came back as "CMS payload is not valid BER/DER": a false alarm in the
  one direction that matters for a tool whose job is deciding whether to trust a document.

  The parser now takes the length from the DER header and cuts where the structure says it
  ends, falling back to the old behaviour only when the header is not a definite-length
  SEQUENCE. Measured over 600 generated signatures: 4 ended in `0x00` — every one of which the
  previous code broke — and all 600 now verify.

  It surfaced as a test that failed once every few hundred runs (`aia-tsa`, TSA trust
  evaluation), which is exactly what a 1/256 chance looks like from the outside. The regression
  test does not wait for that luck: it generates signatures until it draws one ending in
  `0x00`, then asserts both that the naive trim breaks it and that the current code does not.

### Added

- **`validate_clauses` — constraints mapped from ISO 32000-1/-2 clauses (T1).** This is ground
  the other tools do not cover: `validate_conformance` judges the PDF/A and PDF/UA _profiles_
  (and delegates to veraPDF for the authoritative answer), but a file can satisfy those and
  still violate the specification body. Embedding a CFF font program under `/FontFile2` —
  forbidden by Table 124 — is a real case that surfaced only as a viewer warning and was
  filed under "harmless" for two days.

  The mapping from clause to structural condition, and its evaluation, live in
  [@shuji-bonji/pdf-constraints](https://www.npmjs.com/package/@shuji-bonji/pdf-constraints);
  this server calls it and translates the result. The dependency is **pinned exactly**, and
  every report names the version that decided it — npx caches a server's dependency tree until
  the server's own version changes, so a range would neither deliver table updates nor keep the
  rules reproducible across environments.

  Results keep four states rather than collapsing into pass/fail. `needs_external_fact` exists
  because some clauses depend on facts the file does not contain — whether a font is a _subset_
  is known only to whoever made it — and defaulting those into a pass would manufacture silent
  approval. Failures carrying `traceOnly` are worded as _traces_: those clauses address the PDF
  processor, and §14.3.4 explicitly permits leaving an existing inconsistency alone, so the file
  shows that someone broke the rule, not that the last writer did.

  Since these are T1 clauses, a failure can be stated plainly with its clause ID — the wording
  comes from pdf-spec-mcp's `get_requirements`. The tool description, the `instructions` and
  both READMEs say the same thing about its limit: no failures means nothing in the _bundled_
  constraints could be disproved, never that the document conforms.

## [0.8.0] - 2026-07-25

### Added

- **PAdES results now say what they are: an observation, not a conformance verdict
  ([#9](https://github.com/shuji-bonji/pdf-verify-mcp/issues/9)).**

  `detect_pades_level` has always been structural — the tool description said so — but the
  _output_ did not. It read `Detected level: B-T`, which is indistinguishable from a verdict. So
  the level was being lifted into reports as "conforms to PAdES B-T", which this server has no
  standing to claim: ETSI EN 319 142 is not in the family's corpus, and unlike PDF/A there is no
  third-party validator to delegate the judgement to.
  - **`normativeBasis: 'T3'`** on every `PadesLevelReport`, and carried through
    `evaluate_policy`'s `facts.padesLevels`. Machine-readable, so a caller can branch on it
    instead of parsing prose.
  - The note is now _"The structure matches PAdES B-T … This is an observation of structure, not a
    conformance verdict"_. The markdown puts that caveat **above** the levels, because a caveat
    printed after the number is read after the number.
  - The two PAdES advisories keep their existing wording (callers match on it) and gain a clause
    saying the level is inferred from structure, not from ETSI text.
  - `evaluate_policy`'s notes gain one line, only when the document has signatures — no
    disclaimer where there is nothing to disclaim. Its `## PAdES levels` heading carries the
    caveat too: a note in the trailing Notes section is read _after_ the number it qualifies.

- **The server now sends `instructions` on `initialize`.** This server is read as _proving_
  conformance and trust; it can only disprove. The instructions state that, then set out the
  three tiers (T1 quotable / T2 veraPDF decides / T3 observation only) so that a caller knows
  which vocabulary a given result licenses. They also restate the two limits that get forgotten
  most: a `valid` verdict without trust anchors is cryptography, not identity; and if revocation
  could not be checked, "not revoked" cannot be claimed either.

### Changed

- `specs/09 §2` (family scope) previously defined T3 as _"hold; issue no verdict"_, which
  contradicted a tool that returns four levels. The boundary has been redrawn: **T3 forbids a
  conformance verdict, not an observation of structure.** "This signature has an RFC 3161
  timestamp and a DSS covering the signer" is a fact in the file; "this conforms to B-LT" needs
  the standard. The same distinction `pdf-reader-mcp` makes about itself — and `detect_pades_level`
  was already named for it (`detect`, not `validate`).

## [0.7.1] - 2026-07-23

### Fixed (`evaluate_policy` advisory gaps — [FINDINGS-2026-07-20](docs/FINDINGS-2026-07-20.md))

Two cases where a fact that should reach the caller was silently dropped. Both
are **advisory-only — the verdict never changes**; the deterministic rule engine
is untouched. Found during live pdf-trust Skill trialling (PDF family ④).

- **V-A1 — post-signing changes on non-certified signatures are now surfaced.**
  Previously the "bytes were added after the signed range" fact only reached
  `facts`/`advisories` through the DocMDP (`certification?.`) path, so an
  ordinary (non-certified) signature followed by an incremental update produced
  no facts entry and no advisory at all. `evaluate_policy` now (a) exposes
  `incrementalUpdateCount`, `lastSignatureCoversFile` and
  `signaturesWithLaterChanges` in the returned `facts`, and (b) adds a
  non-certified advisory when content was added after signing. Incremental
  updates are legal in PDF (counter-signatures, DSS/LTV, annotations), so the
  verdict is deliberately unchanged; the certified path already reports its own
  case, so the new advisory stays silent there to avoid double-reporting.

- **V-A2 — non-PAdES (`level === null`) signatures no longer slip past the
  PAdES advisory.** The `p.level !== null` guard (added to stop
  `order.indexOf(null) === -1` mis-sorting) excluded legacy
  `adbe.pkcs7.detached` / ISO 32000-1 signatures from the PAdES-level check —
  even though they have weaker long-term verifiability than B-B (no signature
  timestamp, no DSS). They now get a distinct advisory that does not presuppose
  a PAdES baseline (the B-B "consider LTV augmentation" wording only applies to
  actual PAdES signatures). Verdict unchanged.

## [0.7.0] - 2026-07-19

### Added (Issue [#4](https://github.com/shuji-bonji/pdf-verify-mcp/issues/4))

- **`evaluate_policy` — deterministic 4-value trust verdict.** "The judge is
  code, the narrative is the LLM": the pdf-trust skill's judgment table
  (SKILL.md + profile references) is now a fixed rule engine
  (`services/policy-engine.ts`) over the facts produced by the existing tools.
  Same facts + same profile = same verdict, immune to LLM interpretation
  drift, content over-fitting, and silent model updates.
  - Runs `verify_signatures` / `verify_integrity` / `detect_pades_level`
    internally (plus `validate_conformance` for long-term-preservation
    profiles) from a `file_path` — the LLM never sits between the facts and
    the verdict. The long-term check always targets PDF/A: when the document
    declares no PDF/A flavour, `pdfa-2b` is forced so that a PDF/UA-only
    declaration cannot re-route preservation checking to accessibility
    (found in live trialling).
  - Profiles: `general`, `contract` (signature required, B-T recommended),
    `financial` (long-term checks, B-LT recommended), `legal`, `medical`
    (most conservative — use_with_caution escalates to
    human_review_required), `government` (long-term checks, B-LTA
    recommended).
  - Returns `verdict`, `firedRules` (rule IDs with per-rule verdict and
    reason), `advisories` (recommendations that never change the verdict,
    e.g. LTV augmentation), and a compact facts summary.
  - Verdict severity: reject > human_review_required > use_with_caution >
    trust_and_use. `trust_and_use` requires all signatures valid + trusted +
    revocation confirmed good and no rule fired.
  - Rules: POL-REJECT-INVALID / POL-REJECT-REVOKED /
    POL-REVIEW-INDETERMINATE / POL-REVIEW-DOCMDP-VIOLATION /
    POL-REVIEW-UNSIGNED-REQUIRED / POL-CAUTION-UNSIGNED /
    POL-CAUTION-TRUST-NOT-EVALUATED / POL-CAUTION-TRUST-UNTRUSTED /
    POL-CAUTION-REVOCATION-UNKNOWN / POL-CAUTION-WEAK-DIGEST /
    POL-ESCALATE-CAUTION.

## [0.6.3] - 2026-07-19

Encrypted-document handling for PDF/UA validation
([#7](https://github.com/shuji-bonji/pdf-verify-mcp/issues/7)).

### Fixed

- **Encrypted documents no longer produce false PDF/UA violations.**
  Previously `validate_conformance` read an encrypted document's ciphertext
  structures as-is, so a tagged document failed `ua-struct-tree`
  ("No /StructTreeRoot") and two rules crashed with raw pdf-lib exceptions.
  Now:
  - The document is **decrypted first** (new `services/decrypt-document.ts`,
    built on the v0.5 decryptor): every raw stream/string in the xref is
    decrypted — including encrypted object streams recovered from pdf-lib's
    `PDFInvalidObject` — /Encrypt is dropped, and the plaintext rebuild is
    validated. The empty user password is tried automatically, so
    permission-encrypted PDFs validate fully with no parameters. Decrypted
    object streams are **expanded into plain indirect objects** before
    serialization: pdf-lib tolerates xref entries missing for ObjStm-contained
    objects, but qpdf/veraPDF correctly reject them (found because veraPDF
    returned no validation result on the rebuild; after expansion the rebuild
    passes veraPDF 106/106 on the reference fixture).
  - `ua-no-encryption-barrier` is still judged against the **original**
    /Encrypt dictionary (ISO 14289-1, 7.16) — decryption does not hide a
    cleared accessibility bit.
  - When decryption is impossible (unknown password), structure-dependent
    rules are reported as **`checked: false` / `skippedRules`** instead of
    failed — a skipped rule is neither a pass nor a violation. Only
    `ua-no-encryption-barrier` still runs (the /Encrypt dictionary is
    plaintext). `engine: "verapdf"` raises `ENCRYPTED_PDF` instead, since
    veraPDF cannot read the file either.
  - Signature `/Contents`, XRef streams, and (when `/EncryptMetadata` is
    false) Metadata streams are never decrypted, per ISO 32000-2 §7.6.2 /
    §7.5.8.2.
  - Rule-check exceptions now say "Rule check could not complete (the
    document structure may be malformed or unreadable)" instead of leaking
    raw pdf-lib messages.
  - PDF/A is intentionally unchanged: ISO 19005 forbids encryption outright,
    so an encrypted file is judged as-is.

### Added

- `validate_conformance` gains a **`password`** parameter (same semantics as
  `verify_signatures`).

## [0.6.2] - 2026-07-19

Spec-conformance fixes from the pdf-spec-mcp audit
([#5](https://github.com/shuji-bonji/pdf-verify-mcp/issues/5)), each traced to
the ISO originals via pdf-spec-mcp.

### Fixed

- **`ua-title` now requires XMP `dc:title`** (ISO 14289-1, 7.1). The rule
  previously accepted Info `/Title` as an alternative, but the spec requires
  the Metadata stream to contain `dc:title` and states that a conforming
  reader shall ignore the document information dictionary. A document with
  only Info `/Title` now fails, with a detail explaining the difference.
- **DocMDP P=1 no longer flags DSS/document-timestamp updates as violations**
  (ISO 32000-2 §12.8.2.2). The spec permits "subsequent DSS (12.8.4.3) and/or
  document timestamp (12.8.5) incremental updates" even when P=1. When bytes
  were added after a P=1 certification but a DSS and/or a later document
  timestamp is present, `verify_integrity` reports
  `violatedByLaterChanges: false` with the new
  `certification.laterChangesAppearLtvOnly: true` and an explanatory note.
  Detection is structural — object-level confirmation that the updates
  contain nothing else is not performed, and the note says so. This removes
  the false "violated" verdict on legitimate B-LT/B-LTA documents that
  pdf-trust audits depend on.
- **`ua-no-encryption-barrier` now actually inspects `/Encrypt /P` bit 10**
  (clause corrected from "7.1 (10)" to ISO 14289-1, 7.16). Previously the rule
  failed every encrypted document with "could not be verified here". It now
  reads the encryption dictionary: bit 10 set passes, bit 10 clear (or a
  missing `/P` key, which 7.16 also forbids) fails. Severity raised from
  `warning` to `error` accordingly.

## [0.6.1] - 2026-07-16

Maintainability release addressing the refactoring suggestions from the 16 July
code review ([#2](https://github.com/shuji-bonji/pdf-verify-mcp/issues/2)).
No behaviour changes to verification results.

### Changed

- **Certificate/CRL name matching** goes through a single `canonicalName()` in
  `src/utils/rdn.ts`. Four copies of the same raw-OID `type=value` join
  (`subjectName`, `issuerName`, `crlIssuerName`, and the inline rebuild in
  `findIssuerCert`) are gone. `formatRdn` (display) and `canonicalName`
  (matching) are documented as intentionally separate — they use different
  separators and attribute names.
- **PDF/UA rule engine**: the `/RoleMap` is built once in `validatePdfuaNative`
  and passed to rules via the context (the `WeakMap` cache is no longer needed).
  The structure-tree walk is now iterative with an explicit stack, so deeply
  nested trees cannot overflow the call stack; `/K` document order is preserved.
- **XMP identification helpers**: `extractPdfaId()` / `extractPdfuaPart()` in
  `conformance.ts` are now the single home of the `pdfaid`/`pdfuaid` regexes,
  shared by `identify_conformance`, flavour resolution, PDF/UA auto-selection,
  and the `ua-xmp-declaration` rule (three duplicated copies removed).
- **`PDFDocument.load` options centralised** in `loadPdfDocument()`
  (`pdf-parser.ts`), shared by parsing and both native conformance paths.
- **`validate_conformance` tool description** derives the native rule counts
  from the rule sets (was hard-coded "~15"/"~12"), so the numbers stay accurate
  as rules are added.
- **Heading-hierarchy rule** documents its known limitation: levels are checked
  in document order across the whole tree, so branch-local level restarts are
  not distinguished. A redundant branch in the no-headings path was removed.
- Rule-check exceptions in both native engines are now also logged at debug
  level (`DEBUG` env var); the failure was already surfaced in the rule detail.
- The biome version is pinned to an exact `2.5.4` (was `^2.3.14`, while the
  installed toolchain had moved to 2.5.4), and `biome.json`'s `$schema` now
  matches. Biome's formatting output changes between minor releases, so a caret
  range let a local `npm install` drift ahead of the pinned config and report
  diffs on files nobody had touched.
- Claude plugin manifest (`.claude-plugin/plugin.json`) version synchronised;
  its description now mentions PDF/UA (ISO 14289) alongside PDF/A.

## [0.6.0] - 2026-07-16

### Added

- **PDF/UA validation (ISO 14289)** in `validate_conformance` via
  `flavour: "pdfua-1"` / `"pdfua-2"`. Accessibility conformance was previously
  out of scope and deferred to pdf-reader-mcp's `validate_tagged`.

  The split now follows the family's boundary rule — reader reports _what is in_
  a document, verify judges _whether it conforms_. `validate_tagged` inspects the
  structure tree; conformance judgments belong here alongside PDF/A.
  - **veraPDF** is delegated to with `--flavour ua1` / `ua2` when installed
    (authoritative).
  - **Native subset (12 rules)** otherwise: `MarkInfo`/`Marked`, `StructTreeRoot`,
    `pdfuaid` declaration, `/Lang`, `DisplayDocTitle`, document title, Figure
    `/Alt`, image tagging, heading hierarchy, table `TH`/`TR`, Link `/Contents`,
    encryption barrier. Tags are resolved through `/RoleMap`, and the structure
    tree is walked via `/K` so heading order is preserved.

- **Rule severity** for PDF/UA native violations: `error` (definitive violation)
  vs `warning` (likely a problem, or only partly machine-checkable). Only `error`
  rules can set `compliant: false` — accessibility is not fully decidable by
  machine, and the report says so rather than implying certification.

### Changed

- Flavour resolution: an explicit `pdfua-*` flavour selects PDF/UA. Without one,
  PDF/UA is auto-selected only when the document declares PDF/UA and _not_ PDF/A;
  when both are declared PDF/A wins (unchanged behaviour) and a note points at
  `pdfua-1`.
- `validate_conformance` is retitled "Validate PDF/A and PDF/UA Conformance".

### Notes

Two PDF/UA rules exceed what pdf-reader-mcp's `validate_tagged` can check:
Figure `/Alt` presence (reader counts Figure tags but never reads the attribute)
and Link `/Contents`. Heading-order checking is equivalent. This is a migration
of responsibility, not a copy.

The veraPDF delegation was verified against a real installation: `--flavour ua1`
returned 106 rule results, and every native finding was corroborated. The native
subset deliberately stops where pdf-lib does — checks that need content-stream
analysis (7.1-3 content marked as artifact/tagged, 7.2-34 language of page
content, 7.18.1-1 annotations nested in Annot tags, 7.18.3-1 `/Tabs`) are left
to veraPDF rather than approximated.

## [0.5.2] - 2026-07-14

### Added

- **Claude Code plugin manifest** (`.claude-plugin/plugin.json`): the server can
  now be installed as a plugin from the
  [shuji-bonji/claude-plugins](https://github.com/shuji-bonji/claude-plugins)
  marketplace (`/plugin install pdf-verify-mcp@shuji-bonji`) in addition to the
  manual `mcpServers` config.

### Changed

- READMEs (en/ja) document the plugin installation route.

## [0.5.1] - 2026-07-13

Fixes from a consolidated code review (security & correctness).

### Fixed

- **Encrypted PDF password validation (R2–R4)**: `create()` now verifies the
  user password against /U (Algorithm 4/5). Previously any password derived a
  key and reported `decrypted: true`, emitting mojibake for wrong passwords.
- **AES-256 (R6) key derivation off-by-one**: Algorithm 2.B termination is now
  `round − 31` (iteration count − 32), matching pdf.js / iText / mupdf. Fixes a
  rare (~1%) boundary case where the correct empty password was rejected.
- **CRL trust**: fetched (online) CRLs are now matched to the certificate's
  issuer and their signature is verified with the issuer certificate. An
  unverified CRL is reported as `unknown` with a caveat instead of being
  trusted to force an `invalid` verdict. Applies to embedded CRLs too.
- **AESV3 key-length guard**: AES-256 uses the file key directly and a
  key/algorithm length mismatch is handled without emitting ciphertext.
- **stdout guard**: moved to a side-effect module imported first, so it is
  installed before dependency modules are evaluated (ESM import hoisting).
- **certificatePath** now renders as `CN=..., O=...` (shared `formatRdn`)
  instead of raw attribute OIDs.
- Tool descriptions updated: removed stale "not supported in v0.1" notes for
  trust evaluation, LTV validation, and conformance validation; documented the
  `verify_signatures` `password` argument.
- `pdfaid:conformance` regex corrected from `[A-Ua-u]` (a range that also
  matched C, K, …) to `[ABUabu]`.

### Added

- qpdf-based end-to-end decryption tests (AES-256/AES-128/RC4 permission
  encryption + wrong/missing password regression). CI installs qpdf.

## [0.5.0] - 2026-07-13

### Added

- Encrypted PDF decryption (ISO 32000-1 §7.6 Standard Security Handler):
  permission-encrypted PDFs (empty user password) are decrypted automatically,
  and a `password` parameter handles reader-password PDFs. Supports RC4
  (R2–R4), AES-128 (AESV2), and AES-256 (AESV3, R6). RC4 is implemented in
  pure JS since OpenSSL 3 disables it.
  - String metadata (field name, /M, /Reason, /Location) and the XMP stream
    are now recovered from encrypted documents instead of being omitted.
  - `ParsedPdf.decrypted` reports whether decryption succeeded.
- `verify_signatures` gains a `password` argument.

## [0.4.0] - Unreleased

### Added

- AIA chain completion (`check_revocation: "online"`): when the issuer
  certificate is not embedded in the CMS/DSS, it is fetched via the AIA
  caIssuers access method (bare DER or PKCS#7 bundle, depth-limited).
  This enables OCSP and full chain evaluation for signatures that embed
  only the leaf certificate (e.g. AWS invoices).
- TSA trust evaluation: when trust anchors are provided, the TSA certificate
  chain of signature timestamps (`tsaTrust` on the timestamp result) and
  document timestamps (report-level `trust`) is evaluated.

### Fixed

- Test fixture generator: XMP metadata stream /Length was counted in UTF-8
  while the template serializes as latin1 (flagged by veraPDF).

## [0.3.0] - Unreleased

### Added

- `validate_conformance`: PDF/A validation (ISO 19005) with a hybrid engine.
  - veraPDF delegation when installed (`PDF_VERIFY_VERAPDF` env var or on
    PATH) — authoritative results via `--format json`.
  - Native fallback: a built-in subset of ~15 high-value rules (encryption,
    trailer /ID, LZW/Crypt filters, PDF version limits, XMP declaration,
    OutputIntent, font embedding, JavaScript / prohibited actions, embedded
    files and transparency for A-1, XFA, NeedAppearances, catalog /AA), each
    with its ISO 19005 clause reference.
  - `flavour` parameter (e.g. "pdfa-2b"; defaults to the XMP declaration) and
    `engine` parameter ('auto' / 'verapdf' / 'native').
  - Native results are reported honestly: violations mean definitively
    non-compliant; all-passed means "no violations in the checked subset",
    never certification.
- PDF/UA documents get a pointer to pdf-reader-mcp's `validate_tagged`
  (accessibility validation stays in the reader's scope).

## [0.2.0] - Unreleased

### Added

- Trust chain evaluation: `verify_signatures` accepts `trust_anchors` (PEM/DER
  file paths) and reads the `PDF_VERIFY_TRUST_ANCHORS` env var (directory).
  Reports `trusted` / `untrusted` / `not_evaluated` with the certificate path,
  validated at the signing time via pkijs CertificateChainValidationEngine.
- Revocation checking: `check_revocation` parameter (`none` / `embedded` /
  `online`). Embedded mode parses OCSP responses and CRLs from the DSS and the
  CMS payload; online mode additionally queries the OCSP responder (AIA) and
  CRL distribution points over HTTP. A revoked signer forces verdict `invalid`.
- RFC 3161 timestamp verification: signature timestamps (unsigned attribute)
  and document timestamps are now fully verified — messageImprint match plus
  TSA CMS signature — with TSA subject and genTime reported.
- Content-level LTV validation in `detect_pades_level`: B-LT / B-LTA now
  require DSS revocation data that actually covers the signer certificate
  (otherwise the level is capped at B-T with an explanatory note).
- DSS parsing: Certs / OCSPs / CRLs streams are decoded and reported.
- Test fixtures: CA-chained certificates, CRLs, and RFC 3161 timestamp tokens
  generated in-memory; DSS embedding support in the PDF template builder.

### Fixed

- Large CRLs (e.g. DigiCert, ~500KB with tens of thousands of revoked entries)
  failed to parse because asn1js's default limit is maxNodes=10,000.
  Revocation structures are now parsed with raised limits
  (maxNodes 5M / maxContentLength 64MB).

### Changed

- `trust` in the verify_signatures report is now an object
  (`{ status, detail, certificatePath }`) instead of the fixed string
  `'not_evaluated'`.
- `verify_signatures` tool annotation `openWorldHint` is now `true`
  (online revocation may reach OCSP/CRL endpoints).

## [0.1.0] - Unreleased

### Added

- `verify_signatures`: cryptographic verification of PDF digital signatures
  (ByteRange digest vs CMS messageDigest, PKCS#7/CMS signature verification via pkijs,
  certificate summary). Supports `ETSI.CAdES.detached`, `adbe.pkcs7.detached`, and
  `ETSI.RFC3161` document timestamps (messageImprint check).
- `verify_integrity`: tamper detection via incremental update analysis,
  bytes-after-signed-range detection, and DocMDP certification violation checks.
- `detect_pades_level`: structural PAdES baseline level detection (B-B / B-T / B-LT / B-LTA).
- `identify_conformance`: PDF/A / PDF/UA declaration identification from XMP metadata.
- Reproducible test fixtures: self-signed certificate and signed/tampered PDFs
  generated in-memory with pkijs + WebCrypto (no binary assets).
- Encrypted PDF handling: string metadata (field name, /M, /Reason, /Location)
  is suppressed with an explanatory note instead of emitting undecodable
  ciphertext; cryptographic verification is unaffected.
- Legacy algorithm fallback: MD5-based signatures (e.g. AWS invoices) are
  verified via node:crypto since WebCrypto lacks MD5. Weak digest algorithms
  (MD5, SHA-1) are flagged in the report notes.

### Notes

- Trust chain evaluation and revocation checking are out of scope in v0.1;
  all verdicts carry `trust: 'not_evaluated'`.
