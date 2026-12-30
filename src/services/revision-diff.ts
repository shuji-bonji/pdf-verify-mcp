/**
 * Object-level diff between the incremental-update revisions of a single file
 * (Issue #8 / family gap G-B — the prerequisite of UC-10).
 *
 * This walks the cross-reference chain in the raw bytes: the last `startxref`
 * points at the newest cross-reference section, whose `/Prev` points at the
 * previous one, and so on back to the original revision. Each section declares
 * the objects that revision wrote, so comparing a section against everything
 * older than it yields "which objects this revision added / rewrote / freed".
 *
 * Deliberate limits — read the output as an observation, never as a verdict:
 *
 *   - **Incremental updates are legal** (ISO 32000-2 §7.5.6). A rewritten
 *     object is not evidence of tampering; it is evidence of *what to look at*.
 *     Nothing here moves a verdict.
 *   - The object `/Type` is read from the raw bytes of that revision, so it is
 *     revision-accurate, but objects stored inside an object stream
 *     (`/Type /ObjStm`) are reported as `inObjectStream` with no type: reading
 *     them would mean inflating the containing stream, which in an encrypted
 *     file is not decodable here.
 *   - A file whose chain cannot be walked (damaged xref, unsupported stream
 *     filter) returns `null` rather than a partial guess.
 *
 * pdf-lib is not used: it merges the whole chain into one view of the document,
 * which is exactly the information this module has to keep apart.
 *
 * **Who parses what.** Reading one cross-reference section — classic table
 * (§7.5.4), cross-reference stream (§7.5.8), hybrid XRefStm (§7.5.8.4), the
 * PNG/TIFF predictors and the Flate decoding underneath — is normativepdf's
 * job (`readXrefSectionAt`). That library reads the clause and is strict: an
 * unreadable section is an error, not a shorter answer.
 *
 * What stays here is the **recovery policy**, which the library deliberately
 * does not own (see its `readXrefSectionAt` doc comment). This module is a
 * forensic tool pointed at files that may be damaged or hostile, so it must
 * describe what it can instead of refusing:
 *
 *   - the newest `startxref` may be a lie — older entry points are tried, and
 *     the fact is reported (`newestSectionUnreadable`);
 *   - `MAX_REVISIONS` and cycle detection cap a malformed `/Prev` chain;
 *   - a linearised file (Annex F) and a full "Save As" both make the naive
 *     walk lie about what changed — see `walkChain` and
 *     `MAX_CHANGES_PER_REVISION`.
 *
 * Offsets: §7.5.2 measures every offset from the PERCENT SIGN of `%PDF-`, so
 * a file with bytes before its header has `origin > 0`. normativepdf works in
 * that origin-relative space; every offset this module reports or peeks at is
 * absolute (`origin + offset`), because that is what a reviewer opening the
 * file in an editor needs.
 */

import {
  indexOfBytes,
  isDelimiter,
  isWhitespace,
  LATIN1,
  readToken,
  skipWhitespace,
  walkXrefChain,
} from '@normativepdf/recover';
import {
  ByteCursor,
  type CosDict,
  type CosObject,
  loadObjectStream,
  objectFromStream,
  type ParsedObjectStream,
  parseIndirectObject,
  TokenReader,
  type XrefEntry,
} from 'normativepdf';
import type {
  DocMdpChangeClass,
  RevisionObjectChange,
  RevisionSummary,
  RevisionTrailerChange,
} from '../types.js';
import { logger } from '../utils/logger.js';

const CONTEXT = 'revision-diff';

/**
 * How far past an object's offset the type peek is willing to read.
 *
 * 0.34.0 used a 4,096-byte window, and a signature dictionary that wrote its
 * /Contents (a hex string of several kilobytes) before /Type lost its type
 * (#33: /Type at byte 14,901 of the object). The scan now skips strings and
 * stops when the dictionary closes; this cap only guards against a dictionary
 * that never closes, so a malformed file cannot make every peek run to EOF.
 * Signature /Contents allocations are tens of kilobytes in practice.
 */
const OBJECT_SCAN_LIMIT = 1024 * 1024;
/**
 * Upper bound on the object changes listed per revision. A full rewrite (a
 * "Save As" rather than an incremental update) can touch six figures of
 * objects; listing them all would bury the answer and blow the response size.
 * Measured: at 200 a three-revision full save overran the 25,000-character
 * response limit and was cut mid-structure. `changeCount` keeps the true total.
 */
const MAX_CHANGES_PER_REVISION = 25;
/** How many candidates per listed change may be typed before ranking. */
const PEEK_BUDGET_FACTOR = 8;
/** Role of the DSS and of everything it reaches (SPEC-VERIFY-VERIFY-INTEGRITY-003) */
const DSS_ROLE = 'DSS / validation-related data';

/**
 * §7.5.8.3 — an entry whose type is not 0/1/2 "shall be interpreted as a
 * reference to the null object". From a reader's point of view that is
 * indistinguishable from a free entry, so both answer "this object number
 * resolves to nothing here". Keeping unknown entries (rather than dropping
 * them, as the hand-rolled parser did) matters because a newer section's
 * unknown entry must still shadow an older definition.
 */
function readsAsNull(entry: XrefEntry): boolean {
  return entry.type === 'free' || entry.type === 'unknown';
}

/** Generation number, or 0 where the format defines it implicitly (§7.5.7). */
function generationOf(entry: XrefEntry): number {
  return entry.type === 'in-use' || entry.type === 'free' ? entry.generation : 0;
}

/* ------------------------------------------------------------------ *
 * object typing
 * ------------------------------------------------------------------ */

interface PeekedObject {
  type: string | null;
  subtype: string | null;
  /** Top-level keys seen in the object's dictionary */
  keys: string[];
}

/** Read a name token (`/Foo`) at `index`, if one starts there. */
function readName(bytes: Uint8Array, index: number): { name: string; next: number } | null {
  let i = skipWhitespace(bytes, index);
  if (bytes[i] !== 0x2f) return null;
  i += 1;
  const start = i;
  while (i < bytes.length && !isWhitespace(bytes[i]) && !isDelimiter(bytes[i])) i += 1;
  return { name: LATIN1.decode(bytes.subarray(start, i)), next: i };
}

/**
 * Read `/Type`, `/Subtype` and the top-level keys of the object written at
 * `offset`, without decoding any stream or string. Dictionary keys and name
 * values are never encrypted (ISO 32000-1 §7.6.2 encrypts strings and streams
 * only), so this also works on an encrypted file.
 */
