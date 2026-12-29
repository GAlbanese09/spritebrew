// scripts/aseprite-layers-test.mjs
//
// Offline tests for src/lib/asepriteLayers.ts, Layers L4's file part (BUILD-2;
// HQ 2026-12-23-061; specs/layers-l3-l4-words.md part 2, draft 2 5ab55837):
// an .aseprite file's layers in the editor's shape, the editor's layers as
// a document for the writer, the Worker's layered answer and the page's
// check of it (src/lib/asepriteImportClient.ts). Files are made by a small
// encoder written here from Aseprite's spec, with Node's zlib, and by our
// writer; the reader reads them. Covers the roles from SpriteBrew's marks,
// equipment rebuilt or refused, groups as "Group / Layer", the flags groups
// pass down, the notice and its order, the memory refusal, shared cels, a
// round trip through the writer and reader, the ten CC0 files, the answer
// and its check, the download's lines and DESIGN's words.
// Run from the repo root: `node scripts/aseprite-layers-test.mjs`.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { deflateSync } from 'node:zlib';

const ROOT = process.cwd();
const DIR = path.join(ROOT, 'local', '.aseprite-layers-test');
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
  } catch (e) { check(name, false, { threw: String(e && e.message ? e.message : e).slice(0, 300) }); }
}
async function load(rel, name) {
  if (!has(rel)) return {};
  await build({ entryPoints: [path.join(ROOT, rel)], bundle: true, format: 'esm', platform: 'node', outfile: path.join(DIR, `${name}.mjs`), logLevel: 'silent' });
  return import(pathToFileURL(path.join(DIR, `${name}.mjs`)).href);
}
const AL = await load('src/lib/asepriteLayers.ts', 'layers');
const R = await load('src/lib/asepriteReader.ts', 'reader');
const W = await load('src/lib/asepriteWriter.ts', 'writer');
const CL = await load('src/lib/asepriteImportClient.ts', 'client');
const WD = await load('src/lib/asepriteWords.ts', 'words');
const EL = await load('src/lib/editorLayers.ts', 'editorLayers');
check('0: the converter, reader, writer, client and words load', typeof AL.openAsepriteLayers === 'function' && typeof AL.asepriteLayersDocument === 'function' && typeof R.readAseprite === 'function' && typeof W.encodeAsepriteLayers === 'function' && typeof CL.checkLayersReply === 'function' && !!WD.ASE_LAYERS_WORDS);

