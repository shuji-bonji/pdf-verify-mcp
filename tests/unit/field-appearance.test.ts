/**
 * 署名か記入をした Widget の外観から届くオブジェクトの分類（pdf-verify-mcp#99）。
 *
 * 0.50.0 のリビジョン差分は、Widget の /AP が指す外観ストリームとそのフォント記述子を、
 * どこから参照されているかを見ずに `content` にしていた。そのため DocMDP の P=2 の文書に
 * 見える署名を足すと、`violationAssessment` が `violated` になっていた。
 *
 * 検体は createSignedPdf の文書（1 = カタログ、2 = Pages、3 = Page、4 = 署名済みの署名
 * フィールドの Widget、5 = 署名、6 = ページの内容）に、appendObjectRevision で増分を足して作る。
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
const page = (annots: string, resources = '<< >>'): AppendedObject => ({
  objectNumber: 3,
  body: `${PAGE_HEAD} /Resources ${resources} /Annots ${annots} /Contents 6 0 R >>`,
});
const WIDGET_HEAD = '/Type /Annot /Subtype /Widget /F 4 /P 3 0 R';
/** 新しい署名フィールドの Widget（10）。/AP は 11、/V は 13 */
const signatureWidget = (value = '13 0 R', rect = '[72 120 300 160]'): AppendedObject => ({
  objectNumber: 10,
  body: `<< ${WIDGET_HEAD} /FT /Sig /T (Sig2) /Rect ${rect} /AP << /N 11 0 R >> /V ${value} >>`,
});
const form = (objectNumber = 11): AppendedObject => ({
  objectNumber,
  body: '<< /Type /XObject /Subtype /Form /BBox [0 0 228 40] /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Courier /FontDescriptor 12 0 R >> >> >> /Length 11 >>\nstream\n0 0 m 1 1 l\nendstream',
});
const fontDescriptor: AppendedObject = {
  objectNumber: 12,
  body: '<< /Type /FontDescriptor /FontName /Courier /Flags 35 >>',
};
/** 署名の辞書の形をしたオブジェクト（13）。暗号としては検証できない */
const signature: AppendedObject = {
  objectNumber: 13,
  body: '<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /ETSI.CAdES.detached /ByteRange [0 1 2 3] /Contents <00> >>',
};
/** 見える署名を足す増分: Widget（10）・外観（11）・フォント記述子（12）・署名（13） */
const visibleSignature = (): AppendedObject[] => [
  page('[4 0 R 10 0 R]'),
  signatureWidget(),
  form(),
  fontDescriptor,
  signature,
];
/** 署名済みの署名フィールドの Widget（4）を、外観を足して書き直す */
const signedWidgetWithAppearance: AppendedObject = {
  objectNumber: 4,
  body: '<< /Type /Annot /Subtype /Widget /FT /Sig /T (Signature1) /Rect [0 0 0 0] /F 132 /P 3 0 R /V 5 0 R /AP << /N 11 0 R >> >>',
};
/** テキストフィールドの Widget（20）。認証署名の後の増分で先に足しておく */
const textWidget = (extra = '', rect = '[72 300 300 320]'): AppendedObject => ({
  objectNumber: 20,
  body: `<< ${WIDGET_HEAD} /FT /Tx /T (name) /Rect ${rect}${extra} >>`,
});

async function analyze(pdf: Uint8Array) {
  return analyzeIntegrity(await parsePdfBytes(pdf));
}
type Report = Awaited<ReturnType<typeof analyze>>;
const lastChanges = (report: Report): RevisionObjectChange[] =>
  (report.revisions ?? []).at(-1)?.changes ?? [];
const classOf = (changes: RevisionObjectChange[], objectNumber: number) =>
  changes.find((c) => c.objectNumber === objectNumber)?.changeClass;
const certifiedAt = (permission: number) =>
  createSignedPdf(identity, { docMdpPermission: permission });

