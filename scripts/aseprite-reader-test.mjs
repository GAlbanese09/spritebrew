// scripts/aseprite-reader-test.mjs
//
// Offline tests for src/lib/asepriteReader.ts and src/lib/compositor.ts, the
// .aseprite reader and the integer compositor (BUILD-2; editor parity part 2,
// item 1, slice S1; HQ 2026-12-20-094 and -103; specs/editor-parity-2.md
// section 1). The files are made here by an encoder written from Aseprite's
// spec (docs/ase-file-specs.md) with Node's own zlib, and by our writer
// (src/lib/asepriteWriter.ts), so the reader is not graded by its own code.
// Covers the header, frames and durations, every layer and cel type, the
// three color depths with both palette kinds, opacity, groups, hidden and
// reference layers, blend modes, z-index, tags, the caps on untrusted input,
// a truncation and bit-flip pass, and Aseprite's own normal blend.
// Run from the repo root: `node scripts/aseprite-reader-test.mjs`.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { deflateSync } from 'node:zlib';

const ROOT = process.cwd();
const DIR = path.join(ROOT, 'local', '.aseprite-reader-test');
const has = (rel) => fs.existsSync(path.join(ROOT, rel));

let failed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  ${JSON.stringify(detail).slice(0, 400)}`}`);
  if (!ok) failed++;
}
async function attempt(name, fn) {
  try {
    let timer;
    const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timed out after 20 s')), 20000); });
    const r = await Promise.race([fn(), limit]).finally(() => clearTimeout(timer));
    if (r && typeof r === 'object' && 'ok' in r) check(name, r.ok, r.detail);
    else check(name, !!r);
  } catch (e) { check(name, false, { threw: String(e && e.message ? e.message : e).slice(0, 200) }); }
}

async function load(rel, name) {
  if (!has(rel)) return null;
  await build({ entryPoints: [path.join(ROOT, rel)], bundle: true, format: 'esm', platform: 'node', outfile: path.join(DIR, `${name}.mjs`), logLevel: 'silent' });
  return import(pathToFileURL(path.join(DIR, `${name}.mjs`)).href);
}
const R = (await load('src/lib/asepriteReader.ts', 'reader')) ?? {};
const C = (await load('src/lib/compositor.ts', 'compositor')) ?? {};
const W = await load('src/lib/asepriteWriter.ts', 'writer');
check('0: src/lib/asepriteReader.ts and src/lib/compositor.ts exist and load', typeof R.readAseprite === 'function' && typeof C.blendNormal === 'function');
const read = async (bytes, opts) => (typeof R.readAseprite === 'function' ? R.readAseprite(bytes, opts) : { ok: false, error: 'missing' });