// ---------------------------------------------------------------------------
// A small encoder from the spec (the reader test has the full one).
class Out {
  constructor() { this.b = []; }
  u8(v) { this.b.push(v & 255); return this; }
  u16(v) { this.u8(v); this.u8(v >> 8); return this; }
  i16(v) { return this.u16(v & 0xffff); }
  u32(v) { this.u16(v & 0xffff); this.u16((v >>> 16) & 0xffff); return this; }
  zeros(n) { for (let i = 0; i < n; i++) this.u8(0); return this; }
  str(s) { const e = new TextEncoder().encode(s); this.u16(e.length); for (const x of e) this.u8(x); return this; }
  bytes(a) { for (const x of a) this.u8(x); return this; }
  done() { return Uint8Array.from(this.b); }
}
const chunk = (type, body) => new Out().u32(6 + body.length).u16(type).bytes(body).done();
const slice = () => chunk(0x2022, new Out().u32(1).u32(0).u32(0).str('Hit').u32(0).i16(0).i16(0).u32(4).u32(4).done());
const layer = ({ name = 'Layer', flags = 3, type = 0, level = 0, blend = 0, opacity = 255 } = {}) => chunk(0x2004, new Out().u16(flags).u16(type).u16(level).u16(0).u16(0).u16(blend).u8(opacity).zeros(3).str(name).done());
const mark = (text) => chunk(0x2020, new Out().u32(1).str(text).done());
const cel = ({ layer: li = 0, x = 0, y = 0, opacity = 255, w = 1, h = 1, px = null, link = null, z = 0 } = {}) => {
  const o = new Out().u16(li).i16(x).i16(y).u8(opacity).u16(link === null ? 2 : 1).i16(z).zeros(5);
  if (link === null) o.u16(w).u16(h).bytes(deflateSync(Buffer.from(px)));
  else o.u16(link);
  return chunk(0x2005, o.done());
};
const tagsChunk = (tags) => { const o = new Out().u16(tags.length).zeros(8); for (const t of tags) o.u16(t.from).u16(t.to).u8(t.dir ?? 0).u16(t.repeat ?? 0).zeros(6).zeros(4).str(t.name); return chunk(0x2018, o.done()); };
const frame = (chunks, duration = 100) => { const n = chunks.reduce((a, c) => a + c.length, 0); const o = new Out().u32(16 + n).u16(0xf1fa).u16(chunks.length).u16(duration).zeros(2).u32(chunks.length); for (const c of chunks) o.bytes(c); return o.done(); };
const aseFile = ({ w, h, flags = 1, frames, colors = 0 }) => { const n = frames.reduce((a, f) => a + f.length, 0); const o = new Out().u32(128 + n).u16(0xa5e0).u16(frames.length).u16(w).u16(h).u16(32).u32(flags).u16(100).u32(0).u32(0).u8(0).zeros(3).u16(colors).u8(1).u8(1).i16(0).i16(0).u16(16).u16(16).zeros(84); for (const f of frames) o.bytes(f); return o.done(); };
const rgba = (w, h, fill) => { const a = new Uint8Array(w * h * 4); for (let i = 0; i < w * h; i++) { const c = fill(i % w, Math.floor(i / w)); if (c) a.set(c, i * 4); } return a; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sameBytes = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const RED = [255, 0, 0, 255], BLUE = [0, 0, 255, 255], GREEN = [0, 255, 0, 255];
const open = async (bytes, name = 'hero.aseprite') => {
  const r = await R.readAseprite(bytes, { layers: true });
  if (!r.ok) return { ok: false, reason: r.error };
  return AL.openAsepriteLayers(r.sprite, name);
};
const pixel = (c, Wd, x, y) => Array.from(c.subarray((y * Wd + x) * 4, (y * Wd + x) * 4 + 4));
const Wd = WD.ASE_LAYERS_WORDS;

// ---------------------------------------------------------------------------
// 1. Layers, names and flags.
await attempt('1a: every normal layer comes in bottom to top, hidden and reference ones too, with visibility and lock', async () => {
  const f = aseFile({ w: 2, h: 2, frames: [frame([layer({ name: 'Body' }), layer({ name: 'Hidden', flags: 2 }), layer({ name: 'Locked', flags: 1 }), layer({ name: 'Guide', flags: 3 | 64 })])] });
  const o = await open(f);
  if (!o.ok) return { ok: false, detail: o };
  const got = o.sprite.layers.map((l) => [l.name, l.visible, l.locked, l.role]);
  return { ok: same(got, [['Body', true, false, 'art'], ['Hidden', false, false, 'art'], ['Locked', true, true, 'art'], ['Guide', true, false, 'reference']]), detail: got };
});
await attempt('1b: a layer in groups is named "Outer / Inner / Layer"; the group\'s eye, lock and reference flag pass down; groups are not layers', async () => {
  const f = aseFile({ w: 2, h: 2, frames: [frame([
    layer({ name: 'Outer', type: 1, flags: 1 }), layer({ name: 'Inner', type: 1, level: 1, flags: 2 }), layer({ name: 'Arm', level: 2 }),
    layer({ name: 'Refs', type: 1, flags: 3 | 64 }), layer({ name: 'Sketch', level: 1 }), layer({ name: 'Top' }),
  ])] });
  const o = await open(f);
  if (!o.ok) return { ok: false, detail: o };
  const got = o.sprite.layers.map((l) => [l.name, l.visible, l.locked, l.role, l.inGroup]);
  return { ok: same(got, [['Outer / Inner / Arm', false, true, 'art', true], ['Refs / Sketch', true, false, 'reference', true], ['Top', true, false, 'art', false]]), detail: got };
});
await attempt('1c: a long path is cut to 64 characters; an empty name is "Layer N"; an empty group is "Group"', async () => {
  const long = 'G'.repeat(50);
  const f = aseFile({ w: 2, h: 2, frames: [frame([layer({ name: long, type: 1 }), layer({ name: 'L'.repeat(30), level: 1 }), layer({ name: '  ' }), layer({ name: '', type: 1 }), layer({ name: 'X', level: 1 })])] });
  const o = await open(f);
  if (!o.ok) return { ok: false, detail: o };
  const n = o.sprite.layers.map((l) => l.name);
  return { ok: n[0].length === 64 && n[0].startsWith(`${long} / L`) && n[1] === 'Layer 2' && n[2] === 'Group / X', detail: n };
});
await attempt('1d: a file of groups only opens on one clear "Layer 1"', async () => {
  const o = await open(aseFile({ w: 2, h: 2, frames: [frame([layer({ name: 'G', type: 1 })]), frame([])] }));
  return { ok: o.ok && o.sprite.layers.length === 1 && o.sprite.layers[0].name === 'Layer 1' && o.sprite.frames.every((fr) => fr.cels.length === 1 && fr.cels[0].every((v) => v === 0)), detail: o.ok ? o.sprite.layers : o };
});

// ---------------------------------------------------------------------------
// 2. Cels.
await attempt('2a: a cel is copied onto a canvas-sized cel at its place, clipped, at full opacity, clear pixels all zero', async () => {
  const img = rgba(3, 2, (x) => (x === 0 ? [9, 9, 9, 0] : x === 1 ? [10, 20, 30, 40] : RED));
  const o = await open(aseFile({ w: 3, h: 3, frames: [frame([layer({ name: 'A', opacity: 100 }), cel({ x: -1, y: 2, w: 3, h: 2, px: img, opacity: 50 })])] }));
  if (!o.ok) return { ok: false, detail: o };
  const c = o.sprite.frames[0].cels[0];
  return { ok: c.length === 36 && same(pixel(c, 3, 0, 2), [10, 20, 30, 40]) && same(pixel(c, 3, 1, 2), RED) && same(pixel(c, 3, 2, 2), [0, 0, 0, 0]) && c.slice(0, 24).every((v) => v === 0), detail: [pixel(c, 3, 0, 2), pixel(c, 3, 1, 2)] };
});
await attempt('2b: a linked cel at the same place shares its source\'s buffer; at another place it gets its own; an empty cel is clear', async () => {
  const f = aseFile({ w: 4, h: 4, frames: [frame([layer({ name: 'A' }), cel({ w: 2, h: 2, px: rgba(2, 2, () => RED) })]), frame([cel({ link: 0 })]), frame([cel({ link: 0, x: 1 })]), frame([])] });
  const o = await open(f);
  if (!o.ok) return { ok: false, detail: o };
  const c = o.sprite.frames.map((fr) => fr.cels[0]);
  return { ok: c[0] === c[1] && c[2] !== c[0] && same(pixel(c[2], 4, 1, 0), RED) && same(pixel(c[2], 4, 0, 0), [0, 0, 0, 0]) && c[3].every((v) => v === 0), detail: [c[0] === c[1], c[2] === c[0]] };
});
await attempt('2c: durations and tags come through', async () => {
  const f = aseFile({ w: 1, h: 1, frames: [frame([layer(), tagsChunk([{ name: 'Walk', from: 0, to: 1, dir: 2, repeat: 3 }])], 80), frame([], 120)] });
  const o = await open(f);
  return { ok: o.ok && same(o.sprite.frames.map((fr) => fr.durationMs), [80, 120]) && same(o.sprite.tags, [{ name: 'Walk', from: 0, to: 1, direction: 'pingpong', repeat: 3 }]) && same(o.sprite.notice.lines, [Wd.tagsKept('Walk')]), detail: o.ok ? [o.sprite.tags, o.sprite.notice.lines] : o };
});
await attempt('2d: the tags line names up to three, then "and N more", after the left-out tags, which it does not name again', async () => {
  const f = aseFile({ w: 1, h: 1, frames: [frame([layer(), tagsChunk([{ name: 'Walk', from: 0, to: 0 }, { name: 'Past', from: 0, to: 9 }, { name: 'Idle', from: 0, to: 0 }, { name: 'Run', from: 0, to: 0 }, { name: 'Jump', from: 0, to: 0 }, { name: 'Fall', from: 0, to: 0 }])])] });
  const o = await open(f);
  return { ok: o.ok && same(o.sprite.notice.lines, [Wd.tags('Past'), Wd.tagsKept('Walk, Idle, Run and 2 more')]), detail: o.ok ? o.sprite.notice.lines : o };
});

// ---------------------------------------------------------------------------
// 3. SpriteBrew's marks.
const hatImg = rgba(3, 2, () => GREEN);
await attempt('3a: spritebrew:generated brings Generated back, for the first such layer only', async () => {
  const f = aseFile({ w: 2, h: 2, frames: [frame([layer({ name: 'Gen' }), mark('spritebrew:generated'), layer({ name: 'Copy' }), mark('spritebrew:generated'), layer({ name: 'Other' }), mark('something else')])] });
  const o = await open(f);
  return { ok: o.ok && same(o.sprite.layers.map((l) => l.role), ['generated', 'art', 'art']), detail: o.ok ? o.sprite.layers.map((l) => l.role) : o };
});
await attempt('3b: an equipment layer whose cels share one image comes back as equipment: frame 1\'s place is the start, each offset from there', async () => {
  const f = aseFile({ w: 8, h: 8, frames: [
    frame([layer({ name: 'Hat' }), mark('spritebrew:equipment'), cel({ x: 2, y: 1, w: 3, h: 2, px: hatImg })]),
    frame([cel({ link: 0, x: 3, y: 1 })]),
    frame([cel({ x: 6, y: 7, w: 3, h: 2, px: hatImg })]),
  ] });
  const o = await open(f);
  if (!o.ok) return { ok: false, detail: o };
  const l = o.sprite.layers[0];
  const eq = l.equipment;
  return {
    ok: l.role === 'equipment' && same(eq.offsets, [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 4, y: 6 }]) && same(pixel(eq.drawing, 8, 2, 1), GREEN) && same(pixel(eq.drawing, 8, 5, 1), [0, 0, 0, 0])
      && same(pixel(o.sprite.frames[2].cels[0], 8, 7, 7), GREEN) && o.sprite.notice.lines.length === 0,
    detail: [l.role, eq && eq.offsets],
  };
});
await attempt('3c: when frame 1\'s place reaches past the canvas, the drawing is moved inside it and the offsets follow', async () => {
  const f = aseFile({ w: 4, h: 4, frames: [frame([layer({ name: 'Hat' }), mark('spritebrew:equipment'), cel({ x: -2, y: 3, w: 3, h: 2, px: hatImg })]), frame([cel({ link: 0, x: 0, y: 0 })])] });
  const o = await open(f);
  if (!o.ok) return { ok: false, detail: o };
  const eq = o.sprite.layers[0].equipment;
  const shown = EL.shiftDrawing(eq.drawing, 4, 4, eq.offsets[0]);
  return { ok: same(eq.offsets, [{ x: -2, y: 1 }, { x: 0, y: -2 }]) && sameBytes(shown, o.sprite.frames[0].cels[0]), detail: eq.offsets };
});
await attempt('3d: equipment cels with different images, a missing cel, or an image larger than the canvas open as art, each with its line', async () => {
  const other = rgba(3, 2, () => BLUE);
  const big = rgba(5, 1, () => RED);
  const f = aseFile({ w: 4, h: 4, frames: [
    frame([layer({ name: 'Changed' }), mark('spritebrew:equipment'), layer({ name: 'Gap' }), mark('spritebrew:equipment'), layer({ name: 'Big' }), mark('spritebrew:equipment'),
      cel({ layer: 0, w: 3, h: 2, px: hatImg }), cel({ layer: 1, w: 3, h: 2, px: hatImg }), cel({ layer: 2, w: 5, h: 1, px: big })]),
    frame([cel({ layer: 0, w: 3, h: 2, px: other }), cel({ layer: 2, link: 0 })]),
  ] });
  const o = await open(f);
  if (!o.ok) return { ok: false, detail: o };
  return { ok: same(o.sprite.layers.map((l) => l.role), ['art', 'art', 'art']) && same(o.sprite.notice.lines, [Wd.equipmentChanged('Changed'), Wd.equipmentChanged('Gap'), Wd.equipmentChanged('Big')]), detail: o.sprite.notice.lines };
});
await attempt('3e: an equipment layer with no cel at all comes back as equipment with a clear drawing', async () => {
  const o = await open(aseFile({ w: 2, h: 2, frames: [frame([layer({ name: 'Hat' }), mark('spritebrew:equipment')]), frame([])] }));
  return { ok: o.ok && o.sprite.layers[0].role === 'equipment' && o.sprite.layers[0].equipment.drawing.every((v) => v === 0) && same(o.sprite.layers[0].equipment.offsets, [{ x: 0, y: 0 }, { x: 0, y: 0 }]), detail: o.ok ? o.sprite.layers[0] : o };
});
await attempt('3f: an equipment mark with Aseprite\'s reference flag (its own or a group\'s) opens as reference, with its line', async () => {
  const f = aseFile({ w: 2, h: 2, frames: [frame([layer({ name: 'Hat', flags: 3 | 64 }), mark('spritebrew:equipment'), layer({ name: 'R', type: 1, flags: 3 | 64 }), layer({ name: 'Sword', level: 1 }), mark('spritebrew:equipment')])] });
  const o = await open(f);
  return { ok: o.ok && same(o.sprite.layers.map((l) => l.role), ['reference', 'reference']) && same(o.sprite.notice.lines, [Wd.groups('R'), Wd.equipmentAsReference('Hat'), Wd.equipmentAsReference('R / Sword')]), detail: o.ok ? o.sprite.notice.lines : o };
});

