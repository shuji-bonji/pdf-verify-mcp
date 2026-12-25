/**
 * verify_signatures - Cryptographic verification of PDF digital signatures.
 */
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { MAX_SIGNATURES, ResponseFormat, RevocationMode } from '../constants.js';
import { PdfToolInputShape, RevocationOptionShape } from '../schemas/common.js';
import type { FileByteSource } from '../services/file-byte-source.js';
import {
  parsePdfSource,
  readingScopeOf,
  signaturesAfterEofPartialNote,
  signaturesNotReadNote,
} from '../services/pdf-parser.js';
import { verifySignatures } from '../services/verification-service.js';
import type { SignatureVerificationResult } from '../types.js';
import { handleStructuredError } from '../utils/error-handler.js';
import { formatSignatureReports, renderBody } from '../utils/formatter.js';

const VerifySignaturesSchema = z
  .object({
    ...PdfToolInputShape,
    checkRevocation: z
      .enum(RevocationMode)
      .default(RevocationMode.EMBEDDED)
      .describe(
        'Revocation checking: "none", "embedded" (OCSP/CRL data inside the PDF/CMS, default), or "online" (additionally query OCSP responders and CRL distribution points over HTTP).',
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

type VerifySignaturesInput = {
  filePath: string;
  responseFormat: ResponseFormat;
  checkRevocation: RevocationMode;
  revocationFreshness: number;
  password?: string;
};

export function registerVerifySignatures(server: McpServer): void {
  server.registerTool(
    'verify_signatures',
    {
      title: 'Verify PDF Digital Signatures (cryptographic)',
      description: `Cryptographically verify the digital signatures in a PDF document.

Args:
  - filePath (string): Path to a local PDF file (absolute, or relative to the input / output folders)
  - responseFormat ('markdown' | 'json'): Output format (default: 'markdown')
  - checkRevocation ('none' | 'embedded' | 'online'): Revocation mode (default: 'embedded'; 'online' queries OCSP/CRL endpoints over HTTP)
  - revocationFreshness (integer seconds, default 86400): How long before the validation time a CRL / OCSP response may have been issued and still count as "good"
  - password (string, optional): Password for an encrypted PDF (permission-encrypted PDFs are decrypted automatically with the empty user password)

Trust anchors and trusted OCSP responders are not tool arguments (removed in 0.36.0): the user sets them when starting the server, in PDF_VERIFY_TRUST_ANCHORS / PDF_VERIFY_TRUSTED_OCSP_RESPONDERS or "trustAnchors" / "trustedOcspResponders" in ~/.config/pdf-agent-stack/config.json. Online revocation checks connect only to public addresses unless the host is listed in PDF_VERIFY_PRIVATE_HOSTS (or "privateHosts" in the config file).

For each signature this tool: recomputes the ByteRange digest and compares it with the CMS messageDigest attribute, verifies the CMS/PKCS#7 signature value against the signer certificate, verifies any RFC 3161 signature timestamp, evaluates the certificate chain against trust anchors, and checks revocation status.

Returns:
  An object of the form { scope, signatures: [...] }. The top level changed from an array to an object in v0.21.0 - read .signatures for the list. signatures is null - not [] - when the document is encrypted and the key could not be derived (supply password); note then says why. [] means the fields were looked for and none is signed (v0.35.0). signatures is also null when object definitions follow the last %%EOF marker (scope.afterEof.objects of 1 or more) and no signature was found: an incremental update was probably cut short and only the revision before it was read. When signatures were found in such a file they are listed, and note says a later signature or change may be missing.

  Size (v0.29.0): a JSON response is never cut by length. At most 32 signature fields are verified (file order); when the file has more, signaturesTruncated = { returned, total } is set and the remaining fields are NOT verified — evaluate_policy verifies every field. A markdown response is cut at 50,000 characters with a visible marker.

  Every report begins with file_path (the path as received, so answers to side-by-side calls can be matched to their inputs; markdown shows it as "File:" under the heading), then a "scope" object - how far the reading got, not a verdict: whether the cross-reference chain could be walked to the end (chainStop), whether this tool had to rebuild the cross-reference table itself (reconstructed - when true, the table is this tool's reconstruction and not the one the file carries), how many objects and sections were read, and whether an encrypted document could be opened. Read it before the verdict: "no violations" over a rebuilt table is not the same statement as "no violations" over the file's own table. For this tool it matters most: when scope.reconstructed is true, a signature the rebuild did not reach is absent from the list, so a short or empty list is not proof that the file carries no other signatures.

  Per-signature verdict ('valid' / 'invalid' / 'indeterminate'), trust status ('trusted' / 'untrusted' / 'not_evaluated' with certificate path), revocation status ('good' / 'revoked' / 'revoked_after_validation_time' / 'unknown' / 'not_checked'; 'not_checked' when checkRevocation is 'none') with source, origin ('dss' / 'cms_signed_data' / 'cms_revocation_info_archival'), revocationTime, thisUpdate and nextUpdate, per-intermediate-CA results in trust.chainRevocation, validationTime ({ time, source: 'signature_timestamp' | 'document_timestamp' | 'current_time' }), and signature timestamp verification.

  Validation time: a verified timestamp (the signature's own, else the earliest document timestamp covering it) or, without one, the current time. The CMS signingTime attribute is written by the signer and is never used. A revoked signer certificate makes the verdict 'indeterminate' unless a timestamp proves the signature predates the revocation (then the status is 'revoked_after_validation_time' and the verdict is unchanged). CRLs and OCSP responses whose signatures cannot be verified, that expired before the validation time, or that were issued more than revocationFreshness seconds before it give 'unknown'.

Note: without trust anchors configured by the user, trust is reported as not_evaluated — a 'valid' verdict then means cryptographic integrity, not signer identity assurance.

Complements pdf-reader-mcp's inspect_signatures, which inspects structure only.

Examples:
  - Verify a signed contract has not been altered since signing
  - Validate a signature against your organization's CA (configured in PDF_VERIFY_TRUST_ANCHORS)
  - Check whether the signer certificate has been revoked (checkRevocation: "online")`,
      inputSchema: VerifySignaturesSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        // checkRevocation='online' may reach OCSP/CRL endpoints
        openWorldHint: true,
      },
    },
    async (params: VerifySignaturesInput) => {
      let source: FileByteSource | null = null;
      try {
        // SPEC-VERIFY-VERIFY-SIGNATURES-005: 読み口で開き、署名の対象は塊で読む
        const opened = await parsePdfSource(params.filePath, { password: params.password });
        source = opened.source;
        const parsed = opened.parsed;
        // 🔴 0.21.0 で最上位を配列から辞書にした。署名の一覧と、その一覧が
        // どこまでを見たものかを、同じ場所で読めるようにするため。
        // v0.29.0 (#18): fields beyond MAX_SIGNATURES are not verified; the
        // cut is reported next to the list so the JSON stays whole and honest.
        const fieldCount = parsed.signatures.length;
        const signatures = await verifySignatures(parsed, {
          revocationMode: params.checkRevocation,
          revocationFreshnessSeconds: params.revocationFreshness,
          maxSignatures: MAX_SIGNATURES,
        });
        source.assertUnchanged();
        // SPEC-VERIFY-VERIFY-SIGNATURES-001 (#31): without a key no field was
        // looked for — say so instead of returning an empty list.
        // SPEC-VERIFY-VERIFY-SIGNATURES-009 (pdf-agent-stack#79): nor when objects the
        // file refers to are missing and no signature dictionary was found.
        // SPEC-VERIFY-VERIFY-SIGNATURES-010 (pdf-reader-mcp#151): nor when object
        // definitions follow the last %%EOF; with signatures found, say that more may exist.
        const notRead = signaturesNotReadNote(parsed);
        const partial = signaturesAfterEofPartialNote(parsed);
        const result: SignatureVerificationResult =
          notRead !== null
            ? {
                scope: readingScopeOf(parsed.scope, parsed.missingObjects),
                signatures: null,
                signaturesTruncated: null,
                note: notRead,
              }
            : {
                scope: readingScopeOf(parsed.scope, parsed.missingObjects),
                signatures,
                ...(partial === null ? {} : { note: partial }),
                signaturesTruncated:
                  fieldCount > MAX_SIGNATURES
                    ? { returned: signatures.length, total: fieldCount }
                    : null,
              };
        const text = renderBody(
          params.responseFormat === ResponseFormat.JSON,
          params.filePath,
          result,
          () => formatSignatureReports(result),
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
