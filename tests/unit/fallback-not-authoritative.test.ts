/**
 * native で判定したのに `authoritativeValidation.performed: true` を返していた（pdf-verify-mcp#40）。
 *
 * PDF/UA の判定は、鍵を導けない暗号化文書と、平文の写しを書き出せなかった文書で
 * veraPDF を使わず native に落ちる。0.38.0 はそのとき、先に作った `performed: true`
 * （veraPDF のパスと版つき）を書き換えずに返していた。
 *
 * veraPDF が「見つかる」状態は、`PDF_VERIFY_VERAPDF` に実行できるダミーを置いて作る。
 * ダミーは何も判定しないので、もし veraPDF に渡してしまえば別の形で落ちる。
 * 暗号化の検体は qpdf で作る（qpdf が無ければ飛ばす。CI は入れている）。
 */
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ValidationEngine, VERAPDF_ENV } from '../../src/constants.js';
import { validateConformance } from '../../src/services/conformance-validation.js';
import { parsePdf, parsePdfBytes } from '../../src/services/pdf-parser.js';
import { resetVeraPdfCache, setWellKnownPathsForTesting } from '../../src/services/verapdf.js';
import { createSignedPdf, createTestIdentity, type TestIdentity } from '../helpers/signed-pdf.js';
import { buildUaPdf } from '../helpers/ua-pdf.js';

// 平文の写しを書き出せない経路は、写しを作る関数が null を返すことで作る。
const copy = vi.hoisted(() => ({ fail: false }));
vi.mock('../../src/services/plaintext-copy.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/services/plaintext-copy.js')>();
  return {
    ...actual,
    decryptedCopy: async (bytes: Uint8Array, password: string) =>
      copy.fail ? null : actual.decryptedCopy(bytes, password),
  };
});

function qpdfAvailable(): boolean {
  try {
    execFileSync('qpdf', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}
const describeQpdf = qpdfAvailable() ? describe : describe.skip;

let dir: string;
let fakeVeraPdf: string;
let savedEnv: string | undefined;
let savedPath: string | undefined;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'pdf-verify-fallback-'));
  fakeVeraPdf = join(dir, 'verapdf');
  writeFileSync(fakeVeraPdf, '#!/bin/sh\nexit 3\n');
  chmodSync(fakeVeraPdf, 0o755);
  if (qpdfAvailable()) {
    await writeFile(join(dir, 'plain.pdf'), await buildUaPdf());
    const run = (args: string[]) => execFileSync('qpdf', args, { cwd: dir });
    run(['--encrypt', 'secret', 'owner', '256', '--', 'plain.pdf', 'pw.pdf']);
    run(['--encrypt', '', 'owner', '256', '--', 'plain.pdf', 'perm.pdf']);
  }
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  savedEnv = process.env[VERAPDF_ENV];
  savedPath = process.env.PATH;
  copy.fail = false;
});

afterEach(() => {
  if (savedEnv === undefined) delete process.env[VERAPDF_ENV];
  else process.env[VERAPDF_ENV] = savedEnv;
  process.env.PATH = savedPath;
  setWellKnownPathsForTesting(null);
  resetVeraPdfCache();
});

function useFakeVeraPdf(): void {
  process.env[VERAPDF_ENV] = fakeVeraPdf;
  resetVeraPdfCache();
}

async function validateFile(file: string) {
  const path = join(dir, file);
  const parsed = await parsePdf(path);
  return validateConformance(parsed, path, { flavour: 'pdfua-1', engine: ValidationEngine.AUTO });
}

