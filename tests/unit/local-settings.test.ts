/**
 * 0.36.0: 場所と信頼に関わる値を、ツールの引数ではなく起動時の設定で決める。
 *
 * - filePath は入力の置き場所と出力先（PDF_INPUT_DIRS・PDF_OUTPUT_DIR / config.json の
 *   inputDirs・outputDir）の中だけ。相対パスはそれらを基準に解決する
 * - trust_anchors・trusted_ocsp_responders は引数から外し、環境変数と設定ファイルで渡す
 * - オンラインの失効確認は、公開でないアドレスに接続しない（例外は privateHosts）
 */
import { once } from 'node:events';
import { realpathSync } from 'node:fs';
import { mkdir, mkdtemp, symlink, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { RevocationMode, RevocationStatus, TrustStatus } from '../../src/constants.js';
import { buildServer } from '../../src/server.js';
import { isPublicAddress } from '../../src/services/destination-check.js';
import { locationsStartupNote } from '../../src/services/locations.js';
import { parsePdfBytes } from '../../src/services/pdf-parser.js';
import { fetchRevocationData, setResolverForTesting } from '../../src/services/revocation-fetch.js';
import { verifySignatures } from '../../src/services/verification-service.js';
import {
  certificateToPem,
  createCrl,
  createIdentity,
  createSignedPdf,
  type TestIdentity,
} from '../helpers/signed-pdf.js';

const saved = { ...process.env };
afterEach(() => {
  for (const k of [
    'PDF_INPUT_DIRS',
    'PDF_OUTPUT_DIR',
    'PDF_AGENT_STACK_CONFIG',
    'PDF_VERIFY_TRUST_ANCHORS',
    'PDF_VERIFY_TRUSTED_OCSP_RESPONDERS',
    'PDF_VERIFY_PRIVATE_HOSTS',
    'PDF_VERIFY_MAX_REVOCATION_BYTES',
  ]) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  setResolverForTesting();
});

async function connect(): Promise<Client> {
  const server = buildServer();
  const client = new Client({ name: 'local-settings-test', version: '0.0.0' });
  const [c, s] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(s), client.connect(c)]);
  return client;
}

async function callJson(client: Client, name: string, args: Record<string, unknown>) {
  const res = await client.callTool({ name, arguments: { responseFormat: 'json', ...args } });
  const text = (res.content as Array<{ text: string }>)[0]?.text ?? '';
  return { isError: res.isError === true, text, body: JSON.parse(text) };
}

let ca: TestIdentity;
let leaf: TestIdentity;
let root: string;
let inside: string;
let outside: string;
let pdfInside: string;
let pdfOutside: string;
let caPem: string;

beforeAll(async () => {
  ca = await createIdentity({ commonName: 'ls CA', isCa: true });
  leaf = await createIdentity({ commonName: 'ls leaf', issuer: ca });
  root = await mkdtemp(join(tmpdir(), 'pdf-verify-ls-'));
  inside = join(root, 'work');
  outside = join(root, 'work-other');
  await mkdir(inside);
  await mkdir(outside);
  const pdf = await createSignedPdf(leaf, { cms: { certificates: [ca] } });
  pdfInside = join(inside, 'signed.pdf');
  pdfOutside = join(outside, 'signed.pdf');
  await writeFile(pdfInside, pdf);
  await writeFile(pdfOutside, pdf);
  caPem = join(root, 'ca.pem');
  await writeFile(caPem, certificateToPem(ca));
});

