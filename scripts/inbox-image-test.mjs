// The support inbox's screenshot checks (specs/support-inbox.md draft 9,
// 4.11): the type from the first bytes, the size from the header, and the
// rebuild from an allowlist that drops everything else a file carries
// (location, names, comments, a display's own colour profile, bytes after
// the end). Every picture here is made in this script; sharp, which Next
// installs, decodes them to check that a rebuilt file shows the same pixels.

import { build } from 'esbuild';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import zlib from 'node:zlib';
import sharp from 'sharp';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.inbox-image-test');
async function bundle(entry, name) {
  const outfile = path.join(OUT, `${name}.mjs`);
  await build({ entryPoints: [path.join(ROOT, entry)], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'silent', alias: { '@': path.join(ROOT, 'src') } });
  return import(pathToFileURL(outfile).href);
}
const img = await bundle('src/lib/support/image.ts', 'image');
const profiles = await bundle('src/lib/support/iccProfiles.ts', 'profiles');

let failed = 0;
const check = (name, ok, detail) => {
  if (ok) console.log(`pass  ${name}`);
  else { failed++; console.log(`FAIL  ${name}${detail === undefined ? '' : ' ' + JSON.stringify(detail)}`); }
};
const sha = (b) => createHash('sha256').update(b).digest('hex');
const has = (b, s) => Buffer.from(b).includes(Buffer.from(s, 'latin1'));

// --- PNG pieces -----------------------------------------------------------
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
const chunk = (type, data = Buffer.alloc(0)) => {
  const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  return Buffer.concat([u32(data.length), td, u32(zlib.crc32(td))]);
};
const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ihdr = (w, h, depth = 8, type = 2, interlace = 0) => {
  const d = Buffer.alloc(13); d.writeUInt32BE(w, 0); d.writeUInt32BE(h, 4); d[8] = depth; d[9] = type; d[12] = interlace;
  return chunk('IHDR', d);
};
const W = 24, H = 16;
const rgb = Buffer.alloc(W * H * 3);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 3; rgb[i] = x * 10; rgb[i + 1] = y * 15; rgb[i + 2] = (x * y * 7) % 256; }
const rows = Buffer.concat(Array.from({ length: H }, (_, y) => Buffer.concat([Buffer.from([0]), rgb.subarray(y * W * 3, (y + 1) * W * 3)])));
const idat = zlib.deflateSync(rows);
const png = (...middle) => Buffer.concat([SIG, ihdr(W, H), ...middle, chunk('IDAT', idat.subarray(0, 40)), chunk('IDAT', idat.subarray(40)), chunk('IEND')]);
const gama = chunk('gAMA', u32(45455));
const chrm = chunk('cHRM', Buffer.concat([31270, 32900, 64000, 33000, 30000, 60000, 15000, 6000].map(u32)));
const srgb = chunk('sRGB', Buffer.from([0]));
const iccp = (profile, name = 'ICC Profile') => chunk('iCCP', Buffer.concat([Buffer.from(name + '\0\0', 'latin1'), zlib.deflateSync(profile)]));
const raw = async (b, opts = {}) => sharp(b, { ignoreIcc: true, ...opts }).raw().toBuffer();

// --- 1. The type, from the first bytes ------------------------------------
{
  const plainPng = png();
  const jpg = await sharp(rgb, { raw: { width: W, height: H, channels: 3 } }).jpeg().toBuffer();
  const others = {
    gif: Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00;', 'latin1'),
    webp: Buffer.concat([Buffer.from('RIFF'), u32(30), Buffer.from('WEBPVP8 '), Buffer.alloc(22)]),
    pdf: Buffer.from('%PDF-1.7\n%...'),
    svg: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
    heic: Buffer.concat([u32(24), Buffer.from('ftypheic'), Buffer.alloc(12)]),
    text: Buffer.from('this is a renamed .png'),
    empty: Buffer.alloc(0),
  };
  check('i1 PNG and JPEG are read as such from their first bytes', img.sniff(plainPng) === 'png' && img.sniff(jpg) === 'jpg');
  const wrong = [];
  for (const [k, b] of Object.entries(others)) {
    const r = await img.cleanImage(b);
    if (img.sniff(b) !== null || r.ok || r.reason !== 'not_image') wrong.push(k);
  }
  check('i1b GIF, WebP, PDF, SVG, HEIC, a renamed text file and nothing at all are "PNG or JPG only"', wrong.length === 0, wrong);
}

