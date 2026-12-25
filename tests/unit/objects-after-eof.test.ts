/**
 * 増分更新の途中で切れたファイルを「署名の無い文書」と答えない（pdf-reader-mcp#151）。
 *
 * 0.47.1 は、署名を足した増分の途中で切れたファイルを前の版として読み、
 * `signatures: []`・`signatureCount: 0`・`revisionChain: complete`・`POL-CAUTION-UNSIGNED` と
 * 答えていた。最後の `startxref` が前の版のものになるので、相互参照表は書かれたとおりに
 * 読めていて、`scope` にも壊れていない文書と違う値が無かった。手がかりは recover 0.3.0 の
 * `scope.afterEof`（最後の `%%EOF` より後ろのバイト数と `N G obj` の数）だけである。
 *
 * 検体 `tests/fixtures/incremental-signed.pdf` は、無署名の 1 つ目の版に pyHanko が署名を
 * 増分更新で足したもの（87,750 バイト。鍵はこの検体のためだけに作った）。それを切って使う。
 * ツールは McpServer に登録した実物を InMemoryTransport 越しに呼び、本文を見る。
 */
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { PDFDocument } from 'pdf-lib';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildServer } from '../../src/server.js';
import { appendIncrementalUpdate } from '../helpers/signed-pdf.js';

const FIXTURE = fileURLToPath(new URL('../fixtures/incremental-signed.pdf', import.meta.url));

let client: Client;
const files = {
  /** 切っていない。署名を増分更新で足してある */
  whole: '',
  /** 足した分の 2 つ目の `startxref` の手前で切れている（読めるのは無署名の 1 つ目の版） */
  cutInUpdate: '',
  /** 足した分の先頭から 200 バイトで切れている */
  cutEarly: '',
  /** 最後の `%%EOF` だけが無い */
  noFinalEof: '',
  /** 切っていない署名付きの後ろに、2 つ目の増分の書きかけ（オブジェクト 2 個）がある */
  signedThenCut: '',
  /** 壊れていない無署名 */
  unsigned: '',
  /** 壊れていない無署名の後ろに `SomeData` */
  someData: '',
  /** 切っていない署名付きの後ろに、`startxref` が読める節を指していない増分がある */
  startxrefUnreadable: '',
};

interface Body {
  [key: string]: unknown;
}