// ---------------------------------------------------------------------------
// An encoder from the spec. Every field is written by hand, so a test can
// break any one of them.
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
function tagsChunk(tags) {
  const o = new Out().u16(tags.length).zeros(8);
  for (const t of tags) { const [r, g, b] = t.color ?? [0, 0, 0]; o.u16(t.from).u16(t.to).u8(t.dir ?? 0).u16(t.repeat ?? 0).zeros(6).u8(r).u8(g).u8(b).u8(0).str(t.name); }
  return chunk(0x2018, o.done());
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
const rgba = (w, h, fill) => { const a = new Uint8Array(w * h * 4); for (let i = 0; i < w * h; i++) a.set(fill(i % w, Math.floor(i / w)), i * 4); return a; };
const px = (frame, W, x, y) => Array.from(frame.pixels.subarray((y * W + x) * 4, (y * W + x) * 4 + 4));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const RED = [255, 0, 0, 255], BLUE = [0, 0, 255, 255], CLEAR = [0, 0, 0, 0], GREEN = [0, 255, 0, 255];

// ---------------------------------------------------------------------------
// 1. Aseprite's normal blend, in whole numbers (src/lib/compositor.ts).
await attempt('1a: mulUn8 is Aseprite\'s MUL_UN8', () => {
  const m = C.mulUn8;
  const cases = [[255, 255, 255], [128, 255, 128], [0, 200, 0], [255, 128, 128], [128, 128, 64], [1, 1, 0], [200, 100, 78]];
  const got = cases.map(([a, b]) => m(a, b));
  return { ok: same(got, cases.map((c) => c[2])), detail: got };
});
await attempt('1b: onto a clear pixel the source keeps its color, its alpha scaled by the opacity', () => {
  const d = new Uint8Array([0, 0, 0, 0]);
  C.blendNormal(d, 0, 10, 20, 30, 200, 128);
  return { ok: same([...d], [10, 20, 30, C.mulUn8(200, 128)]), detail: [...d] };
});
await attempt('1c: a clear source leaves the pixel as it was', () => {
  const d = new Uint8Array([9, 8, 7, 200]);
  C.blendNormal(d, 0, 255, 255, 255, 0, 255);
  return same([...d], [9, 8, 7, 200]);
});
await attempt('1d: half blue over opaque red is (127, 0, 128, 255), worked by hand', () => {
  const d = new Uint8Array(RED);
  C.blendNormal(d, 0, 0, 0, 255, 128, 255);
  return { ok: same([...d], [127, 0, 128, 255]), detail: [...d] };
});
await attempt('1e: opaque over anything replaces it', () => {
  const d = new Uint8Array([1, 2, 3, 40]);
  C.blendNormal(d, 0, 50, 60, 70, 255, 255);
  return { ok: same([...d], [50, 60, 70, 255]), detail: [...d] };
});
await attempt('1f: drawImage clips a source placed partly off the canvas', () => {
  const dst = new Uint8Array(3 * 3 * 4);
  const src = rgba(2, 2, () => GREEN);
  C.drawImage(dst, 3, 3, src, 2, 2, -1, 2, 255);
  const at = (x, y) => Array.from(dst.subarray((y * 3 + x) * 4, (y * 3 + x) * 4 + 4));
  return { ok: same(at(0, 2), GREEN) && same(at(1, 2), CLEAR) && same(at(0, 1), CLEAR) && same(at(2, 2), CLEAR), detail: [at(0, 2), at(1, 2)] };
});

await attempt('1g: a part-clear backdrop: the result alpha is Sa + Ba - Sa * Ba, and channels divide toward zero', () => {
  // (210, 0, 0, 128) under (0, 255, 0, 100): Ra = 100 + 128 - 50 = 178;
  // R = 210 + trunc(-210 * 100 / 178) = 210 - 117 = 93; G = trunc(255 * 100 / 178) = 143.
  const d = new Uint8Array([210, 0, 0, 128]);
  C.blendNormal(d, 0, 0, 255, 0, 100, 255);
  return { ok: same([...d], [93, 143, 0, 178]), detail: [...d] };
});
await attempt('1i: drawImage clips on the left from the right column of the source (AUDIT -116, L5)', () => {
  const dst = new Uint8Array(1 * 1 * 4);
  const src = new Uint8Array([...RED, ...BLUE]);
  C.drawImage(dst, 1, 1, src, 2, 1, -1, 0, 255);
  return { ok: same([...dst], BLUE), detail: [...dst] };
});
await attempt('1j: drawImage blends a part-clear backdrop the same way as blendNormal (the loop is written out)', () => {
  const d = new Uint8Array([210, 0, 0, 128]);
  C.drawImage(d, 1, 1, new Uint8Array([0, 255, 0, 100]), 1, 1, 0, 0, 255);
  const e = new Uint8Array([0, 0, 0, 0]);
  C.drawImage(e, 1, 1, new Uint8Array([10, 20, 30, 200]), 1, 1, 0, 0, 128);
  return { ok: same([...d], [93, 143, 0, 178]) && same([...e], [10, 20, 30, C.mulUn8(200, 128)]), detail: [[...d], [...e]] };
});
await attempt('1h: drawImage clips on the right too, never spilling into the next row', () => {
  const dst = new Uint8Array(3 * 3 * 4);
  C.drawImage(dst, 3, 3, rgba(2, 2, () => GREEN), 2, 2, 2, 1, 255);
  const at = (x, y) => Array.from(dst.subarray((y * 3 + x) * 4, (y * 3 + x) * 4 + 4));
  return { ok: same(at(2, 1), GREEN) && same(at(2, 2), GREEN) && same(at(0, 2), CLEAR) && same(at(0, 1), CLEAR), detail: [at(2, 1), at(0, 2)] };
});

// ---------------------------------------------------------------------------
// 2. One layer, 32 bpp: raw and compressed cels, durations, tags.
const red2 = rgba(2, 2, () => RED);
await attempt('2a: one frame, one compressed cel, read back exactly', async () => {
  const f = aseFile({ w: 2, h: 2, frames: [frameBytes([layerChunk(), celChunk({ w: 2, h: 2, px: red2 })], 80)] });
  const r = await read(f);
  return { ok: r.ok && r.sprite.width === 2 && r.sprite.height === 2 && r.sprite.frames.length === 1 && r.sprite.frames[0].durationMs === 80 && same(Array.from(r.sprite.frames[0].pixels), Array.from(red2)), detail: r.ok ? { w: r.sprite.width, d: r.sprite.frames[0].durationMs } : r };
});
await attempt('2b: a raw cel (type 0), placed at (1, 1) on a 3 by 3 canvas', async () => {
  const f = aseFile({ w: 3, h: 3, frames: [frameBytes([layerChunk(), celChunk({ kind: 0, x: 1, y: 1, w: 1, h: 1, px: new Uint8Array(BLUE) })])] });
  const r = await read(f);
  return r.ok && same(px(r.sprite.frames[0], 3, 1, 1), BLUE) && same(px(r.sprite.frames[0], 3, 0, 0), CLEAR);
});
await attempt('2c: a frame of 0 ms takes the header\'s speed; both 0 give 100 ms', async () => {
  const a = await read(aseFile({ w: 1, h: 1, speed: 70, frames: [frameBytes([layerChunk()], 0)] }));
  const b = await read(aseFile({ w: 1, h: 1, speed: 0, frames: [frameBytes([layerChunk()], 0)] }));
  return { ok: a.ok && b.ok && a.sprite.frames[0].durationMs === 70 && b.sprite.frames[0].durationMs === 100, detail: [a.ok && a.sprite.frames[0].durationMs, b.ok && b.sprite.frames[0].durationMs] };
});
await attempt('2d: tags with their four directions, repeat and names (UTF-8)', async () => {
  const fr = [frameBytes([layerChunk(), tagsChunk([{ from: 0, to: 1, name: 'walk', dir: 0 }, { from: 1, to: 2, name: 'back', dir: 1, repeat: 1 }, { from: 0, to: 2, name: 'pïng', dir: 2 }, { from: 2, to: 2, name: 'rev', dir: 3, repeat: 3 }])]), frameBytes([]), frameBytes([])];
  const r = await read(aseFile({ w: 1, h: 1, frames: fr }));
  const t = r.ok ? r.sprite.tags : null;
  return { ok: !!t && same(t, [
    { name: 'walk', from: 0, to: 1, direction: 'forward', repeat: 0 },
    { name: 'back', from: 1, to: 2, direction: 'reverse', repeat: 1 },
    { name: 'pïng', from: 0, to: 2, direction: 'pingpong', repeat: 0 },
    { name: 'rev', from: 2, to: 2, direction: 'pingpong_reverse', repeat: 3 },
  ]), detail: t };
});
await attempt('2e: a tag outside the frames is left out, with a note', async () => {
  const r = await read(aseFile({ w: 1, h: 1, frames: [frameBytes([layerChunk(), tagsChunk([{ from: 0, to: 0, name: 'ok' }, { from: 0, to: 5, name: 'bad' }, { from: 2, to: 1, name: 'flip' }])]), frameBytes([]), frameBytes([])] }));
  return { ok: r.ok && r.sprite.tags.length === 1 && r.sprite.tags[0].name === 'ok' && r.sprite.notes.some((n) => n.code === 'tags-left-out' && same(n.names, ['bad', 'flip'])), detail: r.ok ? [r.sprite.tags, r.sprite.notes] : r };
});
await attempt('2f: unknown chunks, a color profile and user data are skipped by their size', async () => {
  const cp = chunk(0x2007, new Out().u16(1).u16(0).u32(0).zeros(8).done());
  const ud = chunk(0x2020, new Out().u32(1).str('note').done());
  const unknown = chunk(0x7777, new Uint8Array(13));
  const r = await read(aseFile({ w: 2, h: 2, frames: [frameBytes([cp, layerChunk(), ud, unknown, celChunk({ w: 2, h: 2, px: red2 })])] }));
  return r.ok && same(px(r.sprite.frames[0], 2, 1, 1), RED);
});

await attempt('2g: a clear pixel comes back as all zero, whatever color it carried', async () => {
  const r = await read(aseFile({ w: 2, h: 1, frames: [frameBytes([layerChunk(), celChunk({ kind: 0, w: 2, h: 1, px: new Uint8Array([10, 20, 30, 0, 1, 2, 3, 255]) })])] }));
  return { ok: r.ok && same(px(r.sprite.frames[0], 2, 0, 0), CLEAR) && same(px(r.sprite.frames[0], 2, 1, 0), [1, 2, 3, 255]), detail: r.ok ? px(r.sprite.frames[0], 2, 0, 0) : r };
});

// ---------------------------------------------------------------------------
// 3. Grayscale and indexed.
await attempt('3a: grayscale (16 bpp): value and alpha', async () => {
  const g = new Uint8Array([100, 255, 30, 128]);
  const r = await read(aseFile({ w: 2, h: 1, depth: 16, frames: [frameBytes([layerChunk(), celChunk({ w: 2, h: 1, px: g })])] }));
  return { ok: r.ok && same(px(r.sprite.frames[0], 2, 0, 0), [100, 100, 100, 255]) && same(px(r.sprite.frames[0], 2, 1, 0), [30, 30, 30, 128]), detail: r.ok ? [px(r.sprite.frames[0], 2, 0, 0)] : r };
});
await attempt('3b: indexed (8 bpp) through the new palette chunk, its alpha kept; the transparent index is clear', async () => {
  const pal = paletteChunk([[0, 0, 0, 255], [255, 0, 0, 255], [0, 0, 255, 100, 'Blue']]);
  const idx = new Uint8Array([0, 1, 2]);
  const r = await read(aseFile({ w: 3, h: 1, depth: 8, transparent: 0, frames: [frameBytes([pal, layerChunk(), celChunk({ w: 3, h: 1, px: idx })])] }));
  const f = r.ok && r.sprite.frames[0];
  return { ok: !!f && same(px(f, 3, 0, 0), CLEAR) && same(px(f, 3, 1, 0), RED) && same(px(f, 3, 2, 0), [0, 0, 255, 100]), detail: f ? [px(f, 3, 0, 0), px(f, 3, 1, 0), px(f, 3, 2, 0)] : r };
});
await attempt('3c: indexed through the old 256-color palette (0x0004), with a skip', async () => {
  const pal = oldPaletteChunk(0x0004, [{ skip: 0, colors: [[1, 2, 3]] }, { skip: 2, colors: [[40, 50, 60]] }]);
  const r = await read(aseFile({ w: 2, h: 1, depth: 8, transparent: 9, frames: [frameBytes([pal, layerChunk(), celChunk({ w: 2, h: 1, px: new Uint8Array([0, 3]) })])] }));
  const f = r.ok && r.sprite.frames[0];
  return { ok: !!f && same(px(f, 2, 0, 0), [1, 2, 3, 255]) && same(px(f, 2, 1, 0), [40, 50, 60, 255]), detail: f ? [px(f, 2, 0, 0), px(f, 2, 1, 0)] : r };
});
await attempt('3d: the old 64-level palette (0x0011) scales 6 bits to 8 as Aseprite does', async () => {
  const pal = oldPaletteChunk(0x0011, [{ skip: 0, colors: [[63, 0, 32]] }]);
  const r = await read(aseFile({ w: 1, h: 1, depth: 8, transparent: 9, frames: [frameBytes([pal, layerChunk(), celChunk({ w: 1, h: 1, px: new Uint8Array([0]) })])] }));
  const s6 = (v) => (v << 2) | (v >> 4);
  return { ok: r.ok && same(px(r.sprite.frames[0], 1, 0, 0), [s6(63), 0, s6(32), 255]), detail: r.ok ? px(r.sprite.frames[0], 1, 0, 0) : r };
});
await attempt('3e: when both are present the new palette wins over the old', async () => {
  const oldp = oldPaletteChunk(0x0004, [{ skip: 0, colors: [[9, 9, 9], [9, 9, 9]] }]);
  const newp = paletteChunk([[0, 0, 0], [0, 200, 0]]);
  const r = await read(aseFile({ w: 1, h: 1, depth: 8, frames: [frameBytes([oldp, newp, layerChunk(), celChunk({ w: 1, h: 1, px: new Uint8Array([1]) })])] }));
  return r.ok && same(px(r.sprite.frames[0], 1, 0, 0), [0, 200, 0, 255]);
});
await attempt('3f: on a background layer the transparent index keeps its color', async () => {
  const pal = paletteChunk([[10, 20, 30], [255, 0, 0]]);
  const r = await read(aseFile({ w: 1, h: 1, depth: 8, transparent: 0, frames: [frameBytes([pal, layerChunk({ flags: 1 | 8, name: 'Background' }), celChunk({ w: 1, h: 1, px: new Uint8Array([0]) })])] }));
  return { ok: r.ok && same(px(r.sprite.frames[0], 1, 0, 0), [10, 20, 30, 255]), detail: r.ok ? px(r.sprite.frames[0], 1, 0, 0) : r };
});
await attempt('3h: palette entries at index 256 and up are read past and not stored; index 255 keeps its color', async () => {
  const pal = paletteChunk([[1, 2, 3], [40, 50, 60]], 255);
  const r = await read(aseFile({ w: 1, h: 1, depth: 8, transparent: 0, frames: [frameBytes([pal, layerChunk(), celChunk({ w: 1, h: 1, px: new Uint8Array([255]) })])] }));
  return { ok: r.ok && same(px(r.sprite.frames[0], 1, 0, 0), [1, 2, 3, 255]), detail: r.ok ? px(r.sprite.frames[0], 1, 0, 0) : r };
});
await attempt('3g: an index past the palette is clear, not an error', async () => {
  const pal = paletteChunk([[0, 0, 0], [255, 0, 0]]);
  const r = await read(aseFile({ w: 1, h: 1, depth: 8, transparent: 0, frames: [frameBytes([pal, layerChunk(), celChunk({ w: 1, h: 1, px: new Uint8Array([200]) })])] }));
  return r.ok && same(px(r.sprite.frames[0], 1, 0, 0), CLEAR);
});

// ---------------------------------------------------------------------------
// 4. Layers: order, opacity, hidden, reference, groups, blend modes, z-index.
const two = (layers, cels, extra = {}) => aseFile({ w: 1, h: 1, ...extra, frames: [frameBytes([...layers, ...cels])] });
const one = (c, layer, o = {}) => celChunk({ layer, w: 1, h: 1, px: new Uint8Array(c), ...o });
await attempt('4a: layers draw bottom to top in file order', async () => {
  const r = await read(two([layerChunk({ name: 'bottom' }), layerChunk({ name: 'top' })], [one(RED, 0), one(BLUE, 1)]));
  return r.ok && same(px(r.sprite.frames[0], 1, 0, 0), BLUE);
});
await attempt('4b: layer opacity counts when the header says it is valid (flag 1), and only then', async () => {
  const layers = [layerChunk({ name: 'bottom' }), layerChunk({ name: 'top', opacity: 128 })];
  const a = await read(two(layers, [one(RED, 0), one(BLUE, 1)], { flags: 1 }));
  const b = await read(two(layers, [one(RED, 0), one(BLUE, 1)], { flags: 0 }));
  return { ok: a.ok && b.ok && same(px(a.sprite.frames[0], 1, 0, 0), [127, 0, 128, 255]) && same(px(b.sprite.frames[0], 1, 0, 0), BLUE), detail: [a.ok && px(a.sprite.frames[0], 1, 0, 0), b.ok && px(b.sprite.frames[0], 1, 0, 0)] };
});
await attempt('4c: cel opacity multiplies with layer opacity (MUL_UN8)', async () => {
  const r = await read(two([layerChunk({ name: 'bottom' }), layerChunk({ name: 'top', opacity: 255 })], [one(RED, 0), one(BLUE, 1, { opacity: 128 })]));
  return r.ok && same(px(r.sprite.frames[0], 1, 0, 0), [127, 0, 128, 255]);
});
await attempt('4d: a hidden layer is left out, with a note naming it', async () => {
  const r = await read(two([layerChunk({ name: 'bottom' }), layerChunk({ name: 'ghost', flags: 0 })], [one(RED, 0), one(BLUE, 1)]));
  return { ok: r.ok && same(px(r.sprite.frames[0], 1, 0, 0), RED) && r.sprite.notes.some((n) => n.code === 'hidden-left-out' && same(n.names, ['ghost'])), detail: r.ok ? r.sprite.notes : r };
});
await attempt('4e: a hidden group hides its children', async () => {
  const r = await read(two([layerChunk({ name: 'bottom' }), layerChunk({ name: 'grp', type: 1, flags: 0 }), layerChunk({ name: 'child', level: 1 })], [one(RED, 0), one(BLUE, 2)]));
  return r.ok && same(px(r.sprite.frames[0], 1, 0, 0), RED);
});
await attempt('4f: a reference layer is left out, with a note', async () => {
  const r = await read(two([layerChunk({ name: 'bottom' }), layerChunk({ name: 'ref', flags: 1 | 64 })], [one(RED, 0), one(BLUE, 1)]));
  return { ok: r.ok && same(px(r.sprite.frames[0], 1, 0, 0), RED) && r.sprite.notes.some((n) => n.code === 'reference-left-out' && same(n.names, ['ref'])), detail: r.ok ? r.sprite.notes : r };
});
await attempt('4g: another blend mode is drawn as Normal, with a note naming the layer', async () => {
  const r = await read(two([layerChunk({ name: 'bottom' }), layerChunk({ name: 'shade', blend: 1 })], [one(RED, 0), one(BLUE, 1)]));
  return { ok: r.ok && same(px(r.sprite.frames[0], 1, 0, 0), BLUE) && r.sprite.notes.some((n) => n.code === 'blend-as-normal' && same(n.names, ['shade'])), detail: r.ok ? r.sprite.notes : r };
});
await attempt('4h: with header flag 2 a group is drawn on its own, then laid down at its opacity', async () => {
  // Inside the group: opaque red, then opaque blue: the group is blue. At 128 over a green bottom.
  const layers = [layerChunk({ name: 'bottom' }), layerChunk({ name: 'grp', type: 1, opacity: 128 }), layerChunk({ name: 'a', level: 1 }), layerChunk({ name: 'b', level: 1 })];
  const cels = [one(GREEN, 0), one(RED, 2), one(BLUE, 3)];
  const g = await read(two(layers, cels, { flags: 1 | 2 }));
  const d = new Uint8Array(GREEN); C.blendNormal(d, 0, 0, 0, 255, 255, 128);
  const flat = await read(two(layers, cels, { flags: 1 }));
  return { ok: g.ok && flat.ok && same(px(g.sprite.frames[0], 1, 0, 0), [...d]) && same(px(flat.sprite.frames[0], 1, 0, 0), BLUE), detail: [g.ok && px(g.sprite.frames[0], 1, 0, 0), [...d], flat.ok && px(flat.sprite.frames[0], 1, 0, 0)] };
});
await attempt('4l: a group drawn on its own with another blend mode is named in the note too', async () => {
  const r = await read(two([layerChunk({ name: 'grp', type: 1, blend: 1 }), layerChunk({ name: 'a', level: 1 })], [one(RED, 1)], { flags: 1 | 2 }));
  return { ok: r.ok && r.sprite.notes.some((n) => n.code === 'blend-as-normal' && same(n.names, ['grp'])), detail: r.ok ? r.sprite.notes : r };
});
await attempt('4m: z-index counts groups in the layer index, as the spec\'s NOTE.2 and NOTE.5 say (AUDIT -116, M1)', async () => {
  // A (red, z), a group holding an empty layer, C (blue): A's rank is z, C's is 3.
  const shape = (z) => two([layerChunk({ name: 'A' }), layerChunk({ name: 'G', type: 1 }), layerChunk({ name: 'g', level: 1 }), layerChunk({ name: 'C' })], [one(RED, 0, { z }), one(BLUE, 3)]);
  const got = [];
  for (const z of [0, 1, 2, 3, 4, 5]) { const r = await read(shape(z)); got.push(r.ok ? (px(r.sprite.frames[0], 1, 0, 0)[0] === 255 ? 'red' : 'blue') : r.error); }
  return { ok: same(got, ['blue', 'blue', 'blue', 'red', 'red', 'red']), detail: got };
});
await attempt('4n: a reference group leaves out its children, in both drawing paths (AUDIT -116, L4)', async () => {
  const layers = [layerChunk({ name: 'bottom' }), layerChunk({ name: 'refgrp', type: 1, flags: 1 | 64 }), layerChunk({ name: 'kid', level: 1 })];
  const cels = [one(RED, 0), one(BLUE, 2)];
  const flat = await read(two(layers, cels, { flags: 1 }));
  const comp = await read(two(layers, cels, { flags: 1 | 2 }));
  return { ok: flat.ok && comp.ok && same(px(flat.sprite.frames[0], 1, 0, 0), RED) && same(px(comp.sprite.frames[0], 1, 0, 0), RED), detail: [flat.ok && px(flat.sprite.frames[0], 1, 0, 0), comp.ok && px(comp.sprite.frames[0], 1, 0, 0)] };
});
await attempt('4i: a cel with z-index +1 on the lower layer draws above the next one', async () => {
  const r = await read(two([layerChunk({ name: 'a' }), layerChunk({ name: 'b' })], [one(RED, 0, { z: 1 }), one(BLUE, 1)]));
  return { ok: r.ok && same(px(r.sprite.frames[0], 1, 0, 0), RED), detail: r.ok ? px(r.sprite.frames[0], 1, 0, 0) : r };
});
await attempt('4j: layers with UUIDs (header flag 4) read', async () => {
  const uuid = new Uint8Array(16).fill(7);
  const r = await read(two([layerChunk({ name: 'u', uuid })], [one(RED, 0)], { flags: 1 | 4 }));
  return r.ok && same(px(r.sprite.frames[0], 1, 0, 0), RED) && r.sprite.layers[0].name === 'u';
});
await attempt('4k: the sprite lists its layers with what they became', async () => {
  const r = await read(two([layerChunk({ name: 'bottom' }), layerChunk({ name: 'ghost', flags: 0 }), layerChunk({ name: 'g', type: 1 }), layerChunk({ name: 'kid', level: 1, blend: 3 })], [one(RED, 0)]));
  const l = r.ok ? r.sprite.layers.map((x) => [x.name, x.kind, x.visible, x.blend]) : null;
  return { ok: same(l, [['bottom', 'normal', true, 0], ['ghost', 'normal', false, 0], ['g', 'group', true, 0], ['kid', 'normal', true, 3]]), detail: l };
});
await attempt('4m: maxFramePixels refuses from the header (frames times the canvas) before any frame is read; the default never binds (AUDIT 2026-12-21-010, M1)', async () => {
  let calls = 0;
  const f = aseFile({ w: 64, h: 64, frames: Array.from({ length: 3 }, () => frameBytes([layerChunk(), celChunk({ layer: 0, w: 64, h: 64, px: rgba(64, 64, () => RED) })])) });
  const over = await read(f, { limits: { maxFramePixels: 3 * 64 * 64 - 1 }, inflate: async () => { calls++; return null; } });
  const at = await read(f, { limits: { maxFramePixels: 3 * 64 * 64 } });
  const dflt = await read(f);
  return { ok: !over.ok && over.error === 'too-much-data' && calls === 0 && at.ok && dflt.ok && R.ASE_LIMITS.maxFramePixels === 256 * 1024 * 1024, detail: [over, calls, at.ok, dflt.ok] };
});
await attempt('4l: each layer says whether it is drawn: not when hidden, a reference, or inside a reference or hidden group (HQ 2026-12-21-004)', async () => {
  const r = await read(two([
    layerChunk({ name: 'plain' }), layerChunk({ name: 'ghost', flags: 0 }), layerChunk({ name: 'ref', flags: 1 | 64 }),
    layerChunk({ name: 'refg', type: 1, flags: 1 | 64 }), layerChunk({ name: 'inref', level: 1 }),
    layerChunk({ name: 'offg', type: 1, flags: 0 }), layerChunk({ name: 'inoff', level: 1 }),
    layerChunk({ name: 'g', type: 1 }), layerChunk({ name: 'ing', level: 1 }),
  ], [one(RED, 0)]));
  const l = r.ok ? r.sprite.layers.map((x) => [x.name, x.drawn]) : null;
  return { ok: same(l, [['plain', true], ['ghost', false], ['ref', false], ['refg', false], ['inref', false], ['offg', false], ['inoff', false], ['g', true], ['ing', true]]), detail: l };
});

// ---------------------------------------------------------------------------
// 5. Frames and linked cels.
await attempt('5a: a linked cel (type 1) repeats an earlier frame\'s cel, place and opacity included', async () => {
  const f0 = frameBytes([layerChunk(), celChunk({ x: 1, y: 0, w: 1, h: 1, px: new Uint8Array(RED) })], 50);
  const f1 = frameBytes([celChunk({ kind: 1, link: 0, x: 1, y: 0 })], 60);
  const r = await read(aseFile({ w: 2, h: 1, frames: [f0, f1] }));
  return { ok: r.ok && r.sprite.frames.length === 2 && same(px(r.sprite.frames[1], 2, 1, 0), RED) && same(px(r.sprite.frames[1], 2, 0, 0), CLEAR) && r.sprite.frames[1].durationMs === 60, detail: r.ok ? [px(r.sprite.frames[1], 2, 1, 0)] : r };
});
await attempt('5f: a link whose place or opacity differs is drawn at its own place and opacity, as Aseprite\'s decoder does (AUDIT -116, L1)', async () => {
  const f0 = frameBytes([layerChunk({ name: 'bottom' }), layerChunk({ name: 'top' }), one(RED, 0), celChunk({ layer: 1, x: 1, y: 0, w: 1, h: 1, px: new Uint8Array(BLUE) })], 50);
  const f1 = frameBytes([one(RED, 0), celChunk({ layer: 1, kind: 1, link: 0, x: 0, y: 0, opacity: 128 })], 60);
  const r = await read(aseFile({ w: 2, h: 1, frames: [f0, f1] }));
  return { ok: r.ok && same(px(r.sprite.frames[1], 2, 0, 0), [127, 0, 128, 255]) && same(px(r.sprite.frames[1], 2, 1, 0), CLEAR), detail: r.ok ? [px(r.sprite.frames[1], 2, 0, 0), px(r.sprite.frames[1], 2, 1, 0)] : r };
});
await attempt('5b: a link to its own or a later frame is skipped as no cel, as Aseprite\'s decoder does (R2-L2)', async () => {
  const a = await read(aseFile({ w: 1, h: 1, frames: [frameBytes([layerChunk(), celChunk({ kind: 1, link: 0 })])] }));
  const b = await read(aseFile({ w: 1, h: 1, frames: [frameBytes([layerChunk(), celChunk({ kind: 1, link: 1 })]), frameBytes([one(RED, 0)])] }));
  return { ok: a.ok && b.ok && same(px(a.sprite.frames[0], 1, 0, 0), CLEAR) && same(px(b.sprite.frames[0], 1, 0, 0), CLEAR) && same(px(b.sprite.frames[1], 1, 0, 0), RED), detail: [a.error, b.error] };
});
await attempt('5c: a link to a frame with no cel on that layer is skipped as no cel, on a drawn, a hidden and a group layer alike (R2-L2)', async () => {
  const drawn = await read(aseFile({ w: 1, h: 1, frames: [frameBytes([layerChunk(), one(RED, 0)]), frameBytes([celChunk({ kind: 1, link: 0, layer: 0 })]), frameBytes([celChunk({ kind: 1, link: 1, layer: 0 })])] }));
  const brokenDrawn = await read(aseFile({ w: 1, h: 1, frames: [frameBytes([layerChunk()]), frameBytes([celChunk({ kind: 1, link: 0 })])] }));
  const hidden = await read(aseFile({ w: 1, h: 1, frames: [frameBytes([layerChunk({ name: 'a' }), layerChunk({ name: 'h', flags: 0 }), one(RED, 0)]), frameBytes([one(RED, 0), celChunk({ layer: 1, kind: 1, link: 0 })])] }));
  const group = await read(aseFile({ w: 1, h: 1, frames: [frameBytes([layerChunk({ name: 'a' }), layerChunk({ name: 'g', type: 1 }), one(RED, 0)]), frameBytes([one(RED, 0), celChunk({ layer: 1, kind: 1, link: 0 })])] }));
  const ok = drawn.ok && same(px(drawn.sprite.frames[2], 1, 0, 0), RED) && brokenDrawn.ok && same(px(brokenDrawn.sprite.frames[1], 1, 0, 0), CLEAR)
    && hidden.ok && same(px(hidden.sprite.frames[1], 1, 0, 0), RED) && group.ok && same(px(group.sprite.frames[1], 1, 0, 0), RED);
  return { ok, detail: [drawn.error, brokenDrawn.error, hidden.error, group.error] };
});
// 5g measures how the time grows, not the time itself, so a loaded machine
// does not fail it (AUDIT sweep 647c9324, L5): one step per frame makes 256
// frames about 4 times 64 frames; one step per link back makes it about 16.
// The best of three runs of each is compared, under a cap that a slow
// machine still meets.
await attempt('5g: a chain of links over 255 layers and 256 frames is planned in one step per frame, not one per link back (R2-L3)', async () => {
  const NL = 255;
  const layers = Array.from({ length: NL }, (_, i) => layerChunk({ name: `L${i}` }));
  const chain = (n) => {
    const fr = [frameBytes([...layers, ...Array.from({ length: NL }, (_, i) => celChunk({ layer: i, kind: 0, w: 1, h: 1, px: new Uint8Array(BLUE) }))])];
    for (let k = 1; k < n; k++) fr.push(frameBytes(Array.from({ length: NL }, (_, i) => celChunk({ layer: i, kind: 1, link: k - 1 }))));
    return aseFile({ w: 1, h: 1, frames: fr });
  };
  const best = async (file) => {
    let ms = Infinity, r = null;
    for (let i = 0; i < 3; i++) { const t = Date.now(); r = await read(file); ms = Math.min(ms, Date.now() - t); }
    return { ms, r };
  };
  const small = await best(chain(64));
  const big = await best(chain(256));
  const r = big.r;
  return { ok: r.ok && small.r.ok && big.ms <= 8 * small.ms + 60 && big.ms < 5000 && same(px(r.sprite.frames[255], 1, 0, 0), BLUE), detail: { ms64: small.ms, ms256: big.ms, error: r.error } };
});
await attempt('5d: a cel on a layer that does not exist is refused (bad-cel)', async () => {
  const r = await read(aseFile({ w: 1, h: 1, frames: [frameBytes([layerChunk(), one(RED, 3)])] }));
  return !r.ok && r.error === 'bad-cel';
});
await attempt('5e: the old chunk count is used when the new one is 0, and 0xFFFF defers to the new', async () => {
  const cels = [layerChunk(), one(RED, 0)];
  const a = await read(aseFile({ w: 1, h: 1, frames: [frameBytes(cels, 100, { oldCount: 2, newCount: 0 })] }));
  const b = await read(aseFile({ w: 1, h: 1, frames: [frameBytes(cels, 100, { oldCount: 0xffff, newCount: 2 })] }));
  return a.ok && b.ok && same(px(a.sprite.frames[0], 1, 0, 0), RED) && same(px(b.sprite.frames[0], 1, 0, 0), RED);
});

// ---------------------------------------------------------------------------
// 6. Refusals: what this version does not read.
await attempt('6a: a tilemap layer is refused with a message (tilemap)', async () => {
  const r = await read(aseFile({ w: 1, h: 1, frames: [frameBytes([layerChunk({ type: 2, tileset: 0 })])] }));
  return { ok: !r.ok && r.error === 'tilemap' && typeof r.message === 'string' && r.message.length > 10, detail: r };
});
await attempt('6b: a tilemap cel (type 3) is refused (tilemap)', async () => {
  const r = await read(aseFile({ w: 1, h: 1, frames: [frameBytes([layerChunk(), celChunk({ kind: 3, w: 1, h: 1 })])] }));
  return !r.ok && r.error === 'tilemap';
});
await attempt('6c: not an Aseprite file: wrong magic, too short, or a PNG (not-aseprite)', async () => {
  const a = await read(aseFile({ w: 1, h: 1, magic: 0x1234, frames: [frameBytes([layerChunk()])] }));
  const b = await read(new Uint8Array(20));
  const c = await read(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, ...new Uint8Array(200)]));
  return { ok: [a, b, c].every((r) => !r.ok && r.error === 'not-aseprite'), detail: [a.error, b.error, c.error] };
});
await attempt('6d: a color depth other than 8, 16 or 32 is refused (bad-depth)', async () => {
  const r = await read(aseFile({ w: 1, h: 1, depth: 24, frames: [frameBytes([layerChunk()])] }));
  return !r.ok && r.error === 'bad-depth';
});
await attempt('6e: with no inflater at all, a plain message (no-inflate)', async () => {
  const f = aseFile({ w: 2, h: 2, frames: [frameBytes([layerChunk(), celChunk({ w: 2, h: 2, px: red2 })])] });
  const r = await read(f, { inflate: null });
  return { ok: !r.ok && r.error === 'no-inflate', detail: r };
});
await attempt('6f: every error code has its own message, and no message has an em dash', () => {
  const words = R.ASE_ERROR_WORDS ?? {};
  const codes = ['not-aseprite', 'too-big', 'truncated', 'bad-depth', 'too-many-frames', 'too-large-canvas', 'too-many-chunks', 'too-many-layers', 'bad-chunk', 'bad-cel', 'too-much-data', 'tilemap', 'no-inflate'];
  const dash = String.fromCharCode(0x2014);
  const missing = codes.filter((c) => typeof words[c] !== 'string' || words[c].length < 10 || words[c].includes(dash));
  return { ok: missing.length === 0 && new Set(codes.map((c) => words[c])).size === codes.length, detail: missing };
});