// --- 2. The size, from the header ------------------------------------------
{
  const big = Buffer.concat([SIG, ihdr(4097, 10), chunk('IDAT', zlib.deflateSync(Buffer.alloc(11))), chunk('IEND')]);
  const tall = Buffer.concat([SIG, ihdr(10, 4097), chunk('IDAT', zlib.deflateSync(Buffer.alloc(11))), chunk('IEND')]);
  const zero = Buffer.concat([SIG, ihdr(0, 10), chunk('IDAT', zlib.deflateSync(Buffer.alloc(1))), chunk('IEND')]);
  const edge = Buffer.concat([SIG, ihdr(4096, 1), chunk('IDAT', zlib.deflateSync(Buffer.alloc(1 + 4096 * 3))), chunk('IEND')]);
  const r = await Promise.all([big, tall, zero, edge].map((b) => img.cleanImage(b)));
  check('i2 over 4,096 pixels on a side, or zero, is refused by its size; exactly 4,096 is kept',
    r.slice(0, 3).every((x) => !x.ok && x.reason === 'bad_size') && r[3].ok && r[3].image.width === 4096 && r[3].image.height === 1, r.map((x) => x.ok || x.reason));
  const wideJpg = await sharp({ create: { width: 4100, height: 8, channels: 3, background: '#808080' } }).jpeg().toBuffer();
  const rj = await img.cleanImage(wideJpg);
  check('i2b a JPEG over 4,096 wide is refused by its size', !rj.ok && rj.reason === 'bad_size');
  check('i2c the limits are 5 MB and 4,096 pixels', img.MAX_IMAGE_BYTES === 5 * 1024 * 1024 && img.MAX_SIDE === 4096);
}

// --- 3. A PNG rebuilt from the allowlist ------------------------------------
{
  const dirty = Buffer.concat([
    SIG, ihdr(W, H), gama, chrm, srgb,
    chunk('tEXt', Buffer.from('Author\0Jo Example', 'latin1')),
    chunk('iTXt', Buffer.from('XML:com.adobe.xmp\0\0\0\0\0<x>GPSLatitude 40.7</x>', 'latin1')),
    chunk('zTXt', Buffer.concat([Buffer.from('Comment\0\0', 'latin1'), zlib.deflateSync(Buffer.from('a private note'))])),
    chunk('eXIf', Buffer.from('MM\0*\0\0\0\x08GPS', 'latin1')),
    chunk('tIME', Buffer.from([7, 234, 12, 11, 8, 0, 0])),
    chunk('prVt', Buffer.from('vendor data')),
    chunk('IDAT', idat.subarray(0, 40)), chunk('IDAT', idat.subarray(40)), chunk('IEND'),
    Buffer.from('SECRET after the end'),
  ]);
  const r = await img.cleanImage(dirty);
  const out = r.ok ? Buffer.from(r.image.bytes) : Buffer.alloc(0);
  const leftovers = ['Jo Example', 'GPSLatitude', 'tEXt', 'iTXt', 'zTXt', 'eXIf', 'tIME', 'prVt', 'SECRET'].filter((s) => has(out, s));
  check('i3 a PNG keeps its picture chunks and loses text, location, time, other chunks and bytes after the end',
    r.ok && leftovers.length === 0 && ['IHDR', 'gAMA', 'cHRM', 'sRGB', 'IDAT', 'IEND'].every((s) => has(out, s)), r.ok ? leftovers : r.reason);
  check('i3b the rebuilt PNG shows the same pixels', r.ok && (await raw(out)).equals(await raw(dirty)));
  check('i3c it reports its type, size, upright orientation and the sha256 of the bytes kept',
    r.ok && r.image.kind === 'png' && r.image.width === W && r.image.height === H && r.image.orientation === 1 && r.image.sha256 === sha(out));
  // A palette picture with transparency keeps PLTE and tRNS.
  const pal = Buffer.concat([SIG, ihdr(2, 1, 8, 3), chunk('PLTE', Buffer.from([255, 0, 0, 0, 0, 255])), chunk('tRNS', Buffer.from([128])),
    chunk('IDAT', zlib.deflateSync(Buffer.from([0, 0, 1]))), chunk('IEND')]);
  const rp = await img.cleanImage(pal);
  check('i3d a palette PNG keeps PLTE and tRNS and the same pixels', rp.ok && has(rp.image.bytes, 'PLTE') && has(rp.image.bytes, 'tRNS')
    && (await raw(Buffer.from(rp.image.bytes))).equals(await raw(pal)));
}

