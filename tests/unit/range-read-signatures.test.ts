/**
 * 署名の検証を範囲ごとに読む（change range-read-signatures、pdf-agent-stack#74）。
 * SPEC-VERIFY-VERIFY-SIGNATURES-005・006・007、SPEC-VERIFY-COMMON-ERRORS-007。
 *
 * 006・007 の期待値は、0.40.0（pkijs の SignedData.verify に全体を渡していた版）で
 * 同じ検体を検証して記録した値である（PR に一覧を載せた）。
 */
import { mkdtemp, open, readFile, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildServer } from '../../src/server.js';
import { openFileByteSource } from '../../src/services/file-byte-source.js';
import { parsePdfBytes, parsePdfSource } from '../../src/services/pdf-parser.js';
import { verifySignatures } from '../../src/services/verification-service.js';
import type { SignatureReport } from '../../src/types.js';
import { handleStructuredError, PdfVerifyError } from '../../src/utils/error-handler.js';
import {
  alterSigningTime,
  createSignedPdf,
  identityFor,
  KEY_ALGORITHMS,
  SUB_FILTERS,
  tamperInsideRange,
} from '../helpers/range-read-specimens.js';
import { createTestIdentity } from '../helpers/signed-pdf.js';

const LIMIT = 65_536;
let dir = '';

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'pdf-verify-range-read-'));
});

async function put(name: string, bytes: Uint8Array): Promise<string> {
  const path = join(dir, name);
  await writeFile(path, bytes);
  return path;
}

/** 0.40.0 と比べる値 */
function summary(report: SignatureReport | undefined) {
  return {
    verdict: report?.verdict,
    signatureVerified: report?.cms?.signatureVerified,
    digestMatches: report?.cms?.digestMatches,
    notes: report?.notes,
  };
}

async function verifyBytes(pdf: Uint8Array) {
  const [report] = await verifySignatures(await parsePdfBytes(pdf));
  return report;
}

/** 読み口で開き、`read` に求められた範囲を記録して検証する */
async function verifyFromFile(path: string) {
  const { parsed, source } = await parsePdfSource(path);
  const reads: Array<[number, number]> = [];
  const read = source.read.bind(source);
  source.read = (start: number, end: number) => {
    reads.push([start, end]);
    return read(start, end);
  };
  try {
    const reports = await verifySignatures(parsed);
    return { reports, reads, parsed, source };
  } finally {
    await source.close();
  }
}

describe('SPEC-VERIFY-VERIFY-SIGNATURES-005 verify_signatures はファイル全体を 1 度に読まず、署名の対象を複製しない', () => {
  it('SPEC-VERIFY-VERIFY-SIGNATURES-005 1 度に読む長さは 65,536 バイト以下', async () => {
    const pdf = await createSignedPdf(await identityFor('rsa'), { paddingBytes: 5 * 1024 * 1024 });
    expect(pdf.length).toBeGreaterThan(4 * 1024 * 1024);
    const path = await put('large.pdf', pdf);
    const { reports, reads, source } = await verifyFromFile(path);
    expect(reports[0]?.verdict).toBe('valid');
    expect(reads.length).toBeGreaterThan(0);
    expect(Math.max(...reads.map(([s, e]) => e - s))).toBeLessThanOrEqual(LIMIT);
    expect(source.reading.largestRead).toBeLessThanOrEqual(LIMIT);
  });

  it('SPEC-VERIFY-VERIFY-SIGNATURES-005 署名の対象の範囲を読み、結果は全体を渡したときと同じ', async () => {
    const pdf = await createSignedPdf(await identityFor('rsa'), { paddingBytes: 5 * 1024 * 1024 });
    const path = await put('large-same.pdf', pdf);
    const { reports, reads, parsed } = await verifyFromFile(path);
    const range = parsed.signatures[0]?.byteRange as number[];
    const [o1, l1, o2, l2] = range as [number, number, number, number];
    for (const [start, end] of [
      [o1, o1 + l1],
      [o2, o2 + l2],
    ] as const) {
      // 範囲のすべてのバイトが、どれかの読みに含まれる
      const covering = reads.filter(([s, e]) => s < end && e > start).sort((a, b) => a[0] - b[0]);
      let at = start;
      for (const [s, e] of covering) if (s <= at) at = Math.max(at, e);
      expect(at).toBeGreaterThanOrEqual(end);
    }
    expect(summary(reports[0])).toEqual(summary(await verifyBytes(pdf)));
  });
});