function peekObject(bytes: Uint8Array, offset: number): PeekedObject | null {
  if (offset <= 0 || offset >= bytes.length) return null;
  const window = bytes.subarray(offset, Math.min(bytes.length, offset + OBJECT_SCAN_LIMIT));
  const objNum = readToken(window, 0);
  const gen = objNum ? readToken(window, objNum.next) : null;
  const objKeyword = gen ? readToken(window, gen.next) : null;
  if (!objNum || !gen || !objKeyword || objKeyword.token !== 'obj') return null;

  // The dictionary is scanned from `<<` until it closes (depth back to 0).
  // Strings are skipped to their closing delimiter, so a long /Contents ahead
  // of /Type no longer hides the type (SPEC-VERIFY-VERIFY-INTEGRITY-001). Key
  // order is not fixed by ISO 32000-2 §7.3.7, so every order must give the
  // same answer. A window cut short (scan limit, end of file) still yields
  // the keys read so far.
  const dictStart = skipWhitespace(window, objKeyword.next);
  if (window[dictStart] !== 0x3c || window[dictStart + 1] !== 0x3c) {
    return { type: null, subtype: null, keys: [] };
  }
  const extent = { start: dictStart, end: window.length };

  const keys: string[] = [];
  let type: string | null = null;
  let subtype: string | null = null;
  let depth = 0;
  let i = extent.start;
  while (i < extent.end) {
    if (depth === 0 && i > extent.start) break; // the object's dictionary closed
    const b = window[i];
    if (b === 0x3c && window[i + 1] === 0x3c) {
      depth += 1;
      i += 2;
      continue;
    }
    if (b === 0x3e && window[i + 1] === 0x3e) {
      depth -= 1;
      i += 2;
      continue;
    }
    if (b === 0x28) {
      let nest = 1;
      i += 1;
      while (i < extent.end && nest > 0) {
        if (window[i] === 0x5c) i += 2;
        else if (window[i] === 0x28) {
          nest += 1;
          i += 1;
        } else if (window[i] === 0x29) {
          nest -= 1;
          i += 1;
        } else i += 1;
      }
      continue;
    }
    if (b === 0x3c) {
      while (i < extent.end && window[i] !== 0x3e) i += 1;
      i += 1;
      continue;
    }
    if (b === 0x2f && depth === 1) {
      const key = readName(window, i);
      if (!key) {
        i += 1;
        continue;
      }
      keys.push(key.name);
      const value = readName(window, key.next);
      if (value && key.name === 'Type') type = value.name;
      if (value && key.name === 'Subtype') subtype = value.name;
      i = key.next;
      continue;
    }
    i += 1;
  }
  return { type, subtype, keys };
}

/**
 * A signature dictionary may omit /Type — it is Optional with the default
 * `Sig` (ISO 32000-2 §12.8.1 Table 255) — so an untyped dictionary carrying
 * the entries Table 255 requires of a field signature (/Filter, /Contents,
 * and /ByteRange) is read as one (SPEC-VERIFY-VERIFY-INTEGRITY-002).
 * /SubFilter is Optional and is not part of the test.
 */
function isUntypedSignatureDictionary(keys: string[]): boolean {
  return keys.includes('Filter') && keys.includes('ByteRange') && keys.includes('Contents');
}

/** Plain-language role, so a report does not have to teach PDF object types. */
function describeRole(peeked: PeekedObject | null): string | null {
  if (!peeked) return null;
  const { type, subtype, keys } = peeked;
  if (type === 'Annot') {
    if (subtype === 'Widget') {
      return keys.includes('FT') || keys.includes('T')
        ? 'form field widget (interactive form value or appearance)'
        : 'form field widget';
    }
    return `annotation${subtype ? ` (${subtype})` : ''}`;
  }
  if (type === 'Sig') return 'signature dictionary';
  if (type === 'DocTimeStamp') return 'document timestamp';
  if (type === 'Page') return 'page object';
  if (type === 'Pages') return 'page tree node';
  if (type === 'Catalog') return 'document catalog';
  if (type === 'XRef') return 'cross-reference stream';
  if (type === 'ObjStm') return 'object stream (container)';
  if (type === 'Metadata') return 'metadata stream (XMP)';
  if (type === 'Font') return 'font';
  if (type === 'ExtGState') return 'graphics state';
  if (type === 'XObject') return `external object${subtype ? ` (${subtype})` : ''}`;
  if (type === 'StructTreeRoot' || type === 'StructElem') return 'logical structure';
  if (type === 'OCG' || type === 'OCMD') return 'optional content';
  if (type !== null) return type;
  if (isUntypedSignatureDictionary(keys)) return 'signature dictionary';
  if (keys.includes('Fields') && (keys.includes('SigFlags') || keys.includes('DA'))) {
    return 'interactive form dictionary (AcroForm)';
  }
  if (keys.includes('Kids') && keys.includes('Fields')) return 'form field tree';
  if (keys.includes('Certs') || keys.includes('OCSPs') || keys.includes('CRLs')) {
    return DSS_ROLE;
  }
  if (keys.includes('FT')) return 'form field';
  if (keys.includes('Length')) return 'stream (content, image or embedded data)';
  return null;
}

/**
 * Which kind of change this object represents, for the DocMDP assessment
 * (ISO 32000-2 Table 257). See `DocMdpChangeClass` for what each value means
 * and why `housekeeping` exists.
 *
 * ⚠️ Returns `unknown` whenever the object's kind could not be read — including
 * objects inside an object stream, whose bytes are not inflated here. The
 * caller turns that into `indeterminate`, never into a pass.
 */
function classifyChange(peeked: PeekedObject | null, bookkeeping: boolean): DocMdpChangeClass {
  if (bookkeeping) return 'bookkeeping';
  if (!peeked) return 'unknown';
  const { type, subtype, keys } = peeked;

  if (type === 'Annot') return subtype === 'Widget' ? 'form-fill' : 'annotation';
  if (type === 'Sig' || type === 'DocTimeStamp') return 'signature';
  // The page itself is dragged along by a lawful annotation or form-field
  // change (its /Annots array gains an entry). This is only the starting
  // class: `diffRevisions` compares a rewritten page, page-tree node or catalog
  // with its previous revision and keeps `housekeeping` only when nothing but
  // such carried entries changed (SPEC-VERIFY-VERIFY-INTEGRITY-009..011).
  if (type === 'Page' || type === 'Pages' || type === 'Catalog') return 'housekeeping';
  if (type === 'Metadata') return 'housekeeping';
  if (
    type === 'StructTreeRoot' ||
    type === 'StructElem' ||
    type === 'Font' ||
    type === 'XObject' ||
    type === 'ExtGState' ||
    type === 'OCG' ||
    type === 'OCMD'
  ) {
    return 'content';
  }
  if (type !== null) return 'content';

  // Untyped dictionaries — identified by the keys they carry.
  if (isUntypedSignatureDictionary(keys)) return 'signature';
  if (keys.includes('Fields') && (keys.includes('SigFlags') || keys.includes('DA')))
    return 'form-fill';
  if (keys.includes('Kids') && keys.includes('Fields')) return 'form-fill';
  if (keys.includes('FT')) return 'form-fill';
  if (keys.includes('Certs') || keys.includes('OCSPs') || keys.includes('CRLs')) return 'signature';
  // The trailer's /Info dictionary carries no /Type, which is why it used to be
  // reported as "type not determined". Every writer bumps its /ModDate and
  // /Producer alongside a permitted change, so it is housekeeping — but
  // identify it by its own keys rather than assuming any untyped dictionary is.
  if (keys.includes('Producer') || keys.includes('ModDate') || keys.includes('CreationDate')) {
    return 'housekeeping';
  }
  return 'unknown';
}

/* ------------------------------------------------------------------ *
 * objects reachable from the DSS (SPEC-VERIFY-VERIFY-INTEGRITY-003)
 * ------------------------------------------------------------------ */

/** DSS arrays (ISO 32000-2 §12.8.4.3 Table 261) */
const DSS_ARRAY_KEYS = ['Certs', 'OCSPs', 'CRLs'] as const;
/** VRI entries that point at validation data (§12.8.4.4 Table 262). /TU is a date. */
const VRI_ARRAY_KEYS = ['Cert', 'OCSP', 'CRL'] as const;

/**
 * Reads indirect objects through one revision's view of the cross-reference
 * table. Failures (unparseable bytes, an encrypted object stream) give `null`:
 * an object that cannot be read is simply not counted as part of the DSS, so
 * the classification falls back to what the object's own bytes say.
 */
class RevisionView {
  readonly #objStms = new Map<number, ParsedObjectStream | null>();

  constructor(
    private readonly bytes: Uint8Array,
    private readonly origin: number,
    private readonly entries: ReadonlyMap<number, XrefEntry>,
  ) {}

