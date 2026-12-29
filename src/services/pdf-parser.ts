/**
 * PDF の構造を読む —— 署名辞書・DSS・XMP・リビジョン数。
 * 暗号はここに無い（cms-verifier.ts）。
 *
 * 入口は `openDocument`（document.ts）1 つで、そこが normativepdf と
 * 回復方針の両方を持つ。ここは**読んだものを family の語彙に移すだけ**であり、
 * COS の形を見るのは `cos.ts` に寄せてある。
 */

import { readFile } from 'node:fs/promises';
import {
  asArray,
  asDict,
  asStream,
  bytesOf,
  type DocumentScope,
  decodedBytes,
  get,
  has,
  integerOf,
  nameOf,
  numberOf,
  openDocument,
  resolved,
  textOf,
  toReadingScope,
} from '@normativepdf/recover';
import {
  ByteCursor,
  type ByteInput,
  type CosDict,
  type CosObject,
  isByteSource,
  type PdfDocument,
  parseObject,
  TokenReader,
} from 'normativepdf';
import { MAX_MISSING_OBJECTS, maxFileSizeBytes } from '../constants.js';
import type { ParsedPdf, ReadingScope, SignatureField } from '../types.js';
import { assertReadablePdf, isFileChanged, toStructuralRefusal } from '../utils/error-handler.js';
import { logger } from '../utils/logger.js';
import { type FileByteSource, openFileByteSource } from './file-byte-source.js';
import { SIGNED_CHUNK_SIZE } from './signed-content.js';

const CONTEXT = 'pdf-parser';

/** 数値の配列（1 つでも数値でなければ null —— 部分的な ByteRange は使えない）。 */
async function numberArray(
  doc: PdfDocument,
  dict: CosDict | null,
  key: string,
): Promise<number[] | null> {
  const array = asArray(await resolved(doc, get(dict, key)));
  if (!array) return null;
  const numbers: number[] = [];
  for (const item of array.items) {
    const n = numberOf(item);
    if (n === null) return null;
    numbers.push(n);
  }
  return numbers;
}

/**
 * Trim the zero padding a signer leaves in /Contents, **without cutting into the CMS itself**.
 *
 * The signature dictionary reserves a fixed-size /Contents and the producer pads whatever it
 * did not use with zero bytes, so the padding has to go. Removing every trailing zero is the
 * obvious way to do that and it is wrong: **a DER blob is allowed to end with 0x00**, and
 * roughly one signature in 256 does. Cutting that byte truncates the structure, `fromBER`
 * rejects it, and a perfectly valid signature is reported as unparseable — a false alarm in
 * exactly the direction that matters. (It first showed up as a test that failed once every
 * few hundred runs; the rate matches 1/256.)
 *
 * So take the length from the DER header instead of guessing from the tail: read the outer
 * SEQUENCE's tag and length, and cut where the structure says it ends. If the header does not
 * look like a CMS SEQUENCE (damaged input, or a form this parser does not know), fall back to
 * stripping zeros — a best-effort result beats refusing to look.
 */
function trimSignatureContents(bytes: Uint8Array): Uint8Array {
  const derLength = derTotalLength(bytes);
  if (derLength !== null) return bytes.subarray(0, derLength);

  let end = bytes.length;
  while (end > 0 && bytes[end - 1] === 0) end--;
  return bytes.subarray(0, end);
}

/**
 * Total encoded length (header + content) of the DER object at the start of `bytes`,
 * or null when it is not a definite-length SEQUENCE that fits inside the buffer.
 */
function derTotalLength(bytes: Uint8Array): number | null {
  if (bytes.length < 2) return null;
  if (bytes[0] !== 0x30) return null; // CMS ContentInfo is a SEQUENCE

  const first = bytes[1];
  if (first < 0x80) return 2 + first; // short form
  if (first === 0x80) return null; // indefinite length — not valid DER
  const lengthBytes = first & 0x7f;
  if (lengthBytes > 4 || bytes.length < 2 + lengthBytes) return null;

  let contentLength = 0;
  for (let i = 0; i < lengthBytes; i++) {
    contentLength = contentLength * 256 + bytes[2 + i];
  }
  const total = 2 + lengthBytes + contentLength;
  return total <= bytes.length ? total : null;
}

