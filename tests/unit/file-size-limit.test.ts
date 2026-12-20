/**
 * 大きさの上限（SPEC-VERIFY-COMMON-ERRORS-006・005。pdf-agent-stack#67）。
 *
 * 0.36.x までは上限が 100 MiB の定数で、`FILE_TOO_LARGE` は `error`・`code`・
 * `retryable: false` の 3 項目だった。200 MiB の PDF はリポジトリに入れられないので、
 * 上限を 1 MiB に下げ、ここで組み立てた PDF で確かめる。
 */
import { mkdtemp, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  MAX_FILE_SIZE_CEILING_ENV,
  MAX_FILE_SIZE_ENV,
  maxFileSizeBytes,
  maxFileSizeCeilingBytes,
} from '../../src/constants.js';
import { buildServer } from '../../src/server.js';
import { createSignedPdf, identityFor } from '../helpers/range-read-specimens.js';

const TOOLS = [
  'verify_signatures',
  'verify_integrity',
  'detect_pades_level',
  'identify_conformance',
  'validate_conformance',
  'validate_clauses',
  'evaluate_policy',
] as const;

/** 範囲ごとに読み、相互参照表を組み直すときだけ上限を当てるツール */
const RANGE_READ_TOOLS: readonly string[] = [
  'verify_signatures',
  'detect_pades_level',
  'identify_conformance',
];

const MIB = 1024 * 1024;
const saved = process.env[MAX_FILE_SIZE_ENV];
const savedCeiling = process.env[MAX_FILE_SIZE_CEILING_ENV];

// biome-ignore lint/suspicious/noExplicitAny: エラーの本文を項目ごとに見る
type Body = any;

let client: Client;
const files = { big: '', oneOver: '', exact: '', rebuild: '', signedBig: '' };
let bigSize = 0;

