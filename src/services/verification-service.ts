/**
 * Verification orchestration: combines pdf-parser and cms-verifier
 * into the reports returned by the MCP tools.
 */

import type * as pkijs from 'pkijs';
import {
  DOCMDP_PERMISSIONS,
  MAX_REVISIONS,
  PadesLevel,
  RevocationMode,
  RevocationStatus,
  SUB_FILTER,
  TrustStatus,
  Verdict,
  WEAK_DIGESTS,
} from '../constants.js';
import type {
  CmsVerificationResult,
  DocMdpAssessment,
  DocMdpChangeClass,
  IntegrityReport,
  PadesLevelReport,
  ParsedPdf,
  RevisionChainCoverage,
  RevisionChainEnd,
  RevisionCountAgreement,
  RevisionCountCause,
  RevisionObjectChange,
  RevisionSummary,
  RevisionTrailerChange,
  SignatureField,
  SignatureVerificationReport,
  Truncation,
  TrustResult,
  ValidationTime,
} from '../types.js';
import { isFileChanged } from '../utils/error-handler.js';
import { capArray } from '../utils/truncation.js';
import {
  extractCmsArtifacts,
  verifyCms,
  verifyTimestampImprint,
  verifyTimestampToken,
} from './cms-verifier.js';
import {
  coversEntireFile,
  keyNotDerived,
  objectsAfterEof,
  readingScopeOf,
  signaturesCutOff,
  signaturesUnreachable,
} from './pdf-parser.js';
import { diffRevisions } from './revision-diff.js';
import {
  checkRevocation,
  type EmbeddedCrl,
  type EmbeddedOcsp,
  evaluateTrust,
  fetchMissingIssuers,
  parseCertificates,
  parseCrls,
  parseOcspResponses,
  type RevocationPolicy,
  tagCrls,
  tagOcsps,
} from './revocation.js';
import { type SignedContent, signedContentOf } from './signed-content.js';
import { loadTrustAnchors, loadTrustedOcspResponders } from './trust-store.js';

function bytesAfterRange(fileSize: number, byteRange: number[] | null): number | null {
  if (byteRange?.length !== 4) return null;
  return fileSize - (byteRange[2] + byteRange[3]);
}

export interface VerifyOptions {
  /**
   * Verify only the first N signature fields (v0.29.0, #18). Fields beyond
   * are not verified at all — the caller reports them as truncated.
   * Omit to verify every field (evaluate_policy does).
   */
  maxSignatures?: number;
  /** PEM/DER file paths for trust anchors (merged with PDF_VERIFY_TRUST_ANCHORS) */
  trustAnchorPaths?: string[];
  /** Revocation checking mode (default: embedded) */
  revocationMode?: RevocationMode;
  /**
   * Seconds before the validation time that a CRL / OCSP response may have
   * been issued and still support "good" (default 24 h) — v0.28.0
   */
  revocationFreshnessSeconds?: number;
  /** PEM/DER file paths of locally trusted OCSP responders — v0.28.0 */
  trustedOcspResponderPaths?: string[];
}

// Note: the `password` option is handled at parse time (see parsePdf),
// so it is not part of VerifyOptions.

const NOT_EVALUATED_TRUST: TrustResult = {
  status: TrustStatus.NOT_EVALUATED,
  detail: null,
  certificatePath: null,
  chainRevocation: null,
};

/** A verified document timestamp usable as proof of existence (v0.27.0) */
export interface DocTimestampProof {
  /** Start of the timestamp's /Contents: everything before it is covered */
  coversUpTo: number;
  genTime: Date;
}

/** TSA trust is required only when the caller supplied trust anchors */
function tsaAcceptable(trust: TrustResult | null, anchorsGiven: boolean): boolean {
  return !anchorsGiven || trust?.status === TrustStatus.TRUSTED;
}

/** Collect document timestamps that verify (imprint + TSA signature [+ TSA trust]) */
async function collectDocTimestampProofs(
  parsed: ParsedPdf,
  trustAnchors: pkijs.Certificate[],
  dssCerts: pkijs.Certificate[],
): Promise<DocTimestampProof[]> {
  const proofs: DocTimestampProof[] = [];
  for (const sig of parsed.signatures) {
    if (!(sig.isDocumentTimestamp || sig.subFilter === SUB_FILTER.ETSI_RFC3161)) continue;
    if (sig.byteRange?.length !== 4 || !sig.contents || sig.contents.length === 0) continue;
    let signedBytes: SignedContent;
    try {
      signedBytes = signedContentOf(parsed.input, sig.byteRange);
    } catch {
      continue;
    }
    const token = await verifyTimestampToken(sig.contents, signedBytes);
    if (token.imprintMatches !== true || !token.signatureVerified || !token.genTime) continue;
    let trust: TrustResult | null = null;
    const tsa = extractCmsArtifacts(sig.contents);
    if (tsa?.signerCert && trustAnchors.length > 0) {
      trust = await evaluateTrust({
        signerCert: tsa.signerCert,
        availableCerts: [...tsa.certificates, ...dssCerts],
        trustAnchors,
        checkDate: new Date(),
      });
    }
    if (!tsaAcceptable(trust, trustAnchors.length > 0)) continue;
    proofs.push({ coversUpTo: sig.byteRange[1], genTime: new Date(token.genTime) });
  }
  return proofs;
}

/**
 * Pick the validation time (ISO 32000-2 §12.8.3.4.5 b) / §12.8.3.4.6):
 * 1. a verified signature timestamp of this signature,
 * 2. the earliest verified document timestamp that covers this signature,
 * 3. the current time.
 * The CMS signingTime attribute is written by the signer and is not proof.
 */
