/**
 * The hidden AI mark (specs/ai-mark.md, draft 2; HQ room 2026-12-29-340 item
 * 1, -346, -356). One XMP packet, in the IPTC words photo tools and exiftool
 * read, written onto a file's finished bytes:
 * - a PNG gets one uncompressed iTXt chunk, keyword XML:com.adobe.xmp, before
 *   its first IDAT;
 * - a GIF gets the XMP application extension (the packet and the 258-byte
 *   magic trailer of the XMP spec, part 3) and one Comment extension, before
 *   its first image and after its loop block.
 * The pixels are never re-encoded: every other byte is kept as it was.
 *
 * The packet says what made the picture and when, a random file id, and
 * nothing about a person: no name, email, account or user id, job or
 * generation id, prompt word, file name, device or place. The field list is
 * fixed (MARK_FIELDS) and a test holds the packet to it.
 *
 * readMark reads any file's XMP in the browser, ours or another tool's; it
 * sends nothing anywhere.
 */

/** Our own namespace for the two fields IPTC has no word for. */
export const AI_MARK_NS = 'https://spritebrew.com/ns/ai-mark/1.0/';
export const DST_TRAINED = 'http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia';
export const DST_COMPOSITE = 'http://cv.iptc.org/newscodes/digitalsourcetype/compositeWithTrainedAlgorithmicMedia';
export const MARK_DESCRIPTION = 'Made with AI in SpriteBrew.';
export const XMP_KEYWORD = 'XML:com.adobe.xmp';

const NS = {
  x: 'adobe:ns:meta/',
  rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  Iptc4xmpExt: 'http://iptc.org/std/Iptc4xmpExt/2008-02-29/',
  xmp: 'http://ns.adobe.com/xap/1.0/',
  xmpMM: 'http://ns.adobe.com/xap/1.0/mm/',
  dc: 'http://purl.org/dc/elements/1.1/',
  sb: AI_MARK_NS,
} as const;

/** Every field the packet may hold, as written; no other is ever written. */
export const MARK_FIELDS = [
  'Iptc4xmpExt:DigitalSourceType',
  'xmp:CreatorTool',
  'xmp:CreateDate',
  'xmp:ModifyDate',
  'xmpMM:InstanceID',
  'sb:AIAction',
  'sb:EditedByPerson',
  'dc:description',
] as const;

/** The only fields that may be missing (HQ -346 item 2, -356 item 2). */
export const OPTIONAL_FIELDS = ['xmp:CreateDate', 'sb:AIAction', 'sb:EditedByPerson'] as const;

export type AiAction = 'created' | 'altered';

/**
 * What a picture's source knows about it. Every field may be unknown, and an
 * unknown one is left out of the file, never guessed.
 * - createdAt: when the AI made the picture, ms since 1970.
 * - action: `created` from words; `altered` when the AI changed a picture it
 *   was given.
 * - editedByPerson: true once a person changed it in the editor (or it came
 *   in already marked), false for a picture as the AI made it.
 */
export interface AiSource {
  createdAt?: number;
  action?: AiAction;
  editedByPerson?: boolean;
}

/** The values written for one file. */
export interface AiMarkFields {
  digitalSourceType: string;
  creatorTool: string;
  createDate?: string;
  modifyDate: string;
  instanceId: string;
  aiAction?: AiAction;
  editedByPerson?: boolean;
}

