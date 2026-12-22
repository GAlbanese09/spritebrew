// scripts/indexed-export-test.mjs
//
// The project palette, slice P2 (HQ 2026-12-21-009, -012, -074; DESIGN's spec
// specs/project-palette.md section 4, and DESIGN 2026-12-21-015 for half
// see-through pixels): src/lib/indexedPng.ts, the pure part of
// palette-ordered exports. PNG-8 with the project palette in its own order,
// index 0 see-through, unused colors kept, every sheet the same palette; the
// off-palette and half see-through counts and the export prompt's words;
// "Snap and export" (colors to the nearest palette color, alpha at 50%); the
// palette files (.hex, .gpl, a 1-pixel PNG strip). Each PNG is read back here
// with node's own zlib. Run from the repo root:
// `node scripts/indexed-export-test.mjs`. Every color here is made up.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.indexed-export-test');
const has = (rel) => fs.existsSync(path.join(ROOT, rel));
let failed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  ${JSON.stringify(detail).slice(0, 300)}`}`);
  if (!ok) failed++;
}
async function attempt(name, fn) {
  try {
    const r = await fn();
    if (r && typeof r === 'object' && 'ok' in r) check(name, r.ok, r.detail);
    else check(name, !!r);
  } catch (e) { check(name, false, { error: String(e && e.message ? e.message : e).slice(0, 200) }); }
}
const entries = {};
if (has('src/lib/indexedPng.ts')) entries.indexedPng = path.join(ROOT, 'src/lib/indexedPng.ts');
entries.asepriteWriter = path.join(ROOT, 'src/lib/asepriteWriter.ts');
entries.projectPalette = path.join(ROOT, 'src/lib/projectPalette.ts');
await build({ entryPoints: entries, bundle: true, platform: 'node', format: 'esm', outdir: OUT, logLevel: 'error', tsconfig: path.join(ROOT, 'tsconfig.json'), outExtension: { '.js': '.mjs' } });
const X = entries.indexedPng ? await import(pathToFileURL(path.join(OUT, 'indexedPng.mjs')).href) : {};
const key = (v) => JSON.stringify(v);
const rgba = (list) => new Uint8ClampedArray(list.flat());
const nodeZlib = async (raw) => new Uint8Array(zlib.deflateSync(raw));

/** Read a PNG: its chunks in order, IHDR, PLTE colors, tRNS, and each row's indices. */
function readPng(bytes) {
  const b = Buffer.from(bytes);
  const sig = b.subarray(0, 8).toString('hex');
  const chunks = [];
  let o = 8; const idat = [];
  while (o < b.length) {
    const len = b.readUInt32BE(o); const type = b.subarray(o + 4, o + 8).toString('latin1');
    const data = b.subarray(o + 8, o + 8 + len); const crc = b.readUInt32BE(o + 8 + len);
    const crcOk = (zlib.crc32 ? zlib.crc32(b.subarray(o + 4, o + 8 + len)) >>> 0 : crc) === crc;
    chunks.push({ type, len, crcOk, data });
    if (type === 'IDAT') idat.push(data);
    o += 12 + len;
  }
  const ihdr = chunks.find((c) => c.type === 'IHDR').data;
  const width = ihdr.readUInt32BE(0), height = ihdr.readUInt32BE(4);
  const plte = chunks.find((c) => c.type === 'PLTE');
  const colors = plte ? Array.from({ length: plte.len / 3 }, (_, i) => '#' + plte.data.subarray(i * 3, i * 3 + 3).toString('hex')) : null;
  const trns = chunks.find((c) => c.type === 'tRNS');
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const rows = [];
  for (let y = 0; y < height; y++) {
    const at = y * (width + 1);
    rows.push({ filter: raw[at], idx: Array.from(raw.subarray(at + 1, at + 1 + width)) });
  }
  return { sig, types: chunks.map((c) => c.type), crcOk: chunks.every((c) => c.crcOk), depth: ihdr[8], colorType: ihdr[9], width, height, colors, trns: trns ? Array.from(trns.data) : null, rows };
}

const PAL = ['#1a1c2c', '#5d275d', '#b13e53', '#ef7d57'];

// ---- Words (spec section 4; DESIGN 2026-12-21-015) ----
await attempt('w1 the options and buttons, word for word', () => ({
  ok: X.INDEXED_OPTION_LABEL === 'Indexed, project palette order (palette-swap safe)'
    && X.PALETTE_FILES_LABEL === 'Include the palette (.hex, .gpl, PNG strip)'
    && X.ASEPRITE_INDEXED_LABEL === 'Indexed (project palette)'
    && X.SNAP_AND_EXPORT === 'Snap and export' && X.EXPORT_FULL_COLOR === 'Export in full color'
    && X.INDEXED_TOO_MANY === 'Indexed export needs 255 colors or fewer.',
  detail: [X.INDEXED_OPTION_LABEL, X.PALETTE_FILES_LABEL, X.ASEPRITE_INDEXED_LABEL, X.SNAP_AND_EXPORT, X.EXPORT_FULL_COLOR, X.INDEXED_TOO_MANY],
}));
await attempt('w2 the prompt: off-palette only, half see-through only, or both, in DESIGN\'s words; one pixel singular; nothing to say for neither', () => {
  const a = X.exportPromptLine(12, 0), b = X.exportPromptLine(0, 30), c = X.exportPromptLine(12, 30), d = X.exportPromptLine(1, 1), e = X.exportPromptLine(0, 0);
  return {
    ok: a === '12 pixels are not in your project palette. Snap them, or export in full color.'
      && b === '30 pixels are half see-through. Indexed PNG needs every pixel fully solid or fully see-through.'
      && c === '12 pixels are not in your project palette, and 30 are half see-through. Indexed PNG needs every pixel fully solid or fully see-through.'
      && d === '1 pixel is not in your project palette, and 1 is half see-through. Indexed PNG needs every pixel fully solid or fully see-through.'
      && e === null,
    detail: [a, b, c, d, e],
  };
});