/** Extract DocMDP permission from a signature dictionary's /Reference array */
async function extractDocMdpPermission(doc: PdfDocument, sigDict: CosDict): Promise<number | null> {
  const reference = asArray(await resolved(doc, get(sigDict, 'Reference')));
  if (!reference) return null;
  for (const item of reference.items) {
    const ref = asDict(await resolved(doc, item));
    if (!ref) continue;
    if (nameOf(await resolved(doc, get(ref, 'TransformMethod'))) !== 'DocMDP') continue;
    const params = asDict(await resolved(doc, get(ref, 'TransformParams')));
    if (params) {
      const p = integerOf(await resolved(doc, get(params, 'P')));
      if (p !== null) return p;
    }
    return 2; // DocMDP default permission (ISO 32000-1 Table 254)
  }
  return null;
}

/** Count occurrences of a byte pattern in a buffer */
function countPattern(input: ByteInput, pattern: string): number {
  const needle = new TextEncoder().encode(pattern);
  if (!isByteSource(input)) return countIn(input, needle, 0, input.length).count;
  // 読み口では 65,536 バイトずつ読み、境目にまたがる一致は次の塊の先頭で見つける
  // （前の塊の終わりの needle.length - 1 バイトを足して読む）。重ならない数え方は
  // 0.40.0 と同じ：一致の後は needle の長さだけ進む。
  let count = 0;
  let from = 0;
  for (let start = 0; start < input.length; start += SIGNED_CHUNK_SIZE) {
    const begin = Math.max(from, start - (needle.length - 1));
    const end = Math.min(input.length, start + SIGNED_CHUNK_SIZE);
    const chunk = input.read(begin, end);
    const found = countIn(chunk, needle, 0, chunk.length);
    count += found.count;
    from = found.count > 0 ? begin + found.next : from;
  }
  return count;
}

/** `bytes[from, to)` の中の、重ならない一致の数と、最後の一致の直後の位置。 */
function countIn(
  bytes: Uint8Array,
  needle: Uint8Array,
  from: number,
  to: number,
): { count: number; next: number } {
  let count = 0;
  let next = from;
  outer: for (let i = from; i <= to - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) {
      if (bytes[i + j] !== needle[j]) continue outer;
    }
    count++;
    i += needle.length - 1;
    next = i + 1;
  }
  return { count, next };
}

/** Extract XMP metadata stream text from the document catalog */
async function extractXmp(doc: PdfDocument, catalog: CosDict | null): Promise<string | null> {
  const stream = asStream(await resolved(doc, get(catalog, 'Metadata')));
  if (!stream) return null;
  const { bytes, unreadable } = await decodedBytes(doc, stream);
  if (bytes) return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  // 復号できないストリームは、生バイトを読んでも意味を成さない。
  // 「XMP が無い」と「XMP を読めなかった」は別だが、ParsedPdf にはその区別が無いので
  // ここでは null にし、射程は scope が持つ。
  if (unreadable) logger.debug(CONTEXT, 'metadata stream could not be decoded');
  return null;
}

/** Decode an array of streams referenced from a DSS entry (Certs/OCSPs/CRLs) */
async function decodeStreamArray(
  doc: PdfDocument,
  dict: CosDict,
  key: string,
): Promise<Uint8Array[]> {
  const array = asArray(await resolved(doc, get(dict, key)));
  if (!array) return [];
  const results: Uint8Array[] = [];
  for (const item of array.items) {
    const stream = asStream(await resolved(doc, item));
    if (!stream) continue;
    const { bytes } = await decodedBytes(doc, stream);
    results.push(bytes ?? stream.raw);
  }
  return results;
}

/**
 * 署名フィールドの名前を、値が指すオブジェクト番号で引けるようにする。
 *
 * pdf-lib 版は辞書のオブジェクト同一性で対応づけていたが、normativepdf の
 * `getObject` は呼ぶたびに値を作るので同一性では引けない。参照の番号で引く。
 * `/V` が直接辞書の場合は引けない —— その形は AcroForm の署名では実質使われない。
 */
