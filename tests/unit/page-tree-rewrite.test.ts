/**
 * ページ・ページツリーの節点・カタログの書き直しを、何が変わったかで分類する（pdf-verify-mcp#100）。
 *
 * 0.49.0 のリビジョン差分は、/Type が Page・Pages・Catalog のオブジェクトを、書き直しの中身を
 * 見ずに `housekeeping` にしていた。そのため DocMDP の P=2・P=3 の文書で、ページの /Contents や
 * /Resources を前からある別のオブジェクトに向け直しても、`violationAssessment` が `permitted`
 * になっていた。
 *
 * 検体は createSignedPdf の文書（1 = カタログ、2 = Pages、3 = Page、4 = 署名の Widget、
 * 5 = 署名、6 = ページの内容）に、appendObjectRevision で増分を足して作る。
 */
import { describe, expect, it } from 'vitest';
import { parsePdfBytes } from '../../src/services/pdf-parser.js';
import { analyzeIntegrity } from '../../src/services/verification-service.js';
import type { RevisionObjectChange } from '../../src/types.js';
import {
  type AppendedObject,
  appendObjectRevision,
  createSignedPdf,
  createTestIdentity,
} from '../helpers/signed-pdf.js';

const identity = await createTestIdentity();

/** 書き直す前のページ（3 0 obj）の項目 */
const PAGE = {
  Type: '/Page',
  Parent: '2 0 R',
  MediaBox: '[0 0 612 792]',
  Resources: '<< >>',
  Annots: '[4 0 R]',
  Contents: '6 0 R',
} as const;
const dict = (entries: Record<string, string>) =>
  `<< ${Object.entries(entries)
    .map(([key, value]) => `/${key} ${value}`)
    .join(' ')} >>`;
const page = (overrides: Record<string, string>): AppendedObject => ({
  objectNumber: 3,
  body: dict({ ...PAGE, ...overrides }),
});
const pages = (overrides: Record<string, string>): AppendedObject => ({
  objectNumber: 2,
  body: dict({ Type: '/Pages', Kids: '[3 0 R]', Count: '1', ...overrides }),
});
/** 書き直す前のカタログ（1 0 obj）の本文を読み、項目を足すか置き換える */
function catalog(
  pdf: Uint8Array,
  edit: (body: string) => string,
  objectNumber = 1,
): AppendedObject {
  const match = /1 0 obj\n(<<[\s\S]*?>>)\nendobj/.exec(Buffer.from(pdf).toString('latin1'));
  if (!match) throw new Error('catalog not found');
  return { objectNumber, body: edit(match[1]) };
}
const withEntry = (entry: string) => (body: string) => body.replace(/>>$/, ` ${entry} >>`);
const annotation: AppendedObject = {
  objectNumber: 10,
  body: '<< /Type /Annot /Subtype /Text /Rect [50 700 70 720] /Contents (note) /P 3 0 R >>',
};

async function analyze(pdf: Uint8Array) {
  return analyzeIntegrity(await parsePdfBytes(pdf));
}
type Report = Awaited<ReturnType<typeof analyze>>;
function lastChange(report: Report, objectNumber: number): RevisionObjectChange | undefined {
  const revisions = report.revisions ?? [];
  return revisions[revisions.length - 1]?.changes?.find((c) => c.objectNumber === objectNumber);
}
const certifiedAt = (permission: number) =>
  createSignedPdf(identity, { docMdpPermission: permission });

describe('ページの辞書の書き直し（#100）', () => {
  it.each([2, 3])(
    'SPEC-VERIFY-VERIFY-INTEGRITY-009 P=%i の文書で Contents と Resources を前からあるオブジェクトに向け直す',
    async (permission) => {
      const certified = await certifiedAt(permission);
      const report = await analyze(
        appendObjectRevision(certified, {
          objects: [
            page({ Resources: '<< /XObject << /Fm0 6 0 R >> >>', Contents: '[6 0 R 6 0 R]' }),
          ],
        }),
      );
      expect(lastChange(report, 3)).toMatchObject({
        changeClass: 'content',
        role: 'page object (changed: /Contents, /Resources)',
      });
      expect(report.certification?.violationAssessment).toBe('violated');
    },
  );

  it.each([
    ['MediaBox', '[0 0 300 300]'],
    ['CropBox', '[0 0 300 300]'],
    ['Rotate', '90'],
    ['UserUnit', '2'],
    ['Parent', '7 0 R'],
  ])('SPEC-VERIFY-VERIFY-INTEGRITY-009 ページの %s を変える', async (key, value) => {
    const report = await analyze(
      appendObjectRevision(await certifiedAt(3), { objects: [page({ [key]: value })] }),
    );
    expect(lastChange(report, 3)).toMatchObject({
      changeClass: 'content',
      role: `page object (changed: /${key})`,
    });
    expect(report.certification?.violationAssessment).toBe('violated');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-009 Annots と Tabs だけが変わったページは housekeeping', async () => {
    const report = await analyze(
      appendObjectRevision(await certifiedAt(3), {
        objects: [page({ Annots: '[4 0 R 10 0 R]', Tabs: '/S' }), annotation],
      }),
    );
    expect(lastChange(report, 3)).toMatchObject({
      changeClass: 'housekeeping',
      role: 'page object',
    });
    expect(report.certification?.violationAssessment).toBe('permitted');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-009 書き方だけが違う同じ中身のページは housekeeping', async () => {
    const report = await analyze(
      appendObjectRevision(await certifiedAt(3), {
        objects: [
          {
            objectNumber: 3,
            body: '<</Contents 6 0 R/Annots[4 0 R]/Resources<<>>/MediaBox[0 0 612.0 792]/Parent 2 0 R/Type/Page>>',
          },
        ],
      }),
    );
    expect(lastChange(report, 3)?.changeClass).toBe('housekeeping');
    expect(report.certification?.violationAssessment).toBe('permitted');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-009 前の版のページを読めないときは unknown', async () => {
    // 30 0 obj は、最初の増分では辞書が閉じていない。次の増分で書き直す。
    const broken = appendObjectRevision(await certifiedAt(3), {
      objects: [{ objectNumber: 30, body: '<< /Type /Page /MediaBox [0 0' }],
    });
    const report = await analyze(
      appendObjectRevision(broken, {
        objects: [{ objectNumber: 30, body: '<< /Type /Page /MediaBox [0 0 10 10] >>' }],
      }),
    );
    expect(lastChange(report, 30)).toMatchObject({
      changeClass: 'unknown',
      role: 'page object (previous revision not readable)',
    });
    expect(report.certification?.violationAssessment).not.toBe('permitted');
  });
});