await attempt('w3 large counts read with a comma, as the app\'s other counts do (AUDIT P2 r1 L1)', () => {
  const a = X.exportPromptLine(17426, 0), b = X.exportPromptLine(17426, 1200), c = X.exportPromptLine(0, 1000000);
  return {
    ok: a === '17,426 pixels are not in your project palette. Snap them, or export in full color.'
      && b === '17,426 pixels are not in your project palette, and 1,200 are half see-through. Indexed PNG needs every pixel fully solid or fully see-through.'
      && c === '1,000,000 pixels are half see-through. Indexed PNG needs every pixel fully solid or fully see-through.',
    detail: [a, b, c],
  };
});

// ---- One press, its plan: nothing is snapped silently (AUDIT P2 r1 L2) ----
await attempt('m1 Download ("check") counts first and never snaps; "Snap and export" alone snaps; "Export in full color" is never indexed; the palette files go with any of them', () => {
  const P5 = { id: 'a', name: 'Made Up 4', colors: PAL, names: ['Night', '', 'Plum', 'Ember'] };
  const plan = (mode, project, indexed, files) => X.paletteExportPlan(mode, project, indexed, files);
  const check = plan('check', P5, true, false), snap = plan('snap', P5, true, true), full = plan('full', P5, true, true);
  const filesOnly = plan('check', P5, false, true), none = plan('check', P5, false, false), noProject = plan('snap', null, true, true);
  const snapNoIndexed = plan('snap', P5, false, true);
  return {
    ok: check.countFirst === true && check.palette.indexed === true && check.palette.snap === false && check.palette.files === false
      && key(check.palette.colors) === key(PAL) && check.palette.name === 'Made Up 4' && key(check.palette.names) === key(P5.names)
      && snap.countFirst === false && snap.palette.indexed === true && snap.palette.snap === true && snap.palette.files === true
      && full.countFirst === false && full.palette.indexed === false && full.palette.snap === false && full.palette.files === true
      && filesOnly.countFirst === false && filesOnly.palette.indexed === false && filesOnly.palette.snap === false
      && none.countFirst === false && none.palette === undefined && noProject.countFirst === false && noProject.palette === undefined
      && snapNoIndexed.palette.snap === false && snapNoIndexed.palette.indexed === false,
    detail: { check, snap, full, filesOnly, none, noProject, snapNoIndexed },
  };
});
await attempt('m2 the export page takes its plan from paletteExportPlan, and snaps nowhere else', () => {
  const cfg = fs.readFileSync(path.join(ROOT, 'src/components/sprites/ExportConfig.tsx'), 'utf8');
  return /paletteExportPlan\(mode, projectPalette, indexedChosen, filesChosen\)/.test(cfg) && !/snap: /.test(cfg) && !/snap:indexed/.test(cfg);
});

// ---- The palette order ----
await attempt('o1 index 0 is see-through; the palette follows in its own order; 255 colors at most', () => {
  const a = X.indexedOrder(PAL);
  const big = X.indexedOrder(Array.from({ length: 256 }, (_, i) => '#' + i.toString(16).padStart(6, '0')));
  const max = X.indexedOrder(Array.from({ length: 255 }, (_, i) => '#' + i.toString(16).padStart(6, '0')));
  return { ok: a && key(a.colors) === key(PAL) && a.size === 5 && big === null && max && max.size === 256, detail: { a, big, maxSize: max && max.size } };
});

// ---- The counts ----
await attempt('c1 off-palette pixels and half see-through pixels are counted apart; see-through pixels count as neither', () => {
  const px = rgba([[26, 28, 44, 255], [1, 2, 3, 255], [1, 2, 3, 255], [239, 125, 87, 128], [9, 9, 9, 0], [200, 0, 0, 40]]);
  const r = X.indexedScan(px, PAL);
  return { ok: r.offPalette === 3 && r.halfSeeThrough === 2, detail: r };
});