// ---------------------------------------------------------------------------
// 7. The caps on untrusted input (HQ -103: name them).
await attempt('7a: the caps are named: 50 MiB, 256 frames, 1024 by 1024, 256 layers, 65,536 chunks, 256 MiB decoded, 4096 a cel side, 16 groups deep, 256 tags, 128 Mi pixels of work', () => {
  const L = R.ASE_LIMITS ?? {};
  return { ok: L.maxFileBytes === 50 * 1024 * 1024 && L.maxFrames === 256 && L.maxSide === 1024 && L.maxLayers === 256 && L.maxChunks === 65536 && L.maxDecodedBytes === 256 * 1024 * 1024
    && L.maxCelSide === 4096 && L.maxGroupDepth === 16 && L.maxTags === 256 && L.maxWorkPixels === 128 * 1024 * 1024, detail: L };
});
await attempt('7b: a file over 50 MiB is refused before it is read (too-big)', async () => {
  const big = new Uint8Array(50 * 1024 * 1024 + 1);
  big.set(aseFile({ w: 1, h: 1, frames: [frameBytes([layerChunk()])] }));
  const t = Date.now(); const r = await read(big);
  return { ok: !r.ok && r.error === 'too-big' && Date.now() - t < 200, detail: [r.error, Date.now() - t] };
});
await attempt('7c: more than 256 frames is refused (too-many-frames)', async () => {
  const fr = Array.from({ length: 257 }, () => frameBytes([]));
  const r = await read(aseFile({ w: 1, h: 1, frames: fr }));
  return !r.ok && r.error === 'too-many-frames';
});
await attempt('7d: a canvas wider or taller than 1024, or 0, is refused (too-large-canvas)', async () => {
  const a = await read(aseFile({ w: 1025, h: 1, frames: [frameBytes([layerChunk()])] }));
  const b = await read(aseFile({ w: 1, h: 0, frames: [frameBytes([layerChunk()])] }));
  return { ok: !a.ok && a.error === 'too-large-canvas' && !b.ok && b.error === 'too-large-canvas', detail: [a.error, b.error] };
});
await attempt('7e: more than 256 layers is refused (too-many-layers)', async () => {
  const r = await read(aseFile({ w: 1, h: 1, frames: [frameBytes(Array.from({ length: 257 }, (_, i) => layerChunk({ name: `L${i}` })))] }));
  return !r.ok && r.error === 'too-many-layers';
});
await attempt('7f: a frame that claims more chunks than its bytes can hold is refused, quickly', async () => {
  const t = Date.now();
  const a = await read(aseFile({ w: 1, h: 1, frames: [frameBytes([layerChunk()], 100, { oldCount: 0xffff, newCount: 0xffffffff })] }));
  const b = await read(aseFile({ w: 1, h: 1, frames: [frameBytes(Array.from({ length: 300 }, () => chunk(0x7777, new Uint8Array(0))), 100)] }), { limits: { maxChunks: 200 } });
  return { ok: !a.ok && ['bad-chunk', 'too-many-chunks'].includes(a.error) && !b.ok && b.error === 'too-many-chunks' && Date.now() - t < 500, detail: [a.error, b.error, Date.now() - t] };
});
await attempt('7g: a chunk shorter than its header, or running past its frame, is refused (bad-chunk)', async () => {
  const short = new Out().u32(3).u16(0x2004).done();
  const a = await read(aseFile({ w: 1, h: 1, frames: [frameBytes([short])] }));
  const long = new Out().u32(5000).u16(0x7777).zeros(4).done();
  const b = await read(aseFile({ w: 1, h: 1, frames: [frameBytes([long])] }));
  return { ok: !a.ok && a.error === 'bad-chunk' && !b.ok && b.error === 'bad-chunk', detail: [a.error, b.error] };
});
await attempt('7h: a zlib bomb (a 1 by 1 cel that inflates to 16 MiB) is refused without inflating it all (bad-cel)', async () => {
  const bomb = deflateSync(Buffer.alloc(16 * 1024 * 1024));
  let produced = 0;
  const counting = async (data, expected) => { const out = await R.inflateZlib(data, expected); produced = out ? out.length : produced; return out; };
  const t = Date.now();
  const r = await read(aseFile({ w: 1, h: 1, frames: [frameBytes([layerChunk(), celChunk({ w: 1, h: 1, zlib: bomb })])] }), typeof R.inflateZlib === 'function' ? { inflate: counting } : undefined);
  return { ok: !r.ok && r.error === 'bad-cel' && Date.now() - t < 1500, detail: [r.error, Date.now() - t, produced] };
});
await attempt('7i: cels that would decode past 256 MiB in all are refused before any inflating (too-much-data)', async () => {
  let calls = 0;
  const spy = async () => { calls++; return null; };
  const cels = Array.from({ length: 20 }, () => celChunk({ w: 4096, h: 1024, zlib: new Uint8Array([0x78, 0x9c]) }));
  const r = await read(aseFile({ w: 1, h: 1, frames: [frameBytes([layerChunk(), ...cels.slice(0, 1)]), ...cels.slice(1).map((c) => frameBytes([c]))] }), { inflate: spy });
  return { ok: !r.ok && r.error === 'too-much-data' && calls === 0, detail: [r.error, calls] };
});
await attempt('7l: the decoded budget counts the flattened frames too, not only the cels', async () => {
  const r = await read(aseFile({ w: 16, h: 16, frames: [frameBytes([layerChunk()]), frameBytes([])] }), { limits: { maxDecodedBytes: 1024 } });
  return { ok: !r.ok && r.error === 'too-much-data', detail: r.ok ? 'ok' : r.error };
});
await attempt('7j: a cel that inflates to fewer bytes than its size is refused (bad-cel)', async () => {
  const r = await read(aseFile({ w: 2, h: 2, frames: [frameBytes([layerChunk(), celChunk({ w: 2, h: 2, zlib: deflateSync(Buffer.alloc(3)) })])] }));
  return !r.ok && r.error === 'bad-cel';
});
await attempt('7k: a file cut short is refused (truncated), not thrown', async () => {
  const f = aseFile({ w: 2, h: 2, frames: [frameBytes([layerChunk(), celChunk({ w: 2, h: 2, px: red2 })])] });
  const r = await read(f.subarray(0, f.length - 5));
  return { ok: !r.ok && r.error === 'truncated', detail: r.error };
});

