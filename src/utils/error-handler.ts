/**
 * Unified error handling for pdf-verify-mcp.
 *
 * エラー応答の形と語彙は PDF family の規約（pdf-agent-stack `docs/specs/06` §2.3）に従う
 * （SPEC-VERIFY-COMMON-ERRORS-001〜006）。
 */

import { stat } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import {
  MAX_FILE_SIZE_CEILING_ENV,
  MAX_FILE_SIZE_ENV,
  MIB,
  maxFileSizeBytes,
  maxFileSizeCeilingBytes,
} from '../constants.js';
import { currentLargeFileScope, type LargeFileScope } from '../services/large-file.js';
import { LocationError, type LocationReason, resolveReadPath } from '../services/locations.js';

/**
 * このサーバが返す `code`。houki-hub family の共通語彙（上 6 つ）と、
 * 共通語彙に当たらない verify 固有のコード（下 5 つ）。
 */
export type VerifyErrorCode =
  | 'INVALID_ARGUMENT'
  | 'DOC_NOT_FOUND'
  | 'INVALID_PDF'
  | 'ENCRYPTED_PDF'
  | 'FILE_TOO_LARGE'
  | 'INTERNAL_ERROR'
  | 'INVALID_BYTE_RANGE'
  | 'WRONG_PASSWORD'
  | 'VERAPDF_NOT_FOUND'
  | 'VERAPDF_NOT_AVAILABLE'
  | 'VERAPDF_NO_RESULT';

/** `INVALID_ARGUMENT` の細かい理由。0.32.x まではこれが `code` だった。 */
export type InvalidArgumentReason =
  | 'MISSING_PATH'
  | 'RELATIVE_PATH'
  | 'NOT_A_FILE'
  | 'INVALID_FLAVOUR'
  // 0.37.0 までの引数の名前が渡された（0.40.0。SPEC-VERIFY-ARGUMENT-NAMES-005）
  | 'RENAMED_ARGUMENT'
  // 範囲ごとに読んでいる途中でファイルが書き換わった（0.41.0。SPEC-VERIFY-COMMON-ERRORS-007）
  | 'FILE_CHANGED'
  // allowLargeFile でも天井を超えるファイル（0.44.0。SPEC-VERIFY-COMMON-ERRORS-009。code は FILE_TOO_LARGE）
  | 'OVER_CEILING'
  | LocationReason;

/**
 * 引数・フラグ・環境を変えれば同じ判定が成功しうるか（SPEC-VERIFY-COMMON-ERRORS-005）。
 * 値は code ごとに 1 つ。エラーを作る箇所では選ばせない —— 同じ code に 2 つの値があると、
 * 受け側は code で分岐できない。
 */
export const RETRYABLE: Readonly<Record<VerifyErrorCode, boolean>> = {
  INVALID_ARGUMENT: true,
  ENCRYPTED_PDF: true,
  WRONG_PASSWORD: true,
  VERAPDF_NOT_FOUND: true,
  VERAPDF_NOT_AVAILABLE: true,
  // 上限は環境変数で変えられる（SPEC-VERIFY-COMMON-ERRORS-006。0.36.x までは定数で false）
  FILE_TOO_LARGE: true,
  DOC_NOT_FOUND: false,
  INVALID_PDF: false,
  INVALID_BYTE_RANGE: false,
  VERAPDF_NO_RESULT: false,
  INTERNAL_ERROR: false,
};

/**
 * 次に取る手の候補（pdf-agent-stack `docs/specs/06` §2.3。reader・writer と同じ形）。
 * 🔴 `action` と `example` のキーは受け側の Skill が分岐と再試行に使う。値を変えない。
 */
export interface NextAction {
  action: string;
  /** 英語の 1 文 */
  reason: string;
  example?: Record<string, unknown>;
}

/** pdf-verify-mcp specific error with a stable code and a recovery hint */
export class PdfVerifyError extends Error {
  constructor(
    message: string,
    public readonly code: VerifyErrorCode,
    public readonly hint?: string,
    public readonly reason?: InvalidArgumentReason,
    public readonly nextActions?: NextAction[],
    /** `detail` に reason と並べて書く値（0.36.0 の読める場所で使う） */
    public readonly detailExtra?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'PdfVerifyError';
  }

  get retryable(): boolean {
    return RETRYABLE[this.code];
  }
}