// ---------------------------------------------------------------------------
// 4. The notice.
await attempt('4a: the title names the file and the layer count, one layer singular', async () => {
  const one = await open(aseFile({ w: 1, h: 1, frames: [frame([layer()])] }), 'knight.aseprite');
  const two = await open(aseFile({ w: 1, h: 1, frames: [frame([layer(), layer({ name: 'B' })])] }), 'knight.aseprite');
  return { ok: one.sprite.notice.title === 'Opened knight.aseprite with 1 layer. Your file is unchanged.' && two.sprite.notice.title === 'Opened knight.aseprite with 2 layers. Your file is unchanged.', detail: [one.sprite.notice.title, two.sprite.notice.title] };
});
await attempt('4b: blend, opacity (layer, cel or a group drawn on its own), groups, bad tags, then the per-layer lines, in that order', async () => {
  const f = aseFile({ w: 2, h: 2, flags: 3, frames: [frame([
    layer({ name: 'Mult', blend: 1 }), layer({ name: 'Faded', opacity: 128 }), layer({ name: 'CelFaded' }), layer({ name: 'G', type: 1, opacity: 200 }), layer({ name: 'In', level: 1 }),
    layer({ name: 'Eq' }), mark('spritebrew:equipment'),
    cel({ layer: 2, w: 1, h: 1, px: new Uint8Array(RED), opacity: 10 }), cel({ layer: 5, w: 1, h: 1, px: new Uint8Array(RED) }),
    tagsChunk([{ name: 'Past', from: 0, to: 4 }]),
  ]), frame([cel({ layer: 5, w: 1, h: 1, px: new Uint8Array(BLUE) })])] });
  const o = await open(f);
  if (!o.ok) return { ok: false, detail: o };
  const want = [Wd.blend('Mult'), Wd.opacity('Faded, CelFaded, G / In'), Wd.groups('G'), Wd.tags('Past'), Wd.equipmentChanged('Eq')];
  return { ok: same(o.sprite.notice.lines, want) && same(o.sprite.layers.map((l) => l.asNormal), [true, true, true, true, false]), detail: o.sprite.notice.lines };
});
await attempt('4c: a group\'s opacity is not named when groups are not drawn on their own (header flag 2 off)', async () => {
  const o = await open(aseFile({ w: 1, h: 1, flags: 1, frames: [frame([layer({ name: 'G', type: 1, opacity: 0 }), layer({ name: 'In', level: 1 })])] }));
  return { ok: o.ok && same(o.sprite.notice.lines, [Wd.groups('G')]) && o.sprite.layers[0].asNormal === false, detail: o.ok ? o.sprite.notice.lines : o };
});
await attempt('4d: names in a line: up to five, then "and N more"', async () => {
  const chunks = [];
  for (let i = 0; i < 7; i++) chunks.push(layer({ name: `L${i}`, blend: 2 }));
  const o = await open(aseFile({ w: 1, h: 1, frames: [frame(chunks)] }));
  return { ok: o.ok && o.sprite.notice.lines[0] === Wd.blend('L0, L1, L2, L3, L4 and 2 more'), detail: o.ok ? o.sprite.notice.lines : o };
});