async function call(
  tool: string,
  args: Record<string, unknown>,
): Promise<{ isError: boolean; text: string; body: Body }> {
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

const latin1 = (s: string) => new Uint8Array(Buffer.from(s, 'latin1'));
const concat = (a: Uint8Array, b: Uint8Array) => new Uint8Array(Buffer.concat([a, b]));

beforeAll(async () => {
  const server = buildServer();
  client = new Client({ name: 'objects-after-eof-test', version: '0.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  const dir = await mkdtemp(join(tmpdir(), 'pdf-verify-after-eof-'));
  const whole = new Uint8Array(await readFile(FIXTURE));
  const buf = Buffer.from(whole);
  const firstEof = buf.indexOf('%%EOF', 0, 'latin1');
  const lastStartxref = buf.lastIndexOf('startxref', undefined, 'latin1');
  const lastEof = buf.lastIndexOf('%%EOF', undefined, 'latin1');
  if (firstEof < 0 || firstEof === lastEof || lastStartxref < firstEof) {
    throw new Error('the fixture is not a two-revision file');
  }
  const put = async (name: keyof typeof files, bytes: Uint8Array) => {
    files[name] = join(dir, `${name}.pdf`);
    await writeFile(files[name], bytes);
  };
  await put('whole', whole);
  await put('cutInUpdate', whole.slice(0, lastStartxref));
  await put('cutEarly', whole.slice(0, firstEof + 5 + 200));
  await put('noFinalEof', whole.slice(0, lastEof));
  await put(
    'signedThenCut',
    concat(
      whole,
      latin1(
        '90 0 obj\n<< /Type /Annot /Subtype /Text >>\nendobj\n91 0 obj\n<< /Type /Sig /Filter',
      ),
    ),
  );
  const doc = await PDFDocument.create();
  doc.addPage();
  const unsigned = await doc.save();
  await put('unsigned', unsigned);
  await put('someData', concat(unsigned, latin1('SomeData')));
  await put('startxrefUnreadable', appendIncrementalUpdate(whole));
});

const SEVEN_TOOLS: Array<[string, Record<string, unknown>]> = [
  ['verify_signatures', {}],
  ['verify_integrity', {}],
  ['detect_pades_level', {}],
  ['identify_conformance', {}],
  ['validate_conformance', { engine: 'native' }],
  ['validate_clauses', {}],
  ['evaluate_policy', { profile: 'general' }],
];

interface AfterEof {
  bytes: number;
  objects: number;
}
interface Fired {
  ruleId: string;
  reason: string;
}
const rule = (body: Body, id: string): Fired | undefined =>
  (body.firedRules as Fired[]).find((r) => r.ruleId === id);

describe('SPEC-VERIFY-COMMON-OUTPUT-006 最後の %%EOF より後ろにあるバイトとオブジェクトの数を scope に書く', () => {
  for (const [tool, extra] of SEVEN_TOOLS) {
    it(`SPEC-VERIFY-COMMON-OUTPUT-006 壊れていない文書: ${tool} の scope.afterEof は 0・0`, async () => {
      const { isError, body } = await call(tool, {
        filePath: files.whole,
        responseFormat: 'json',
        ...extra,
      });
      expect(isError, JSON.stringify(body)).toBe(false);
      expect((body.scope as { afterEof: AfterEof }).afterEof).toEqual({ bytes: 0, objects: 0 });
    });

    it(`SPEC-VERIFY-COMMON-OUTPUT-006 増分更新の途中で切れたファイル: ${tool} の scope.afterEof.objects は 1 以上`, async () => {
      const { isError, body } = await call(tool, {
        filePath: files.cutInUpdate,
        responseFormat: 'json',
        ...extra,
      });
      expect(isError, JSON.stringify(body)).toBe(false);
      const scope = body.scope as { afterEof: AfterEof; recovered: boolean };
      expect(scope.afterEof.objects).toBeGreaterThanOrEqual(1);
      expect(scope.recovered).toBe(false);
    });
  }

  it('SPEC-VERIFY-COMMON-OUTPUT-006 オブジェクトでないバイトが後ろにあるファイルは、値を返すだけ', async () => {
    const integrity = await call('verify_integrity', {
      filePath: files.someData,
      responseFormat: 'json',
    });
    expect((integrity.body.scope as { afterEof: AfterEof }).afterEof).toEqual({
      bytes: 8,
      objects: 0,
    });
    expect(integrity.body.signatureCount).toBe(0);
    expect((integrity.body.revisionChain as { status: string }).status).toBe('complete');
    const policy = await call('evaluate_policy', {
      filePath: files.someData,
      profile: 'general',
      responseFormat: 'json',
    });
    expect(rule(policy.body, 'POL-CAUTION-UNSIGNED')).toBeDefined();
  });
});

describe('SPEC-VERIFY-COMMON-OUTPUT-007 最後の %%EOF の後ろにオブジェクトがあり、署名が見つからなかったときは、署名の数を null にする', () => {
  for (const name of ['cutInUpdate', 'cutEarly'] as const) {
    it(`SPEC-VERIFY-COMMON-OUTPUT-007 verify_integrity の数（${name}）`, async () => {
      const { body } = await call('verify_integrity', {
        filePath: files[name],
        responseFormat: 'json',
      });
      expect(body.signatureCount).toBeNull();
      expect(body.documentTimestampCount).toBeNull();
      expect(body.signaturesWithLaterChanges).toBeNull();
      const notes = (body.notes as string[]).join('\n');
      expect(notes).not.toContain('contains no signatures');
      expect(notes).toContain('scope.afterEof');
    });
  }

  it('SPEC-VERIFY-COMMON-OUTPUT-007 壊れていない無署名の文書は今までどおり', async () => {
    const { body } = await call('verify_integrity', {
      filePath: files.unsigned,
      responseFormat: 'json',
    });
    expect(body.signatureCount).toBe(0);
    expect((body.notes as string[]).join('\n')).toContain('contains no signatures');
  });
});

describe('SPEC-VERIFY-VERIFY-SIGNATURES-010 最後の %%EOF の後ろにオブジェクトがあるときは、読んでいない分があることを書く', () => {
  it('SPEC-VERIFY-VERIFY-SIGNATURES-010 署名を足した増分の途中で切れたファイル', async () => {
    const { body } = await call('verify_signatures', {
      filePath: files.cutInUpdate,
      responseFormat: 'json',
    });
    expect(body.signatures).toBeNull();
    expect(body.note).toContain('not a document without signatures');
    expect(body.note).toContain('scope.afterEof');
  });

  it('SPEC-VERIFY-VERIFY-SIGNATURES-010 markdown で No signatures と書かない', async () => {
    const { text } = await call('verify_signatures', {
      filePath: files.cutInUpdate,
      responseFormat: 'markdown',
    });
    expect(text).not.toContain('No signature');
    expect(text).toContain('%%EOF');
  });

  it('SPEC-VERIFY-VERIFY-SIGNATURES-010 2 つ目の署名を足した増分の途中で切れたファイル', async () => {
    const before = await call('verify_signatures', {
      filePath: files.whole,
      responseFormat: 'json',
    });
    const after = await call('verify_signatures', {
      filePath: files.signedThenCut,
      responseFormat: 'json',
    });
    const verdictOf = (b: Body) => (b.signatures as { verdict: string }[]).map((s) => s.verdict);
    expect(verdictOf(after.body)).toHaveLength(1);
    expect(verdictOf(after.body)).toEqual(verdictOf(before.body));
    expect(after.body.note).toContain('scope.afterEof');
    expect(before.body).not.toHaveProperty('note');
  });

  it('SPEC-VERIFY-VERIFY-SIGNATURES-010 最後の %%EOF だけが無いファイルは今までどおり', async () => {
    const { body } = await call('verify_signatures', {
      filePath: files.noFinalEof,
      responseFormat: 'json',
    });
    expect((body.scope as { afterEof: AfterEof | null }).afterEof).toBeNull();
    const signatures = body.signatures as { verdict: string }[];
    expect(signatures).toHaveLength(1);
    expect(signatures[0].verdict).toBe('invalid');
  });
});

describe('SPEC-VERIFY-DETECT-PADES-LEVEL-003 最後の %%EOF の後ろにオブジェクトがあり、署名が見つからなかったときは、levels を null にする', () => {
  it('SPEC-VERIFY-DETECT-PADES-LEVEL-003 署名を足した増分の途中で切れたファイル', async () => {
    const { body } = await call('detect_pades_level', {
      filePath: files.cutInUpdate,
      responseFormat: 'json',
    });
    expect(body.levels).toBeNull();
    expect(body.note).toContain('scope.afterEof');
  });

  it('SPEC-VERIFY-DETECT-PADES-LEVEL-003 壊れていない無署名の文書は今までどおり', async () => {
    const { body } = await call('detect_pades_level', {
      filePath: files.unsigned,
      responseFormat: 'json',
    });
    expect(body.levels).toEqual([]);
  });
});

describe('SPEC-VERIFY-EVALUATE-POLICY-006 最後の %%EOF の後ろにオブジェクトがあるときは、署名を探せなかった規則を発火させる', () => {
  it('SPEC-VERIFY-EVALUATE-POLICY-006 署名を足した増分の途中で切れたファイル', async () => {
    const { body } = await call('evaluate_policy', {
      filePath: files.cutInUpdate,
      profile: 'general',
      responseFormat: 'json',
    });
    expect(rule(body, 'POL-CAUTION-UNSIGNED')).toBeUndefined();
    const fired = rule(body, 'POL-REVIEW-SIGNATURES-NOT-READ');
    expect(fired?.reason).toContain('%%EOF');
    expect(fired?.reason).not.toContain('encrypted');
    expect(body.verdict).toBe('human_review_required');
    const facts = body.facts as Record<string, unknown>;
    expect(facts.signatures).toBeNull();
    expect(facts.padesLevels).toBeNull();
    expect(facts.signatureCount).toBeNull();
  });

  it('SPEC-VERIFY-EVALUATE-POLICY-006 署名を要する profile でも同じ', async () => {
    const { body } = await call('evaluate_policy', {
      filePath: files.cutInUpdate,
      profile: 'contract',
      responseFormat: 'json',
    });
    expect(rule(body, 'POL-REVIEW-UNSIGNED-REQUIRED')).toBeUndefined();
    expect(rule(body, 'POL-REVIEW-SIGNATURES-NOT-READ')).toBeDefined();
  });

  it('SPEC-VERIFY-EVALUATE-POLICY-006 2 つ目の署名を足した増分の途中で切れたファイル', async () => {
    const { body } = await call('evaluate_policy', {
      filePath: files.signedThenCut,
      profile: 'general',
      responseFormat: 'json',
    });
    expect((body.facts as { signatures: unknown[] }).signatures).toHaveLength(1);
    expect(rule(body, 'POL-REVIEW-SIGNATURES-NOT-READ')?.reason).toContain('%%EOF');
    expect(['trust_and_use', 'use_with_caution']).not.toContain(body.verdict);
    // 対: 切っていない同じ文書では発火しない
    const whole = await call('evaluate_policy', {
      filePath: files.whole,
      profile: 'general',
      responseFormat: 'json',
    });
    expect(rule(whole.body, 'POL-REVIEW-SIGNATURES-NOT-READ')).toBeUndefined();
  });

  it('SPEC-VERIFY-EVALUATE-POLICY-006 オブジェクトでないバイトが後ろにあるだけのファイルでは発火しない', async () => {
    const { body } = await call('evaluate_policy', {
      filePath: files.someData,
      profile: 'general',
      responseFormat: 'json',
    });
    expect(rule(body, 'POL-REVIEW-SIGNATURES-NOT-READ')).toBeUndefined();
  });
});

describe('SPEC-VERIFY-VERIFY-INTEGRITY-004 最後の %%EOF の後ろにオブジェクトがあるときは、リビジョンの一覧を完全と言わない', () => {
  it('SPEC-VERIFY-VERIFY-INTEGRITY-004 増分更新の途中で切れたファイル', async () => {
    const whole = await call('verify_integrity', { filePath: files.whole, responseFormat: 'json' });
    const cut = await call('verify_integrity', {
      filePath: files.cutInUpdate,
      responseFormat: 'json',
    });
    expect(cut.body.revisionChain).toEqual({ status: 'partial', missing: ['newest'] });
    expect((cut.body.revisionCountAgreement as { causes: string[] }).causes).toContain(
      'chain-incomplete',
    );
    expect(cut.body.revisionCount).toBe((whole.body.revisionCount as number) - 1);
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-004 壊れていない文書は今までどおり', async () => {
    const { body } = await call('verify_integrity', {
      filePath: files.whole,
      responseFormat: 'json',
    });
    expect(body.revisionChain).toEqual({ status: 'complete', missing: [] });
  });
});

describe('SPEC-VERIFY-COMMON-OUTPUT-008 markdown の scope に、最後の %%EOF の後ろにあるものを 1 行で書く', () => {
  for (const [tool, extra] of SEVEN_TOOLS) {
    it(`SPEC-VERIFY-COMMON-OUTPUT-008 増分更新の途中で切れたファイル: ${tool} の markdown`, async () => {
      const { text } = await call(tool, {
        filePath: files.cutInUpdate,
        responseFormat: 'markdown',
        ...extra,
      });
      expect(text).toMatch(
        /\d+ object definition\(s\) \(\d+ byte\(s\)\) follow the last %%EOF marker/,
      );
      expect(text).toContain('probably cut short');
    });

    it(`SPEC-VERIFY-COMMON-OUTPUT-008 オブジェクトでないバイトが後ろにあるファイル: ${tool} の markdown`, async () => {
      const { text } = await call(tool, {
        filePath: files.someData,
        responseFormat: 'markdown',
        ...extra,
      });
      expect(text).toContain('8 byte(s) that are not white space follow the last %%EOF marker');
      expect(text).toContain('no object definition');
      expect(text).not.toContain('cut short');
    });

    it(`SPEC-VERIFY-COMMON-OUTPUT-008 壊れていない文書: ${tool} の markdown に行が無い`, async () => {
      const { text } = await call(tool, {
        filePath: files.whole,
        responseFormat: 'markdown',
        ...extra,
      });
      expect(text).not.toContain('follow the last %%EOF marker');
    });
  }
});

describe('SPEC-VERIFY-EVALUATE-POLICY-007 署名が見つかり、最後の %%EOF の後ろにオブジェクトがあるときは、facts.note に読んでいない分があることを書く', () => {
  it('SPEC-VERIFY-EVALUATE-POLICY-007 2 つ目の署名を足した増分の途中で切れたファイル', async () => {
    const { body } = await call('evaluate_policy', {
      filePath: files.signedThenCut,
      profile: 'general',
      responseFormat: 'json',
    });
    const facts = body.facts as { signatures: unknown[]; note?: string };
    expect(facts.signatures).toHaveLength(1);
    expect(facts.note).toContain('scope.afterEof');
    expect(facts.note).toContain('may be missing');
    expect(facts.note).not.toContain('not a document without signatures');
  });

  it('SPEC-VERIFY-EVALUATE-POLICY-007 壊れていない署名付きの文書には facts.note が無い', async () => {
    const { body } = await call('evaluate_policy', {
      filePath: files.whole,
      profile: 'general',
      responseFormat: 'json',
    });
    expect(body.facts).not.toHaveProperty('note');
  });

  it('SPEC-VERIFY-EVALUATE-POLICY-007 署名が見つからなかったときの facts.note は、署名を探せなかった理由のまま', async () => {
    const { body } = await call('evaluate_policy', {
      filePath: files.cutInUpdate,
      profile: 'general',
      responseFormat: 'json',
    });
    const facts = body.facts as { signatures: null; note?: string };
    expect(facts.signatures).toBeNull();
    expect(facts.note).toContain('not a document without signatures');
  });
});

describe('SPEC-VERIFY-EVALUATE-POLICY-007 facts.note の文は verify_signatures の note と同じ', () => {
  it('SPEC-VERIFY-EVALUATE-POLICY-007 2 つ目の署名を足した増分の途中で切れたファイルで、2 つのツールの文が同じ', async () => {
    const policy = await call('evaluate_policy', {
      filePath: files.signedThenCut,
      profile: 'general',
      responseFormat: 'json',
    });
    const signatures = await call('verify_signatures', {
      filePath: files.signedThenCut,
      responseFormat: 'json',
    });
    expect(typeof signatures.body.note).toBe('string');
    expect((policy.body.facts as { note?: string }).note).toBe(signatures.body.note);
  });
});

describe('SPEC-VERIFY-VERIFY-INTEGRITY-005 markdown の Revision history の行は、一覧に最後の追記が無い理由を scope から書く', () => {
  const historyLine = async (filePath: string): Promise<string> => {
    const { text } = await call('verify_integrity', { filePath, responseFormat: 'markdown' });
    const line = text.split('\n').find((l) => l.startsWith('- Revision history:'));
    if (line === undefined) throw new Error('no "Revision history" line in the body');
    return line;
  };

  it('SPEC-VERIFY-VERIFY-INTEGRITY-005 増分更新の途中で切れたファイル', async () => {
    const line = await historyLine(files.cutInUpdate);
    expect(line).toContain('**PARTIAL**');
    expect(line).toContain('follow the last %%EOF marker');
    expect(line).not.toContain('was unreadable');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-005 最後の startxref が読めない文書は今までどおり', async () => {
    const json = await call('verify_integrity', {
      filePath: files.startxrefUnreadable,
      responseFormat: 'json',
    });
    expect(json.body.revisionChain).toEqual({ status: 'partial', missing: ['newest'] });
    const line = await historyLine(files.startxrefUnreadable);
    expect(line).toContain('the last "startxref" was unreadable');
    expect(line).not.toContain('follow the last %%EOF marker');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-005 壊れていない文書は今までどおり', async () => {
    expect(await historyLine(files.whole)).toBe(
      '- Revision history: complete (walked back to the original revision)',
    );
  });
});