export function chooseValidationTime(
  sig: SignatureField,
  signatureTimestamp: CmsVerificationResult['signatureTimestamp'],
  anchorsGiven: boolean,
  docProofs: DocTimestampProof[],
): ValidationTime {
  if (
    signatureTimestamp?.imprintMatches === true &&
    signatureTimestamp.signatureVerified &&
    signatureTimestamp.genTime &&
    tsaAcceptable(signatureTimestamp.tsaTrust, anchorsGiven)
  ) {
    return { time: signatureTimestamp.genTime, source: 'signature_timestamp' };
  }
  const br = sig.byteRange;
  if (br?.length === 4) {
    const sigEnd = br[2] + br[3];
    const covering = docProofs
      .filter((p) => sigEnd <= p.coversUpTo)
      .sort((a, b) => a.genTime.getTime() - b.genTime.getTime());
    if (covering.length > 0) {
      return { time: covering[0].genTime.toISOString(), source: 'document_timestamp' };
    }
  }
  return { time: new Date().toISOString(), source: 'current_time' };
}

/** Verify all signatures in the document */
export async function verifySignatures(
  parsed: ParsedPdf,
  options: VerifyOptions = {},
): Promise<SignatureVerificationReport[]> {
  const reports: SignatureVerificationReport[] = [];
  const revocationMode = options.revocationMode ?? RevocationMode.EMBEDDED;
  const trustStore = await loadTrustAnchors(options.trustAnchorPaths ?? []);
  const anchorsGiven = trustStore.certificates.length > 0;
  const responderStore = await loadTrustedOcspResponders(options.trustedOcspResponderPaths ?? []);
  const freshnessSeconds = options.revocationFreshnessSeconds;
  const online = revocationMode === RevocationMode.ONLINE;
  /** Revocation policy for a given set of embedded data (null = do not check) */
  const policyFor = (
    embeddedOcsps: EmbeddedOcsp[],
    embeddedCrls: EmbeddedCrl[],
  ): RevocationPolicy | undefined =>
    revocationMode === RevocationMode.NONE
      ? undefined
      : {
          embeddedOcsps,
          embeddedCrls,
          online,
          freshnessSeconds,
          trustedResponders: responderStore.certificates,
        };

  // DSS materials are shared by all signatures in the document
  const dssCerts = parseCertificates(parsed.dss?.certs ?? []);
  const dssOcsps = tagOcsps(parseOcspResponses(parsed.dss?.ocsps ?? []), 'dss');
  const dssCrls = tagCrls(parseCrls(parsed.dss?.crls ?? []), 'dss');
  const docProofs = await collectDocTimestampProofs(parsed, trustStore.certificates, dssCerts);
  const fields =
    options.maxSignatures === undefined
      ? parsed.signatures
      : parsed.signatures.slice(0, options.maxSignatures);

  for (const sig of fields) {
    const notes: string[] = [];
    const report: SignatureVerificationReport = {
      fieldName: sig.fieldName,
      subFilter: sig.subFilter,
      verdict: Verdict.INDETERMINATE,
      trust: { ...NOT_EVALUATED_TRUST },
      revocation: null,
      validationTime: null,
      coversEntireFile: null,
      bytesAfterSignedRange: null,
      cms: null,
      signingTimeDictionary: sig.signingTimeDictionary,
      reason: sig.reason,
      location: sig.location,
      isDocumentTimestamp: sig.isDocumentTimestamp,
      notes,
    };

    for (const err of trustStore.errors) {
      notes.push(`Trust anchor load error: ${err}`);
    }
    for (const err of responderStore.errors) {
      notes.push(`Trusted OCSP responder load error: ${err}`);
    }

    if (parsed.isEncrypted && parsed.decrypted) {
      notes.push('Document is encrypted; decryption succeeded and string metadata was recovered.');
    } else if (parsed.isEncrypted) {
      notes.push(
        'Document is encrypted and could not be decrypted (wrong password or unsupported handler); string metadata was omitted. Cryptographic verification is unaffected. Pass "password" if this is a reader-password PDF.',
      );
    }

    if (!sig.byteRange || !sig.contents || sig.contents.length === 0) {
      notes.push('Signature field is unsigned or missing ByteRange/Contents.');
      reports.push(report);
      continue;
    }

    report.coversEntireFile = coversEntireFile(parsed.fileSize, sig.byteRange);
    report.bytesAfterSignedRange = bytesAfterRange(parsed.fileSize, sig.byteRange);

    let signedBytes: SignedContent;
    try {
      signedBytes = signedContentOf(parsed.input, sig.byteRange);
    } catch (error) {
      report.verdict = Verdict.INVALID;
      notes.push(`ByteRange is invalid: ${error instanceof Error ? error.message : String(error)}`);
      reports.push(report);
      continue;
    }

    if (sig.isDocumentTimestamp || sig.subFilter === SUB_FILTER.ETSI_RFC3161) {
      const imprintMatches = await verifyTimestampImprint(sig.contents, signedBytes);
      const cms = await verifyCms(sig.contents, signedBytes);
      report.cms = cms;
      cms.digestMatches = imprintMatches;
      if (imprintMatches === false) {
        report.verdict = Verdict.INVALID;
        notes.push(
          'Timestamp messageImprint does not match the signed bytes — possible tampering.',
        );
      } else if (imprintMatches === true && cms.signatureVerified) {
        report.verdict = Verdict.VALID;
        notes.push('Document timestamp verified.');
      } else if (imprintMatches === true && !cms.signatureVerified && !cms.error) {
        // Same rule as ordinary signatures: a signature that was computed and
        // came back false is a disproof (INVALID); only "could not measure"
        // stays INDETERMINATE.
        report.verdict = Verdict.INVALID;
        notes.push(
          'Timestamp messageImprint matches, but the TSA signature failed cryptographic verification.',
        );
      } else {
        notes.push('Document timestamp could not be fully verified.');
      }

      // v0.4: evaluate the TSA chain of a document timestamp against anchors
      const tsaArtifacts = extractCmsArtifacts(sig.contents);
      if (tsaArtifacts?.signerCert && anchorsGiven) {
        const now = new Date();
        report.validationTime = { time: now.toISOString(), source: 'current_time' };
        report.trust = await evaluateTrust({
          signerCert: tsaArtifacts.signerCert,
          availableCerts: [...tsaArtifacts.certificates, ...dssCerts],
          trustAnchors: trustStore.certificates,
          checkDate: now,
          revocation: policyFor(dssOcsps, dssCrls),
        });
      }
      reports.push(report);
      continue;
    }

    if (
      sig.subFilter !== SUB_FILTER.ADBE_PKCS7_DETACHED &&
      sig.subFilter !== SUB_FILTER.ETSI_CADES_DETACHED
    ) {
      notes.push(
        `SubFilter "${sig.subFilter ?? '(none)'}" is not supported ` +
          `(supported: adbe.pkcs7.detached, ETSI.CAdES.detached, ETSI.RFC3161).`,
      );
      reports.push(report);
      continue;
    }

    const cms = await verifyCms(sig.contents, signedBytes);
    report.cms = cms;

    if (cms.digestMatches === false) {
      report.verdict = Verdict.INVALID;
      notes.push(
        'ByteRange digest does not match the CMS messageDigest — the signed bytes were altered.',
      );
    } else if (!cms.signatureVerified) {
      report.verdict = cms.error ? Verdict.INDETERMINATE : Verdict.INVALID;
      notes.push(
        cms.error
          ? `Verification could not complete: ${cms.error}`
          : 'Cryptographic signature verification failed.',
      );
    } else {
      report.verdict = Verdict.VALID;
      notes.push('Signature is cryptographically valid.');
    }

    // v0.2: trust chain evaluation and revocation checking
    const artifacts = extractCmsArtifacts(sig.contents);
    if (artifacts?.signerCert) {
      const availableCerts = [...artifacts.certificates, ...dssCerts];
      // v0.27.0 (#15): OCSP and CRLs from every place a PDF can hold them
      const embeddedOcsps = [
        ...dssOcsps,
        ...tagOcsps(artifacts.archival.ocsps, 'cms_revocation_info_archival'),
      ];
      const embeddedCrls = [
        ...tagCrls(artifacts.crls, 'cms_signed_data'),
        ...tagCrls(artifacts.archival.crls, 'cms_revocation_info_archival'),
        ...dssCrls,
      ];

      // v0.4: complete the chain via AIA caIssuers (online mode only)
      if (revocationMode === RevocationMode.ONLINE) {
        const fetchedIssuers = await fetchMissingIssuers(artifacts.signerCert, availableCerts);
        if (fetchedIssuers.length > 0) {
          availableCerts.push(...fetchedIssuers);
          notes.push(
            `Fetched ${fetchedIssuers.length} issuer certificate(s) via AIA caIssuers to complete the chain.`,
          );
        }
      }

      // v0.4: evaluate the TSA chain against trust anchors — before the
      // validation time is chosen, since an untrusted TSA proves nothing.
      if (cms.signatureTimestamp && artifacts.signatureTimestampToken && anchorsGiven) {
        const tsaArtifacts = extractCmsArtifacts(artifacts.signatureTimestampToken);
        if (tsaArtifacts?.signerCert) {
          cms.signatureTimestamp.tsaTrust = await evaluateTrust({
            signerCert: tsaArtifacts.signerCert,
            availableCerts: [...tsaArtifacts.certificates, ...availableCerts],
            trustAnchors: trustStore.certificates,
            checkDate: cms.signatureTimestamp.genTime
              ? new Date(cms.signatureTimestamp.genTime)
              : new Date(),
            revocation: policyFor(embeddedOcsps, embeddedCrls),
          });
          if (cms.signatureTimestamp.tsaTrust.status === TrustStatus.UNTRUSTED) {
            notes.push(`TSA chain evaluation failed: ${cms.signatureTimestamp.tsaTrust.detail}`);
          }
        }
      }

      // v0.27.0 (#12): validation time from proof only
      const validationTime = chooseValidationTime(
        sig,
        cms.signatureTimestamp,
        anchorsGiven,
        docProofs,
      );
      report.validationTime = validationTime;
      const checkDate = new Date(validationTime.time);
      const proven = validationTime.source !== 'current_time';

      report.trust = await evaluateTrust({
        signerCert: artifacts.signerCert,
        availableCerts,
        trustAnchors: trustStore.certificates,
        checkDate,
        checkDateProven: proven,
        revocation: policyFor(embeddedOcsps, embeddedCrls),
      });
      if (report.trust.status === TrustStatus.UNTRUSTED) {
        notes.push(`Trust evaluation failed: ${report.trust.detail}`);
      }

      if (revocationMode === RevocationMode.NONE) {
        // v0.27.0 (#14): say that nothing was checked, rather than null
        report.revocation = {
          status: RevocationStatus.NOT_CHECKED,
          source: null,
          origin: null,
          revocationTime: null,
          thisUpdate: null,
          nextUpdate: null,
          detail: 'checkRevocation is "none"',
        };
      } else {
        report.revocation = await checkRevocation({
          ...(policyFor(embeddedOcsps, embeddedCrls) as RevocationPolicy),
          signerCert: artifacts.signerCert,
          availableCerts,
          validationTime: checkDate,
        });
        applyRevocationToVerdict(report, checkDate, proven);
      }

      if (cms.signatureTimestamp) {
        if (cms.signatureTimestamp.imprintMatches === false) {
          notes.push('Signature timestamp messageImprint does NOT match the signature value.');
        } else if (cms.signatureTimestamp.signatureVerified) {
          notes.push(
            `Signature timestamp verified (TSA: ${cms.signatureTimestamp.tsaSubject ?? 'unknown'}, genTime: ${cms.signatureTimestamp.genTime ?? 'unknown'}).`,
          );
        }
      }
    }

    if (cms.digestAlgorithm && WEAK_DIGESTS.has(cms.digestAlgorithm)) {
      notes.push(
        `Digest algorithm ${cms.digestAlgorithm} is cryptographically weak (legacy signature format); integrity assurance is limited.`,
      );
    }
    if (cms.signerCertificate?.isExpiredNow) {
      notes.push('Signer certificate is expired as of now (may have been valid at signing time).');
    }
    if (report.coversEntireFile === false && (report.bytesAfterSignedRange ?? 0) > 0) {
      notes.push(
        `The file contains ${report.bytesAfterSignedRange} byte(s) after the signed range (later revisions exist).`,
      );
    }

    reports.push(report);
  }

  return reports;
}