await attempt('4e (AUDIT M1): a cel with its own z-index names its layer in a line after opacity, drawn in layer order', async () => {
  const f = aseFile({ w: 2, h: 2, frames: [frame([layer({ name: 'Sword' }), layer({ name: 'Body', opacity: 100 }), cel({ layer: 0, w: 1, h: 1, px: new Uint8Array(GREEN) }), cel({ layer: 1, w: 1, h: 1, px: new Uint8Array(RED) })]), frame([cel({ layer: 0, w: 1, h: 1, px: new Uint8Array(GREEN), z: 1 }), cel({ layer: 1, w: 1, h: 1, px: new Uint8Array(RED) })])] });
  const o = await open(f);
  if (!o.ok) return { ok: false, detail: o };
  const layers = o.sprite.layers.map((l) => ({ ...l, id: l.name }));
  const top = pixel(EL.compositeCels(o.sprite.frames[1].cels, layers, 2, 2), 2, 0, 0);
  return { ok: same(o.sprite.notice.lines, [Wd.opacity('Body'), Wd.reordered('Sword')]) && same(o.sprite.layers.map((l) => l.reordered), [true, false]) && same(top, RED), detail: o.sprite.notice.lines };
});
await attempt('4f (AUDIT L1): the Background flag, an Indexed file and slices are noted for the download, with no line on opening', async () => {
  const bg = await open(aseFile({ w: 1, h: 1, frames: [frame([layer({ name: 'Back', flags: 3 | 8 }), layer({ name: 'Top' }), slice()])] }));
  const ix = await open(await W.encodeAsepriteLayers({ width: 1, height: 1, durations: [100], layers: [{ name: 'A', cels: [new Uint8ClampedArray(RED)] }], tags: [], indexed: ['#ff0000'] }));
  const plain = await open(aseFile({ w: 1, h: 1, frames: [frame([layer()])] }));
  return {
    ok: bg.ok && ix.ok && plain.ok && same(bg.sprite.layers.map((l) => l.background), [true, false]) && same(bg.sprite.fromFile, { indexed: false, grayscale: false, slices: true, pixelRatio: null, notes: [] })
      && same(ix.sprite.fromFile, { indexed: true, grayscale: false, slices: false, pixelRatio: null, notes: [] }) && same(plain.sprite.fromFile, { indexed: false, grayscale: false, slices: false, pixelRatio: null, notes: [] }) && bg.sprite.notice.lines.length === 0,
    detail: [bg.ok && bg.sprite.fromFile, ix.ok && ix.sprite.fromFile],
  };
});

await attempt('4g (AUDIT R2-L1): grayscale, a pixel ratio that is not 1:1 and User Data notes are noted for the download', async () => {
  const ratio = aseFile({ w: 1, h: 1, frames: [frame([layer({ name: 'A' }), chunk(0x2020, new Out().u32(1).str('a note').done())])] });
  ratio[34] = 2; ratio[35] = 1;
  const o = await open(ratio);
  const gray = await R.readAseprite((() => { const f = aseFile({ w: 1, h: 1, frames: [frame([layer()])] }); f[12] = 16; return f; })(), { layers: true });
  const og = AL.openAsepriteLayers(gray.sprite, 'g');
  return { ok: o.ok && same(o.sprite.fromFile, { indexed: false, grayscale: false, slices: false, pixelRatio: [2, 1], notes: ['layers'] }) && og.ok && og.sprite.fromFile.grayscale === true, detail: [o.ok && o.sprite.fromFile, og.ok && og.sprite.fromFile] };
});
await attempt('4h (HQ -009; AUDIT p2 L2): the file\'s own palette is kept as read, repeats, clear entries and alpha too, and the document writes it back in place of the collected colors', async () => {
  const ents = [[10, 20, 30, 255], [40, 50, 60, 255], [10, 20, 30, 255], [0, 0, 0, 0], [70, 80, 90, 128], [1, 2, 3, 255], [9, 9, 9, 0], [5, 5, 5, 255]];
  const po = new Out().u32(8).u32(0).u32(7).zeros(8);
  for (const e of ents) po.u16(0).bytes(e);
  const pal = chunk(0x2019, po.done());
  const f = aseFile({ w: 1, h: 1, frames: [frame([pal, layer({ name: 'A' }), cel({ w: 1, h: 1, px: new Uint8Array(RED) })])] });
  const o = await open(f);
  if (!o.ok) return { ok: false, detail: o };
  const doc = AL.asepriteLayersDocument({ width: 1, height: 1, layers: o.sprite.layers, frames: o.sprite.frames.map((fr, i) => ({ id: `f${i}`, durationMs: fr.durationMs, cels: fr.cels })), palette: o.sprite.paletteEntries });
  const back = await R.readAseprite(await W.encodeAsepriteLayers(doc), { layers: true });
  const none = await R.readAseprite(await W.encodeAsepriteLayers(AL.asepriteLayersDocument({ width: 1, height: 1, layers: o.sprite.layers, frames: [{ id: 'a', durationMs: 100, cels: o.sprite.frames[0].cels }] })));
  return { ok: same(o.sprite.palette, ['#0a141e', '#28323c', '#46505a', '#010203', '#050505']) && same(o.sprite.paletteEntries, ents) && back.ok && same(back.sprite.paletteEntries, ents) && same(back.sprite.palette, o.sprite.palette) && none.ok && same(none.sprite.palette, ['#ff0000']), detail: [o.sprite.palette, o.sprite.paletteEntries, back.ok && back.sprite.paletteEntries, none.ok && none.sprite.palette] };
});
// AUDIT p2 L2: the palette's size and the entries no chunk set, as
// Aseprite's decoder has them (aseprite_decoder.cpp, readPaletteChunk and
// readColorChunk; doc/palette.cpp: new entries black and opaque).
const palNew = (size, first, ents) => { const o = new Out().u32(size).u32(first).u32(first + ents.length - 1).zeros(8); for (const e of ents) o.u16(0).bytes(e); return chunk(0x2019, o.done()); };
const entriesOf = async (frames, colors = 0) => { const o = await open(aseFile({ w: 1, h: 1, colors, frames })); return o.ok ? o.sprite.paletteEntries : o; };
const BLACK = [0, 0, 0, 255];
await attempt('4h2 (AUDIT p2 L2): a palette chunk that lists only some entries keeps its size; the rest are black and opaque', async () => {
  const e = await entriesOf([frame([palNew(4, 0, [[1, 2, 3, 0], [4, 5, 6, 7]]), layer()])]);
  return { ok: same(e, [[1, 2, 3, 0], [4, 5, 6, 7], BLACK, BLACK]), detail: e };
});
await attempt('4h3 (AUDIT p2 L2, p2 r2 R2-L1): a palette chunk with no size keeps the header\'s color count (0 means 256, more than 256 is 256), and the file opens through the check', async () => {
  const e3 = await entriesOf([frame([palNew(0, 1, [[9, 9, 9, 9]]), layer()])], 3);
  const e256 = await entriesOf([frame([palNew(0, 0, [[9, 9, 9, 9]]), layer()])], 0);
  const o300 = await open(aseFile({ w: 1, h: 1, colors: 300, frames: [frame([palNew(0, 0, [[9, 9, 9, 9]]), layer()])] }), '');
  const r300 = o300.ok && CL.checkLayersReply(structuredClone(AL.layersAnswer(o300.sprite).message), 'h.aseprite');
  return { ok: same(e3, [BLACK, [9, 9, 9, 9], BLACK]) && e256.length === 256 && same(e256[0], [9, 9, 9, 9]) && same(e256[255], BLACK) && o300.ok && o300.sprite.paletteEntries.length === 256 && r300.ok && r300.sprite.paletteEntries.length === 256, detail: [e3, e256.length, o300.ok && o300.sprite.paletteEntries.length, r300 && (r300.ok || r300.error)] };
});
await attempt('4h4 (AUDIT p2 L2): entries listed past the chunk\'s size are not part of the palette', async () => {
  const e = await entriesOf([frame([palNew(2, 0, [[1, 1, 1, 255], [2, 2, 2, 255], [3, 3, 3, 255]]), layer()])]);
  return { ok: same(e, [[1, 1, 1, 255], [2, 2, 2, 255]]), detail: e };
});
await attempt('4h5 (AUDIT p2 L2): an old palette chunk alone grows the header\'s count to what it reaches, every entry opaque', async () => {
  const old = chunk(0x0004, new Out().u16(1).u8(0).u8(3).bytes([10, 20, 30, 40, 50, 60, 70, 80, 90]).done());
  const e = await entriesOf([frame([old, layer()])], 2);
  const e4 = await entriesOf([frame([old, layer()])], 4);
  return { ok: same(e, [[10, 20, 30, 255], [40, 50, 60, 255], [70, 80, 90, 255]]) && same(e4, [[10, 20, 30, 255], [40, 50, 60, 255], [70, 80, 90, 255], BLACK]), detail: [e, e4] };
});
await attempt('4h6 (AUDIT p2 L2): a later frame\'s palette is not frame 1\'s', async () => {
  const e = await entriesOf([frame([palNew(2, 0, [[1, 1, 1, 255], [2, 2, 2, 255]]), layer()]), frame([palNew(4, 0, [[5, 5, 5, 255], [6, 6, 6, 255], [7, 7, 7, 255], [8, 8, 8, 255]])])]);
  return { ok: same(e, [[1, 1, 1, 255], [2, 2, 2, 255]]), detail: e };
});
await attempt('4i: tag colors ride along: read, opened, written back', async () => {
  const f = aseFile({ w: 1, h: 1, frames: [frame([layer(), tagsChunk([{ name: 'Walk', from: 0, to: 0 }]), chunk(0x2020, new Out().u32(2).bytes([200, 100, 50, 255]).done())])] });
  const o = await open(f);
  const doc = AL.asepriteLayersDocument({ width: 1, height: 1, layers: o.sprite.layers, frames: [{ id: 'a', durationMs: 100, cels: o.sprite.frames[0].cels }], tags: o.sprite.tags });
  const back = await R.readAseprite(await W.encodeAsepriteLayers(doc));
  return { ok: o.ok && same(o.sprite.tags[0].color, [200, 100, 50]) && back.ok && same(back.sprite.tags[0].color, [200, 100, 50]) && same(o.sprite.fromFile.notes, []), detail: [o.sprite.tags, back.ok && back.sprite.tags] };
});

