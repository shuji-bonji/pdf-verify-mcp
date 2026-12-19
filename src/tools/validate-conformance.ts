/**
 * validate_conformance - PDF/A conformance validation (hybrid engine).
 */
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { ResponseFormat, ValidationEngine } from '../constants.js';
import { PdfToolInputShape } from '../schemas/common.js';
import { validateConformance } from '../services/conformance-validation.js';
import { parsePdf } from '../services/pdf-parser.js';
import { PDFA_NATIVE_RULE_COUNT } from '../services/pdfa-validator.js';
import { PDFUA_NATIVE_RULE_COUNT } from '../services/pdfua-validator.js';
import { handleStructuredError } from '../utils/error-handler.js';
import { formatConformanceValidation, renderBody } from '../utils/formatter.js';

const ValidateConformanceSchema = z
  .object({
    ...PdfToolInputShape,
    flavour: z
      .string()
      .optional()
      .describe(
        'Flavour to validate against. PDF/A: "pdfa-1b", "pdfa-1a", "pdfa-2b", "pdfa-2u", "pdfa-3b", etc. PDF/A-4 takes no conformance level — use "pdfa-4", or "pdfa-4e" / "pdfa-4f" for the variants ("pdfa-4b" does not exist). PDF/UA: "pdfua-1", "pdfua-2". Omit to use the document\'s XMP declaration (PDF/A takes precedence when both are declared; falls back to pdfa-2b).',
      ),
    engine: z
      .enum(ValidationEngine)
      .default(ValidationEngine.AUTO)
      .describe(
        'Validation engine: "auto" (veraPDF when installed, else native subset), "verapdf" (require veraPDF), "native" (built-in rule subset).',
      ),
    password: z
      .string()
      .optional()
      .describe(
        'Password for an encrypted PDF. Omit for permission-encrypted PDFs (an empty user password is tried automatically). PDF/UA: the decrypted document is judged; without a derivable key the structure-dependent rules are reported as not checked. PDF/A: encryption itself is a violation, so the file as received is never judged by veraPDF; without a derivable key the call returns ENCRYPTED_PDF whatever the engine (detail.keyDerived: false).',
      ),
  })
  .strict();

type ValidateConformanceInput = {
  filePath: string;
  responseFormat: ResponseFormat;
  flavour?: string;
  engine: ValidationEngine;
  password?: string;
};