describe('ページツリーの節点の書き直し（#100）', () => {
  it('SPEC-VERIFY-VERIFY-INTEGRITY-010 継承される Rotate を親の節点に足す', async () => {
    const report = await analyze(
      appendObjectRevision(await certifiedAt(3), { objects: [pages({ Rotate: '90' })] }),
    );
    expect(lastChange(report, 2)).toMatchObject({
      changeClass: 'content',
      role: 'page tree node (changed: /Rotate)',
    });
    expect(report.certification?.violationAssessment).toBe('violated');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-010 Kids と Count だけが変わった節点と、足されたページは unknown', async () => {
    const report = await analyze(
      appendObjectRevision(await certifiedAt(3), {
        objects: [
          pages({ Kids: '[3 0 R 20 0 R]', Count: '2' }),
          { objectNumber: 20, body: dict({ ...PAGE, Annots: '[]' }) },
        ],
      }),
    );
    expect(lastChange(report, 2)).toMatchObject({
      changeClass: 'unknown',
      role: 'page tree node (changed: /Count, /Kids)',
    });
    expect(lastChange(report, 20)).toMatchObject({
      changeClass: 'unknown',
      role: 'page object (added: a page template instance or a new page)',
    });
    expect(report.certification?.violationAssessment).toBe('indeterminate');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-010 中身が変わっていない節点は housekeeping', async () => {
    const report = await analyze(
      appendObjectRevision(await certifiedAt(3), { objects: [pages({})] }),
    );
    expect(lastChange(report, 2)?.changeClass).toBe('housekeeping');
    expect(report.certification?.violationAssessment).toBe('permitted');
  });
});

describe('カタログの書き直し（#100）', () => {
  it.each([
    ['Pages', (body: string) => body.replace('/Pages 2 0 R', '/Pages 7 0 R')],
    ['OpenAction', withEntry('/OpenAction << /S /JavaScript /JS (app.alert(1)) >>')],
    ['OCProperties', withEntry('/OCProperties << /OCGs [] /D << >> >>')],
    ['Perms', (body: string) => body.replace(/ \/Perms << \/DocMDP 5 0 R >>/, '')],
  ])('SPEC-VERIFY-VERIFY-INTEGRITY-011 カタログの %s を変える', async (key, edit) => {
    const certified = await certifiedAt(3);
    const report = await analyze(
      appendObjectRevision(certified, { objects: [catalog(certified, edit)] }),
    );
    expect(lastChange(report, 1)).toMatchObject({
      changeClass: 'content',
      role: `document catalog (changed: /${key})`,
    });
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-011 OpenAction を足したカタログは violated', async () => {
    const certified = await certifiedAt(2);
    const report = await analyze(
      appendObjectRevision(certified, {
        objects: [catalog(certified, withEntry('/OpenAction [3 0 R /Fit]'))],
      }),
    );
    expect(report.certification?.violationAssessment).toBe('violated');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-011 AcroForm・DSS・Extensions・Version・Metadata だけが変わったカタログは housekeeping', async () => {
    const certified = await certifiedAt(2);
    const edit = (body: string) =>
      withEntry(
        '/DSS << >> /Extensions << /ESIC << /BaseVersion /1.7 /ExtensionLevel 5 >> >> /Version /1.7',
      )(body.replace('/SigFlags 3', '/SigFlags 3 /DA (/Helv 0 Tf 0 g)'));
    const report = await analyze(
      appendObjectRevision(certified, { objects: [catalog(certified, edit)] }),
    );
    expect(lastChange(report, 1)).toMatchObject({
      changeClass: 'housekeeping',
      role: 'document catalog',
    });
    expect(report.certification?.violationAssessment).toBe('permitted');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-011 trailer の Root を新しいカタログに向け直す', async () => {
    const certified = await certifiedAt(3);
    const report = await analyze(
      appendObjectRevision(certified, {
        objects: [catalog(certified, withEntry('/PageMode /FullScreen'), 40)],
        root: 40,
      }),
    );
    expect(lastChange(report, 40)).toMatchObject({
      change: 'added',
      changeClass: 'content',
      role: 'document catalog (changed: /PageMode)',
    });
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-011 証明署名を足す増分が Perms を足したカタログは housekeeping', async () => {
    // 署名の無い版に、カタログへ /Perms を足す増分を重ねる（証明署名を足す書き手と同じ変更）
    const certified = await certifiedAt(3);
    const withoutPerms = appendObjectRevision(certified, {
      objects: [catalog(certified, (body) => body.replace(/ \/Perms << \/DocMDP 5 0 R >>/, ''))],
    });
    const report = await analyze(
      appendObjectRevision(withoutPerms, { objects: [catalog(certified, (body) => body)] }),
    );
    expect(lastChange(report, 1)?.changeClass).toBe('housekeeping');
  });
});
