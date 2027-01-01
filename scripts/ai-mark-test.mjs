// scripts/ai-mark-test.mjs
//
// Offline tests for the hidden AI mark (specs/ai-mark.md draft 2; HQ room
// 2026-12-29-340 item 1, -346, -356): src/lib/aiMark.ts writes and reads the
// mark, src/lib/aiMarkFile.ts says where a picture came from. Run from the
// repo root: `node scripts/ai-mark-test.mjs`. Bundles both with esbuild into
// local/.ai-mark-test/ (gitignored). The pictures are made here, a few
// pixels each; nobody's picture is used. Prints only case names and pass or
// fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.ai-mark-test');

let failed = 0;
function check(name, ok, note) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || note === undefined ? '' : ` (${JSON.stringify(note).slice(0, 300)})`}`);
  if (!ok) failed++;
}

async function load(entry, name) {
  const outfile = path.join(OUT, `${name}.mjs`);
  await build({
    entryPoints: [path.join(ROOT, entry)], bundle: true, format: 'esm', platform: 'node', outfile,
    logLevel: 'silent', tsconfig: path.join(ROOT, 'tsconfig.json'),
  });
  return import(pathToFileURL(outfile).href);
}

let M, F, G;
try {
  M = await load('src/lib/aiMark.ts', 'aiMark');
  F = await load('src/lib/aiMarkFile.ts', 'aiMarkFile');
  G = await import(pathToFileURL(path.join(ROOT, 'node_modules/gifenc/dist/gifenc.esm.js')).href);
} catch (err) {
  check('0 the mark modules build', false, String(err && err.message));
  console.log(`\n${failed} failed`);
  process.exit(1);
}

// ─── Pictures made here ───

function crc32(buf) {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return ~c >>> 0;
}
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  Buffer.from(data).copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, 'latin1'), Buffer.from(data)])), 8 + data.length);
  return out;
}
/** A w x h RGBA PNG, its pixels from fn, with extra chunks before IDAT. */
function png(w, h, fn, before = []) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc(h * (1 + w * 4));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 4)] = 0;
    for (let x = 0; x < w; x++) Buffer.from(fn(x, y)).copy(raw, y * (1 + w * 4) + 1 + x * 4);
  }
  return new Uint8Array(Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), ...before, chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]));
}
function chunksOf(b) {
  const buf = Buffer.from(b);
  const out = [];
  let at = 8;
  while (at < buf.length) {
    const len = buf.readUInt32BE(at);
    const type = buf.toString('latin1', at + 4, at + 8);
    const data = buf.subarray(at + 8, at + 8 + len);
    const crcOk = buf.readUInt32BE(at + 8 + len) === crc32(buf.subarray(at + 4, at + 8 + len));
    out.push({ type, data, crcOk, bytes: buf.subarray(at, at + 12 + len) });
    at += 12 + len;
  }
  return out;
}
function pixelsOfPng(b) {
  return zlib.inflateSync(Buffer.concat(chunksOf(b).filter((c) => c.type === 'IDAT').map((c) => c.data)));
}
/** A looping GIF of `frames` w x h frames, by gifenc as encodeGif uses it. */
function gif(w, h, frames) {
  const enc = G.GIFEncoder();
  const palette = [[0, 0, 0], [255, 0, 255], [40, 200, 90], [250, 220, 40]];
  for (let f = 0; f < frames; f++) {
    const idx = new Uint8Array(w * h).map((_, i) => ((i + f) % 3) + 1);
    enc.writeFrame(idx, w, h, { palette: f === 0 ? palette : undefined, delay: 100, transparent: true, transparentIndex: 0, repeat: 0 });
  }
  enc.finish();
  return enc.bytes();
}

const SRC = { createdAt: Date.UTC(2026, 11, 29, 14, 2, 7, 450), action: 'created', editedByPerson: false };
const AT = { version: '0.7.1', now: Date.UTC(2026, 11, 30, 9, 15, 59, 999), id: '3f2a0000-1111-4222-8333-c91e00000000' };

// ─── 1. The fields ───

const f1 = M.markFields(SRC, AT);
check('1a the fields for a picture as made', JSON.stringify(f1) === JSON.stringify({
  digitalSourceType: M.DST_TRAINED, creatorTool: 'SpriteBrew 0.7.1', modifyDate: '2026-12-30T09:15:59Z',
  instanceId: 'xmp.iid:3f2a0000-1111-4222-8333-c91e00000000', createDate: '2026-12-29T14:02:07Z', aiAction: 'created', editedByPerson: false,
}), f1);
const f2 = M.markFields({ ...SRC, editedByPerson: true, action: 'altered' }, AT);
check('1b edited by a person: the composite word, altered', f2.digitalSourceType === M.DST_COMPOSITE && f2.aiAction === 'altered' && f2.editedByPerson === true, f2);
const f3 = M.markFields({}, AT);
check('1c unknown date, action and person are left out, never filled', !('createDate' in f3) && !('aiAction' in f3) && !('editedByPerson' in f3) && f3.digitalSourceType === M.DST_TRAINED, f3);
check('1d an unknown person keeps the plain AI word (HQ -356 item 2)', M.markFields({ createdAt: SRC.createdAt }, AT).digitalSourceType === M.DST_TRAINED);
const f5 = M.markFields({ createdAt: NaN, action: 'painted', editedByPerson: 'yes' }, AT);
check('1e a bad date, action or person word is left out', !('createDate' in f5) && !('aiAction' in f5) && !('editedByPerson' in f5), f5);

// ─── 2. The packet holds the listed fields only ───

function propsOf(packet) {
  const desc = /<rdf:Description\s([^>]*)>([\s\S]*)<\/rdf:Description>/.exec(packet);
  if (!desc) return null;
  const attrs = [...desc[1].matchAll(/([A-Za-z_][\w.-]*:[\w.-]+)\s*=/g)].map((m) => m[1]).filter((n) => !n.startsWith('xmlns:') && n !== 'rdf:about');
  const els = [...desc[2].matchAll(/<([A-Za-z_][\w.-]*:[\w.-]+)[\s>]/g)].map((m) => m[1]).filter((n) => !n.startsWith('rdf:'));
  return [...attrs, ...els];
}
const p1 = M.xmpPacket(f1);
const listed = [...M.MARK_FIELDS];
check('2a a packet holds every listed field and no other', JSON.stringify(propsOf(p1)?.slice().sort()) === JSON.stringify(listed.slice().sort()), propsOf(p1));
const p3 = M.xmpPacket(f3);
const optional = new Set(M.OPTIONAL_FIELDS);
check('2b only CreateDate, AIAction and EditedByPerson may be missing',
  JSON.stringify(propsOf(p3)?.slice().sort()) === JSON.stringify(listed.filter((n) => !optional.has(n)).sort()) && optional.size === 3, propsOf(p3));
check('2c the field list is the spec\'s eight', listed.length === 8 && listed.join() === 'Iptc4xmpExt:DigitalSourceType,xmp:CreatorTool,xmp:CreateDate,xmp:ModifyDate,xmpMM:InstanceID,sb:AIAction,sb:EditedByPerson,dc:description');
check('2d the description and our namespace', p1.includes('>Made with AI in SpriteBrew.</rdf:li>') && p1.includes('xmlns:sb="https://spritebrew.com/ns/ai-mark/1.0/"'));
const pb = Buffer.from(p1, 'utf8');
check('2e the packet has no zero byte and is small', !pb.includes(0) && pb.length < 1500, pb.length);
// Nothing about a person can reach the packet: a source with a person's
// details on it writes none of them.
const leaky = { ...SRC, prompt: 'a knight named Gareth', userId: 'user_2qXyZ', jobId: 'job_8f3e', name: 'George', email: 'g@example.com', fileName: 'my-hero.png', device: 'iPhone', place: 'Norwalk' };
const pLeak = M.xmpPacket(M.markFields(leaky, AT));
check('2f a person\'s details on the source never reach the packet', ['Gareth', 'knight', 'user_2qXyZ', 'job_8f3e', 'George', 'example.com', 'my-hero', 'iPhone', 'Norwalk'].every((w) => !pLeak.includes(w)) && pLeak === p1);
const ids = new Set(Array.from({ length: 50 }, () => F.fieldsNow(SRC).instanceId));
check('2g every file gets a new random id', ids.size === 50 && [...ids].every((id) => /^xmp\.iid:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)));
// Well after the newest release's day, which BUILD's push line may set to
// any day of two weeks (HQ 2027-01-01-018).
const now1 = F.fieldsNow({ ...SRC, createdAt: Date.UTC(2027, 11, 31, 12, 0, 0) });
check('2h a picture made after this release\'s day: SpriteBrew and this version', /^SpriteBrew \d+\.\d+(\.\d+)?$/.test(now1.creatorTool), now1.creatorTool);

// HQ 2026-12-29-364 item 3: the version the picture was made with, by its
// day; silent where that cannot be told (DESIGN -365: a release dated by
// month alone, or "Earlier", cannot tell).
const RELS = [
  { version: '0.7.1', date: 'DEC 29, 2026' }, { version: '0.7.0', date: 'DEC 23, 2026' }, { version: '0.6.6', date: 'DEC 13, 2026' },
  { version: '0.5.12', date: 'MAY 31, 2026' }, { version: '0.5.11', date: 'MAY 31, 2026' }, { version: '0.5.0', date: 'May 10, 2026' }, { version: '0.4.0', date: 'May 2026' }, { version: '0.3.0', date: 'Earlier' },
];
const vOn = typeof F.versionOn === 'function' ? F.versionOn : () => 'missing';
const on = (y, m, d, h = 12) => vOn(Date.UTC(y, m, d, h, 0, 0), RELS);
check('2i a picture made between two releases\' days: the older release', on(2026, 11, 20) === '0.6.6' && on(2026, 11, 24) === '0.7.0' && on(2026, 11, 30) === '0.7.1' && on(2026, 5, 15) === '0.5.12' && on(2026, 4, 20) === '0.5.0', [on(2026, 11, 20), on(2026, 11, 24), on(2026, 11, 30), on(2026, 5, 15), on(2026, 4, 20)]);
check('2j a picture made on a release\'s own day cannot tell before from after: no number', on(2026, 11, 29) === null && on(2026, 11, 23, 5) === null && on(2026, 4, 31) === null);
check('2k before the releases with a day, or with no date at all: no number', on(2026, 3, 2) === null && on(2026, 4, 5) === null && vOn(undefined, RELS) === null && vOn(NaN, RELS) === null);
const gap = [{ version: '1.0.0', date: 'DEC 1, 2026' }, { version: '0.9.0', date: 'Nov 2026' }, { version: '0.8.0', date: 'OCT 1, 2026' }];
check('2k2 a release dated by month alone between them cannot tell, even with an older release dated to the day', vOn(Date.UTC(2026, 10, 10), gap) === null && vOn(Date.UTC(2026, 11, 5), gap) === '1.0.0');
check('2l the real list: an Oct 1 picture was made with 0.6.0, a Dec 20 one with 0.6.6', vOn(Date.UTC(2026, 9, 1, 8), undefined) === '0.6.0' && vOn(Date.UTC(2026, 11, 20, 10), undefined) === '0.6.6');
check('2m no number: the tool is "SpriteBrew" alone, and still reads as ours', F.fieldsNow({ editedByPerson: false }).creatorTool === 'SpriteBrew' && F.fieldsNow({ createdAt: Date.UTC(2026, 9, 1, 8) }).creatorTool === 'SpriteBrew 0.6.0');

// ─── 3. PNG ───

const pic = png(6, 4, (x, y) => [x * 40, y * 60, 200, x === y ? 0 : 255], [chunk('tEXt', Buffer.from('Software\0test'))]);
const marked = M.markPng(pic, f1);
const mc = chunksOf(marked);
const types = mc.map((c) => c.type).join(',');
// AUDIT S4AIM-L9 (ship 5): straight after IHDR, still before the first IDAT, so an APNG's fcTL stays next to its IDAT.
check('3a one iTXt straight after IHDR, every other chunk kept in order', types === 'IHDR,iTXt,tEXt,IDAT,IEND', types);
check('3b every chunk\'s CRC is right', mc.every((c) => c.crcOk));
const it = mc.find((c) => c.type === 'iTXt').data;
const kwEnd = it.indexOf(0);
check('3c keyword XML:com.adobe.xmp, uncompressed, no language', it.subarray(0, kwEnd).toString('latin1') === 'XML:com.adobe.xmp' && it[kwEnd + 1] === 0 && it[kwEnd + 2] === 0 && it[kwEnd + 3] === 0 && it[kwEnd + 4] === 0 && it.subarray(kwEnd + 5).toString('utf8') === p1);
check('3d the pixels are the same bytes', Buffer.compare(pixelsOfPng(pic), pixelsOfPng(marked)) === 0 &&
  Buffer.compare(chunksOf(pic).find((c) => c.type === 'IDAT').bytes, mc.find((c) => c.type === 'IDAT').bytes) === 0);
check('3e the file grows by less than 2 KB', marked.length - pic.length < 2048 && marked.length > pic.length, marked.length - pic.length);
const twice = M.markPng(marked, f2);
check('3f marked again: one packet, the new one', chunksOf(twice).filter((c) => c.type === 'iTXt').length === 1 && Buffer.from(twice).includes(Buffer.from(M.DST_COMPOSITE)));
const multi = png(3, 3, () => [1, 2, 3, 255]);
const split = (() => {
  const cs = chunksOf(multi);
  const d = cs.find((c) => c.type === 'IDAT').data;
  return new Uint8Array(Buffer.concat([Buffer.from(multi.subarray(0, 8)), cs[0].bytes, chunk('IDAT', d.subarray(0, 5)), chunk('IDAT', d.subarray(5)), cs.at(-1).bytes]));
})();
check('3g a PNG with two IDATs: the mark before the first', chunksOf(M.markPng(split, f1)).map((c) => c.type).join(',') === 'IHDR,iTXt,IDAT,IDAT,IEND');
let threw = false;
try { M.markPng(pic.subarray(0, pic.length - 10), f1); } catch { threw = true; }
check('3h a cut-off PNG is refused, not half marked', threw);

// ─── 4. GIF ───

const g = gif(5, 3, 3);
const gm = M.markGif(g, f1);
function gifWalk(b) {
  const flags = b[10];
  let at = 13 + (flags & 0x80 ? 3 * (1 << ((flags & 7) + 1)) : 0);
  const blocks = [];
  const sub = (p) => { while (b[p] !== 0) p += 1 + b[p]; return p + 1; };
  while (at < b.length) {
    const start = at;
    if (b[at] === 0x3b) { blocks.push({ k: 'end', start, end: at + 1 }); break; }
    if (b[at] === 0x21) {
      const label = b[at + 1];
      const id = label === 0xff ? Buffer.from(b.subarray(at + 3, at + 14)).toString('latin1') : '';
      at = sub(at + 2);
      blocks.push({ k: label === 0xff ? `app:${id}` : label === 0xfe ? 'comment' : label === 0xf9 ? 'gce' : `ext${label}`, start, end: at });
    } else if (b[at] === 0x2c) {
      const f = b[at + 9];
      at = sub(at + 10 + (f & 0x80 ? 3 * (1 << ((f & 7) + 1)) : 0) + 1);
      blocks.push({ k: 'image', start, end: at });
    } else return null;
  }
  return blocks;
}
const order = gifWalk(gm)?.map((x) => x.k);
check('4a the XMP extension and a comment come after the loop block and before the first image',
  order && order.slice(0, 4).join() === 'app:NETSCAPE2.0,app:XMP DataXMP,comment,gce', order);
const gb = gifWalk(gm);
const xb = gb.find((x) => x.k === 'app:XMP DataXMP');
const xbytes = Buffer.from(gm.subarray(xb.start, xb.end));
const trailer = xbytes.subarray(xbytes.length - 258);
check('4b the packet, then XMP\'s 258-byte magic trailer', xbytes.subarray(14, xbytes.length - 258).toString('utf8') === p1 &&
  trailer[0] === 1 && trailer[1] === 0xff && trailer[256] === 0 && trailer[257] === 0 && trailer.every((v, i) => i === 0 ? v === 1 : i === 257 ? v === 0 : v === 256 - i));
const cb = gb.find((x) => x.k === 'comment');
check('4c the comment says Made with AI in SpriteBrew.', Buffer.from(gm.subarray(cb.start + 3, cb.end - 1)).toString('utf8') === 'Made with AI in SpriteBrew.');
const inserted = (xb.end - xb.start) + (cb.end - cb.start);
const rest = Buffer.concat([Buffer.from(gm.subarray(0, xb.start)), Buffer.from(gm.subarray(cb.end))]);
check('4d every other byte is the GIF as it was: nothing re-encoded', Buffer.compare(rest, Buffer.from(g)) === 0 && gm.length - g.length === inserted);
check('4e the GIF grows by less than 2 KB', gm.length - g.length < 2048, gm.length - g.length);
const g2 = M.markGif(gm, f2);
check('4f marked again: one XMP extension and one comment', gifWalk(g2).filter((x) => x.k === 'app:XMP DataXMP').length === 1 && gifWalk(g2).filter((x) => x.k === 'comment').length === 1);
const noLoop = (() => { const e = G.GIFEncoder(); e.writeFrame(new Uint8Array(4), 2, 2, { palette: [[0, 0, 0], [9, 9, 9]], repeat: -1 }); e.finish(); return e.bytes(); })();
const bare = new Uint8Array([...noLoop.subarray(0, 19), ...noLoop.subarray(27)]); // its graphic control block taken out
check('4g a GIF with no loop block: before its first image', gifWalk(noLoop).map((x) => x.k)[0] === 'gce' && gifWalk(M.markGif(noLoop, f1)).map((x) => x.k).slice(0, 3).join() === 'app:XMP DataXMP,comment,gce' &&
  gifWalk(bare)?.[0]?.k === 'image' && gifWalk(M.markGif(bare, f1)).map((x) => x.k).slice(0, 3).join() === 'app:XMP DataXMP,comment,image', gifWalk(noLoop)?.map((x) => x.k));
check('4h markBytes leaves anything else as it was', M.markBytes(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), f1).length === 4);

// ─── 5. Reading ───

const r1 = await M.readMark(marked, { type: 'image/png', name: 'a.png' });
check('5a a marked PNG reads as ours, every field back', r1.kind === 'ours' && r1.fields.creatorTool === 'SpriteBrew 0.7.1' && r1.fields.createDate === '2026-12-29T14:02:07Z' &&
  r1.fields.modifyDate === '2026-12-30T09:15:59Z' && r1.fields.aiAction === 'created' && r1.fields.editedByPerson === false && r1.fields.instanceId === f1.instanceId && r1.fields.digitalSourceType === M.DST_TRAINED, r1);
const r2 = await M.readMark(M.markGif(g, f2), { type: 'image/gif' });
check('5b a marked GIF reads as ours', r2.kind === 'ours' && r2.fields.editedByPerson === true && r2.fields.aiAction === 'altered' && r2.fields.digitalSourceType === M.DST_COMPOSITE, r2);
const r3 = await M.readMark(M.markPng(pic, f3));
check('5c missing fields stay missing when read', r3.kind === 'ours' && !('createDate' in r3.fields) && !('aiAction' in r3.fields) && !('editedByPerson' in r3.fields), r3);
check('5d an unmarked PNG and GIF read as none', (await M.readMark(pic)).kind === 'none' && (await M.readMark(g)).kind === 'none');
check('5e a JPEG reads as not a PNG or GIF', (await M.readMark(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16]), { type: 'image/jpeg', name: 'x.jpg' })).kind === 'not-png-gif');
check('5f a cut-off PNG or GIF reads as unreadable', (await M.readMark(pic.subarray(0, 40))).kind === 'unreadable' && (await M.readMark(g.subarray(0, 30))).kind === 'unreadable');
check('5g a file named .png that is not one reads as unreadable', (await M.readMark(new Uint8Array([1, 2, 3, 4]), { name: 'sprite.png' })).kind === 'unreadable');
const otherXmp = '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:I="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" xmlns:t="http://ns.adobe.com/xap/1.0/"><I:DigitalSourceType rdf:resource="http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia"/><t:CreatorTool>Other Painter 3</t:CreatorTool></rdf:Description></rdf:RDF></x:xmpmeta>';
const itxt = (flag, text) => chunk('iTXt', Buffer.concat([Buffer.from('XML:com.adobe.xmp\0'), Buffer.from([flag, 0, 0, 0]), flag ? zlib.deflateSync(text) : Buffer.from(text)]));
const r4 = await M.readMark(png(2, 2, () => [0, 0, 0, 255], [itxt(0, otherXmp)]));
check('5h another tool\'s mark, written as elements with other prefixes', r4.kind === 'other' && r4.fields.creatorTool === 'Other Painter 3', r4);
const nodeInflate = async (d, max) => { try { const o = zlib.inflateSync(d, { maxOutputLength: max }); return new Uint8Array(o); } catch { return null; } };
const r5 = await M.readMark(png(2, 2, () => [0, 0, 0, 255], [itxt(1, M.xmpPacket(f1))]), {}, nodeInflate);
check('5i a compressed XMP chunk is read too', r5.kind === 'ours' && r5.fields.instanceId === f1.instanceId, r5);
const r6 = await M.readMark(png(2, 2, () => [0, 0, 0, 255], [itxt(0, otherXmp.replace('trainedAlgorithmicMedia', 'digitalCapture'))]));
check('5j a camera\'s source type is not an AI mark', r6.kind === 'none', r6);
const nm = M.sourceOfReading(r1);
// DESIGN -365 (spec draft 3): what the file said of a person carries over; it turns true only by the per-file rule.
check('5k a file opened marked keeps its date, action and what it said of a person', nm && nm.createdAt === Date.UTC(2026, 11, 29, 14, 2, 7) && nm.action === 'created' && nm.editedByPerson === false, nm);
check('5k2 a marked file that said edited, or said nothing, keeps that', M.sourceOfReading({ kind: 'ours', fields: { editedByPerson: true } }).editedByPerson === true && !('editedByPerson' in M.sourceOfReading({ kind: 'ours', fields: {} })));
check('5l a file without our mark keeps nothing', M.sourceOfReading(r4) === null && M.sourceOfReading({ kind: 'none' }) === null);
const big = await M.readMark(M.markPng(png(64, 64, (x, y) => [x * 4, y * 4, (x * y) & 255, 255]), F.fieldsNow(SRC)));
check('5m readMark reads back what fieldsNow wrote', big.kind === 'ours' && big.fields.createDate === '2026-12-29T14:02:07Z');
const noNumber = await M.readMark(M.markPng(pic, M.markFields({}, { ...AT, version: null })));
check('5n a file whose tool has no number reads as ours, "Made with" SpriteBrew', noNumber.kind === 'ours' && noNumber.fields.creatorTool === 'SpriteBrew', noNumber);

// ─── 6. Where a picture came from ───

const js = F.jobSource('create', SRC.createdAt);
check('6a a Create job: created, its own finish time, as made', js.action === 'created' && js.createdAt === SRC.createdAt && js.editedByPerson === false);
check('6b Animate My Character: altered', F.jobSource('animate', 5).action === 'altered');
check('6c a job that does not say its mode or time leaves them out', !('action' in F.jobSource(null, null)) && !('createdAt' in F.jobSource(null, 0)));
const old = F.gallerySource({ mode: 'animate', createdAt: Date.UTC(2026, 9, 1, 8, 0, 0) });
check('6d an old Gallery item keeps its own date, not today\'s', F.fieldsNow(old).createDate === '2026-10-01T08:00:00Z' && old.action === 'altered');
check('6e a Gallery Animate from Text item (mode create) is created', F.gallerySource({ mode: 'create', style: 'animation__walk', createdAt: 1 }).action === 'created');
check('6f the card: edited while it shows an editor save, as made otherwise',
  F.cardSource(js, { version: 'edited' }).editedByPerson === true && F.cardSource(js, { version: 'before' }).editedByPerson === false && F.cardSource(js, { version: null }) === js && F.cardSource(null, { version: 'edited' }) === null);
const gen = { kind: 'generation', aiMark: js };
check('6g the editor on a result: changed is edited, unchanged is as made', F.editorSource(gen, true).editedByPerson === true && F.editorSource(gen, false).editedByPerson === false && F.editorSource(gen, true).createdAt === SRC.createdAt);
const reopened = F.reopenedSource(gen);
check('6h a reopened draft that cannot tell leaves the person out (HQ -356)', !('editedByPerson' in F.editorSource(reopened, false)) && F.editorSource(reopened, false).action === 'created' &&
  F.editorSource(reopened, true).editedByPerson === true && gen.aiMark.editedByPerson === false);
check('6i a source already edited stays edited, reopened too', F.editorSource(F.reopenedSource({ kind: 'sheet-import', aiMark: { editedByPerson: true } }), false).editedByPerson === true);
check('6j an older generation or Gallery project with no record still counts, the person left out', JSON.stringify(F.editorSource({ kind: 'gallery' }, false)) === '{}' && F.editorSource({ kind: 'generation' }, true).editedByPerson === true);
check('6j2 a card picture we do not know the AI made: no mark', F.editorSource({ kind: 'generation', aiMark: null }, true) === null);
check('6j3 reopenedSource leaves other sources as they were', F.reopenedSource({ kind: 'blank' }).kind === 'blank' && F.reopenedSource(undefined) === undefined);
check('6k blank, upload, Slicer frame and Aseprite without our mark: no mark',
  [{ kind: 'blank' }, { kind: 'upload' }, { kind: 'sheet-import' }, { kind: 'aseprite' }, null, undefined].every((s) => F.editorSource(s, true) === null));
check('6l an upload that came in marked is marked, as it said, and edited once changed', F.editorSource({ kind: 'upload', aiMark: nm }, false).editedByPerson === false && F.editorSource({ kind: 'upload', aiMark: nm }, true).editedByPerson === true);
check('6m editedSource', F.editedSource(js).editedByPerson === true && F.editedSource(null) === null);
check('6n bytesOfDataUrl', Buffer.from(F.bytesOfDataUrl(`data:image/png;base64,${Buffer.from(pic).toString('base64')}`)).equals(Buffer.from(pic)) && F.bytesOfDataUrl('blob:https://x/1') === null);
const mb = await F.markBlob(new Blob([pic], { type: 'image/png' }), js);
check('6o markBlob marks a PNG and keeps its type', mb.type === 'image/png' && (await M.readMark(new Uint8Array(await mb.arrayBuffer()))).kind === 'ours');
const plain = new Blob([pic], { type: 'image/png' });
check('6p no source: the same Blob, unmarked', (await F.markBlob(plain, null)) === plain);
const files = await F.markFiles([{ name: 'a.png', data: new Blob([pic]) }, { name: 'a.json', data: '{"x":1}' }, { name: 'b.gif', data: new Blob([g]) }, { name: 'c.tres', data: new Blob([Buffer.from('[gd_resource]')]) }], js);
const kinds = await Promise.all(files.map(async (f) => typeof f.data === 'string' ? 'text' : (await M.readMark(new Uint8Array(await f.data.arrayBuffer()), { name: f.name })).kind));
check('6q markFiles marks the PNGs and GIFs only', kinds.join() === 'ours,text,ours,not-png-gif', kinds);
const mu = await F.markUrl(`data:image/gif;base64,${Buffer.from(g).toString('base64')}`, old);
check('6r markUrl on a data URL', mu.type === 'image/gif' && (await M.readMark(new Uint8Array(await mu.arrayBuffer()))).fields?.createDate === '2026-10-01T08:00:00Z');
const sf = await F.sourceOfFile(Object.assign(new Blob([marked], { type: 'image/png' }), { name: 'hero.png' }));
check('6s a marked file brought in keeps our mark as it said', sf && sf.editedByPerson === false && sf.createdAt === Date.UTC(2026, 11, 29, 14, 2, 7));
check('6t an unmarked file brought in has none', (await F.sourceOfFile(new Blob([pic], { type: 'image/png' }))) === null);
check('6u a broken file never throws', (await F.sourceOfFile(new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])], { type: 'image/png' }))) === null);
let gone;
try { gone = await F.sourceOfFile({ type: 'image/png', name: 'gone.png', arrayBuffer: () => Promise.reject(new Error('the file went away')) }); } catch { gone = 'threw'; }
check('6v a file that cannot be read any more never throws', gone === null, gone);

// ─── 9. A hostile packet (HQ 2026-12-29-375, AUDIT S4AIM-M1) ───
// A packet over 64 KB is not read, and what is read is read in one pass, so a
// file anyone can make cannot hold the tab. Timed: the fastest of three runs.

async function fastest(fn) {
  let best = Infinity, out;
  for (let k = 0; k < 3; k++) { const t0 = performance.now(); out = await fn(); best = Math.min(best, performance.now() - t0); }
  return { ms: best, out };
}
const HEAD_X = '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/">';
const hostile = (bytes, unit) => HEAD_X + unit.repeat(Math.ceil((bytes - HEAD_X.length) / unit.length));
/** A GIF holding one XMP extension with this packet, after its image. */
function gifWithPacket(packet) {
  const base = Buffer.from(gif(2, 2, 1));
  const body = Buffer.from(packet, 'utf8');
  const trailer = Buffer.from(M.xmpGifTrailer());
  const ext = Buffer.concat([Buffer.from([0x21, 0xff, 11]), Buffer.from('XMP DataXMP', 'latin1'), body, trailer]);
  return new Uint8Array(Buffer.concat([base.subarray(0, base.length - 1), ext, Buffer.from([0x3b])]));
}
const units = ['<xmp:CreatorTool ', ' xmp:CreatorTool="', '<Iptc4xmpExt:DigitalSourceType x '];
for (const [i, unit] of units.entries()) {
  const big = hostile(256 * 1024, unit);
  const g256 = await fastest(() => M.readMark(gifWithPacket(big), { type: 'image/gif' }));
  const p256 = await fastest(() => M.readMark(png(2, 2, () => [0, 0, 0, 255], [itxt(0, big)])));
  check(`9a${i} S4AIM-M1 a 256 KB hostile packet (${unit.trim()}) in a GIF and a PNG is read in under 50 ms, not as ours`,
    g256.ms < 50 && p256.ms < 50 && g256.out.kind !== 'ours' && p256.out.kind !== 'ours', { gif: Math.round(g256.ms), png: Math.round(p256.ms), kinds: [g256.out.kind, p256.out.kind] });
  const near = hostile(60 * 1024, unit);
  const n60 = await fastest(() => M.fieldsOfXmp(near));
  check(`9b${i} one just under the 64 KB cap is read in one pass, under 25 ms`, n60.ms < 25, Math.round(n60.ms));
}
check('9c a packet over 64 KB is not read; ours is far under it', JSON.stringify(M.fieldsOfXmp(M.xmpPacket(f1) + ' '.repeat(65 * 1024))) === '{}' && M.xmpPacket(f1).length < 2048 && M.MAX_PACKET === 64 * 1024);
const z = zlib.deflateSync(Buffer.from(hostile(300 * 1024, units[0])));
const zp = await fastest(() => M.readMark(png(2, 2, () => [0, 0, 0, 255], [itxt(1, hostile(300 * 1024, units[0]))]), {}, nodeInflate));
check('9d a compressed packet that inflates past the cap stops at it', zp.ms < 50 && zp.out.kind === 'none' && z.length < 64 * 1024, { ms: Math.round(zp.ms), kind: zp.out.kind });
const forms = '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:I="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" xmlns:t="http://ns.adobe.com/xap/1.0/" t:CreateDate=\'2026-01-02T03:04:05Z\'><I:DigitalSourceType rdf:resource="http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia"/><t:CreatorTool>Tool &amp; Co</t:CreatorTool></rdf:Description></rdf:RDF></x:xmpmeta>';
const ff = M.fieldsOfXmp(forms);
check('9e the one-pass reader still reads an attribute in single quotes, an element with an entity, and a resource', ff.createDate === '2026-01-02T03:04:05Z' && ff.creatorTool === 'Tool & Co' && ff.digitalSourceType === M.DST_TRAINED, ff);
const twoPrefixes = M.fieldsOfXmp('<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:t="http://ns.adobe.com/xap/1.0/" t:CreatorTool="First"/><rdf:Description xmlns:u="http://ns.adobe.com/xap/1.0/" u:ModifyDate="2026-01-01T00:00:00Z"/></rdf:RDF></x:xmpmeta>');
// AUDIT S4AIM-L10 (ship 5): a namespace given a second prefix is read under either.
check('9f a namespace given two prefixes is read under each', twoPrefixes.creatorTool === 'First' && twoPrefixes.modifyDate === '2026-01-01T00:00:00Z', twoPrefixes);
// ─── 8. Ship 5: REV-AIM-L1, L2 and L3 (HQ 2026-12-29-370) ───

// REV-AIM-L1: RELEASES are dated by New York days, so the picture's day is
// its New York day. A picture made in the New York evening of a release day
// (after midnight UTC) cannot tell before from after either.
check('8a REV-AIM-L1 a picture made on a release\'s New York evening, after midnight UTC: no number', on(2026, 11, 24, 0) === null && vOn(Date.UTC(2026, 11, 24, 4, 59), RELS) === null && vOn(Date.UTC(2026, 5, 1, 3, 30), RELS) === null,
  [on(2026, 11, 24, 0), vOn(Date.UTC(2026, 11, 24, 4, 59), RELS), vOn(Date.UTC(2026, 5, 1, 3, 30), RELS)]);
check('8b the next New York day takes that release, winter and summer', vOn(Date.UTC(2026, 11, 24, 5, 0), RELS) === '0.7.0' && vOn(Date.UTC(2026, 5, 1, 4, 0), RELS) === '0.5.12',
  [vOn(Date.UTC(2026, 11, 24, 5, 0), RELS), vOn(Date.UTC(2026, 5, 1, 4, 0), RELS)]);
check('8c the New York evening before a release day takes the release before', on(2026, 11, 23, 0) === '0.6.6' && vOn(Date.UTC(2026, 11, 29, 4, 30), RELS) === '0.7.0', [on(2026, 11, 23, 0), vOn(Date.UTC(2026, 11, 29, 4, 30), RELS)]);

// REV-AIM-L2: five places the tests did not reach.
const textChunk = chunk('tEXt', Buffer.concat([Buffer.from('XML:com.adobe.xmp\0'), Buffer.from(M.xmpPacket(f1))]));
const rt = await M.readMark(png(2, 2, () => [0, 0, 0, 255], [textChunk]));
check('8d REV-AIM-L2 a tEXt XMP chunk is read', rt.kind === 'ours' && rt.fields.instanceId === f1.instanceId, rt);
// A GIF with no global table whose image has a local one, and an XMP
// extension after the image, as another tool writes it at the end.
const lct = Buffer.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 2, 0, 1, 0, 0x00, 0, 0,
  0x2c, 0, 0, 0, 0, 2, 0, 1, 0, 0x80, 0, 0, 0, 255, 255, 255,
  0x02, 0x02, 0x44, 0x01, 0x00, 0x3b]);
let lctMarked = null;
try { lctMarked = Buffer.from(M.markGif(new Uint8Array(lct), f1)); } catch { lctMarked = null; }
check('8e0 a GIF whose image has a local color table is marked', !!lctMarked);
const ins = lctMarked ? lctMarked.subarray(13, 13 + lctMarked.length - lct.length) : Buffer.alloc(0);
const atEnd = new Uint8Array(Buffer.concat([lct.subarray(0, lct.length - 1), ins, Buffer.from([0x3b])]));
const rl = await M.readMark(atEnd, { type: 'image/gif' });
check('8e a GIF image\'s local color table is stepped over: an XMP extension after it is read', rl.kind === 'ours' && rl.fields.instanceId === f1.instanceId, rl);
let twiceL = null;
try { twiceL = M.markGif(atEnd, f2); } catch { twiceL = null; }
const rl2 = twiceL ? await M.readMark(twiceL) : { kind: 'could not mark' };
check('8e2 and marked again, the old packet after the image goes, one packet stays', rl2.kind === 'ours' && rl2.fields.instanceId === f2.instanceId && Buffer.from(twiceL).toString('latin1').split('XMP DataXMP').length === 2, rl2);
const broken = [pic.subarray(0, 40), new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48]), g.subarray(0, 30)];
const throwsInside = broken.map((b) => { try { M.markBytes(b, f1); return false; } catch { return true; } });
let outs;
try { outs = broken.map((b) => F.markedBytes(b, SRC)); } catch { outs = 'threw'; }
check('8f a file the mark cannot be written into goes out as it was, the error kept inside', throwsInside.some(Boolean) && Array.isArray(outs) && outs.every((o, i) => o === broken[i]), { throwsInside, outs: Array.isArray(outs) ? outs.map((o, i) => o === broken[i]) : outs });
const hasDs = typeof DecompressionStream === 'function';
const smallZ = new Uint8Array(zlib.deflateSync(Buffer.alloc(1000, 0x20)));
const bigZ = new Uint8Array(zlib.deflateSync(Buffer.alloc(300 * 1024, 0x20)));
const small = hasDs ? await M.browserInflate(smallZ, 256 * 1024) : null;
const over = hasDs ? await M.browserInflate(bigZ, 256 * 1024) : 'no DecompressionStream';
check('8g the browser inflater stops past its bound and gives nothing', hasDs && small && small.length === 1000 && over === null, { hasDs, small: small && small.length, over: over && over.length });
const MAXR = M.MAX_READ_BYTES;
let pulled = false;
const huge = { size: (MAXR || 0) + 1, type: 'image/png', name: 'huge.png', arrayBuffer: async () => { pulled = true; return marked.buffer.slice(marked.byteOffset, marked.byteOffset + marked.byteLength); } };
const rh = typeof M.readFileMark === 'function' ? await M.readFileMark(huge) : { kind: 'missing' };
check('8h the reader does not read a file over 64 MB, and says it cannot be read', MAXR === 64 * 1024 * 1024 && rh.kind === 'unreadable' && !pulled, { MAXR, rh, pulled });
const okFile = { size: marked.length, type: 'image/png', name: 'a.png', arrayBuffer: async () => marked.buffer.slice(marked.byteOffset, marked.byteOffset + marked.byteLength) };
const ro = typeof M.readFileMark === 'function' ? await M.readFileMark(okFile) : { kind: 'missing' };
let rgone;
try { rgone = typeof M.readFileMark === 'function' ? await M.readFileMark({ size: 10, name: 'gone.png', arrayBuffer: () => Promise.reject(new Error('gone')) }) : { kind: 'missing' }; } catch { rgone = 'threw'; }
check('8i a file under the limit is read; one that cannot be read any more says so, never throws', ro.kind === 'ours' && rgone && rgone.kind === 'unreadable', { ro: ro.kind, rgone });

// REV-AIM-L3: the per-file rule reaches the Slicer. A file is edited when a
// person saved any frame it holds; the sheet's own word stays otherwise.
const fsrc = typeof F.framesSource === 'function' ? F.framesSource : () => 'missing';
const sheet = { createdAt: 5, action: 'created', editedByPerson: false };
const e1 = fsrc(sheet, ['f2'], ['f1', 'f2']);
check('8j REV-AIM-L3 a file holding a frame a person saved: edited, the rest of the source kept', e1 && e1.editedByPerson === true && e1.createdAt === 5 && sheet.editedByPerson === false, e1);
check('8k a file holding only untouched frames: the sheet\'s own word, the same object', fsrc(sheet, ['f2'], ['f1', 'f3']) === sheet && fsrc(sheet, [], ['f1']) === sheet);
check('8l a sheet that already said edited stays so; no source stays none; unknown stays unknown when untouched',
  fsrc({ editedByPerson: true }, [], ['f1']).editedByPerson === true && fsrc(null, ['f1'], ['f1']) === null && !('editedByPerson' in fsrc({ createdAt: 1 }, ['f9'], ['f1'])) && fsrc({ createdAt: 1 }, ['f1'], ['f1']).editedByPerson === true);
const perFile = await F.markFiles([{ name: 'walk_00.png', data: new Blob([pic]), ids: ['f1'] }, { name: 'walk_01.png', data: new Blob([pic]), ids: ['f2'] }, { name: 'm.json', data: '{}' }], (f) => fsrc(sheet, ['f2'], f.ids ?? []));
const said = await Promise.all(perFile.map(async (f) => typeof f.data === 'string' ? 'text' : String((await M.readMark(new Uint8Array(await f.data.arrayBuffer()))).fields?.editedByPerson)));
check('8m markFiles takes a source for each file', said.join() === 'false,true,text' && perFile[0].ids[0] === 'f1', said);
const none2 = [{ name: 'a.png', data: new Blob([pic]) }];
const kept = await F.markFiles(none2, () => null);
check('8n a file whose source is none goes out as it was', kept[0].data === none2[0].data);

// ─── 10. Ship 5: AUDIT's Lows S4AIM-L6 to L10 and REV's two nits (HQ 2026-12-29-375, -384) ───

// L7: a date with no time, or a time with no zone, is not a moment; a file
// brought in keeps no picture date from it, rather than one invented.
const srcOf = (createDate) => M.sourceOfReading({ kind: 'ours', fields: { createDate } });
check('10a S4AIM-L7 a date alone, or a time with no zone, carries no picture date; a full one does',
  !('createdAt' in srcOf('2026-12-29')) && !('createdAt' in srcOf('2026-12')) && !('createdAt' in srcOf('2026-12-29T14:02:07')) &&
  srcOf('2026-12-29T14:02:07Z').createdAt === Date.UTC(2026, 11, 29, 14, 2, 7) && srcOf('2026-12-29T09:02:07-05:00').createdAt === Date.UTC(2026, 11, 29, 14, 2, 7) && srcOf('2026-12-29T14:02Z').createdAt === Date.UTC(2026, 11, 29, 14, 2));

// AUDIT S5-L1 (ship 5 round 1): a date that is not a real day, or a time past the clock, is no picture date.
// It is kept only when its year, month, day, hour and minute read back the same, in the zone it was written in.
check('10j S5-L1 an impossible date or time carries no picture date; a real one does, in any zone, leap days included',
  !('createdAt' in srcOf('2026-02-30T12:00:00Z')) && !('createdAt' in srcOf('2026-02-29T12:00:00Z')) && !('createdAt' in srcOf('2026-04-31T08:00:00+02:00')) &&
  !('createdAt' in srcOf('2026-12-29T24:00:00Z')) && !('createdAt' in srcOf('2026-13-01T00:00:00Z')) && !('createdAt' in srcOf('2026-00-10T00:00:00Z')) &&
  srcOf('2024-02-29T12:00:00Z').createdAt === Date.UTC(2024, 1, 29, 12) && srcOf('2026-12-29T23:30:00-05:00').createdAt === Date.UTC(2026, 11, 30, 4, 30) &&
  srcOf('2026-12-31T23:59:59+14:00').createdAt === Date.UTC(2026, 11, 31, 9, 59, 59) && srcOf('2026-01-01T00:00:00+0530').createdAt === Date.UTC(2025, 11, 31, 18, 30),
  ['2026-02-30T12:00:00Z', '2026-12-29T24:00:00Z', '2024-02-29T12:00:00Z', '2026-12-29T23:30:00-05:00', '2026-01-01T00:00:00+0530'].map((d) => srcOf(d).createdAt ?? null));

// L9: an APNG keeps acTL and fcTL next to the first IDAT.
const apng = png(2, 2, () => [9, 9, 9, 255], [chunk('acTL', Buffer.from([0, 0, 0, 1, 0, 0, 0, 0])), chunk('fcTL', Buffer.alloc(26))]);
const apngTypes = chunksOf(M.markPng(apng, f1)).map((c) => c.type).join(',');
check('10b S4AIM-L9 an animated PNG: the mark after IHDR, before acTL and fcTL', apngTypes === 'IHDR,iTXt,acTL,fcTL,IDAT,IEND', apngTypes);

// L8 (its part with no ruling to wait for): bytes after the end of a file stay.
const tailPng = new Uint8Array(Buffer.concat([Buffer.from(pic), Buffer.from('tail bytes')]));
const tailGif = new Uint8Array(Buffer.concat([Buffer.from(g), Buffer.from('tail bytes')]));
check('10c S4AIM-L8 bytes after a PNG\'s IEND and a GIF\'s trailer are kept when marked',
  Buffer.from(M.markPng(tailPng, f1)).subarray(-10).toString() === 'tail bytes' && Buffer.from(M.markGif(tailGif, f1)).subarray(-10).toString() === 'tail bytes' &&
  Buffer.from(M.markPng(pic, f1)).subarray(-12).equals(Buffer.from(pic).subarray(-12)));

// L10: well-formed packets from other tools.
const NSX = 'xmlns:x="adobe:ns:meta/"';
const RDF = 'xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"';
const dflt = M.fieldsOfXmp(`<x:xmpmeta ${NSX}><rdf:RDF ${RDF}><rdf:Description rdf:about=""><CreatorTool xmlns="http://ns.adobe.com/xap/1.0/">Plain Tool</CreatorTool><DigitalSourceType xmlns="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" rdf:resource="${M.DST_TRAINED}"/></rdf:Description></rdf:RDF></x:xmpmeta>`);
check('10d S4AIM-L10 a default namespace is read', dflt.creatorTool === 'Plain Tool' && dflt.digitalSourceType === M.DST_TRAINED, dflt);
const inner = M.fieldsOfXmp(`<x:xmpmeta ${NSX}><rdf:RDF ${RDF}><rdf:Description xmlns="http://ns.adobe.com/xap/1.0/"><CreatorTool>Scoped</CreatorTool></rdf:Description><rdf:Description><CreatorTool>Out of scope</CreatorTool></rdf:Description></rdf:RDF></x:xmpmeta>`);
const after = M.fieldsOfXmp(`<x:xmpmeta ${NSX}><rdf:RDF ${RDF}><rdf:Description xmlns="http://ns.adobe.com/xap/1.0/"></rdf:Description><rdf:Description><CreatorTool>Out of scope</CreatorTool></rdf:Description></rdf:RDF></x:xmpmeta>`);
const rebound = M.fieldsOfXmp(`<x:xmpmeta ${NSX}><rdf:RDF ${RDF}><rdf:Description xmlns:t="urn:other"><t:Wrap xmlns:t="http://ns.adobe.com/xap/1.0/"><t:CreatorTool>Inner</t:CreatorTool></t:Wrap></rdf:Description></rdf:RDF></x:xmpmeta>`);
check('10d2 a default namespace holds only inside the element that gives it; the nearest binding of a prefix wins', inner.creatorTool === 'Scoped' && !('creatorTool' in after) && rebound.creatorTool === 'Inner', { inner, after, rebound });
const cdata = M.fieldsOfXmp(`<x:xmpmeta ${NSX}><rdf:RDF ${RDF}><rdf:Description xmlns:t="http://ns.adobe.com/xap/1.0/"><t:CreatorTool><![CDATA[Tool <b> & Co]]></t:CreatorTool><t:ModifyDate>2026-&#49;2-&#x32;9T00:00:00Z</t:ModifyDate></rdf:Description></rdf:RDF></x:xmpmeta>`);
check('10e CDATA and character entities are read', cdata.creatorTool === 'Tool <b> & Co' && cdata.modifyDate === '2026-12-29T00:00:00Z', cdata);
const u16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(M.xmpPacket(f1), 'utf16le')]);
const r16 = await M.readMark(png(2, 2, () => [0, 0, 0, 255], [chunk('iTXt', Buffer.concat([Buffer.from('XML:com.adobe.xmp\0'), Buffer.from([0, 0, 0, 0]), u16]))]));
check('10f a packet in UTF-16 with its byte order mark is read', r16.kind === 'ours' && r16.fields.instanceId === f1.instanceId, r16);
const hid = M.fieldsOfXmp(`<x:xmpmeta ${NSX}><rdf:RDF ${RDF}><!-- <rdf:Description xmlns:t="http://ns.adobe.com/xap/1.0/" t:CreatorTool="SpriteBrew"/> --><?pi <rdf:Description xmlns:u="http://ns.adobe.com/xap/1.0/" u:ModifyDate="2026"/> ?></rdf:RDF></x:xmpmeta>`);
check('10g what sits in a comment or a processing instruction is not read', JSON.stringify(hid) === '{}', hid);
// REV's two nits on scanXmp (build/ai-mark-r2-rev.md).
const unclosed = M.fieldsOfXmp(`<x:xmpmeta ${NSX}><rdf:RDF ${RDF}><rdf:Description xmlns:t="http://ns.adobe.com/xap/1.0/"><t:CreatorTool>Mismatched</t:Label></rdf:Description></rdf:RDF></x:xmpmeta>`);
const twiceProp = M.fieldsOfXmp(`<x:xmpmeta ${NSX}><rdf:RDF ${RDF}><rdf:Description xmlns:t="http://ns.adobe.com/xap/1.0/" t:CreatorTool="First"/><rdf:Description xmlns:t="http://ns.adobe.com/xap/1.0/" t:CreatorTool="Second"/></rdf:RDF></x:xmpmeta>`);
check('10h a closing tag that does not match its element gives no text; a property written twice keeps the first', !('creatorTool' in unclosed) && twiceProp.creatorTool === 'First', { unclosed, twiceProp });