/**
 * Apply a REVOKED status to the verdict (v0.27.0, #13).
 *
 * ETSI EN 319 102-1 reading: a verified timestamp is proof that the signature
 * existed at that time. The timestamp is an upper bound on the signing time,
 * never a lower bound, so:
 * - revoked after the proven time → the signature predates the revocation:
 *   status `revoked_after_validation_time`, verdict unchanged;
 * - otherwise (no proof, proof not earlier than the revocation, or no
 *   revocation time) → it cannot be decided: verdict `indeterminate`
 *   (REVOKED_NO_POE). Nothing here proves the signature was made after the
 *   revocation, so `invalid` is not claimed.
 */
function applyRevocationToVerdict(
  report: SignatureVerificationReport,
  validationTime: Date,
  proven: boolean,
): void {
  const revocation = report.revocation;
  if (revocation?.status !== RevocationStatus.REVOKED) return;
  const revokedAt = revocation.revocationTime ? new Date(revocation.revocationTime) : null;
  if (proven && revokedAt && revokedAt > validationTime) {
    revocation.status = RevocationStatus.REVOKED_AFTER_VALIDATION_TIME;
    report.notes.push(
      `Signer certificate was revoked at ${revocation.revocationTime}, after the proven validation time ${validationTime.toISOString()} (${report.validationTime?.source}); the signature predates the revocation.`,
    );
    return;
  }
  if (report.verdict === Verdict.VALID) report.verdict = Verdict.INDETERMINATE;
  report.notes.push(
    `Signer certificate is REVOKED${revocation.revocationTime ? ` (at ${revocation.revocationTime})` : ''} (${revocation.source}): ${revocation.detail}. ` +
      (proven
        ? 'The timestamp does not predate the revocation, so whether the signature was made before it cannot be decided.'
        : 'No verified timestamp proves the signature predates the revocation.'),
  );
}