  /** false when the number resolves to the null object here (absent or free, §7.3.10) */
  resolves(objectNumber: number): boolean {
    const entry = this.entries.get(objectNumber);
    return entry !== undefined && !readsAsNull(entry);
  }

  async load(objectNumber: number, depth = 0): Promise<CosObject | null> {
    const entry = this.entries.get(objectNumber);
    if (!entry || depth > 1) return null;
    try {
      if (entry.type === 'in-use') return this.#parseAt(this.origin + entry.offset);
      if (entry.type === 'compressed') {
        let parsed = this.#objStms.get(entry.streamObjectNumber);
        if (parsed === undefined) {
          const container = await this.load(entry.streamObjectNumber, depth + 1);
          parsed =
            container?.kind === 'stream'
              ? await loadObjectStream(container, entry.streamObjectNumber).catch(() => null)
              : null;
          this.#objStms.set(entry.streamObjectNumber, parsed);
        }
        if (!parsed) return null;
        return objectFromStream(
          parsed,
          entry.indexInStream,
          objectNumber,
          entry.streamObjectNumber,
        );
      }
    } catch (error) {
      logger.debug(CONTEXT, `object ${objectNumber} could not be read: ${String(error)}`);
    }
    return null;
  }

  #parseAt(offset: number): CosObject {
    const reader = new TokenReader(new ByteCursor(this.bytes, offset));
    return parseIndirectObject(reader, {
      // §7.3.10 EXAMPLE 3: /Length may be indirect. Resolved for in-use integers only.
      resolveStreamLength: (ref) => {
        const entry = this.entries.get(ref.objectNumber);
        if (entry?.type !== 'in-use') return undefined;
        const value = parseIndirectObject(
          new TokenReader(new ByteCursor(this.bytes, this.origin + entry.offset)),
        ).object;
        return value.kind === 'integer' ? value.value : undefined;
      },
    }).object;
  }
}

function entryOf(dict: CosDict | null, key: string): CosObject | undefined {
  return dict?.entries.get(key);
}

/**
 * Object numbers reachable from the catalog's /DSS in this revision: the DSS
 * dictionary, its /Certs /OCSPs /CRLs arrays and their elements, the /VRI
 * dictionary (the container whose values are the per-signature VRI
 * dictionaries), each VRI dictionary, and its /Cert /OCSP /CRL elements and
 * /TS. Only objects reached through an indirect reference have a number.
 */
async function dssObjectNumbers(
  view: RevisionView,
  root: CosObject | undefined,
): Promise<Set<number>> {
  const found = new Set<number>();
  /** Follow one reference, recording its number. Direct objects pass through. */
  const follow = async (value: CosObject | undefined): Promise<CosObject | null> => {
    if (value === undefined) return null;
    if (value.kind !== 'ref') return value;
    found.add(value.objectNumber);
    return view.load(value.objectNumber);
  };
  const asDictOf = (value: CosObject | null): CosDict | null =>
    value?.kind === 'dict' ? value : value?.kind === 'stream' ? value.dict : null;
  const collectArray = async (value: CosObject | undefined): Promise<void> => {
    const array = await follow(value);
    if (array?.kind !== 'array') return;
    for (const item of array.items) if (item.kind === 'ref') found.add(item.objectNumber);
  };

  if (root?.kind !== 'ref') return found;
  const catalog = asDictOf(await view.load(root.objectNumber));
  const dssValue = entryOf(catalog, 'DSS');
  if (dssValue === undefined) return found;
  const dss = asDictOf(await follow(dssValue));
  if (!dss) return found;
  for (const key of DSS_ARRAY_KEYS) await collectArray(entryOf(dss, key));

  const vriContainer = asDictOf(await follow(entryOf(dss, 'VRI')));
  if (vriContainer) {
    for (const value of vriContainer.entries.values()) {
      const vri = asDictOf(await follow(value));
      if (!vri) continue;
      for (const key of VRI_ARRAY_KEYS) await collectArray(entryOf(vri, key));
      const ts = entryOf(vri, 'TS');
      if (ts?.kind === 'ref') found.add(ts.objectNumber);
    }
  }
  return found;
}

/* ------------------------------------------------------------------ *
 * objects reachable from an annotation's appearance
 * (SPEC-VERIFY-VERIFY-INTEGRITY-006)
 * ------------------------------------------------------------------ */

/** Role of what a changed non-Widget annotation's /AP reaches */
const APPEARANCE_ROLE = 'annotation appearance';
/** Same, when the page side could not be read to the end */
const APPEARANCE_ROLE_UNDETERMINED = 'annotation appearance (use by page content not determined)';
/**
 * Entries not followed below an /AP dictionary. They lead out of the
 * appearance (the page tree, optional content, metadata, private data), and
 * what they reach is not "the annotation's appearance".
 */
const APPEARANCE_SKIP_KEYS: ReadonlySet<string> = new Set([
  'Parent',
  'OC',
  'Properties',
  'Metadata',
  'PieceInfo',
  'Ref',
  'AF',
]);
/** The page side only refuses to climb back up the page tree. */
const PAGE_SKIP_KEYS: ReadonlySet<string> = new Set(['Parent']);
/** Objects one appearance walk may visit. Past it, the rest keeps its own class. */
const APPEARANCE_WALK_LIMIT = 2_000;
/** Objects one page-side walk may visit. Past it, the answer is "not determined". */
const PAGE_WALK_LIMIT = 100_000;
/** Types that are never an appearance resource, whatever references them. */
const NEVER_APPEARANCE_TYPES: ReadonlySet<string> = new Set([
  'StructTreeRoot',
  'StructElem',
  'OCG',
  'OCMD',
]);

interface Reach {
  found: Set<number>;
  /** false when an object could not be read or the limit was hit */
  complete: boolean;
}

function dictOf(value: CosObject | null | undefined): CosDict | null {
  return value?.kind === 'dict' ? value : value?.kind === 'stream' ? value.dict : null;
}

/**
 * Every object number reachable from `starts` through indirect references,
 * read through one revision's view. A reference to the null object (§7.3.10)
 * is recorded and not followed; an object that exists but cannot be read
 * makes the result incomplete.
 */
async function reachableFrom(
  view: RevisionView,
  starts: readonly CosObject[],
  skipKeys: ReadonlySet<string>,
  limit: number,
  into: Reach = { found: new Set<number>(), complete: true },
): Promise<Reach> {
  const stack: CosObject[] = [...starts];
  for (let value = stack.pop(); value !== undefined; value = stack.pop()) {
    if (value.kind === 'ref') {
      if (into.found.has(value.objectNumber)) continue;
      if (into.found.size >= limit) {
        into.complete = false;
        break;
      }
      into.found.add(value.objectNumber);
      if (!view.resolves(value.objectNumber)) continue;
      const loaded = await view.load(value.objectNumber);
      if (loaded === null) into.complete = false;
      else stack.push(loaded);
    } else if (value.kind === 'array') {
      stack.push(...value.items);
    } else {
      const dict = dictOf(value);
      if (!dict) continue;
      for (const [key, entry] of dict.entries) if (!skipKeys.has(key)) stack.push(entry);
    }
  }
  return into;
}

/**
 * Object numbers that page content can draw in this view: whatever the
 * /Contents and /Resources of every page-tree node reach. /Annots is not
 * followed — an annotation's appearance is not page content.
 */