// --- 4. A PNG that does not parse cleanly is refused, never stored ----------
{
  const body = [chunk('IDAT', idat), chunk('IEND')];
  const badCrc = png(); badCrc[badCrc.length - 20] ^= 1;
  const cases = {
    'bad checksum': badCrc,
    'IHDR not first': Buffer.concat([SIG, gama, ihdr(W, H), ...body]),
    'IHDR 14 bytes': Buffer.concat([SIG, chunk('IHDR', Buffer.alloc(14, 1)), ...body]),
    'gAMA 5 bytes': png(chunk('gAMA', Buffer.alloc(5))),
    'cHRM 31 bytes': png(chunk('cHRM', Buffer.alloc(31))),
    'sRGB 2 bytes': png(chunk('sRGB', Buffer.from([0, 0]))),
    'sRGB intent 4': png(chunk('sRGB', Buffer.from([4]))),
    'IEND with data': Buffer.concat([SIG, ihdr(W, H), chunk('IDAT', idat), chunk('IEND', Buffer.from('x'))]),
    'PLTE of 4 bytes': Buffer.concat([SIG, ihdr(2, 1, 8, 3), chunk('PLTE', Buffer.alloc(4)), chunk('IDAT', zlib.deflateSync(Buffer.from([0, 0, 0]))), chunk('IEND')]),
    'PLTE over 768': Buffer.concat([SIG, ihdr(2, 1, 8, 3), chunk('PLTE', Buffer.alloc(771)), chunk('IDAT', zlib.deflateSync(Buffer.from([0, 0, 0]))), chunk('IEND')]),
    'palette type with no PLTE': Buffer.concat([SIG, ihdr(2, 1, 8, 3), chunk('IDAT', zlib.deflateSync(Buffer.from([0, 0, 0]))), chunk('IEND')]),
    'tRNS too long for RGB': png(chunk('tRNS', Buffer.alloc(8))),
    'tRNS on RGBA': Buffer.concat([SIG, ihdr(1, 1, 8, 6), chunk('tRNS', Buffer.alloc(2)), chunk('IDAT', zlib.deflateSync(Buffer.alloc(5))), chunk('IEND')]),
    'bit depth 3': Buffer.concat([SIG, ihdr(W, H, 3, 2), ...body]),
    'unknown critical chunk': png(chunk('ABCD', Buffer.from('x'))),
    'IDAT split by another chunk': Buffer.concat([SIG, ihdr(W, H), chunk('IDAT', idat.subarray(0, 40)), chunk('tEXt', Buffer.from('a\0b')), chunk('IDAT', idat.subarray(40)), chunk('IEND')]),
    'no IEND': Buffer.concat([SIG, ihdr(W, H), chunk('IDAT', idat)]),
    'no IDAT': Buffer.concat([SIG, ihdr(W, H), chunk('IEND')]),
    'cut short': png().subarray(0, 60),
    'two IHDR': Buffer.concat([SIG, ihdr(W, H), ihdr(W, H), ...body]),
    'gAMA after IDAT': Buffer.concat([SIG, ihdr(W, H), chunk('IDAT', idat), gama, chunk('IEND')]),
    'length past the end': Buffer.concat([SIG, ihdr(W, H), u32(0x7ffffff0), Buffer.from('IDAT')]),
  };
  const kept = [];
  for (const [k, b] of Object.entries(cases)) {
    const r = await img.cleanImage(b);
    if (r.ok || r.reason !== 'unreadable') kept.push(`${k}: ${r.ok ? 'kept' : r.reason}`);
  }
  check('i4 a PNG that does not parse cleanly is refused (22 shapes)', kept.length === 0, kept);
}