describeQpdf('veraPDF が見つかっても native で判定したときは performed: false（#40）', () => {
  it('SPEC-VERIFY-VALIDATE-CONFORMANCE-014 鍵を導けない暗号化文書は encrypted_without_key', async () => {
    useFakeVeraPdf();
    const report = await validateFile('pw.pdf');

    expect(report.engine).toBe('native');
    expect(report.authoritativeValidation).toEqual({
      performed: false,
      validator: 'verapdf',
      reason: 'encrypted_without_key',
      detail: expect.any(String),
    });
    const notes = report.notes.join(' ');
    expect(notes).toMatch(/NOT performed/);
    expect(notes).toMatch(/cannot certify/);
    expect(notes).not.toMatch(/Install veraPDF/);
    expect(notes).not.toMatch(/Validated by veraPDF/);
  });

  it('SPEC-VERIFY-VALIDATE-CONFORMANCE-014 平文の写しを書き出せなければ decrypted_copy_unavailable', async () => {
    useFakeVeraPdf();
    copy.fail = true;
    const report = await validateFile('perm.pdf');

    expect(report.engine).toBe('native');
    expect(report.authoritativeValidation).toEqual({
      performed: false,
      validator: 'verapdf',
      reason: 'decrypted_copy_unavailable',
      detail: expect.any(String),
    });
    const notes = report.notes.join(' ');
    expect(notes).toMatch(/NOT performed/);
    expect(notes).toMatch(/cannot certify/);
    expect(notes).not.toMatch(/Install veraPDF/);
  });

  it('SPEC-VERIFY-VALIDATE-CONFORMANCE-014 veraPDF が無いときの暗号化文書は not_installed のまま', async () => {
    // 見つからないという事実のほうが、利用者が直せる理由として先に来る。
    delete process.env[VERAPDF_ENV];
    process.env.PATH = join(dir, 'none');
    setWellKnownPathsForTesting([]);
    resetVeraPdfCache();
    const report = await validateFile('pw.pdf');

    expect(report.authoritativeValidation).toMatchObject({
      performed: false,
      reason: 'not_installed',
    });
  });
});

describe('veraPDF を入れるよう勧める文は not_installed のときだけ（#40）', () => {
  let identity: TestIdentity;

  beforeAll(async () => {
    identity = await createTestIdentity();
  });

  async function notesFor(flavour: 'pdfa-2b' | 'pdfua-1', engine: ValidationEngine) {
    const pdf =
      flavour === 'pdfua-1'
        ? await buildUaPdf()
        : await createSignedPdf(identity, { xmp: { pdfaPart: '2', pdfaConformance: 'B' } });
    const parsed = await parsePdfBytes(pdf);
    const report = await validateConformance(parsed, '', { flavour, engine });
    return { report, notes: report.notes.join(' ') };
  }

  for (const flavour of ['pdfa-2b', 'pdfua-1'] as const) {
    it(`SPEC-VERIFY-VALIDATE-CONFORMANCE-014 ${flavour}: native_engine_requested では勧めない`, async () => {
      useFakeVeraPdf();
      const { report, notes } = await notesFor(flavour, ValidationEngine.NATIVE);
      expect(report.authoritativeValidation).toMatchObject({ reason: 'native_engine_requested' });
      expect(notes).not.toMatch(/Install veraPDF/);
    });

    it(`SPEC-VERIFY-VALIDATE-CONFORMANCE-014 ${flavour}: configured_path_unusable では勧めない`, async () => {
      process.env[VERAPDF_ENV] = '/nonexistent/verapdf';
      resetVeraPdfCache();
      const { report, notes } = await notesFor(flavour, ValidationEngine.AUTO);
      expect(report.authoritativeValidation).toMatchObject({ reason: 'configured_path_unusable' });
      expect(notes).not.toMatch(/Install veraPDF/);
    });

    it(`SPEC-VERIFY-VALIDATE-CONFORMANCE-014 ${flavour}: not_installed では勧める`, async () => {
      delete process.env[VERAPDF_ENV];
      process.env.PATH = join(dir, 'none');
      setWellKnownPathsForTesting([]);
      resetVeraPdfCache();
      const { report, notes } = await notesFor(flavour, ValidationEngine.AUTO);
      expect(report.authoritativeValidation).toMatchObject({ reason: 'not_installed' });
      expect(notes).toMatch(/Install veraPDF/);
    });
  }
});
