/**
 * #51: ファイルを読んだあと、中身の複製を作らない。
 *
 * `readFile` が返した Buffer の領域を、そのまま解析に渡していることを確かめる。
 * 複製（`new Uint8Array(buffer)`）に戻すと、`parsed.bytes.buffer` が別の領域になって落ちる。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const read = vi.hoisted(() => ({ last: undefined as Buffer | undefined }));

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...actual,
    readFile: vi.fn(async (...args: Parameters<typeof actual.readFile>) => {
      const result = (await actual.readFile(...args)) as Buffer;
      read.last = result;
      return result;
    }),
  };
});

const { asBytes, parsePdf } = await import('../../src/services/pdf-parser.js');
const { createSignedPdf, createTestIdentity } = await import('../helpers/signed-pdf.js');
const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
const { tmpdir } = await import('node:os');
const { join } = await import('node:path');

let dir: string | undefined;
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = undefined;
});

describe('#51 読んだファイルを複製しない', () => {
  it('asBytes は Buffer と同じ領域・同じ範囲を見る', () => {
    // プールから切り出された小さな Buffer（byteOffset が 0 とは限らない）
    const pooled = Buffer.from('%PDF-1.7 small');
    const view = asBytes(pooled);
    expect(view.buffer).toBe(pooled.buffer);
    expect(view.byteOffset).toBe(pooled.byteOffset);
    expect(view.byteLength).toBe(pooled.byteLength);
    expect(Buffer.from(view).toString()).toBe('%PDF-1.7 small');
  });

  it('parsePdf は readFile の Buffer の領域をそのまま使う', async () => {
    const identity = await createTestIdentity();
    const pdf = await createSignedPdf(identity);
    dir = await mkdtemp(join(tmpdir(), 'verify-51-'));
    const path = join(dir, 'signed.pdf');
    await writeFile(path, pdf);
    const parsed = await parsePdf(path);
    expect(read.last).toBeDefined();
    expect(parsed.bytes.buffer).toBe(read.last?.buffer);
    expect(parsed.bytes.byteLength).toBe(pdf.length);
    expect(parsed.signatures.length).toBe(1);
  });
});