describe('SPEC-VERIFY-VERIFY-SIGNATURES-006 署名の検証は、ハッシュの一致と署名属性に対する署名の両方で決める', () => {
  const valid = ['Signature is cryptographically valid.'];
  for (const algorithm of KEY_ALGORITHMS) {
    for (const subFilter of SUB_FILTERS) {
      it(`SPEC-VERIFY-VERIFY-SIGNATURES-006 改ざんの無い署名は 0.40.0 と同じ（${algorithm}, ${subFilter}）`, async () => {
        const pdf = await createSignedPdf(await identityFor(algorithm), { subFilter });
        expect(summary(await verifyBytes(pdf))).toEqual({
          verdict: 'valid',
          signatureVerified: true,
          digestMatches: true,
          notes: valid,
        });
      });

      it(`SPEC-VERIFY-VERIFY-SIGNATURES-006 署名の対象を書き換えると無効（${algorithm}, ${subFilter}）`, async () => {
        const pdf = await createSignedPdf(await identityFor(algorithm), { subFilter });
        expect(summary(await verifyBytes(tamperInsideRange(pdf)))).toEqual({
          verdict: 'invalid',
          signatureVerified: false,
          digestMatches: false,
          notes: [
            'ByteRange digest does not match the CMS messageDigest — the signed bytes were altered.',
          ],
        });
      });

      it(`SPEC-VERIFY-VERIFY-SIGNATURES-006 署名属性を書き換えると署名の検証が通らない（${algorithm}, ${subFilter}）`, async () => {
        const pdf = await createSignedPdf(await identityFor(algorithm), {
          subFilter,
          mutateCms: alterSigningTime,
        });
        expect(summary(await verifyBytes(pdf))).toEqual({
          verdict: 'invalid',
          signatureVerified: false,
          digestMatches: true,
          notes: ['Cryptographic signature verification failed.'],
        });
      });
    }

    it(`SPEC-VERIFY-VERIFY-SIGNATURES-006 署名属性の無い署名（${algorithm}）`, async () => {
      const pdf = await createSignedPdf(await identityFor(algorithm), {
        subFilter: 'adbe.pkcs7.detached',
        cms: { noSignedAttrs: true },
      });
      expect(summary(await verifyBytes(pdf))).toEqual({
        verdict: 'valid',
        signatureVerified: true,
        digestMatches: null,
        notes: valid,
      });
      expect(summary(await verifyBytes(tamperInsideRange(pdf)))).toEqual({
        verdict: 'invalid',
        signatureVerified: false,
        digestMatches: null,
        notes: ['Cryptographic signature verification failed.'],
      });
    });
  }
});

describe('SPEC-VERIFY-VERIFY-SIGNATURES-007 タイムスタンプは messageImprint と塊ごとのハッシュを比べ、TSA の署名を TSTInfo の上で検証する', () => {
  it('SPEC-VERIFY-VERIFY-SIGNATURES-007 文書タイムスタンプは 0.40.0 と同じ', async () => {
    const pdf = await createSignedPdf(await createTestIdentity('tsa'), {
      subFilter: 'ETSI.RFC3161',
    });
    expect(summary(await verifyBytes(pdf))).toEqual({
      verdict: 'valid',
      signatureVerified: true,
      digestMatches: true,
      notes: ['Document timestamp verified.'],
    });
    const tampered = await verifyBytes(tamperInsideRange(pdf));
    expect(summary(tampered)).toEqual({
      verdict: 'invalid',
      signatureVerified: false,
      digestMatches: false,
      notes: ['Timestamp messageImprint does not match the signed bytes — possible tampering.'],
    });
    expect(tampered?.notes.join(' ')).toContain('messageImprint does not match');
  });

  it('SPEC-VERIFY-VERIFY-SIGNATURES-007 署名タイムスタンプの照合は変わらない', async () => {
    const tsa = await createTestIdentity('tsa');
    const report = await verifyBytes(await createSignedPdf(await identityFor('rsa'), { tsa }));
    expect(report?.verdict).toBe('valid');
    expect(report?.cms?.signatureTimestamp?.imprintMatches).toBe(true);
    expect(report?.cms?.signatureTimestamp?.signatureVerified).toBe(true);
  });
});