async function collectFieldNames(
  doc: PdfDocument,
  objects: ReadonlyArray<{ object: CosObject }>,
): Promise<Map<number, string>> {
  const names = new Map<number, string>();
  for (const { object } of objects) {
    const dict = asDict(object);
    if (!dict) continue;
    if (nameOf(await resolved(doc, get(dict, 'FT'))) !== 'Sig') continue;
    const fieldName = textOf(await resolved(doc, get(dict, 'T')));
    const value = get(dict, 'V');
    if (!fieldName || value === undefined) continue;
    if (value.kind === 'ref') names.set(value.objectNumber, fieldName);
  }
  return names;
}

/**
 * The document is encrypted and no key could be derived (the empty user
 * password failed and no password was supplied, or the supplied one was
 * wrong — ISO 32000-2 §7.6.4.3; the subclause depends on the revision). Then not a single object was handed over:
 * whatever had to be looked for (signature fields, XMP, OutputIntent) was
 * NOT looked for, and must not be reported as absent (#31).
 */
export function keyNotDerived(parsed: Pick<ParsedPdf, 'isEncrypted' | 'scope'>): boolean {
  return parsed.isEncrypted && !parsed.scope.authenticated;
}

/** Why signatures are `null` when {@link keyNotDerived} holds (verify_signatures, evaluate_policy). */
export const SIGNATURES_NOT_READ_NOTE =
  'The document is encrypted and the key could not be derived from the empty user password ' +
  '(ISO 32000-2 §7.6.4.3), so the signature fields could not be looked for. This is not a ' +
  'document without signatures. Supply the password parameter to read them.';

/**
 * Why signatures are `null` when a password WAS supplied and the key still could not be
 * derived (SPEC-VERIFY-VERIFY-SIGNATURES-011, #97). Asking for "the password parameter"
 * here would tell a caller who passed one that they did not.
 */
export const SIGNATURES_NOT_READ_WRONG_PASSWORD_NOTE =
  'The document is encrypted and the password that was passed does not match it: the key could ' +
  'not be derived from it (ISO 32000-2 §7.6.4.3), so the signature fields could not be looked ' +
  'for. This is not a document without signatures. Check the password and call again.';

/** 鍵を導けず、かつ呼び出しが `password` を渡していたか（#97）。 */
export function passwordDidNotMatch(
  parsed: Pick<ParsedPdf, 'isEncrypted' | 'scope' | 'passwordSupplied'>,
): boolean {
  return keyNotDerived(parsed) && parsed.passwordSupplied === true;
}

/**
 * 相互参照表を作り直した文書で、参照先が表に無く、署名の辞書が 1 つも見つからなかったか
 * （SPEC-VERIFY-COMMON-OUTPUT-005、pdf-agent-stack#79）。このときの「署名が 0 件」は
 * 「探しきれなかった」であって、「署名の無い文書」ではない。
 */
export function signaturesUnreachable(
  parsed: Pick<ParsedPdf, 'missingObjects' | 'signatures'>,
): boolean {
  return parsed.missingObjects.length > 0 && parsed.signatures.length === 0;
}

/** Why signatures are `null` when {@link signaturesUnreachable} holds (SPEC-VERIFY-VERIFY-SIGNATURES-009). */
export const SIGNATURES_UNREACHABLE_NOTE =
  'The cross-reference table was rebuilt, and objects the file refers to are missing from it ' +
  '(scope.missingObjects), so the signature fields could not be looked for to the end. This is ' +
  'not a document without signatures: the file may have been cut short or damaged. Obtain the ' +
  'complete file to tell whether it is signed.';

/**
 * 最後の `startxref` の後ろにある `%%EOF` より後ろに、`N G obj` があるか
 * （`scope.afterEof.objects`、SPEC-VERIFY-COMMON-OUTPUT-006、pdf-reader-mcp#151）。
 *
 * 増分更新（ISO 32000-2 §7.5.6）の途中で切れたファイルは、最後の `startxref` が前の版の
 * ものになり、前の版としてエラーなく読める。足しかけの分は読んでいない。§7.5.5 は
 * ファイルの最後の行が `%%EOF` だけであることを求めるので、これは観測であり、
 * 「途中で切れた」は見立てである。
 */
export function objectsAfterEof(parsed: Pick<ParsedPdf, 'scope'>): number {
  return parsed.scope.afterEof?.objects ?? 0;
}