// ---- Snap and export ----
await attempt('s1 "Snap and export": colors to the nearest palette color, alpha below 50% see-through and 50% or more solid; the input unchanged', () => {
  const px = rgba([[30, 30, 50, 255], [240, 120, 90, 128], [240, 120, 90, 127], [5, 5, 5, 0]]);
  const copy = Array.from(px);
  const out = Array.from(X.snapForIndexed(px, PAL));
  return { ok: key(out) === key([26, 28, 44, 255, 239, 125, 87, 255, 0, 0, 0, 0, 0, 0, 0, 0]) && key(Array.from(px)) === key(copy) && X.indexedScan(new Uint8ClampedArray(out), PAL).offPalette === 0, detail: out };
});

// ---- The PNG ----
const SHEET_A = rgba([[26, 28, 44, 255], [0, 0, 0, 0], [93, 39, 93, 255], [26, 28, 44, 255]]);
const SHEET_B = rgba([[239, 125, 87, 255], [239, 125, 87, 255], [0, 0, 0, 0], [0, 0, 0, 0]]);
await attempt('p1 a 2x2 sheet: a valid PNG-8 (palette type), PLTE = see-through slot then the palette in order, tRNS makes index 0 alone see-through, the pixels as indexes', async () => {
  const bytes = await X.encodeIndexedPng(SHEET_A, 2, 2, PAL, nodeZlib);
  const r = readPng(bytes);
  return {
    ok: r.sig === '89504e470d0a1a0a' && r.crcOk && key(r.types) === key(['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND']) && r.depth === 8 && r.colorType === 3
      && key(r.colors) === key(['#000000', ...PAL]) && key(r.trns) === key([0])
      && key(r.rows.map((x) => x.idx)) === key([[1, 0], [2, 1]]) && r.rows.every((x) => x.filter === 0),
    detail: r,
  };
});
await attempt('p2 two sheets with different art share one palette in one order; unused colors are kept', async () => {
  const a = readPng(await X.encodeIndexedPng(SHEET_A, 2, 2, PAL, nodeZlib));
  const b = readPng(await X.encodeIndexedPng(SHEET_B, 2, 2, PAL, nodeZlib));
  return { ok: key(a.colors) === key(b.colors) && a.colors.length === PAL.length + 1 && key(b.rows.map((x) => x.idx)) === key([[4, 4], [0, 0]]), detail: { a: a.colors, b: b.colors } };
});
await attempt('p3 a pixel outside the palette, or half see-through, is refused (snap first); 256 colors are refused', async () => {
  let off = null, half = null, many = null;
  try { await X.encodeIndexedPng(rgba([[1, 2, 3, 255]]), 1, 1, PAL, nodeZlib); } catch (e) { off = String(e.message); }
  try { await X.encodeIndexedPng(rgba([[26, 28, 44, 128]]), 1, 1, PAL, nodeZlib); } catch (e) { half = String(e.message); }
  try { await X.encodeIndexedPng(rgba([[0, 0, 0, 255]]), 1, 1, Array.from({ length: 256 }, (_, i) => '#' + i.toString(16).padStart(6, '0')), nodeZlib); } catch (e) { many = String(e.message); }
  return { ok: !!off && !!half && many === X.INDEXED_TOO_MANY, detail: { off, half, many } };
});
await attempt('p4 a palette that holds black as a color still keeps index 0 for see-through alone', async () => {
  const pal = ['#000000', '#ffffff'];
  const r = readPng(await X.encodeIndexedPng(rgba([[0, 0, 0, 255], [0, 0, 0, 0]]), 2, 1, pal, nodeZlib));
  return { ok: key(r.colors) === key(['#000000', '#000000', '#ffffff']) && key(r.rows[0].idx) === key([1, 0]) && key(r.trns) === key([0]), detail: r };
});

// ---- The palette files ----
await attempt('f1 .hex: one color a line, lowercase, no "#", as Export HEX writes', () => ({ ok: X.paletteHexFile(PAL) === '1a1c2c\n5d275d\nb13e53\nef7d57\n', detail: X.paletteHexFile(PAL) }));
await attempt('f2 .gpl: the GIMP header, the palette\'s name, then "R G B" and each color\'s name (or "Untitled")', () => {
  const t = X.paletteGplFile('Made Up 4', PAL, ['Night', '', 'Plum', 'Ember']);
  return { ok: t === 'GIMP Palette\nName: Made Up 4\nColumns: 0\n#\n 26  28  44\tNight\n 93  39  93\tUntitled\n177  62  83\tPlum\n239 125  87\tEmber\n', detail: t };
});
await attempt('f3 the strip: a PNG 1 pixel high, one pixel a color in palette order; its own palette is exactly the colors (no see-through slot, no tRNS), so a 256-color palette fits', async () => {
  const r = readPng(await X.paletteStripPng(PAL, nodeZlib));
  const big = Array.from({ length: 256 }, (_, i) => '#' + (i * 65793).toString(16).padStart(6, '0'));
  const rb = readPng(await X.paletteStripPng(big, nodeZlib));
  return {
    ok: r.width === 4 && r.height === 1 && key(r.rows[0].idx) === key([0, 1, 2, 3]) && key(r.colors) === key(PAL) && r.trns === null && r.crcOk
      && rb.width === 256 && rb.colors.length === 256 && rb.rows[0].idx[255] === 255 && rb.colors[255] === big[255],
    detail: { r, rb: rb.colors.length },
  };
});

