/**
 * Common Zod schemas shared across tools.
 */

import { z } from 'zod';
import { DEFAULT_REVOCATION_FRESHNESS_SECONDS, ResponseFormat } from '../constants.js';

/** File path parameter for local PDF files */
export const FilePathSchema = z
  .string()
  .min(1, 'File path is required')
  .describe(
    'Path to a local PDF file: absolute, or relative to the input folders / output folder set when the server was started (e.g., "contracts/signed.pdf")',
  );

/** Response format parameter */
export const ResponseFormatSchema = z
  .enum(ResponseFormat)
  .default(ResponseFormat.MARKDOWN)
  .describe('Output format: "markdown" for human-readable, "json" for structured data');

/** 共通入力の raw shape。ツール固有の引数を足すときに展開して使う。 */
export const PdfToolInputShape = {
  filePath: FilePathSchema,
  responseFormat: ResponseFormatSchema,
  allowLargeFile: z
    .boolean()
    .optional()
    .describe(
      'true checks a file over the size limit (PDF_VERIFY_MAX_FILE_SIZE_MB) in this call only, up to the ceiling (PDF_VERIFY_MAX_FILE_SIZE_CEILING_MB, default 1024 MiB). Memory grows with the file. Ask the user first. Default false.',
    ),
};

/**
 * 失効確認の細かな指定（v0.28.0, #16）。verify_signatures と evaluate_policy が共有する。
 * 0.36.0 で trusted_ocsp_responders を外した（信頼の根拠は起動時の設定で決める。trust-store.ts）。
 */
export const RevocationOptionShape = {
  revocationFreshness: z
    .number()
    .int()
    .min(0)
    .default(DEFAULT_REVOCATION_FRESHNESS_SECONDS)
    .describe(
      'Seconds before the validation time that a CRL / OCSP response may have been issued (thisUpdate) and still support "good". Default 86400 (24 h); 0 accepts only data issued at or after the validation time. Older data gives "unknown".',
    ),
};

/**
 * 共通入力だけを取るツールに渡す ZodObject。
 *
 * `.strict()` を明示している理由: zod 3 の JSON Schema 変換は素の ZodObject にも
 * `additionalProperties: false` を付けていたため、書かなくても `tools/list` の
 * `inputSchema` には `false` が入っていた。zod 4 は付けない。書かないまま zod を
 * 上げると、`tools/list` から `additionalProperties: false` が消え、クライアントは
 * 「宣言に無いキーも渡してよい」と読む（2026-08-27 に 7 ツールすべてで実測）。
 * `additionalProperties: false` を返すのは family 規約の既定である。
 */
export const PdfToolInputSchema = z.object(PdfToolInputShape).strict();

export type PdfToolInput = {
  filePath: string;
  responseFormat: ResponseFormat;
};
