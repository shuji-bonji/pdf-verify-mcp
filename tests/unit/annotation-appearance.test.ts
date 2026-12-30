/**
 * 注釈の /AP から届くオブジェクトを、注釈の変更として分類する（pdf-verify-mcp#96）。
 *
 * 0.48.1 のリビジョン差分は、外観ストリーム（/AP /N が指す /Type /XObject /Subtype /Form）と
 * その /Resources のフォントを、どこから参照されているかを見ずに `content` にしていた。
 * そのため DocMDP の P=3（注釈の作成・削除・変更を許す。ISO 32000-2 Table 257）の文書に
 * 外観ストリーム付きの注釈を足すと、`violationAssessment` が `violated` になっていた。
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

const PAGE_HEAD = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792]';
/** ページ（3 0 obj）を、/Annots に注釈 10 を足して書き直す。resources は /Resources の値 */
const page = (resources = '<< >>', annots = '[4 0 R 10 0 R]'): AppendedObject => ({
  objectNumber: 3,
  body: `${PAGE_HEAD} /Resources ${resources} /Annots ${annots} /Contents 6 0 R >>`,
});
const annotation = (subtype = 'Text', extra = ''): AppendedObject => ({
  objectNumber: 10,
  body: `<< /Type /Annot /Subtype /${subtype} /Rect [50 700 70 720] /Contents (note) /P 3 0 R /AP << /N 11 0 R >>${extra} >>`,
});
const FORM_DICT =
  '/Type /XObject /Subtype /Form /BBox [0 0 20 20] /Resources << /Font << /F1 12 0 R >> >>';
const form = (content = 'q 1 0 0 rg 0 0 20 20 re f Q'): AppendedObject => ({
  objectNumber: 11,
  body: `<< ${FORM_DICT} /Length ${content.length} >>\nstream\n${content}\nendstream`,
});
const font: AppendedObject = {
  objectNumber: 12,
  body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
};
/** 外観ストリーム（11）とフォント（12）を持つ Text 注釈（10）を足す増分 */
const annotationWithAppearance = (): AppendedObject[] => [page(), annotation(), form(), font];

async function analyze(pdf: Uint8Array) {
  return analyzeIntegrity(await parsePdfBytes(pdf));
}
type Report = Awaited<ReturnType<typeof analyze>>;

function changesOf(report: Report, revisionFromEnd = 0): RevisionObjectChange[] {
  const revisions = report.revisions ?? [];
  return revisions[revisions.length - 1 - revisionFromEnd]?.changes ?? [];
}
const classOf = (changes: RevisionObjectChange[], objectNumber: number) =>
  changes.find((c) => c.objectNumber === objectNumber)?.changeClass;