/** 大きさをバイト数（3 桁ごとのコンマ）で書き、MiB の概数（小数 1 桁）を括弧に入れて添える。 */
function formatSize(bytes: number): string {
  return `${bytes.toLocaleString('en-US')} bytes (${Number((bytes / MIB).toFixed(1))} MiB)`;
}

/**
 * 大きさの上限を超えたときの例外（SPEC-VERIFY-COMMON-ERRORS-006。pdf-agent-stack#67）。
 *
 * 🔴 文に MiB の概数だけを書かない。上限をわずかに超えたファイルで、大きさと上限が同じ数になる
 *    （pdf-reader-mcp#86）。
 * 🔴 `example.env` の値は、大きさを MiB に直して切り上げた整数。判定は「上限より大きい」なので、
 *    大きさがちょうど整数の MiB のときもその値で通る。
 */
export function fileTooLargeError(
  sizeBytes: number,
  limitBytes: number,
  /** `allowLargeFile: true` で処理できる天井（008）。渡すと `allow_large_file` を先に案内する */
  ceilingBytes?: number,
): PdfVerifyError {
  const enough = Math.ceil(sizeBytes / MIB);
  return new PdfVerifyError(
    `The file is ${formatSize(sizeBytes)}, over this server's limit of ${formatSize(limitBytes)}.`,
    'FILE_TOO_LARGE',
    "The limit is this server's own setting, not a limit of the PDF format (ISO 32000-2 " +
      `Annex C). To check this file, set the environment variable ${MAX_FILE_SIZE_ENV} (in MiB) ` +
      `to ${enough} or more in the configuration that starts this server, then start the server ` +
      'again. verify_integrity, validate_conformance, validate_clauses and evaluate_policy read ' +
      'the whole file into memory, so memory use grows with the file (about 2 to 4 times its ' +
      'size). verify_signatures, detect_pades_level and identify_conformance read only the ' +
      'ranges they need, and stop here only when the cross-reference table has to be rebuilt ' +
      'from the whole file. This server has no tool that splits a PDF.' +
      (ceilingBytes === undefined
        ? ''
        : ` To check it once without restarting, call the same tool again with allowLargeFile: true (files up to ${formatSize(ceilingBytes)}).`),
    undefined,
    [
      ...(ceilingBytes === undefined
        ? []
        : [
            {
              action: 'allow_large_file',
              reason:
                'Call the same tool again with the same arguments and allowLargeFile: true to check this file once without changing the server settings. Memory use grows with the file. Ask the user before doing so.',
              example: { arguments: { allowLargeFile: true } },
            },
          ]),
      {
        action: 'raise_size_limit',
        reason:
          `Set ${MAX_FILE_SIZE_ENV} (in MiB) to at least the value in example.env where the ` +
          'server is started, restart the server, then call the same tool again.',
        example: { env: { [MAX_FILE_SIZE_ENV]: String(enough) } },
      },
    ],
    {
      sizeBytes,
      limitBytes,
      envVar: MAX_FILE_SIZE_ENV,
      ...(ceilingBytes === undefined ? {} : { ceilingBytes }),
    },
  );
}

/**
 * `allowLargeFile: true` でも天井を超えるファイル（SPEC-VERIFY-COMMON-ERRORS-009）。
 * `next_actions` は `raise_size_ceiling` だけ。
 */
export function overCeilingError(
  sizeBytes: number,
  limitBytes: number,
  ceilingBytes: number,
): PdfVerifyError {
  const enough = Math.ceil(sizeBytes / MIB);
  return new PdfVerifyError(
    `The file is ${formatSize(sizeBytes)}, over this server's ceiling of ${formatSize(ceilingBytes)} for checks with allowLargeFile.`,
    'FILE_TOO_LARGE',
    'allowLargeFile checks a file over the size limit only up to this ceiling. The ceiling is ' +
      "this server's own setting, not a limit of the PDF format (ISO 32000-2 Annex C). To check " +
      `this file, set the environment variable ${MAX_FILE_SIZE_CEILING_ENV} (in MiB) to ${enough} ` +
      'or more in the configuration that starts this server, then start the server again.',
    'OVER_CEILING',
    [
      {
        action: 'raise_size_ceiling',
        reason:
          `Set ${MAX_FILE_SIZE_CEILING_ENV} (in MiB) to at least the value in example.env where ` +
          'the server is started, restart the server, then call the same tool again.',
        example: { env: { [MAX_FILE_SIZE_CEILING_ENV]: String(enough) } },
      },
    ],
    {
      sizeBytes,
      limitBytes,
      envVar: MAX_FILE_SIZE_ENV,
      ceilingBytes,
      ceilingEnvVar: MAX_FILE_SIZE_CEILING_ENV,
    },
  );
}

