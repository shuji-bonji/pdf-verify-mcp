/**
 * detect_pades_level - PAdES baseline level detection (B-B / B-T / B-LT / B-LTA).
 */
import type { McpServer } from '@modelcontextprotocol/server';
import { MAX_SIGNATURES, ResponseFormat } from '../constants.js';
import { type PdfToolInput, PdfToolInputSchema } from '../schemas/common.js';
import type { FileByteSource } from '../services/file-byte-source.js';
import {
  parsePdfSource,
  readingScopeOf,
  SIGNATURES_AFTER_EOF_NOTE,
  SIGNATURES_UNREACHABLE_NOTE,
  signaturesCutOff,
  signaturesUnreachable,
} from '../services/pdf-parser.js';
import { detectPadesLevels } from '../services/verification-service.js';
import type { PadesLevelResult } from '../types.js';
import { handleStructuredError } from '../utils/error-handler.js';
import { formatPadesReports, renderBody } from '../utils/formatter.js';
import { capArray } from '../utils/truncation.js';

export function registerDetectPadesLevel(server: McpServer): void {
  server.registerTool(
    'detect_pades_level',
    {
      title: 'Detect PAdES Baseline Level',
      description: `Detect (observe) which PAdES baseline level (ETSI EN 319 142) the structure of each signature matches.

Args:
  - filePath (string): Path to a local PDF file (absolute, or relative to the input / output folders)
  - responseFormat ('markdown' | 'json'): Output format (default: 'markdown')

**This is an observation, not a conformance verdict.** ETSI EN 319 142 is not in this family's spec corpus, and unlike PDF/A there is no third-party validator to delegate to — so the result says "the structure matches B-LT", never "conforms to PAdES B-LT". Every report carries normativeBasis: "T3" to make that explicit.

Detection is structural: B-B (CAdES signature), B-T (+ RFC 3161 signature timestamp), B-LT (+ DSS with validation data), B-LTA (+ document timestamp). Legacy adbe.pkcs7.detached signatures are reported as non-PAdES.

Returns:
  An object of the form { scope, levels: [...] }. The top level changed from an array to an object in v0.21.0 - read .levels for the list.

  Size (v0.29.0): at most 32 signatures are listed; levelsTruncated = { returned, total } says when the list was cut. JSON is never cut by length.

  Every report begins with file_path (the path as received, so answers to side-by-side calls can be matched to their inputs; markdown shows it as "File:" under the heading), then a "scope" object - how far the reading got, not a verdict: whether the cross-reference chain could be walked to the end (chainStop), whether this tool had to rebuild the cross-reference table itself (reconstructed - when true, the table is this tool's reconstruction and not the one the file carries), how many objects and sections were read, and whether an encrypted document could be opened. Read it before the verdict: "no violations" over a rebuilt table is not the same statement as "no violations" over the file's own table.

  Per-signature level with evidence (signature timestamp, DSS, VRI, document timestamp presence).

Note: B-LT / B-LTA additionally require that the DSS revocation data actually covers the signer certificate (content-level LTV validation); otherwise the level is capped at B-T.

Examples:
  - Check if a signature is long-term validation (LTV) enabled
  - Audit whether archived contracts meet B-LTA requirements`,
      inputSchema: PdfToolInputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (params: PdfToolInput) => {
      let source: FileByteSource | null = null;
      try {
        // SPEC-VERIFY-DETECT-PADES-LEVEL-001: 読み口で開き、ファイル全体を 1 度に読まない。
        // 大きさの上限は、相互参照表を組み直すときだけ読み口が当てる
        const opened = await parsePdfSource(params.filePath);
        source = opened.source;
        const parsed = opened.parsed;
        // 🔴 0.21.0 で最上位を配列から辞書にした（verify_signatures と同じ理由）。
        // v0.29.0 (#18): list capped at MAX_SIGNATURES (document timestamps are
        // not listed by this tool, so the cap is applied to the listed levels)
        const capped = capArray(await detectPadesLevels(parsed), MAX_SIGNATURES);
        source.assertUnchanged();
        // SPEC-VERIFY-DETECT-PADES-LEVEL-002 (pdf-agent-stack#79): objects the file refers
        // to are missing and no signature dictionary was found — not looked for to the end
        // SPEC-VERIFY-DETECT-PADES-LEVEL-003 (pdf-reader-mcp#151): nor when object
        // definitions follow the last %%EOF and no signature dictionary was found
        const notFound = signaturesUnreachable(parsed)
          ? SIGNATURES_UNREACHABLE_NOTE
          : signaturesCutOff(parsed)
            ? SIGNATURES_AFTER_EOF_NOTE
            : null;
        const result: PadesLevelResult =
          notFound !== null
            ? {
                scope: readingScopeOf(parsed.scope, parsed.missingObjects),
                levels: null,
                note: notFound,
                levelsTruncated: null,
              }
            : {
                scope: readingScopeOf(parsed.scope, parsed.missingObjects),
                levels: capped.items,
                levelsTruncated: capped.truncated,
              };
        const text = renderBody(
          params.responseFormat === ResponseFormat.JSON,
          params.filePath,
          result,
          () => formatPadesReports(result),
        );
        return { content: [{ type: 'text' as const, text }] };
      } catch (error) {
        const err = handleStructuredError(error);
        return {
          content: [{ type: 'text' as const, text: JSON.stringify(err, null, 2) }],
          isError: true,
        };
      } finally {
        await source?.close();
      }
    },
  );
}
