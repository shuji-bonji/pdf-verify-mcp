/**
 * evaluate_policy — deterministic 4-value trust verdict (Issue #4, v0.7.0).
 *
 * Runs the verification pipeline internally (verify_signatures,
 * verify_integrity, detect_pades_level, and — profile permitting —
 * validate_conformance) and folds the facts through the rule engine in
 * services/policy-engine.ts. The judge is code; the narrative is the LLM.
 */
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { MAX_SIGNATURES, ResponseFormat, RevocationMode, ValidationEngine } from '../constants.js';
import { PdfToolInputShape, RevocationOptionShape } from '../schemas/common.js';
import { extractPdfaId } from '../services/conformance.js';
import type { ConformanceValidationReport } from '../services/conformance-validation.js';
import { validateConformance } from '../services/conformance-validation.js';
import { inventoryContent } from '../services/content-inventory.js';
import {
  keyNotDerived,
  loadPdfDocument,
  objectsAfterEof,
  parsePdf,
  passwordDidNotMatch,
  readingScopeOf,
  signaturesAfterEofPartialNote,
  signaturesCutOff,
  signaturesNotReadNote,
  signaturesUnreachable,
} from '../services/pdf-parser.js';
import {
  evaluatePolicy,
  POLICY_PROFILES,
  type PolicyProfileId,
} from '../services/policy-engine.js';
import {
  analyzeIntegrity,
  detectPadesLevels,
  verifySignatures,
} from '../services/verification-service.js';
import type { ContentInventory } from '../types.js';
import { handleStructuredError } from '../utils/error-handler.js';
import { formatPolicyReport, renderBody } from '../utils/formatter.js';
import { logger } from '../utils/logger.js';
import { capArray } from '../utils/truncation.js';

const CONTEXT = 'evaluate-policy';

const PROFILE_IDS = Object.keys(POLICY_PROFILES) as [PolicyProfileId, ...PolicyProfileId[]];

const EvaluatePolicySchema = z
  .object({
    ...PdfToolInputShape,
    profile: z
      .enum(PROFILE_IDS)
      .default('general')
      .describe(
        'Judgment profile: "general" (default thresholds), "contract" (signature required, identity-focused), "financial" (long-term preservation checks), "legal", "medical" (most conservative; caution escalates to review), "government" (long-term checks, unsigned tolerated).',
      ),
    checkRevocation: z
      .enum(RevocationMode)
      .default(RevocationMode.EMBEDDED)
      .describe(
        'Revocation checking: "none", "embedded" (default), or "online" (queries OCSP/CRL endpoints over HTTP).',
      ),
    ...RevocationOptionShape,
    password: z
      .string()
      .optional()
      .describe(
        'Password for an encrypted PDF. Omit for permission-encrypted PDFs (an empty user password is tried automatically).',
      ),
  })
  .strict();

type EvaluatePolicyInput = {
  filePath: string;
  responseFormat: ResponseFormat;
  profile: PolicyProfileId;
  checkRevocation: RevocationMode;
  revocationFreshness: number;
  password?: string;
};

