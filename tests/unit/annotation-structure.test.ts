/**
 * 足した注釈に伴う構造木の追加を、注釈の変更として分類する（pdf-writer-mcp#106）。
 *
 * タグ付きの文書に注釈を足す書き手は、注釈を構造木にも載せる（Annot の構造要素、OBJR、
 * 親の /K、親ツリー、/ParentTreeNextKey）。0.52.1 のリビジョン差分はこれらを `content` か
 * `unknown` にしていたので、DocMDP の P=3 の文書への注釈の追加が `violated` になっていた。
 * ISO 32000-2 Table 257 は構造木に触れていない。ここで固定するのは pdf-verify-mcp の読み方である。
 *
 * 検体は createSignedPdf の `tagged: true` の文書（1 = カタログ、3 = Page、4 = 署名の Widget、
 * 7 = 構造木の根、8 = Document、9 = 親ツリー、10 = P）に、appendObjectRevision で増分を足して作る。
 * 足すのは 20 = Text 注釈、21 = Annot の構造要素、22 = OBJR。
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

const obj = (objectNumber: number, body: string): AppendedObject => ({ objectNumber, body });

/** ページ（3）。/Annots に注釈 20 を足す */
const page = obj(
  3,
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> /Annots [4 0 R 20 0 R] /Contents 6 0 R /StructParents 0 /Tabs /S >>',
);
const annotation = obj(
  20,
  '<< /Type /Annot /Subtype /Text /Rect [50 700 70 720] /Contents (note) /P 3 0 R /StructParent 1 >>',
);
/** Annot の構造要素（21）。/K は OBJR（22）だけ */
const annotElement = (kids = '22 0 R') =>
  obj(21, `<< /Type /StructElem /S /Annot /P 8 0 R /Pg 3 0 R /K ${kids} >>`);
const objr = (target = 20) => obj(22, `<< /Type /OBJR /Obj ${target} 0 R /Pg 3 0 R >>`);
/** Document（8）。/K に 21 が増える */
const documentElement = (extra = '', kids = '[10 0 R 21 0 R]') =>
  obj(8, `<< /Type /StructElem /S /Document /P 7 0 R /K ${kids}${extra} >>`);
/** 構造木の根（7）。/ParentTreeNextKey が 2 に進む */
const structRoot = (extra = '') =>
  obj(7, `<< /Type /StructTreeRoot /K 8 0 R /ParentTree 9 0 R /ParentTreeNextKey 2${extra} >>`);
/** 親ツリー（9）。鍵 1 に 21 が増える */
const parentTree = (nums = '[0 [10 0 R] 1 21 0 R]') => obj(9, `<< /Nums ${nums} >>`);

/** writer の add_annotation がタグ付きの文書に書くのと同じ形の増分 */
const taggedAnnotation = (): AppendedObject[] => [
  page,
  annotation,
  annotElement(),
  objr(),
  documentElement(),
  structRoot(),
  parentTree(),
];
/** `objects` のうち、同じ番号のものを `replacements` で置き換える */
const withReplaced = (objects: AppendedObject[], ...replacements: AppendedObject[]) =>
  objects.map((o) => replacements.find((r) => r.objectNumber === o.objectNumber) ?? o);

async function analyze(pdf: Uint8Array) {
  return analyzeIntegrity(await parsePdfBytes(pdf));
}
type Report = Awaited<ReturnType<typeof analyze>>;
const changesOf = (report: Report): RevisionObjectChange[] =>
  report.revisions?.at(-1)?.changes ?? [];
const classOf = (changes: RevisionObjectChange[], objectNumber: number) =>
  changes.find((c) => c.objectNumber === objectNumber)?.changeClass;

const certified = (permission: number) =>
  createSignedPdf(identity, { docMdpPermission: permission, tagged: true });