/**
 * What each DocMDP permission value allows, as classes of change.
 *
 * ISO 32000-2 Table 257 (12.8.2.2.2):
 *   1 — "No changes to the document shall be permitted"
 *   2 — "Permitted changes shall be filling in forms, instantiating page
 *        templates, and signing; other changes shall invalidate the signature."
 *   3 — "the same as for 2, as well as annotation creation, deletion, and
 *        modification; other changes shall invalidate the signature."
 *
 * `housekeeping` and `bookkeeping` are allowed at every value: they are what a
 * permitted change necessarily drags along (the page whose /Annots grew, the
 * /Info dictionary's /ModDate, the cross-reference stream). Measured on a
 * lawful P=3 annotation addition: catalog, page, /Info and XMP all move.
 * Counting them as changes in their own right would make every certified
 * document violate, which cannot be the reading.
 *
 * ⚠️ P=1 is NOT expressed here: "any change" is judged from bytes, with the
 * §12.8.2.2 DSS/document-timestamp exception. Keeping it out of the table
 * avoids implying that P=1 tolerates housekeeping.
 */
const DOCMDP_PERMITTED_CLASSES: Readonly<Record<number, ReadonlySet<DocMdpChangeClass>>> = {
  2: new Set<DocMdpChangeClass>(['form-fill', 'signature', 'housekeeping', 'bookkeeping']),
  3: new Set<DocMdpChangeClass>([
    'form-fill',
    'signature',
    'annotation',
    'housekeeping',
    'bookkeeping',
  ]),
};

/** Objects written by revisions appended after `rangeEnd`. */
function changesAfter(
  diff: { revisions: RevisionSummary[] } | null,
  rangeEnd: number | null,
): RevisionObjectChange[] {
  if (!diff || rangeEnd === null) return [];
  const out: RevisionObjectChange[] = [];
  for (const revision of diff.revisions) {
    if (revision.xrefOffset < rangeEnd || !revision.changes) continue;
    out.push(...revision.changes);
  }
  return out;
}

/** Trailer entries changed by revisions appended after `rangeEnd`. */
function trailerChangesAfter(
  diff: { revisions: RevisionSummary[] } | null,
  rangeEnd: number | null,
): RevisionTrailerChange[] {
  if (!diff || rangeEnd === null) return [];
  return diff.revisions
    .filter((revision) => revision.xrefOffset >= rangeEnd)
    .flatMap((revision) => revision.trailerChanges ?? []);
}

/**
 * Decide whether the changes made after certification stay inside what P allows.
 *
 * 🔴 Before 0.14.0 this was one expression — `permission === 1 && laterChanges` —
 * so **P=2 and P=3 could never be violated**, whatever was appended. A P=2
 * document that gained an annotation (which Table 257 grants only from P=3)
 * read as clean, and `POL-REVIEW-DOCMDP-VIOLATION` never fired, so the 4-value
 * verdict did not rise to human_review_required either. It failed open.
 *
 * The fix is not a stricter threshold but a different question: **what kind of
 * change was it**, which the object-level diff already answers.
 */
/** Role prefix `revision-diff.ts` gives to structure written to tag an added annotation. */
const ANNOTATION_STRUCTURE_ROLE = 'annotation structure';
const ANNOTATION_STRUCTURE_NOTE =
  'The structure tree entries written to tag the added annotation(s) were counted as part of ' +
  'creating those annotations. ISO 32000-2 Table 257 does not mention the structure tree, so this ' +
  'is how pdf-verify-mcp reads it; another validator may judge the same file differently.';