// ---- Aseprite, indexed (spec section 4: indexed color mode, the project palette in order) ----
const A = entries.asepriteWriter ? await import(pathToFileURL(path.join(OUT, 'asepriteWriter.mjs')).href) : {};
function readAse(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let o = 0;
  const u8 = () => dv.getUint8(o++);
  const u16 = () => { const v = dv.getUint16(o, true); o += 2; return v; };
  const i16 = () => { const v = dv.getInt16(o, true); o += 2; return v; };
  const u32 = () => { const v = dv.getUint32(o, true); o += 4; return v; };
  const h = { fileSize: u32(), magic: u16(), frames: u16(), width: u16(), height: u16(), depth: u16(), flags: u32(), speed: u16() };
  o += 8; h.transparent = u8(); o += 3; h.colors = u16(); o = 128;
  const frames = [];
  for (let f = 0; f < h.frames; f++) {
    const start = o; const bytesN = u32(); u16(); const old = u16(); u16(); o += 2; const n = u32() || old;
    const chunks = [];
    for (let c = 0; c < n; c++) {
      const cs = o; const size = u32(); const type = u16(); const ch = { type };
      if (type === 0x2019) { ch.size = u32(); ch.first = u32(); ch.last = u32(); o += 8; ch.entries = []; for (let k = ch.first; k <= ch.last; k++) { u16(); ch.entries.push([u8(), u8(), u8(), u8()]); } }
      else if (type === 0x2005) { u16(); ch.x = i16(); ch.y = i16(); u8(); ch.ctype = u16(); i16(); o += 5; if (ch.ctype === 2) { ch.w = u16(); ch.h = u16(); ch.raw = Array.from(zlib.inflateSync(Buffer.from(bytes.subarray(o, cs + size)))); } else if (ch.ctype === 1) ch.link = u16(); }
      o = cs + size; chunks.push(ch);
    }
    o = start + bytesN; frames.push(chunks);
  }
  return { h, frames, end: o, total: bytes.length };
}
const F0 = rgba([[26, 28, 44, 255], [0, 0, 0, 0], [0, 0, 0, 0], [239, 125, 87, 255]]);
const F1 = rgba([[0, 0, 0, 0], [93, 39, 93, 255], [0, 0, 0, 0], [0, 0, 0, 0]]);
const aseDoc = (frames, extra = {}) => ({ width: 2, height: 2, frames: frames.map((pixels) => ({ pixels, durationMs: 100 })), tags: [], ...extra });
await attempt('a1 an indexed .aseprite: 8 bits a pixel, transparent index 0, and its palette is the see-through slot then the project palette in order, unused colors kept', async () => {
  const r = readAse(await A.encodeAseprite(aseDoc([F0, F1], { indexed: PAL }), nodeZlib));
  const pal = r.frames[0].find((c) => c.type === 0x2019);
  return {
    ok: r.h.depth === 8 && r.h.transparent === 0 && r.h.colors === 5 && r.end === r.total && r.h.fileSize === r.total
      && key(pal.entries) === key([[0, 0, 0, 0], [26, 28, 44, 255], [93, 39, 93, 255], [177, 62, 83, 255], [239, 125, 87, 255]]),
    detail: { h: r.h, pal },
  };
});
await attempt('a2 its cels hold palette indexes, one byte a pixel, trimmed to the art; a repeated frame is still a link; an empty frame has no cel', async () => {
  const r = readAse(await A.encodeAseprite(aseDoc([F0, F1, new Uint8ClampedArray(F0), new Uint8ClampedArray(16)], { indexed: PAL }), nodeZlib));
  const cels = r.frames.map((f) => f.find((c) => c.type === 0x2005) ?? null);
  return {
    ok: cels[0].ctype === 2 && cels[0].w === 2 && cels[0].h === 2 && key(cels[0].raw) === key([1, 0, 0, 4])
      && cels[1].ctype === 2 && cels[1].x === 1 && cels[1].y === 0 && key(cels[1].raw) === key([2])
      && cels[2].ctype === 1 && cels[2].link === 0 && cels[3] === null,
    detail: cels,
  };
});
await attempt('a3 an indexed .aseprite refuses a pixel outside the palette or half see-through, so none is written silently; without indexed it stays RGBA', async () => {
  let off = null, half = null;
  try { await A.encodeAseprite(aseDoc([rgba([[1, 2, 3, 255], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]])], { indexed: PAL }), nodeZlib); } catch (e) { off = String(e.message); }
  try { await A.encodeAseprite(aseDoc([rgba([[26, 28, 44, 200], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]])], { indexed: PAL }), nodeZlib); } catch (e) { half = String(e.message); }
  const plain = readAse(await A.encodeAseprite(aseDoc([F0]), nodeZlib));
  return { ok: !!off && !!half && plain.h.depth === 32, detail: { off, half, depth: plain.h.depth } };
});