// ---------------------------------------------------------------------------
// 5. The memory refusal, before any cel is made.
await attempt('5a: layers that do not fit the editor\'s memory are refused with DESIGN\'s line', async () => {
  // 256 by 256, 64 frames, 5 layers: 20,971,520 pixels, past 16,777,216.
  const frames64 = [frame([0, 1, 2, 3, 4].map((i) => layer({ name: `L${i}` })))].concat(Array.from({ length: 63 }, () => frame([])));
  const r = await R.readAseprite(aseFile({ w: 256, h: 256, frames: frames64 }), { layers: true });
  if (!r.ok) return { ok: false, detail: r };
  const o = AL.openAsepriteLayers(r.sprite, 'big.aseprite');
  const four = AL.openAsepriteLayers({ ...r.sprite, layers: r.sprite.layers.slice(0, 4) }, 'big.aseprite');
  return { ok: !o.ok && o.reason === 'too-many-layers' && o.message === Wd.tooManyLayers && four.ok, detail: [o, four.ok] };
});
await attempt('5b: a sprite read without layers is refused, not opened flat', async () => {
  const r = await R.readAseprite(aseFile({ w: 1, h: 1, frames: [frame([layer()])] }));
  const o = AL.openAsepriteLayers(r.sprite, 'x');
  return { ok: !o.ok && o.reason === 'no-cels', detail: o };
});

// ---------------------------------------------------------------------------
// 6. The editor's layers as a document, and back through the writer and reader.
const S = 10;
const fill = (fn) => { const a = new Uint8ClampedArray(S * S * 4); for (let i = 0; i < S * S; i++) { const c = fn(i % S, Math.floor(i / S)); if (c) a.set(c, i * 4); } return a; };
const body = [fill((x, y) => (x > 2 && x < 6 && y > 2 ? RED : null)), fill((x, y) => (x > 3 && x < 7 && y > 2 ? RED : null)), null];
body[2] = body[0];
const guide = fill((x, y) => ((x + y) % 4 === 0 ? [0, 0, 255, 128] : null));
const hatDrawing = fill((x, y) => (x >= 3 && x < 7 && y < 2 ? GREEN : null));
const genCel = fill((x, y) => (y === 9 ? [200, 100, 50, 255] : null));
const frameIds = ['f1', 'f2', 'f3'];
const hatOffsets = { f2: { x: 2, y: 0 }, f3: { x: 4, y: 9 } };
const save = {
  width: S, height: S,
  layers: [
    { name: 'Generated', visible: true, locked: true, role: 'generated' },
    { name: 'Body', visible: true, locked: false, role: 'art' },
    { name: 'Guide', visible: false, locked: false, role: 'reference' },
    { name: 'Hat', visible: true, locked: false, role: 'equipment', equipment: { drawing: hatDrawing, offsets: hatOffsets } },
  ],
  frames: frameIds.map((id, k) => ({ id, durationMs: 80 + k * 20, cels: [genCel, body[k], guide, EL.shiftDrawing(hatDrawing, S, S, hatOffsets[id] ?? { x: 0, y: 0 })] })),
  tags: [{ name: 'Walk', from: 0, to: 2, direction: 'pingpong', repeat: 0 }, { name: 'Wave', from: 1, to: 2, direction: 'reverse', repeat: 2 }],
};
await attempt('6a: the document: flags, marks, the placed drawing with each frame\'s offset by id, durations and tags', async () => {
  const d = AL.asepriteLayersDocument(save);
  const l = d.layers;
  return {
    ok: same(l.map((x) => [x.name, x.visible, x.editable, x.reference, x.userData ?? null]), [['Generated', true, false, false, 'spritebrew:generated'], ['Body', true, true, false, null], ['Guide', false, true, true, null], ['Hat', true, true, false, 'spritebrew:equipment']])
      && l[3].placed && same(l[3].placed.offsets, [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 4, y: 9 }]) && !l[3].cels && l[1].cels[1] === body[1]
      && same(d.durations, [80, 100, 120]) && d.tags.length === 2,
    detail: l.map((x) => x.name),
  };
});
await attempt('6b: written and opened again, every layer comes back: names, flags, roles, every cel byte for byte, equipment exact, durations, tags', async () => {
  const bytes = await W.encodeAsepriteLayers(AL.asepriteLayersDocument(save));
  const o = await open(bytes, 'round.aseprite');
  if (!o.ok) return { ok: false, detail: o };
  const L = o.sprite.layers;
  const flagsOk = same(L.map((x) => [x.name, x.visible, x.locked, x.role]), save.layers.map((x) => [x.name, x.visible, x.locked, x.role]));
  const celsOk = o.sprite.frames.every((fr, k) => fr.cels.every((c, i) => sameBytes(c, save.frames[k].cels[i])));
  const eq = L[3].equipment;
  const eqOk = sameBytes(eq.drawing, hatDrawing) && same(eq.offsets, [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 4, y: 9 }]);
  return { ok: flagsOk && celsOk && eqOk && same(o.sprite.frames.map((f) => f.durationMs), [80, 100, 120]) && same(o.sprite.tags, save.tags) && same(o.sprite.notice.lines, [Wd.tagsKept('Walk, Wave')]), detail: { flagsOk, celsOk, eqOk, lines: o.sprite.notice.lines } };
});
await attempt('6c: equipment nudged on frame 1 comes back showing the same on every frame, with offsets from frame 1\'s place (Reset goes there)', async () => {
  const offsets = { f1: { x: 1, y: 1 }, f2: { x: -2, y: 0 } };
  const s2 = { width: S, height: S, layers: [{ name: 'Hat', visible: true, locked: false, role: 'equipment', equipment: { drawing: hatDrawing, offsets } }], frames: ['f1', 'f2'].map((id) => ({ id, durationMs: 100, cels: [EL.shiftDrawing(hatDrawing, S, S, offsets[id])] })) };
  const o = await open(await W.encodeAsepriteLayers(AL.asepriteLayersDocument(s2)));
  if (!o.ok) return { ok: false, detail: o };
  const eq = o.sprite.layers[0].equipment;
  const shows = [0, 1].every((k) => sameBytes(EL.shiftDrawing(eq.drawing, S, S, eq.offsets[k]), s2.frames[k].cels[0]));
  return { ok: shows && same(eq.offsets, [{ x: 0, y: 0 }, { x: -3, y: -1 }]), detail: eq.offsets };
});
await attempt('6d: equipment pushed partly off the canvas loses nothing on the way back', async () => {
  const offsets = { f1: { x: 0, y: 0 }, f2: { x: 6, y: 0 } };
  const s3 = { width: S, height: S, layers: [{ name: 'Hat', visible: true, locked: false, role: 'equipment', equipment: { drawing: hatDrawing, offsets } }], frames: ['f1', 'f2'].map((id) => ({ id, durationMs: 100, cels: [EL.shiftDrawing(hatDrawing, S, S, offsets[id])] })) };
  const o = await open(await W.encodeAsepriteLayers(AL.asepriteLayersDocument(s3)));
  return { ok: o.ok && sameBytes(o.sprite.layers[0].equipment.drawing, hatDrawing) && same(o.sprite.layers[0].equipment.offsets, [{ x: 0, y: 0 }, { x: 6, y: 0 }]), detail: o.ok ? o.sprite.layers[0].equipment.offsets : o };
});
await attempt('6e: a Generated layer turned reference saves as reference with no mark', async () => {
  const d = AL.asepriteLayersDocument({ width: 1, height: 1, layers: [{ name: 'Generated', visible: true, locked: false, role: 'reference', refFrom: 'generated' }], frames: [{ id: 'a', durationMs: 100, cels: [new Uint8ClampedArray(4)] }] });
  return { ok: d.layers[0].reference === true && d.layers[0].userData === undefined, detail: d.layers[0] };
});
await attempt('6f (HQ -098, AUDIT L2): the layered document is always full color, even when asked for indexed', async () => {
  const d = AL.asepriteLayersDocument({ ...save, indexed: ['#ff0000'] });
  const r = await R.readAseprite(await W.encodeAsepriteLayers(d));
  return { ok: d.indexed === undefined && r.ok && r.sprite.colorDepth === 32, detail: [d.indexed, r.ok && r.sprite.colorDepth] };
});