/**
 * 最後の `%%EOF` の後ろにオブジェクトの定義があり、署名の辞書が 1 つも見つからなかったか
 * （SPEC-VERIFY-COMMON-OUTPUT-007）。このときの「署名が 0 件」は「読んだ版には無い」で
 * あって、「署名の無い文書」ではない。
 */
export function signaturesCutOff(parsed: Pick<ParsedPdf, 'scope' | 'signatures'>): boolean {
  return objectsAfterEof(parsed) > 0 && parsed.signatures.length === 0;
}

/** Why signatures are `null` when {@link signaturesCutOff} holds (SPEC-VERIFY-VERIFY-SIGNATURES-010). */
export const SIGNATURES_AFTER_EOF_NOTE =
  'Object definitions follow the last %%EOF marker (scope.afterEof), where ISO 32000-2 §7.5.5 ' +
  'requires the file to end. An incremental update was probably cut short: what was read is the ' +
  'revision before it, and the objects after it were not read, so the signature fields could not ' +
  'be looked for to the end. This is not a document without signatures. Obtain the complete file ' +
  'to tell whether it is signed.';

/** Added to `note` when signatures were found and objects follow the last `%%EOF` (SPEC-VERIFY-VERIFY-SIGNATURES-010). */
export const SIGNATURES_AFTER_EOF_PARTIAL_NOTE =
  'Object definitions follow the last %%EOF marker (scope.afterEof), where ISO 32000-2 §7.5.5 ' +
  'requires the file to end. An incremental update was probably cut short: the signatures listed ' +
  'are those of the revision before it, and the objects after it were not read. A later ' +
  'signature or change may be missing from this list. Obtain the complete file.';

/**
 * 署名は見つかったが、最後の `%%EOF` の後ろに読んでいないオブジェクトの定義があるときの文。
 * 無いときは null。
 */
export function signaturesAfterEofPartialNote(
  parsed: Pick<ParsedPdf, 'scope' | 'signatures'>,
): string | null {
  return objectsAfterEof(parsed) > 0 && parsed.signatures.length > 0
    ? SIGNATURES_AFTER_EOF_PARTIAL_NOTE
    : null;
}

/** 署名を探せなかった理由。探せたときは null（verify_signatures・evaluate_policy・detect_pades_level）。 */
export function signaturesNotReadNote(
  parsed: Pick<
    ParsedPdf,
    'isEncrypted' | 'scope' | 'missingObjects' | 'signatures' | 'passwordSupplied'
  >,
): string | null {
  if (passwordDidNotMatch(parsed)) return SIGNATURES_NOT_READ_WRONG_PASSWORD_NOTE;
  if (keyNotDerived(parsed)) return SIGNATURES_NOT_READ_NOTE;
  if (signaturesUnreachable(parsed)) return SIGNATURES_UNREACHABLE_NOTE;
  if (signaturesCutOff(parsed)) return SIGNATURES_AFTER_EOF_NOTE;
  return null;
}

export interface ParseOptions {
  /** Password for encrypted PDFs (empty string tries the user/permission key) */
  password?: string;
}

/**
 * Load the document the verify tools share. Recovery for files the library
 * refuses lives in `document.ts`; everything here reads the result.
 */
export async function loadPdfDocument(
  bytes: Uint8Array,
  options: ParseOptions = {},
): Promise<PdfDocument> {
  return (await openDocument(bytes, { password: options.password, onDebug: logger.debug })).doc;
}

/**
 * `readFile` の Buffer を、複製せずに Uint8Array として見る（#51）。
 *
 * `new Uint8Array(buffer)` は中身を新しい領域に写すので、ファイル 1 つ分のメモリーを
 * 余計に使う（999 MiB の検体で常駐メモリーが 3,097 → 2,098 MiB）。Buffer は Node の
 * プールから切り出されることがあるので、`byteOffset` と `byteLength` を必ず渡す。
 */
export function asBytes(buffer: Buffer): Uint8Array {
  return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
}

/**
 * Parse a PDF file and extract everything the verification tools need.
 */
export async function parsePdf(filePath: string, options: ParseOptions = {}): Promise<ParsedPdf> {
  await assertReadablePdf(filePath);
  return parsePdfBytes(asBytes(await readFile(filePath)), options);
}