// 7m to 7v. Work and memory after the byte caps (AUDIT 2026-12-20-116).
const nested = (depth, side, nframes, cel = 8) => {
  const layers = [];
  for (let d = 0; d < depth; d++) layers.push(layerChunk({ name: `g${d}`, type: 1, level: d, opacity: 200 }));
  layers.push(layerChunk({ name: 'art', level: depth }));
  const fr = [frameBytes([...layers, celChunk({ layer: depth, x: 3, y: 3, w: cel, h: cel, px: rgba(cel, cel, () => BLUE) })])];
  for (let i = 1; i < nframes; i++) fr.push(frameBytes([celChunk({ layer: depth, kind: 1, link: 0, x: 3, y: 3 })]));
  return aseFile({ w: side, h: side, flags: 1 | 2, frames: fr });
};
await attempt('7m: groups nested 17 deep are refused (too-complex), before drawing', async () => {
  const t = Date.now(); const r = await read(nested(17, 1024, 4));
  return { ok: !r.ok && r.error === 'too-complex' && Date.now() - t < 500, detail: [r.error, Date.now() - t] };
});
await attempt('7n: 16 nested groups on 512 square over 64 frames draw only where the art is: fast and right (H1)', async () => {
  const st = {};
  const t = Date.now(); const r = await read(nested(16, 512, 64), { stats: st }); const ms = Date.now() - t;
  const op = (() => { let a = 255; for (let d = 0; d < 16; d++) a = C.mulUn8(a, 200); return a; })();
  const p = r.ok ? px(r.sprite.frames[63], 512, 4, 4) : null;
  // Each frame: the 8 by 8 cel, and 16 groups each clearing and laying down 8 by 8.
  const each = 64 + 16 * 2 * 64;
  return { ok: r.ok && ms < 2000 && same(p, [0, 0, 255, op]) && same(px(r.sprite.frames[0], 512, 0, 0), CLEAR) && st.plannedWork === 64 * each && st.drawnPixels === st.plannedWork, detail: { ms, p, op, error: r.error, st } };
});
await attempt('7o: the 1024 square nested case over 64 frames is refused by memory (256 MiB of frames plus 16 buffers), not drawn', async () => {
  const t = Date.now(); const r = await read(nested(16, 1024, 64));
  return { ok: !r.ok && r.error === 'too-much-data' && Date.now() - t < 500, detail: [r.error, Date.now() - t] };
});
await attempt('7p: a cel wider or taller than 4096 is refused (too-complex)', async () => {
  const z = deflateSync(Buffer.alloc(4097));
  const r = await read(aseFile({ w: 1, h: 1, depth: 8, frames: [frameBytes([layerChunk(), celChunk({ w: 4097, h: 1, zlib: z })])] }));
  return { ok: !r.ok && r.error === 'too-complex', detail: r.error };
});
await attempt('7q: an indexed 4096 square cel on a 1 by 1 canvas, linked over 64 frames, converts only its one drawn pixel, once (H2)', async () => {
  const z = deflateSync(Buffer.alloc(4096 * 4096));
  const pal = paletteChunk([[200, 100, 50], [1, 1, 1]]);
  const fr = [frameBytes([pal, layerChunk(), celChunk({ w: 4096, h: 4096, zlib: z })])];
  for (let i = 1; i < 64; i++) fr.push(frameBytes([celChunk({ kind: 1, link: 0 })]));
  const st = {};
  const t = Date.now(); const r = await read(aseFile({ w: 1, h: 1, depth: 8, transparent: 1, frames: fr }), { stats: st }); const ms = Date.now() - t;
  return { ok: r.ok && ms < 1500 && r.sprite.frames.length === 64 && same(px(r.sprite.frames[63], 1, 0, 0), [200, 100, 50, 255]) && st.convertedPixels === 1 && st.drawnPixels === 64, detail: { ms, error: r.error, st } };
});
await attempt('7q2: the same cel under a new palette in every frame converts one pixel per frame, never the whole cel', async () => {
  const z = deflateSync(Buffer.alloc(4096 * 4096));
  const fr = [frameBytes([paletteChunk([[0, 0, 0], [1, 1, 1]]), layerChunk(), celChunk({ w: 4096, h: 4096, zlib: z })])];
  for (let i = 1; i < 64; i++) fr.push(frameBytes([paletteChunk([[i, 0, 0], [1, 1, 1]]), celChunk({ kind: 1, link: 0 })]));
  const st = {};
  const t = Date.now(); const r = await read(aseFile({ w: 1, h: 1, depth: 8, transparent: 1, frames: fr }), { stats: st }); const ms = Date.now() - t;
  return { ok: r.ok && ms < 1500 && st.convertedPixels === 64 && same(px(r.sprite.frames[63], 1, 0, 0), [63, 0, 0, 255]), detail: { ms, error: r.error, st } };
});
await attempt('7r: the RGBA copies of indexed cels count in the memory budget', async () => {
  const pal = paletteChunk([[200, 100, 50], [1, 1, 1]]);
  const f = aseFile({ w: 64, h: 64, depth: 8, transparent: 1, frames: [frameBytes([pal, layerChunk(), celChunk({ kind: 0, w: 64, h: 64, px: new Uint8Array(64 * 64) })])] });
  // frame 16 KiB + cel 4 KiB + its copy 16 KiB = 36 KiB: refused at 34 KiB, read at 37 KiB.
  const a = await read(f, { limits: { maxDecodedBytes: 34 * 1024 } });
  const b = await read(f, { limits: { maxDecodedBytes: 37 * 1024 } });
  return { ok: !a.ok && a.error === 'too-much-data' && b.ok, detail: [a.error, b.ok] };
});
await attempt('7s: the group buffers count in the memory budget, one per depth', async () => {
  const f = nested(2, 32, 1);
  // frame 4 KiB + cel 256 B + 2 buffers of 4 KiB = 12,544 B.
  const a = await read(f, { limits: { maxDecodedBytes: 12543 } });
  const b = await read(f, { limits: { maxDecodedBytes: 12544 } });
  return { ok: !a.ok && a.error === 'too-much-data' && b.ok, detail: [a.error, b.ok] };
});
await attempt('7y: the work cap counts group areas: the 2-group case costs 64 + 2 x 2 x 64 = 320 to draw, plus 4096 for its one compressed cel; refused at 4415', async () => {
  const f = nested(2, 32, 1);
  const a = await read(f, { limits: { maxWorkPixels: 4415 } });
  const b = await read(f, { limits: { maxWorkPixels: 4416 } });
  return { ok: !a.ok && a.error === 'too-complex' && b.ok, detail: [a.error, b.ok] };
});
await attempt('7z: a group with nothing to draw costs no buffer and no work', async () => {
  const f = aseFile({ w: 32, h: 32, flags: 1 | 2, frames: [frameBytes([layerChunk({ name: 'empty', type: 1 }), layerChunk({ name: 'inside', level: 1 }), layerChunk({ name: 'art' }), celChunk({ layer: 2, w: 8, h: 8, px: rgba(8, 8, () => BLUE) })])] });
  const st = {};
  // frame 4 KiB + cel 256 B, and no group buffer.
  const r = await read(f, { limits: { maxDecodedBytes: 4096 + 256 }, stats: st });
  return { ok: r.ok && st.plannedWork === 64, detail: r.ok ? st : r.error };
});
await attempt('7aa: a group whose layers cover different areas draws both and counts their union (R2-L1)', async () => {
  const layers = [layerChunk({ name: 'g', type: 1, opacity: 255 }), layerChunk({ name: 'a', level: 1 }), layerChunk({ name: 'b', level: 1 })];
  const cels = [celChunk({ layer: 1, x: 0, y: 0, w: 2, h: 2, px: rgba(2, 2, () => RED) }), celChunk({ layer: 2, x: 6, y: 5, w: 2, h: 3, px: rgba(2, 3, () => BLUE) })];
  const st = {};
  const r = await read(aseFile({ w: 8, h: 8, flags: 1 | 2, frames: [frameBytes([...layers, ...cels])] }), { stats: st });
  // cels 4 + 6; the union is 8 by 8, cleared and laid down: 2 x 64.
  const f = r.ok && r.sprite.frames[0];
  return { ok: !!f && same(px(f, 8, 1, 1), RED) && same(px(f, 8, 7, 7), BLUE) && same(px(f, 8, 4, 4), CLEAR) && st.plannedWork === 10 + 128 && st.drawnPixels === st.plannedWork, detail: { st, e: r.error } };
});
await attempt('7ab: limits of 0 or below are ignored, so a good file still reads (R2-L1)', async () => {
  const f = aseFile({ w: 4, h: 4, frames: [frameBytes([layerChunk(), celChunk({ w: 2, h: 2, px: red2 })])] });
  const tries = [{ maxSide: 0 }, { maxFrames: -1 }, { maxDecodedBytes: 0 }, { maxWorkPixels: -100 }, { maxFileBytes: 0 }, { maxLayers: 0 }, { maxChunks: 0 }, { maxCelSide: 0 }];
  const got = [];
  for (const limits of tries) got.push((await read(f, { limits })).ok);
  return { ok: got.every(Boolean), detail: got };
});
await attempt('7ac: each compressed cel costs 4096 of work to start, so 65,280 tiny compressed cels are refused before inflating (REV -129)', async () => {
  const NL = 255;
  const z = deflateSync(Buffer.from(BLUE));
  const layers = Array.from({ length: NL }, (_, i) => layerChunk({ name: `L${i}` }));
  const cels = Array.from({ length: NL }, (_, i) => celChunk({ layer: i, w: 1, h: 1, zlib: z }));
  const fr = [frameBytes([...layers, ...cels])];
  for (let k = 1; k < 256; k++) fr.push(frameBytes(cels));
  let calls = 0; const st = {};
  const t = Date.now(); const r = await read(aseFile({ w: 1, h: 1, frames: fr }), { stats: st, inflate: async (d, n) => { calls++; return R.inflateZlib(d, n); } });
  return { ok: R.INFLATE_CEL_WORK === 4096 && !r.ok && r.error === 'too-complex' && calls === 0 && st.inflateWork === 65280 * 4096 && Date.now() - t < 1500, detail: [r.error, calls, st, Date.now() - t] };
});
await attempt('7t: 255 full-canvas layers over 256 linked frames (8.6 billion blends) are refused before inflating (H3)', async () => {
  const Wd = 512, Hd = 256, NL = 255;
  const z = deflateSync(Buffer.alloc(Wd * Hd * 4, 7));
  const layers = Array.from({ length: NL }, (_, i) => layerChunk({ name: `L${i}` }));
  const fr = [frameBytes([...layers, ...Array.from({ length: NL }, (_, i) => celChunk({ layer: i, w: Wd, h: Hd, zlib: z }))])];
  const links = Array.from({ length: NL }, (_, i) => celChunk({ layer: i, kind: 1, link: 0 }));
  for (let k = 1; k < 256; k++) fr.push(frameBytes(links));
  const file = aseFile({ w: Wd, h: Hd, frames: fr });
  let calls = 0;
  const t = Date.now(); const r = await read(file, { inflate: async (d, n) => { calls++; return R.inflateZlib(d, n); } });
  return { ok: !r.ok && r.error === 'too-complex' && calls === 0 && Date.now() - t < 1500, detail: [r.error, calls, Date.now() - t] };
});
await attempt('7u: more than 256 tags is refused (too-complex)', async () => {
  const tags = Array.from({ length: 257 }, (_, i) => ({ from: 0, to: 0, name: `t${i}` }));
  const r = await read(aseFile({ w: 1, h: 1, frames: [frameBytes([layerChunk(), tagsChunk(tags)])] }));
  return { ok: !r.ok && r.error === 'too-complex', detail: r.error };
});
await attempt('7v: a limit given as NaN, undefined, 0, negative or text leaves that cap as it was (AUDIT -116, L3)', async () => {
  const wide = aseFile({ w: 1025, h: 1, frames: [frameBytes([layerChunk()])] });
  const many = aseFile({ w: 1, h: 1, frames: Array.from({ length: 257 }, () => frameBytes([])) });
  const bad = [NaN, undefined, 0, -5, '9999', Infinity];
  const got = [];
  for (const v of bad) {
    got.push((await read(wide, { limits: { maxSide: v } })).error);
    got.push((await read(many, { limits: { maxFrames: v } })).error);
  }
  return { ok: got.every((e, i) => e === (i % 2 === 0 ? 'too-large-canvas' : 'too-many-frames')), detail: got };
});
await attempt('7w: the inflater feeds 16 KiB slices and stops feeding once the output passes the size (AUDIT -116, M2)', async () => {
  const Real = globalThis.DecompressionStream;
  let written = 0, biggest = 0;
  class Counting {
    constructor(fmt) {
      const ds = new Real(fmt); const w = ds.writable.getWriter();
      this.readable = ds.readable;
      this.writable = new WritableStream({ write: async (c) => { written += c.length; biggest = Math.max(biggest, c.length); await w.write(c); }, close: () => w.close(), abort: (e) => w.abort(e) });
    }
  }
  const bomb = deflateSync(Buffer.alloc(256 * 1024 * 1024));
  globalThis.DecompressionStream = Counting;
  let out;
  try { out = await R.inflateZlib(new Uint8Array(bomb), 4); } finally { globalThis.DecompressionStream = Real; }
  // Node's stream takes up to four slices before it waits for a read; the bomb is sixteen.
  return { ok: out === null && R.INFLATE_SLICE === 16384 && biggest <= 16384 && written <= 4 * 16384 && bomb.length > 12 * 16384, detail: { written, biggest, total: bomb.length } };
});
await attempt('7x: a cel whose compressed stream spans many slices reads back exactly', async () => {
  let x = 2463534242; const next = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x; };
  const noise = rgba(128, 128, () => { const v = next(); return [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, 255]; });
  const z = deflateSync(Buffer.from(noise));
  const r = await read(aseFile({ w: 128, h: 128, frames: [frameBytes([layerChunk(), celChunk({ w: 128, h: 128, zlib: z })])] }));
  return { ok: z.length > 3 * 16384 && r.ok && same(Array.from(r.sprite.frames[0].pixels), Array.from(noise)), detail: { zlen: z.length, ok: r.ok } };
});