// L6: a file over the reader's limit that is not a PNG or GIF says so.
const bigFile = (name, type, head) => ({ size: M.MAX_READ_BYTES + 1, name, type, arrayBuffer: async () => { throw new Error('not read'); }, slice: () => ({ arrayBuffer: async () => new Uint8Array(head).buffer }) });
const jpgHead = [0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46];
const pngHead = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const rf = typeof M.readFileMark === 'function' ? M.readFileMark : async () => ({ kind: 'missing' });
const k1 = (await rf(bigFile('photo.jpg', 'image/jpeg', jpgHead))).kind;
const k2 = (await rf(bigFile('big.png', 'image/png', pngHead))).kind;
const k3 = (await rf(bigFile('', '', jpgHead))).kind;
const k4 = (await rf({ size: M.MAX_READ_BYTES + 1, name: 'x.jpg', type: 'image/jpeg', arrayBuffer: async () => { throw new Error('not read'); } })).kind;
const k5 = (await rf(bigFile('mislabeled.png', 'image/png', jpgHead))).kind;
check('10i S4AIM-L6 a file over 64 MB: a JPEG is "PNG and GIF only", a PNG "cannot be read", by its first bytes or else its name', k1 === 'not-png-gif' && k2 === 'unreadable' && k3 === 'not-png-gif' && k4 === 'not-png-gif' && k5 === 'not-png-gif', [k1, k2, k3, k4, k5]);