/**
 * ファイルを読み口で開いて読む（SPEC-VERIFY-VERIFY-SIGNATURES-005。`verify_signatures`）。
 * 壊れていない文書では、ファイル全体を 1 度に読まない。`source` は呼び出し側が閉じる。
 * `parsed.bytes` を参照すると、そのときにファイル全体を読む。
 *
 * 大きさの上限は開く前には当てない（SPEC-VERIFY-VERIFY-SIGNATURES-008）。全体を読む
 * 直前（相互参照表の組み直し・`parsed.bytes`）に、読み口が上限と比べて `FILE_TOO_LARGE`
 * で止める。パスの検査は先に行う。
 */
export async function parsePdfSource(
  filePath: string,
  options: ParseOptions = {},
): Promise<{ parsed: ParsedPdf; source: FileByteSource }> {
  await assertReadablePdf(filePath, { sizeLimit: false });
  const source = await openFileByteSource(filePath, { wholeReadLimit: maxFileSizeBytes() });
  try {
    const parsed = await parsePdfInput(source, options).catch((error: unknown) => {
      source.assertUnchanged();
      throw error;
    });
    source.assertUnchanged();
    return { parsed, source };
  } catch (error) {
    await source.close();
    throw error;
  }
}

/** Parse from in-memory bytes (used by tests) */
export async function parsePdfBytes(
  bytes: Uint8Array,
  options: ParseOptions = {},
): Promise<ParsedPdf> {
  return parsePdfInput(bytes, options);
}

/** 全体のバイト列か読み口から読む。どちらでも同じ答えを返す。 */
export async function parsePdfInput(
  input: ByteInput,
  options: ParseOptions = {},
): Promise<ParsedPdf> {
  let doc: PdfDocument;
  let scope: DocumentScope;
  try {
    ({ doc, scope } = await openDocument(input, {
      password: options.password,
      onDebug: logger.debug,
    }));
  } catch (error) {
    throw toStructuralRefusal(error);
  }

  // 暗号化文書は `openDocument` の時点で復号されている（§7.6）。復号できなければ
  // そこで条文を名指しして落ちるので、「読めたが暗号文のまま」という状態は無い
  // —— pdf-lib の ignoreEncryption はそれを作っていた。
  const isEncrypted = scope.encrypted;

  const catalog = asDict(await doc.getCatalog().catch(() => null));
  // 署名辞書と、署名フィールド（/FT と /V を持つ辞書）だけを読む
  const candidates = await dictsWithKeys(doc, [
    ['ByteRange', 'Contents'],
    ['FT', 'V'],
  ]);
  const fieldNames = await collectFieldNames(doc, candidates);
  const signatures: SignatureField[] = [];

  for (const { objectNumber, object } of candidates) {
    const dict = asDict(object);
    if (!dict) continue;
    const type = nameOf(await resolved(doc, get(dict, 'Type')));
    const isSig = type === 'Sig';
    const isDts = type === 'DocTimeStamp';
    // Signature field widgets carry no ByteRange; require the shape.
    if (!has(dict, 'ByteRange') || !has(dict, 'Contents')) continue;
    if (!isSig && !isDts && !(has(dict, 'ByteRange') && has(dict, 'Contents'))) continue;

    const contents = bytesOf(get(dict, 'Contents'));
    signatures.push({
      fieldName: fieldNames.get(objectNumber) ?? null,
      filter: nameOf(await resolved(doc, get(dict, 'Filter'))),
      subFilter: nameOf(await resolved(doc, get(dict, 'SubFilter'))),
      byteRange: await numberArray(doc, dict, 'ByteRange'),
      contents: contents ? trimSignatureContents(contents) : null,
      signingTimeDictionary: textOf(await resolved(doc, get(dict, 'M'))),
      name: textOf(await resolved(doc, get(dict, 'Name'))),
      reason: textOf(await resolved(doc, get(dict, 'Reason'))),
      location: textOf(await resolved(doc, get(dict, 'Location'))),
      isDocumentTimestamp: isDts,
      docMdpPermission: await extractDocMdpPermission(doc, dict),
    });
  }

  // Sort signatures by their position in the file (end of signed range)
  signatures.sort((a, b) => {
    const endA = a.byteRange ? a.byteRange[2] + a.byteRange[3] : 0;
    const endB = b.byteRange ? b.byteRange[2] + b.byteRange[3] : 0;
    return endA - endB;
  });

  const dssEntry: CosObject | undefined = get(catalog, 'DSS');
  const dssDict = asDict(await resolved(doc, dssEntry));
  let whole: Uint8Array | null = isByteSource(input) ? null : input;
  const parsed: ParsedPdf = {
    input,
    // 読み口で開いた文書では、参照されたときにだけ全体を読む（verify_signatures は参照しない）
    get bytes(): Uint8Array {
      if (whole === null) whole = isByteSource(input) ? input.read(0, input.length) : input;
      return whole;
    },
    fileSize: input.length,
    isEncrypted,
    decrypted: scope.authenticated && isEncrypted,
    passwordSupplied: options.password !== undefined && options.password !== '',
    signatures,
    missingObjects: await findMissingObjects(doc, scope),
    revisionCount: countPattern(input, 'startxref'),
    hasDss: dssEntry !== undefined,
    hasVri: dssDict ? has(dssDict, 'VRI') : false,
    dss: dssDict
      ? {
          certs: await decodeStreamArray(doc, dssDict, 'Certs'),
          ocsps: await decodeStreamArray(doc, dssDict, 'OCSPs'),
          crls: await decodeStreamArray(doc, dssDict, 'CRLs'),
        }
      : null,
    xmpMetadata: await extractXmp(doc, catalog),
    pdfVersion: doc.headerVersion,
    scope,
  };

  logger.debug(
    CONTEXT,
    `parsed: ${parsed.signatures.length} signature(s), ${parsed.revisionCount} revision(s)` +
      (scope.recovered ? ' (recovered)' : ''),
  );
  return parsed;
}