// ---------------------------------------------------------------------------
// 8. Our own writer's files read back exactly (src/lib/asepriteWriter.ts).
function frame(w, h, seed) { return rgba(w, h, (x, y) => ((x + y + seed) % 3 === 0 ? CLEAR : [(x * 40 + seed * 9) & 255, (y * 50) & 255, (seed * 70) & 255, 255])); }
let writerFile = null;
if (W) {
  const S = 16;
  const frames = [frame(S, S, 1), frame(S, S, 2), frame(S, S, 2), new Uint8Array(S * S * 4), frame(S, S, 5)];
  const doc = { width: S, height: S, frames: frames.map((p, i) => ({ pixels: p, durationMs: 40 + i * 10 })), tags: [{ name: 'idle', from: 0, to: 1 }, { name: 'hit', from: 2, to: 4, direction: 'pingpong', repeat: 1 }] };
  writerFile = await W.encodeAseprite(doc);
  await attempt('8a: the writer\'s file reads back: every frame\'s pixels and duration, linked and empty frames included', async () => {
    const r = await read(writerFile);
    const ok = r.ok && r.sprite.frames.length === 5 && r.sprite.frames.every((f, i) => f.durationMs === 40 + i * 10 && same(Array.from(f.pixels), Array.from(frames[i])));
    return { ok, detail: r.ok ? r.sprite.frames.map((f) => f.durationMs) : r };
  });
  await attempt('8b: the writer\'s tags read back with direction and repeat', async () => {
    const r = await read(writerFile);
    return { ok: r.ok && same(r.sprite.tags, [{ name: 'idle', from: 0, to: 1, direction: 'forward', repeat: 0 }, { name: 'hit', from: 2, to: 4, direction: 'pingpong', repeat: 1 }]), detail: r.ok ? r.sprite.tags : r };
  });
  const stored = await W.encodeAseprite(doc, async (raw) => W.zlibStored(raw));
  await attempt('8c: the writer\'s stored (uncompressed) zlib reads back too', async () => {
    const r = await read(stored);
    return r.ok && same(Array.from(r.sprite.frames[4].pixels), Array.from(frames[4]));
  });
}

