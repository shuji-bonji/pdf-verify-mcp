/**
 * 外部に出るツールの仕様（external spec）のスナップショット。
 *
 * この検査が無かったあいだに何が起きたか（2026-08-27 の実測）:
 * zod 3 の JSON Schema 変換は素の ZodObject にも `additionalProperties: false` を
 * 付けていたため、`.strict()` を 1 つも書いていないのに、7 ツールとも
 * `tools/list` の `inputSchema` に `false` が入っていた。zod 4 は付けない。
 * つまり **zod を上げるだけで `tools/list` から `additionalProperties: false` が消え、
 * クライアントは「宣言に無いキーも渡してよい」と読む**。
 * 型検査もテストも通ったままである。
 * 同じ形の無音の変化は SDK v2 移行でも起こりうる（移行ガイドは zod 3.x で
 * 「登録時の無音失敗」、zod 4.0–4.1 で「description が削除される」と書いている）。
 *
 * そこで、`tools/list` の実応答を次の 5 項目で固定する:
 *   1. ツール数
 *   2. 各ツールの description（消えていないこと）
 *   3. inputSchema の受け付ける引数
 *   4. inputSchema.additionalProperties —— `.strict()` が効いているかはここにしか出ない
 *   5. inputSchema.required
 *
 * 定義表ではなくプロトコル越しに測る。スキーマは zod から生成されるので、
 * ソースを読む検査は「その検査が守るはずの変更」と一緒に書き換わってしまう。
 * クライアントが実際に受け取る応答が契約である。
 */
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildServer } from '../../src/server.js';
import { locationsNotice } from '../../src/services/locations.js';

/** ツール名 -> 必須フィールド。いま公開しているとおり。 */
const EXPECTED_REQUIRED: Record<string, string[]> = {
  verify_signatures: ['filePath'],
  verify_integrity: ['filePath'],
  detect_pades_level: ['filePath'],
  identify_conformance: ['filePath'],
  validate_conformance: ['filePath'],
  validate_clauses: ['filePath'],
  evaluate_policy: ['filePath'],
};

/** ツール名 -> 受け付ける引数の全部。黙って落ちた引数を捕まえる。`allowLargeFile` は 0.44.0（COMMON-ERRORS-008） */
const EXPECTED_PROPERTIES: Record<string, string[]> = {
  verify_signatures: [
    'filePath',
    'responseFormat',
    'allowLargeFile',
    'checkRevocation',
    'revocationFreshness',
    'password',
  ],
  verify_integrity: ['filePath', 'responseFormat', 'allowLargeFile'],
  detect_pades_level: ['filePath', 'responseFormat', 'allowLargeFile'],
  identify_conformance: ['filePath', 'responseFormat', 'allowLargeFile'],
  validate_conformance: [
    'filePath',
    'responseFormat',
    'allowLargeFile',
    'flavour',
    'engine',
    'password',
  ],
  validate_clauses: ['filePath', 'responseFormat', 'allowLargeFile', 'domains', 'given'],
  evaluate_policy: [
    'filePath',
    'responseFormat',
    'allowLargeFile',
    'profile',
    'checkRevocation',
    'revocationFreshness',
    'password',
  ],
};

/**
 * ネットワークに出る可能性があるのは `checkRevocation` を受け取るツール
 * （'online' で OCSP / CRL / AIA に問い合わせる）。手書きの表ではなく引数の有無から
 * 導く —— #19 で evaluate_policy の表が実装と食い違っていた。
 */
const openWorldExpected = (tool: ListedTool): boolean =>
  Object.hasOwn(tool.inputSchema.properties ?? {}, 'checkRevocation');

interface ListedTool {
  name: string;
  description?: string;
  annotations?: { readOnlyHint?: boolean; openWorldHint?: boolean };
  inputSchema: {
    type?: string;
    properties?: Record<string, unknown>;
    required?: string[];
    additionalProperties?: unknown;
  };
}