export function registerEvaluatePolicy(server: McpServer): void {
  server.registerTool(
    'evaluate_policy',
    {
      title: 'Evaluate Trust Policy (deterministic verdict)',
      description: `Evaluate a trust policy over the verification facts and produce a deterministic 4-value trust verdict (trust_and_use / use_with_caution / human_review_required / reject) for a PDF.

Args:
  - filePath (string): Path to a local PDF file (absolute, or relative to the input / output folders)
  - responseFormat ('markdown' | 'json'): Output format (default: 'markdown')
  - profile ('general' | 'contract' | 'financial' | 'legal' | 'medical' | 'government'): Judgment profile (default: 'general')
  - checkRevocation ('none' | 'embedded' | 'online'): Revocation mode (default: 'embedded')
  - revocationFreshness (integer seconds, default 86400): How long before the validation time a CRL / OCSP response may have been issued and still count as "good"
  - password (string, optional): Password for an encrypted PDF

Trust anchors and trusted OCSP responders are not tool arguments (removed in 0.36.0): the user sets them when starting the server, in PDF_VERIFY_TRUST_ANCHORS / PDF_VERIFY_TRUSTED_OCSP_RESPONDERS or "trustAnchors" / "trustedOcspResponders" in ~/.config/pdf-agent-stack/config.json. Online revocation checks connect only to public addresses unless the host is listed in PDF_VERIFY_PRIVATE_HOSTS (or "privateHosts" in the config file).

Runs verify_signatures, verify_integrity and detect_pades_level internally (plus validate_conformance for long-term-preservation profiles) and folds the facts through a fixed rule table — the same facts and profile always yield the same verdict. The verdict is decided entirely by code; use the returned firedRules/advisories to explain the outcome, never to override it. It judges authenticity and integrity only, never the truth of the document's content.

Returns:
  Every report begins with file_path (the path as received, so answers to side-by-side calls can be matched to their inputs; markdown shows it as "File:" under the heading), then a "scope" object - how far the reading got, not a verdict: whether the cross-reference chain could be walked to the end (chainStop), whether this tool had to rebuild the cross-reference table itself (reconstructed - when true, the table is this tool's reconstruction and not the one the file carries), how many objects and sections were read, and whether an encrypted document could be opened. Read it before the verdict: "no violations" over a rebuilt table is not the same statement as "no violations" over the file's own table.

  Size (v0.29.0): the verdict is computed over EVERY signature; facts.signatures lists at most 32 of them and facts.signaturesTruncated = { returned, total } says when it was cut. JSON is never cut by length.

  facts.signatureCount counts signatures and leaves out document timestamps (facts.documentTimestampCount); facts.signatures lists both, so its length can be larger. When the document is encrypted and the key could not be derived, the three are null with facts.note (so are facts.hasDss and facts.padesLevels, and facts.content when not one object could be read), POL-CAUTION-UNSIGNED does not fire, and POL-REVIEW-SIGNATURES-NOT-READ (human_review_required) does instead (v0.35.0): "could not look" is not "unsigned". The same rule fires when object definitions follow the last %%EOF marker (scope.afterEof.objects of 1 or more): an incremental update was probably cut short and what was read is the revision before it. With no signature found the three facts are null; with signatures found they are listed and facts.note says a later signature or change may be missing.

  verdict, firedRules (rule IDs with per-rule verdict and reason), advisories (recommendations that do not affect the verdict), and the underlying facts summary.

  Content inventory (v0.30.0): facts.content counts what the document carries that acts or is unfinished, the way ISO 32000-2 §12.8.7 Table 264 does — JavaScriptActions, LaunchActions, URIActions, GoToRemoteActions, HideAnnotationActions, MovieActions, SoundActions, plus SubmitFormActions — with the JavaScript byte total, URI hosts, whether /OpenAction or a document /AA is present, the annotation count, and the number of /Subtype /Redact annotations still in the file. Two rules read it: POL-CAUTION-REDACT-PENDING (a redaction annotation is still present, so per ISO 32000-2 §12.5.6.23 the content it marks was never removed) and POL-CAUTION-ACTIVE-CONTENT (ECMAScript, Launch, remote go-to or SubmitForm/ImportData actions present). Both are use_with_caution. URI actions never change the verdict; their hosts go to an advisory. facts.content is null when the inventory could not be taken, and the advisories then say "not counted" — never 0.

  PDF/A and XMP extension schemas (v0.31.0): when the long-term check finds the ISO 19005 extension-schema rule failing (19005-2/-3/-4 6.6.2.3, 19005-1 6.7.8), the violation detail and an advisory name the namespace behind it — e.g. the W3C TDMRep namespace, which PDF/A accepts only when pdfaExtension:schemas describes it.

Examples:
  - Gate incoming invoices before filing them (profile: financial)
  - Decide whether a countersigned contract can be relied on (profile: contract, with the counterparty CA configured as a trust anchor)
  - Batch-audit a folder of received PDFs with a reproducible, model-independent verdict`,
      inputSchema: EvaluatePolicySchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        // checkRevocation='online' may reach OCSP/CRL endpoints (v0.29.0, #19)
        openWorldHint: true,
      },
    },
    async (params: EvaluatePolicyInput) => {
      try {
        const parsed = await parsePdf(params.filePath, { password: params.password });
        const profile = POLICY_PROFILES[params.profile];

        const signatures = await verifySignatures(parsed, {
          revocationMode: params.checkRevocation,
          revocationFreshnessSeconds: params.revocationFreshness,
        });
        const integrity = await analyzeIntegrity(parsed);
        const pades = await detectPadesLevels(parsed);

        let conformance: ConformanceValidationReport | null = null;
        if (profile.longTermChecks) {
          try {
            // Long-term preservation means PDF/A (ISO 19005). Without an
            // explicit flavour, a document declaring only PDF/UA would be
            // auto-routed to accessibility validation — force the PDF/A
            // baseline unless the document declares a PDF/A flavour itself.
            const declaresPdfa = extractPdfaId(parsed.xmpMetadata) !== null;
            conformance = await validateConformance(parsed, params.filePath, {
              engine: ValidationEngine.AUTO,
              password: params.password,
              ...(declaresPdfa ? {} : { flavour: 'pdfa-2b' }),
            });
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            logger.debug(CONTEXT, `conformance check failed: ${message}`);
          }
        }

        // #20 / #21: what the file carries that acts or is unfinished. Taken from the same
        // bytes; `null` when the walk fails, and the engine then says "not counted".
        let content: ContentInventory | null = null;
        try {
          const doc = await loadPdfDocument(parsed.bytes, { password: params.password });
          content = await inventoryContent(doc);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          logger.debug(CONTEXT, `content inventory failed: ${message}`);
        }
        // SPEC-VERIFY-EVALUATE-POLICY-004 (#43): a walk that read no object at all (an
        // encrypted file whose key could not be derived) is "not counted", not a count of 0.
        if (content && content.objectsRead === 0 && content.unreadableObjects > 0) {
          content = null;
        }

        // #31: without a key no signature field was looked for.
        // pdf-agent-stack#79 (SPEC-VERIFY-EVALUATE-POLICY-005): nor to the end when objects
        // the file refers to are missing and no signature dictionary was found.
        const notReadNote = signaturesNotReadNote(parsed);
        const signaturesObserved = notReadNote === null;
        const partialNote = signaturesAfterEofPartialNote(parsed);
        const evaluation = evaluatePolicy(
          {
            signatures,
            integrity,
            pades,
            conformance,
            content,
            signaturesObserved,
            ...(signaturesUnreachable(parsed)
              ? { signaturesNotReadCause: 'missing-objects' as const }
              : signaturesCutOff(parsed)
                ? { signaturesNotReadCause: 'objects-after-eof' as const }
                : {}),
            // SPEC-VERIFY-EVALUATE-POLICY-008 (#97)
            ...(passwordDidNotMatch(parsed) ? { passwordDidNotMatch: true } : {}),
            // SPEC-VERIFY-EVALUATE-POLICY-006 (pdf-reader-mcp#151)
            objectsAfterEof: objectsAfterEof(parsed),
          },
          params.profile,
        );
        if (profile.longTermChecks && conformance === null) {
          evaluation.advisories.push(
            'Long-term preservation check (PDF/A conformance) could not be completed — record it as "not performed", not as passed',
          );
        }

        const factSignatures = capArray(
          signatures.map((s) => ({
            fieldName: s.fieldName,
            verdict: s.verdict,
            trust: s.trust.status,
            revocation: s.revocation?.status ?? null,
            isDocumentTimestamp: s.isDocumentTimestamp,
          })),
          MAX_SIGNATURES,
        );
        const report = {
          // どこまで読んだかを先に置く。判定はそのあと。
          scope: readingScopeOf(parsed.scope, parsed.missingObjects),
          ...evaluation,
          facts: {
            // SPEC-VERIFY-COMMON-OUTPUT-002: the same meaning as verify_integrity's.
            // SPEC-VERIFY-EVALUATE-POLICY-001 / COMMON-OUTPUT-003: null, not 0 or [],
            // when the signature fields could not be looked for.
            signatureCount: signaturesObserved
              ? signatures.filter((s) => !s.isDocumentTimestamp).length
              : null,
            documentTimestampCount: signaturesObserved
              ? signatures.filter((s) => s.isDocumentTimestamp).length
              : null,
            // v0.29.0 (#18): the verdict above was computed over every
            // signature; only this listing is capped.
            signatures: signaturesObserved ? factSignatures.items : null,
            ...(notReadNote !== null
              ? { note: notReadNote }
              : partialNote !== null
                ? { note: partialNote }
                : {}),
            signaturesTruncated: factSignatures.truncated,
            revisionCount: integrity.revisionCount,
            incrementalUpdateCount: integrity.incrementalUpdateCount,
            lastSignatureCoversFile: integrity.lastSignatureCoversFile,
            signaturesWithLaterChanges: integrity.signaturesWithLaterChanges,
            certification: integrity.certification,
            // SPEC-VERIFY-EVALUATE-POLICY-003 (#43): the same condition as the signature
            // facts. Without a key the DSS and the signature dictionaries were not read.
            hasDss: keyNotDerived(parsed) ? null : integrity.hasDss,
            // normativeBasis も落とさず伝える。facts だけを読んで
            // 「PAdES B-LT 準拠」と書かれるのを防ぐため（Issue #9）
            padesLevels: signaturesObserved
              ? pades.map((p) => ({
                  fieldName: p.fieldName,
                  level: p.level,
                  normativeBasis: p.normativeBasis,
                }))
              : null,
            conformance: conformance
              ? {
                  flavour: conformance.flavour,
                  engine: conformance.engine,
                  compliant: conformance.compliant,
                }
              : null,
            content,
          },
        };

        const text = renderBody(
          params.responseFormat === ResponseFormat.JSON,
          params.filePath,
          report,
          () => formatPolicyReport(report),
        );
        return { content: [{ type: 'text' as const, text }] };
      } catch (error) {
        const err = handleStructuredError(error);
        return {
          content: [{ type: 'text' as const, text: JSON.stringify(err, null, 2) }],
          isError: true,
        };
      }
    },
  );
}