describe('filePath は読んでよい場所（入力の置き場所と出力先）の中だけ読む', () => {
  it('SPEC-VERIFY-LOCATIONS-001 外のファイルを読まずに断る', async () => {
    process.env.PDF_INPUT_DIRS = inside;
    const client = await connect();
    const { isError, body } = await callJson(client, 'verify_integrity', { filePath: pdfOutside });
    expect(isError).toBe(true);
    expect(body.code).toBe('INVALID_ARGUMENT');
    expect(body.detail).toMatchObject({ reason: 'OUTSIDE_LOCATIONS', argument: 'filePath' });
  });

  it('SPEC-VERIFY-LOCATIONS-001 外の存在しないパスも有無を明かさない', async () => {
    process.env.PDF_INPUT_DIRS = inside;
    const client = await connect();
    const { body } = await callJson(client, 'verify_signatures', {
      filePath: join(outside, 'no-such.pdf'),
    });
    expect(body.detail?.reason).toBe('OUTSIDE_LOCATIONS');
  });

  it('SPEC-VERIFY-LOCATIONS-001 中のシンボリックリンクが外を指していれば断る', async () => {
    process.env.PDF_INPUT_DIRS = inside;
    const link = join(inside, 'link.pdf');
    await symlink(pdfOutside, link).catch(() => {});
    const client = await connect();
    const { body, text } = await callJson(client, 'detect_pades_level', { filePath: link });
    expect(body.detail?.reason).toBe('OUTSIDE_LOCATIONS');
    expect(text).not.toContain('work-other');
  });

  it('SPEC-VERIFY-LOCATIONS-001 中のファイルは今までどおり読む', async () => {
    process.env.PDF_INPUT_DIRS = inside;
    const client = await connect();
    const { isError } = await callJson(client, 'verify_integrity', { filePath: pdfInside });
    expect(isError).toBe(false);
  });

  it('SPEC-VERIFY-LOCATIONS-001 出力先の中のファイルも読む', async () => {
    delete process.env.PDF_INPUT_DIRS;
    process.env.PDF_OUTPUT_DIR = outside;
    const client = await connect();
    const { isError } = await callJson(client, 'verify_integrity', { filePath: pdfOutside });
    expect(isError).toBe(false);
  });

  it('SPEC-VERIFY-LOCATIONS-002 相対パスは入力の置き場所と出力先を基準に解決する', async () => {
    process.env.PDF_INPUT_DIRS = inside;
    const client = await connect();
    const { isError, body } = await callJson(client, 'verify_integrity', {
      filePath: 'signed.pdf',
    });
    expect(isError).toBe(false);
    // 解決した絶対パスは、置き場所の実際のパス（シンボリックリンクを解いたもの）+ 名前。
    // macOS の一時ディレクトリは /var → /private/var のリンクの下にあるので、pdfInside とは文字列が違う
    expect(body.file_path).toBe(join(realpathSync(inside), 'signed.pdf'));
  });

  it('SPEC-VERIFY-LOCATIONS-002 2 か所で見つかる相対パスは候補を示して断る', async () => {
    process.env.PDF_INPUT_DIRS = [inside, outside].join(delimiter);
    const client = await connect();
    const { body } = await callJson(client, 'verify_integrity', { filePath: 'signed.pdf' });
    expect(body.code).toBe('INVALID_ARGUMENT');
    expect(body.detail?.reason).toBe('AMBIGUOUS_PATH');
    expect(body.detail?.candidates).toHaveLength(2);
  });

  it('SPEC-VERIFY-LOCATIONS-002 見つからない相対パスは DOC_NOT_FOUND', async () => {
    process.env.PDF_INPUT_DIRS = inside;
    const client = await connect();
    const { body } = await callJson(client, 'verify_integrity', { filePath: 'none.pdf' });
    expect(body.code).toBe('DOC_NOT_FOUND');
    expect(body.detail?.reason).toBe('NOT_FOUND_IN_LOCATIONS');
  });

  it('SPEC-VERIFY-LOCATIONS-002 .. を含む相対パスは断る', async () => {
    process.env.PDF_INPUT_DIRS = inside;
    const client = await connect();
    const { body } = await callJson(client, 'verify_integrity', {
      filePath: '../work-other/signed.pdf',
    });
    expect(body.detail?.reason).toBe('OUTSIDE_LOCATIONS');
  });

  it('SPEC-VERIFY-LOCATIONS-002 外を指すシンボリックリンクの相対パスは OUTSIDE_LOCATIONS で断る', async () => {
    process.env.PDF_INPUT_DIRS = inside;
    try {
      await symlink(pdfOutside, join(inside, 'innocent-link.pdf'));
    } catch {
      return; // シンボリックリンクを作れない環境では飛ばす
    }
    const client = await connect();
    const { body } = await callJson(client, 'verify_integrity', { filePath: 'innocent-link.pdf' });
    expect(body.code).toBe('INVALID_ARGUMENT');
    expect(body.detail?.reason).toBe('OUTSIDE_LOCATIONS');
    expect(body.detail?.argument).toBe('filePath');
    expect(JSON.stringify(body)).not.toContain('work-other');
  });

  it('SPEC-VERIFY-LOCATIONS-002 外を指すフォルダーのリンクの下は、ファイルが無くても OUTSIDE_LOCATIONS で断る', async () => {
    process.env.PDF_INPUT_DIRS = inside;
    try {
      await symlink(outside, join(inside, 'linked-folder'));
    } catch {
      return;
    }
    const client = await connect();
    const { body } = await callJson(client, 'verify_integrity', {
      filePath: 'linked-folder/no-such.pdf',
    });
    expect(body.detail?.reason).toBe('OUTSIDE_LOCATIONS');
    expect(JSON.stringify(body)).not.toContain('work-other');
  });

  it('SPEC-VERIFY-LOCATIONS-003 断った本文に引数・パス・場所と環境変数の名前がある', async () => {
    process.env.PDF_INPUT_DIRS = inside;
    const client = await connect();
    const { body } = await callJson(client, 'verify_integrity', { filePath: pdfOutside });
    expect(body.hint).toContain('PDF_INPUT_DIRS');
    expect(body.detail).toMatchObject({ path: pdfOutside, inputDirs: [expect.any(String)] });
  });

  it('SPEC-VERIFY-LOCATIONS-004 設定が無いとき instructions の先頭で知らせる', async () => {
    delete process.env.PDF_INPUT_DIRS;
    process.env.PDF_AGENT_STACK_CONFIG = join(root, 'no-config.json');
    const client = await connect();
    expect(client.getInstructions()).toMatch(/^IMPORTANT — NOT CONFIGURED/);
  });

  it('SPEC-VERIFY-LOCATIONS-004 設定が無ければ断る', async () => {
    delete process.env.PDF_INPUT_DIRS;
    process.env.PDF_AGENT_STACK_CONFIG = join(root, 'no-config.json');
    const client = await connect();
    const { body } = await callJson(client, 'validate_clauses', { filePath: pdfInside });
    expect(body.code).toBe('INVALID_ARGUMENT');
    expect(body.detail).toMatchObject({ reason: 'LOCATIONS_NOT_SET', inputDirs: [] });
  });

  it('SPEC-VERIFY-LOCATIONS-004 設定ファイルの inputDirs を読み、知らせる文は無い', async () => {
    delete process.env.PDF_INPUT_DIRS;
    const config = join(root, 'config-inputs.json');
    await writeFile(config, JSON.stringify({ inputDirs: [inside] }));
    process.env.PDF_AGENT_STACK_CONFIG = config;
    const client = await connect();
    expect(client.getInstructions()).not.toContain('NOT CONFIGURED');
    const { isError } = await callJson(client, 'verify_integrity', { filePath: pdfInside });
    expect(isError).toBe(false);
  });

  it('SPEC-VERIFY-LOCATIONS-005 0.34.0 の allowedDirs は読み替えない', async () => {
    delete process.env.PDF_INPUT_DIRS;
    const config = join(root, 'config-legacy.json');
    await writeFile(config, JSON.stringify({ allowedDirs: [inside] }));
    process.env.PDF_AGENT_STACK_CONFIG = config;
    const client = await connect();
    const { body } = await callJson(client, 'verify_integrity', { filePath: pdfInside });
    expect(body.detail?.reason).toBe('LOCATIONS_NOT_SET');
    expect(locationsStartupNote()).toContain('no longer read');
  });
});