export function registerValidateConformance(server: McpServer): void {
  server.registerTool(
    'validate_conformance',
    {
      title: 'Validate PDF/A and PDF/UA Conformance',
      description: `Validate a PDF against a PDF/A flavour (ISO 19005, archiving) or a PDF/UA flavour (ISO 14289, accessibility).

Hybrid engine: when veraPDF is installed (PDF_VERIFY_VERAPDF env var or on PATH) validation is delegated to it for an authoritative result. Otherwise a built-in rule subset is checked natively:
  - PDF/A (${PDFA_NATIVE_RULE_COUNT} rules): encryption, file ID, LZW, font embedding, JavaScript/prohibited actions, OutputIntent, transparency for A-1, XFA, and more
  - PDF/UA (${PDFUA_NATIVE_RULE_COUNT} rules): MarkInfo/Marked, StructTreeRoot, pdfuaid declaration, /Lang, DisplayDocTitle, document title, Figure /Alt, image tagging, heading hierarchy, table TH/TR, Link /Contents, font embedding (ISO 14289-1 7.21.4.1 / ISO 14289-2 8.4.5.5.1)

Args:
  - filePath (string): Path to a local PDF file (absolute, or relative to the input / output folders)
  - responseFormat ('markdown' | 'json'): Output format (default: 'markdown')
  - flavour (string, optional): e.g. "pdfa-2b", "pdfa-4", "pdfa-4f", "pdfua-1". Defaults to the XMP declaration (PDF/A wins when both are declared; fallback: pdfa-2b). PDF/A-4 has no A/B/U level, so there is no "pdfa-4b"
  - engine ('auto' | 'verapdf' | 'native'): Engine selection (default: 'auto')
  - password (string, optional): Password for an encrypted PDF. An empty user password is tried automatically.

Encrypted documents are handled differently per flavour:
  - PDF/UA: the document is decrypted and the rules see its real structures; veraPDF is given a decrypted copy. Without a derivable key the structure-dependent rules are reported as not checked.
  - PDF/A: encryption is itself a violation (ISO 19005-1, 6.1.3), so an encrypted file is never judged as received. With veraPDF the call returns ENCRYPTED_PDF (detail.keyDerived: true); engine: "native" then lists the other violations from the rule subset, and compliant is always false because no-encryption fails. Without a derivable key: ENCRYPTED_PDF whatever the engine (detail.keyDerived: false), with next_actions naming the password — not a list of violations for objects that were never read

When veraPDF does not run, the report says so before the numbers: authoritativeValidation.performed is false and names the reason ("not_installed", "configured_path_unusable" when PDF_VERIFY_VERAPDF points at something that is not executable, "native_engine_requested", and for PDF/UA "encrypted_without_key" or "decrypted_copy_unavailable" when veraPDF was found but could not be given the document). A native result never carries performed: true. A configured-but-unusable path is never silently replaced by another executable. With engine: "verapdf" the call fails instead of falling back to native: the error code is VERAPDF_NOT_AVAILABLE when PDF_VERIFY_VERAPDF is set but unusable, and VERAPDF_NOT_FOUND when veraPDF is in none of PDF_VERIFY_VERAPDF, PATH or the well-known install locations.

Returns:
  Every report begins with file_path (the path as received, so answers to side-by-side calls can be matched to their inputs; markdown shows it as "File:" under the heading), then a "scope" object - how far the reading got, not a verdict: whether the cross-reference chain could be walked to the end (chainStop), whether this tool had to rebuild the cross-reference table itself (reconstructed - when true, the table is this tool's reconstruction and not the one the file carries), how many objects and sections were read, and whether an encrypted document could be opened. Read it before the verdict: "no violations" over a rebuilt table is not the same statement as "no violations" over the file's own table.

  Size (v0.29.0): violations lists at most 200 entries; failedRules and compliant are computed over all of them and violationsTruncated = { returned, total } says when the list was cut. JSON is never cut by length.

  Per-rule results with ISO clause references. compliant is true/false for veraPDF; for the native engine, false means definitive violations were found and null means "no violations in the checked subset" (NOT certification). PDF/UA native violations carry a severity: only 'error' rules can prove non-conformance, 'warning' rules need human review. For an encrypted PDF that cannot be decrypted, structure-dependent PDF/UA rules are reported in skippedRules (not checked) rather than as violations. The PDF/A font-embedding rule looks at fonts that are actually rendered (text rendering mode 3 is invisible and needs no embedded program, ISO 32000-2 9.3.6); when the content streams cannot be read far enough to tell, that rule is reported in skippedRules instead of guessing.

Note: PDF/UA cannot be fully decided by machine — whether alt text is *present* is checkable, whether it is *meaningful* is not. Use pdf-reader-mcp's inspect_tags to examine the structure tree itself.

Examples:
  - Check whether a scanned archive PDF actually meets its declared PDF/A-2b
  - Verify a generated document is tagged and accessible before publishing (pdfua-1)
  - Find why a document fails PDF/A before submitting it to an archive system`,
      inputSchema: ValidateConformanceSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (params: ValidateConformanceInput) => {
      try {
        const parsed = await parsePdf(params.filePath, { password: params.password });
        const report = await validateConformance(parsed, params.filePath, {
          flavour: params.flavour,
          engine: params.engine,
          password: params.password,
        });
        const text = renderBody(
          params.responseFormat === ResponseFormat.JSON,
          params.filePath,
          report,
          () => formatConformanceValidation(report),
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
