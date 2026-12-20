/**
 * detect_pades_level・identify_conformance を範囲ごとに読む（change range-read-pades-conformance、
 * pdf-agent-stack#74）。SPEC-VERIFY-DETECT-PADES-LEVEL-001・SPEC-VERIFY-IDENTIFY-CONFORMANCE-001。
 *
 * 0.42.0 までは、どちらもファイル全体を読んでから判定していた（300 MiB の署名付きの検体で、
 * 常駐メモリーの最大が 403 MiB・399 MiB）。
 */
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { identifyConformance } from '../../src/services/conformance.js';
import type { ParsedPdf } from '../../src/services/pdf-parser.js';
import { parsePdfBytes, parsePdfSource } from '../../src/services/pdf-parser.js';
import { detectPadesLevels } from '../../src/services/verification-service.js';
import { createSignedPdf, identityFor } from '../helpers/range-read-specimens.js';

const LIMIT = 65_536;
let pdf: Uint8Array;
let path = '';

beforeAll(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pdf-verify-range-read-pades-'));
  pdf = await createSignedPdf(await identityFor('rsa'), {
    paddingBytes: 5 * 1024 * 1024,
    xmp: { pdfaPart: 2, pdfaConformance: 'B', pdfuaPart: 1 },
  });
  path = join(dir, 'large-signed.pdf');
  await writeFile(path, pdf);
});

/** 読み口で開き、`read` に求められた範囲の長さを記録して `run` を呼ぶ */
async function fromFile<T>(run: (parsed: ParsedPdf) => Promise<T> | T) {
  const { parsed, source } = await parsePdfSource(path);
  const lengths: number[] = [];
  const read = source.read.bind(source);
  source.read = (start: number, end: number) => {
    lengths.push(end - start);
    return read(start, end);
  };
  try {
    const result = await run(parsed);
    // 開く間の読みも含めた、読み口の記録
    return { result, lengths, largest: source.reading.largestRead, bytes: source.reading.bytes };
  } finally {
    await source.close();
  }
}

describe('SPEC-VERIFY-DETECT-PADES-LEVEL-001 detect_pades_level はファイル全体を 1 度に読まない', () => {
  it('SPEC-VERIFY-DETECT-PADES-LEVEL-001 大きな署名付きの PDF を塊で読む', async () => {
    expect(pdf.length).toBeGreaterThan(4 * 1024 * 1024);
    const { result, lengths, largest } = await fromFile((parsed) => detectPadesLevels(parsed));
    expect(lengths.length).toBeGreaterThan(0);
    expect(Math.max(...lengths)).toBeLessThanOrEqual(LIMIT);
    expect(largest).toBeLessThanOrEqual(LIMIT);
    expect(result.length).toBe(1);
    expect(result).toEqual(await detectPadesLevels(await parsePdfBytes(pdf)));
  });
});

describe('SPEC-VERIFY-IDENTIFY-CONFORMANCE-001 identify_conformance はファイル全体を 1 度に読まない', () => {
  it('SPEC-VERIFY-IDENTIFY-CONFORMANCE-001 大きな PDF を塊で読む', async () => {
    const { result, lengths, largest } = await fromFile((parsed) => identifyConformance(parsed));
    // 判定の間の読みが無いこともある（開く間に読んだ塊だけで足りる）
    expect(Math.max(0, ...lengths)).toBeLessThanOrEqual(LIMIT);
    expect(largest).toBeLessThanOrEqual(LIMIT);
    expect(result).toEqual(identifyConformance(await parsePdfBytes(pdf)));
  });
});