// ---------------------------------------------------------------------------
// 7. Files saved in Aseprite (CC0): one art layer each, its cels the flattened frames.
await attempt('7a: the ten CC0 files open with one art layer, each cel equal to the flattened frame, and only the tags line', async () => {
  const dir = path.join(ROOT, 'scripts/fixtures/aseprite-cc0');
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.aseprite')) : [];
  const bad = [];
  for (const file of files) {
    const bytes = new Uint8Array(fs.readFileSync(path.join(dir, file)));
    const flat = await R.readAseprite(bytes);
    const o = await open(bytes, file);
    if (!o.ok || !flat.ok) { bad.push([file, o.reason]); continue; }
    const okCels = o.sprite.frames.every((fr, k) => sameBytes(fr.cels[0], flat.sprite.frames[k].pixels));
    const tagLine = flat.sprite.tags.length ? [Wd.tagsKept(flat.sprite.tags.slice(0, 3).map((t) => t.name).join(', ') + (flat.sprite.tags.length > 3 ? ` and ${flat.sprite.tags.length - 3} more` : ''))] : [];
    if (o.sprite.layers.length !== 1 || o.sprite.layers[0].role !== 'art' || !okCels || !same(o.sprite.notice.lines, tagLine)) bad.push(file);
  }
  return { ok: files.length === 10 && bad.length === 0, detail: bad };
});
await attempt('7b: for normal layers at full opacity, the composite of what opened equals the reader\'s flattened frames', async () => {
  const f = aseFile({ w: 4, h: 4, frames: [frame([layer({ name: 'A' }), layer({ name: 'B' }), layer({ name: 'Hid', flags: 2 }), cel({ layer: 0, w: 4, h: 4, px: rgba(4, 4, () => RED) }), cel({ layer: 1, x: 1, y: 1, w: 2, h: 2, px: rgba(2, 2, () => [0, 0, 255, 128]) }), cel({ layer: 2, w: 1, h: 1, px: new Uint8Array(GREEN) })])] });
  const r = await R.readAseprite(f, { layers: true });
  const o = AL.openAsepriteLayers(r.sprite, 'x');
  const layers = o.sprite.layers.map((l) => ({ ...l, id: l.name }));
  const comp = EL.compositeCels(o.sprite.frames[0].cels, layers, 4, 4);
  return { ok: sameBytes(comp, r.sprite.frames[0].pixels), detail: [pixel(comp, 4, 1, 1), pixel(r.sprite.frames[0].pixels, 4, 1, 1)] };
});