function assessDocMdp(input: {
  permission: number;
  laterChanges: boolean;
  laterChangesAppearLtvOnly: boolean;
  changes: RevisionObjectChange[];
  trailerChanges: RevisionTrailerChange[];
  diffAvailable: boolean;
  chainIncomplete: boolean;
}): { assessment: DocMdpAssessment; reason: string } {
  const { permission, laterChanges, laterChangesAppearLtvOnly, changes, trailerChanges } = input;

  if (!laterChanges) {
    return { assessment: 'permitted', reason: 'nothing was appended after the certified range' };
  }
  if (permission === 1) {
    return laterChangesAppearLtvOnly
      ? {
          assessment: 'permitted',
          reason:
            'a DSS and/or document timestamp is present, the ISO 32000-2 §12.8.2.2 exception for P=1',
        }
      : {
          assessment: 'violated',
          reason:
            'P=1 permits no changes, and the later updates are not DSS/document-timestamp only',
        };
  }

  const permitted = DOCMDP_PERMITTED_CLASSES[permission];
  if (!permitted) {
    return {
      assessment: 'indeterminate',
      reason: `permission value ${permission} is not one of the values ISO 32000-2 Table 257 defines (1, 2, 3)`,
    };
  }
  // 🔴 Bytes were appended, but the chain could not be read — "could not tell",
  // not "fine". [[revision-diff-lies-linearized-and-full-save]]: not being able
  // to walk the chain is not evidence that nothing changed.
  if (!input.diffAvailable) {
    return {
      assessment: 'indeterminate',
      reason: 'bytes were appended but the cross-reference chain could not be walked',
    };
  }
  if (input.chainIncomplete) {
    return {
      assessment: 'indeterminate',
      reason: 'the revision chain is incomplete, so the later changes are not fully represented',
    };
  }
  if (changes.length === 0 && trailerChanges.length === 0) {
    return {
      assessment: 'indeterminate',
      reason: 'bytes were appended after the certified range but no changed object could be listed',
    };
  }

  // SPEC-VERIFY-VERIFY-INTEGRITY-013: a trailer entry is judged like an object.
  const outside = (c: { changeClass: DocMdpChangeClass }): boolean =>
    c.changeClass !== 'unknown' && !permitted.has(c.changeClass);
  const offendingTrailer = trailerChanges.filter(outside);
  const offending = changes.filter(outside);
  if (offending.length + offendingTrailer.length > 0) {
    const shown = [
      ...offendingTrailer.map((c) => `trailer /${c.key} (${c.role})`),
      ...offending.map((c) => `obj ${c.objectNumber} (${c.role ?? c.changeClass})`),
    ]
      .slice(0, 3)
      .join(', ');
    const count = offending.length + offendingTrailer.length;
    return {
      assessment: 'violated',
      reason:
        offendingTrailer.length > 0
          ? `${count} change(s) outside what P=${permission} permits: ${shown}`
          : `${count} object(s) outside what P=${permission} permits: ${shown}`,
    };
  }
  const unknownTrailer = trailerChanges.filter((c) => c.changeClass === 'unknown');
  if (unknownTrailer.length > 0) {
    return {
      assessment: 'indeterminate',
      reason:
        `${unknownTrailer.map((c) => `trailer /${c.key} (${c.role})`).join(', ')}: what this ` +
        'change does could not be read, so whether it stays inside P is not determined',
    };
  }
  const unknown = changes.filter((c) => c.changeClass === 'unknown');
  if (unknown.length > 0) {
    return {
      assessment: 'indeterminate',
      reason:
        `${unknown.length} changed object(s) could not be typed (e.g. objects inside an object ` +
        'stream), so whether they stay inside P is not determined',
    };
  }
  // SPEC-VERIFY-VERIFY-INTEGRITY-021..024: say that this pass rests on a reading
  // of Table 257 other validators may not share (proposal, decision 3).
  const taggedAnnotation = changes.some(
    (c) => c.changeClass === 'annotation' && c.role?.startsWith(ANNOTATION_STRUCTURE_ROLE),
  );
  return {
    assessment: 'permitted',
    reason: taggedAnnotation
      ? `every later change is of a kind P=${permission} permits. ${ANNOTATION_STRUCTURE_NOTE}`
      : `every later change is of a kind P=${permission} permits`,
  };
}

/**
 * Analyze document integrity (incremental updates, DocMDP).
 *
 * Async because the object-level diff reads the cross-reference chain through
 * normativepdf, whose section reader is async — a cross-reference stream has to
 * be inflated before its entries exist (ISO 32000-1 §7.5.8).
 */
/** どこまで読んだかを先に置いてから、改ざん検知の結果を返す。 */
export async function analyzeIntegrity(parsed: ParsedPdf): Promise<IntegrityReport> {
  return { scope: readingScopeOf(parsed.scope, parsed.missingObjects), ...(await analyze(parsed)) };
}