/** A time as XMP writes it here: UTC, to the second. */
export function xmpDate(ms: number): string {
  return new Date(Math.floor(ms / 1000) * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/** A version 4 UUID from the browser's random numbers; never derived from
 *  anything. */
export function randomId(): string {
  const c = globalThis.crypto;
  if (typeof c?.randomUUID === 'function') return c.randomUUID();
  const b = new Uint8Array(16);
  c.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (v) => v.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function isTime(ms: unknown): ms is number {
  return typeof ms === 'number' && Number.isFinite(ms) && ms > 0 && ms < 8.64e15;
}

/** The fields for one file written at `now`, by SpriteBrew `version`
 *  (null: the version cannot be told, so "SpriteBrew" alone), with file id
 *  `id`. Pure. */
export function markFields(source: AiSource, at: { version: string | null; now: number; id: string }): AiMarkFields {
  const f: AiMarkFields = {
    digitalSourceType: source.editedByPerson === true ? DST_COMPOSITE : DST_TRAINED,
    creatorTool: at.version ? `SpriteBrew ${at.version}` : 'SpriteBrew',
    modifyDate: xmpDate(at.now),
    instanceId: `xmp.iid:${at.id}`,
  };
  if (isTime(source.createdAt)) f.createDate = xmpDate(source.createdAt);
  if (source.action === 'created' || source.action === 'altered') f.aiAction = source.action;
  if (typeof source.editedByPerson === 'boolean') f.editedByPerson = source.editedByPerson;
  return f;
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** The XMP packet for these fields: UTF-8 text with no zero byte, so a GIF
 *  can carry it as XMP's own extension asks. */
export function xmpPacket(f: AiMarkFields): string {
  const attrs = [
    `Iptc4xmpExt:DigitalSourceType="${esc(f.digitalSourceType)}"`,
    `xmp:CreatorTool="${esc(f.creatorTool)}"`,
    ...(f.createDate ? [`xmp:CreateDate="${esc(f.createDate)}"`] : []),
    `xmp:ModifyDate="${esc(f.modifyDate)}"`,
    `xmpMM:InstanceID="${esc(f.instanceId)}"`,
    ...(f.aiAction ? [`sb:AIAction="${f.aiAction}"`] : []),
    ...(typeof f.editedByPerson === 'boolean' ? [`sb:EditedByPerson="${f.editedByPerson ? 'True' : 'False'}"`] : []),
  ];
  const xmlns = (['Iptc4xmpExt', 'xmp', 'xmpMM', 'dc', 'sb'] as const).map((p) => `xmlns:${p}="${NS[p]}"`);
  return (
    '<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>' +
    `<x:xmpmeta xmlns:x="${NS.x}"><rdf:RDF xmlns:rdf="${NS.rdf}">` +
    `<rdf:Description rdf:about="" ${xmlns.join(' ')} ${attrs.join(' ')}>` +
    `<dc:description><rdf:Alt><rdf:li xml:lang="x-default">${esc(MARK_DESCRIPTION)}</rdf:li></rdf:Alt></dc:description>` +
    '</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="r"?>'
  );
}

const enc = new TextEncoder();

// ─── PNG ───

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const GIF_SIG = [0x47, 0x49, 0x46, 0x38];

export function isPng(b: Uint8Array): boolean {
  return b.length >= 8 && PNG_SIG.every((v, i) => b[i] === v);
}

export function isGif(b: Uint8Array): boolean {
  return b.length >= 6 && GIF_SIG.every((v, i) => b[i] === v) && (b[4] === 0x37 || b[4] === 0x39) && b[5] === 0x61;
}

let crcTable: Uint32Array | null = null;
function crc32(parts: Uint8Array[]): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (const p of parts) for (let i = 0; i < p.length; i++) c = crcTable[(c ^ p[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function u32(b: Uint8Array, at: number): number {
  return ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;
}

interface PngChunk { type: string; start: number; data: Uint8Array; end: number }

/** The chunks of a PNG, or null when they do not chain to IEND. */
function pngChunks(b: Uint8Array): PngChunk[] | null {
  if (!isPng(b)) return null;
  const out: PngChunk[] = [];
  let at = 8;
  while (at + 12 <= b.length) {
    const len = u32(b, at);
    const end = at + 12 + len;
    if (len > 0x7fffffff || end > b.length) return null;
    const type = String.fromCharCode(b[at + 4], b[at + 5], b[at + 6], b[at + 7]);
    out.push({ type, start: at, data: b.subarray(at + 8, at + 8 + len), end });
    at = end;
    if (type === 'IEND') return out;
  }
  return null;
}

function keywordOf(data: Uint8Array): string {
  const z = data.indexOf(0);
  return z < 0 ? '' : String.fromCharCode(...data.subarray(0, Math.min(z, 79)));
}

function isXmpChunk(c: PngChunk): boolean {
  return (c.type === 'iTXt' || c.type === 'tEXt' || c.type === 'zTXt') && keywordOf(c.data) === XMP_KEYWORD;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const t = enc.encode(type);
  const out = new Uint8Array(12 + data.length);
  const v = new DataView(out.buffer);
  v.setUint32(0, data.length);
  out.set(t, 4);
  out.set(data, 8);
  v.setUint32(8 + data.length, crc32([t, data]));
  return out;
}

/** The iTXt chunk holding a packet, uncompressed, with no language. */
export function xmpItxt(packet: string): Uint8Array {
  const kw = enc.encode(XMP_KEYWORD);
  const text = enc.encode(packet);
  const data = new Uint8Array(kw.length + 5 + text.length);
  data.set(kw, 0);
  // keyword, 0, compression flag 0, method 0, empty language, 0, empty translated keyword, 0
  data.set(text, kw.length + 5);
  return chunk('iTXt', data);
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** The PNG with the mark before its first IDAT. Any XMP it held before is
 *  replaced, so a file marked twice holds one packet. Throws when the bytes
 *  are not a whole PNG. */
export function markPng(bytes: Uint8Array, f: AiMarkFields): Uint8Array {
  const chunks = pngChunks(bytes);
  const idat = chunks ? chunks.findIndex((c) => c.type === 'IDAT') : -1;
  if (!chunks || idat < 0 || chunks[0].type !== 'IHDR') throw new Error('Not a PNG this can mark');
  // Straight after IHDR, so still before the first IDAT, and an animated
  // PNG's fcTL stays next to its IDAT (AUDIT S4AIM-L9).
  const parts: Uint8Array[] = [bytes.subarray(0, 8)];
  chunks.forEach((c, i) => {
    if (!isXmpChunk(c)) parts.push(bytes.subarray(c.start, c.end));
    if (i === 0) parts.push(xmpItxt(xmpPacket(f)));
  });
  // Bytes after IEND stay as they were (AUDIT S4AIM-L8).
  parts.push(bytes.subarray(chunks[chunks.length - 1].end));
  return concat(parts);
}

// ─── GIF ───

const XMP_APP_ID = 'XMP DataXMP';

/** XMP part 3's magic trailer: 0x01, 0xFF down to 0x00, then the block
 *  terminator. A reader that takes the packet as sub-blocks lands on the
 *  terminator. */
export function xmpGifTrailer(): Uint8Array {
  const t = new Uint8Array(258);
  t[0] = 0x01;
  for (let i = 0; i < 256; i++) t[1 + i] = 0xff - i;
  t[257] = 0x00;
  return t;
}

function gifAppExt(packet: string): Uint8Array {
  return concat([new Uint8Array([0x21, 0xff, 0x0b]), enc.encode(XMP_APP_ID), enc.encode(packet), xmpGifTrailer()]);
}

function gifComment(text: string): Uint8Array {
  const t = enc.encode(text);
  const parts: Uint8Array[] = [new Uint8Array([0x21, 0xfe])];
  for (let i = 0; i < t.length; i += 255) {
    const piece = t.subarray(i, Math.min(t.length, i + 255));
    parts.push(new Uint8Array([piece.length]), piece);
  }
  parts.push(new Uint8Array([0]));
  return concat(parts);
}

interface GifBlock {
  /** 'ext' with its label, 'image', or 'end'. */
  kind: 'ext' | 'image' | 'end';
  label?: number;
  start: number;
  end: number;
}

/** The offset just past sub-blocks starting at `at`, or -1. */
function skipSubBlocks(b: Uint8Array, at: number): number {
  while (at < b.length) {
    const n = b[at];
    if (n === 0) return at + 1;
    at += 1 + n;
  }
  return -1;
}

/** Where a GIF's blocks start (after its header and color table), and its
 *  blocks up to the trailer; null when they do not chain. */
function gifBlocks(b: Uint8Array): { head: number; blocks: GifBlock[] } | null {
  if (!isGif(b) || b.length < 13) return null;
  const flags = b[10];
  let at = 13 + (flags & 0x80 ? 3 * (1 << ((flags & 7) + 1)) : 0);
  const head = at;
  const blocks: GifBlock[] = [];
  while (at < b.length) {
    const start = at;
    const tag = b[at];
    if (tag === 0x3b) {
      blocks.push({ kind: 'end', start, end: at + 1 });
      return { head, blocks };
    }
    if (tag === 0x21) {
      if (at + 2 > b.length) return null;
      const end = skipSubBlocks(b, at + 2);
      if (end < 0) return null;
      blocks.push({ kind: 'ext', label: b[at + 1], start, end });
      at = end;
    } else if (tag === 0x2c) {
      if (at + 10 > b.length) return null;
      const f = b[at + 9];
      let p = at + 10 + (f & 0x80 ? 3 * (1 << ((f & 7) + 1)) : 0);
      p += 1; // LZW minimum code size
      const end = p <= b.length ? skipSubBlocks(b, p) : -1;
      if (end < 0) return null;
      blocks.push({ kind: 'image', start, end });
      at = end;
    } else {
      return null;
    }
  }
  return null;
}

function isXmpAppExt(b: Uint8Array, blk: GifBlock): boolean {
  if (blk.kind !== 'ext' || blk.label !== 0xff || b[blk.start + 2] !== 11) return false;
  return String.fromCharCode(...b.subarray(blk.start + 3, blk.start + 14)) === XMP_APP_ID;
}

function isOurComment(b: Uint8Array, blk: GifBlock): boolean {
  if (blk.kind !== 'ext' || blk.label !== 0xfe) return false;
  const ours = gifComment(MARK_DESCRIPTION);
  return blk.end - blk.start === ours.length && ours.every((v, i) => b[blk.start + i] === v);
}

/** The GIF with the mark and the comment before its first image: before the
 *  first graphic control or image block, so after a loop block that comes
 *  first. An XMP packet it held before, and our own comment, are replaced.
 *  Throws when the bytes are not a whole GIF. */
export function markGif(bytes: Uint8Array, f: AiMarkFields): Uint8Array {
  const g = gifBlocks(bytes);
  if (!g) throw new Error('Not a GIF this can mark');
  const firstImage = g.blocks.findIndex((blk) => blk.kind === 'image' || (blk.kind === 'ext' && blk.label === 0xf9) || blk.kind === 'end');
  const parts: Uint8Array[] = [bytes.subarray(0, g.head)];
  g.blocks.forEach((blk, i) => {
    if (i === firstImage) parts.push(gifAppExt(xmpPacket(f)), gifComment(MARK_DESCRIPTION));
    if (!isXmpAppExt(bytes, blk) && !isOurComment(bytes, blk)) parts.push(bytes.subarray(blk.start, blk.end));
  });
  // Bytes after the trailer stay as they were (AUDIT S4AIM-L8).
  parts.push(bytes.subarray(g.blocks[g.blocks.length - 1].end));
  return concat(parts);
}

/** The bytes marked when they are a PNG or a GIF; any other bytes come back
 *  as they were. */
export function markBytes(bytes: Uint8Array, f: AiMarkFields): Uint8Array {
  if (isPng(bytes)) return markPng(bytes, f);
  if (isGif(bytes)) return markGif(bytes, f);
  return bytes;
}

// ─── Reading ───

/** What a file says about itself, as read. Every field may be missing. */
export interface ReadFields {
  digitalSourceType?: string;
  creatorTool?: string;
  createDate?: string;
  modifyDate?: string;
  instanceId?: string;
  aiAction?: AiAction;
  editedByPerson?: boolean;
}

export type MarkReading =
  /** Our mark: an AI source type, with CreatorTool "SpriteBrew ...". */
  | { kind: 'ours'; fields: ReadFields }
  /** Another tool's: an AI source type, from anything else. */
  | { kind: 'other'; fields: ReadFields }
  /** A PNG or GIF with no AI mark this can read. */
  | { kind: 'none' }
  /** Not a PNG or a GIF. */
  | { kind: 'not-png-gif' }
  /** Says it is a PNG or a GIF, and cannot be read as one. */
  | { kind: 'unreadable' };

/** Inflates zlib data, giving up past maxBytes; null on failure. */
export type Inflate = (data: Uint8Array, maxBytes: number) => Promise<Uint8Array | null>;

/** A packet longer than this is not read; ours is under 2 KB (HQ room
 *  2026-12-29-375, AUDIT S4AIM-M1). */
export const MAX_PACKET = 64 * 1024;

/** One budget for all the packets in a file, so many small ones cannot add
 *  up: each costs its length, and at least XMP_MIN_COST, counted before it
 *  is inflated. A file past it reads as carrying no mark (HQ room
 *  2026-12-29-394, REV-S5-M1). Ours is one packet under 2 KB. */
export const MAX_XMP_FILE = 256 * 1024;
export const XMP_MIN_COST = 4 * 1024;

/** The browser's inflater, bounded: output past maxBytes stops it. */
export const browserInflate: Inflate = async (data, maxBytes) => {
  if (typeof DecompressionStream !== 'function') return null;
  try {
    const ds = new DecompressionStream('deflate');
    const writer = ds.writable.getWriter();
    void writer.write(new Uint8Array(data)).then(() => writer.close()).catch(() => undefined);
    const reader = ds.readable.getReader();
    const parts: Uint8Array[] = [];
    let n = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      n += value.length;
      if (n > maxBytes) {
        void reader.cancel().catch(() => undefined);
        return null;
      }
      parts.push(value);
    }
    return concat(parts);
  } catch {
    return null;
  }
};

const dec = new TextDecoder('utf-8', { fatal: false });

/** A packet's text: UTF-8, or UTF-16 when it opens with a byte order mark
 *  (AUDIT S4AIM-L10). */
function packetText(b: Uint8Array): string {
  if (b.length >= 2 && b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le', { fatal: false }).decode(b.subarray(2));
  if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be', { fatal: false }).decode(b.subarray(2));
  return dec.decode(b);
}

/** The XMP text a PNG chunk holds, or null. */
async function pngChunkXmp(c: PngChunk, inflate: Inflate | null): Promise<string | null> {
  const d = c.data;
  const z = d.indexOf(0);
  if (z < 0) return null;
  if (c.type === 'tEXt') return dec.decode(d.subarray(z + 1));
  if (c.type === 'zTXt') {
    if (!inflate) return null;
    const out = await inflate(d.subarray(z + 2), MAX_PACKET);
    return out ? dec.decode(out) : null;
  }
  // iTXt: keyword 0 flag method language 0 translated 0 text
  const flag = d[z + 1];
  const lang = d.indexOf(0, z + 3);
  const tk = lang < 0 ? -1 : d.indexOf(0, lang + 1);
  if (tk < 0) return null;
  const text = d.subarray(tk + 1);
  if (flag === 0) return packetText(text);
  if (!inflate) return null;
  const out = await inflate(text, MAX_PACKET);
  return out ? dec.decode(out) : null;
}

/** The packet text in a GIF's XMP extension: from after its 11-byte name to
 *  the magic trailer (UTF-8 never holds 0xFF or 0xFE). */
function gifExtXmp(b: Uint8Array, blk: GifBlock): string | null {
  const from = blk.start + 14;
  for (let i = from; i + 1 < blk.end; i++) {
    if (b[i] === 0xff && b[i + 1] === 0xfe) return dec.decode(b.subarray(from, Math.max(from, i - 1)));
  }
  return null;
}

/** What one pass over a packet finds: the first value of each property,
 *  keyed by its namespace and local name ("uri local"), written as an
 *  attribute, as a simple element's text and as an rdf:resource. */
interface XmpScan {
  attrs: Map<string, string>;
  elems: Map<string, string>;
  res: Map<string, string>;
}

const RDF_NS = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#';
const isNameCh = (c: number) => (c >= 48 && c <= 58) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 45 || c === 46;
const isSpaceCh = (c: number) => c === 32 || c === 9 || c === 10 || c === 13;

/** Reads a packet in one pass, always moving forward, so its time grows with
 *  its length and no more (AUDIT S4AIM-M1). Names are read in the namespace
 *  in scope where they stand, a default namespace included (S4AIM-L10);
 *  comments, processing instructions and declarations are stepped over;
 *  CDATA is text. An element's text counts only when its own closing tag
 *  ends it. Each prefix keeps its bindings in a list, pushed where an
 *  element declares it and popped where that element closes, so a lookup
 *  reads the last one at once, however deep it stands (REV-S5-M1). */
function scanXmp(xml: string): XmpScan {
  const out: XmpScan = { attrs: new Map(), elems: new Map(), res: new Map() };
  const n = xml.length;
  type Scope = { tag: string; declared: string[] | null };
  const bindings = new Map<string, string[]>([['xml', ['http://www.w3.org/XML/1998/namespace']]]);
  const stack: Scope[] = [{ tag: '', declared: null }];
  const uriOf = (prefix: string): string | undefined => {
    const b = bindings.get(prefix);
    return b && b.length > 0 ? b[b.length - 1] : undefined;
  };
  const popScope = () => {
    const s = stack.pop();
    if (s?.declared) for (const p of s.declared) bindings.get(p)?.pop();
  };
  const key = (qname: string, isElement: boolean): string | null => {
    const colon = qname.indexOf(':');
    const prefix = colon < 0 ? '' : qname.slice(0, colon);
    if (colon < 0 && !isElement) return null;
    const uri = uriOf(prefix);
    return uri ? `${uri} ${qname.slice(colon + 1)}` : null;
  };
  let open: string | null = null;
  let text = '';
  let i = 0;
  while (i < n) {
    const lt = xml.indexOf('<', i);
    if (lt < 0) break;
    if (open !== null) text += xml.slice(i, lt);
    if (xml.startsWith('<!--', lt)) {
      const e = xml.indexOf('-->', lt + 4);
      if (e < 0) break;
      i = e + 3;
      continue;
    }
    if (xml.startsWith('<![CDATA[', lt)) {
      const e = xml.indexOf(']]>', lt + 9);
      if (e < 0) break;
      if (open !== null) text += xml.slice(lt + 9, e).replace(/&/g, '&amp;').replace(/</g, '&lt;');
      i = e + 3;
      continue;
    }
    const c1 = xml.charCodeAt(lt + 1);
    if (c1 === 63) {
      const e = xml.indexOf('?>', lt + 2);
      if (e < 0) break;
      i = e + 2;
      continue;
    }
    if (c1 === 33) {
      const e = xml.indexOf('>', lt + 2);
      if (e < 0) break;
      i = e + 1;
      continue;
    }
    if (c1 === 47) {
      // A closing tag: it ends the element on top only when it names it.
      let j = lt + 2;
      while (j < n && isNameCh(xml.charCodeAt(j))) j++;
      const name = xml.slice(lt + 2, j);
      if (stack.length > 1 && stack[stack.length - 1].tag === name) {
        if (open === name) {
          const k = key(name, true);
          if (k && !out.elems.has(k)) out.elems.set(k, text);
        }
        popScope();
      }
      open = null;
      text = '';
      i = j;
      continue;
    }
    open = null;
    text = '';
    let j = lt + 1;
    while (j < n && isNameCh(xml.charCodeAt(j))) j++;
    const tag = xml.slice(lt + 1, j);
    if (!tag) {
      i = lt + 1;
      continue;
    }
    const attrs: Array<[string, string]> = [];
    let closed = false;
    let selfClosed = false;
    for (;;) {
      while (j < n && isSpaceCh(xml.charCodeAt(j))) j++;
      if (j >= n) break;
      const c = xml.charCodeAt(j);
      if (c === 62) { closed = true; j++; break; }
      if (c === 47 && xml.charCodeAt(j + 1) === 62) { closed = true; selfClosed = true; j += 2; break; }
      const a0 = j;
      while (j < n && isNameCh(xml.charCodeAt(j))) j++;
      if (j === a0) break;
      const name = xml.slice(a0, j);
      while (j < n && isSpaceCh(xml.charCodeAt(j))) j++;
      if (xml.charCodeAt(j) !== 61) break;
      j++;
      while (j < n && isSpaceCh(xml.charCodeAt(j))) j++;
      const q = xml.charCodeAt(j);
      if (q !== 34 && q !== 39) break;
      const end = xml.indexOf(q === 34 ? '"' : "'", j + 1);
      if (end < 0) { j = n; break; }
      attrs.push([name, xml.slice(j + 1, end)]);
      j = end + 1;
    }
    if (closed) {
      // The element's own namespace declarations hold for it and inside it.
      const ns = new Map<string, string>();
      for (const [name, value] of attrs) {
        if (name === 'xmlns') ns.set('', unesc(value));
        else if (name.startsWith('xmlns:')) ns.set(name.slice(6), unesc(value));
      }
      let declared: string[] | null = null;
      if (ns.size > 0) {
        declared = [];
        for (const [prefix, uri] of ns) {
          let b = bindings.get(prefix);
          if (!b) { b = []; bindings.set(prefix, b); }
          b.push(uri);
          declared.push(prefix);
        }
      }
      stack.push({ tag, declared });
      const tk = key(tag, true);
      for (const [name, value] of attrs) {
        if (name === 'xmlns' || name.startsWith('xmlns:')) continue;
        const ak = key(name, false);
        if (!ak) continue;
        if (ak === `${RDF_NS} resource`) { if (tk && !out.res.has(tk)) out.res.set(tk, value); }
        else if (!out.attrs.has(ak)) out.attrs.set(ak, value);
      }
      if (selfClosed) popScope();
      else open = tag;
    }
    i = j > lt ? j : lt + 1;
  }
  return out;
}

function unesc(s: string): string {
  return s.replace(/&(lt|gt|quot|apos|amp|#\d{1,7}|#x[0-9A-Fa-f]{1,6});/g, (whole, e: string) => {
    if (e === 'lt') return '<';
    if (e === 'gt') return '>';
    if (e === 'quot') return '"';
    if (e === 'apos') return "'";
    if (e === 'amp') return '&';
    const code = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : whole;
  });
}

/** A simple property's value, written as an attribute, as an element or as
 *  an rdf:resource, in that order. */
function propOf(x: XmpScan, uri: string, name: string): string | undefined {
  const k = `${uri} ${name}`;
  const v = x.attrs.get(k) ?? x.elems.get(k) ?? x.res.get(k);
  return v === undefined ? undefined : unesc(v.trim());
}

/** The fields a packet holds; unknown words for action and edited are
 *  dropped. A packet over MAX_PACKET is not read. */
export function fieldsOfXmp(packet: string): ReadFields {
  const f: ReadFields = {};
  if (packet.length > MAX_PACKET) return f;
  const xml = scanXmp(packet);
  const dst = propOf(xml, NS.Iptc4xmpExt, 'DigitalSourceType');
  if (dst) f.digitalSourceType = dst;
  const tool = propOf(xml, NS.xmp, 'CreatorTool');
  if (tool) f.creatorTool = tool;
  const cd = propOf(xml, NS.xmp, 'CreateDate');
  if (cd) f.createDate = cd;
  const md = propOf(xml, NS.xmp, 'ModifyDate');
  if (md) f.modifyDate = md;
  const id = propOf(xml, NS.xmpMM, 'InstanceID');
  if (id) f.instanceId = id;
  const act = propOf(xml, NS.sb, 'AIAction');
  if (act === 'created' || act === 'altered') f.aiAction = act;
  const ed = propOf(xml, NS.sb, 'EditedByPerson')?.toLowerCase();
  if (ed === 'true' || ed === 'false') f.editedByPerson = ed === 'true';
  return f;
}

/** True for IPTC's two words for pictures made by trained AI. */
export function isAiSourceType(dst: string | undefined): boolean {
  if (!dst) return false;
  const word = dst.replace(/^.*\//, '');
  return word === 'trainedAlgorithmicMedia' || word === 'compositeWithTrainedAlgorithmicMedia';
}

function verdict(xmps: string[]): MarkReading {
  let other: ReadFields | null = null;
  for (const xml of xmps) {
    const f = fieldsOfXmp(xml);
    if (!isAiSourceType(f.digitalSourceType)) continue;
    if (f.creatorTool && /^SpriteBrew(\s|$)/.test(f.creatorTool)) return { kind: 'ours', fields: f };
    other ??= f;
  }
  return other ? { kind: 'other', fields: other } : { kind: 'none' };
}

/**
 * What a file says about itself. `hint` is the file's own type and name, so
 * a file that calls itself a PNG or GIF and cannot be read as one is told
 * apart from one that is neither. Nothing is sent anywhere.
 */
export async function readMark(
  bytes: Uint8Array,
  hint: { type?: string; name?: string } = {},
  inflate: Inflate | null = browserInflate,
): Promise<MarkReading> {
  const claims = /^image\/(png|gif|apng)$/i.test(hint.type ?? '') || /\.(png|gif|apng)$/i.test(hint.name ?? '');
  if (isPng(bytes)) {
    const chunks = pngChunks(bytes);
    if (!chunks || !chunks.some((c) => c.type === 'IHDR')) return { kind: 'unreadable' };
    const xmps: string[] = [];
    let left = MAX_XMP_FILE;
    for (const c of chunks) {
      if (!isXmpChunk(c) || c.data.length > MAX_PACKET + 1024) continue;
      left -= XMP_MIN_COST;
      if (left < 0) return { kind: 'none' };
      const x = await pngChunkXmp(c, inflate);
      if (!x) continue;
      left -= Math.max(0, x.length - XMP_MIN_COST);
      if (left < 0) return { kind: 'none' };
      xmps.push(x);
    }
    return verdict(xmps);
  }
  if (isGif(bytes)) {
    const g = gifBlocks(bytes);
    if (!g) return { kind: 'unreadable' };
    // A GIF's packet is capped as a PNG's is (AUDIT S4AIM-M1): the
    // extension holds its 14-byte name, the packet and the 258-byte trailer.
    const xmps: string[] = [];
    let left = MAX_XMP_FILE;
    for (const blk of g.blocks) {
      if (!isXmpAppExt(bytes, blk) || blk.end - blk.start > MAX_PACKET + 300) continue;
      left -= Math.max(XMP_MIN_COST, blk.end - blk.start);
      if (left < 0) return { kind: 'none' };
      const x = gifExtXmp(bytes, blk);
      if (x) xmps.push(x);
    }
    return verdict(xmps);
  }
  return claims ? { kind: 'unreadable' } : { kind: 'not-png-gif' };
}

/** Files larger than this are not read: no sprite is near it. */
export const MAX_READ_BYTES = 64 * 1024 * 1024;

/** What a dropped or chosen file says about itself, for the reader page: a
 *  file over MAX_READ_BYTES, or one that cannot be read any more, is
 *  "cannot be read", never thrown. */
export async function readFileMark(
  file: { size: number; type?: string; name?: string; arrayBuffer(): Promise<ArrayBuffer>; slice?(start: number, end: number): { arrayBuffer(): Promise<ArrayBuffer> } },
  inflate: Inflate | null = browserInflate,
): Promise<MarkReading> {
  if (!(file.size <= MAX_READ_BYTES)) {
    // Too big to read: still say "PNG and GIF only" for a file that is
    // neither, by its first bytes where they can be had, else its name and
    // type (AUDIT S4AIM-L6).
    let head: Uint8Array | null = null;
    try { head = file.slice ? new Uint8Array(await file.slice(0, 8).arrayBuffer()) : null; } catch { head = null; }
    const claims = head ? isPng(head) || isGif(head) : /^image\/(png|gif|apng)$/i.test(file.type ?? '') || /\.(png|gif|apng)$/i.test(file.name ?? '');
    return claims ? { kind: 'unreadable' } : { kind: 'not-png-gif' };
  }
  try {
    return await readMark(new Uint8Array(await file.arrayBuffer()), { type: file.type, name: file.name }, inflate);
  } catch {
    return { kind: 'unreadable' };
  }
}

/** What a file opened in our own tools keeps (spec section 1: our tools
 *  never strip our own mark): its picture date, its action and what it said
 *  of a person, which turns true only by the per-file rule (spec draft 3,
 *  DESIGN 2026-12-29-365). Null for any file without our mark. */
/** A written moment, with a time and a zone, as ms since 1970; null for
 *  anything else. It counts only when its year, month, day, hour and minute
 *  read back the same in the zone it was written in, so Feb 30 or 24:00 is
 *  not taken as the next day (AUDIT S5-L1). */
function momentOf(text: string | undefined): number | null {
  const m = text ? /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(Z|([+-])(\d{2}):?(\d{2}))$/.exec(text) : null;
  if (!m) return null;
  const t = Date.parse(text!);
  if (!Number.isFinite(t)) return null;
  const offset = m[6] === 'Z' ? 0 : (m[7] === '-' ? -1 : 1) * (Number(m[8]) * 60 + Number(m[9]));
  const there = new Date(t + offset * 60_000);
  const same = there.getUTCFullYear() === Number(m[1]) && there.getUTCMonth() + 1 === Number(m[2]) && there.getUTCDate() === Number(m[3]) && there.getUTCHours() === Number(m[4]) && there.getUTCMinutes() === Number(m[5]);
  return same ? t : null;
}

export function sourceOfReading(r: MarkReading): AiSource | null {
  if (r.kind !== 'ours') return null;
  const s: AiSource = {};
  if (typeof r.fields.editedByPerson === 'boolean') s.editedByPerson = r.fields.editedByPerson;
  // Only a moment: a date with a time and a zone. A date alone, or a time
  // with no zone, is not carried as an invented one (AUDIT S4AIM-L7).
  const t = momentOf(r.fields.createDate);
  if (t !== null) s.createdAt = t;
  if (r.fields.aiAction) s.action = r.fields.aiAction;
  return s;
}