async function pageContentObjectNumbers(
  view: RevisionView,
  root: CosObject | undefined,
): Promise<Reach> {
  const reach: Reach = { found: new Set<number>(), complete: true };
  const catalog = root?.kind === 'ref' ? dictOf(await view.load(root.objectNumber)) : null;
  const pagesRoot = entryOf(catalog, 'Pages');
  if (!catalog || pagesRoot === undefined) return { ...reach, complete: false };

  const visited = new Set<number>();
  const nodes: CosObject[] = [pagesRoot];
  for (let node = nodes.pop(); node !== undefined; node = nodes.pop()) {
    let value: CosObject | null = node;
    if (node.kind === 'ref') {
      if (visited.has(node.objectNumber)) continue;
      visited.add(node.objectNumber);
      if (visited.size > PAGE_WALK_LIMIT) {
        reach.complete = false;
        break;
      }
      if (!view.resolves(node.objectNumber)) continue;
      value = await view.load(node.objectNumber);
      if (value === null) {
        reach.complete = false;
        continue;
      }
    }
    const dict = dictOf(value);
    if (!dict) continue;
    const starts = [entryOf(dict, 'Contents'), entryOf(dict, 'Resources')].filter(
      (entry): entry is CosObject => entry !== undefined,
    );
    await reachableFrom(view, starts, PAGE_SKIP_KEYS, PAGE_WALK_LIMIT, reach);
    let kids = entryOf(dict, 'Kids');
    if (kids?.kind === 'ref') {
      const loaded = view.resolves(kids.objectNumber) ? await view.load(kids.objectNumber) : null;
      if (loaded === null && view.resolves(kids.objectNumber)) reach.complete = false;
      kids = loaded ?? undefined;
    }
    if (kids?.kind === 'array') nodes.push(...kids.items);
  }
  return reach;
}

/** What the /AP of the given annotations reaches in this view. */
async function appearanceObjectNumbers(
  view: RevisionView,
  annotations: readonly number[],
): Promise<Set<number>> {
  const starts: CosObject[] = [];
  for (const objectNumber of annotations) {
    const appearance = entryOf(dictOf(await view.load(objectNumber)), 'AP');
    if (appearance !== undefined) starts.push(appearance);
  }
  return (await reachableFrom(view, starts, APPEARANCE_SKIP_KEYS, APPEARANCE_WALK_LIMIT)).found;
}

/* ------------------------------------------------------------------ *
 * the appearance of a field being signed or filled in
 * (SPEC-VERIFY-VERIFY-INTEGRITY-017 / 018 / 019)
 * ------------------------------------------------------------------ */

/** Role of what the /AP of a Widget being signed or filled in reaches */
const FIELD_APPEARANCE_ROLE = 'form field appearance';
const FIELD_APPEARANCE_ROLE_UNDETERMINED =
  'form field appearance (use by page content not determined)';
/**
 * Entries that signing or filling in rewrites in a Widget that already
 * existed: the appearance, its state, the value and the modification date.
 * /Rect and /F are not here — the place and visibility of the field stay.
 */
const WIDGET_VALUE_KEYS: ReadonlySet<string> = new Set(['AP', 'AS', 'V', 'M']);
/** Field types that are filled in (ISO 32000-2 §12.7.4): button, text, choice */
const FILLED_FIELD_TYPES: ReadonlySet<string> = new Set(['Btn', 'Tx', 'Ch']);
/** How far up /Parent an inheritable field entry is looked for */
const FIELD_PARENT_LIMIT = 32;

/** An inheritable field entry (/FT, /V), read from the Widget or its ancestors. */
async function inheritedEntry(
  view: RevisionView,
  dict: CosDict,
  key: string,
): Promise<CosObject | undefined> {
  let current: CosDict | null = dict;
  for (let depth = 0; current && depth < FIELD_PARENT_LIMIT; depth += 1) {
    const value = current.entries.get(key);
    if (value !== undefined && value.kind !== 'null') return value;
    const parent = current.entries.get('Parent');
    current = parent?.kind === 'ref' ? dictOf(await view.load(parent.objectNumber)) : null;
  }
  return undefined;
}

/**
 * Whether the Widget this revision wrote is a field being signed or filled in:
 *
 * - a signature field that had no value before and whose /V is now a
 *   signature dictionary this same revision added (a new field, or an empty
 *   one being signed);
 * - a button, text or choice field that already existed.
 *
 * A Widget that already existed must have changed nothing but
 * `WIDGET_VALUE_KEYS`. A signature field that already had a value, a new
 * field of another type, and anything that could not be read are not.
 */
async function isSignedOrFilledWidget(
  widget: { objectNumber: number; change: RevisionObjectChange['change'] },
  view: RevisionView,
  previousView: RevisionView,
  addedSignatures: ReadonlySet<number>,
): Promise<boolean> {
  const after = dictOf(await view.load(widget.objectNumber));
  if (!after) return false;
  const before =
    widget.change === 'modified' ? dictOf(await previousView.load(widget.objectNumber)) : null;
  if (widget.change === 'modified') {
    if (!before) return false;
    if (changedKeys(before, after).some((key) => !WIDGET_VALUE_KEYS.has(key))) return false;
  }
  const fieldType = await inheritedEntry(view, after, 'FT');
  if (fieldType?.kind !== 'name') return false;
  if (fieldType.value === 'Sig') {
    if (before && (await inheritedEntry(previousView, before, 'V')) !== undefined) return false;
    const value = await inheritedEntry(view, after, 'V');
    return value?.kind === 'ref' && addedSignatures.has(value.objectNumber);
  }
  return before !== null && FILLED_FIELD_TYPES.has(fieldType.value);
}

/* ------------------------------------------------------------------ *
 * what a rewritten page, page-tree node or catalog changed
 * (SPEC-VERIFY-VERIFY-INTEGRITY-009 / 010 / 011)
 * ------------------------------------------------------------------ */

/**
 * Entries a permitted change rewrites in a page object: the annotation list
 * (an added annotation, a filled-in or signed field's widget) and the tab
 * order of those annotations. Neither changes what the page content draws.
 */
const PAGE_CARRIED_KEYS: ReadonlySet<string> = new Set(['Annots', 'Tabs']);
/**
 * Entries of a page-tree node that say which pages exist. Instantiating a
 * page template (which Table 257 permits from P=2) changes them, and so does
 * inserting, deleting or reordering pages (which no P permits) — the node
 * alone does not say which.
 */
const PAGE_TREE_MEMBERSHIP_KEYS: ReadonlySet<string> = new Set(['Kids', 'Count']);
/**
 * Entries a permitted change rewrites in the catalog: the form (filling in,
 * signing), the DSS, the extensions and version a signature or DSS declares,
 * and the XMP stream (classified on its own). /Perms is handled apart.
 */
const CATALOG_CARRIED_KEYS: ReadonlySet<string> = new Set([
  'AcroForm',
  'DSS',
  'Extensions',
  'Metadata',
  'Version',
]);

/**
 * A value in one fixed spelling, so that the same value written two ways
 * compares equal: 612 and 612.0, a literal and a hexadecimal string with the
 * same bytes, a dictionary in another key order, an absent and a null entry
 * (§7.3.7). References are spelled by number and are not followed.
 */
function writtenForm(value: CosObject | undefined): string {
  if (value === undefined) return 'null';
  switch (value.kind) {
    case 'null':
      return 'null';
    case 'boolean':
      return String(value.value);
    case 'integer':
    case 'real':
      return `n${value.value}`;
    case 'name':
      return `/${value.value}`;
    case 'string':
      return `<${Buffer.from(value.bytes).toString('hex')}>`;
    case 'ref':
      return `${value.objectNumber} ${value.generationNumber} R`;
    case 'array':
      return `[${value.items.map(writtenForm).join(' ')}]`;
    case 'dict':
    case 'stream': {
      const dict = value.kind === 'dict' ? value : value.dict;
      const entries = [...dict.entries]
        .map(([key, entry]) => [key, writtenForm(entry)] as const)
        .filter(([, written]) => written !== 'null')
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
      return `<<${entries.map(([key, written]) => `/${key} ${written}`).join(' ')}>>`;
    }
  }
}

