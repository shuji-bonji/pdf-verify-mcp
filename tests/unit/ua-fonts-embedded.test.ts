/**
 * native の PDF/UA の判定にフォントの埋め込みの規則が無かった（pdf-verify-mcp#58）。
 *
 * writer が「PDF/UA-1 (7.21.4.1) requires all fonts to be embedded」と警告した出力でも、
 * native の PDF/UA は違反 0 件を返していた。PDF/A の `fonts-embedded` と同じ判定
 * （描画モード 3 以外で文字を出したフォントに、埋め込まれたフォントプログラムがあるか）を
 * `ua-fonts-embedded`（ISO 14289-1 §7.21.4.1）として足す。
 *
 * 検体は buildUaPdf の適合文書に、フォント辞書と内容ストリームを足して作る。
 * 埋め込みの有無は FontDescriptor の FontFile2 の有無で作る（判定はキーの有無だけを見る）。
 */
import { PDFDocument, PDFName, type PDFRef } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { ValidationEngine } from '../../src/constants.js';
import { validateConformance } from '../../src/services/conformance-validation.js';
import { parsePdfBytes } from '../../src/services/pdf-parser.js';
import { buildUaPdf } from '../helpers/ua-pdf.js';

interface FontFixture {
  /** フォントプログラムを埋め込むか（FontDescriptor に FontFile2 を置く） */
  embedded: boolean;
  /** 内容ストリームで使う描画モード（Tr）。null なら内容ストリームでフォントを使わない */
  renderMode: number | null;
  baseFont?: string;
  /** XMP の pdfuaid:part（既定は buildUaPdf の "1"） */
  pdfuaPart?: string;
}

async function buildWithFont(fixture: FontFixture): Promise<Uint8Array> {
  const doc = await PDFDocument.load(
    await buildUaPdf(fixture.pdfuaPart ? { pdfuaPart: fixture.pdfuaPart } : {}),
  );
  const { context } = doc;
  const baseFont = fixture.baseFont ?? 'Helvetica';

  let descriptor: PDFRef | undefined;
  if (fixture.embedded) {
    const program = context.register(context.stream(new Uint8Array([0, 1, 0, 0])));
    descriptor = context.register(
      context.obj({
        Type: 'FontDescriptor',
        FontName: baseFont,
        Flags: 32,
        FontBBox: [0, 0, 1000, 1000],
        ItalicAngle: 0,
        Ascent: 800,
        Descent: -200,
        CapHeight: 700,
        StemV: 80,
        FontFile2: program,
      }),
    );
  }
  const font = context.register(
    context.obj({
      Type: 'Font',
      Subtype: 'TrueType',
      BaseFont: baseFont,
      ...(descriptor ? { FontDescriptor: descriptor } : {}),
    }),
  );

  const page = doc.getPage(0);
  page.node.set(PDFName.of('Resources'), context.obj({ Font: { F1: font } }));
  if (fixture.renderMode !== null) {
    const ops = `/P <</MCID 0>> BDC BT /F1 12 Tf ${fixture.renderMode} Tr 20 300 Td (Hello) Tj ET EMC`;
    page.node.set(PDFName.of('Contents'), context.register(context.stream(ops)));
  }
  return doc.save({ useObjectStreams: false });
}

async function validate(bytes: Uint8Array, flavour = 'pdfua-1') {
  const parsed = await parsePdfBytes(bytes);
  return validateConformance(parsed, '', { engine: ValidationEngine.NATIVE, flavour });
}

describe('ua-fonts-embedded（ISO 14289-1 §7.21.4.1・#58）', () => {
  it('SPEC-VERIFY-VALIDATE-CONFORMANCE-017 埋め込まれていないフォントで描いた文書は error の違反', async () => {
    const report = await validate(await buildWithFont({ embedded: false, renderMode: 0 }));
    const violation = report.violations.find((v) => v.ruleId === 'ua-fonts-embedded');

    expect(violation).toBeDefined();
    expect(violation?.clause).toBe('ISO 14289-1, 7.21.4.1');
    expect(violation?.severity).toBe('error');
    expect(violation?.detail).toContain('Helvetica');
    expect(report.compliant).toBe(false);
  });

  it('SPEC-VERIFY-VALIDATE-CONFORMANCE-017 フォントがすべて埋め込まれていれば違反にしない', async () => {
    const report = await validate(await buildWithFont({ embedded: true, renderMode: 0 }));
    expect(report.violations.map((v) => v.ruleId)).not.toContain('ua-fonts-embedded');
    expect(report.compliant).toBeNull();
  });

  it('SPEC-VERIFY-VALIDATE-CONFORMANCE-017 描画モード 3 だけで使うフォントは違反にしない', async () => {
    const report = await validate(await buildWithFont({ embedded: false, renderMode: 3 }));
    expect(report.violations.map((v) => v.ruleId)).not.toContain('ua-fonts-embedded');
  });

  it('SPEC-VERIFY-VALIDATE-CONFORMANCE-017 置いてあるだけで使っていないフォントは違反にしない', async () => {
    const report = await validate(await buildWithFont({ embedded: false, renderMode: null }));
    expect(report.violations.map((v) => v.ruleId)).not.toContain('ua-fonts-embedded');
  });

  it('SPEC-VERIFY-VALIDATE-CONFORMANCE-017 規則は pdfua-1 の判定で走り、数に入る', async () => {
    const report = await validate(await buildWithFont({ embedded: true, renderMode: 0 }));
    expect(report.checkedRules).toBe(13);
  });

  it('SPEC-VERIFY-VALIDATE-CONFORMANCE-019 PDF/UA-1 の違反の clause は変えない', async () => {
    const report = await validate(await buildWithFont({ embedded: false, renderMode: 0 }));
    const clauses = report.violations
      .filter((v) => v.ruleId === 'ua-fonts-embedded')
      .map((v) => v.clause);
    expect(clauses).toEqual(['ISO 14289-1, 7.21.4.1']);
  });
});

describe('ua-fonts-embedded を PDF/UA-2 にも当てる（ISO 14289-2 §8.4.5.5.1）', () => {
  it('SPEC-VERIFY-VALIDATE-CONFORMANCE-019 PDF/UA-2 で埋め込まれていないフォントで描いた文書', async () => {
    const report = await validate(
      await buildWithFont({ embedded: false, renderMode: 0, pdfuaPart: '2' }),
      'pdfua-2',
    );
    const violation = report.violations.find((v) => v.ruleId === 'ua-fonts-embedded');
    expect(violation).toBeDefined();
    expect(violation?.clause).toBe('ISO 14289-2, 8.4.5.5.1');
    expect(violation?.severity).toBe('error');
    expect(violation?.detail).toContain('Helvetica');
    expect(report.compliant).toBe(false);
  });

  it('SPEC-VERIFY-VALIDATE-CONFORMANCE-019 PDF/UA-2 でフォントがすべて埋め込まれている文書', async () => {
    const report = await validate(
      await buildWithFont({ embedded: true, renderMode: 0, pdfuaPart: '2' }),
      'pdfua-2',
    );
    expect(report.violations.map((v) => v.ruleId)).not.toContain('ua-fonts-embedded');
  });

  it('SPEC-VERIFY-VALIDATE-CONFORMANCE-019 PDF/UA-2 でも描画モード 3 だけのフォントは違反にしない', async () => {
    const report = await validate(
      await buildWithFont({ embedded: false, renderMode: 3, pdfuaPart: '2' }),
      'pdfua-2',
    );
    expect(report.violations.map((v) => v.ruleId)).not.toContain('ua-fonts-embedded');
  });
});
