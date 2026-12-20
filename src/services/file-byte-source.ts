/**
 * ファイルを範囲ごとに読む読み口（SPEC-VERIFY-VERIFY-SIGNATURES-005・COMMON-ERRORS-007）。
 *
 * normativepdf と @normativepdf/recover は、ファイル全体の `Uint8Array` の代わりに読み口
 * （`ByteSource`: `length`・同期の `read(start, end)`・`blockSize`）を受け取り、壊れていない
 * 文書では、ヘッダー・ファイルの末尾・相互参照節・求めたオブジェクトの範囲だけを読む
 * （ISO 32000-2 R-7.5.5-1）。どちらも読んだ塊を保存しないので、保存はここで持つ
 * （最近の 64 個 = 4 MiB。pdf-reader-mcp の同名のファイルと同じ）。
 *
 * 読み取りは同期（`fs.readSync`）。normativepdf のオブジェクトの解析が同期だから。
 *
 * 🔴 読んでいる途中でファイルが書き換わったら、`FILE_CHANGED` で止める。開いたときの
 *    大きさと更新時刻を記録し、保存していない塊を読む前に `fstat` で比べる。前半と後半が
 *    別のファイルから読まれた結果で判定しないため。recover は読みの例外を受け止めて
 *    回復を試みることがあるので、最初の失敗を `failure` に残し、呼び出し側が
 *    {@link FileByteSource.assertUnchanged} で改めて投げる。
 *
 * 🔴 `wholeReadLimit` を渡すと、それより長い範囲を 1 度に求められたときに `FILE_TOO_LARGE`
 *    で止める（SPEC-VERIFY-VERIFY-SIGNATURES-008）。壊れていない文書の経路は塊ごとにしか
 *    読まないので、ここに来るのは相互参照表を組み直す経路（recover の `wholeOf`、
 *    ISO 32000-2 Annex C）か `parsed.bytes` の参照で、ファイル全体を読む直前である。
 *    recover が例外を受け止めることがあるので、`FILE_CHANGED` と同じく `failure` に残す。
 *
 * ツールの 1 回の呼び出しの中でだけ開いておく。閉じるのは呼び出し側（`close`）。
 */

import { fstatSync, readSync } from 'node:fs';
import { type FileHandle, open } from 'node:fs/promises';
import type { ByteSource } from 'normativepdf';
import { checkFileSize, fileChangedError, PdfVerifyError } from '../utils/error-handler.js';
import { currentLargeFileScope } from './large-file.js';

/** 1 つの塊の大きさ（バイト）。 */
export const FILE_BLOCK_SIZE = 64 * 1024;
/** 保存しておく塊の数（64 KiB × 64 = 4 MiB）。 */
export const CACHED_BLOCKS = 64;

export class FileByteSource implements ByteSource {
  readonly blockSize = FILE_BLOCK_SIZE;
  /** 塊の番号 → 中身。Map の並び順を「最近使った順」に使う。 */
  readonly #blocks = new Map<number, Uint8Array>();
  #closed = false;
  /** 最初に見つけた書き換え。以後の読みはすべてこれを投げる。 */
  failure: PdfVerifyError | null = null;
  /** ファイルから読んだ塊の数・バイト数と、1 回に読んだ最大の長さ（測定用）。 */
  readonly reading = { blocks: 0, bytes: 0, largestRead: 0 };

  constructor(
    private readonly handle: FileHandle,
    readonly length: number,
    private readonly mtimeMs: number,
    private readonly path: string,
    private readonly wholeReadLimit?: number,
    /** 作った呼び出しの入れ物（`allowLargeFile` の承諾を見るため。SPEC-VERIFY-COMMON-ERRORS-008） */
    private readonly scope = currentLargeFileScope(),
  ) {}