describe('信頼の根拠は引数で渡せない', () => {
  it('SPEC-VERIFY-VERIFY-SIGNATURES-002 引数で渡すと断る', async () => {
    const client = await connect();
    for (const tool of ['verify_signatures', 'evaluate_policy']) {
      for (const key of ['trust_anchors', 'trusted_ocsp_responders']) {
        const res = await client.callTool({
          name: tool,
          arguments: { filePath: pdfInside, [key]: [caPem] },
        });
        expect(res.isError, `${tool} ${key}`).toBe(true);
      }
    }
  });

  it('SPEC-VERIFY-VERIFY-SIGNATURES-002 設定ファイルの trustAnchors を読む', async () => {
    const config = join(root, 'config-anchors.json');
    await writeFile(config, JSON.stringify({ inputDirs: [inside], trustAnchors: [caPem] }));
    delete process.env.PDF_INPUT_DIRS;
    delete process.env.PDF_VERIFY_TRUST_ANCHORS;
    process.env.PDF_AGENT_STACK_CONFIG = config;
    const client = await connect();
    const { body } = await callJson(client, 'verify_signatures', { filePath: pdfInside });
    expect(body.signatures[0].trust.status).toBe(TrustStatus.TRUSTED);
  });

  it('SPEC-VERIFY-VERIFY-SIGNATURES-002 環境変数は区切り文字で並べられ、設定ファイルより優先する', async () => {
    const config = join(root, 'config-anchors-2.json');
    await writeFile(config, JSON.stringify({ trustAnchors: [join(root, 'nothing.pem')] }));
    process.env.PDF_AGENT_STACK_CONFIG = config;
    process.env.PDF_VERIFY_TRUST_ANCHORS = [join(root, 'empty-dir-none'), caPem].join(delimiter);
    const [report] = await verifySignatures(
      await parsePdfBytes(await createSignedPdf(leaf, { cms: { certificates: [ca] } })),
    );
    expect(report?.trust.status).toBe(TrustStatus.TRUSTED);
  });

  it('SPEC-VERIFY-VERIFY-SIGNATURES-002 設定が無ければ not_evaluated', async () => {
    delete process.env.PDF_VERIFY_TRUST_ANCHORS;
    process.env.PDF_AGENT_STACK_CONFIG = join(root, 'no-config.json');
    const [report] = await verifySignatures(
      await parsePdfBytes(await createSignedPdf(leaf, { cms: { certificates: [ca] } })),
    );
    expect(report?.trust.status).toBe(TrustStatus.NOT_EVALUATED);
  });
});

