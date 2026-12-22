// scripts/aseprite-palette-test.mjs
//
// The project palette, slice P3: "Use this file's palette as the project
// palette" after an .aseprite import (DESIGN's spec specs/project-palette.md
// section 1). The reader hands out the file's own palette as one added,
// optional field, `palette` (BUILD-2 2026-12-22-208: additive only, nothing
// else in what it returns changes). Run from the repo root:
// `node scripts/aseprite-palette-test.mjs`. The encoder below is a copy of
// the one in scripts/aseprite-reader-test.mjs, so that file stays BUILD-2's.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { deflateSync } from 'node:zlib';

const ROOT = process.cwd();
const DIR = path.join(ROOT, 'local', '.aseprite-palette-test');
let failed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  ${JSON.stringify(detail).slice(0, 400)}`}`);
  if (!ok) failed++;
}
async function attempt(name, fn) {
  try {
    const r = await fn();
    if (r && typeof r === 'object' && 'ok' in r) check(name, r.ok, r.detail);
    else check(name, !!r);
  } catch (e) { check(name, false, { threw: String(e && e.message ? e.message : e).slice(0, 200) }); }
}
await build({ entryPoints: [path.join(ROOT, 'src/lib/asepriteReader.ts')], bundle: true, format: 'esm', platform: 'node', outfile: path.join(DIR, 'reader.mjs'), logLevel: 'silent' });
const R = await import(pathToFileURL(path.join(DIR, 'reader.mjs')).href);
await build({ entryPoints: [path.join(ROOT, 'src/lib/asepriteImportClient.ts')], bundle: true, format: 'esm', platform: 'node', outfile: path.join(DIR, 'client.mjs'), logLevel: 'silent' });
const CL = await import(pathToFileURL(path.join(DIR, 'client.mjs')).href);
const read = (bytes) => R.readAseprite(bytes, { inflate: async (d, n) => { const { inflateSync } = await import('node:zlib'); const o = inflateSync(Buffer.from(d)); return o.length === n ? new Uint8Array(o) : null; } });

