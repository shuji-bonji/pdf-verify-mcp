/**
 * 暗号化文書で読めなかったことを応答に書く（pdf-verify-mcp#41・#43）。
 *
 * #41: PDF/A の ENCRYPTED_PDF は、鍵を導けた場合と導けなかった場合を code で区別できず、
 *      hint が勧める engine: "native" の結果が「部分集合」で「暗号化だけで必ず false」になる
 *      ことを書いていなかった。説明文は PDF/A も自動で復号するように読めた。
 * #43: 鍵を導けない文書の evaluate_policy は、facts.hasDss を false、facts.padesLevels を []、
 *      facts.content を件数 0（objectsRead: 0）で返していた。
 *
 * 検体は qpdf で作る（qpdf が無ければ飛ばす。CI は入れている）。veraPDF が「見つかる」状態は
 * PDF_VERIFY_VERAPDF に何も判定しないダミーを置いて作る。ツールは McpServer に登録した実物を
 * InMemoryTransport 越しに呼ぶ。
 */
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { VERAPDF_ENV } from '../../src/constants.js';
import { buildServer } from '../../src/server.js';
import { resetVeraPdfCache } from '../../src/services/verapdf.js';
import { createSignedPdf, createTestIdentity } from '../helpers/signed-pdf.js';