// ---- The project palette, as the export page reads it ----
const P = entries.projectPalette ? await import(pathToFileURL(path.join(OUT, 'projectPalette.mjs')).href) : {};
await attempt('pp1 the export page finds the project palette in this browser, or none', () => {
  const store = (o) => ({ getItem: (k) => (k in o ? o[k] : null), setItem() {}, removeItem() {} });
  const palettes = JSON.stringify({ v: 1, palettes: [{ id: 'a', name: 'Made Up 4', colors: PAL, names: ['Night', '', 'Plum', 'Ember'] }] });
  const set = store({ spritebrew_palettes: palettes, spritebrew_project_palette: JSON.stringify({ v: 1, id: 'a', snapNew: true }) });
  const unset = store({ spritebrew_palettes: palettes });
  const gone = store({ spritebrew_palettes: palettes, spritebrew_project_palette: JSON.stringify({ v: 1, id: 'zz', snapNew: true }) });
  const blocked = { getItem() { throw new Error('blocked'); } };
  const p = P.projectPaletteIn(set);
  return { ok: p && p.name === 'Made Up 4' && key(p.colors) === key(PAL) && key(p.names) === key(['Night', '', 'Plum', 'Ember']) && P.projectPaletteIn(unset) === null && P.projectPaletteIn(gone) === null && P.projectPaletteIn(blocked) === null && P.projectPaletteIn(null) === null, detail: p };
});

// ---- The exporters, on the real exportEngine under a stand-in DOM ----
// A canvas here holds real pixels: drawImage copies them (nearest neighbor
// when it scales), getImageData and putImageData read and write them. A
// frame's data URL is "px:<w>x<h>:<rrggbbaa,...>". canvasToBlob (full color)
// is captured as such; downloads and zips are captured instead of saved.
const EDIR = path.join(ROOT, 'local', '.indexed-export-test-engine');
fs.mkdirSync(EDIR, { recursive: true });
fs.writeFileSync(path.join(EDIR, 'downloadUtils.stub.mjs'), `
export { assembleGridSheet, assembleStripSheet, resizeFrame, sanitizeFilename } from ${JSON.stringify(path.join(ROOT, 'src/lib/downloadUtils.ts'))};
const captured = (globalThis.__ixCaptured ??= []);
export async function canvasToBlob(c) { return { fullColor: true, w: c.width, h: c.height }; }
export function downloadFile(data, name) { captured.push({ name, data }); }
export async function downloadAsZip(files, name) { captured.push({ zip: name, files }); }
`);
fs.writeFileSync(path.join(EDIR, 'spriteUtils.stub.mjs'), `
export async function loadImage(url) {
  const m = /^px:(\\d+)x(\\d+):(.*)$/.exec(url);
  if (!m) throw new Error('bad url ' + url);
  const w = Number(m[1]), h = Number(m[2]);
  const px = new Uint8ClampedArray(w * h * 4);
  m[3].split(',').forEach((c, i) => { for (let k = 0; k < 4; k++) px[i * 4 + k] = parseInt(c.slice(k * 2, k * 2 + 2), 16); });
  return { naturalWidth: w, naturalHeight: h, width: w, height: h, __px: px };
}
`);
class PxCanvas {
  constructor() { this._w = 300; this._h = 150; this.__px = new Uint8ClampedArray(300 * 150 * 4); }
  get width() { return this._w; }
  set width(v) { this._w = Math.max(0, Math.trunc(Number(v)) || 0); this.__px = new Uint8ClampedArray(this._w * this._h * 4); }
  get height() { return this._h; }
  set height(v) { this._h = Math.max(0, Math.trunc(Number(v)) || 0); this.__px = new Uint8ClampedArray(this._w * this._h * 4); }
  getContext() {
    return new PxContext(this);
  }
}
class PxContext {
  constructor(canvas) { this.c = canvas; this.imageSmoothingEnabled = true; }
  drawImage(src, dx = 0, dy = 0, dw, dh) {
    const c = this.c, sw = src.width, sh = src.height;
    dw ??= sw; dh ??= sh;
    for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) {
      const tx = dx + x, ty = dy + y;
      if (tx < 0 || ty < 0 || tx >= c._w || ty >= c._h) continue;
      const sx = Math.floor((x * sw) / dw), sy = Math.floor((y * sh) / dh);
      const si = (sy * sw + sx) * 4, di = (ty * c._w + tx) * 4;
      if (src.__px[si + 3] === 0) continue; // source-over of a fully see-through pixel
      for (let k = 0; k < 4; k++) c.__px[di + k] = src.__px[si + k];
    }
  }
  getImageData(x, y, w, h) {
    const c = this.c, data = new Uint8ClampedArray(w * h * 4);
    for (let r = 0; r < h; r++) data.set(c.__px.subarray(((y + r) * c._w + x) * 4, ((y + r) * c._w + x + w) * 4), r * w * 4);
    return { width: w, height: h, data };
  }
  putImageData(img, x, y) {
    const c = this.c;
    for (let r = 0; r < img.height; r++) c.__px.set(img.data.subarray(r * img.width * 4, (r + 1) * img.width * 4), ((y + r) * c._w + x) * 4);
  }
  fillRect() {}
  clearRect() {}
}
globalThis.document = { createElement: (tag) => { if (tag !== 'canvas') throw new Error(tag); return new PxCanvas(); } };
await build({
  entryPoints: [path.join(ROOT, 'src/lib/exportEngine.ts')],
  bundle: true, format: 'esm', platform: 'node', outfile: path.join(EDIR, 'exportEngine.mjs'), logLevel: 'silent',
  alias: { '@': path.join(ROOT, 'src') },
  plugins: [{ name: 'stubs', setup(b) {
    b.onResolve({ filter: /^@\/lib\/downloadUtils$/ }, () => ({ path: path.join(EDIR, 'downloadUtils.stub.mjs') }));
    b.onResolve({ filter: /^@\/lib\/spriteUtils$/ }, () => ({ path: path.join(EDIR, 'spriteUtils.stub.mjs') }));
  } }],
});
const E = await import(pathToFileURL(path.join(EDIR, 'exportEngine.mjs')).href);
const cap = (globalThis.__ixCaptured ??= []);
const hex8 = (list) => list.map((c) => c.map((v) => v.toString(16).padStart(2, '0')).join('')).join(',');
const NIGHT = [26, 28, 44, 255], PLUM = [93, 39, 93, 255], EMBER = [239, 125, 87, 255], CLEAR = [0, 0, 0, 0];
const frameUrl = (cells) => `px:2x1:${hex8(cells)}`;
function mkAnim(id, name, cellsList) {
  return { id, name, type: 'walk', fps: 8, loop: true, frames: cellsList.map((_, i) => ({ id: `${id}-${i}` })) };
}
function mkOpts(anims, cellsById, extra = {}) {
  const m = new Map();
  for (const a of anims) a.frames.forEach((f, i) => { if (cellsById[a.id][i]) m.set(f.id, frameUrl(cellsById[a.id][i])); });
  return { animations: anims, frameDataUrls: m, frameWidth: 2, frameHeight: 1, padding: 0, powerOfTwo: false, includeMetadata: true, sheetName: 'Hero Sheet', ...extra };
}
const PALOPT = (o = {}) => ({ name: 'Made Up 4', colors: PAL, names: ['Night', '', 'Plum', 'Ember'], indexed: true, snap: false, files: false, ...o });
const last = () => cap[cap.length - 1];
const fileIn = (z, suffix) => (z.files ?? []).find((f) => f.name.endsWith(suffix));
const bytesOf = async (blob) => new Uint8Array(await blob.arrayBuffer());
const WALK = mkAnim('w', 'Walk', [0, 1]);
const WALK_CELLS = { w: [[NIGHT, CLEAR], [PLUM, EMBER]] };

