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
import type { DocMdpChangeClass, RevisionObjectChange, RevisionSummary } from '../types.js';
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
  // change (its /Annots array gains an entry). Its *content* is a different
  // object (the stream /Contents points at), which classifies as `content`.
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

    for (const [objectNumber, entry] of section.entries) seen.set(objectNumber, entry);

    // SPEC-VERIFY-VERIFY-INTEGRITY-003 (#42): what the DSS of *this* revision
    // reaches is validation data, whatever its own /Type or keys say. Read
    // through this revision's view, so an object later dropped from the DSS
    // is still DSS data in the revision that wrote it.
    root = section.trailer.entries.get('Root') ?? root;
    const fromDss =
      index > 0 && raw.length > 0
        ? await dssObjectNumbers(new RevisionView(bytes, walked.origin, new Map(seen)), root)
        : new Set<number>();

    // Typing means reading the object's raw bytes, so it is done for a bounded
    // candidate set rather than for every object of a full save. Candidates are
    // taken in object-number order with the section's own cross-reference
    // stream pushed to the back, since that one is always bookkeeping.
    const candidates = raw
      .sort((a, b) => Number(a.selfXref) - Number(b.selfXref) || a.objectNumber - b.objectNumber)
      .slice(0, MAX_CHANGES_PER_REVISION * PEEK_BUDGET_FACTOR);
    const typed = candidates.map(({ objectNumber, entry, change, selfXref }) => {
      // §7.5.2 — the entry's offset is measured from the header, not byte 0.
      const peeked =
        entry.type === 'in-use' ? peekObject(bytes, walked.origin + entry.offset) : null;
      const bookkeeping = selfXref || peeked?.type === 'XRef' || peeked?.type === 'ObjStm';
      const validationData = !bookkeeping && change !== 'freed' && fromDss.has(objectNumber);
      const item: RevisionObjectChange = {
        objectNumber,
        generation: generationOf(entry),
        change,
        type: peeked?.type ?? null,
        subtype: peeked?.subtype ?? null,
        role: validationData ? DSS_ROLE : describeRole(peeked),
        changeClass: validationData ? 'signature' : classifyChange(peeked, bookkeeping),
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