/**
 * ファイルの大きさを基準と比べる（SPEC-VERIFY-COMMON-ERRORS-006・008・009）。
 *
 * - 基準以下なら何もしない
 * - いまの呼び出しが `allowLargeFile: true` で天井以下なら、承諾のうえで処理することを書いて通す
 * - `allowLargeFile: true` でも天井を超えるなら `OVER_CEILING` で断る
 * - `allowLargeFile` が無ければ、`allow_large_file` を先に案内して断る
 *
 * `scope` は、呼び出しの中で作った読み口が、作ったときの入れ物を渡す。
 */
export function checkFileSize(
  sizeBytes: number,
  scope: LargeFileScope | undefined = currentLargeFileScope(),
): void {
  const limitBytes = maxFileSizeBytes();
  if (sizeBytes <= limitBytes) return;
  const ceilingBytes = maxFileSizeCeilingBytes();
  if (scope?.allowLargeFile !== true) throw fileTooLargeError(sizeBytes, limitBytes, ceilingBytes);
  if (sizeBytes > ceilingBytes) throw overCeilingError(sizeBytes, limitBytes, ceilingBytes);
  if (!scope.largeFile || scope.largeFile.sizeBytes < sizeBytes) {
    scope.largeFile = { sizeBytes, limitBytes, ceilingBytes, consent: 'argument' };
  }
}

/** `error` の文に入れる語。 */
export const FILE_CHANGED_MARK = 'changed while it was being read';

/**
 * 範囲ごとに読んでいる途中でファイルが書き換わった（SPEC-VERIFY-COMMON-ERRORS-007。
 * pdf-reader-mcp の SPEC-READER-COMMON-ERRORS-010 と同じ形）。
 *
 * 🔴 `INTERNAL_ERROR` にしない。前半と後半が別のファイルから読まれた結果で判定しないために
 *    止めたのであって、サーバーの故障ではない。読み直せば判定できるので `retryable: true`。
 */
export function fileChangedError(path: string, cause: string): PdfVerifyError {
  return new PdfVerifyError(
    `The input file "${path}" ${FILE_CHANGED_MARK}.`,
    'INVALID_ARGUMENT',
    'Call the same tool again once the file is no longer being written. The file is read in ' +
      'parts, and parts read before and after the change would not belong to the same file.',
    'FILE_CHANGED',
    undefined,
    { path, cause },
  );
}

/** {@link fileChangedError} の例外か。検証の途中の catch で握りつぶさないために使う。 */
export function isFileChanged(error: unknown): error is PdfVerifyError {
  return error instanceof PdfVerifyError && error.reason === 'FILE_CHANGED';
}

/** `INVALID_ARGUMENT` を作る。理由は `detail.reason` に出る。 */
export function invalidArgument(
  message: string,
  reason: InvalidArgumentReason,
  hint?: string,
): PdfVerifyError {
  return new PdfVerifyError(message, 'INVALID_ARGUMENT', hint, reason);
}

/**
 * ツール結果 `isError: true` の本文（pdf-agent-stack `docs/specs/06` §2.3）。
 *
 * 0.33.x は移行の版として `message`・`suggestion`・`detail.legacyCode` も返していた。
 * 0.34.0 で外した（SPEC-VERIFY-COMMON-ERRORS-001。006 は削除）。
 */
export interface StructuredError {
  /** 英語の 1 文 */
  error: string;
  code: VerifyErrorCode;
  retryable: boolean;
  hint?: string;
  /** 書くことがあるときだけ置く（SPEC-VERIFY-COMMON-ERRORS-001。0.35.0 は ENCRYPTED_PDF の 1 か所） */
  next_actions?: NextAction[];
  /** 書くことがあるときだけ置く（`INVALID_ARGUMENT` の細かい理由） */
  detail?: {
    reason?: InvalidArgumentReason;
    [key: string]: unknown;
  };
}