await attempt('e1 TexturePacker, indexed: the sheet is an indexed PNG in palette order (index 0 see-through), the JSON as before, no palette files unless asked', async () => {
  cap.length = 0;
  await E.exportTexturePacker(mkOpts([WALK], WALK_CELLS, { palette: PALOPT() }));
  const z = last();
  const png = readPng(await bytesOf(fileIn(z, '.png').data));
  return {
    ok: z.zip && z.files.length === 2 && png.colorType === 3 && key(png.colors) === key(['#000000', ...PAL]) && key(png.trns) === key([0])
      && png.width === 4 && key(png.rows[0].idx) === key([1, 0, 2, 4]) && !!fileIn(z, '.json'),
    detail: { names: z.files?.map((f) => f.name), png },
  };
});
await attempt('e2 "Include the palette": the zip gains <palette>_palette.hex, .gpl and .png (the strip); with metadata off, the PNG and the palette files still come as one zip', async () => {
  cap.length = 0;
  await E.exportTexturePacker(mkOpts([WALK], WALK_CELLS, { includeMetadata: false, palette: PALOPT({ files: true }) }));
  const z = last();
  const names = z.files?.map((f) => f.name) ?? [];
  const hex = fileIn(z, '_palette.hex'), gpl = fileIn(z, '_palette.gpl'), strip = fileIn(z, '_palette.png');
  const sp = strip ? readPng(await bytesOf(strip.data)) : null;
  return {
    ok: z.zip === 'spritebrew_export_texturepacker.zip' && key(names) === key(['hero_sheet.png', 'made_up_4_palette.hex', 'made_up_4_palette.gpl', 'made_up_4_palette.png'])
      && hex.data === '1a1c2c\n5d275d\nb13e53\nef7d57\n' && gpl.data.startsWith('GIMP Palette\nName: Made Up 4\n') && gpl.data.includes(' 93  39  93\tUntitled\n')
      && sp && key(sp.colors) === key(PAL) && sp.width === 4,
    detail: { z: z.zip ?? z.name, names },
  };
});
await attempt('e3 palette files alone, full color: the sheet goes through the full-color path and the palette files are added', async () => {
  cap.length = 0;
  await E.exportTexturePacker(mkOpts([WALK], WALK_CELLS, { palette: PALOPT({ indexed: false, files: true }) }));
  const z = last();
  return { ok: z.zip && fileIn(z, 'hero_sheet.png').data.fullColor === true && !!fileIn(z, '_palette.gpl') && z.files.length === 5, detail: z.files?.map((f) => f.name) };
});
await attempt('e4 nothing asked: every exporter downloads exactly as before (full color, the same files; raw frames a zip even for one frame)', async () => {
  cap.length = 0;
  await E.exportTexturePacker(mkOpts([WALK], WALK_CELLS, { includeMetadata: false }));
  const a = last();
  await E.exportGameMaker(mkOpts([WALK], WALK_CELLS));
  const b = last();
  await E.exportRawFrames({ ...mkOpts([WALK], WALK_CELLS), includeManifest: false });
  const c = last();
  const ONE = mkAnim('o', 'One', [0]);
  await E.exportRawFrames({ ...mkOpts([ONE], { o: [[NIGHT, PLUM]] }), includeManifest: false });
  const d = last();
  return { ok: a.name === 'hero_sheet.png' && a.data.fullColor && b.name === 'walk_strip2.png' && b.data.fullColor && c.zip === 'spritebrew_export_raw_frames.zip' && c.files.length === 2 && c.files.every((f) => f.data.fullColor) && d.zip === 'spritebrew_export_raw_frames.zip' && d.files.length === 1, detail: [a, b, c, d] };
});
await attempt('e5 "Snap and export": each frame is snapped before it is written (colors to the palette, alpha at 50%); the frames themselves are left alone', async () => {
  cap.length = 0;
  const cells = { w: [[[30, 30, 50, 255], [240, 120, 90, 127]], [[240, 120, 90, 128], [5, 5, 5, 0]]] };
  const o = mkOpts([WALK], cells, { includeMetadata: false, palette: PALOPT({ snap: true }) });
  const before = [...o.frameDataUrls.values()].join('|');
  await E.exportTexturePacker(o);
  const png = readPng(await bytesOf(last().data));
  return { ok: last().name === 'hero_sheet.png' && key(png.rows[0].idx) === key([1, 0, 4, 0]) && [...o.frameDataUrls.values()].join('|') === before, detail: png.rows };
});
await attempt('e6 indexed without "Snap and export", a pixel the PNG cannot hold stops the export with nothing downloaded', async () => {
  cap.length = 0;
  let err = null;
  try { await E.exportTexturePacker(mkOpts([WALK], { w: [[[1, 2, 3, 255], CLEAR], [PLUM, EMBER]] }, { palette: PALOPT() })); } catch (e) { err = String(e.message); }
  return { ok: !!err && cap.length === 0, detail: { err, cap: cap.length } };
});
await attempt('e7 Aseprite, indexed: the sheet PNG and the .aseprite share the palette and its order; the .aseprite is 8 bits a pixel', async () => {
  cap.length = 0;
  await E.exportAseprite(mkOpts([WALK], WALK_CELLS, { palette: PALOPT() }));
  const z = last();
  const png = readPng(await bytesOf(fileIn(z, '.png').data));
  const ase = readAse(await bytesOf(fileIn(z, '.aseprite').data));
  const pal = ase.frames[0].find((c) => c.type === 0x2019);
  return { ok: key(png.colors) === key(['#000000', ...PAL]) && ase.h.depth === 8 && key(pal.entries.slice(1).map((e) => '#' + e.slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join(''))) === key(PAL), detail: { names: z.files.map((f) => f.name), depth: ase.h.depth } };
});
await attempt('e8 GameMaker, Godot, RPG Maker and raw frames, indexed: every PNG they write is indexed with the same palette in the same order', async () => {
  cap.length = 0;
  const IDLE = mkAnim('i', 'Idle', [0]);
  const cells = { w: WALK_CELLS.w, i: [[EMBER, NIGHT]] };
  await E.exportGameMaker(mkOpts([WALK, IDLE], cells, { palette: PALOPT() }));
  const gm = last().files;
  await E.exportGodot(mkOpts([WALK, IDLE], cells, { palette: PALOPT() }));
  const gd = fileIn(last(), '.png');
  await E.exportRPGMaker({ ...mkOpts([WALK, IDLE], cells, { palette: PALOPT() }), rpgFrameWidth: 2, rpgFrameHeight: 1, directionMap: ['w', 'i', null, null] });
  const rp = last();
  await E.exportRawFrames({ ...mkOpts([WALK, IDLE], cells, { palette: PALOPT() }), includeManifest: true });
  const raw = last().files.filter((f) => f.name.endsWith('.png'));
  const all = [...gm, gd, rp, ...raw];
  const pngs = await Promise.all(all.map(async (f) => readPng(await bytesOf(f.data))));
  return { ok: all.length === 7 && pngs.every((p) => p.colorType === 3 && key(p.colors) === key(['#000000', ...PAL])) && rp.name === '$hero_sheet.png', detail: all.map((f) => f.name) };
});
await attempt('e9 RPG Maker and GameMaker with one file, raw frames: palette files make them a zip with the palette beside the art', async () => {
  cap.length = 0;
  await E.exportRPGMaker({ ...mkOpts([WALK], WALK_CELLS, { palette: PALOPT({ files: true }) }), rpgFrameWidth: 2, rpgFrameHeight: 1, directionMap: ['w', null, null, null] });
  const rp = last();
  await E.exportGameMaker(mkOpts([WALK], WALK_CELLS, { palette: PALOPT({ files: true }) }));
  const gm = last();
  await E.exportRawFrames({ ...mkOpts([WALK], WALK_CELLS, { palette: PALOPT({ files: true }) }), includeManifest: false });
  const raw = last();
  return {
    ok: rp.zip === 'spritebrew_export_rpgmaker.zip' && rp.files[0].name === '$hero_sheet.png' && rp.files.length === 4
      && gm.zip === 'spritebrew_export_gamemaker.zip' && gm.files.length === 4 && raw.files.length === 5 && !!fileIn(raw, '_palette.hex'),
    detail: [rp.zip, rp.files?.map((f) => f.name), gm.zip, raw.files?.map((f) => f.name)],
  };
});
await attempt('e10 the scan counts the pixels the export would write: each frame as often as it is drawn, at the export size; RPG Maker its mapped cells at its own frame size; a frame with no image none', async () => {
  const loop = { id: 'l', name: 'Loop', type: 'walk', fps: 8, loop: true, frames: [{ id: 'l-0' }, { id: 'l-1' }, { id: 'l-0' }, { id: 'l-x' }] };
  const o = mkOpts([loop], { l: [[[1, 2, 3, 255], [26, 28, 44, 128]], [PLUM, [9, 9, 9, 255]]] });
  const t = E.indexedScanTargets(o);
  const s = await E.scanForIndexed(t, o.frameDataUrls, PAL);
  const big = await E.scanForIndexed(E.indexedScanTargets({ ...o, resizeWidth: 4, resizeHeight: 2 }), o.frameDataUrls, PAL);
  const rpgT = E.indexedScanTargets(o, { rpgFrameWidth: 4, rpgFrameHeight: 2, directionMap: ['l', null, null, null] });
  const rpg = await E.scanForIndexed(rpgT, o.frameDataUrls, PAL);
  return {
    ok: s.offPalette === 3 && s.halfSeeThrough === 2 && big.offPalette === 12 && big.halfSeeThrough === 8 && rpg.offPalette === 12 && rpg.halfSeeThrough === 8,
    detail: { t, s, big, rpgT, rpg },
  };
});

