/**
 * 描画に使われたフォントが埋め込まれているかの判定。PDF/A の `fonts-embedded` と
 * PDF/UA の `ua-fonts-embedded`（#58）が同じ処理を使う。
 */
import { asDict, get, has, nameOf, resolved } from '@normativepdf/recover';
import type { CosDict, PdfDocument } from 'normativepdf';
import { collectFontUsage } from './content-font-usage.js';

/** `checked: false` は「判定していない」。pass にも violation にも数えない */
export interface FontEmbeddingOutcome {
  passed: boolean;
  checked: boolean;
  detail: string | null;
}

const STANDARD_14 = new Set([
  'Times-Roman',
  'Times-Bold',
  'Times-Italic',
  'Times-BoldItalic',
  'Helvetica',
  'Helvetica-Bold',
  'Helvetica-Oblique',
  'Helvetica-BoldOblique',
  'Courier',
  'Courier-Bold',
  'Courier-Oblique',
  'Courier-BoldOblique',
  'Symbol',
  'ZapfDingbats',
]);

/**
 * 描画に使われたフォントに、埋め込まれたフォントプログラムがあるか。
 *
 * 🔴 **「文書に在るフォント辞書」ではなく「文字を出したフォント」を見る。**
 * 0.24.0 まではすべての `/Type /Font` 辞書を数え上げていた。PDF/A（ISO 19005-1 6.3.4）も PDF/UA-1（ISO 14289-1 7.21.4.1）も埋め込みを
 * 求めるのは描画に使われたフォントで、AcroForm の `/DR` に置いてあるだけの
 * `/Helv` `/ZaDb` や、テキストレンダリングモード 3（不可視・§9.3.6）でしか
 * 出さないフォントは対象外である。独立オラクル（veraPDF 1.30.2）と突き合わせると、
 * こちらだけが違反と言っていた検体が **106 件中 88 件**あった（2026-08-29 実測）。
 *
 * 3 つの答えを返す:
 *   fail        埋め込まれていないフォントが、モード 3 以外で文字を出している
 *   pass        すべて未使用かモード 3 だけ、**かつ観測が完全**
 *   not decided 観測が完全でない（`checked: false`）。pass でも violation でもない
 *
 * 🔴 観測が不完全でも、**すでに違反を 1 つ見つけていれば fail で確定する** ——
 * 見えている違反を「判定できない」に隠さない。
 */
export async function checkFontsEmbedded(
  doc: PdfDocument,
  dicts: CosDict[],
  standard: 'PDF/A' | 'PDF/UA',
): Promise<FontEmbeddingOutcome> {
  const { usage, incomplete, reasons } = await collectFontUsage(doc);

  /** そのフォント辞書が文字を出したモード。使われていなければ空 */
  const modesOf = (font: CosDict): Set<number> => usage.get(font) ?? new Set<number>();

  const missing: string[] = [];
  let hadUnobservedCandidate = false;

  for (const dict of dicts) {
    if (nameOf(get(dict, 'Type')) !== 'Font') continue;
    const subtypeName = nameOf(get(dict, 'Subtype')) ?? '';
    // Type0 composite fonts delegate to descendant fonts (checked separately);
    // Type3 fonts have glyph procedures instead of font programs.
    if (subtypeName === 'Type0' || subtypeName === 'Type3') continue;

    const descriptor = asDict(await resolved(doc, get(dict, 'FontDescriptor')));
    const baseFontName = nameOf(get(dict, 'BaseFont')) ?? '(unknown)';
    const embedded =
      descriptor !== null &&
      (has(descriptor, 'FontFile') || has(descriptor, 'FontFile2') || has(descriptor, 'FontFile3'));
    if (embedded) continue;

    const modes = modesOf(dict);
    const visible = [...modes].some((mode) => mode !== 3);
    if (visible) {
      missing.push(
        `${baseFontName}${descriptor === null ? ` (no FontDescriptor${STANDARD_14.has(baseFontName) ? `; standard-14 fonts must be embedded in ${standard}` : ''})` : ''}`,
      );
      continue;
    }
    // 使われていない / モード 3 だけ。観測が完全ならこれは違反ではない
    if (modes.size === 0 && incomplete) hadUnobservedCandidate = true;
  }

  if (missing.length > 0) {
    return {
      passed: false,
      checked: true,
      detail: `Fonts rendered without an embedded program: ${missing.slice(0, 10).join(', ')}${missing.length > 10 ? ` (+${missing.length - 10} more)` : ''}`,
    };
  }
  if (hadUnobservedCandidate) {
    return {
      passed: false,
      checked: false,
      detail: `not decided — a font without an embedded program was found, but where it is used could not be observed: ${reasons.join('; ')}`,
    };
  }
  return { passed: true, checked: true, detail: null };
}