function qpdfAvailable(): boolean {
  try {
    execFileSync('qpdf', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}
const describeQpdf = qpdfAvailable() ? describe : describe.skip;

interface Body {
  [key: string]: unknown;
}

let client: Client;
let dir: string;
const files = { locked: '', perm: '' };
let fakeVeraPdf: string;
const savedEnv = process.env[VERAPDF_ENV];

async function call(tool: string, args: Record<string, unknown>) {
  const res = (await client.callTool({ name: tool, arguments: args })) as {
    isError?: boolean;
    content: { type: string; text: string }[];
  };
  const text = res.content[0].text;
  let body: Body = {};
  try {
    body = JSON.parse(text) as Body;
  } catch {
    // markdown
  }
  return { isError: res.isError === true, text, body };
}

beforeAll(async () => {
  const server = buildServer();
  client = new Client({ name: 'encrypted-unread-test', version: '0.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  dir = mkdtempSync(join(tmpdir(), 'pdf-verify-unread-'));
  fakeVeraPdf = join(dir, 'verapdf');
  writeFileSync(fakeVeraPdf, '#!/bin/sh\nexit 3\n');
  chmodSync(fakeVeraPdf, 0o755);
  if (!qpdfAvailable()) return;
  await writeFile(join(dir, 'signed.pdf'), await createSignedPdf(await createTestIdentity()));
  const run = (args: string[]) => execFileSync('qpdf', args, { cwd: dir });
  run(['--encrypt', 'secret', 'owner', '256', '--', 'signed.pdf', 'locked.pdf']);
  run(['--encrypt', '', 'owner', '256', '--', 'signed.pdf', 'perm.pdf']);
  files.locked = join(dir, 'locked.pdf');
  files.perm = join(dir, 'perm.pdf');
});

afterEach(() => {
  if (savedEnv === undefined) delete process.env[VERAPDF_ENV];
  else process.env[VERAPDF_ENV] = savedEnv;
  resetVeraPdfCache();
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describeQpdf('PDF/A の ENCRYPTED_PDF は鍵を導けたかを書く（#41）', () => {
  it('SPEC-VERIFY-VALIDATE-CONFORMANCE-018 鍵を導けた文書を veraPDF の場面で判定すると keyDerived: true', async () => {
    process.env[VERAPDF_ENV] = fakeVeraPdf;
    resetVeraPdfCache();
    const { isError, body } = await call('validate_conformance', {
      filePath: files.perm,
      flavour: 'pdfa-2b',
      engine: 'auto',
    });
    expect(isError).toBe(true);
    expect(body.code).toBe('ENCRYPTED_PDF');
    expect(body.detail).toMatchObject({ keyDerived: true });
    expect(body.hint).toMatch(/no-encryption/);
    expect(body.hint).toMatch(/subset/);
    expect(body.hint).toMatch(/compliant/);
  });

  it('SPEC-VERIFY-VALIDATE-CONFORMANCE-018 鍵を導けない文書は keyDerived: false', async () => {
    const { isError, body } = await call('validate_conformance', {
      filePath: files.locked,
      flavour: 'pdfa-2b',
      engine: 'native',
    });
    expect(isError).toBe(true);
    expect(body.code).toBe('ENCRYPTED_PDF');
    expect(body.detail).toMatchObject({ keyDerived: false });
  });

  it('SPEC-VERIFY-VALIDATE-CONFORMANCE-018 native で判定すると no-encryption の違反で compliant: false（hint のとおり）', async () => {
    const { isError, body } = await call('validate_conformance', {
      filePath: files.perm,
      flavour: 'pdfa-2b',
      engine: 'native',
      responseFormat: 'json',
    });
    expect(isError).toBe(false);
    expect(body.compliant).toBe(false);
    expect((body.violations as { ruleId: string }[]).map((v) => v.ruleId)).toContain(
      'no-encryption',
    );
  });
});

describe('validate_conformance の説明文は暗号化文書の扱いを flavour ごとに書く（#41）', () => {
  it('SPEC-VERIFY-VALIDATE-CONFORMANCE-018 PDF/A を自動で復号して判定するとは書かない', async () => {
    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === 'validate_conformance');
    const description = tool?.description ?? '';
    const password = JSON.stringify(tool?.inputSchema?.properties?.password ?? {});
    for (const text of [description, password]) {
      expect(text).not.toMatch(
        /permission-encrypted PDFs \(empty user password\) are decrypted automatically/,
      );
    }
    expect(description).toMatch(/- PDF\/UA: [^\n]*decrypted/);
    expect(description).toMatch(/- PDF\/A: [^\n]*never judged as received/);
  });
});

describeQpdf('鍵を導けない文書の evaluate_policy は読めなかった項目を null にする（#43）', () => {
  it('SPEC-VERIFY-EVALUATE-POLICY-003 facts.hasDss と facts.padesLevels は null', async () => {
    const { isError, body } = await call('evaluate_policy', {
      filePath: files.locked,
      profile: 'general',
      responseFormat: 'json',
    });
    expect(isError).toBe(false);
    const facts = body.facts as Body;
    expect(facts.hasDss).toBeNull();
    expect(facts.padesLevels).toBeNull();
  });

  it('SPEC-VERIFY-EVALUATE-POLICY-003 password を渡せば値で返す', async () => {
    const { body } = await call('evaluate_policy', {
      filePath: files.locked,
      profile: 'general',
      password: 'secret',
      responseFormat: 'json',
    });
    const facts = body.facts as Body;
    expect(typeof facts.hasDss).toBe('boolean');
    expect(Array.isArray(facts.padesLevels)).toBe(true);
  });

  it('SPEC-VERIFY-EVALUATE-POLICY-004 facts.content は null で、advisories に not counted', async () => {
    const { body } = await call('evaluate_policy', {
      filePath: files.locked,
      profile: 'general',
      responseFormat: 'json',
    });
    expect((body.facts as Body).content).toBeNull();
    expect((body.advisories as string[]).join(' ')).toMatch(/not counted/);
  });

  it('SPEC-VERIFY-EVALUATE-POLICY-004 password を渡せば数える', async () => {
    const { body } = await call('evaluate_policy', {
      filePath: files.locked,
      profile: 'general',
      password: 'secret',
      responseFormat: 'json',
    });
    const content = (body.facts as Body).content as Body;
    expect(content).not.toBeNull();
    expect(content.objectsRead as number).toBeGreaterThan(0);
  });

  it('SPEC-VERIFY-EVALUATE-POLICY-003 markdown でも DSS を no と書かない', async () => {
    const { isError, text } = await call('evaluate_policy', {
      filePath: files.locked,
      profile: 'general',
    });
    expect(isError).toBe(false);
    expect(text).not.toMatch(/DSS: no/);
  });
});
