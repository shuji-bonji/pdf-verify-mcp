/**
 * validate_clauses — ISO 32000 本体条文（T1）の検査。
 */
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { ResponseFormat } from '../constants.js';
import { PdfToolInputShape } from '../schemas/common.js';
import { listClauseDomains, validateClauses } from '../services/clause-validation.js';
import { handleStructuredError } from '../utils/error-handler.js';
import { formatClauseValidation, renderBody } from '../utils/formatter.js';

const ValidateClausesSchema = z
  .object({
    ...PdfToolInputShape,
    domains: z
      .array(z.string())
      .optional()
      .describe(
        `Constraint domains to apply. Omit to apply all bundled domains (${listClauseDomains().join(', ')}).`,
      ),
    given: z
      .record(z.string(), z.union([z.boolean(), z.string(), z.number()]))
      .optional()
      .describe(
        'Facts that are NOT in the file but are needed to decide some clauses, e.g. { "isSubset": true }. A clause whose applicability depends on a missing fact is reported as needs_external_fact — it is never defaulted into a pass.',
      ),
  })
  .strict();

type ValidateClausesInput = {
  filePath: string;
  responseFormat: ResponseFormat;
  domains?: string[];
  given?: Record<string, boolean | string | number>;
};

export function registerValidateClauses(server: McpServer): void {
  server.registerTool(
    'validate_clauses',
    {
      title: 'Check ISO 32000 Clause Constraints',
      description: `Validate a PDF against ISO 32000-1/-2 clauses: checks constraints mapped from those clauses — the body of the PDF specification itself, not PDF/A or PDF/UA.

Args:
  - filePath (string): Path to a local PDF file (absolute, or relative to the input / output folders)
  - responseFormat ('markdown' | 'json'): Output format (default: 'markdown')
  - domains (string[], optional): Restrict to specific domains
  - given (object, optional): External facts, e.g. { "isSubset": true }

This covers what veraPDF does not look at. veraPDF judges PDF/A and PDF/UA profiles; a document can pass those and still violate ISO 32000 (for example embedding a CFF font program under /FontFile2, which Table 124 forbids).

The mapping and its evaluation live in @shuji-bonji/pdf-constraints; this tool reports which version decided the result. Same file plus same given facts always produce the same result.

Bundled domains: ${listClauseDomains().join(', ')}

Returns:
  Every report begins with file_path (the path as received, so answers to side-by-side calls can be matched to their inputs; markdown shows it as "File:" under the heading), then a "scope" object - how far the reading got, not a verdict: whether the cross-reference chain could be walked to the end (chainStop), whether this tool had to rebuild the cross-reference table itself (reconstructed - when true, the table is this tool's reconstruction and not the one the file carries), how many objects and sections were read, and whether an encrypted document could be opened. Read it before the verdict: "no violations" over a rebuilt table is not the same statement as "no violations" over the file's own table.

  Size (v0.29.0): results lists at most 200 entries (file order); violations and notDecided are counted over all of them and resultsTruncated = { returned, total } says when the list was cut. JSON is never cut by length.

  Per-constraint results with the clause IDs they come from. Four states:
  - pass — nothing in this constraint could be disproved
  - fail — disproved, with the fact and its measured value as evidence
  - not_applicable — the clause does not apply to this document
  - needs_external_fact — a fact outside the file was not supplied, so the constraint was not decided (never defaulted into a pass)

Because these are T1 clauses, a failure can be stated plainly and the clause ID quoted — retrieve the wording with pdf-spec-mcp's get_requirements. Failures marked as traces are different: the clause addresses the PDF *processor*, so the file only shows that someone broke it, not that the last writer did.

Some failures carry a Context note. Those clauses are real and the failure is real, but the industry deviates from them deliberately — text markup QuadPoints are written in Z order by nearly every writer because following the clause literally breaks rendering in major viewers. Pass the context on; a failure reported without it reads as a defect.

Every result also carries \`observation\` — how far the reading got: whether the revision chain could be walked to the end, how many objects the cross-reference tables list, and whether the page tree was reached. **This is the scope of the verdict, not a verdict.** A subject count of zero means "not looked at" when the page tree was not reached; a chain that stopped early means the constraints were applied to part of the file. Read it before the numbers.

**A result with no failures is not proof of conformance** — only that nothing in the bundled constraints could be disproved.

Examples:
  - Find out why a viewer warns about a font that veraPDF considers fine
  - Check whether Info and XMP agree on the document dates (§14.3.4)
  - Verify a generated PDF before shipping it, beyond the PDF/A profile`,
      inputSchema: ValidateClausesSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (params: ValidateClausesInput) => {
      try {
        const report = await validateClauses(params.filePath, {
          domains: params.domains,
          given: params.given,
        });
        const text = renderBody(
          params.responseFormat === ResponseFormat.JSON,
          params.filePath,
          report,
          () => formatClauseValidation(report),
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