// ─── 11. Ship 5: REV-S5-M1, a file built to slow the reader (HQ 2026-12-29-394) ───
// A prefix is looked up at once, however deep it stands, and a whole file
// has one budget for its packets, so twenty small ones cannot add up. Past
// the budget a file reads as carrying no mark. Timed: the fastest of three.

const CAP_X = 64 * 1024 - 400;
const fillTo = (unit, len = CAP_X) => unit.repeat(Math.floor(len / unit.length));
const DECL = 'xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/"';
const deepShapes = {
  'nested under a prefix never declared': fillTo('<p:a>'),
  'nested, then attributes under a prefix never declared': fillTo('<a>', 40000) + '<b ' + 'p:x="1" '.repeat(Math.floor((CAP_X - 40010) / 8)) + '>',
  'nested, each declaring a prefix': `<x ${DECL}>` + fillTo('<xmp:a xmlns:q="u">'),
  'nested, a declared name never closed': `<x ${DECL}>` + fillTo('<xmp:CreatorTool>a'),
  'nested, every level declaring the prefix it uses': fillTo('<q:a xmlns:q="u" q:b="c">'),
};
for (const [label, text] of Object.entries(deepShapes)) {
  const r = await fastest(() => M.fieldsOfXmp(text));
  check(`11a REV-S5-M1 one 64 KB packet ${label}: read in under 25 ms`, text.length <= M.MAX_PACKET && r.ms < 25 && !r.out.creatorTool, { ms: Math.round(r.ms), len: text.length });
}
// A deep packet is still read right where it is well formed: our fields, inside many levels.
const deepOurs = `<x:xmpmeta ${NSX}><rdf:RDF ${RDF}><rdf:Description rdf:about="" ${DECL}>` + '<p:w xmlns:p="urn:w">'.repeat(2000) + '<xmp:CreatorTool>Deep Tool</xmp:CreatorTool>' + '</p:w>'.repeat(2000) + '<xmp:ModifyDate>2026-12-29T00:00:00Z</xmp:ModifyDate></rdf:Description></rdf:RDF></x:xmpmeta>';
const dO = M.fieldsOfXmp(deepOurs);
check('11b and a deep, well-formed packet is read as before: the name inside, and the prefix popped back after', dO.creatorTool === 'Deep Tool' && dO.modifyDate === '2026-12-29T00:00:00Z', dO);
const scopeIn = (between) => M.fieldsOfXmp(`<x:xmpmeta ${NSX}><rdf:RDF ${RDF}><rdf:Description xmlns:t="urn:outer">${between}<t:ModifyDate>2026-12-29T00:00:00Z</t:ModifyDate></rdf:Description></rdf:RDF></x:xmpmeta>`);
const afterClose = scopeIn('<w xmlns:t="http://ns.adobe.com/xap/1.0/"><t:CreatorTool>Inner</t:CreatorTool></w>');
const afterSelf = scopeIn('<v xmlns:t="http://ns.adobe.com/xap/1.0/" t:CreateDate="2026-01-01T00:00:00Z"/>');
check('11c a prefix bound again inside an element, or on a self-closed one, is read there and back to its outer binding after it',
  afterClose.creatorTool === 'Inner' && !('modifyDate' in afterClose) && afterSelf.createDate === '2026-01-01T00:00:00Z' && !('modifyDate' in afterSelf), { afterClose, afterSelf });