/**
 * Keys whose value differs between two dictionaries. An absent entry and a
 * null one are the same (§7.3.7). References compare by object number: what
 * the referenced object says is that object's own change.
 */
function changedKeys(before: CosDict, after: CosDict): string[] {
  const keys = new Set([...before.entries.keys(), ...after.entries.keys()]);
  return [...keys]
    .filter((key) => writtenForm(before.entries.get(key)) !== writtenForm(after.entries.get(key)))
    .sort();
}

interface Reclassified {
  changeClass: DocMdpChangeClass;
  role: string;
}

/**
 * Classify a page, page-tree node or catalog by what its rewrite changed.
 * `before` is the same object in the previous revision (for the catalog: the
 * previous revision's catalog, whatever its number). `null` on either side
 * means it could not be read, which is never a pass.
 */
function classifyTreeObject(
  type: 'Page' | 'Pages' | 'Catalog',
  role: string,
  change: RevisionObjectChange['change'],
  before: CosDict | null,
  after: CosDict | null,
): Reclassified {
  if (type !== 'Catalog' && change === 'added') {
    return {
      changeClass: 'unknown',
      role: `${role} (added: a page template instance or a new page)`,
    };
  }
  if (!before || !after) {
    return { changeClass: 'unknown', role: `${role} (previous revision not readable)` };
  }
  const changed = changedKeys(before, after);
  const listed = changed.map((key) => `/${key}`).join(', ');
  const carried =
    type === 'Page' ? PAGE_CARRIED_KEYS : type === 'Catalog' ? CATALOG_CARRIED_KEYS : null;
  // /Perms is written once, by the revision that certifies (§12.8.2.2). Adding
  // it is that signature's own change; replacing or removing it is not.
  const permsAdded = type === 'Catalog' && writtenForm(before.entries.get('Perms')) === 'null';
  const outside = changed.filter((key) => !carried?.has(key) && !(key === 'Perms' && permsAdded));
  if (outside.length === 0) return { changeClass: 'housekeeping', role };
  if (type === 'Pages' && outside.every((key) => PAGE_TREE_MEMBERSHIP_KEYS.has(key))) {
    return { changeClass: 'unknown', role: `${role} (changed: ${listed})` };
  }
  return { changeClass: 'content', role: `${role} (changed: ${listed})` };
}

/* ------------------------------------------------------------------ *
 * structure written along with an added annotation
 * (SPEC-VERIFY-VERIFY-INTEGRITY-021..025, pdf-writer-mcp#106)
 * ------------------------------------------------------------------ */

const STRUCTURE_ROLE = 'annotation structure';
/** Nodes one parent-tree walk may visit. Past it, the answer is "not determined". */
const PARENT_TREE_NODE_LIMIT = 10_000;
/** Structure tree root entries that tagging an added annotation changes. */
const STRUCT_ROOT_CARRIED_KEYS: ReadonlySet<string> = new Set([
  'K',
  'ParentTree',
  'ParentTreeNextKey',
]);

/** A /K value as a list: absent → none, a single kid → one (§14.7.2 Table 355). */
function kidsOf(dict: CosDict): readonly CosObject[] {
  const kids = dict.entries.get('K');
  if (kids === undefined || kids.kind === 'null') return [];
  return kids.kind === 'array' ? kids.items : [kids];
}

/**
 * Whether `after` is `before` with nothing but references to `allowed`
 * objects inserted: every kid of `before` is still there, in the same order.
 * Returns the number of inserted kids, or null when the lists differ otherwise.
 */
function insertedKids(
  before: readonly CosObject[],
  after: readonly CosObject[],
  allowed: ReadonlySet<number>,
): number | null {
  let i = 0;
  let inserted = 0;
  for (const kid of after) {
    const previous = before[i];
    if (previous !== undefined && writtenForm(previous) === writtenForm(kid)) {
      i += 1;
    } else if (kid.kind === 'ref' && allowed.has(kid.objectNumber)) {
      inserted += 1;
    } else {
      return null;
    }
  }
  return i === before.length ? inserted : null;
}

interface FlatNumberTree {
  /** key → the value as written (a reference is spelled by number) */
  entries: Map<number, string>;
  /** object numbers of the tree's nodes (and of an indirect /Nums or /Kids array) */
  nodes: Set<number>;
  /** false when a node could not be read or the limit was hit */
  complete: boolean;
}

/** Every key of a number tree (§7.9.7) with its value, read through one view. */
async function flattenNumberTree(
  view: RevisionView,
  root: CosObject | undefined,
): Promise<FlatNumberTree> {
  const flat: FlatNumberTree = { entries: new Map(), nodes: new Set(), complete: true };
  const load = async (value: CosObject | undefined): Promise<CosObject | null> => {
    if (value?.kind !== 'ref') return value ?? null;
    if (flat.nodes.has(value.objectNumber) || flat.nodes.size >= PARENT_TREE_NODE_LIMIT) {
      flat.complete = false; // a loop, or too large to finish
      return null;
    }
    flat.nodes.add(value.objectNumber);
    const loaded = view.resolves(value.objectNumber) ? await view.load(value.objectNumber) : null;
    if (loaded === null) flat.complete = false;
    return loaded;
  };
  const stack: (CosObject | undefined)[] = [root];
  while (stack.length > 0) {
    const node = dictOf(await load(stack.pop()));
    if (!node) {
      flat.complete = false;
      continue;
    }
    const nums = await load(node.entries.get('Nums'));
    if (nums?.kind === 'array') {
      for (let i = 0; i + 1 < nums.items.length; i += 2) {
        const key = nums.items[i];
        if (key?.kind !== 'integer') {
          flat.complete = false;
          continue;
        }
        flat.entries.set(key.value, writtenForm(nums.items[i + 1]));
      }
      if (nums.items.length % 2 !== 0) flat.complete = false;
    } else if (node.entries.has('Nums')) {
      flat.complete = false;
    }
    const kids = await load(node.entries.get('Kids'));
    if (kids?.kind === 'array') stack.push(...kids.items);
    else if (node.entries.has('Kids')) flat.complete = false;
  }
  return flat;
}

interface StructureCandidate {
  objectNumber: number;
  change: RevisionObjectChange['change'];
  type: string | null;
  ownClass: DocMdpChangeClass;
  bookkeeping: boolean;
}

/**
 * What a revision wrote into the structure tree only to tag the annotations it
 * added: the new structure elements whose kids are all object references to
 * those annotations, those OBJRs, the parents whose /K gained such an element,
 * the structure tree root, and the parent-tree nodes that gained their keys.
 *
 * ISO 32000-2 Table 257 says nothing about the structure tree. Counting this as
 * part of "annotation creation" is this server's reading, not the standard's.
 */