/**
 * 署名辞書・署名フィールドになりうる間接オブジェクトを、番号の順に読む。
 *
 * 0.40.0 は `enumerateObjects` ですべてのオブジェクトを `getObject` で読んでいた。
 * normativepdf の文書は読んだオブジェクトを保存するので、ストリームの中身も含めて
 * ファイルとほぼ同じ量をメモリーに持つことになる（SPEC-VERIFY-VERIFY-SIGNATURES-005）。
 *
 * ここでは、ファイルの中にあるオブジェクト（相互参照の種類 1）は、先頭の辞書だけを
 * 字句として読み（ストリームの中身は読まない）、`/ByteRange` と `/Contents` を持つ
 * 辞書（`keySets` のどれかの鍵をすべて持つもの）だけを `getObject` で読む
 * （暗号化文書の文字列は `getObject` が復号する）。
 * 辞書の鍵は名前で、暗号化されない（ISO 32000-2 §7.6.2）。先頭を読めなかったものは
 * 0.40.0 と同じく `getObject` に任せる。オブジェクトストリームの中のもの（種類 2）は
 * ストリームではないので、そのまま `getObject` で読む。
 */
async function dictsWithKeys(
  doc: PdfDocument,
  keySets: ReadonlyArray<readonly string[]>,
): Promise<Array<{ objectNumber: number; object: CosObject }>> {
  const found: Array<{ objectNumber: number; object: CosObject }> = [];
  const numbers = [...doc.xref.keys()].sort((a, b) => a - b);
  for (const objectNumber of numbers) {
    if (objectNumber === 0) continue;
    const entry = doc.xref.get(objectNumber);
    if (!entry || entry.type === 'free' || entry.type === 'unknown') continue;
    if (entry.type === 'in-use' && !headHasKeys(doc, entry.offset, keySets)) continue;
    const generation = entry.type === 'in-use' ? entry.generation : 0;
    try {
      const object = await doc.getObject(objectNumber, generation);
      if (object.kind !== 'null') found.push({ objectNumber, object });
    } catch {
      // 読めなかったものは数えない（0.40.0 の enumerateObjects と同じ）
    }
  }
  return found;
}