// ---------------------------------------------------------------------------
// 8. The Worker's answer and the page's check.
const roundTrip = async () => {
  const bytes = await W.encodeAsepriteLayers(AL.asepriteLayersDocument(save));
  const o = await open(bytes, '');
  // What opened, before the transfer detaches its buffers.
  const before = { layers: o.sprite.layers.map((l) => ({ ...l, equipment: l.equipment && { offsets: l.equipment.offsets, drawing: l.equipment.drawing.slice() } })), cels: o.sprite.frames.map((f) => f.cels.map((c) => c.slice())), tags: o.sprite.tags };
  const { message, transfer } = AL.layersAnswer(o.sprite);
  const cloned = structuredClone(message, { transfer });
  // Every buffer was handed over: the originals are now detached.
  const handedOver = o.sprite.frames.every((f) => f.cels.every((c) => c.length === 0)) && o.sprite.layers[3].equipment.drawing.length === 0;
  return { o: before, message, transfer, cloned, handedOver };
};
await attempt('8a: the answer hands each buffer over once, and the check gives back the sprite, the title naming the file', async () => {
  const { o, message, transfer, cloned, handedOver } = await roundTrip();
  const unique = new Set(transfer).size === transfer.length && handedOver;
  const r = CL.checkLayersReply(cloned, 'round.aseprite');
  if (!r.ok) return { ok: false, detail: r };
  const s = r.sprite;
  return {
    ok: unique && message.kind === 'layers' && same(s.fromFile, { indexed: false, grayscale: false, slices: false, pixelRatio: null, notes: [] }) && s.layers.every((l) => l.reordered === false && l.background === false) && s.notice.title === Wd.opened('round.aseprite', 4) && same(s.layers.map((l) => [l.name, l.role, l.visible, l.locked]), o.layers.map((l) => [l.name, l.role, l.visible, l.locked]))
      && s.frames.every((fr, k) => fr.cels.every((c, i) => sameBytes(c, o.cels[k][i]))) && same(s.layers[3].equipment.offsets, o.layers[3].equipment.offsets) && sameBytes(s.layers[3].equipment.drawing, o.layers[3].equipment.drawing) && same(s.tags, o.tags),
    detail: { unique, title: s.notice.title },
  };
});
await attempt('8h (AUDIT L1): what the file had that a save drops comes through the answer and the check', async () => {
  const f = aseFile({ w: 1, h: 1, frames: [frame([layer({ name: 'Back', flags: 3 | 8 }), slice()])] });
  const o = await open(f, '');
  const { message, transfer } = AL.layersAnswer(o.sprite);
  const r = CL.checkLayersReply(structuredClone(message, { transfer }), 'f.aseprite');
  return { ok: r.ok && same(r.sprite.fromFile, { indexed: false, grayscale: false, slices: true, pixelRatio: null, notes: [] }) && r.sprite.layers[0].background === true, detail: r.ok ? [r.sprite.fromFile, r.sprite.layers[0]] : r };
});
await attempt('8i (AUDIT p2 L2): the palette entry by entry comes through the answer and the check', async () => {
  const ents = [[10, 20, 30, 255], [10, 20, 30, 255], [0, 0, 0, 0], [70, 80, 90, 128]];
  const o = await open(aseFile({ w: 1, h: 1, frames: [frame([palNew(4, 0, ents), layer()])] }), '');
  const { message, transfer } = AL.layersAnswer(o.sprite);
  const r = CL.checkLayersReply(structuredClone(message, { transfer }), 'f.aseprite');
  return { ok: r.ok && same(r.sprite.paletteEntries, ents) && same(r.sprite.palette, ['#0a141e', '#46505a']), detail: r.ok ? [r.sprite.paletteEntries, r.sprite.palette] : r };
});
await attempt('8b: shared cels stay shared through the transfer', async () => {
  const { cloned } = await roundTrip();
  return cloned.cels[0][1] === cloned.cels[2][1] && cloned.cels[0][0] === cloned.cels[1][0];
});
const breaks = [
  ['no kind', (m) => { delete m.kind; }],
  ['width 0', (m) => { m.width = 0; }],
  ['width 1025', (m) => { m.width = 1025; }],
  ['a cel of the wrong length', (m) => { m.cels[1][2] = new Uint8ClampedArray(8); }],
  ['a cel as a plain array', (m) => { m.cels[0][0] = Array.from(m.cels[0][0]); }],
  ['a missing cel row', (m) => { m.cels.pop(); }],
  ['a row with a hole', (m) => { m.cels[1] = [m.cels[1][0], , m.cels[1][2], m.cels[1][3]]; }],
  ['a name with spaces around it', (m) => { m.layers[1].name = ' Body '; }],
  ['a name past 64 characters', (m) => { m.layers[1].name = 'x'.repeat(65); }],
  ['an unknown role', (m) => { m.layers[1].role = 'boss'; }],
  ['equipment with no drawing', (m) => { delete m.layers[3].drawing; }],
  ['equipment with too few offsets', (m) => { m.layers[3].offsets.pop(); }],
  ['an offset that is not whole', (m) => { m.layers[3].offsets[1] = { x: 0.5, y: 0 }; }],
  ['a drawing on an art layer', (m) => { m.layers[1].drawing = m.layers[3].drawing; }],
  ['a duration of 0', (m) => { m.durations[0] = 0; }],
  ['a visible flag that is a string', (m) => { m.layers[0].visible = 'yes'; }],
  ['a tag with an unknown direction', (m) => { m.tags[0].direction = 'sideways'; }],
  ['a line that is not a string', (m) => { m.lines = [3]; }],
  ['a reordered flag that is not a boolean', (m) => { m.layers[1].reordered = 1; }],
  ['no background flag', (m) => { delete m.layers[0].background; }],
  ['no fromFile', (m) => { delete m.fromFile; }],
  ['a fromFile flag that is not a boolean', (m) => { m.fromFile.indexed = 'no'; }],
  ['a pixel ratio of 0', (m) => { m.fromFile.pixelRatio = [0, 1]; }],
  ['no notes flag', (m) => { delete m.fromFile.notes; }],
  ['notes as true', (m) => { m.fromFile.notes = true; }],
  ['an unknown kind of note', (m) => { m.fromFile.notes = ['frames']; }],
  ['a kind of note twice', (m) => { m.fromFile.notes = ['cels', 'cels']; }],
  ['a palette entry in capitals', (m) => { m.palette = ['#FF0000']; }],
  ['an empty palette', (m) => { m.palette = []; }],
  ['a palette entry of three numbers', (m) => { m.paletteEntries = [[1, 2, 3]]; }],
  ['a palette entry of 256', (m) => { m.paletteEntries = [[1, 2, 3, 256]]; }],
  ['a palette entry as #rrggbb', (m) => { m.paletteEntries = ['#010203']; }],
  ['an empty list of palette entries', (m) => { m.paletteEntries = []; }],
  ['257 palette entries', (m) => { m.paletteEntries = Array.from({ length: 257 }, () => [0, 0, 0, 255]); }],
  ['a tag color of 300', (m) => { m.tags[0].color = [300, 0, 0]; }],
  ['too many layers (257)', (m) => { m.layers = Array.from({ length: 257 }, () => m.layers[1]); }],
];
for (const [what, breakIt] of breaks) {
  await attempt(`8c: the check refuses ${what}`, async () => {
    const { cloned } = await roundTrip();
    breakIt(cloned);
    const r = CL.checkLayersReply(cloned, 'x');
    return { ok: !r.ok && (r.error === 'bad-chunk' || r.error === 'layers-dont-fit'), detail: r };
  });
}
await attempt('8d: layers past the editor\'s memory are layers-dont-fit, with DESIGN\'s line; a tag past the frames is dropped', async () => {
  const { cloned } = await roundTrip();
  // 1024 by 1024, five frames of four layers: past 16,777,216 pixels, refused
  // on the sizes alone, before any cel is looked at.
  const big = { ...cloned, width: 1024, height: 1024, durations: [100, 100, 100, 100, 100], cels: [0, 1, 2, 3, 4].map(() => [1, 2, 3, 4]) };
  const r = CL.checkLayersReply(big, 'x');
  const c2 = (await roundTrip()).cloned;
  c2.tags.push({ name: 'Past', from: 1, to: 9, direction: 'forward', repeat: 0 });
  const r2 = CL.checkLayersReply(c2, 'x');
  return { ok: !r.ok && r.error === 'layers-dont-fit' && r.message === Wd.tooManyLayers && r2.ok && r2.sprite.tags.length === 2, detail: [r.error, r2.ok && r2.sprite.tags.length] };
});
await attempt('8e: the Worker\'s refusals pass through: a reader code, layers-dont-fit, read-failed; anything else is bad-chunk', async () => {
  const a = CL.checkLayersReply({ ok: false, error: 'tilemap' }, 'x');
  const b = CL.checkLayersReply({ ok: false, error: 'layers-dont-fit' }, 'x');
  const c = CL.checkLayersReply({ ok: false, error: 'read-failed' }, 'x');
  const d = CL.checkLayersReply({ ok: false, error: '__proto__' }, 'x');
  const e = CL.checkLayersReply(null, 'x');
  return { ok: a.error === 'tilemap' && b.error === 'layers-dont-fit' && c.error === 'read-failed' && d.error === 'bad-chunk' && e.error === 'bad-chunk', detail: [a.error, b.error, c.error, d.error, e.error] };
});

