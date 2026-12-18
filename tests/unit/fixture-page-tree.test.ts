/**
 * テスト用の検体のページが、ISO 32000-2 §7.7.3.4 の必須の項目を持つこと。
 *
 * 2026-12-19: createSignedPdf の検体を pdf-writer-mcp に渡すと、ページに /Resources が無い
 * （Table 31 で必須・継承可。祖先の Pages にも無い）として R-7.7.3.4-2 で断られた。
 * 検体が規格どおりでないと、ほかのサーバーとの組み合わせを試すときに、検体の欠陥と
 * サーバーの不具合を見分けられない。
 */
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { createLinearizedPdf } from '../helpers/linearized-pdf.js';
import { createSignedPdf, createTestIdentity } from '../helpers/signed-pdf.js';

async function resourcesOfEveryPage(bytes: Uint8Array): Promise<boolean[]> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  return doc.getPages().map((page) => {
    // 継承できる項目なので、ページから祖先の Pages までをたどる（§7.7.3.4）
    let node: PDFDict | undefined = page.node;
    while (node) {
      if (node.get(PDFName.of('Resources'))) return true;
      node = node.lookupMaybe(PDFName.of('Parent'), PDFDict);
    }
    return false;
  });
}

describe('テスト用の検体のページは /Resources を持つ（ISO 32000-2 §7.7.3.4、Table 31）', () => {
  it('createSignedPdf', async () => {
    const identity = await createTestIdentity();
    expect(await resourcesOfEveryPage(await createSignedPdf(identity))).toEqual([true]);
  });

  it('createLinearizedPdf', async () => {
    const pages = await resourcesOfEveryPage(createLinearizedPdf());
    expect(pages.length).toBeGreaterThan(0);
    expect(pages.every(Boolean)).toBe(true);
  });
});