async function annotationStructure(
  candidates: readonly StructureCandidate[],
  view: RevisionView,
  previousView: RevisionView,
  root: CosObject | undefined,
  previousRoot: CosObject | undefined,
): Promise<Map<number, Reclassified>> {
  const result = new Map<number, Reclassified>();
  const live = candidates.filter((c) => !c.bookkeeping && c.change !== 'freed');
  const addedAnnotations = new Set(
    live
      .filter((c) => c.change === 'added' && c.ownClass === 'annotation')
      .map((c) => c.objectNumber),
  );
  if (addedAnnotations.size === 0) return result;
  const added = new Set(live.filter((c) => c.change === 'added').map((c) => c.objectNumber));

  // 021 — added elements whose kids are all OBJRs to annotations added here.
  const elements = new Set<number>();
  for (const candidate of live) {
    if (candidate.change !== 'added' || candidate.type !== 'StructElem') continue;
    const element = dictOf(await view.load(candidate.objectNumber));
    if (!element) continue;
    const kids = kidsOf(element);
    const objrs: number[] = [];
    let onlyAnnotations = kids.length > 0;
    for (const kid of kids) {
      // An OBJR written here is either a new object or a direct dictionary.
      if (kid.kind === 'ref' && !added.has(kid.objectNumber)) {
        onlyAnnotations = false;
        break;
      }
      const objr = dictOf(kid.kind === 'ref' ? await view.load(kid.objectNumber) : kid);
      const type = objr?.entries.get('Type');
      const target = objr?.entries.get('Obj');
      if (
        type?.kind !== 'name' ||
        type.value !== 'OBJR' ||
        target?.kind !== 'ref' ||
        !addedAnnotations.has(target.objectNumber)
      ) {
        onlyAnnotations = false;
        break;
      }
      if (kid.kind === 'ref') objrs.push(kid.objectNumber);
    }
    if (!onlyAnnotations) continue;
    elements.add(candidate.objectNumber);
    result.set(candidate.objectNumber, {
      changeClass: 'annotation',
      role: `${STRUCTURE_ROLE}: structure element of an added annotation`,
    });
    for (const objr of objrs) {
      result.set(objr, {
        changeClass: 'annotation',
        role: `${STRUCTURE_ROLE}: object reference (OBJR) to an added annotation`,
      });
    }
  }
  if (elements.size === 0) return result;

  // 024 — the parent tree may only gain keys whose value is one of `elements`.
  const rootOf = async (v: RevisionView, catalog: CosObject | undefined) =>
    dictOf(
      await (async () => {
        const dict = dictOf(catalog?.kind === 'ref' ? await v.load(catalog.objectNumber) : catalog);
        const structRoot = dict?.entries.get('StructTreeRoot');
        return structRoot?.kind === 'ref' ? v.load(structRoot.objectNumber) : structRoot;
      })(),
    );
  const structRoot = await rootOf(view, root);
  const previousStructRoot = await rootOf(previousView, previousRoot);
  const tree = await flattenNumberTree(view, structRoot?.entries.get('ParentTree'));
  const previousTree = await flattenNumberTree(
    previousView,
    previousStructRoot?.entries.get('ParentTree'),
  );
  const elementRefs = new Set([...elements].map((n) => `${n} 0 R`));
  let existingKeyChanged = false;
  for (const [key, value] of previousTree.entries) {
    if (tree.entries.get(key) !== value) existingKeyChanged = true;
  }
  let gained = 0;
  let gainedOther = false;
  for (const [key, value] of tree.entries) {
    if (previousTree.entries.has(key)) continue;
    if (elementRefs.has(value)) gained += 1;
    else gainedOther = true;
  }
  const treeRead = tree.complete && previousTree.complete;
  const treeOk = treeRead && !existingKeyChanged && !gainedOther;
  for (const candidate of live) {
    if (!tree.nodes.has(candidate.objectNumber) || result.has(candidate.objectNumber)) continue;
    if (!treeRead) {
      result.set(candidate.objectNumber, {
        changeClass: 'unknown',
        role: `${STRUCTURE_ROLE} (parent tree not readable in this or the previous revision)`,
      });
    } else if (existingKeyChanged) {
      result.set(candidate.objectNumber, {
        changeClass: 'content',
        role: 'parent tree (a key of the previous revision changed or was removed)',
      });
    } else if (treeOk && gained > 0) {
      result.set(candidate.objectNumber, {
        changeClass: 'annotation',
        role: `${STRUCTURE_ROLE}: parent tree entry of an added annotation`,
      });
    }
  }

  // 022 / 023 — a rewritten element or root whose only change carries `elements`.
  for (const candidate of live) {
    if (candidate.change !== 'modified' || result.has(candidate.objectNumber)) continue;
    if (candidate.type !== 'StructElem' && candidate.type !== 'StructTreeRoot') continue;
    const before = dictOf(await previousView.load(candidate.objectNumber));
    const after = dictOf(await view.load(candidate.objectNumber));
    if (!before || !after) {
      result.set(candidate.objectNumber, {
        changeClass: 'unknown',
        role: 'logical structure (previous revision not readable)',
      });
      continue;
    }
    const changed = changedKeys(before, after);
    if (changed.length === 0) continue;
    const isRoot = candidate.type === 'StructTreeRoot';
    const outside = changed.filter((key) =>
      isRoot ? !STRUCT_ROOT_CARRIED_KEYS.has(key) : key !== 'K',
    );
    let carried = outside.length === 0;
    if (carried && changed.includes('K')) {
      const inserted = insertedKids(kidsOf(before), kidsOf(after), elements);
      carried = inserted !== null && inserted > 0;
    }
    if (carried && isRoot && changed.includes('ParentTreeNextKey')) {
      const was = before.entries.get('ParentTreeNextKey');
      const now = after.entries.get('ParentTreeNextKey');
      carried = now?.kind === 'integer' && (was?.kind !== 'integer' || now.value > was.value);
    }
    if (carried && isRoot && !treeRead) {
      result.set(candidate.objectNumber, {
        changeClass: 'unknown',
        role: `${STRUCTURE_ROLE} (parent tree not readable in this or the previous revision)`,
      });
      continue;
    }
    if (carried && isRoot && !treeOk) carried = false;
    if (!carried) continue; // stays what its own bytes say: content
    result.set(candidate.objectNumber, {
      changeClass: 'annotation',
      role: isRoot
        ? `${STRUCTURE_ROLE}: structure tree root (changed: ${changed.map((k) => `/${k}`).join(', ')})`
        : `${STRUCTURE_ROLE}: parent of the structure element of an added annotation`,
    });
  }
  return result;
}

/* ------------------------------------------------------------------ *
 * what a revision's trailer changed (SPEC-VERIFY-VERIFY-INTEGRITY-012 / 013)
 * ------------------------------------------------------------------ */

/** Trailer entries compared between a revision and the one before it. */
const TRAILER_KEYS = ['Root', 'Info', 'Encrypt'] as const;

/** How a trailer value is shown: by reference, or as a direct object. */
function trailerValueLabel(value: CosObject | undefined): string | null {
  if (value === undefined || value.kind === 'null') return null;
  return value.kind === 'ref'
    ? `${value.objectNumber} ${value.generationNumber} R`
    : 'direct object';
}

/**
 * Entries of this revision's trailer that differ from the previous revision's.
 * A trailer is not an object, so none of this shows in the object changes.
 *
 * - `/Root` — the two catalogs are compared entry by entry, with the rule a
 *   rewritten catalog gets (SPEC-...-011). A trailer without `/Root` is
 *   `unknown`: which catalog a reader then uses is not defined here.
 * - `/Info` — `housekeeping`, as a rewritten /Info dictionary is.
 * - `/Encrypt` — `content`: it changes how every string and stream is read.
 */