// A stand-in Worker: says it is ready, then answers as the real one would.
function standIn(answer, { ready = true, delay = 0 } = {}) {
  return () => {
    const w = { onmessage: null, onerror: null, onmessageerror: null, terminated: false, asked: null };
    w.terminate = () => { w.terminated = true; };
    w.postMessage = (msg) => {
      w.asked = msg;
      setTimeout(async () => {
        if (w.terminated) return;
        if (ready) w.onmessage({ data: { ready: true } });
        const data = await answer(msg);
        if (!w.terminated && data) w.onmessage({ data });
      }, delay);
    };
    standIn.last = w;
    return w;
  };
}
await attempt('8f: readAsepriteLayersInWorker asks with layers, checks the answer and stops the Worker', async () => {
  const bytes = await W.encodeAsepriteLayers(AL.asepriteLayersDocument(save));
  const r = await CL.readAsepriteLayersInWorker(bytes.buffer.slice(0), 'w.aseprite', {
    makeWorker: standIn(async (msg) => {
      const rr = await R.readAseprite(new Uint8Array(msg.bytes), { layers: msg.layers === true });
      const o = AL.openAsepriteLayers(rr.sprite, '');
      return { id: msg.id, ...AL.layersAnswer(o.sprite).message };
    }),
  });
  return { ok: r.ok && r.sprite.layers.length === 4 && standIn.last.asked.layers === true && standIn.last.terminated && r.sprite.notice.title === Wd.opened('w.aseprite', 4), detail: r.ok ? r.sprite.notice : r };
});
await attempt('8g: it times out with the import\'s words, and stops the Worker', async () => {
  const r = await CL.readAsepriteLayersInWorker(new ArrayBuffer(8), 'w', { timeoutMs: 50, makeWorker: standIn(async () => null) });
  return { ok: !r.ok && r.error === 'timeout' && standIn.last.terminated, detail: r };
});

// ---------------------------------------------------------------------------
// 9. The download's lines, and DESIGN's words (draft 2, 5ab55837).
await attempt('9a (DESIGN 2026-12-24-027 item 2): the download\'s lines (saved as Normal, in layer order, from groups), then its short list in DESIGN\'s order, each only when the file had it', async () => {
  const a = AL.downloadLines([{ name: 'Mult', asNormal: true }, { name: 'G / In', inGroup: true, asNormal: true }, { name: 'Sword', reordered: true }, { name: 'Back', background: true }, { name: 'Plain' }], { indexed: true, slices: true });
  const g = AL.downloadLines([{ name: 'Plain' }], { grayscale: true, pixelRatio: [2, 1], notes: ['layers', 'cels', 'tags', 'sprite'], slices: true });
  const b = AL.downloadLines([{ name: 'Plain' }]);
  const c = AL.downloadLines([{ name: 'Plain' }], { indexed: false, slices: false, notes: [] });
  const d = AL.downloadLines([{ name: 'Plain' }], { slices: true });
  const e = AL.downloadLines([{ name: 'Back', background: true }], { indexed: true, notes: ['sprite', 'cels'] });
  return {
    ok: same(a, { lines: [Wd.savedAsNormal('Mult, G / In'), Wd.savedInLayerOrder('Sword'), Wd.savedFlat('G / In')], notKept: ['the Background setting on "Back"', 'Indexed color mode (saved as full color)', 'slices'] })
      && same(b, { lines: [], notKept: [] }) && same(c, { lines: [], notKept: [] }) && same(d, { lines: [], notKept: ['slices'] })
      && same(e, { lines: [], notKept: ['the Background setting on "Back"', 'Indexed color mode (saved as full color)', 'notes, colors and properties on cels and the sprite'] })
      && same(g, { lines: [], notKept: ['Grayscale color mode (saved as full color)', 'its 2:1 pixel shape (saved as square pixels)', 'slices', 'notes, colors and properties on layers, cels and the sprite', 'notes and properties on tags'] })
      && same(AL.downloadLines([{ name: 'Plain' }], { notes: ['tags'] }).notKept, ['notes and properties on tags']),
    detail: [a, d, e, g],
  };
});
await attempt('9b: the words are DESIGN\'s, exactly', () => {
  const ok = Wd.blend('A') === 'These layers use a blend mode SpriteBrew draws as Normal: A.'
    && Wd.opacity('A') === 'These layers have opacity below 100%, which SpriteBrew draws at full: A.'
    && Wd.groups('A') === 'Groups were opened as plain layers: A.'
    && Wd.tags('A') === 'These tags point past the last frame and were left out: A.'
    && Wd.equipmentChanged('Hat') === 'Hat was changed in Aseprite, so it opened as an art layer, not equipment.'
    && Wd.equipmentAsReference('Hat') === 'Hat opened as a reference layer, because it is marked as one in Aseprite.'
    && Wd.tooManyLayers === 'This file has too many layers to edit at this size and frame count. Merge some layers in Aseprite, or open it in Upload & Slice, which brings it in as one image.'
    && Wd.download === 'Keeps your layers, tags and frame timing.'
    && Wd.savedAsNormal('A') === 'These layers are saved as Normal at full opacity: A.'
    && Wd.savedFlat('A') === 'Groups are saved as plain layers: A.'
    // Draft 3 (b9d54377): AUDIT M1 and L1, and the tags (HQ -069).
    && Wd.reordered('A') === 'Some cels in these layers are set to sit above or below other layers. SpriteBrew draws them in plain layer order: A.'
    && Wd.savedInLayerOrder('A') === "These layers are saved in plain layer order, without their cels' own order: A."
    // DESIGN 2026-12-24-027 item 2: the heading and the list's items.
    && Wd.notKeptHeading === 'Saving does not keep:' && Wd.notKeptBackground('"A"') === 'the Background setting on "A"'
    && Wd.notKeptIndexed === 'Indexed color mode (saved as full color)' && Wd.notKeptGrayscale === 'Grayscale color mode (saved as full color)'
    && Wd.notKeptPixelRatio(1, 2) === 'its 1:2 pixel shape (saved as square pixels)' && Wd.notKeptSlices === 'slices'
    // DESIGN 2026-12-24-057: notes, colors and properties; tags apart, their colors being kept.
    && Wd.notKeptNotes(['cels']) === 'notes, colors and properties on cels' && Wd.notKeptNotes(['layers', 'cels', 'sprite']) === 'notes, colors and properties on layers, cels and the sprite'
    && Wd.notKeptTagNotes === 'notes and properties on tags'
    && Wd.tagsKept('Walk') === "This file's tags are kept and saved back with it, but this editor does not show them: Walk."
    && AL.EQUIPMENT_USER_DATA === 'spritebrew:equipment' && AL.GENERATED_USER_DATA === 'spritebrew:generated';
  return ok;
});

// ---------------------------------------------------------------------------
// 10. Hygiene.
await attempt('10a: no em dash in the files L4 part 1 changes', () => {
  const dash = String.fromCharCode(0x2014);
  const files = ['src/lib/asepriteLayers.ts', 'src/lib/asepriteReader.ts', 'src/lib/asepriteWriter.ts', 'src/lib/asepriteWords.ts', 'src/lib/asepriteImport.worker.ts', 'src/lib/asepriteImportClient.ts', 'scripts/aseprite-layers-test.mjs'];
  return { ok: files.every((f) => has(f) && !fs.readFileSync(path.join(ROOT, f), 'utf8').includes(dash)), detail: files.filter((f) => !has(f)) };
});
await attempt('10b: the converter is pure: no React, no DOM, no fetch', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/lib/asepriteLayers.ts'), 'utf8');
  return !/from 'react'|document\.\w|window\.\w|fetch\(|localStorage/.test(src);
});

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