function toBody(
  error: string,
  code: VerifyErrorCode,
  options: {
    hint?: string;
    reason?: InvalidArgumentReason;
    nextActions?: NextAction[];
    detailExtra?: Record<string, unknown>;
  } = {},
): StructuredError {
  return {
    error,
    code,
    retryable: RETRYABLE[code],
    ...(options.hint !== undefined ? { hint: options.hint } : {}),
    ...(options.nextActions && options.nextActions.length > 0
      ? { next_actions: options.nextActions }
      : {}),
    // reason の無い detail もある（FILE_TOO_LARGE の sizeBytes・limitBytes・envVar）
    ...(options.reason !== undefined || options.detailExtra !== undefined
      ? {
          detail: {
            ...(options.reason !== undefined ? { reason: options.reason } : {}),
            ...(options.detailExtra ?? {}),
          },
        }
      : {}),
  };
}

/** Convert any thrown value into a structured error payload */
export function handleStructuredError(error: unknown): StructuredError {
  if (error instanceof LocationError) {
    const { reason: _reason, ...rest } = error.detail;
    return toBody(error.message, error.code, {
      hint: error.hint,
      reason: error.reason,
      detailExtra: rest,
    });
  }
  if (error instanceof PdfVerifyError) {
    return toBody(error.message, error.code, {
      hint: error.hint,
      reason: error.reason,
      nextActions: error.nextActions,
      detailExtra: error.detailExtra,
    });
  }
  const message = error instanceof Error ? error.message : String(error);
  return toBody(message, 'INTERNAL_ERROR');
}

/**
 * 構造が条文に反していて読めなかった、を返す（SPEC-VERIFY-COMMON-ERRORS-003）。
 *
 * 🔴 **これは文書についての所見であって、サーバの故障ではない。**
 * `INTERNAL_ERROR` で返すと、受け側は「調べられませんでした」に落とす。
 * 7 ツールすべてがこの 1 つの作り方を通ること —— 同じ事実に 2 つの名前が
 * 付いていると、分岐する側は片方しか見ない。
 */
export function toStructuralRefusal(error: unknown): PdfVerifyError {
  if (error instanceof PdfVerifyError) return error;
  const message = error instanceof Error ? error.message : String(error);
  return new PdfVerifyError(
    `Failed to parse PDF: ${message}`,
    'INVALID_PDF',
    STRUCTURAL_REFUSAL_HINT,
  );
}

/**
 * 受け側に「これは所見である」と伝える 1 文。`code` だけでは
 * 「読めなかった」が「壊れていた」なのか「サーバが落ちた」なのか分かれない。
 */
export const STRUCTURAL_REFUSAL_HINT =
  'The document does not satisfy the structural clause named in the message, so it could not be ' +
  'read as written. This is a finding about the file, not a failure of this server — record it ' +
  'as a structural violation, not as a check that could not be performed.';

/**
 * Validate a local PDF file path and size before reading.
 *
 * 7 ツールとも、文書を開く前にここを通す（SPEC-VERIFY-COMMON-ERRORS-004）。
 * `sizeLimit: false` は、パスだけを確かめて大きさを比べない。範囲ごとに読む
 * `verify_signatures` が使う（SPEC-VERIFY-VERIFY-SIGNATURES-008。大きさは、
 * ファイル全体を読む直前に読み口が比べる）。
 */
export async function assertReadablePdf(
  filePath: string,
  options: { sizeLimit?: boolean } = {},
): Promise<void> {
  if (!filePath) {
    throw invalidArgument('File path is required', 'MISSING_PATH');
  }
  if (!isAbsolute(filePath)) {
    throw invalidArgument(
      `Path must be absolute: ${filePath}`,
      'RELATIVE_PATH',
      'Provide an absolute path such as /path/to/document.pdf',
    );
  }
  // 読んでよい場所（PDF_INPUT_DIRS・PDF_OUTPUT_DIR）の外は、ファイルがあるかどうかも
  // 確かめずに断る（0.36.0）。相対パスはツールの入口で絶対パスに直してある（tools/index.ts）
  resolveReadPath('filePath', filePath);
  let info: Awaited<ReturnType<typeof stat>>;
  try {
    info = await stat(filePath);
  } catch {
    throw new PdfVerifyError(
      `File not found: ${filePath}`,
      'DOC_NOT_FOUND',
      'Check that the file exists and the path is correct',
    );
  }
  if (!info.isFile()) {
    throw invalidArgument(`Not a regular file: ${filePath}`, 'NOT_A_FILE');
  }
  if (options.sizeLimit === false) return;
  checkFileSize(info.size);
}