/** InMemoryTransport で繋いだクライアントを 1 つ返す。 */
async function connect(): Promise<Client> {
  const server = buildServer();
  const client = new Client({ name: 'registry-test', version: '0.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

let listed: ListedTool[];

beforeAll(async () => {
  const client = await connect();
  const res = await client.listTools();
  listed = res.tools as ListedTool[];
});

describe('tool registry (external spec)', () => {
  // 1. ツール数
  it('7 つのツールをちょうど公開する', () => {
    expect(listed.map((t) => t.name).sort()).toEqual(Object.keys(EXPECTED_REQUIRED).sort());
  });

  // 2. description
  it('どのツールも description を持つ', () => {
    // zod 4.0–4.1 のフォールバックは description を落とす。落ちても型検査は通る。
    for (const tool of listed) {
      expect(tool.description, tool.name).toBeTruthy();
      expect((tool.description ?? '').length, tool.name).toBeGreaterThan(200);
    }
  });

  it('SPEC-VERIFY-VALIDATE-CONFORMANCE-013 説明に 2 つの code が出る', () => {
    const description = listed.find((t) => t.name === 'validate_conformance')?.description ?? '';
    expect(description).toContain('VERAPDF_NOT_AVAILABLE');
    expect(description).toContain('VERAPDF_NOT_FOUND');
  });

  // 3. 受け付ける引数
  it.each(Object.entries(EXPECTED_PROPERTIES))('%s は引数の一覧を保つ', (name, props) => {
    const tool = listed.find((t) => t.name === name);
    expect(tool).toBeDefined();
    expect(Object.keys(tool?.inputSchema.properties ?? {}).sort()).toEqual([...props].sort());
  });

  it('どのツールもオブジェクトを取る', () => {
    for (const tool of listed) {
      expect(tool.inputSchema.type, tool.name).toBe('object');
    }
  });

  // 4. additionalProperties
  it('どのツールも additionalProperties: false を返す', () => {
    // `.strict()` が効いているかはここにしか出ない。
    // 「false」と「そもそも無い」を区別するため、値の一致ではなくキーの有無から見る。
    for (const tool of listed) {
      expect(
        Object.hasOwn(tool.inputSchema, 'additionalProperties'),
        `${tool.name}: inputSchema に additionalProperties が無い（.strict() が外れている）`,
      ).toBe(true);
      expect(tool.inputSchema.additionalProperties, tool.name).toBe(false);
    }
  });

  // 5. required
  it.each(Object.entries(EXPECTED_REQUIRED))('%s は必須フィールドを保つ', (name, required) => {
    const tool = listed.find((t) => t.name === name);
    expect(tool).toBeDefined();
    expect((tool?.inputSchema.required ?? []).sort()).toEqual([...required].sort());
  });

  it('注釈は読み取り専用で、ネットワークに出るのは verify_signatures だけ', () => {
    for (const tool of listed) {
      expect(tool.annotations, tool.name).toBeDefined();
      expect(tool.annotations?.readOnlyHint, tool.name).toBe(true);
      expect(tool.annotations?.openWorldHint, tool.name).toBe(openWorldExpected(tool));
    }
  });
});

describe('入力検証の境界', () => {
  it('スキーマに無い引数を渡すと拒否する（tools/list の記述と動作が一致していること）', async () => {
    // `.strict()` を入れる前は、tools/list は additionalProperties: false と書いて
    // いたのに、zod 3 の既定が strip だったため、宣言に無い引数は受け取ったうえで
    // 黙って捨てられ、ツールは成功を返していた。
    const client = await connect();

    const res = await client.callTool({
      name: 'verify_integrity',
      arguments: { filePath: '/nonexistent.pdf', no_such_arg: 'x' },
    });

    expect(res.isError).toBe(true);
    expect((res.content as { text: string }[])[0].text).toMatch(
      /Unrecognized key|Invalid arguments/,
    );
  });

  it('必須フィールドが無ければ SDK が前段で拒否する', async () => {
    const client = await connect();

    const res = await client.callTool({ name: 'verify_integrity', arguments: {} });

    expect(res.isError).toBe(true);
    expect((res.content as { text: string }[])[0].text).toContain('Invalid arguments');
  });

  it('知らないツール名は JSON-RPC エラーとして返り、サーバは動き続ける', async () => {
    // SDK v2 で失敗の届け先が変わった（2026-08-27 に生の JSON-RPC で実測）。
    //   v1: ツール結果 { isError: true, content: [{ text: 'MCP error -32602: Tool ... not found' }] }
    //   v2: JSON-RPC の error（code -32602）。ツール結果は返らない
    // 入力検証の失敗は v1 / v2 とも isError: true のまま（上の 2 つのテスト）。
    // 移ったのは「ツール名が無い」場合だけである。
    const client = await connect();

    await expect(client.callTool({ name: 'no_such_tool', arguments: {} })).rejects.toThrow(
      /no_such_tool/,
    );

    // 同じクライアントで次の呼び出しが通ることを見る（サーバが動き続けている）。
    const ok = await client.listTools();
    expect(ok.tools.length).toBe(Object.keys(EXPECTED_REQUIRED).length);
  });
});

/**
 * pdf-agent-stack#65・#66: ホストは instructions とツールの説明文を先頭 2,033 文字で切ることがある
 * （Grok Build 1.0.104 の実測）。守らせたい文と引数の説明が、その範囲に入っていることを固定する。
 */
describe('先頭 2,033 文字に入れる文', () => {
  const HOST_LIMIT = 2033;

  it('instructions の言い切りの規則は、未設定の案内を前に置いても先頭 2,033 文字に入る', async () => {
    const client = await connect();
    const configured = client.getInstructions() ?? '';
    const own = configured.slice(locationsNotice().length);
    const notice = locationsNotice({
      inputDirs: [],
      ignored: [],
      configPath: '/home/someone/.config/pdf-family/config.json',
      legacy: [],
    });
    expect(notice.length).toBeGreaterThan(0);
    const head = (notice + own).slice(0, HOST_LIMIT);
    for (const phrase of [
      'DISPROVES',
      'veraPDF judged this COMPLIANT',
      'conforms to PAdES B-LT',
      'authoritativeValidation.performed = false',
      'trust: not_evaluated',
      'not revoked',
      'never "none"',
      'branch on code',
      'Nothing here judges whether the content is true',
    ]) {
      expect(head, phrase).toContain(phrase);
    }
  });

  it('どのツールも、用途の 1 段落と Args の節が先頭 2,033 文字に入る', () => {
    for (const tool of listed) {
      const description = tool.description ?? '';
      const args = description.indexOf('\n\nArgs:\n');
      expect(args, tool.name).toBeGreaterThan(0);
      // Args は用途の段落の直後に置く
      expect(description.slice(0, args), tool.name).not.toContain('\n\n');
      const argsEnd = description.indexOf('\n\n', args + 2);
      expect(argsEnd === -1 ? description.length : argsEnd, tool.name).toBeLessThanOrEqual(
        HOST_LIMIT,
      );
    }
  });
});