/** 位置 `offset` の間接オブジェクトが、`keySets` のどれかの鍵をすべて持つ辞書でありうるか。 */
function headHasKeys(
  doc: PdfDocument,
  offset: number,
  keySets: ReadonlyArray<readonly string[]>,
): boolean {
  try {
    const reader = new TokenReader(new ByteCursor(doc.input, doc.origin + offset));
    reader.take(); // object number
    reader.take(); // generation
    reader.take(); // obj
    const head = parseObject(reader);
    return head.kind === 'dict' && keySets.some((keys) => keys.every((key) => has(head, key)));
  } catch (error) {
    if (isFileChanged(error)) throw error;
    return true;
  }
}

/**
 * 相互参照表を作り直したときに、読めたオブジェクトの中の間接参照が指していて、
 * 作り直した表に無いオブジェクトの番号を昇順で返す（SPEC-VERIFY-COMMON-OUTPUT-004、
 * pdf-agent-stack#79）。
 *
 * 定義されていないオブジェクトへの参照は null オブジェクトとして読む（ISO 32000-2
 * §7.3.10）。ファイルの途中で切れていると、カタログが指す署名フィールドがこの形になり、
 * 署名を探しても見つからない —— それを「署名の無い文書」と答えないための印にする。
 *
 * 作り直さずに読めた文書では表はファイルのものなので、何もしない（`[]`）。
 * ファイルの中のオブジェクト（種類 1）は、先頭のオブジェクトだけを字句として読む
 * （ストリームの中身は読まない。`dictsWithKeys` と同じ）。オブジェクトストリームの中の
 * もの（種類 2）はそのまま `getObject` で読む。トレーラーの参照も見る。
 */
export async function findMissingObjects(
  doc: PdfDocument,
  scope: Pick<DocumentScope, 'reconstructed'>,
): Promise<number[]> {
  if (!scope.reconstructed) return [];
  const missing = new Set<number>();
  const absent = (objectNumber: number): boolean => {
    const entry = doc.xref.get(objectNumber);
    return entry === undefined || entry.type === 'free';
  };
  const visit = (object: CosObject): void => {
    switch (object.kind) {
      case 'ref':
        if (absent(object.objectNumber)) missing.add(object.objectNumber);
        return;
      case 'array':
        for (const item of object.items) visit(item);
        return;
      case 'dict':
        for (const value of object.entries.values()) visit(value);
        return;
      case 'stream':
        visit(object.dict);
        return;
      default:
        return;
    }
  };
  visit(doc.trailer);
  for (const objectNumber of doc.xref.keys()) {
    const entry = doc.xref.get(objectNumber);
    if (!entry) continue;
    if (entry.type === 'in-use') {
      const head = readHead(doc, entry.offset);
      if (head) visit(head);
    } else if (entry.type === 'compressed') {
      try {
        visit(await doc.getObject(objectNumber, 0));
      } catch (error) {
        if (isFileChanged(error)) throw error;
      }
    }
  }
  return [...missing].sort((a, b) => a - b);
}

/** 7 ツールの `scope`: normativepdf の射程に、表に無い参照先を足す（SPEC-VERIFY-COMMON-OUTPUT-004）。 */
export function readingScopeOf(scope: DocumentScope, missingObjects: number[]): ReadingScope {
  const listed = missingObjects.slice(0, MAX_MISSING_OBJECTS);
  return {
    ...toReadingScope(scope),
    missingObjects: listed,
    ...(missingObjects.length > listed.length
      ? { missingObjectsTruncated: { returned: listed.length, total: missingObjects.length } }
      : {}),
  };
}

/** 位置 `offset` の間接オブジェクトの先頭のオブジェクト（ストリームなら辞書まで）。読めなければ null。 */
function readHead(doc: PdfDocument, offset: number): CosObject | null {
  try {
    const reader = new TokenReader(new ByteCursor(doc.input, doc.origin + offset));
    reader.take(); // object number
    reader.take(); // generation
    reader.take(); // obj
    return parseObject(reader);
  } catch (error) {
    if (isFileChanged(error)) throw error;
    return null;
  }
}

/** Whether a ByteRange covers the whole file except the /Contents gap */
export function coversEntireFile(fileSize: number, byteRange: number[]): boolean {
  if (byteRange.length !== 4) return false;
  const [o1, l1, o2, l2] = byteRange;
  return o1 === 0 && o2 + l2 === fileSize && o2 >= l1;
}