  read(start: number, end: number): Uint8Array {
    if (this.failure) throw this.failure;
    const s = Math.max(0, Math.min(start, this.length));
    const e = Math.max(s, Math.min(end, this.length));
    if (e === s) return new Uint8Array(0);
    if (this.wholeReadLimit !== undefined && e - s > this.wholeReadLimit) {
      // 全体を読む直前（相互参照表の組み直し・parsed.bytes）。allowLargeFile: true なら天井まで通す
      try {
        checkFileSize(this.length, this.scope);
      } catch (error) {
        this.failure = error instanceof PdfVerifyError ? error : null;
        throw error;
      }
    }
    const size = this.blockSize;
    const first = Math.floor(s / size);
    const last = Math.floor((e - 1) / size);
    if (first === last) {
      return this.#block(first).subarray(s - first * size, e - first * size);
    }
    const out = new Uint8Array(e - s);
    for (let i = first; i <= last; i += 1) {
      const block = this.#block(i);
      const from = Math.max(s, i * size);
      const to = Math.min(e, (i + 1) * size);
      out.set(block.subarray(from - i * size, to - i * size), from - s);
    }
    return out;
  }

  /** 読んでいる途中で書き換わっていたら（または上限を超える読みを断っていたら）、その例外を投げる。 */
  assertUnchanged(): void {
    if (this.failure) throw this.failure;
  }

  #block(index: number): Uint8Array {
    const hit = this.#blocks.get(index);
    if (hit) {
      // 最近使った塊を後ろへ
      this.#blocks.delete(index);
      this.#blocks.set(index, hit);
      return hit;
    }
    if (this.#closed) throw new Error(`The file "${this.path}" was read after it was closed.`);
    const stats = fstatSync(this.handle.fd);
    const changed = describeChange(this.length, this.mtimeMs, stats.size, stats.mtimeMs);
    if (changed) this.#fail(changed);

    const start = index * this.blockSize;
    const want = Math.min(this.blockSize, this.length - start);
    const block = new Uint8Array(want);
    let got = 0;
    while (got < want) {
      const n = readSync(this.handle.fd, block, got, want - got, start + got);
      if (n === 0) break;
      got += n;
    }
    if (got < want) this.#fail(`asked for ${want} bytes at offset ${start}, got ${got}`);
    this.reading.blocks += 1;
    this.reading.bytes += got;
    this.reading.largestRead = Math.max(this.reading.largestRead, want);
    this.#blocks.set(index, block);
    if (this.#blocks.size > CACHED_BLOCKS) {
      const oldest = this.#blocks.keys().next().value;
      if (oldest !== undefined) this.#blocks.delete(oldest);
    }
    return block;
  }

  #fail(cause: string): never {
    this.failure = fileChangedError(this.path, cause);
    throw this.failure;
  }

  /** ファイルを閉じる。何度呼んでもよい。 */
  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    this.#blocks.clear();
    await this.handle.close().catch(() => undefined);
  }
}

/** 開いたときと今の大きさ・更新時刻を比べ、違えば何が変わったかを返す。 */
export function describeChange(
  size: number,
  mtimeMs: number,
  nowSize: number,
  nowMtimeMs: number,
): string | null {
  if (nowSize !== size) return `size changed from ${size} to ${nowSize} bytes`;
  if (nowMtimeMs !== mtimeMs) {
    return `modification time changed from ${new Date(mtimeMs).toISOString()} to ${new Date(nowMtimeMs).toISOString()}`;
  }
  return null;
}

/**
 * ファイルを開いて読み口を返す。閉じるのは呼び出し側。
 * `wholeReadLimit` は {@link FileByteSource} の注記を参照。
 */
export async function openFileByteSource(
  filePath: string,
  options: { wholeReadLimit?: number } = {},
): Promise<FileByteSource> {
  const handle = await open(filePath, 'r');
  try {
    const stats = await handle.stat();
    return new FileByteSource(handle, stats.size, stats.mtimeMs, filePath, options.wholeReadLimit);
  } catch (error) {
    await handle.close().catch(() => undefined);
    throw error;
  }
}