// REV's file: one PNG of twenty compressed deep packets, 160 bytes each.
const deepItxt = (flag) => itxt(flag, fillTo('<p:a>'));
const twentyZ = png(2, 2, () => [0, 0, 0, 255], Array.from({ length: 20 }, () => deepItxt(1)));
const tz = await fastest(() => M.readMark(twentyZ, { name: 'x.png' }, nodeInflate));
check(`11d REV-S5-M1 the ${twentyZ.length}-byte PNG of twenty compressed deep packets: read in under 100 ms, no mark`, twentyZ.length < 4096 && tz.ms < 100 && tz.out.kind === 'none', { ms: Math.round(tz.ms), kind: tz.out.kind, bytes: twentyZ.length });
const twentyS = png(2, 2, () => [0, 0, 0, 255], Array.from({ length: 20 }, () => deepItxt(0)));
const ts = await fastest(() => M.readMark(twentyS, { name: 'x.png' }, nodeInflate));
check('11e the same twenty stored (1.3 MB): under 100 ms, no mark', ts.ms < 100 && ts.out.kind === 'none', { ms: Math.round(ts.ms), kind: ts.out.kind });
const tf = await fastest(() => F.sourceOfFile(new Blob([twentyZ], { type: 'image/png' })));
check('11f and through the tools\' own reader (sourceOfFile, /upload, /resize, the editor): under 100 ms, nothing kept', tf.ms < 100 && tf.out === null, { ms: Math.round(tf.ms), out: tf.out });