async function analyze(parsed: ParsedPdf): Promise<Omit<IntegrityReport, 'scope'>> {
  const notes: string[] = [];
  const signed = parsed.signatures.filter((s) => s.byteRange && s.contents?.length);

  const signaturesWithLaterChanges = signed
    .map((sig) => ({
      fieldName: sig.fieldName,
      bytesAfterSignedRange: bytesAfterRange(parsed.fileSize, sig.byteRange) ?? 0,
    }))
    .filter((s) => s.bytesAfterSignedRange > 0);

  // Issue #8 — which objects each incremental update wrote. Observation only:
  // it refines "N bytes were appended" into "these objects were written".
  // 🔴 Computed **before** the DocMDP assessment: P=2/P=3 cannot be judged from
  // byte counts alone (that was the bug — see `assessDocMdp`).
  const diff = await diffRevisions({
    bytes: parsed.bytes,
    signedRanges: signed.flatMap((sig) => {
      const range = sig.byteRange;
      return range?.length === 4
        ? [{ fieldName: sig.fieldName, endOffset: range[2] + range[3] }]
        : [];
    }),
  });

  const certificationSig = signed.find((s) => s.docMdpPermission !== null);
  let certification: IntegrityReport['certification'] = null;
  if (certificationSig?.docMdpPermission != null) {
    const permission = certificationSig.docMdpPermission;
    const laterChanges = (bytesAfterRange(parsed.fileSize, certificationSig.byteRange) ?? 0) > 0;
    // ISO 32000-2 §12.8.2.2: P=1 means the document shall be final, "with the
    // exception of subsequent DSS (12.8.4.3) and/or document timestamp (12.8.5)
    // incremental updates". Detect that exception structurally: a DSS is
    // present and/or a document timestamp signature covers bytes beyond the
    // certified range (i.e., was added after certification).
    const certRangeEnd =
      certificationSig.byteRange?.length === 4
        ? certificationSig.byteRange[2] + certificationSig.byteRange[3]
        : null;
    const laterDts = parsed.signatures.some(
      (s) =>
        (s.isDocumentTimestamp || s.subFilter === SUB_FILTER.ETSI_RFC3161) &&
        certRangeEnd !== null &&
        s.byteRange?.length === 4 &&
        s.byteRange[2] + s.byteRange[3] > certRangeEnd,
    );
    const laterChangesAppearLtvOnly = laterChanges && (parsed.hasDss || laterDts);
    const { assessment, reason } = assessDocMdp({
      permission,
      laterChanges,
      laterChangesAppearLtvOnly,
      changes: changesAfter(diff, certRangeEnd),
      trailerChanges: trailerChangesAfter(diff, certRangeEnd),
      diffAvailable: diff !== null,
      chainIncomplete: diff?.truncated === true || diff?.newestSectionUnreadable === true,
    });
    certification = {
      fieldName: certificationSig.fieldName,
      permission,
      permissionDescription: DOCMDP_PERMISSIONS[permission] ?? `Unknown permission ${permission}`,
      violatedByLaterChanges: assessment === 'violated',
      violationAssessment: assessment,
      assessmentReason: reason,
      laterChangesAppearLtvOnly,
    };
    if (assessment === 'violated') {
      notes.push(
        `DocMDP permission is ${permission} (${DOCMDP_PERMISSIONS[permission] ?? 'unknown'}) and the ` +
          `file was changed after certification in a way that value does not permit: ${reason}. ` +
          'ISO 32000-2 Table 257 states that other changes "shall invalidate the signature".',
      );
    } else if (assessment === 'indeterminate') {
      notes.push(
        `DocMDP permission is ${permission}, but whether the later changes stay inside it could NOT be ` +
          `determined: ${reason}. This is not a pass — read violationAssessment, not ` +
          'violatedByLaterChanges (which is false here only because nothing could be disproved).',
      );
    } else if (permission === 1 && laterChanges && laterChangesAppearLtvOnly) {
      notes.push(
        'The file was modified after certification (P=1), but a DSS and/or document timestamp is present — ' +
          'ISO 32000-2 §12.8.2.2 permits DSS/document-timestamp incremental updates even when P=1. ' +
          'Object-level confirmation that the later updates contain nothing else is not performed here.',
      );
    }
  }

  const last = signed[signed.length - 1];
  const lastCovers = last?.byteRange ? coversEntireFile(parsed.fileSize, last.byteRange) : null;

  // SPEC-VERIFY-COMMON-OUTPUT-005 (pdf-agent-stack#79): objects the file refers to are
  // missing from the rebuilt table, so "no signature found" is not "no signatures".
  // SPEC-VERIFY-COMMON-OUTPUT-007 (pdf-reader-mcp#151): nor are object definitions after
  // the last %%EOF — the revision that was read is the one before an unfinished update.
  const cutOff = signaturesCutOff(parsed);
  const afterEofObjects = objectsAfterEof(parsed);
  const notLookedFor = keyNotDerived(parsed) || signaturesUnreachable(parsed) || cutOff;
  if (afterEofObjects > 0) {
    // SPEC-VERIFY-VERIFY-INTEGRITY-004
    notes.push(
      `${afterEofObjects} object definition(s) follow the last %%EOF marker (scope.afterEof), ` +
        'where ISO 32000-2 §7.5.5 requires the file to end. An incremental update was probably ' +
        'cut short: the revisions listed stop before it, and the last append is not among them ' +
        '(revisionChain.missing: newest).' +
        (cutOff
          ? ' The signature counts are null: this is not a document without signatures.'
          : ''),
    );
  }
  if (cutOff) {
    // said above
  } else if (signaturesUnreachable(parsed)) {
    notes.push(
      'The cross-reference table was rebuilt and objects the file refers to are missing from it ' +
        '(scope.missingObjects), so the signatures could not be looked for to the end. The ' +
        'signature counts are null: this is not a document without signatures.',
    );
  } else if (keyNotDerived(parsed)) {
    // SPEC-VERIFY-VERIFY-INTEGRITY-020 (#97): nothing was looked for; "no signatures" would be a finding.
    notes.push(
      'The document is encrypted and the key could not be derived (ISO 32000-2 §7.6.4.3), so the ' +
        'signature fields could not be looked for. The signature counts are null: this is not a ' +
        'document without signatures. verify_signatures takes a password parameter and can read them.',
    );
  } else if (parsed.signatures.length === 0) {
    notes.push('Document contains no signatures; integrity analysis is structural only.');
  }
  if (signaturesWithLaterChanges.length > 0 && lastCovers === false) {
    notes.push(
      'Bytes exist after the last signed range. Incremental updates after signing are legal in PDF ' +
        '(e.g., adding another signature or DSS), but the added content should be reviewed.',
    );
  }

  const lastSignedEnd =
    last?.byteRange?.length === 4 ? last.byteRange[2] + last.byteRange[3] : null;
  const objectChangesAfterLastSignature = changesAfter(diff, lastSignedEnd);

  if (diff === null && parsed.revisionCount > 1) {
    notes.push(
      'The cross-reference chain could not be walked, so no object-level revision diff is ' +
        'reported. Absence of a diff here means "not determined", not "nothing changed".',
    );
  } else if (diff?.truncated) {
    notes.push(
      'The cross-reference chain ended before reaching the original revision (damaged or ' +
        'cyclic /Prev). The revisions listed are the ones that could be followed.',
    );
  }
  if (diff?.newestSectionUnreadable) {
    notes.push(
      'The last "startxref" does not point at a parseable cross-reference section, so the chain ' +
        'was entered from an older one. Whatever was appended last is therefore NOT represented ' +
        'in the revision list below.',
    );
  }
  if (diff?.linearized) {
    notes.push(
      'The file is linearised (ISO 32000-2 Annex F): its first-page and main cross-reference ' +
        'sections belong to one save and were counted as one revision, not as an incremental update.',
    );
  }
  if (diff && diff.revisions.length !== parsed.revisionCount) {
    // 🔴 V-F7: this used to end with "the two counts differ legitimately in
    // linearised files and in files carrying a cross-reference section no chain
    // points at" — both causes listed, neither claimed. The walker knows which
    // one applies, so the sentence names it, and only says "not determined"
    // when nothing read from the file accounts for the difference.
    const counted =
      `The cross-reference chain yields ${diff.revisions.length} revision(s) while ` +
      `${parsed.revisionCount} "startxref" keyword(s) are present.`;
    const because: string[] = [];
    if (diff.linearized) {
      because.push("the file's linearisation (two cross-reference sections for one save)");
    }
    if (diff.truncated || diff.newestSectionUnreadable) {
      because.push('the chain not being followed in full (see revisionChain)');
    }
    notes.push(
      because.length > 0
        ? `${counted} What accounts for the difference: ${because.join('; ')}.`
        : `${counted} Nothing read from the file accounts for the difference: the chain was walked ` +
            'in full and the file is not linearised. The two counts measure different things — every ' +
            '"startxref" keyword in the byte stream against the cross-reference sections the chain ' +
            'reached — and in this file they do not line up.',
    );
  }
  const truncatedRevisions = diff?.revisions.filter((r) => r.changesTruncated) ?? [];
  if (truncatedRevisions.length > 0) {
    notes.push(
      `Revision(s) ${truncatedRevisions.map((r) => r.index).join(', ')} changed more objects than are ` +
        'listed (see changeCount). A revision that rewrites nearly every object is a full save rather ' +
        'than an incremental update.',
    );
  }
  const contentChangesAfterSigning = objectChangesAfterLastSignature.filter((c) => !c.bookkeeping);
  if (contentChangesAfterSigning.length > 0) {
    notes.push(
      `${contentChangesAfterSigning.length} object(s) other than cross-reference/object-stream ` +
        'bookkeeping were written after the last signed range. Incremental updates are legal in PDF; ' +
        'this identifies what to review, not that the document was tampered with.',
    );
  }

  // v0.29.0 (#18): list the newest MAX_REVISIONS; the walk itself is not shortened
  const cappedRevisions: { items: RevisionSummary[] | null; truncated: Truncation | null } = diff
    ? capArray(diff.revisions, MAX_REVISIONS)
    : { items: null, truncated: null };
  if (cappedRevisions.truncated) {
    notes.push(
      `The chain has ${cappedRevisions.truncated.total} revisions; only the newest ${cappedRevisions.truncated.returned} are listed (revisionsTruncated). revisionCount and revisionChain cover all of them.`,
    );
  }

  return {
    fileSize: parsed.fileSize,
    revisionCount: parsed.revisionCount,
    incrementalUpdateCount: Math.max(0, parsed.revisionCount - 1),
    // SPEC-VERIFY-COMMON-OUTPUT-003: "could not look" is not "0"
    // SPEC-VERIFY-COMMON-OUTPUT-005: nor is "could not look to the end"
    signatureCount: notLookedFor ? null : signed.filter((s) => !s.isDocumentTimestamp).length,
    documentTimestampCount: notLookedFor
      ? null
      : signed.filter((s) => s.isDocumentTimestamp).length,
    signaturesWithLaterChanges:
      signaturesUnreachable(parsed) || cutOff ? null : signaturesWithLaterChanges,
    certification,
    lastSignatureCoversFile: lastCovers,
    hasDss: parsed.hasDss,
    revisions: cappedRevisions.items,
    revisionsTruncated: cappedRevisions.truncated,
    revisionChain: chainCoverage(diff, afterEofObjects),
    revisionCountAgreement: reconcileRevisionCount(diff, parsed.revisionCount, afterEofObjects),
    objectChangesAfterLastSignature,
    notes,
  };
}