describe('SPEC-VERIFY-COMMON-ERRORS-007 読んでいる途中でファイルが書き換わったら FILE_CHANGED で返す', () => {
  async function largeFile(name: string): Promise<string> {
    return put(name, await createSignedPdf(await identityFor('rsa'), { paddingBytes: 512 * 1024 }));
  }

  function caught(f: () => unknown): unknown {
    try {
      f();
    } catch (error) {
      return error;
    }
    return undefined;
  }

  it('SPEC-VERIFY-COMMON-ERRORS-007 開いた後で中身が書き換わったら FILE_CHANGED', async () => {
    const path = await largeFile('changed.pdf');
    const source = await openFileByteSource(path);
    try {
      source.read(0, 16);
      const bytes = await readFile(path);
      bytes[200_000] = bytes[200_000] === 0x20 ? 0x21 : 0x20;
      await writeFile(path, bytes);
      const later = new Date(Date.now() + 5_000);
      await utimes(path, later, later);
      const error = caught(() => source.read(300_000, 300_010));
      expect(error).toBeInstanceOf(PdfVerifyError);
      const body = handleStructuredError(error);
      expect(body.code).toBe('INVALID_ARGUMENT');
      expect(body.retryable).toBe(true);
      expect(body.detail?.reason).toBe('FILE_CHANGED');
      expect(body.detail?.path).toBe(path);
      expect(typeof body.detail?.cause).toBe('string');
      expect(body.error).toContain(path);
    } finally {
      await source.close();
    }
  });

  it('SPEC-VERIFY-COMMON-ERRORS-007 開いた後で短くなったら FILE_CHANGED', async () => {
    const path = await largeFile('shortened.pdf');
    const source = await openFileByteSource(path);
    try {
      source.read(0, 16);
      const handle = await open(path, 'r+');
      await handle.truncate((await stat(path)).size - 100_000);
      await handle.close();
      const body = handleStructuredError(
        caught(() => source.read(source.length - 10, source.length)),
      );
      expect(body.code).toBe('INVALID_ARGUMENT');
      expect(body.detail?.reason).toBe('FILE_CHANGED');
    } finally {
      await source.close();
    }
  });

  it('SPEC-VERIFY-COMMON-ERRORS-007 書き換わらなければ答えは変わらない', async () => {
    const pdf = await createSignedPdf(await identityFor('rsa'), { paddingBytes: 512 * 1024 });
    const path = await put('unchanged.pdf', pdf);
    const server = buildServer();
    const client = new Client({ name: 'range-read-test', version: '0.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    const result = (await client.callTool({
      name: 'verify_signatures',
      arguments: { filePath: path, responseFormat: 'json' },
    })) as { isError?: boolean; content: Array<{ text?: string }> };
    expect(result.isError).not.toBe(true);
    const fromTool = JSON.parse(result.content[0]?.text ?? '{}') as {
      signatures: SignatureReport[];
    };
    const fromBytes = await verifySignatures(await parsePdfBytes(pdf));
    const stable = (reports: SignatureReport[]) =>
      JSON.parse(
        JSON.stringify(reports, (key, value) =>
          key === 'time' || key === 'genTime' || key === 'isExpiredNow' ? undefined : value,
        ),
      );
    expect(stable(fromTool.signatures)).toEqual(stable(fromBytes));
  });
});
