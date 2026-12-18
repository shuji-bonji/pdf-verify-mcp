/**
 * 引数の名前を camelCase にする（pdf-agent-stack#75）
 *
 * 0.38.0 は新しい名前を公開し、0.37.0 までの名前も受け付けて、受け付けたことを応答の
 * `content` の最後の項目と stderr に出す。次の minor で旧名を断る。
 * 応答の項目 `file_path`（SPEC-VERIFY-COMMON-OUTPUT-001）は変えない。
 */
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { buildServer } from '../../src/server.js';
import { createSignedPdf, createTestIdentity } from '../helpers/signed-pdf.js';

let client: Client;
const files = { signed: '', other: '' };

type Content = Array<{ type: string; text?: string }>;

async function call(name: string, args: Record<string, unknown>) {
  const result = (await client.callTool({ name, arguments: args })) as {
    isError?: boolean;
    content: Content;
  };
  const first = result.content[0]?.text ?? '';
  let body: Record<string, unknown> & { detail?: Record<string, unknown> } = {};
  try {
    body = JSON.parse(first);
  } catch {
    // 本文が JSON でないこともある
  }
  return { isError: result.isError === true, content: result.content, first, body };
}

beforeAll(async () => {
  const server = buildServer();
  client = new Client({ name: 'argument-names-test', version: '0.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  const dir = await mkdtemp(join(tmpdir(), 'pdf-verify-argument-names-'));
  const signed = await createSignedPdf(await createTestIdentity());
  files.signed = join(dir, 'signed.pdf');
  files.other = join(dir, 'other.pdf');
  await writeFile(files.signed, signed);
  await writeFile(files.other, signed);
});

describe('SPEC-VERIFY-ARGUMENT-NAMES-001 引数の名前は camelCase で書く', () => {
  it('SPEC-VERIFY-ARGUMENT-NAMES-001 tools/list に snake_case の引数が無い', async () => {
    const { tools } = await client.listTools();
    for (const tool of tools) {
      for (const key of Object.keys(tool.inputSchema.properties ?? {})) {
        expect(key, `${tool.name}.${key}`).not.toContain('_');
      }
    }
    const props = Object.keys(
      tools.find((t) => t.name === 'verify_signatures')?.inputSchema.properties ?? {},
    );
    expect(props).toEqual(
      expect.arrayContaining([
        'filePath',
        'responseFormat',
        'checkRevocation',
        'revocationFreshness',
      ]),
    );
  });

  it('SPEC-VERIFY-ARGUMENT-NAMES-001 新しい名前で呼べる', async () => {
    const r = await call('verify_integrity', { filePath: files.signed, responseFormat: 'json' });
    expect(r.isError).toBe(false);
    expect(Object.keys(r.body)[0]).toBe('file_path');
    expect(r.body.file_path).toBe(files.signed);
  });
});

describe('SPEC-VERIFY-ARGUMENT-NAMES-002 0.37.0 までの名前だけを渡されたときは、新しい名前として受け付けて印を出す', () => {
  it('SPEC-VERIFY-ARGUMENT-NAMES-002 旧名で呼ぶと結果は同じで、最後の項目に新しい名前がある', async () => {
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const fresh = await call('verify_integrity', {
        filePath: files.signed,
        responseFormat: 'json',
      });
      const legacy = await call('verify_integrity', {
        file_path: files.signed,
        response_format: 'json',
      });
      expect(legacy.isError).toBe(false);
      expect(legacy.first).toBe(fresh.first);
      expect(legacy.content.length).toBeGreaterThan(1);
      const note = legacy.content[legacy.content.length - 1]?.text ?? '';
      for (const word of ['file_path', 'filePath', 'response_format', 'responseFormat']) {
        expect(note).toContain(word);
      }
      const logged = stderr.mock.calls.map((c) => c.join(' ')).join('\n');
      expect(logged).toContain('verify_integrity');
      expect(logged).toContain('file_path');
    } finally {
      stderr.mockRestore();
    }
  });

  it('SPEC-VERIFY-ARGUMENT-NAMES-002 新しい名前で呼んだときは項目を足さない', async () => {
    const r = await call('verify_integrity', { filePath: files.signed });
    expect(r.isError).toBe(false);
    expect(r.content).toHaveLength(1);
  });
});

describe('SPEC-VERIFY-ARGUMENT-NAMES-003 新しい名前と旧名を両方渡されたときは、値が同じなら受け付け、違えば断る', () => {
  it('SPEC-VERIFY-ARGUMENT-NAMES-003 値が違えば CONFLICTING_ARGUMENTS で断る', async () => {
    const r = await call('verify_integrity', { filePath: files.signed, file_path: files.other });
    expect(r.isError).toBe(true);
    expect(r.body.code).toBe('INVALID_ARGUMENT');
    expect(r.body.retryable).toBe(true);
    expect(r.body.detail?.reason).toBe('CONFLICTING_ARGUMENTS');
    expect(r.body.detail?.argument).toBe('filePath');
    expect(r.body.detail?.legacyArgument).toBe('file_path');
  });

  it('SPEC-VERIFY-ARGUMENT-NAMES-003 値が同じなら受け付ける', async () => {
    const r = await call('verify_integrity', { filePath: files.signed, file_path: files.signed });
    expect(r.isError).toBe(false);
    expect(r.content.length).toBeGreaterThan(1);
    const note = r.content[r.content.length - 1]?.text ?? '';
    expect(note).toContain('file_path');
    expect(note).toContain('filePath');
  });
});

describe('SPEC-VERIFY-ARGUMENT-NAMES-004 エラーと案内の文は、旧名で呼ばれたときも新しい名前を書く', () => {
  it('SPEC-VERIFY-ARGUMENT-NAMES-004 旧名で呼んでも detail.argument は新しい名前', async () => {
    const r = await call('verify_integrity', {
      file_path: '/no-such-place/pdf-verify/x.pdf',
      response_format: 'json',
    });
    expect(r.isError).toBe(true);
    expect(r.body.detail?.reason).toBe('OUTSIDE_LOCATIONS');
    expect(r.body.detail?.argument).toBe('filePath');
  });
});