// --- 5. Colour profiles: only the list's -----------------------------------
{
  const listed = Buffer.from('a stand-in profile on the list');
  const custom = Buffer.from('desc: Studio display of Jo Example');
  const allowed = new Set([sha(listed)]);
  const a = await img.cleanImage(png(iccp(listed)), allowed);
  const b = await img.cleanImage(png(iccp(custom)), allowed);
  check('i5 a PNG keeps a profile on the list, byte for byte, and drops any other',
    a.ok && has(a.image.bytes, 'iCCP') && a.image.bytes.length === png(iccp(listed)).length && b.ok && !has(b.image.bytes, 'iCCP') && !has(b.image.bytes, 'Jo Example'));
  const corrupt = await img.cleanImage(png(chunk('iCCP', Buffer.from('ICC\0\0not zlib at all'))), allowed);
  const bomb = await img.cleanImage(png(iccp(Buffer.alloc(8 * 1024 * 1024))), allowed);
  const empty = await img.cleanImage(png(iccp(Buffer.alloc(0))), allowed);
  check('i5b a profile that does not inflate, inflates past 1 MB, or is empty, is refused',
    [corrupt, bomb, empty].every((r) => !r.ok && r.reason === 'unreadable'));
  const list = [...profiles.ALLOWED_PROFILES];
  check('i5c the shipped list holds sRGB IEC61966-2.1 and Display P3 by sha256, four entries',
    list.length === 4 && list.every((h) => /^[0-9a-f]{64}$/.test(h)) && profiles.PROFILE_NAMES.length === 4
    && profiles.PROFILE_NAMES.filter((n) => n.startsWith('sRGB IEC61966-2.1')).length === 2 && profiles.PROFILE_NAMES.filter((n) => n.startsWith('Display P3')).length === 2);
}

// --- 6. A JPEG rebuilt from the allowlist ------------------------------------
const seg = (marker, data) => { const b = Buffer.alloc(4); b[0] = 0xff; b[1] = marker; b.writeUInt16BE(data.length + 2, 2); return Buffer.concat([b, data]); };
const afterSoi = (jpg, ...segs) => Buffer.concat([jpg.subarray(0, 2), ...segs, jpg.subarray(2)]);
const JFIF = Buffer.from([0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00]);
const markers = (b) => {
  const m = []; let i = 2;
  while (i + 4 <= b.length && b[i] === 0xff) { const k = b[i + 1]; m.push(k.toString(16)); if (k === 0xda || k === 0xd9) break; i += 2 + b.readUInt16BE(i + 2); }
  return m;
};
for (const progressive of [false, true]) {
  const base = await sharp(rgb, { raw: { width: W, height: H, channels: 3 } }).jpeg({ quality: 92, progressive })
    .withExif({ IFD0: { Artist: 'Jo Example', Copyright: 'Jo Example' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '40/1 42/1 46/1' } })
    .withMetadata({ orientation: 6 }).toBuffer();
  const dirty = Buffer.concat([
    afterSoi(base,
      seg(0xe1, Buffer.from('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>GPSLatitude Jo Example</x:xmpmeta>', 'latin1')),
      seg(0xed, Buffer.from('Photoshop 3.0\x008BIM private', 'latin1')),
      seg(0xfe, Buffer.from('a comment naming Jo Example', 'latin1')),
      seg(0xee, Buffer.from('Adobe\0\x64\0\0\0\0\x01', 'latin1'))),
    Buffer.from('SECRET after the end'),
  ]);
  const name = progressive ? 'progressive (SOF2)' : 'baseline (SOF0)';
  const r = await img.cleanImage(dirty);
  const out = r.ok ? Buffer.from(r.image.bytes) : Buffer.alloc(0);
  const leftovers = ['Exif', 'Jo Example', 'GPS', 'ns.adobe.com', 'Photoshop', '8BIM', 'comment', 'SECRET'].filter((s) => has(out, s));
  check(`i6 a ${name} JPEG loses EXIF with its location, XMP, Photoshop data, comments and bytes after the end`, r.ok && leftovers.length === 0, r.ok ? leftovers : r.reason);
  check(`i6b it starts with the fixed JFIF header, keeps the standard APP14, and ends at EOI`,
    r.ok && out.subarray(0, 2).equals(Buffer.from([0xff, 0xd8])) && out.subarray(2, 20).equals(JFIF) && markers(out)[1] === 'ee'
    && out.subarray(-2).equals(Buffer.from([0xff, 0xd9])));
  check(`i6c the orientation (6) is read before EXIF is dropped`, r.ok && r.image.orientation === 6 && r.image.kind === 'jpg' && r.image.width === W && r.image.height === H);
  check(`i6d the rebuilt ${name} JPEG shows the same pixels, and its sha256 is the bytes kept`, r.ok && (await raw(out)).equals(await raw(base)) && r.image.sha256 === sha(out));
}
{
  const base = await sharp(rgb, { raw: { width: W, height: H, channels: 3 } }).jpeg().toBuffer();
  const bigApp14 = afterSoi(base, seg(0xee, Buffer.from('Adobe\0\x64\0\0\0\0\x01extra', 'latin1')));
  const r = await img.cleanImage(bigApp14);
  check('i6e an APP14 not in its standard 12-byte form is dropped', r.ok && !has(r.image.bytes, 'Adobe'));
  // ICC in APP2, split over two segments.
  const listed = Buffer.from('a listed profile, long enough to be split into two APP2 segments');
  const app2 = (seq, count, part) => seg(0xe2, Buffer.concat([Buffer.from('ICC_PROFILE\0', 'latin1'), Buffer.from([seq, count]), part]));
  const two = afterSoi(base, app2(1, 2, listed.subarray(0, 20)), app2(2, 2, listed.subarray(20)));
  const custom = afterSoi(base, app2(1, 1, Buffer.from('desc: Studio display of Jo Example')));
  const allowed = new Set([sha(listed)]);
  const a = await img.cleanImage(two, allowed);
  const b = await img.cleanImage(custom, allowed);
  check('i6f a JPEG keeps a listed profile split over APP2 segments, and drops any other', a.ok && has(a.image.bytes, 'a listed profile') && has(a.image.bytes, 'two APP2')
    && b.ok && !has(b.image.bytes, 'ICC_PROFILE') && !has(b.image.bytes, 'Jo Example'));
}