await attempt('e11 RPG Maker, "Snap and export": its frames are snapped too, so the indexed sheet writes (REV P2 L2)', async () => {
  cap.length = 0;
  const cells = { w: [[[30, 30, 50, 255], [240, 120, 90, 127]], [[240, 120, 90, 128], [5, 5, 5, 0]], [[30, 30, 50, 255], CLEAR]] };
  const walk3 = mkAnim('w', 'Walk', [0, 1, 2]);
  await E.exportRPGMaker({ ...mkOpts([walk3], cells, { palette: PALOPT({ snap: true }) }), rpgFrameWidth: 2, rpgFrameHeight: 1, directionMap: ['w', null, null, null] });
  const png = readPng(await bytesOf(last().data));
  return { ok: last().name === '$hero_sheet.png' && png.colorType === 3 && key(png.rows[0].idx) === key([1, 0, 4, 0, 1, 0]), detail: png.rows[0] };
});
await attempt('e12 the palette files never take a name already in the download: a sheet named like them keeps its own, the strip becomes _2 (REV P2 L2)', async () => {
  cap.length = 0;
  await E.exportTexturePacker(mkOpts([WALK], WALK_CELLS, { sheetName: 'Made Up 4 palette', palette: PALOPT({ indexed: false, files: true }) }));
  const names = last().files.map((f) => f.name);
  return { ok: key(names) === key(['made_up_4_palette.png', 'made_up_4_palette.json', 'made_up_4_palette.hex', 'made_up_4_palette.gpl', 'made_up_4_palette_2.png']), detail: names };
});
await attempt('u1 the export page takes the prompt away when anything it counted changes (REV P2 L2): the clearing effect and its list', () => {
  const cfg = fs.readFileSync(path.join(ROOT, 'src/components/sprites/ExportConfig.tsx'), 'utf8');
  const m = /useEffect\(\(\) => \{\s*setIndexedPrompt\(null\);\s*setIndexedError\(null\);\s*\}, \[([^\]]*)\]\);/.exec(cfg);
  const deps = m ? m[1].split(',').map((x) => x.trim()) : [];
  const need = ['selectedEngine', 'activeAnimations', 'frameDataUrls', 'resizeEnabled', 'resizeW', 'resizeH', 'rpgMap', 'rpgFrameW', 'rpgFrameH', 'indexedChosen', 'projectPalette'];
  return { ok: !!m && need.every((d) => deps.includes(d)), detail: deps };
});

await attempt('d1 no em dash in the files P2 changes', () => ['src/lib/indexedPng.ts', 'src/lib/exportEngine.ts', 'src/lib/asepriteWriter.ts', 'src/components/sprites/ExportConfig.tsx', 'src/lib/projectPalette.ts'].every((f) => has(f) && !fs.readFileSync(path.join(ROOT, f), 'utf8').includes('\u2014')));

console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