describe('オンラインの失効確認は公開でないアドレスに接続しない', () => {
  let server: Server;
  let port: number;
  let hits = 0;
  let crl: Uint8Array;

  beforeAll(async () => {
    crl = await createCrl(ca, []);
    server = createServer((req, res) => {
      hits++;
      if (req.url === '/big') {
        res.writeHead(200);
        res.end(Buffer.alloc(4096));
      } else if (req.url === '/redirect') {
        res.writeHead(302, { Location: 'http://10.0.0.1/ca.crl' });
        res.end();
      } else {
        res.writeHead(200, { 'Content-Type': 'application/pkix-crl' });
        res.end(Buffer.from(crl));
      }
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (typeof address === 'string' || !address) throw new Error('no server address');
    port = address.port;
  });
  afterAll(() => {
    server?.close();
  });

  it('SPEC-VERIFY-VERIFY-SIGNATURES-003 特別用途のアドレスを公開でないと判定する', () => {
    for (const a of [
      '127.0.0.1',
      '10.1.2.3',
      '169.254.169.254',
      '::1',
      '::ffff:127.0.0.1',
      'fd00::1',
    ]) {
      expect(isPublicAddress(a), a).toBe(false);
    }
    expect(isPublicAddress('8.8.8.8')).toBe(true);
  });

  it('SPEC-VERIFY-VERIFY-SIGNATURES-003 CRL 配布点が 127.0.0.1 なら接続しない', async () => {
    delete process.env.PDF_VERIFY_PRIVATE_HOSTS;
    const before = hits;
    const signer = await createIdentity({
      commonName: 'ls ssrf',
      issuer: ca,
      crlUrl: `http://127.0.0.1:${port}/ca.crl`,
    });
    const [report] = await verifySignatures(
      await parsePdfBytes(await createSignedPdf(signer, { cms: { certificates: [ca] } })),
      { revocationMode: RevocationMode.ONLINE },
    );
    expect(hits).toBe(before);
    expect(report?.revocation?.status).toBe(RevocationStatus.UNKNOWN);
    expect(report?.revocation?.detail).toContain('not a public address');
  });

  it('SPEC-VERIFY-VERIFY-SIGNATURES-003 名前解決の結果が公開でなければ接続しない', async () => {
    setResolverForTesting((_h, cb) => cb(null, [{ address: '127.0.0.1', family: 4 }]));
    await expect(
      fetchRevocationData(`http://crl.example.test:${port}/ca.crl`, { method: 'GET' }),
    ).rejects.toThrow('not a public address');
  });

  it('SPEC-VERIFY-VERIFY-SIGNATURES-003 privateHosts のホストには接続し、転送先は改めて検査する', async () => {
    process.env.PDF_VERIFY_PRIVATE_HOSTS = '127.0.0.1';
    const ok = await fetchRevocationData(`http://127.0.0.1:${port}/ca.crl`, { method: 'GET' });
    expect(ok.ok).toBe(true);
    await expect(
      fetchRevocationData(`http://127.0.0.1:${port}/redirect`, { method: 'GET' }),
    ).rejects.toThrow('10.0.0.1');
  });

  it('SPEC-VERIFY-VERIFY-SIGNATURES-004 上限を超える応答を読まない', async () => {
    process.env.PDF_VERIFY_PRIVATE_HOSTS = '127.0.0.1';
    process.env.PDF_VERIFY_MAX_REVOCATION_BYTES = '1024';
    await expect(
      fetchRevocationData(`http://127.0.0.1:${port}/big`, { method: 'GET' }),
    ).rejects.toThrow('larger than 1024');
  });
});
