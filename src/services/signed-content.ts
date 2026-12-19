/**
 * 署名の対象のバイト列を、複製せずに塊で渡す（SPEC-VERIFY-VERIFY-SIGNATURES-005）。
 *
 * 0.40.0 までは `extractSignedBytes` が `/ByteRange` の 2 つの範囲を 1 つの配列に複製し、
 * ハッシュと pkijs の `SignedData.verify({ data })` に渡していた。署名の対象はファイルの
 * ほぼ全体なので、ファイル全体（`readFile`）とその複製の 2 つを同時に持っていた。
 *
 * ここでは範囲を 65,536 バイト以下の塊で読み口から読み、読んだ順にハッシュへ渡す。
 * 塊は持たない。ハッシュは `node:crypto` の `createHash` で、`update` を塊ごとに呼ぶ。
 */

import { createHash } from 'node:crypto';
import { type ByteInput, isByteSource } from 'normativepdf';
import { NODE_HASH_NAMES } from '../constants.js';
import { PdfVerifyError } from '../utils/error-handler.js';

/** 1 回に読む長さの上限（バイト）。 */
export const SIGNED_CHUNK_SIZE = 65_536;

/** 署名の対象。`chunks()` を呼ぶたびに先頭から読み直す。 */
export interface SignedContent {
  /** 対象の長さ（バイト）。 */
  readonly length: number;
  /** 対象を先頭から、65,536 バイト以下の塊で返す。 */
  chunks(): Iterable<Uint8Array>;
}

/**
 * `/ByteRange` が指す 2 つの範囲を、複製せずに塊で読む対象にする。
 * 範囲の検査と文は 0.40.0 の `extractSignedBytes` と同じ（`INVALID_BYTE_RANGE`）。
 */
export function signedContentOf(input: ByteInput, byteRange: readonly number[]): SignedContent {
  if (byteRange.length !== 4) {
    throw new PdfVerifyError(
      `Invalid ByteRange: expected 4 numbers, got ${byteRange.length}`,
      'INVALID_BYTE_RANGE',
    );
  }
  const [o1, l1, o2, l2] = byteRange as [number, number, number, number];
  const size = input.length;
  if (o1 < 0 || l1 < 0 || o2 < 0 || l2 < 0 || o1 + l1 > size || o2 + l2 > size) {
    throw new PdfVerifyError(
      `ByteRange out of bounds for file of ${size} bytes`,
      'INVALID_BYTE_RANGE',
    );
  }
  const ranges: ReadonlyArray<readonly [number, number]> = [
    [o1, o1 + l1],
    [o2, o2 + l2],
  ];
  return {
    length: l1 + l2,
    *chunks() {
      for (const [start, end] of ranges) {
        for (let at = start; at < end; at += SIGNED_CHUNK_SIZE) {
          const to = Math.min(end, at + SIGNED_CHUNK_SIZE);
          yield isByteSource(input) ? input.read(at, to) : input.subarray(at, to);
        }
      }
    },
  };
}

/** メモリーにある小さなバイト列（署名の値・TSTInfo など）を対象にする。 */
export function contentOfBytes(bytes: Uint8Array): SignedContent {
  return signedContentOf(bytes, [0, bytes.length, bytes.length, 0]);
}

/** `NODE_HASH_NAMES` の名前で、塊ごとにハッシュを取る。 */
export function digestContent(hashName: string, content: SignedContent): Uint8Array {
  const nodeName = NODE_HASH_NAMES[hashName];
  if (!nodeName) throw new Error(`Unsupported digest algorithm: ${hashName}`);
  return feed(createHash(nodeName), content).digest();
}

/** 対象を塊ごとに `update` へ渡す（`createHash`・`createVerify` の両方に使う）。 */
export function feed<T extends { update(data: Uint8Array): unknown }>(
  target: T,
  content: SignedContent,
): T {
  for (const chunk of content.chunks()) target.update(chunk);
  return target;
}