/**
 * Turn the walker's two flags into the one thing a caller branches on.
 *
 * 🔴 **Derived in exactly one place.** The three cases used to be reconstructed
 * by whoever read the report — by matching English sentences in `notes`, since
 * there was no field at all (V-F6). Anything that recomputes "is this the whole
 * history" somewhere else is a second source of truth for the same fact.
 *
 * `null` in means the chain could not be entered at all: nothing was read, so
 * **both** ends are absent. Saying `missing: []` there would read as "nothing
 * is missing", which is the exact misreading this field exists to remove.
 */
function chainCoverage(
  diff: { truncated: boolean; newestSectionUnreadable: boolean } | null,
  afterEofObjects: number,
): RevisionChainCoverage {
  if (!diff) return { status: 'unwalkable', missing: ['oldest', 'newest'] };
  const missing: RevisionChainEnd[] = [];
  // Ordered oldest-end first, matching the order `revisions` is listed in.
  if (diff.truncated) missing.push('oldest');
  // SPEC-VERIFY-VERIFY-INTEGRITY-004: object definitions after the last %%EOF are an
  // append no cross-reference section lists — the newest end is absent then too.
  if (diff.newestSectionUnreadable || afterEofObjects > 0) missing.push('newest');
  return { status: missing.length === 0 ? 'complete' : 'partial', missing };
}

