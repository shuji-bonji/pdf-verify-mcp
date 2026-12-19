/**
 * DSS から辿れるオブジェクトを検証の情報として分類する（pdf-verify-mcp#42）。
 *
 * 0.38.0 のリビジョン差分は、オブジェクト自身の /Type と鍵だけで分類していた。
 * そのため署名の後に DSS（ISO 32000-2 §12.8.4.3）を足すと、/Certs の証明書のストリーム
 * （鍵は /Length だけ）が `unknown`、/Type /VRI の辞書が `content` になり、P=2 の
 * 証明署名の文書では DSS を足しただけで `violationAssessment: violated` になっていた。
 * Table 257 の P の行は、DSS と文書タイムスタンプを足すだけの増分更新を変更と見なさない。
 *
 * 増分は appendObjectRevision で作る。カタログ（1 0 obj）を書き直して /DSS を足し、
 * DSS → /Certs の 2 本・間接の /VRI の入れ物 → /Type /VRI の辞書 → /Cert・/TS を置く。
 */
import {
  ByteCursor,
  ByteWriter,
  buildObjectStream,
  buildXrefStream,
  type CosObject,
  parseObject,
  TokenReader,
  writeIndirectObject,
  type XrefStreamEntry,
} from 'normativepdf';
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

function stream(bytes: string): string {
  return `<< /Length ${bytes.length} >>\nstream\n${bytes}\nendstream`;
}

/** 署名済み文書のカタログの本文に /DSS を足したもの */
function catalogWithDss(pdf: Uint8Array, dssRef: string): string {
  const text = Buffer.from(pdf).toString('latin1');
  const match = /1 0 obj\n(<<[\s\S]*?>>)\nendobj/.exec(text);
  if (!match) throw new Error('catalog not found');
  return match[1].replace(/>>$/, ` /DSS ${dssRef} >>`);
}

function dssObjects(pdf: Uint8Array): AppendedObject[] {
  return [
    { objectNumber: 1, body: catalogWithDss(pdf, '10 0 R') },
    { objectNumber: 10, body: '<< /Certs [ 11 0 R 12 0 R ] /VRI 13 0 R >>' },
    { objectNumber: 11, body: stream('cert-one') },
    { objectNumber: 12, body: stream('cert-two') },
    { objectNumber: 13, body: '<< /0123456789ABCDEF0123456789ABCDEF01234567 14 0 R >>' },
    { objectNumber: 14, body: '<< /Type /VRI /Cert [ 11 0 R ] /TS 15 0 R >>' },
    { objectNumber: 15, body: stream('timestamp-token') },
  ];
}

const cos = (body: string): CosObject =>
  parseObject(new TokenReader(new ByteCursor(Buffer.from(body, 'latin1'))));

/**
 * 同じ DSS を、辞書はオブジェクトストリーム（20 0 obj）に入れ、相互参照ストリーム
 * （21 0 obj）で足す。大手の署名ソフトが LTV を足すときの形。
 * ストリーム（証明書・タイムスタンプ）はオブジェクトストリームに入れられない（§7.5.7）。
 */
function appendCompressedDss(pdf: Uint8Array): Uint8Array {
  const text = Buffer.from(pdf).toString('latin1');
  const prev = Number(/startxref\s+(\d+)\s*%%EOF\s*$/.exec(text)?.[1]);
  const all = dssObjects(pdf);
  // カタログ（1）も外に置く。オブジェクトストリームの中のカタログは今も型を読めず
  // `unknown` になる（#42 の範囲外。DSS から辿れるかとは別の話）。
  const keepPlain = (o: AppendedObject) => o.body.includes('stream\n') || o.objectNumber === 1;
  const compressed = all
    .filter((o) => !keepPlain(o))
    .map((o) => ({ objectNumber: o.objectNumber, generationNumber: 0, object: cos(o.body) }));
  const plain = all.filter(keepPlain);
  const objStm = buildObjectStream(compressed);

  const out = new ByteWriter();
  out.ascii('\n');
  const entries = new Map<number, XrefStreamEntry>();
  for (const o of plain) {
    entries.set(o.objectNumber, { type: 'in-use', offset: pdf.length + out.length, generation: 0 });
    out.ascii(`${o.objectNumber} 0 obj\n${o.body}\nendobj\n`);
  }
  entries.set(20, { type: 'in-use', offset: pdf.length + out.length, generation: 0 });
  writeIndirectObject(out, 20, 0, objStm.stream);
  for (const placement of objStm.placements) {
    entries.set(placement.objectNumber, {
      type: 'compressed',
      streamObjectNumber: 20,
      indexInStream: placement.indexInStream,
    });
  }
  const xrefOffset = pdf.length + out.length;
  entries.set(21, { type: 'in-use', offset: xrefOffset, generation: 0 });
  const xref = buildXrefStream(entries, 22, cos(`<< /Root 1 0 R /Prev ${prev} >>`) as never);
  writeIndirectObject(out, 21, 0, xref.stream);
  out.ascii(`startxref\n${xrefOffset}\n%%EOF\n`);
  const tail = out.toUint8Array();
  const result = new Uint8Array(pdf.length + tail.length);
  result.set(pdf, 0);
  result.set(tail, pdf.length);
  return result;
}