async function trailerChangesOf(
  previousTrailer: CosDict,
  trailer: CosDict,
  previousView: RevisionView,
  view: RevisionView,
): Promise<RevisionTrailerChange[]> {
  const out: RevisionTrailerChange[] = [];
  for (const key of TRAILER_KEYS) {
    const before = previousTrailer.entries.get(key);
    const after = trailer.entries.get(key);
    if (writtenForm(before) === writtenForm(after)) continue;
    const labels = { before: trailerValueLabel(before), after: trailerValueLabel(after) };
    if (key === 'Root') {
      if (labels.after === null) {
        out.push({
          key,
          ...labels,
          role: 'document catalog (no /Root in the trailer of this revision)',
          changeClass: 'unknown',
        });
        continue;
      }
      const beforeDict =
        before?.kind === 'ref' ? dictOf(await previousView.load(before.objectNumber)) : null;
      const afterDict = after?.kind === 'ref' ? dictOf(await view.load(after.objectNumber)) : null;
      const { role, changeClass } = classifyTreeObject(
        'Catalog',
        'document catalog replaced',
        'modified',
        beforeDict,
        afterDict,
      );
      out.push({ key, ...labels, role, changeClass });
    } else if (key === 'Info') {
      out.push({
        key,
        ...labels,
        role: 'document information dictionary',
        changeClass: 'housekeeping',
      });
    } else {
      out.push({ key, ...labels, role: 'encryption dictionary', changeClass: 'content' });
    }
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * public entry point
 * ------------------------------------------------------------------ */

export interface RevisionDiffInput {
  bytes: Uint8Array;
  /**
   * End offset (`ByteRange[2] + ByteRange[3]`) of each signature, with the
   * field name when it is readable. Used to say which revisions were appended
   * after a given signature was made — not to judge them.
   */
  signedRanges: { fieldName: string | null; endOffset: number }[];
}

export interface RevisionDiffResult {
  revisions: RevisionSummary[];
  /** true when the chain could not be followed all the way back */
  truncated: boolean;
  /**
   * true when the file's last `startxref` did not point at a parseable
   * cross-reference section, so the chain had to be entered from an older one.
   * The trailing bytes are then NOT represented by any revision listed here.
   */
  newestSectionUnreadable: boolean;
  /**
   * true when the file is linearised (ISO 32000-2 Annex F): its first-page and
   * main cross-reference sections were merged back into the one revision they
   * belong to, instead of being reported as an incremental update.
   */
  linearized: boolean;
}

/**
 * Build the per-revision object diff. Returns `null` when the cross-reference
 * chain cannot be walked — a partial answer here would be indistinguishable
 * from "nothing changed", which is the one thing this must never imply.
 */
export async function diffRevisions(input: RevisionDiffInput): Promise<RevisionDiffResult | null> {
  const { bytes, signedRanges } = input;
  const walked = await walkXrefChain(bytes, undefined, { onDebug: logger.debug });
  if (!walked) {
    logger.debug(CONTEXT, 'cross-reference chain could not be walked');
    return null;
  }

  const seen = new Map<number, XrefEntry>();
  const revisions: RevisionSummary[] = [];

  // The catalog in force: this section's trailer /Root, or the last one seen.
  let root: CosObject | undefined;
  // The trailer of the revision before this one (SPEC-VERIFY-VERIFY-INTEGRITY-012).
  let previousTrailer: CosDict | null = null;

  // The document as it stands after the newest revision, and what its pages
  // draw. Built on first use (SPEC-VERIFY-VERIFY-INTEGRITY-006).
  let newestPageContent: Promise<Reach> | null = null;
  const pageContentOfNewest = (): Promise<Reach> => {
    if (!newestPageContent) {
      const entries = new Map<number, XrefEntry>();
      let newestRoot: CosObject | undefined;
      for (const section of walked.sections) {
        for (const [objectNumber, entry] of section.entries) entries.set(objectNumber, entry);
        newestRoot = section.trailer.entries.get('Root') ?? newestRoot;
      }
      newestPageContent = pageContentObjectNumbers(
        new RevisionView(bytes, walked.origin, entries),
        newestRoot,
      );
    }
    return newestPageContent;
  };

  for (const [index, section] of walked.sections.entries()) {
    const eof = indexOfBytes(bytes, '%%EOF', section.offset);
    const endOffset = eof < 0 ? null : eof + '%%EOF'.length;
    /** Changed objects before typing: a full save can hold six figures of them. */
    const raw: {
      objectNumber: number;
      entry: XrefEntry;
      change: RevisionObjectChange['change'];
      selfXref: boolean;
    }[] = [];

    if (index > 0) {
      const objectNumbers = [...section.entries.keys()].sort((a, b) => a - b);
      for (const objectNumber of objectNumbers) {
        if (objectNumber === 0) continue; // head of the free list, always present
        const entry = section.entries.get(objectNumber);
        if (!entry) continue;
        const previous = seen.get(objectNumber);

        let change: RevisionObjectChange['change'];
        if (readsAsNull(entry)) {
          if (!previous || readsAsNull(previous)) continue; // freed twice, or never used
          change = 'freed';
        } else if (!previous || readsAsNull(previous)) {
          change = 'added';
        } else if (
          previous.type === 'in-use' &&
          entry.type === 'in-use' &&
          previous.offset === entry.offset
        ) {
          continue; // re-declared at the same offset: not a rewrite
        } else {
          change = 'modified';
        }

        raw.push({
          objectNumber,
          entry,
          change,
          // A revision's own cross-reference stream is bookkeeping, not content.
          selfXref: section.selfObjectNumber === objectNumber,
        });
      }
    }

    // The document as the previous revision left it, for SPEC-...-009..011.
    const previousEntries = index > 0 ? new Map(seen) : null;
    const previousView =
      previousEntries && raw.length > 0
        ? new RevisionView(bytes, walked.origin, previousEntries)
        : null;
    const previousRoot = root;
    for (const [objectNumber, entry] of section.entries) seen.set(objectNumber, entry);

    // SPEC-VERIFY-VERIFY-INTEGRITY-012 / 013 (#103): what the trailer itself changed.
    const trailerChanges =
      previousEntries && previousTrailer
        ? await trailerChangesOf(
            previousTrailer,
            section.trailer,
            previousView ?? new RevisionView(bytes, walked.origin, previousEntries),
            new RevisionView(bytes, walked.origin, new Map(seen)),
          )
        : null;
    previousTrailer = section.trailer;

    // SPEC-VERIFY-VERIFY-INTEGRITY-003 (#42): what the DSS of *this* revision
    // reaches is validation data, whatever its own /Type or keys say. Read
    // through this revision's view, so an object later dropped from the DSS
    // is still DSS data in the revision that wrote it.
    root = section.trailer.entries.get('Root') ?? root;
    const view =
      index > 0 && raw.length > 0 ? new RevisionView(bytes, walked.origin, new Map(seen)) : null;
    const fromDss = view ? await dssObjectNumbers(view, root) : new Set<number>();

    // Typing means reading the object's raw bytes, so it is done for a bounded
    // candidate set rather than for every object of a full save. Candidates are
    // taken in object-number order with the section's own cross-reference
    // stream pushed to the back, since that one is always bookkeeping.
    const candidates = raw
      .sort((a, b) => Number(a.selfXref) - Number(b.selfXref) || a.objectNumber - b.objectNumber)
      .slice(0, MAX_CHANGES_PER_REVISION * PEEK_BUDGET_FACTOR);
    const peekedCandidates = candidates.map((candidate) => {
      const { entry, selfXref } = candidate;
      // §7.5.2 — the entry's offset is measured from the header, not byte 0.
      const peeked =
        entry.type === 'in-use' ? peekObject(bytes, walked.origin + entry.offset) : null;
      const bookkeeping = selfXref || peeked?.type === 'XRef' || peeked?.type === 'ObjStm';
      return { ...candidate, peeked, bookkeeping, ownClass: classifyChange(peeked, bookkeeping) };
    });

    // SPEC-VERIFY-VERIFY-INTEGRITY-006 (#96): what the /AP of a non-Widget
    // annotation written by this revision reaches is part of that annotation,
    // whatever its own /Type says — unless page content can draw it too, in
    // this revision or in the newest one. Then it stays what its own bytes say.
    const changedAnnotations = peekedCandidates
      .filter((c) => c.change !== 'freed' && c.ownClass === 'annotation')
      .map((c) => c.objectNumber);
    const fromAppearance =
      view && changedAnnotations.length > 0
        ? await appearanceObjectNumbers(view, changedAnnotations)
        : new Set<number>();
    const isAppearancePart = (c: (typeof peekedCandidates)[number]): boolean =>
      c.change !== 'freed' &&
      fromAppearance.has(c.objectNumber) &&
      (c.ownClass === 'content' || c.ownClass === 'unknown') &&
      !NEVER_APPEARANCE_TYPES.has(c.peeked?.type ?? '');
    // SPEC-VERIFY-VERIFY-INTEGRITY-017..019 (#99): what this revision added
    // below the /AP of a Widget it signed or filled in is part of that form
    // change. What the /AP of any other Widget it wrote reaches is not.
    const changedWidgets = peekedCandidates.filter(
      (c) => c.change !== 'freed' && !c.bookkeeping && c.peeked?.subtype === 'Widget',
    );
    const addedSignatures = new Set(
      peekedCandidates
        .filter((c) => c.change === 'added' && c.ownClass === 'signature')
        .map((c) => c.objectNumber),
    );
    const eligibleWidgets: number[] = [];
    const otherWidgets: number[] = [];
    if (view && previousView) {
      for (const widget of changedWidgets) {
        const eligible = await isSignedOrFilledWidget(widget, view, previousView, addedSignatures);
        (eligible ? eligibleWidgets : otherWidgets).push(widget.objectNumber);
      }
    }
    const fromFieldAppearance =
      view && eligibleWidgets.length > 0
        ? await appearanceObjectNumbers(view, eligibleWidgets)
        : new Set<number>();
    const fromOtherWidgets =
      view && fromFieldAppearance.size > 0 && otherWidgets.length > 0
        ? await appearanceObjectNumbers(view, otherWidgets)
        : new Set<number>();
    const isFieldAppearancePart = (c: (typeof peekedCandidates)[number]): boolean =>
      c.change === 'added' &&
      fromFieldAppearance.has(c.objectNumber) &&
      !fromOtherWidgets.has(c.objectNumber) &&
      !fromAppearance.has(c.objectNumber) &&
      (c.ownClass === 'content' || c.ownClass === 'unknown') &&
      !NEVER_APPEARANCE_TYPES.has(c.peeked?.type ?? '');
    let pageContent: Reach = { found: new Set<number>(), complete: true };
    if (
      view &&
      (peekedCandidates.some(isAppearancePart) || peekedCandidates.some(isFieldAppearancePart))
    ) {
      const here = await pageContentObjectNumbers(view, root);
      const newest = await pageContentOfNewest();
      pageContent = {
        found: new Set([...here.found, ...newest.found]),
        complete: here.complete && newest.complete,
      };
    }

    // SPEC-VERIFY-VERIFY-INTEGRITY-009..011 (#100): a page, a page-tree node
    // and the catalog are housekeeping only when the rewrite changed nothing
    // but the entries a permitted change carries along.
    const treeObjects = new Map<number, Reclassified>();
    if (view && previousView) {
      const currentRootNumber = root?.kind === 'ref' ? root.objectNumber : null;
      for (const { objectNumber, change, peeked, bookkeeping } of peekedCandidates) {
        const type = peeked?.type;
        if (bookkeeping || change === 'freed') continue;
        if (type !== 'Page' && type !== 'Pages' && type !== 'Catalog') continue;
        // The catalog in force is compared with the catalog that was in force.
        const beforeNumber =
          type === 'Catalog' && objectNumber === currentRootNumber && previousRoot?.kind === 'ref'
            ? previousRoot.objectNumber
            : objectNumber;
        const before =
          type !== 'Catalog' && change === 'added'
            ? null
            : dictOf(await previousView.load(beforeNumber));
        const after = dictOf(await view.load(objectNumber));
        treeObjects.set(
          objectNumber,
          classifyTreeObject(type, describeRole(peeked) ?? type, change, before, after),
        );
      }
    }

    // SPEC-VERIFY-VERIFY-INTEGRITY-021..025 (pdf-writer-mcp#106): what this
    // revision wrote into the structure tree only to tag an annotation it added.
    const structureObjects =
      view && previousView
        ? await annotationStructure(
            peekedCandidates.map((c) => ({
              objectNumber: c.objectNumber,
              change: c.change,
              type: c.peeked?.type ?? null,
              ownClass: c.ownClass,
              bookkeeping: Boolean(c.bookkeeping),
            })),
            view,
            previousView,
            root,
            previousRoot,
          )
        : new Map<number, Reclassified>();

    const typed = peekedCandidates.map((candidate) => {
      const { objectNumber, entry, change, peeked, bookkeeping, ownClass } = candidate;
      const validationData = !bookkeeping && change !== 'freed' && fromDss.has(objectNumber);
      const appearance =
        !validationData && isAppearancePart(candidate) && !pageContent.found.has(objectNumber);
      const fieldAppearance =
        !validationData && isFieldAppearancePart(candidate) && !pageContent.found.has(objectNumber);
      let role = describeRole(peeked);
      let changeClass = ownClass;
      if (validationData) {
        role = DSS_ROLE;
        changeClass = 'signature';
      } else if (treeObjects.has(objectNumber)) {
        const reclassified = treeObjects.get(objectNumber);
        if (reclassified) ({ role, changeClass } = reclassified);
      } else if (structureObjects.has(objectNumber)) {
        const reclassified = structureObjects.get(objectNumber);
        if (reclassified) ({ role, changeClass } = reclassified);
      } else if (appearance && pageContent.complete) {
        role = role ? `${APPEARANCE_ROLE}: ${role}` : APPEARANCE_ROLE;
        changeClass = 'annotation';
      } else if (appearance) {
        role = APPEARANCE_ROLE_UNDETERMINED;
        changeClass = 'unknown';
      } else if (fieldAppearance && pageContent.complete) {
        role = role ? `${FIELD_APPEARANCE_ROLE}: ${role}` : FIELD_APPEARANCE_ROLE;
        changeClass = 'form-fill';
      } else if (fieldAppearance) {
        role = FIELD_APPEARANCE_ROLE_UNDETERMINED;
        changeClass = 'unknown';
      }
      const item: RevisionObjectChange = {
        objectNumber,
        generation: generationOf(entry),
        change,
        type: peeked?.type ?? null,
        subtype: peeked?.subtype ?? null,
        role,
        changeClass,
        bookkeeping,
        inObjectStream: entry.type === 'compressed',
      };
      return item;
    });
    // When the list has to be cut, keep the objects a reviewer can act on.
    // Rank 0 — the object's type could be read, so the entry says something.
    // Rank 1 — inside an object stream: real, but nothing beyond its number.
    // Rank 2 — cross-reference / object streams, rewritten by every save.
    const rank = (change: RevisionObjectChange): number => {
      if (change.bookkeeping) return 2;
      if (change.type === null && change.role === null) return 1;
      return 0;
    };
    const listed = typed
      .sort((a, b) => rank(a) - rank(b) || a.objectNumber - b.objectNumber)
      .slice(0, MAX_CHANGES_PER_REVISION);

    revisions.push({
      index: index + 1,
      xrefOffset: section.offset,
      endOffset,
      xrefKind: section.kind,
      objectCount: section.entries.size,
      changeCount: index === 0 ? 0 : raw.length,
      changesTruncated: listed.length < raw.length,
      changes: index === 0 ? null : listed,
      trailerChanges,
      // The cross-reference section of a revision sits at its end, so a
      // section starting past a signed range means the revision was appended
      // after that signature was made.
      afterSignatures: signedRanges
        .filter((range) => range.endOffset <= section.offset)
        .map((range) => range.fieldName),
    });
  }

  return {
    revisions,
    truncated: walked.truncated,
    newestSectionUnreadable: walked.newestSectionUnreadable,
    linearized: walked.linearized,
  };
}