// ---------------------------------------------------------------------------
// 9. A truncation and bit-flip pass: never a throw, always a result.
const fixtures = [
  writerFile,
  aseFile({ w: 3, h: 2, depth: 8, transparent: 0, frames: [frameBytes([paletteChunk([[0, 0, 0], [1, 2, 3], [4, 5, 6, 7]]), layerChunk({ name: 'a' }), layerChunk({ name: 'g', type: 1, opacity: 90 }), layerChunk({ name: 'k', level: 1, blend: 2 }), celChunk({ w: 3, h: 2, px: new Uint8Array([0, 1, 2, 2, 1, 0]) }), celChunk({ layer: 2, kind: 0, w: 1, h: 1, px: new Uint8Array([1]) }), tagsChunk([{ from: 0, to: 1, name: 't' }])]), frameBytes([celChunk({ kind: 1, link: 0 })])], flags: 3 }),
  aseFile({ w: 2, h: 1, depth: 16, frames: [frameBytes([layerChunk(), celChunk({ w: 2, h: 1, px: new Uint8Array([9, 255, 8, 100]) })])] }),
].filter(Boolean);
await attempt('9a: every prefix of every fixture gives a result (ok or an error code), never a throw', async () => {
  let n = 0; const bad = [];
  for (const f of fixtures) {
    for (let len = 0; len < f.length; len += Math.max(1, Math.floor(f.length / 300))) {
      n++;
      try { const r = await read(f.subarray(0, len)); if (!r || (r.ok !== true && typeof r.error !== 'string')) bad.push(len); } catch (e) { bad.push([len, String(e).slice(0, 80)]); }
    }
  }
  return { ok: typeof R.readAseprite === 'function' && n > 300 && bad.length === 0, detail: { n, bad: bad.slice(0, 5) } };
});
await attempt('9b: 3,000 single-bit flips across the fixtures give a result, never a throw, each in under 200 ms', async () => {
  let seed = 12345; const rnd = () => { seed = (seed * 1103515245 + 12345) >>> 0; return seed; };
  let n = 0; const bad = []; let slowest = 0;
  for (let k = 0; k < 3000; k++) {
    const f = fixtures[k % fixtures.length].slice();
    const at = rnd() % f.length; f[at] ^= 1 << (rnd() % 8);
    const t = Date.now();
    try { const r = await read(f); n++; if (!r || (r.ok !== true && typeof r.error !== 'string')) bad.push(at); } catch (e) { bad.push([at, String(e).slice(0, 80)]); }
    slowest = Math.max(slowest, Date.now() - t);
  }
  return { ok: typeof R.readAseprite === 'function' && bad.length === 0 && slowest < 200, detail: { n, slowest, bad: bad.slice(0, 5) } };
});
await attempt('9c: a successful read always gives frames of exactly width by height by 4 bytes', async () => {
  let seed = 999; const rnd = () => { seed = (seed * 1103515245 + 12345) >>> 0; return seed; };
  const wrong = [];
  for (let k = 0; k < 600; k++) {
    const f = fixtures[k % fixtures.length].slice();
    f[rnd() % f.length] ^= 1 << (rnd() % 8);
    const r = await read(f);
    if (r.ok && !r.sprite.frames.every((fr) => fr.pixels.length === r.sprite.width * r.sprite.height * 4)) wrong.push(k);
  }
  return { ok: typeof R.readAseprite === 'function' && wrong.length === 0, detail: wrong.slice(0, 5) };
});

// ---------------------------------------------------------------------------
// 10. Size and time at the caps: 256 frames of 256 by 256 read within 3 s.
await attempt('10a: 256 frames of 256 by 256, one compressed cel each, read within 3 s', async () => {
  const S = 256;
  const pxs = rgba(S, S, (x, y) => [(x >> 4) * 16, (y >> 4) * 16, ((x ^ y) >> 5) * 32, 255]);
  const z = deflateSync(Buffer.from(pxs));
  const fr = [frameBytes([layerChunk(), celChunk({ w: S, h: S, zlib: z })])];
  for (let i = 1; i < 256; i++) fr.push(frameBytes([celChunk({ w: S, h: S, zlib: z })]));
  const t = Date.now(); const r = await read(aseFile({ w: S, h: S, frames: fr })); const ms = Date.now() - t;
  return { ok: r.ok && r.sprite.frames.length === 256 && ms < 3000, detail: { ok: r.ok, error: r.error, ms } };
});

// 10b's time is the best of two runs, with headroom for a loaded 2-core
// machine (AUDIT sweep 647c9324, L5: 3.3 s beside a build, 1.1 to 1.5 s idle).
await attempt('10b: a large ordinary file stays inside the work cap: 64 frames of 256 square, 8 full layers, in under 6 s (best of two)', async () => {
  const S = 256, NL = 8;
  const pxs = rgba(S, S, (x, y) => [(x >> 4) * 16, (y >> 4) * 16, 0, (x + y) % 2 ? 255 : 128]);
  const z = deflateSync(Buffer.from(pxs));
  const layers = Array.from({ length: NL }, (_, i) => layerChunk({ name: `L${i}` }));
  const cels = Array.from({ length: NL }, (_, i) => celChunk({ layer: i, w: S, h: S, zlib: z }));
  const fr = [frameBytes([...layers, ...cels])];
  for (let i = 1; i < 64; i++) fr.push(frameBytes(cels));
  const file = aseFile({ w: S, h: S, frames: fr });
  let ms = Infinity, r = null;
  for (let i = 0; i < 2; i++) { const t = Date.now(); r = await read(file); ms = Math.min(ms, Date.now() - t); }
  return { ok: r.ok && r.sprite.frames.length === 64 && ms < 6000, detail: { ok: r.ok, error: r.error, ms } };
});