function lastChanges(report: Awaited<ReturnType<typeof analyzeIntegrity>>): RevisionObjectChange[] {
  const revisions = report.revisions ?? [];
  return revisions[revisions.length - 1]?.changes ?? [];
}

describe('DSS から辿れるオブジェクトの分類（#42）', () => {
  it('SPEC-VERIFY-VERIFY-INTEGRITY-003 署名の後に足した DSS の部品はすべて signature', async () => {
    const signed = await createSignedPdf(identity);
    const report = await analyzeIntegrity(
      await parsePdfBytes(appendObjectRevision(signed, { objects: dssObjects(signed) })),
    );
    const changes = lastChanges(report).filter((c) => c.objectNumber >= 10);

    expect(changes.map((c) => c.objectNumber).sort((a, b) => a - b)).toEqual([
      10, 11, 12, 13, 14, 15,
    ]);
    for (const change of changes) {
      expect(change, `object ${change.objectNumber}`).toMatchObject({
        changeClass: 'signature',
        role: 'DSS / validation-related data',
      });
    }
    // カタログは今までどおり housekeeping
    expect(lastChanges(report).find((c) => c.objectNumber === 1)?.changeClass).toBe('housekeeping');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-003 P=2 の証明署名の文書に DSS を足しても permitted', async () => {
    const certified = await createSignedPdf(identity, { docMdpPermission: 2 });
    const report = await analyzeIntegrity(
      await parsePdfBytes(appendObjectRevision(certified, { objects: dssObjects(certified) })),
    );
    expect(report.certification?.permission).toBe(2);
    expect(report.certification?.violationAssessment).toBe('permitted');
    expect(report.certification?.violatedByLaterChanges).toBe(false);
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-003 DSS の辞書がオブジェクトストリームの中にあっても辿る', async () => {
    const certified = await createSignedPdf(identity, { docMdpPermission: 2 });
    const report = await analyzeIntegrity(await parsePdfBytes(appendCompressedDss(certified)));
    const changes = lastChanges(report).filter((c) => c.objectNumber >= 10 && c.objectNumber <= 15);

    expect(changes.map((c) => c.objectNumber).sort((a, b) => a - b)).toEqual([
      10, 11, 12, 13, 14, 15,
    ]);
    for (const change of changes) {
      expect(change, `object ${change.objectNumber}`).toMatchObject({ changeClass: 'signature' });
    }
    expect(changes.filter((c) => c.inObjectStream).map((c) => c.objectNumber)).toEqual([
      10, 13, 14,
    ]);
    expect(report.certification?.violationAssessment).toBe('permitted');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-003 DSS から参照されない Length だけのストリームは unknown のまま', async () => {
    const signed = await createSignedPdf(identity);
    const objects = [...dssObjects(signed), { objectNumber: 16, body: stream('stray') }];
    const report = await analyzeIntegrity(
      await parsePdfBytes(appendObjectRevision(signed, { objects })),
    );
    const stray = lastChanges(report).find((c) => c.objectNumber === 16);
    expect(stray?.changeClass).toBe('unknown');
    expect(stray?.role).toBe('stream (content, image or embedded data)');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-003 DSS が無ければ同じストリームも unknown のまま', async () => {
    const signed = await createSignedPdf(identity);
    const report = await analyzeIntegrity(
      await parsePdfBytes(
        appendObjectRevision(signed, { objects: [{ objectNumber: 11, body: stream('x') }] }),
      ),
    );
    expect(lastChanges(report).find((c) => c.objectNumber === 11)?.changeClass).toBe('unknown');
  });
});
