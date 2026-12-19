/**
 * 引数の名前を camelCase にする（pdf-agent-stack#75）
 *
 * 0.38.0 で新しい名前を公開し、0.38.0・0.39.0 は 0.37.0 までの名前も受け付けていた。
 * 0.40.0 から旧名を断り、新しい名前を案内する（change `reject-legacy-arguments`）。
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
const files = { signed: '' };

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
  await writeFile(files.signed, signed);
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

describe('SPEC-VERIFY-ARGUMENT-NAMES-005 0.37.0 までの名前を渡されたときは、ファイルを開かずに断り、新しい名前を案内する', () => {
  it('SPEC-VERIFY-ARGUMENT-NAMES-005 旧名だけで呼ぶと RENAMED_ARGUMENT で断られる', async () => {
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const r = await call('verify_integrity', {
        file_path: files.signed,
        response_format: 'json',
      });
      expect(r.isError).toBe(true);
      expect(r.body.code).toBe('INVALID_ARGUMENT');
      expect(r.body.retryable).toBe(true);
      expect(r.body.detail?.reason).toBe('RENAMED_ARGUMENT');
      expect(r.body.detail?.argument).toBe('filePath');
      expect(r.body.detail?.legacyArgument).toBe('file_path');
      for (const word of ['file_path', 'filePath', 'response_format', 'responseFormat']) {
        expect(r.body.error).toContain(word);
      }
      const logged = stderr.mock.calls.map((c) => c.join(' ')).join('\n');
      expect(logged).toContain('verify_integrity');
      expect(logged).toContain('file_path');
    } finally {
      stderr.mockRestore();
    }
  });

  it('SPEC-VERIFY-ARGUMENT-NAMES-005 新しい名前と旧名を同じ値で渡しても断られる', async () => {
    const r = await call('verify_integrity', { filePath: files.signed, file_path: files.signed });
    expect(r.isError).toBe(true);
    expect(r.body.code).toBe('INVALID_ARGUMENT');
    expect(r.body.detail?.reason).toBe('RENAMED_ARGUMENT');
    expect(r.body.detail?.legacyArgument).toBe('file_path');
  });

  it('SPEC-VERIFY-ARGUMENT-NAMES-005 next_actions の例は新しい名前でそのまま呼び直せる', async () => {
    const r = await call('verify_integrity', { file_path: files.signed, response_format: 'json' });
    const actions = r.body.next_actions as Array<{ example?: Record<string, unknown> }>;
    const example = actions?.[0]?.example ?? {};
    expect(Object.keys(example).sort()).toEqual(['filePath', 'responseFormat']);
    const again = await call('verify_integrity', example);
    expect(again.isError).toBe(false);
    expect(Object.keys(again.body)[0]).toBe('file_path');
    expect(again.body.file_path).toBe(files.signed);
  });

  it('SPEC-VERIFY-ARGUMENT-NAMES-005 存在しないファイルを旧名で渡しても、ファイルの検査より先に断る', async () => {
    const r = await call('verify_integrity', { file_path: join(tmpdir(), 'no-such-file.pdf') });
    expect(r.isError).toBe(true);
    expect(r.body.detail?.reason).toBe('RENAMED_ARGUMENT');
    expect(r.body.code).not.toBe('FILE_NOT_FOUND');
    expect(r.body.code).not.toBe('DOC_NOT_FOUND');
  });
});

describe('SPEC-VERIFY-ARGUMENT-NAMES-004 エラーと案内の文は、旧名で呼ばれたときも新しい名前を書く', () => {
  it('SPEC-VERIFY-ARGUMENT-NAMES-004 旧名で呼んでも detail.argument は新しい名前', async () => {
    const r = await call('verify_integrity', {
      file_path: '/no-such-place/pdf-verify/x.pdf',
      response_format: 'json',
    });
    expect(r.isError).toBe(true);
    expect(r.body.detail?.reason).toBe('RENAMED_ARGUMENT');
    expect(r.body.detail?.argument).toBe('filePath');
  });
});