// The budget: 256 KB of packet text for a whole file, each packet counted as at least 4 KB.
check('11g one budget for a whole file: 256 KB, each packet at least 4 KB', M.MAX_XMP_FILE === 256 * 1024 && M.XMP_MIN_COST === 4 * 1024);
const ours = itxt(0, M.xmpPacket(f1));
const otherBig = itxt(0, M.xmpPacket({ ...f1, creatorTool: 'Other Painter 3' }) + ' '.repeat(60 * 1024));
const kindOf = async (chunks) => (await M.readMark(png(2, 2, () => [0, 0, 0, 255], chunks), {}, nodeInflate)).kind;
const kIn = await kindOf([ours, otherBig, otherBig, otherBig]);
const kPastAfter = await kindOf([otherBig, otherBig, otherBig, otherBig, otherBig, ours]);
const kPastBefore = await kindOf([ours, otherBig, otherBig, otherBig, otherBig, otherBig]);
check('11h a file of ours with three other packets of 60 KB is ours; with five, past the budget, it carries no mark, before or after ours', kIn === 'ours' && kPastAfter === 'none' && kPastBefore === 'none', [kIn, kPastAfter, kPastBefore]);
const tinyZ = itxt(1, '<a/>');
const kTiny63 = await kindOf([...Array(63).fill(tinyZ), ours]);
const kTinyAfter = await kindOf([ours, ...Array(64).fill(tinyZ)]);
let inflates = 0;
const counting = async (d, max) => { inflates++; return nodeInflate(d, max); };
const many = png(2, 2, () => [0, 0, 0, 255], [...Array(5000).fill(tinyZ), ours]);
const km = await fastest(() => { inflates = 0; return M.readMark(many, {}, counting); });
check('11i sixty-three tiny packets and ours fit (64 times 4 KB); ours and sixty-four do not; five thousand tiny ones stop at the budget: no mark, at most 65 inflated, under 100 ms',
  kTiny63 === 'ours' && kTinyAfter === 'none' && km.out.kind === 'none' && inflates <= 65 && km.ms < 100, { kTiny63, kTinyAfter, kind: km.out.kind, inflates, ms: Math.round(km.ms) });
