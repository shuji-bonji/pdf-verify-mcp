/**
 * 途中で切れたファイルを「署名の無い文書」と答えない（pdf-agent-stack#79）。
 *
 * 0.43.1 は、署名フィールドの前で切れていて `startxref` の無いファイルを、相互参照表を
 * 作り直して読み、カタログの `/AcroForm /Fields [4 0 R]` が指す 4 番が無いのに、
 * `signatures: []`・`signatureCount: 0`・`levels: []`・`POL-CAUTION-UNSIGNED` と答えていた。
 * 定義されていないオブジェクトへの参照は null として読む（ISO 32000-2 §7.3.10）ので、
 * 署名を探しても見つからない —— それは「探しきれなかった」であって「無い」ではない。
 *
 * 検体は `createSignedPdf` の出力を切って作る。ツールは McpServer に登録した実物を
 * InMemoryTransport 越しに呼び、本文を見る。
 */
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { PDFDocument } from 'pdf-lib';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildServer } from '../../src/server.js';
import { createSignedPdf, createTestIdentity } from '../helpers/signed-pdf.js';

let client: Client;
const files = {
  /** 署名フィールド（4 番）の前で切れている。`startxref` も無い */
  cutBeforeField: '',
  /** 署名辞書の後、相互参照表の前で切れている */
  cutAfterSignature: '',
  /** 壊れていない署名付き */
  signed: '',
  /** 壊れていない無署名 */
  unsigned: '',
  /** 40 個の参照先が無い（上限 32 を超える） */
  manyMissing: '',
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

function cutAt(bytes: Uint8Array, marker: string): Uint8Array {
  const at = Buffer.from(bytes).indexOf(marker, 0, 'latin1');
  if (at < 0) throw new Error(`marker not found: ${marker}`);
  return bytes.slice(0, at);
}

/** カタログが 40 個の無いオブジェクトを `/Fields` で指す、`startxref` の無いファイル */
function manyMissingPdf(): Uint8Array {
  const refs = Array.from({ length: 40 }, (_, i) => `${i + 10} 0 R`).join(' ');
  const text =
    '%PDF-1.7\n' +
    `1 0 obj\n<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [${refs}] >> >>\nendobj\n` +
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n' +
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> >>\nendobj\n';
  return new Uint8Array(Buffer.from(text, 'latin1'));
}

beforeAll(async () => {
  const server = buildServer();
  client = new Client({ name: 'missing-objects-test', version: '0.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  const dir = await mkdtemp(join(tmpdir(), 'pdf-verify-missing-'));
  const signed = await createSignedPdf(await createTestIdentity());
  files.signed = join(dir, 'signed.pdf');
  await writeFile(files.signed, signed);
  files.cutBeforeField = join(dir, 'cut-before-field.pdf');
  await writeFile(files.cutBeforeField, cutAt(signed, '4 0 obj'));
  files.cutAfterSignature = join(dir, 'cut-after-signature.pdf');
  await writeFile(files.cutAfterSignature, cutAt(signed, '\nxref'));
  const doc = await PDFDocument.create();
  doc.addPage();
  files.unsigned = join(dir, 'unsigned.pdf');
  await writeFile(files.unsigned, await doc.save());
  files.manyMissing = join(dir, 'many-missing.pdf');
  await writeFile(files.manyMissing, manyMissingPdf());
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

describe('SPEC-VERIFY-COMMON-OUTPUT-004 作り直した相互参照表に無い参照先を scope に書く', () => {
  it.each(SEVEN_TOOLS)(
    'SPEC-VERIFY-COMMON-OUTPUT-004 署名フィールドの前で切れたファイル: %s の scope.missingObjects に 4',
    async (tool, extra) => {
      const { isError, body } = await call(tool, {
        filePath: files.cutBeforeField,
        responseFormat: 'json',
        ...extra,
      });
      expect(isError, JSON.stringify(body)).toBe(false);
      const scope = body.scope as { reconstructed: boolean; missingObjects: number[] };
      expect(scope.reconstructed).toBe(true);
      expect(scope.missingObjects).toContain(4);
    },
  );

  it.each(SEVEN_TOOLS)(
    'SPEC-VERIFY-COMMON-OUTPUT-004 壊れていない文書: %s の scope.missingObjects は []',
    async (tool, extra) => {
      const { isError, body } = await call(tool, {
        filePath: files.signed,
        responseFormat: 'json',
        ...extra,
      });
      expect(isError, JSON.stringify(body)).toBe(false);
      const scope = body.scope as Record<string, unknown>;
      expect(scope.missingObjects).toEqual([]);
      expect(scope).not.toHaveProperty('missingObjectsTruncated');
    },
  );

  it('SPEC-VERIFY-COMMON-OUTPUT-004 32 件を超えたら切って missingObjectsTruncated を置く', async () => {
    const { body } = await call('verify_signatures', {
      filePath: files.manyMissing,
      responseFormat: 'json',
    });
    const scope = body.scope as {
      missingObjects: number[];
      missingObjectsTruncated: { returned: number; total: number };
    };
    expect(scope.missingObjects).toEqual(Array.from({ length: 32 }, (_, i) => i + 10));
    expect(scope.missingObjectsTruncated).toEqual({ returned: 32, total: 40 });
  });

  it('SPEC-VERIFY-COMMON-OUTPUT-004 markdown でも無いオブジェクトを書く', async () => {
    const { text } = await call('verify_integrity', {
      filePath: files.cutBeforeField,
      responseFormat: 'markdown',
    });
    expect(text).toContain('missing from the rebuilt table');
  });
});

describe('SPEC-VERIFY-COMMON-OUTPUT-005 参照先が欠けて署名が見つからなかったときは、署名の数を null にする', () => {
  it('SPEC-VERIFY-COMMON-OUTPUT-005 verify_integrity の数', async () => {
    const { body } = await call('verify_integrity', {
      filePath: files.cutBeforeField,
      responseFormat: 'json',
    });
    expect(body.signatureCount).toBeNull();
    expect(body.documentTimestampCount).toBeNull();
    expect(body.signaturesWithLaterChanges).toBeNull();
    expect((body.notes as string[]).join('\n')).not.toContain('contains no signatures');
  });

  it('SPEC-VERIFY-COMMON-OUTPUT-005 evaluate_policy の facts の数', async () => {
    const { body } = await call('evaluate_policy', {
      filePath: files.cutBeforeField,
      profile: 'general',
      responseFormat: 'json',
    });
    const facts = body.facts as Record<string, unknown>;
    expect(facts.signatureCount).toBeNull();
    expect(facts.documentTimestampCount).toBeNull();
  });

  it('SPEC-VERIFY-COMMON-OUTPUT-005 壊れていない無署名の文書は今までどおり', async () => {
    const { body } = await call('verify_integrity', {
      filePath: files.unsigned,
      responseFormat: 'json',
    });
    expect(body.signatureCount).toBe(0);
    expect(body.signaturesWithLaterChanges).toEqual([]);
    expect((body.notes as string[]).join('\n')).toContain('contains no signatures');
  });
});

describe('SPEC-VERIFY-VERIFY-SIGNATURES-009 参照先が欠けて署名が見つからなかったときは、一覧を null にする', () => {
  it('SPEC-VERIFY-VERIFY-SIGNATURES-009 署名フィールドの前で切れたファイル', async () => {
    const { body } = await call('verify_signatures', {
      filePath: files.cutBeforeField,
      responseFormat: 'json',
    });
    expect(body.signatures).toBeNull();
    expect(body.note).toContain('not a document without signatures');
  });

  it('SPEC-VERIFY-VERIFY-SIGNATURES-009 markdown で No signatures と書かない', async () => {
    const { text } = await call('verify_signatures', {
      filePath: files.cutBeforeField,
      responseFormat: 'markdown',
    });
    expect(text).not.toContain('No signature');
    expect(text).toContain('not a document without signatures');
  });

  it('SPEC-VERIFY-VERIFY-SIGNATURES-009 署名辞書の後で切れたファイル', async () => {
    const { body } = await call('verify_signatures', {
      filePath: files.cutAfterSignature,
      responseFormat: 'json',
    });
    const signatures = body.signatures as Array<{ verdict: string }>;
    expect(signatures).toHaveLength(1);
    expect(signatures[0].verdict).toBe('invalid');
  });

  it('SPEC-VERIFY-VERIFY-SIGNATURES-009 壊れていない無署名の文書は []', async () => {
    const { body } = await call('verify_signatures', {
      filePath: files.unsigned,
      responseFormat: 'json',
    });
    expect(body.signatures).toEqual([]);
  });
});

describe('SPEC-VERIFY-DETECT-PADES-LEVEL-002 参照先が欠けて署名が見つからなかったときは、水準を null にする', () => {
  it('SPEC-VERIFY-DETECT-PADES-LEVEL-002 署名フィールドの前で切れたファイル', async () => {
    const { body } = await call('detect_pades_level', {
      filePath: files.cutBeforeField,
      responseFormat: 'json',
    });
    expect(body.levels).toBeNull();
    expect(typeof body.note).toBe('string');
    expect((body.note as string).length).toBeGreaterThan(0);
  });

  it('SPEC-VERIFY-DETECT-PADES-LEVEL-002 markdown で No signatures found と書かない', async () => {
    const { text } = await call('detect_pades_level', {
      filePath: files.cutBeforeField,
      responseFormat: 'markdown',
    });
    expect(text).not.toContain('No (non-timestamp) signatures found');
  });

  it('SPEC-VERIFY-DETECT-PADES-LEVEL-002 壊れていない無署名の文書は今までどおり', async () => {
    const { body } = await call('detect_pades_level', {
      filePath: files.unsigned,
      responseFormat: 'json',
    });
    expect(body.levels).toEqual([]);
  });
});

describe('SPEC-VERIFY-EVALUATE-POLICY-005 参照先が欠けて署名が見つからなかったときは、署名を探せなかった規則を発火させる', () => {
  function ruleIds(body: Body): string[] {
    return (body.firedRules as Array<{ ruleId: string }>).map((r) => r.ruleId);
  }

  it('SPEC-VERIFY-EVALUATE-POLICY-005 署名フィールドの前で切れたファイル', async () => {
    const { body } = await call('evaluate_policy', {
      filePath: files.cutBeforeField,
      profile: 'general',
      responseFormat: 'json',
    });
    expect(ruleIds(body)).not.toContain('POL-CAUTION-UNSIGNED');
    expect(ruleIds(body)).toContain('POL-REVIEW-SIGNATURES-NOT-READ');
    const rule = (body.firedRules as Array<{ ruleId: string; reason: string }>).find(
      (r) => r.ruleId === 'POL-REVIEW-SIGNATURES-NOT-READ',
    );
    expect(rule?.reason).not.toContain('encrypted');
    expect(body.verdict).toBe('human_review_required');
    const facts = body.facts as Record<string, unknown>;
    expect(facts.signatures).toBeNull();
    expect(facts.padesLevels).toBeNull();
  });

  it('SPEC-VERIFY-EVALUATE-POLICY-005 署名を要する profile でも同じ', async () => {
    const { body } = await call('evaluate_policy', {
      filePath: files.cutBeforeField,
      profile: 'contract',
      responseFormat: 'json',
    });
    expect(ruleIds(body)).not.toContain('POL-REVIEW-UNSIGNED-REQUIRED');
    expect(ruleIds(body)).toContain('POL-REVIEW-SIGNATURES-NOT-READ');
  });

  it('SPEC-VERIFY-EVALUATE-POLICY-005 壊れていない無署名の文書は今までどおり POL-CAUTION-UNSIGNED', async () => {
    const { body } = await call('evaluate_policy', {
      filePath: files.unsigned,
      profile: 'general',
      responseFormat: 'json',
    });
    expect(ruleIds(body)).toContain('POL-CAUTION-UNSIGNED');
    expect(ruleIds(body)).not.toContain('POL-REVIEW-SIGNATURES-NOT-READ');
  });
});
