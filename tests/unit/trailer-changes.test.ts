/**
 * 増分が trailer の項目を変えたことを報告し、DocMDP の評価に入れる（pdf-verify-mcp#103）。
 *
 * 0.50.0 のリビジョン差分は、増分が書いたオブジェクトだけを並べていた。trailer はオブジェクトでは
 * ないので、/Root を文書に前からある別のカタログに向け直しただけの増分は、変更が 1 件も出ず、
 * `violationAssessment` は `indeterminate` だった。同じ増分が /Info の辞書のような許される
 * オブジェクトを 1 つ書いていると `permitted` になった。
 *
 * 検体は createSignedPdf の文書（1 = カタログ、2 = Pages、3 = Page、4 = 署名の Widget、
 * 5 = 署名、6 = ページの内容）に、appendObjectRevision で増分を足して作る。
 */
import { describe, expect, it } from 'vitest';
import { parsePdfBytes } from '../../src/services/pdf-parser.js';
import { analyzeIntegrity } from '../../src/services/verification-service.js';
import { formatIntegrityReport } from '../../src/utils/formatter.js';
import {
  appendObjectRevision,
  createSignedPdf,
  createTestIdentity,
} from '../helpers/signed-pdf.js';

const identity = await createTestIdentity();

async function analyze(pdf: Uint8Array) {
  return analyzeIntegrity(await parsePdfBytes(pdf));
}
type Report = Awaited<ReturnType<typeof analyze>>;
const lastRevision = (report: Report) => (report.revisions ?? []).at(-1);
const certifiedAt = (permission: number) =>
  createSignedPdf(identity, { docMdpPermission: permission });
/** 許される変更に見えるオブジェクト: /Info の辞書の形（housekeeping） */
const infoLike = { objectNumber: 30, body: '<< /Producer (x) /ModDate (D:20261229000000Z) >>' };
/** 別のページ木を持つカタログ（20）・Pages（21）・Page（22）を足す増分 */
const spareCatalog = [
  { objectNumber: 20, body: '<< /Type /Catalog /Pages 21 0 R >>' },
  { objectNumber: 21, body: '<< /Type /Pages /Kids [22 0 R] /Count 1 >>' },
  {
    objectNumber: 22,
    body: '<< /Type /Page /Parent 21 0 R /MediaBox [0 0 612 792] /Resources << >> /Contents 6 0 R >>',
  },
];

describe('trailer の /Root の向け直し（#103）', () => {
  it.each([2, 3])(
    'SPEC-VERIFY-VERIFY-INTEGRITY-012 P=%i の文書で、オブジェクトを書かずに Root を前からある別のオブジェクトに向け直す',
    async (permission) => {
      const report = await analyze(
        appendObjectRevision(await certifiedAt(permission), { root: 2 }),
      );
      const revision = lastRevision(report);
      expect(revision?.changes).toEqual([]);
      expect(revision?.trailerChanges).toEqual([
        {
          key: 'Root',
          before: '1 0 R',
          after: '2 0 R',
          role: expect.stringMatching(/^document catalog replaced \(changed: .*\/Pages.*\)$/),
          changeClass: 'content',
        },
      ]);
      expect(report.certification?.violationAssessment).toBe('violated');
      expect(report.certification?.assessmentReason).toContain('trailer /Root');
    },
  );

  it('SPEC-VERIFY-VERIFY-INTEGRITY-015 Root の向け直しと一緒に許されるオブジェクトを書いても violated', async () => {
    const report = await analyze(
      appendObjectRevision(await certifiedAt(2), { root: 2, objects: [infoLike] }),
    );
    expect(lastRevision(report)?.changes).toMatchObject([
      { objectNumber: 30, changeClass: 'housekeeping' },
    ]);
    expect(report.certification?.violationAssessment).toBe('violated');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-013 前の増分が足した別のカタログに向け直す', async () => {
    const withSpare = appendObjectRevision(await certifiedAt(3), { objects: spareCatalog });
    const report = await analyze(appendObjectRevision(withSpare, { root: 20 }));
    expect(lastRevision(report)?.trailerChanges).toMatchObject([
      { key: 'Root', before: '1 0 R', after: '20 0 R', changeClass: 'content' },
    ]);
    expect(report.certification?.violationAssessment).toBe('violated');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-013 項目が同じカタログに向け直したときは housekeeping', async () => {
    const certified = await certifiedAt(2);
    const body = /1 0 obj\n(<<[\s\S]*?>>)\nendobj/.exec(Buffer.from(certified).toString('latin1'));
    if (!body) throw new Error('catalog not found');
    const copied = appendObjectRevision(certified, {
      objects: [{ objectNumber: 20, body: body[1] }],
    });
    const report = await analyze(appendObjectRevision(copied, { root: 20 }));
    expect(lastRevision(report)?.trailerChanges).toEqual([
      {
        key: 'Root',
        before: '1 0 R',
        after: '20 0 R',
        role: 'document catalog replaced',
        changeClass: 'housekeeping',
      },
    ]);
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-013 向け直した先を読めないときは unknown', async () => {
    const report = await analyze(appendObjectRevision(await certifiedAt(2), { root: 40 }));
    expect(lastRevision(report)?.trailerChanges).toMatchObject([
      {
        key: 'Root',
        after: '40 0 R',
        role: 'document catalog replaced (previous revision not readable)',
        changeClass: 'unknown',
      },
    ]);
    expect(report.certification?.violationAssessment).toBe('indeterminate');
    expect(report.certification?.assessmentReason).toContain('trailer /Root');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-013 trailer に Root が無い増分は unknown', async () => {
    const report = await analyze(
      appendObjectRevision(await certifiedAt(2), { objects: [infoLike], trailer: { Root: null } }),
    );
    expect(lastRevision(report)?.trailerChanges).toEqual([
      {
        key: 'Root',
        before: '1 0 R',
        after: null,
        role: 'document catalog (no /Root in the trailer of this revision)',
        changeClass: 'unknown',
      },
    ]);
    expect(report.certification?.violationAssessment).toBe('indeterminate');
  });
});