// ---------------------------------------------------------------------------
// 12. Files saved in Aseprite by other people (CC0; scripts/fixtures/
//     aseprite-cc0/LICENCES.md). Each reads with its size, frames and tags,
//     and its frames hash as they did when 796 of 796 matched the PNG frames
//     Aseprite exported in the same packs (BUILD-2, Dec 20).
const CC0 = [
  ['pirate-bomb-1-player-bomb-guy.aseprite', 58, 58, 100, 11, '018560c2b0f3f745'],
  ['pirate-bomb-2-enemy-bold-pirate.aseprite', 63, 67, 88, 10, '165fd01e8d20d3ad'],
  ['pirate-bomb-3-enemy-cucumber.aseprite', 64, 68, 98, 11, '8194a87ca349ea98'],
  ['pirate-bomb-4-enemy-big-guy.aseprite', 77, 74, 129, 14, '0d18f679a8d7679f'],
  ['pirate-bomb-5-enemy-captain.aseprite', 80, 72, 93, 11, '57f4501f48bbba4d'],
  ['pirate-bomb-6-enemy-whale.aseprite', 68, 46, 106, 11, '6b2634127ebad24c'],
  ['pirate-bomb-7-objects.aseprite', 176, 160, 158, 40, 'a2cd0cc92b26bd9a'],
  ['pirate-bomb-8-tile-sets.aseprite', 640, 640, 1, 0, '66e7cc72fb36fc4d'],
  ['pixel-art-key-blue.aseprite', 32, 32, 12, 0, '3975f3832f0763e7'],
  ['pixel-art-key-white.aseprite', 32, 32, 12, 0, '5d231ec636ea81a0'],
];
const { createHash } = await import('node:crypto');
for (const [file, w, h, frames, tags, hash] of CC0) {
  await attempt(`12: ${file} reads as ${w} by ${h}, ${frames} frames, ${tags} tags, frames as matched`, async () => {
    const rel = `scripts/fixtures/aseprite-cc0/${file}`;
    if (!has(rel)) return { ok: false, detail: 'missing' };
    const r = await read(new Uint8Array(fs.readFileSync(path.join(ROOT, rel))));
    if (!r.ok) return { ok: false, detail: r.error };
    const hh = createHash('sha256'); for (const fr of r.sprite.frames) { hh.update(fr.pixels); hh.update(String(fr.durationMs)); }
    const got = [r.sprite.width, r.sprite.height, r.sprite.frames.length, r.sprite.tags.length, hh.digest('hex').slice(0, 16)];
    return { ok: same(got, [w, h, frames, tags, hash]) && r.sprite.notes.length === 0, detail: got };
  });
}
await attempt('12z: the fixture folder holds the ten files and LICENCES.md naming CC0 and both pages', () => {
  const d = path.join(ROOT, 'scripts/fixtures/aseprite-cc0');
  const files = fs.existsSync(d) ? fs.readdirSync(d).sort() : [];
  const lic = files.includes('LICENCES.md') ? fs.readFileSync(path.join(d, 'LICENCES.md'), 'utf8') : '';
  return { ok: same(files, [...CC0.map((c) => c[0]), 'LICENCES.md'].sort()) && /CC0 1\.0/.test(lic) && lic.includes('https://pixelfrog-assets.itch.io/pirate-bomb') && lic.includes('https://drxwat.itch.io/pixel-art-key') && !lic.includes(String.fromCharCode(0x2014)), detail: files };
});