describe('署名をした署名フィールドの外観（#99）', () => {
  it.each([2, 3])(
    'SPEC-VERIFY-VERIFY-INTEGRITY-017 P=%i の文書に見える署名を足す',
    async (permission) => {
      const report = await analyze(
        appendObjectRevision(await certifiedAt(permission), { objects: visibleSignature() }),
      );
      const changes = lastChanges(report);
      expect(changes.find((c) => c.objectNumber === 11)).toMatchObject({
        changeClass: 'form-fill',
        role: 'form field appearance: external object (Form)',
      });
      expect(classOf(changes, 12)).toBe('form-fill');
      expect(report.certification?.violationAssessment).toBe('permitted');
    },
  );

  it('SPEC-VERIFY-VERIFY-INTEGRITY-017 P=1 の文書に見える署名を足すと violated のまま', async () => {
    const report = await analyze(
      appendObjectRevision(await certifiedAt(1), { objects: visibleSignature() }),
    );
    expect(report.certification?.violationAssessment).toBe('violated');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-017 空の署名フィールドに後から署名する', async () => {
    const empty = appendObjectRevision(await certifiedAt(2), {
      objects: [
        page('[4 0 R 10 0 R]'),
        {
          objectNumber: 10,
          body: `<< ${WIDGET_HEAD} /FT /Sig /T (Sig2) /Rect [72 120 300 160] >>`,
        },
      ],
    });
    const report = await analyze(
      appendObjectRevision(empty, {
        objects: [signatureWidget(), form(), fontDescriptor, signature],
      }),
    );
    const changes = lastChanges(report);
    expect(classOf(changes, 11)).toBe('form-fill');
    expect(classOf(changes, 12)).toBe('form-fill');
    expect(report.certification?.violationAssessment).toBe('permitted');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-019 署名済みの署名フィールドの外観を差し替える', async () => {
    const report = await analyze(
      appendObjectRevision(await certifiedAt(2), {
        objects: [signedWidgetWithAppearance, form(), fontDescriptor],
      }),
    );
    const changes = lastChanges(report);
    expect(classOf(changes, 11)).toBe('content');
    expect(classOf(changes, 12)).toBe('content');
    expect(report.certification?.violationAssessment).toBe('violated');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-019 署名済みの Widget と新しい署名の Widget が同じ外観を指す', async () => {
    const report = await analyze(
      appendObjectRevision(await certifiedAt(2), {
        objects: [...visibleSignature(), signedWidgetWithAppearance],
      }),
    );
    expect(classOf(lastChanges(report), 11)).toBe('content');
    expect(report.certification?.violationAssessment).toBe('violated');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-019 値が前からある署名を指す新しい署名フィールド', async () => {
    const report = await analyze(
      appendObjectRevision(await certifiedAt(2), {
        objects: [page('[4 0 R 10 0 R]'), signatureWidget('5 0 R'), form(), fontDescriptor],
      }),
    );
    expect(classOf(lastChanges(report), 11)).toBe('content');
    expect(report.certification?.violationAssessment).toBe('violated');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-019 空の署名フィールドに署名するときに Rect を変える', async () => {
    const empty = appendObjectRevision(await certifiedAt(2), {
      objects: [
        page('[4 0 R 10 0 R]'),
        {
          objectNumber: 10,
          body: `<< ${WIDGET_HEAD} /FT /Sig /T (Sig2) /Rect [72 120 300 160] >>`,
        },
      ],
    });
    const report = await analyze(
      appendObjectRevision(empty, {
        objects: [signatureWidget('13 0 R', '[0 0 612 792]'), form(), fontDescriptor, signature],
      }),
    );
    expect(classOf(lastChanges(report), 11)).toBe('content');
    expect(report.certification?.violationAssessment).toBe('violated');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-019 ページの Resources からも参照される外観', async () => {
    const report = await analyze(
      appendObjectRevision(await certifiedAt(2), {
        objects: [
          page('[4 0 R 10 0 R]', '<< /XObject << /Fm0 11 0 R >> >>'),
          signatureWidget(),
          form(),
          fontDescriptor,
          signature,
        ],
      }),
    );
    expect(classOf(lastChanges(report), 11)).toBe('content');
    expect(report.certification?.violationAssessment).toBe('violated');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-019 番号を使い回して書き直した外観ストリーム', async () => {
    const signed = appendObjectRevision(await certifiedAt(2), { objects: visibleSignature() });
    const report = await analyze(
      appendObjectRevision(signed, {
        objects: [
          {
            objectNumber: 10,
            body: `<< ${WIDGET_HEAD} /FT /Sig /T (Sig2) /Rect [72 120 300 160] /AP << /N 11 0 R >> /V 13 0 R /M (D:2026) >>`,
          },
          form(),
        ],
      }),
    );
    expect(lastChanges(report).find((c) => c.objectNumber === 11)).toMatchObject({
      change: 'modified',
      changeClass: 'content',
    });
    expect(report.certification?.violationAssessment).toBe('violated');
  });
});

describe('記入をしたフィールドの外観（#99）', () => {
  it('SPEC-VERIFY-VERIFY-INTEGRITY-018 前からあるテキストフィールドに値と外観を足す', async () => {
    const withField = appendObjectRevision(await certifiedAt(2), {
      objects: [page('[4 0 R 20 0 R]'), textWidget()],
    });
    const report = await analyze(
      appendObjectRevision(withField, {
        objects: [textWidget(' /V (shuji) /AP << /N 11 0 R >>'), form(), fontDescriptor],
      }),
    );
    const changes = lastChanges(report);
    expect(classOf(changes, 20)).toBe('form-fill');
    expect(classOf(changes, 11)).toBe('form-fill');
    expect(classOf(changes, 12)).toBe('form-fill');
    expect(report.certification?.violationAssessment).toBe('permitted');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-018 記入と一緒に Rect を変えたフィールドの外観は content', async () => {
    const withField = appendObjectRevision(await certifiedAt(2), {
      objects: [page('[4 0 R 20 0 R]'), textWidget()],
    });
    const report = await analyze(
      appendObjectRevision(withField, {
        objects: [
          textWidget(' /V (shuji) /AP << /N 11 0 R >>', '[0 0 612 792]'),
          form(),
          fontDescriptor,
        ],
      }),
    );
    expect(classOf(lastChanges(report), 11)).toBe('content');
    expect(report.certification?.violationAssessment).toBe('violated');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-018 新しく足したテキストフィールドの外観は content のまま', async () => {
    const report = await analyze(
      appendObjectRevision(await certifiedAt(2), {
        objects: [
          page('[4 0 R 20 0 R]'),
          textWidget(' /V (shuji) /AP << /N 11 0 R >>'),
          form(),
          fontDescriptor,
        ],
      }),
    );
    expect(classOf(lastChanges(report), 11)).toBe('content');
    expect(report.certification?.violationAssessment).toBe('violated');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-019 Widget を書き直さずに外観だけを足した増分は content のまま', async () => {
    const report = await analyze(
      appendObjectRevision(await certifiedAt(2), { objects: [form(), fontDescriptor] }),
    );
    expect(classOf(lastChanges(report), 11)).toBe('content');
    expect(report.certification?.violationAssessment).toBe('violated');
  });
});