describe('trailer の /Info・/Encrypt（#103）', () => {
  it('SPEC-VERIFY-VERIFY-INTEGRITY-014 Info を足した増分は housekeeping で、permitted のまま', async () => {
    const report = await analyze(
      appendObjectRevision(await certifiedAt(2), {
        objects: [infoLike],
        trailer: { Info: '30 0 R' },
      }),
    );
    expect(lastRevision(report)?.trailerChanges).toEqual([
      {
        key: 'Info',
        before: null,
        after: '30 0 R',
        role: 'document information dictionary',
        changeClass: 'housekeeping',
      },
    ]);
    expect(report.certification?.violationAssessment).toBe('permitted');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-015 オブジェクトを書かずに Info だけを向け直した増分は permitted', async () => {
    const report = await analyze(
      appendObjectRevision(await certifiedAt(2), { trailer: { Info: '6 0 R' } }),
    );
    expect(lastRevision(report)?.changes).toEqual([]);
    expect(report.certification?.violationAssessment).toBe('permitted');
  });

  it.each([2, 3])(
    'SPEC-VERIFY-VERIFY-INTEGRITY-014 P=%i の文書の trailer に Encrypt を足すと content',
    async (permission) => {
      const report = await analyze(
        appendObjectRevision(await certifiedAt(permission), {
          objects: [infoLike],
          trailer: { Encrypt: '<< /Filter /Standard /V 1 /R 2 >>' },
        }),
      );
      expect(lastRevision(report)?.trailerChanges).toEqual([
        {
          key: 'Encrypt',
          before: null,
          after: 'direct object',
          role: 'encryption dictionary',
          changeClass: 'content',
        },
      ]);
      // 暗号化の辞書が足された文書は鍵を導けず、署名を読めないので、DocMDP の評価は出ない。
      expect(report.certification).toBeNull();
    },
  );
});

describe('trailer が変わっていない増分（#103）', () => {
  it('SPEC-VERIFY-VERIFY-INTEGRITY-012 最初の版は null、trailer が同じ増分は空の配列', async () => {
    const report = await analyze(
      appendObjectRevision(await certifiedAt(2), { objects: [infoLike] }),
    );
    expect(report.revisions?.[0]?.trailerChanges).toBeNull();
    expect(lastRevision(report)?.trailerChanges).toEqual([]);
    expect(report.certification?.violationAssessment).toBe('permitted');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-015 オブジェクトも trailer も変わっていない増分は indeterminate のまま', async () => {
    const report = await analyze(appendObjectRevision(await certifiedAt(2)));
    expect(report.certification?.violationAssessment).toBe('indeterminate');
    expect(report.certification?.assessmentReason).toBe(
      'bytes were appended after the certified range but no changed object could be listed',
    );
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-016 markdown に trailer の変化を 1 行で書く', async () => {
    const report = await analyze(appendObjectRevision(await certifiedAt(2), { root: 2 }));
    const markdown = formatIntegrityReport(report);
    expect(markdown).toMatch(
      /^- trailer \/Root: 1 0 R → 2 0 R — document catalog replaced \(changed: /m,
    );
  });
});