// ---------------------------------------------------------------------------
// 13. Layers L4 (HQ 2026-12-23-061): a read with `layers` keeps every
//     layer's cels; each layer gives its lock, parent and User Data text.
function userDataChunk({ text = null, color = null, flags = null } = {}) {
  const o = new Out().u32(flags ?? ((text !== null ? 1 : 0) | (color ? 2 : 0)));
  if (text !== null) o.str(text);
  if (color) o.bytes(color);
  return chunk(0x2020, o.done());
}
await attempt('13a: without layers the sprite has no cels, and the flattened frames are as before', async () => {
  const f = aseFile({ w: 2, h: 2, frames: [frameBytes([layerChunk({ name: 'A' }), celChunk({ w: 2, h: 2, px: red2 })])] });
  const r = await read(f);
  return { ok: r.ok && r.sprite.cels === undefined && same(Array.from(r.sprite.frames[0].pixels), Array.from(red2)), detail: r.ok ? Object.keys(r.sprite) : r };
});
await attempt('13b: every layer\'s cel comes back whole, at its place, hidden and reference layers included', async () => {
  const blue1 = rgba(1, 1, () => BLUE);
  const f = aseFile({ w: 3, h: 3, frames: [frameBytes([
    layerChunk({ name: 'Shown', flags: 3 }), layerChunk({ name: 'Hidden', flags: 2 }), layerChunk({ name: 'Ref', flags: 1 | 2 | 64 }),
    celChunk({ layer: 0, x: -1, y: 0, w: 2, h: 2, px: red2 }), celChunk({ layer: 1, x: 2, y: 2, w: 1, h: 1, px: blue1, kind: 0 }), celChunk({ layer: 2, x: 0, y: 0, w: 2, h: 2, px: red2, opacity: 128 }),
  ])] });
  const r = await read(f, { layers: true });
  if (!r.ok) return { ok: false, detail: r };
  const [c0, c1, c2] = r.sprite.cels[0];
  return {
    ok: r.sprite.cels.length === 1 && c0.x === -1 && c0.w === 2 && same(Array.from(c0.image), Array.from(red2))
      && c1.x === 2 && c1.y === 2 && same(Array.from(c1.image), BLUE) && c2.opacity === 128 && c0.image instanceof Uint8ClampedArray
      && r.sprite.layers[1].visible === false && r.sprite.layers[2].reference === true,
    detail: r.sprite.cels[0].map((c) => c && [c.x, c.y, c.w, c.h, c.opacity]),
  };
});
await attempt('13c: a raw cel\'s image is copied out of the file, never a view of the input bytes', async () => {
  const f = aseFile({ w: 1, h: 1, frames: [frameBytes([layerChunk(), celChunk({ w: 1, h: 1, px: new Uint8Array(RED), kind: 0 })])] });
  const r = await read(f, { layers: true });
  const img = r.ok && r.sprite.cels[0][0].image;
  return { ok: !!img && img.buffer !== f.buffer && img.byteLength === 4, detail: img && img.byteLength };
});
await attempt('13d: a linked cel shares its source\'s image and source id, at its own place and opacity', async () => {
  const f = aseFile({ w: 4, h: 4, frames: [
    frameBytes([layerChunk(), celChunk({ x: 0, y: 0, w: 2, h: 2, px: red2 })]),
    frameBytes([celChunk({ kind: 1, link: 0, x: 2, y: 1, opacity: 200 })]),
  ] });
  const r = await read(f, { layers: true });
  if (!r.ok) return { ok: false, detail: r };
  const a = r.sprite.cels[0][0], b = r.sprite.cels[1][0];
  return { ok: a.image === b.image && a.source === b.source && b.x === 2 && b.y === 1 && b.opacity === 200 && b.w === 2, detail: [a.source, b.source, b.x, b.y] };
});
await attempt('13e: a broken link, and a group, give null, even a group a cel names', async () => {
  const f = aseFile({ w: 2, h: 2, frames: [frameBytes([layerChunk({ name: 'G', type: 1 }), layerChunk({ name: 'L', level: 1 }), celChunk({ layer: 1, kind: 1, link: 3 }), celChunk({ layer: 0, w: 2, h: 2, px: red2 })])] });
  const r = await read(f, { layers: true });
  return { ok: r.ok && r.sprite.cels[0][0] === null && r.sprite.cels[0][1] === null && r.sprite.layers[1].parent === 0 && r.sprite.layers[0].parent === -1, detail: r.ok ? r.sprite.cels[0] : r };
});
await attempt('13f: an indexed cel converts whole through its frame\'s palette; the transparent index stays clear except on a background layer', async () => {
  const idx = new Uint8Array([0, 1, 2, 1]);
  const f = aseFile({ w: 2, h: 2, depth: 8, transparent: 0, frames: [frameBytes([
    paletteChunk([[9, 9, 9], [255, 0, 0], [0, 0, 255]]), layerChunk({ name: 'Bg', flags: 1 | 2 | 8 }), layerChunk({ name: 'Top' }),
    celChunk({ layer: 0, w: 2, h: 2, px: idx }), celChunk({ layer: 1, w: 2, h: 2, px: idx }),
  ])] });
  const r = await read(f, { layers: true });
  if (!r.ok) return { ok: false, detail: r };
  const bg = Array.from(r.sprite.cels[0][0].image), top = Array.from(r.sprite.cels[0][1].image);
  return { ok: same(bg.slice(0, 4), [9, 9, 9, 255]) && same(top.slice(0, 4), CLEAR) && same(top.slice(4, 8), RED) && same(top.slice(8, 12), BLUE), detail: [bg.slice(0, 4), top.slice(0, 12)] };
});
await attempt('13g: a grayscale cel converts whole', async () => {
  const f = aseFile({ w: 1, h: 2, depth: 16, frames: [frameBytes([layerChunk(), celChunk({ w: 1, h: 2, px: new Uint8Array([200, 255, 50, 0]) })])] });
  const r = await read(f, { layers: true });
  return { ok: r.ok && same(Array.from(r.sprite.cels[0][0].image), [200, 200, 200, 255, 50, 50, 50, 0]), detail: r.ok ? Array.from(r.sprite.cels[0][0].image) : r };
});
await attempt('13h: a layer\'s User Data text comes back; one after another chunk, a tag\'s, or with no text does not', async () => {
  const f = aseFile({ w: 2, h: 2, frames: [frameBytes([
    layerChunk({ name: 'Eq' }), userDataChunk({ text: 'spritebrew:equipment' }),
    layerChunk({ name: 'Plain' }), userDataChunk({ color: [1, 2, 3, 4] }),
    layerChunk({ name: 'Late' }), celChunk({ layer: 2, w: 2, h: 2, px: red2 }), userDataChunk({ text: 'cel text' }),
    tagsChunk([{ name: 'T', from: 0, to: 0 }]), userDataChunk({ text: 'tag text' }),
  ])] });
  const r = await read(f, { layers: true });
  if (!r.ok) return { ok: false, detail: r };
  const u = r.sprite.layers.map((l) => l.userData);
  return { ok: same(u, ['spritebrew:equipment', undefined, undefined]) && r.sprite.tags.length === 1, detail: u };
});
await attempt('13i: a short or damaged User Data chunk after a layer is skipped, as before L4, never a refusal', async () => {
  const short = chunk(0x2020, new Out().u16(1).done());
  const lying = chunk(0x2020, new Out().u32(1).u16(500).bytes([65, 66]).done());
  const f = aseFile({ w: 2, h: 2, frames: [frameBytes([layerChunk({ name: 'A' }), short, layerChunk({ name: 'B' }), lying, celChunk({ layer: 0, w: 2, h: 2, px: red2 })])] });
  const r = await read(f, { layers: true });
  return { ok: r.ok && r.sprite.layers.every((l) => l.userData === undefined) && r.sprite.layers.length === 2, detail: r.ok ? r.sprite.layers.map((l) => l.userData) : r };
});
await attempt('13o: as in Aseprite\'s decoder, User Data reaches the last layer across other chunks and frames until a cel or tags, and a later one replaces it', async () => {
  const f = aseFile({ w: 2, h: 2, frames: [
    frameBytes([layerChunk({ name: 'A' }), paletteChunk([[1, 2, 3]]), userDataChunk({ text: 'first' }), userDataChunk({ text: 'second' }), layerChunk({ name: 'B' })]),
    frameBytes([userDataChunk({ text: 'next frame' }), celChunk({ layer: 0, w: 2, h: 2, px: red2 }), userDataChunk({ text: 'for the cel' }), layerChunk({ name: 'C' }), userDataChunk({ text: 'gone' }), userDataChunk({ color: [1, 2, 3, 4] })]),
  ] });
  const r = await read(f, { layers: true });
  return { ok: r.ok && same(r.sprite.layers.map((l) => l.userData), ['second', 'next frame', undefined]), detail: r.ok ? r.sprite.layers.map((l) => l.userData) : r };
});
await attempt('13p: slices are counted (the editor\'s download names them); none leaves no field', async () => {
  const sl = chunk(0x2022, new Out().u32(1).u32(0).u32(0).str('Hit').u32(0).u32(0).u32(0).u32(4).u32(4).done());
  const a = await read(aseFile({ w: 2, h: 2, frames: [frameBytes([layerChunk(), sl, sl])] }));
  const b = await read(aseFile({ w: 2, h: 2, frames: [frameBytes([layerChunk()])] }));
  return { ok: a.ok && a.sprite.slices === 2 && b.ok && b.sprite.slices === undefined && !('slices' in b.sprite), detail: [a.ok && a.sprite.slices, b.ok && b.sprite.slices] };
});
await attempt('13q: a tag\'s color: the older one in the tag, replaced by its User Data color; black reads as none', async () => {
  const f = aseFile({ w: 2, h: 2, frames: [frameBytes([layerChunk(), tagsChunk([{ name: 'Old', from: 0, to: 0, color: [9, 8, 7] }, { name: 'New', from: 0, to: 0, color: [1, 1, 1] }, { name: 'None', from: 0, to: 0 }]), userDataChunk({}), userDataChunk({ color: [200, 100, 50, 255] }), userDataChunk({})])] });
  const r = await read(f);
  const c = r.ok && r.sprite.tags.map((t) => t.color ?? null);
  return { ok: same(c, [[9, 8, 7], [200, 100, 50], null]) && r.sprite.userDataNotes === undefined, detail: [c, r.ok && r.sprite.userDataNotes] };
});
await attempt('13r: User Data the editor does not keep is noted by where it sits: on the sprite, a cel, a layer (not a mark), a layer\'s color, a tag\'s text; marks and tag colors are not', async () => {
  const notes = async (chunks) => { const r = await read(aseFile({ w: 2, h: 2, frames: [frameBytes(chunks)] })); return r.ok ? (r.sprite.userDataNotes ?? []).join() || false : r; };
  const cel = celChunk({ layer: 0, w: 2, h: 2, px: red2 });
  const got = [
    await notes([userDataChunk({ text: 'sprite note' }), layerChunk()]),
    await notes([layerChunk(), cel, userDataChunk({ text: 'cel note' })]),
    await notes([layerChunk(), userDataChunk({ text: 'layer note' })]),
    await notes([layerChunk(), userDataChunk({ color: [1, 2, 3, 255] })]),
    await notes([layerChunk(), tagsChunk([{ name: 'T', from: 0, to: 0 }]), userDataChunk({ text: 'tag note' })]),
    await notes([layerChunk(), userDataChunk({ text: 'spritebrew:equipment' })]),
    await notes([layerChunk(), tagsChunk([{ name: 'T', from: 0, to: 0 }]), userDataChunk({ color: [1, 2, 3, 255] })]),
    await notes([layerChunk(), userDataChunk({})]),
  ];
  const both = await notes([userDataChunk({ text: 'sprite note' }), layerChunk(), cel, userDataChunk({ text: 'cel note' }), layerChunk(), userDataChunk({ text: 'layer note' })]);
  return { ok: same(got, ['sprite', 'cels', 'layers', 'layers', 'tags', false, false, false]) && both === 'layers,cels,sprite', detail: [got, both] };
});
await attempt('13s: the header\'s pixel ratio, when not 1:1', async () => {
  const mk = (w, h) => { const f = aseFile({ w: 2, h: 2, frames: [frameBytes([layerChunk()])] }); f[34] = w; f[35] = h; return f; };
  const a = await read(mk(2, 1)), b = await read(mk(1, 1)), c = await read(mk(0, 0)), d = await read(mk(3, 3));
  return { ok: same(a.sprite.pixelRatio, [2, 1]) && b.sprite.pixelRatio === undefined && c.sprite.pixelRatio === undefined && d.sprite.pixelRatio === undefined, detail: [a.sprite.pixelRatio, b.sprite.pixelRatio, c.sprite.pixelRatio] };
});
await attempt('13j: the lock is Aseprite\'s editable flag, on the layer and every group above it', async () => {
  const f = aseFile({ w: 2, h: 2, frames: [frameBytes([
    layerChunk({ name: 'Free', flags: 3 }), layerChunk({ name: 'Locked', flags: 1 }),
    layerChunk({ name: 'G', type: 1, flags: 1 }), layerChunk({ name: 'InLockedGroup', flags: 3, level: 1 }),
  ])] });
  const r = await read(f, { layers: true });
  return { ok: r.ok && same(r.sprite.layers.map((l) => l.editable), [true, false, false, false]), detail: r.ok ? r.sprite.layers.map((l) => l.editable) : r };
});
await attempt('13k: a group\'s blend and opacity read as Normal and full unless groups are drawn on their own (header flag 2)', async () => {
  const layersOf = (flags) => aseFile({ w: 2, h: 2, flags, frames: [frameBytes([layerChunk({ name: 'G', type: 1, opacity: 0, blend: 3 }), layerChunk({ name: 'L', level: 1, opacity: 100, blend: 2 })])] });
  const a = await read(layersOf(1), { layers: true }), b = await read(layersOf(3), { layers: true });
  const g = (r) => r.ok && [r.sprite.layers[0].blend, r.sprite.layers[0].opacity, r.sprite.layers[1].blend, r.sprite.layers[1].opacity];
  return { ok: same(g(a), [0, 255, 2, 100]) && same(g(b), [3, 0, 2, 100]), detail: [g(a), g(b)] };
});
await attempt('13l: the images kept count toward the memory cap before anything is inflated', async () => {
  // Two layers of one 64 by 64 raw cel at 32 bpp: 16 KiB each as raw data,
  // and 16 KiB more each once copied for layers.
  const big = rgba(64, 64, () => RED);
  const f = aseFile({ w: 64, h: 64, frames: [frameBytes([layerChunk({ name: 'A' }), layerChunk({ name: 'B' }), celChunk({ layer: 0, w: 64, h: 64, px: big, kind: 0 }), celChunk({ layer: 1, w: 64, h: 64, px: big, kind: 0 })])] });
  const frame = 64 * 64 * 4, cel = 64 * 64 * 4;
  const flatOnly = frame + 2 * cel;
  const withLayers = flatOnly + 2 * cel;
  const a = await read(f, { limits: { maxDecodedBytes: flatOnly } });
  const b = await read(f, { layers: true, limits: { maxDecodedBytes: flatOnly } });
  const c = await read(f, { layers: true, limits: { maxDecodedBytes: withLayers } });
  return { ok: a.ok && !b.ok && b.error === 'too-much-data' && c.ok, detail: [a.ok, b.error, c.ok] };
});
await attempt('13m: an indexed file\'s conversions for layers count too, once per image and palette', async () => {
  const idx = new Uint8Array(32 * 32).fill(1);
  const mk = () => aseFile({ w: 32, h: 32, depth: 8, frames: [
    frameBytes([paletteChunk([[0, 0, 0], [255, 0, 0]]), layerChunk({ name: 'A' }), celChunk({ w: 32, h: 32, px: idx })]),
    frameBytes([celChunk({ kind: 1, link: 0 })]),
  ] });
  const s1 = { plannedWork: 0, inflateWork: 0, drawnPixels: 0, convertedPixels: 0 };
  const s2 = { plannedWork: 0, inflateWork: 0, drawnPixels: 0, convertedPixels: 0 };
  await read(mk(), { stats: s1 });
  await read(mk(), { layers: true, stats: s2 });
  return { ok: s2.plannedWork - s1.plannedWork === 32 * 32, detail: [s1.plannedWork, s2.plannedWork] };
});
await attempt('13n: the ten CC0 files read with layers: one cel per frame each, and the flattened frames unchanged', async () => {
  const bad = [];
  for (const [file, , , frames, , hash] of CC0) {
    const r = await read(new Uint8Array(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/aseprite-cc0', file))), { layers: true });
    if (!r.ok) { bad.push([file, r.error]); continue; }
    const hh = createHash('sha256'); for (const fr of r.sprite.frames) { hh.update(fr.pixels); hh.update(String(fr.durationMs)); }
    if (hh.digest('hex').slice(0, 16) !== hash || r.sprite.cels.length !== frames || r.sprite.layers.some((l) => typeof l.editable !== 'boolean')) bad.push(file);
  }
  return { ok: bad.length === 0, detail: bad };
});

// ---------------------------------------------------------------------------
// 11. Hygiene.
await attempt('11a: no em dash in the new files', () => {
  const dash = String.fromCharCode(0x2014);
  const files = ['src/lib/asepriteReader.ts', 'src/lib/compositor.ts', 'scripts/aseprite-reader-test.mjs'];
  return { ok: files.every((f) => has(f) && !fs.readFileSync(path.join(ROOT, f), 'utf8').includes(dash)), detail: files.filter((f) => !has(f)) };
});
await attempt('11b: the reader and compositor are pure: no React, no DOM, no fetch', () => {
  const files = ['src/lib/asepriteReader.ts', 'src/lib/compositor.ts'];
  const src = files.filter(has).map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
  return files.every(has) && !/from 'react'|document\.|window\.|fetch\(|localStorage/.test(src);
});

console.log(`\n${failed === 0 ? 'all passed' : `${failed} failed`}`);
process.exit(failed === 0 ? 0 : 1);