// --- 7. A JPEG that does not parse cleanly is refused -----------------------
{
  const base = await sharp(rgb, { raw: { width: W, height: H, channels: 3 } }).jpeg().toBuffer();
  const at = (b, marker) => { let i = 2; while (i + 4 <= b.length) { if (b[i + 1] === marker) return i; i += 2 + b.readUInt16BE(i + 2); } return -1; };
  const sof = at(base, 0xc0);
  const withMarker = (m) => { const b = Buffer.from(base); b[sof + 1] = m; return b; };
  const sofSeg = base.subarray(sof, sof + 2 + base.readUInt16BE(sof + 2));
  const twoSof = Buffer.concat([base.subarray(0, sof), sofSeg, base.subarray(sof)]);
  const sos = at(base, 0xda);
  const sosFirst = Buffer.concat([base.subarray(0, sof), base.subarray(sos, sos + 2 + base.readUInt16BE(sos + 2)), Buffer.from([0xff, 0xd9])]);
  const dnl = Buffer.from(base); dnl.writeUInt16BE(0, sof + 5);
  const cases = {
    'lossless (SOF3)': withMarker(0xc3),
    'arithmetic (SOF9)': withMarker(0xc9),
    'two frame headers': twoSof,
    'a scan before its frame': sosFirst,
    'no EOI': base.subarray(0, base.length - 2),
    'a length past the end': Buffer.concat([base.subarray(0, 2), Buffer.from([0xff, 0xdb, 0xff, 0xf0, 1, 2, 3])]),
    'an unknown marker': afterSoi(base, seg(0xf0, Buffer.from('x'))),
    'a restart marker out of a scan': afterSoi(base, Buffer.from([0xff, 0xd0])),
  };
  const kept = [];
  for (const [k, b] of Object.entries(cases)) {
    const r = await img.cleanImage(b);
    if (r.ok || r.reason !== 'unreadable') kept.push(`${k}: ${r.ok ? 'kept' : r.reason}`);
  }
  check('i7 a JPEG that does not parse cleanly is refused (8 shapes)', kept.length === 0, kept);
  const r = await img.cleanImage(dnl);
  check('i7b a JPEG whose height comes later (0 in the frame header) is refused by its size', !r.ok && r.reason === 'bad_size');
}

// --- 8. The body, read as a stream with a cap -------------------------------
{
  const stream = (parts) => new ReadableStream({ start(c) { for (const p of parts) c.enqueue(p); c.close(); } });
  const five = 5 * 1024 * 1024;
  const ok = await img.readCapped(stream([new Uint8Array(five - 10), new Uint8Array(10)]), five);
  const over = await img.readCapped(stream([new Uint8Array(five), new Uint8Array(1)]), five);
  let pulled = 0;
  const endless = new ReadableStream({ pull(c) { pulled++; c.enqueue(new Uint8Array(1 << 20)); } });
  const cut = await img.readCapped(endless, five);
  check('i8 a body is counted as it streams: 5 MB is read, one byte more is refused without reading the rest',
    ok instanceof Uint8Array && ok.length === five && over === 'too_large' && cut === 'too_large' && pulled <= 8, { pulled });
}