/** 1 ページの PDF に、`padding` バイトの中身を持つストリームを 1 つ足す。 */
function paddedPdf(padding: number): Buffer {
  const parts: Buffer[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (chunk: Buffer | string) => {
    const b = typeof chunk === 'string' ? Buffer.from(chunk, 'latin1') : chunk;
    parts.push(b);
    length += b.length;
  };
  const object = (n: number, body: Buffer | string) => {
    offsets[n] = length;
    push(`${n} 0 obj\n`);
    push(body);
    push('\nendobj\n');
  };
  push('%PDF-1.7\n');
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  object(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>');
  object(
    4,
    Buffer.concat([
      Buffer.from(`<< /Length ${padding} >>\nstream\n`, 'latin1'),
      Buffer.alloc(padding, 0x20),
      Buffer.from('\nendstream', 'latin1'),
    ]),
  );
  const xref = length;
  push('xref\n0 5\n0000000000 65535 f \n');
  for (let n = 1; n <= 4; n++) push(`${String(offsets[n]).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return Buffer.concat(parts);
}

/**
 * `startxref` がファイルの外を指す PDF。相互参照表を組み直さないと読めない
 * （ISO 32000-2 Annex C）。
 */
function rebuildPdf(padding: number): Buffer {
  const text = paddedPdf(padding).toString('latin1');
  return Buffer.from(text.replace(/startxref\n\d+\n/, 'startxref\n999999999\n'), 'latin1');
}

/** ちょうど `target` バイトの PDF（`/Length` の桁数で前後するので、合うまで詰め物を直す）。 */
function pdfOfSize(target: number): Buffer {
  let padding = target - paddedPdf(0).length;
  for (let i = 0; i < 5; i++) {
    const bytes = paddedPdf(padding);
    if (bytes.length === target) return bytes;
    padding -= bytes.length - target;
  }
  throw new Error(`could not build a PDF of exactly ${target} bytes`);
}

function setLimit(value: string | undefined) {
  if (value === undefined) delete process.env[MAX_FILE_SIZE_ENV];
  else process.env[MAX_FILE_SIZE_ENV] = value;
}

async function call(tool: string, args: Record<string, unknown>) {
  const res = (await client.callTool({ name: tool, arguments: args })) as {
    isError?: boolean;
    content: { type: string; text: string }[];
  };
  const text = res.content[0].text;
  let body: Body;
  try {
    body = JSON.parse(text);
  } catch {
    body = undefined;
  }
  return { isError: res.isError === true, text, body };
}

beforeAll(async () => {
  const server = buildServer();
  client = new Client({ name: 'file-size-limit-test', version: '0.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  const dir = await mkdtemp(join(tmpdir(), 'pdf-verify-size-'));
  files.big = join(dir, 'over-one-mib.pdf');
  files.oneOver = join(dir, 'one-byte-over.pdf');
  files.exact = join(dir, 'exactly-one-mib.pdf');
  await writeFile(files.big, paddedPdf(Math.floor(1.2 * MIB)));
  await writeFile(files.oneOver, pdfOfSize(MIB + 1));
  await writeFile(files.exact, pdfOfSize(MIB));
  files.rebuild = join(dir, 'rebuild-over-one-mib.pdf');
  await writeFile(files.rebuild, rebuildPdf(Math.floor(1.2 * MIB)));
  files.signedBig = join(dir, 'signed-over-one-mib.pdf');
  await writeFile(
    files.signedBig,
    await createSignedPdf(await identityFor('rsa'), { paddingBytes: Math.floor(1.2 * MIB) }),
  );
  bigSize = (await stat(files.big)).size;
});

function setCeiling(value: string | undefined) {
  if (value === undefined) delete process.env[MAX_FILE_SIZE_CEILING_ENV];
  else process.env[MAX_FILE_SIZE_CEILING_ENV] = value;
}

afterEach(() => {
  setLimit(saved);
  setCeiling(savedCeiling);
});

describe('SPEC-VERIFY-COMMON-ERRORS-006 大きさの上限は環境変数で変えられ、FILE_TOO_LARGE は大きさと上限と変え方を書く', () => {
  it('対照: 設定が無いとき、1.2 MiB の文書は判定できる', async () => {
    setLimit(undefined);
    const res = await call('verify_signatures', { filePath: files.big, responseFormat: 'json' });
    expect(res.isError, res.text).toBe(false);
  });

  it('SPEC-VERIFY-COMMON-ERRORS-006 上限を超えるファイルは、大きさと上限をバイト数で書く', async () => {
    setLimit('1');
    const res = await call('verify_integrity', { filePath: files.big, responseFormat: 'json' });
    expect(res.isError).toBe(true);
    expect(res.body.code).toBe('FILE_TOO_LARGE');
    expect(res.body.retryable).toBe(true);
    // 0.44.0 から天井（allowLargeFile で処理できる大きさ）も書く（COMMON-ERRORS-008）
    expect(res.body.detail).toEqual({
      sizeBytes: bigSize,
      limitBytes: 1048576,
      envVar: 'PDF_VERIFY_MAX_FILE_SIZE_MB',
      ceilingBytes: 1073741824,
    });
    expect(res.body.error).toContain('1,048,576 bytes (1 MiB)');
    expect(res.body.error).toContain(`${bigSize.toLocaleString('en-US')} bytes`);
    expect(res.body.hint).toContain('PDF_VERIFY_MAX_FILE_SIZE_MB');
    // 0.43.0 から detect_pades_level・identify_conformance も範囲ごとに読む。
    // hint が「verify_signatures 以外は全体を読む」と書いたままだった
    expect(res.body.hint).not.toContain('except verify_signatures');
    for (const tool of ['verify_signatures', 'detect_pades_level', 'identify_conformance']) {
      expect(res.body.hint).toMatch(new RegExp(`${tool}[^.]*read only the ranges`));
    }
  });

  it('SPEC-VERIFY-COMMON-ERRORS-006 上限を 1 バイトだけ超えるファイルでも、文の中の大きさと上限は別の数になる', async () => {
    expect((await stat(files.oneOver)).size).toBe(1_048_577);
    setLimit('1');
    const res = await call('verify_integrity', { filePath: files.oneOver });
    expect(res.body.code).toBe('FILE_TOO_LARGE');
    expect(res.body.error).toContain('1,048,577 bytes');
    expect(res.body.error).toContain('1,048,576 bytes');
    // 0.44.0 から raise_size_limit の前に allow_large_file（COMMON-ERRORS-008）
    expect(res.body.next_actions).toEqual([
      {
        action: 'allow_large_file',
        reason: expect.stringContaining('allowLargeFile'),
        example: { arguments: { allowLargeFile: true } },
      },
      {
        action: 'raise_size_limit',
        reason: expect.stringContaining('PDF_VERIFY_MAX_FILE_SIZE_MB'),
        example: { env: { PDF_VERIFY_MAX_FILE_SIZE_MB: '2' } },
      },
    ]);

    // 対照: ちょうど上限の大きさのファイルは断らない
    const ok = await call('verify_integrity', { filePath: files.exact });
    expect(ok.isError, ok.text).toBe(false);
  });

  it('SPEC-VERIFY-COMMON-ERRORS-006 案内された値にすると同じファイルを判定できる', async () => {
    setLimit('1');
    const refused = await call('verify_integrity', { filePath: files.big });
    const env = (refused.body.next_actions as Body[]).find((a) => a.action === 'raise_size_limit')
      .example.env;
    setLimit(env.PDF_VERIFY_MAX_FILE_SIZE_MB);
    const res = await call('verify_integrity', { filePath: files.big });
    expect(res.body?.code).not.toBe('FILE_TOO_LARGE');
    expect(res.isError, res.text).toBe(false);
  });

  it('SPEC-VERIFY-COMMON-ERRORS-006 7 ツールが同じ上限で断る', async () => {
    setLimit('1');
    for (const tool of TOOLS) {
      // 範囲ごとに読む 3 ツールは、相互参照表を組み直す文書だけを断る（VERIFY-SIGNATURES-008・
      // DETECT-PADES-LEVEL-001・IDENTIFY-CONFORMANCE-001）
      const filePath = RANGE_READ_TOOLS.includes(tool) ? files.rebuild : files.big;
      const res = await call(tool, { filePath });
      expect(res.body.code, tool).toBe('FILE_TOO_LARGE');
      expect(res.body.detail.limitBytes, tool).toBe(1048576);
    }
  });

  it('SPEC-VERIFY-COMMON-ERRORS-006 設定が無いときの上限は 200 MiB', () => {
    setLimit(undefined);
    expect(maxFileSizeBytes()).toBe(209715200);
  });

  it('SPEC-VERIFY-COMMON-ERRORS-006 正の数でない値は既定として扱う', () => {
    for (const value of ['abc', '0', '-5', '']) {
      setLimit(value);
      expect(maxFileSizeBytes(), JSON.stringify(value)).toBe(209715200);
    }
  });
});

describe('SPEC-VERIFY-VERIFY-SIGNATURES-008 範囲ごとに読める文書は、大きさの上限で断らない', () => {
  /** 署名ごとの判定（比べる値） */
  const verdicts = (body: Body) =>
    body.signatures.map((s: Body) => ({ verdict: s.verdict, cms: s.cms?.signatureVerified }));

  it('SPEC-VERIFY-VERIFY-SIGNATURES-008 上限を超える壊れていない署名付きの PDF を検証する', async () => {
    expect((await stat(files.signedBig)).size).toBeGreaterThan(MIB);
    setLimit(undefined);
    const raised = await call('verify_signatures', {
      filePath: files.signedBig,
      responseFormat: 'json',
    });
    expect(raised.isError, raised.text).toBe(false);
    expect(raised.body.signatures.length).toBe(1);
    expect(raised.body.signatures[0].verdict).toBe('valid');

    setLimit('1');
    const res = await call('verify_signatures', {
      filePath: files.signedBig,
      responseFormat: 'json',
    });
    expect(res.isError, res.text).toBe(false);
    expect(verdicts(res.body)).toEqual(verdicts(raised.body));

    // 対照: ほかのツールは今までどおり断る
    const other = await call('verify_integrity', { filePath: files.signedBig });
    expect(other.body.code).toBe('FILE_TOO_LARGE');
  });

  it('SPEC-VERIFY-VERIFY-SIGNATURES-008 相互参照表を組み直す文書は上限で断る', async () => {
    setLimit('1');
    const res = await call('verify_signatures', {
      filePath: files.rebuild,
      responseFormat: 'json',
    });
    expect(res.isError).toBe(true);
    expect(res.body.code).toBe('FILE_TOO_LARGE');
    expect(res.body.detail).toEqual({
      sizeBytes: (await stat(files.rebuild)).size,
      limitBytes: 1048576,
      envVar: 'PDF_VERIFY_MAX_FILE_SIZE_MB',
      ceilingBytes: 1073741824,
    });
    // 0.44.0 から raise_size_limit の前に allow_large_file（COMMON-ERRORS-008）
    expect(res.body.next_actions.map((a: Body) => a.action)).toEqual([
      'allow_large_file',
      'raise_size_limit',
    ]);

    // 対照: 上限を上げれば、組み直して読める
    setLimit(undefined);
    const ok = await call('verify_signatures', { filePath: files.rebuild, responseFormat: 'json' });
    expect(ok.body?.code, ok.text).not.toBe('FILE_TOO_LARGE');
  });

  it('SPEC-VERIFY-VERIFY-SIGNATURES-008 上限を超えても、パスの検査は先に行う', async () => {
    setLimit('1');
    const res = await call('verify_signatures', {
      filePath: join(tmpdir(), 'pdf-verify-no-such-file.pdf'),
    });
    expect(res.body.code).toBe('DOC_NOT_FOUND');
  });
});

describe('SPEC-VERIFY-COMMON-ERRORS-005 retryable は code ごとに 1 つの値にする', () => {
  it('SPEC-VERIFY-COMMON-ERRORS-005 大きさの上限は環境変数で変えられるので再試行できる', async () => {
    setLimit('1');
    // 0.43.0 から identify_conformance は範囲ごとに読むので、全体を読む verify_integrity で確かめる
    const res = await call('verify_integrity', { filePath: files.big });
    expect(res.body.code).toBe('FILE_TOO_LARGE');
    expect(res.body.retryable).toBe(true);
  });
});

describe.each([
  ['detect_pades_level', 'SPEC-VERIFY-DETECT-PADES-LEVEL-001'],
  ['identify_conformance', 'SPEC-VERIFY-IDENTIFY-CONFORMANCE-001'],
] as const)('%s は範囲ごとに読む（%s）', (tool, id) => {
  /** 比べる値（パス以外の本文） */
  const comparable = (body: Body) => {
    const { file_path: _, ...rest } = body;
    return rest;
  };

  it(`${id} 上限を超えても範囲ごとに読める文書は判定する`, async () => {
    setLimit(undefined);
    const raised = await call(tool, { filePath: files.signedBig, responseFormat: 'json' });
    expect(raised.isError, raised.text).toBe(false);
    setLimit('1');
    const res = await call(tool, { filePath: files.signedBig, responseFormat: 'json' });
    expect(res.isError, res.text).toBe(false);
    expect(comparable(res.body)).toEqual(comparable(raised.body));
  });

  it(`${id} 相互参照表を組み直す文書は上限で断る`, async () => {
    setLimit('1');
    const res = await call(tool, { filePath: files.rebuild, responseFormat: 'json' });
    expect(res.isError).toBe(true);
    expect(res.body.code).toBe('FILE_TOO_LARGE');
    expect(res.body.detail.limitBytes).toBe(1048576);
    // 対照: 上限を上げれば、組み直して読める
    setLimit(undefined);
    const ok = await call(tool, { filePath: files.rebuild, responseFormat: 'json' });
    expect(ok.body?.code, ok.text).not.toBe('FILE_TOO_LARGE');
  });
});

describe('SPEC-VERIFY-COMMON-ERRORS-008 基準を超えるファイルは allowLargeFile で 1 回ごとに承諾して処理する', () => {
  /** 比べる値（largeFile 以外の本文） */
  const withoutLargeFile = (body: Body) => {
    const { largeFile: _, ...rest } = body;
    return rest;
  };

  it('SPEC-VERIFY-COMMON-ERRORS-008 allowLargeFile を付けると基準を超えるファイルを処理する', async () => {
    setCeiling(undefined);
    setLimit(undefined);
    const raised = await call('verify_integrity', { filePath: files.big, responseFormat: 'json' });
    expect(raised.isError, raised.text).toBe(false);
    expect(raised.body.largeFile).toBeUndefined();

    setLimit('1');
    const res = await call('verify_integrity', {
      filePath: files.big,
      responseFormat: 'json',
      allowLargeFile: true,
    });
    expect(res.isError, res.text).toBe(false);
    expect(res.body.largeFile).toEqual({
      sizeBytes: bigSize,
      limitBytes: 1048576,
      ceilingBytes: 1073741824,
      consent: 'argument',
    });
    expect(withoutLargeFile(res.body)).toEqual(raised.body);
  });

  it('SPEC-VERIFY-COMMON-ERRORS-008 markdown の先頭に、承諾のうえで処理したことを 1 行で書く', async () => {
    setLimit('1');
    const res = await call('verify_integrity', { filePath: files.big, allowLargeFile: true });
    expect(res.isError, res.text).toBe(false);
    const first = res.text.split('\n')[0];
    expect(first).toContain('allowLargeFile');
    expect(first).toContain(bigSize.toLocaleString('en-US'));
    expect(first).toContain('1,048,576');
  });

  it('SPEC-VERIFY-COMMON-ERRORS-008 allowLargeFile が無ければ、呼び直す手を先に案内して断る', async () => {
    setLimit('1');
    const res = await call('verify_integrity', { filePath: files.big });
    expect(res.body.code).toBe('FILE_TOO_LARGE');
    expect(res.body.next_actions[0].action).toBe('allow_large_file');
    expect(res.body.next_actions[0].example.arguments).toEqual({ allowLargeFile: true });
    expect(res.body.next_actions[1].action).toBe('raise_size_limit');
    expect(res.body.detail.ceilingBytes).toBe(1073741824);
  });

  it('SPEC-VERIFY-COMMON-ERRORS-008 承諾は次の呼び出しに持ち越さない', async () => {
    setLimit('1');
    const first = await call('verify_integrity', { filePath: files.big, allowLargeFile: true });
    expect(first.isError, first.text).toBe(false);
    const second = await call('verify_integrity', { filePath: files.big });
    expect(second.body.code).toBe('FILE_TOO_LARGE');
  });

  it('SPEC-VERIFY-COMMON-ERRORS-008 基準以下のファイルには largeFile を置かない', async () => {
    setLimit('1');
    const res = await call('verify_integrity', {
      filePath: files.exact,
      responseFormat: 'json',
      allowLargeFile: true,
    });
    expect(res.isError, res.text).toBe(false);
    expect(res.body.largeFile).toBeUndefined();
  });

  it('SPEC-VERIFY-COMMON-ERRORS-008 7 ツールが allowLargeFile で基準を超えるファイルを処理する', async () => {
    setLimit('1');
    for (const tool of TOOLS) {
      const filePath = RANGE_READ_TOOLS.includes(tool) ? files.rebuild : files.big;
      const res = await call(tool, { filePath, responseFormat: 'json', allowLargeFile: true });
      expect(res.body?.code, `${tool}: ${res.text}`).not.toBe('FILE_TOO_LARGE');
      expect(res.body?.largeFile?.limitBytes, `${tool}: ${res.text}`).toBe(1048576);
    }
  });

  it('SPEC-VERIFY-COMMON-ERRORS-008 範囲ごとに読むツールでも、組み直す文書を allowLargeFile で処理する', async () => {
    setLimit(undefined);
    const raised = await call('verify_signatures', {
      filePath: files.rebuild,
      responseFormat: 'json',
    });
    setLimit('1');
    const res = await call('verify_signatures', {
      filePath: files.rebuild,
      responseFormat: 'json',
      allowLargeFile: true,
    });
    expect(res.body?.code, res.text).not.toBe('FILE_TOO_LARGE');
    expect(res.body.largeFile).toEqual({
      sizeBytes: (await stat(files.rebuild)).size,
      limitBytes: 1048576,
      ceilingBytes: 1073741824,
      consent: 'argument',
    });
    expect(withoutLargeFile(res.body)).toEqual(raised.body);
  });

  it('SPEC-VERIFY-COMMON-ERRORS-008 範囲ごとに読めた文書には largeFile を置かない', async () => {
    setLimit('1');
    const res = await call('verify_signatures', {
      filePath: files.signedBig,
      responseFormat: 'json',
      allowLargeFile: true,
    });
    expect(res.isError, res.text).toBe(false);
    expect(res.body.largeFile).toBeUndefined();
  });
});

describe('SPEC-VERIFY-COMMON-ERRORS-009 天井は環境変数で決め、allowLargeFile でも超えない', () => {
  it('SPEC-VERIFY-COMMON-ERRORS-009 天井を超えるファイルは allowLargeFile でも断る', async () => {
    setLimit('1');
    setCeiling('1');
    const res = await call('verify_integrity', { filePath: files.big, allowLargeFile: true });
    expect(res.isError).toBe(true);
    expect(res.body.code).toBe('FILE_TOO_LARGE');
    expect(res.body.detail.reason).toBe('OVER_CEILING');
    expect(res.body.detail.ceilingBytes).toBe(1048576);
    expect(res.body.detail.ceilingEnvVar).toBe('PDF_VERIFY_MAX_FILE_SIZE_CEILING_MB');
    expect(res.body.detail.sizeBytes).toBe(bigSize);
    expect(res.body.detail.limitBytes).toBe(1048576);
    expect(res.body.next_actions.map((a: Body) => a.action)).toEqual(['raise_size_ceiling']);
  });

  it('SPEC-VERIFY-COMMON-ERRORS-009 案内された天井にすると同じファイルを処理できる', async () => {
    setLimit('1');
    setCeiling('1');
    const res = await call('verify_integrity', { filePath: files.big, allowLargeFile: true });
    const env = res.body.next_actions[0].example.env;
    expect(Object.keys(env)).toEqual(['PDF_VERIFY_MAX_FILE_SIZE_CEILING_MB']);
    setCeiling(env.PDF_VERIFY_MAX_FILE_SIZE_CEILING_MB);
    const ok = await call('verify_integrity', { filePath: files.big, allowLargeFile: true });
    expect(ok.isError, ok.text).toBe(false);
  });

  it('SPEC-VERIFY-COMMON-ERRORS-009 範囲ごとに読むツールでも、組み直す前に天井で断る', async () => {
    setLimit('1');
    setCeiling('1');
    const res = await call('verify_signatures', {
      filePath: files.rebuild,
      allowLargeFile: true,
    });
    expect(res.body.code).toBe('FILE_TOO_LARGE');
    expect(res.body.detail.reason).toBe('OVER_CEILING');
  });

  it('SPEC-VERIFY-COMMON-ERRORS-009 設定が無いときの天井は 1 GiB', () => {
    setLimit(undefined);
    setCeiling(undefined);
    expect(maxFileSizeCeilingBytes()).toBe(1073741824);
  });

  it('SPEC-VERIFY-COMMON-ERRORS-009 正の数でない値は既定として扱う', () => {
    setLimit(undefined);
    for (const value of ['0', '-5', 'abc', '']) {
      setCeiling(value);
      expect(maxFileSizeCeilingBytes(), value).toBe(1073741824);
    }
  });

  it('SPEC-VERIFY-COMMON-ERRORS-009 基準より小さい天井は基準にそろえる', () => {
    setLimit('300');
    setCeiling('100');
    expect(maxFileSizeBytes()).toBe(314572800);
    expect(maxFileSizeCeilingBytes()).toBe(314572800);
  });
});