/** A GIF holding these XMP packets, one extension each, after its image. */
function gifWithPackets(packets) {
  const base = Buffer.from(gif(2, 2, 1));
  const exts = packets.map((p) => Buffer.concat([Buffer.from([0x21, 0xff, 11]), Buffer.from('XMP DataXMP', 'latin1'), Buffer.from(p, 'utf8'), Buffer.from(M.xmpGifTrailer())]));
  return new Uint8Array(Buffer.concat([base.subarray(0, base.length - 1), ...exts, Buffer.from([0x3b])]));
}
const big60 = M.xmpPacket({ ...f1, creatorTool: 'Other Painter 3' }) + ' '.repeat(60 * 1024);
const gIn = (await M.readMark(gifWithPackets([M.xmpPacket(f1), big60, big60, big60]), { type: 'image/gif' })).kind;
const gPast = (await M.readMark(gifWithPackets([M.xmpPacket(f1), big60, big60, big60, big60, big60]), { type: 'image/gif' })).kind;
const gDeep = await fastest(() => M.readMark(gifWithPackets(Array(20).fill(fillTo('<p:a>'))), { type: 'image/gif' }));
const gTiny63 = (await M.readMark(gifWithPackets([...Array(63).fill('<a/>'), M.xmpPacket(f1)]), { type: 'image/gif' })).kind;
const gTiny64 = (await M.readMark(gifWithPackets([...Array(64).fill('<a/>'), M.xmpPacket(f1)]), { type: 'image/gif' })).kind;
check('11j a GIF has the same budget: ours with three big packets is ours, with five it carries no mark; sixty-three tiny ones and ours fit, sixty-four do not; twenty deep packets under 100 ms',
  gIn === 'ours' && gPast === 'none' && gTiny63 === 'ours' && gTiny64 === 'none' && gDeep.ms < 100 && gDeep.out.kind === 'none', { gIn, gPast, gTiny63, gTiny64, ms: Math.round(gDeep.ms) });