// --- 9. Time -----------------------------------------------------------------
{
  const noise = Buffer.alloc(1400 * 1400 * 3); for (let i = 0; i < noise.length; i++) noise[i] = (i * 2654435761) >>> 24;
  const bigJpg = await sharp(noise, { raw: { width: 1400, height: 1400, channels: 3 } }).jpeg({ quality: 98 }).toBuffer();
  const bigPng = await sharp(noise.subarray(0, 1200 * 1200 * 3), { raw: { width: 1200, height: 1200, channels: 3 } }).png({ compressionLevel: 0 }).toBuffer();
  const t = performance.now();
  const a = await img.cleanImage(bigJpg);
  const b = await img.cleanImage(bigPng);
  const ms = performance.now() - t;
  check('i9 a JPEG and a PNG of several MB each are cleaned in under a second', a.ok && b.ok && ms < 1000, { ms: Math.round(ms), jpg: bigJpg.length, png: bigPng.length });
}

// --- 10. A file built to exhaust the cleaner (AUDIT inbox-3 r1 L2) ----------
{
  const t = performance.now();
  // A real small JPEG, with about 1.3 million empty DQT segments put in
  // after its start marker; it still ends with its frame, scan and EOI.
  const small = await sharp(rgb, { raw: { width: W, height: H, channels: 3 } }).jpeg().toBuffer();
  const emptyDqt = Buffer.from([0xff, 0xdb, 0x00, 0x02]);
  const room = Math.floor((5 * 1024 * 1024 - small.length) / 4);
  const many = Buffer.concat([small.subarray(0, 2), Buffer.alloc(room * 4).fill(emptyDqt), small.subarray(2)]);
  let r;
  let threw = null;
  try { r = await img.cleanImage(many); } catch (e) { threw = String(e).slice(0, 80); }
  const jpgMs = performance.now() - t;
  check('i10 a JPEG of over a million empty segments is refused as unreadable, quickly, without throwing', !threw && r && !r.ok && r.reason === 'unreadable' && jpgMs < 1500, { threw, ms: Math.round(jpgMs) });
  const tiny = chunk('tEXt', Buffer.from('a\0b', 'latin1'));
  const manyPng = Buffer.concat([SIG, ihdr(W, H), ...Array.from({ length: 30_000 }, () => tiny), chunk('IDAT', idat), chunk('IEND')]);
  let rp;
  let threwP = null;
  try { rp = await img.cleanImage(manyPng); } catch (e) { threwP = String(e).slice(0, 80); }
  check('i10b a PNG of 30,000 chunks is refused as unreadable without throwing', !threwP && rp && !rp.ok && rp.reason === 'unreadable', { threwP });
  const real = Buffer.concat([SIG, ihdr(W, H), ...Array.from({ length: 900 }, (_, k) => chunk('IDAT', idat.subarray(Math.floor((k * idat.length) / 900), Math.floor(((k + 1) * idat.length) / 900)))), chunk('IEND')]);
  const rr = await img.cleanImage(real);
  check('i10c a PNG whose picture is split over 900 IDAT chunks is still kept', rr.ok, rr.ok ? '' : rr.reason);
}

// --- 11. A listed profile keeps no name of its own (AUDIT inbox-3 r1 L4) -----
{
  const listed = Buffer.from('a stand-in profile on the list');
  const r = await img.cleanImage(png(iccp(listed, "Jo Example's studio display")), new Set([sha(listed)]));
  const out = r.ok ? Buffer.from(r.image.bytes) : Buffer.alloc(0);
  const at = out.indexOf(Buffer.from('iCCP'));
  const name = at > 0 ? out.subarray(at + 4, out.indexOf(0, at + 4)).toString('latin1') : null;
  check('i11 a kept iCCP chunk is written again under the fixed name "ICC Profile", with its profile and a correct checksum',
    r.ok && !has(out, 'Jo Example') && name === 'ICC Profile' && (await raw(out)).equals(await raw(png())), { name });
}

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