class Out {
  constructor() { this.b = []; }
  u8(v) { this.b.push(v & 255); return this; }
  u16(v) { this.u8(v); this.u8(v >> 8); return this; }
  i16(v) { return this.u16(v & 0xffff); }
  u32(v) { this.u16(v & 0xffff); this.u16((v >>> 16) & 0xffff); return this; }
  zeros(n) { for (let i = 0; i < n; i++) this.u8(0); return this; }
  str(s) { const e = new TextEncoder().encode(s); this.u16(e.length); for (const x of e) this.u8(x); return this; }
  bytes(a) { for (const x of a) this.u8(x); return this; }
  get length() { return this.b.length; }
  done() { return Uint8Array.from(this.b); }
}
function chunk(type, body) {
  const o = new Out().u32(6 + body.length).u16(type).bytes(body);
  return o.done();
}
function layerChunk({ name = 'Layer', flags = 1, type = 0, level = 0, blend = 0, opacity = 255, tileset = null, uuid = null } = {}) {
  const o = new Out().u16(flags).u16(type).u16(level).u16(0).u16(0).u16(blend).u8(opacity).zeros(3).str(name);
  if (type === 2) o.u32(tileset ?? 0);
  if (uuid) o.bytes(uuid);
  return chunk(0x2004, o.done());
}
// kind: 0 raw, 1 linked, 2 compressed, 3 tilemap
function celChunk({ layer = 0, x = 0, y = 0, opacity = 255, kind = 2, z = 0, w = 1, h = 1, px = null, link = 0, zlib = null } = {}) {
  const o = new Out().u16(layer).i16(x).i16(y).u8(opacity).u16(kind).i16(z).zeros(5);
  if (kind === 0) o.u16(w).u16(h).bytes(px);
  else if (kind === 1) o.u16(link);
  else if (kind === 2) o.u16(w).u16(h).bytes(zlib ?? deflateSync(Buffer.from(px)));
  else if (kind === 3) o.u16(w).u16(h).u16(32).u32(0x1fffffff).u32(0x20000000).u32(0x40000000).u32(0x80000000).zeros(10).bytes(deflateSync(Buffer.from(px ?? new Uint8Array(w * h * 4))));
  return chunk(0x2005, o.done());
}
function paletteChunk(colors, first = 0) {
  const o = new Out().u32(Math.max(first + colors.length, colors.length)).u32(first).u32(first + colors.length - 1).zeros(8);
  for (const [r, g, b, a = 255, name] of colors) { o.u16(name ? 1 : 0).u8(r).u8(g).u8(b).u8(a); if (name) o.str(name); }
  return chunk(0x2019, o.done());
}
function oldPaletteChunk(type, packets) {
  const o = new Out().u16(packets.length);
  for (const { skip, colors } of packets) { o.u8(skip).u8(colors.length === 256 ? 0 : colors.length); for (const [r, g, b] of colors) o.u8(r).u8(g).u8(b); }
  return chunk(type, o.done());
}
function frameBytes(chunks, duration = 100, { oldCount = null, newCount = null } = {}) {
  const body = chunks.reduce((n, c) => n + c.length, 0);
  const o = new Out().u32(16 + body).u16(0xf1fa).u16(oldCount ?? Math.min(chunks.length, 0xffff)).u16(duration).zeros(2).u32(newCount ?? chunks.length);
  for (const c of chunks) o.bytes(c);
  return o.done();
}
function aseFile({ w = 4, h = 4, depth = 32, flags = 1, speed = 100, transparent = 0, ncolors = 0, frames = [], frameCount = null, magic = 0xa5e0 }) {
  const body = frames.reduce((n, f) => n + f.length, 0);
  const o = new Out().u32(128 + body).u16(magic).u16(frameCount ?? frames.length).u16(w).u16(h).u16(depth).u32(flags).u16(speed).u32(0).u32(0)
    .u8(transparent).zeros(3).u16(ncolors).u8(1).u8(1).i16(0).i16(0).u16(16).u16(16).zeros(84);
  if (o.length !== 128) throw new Error(`header is ${o.length}`);
  for (const f of frames) o.bytes(f);
  return o.done();
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const one = (depth, palChunks, extra = []) => {
  const px = depth === 8 ? [1] : [255, 0, 0, 255];
  return aseFile({ w: 1, h: 1, depth, frames: [frameBytes([layerChunk(), ...palChunks, celChunk({ kind: 0, w: 1, h: 1, px }), ...extra])] });
};
const PAL4 = [[0x1a, 0x1c, 0x2c], [0x5d, 0x27, 0x5d], [0xb1, 0x3e, 0x53], [0xef, 0x7d, 0x57]];
const HEX4 = ['#1a1c2c', '#5d275d', '#b13e53', '#ef7d57'];

await attempt('a1 an RGBA file hands out its palette, in its order, as #rrggbb', async () => {
  const r = await read(one(32, [paletteChunk(PAL4)]));
  return { ok: r.ok && same(r.sprite.palette, HEX4), detail: r.ok ? r.sprite.palette : r };
});
await attempt('a2 an indexed file leaves out its transparent index', async () => {
  const r = await read(one(8, [paletteChunk([[0, 0, 0, 0], ...PAL4])]));
  return { ok: r.ok && same(r.sprite.palette, HEX4), detail: r.ok ? r.sprite.palette : r };
});
await attempt('a3 an indexed file whose transparent index is not 0, and whose index 0 is a solid color, keeps index 0', async () => {
  const f = aseFile({ w: 1, h: 1, depth: 8, transparent: 2, frames: [frameBytes([layerChunk(), paletteChunk([PAL4[0], PAL4[1], [9, 9, 9, 255], PAL4[2]]), celChunk({ kind: 0, w: 1, h: 1, px: [1] })])] });
  const r = await read(f);
  return { ok: r.ok && same(r.sprite.palette, ['#1a1c2c', '#5d275d', '#b13e53']), detail: r.ok ? r.sprite.palette : r };
});
await attempt('a4 see-through entries are left out, and a color twice is given once, where it first comes', async () => {
  const r = await read(one(32, [paletteChunk([PAL4[0], [1, 2, 3, 0], PAL4[1], PAL4[0], PAL4[2]])]));
  return { ok: r.ok && same(r.sprite.palette, ['#1a1c2c', '#5d275d', '#b13e53']), detail: r.ok ? r.sprite.palette : r };
});
await attempt('a5 the old palette chunk (0x0004) gives its colors too', async () => {
  const r = await read(one(32, [oldPaletteChunk(0x0004, [{ skip: 0, colors: PAL4.slice(0, 2) }])]));
  return { ok: r.ok && same(r.sprite.palette, HEX4.slice(0, 2)), detail: r.ok ? r.sprite.palette : r };
});
await attempt('a6 a file with no palette has no palette field', async () => {
  const r = await read(one(32, []));
  return { ok: r.ok && !('palette' in r.sprite), detail: r.ok ? Object.keys(r.sprite) : r };
});
await attempt('a7 the palette is the first frame\'s, when a later frame changes it', async () => {
  const f = aseFile({ w: 1, h: 1, depth: 32, frames: [
    frameBytes([layerChunk(), paletteChunk(PAL4.slice(0, 2)), celChunk({ kind: 0, w: 1, h: 1, px: [255, 0, 0, 255] })]),
    frameBytes([paletteChunk(PAL4.slice(2)), celChunk({ kind: 0, w: 1, h: 1, px: [0, 0, 255, 255] })]),
  ] });
  const r = await read(f);
  return { ok: r.ok && same(r.sprite.palette, HEX4.slice(0, 2)), detail: r.ok ? r.sprite.palette : r };
});
await attempt('a8 additive only: the sprite keeps every field it had, and only palette is added', async () => {
  const r = await read(one(32, [paletteChunk(PAL4)]));
  return { ok: r.ok && same(Object.keys(r.sprite), ['width', 'height', 'colorDepth', 'frames', 'tags', 'layers', 'notes', 'palette']), detail: r.ok ? Object.keys(r.sprite) : r };
});
await attempt('a9 a full 256-color palette gives 256 colors', async () => {
  const pal = Array.from({ length: 256 }, (_, i) => [i, 255 - i, (i * 7) & 255]);
  const r = await read(one(32, [paletteChunk(pal)]));
  return { ok: r.ok && r.sprite.palette.length === 256 && r.sprite.palette[255] === '#ff00f9', detail: r.ok ? r.sprite.palette.slice(-2) : r };
});

// ---- The import's Worker hands the palette on, and the page checks it ----
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const good = () => ({ id: 1, ok: true, width: 2, height: 2, durations: [80], frames: [PNG], sheet: new Blob(['png']), tags: [], notes: [], flattened: [] });
await attempt('c1 the Worker\'s answer carries the palette to the page', () => {
  const r = CL.checkReply({ ...good(), palette: HEX4 });
  return { ok: r.ok && same(r.sprite.palette, HEX4), detail: r };
});
await attempt('c2 no palette in the answer is an empty one', () => {
  const r = CL.checkReply(good());
  return { ok: r.ok && same(r.sprite.palette, []), detail: r };
});
await attempt('c3 a malformed palette is bad-chunk, as anything malformed is', () => {
  const r = [CL.checkReply({ ...good(), palette: ['#12345'] }), CL.checkReply({ ...good(), palette: 'x' }), CL.checkReply({ ...good(), palette: Array.from({ length: 257 }, () => '#000000') }), CL.checkReply({ ...good(), palette: ['#ABCDEF'] })];
  return { ok: r.every((x) => !x.ok && x.error === 'bad-chunk'), detail: r.map((x) => x.ok || x.error) };
});
await attempt('c4 the Worker posts the reader\'s palette, or an empty one', () => {
  const w = fs.readFileSync(path.join(ROOT, 'src/lib/asepriteImport.worker.ts'), 'utf8');
  return /frames: encoded\.frameUrls,\s*palette: s\.palette \?\? \[\],/.test(w);
});

console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