// REV-S5-L2: four branches REV found without a test (build/ship5-rev.md).
const cmt = M.fieldsOfXmp(`<x:xmpmeta ${NSX}><rdf:RDF ${RDF}><rdf:Description xmlns:t="http://ns.adobe.com/xap/1.0/"><!-- a > b <t:CreatorTool>In a comment</t:CreatorTool> --><t:ModifyDate>2026-12-29T00:00:00Z</t:ModifyDate></rdf:Description></rdf:RDF></x:xmpmeta>`);
check('11k REV-S5-L2 a comment holding ">" is stepped over whole: nothing in it is read, what follows is', !('creatorTool' in cmt) && cmt.modifyDate === '2026-12-29T00:00:00Z', cmt);
const u16be = Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(M.xmpPacket(f1), 'utf16le').swap16()]);
const rBe = await M.readMark(png(2, 2, () => [0, 0, 0, 255], [chunk('iTXt', Buffer.concat([Buffer.from('XML:com.adobe.xmp\0'), Buffer.from([0, 0, 0, 0]), u16be]))]));
check('11l a packet in UTF-16, big end first, with its byte order mark, is read', rBe.kind === 'ours' && rBe.fields.instanceId === f1.instanceId, rBe);
const ent = M.fieldsOfXmp(`<x:xmpmeta ${NSX}><rdf:RDF ${RDF}><rdf:Description xmlns:t="http://ns.adobe.com/xap/1.0/" t:CreatorTool="A&#x110000;B&#1114112;C&#xD800;D&#0;E&#65;"/></rdf:RDF></x:xmpmeta>`);
check('11m a character entity past U+10FFFF, a lone surrogate or zero is left as written, never thrown; a real one is read', ent.creatorTool === 'A&#x110000;B&#1114112;C&#xD800;D&#0;EA', ent);
const noIhdrFirst = new Uint8Array(Buffer.concat([Buffer.from(pic).subarray(0, 8), chunk('tEXt', Buffer.from('Comment\0x')), Buffer.from(pic).subarray(8)]));
let refused = false;
try { M.markPng(noIhdrFirst, f1); } catch { refused = true; }
check('11n a PNG whose first chunk is not IHDR is not marked: markPng refuses it', refused);

// ─── 7. No em dash ───

for (const f of ['src/lib/aiMark.ts', 'src/lib/aiMarkFile.ts', 'scripts/ai-mark-test.mjs']) {
  check(`7 no em dash in ${f}`, !fs.readFileSync(path.join(ROOT, f), 'utf8').includes('\u2014'));
}

console.log(`\n${failed} failed`);
process.exit(failed ? 1 : 0);