describe('注釈の外観から届くオブジェクトの分類（#96）', () => {
  it('SPEC-VERIFY-VERIFY-INTEGRITY-006 P=3 の文書に外観ストリーム付きの注釈を足す', async () => {
    const certified = await createSignedPdf(identity, { docMdpPermission: 3 });
    const report = await analyze(
      appendObjectRevision(certified, { objects: annotationWithAppearance() }),
    );
    const changes = changesOf(report);

    expect(classOf(changes, 10)).toBe('annotation');
    expect(changes.find((c) => c.objectNumber === 11)).toMatchObject({
      type: 'XObject',
      subtype: 'Form',
      changeClass: 'annotation',
      role: 'annotation appearance: external object (Form)',
    });
    expect(changes.find((c) => c.objectNumber === 12)).toMatchObject({
      changeClass: 'annotation',
      role: 'annotation appearance: font',
    });
    expect(classOf(changes, 3)).toBe('housekeeping');
    expect(report.certification?.violationAssessment).toBe('permitted');
    expect(report.certification?.violatedByLaterChanges).toBe(false);
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-006 Type の無い外観ストリーム', async () => {
    const certified = await createSignedPdf(identity, { docMdpPermission: 3 });
    const bare: AppendedObject = {
      objectNumber: 11,
      body: '<< /Length 3 >>\nstream\nq Q\nendstream',
    };
    const report = await analyze(
      appendObjectRevision(certified, { objects: [page(), annotation(), bare] }),
    );
    expect(changesOf(report).find((c) => c.objectNumber === 11)).toMatchObject({
      type: null,
      changeClass: 'annotation',
    });
    expect(report.certification?.violationAssessment).toBe('permitted');
  });

  it.each([1, 2])(
    'SPEC-VERIFY-VERIFY-INTEGRITY-006 P=%i の文書に同じ注釈を足すと violated のまま',
    async (permission) => {
      const certified = await createSignedPdf(identity, { docMdpPermission: permission });
      const report = await analyze(
        appendObjectRevision(certified, { objects: annotationWithAppearance() }),
      );
      expect(report.certification?.permission).toBe(permission);
      expect(report.certification?.violationAssessment).toBe('violated');
    },
  );

  it('SPEC-VERIFY-VERIFY-INTEGRITY-007 同じ増分でページの Resources からも参照される Form は content のまま', async () => {
    const certified = await createSignedPdf(identity, { docMdpPermission: 3 });
    const report = await analyze(
      appendObjectRevision(certified, {
        objects: [page('<< /XObject << /Fm0 11 0 R >> >>'), annotation(), form(), font],
      }),
    );
    const changes = changesOf(report);
    expect(changes.find((c) => c.objectNumber === 11)).toMatchObject({
      changeClass: 'content',
      role: 'external object (Form)',
    });
    // Form の /Resources のフォントも、ページの内容から届く
    expect(classOf(changes, 12)).toBe('content');
    expect(report.certification?.violationAssessment).toBe('violated');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-007 後の増分でページの Resources から参照されるようになった Form は content', async () => {
    const certified = await createSignedPdf(identity, { docMdpPermission: 3 });
    const withAnnotation = appendObjectRevision(certified, { objects: annotationWithAppearance() });
    const rewired = appendObjectRevision(withAnnotation, {
      objects: [page('<< /XObject << /Fm0 11 0 R >> >>')],
    });
    const report = await analyze(rewired);
    // 注釈を足した増分（最後から 2 番目）の Form
    expect(classOf(changesOf(report, 1), 11)).toBe('content');
    expect(report.certification?.violationAssessment).toBe('violated');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-007 ページの内容の側を最後まで読めないときは unknown', async () => {
    const certified = await createSignedPdf(identity, { docMdpPermission: 3 });
    const report = await analyze(
      appendObjectRevision(certified, {
        objects: [
          page('20 0 R'),
          annotation(),
          form(),
          font,
          // 相互参照表にはあるが、オブジェクトとして読めない
          { objectNumber: 20, body: '<< /XObject << /Fm0' },
        ],
      }),
    );
    expect(changesOf(report).find((c) => c.objectNumber === 11)).toMatchObject({
      changeClass: 'unknown',
      role: 'annotation appearance (use by page content not determined)',
    });
    expect(report.certification?.violationAssessment).not.toBe('permitted');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-008 書き直されていない注釈の外観ストリームだけを書き直すと content', async () => {
    const certified = await createSignedPdf(identity, { docMdpPermission: 3 });
    const withAnnotation = appendObjectRevision(certified, { objects: annotationWithAppearance() });
    const report = await analyze(
      appendObjectRevision(withAnnotation, { objects: [form('q 0 0 1 rg 0 0 20 20 re f Q')] }),
    );
    expect(changesOf(report).find((c) => c.objectNumber === 11)).toMatchObject({
      change: 'modified',
      changeClass: 'content',
    });
    expect(report.certification?.violationAssessment).toBe('violated');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-008 どの注釈からも参照されない Form は content', async () => {
    const certified = await createSignedPdf(identity, { docMdpPermission: 3 });
    const report = await analyze(appendObjectRevision(certified, { objects: [form(), font] }));
    expect(classOf(changesOf(report), 11)).toBe('content');
    expect(report.certification?.violationAssessment).toBe('violated');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-008 Widget の外観ストリームは content のまま', async () => {
    const certified = await createSignedPdf(identity, { docMdpPermission: 3 });
    const report = await analyze(
      appendObjectRevision(certified, {
        objects: [page(), annotation('Widget', ' /FT /Tx /T (name)'), form(), font],
      }),
    );
    const changes = changesOf(report);
    expect(classOf(changes, 10)).toBe('form-fill');
    expect(classOf(changes, 11)).toBe('content');
  });

  it('足した注釈だけを指す構造要素と OBJR は annotation（021 で変わった。前は content）', async () => {
    // タグ付きの文書に注釈を足す書き手は、Annot の構造要素と OBJR も足す（pdf-writer-mcp#106）。
    // 0.52.1 までは構造木の 2 つが content で、評価は violated だった。
    // SPEC-VERIFY-VERIFY-INTEGRITY-021 で annotation になった（tests/unit/annotation-structure.test.ts）。
    const certified = await createSignedPdf(identity, { docMdpPermission: 3 });
    const report = await analyze(
      appendObjectRevision(certified, {
        objects: [
          page(),
          annotation('Text', ' /StructParent 1'),
          form(),
          font,
          { objectNumber: 13, body: '<< /Type /StructElem /S /Annot /Pg 3 0 R /K 14 0 R >>' },
          { objectNumber: 14, body: '<< /Type /OBJR /Obj 10 0 R /Pg 3 0 R >>' },
        ],
      }),
    );
    const changes = changesOf(report);
    expect(classOf(changes, 11)).toBe('annotation');
    expect(classOf(changes, 13)).toBe('annotation');
    expect(classOf(changes, 14)).toBe('annotation');
    expect(report.certification?.violationAssessment).toBe('permitted');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-008 外観から届く構造要素は content のまま', async () => {
    const certified = await createSignedPdf(identity, { docMdpPermission: 3 });
    const withStruct: AppendedObject = {
      objectNumber: 11,
      body: '<< /Type /XObject /Subtype /Form /BBox [0 0 20 20] /Resources << /X 13 0 R >> /Length 3 >>\nstream\nq Q\nendstream',
    };
    const report = await analyze(
      appendObjectRevision(certified, {
        objects: [
          page(),
          annotation(),
          withStruct,
          { objectNumber: 13, body: '<< /Type /StructElem /S /P >>' },
        ],
      }),
    );
    expect(classOf(changesOf(report), 13)).toBe('content');
    expect(report.certification?.violationAssessment).toBe('violated');
  });
});