describe('足した注釈に伴う構造木の分類（pdf-writer-mcp#106）', () => {
  it('SPEC-VERIFY-VERIFY-INTEGRITY-021 P=3 のタグ付きの文書に、注釈と Annot の構造要素を足す', async () => {
    const report = await analyze(
      appendObjectRevision(await certified(3), { objects: taggedAnnotation() }),
    );
    const changes = changesOf(report);

    expect(classOf(changes, 20)).toBe('annotation');
    expect(changes.find((c) => c.objectNumber === 21)).toMatchObject({
      type: 'StructElem',
      changeClass: 'annotation',
    });
    expect(changes.find((c) => c.objectNumber === 21)?.role).toMatch(/^annotation structure/);
    expect(changes.find((c) => c.objectNumber === 22)).toMatchObject({
      type: 'OBJR',
      changeClass: 'annotation',
    });
    expect(changes.find((c) => c.objectNumber === 22)?.role).toMatch(/^annotation structure/);
    expect(report.certification?.violationAssessment).toBe('permitted');
    // 条文の規定ではなく読み方であることを、理由に書く（提案の判断 3）
    expect(report.certification?.assessmentReason).toMatch(
      /Table 257 does not mention the structure tree/,
    );
  });

  it.each([1, 2])(
    'SPEC-VERIFY-VERIFY-INTEGRITY-021 P=1 と P=2 の文書では violated のまま（P=%i）',
    async (p) => {
      const report = await analyze(
        appendObjectRevision(await certified(p), { objects: taggedAnnotation() }),
      );
      expect(report.certification?.violationAssessment).toBe('violated');
    },
  );

  it('SPEC-VERIFY-VERIFY-INTEGRITY-022 親の構造要素の /K に Annot の構造要素が増える', async () => {
    const report = await analyze(
      appendObjectRevision(await certified(3), { objects: taggedAnnotation() }),
    );
    expect(classOf(changesOf(report), 8)).toBe('annotation');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-022 /K のほかに /S も変わっている', async () => {
    const changed = obj(8, '<< /Type /StructElem /S /Sect /P 7 0 R /K [10 0 R 21 0 R] >>');
    const report = await analyze(
      appendObjectRevision(await certified(3), {
        objects: withReplaced(taggedAnnotation(), changed),
      }),
    );
    expect(classOf(changesOf(report), 8)).toBe('content');
    expect(report.certification?.violationAssessment).toBe('violated');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-023 ParentTreeNextKey だけが進む', async () => {
    const report = await analyze(
      appendObjectRevision(await certified(3), { objects: taggedAnnotation() }),
    );
    expect(classOf(changesOf(report), 7)).toBe('annotation');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-023 RoleMap も変わっている', async () => {
    const report = await analyze(
      appendObjectRevision(await certified(3), {
        objects: withReplaced(taggedAnnotation(), structRoot(' /RoleMap << /Note /P >>')),
      }),
    );
    expect(classOf(changesOf(report), 7)).toBe('content');
    expect(report.certification?.violationAssessment).toBe('violated');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-024 注釈の StructParent の鍵が増える', async () => {
    const report = await analyze(
      appendObjectRevision(await certified(3), { objects: taggedAnnotation() }),
    );
    expect(classOf(changesOf(report), 9)).toBe('annotation');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-024 前の版からある鍵の値が変わる', async () => {
    const report = await analyze(
      appendObjectRevision(await certified(3), {
        objects: withReplaced(taggedAnnotation(), parentTree('[0 [21 0 R] 1 21 0 R]')),
      }),
    );
    expect(classOf(changesOf(report), 9)).toBe('content');
    expect(report.certification?.violationAssessment).toBe('violated');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-025 既にある構造要素の種類を書き換える', async () => {
    const report = await analyze(
      appendObjectRevision(await certified(3), {
        objects: [obj(10, '<< /Type /StructElem /S /H1 /P 8 0 R /Pg 3 0 R /K 0 >>')],
      }),
    );
    expect(classOf(changesOf(report), 10)).toBe('content');
    expect(report.certification?.violationAssessment).toBe('violated');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-025 注釈を指さない構造要素を足す', async () => {
    const report = await analyze(
      appendObjectRevision(await certified(3), {
        objects: [
          obj(21, '<< /Type /StructElem /S /P /P 8 0 R /Alt (added) >>'),
          documentElement(),
        ],
      }),
    );
    const changes = changesOf(report);
    expect(classOf(changes, 21)).toBe('content');
    expect(classOf(changes, 8)).toBe('content');
    expect(report.certification?.violationAssessment).toBe('violated');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-025 前の版からある注釈を指す構造要素を足す', async () => {
    // 4 は署名の前からある注釈（署名の Widget）
    const report = await analyze(
      appendObjectRevision(await certified(3), {
        objects: [annotElement(), objr(4), documentElement(), structRoot(), parentTree()],
      }),
    );
    expect(classOf(changesOf(report), 21)).toBe('content');
    expect(report.certification?.violationAssessment).toBe('violated');
  });

  it('SPEC-VERIFY-VERIFY-INTEGRITY-025 前の版の親ツリーを読めない', async () => {
    // 前の版の親ツリー（9）を、読めない中身に書き直した増分を先に足す
    const broken = appendObjectRevision(await certified(3), {
      objects: [obj(9, '<< /Nums [0 [10 0 R] >>')],
    });
    const report = await analyze(appendObjectRevision(broken, { objects: taggedAnnotation() }));
    const tree = changesOf(report).find((c) => c.objectNumber === 9);
    expect(tree?.changeClass).toBe('unknown');
    expect(tree?.role).toMatch(/parent tree not readable/);
    expect(report.certification?.violationAssessment).not.toBe('permitted');
  });

  it('前の版にあった /K の項目が減ると content のまま', async () => {
    const report = await analyze(
      appendObjectRevision(await certified(3), {
        objects: withReplaced(taggedAnnotation(), documentElement('', '[21 0 R]')),
      }),
    );
    expect(classOf(changesOf(report), 8)).toBe('content');
    expect(report.certification?.violationAssessment).toBe('violated');
  });

  it('Annot の構造要素が MCID も持つと content のまま', async () => {
    const report = await analyze(
      appendObjectRevision(await certified(3), {
        objects: withReplaced(taggedAnnotation(), annotElement('[22 0 R 1]')),
      }),
    );
    expect(classOf(changesOf(report), 21)).toBe('content');
    expect(report.certification?.violationAssessment).toBe('violated');
  });

  it('タグ無しの文書への注釈の追加は、今までどおり permitted', async () => {
    const plain = await createSignedPdf(identity, { docMdpPermission: 3 });
    const report = await analyze(
      appendObjectRevision(plain, {
        objects: [
          obj(
            3,
            '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> /Annots [4 0 R 20 0 R] /Contents 6 0 R >>',
          ),
          obj(
            20,
            '<< /Type /Annot /Subtype /Text /Rect [50 700 70 720] /Contents (note) /P 3 0 R >>',
          ),
        ],
      }),
    );
    expect(report.certification?.violationAssessment).toBe('permitted');
    expect(report.certification?.assessmentReason).not.toMatch(/structure tree/);
  });
});