/**
 * Reconcile the two revision counts the report carries (V-F7).
 *
 * 🔴 **Derived in exactly one place**, for the reason `chainCoverage` is: the
 * alternative is every caller recombining `revisionCount`, `revisions.length`
 * and a linearisation flag, and each of them being a second source of truth for
 * the same fact. `pdf-trust`'s guidance had already given up on the numbers and
 * told readers to read the prose instead.
 *
 * `causes` states what was read from the file, so it can be non-empty while
 * `status` is `agree` — a fact about the file does not stop being true because
 * two numbers happen to land on the same value. `null` in means no section was
 * read at all: nothing is listed, which `chain-incomplete` accounts for.
 */
function reconcileRevisionCount(
  diff: {
    revisions: unknown[];
    linearized: boolean;
    truncated: boolean;
    newestSectionUnreadable: boolean;
  } | null,
  startxrefCount: number,
  afterEofObjects: number,
): RevisionCountAgreement {
  const causes: RevisionCountCause[] = [];
  if (diff?.linearized) causes.push('linearised');
  if (!diff || diff.truncated || diff.newestSectionUnreadable || afterEofObjects > 0) {
    causes.push('chain-incomplete');
  }
  const listed = diff?.revisions.length ?? 0;
  if (listed === startxrefCount) return { status: 'agree', causes };
  return { status: causes.length > 0 ? 'accounted' : 'unaccounted', causes };
}

function isPadesSubFilter(sig: SignatureField): boolean {
  return sig.subFilter === SUB_FILTER.ETSI_CADES_DETACHED;
}

/** Detect the PAdES baseline level of each signature */
export async function detectPadesLevels(parsed: ParsedPdf): Promise<PadesLevelReport[]> {
  const hasDocumentTimestamp = parsed.signatures.some(
    (s) => s.isDocumentTimestamp || s.subFilter === SUB_FILTER.ETSI_RFC3161,
  );

  // DSS materials for content-level LTV validation
  const dssCerts = parseCertificates(parsed.dss?.certs ?? []);
  const dssOcsps = parseOcspResponses(parsed.dss?.ocsps ?? []);
  const dssCrls = parseCrls(parsed.dss?.crls ?? []);

  const reports: PadesLevelReport[] = [];
  for (const sig of parsed.signatures) {
    if (sig.isDocumentTimestamp || sig.subFilter === SUB_FILTER.ETSI_RFC3161) continue;

    const notes: string[] = [];
    let hasSignatureTimestamp = false;
    let ltv: PadesLevelReport['ltv'] = null;

    if (sig.byteRange && sig.contents?.length) {
      try {
        const signedBytes = signedContentOf(parsed.input, sig.byteRange);
        const cms = await verifyCms(sig.contents, signedBytes);
        hasSignatureTimestamp = cms.hasSignatureTimestamp;
      } catch (error) {
        if (isFileChanged(error)) throw error;
        notes.push('CMS payload could not be analyzed for timestamp attributes.');
      }

      // Content-level LTV check: does DSS revocation data cover the signer?
      if (parsed.hasDss) {
        let coversSigner: boolean | null = null;
        const artifacts = extractCmsArtifacts(sig.contents);
        if (artifacts?.signerCert) {
          const revocation = await checkRevocation({
            signerCert: artifacts.signerCert,
            availableCerts: [...artifacts.certificates, ...dssCerts],
            // v0.27.0 (#15): B-LT is about the DSS, so only DSS data counts
            embeddedOcsps: tagOcsps(dssOcsps, 'dss'),
            embeddedCrls: tagCrls(dssCrls, 'dss'),
            online: false,
            validationTime: new Date(),
          });
          coversSigner = revocation.source !== null;
        }
        ltv = {
          dssCertCount: dssCerts.length,
          dssOcspCount: dssOcsps.length,
          dssCrlCount: dssCrls.length,
          revocationDataCoversSigner: coversSigner,
        };
      }
    }

    const isPades = isPadesSubFilter(sig);
    let level: PadesLevel | null = null;
    if (isPades) {
      const hasUsableLtv = parsed.hasDss && ltv?.revocationDataCoversSigner === true;
      if (hasSignatureTimestamp && hasUsableLtv && hasDocumentTimestamp) {
        level = PadesLevel.B_LTA;
      } else if (hasSignatureTimestamp && hasUsableLtv) {
        level = PadesLevel.B_LT;
      } else if (hasSignatureTimestamp) {
        level = PadesLevel.B_T;
        if (parsed.hasDss && ltv?.revocationDataCoversSigner === false) {
          notes.push(
            'DSS is present but its revocation data does not cover the signer certificate — level capped at B-T.',
          );
        }
      } else {
        level = PadesLevel.B_B;
      }
      // T3: 規範（ETSI EN 319 142）を手元に持たないので、断定形で書かない。
      // 「構造がこの形に一致する」という観測であることを出力自体に持たせる
      // （`specs/09 §2`「T3 における観測と判定の分界」/ Issue #9）。
      notes.push(
        `The structure matches PAdES ${level} (signature timestamp and DSS coverage were checked in the file). ` +
          'This is an observation of structure, not a conformance verdict — ETSI EN 319 142 is not in this ' +
          'family\'s corpus, so "conforms to PAdES" cannot be claimed from this result.',
      );
    } else if (sig.subFilter === SUB_FILTER.ADBE_PKCS7_DETACHED) {
      notes.push(
        'Legacy ISO 32000-1 signature (adbe.pkcs7.detached) — not a PAdES baseline signature.',
      );
    } else {
      notes.push(`SubFilter "${sig.subFilter ?? '(none)'}" is not a PAdES signature.`);
    }

    reports.push({
      fieldName: sig.fieldName,
      subFilter: sig.subFilter,
      isPades,
      level,
      // PAdES は常に T3（規範なし・第三者検証器なし = 構造の観測にとどまる）
      normativeBasis: 'T3',
      evidence: {
        hasSignatureTimestamp,
        hasDss: parsed.hasDss,
        hasVri: parsed.hasVri,
        hasDocumentTimestamp,
      },
      ltv,
      notes,
    });
  }
  return reports;
}
