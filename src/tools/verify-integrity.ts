/**
 * verify_integrity - Tamper detection via incremental update analysis.
 */
import type { McpServer } from '@modelcontextprotocol/server';
import { ResponseFormat } from '../constants.js';
import { type PdfToolInput, PdfToolInputSchema } from '../schemas/common.js';
import { parsePdf } from '../services/pdf-parser.js';
import { analyzeIntegrity } from '../services/verification-service.js';
import { handleStructuredError } from '../utils/error-handler.js';
import { formatIntegrityReport, renderBody } from '../utils/formatter.js';

export function registerVerifyIntegrity(server: McpServer): void {
  server.registerTool(
    'verify_integrity',
    {
      title: 'Verify PDF Integrity (tamper detection)',
      description: `Verify the integrity of a signed PDF: detect tampering and modifications after signing (incremental updates, DocMDP certification violations).

Args:
  - filePath (string): Path to a local PDF file (absolute, or relative to the input / output folders)
  - responseFormat ('markdown' | 'json'): Output format (default: 'markdown')

Reports: number of revisions (incremental updates), whether bytes were added after each signature's signed range, whether the last signature covers the entire file, DocMDP certification permissions and violations, and DSS presence.

DocMDP is assessed against what the P value actually permits (ISO 32000-2 Table 257): P=1 permits nothing, P=2 form fill-in and signing, P=3 additionally annotation creation/deletion/modification. The later changes are classified from the object-level diff (changeClass), so adding an annotation to a P=2 document is reported as a violation while the same change to a P=3 document is not. Objects a permitted change necessarily drags along — the page whose /Annots grew, the catalog, /Info, the XMP stream — are classified as housekeeping and do not by themselves constitute a violation. Everything the catalog's /DSS reaches (certificates, OCSP responses, CRLs, VRI dictionaries and their /TS) is classified as signature, whatever its own /Type says. Per ISO 32000-2 §12.8.2.2, DSS/document-timestamp incremental updates after a P=1 certification are NOT violations (flagged as laterChangesAppearLtvOnly).

violationAssessment is three-valued: "permitted" / "violated" / "indeterminate". **"indeterminate" is not a pass** — it means the chain could not be walked or a changed object's kind could not be read, so nothing could be disproved. The boolean violatedByLaterChanges collapses indeterminate to false for backward compatibility; read violationAssessment when "could not tell" must not be mistaken for "fine".

What the /AP of a Widget reaches is form-fill only when the same revision signed that field (a signature field with no value before, whose /V is a signature dictionary the revision added) or filled it in (an existing button, text or choice field), the Widget changed nothing but /AP, /AS, /V and /M, and the revision added the object; the appearance of an already-signed field stays content.

Each revision also lists trailerChanges: the trailer entries /Root, /Info and /Encrypt whose value differs from the previous revision's trailer ({ key, before, after, role, changeClass }). A trailer is not an object, so an update that only points /Root at another catalog shows nowhere else; the DocMDP assessment reads these like object changes (/Root: the two catalogs are compared entry by entry; /Info: housekeeping; /Encrypt: content).

Also reports an object-level diff of the incremental-update chain: for each revision, which objects were added, rewritten or freed, with the object's /Type and a plain-language role (annotation, form field widget, page object, content stream, …), plus the shortlist of objects written after the last signed range (objectChangesAfterLastSignature). Cross-reference and object streams are flagged as bookkeeping. Where the objects sit on the page is pdf-reader-mcp's answer, not this server's.

Limits of the diff — it is an observation, never a verdict:
  - Incremental updates are legal in PDF (ISO 32000-2 §7.5.6). A rewritten object says what to review, not that the file was tampered with. No verdict moves because of it.
  - revisions: null means the cross-reference chain could not be walked (revisionChain.status: 'unwalkable') — "not determined", NOT "nothing changed".
  - A non-null revisions list is not necessarily the whole history. revisionChain.status says which it is: 'complete' (walked from the newest cross-reference section back to the original revision), 'partial' (a list came back but revisionChain.missing names the end that is absent), or 'unwalkable' (the case above). revisionChain.missing holds 'oldest' when the chain ended before the original revision, and 'newest' when the last append is not listed — either the last startxref did not point at a parseable section so an older entry point was used, or object definitions follow the last %%EOF marker (scope.afterEof.objects of 1 or more: an incremental update was probably cut short, and the signature counts are null if no signature was found); both can be absent at once.
  - **Only 'complete' makes "no such change appears in the list" mean "that change was not made."** With a cut chain the surviving revision is reported as the original one — changeCount: 0, changes: null, objectChangesAfterLastSignature empty — so every other field reads as "nothing was appended". revisions are listed oldest first. Why the chain was cut (a damaged or cyclic /Prev, the revision cap, an unparseable section) stays in notes.
  - Objects stored inside an object stream are listed with inObjectStream: true and no type.
  - revisionCount counts "startxref" keywords; revisions lists the cross-reference sections the chain reached. The two differ lawfully, so revisionCountAgreement says whether the difference is explained: 'agree', 'accounted' (causes names 'linearised' and/or 'chain-incomplete'), or 'unaccounted' — the file holds a startxref the walked chain does not reach, which is the case worth looking at.
  - Linearised files (ISO 32000-2 Annex F) carry two cross-reference sections for one save; they are merged back into one revision rather than reported as an update, so revisionCount is one higher than the number of saves.

Returns:
  Every report begins with file_path (the path as received, so answers to side-by-side calls can be matched to their inputs; markdown shows it as "File:" under the heading), then a "scope" object - how far the reading got, not a verdict: whether the cross-reference chain could be walked to the end (chainStop), whether this tool had to rebuild the cross-reference table itself (reconstructed - when true, the table is this tool's reconstruction and not the one the file carries), how many objects and sections were read, and whether an encrypted document could be opened. Read it before the verdict: "no violations" over a rebuilt table is not the same statement as "no violations" over the file's own table.

  Size (v0.29.0): revisions lists at most 32 revisions (newest first) and 25 changes per revision; revisionsTruncated / changesTruncated say when a list was cut. revisionCount and revisionChain cover the whole walk. JSON is never cut by length.

  signatureCount counts signatures and leaves out document timestamps, which are counted in documentTimestampCount (v0.35.0: the same meaning as evaluate_policy facts.signatureCount).

  Integrity report, including revisionChain: { status, missing } — read it before treating the revision list as the file's whole history — and revisionCountAgreement: { status, causes } — read it before quoting revisionCount as the number of times the file was saved. Note that incremental updates after signing are legal in PDF (adding signatures, DSS/LTV data) — findings indicate what to review, not automatically tampering.

Examples:
  - Check whether a signed document was modified after signing
  - Verify a certified (DocMDP) document respects its declared permissions
  - Find out which objects an incremental update touched after a signature was made`,
      inputSchema: PdfToolInputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (params: PdfToolInput) => {
      try {
        const parsed = await parsePdf(params.filePath);
        const report = await analyzeIntegrity(parsed);
        const text = renderBody(
          params.responseFormat === ResponseFormat.JSON,
          params.filePath,
          report,
          () => formatIntegrityReport(report),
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
