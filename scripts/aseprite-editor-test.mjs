// scripts/aseprite-editor-test.mjs
//
// Offline tests for Layers L4 part 2 (BUILD-2; HQ 2026-12-23-061, -069,
// 2026-12-24-005, -009): an .aseprite file opening in the editor with its
// layers (src/lib/asepriteEditorOpen.ts into editorStore.loadProject), the
// file's tags riding along with every frame change and undo (spriteTags.ts
// in the store), the document and an older version of the site, the
// download's document from the store, and P4's snap offer on a file of
// several layers. The store runs in node with a stand-in IndexedDB, as in
// editor-layers-test.
// Run from the repo root: `node scripts/aseprite-editor-test.mjs`.

import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.aseprite-editor-test');
fs.mkdirSync(OUT, { recursive: true });

let failed = 0;
let passed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  ${JSON.stringify(detail).slice(0, 400)}`}`);
  if (ok) passed++; else failed++;
}
async function attempt(name, fn) {
  try {
    const r = await fn();
    if (r && typeof r === 'object' && 'ok' in r) check(name, r.ok, r.detail);
    else check(name, !!r);
  } catch (e) { check(name, false, { error: String(e && e.message ? e.message : e).slice(0, 300) }); }
}

fs.writeFileSync(path.join(OUT, 'fake-idb.mjs'), 'export async function openDB() { throw new Error("no IndexedDB in this test"); }\n');
const entries = {
  spriteProject: path.join(ROOT, 'src/lib/spriteProject.ts'),
  spriteTags: path.join(ROOT, 'src/lib/spriteTags.ts'),
  editorStore: path.join(ROOT, 'src/components/sprites/editorStore.ts'),
  editorLayers: path.join(ROOT, 'src/lib/editorLayers.ts'),
  reader: path.join(ROOT, 'src/lib/asepriteReader.ts'),
  layersLib: path.join(ROOT, 'src/lib/asepriteLayers.ts'),
  writer: path.join(ROOT, 'src/lib/asepriteWriter.ts'),
  open: path.join(ROOT, 'src/lib/asepriteEditorOpen.ts'),
  projectPalette: path.join(ROOT, 'src/lib/projectPalette.ts'),
};
await build({
  entryPoints: entries,
  bundle: true, platform: 'node', format: 'esm', outdir: OUT, logLevel: 'error',
  tsconfig: path.join(ROOT, 'tsconfig.json'), outExtension: { '.js': '.mjs' },
  external: ['zustand', 'zustand/*'],
  plugins: [{ name: 'fake-idb', setup(b) { b.onResolve({ filter: /^idb$/ }, () => ({ path: path.join(OUT, 'fake-idb.mjs') })); } }],
});
const load = (name) => import(pathToFileURL(path.join(OUT, `${name}.mjs`)).href);
const P = await load('spriteProject');
const T = await load('spriteTags');
const S = await load('editorStore');
const EL = await load('editorLayers');
const R = await load('reader');
const AL = await load('layersLib');
const W = await load('writer');
const O = await load('open');
const PP = await load('projectPalette');
globalThis.ImageData ??= class ImageData { constructor(data, width, height) { this.data = data; this.width = width; this.height = height; } };
const st = () => S.useEditorStore.getState();
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sameBytes = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// ---------------------------------------------------------------------------
// A sprite of four frames and four layers, made by our writer from the
// editor's shape: Shadow (locked), Body, Hat (equipment), Guide (reference),
const FILE_PAL = [[255, 0, 0, 255], [0, 255, 0, 255], [90, 90, 90, 255], [0, 0, 255, 255], [18, 52, 86, 255], [255, 0, 0, 255], [0, 0, 0, 0], [10, 20, 30, 128]];
// with overlapping tags and the file's own palette.
const S0 = 8;
const fill = (fn) => { const a = new Uint8ClampedArray(S0 * S0 * 4); for (let i = 0; i < S0 * S0; i++) { const c = fn(i % S0, Math.floor(i / S0)); if (c) a.set(c, i * 4); } return a; };
const RED = [255, 0, 0, 255], GREEN = [0, 255, 0, 255], BLUE = [0, 0, 255, 255], GREY = [90, 90, 90, 255];
const shadow = fill((x, y) => (y === 7 ? GREY : null));
const bodies = [0, 1, 2, 3].map((k) => fill((x, y) => (x >= 2 + (k % 2) && x < 5 + (k % 2) && y >= 3 && y < 7 ? RED : null)));
const hat = fill((x, y) => (y === 1 && x >= 2 && x < 5 ? GREEN : null));
const guide = fill((x) => (x === 0 ? BLUE : null));
const offsets = { f1: { x: 1, y: 0 }, f3: { x: 1, y: 1 } };
const ids = ['f0', 'f1', 'f2', 'f3'];
const fileTags = [
  { name: 'Walk', from: 0, to: 3, direction: 'forward', repeat: 0, color: [10, 200, 30] },
  { name: 'Step', from: 1, to: 2, direction: 'pingpong', repeat: 2 },
  { name: 'Pose', from: 3, to: 3, direction: 'reverse', repeat: 0 },
];
const fileBytes = await W.encodeAsepriteLayers({
  ...AL.asepriteLayersDocument({
    width: S0, height: S0,
    layers: [
      { name: 'Shadow', visible: true, locked: true, role: 'art' },
      { name: 'Body', visible: true, locked: false, role: 'art' },
      { name: 'Hat', visible: true, locked: false, role: 'equipment', equipment: { drawing: hat, offsets } },
      { name: 'Guide', visible: true, locked: false, role: 'reference' },
    ],
    frames: ids.map((id, k) => ({ id, durationMs: 100 + k * 10, cels: [shadow, bodies[k], EL.shiftDrawing(hat, S0, S0, offsets[id] ?? { x: 0, y: 0 }), guide] })),
    tags: fileTags,
    // A repeat, a clear entry and alpha: all kept for the download (AUDIT p2 L2).
    palette: FILE_PAL,
  }),
});
const read = await R.readAseprite(fileBytes, { layers: true });
const opened = AL.openAsepriteLayers(read.sprite, 'knight.aseprite');
let seq = 0;
const fixedIds = () => ({ layer: () => `L${seq++}`, frame: () => `F${seq++}` });
const openInStore = (o = opened.sprite) => {
  seq = 0;
  const proj = O.openedProject(o, 'knight.aseprite', fixedIds(), 1000);
  st().reset();
  const ok = st().loadProject(proj.envelope, proj.bytes, proj.frames);
  return { ok, proj };
};

// ---------------------------------------------------------------------------
// 1. The document for the open.
await attempt('1a: the opened file makes a v2 document that validates, with fresh ids, the layers bottom to top and the file\'s name', () => {
  seq = 0;
  const { envelope } = O.openedProject(opened.sprite, 'knight.aseprite', fixedIds(), 1000);
  const v = P.validateProject(envelope);
  return { ok: v.ok && envelope.name === 'knight' && same(envelope.layers.map((l) => [l.id, l.name, l.role, l.locked]), [['L0', 'Shadow', 'art', true], ['L1', 'Body', 'art', false], ['L2', 'Hat', 'equipment', false], ['L3', 'Guide', 'reference', false]]) && same(envelope.frames.map((f) => f.id), ['F4', 'F5', 'F6', 'F7']), detail: v.ok ? envelope.layers : v.error };
});
await attempt('1b: the layer drawn on first is the topmost shown, unlocked, non-reference one (Hat here), with the active key on frame 1', () => {
  seq = 0;
  const { envelope, bytes } = O.openedProject(opened.sprite, 'k', fixedIds(), 1000);
  const site = P.activeSite(envelope);
  return { ok: site.frame === 0 && site.layer === 2 && sameBytes(bytes, opened.sprite.frames[0].cels[2]), detail: site };
});
await attempt('1b2: a locked layer on top is passed over: the next shown, unlocked, non-reference layer below is drawn on', () => {
  seq = 0;
  const o = { ...opened.sprite, layers: opened.sprite.layers.map((l, k) => (k === 2 ? { ...l, locked: true } : l)) };
  const { envelope } = O.openedProject(o, 'k', fixedIds(), 1000);
  return { ok: P.activeSite(envelope).layer === 1, detail: P.activeSite(envelope) };
});
await attempt('1c: the equipment layer carries its drawing and the offsets that are not 0, 0; the cels follow, then the drawing', () => {
  seq = 0;
  const { envelope, frames } = O.openedProject(opened.sprite, 'k', fixedIds(), 1000);
  const offs = envelope.frames.map((f) => f.cels[2].offset ?? null);
  return { ok: same(offs, [null, { x: 1, y: 0 }, null, { x: 1, y: 1 }]) && frames.length === 4 * 4 + 1 && sameBytes(frames[16], hat) && envelope.layers[2].drawing.key === 'drawing:L2', detail: offs };
});
await attempt('1d: the tags, the file\'s palette and what a save drops ride on the document; the palette panel starts with the file\'s colors, each once', () => {
  seq = 0;
  const { envelope } = O.openedProject(opened.sprite, 'k', fixedIds(), 1000);
  return { ok: same(envelope.tags, fileTags) && same(envelope.asepriteFile.palette, FILE_PAL) && same(envelope.color.palette, ['#ff0000', '#00ff00', '#5a5a5a', '#0000ff', '#123456', '#0a141e']) && same(envelope.asepriteFile.fromFile.notes, []), detail: [envelope.tags, envelope.asepriteFile, envelope.color.palette] };
});
// HQ 2026-12-29-404 item 1 (DESIGN -405, HQ -407): Image colors from every frame as shown, each color by
// its best frame: the body's red covers 12 px, the shadow's grey 8, the hat's green 3 (the guide is reference).
await attempt('1e: a file with no palette starts the panel with Image colors from every frame, each color by its best frame; names lose .aseprite or .ase only', () => {
  seq = 0;
  const { envelope } = O.openedProject({ ...opened.sprite, palette: undefined, paletteEntries: undefined }, 'a.b.ase', fixedIds(), 1000);
  return { ok: same(envelope.color.palette, ['#ff0000', '#5a5a5a', '#00ff00']) && envelope.asepriteFile.palette === undefined && envelope.name === 'a.b' && O.projectNameFor('.aseprite') === 'Aseprite file', detail: envelope.color.palette };
});

// ---------------------------------------------------------------------------
// 2. Into the store.
await attempt('2a: loadProject opens every layer and frame, unchanged: roles, locks, the equipment offsets by frame id, durations', () => {
  const { ok } = openInStore();
  const s = st();
  const eq = s.layers[2].equipment;
  return {
    ok: ok && s.layers.length === 4 && same(s.layers.map((l) => l.role), ['art', 'art', 'equipment', 'reference']) && s.layers[0].locked === true && s.activeLayer === 2
      && same(eq.offsets, { F5: { x: 1, y: 0 }, F7: { x: 1, y: 1 } }) && same(s.frames.map((f) => f.durationMs), [100, 110, 120, 130]) && s.hasAttemptedEdit === false
      && s.frames.every((f, k) => f.cels.every((c, i) => sameBytes(c, opened.sprite.frames[k].cels[i]))),
    detail: { ok, layers: s.layers.length },
  };
});
await attempt('1f: the document check refuses a bad tag or a bad file record', () => {
  seq = 0;
  const { envelope } = O.openedProject(opened.sprite, 'k', fixedIds(), 1000);
  const badTag = P.validateProject({ ...envelope, tags: [{ ...envelope.tags[0], to: 9 }] });
  const badRec = P.validateProject({ ...envelope, asepriteFile: { ...envelope.asepriteFile, fromFile: { ...envelope.asepriteFile.fromFile, notes: 'no' } } });
  const badPal = [['#ff0000'], [[1, 2, 3]], [[1, 2, 3, 256]], [[1, 2, 3, 1.5]], []].map((palette) => P.validateProject({ ...envelope, asepriteFile: { ...envelope.asepriteFile, palette } })).some((v) => v.ok) ? { ok: true } : { ok: false };
  const badMark = P.validateProject({ ...envelope, asepriteFile: { ...envelope.asepriteFile, layers: { L1: { opacity: true } } } });
  return { ok: !badTag.ok && !badRec.ok && !badPal.ok && !badMark.ok && P.validateProject(envelope).ok, detail: [badTag.ok, badRec.ok, badPal.ok, badMark.ok] };
});
await attempt('2b: the store holds the tags and the file\'s record, and toProject writes them back; the document validates', () => {
  openInStore();
  const p = st().toProject();
  const v = P.validateProject(p);
  return { ok: same(st().tags, fileTags) && st().asepriteFile !== null && v.ok && same(p.tags, fileTags) && same(p.asepriteFile.palette, FILE_PAL), detail: v.ok ? [p.tags, p.asepriteFile] : v.error };
});
await attempt('2c: one art layer with tags still writes v2, so the tags are not lost', () => {
  const one = AL.openAsepriteLayers(read.sprite, 'k');
  const s1 = { ...one.sprite, layers: [one.sprite.layers[1]], frames: one.sprite.frames.map((f) => ({ ...f, cels: [f.cels[1]] })) };
  s1.layers[0] = { ...s1.layers[0], name: 'Layer 1' };
  openInStore(s1);
  const p = st().toProject();
  return { ok: p.schemaVersion === 2 && same(p.tags, fileTags), detail: [p.schemaVersion, p.tags] };
});
await attempt('2d: the document opened again from toProject gives the same layers, tags and record', () => {
  openInStore();
  const p = st().toProject();
  const cels = st().frames.flatMap((f) => f.cels);
  const drawings = st().layers.filter((l) => l.equipment).map((l) => l.equipment.drawing);
  const active = st().pixels;
  st().reset();
  const ok = st().loadProject(p, active, [...cels, ...drawings]);
  return { ok: ok && same(st().tags, fileTags) && st().layers.length === 4 && same(st().asepriteFile.palette, p.asepriteFile.palette), detail: ok };
});

// ---------------------------------------------------------------------------
// 3. Tags with every frame change, and undo (HQ -069).
const tagsNow = () => st().tags.map((t) => [t.name, t.from, t.to]);
const W0 = [['Walk', 0, 3], ['Step', 1, 2], ['Pose', 3, 3]];
async function tagCase(name, act, want) {
  await attempt(name, () => {
    openInStore();
    act();
    const after = tagsNow();
    st().undo();
    const undone = tagsNow();
    st().redo();
    const redone = tagsNow();
    return { ok: same(after, want) && same(undone, W0) && same(redone, want), detail: { after, undone, redone } };
  });
}
await tagCase('3a: a frame added after frame 1 (Walk\'s first, before Step) joins Walk and moves Step and Pose on; undo and redo put them back exactly', () => { st().setActiveFrame(0); st().addFrame(); }, [['Walk', 0, 4], ['Step', 2, 3], ['Pose', 4, 4]]);
await tagCase('3b: a frame added after a tag\'s last frame joins it (Step 1-2 gets frame 3), as Aseprite does', () => { st().setActiveFrame(2); st().addFrame(); }, [['Walk', 0, 4], ['Step', 1, 3], ['Pose', 4, 4]]);
await tagCase('3c: a frame added after the last frame joins every tag ending there', () => { st().setActiveFrame(3); st().addFrame(); }, [['Walk', 0, 4], ['Step', 1, 2], ['Pose', 3, 4]]);
await tagCase('3d: a duplicate follows the same rule as an added frame', () => { st().setActiveFrame(1); st().duplicateFrame(); }, [['Walk', 0, 4], ['Step', 1, 3], ['Pose', 4, 4]]);
await tagCase('3e: deleting a tag\'s first frame shrinks it from the front', () => { st().setActiveFrame(1); st().deleteFrame(); }, [['Walk', 0, 2], ['Step', 1, 1], ['Pose', 2, 2]]);
await tagCase('3f: deleting a tag\'s last frame shrinks it from the back', () => { st().setActiveFrame(2); st().deleteFrame(); }, [['Walk', 0, 2], ['Step', 1, 1], ['Pose', 2, 2]]);
await tagCase('3g: deleting a one-frame tag\'s frame removes that tag only', () => { st().setActiveFrame(3); st().deleteFrame(); }, [['Walk', 0, 2], ['Step', 1, 2]]);
await tagCase('3h: moving a frame out of a tag shrinks it and the frame takes the others\' place', () => { st().moveFrame(1, 3); }, [['Walk', 0, 3], ['Step', 1, 1], ['Pose', 2, 3]]);
await tagCase('3i: moving a one-frame tag\'s frame takes the tag with it', () => { st().moveFrame(3, 0); }, [['Walk', 1, 3], ['Step', 2, 3], ['Pose', 0, 0]]);
await attempt('3j: several changes, then undo all the way, give the file\'s tags exactly; the colors stay', () => {
  openInStore();
  st().setActiveFrame(3); st().deleteFrame();
  st().setActiveFrame(0); st().addFrame();
  st().moveFrame(2, 0);
  st().undo(); st().undo(); st().undo();
  return { ok: same(st().tags, fileTags), detail: st().tags };
});
await attempt('3k: a stroke between frame changes keeps the tags of its step', () => {
  openInStore();
  st().setActiveFrame(0); st().addFrame();
  const after = tagsNow();
  st().setActiveLayer(1);
  st().beginStroke(); st().paintPixel(0, 0, '#00ff00'); st().endStroke();
  st().undo();
  const back = tagsNow();
  st().undo();
  return { ok: same(back, after) && same(tagsNow(), W0), detail: [after, back, tagsNow()] };
});
await attempt('3l: the tag rules alone, pure: insert, delete, move at every place over overlapping tags keep ranges inside the frames', () => {
  const tags = [{ name: 'A', from: 0, to: 2, direction: 'forward', repeat: 0 }, { name: 'B', from: 2, to: 4, direction: 'forward', repeat: 0 }, { name: 'C', from: 4, to: 4, direction: 'forward', repeat: 0 }];
  const bad = [];
  for (let at = 0; at <= 5; at++) { const t = T.tagsAfterInsert(tags, at); if (T.tagsError(t, 6)) bad.push(['insert', at]); }
  for (let at = 0; at < 5; at++) { const t = T.tagsAfterDelete(tags, at); if (T.tagsError(t, 4)) bad.push(['delete', at]); }
  for (let a = 0; a < 5; a++) for (let b = 0; b < 5; b++) { const t = T.tagsAfterMove(tags, a, b); if (T.tagsError(t, 5) || t.length !== 3) bad.push(['move', a, b]); }
  return { ok: bad.length === 0 && same(T.tagsAfterInsert(tags, 3).map((t) => [t.from, t.to]), [[0, 3], [2, 5], [5, 5]]), detail: bad };
});
await attempt('3m: the check refuses a tag past the frames, a bad direction, a bad color, too many tags', () => {
  const t = (o) => [{ name: 'A', from: 0, to: 0, direction: 'forward', repeat: 0, ...o }];
  return !!T.tagsError(t({ to: 3 }), 2) && !!T.tagsError(t({ to: 2 }), 2) && !!T.tagsError(t({ direction: 'up' }), 2) && !!T.tagsError(t({ color: [1, 2] }), 2) && !!T.tagsError(Array.from({ length: 257 }, () => t({})[0]), 2) && T.tagsError(t({}), 1) === null;
});

// ---------------------------------------------------------------------------
// 4. An older version of the site (HQ -069): main before L4 part 2.
// A frozen copy of src/lib/spriteProject.ts as main had it before L4
// (cd04c677, sha256 ca5454c5...6239), the em dashes in its comments written
// as hyphens and nothing else changed, so this test needs no git history
// (AUDIT p2 L3). Pinned by its own sha256.
const PRE_L4_PROJECT = path.join(ROOT, 'scripts/fixtures/pre-l4/spriteProject.ts.txt');
const PRE_L4_SHA256 = 'f8967cb472abef56f2ed78bd16d7b057725e68c1d9b2be57bc0e21306655fd0d';
await attempt('4a: the document with tags and the file\'s record still validates on main as it was before L4 (cd04c677, frozen copy)', async () => {
  const src = fs.readFileSync(PRE_L4_PROJECT, 'utf8');
  const sha = createHash('sha256').update(src).digest('hex');
  if (sha !== PRE_L4_SHA256) return { ok: false, detail: `the frozen copy changed: ${sha}` };
  const oldPath = path.join(ROOT, 'src/lib', '.old-spriteProject-l4test.ts');
  fs.writeFileSync(oldPath, src);
  try {
    await build({ entryPoints: [oldPath], bundle: true, platform: 'node', format: 'esm', outfile: path.join(OUT, 'oldProject.mjs'), logLevel: 'error', tsconfig: path.join(ROOT, 'tsconfig.json') });
  } finally { fs.rmSync(oldPath, { force: true }); }
  const Old = await import(pathToFileURL(path.join(OUT, 'oldProject.mjs')).href);
  openInStore();
  const p = st().toProject();
  const v = Old.validateProject(JSON.parse(JSON.stringify(p)));
  return { ok: v.ok === true && p.tags.length === 3, detail: v };
});

// ---------------------------------------------------------------------------
// 5. The download's document from the store.
await attempt('5a: the store\'s layers, frames, tags and the file\'s palette make the writer\'s document; written and opened again they agree', async () => {
  openInStore();
  st().setActiveFrame(0); st().addFrame();
  const s = st();
  const doc = AL.asepriteLayersDocument({ width: s.width, height: s.height, layers: s.layers, frames: s.frames, tags: s.tags, palette: s.asepriteFile?.palette });
  const back = await R.readAseprite(await W.encodeAsepriteLayers(doc), { layers: true });
  const o = AL.openAsepriteLayers(back.sprite, 'k');
  return {
    ok: back.ok && o.ok && back.sprite.frames.length === 5 && same(back.sprite.tags.map((t) => [t.name, t.from, t.to, t.color ?? null]), [['Walk', 0, 4, [10, 200, 30]], ['Step', 2, 3, null], ['Pose', 4, 4, null]])
      && same(back.sprite.paletteEntries, FILE_PAL) && same(back.sprite.palette, ['#ff0000', '#00ff00', '#5a5a5a', '#0000ff', '#123456', '#0a141e']) && same(o.sprite.layers.map((l) => l.role), ['art', 'art', 'equipment', 'reference']),
    detail: back.ok ? back.sprite.tags : back,
  };
});
await attempt('5b: the download\'s lines come from the file\'s record for layers still there', () => {
  const rec = { palette: undefined, fromFile: { indexed: true, grayscale: false, slices: false, pixelRatio: null, notes: [] }, layers: { L1: { asNormal: true }, gone: { background: true } } };
  const layers = [{ id: 'L1', name: 'Body' }, { id: 'L2', name: 'Hat' }];
  const ask = AL.downloadLines(layers.map((l) => ({ name: l.name, ...(rec.layers[l.id] ?? {}) })), rec.fromFile);
  return same(ask, { lines: ['These layers are saved as Normal at full opacity: Body.'], notKept: ['Indexed color mode (saved as full color)'] });
});

// ---------------------------------------------------------------------------
// 6. P4's snap offer meets a file of several layers (HQ 2026-12-23-098).
await attempt('6a: on opening, the offer counts the colors outside the project palette on the layer drawn on, and names it, since there are several art layers', () => {
  openInStore();
  st().setActiveLayer(1); // Body, red: outside a palette of grey only
  const s = st();
  const scope = PP.snapScope(s.selectedFrameIds.length, s.frames.length);
  const n = PP.countOutside(s.remapColorsIn(scope).map((c) => c.key), ['#5a5a5a']);
  const art = s.layers.filter((l) => l.role !== 'reference');
  const layer = art.length > 1 ? s.layers[s.activeLayer].name : null;
  return { ok: n === 1 && layer === 'Body' && PP.snapOfferLine(n, layer, false).includes('Body'), detail: { n, layer, line: PP.snapOfferLine(n, layer, false) } };
});

// ---------------------------------------------------------------------------
// 7. AUDIT part 2 round 1 (2026-12-24-015): its four Lows and its three
// missed mutants.
const read7 = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const oneLayerFile = async (tags) => {
  const px = new Uint8ClampedArray(4 * 4 * 4).fill(255);
  return R.readAseprite(await W.encodeAsepriteLayers(AL.asepriteLayersDocument({
    width: 4, height: 4,
    layers: [{ name: 'Layer 1', visible: true, locked: false, role: 'art' }],
    frames: [{ id: 'a', durationMs: 100, cels: [px] }],
    tags,
  })), { layers: true });
};
await attempt('7a (L1): a tag name past 256 characters still opens, cut by whole characters, never through an emoji; the store takes it and the document validates', async () => {
  // Characters 0 to 254 are a, then an emoji whose first half is at 255.
  const long = 'a'.repeat(255) + '\u{1F600}' + 'b'.repeat(60);
  const r = await oneLayerFile([{ name: long, from: 0, to: 0, direction: 'forward', repeat: 0 }]);
  if (!r.ok) return { ok: false, detail: r };
  const o = AL.openAsepriteLayers(r.sprite, 'long.aseprite');
  if (!o.ok) return { ok: false, detail: o };
  const name = o.sprite.tags[0].name;
  const line = o.sprite.notice.lines.find((l) => l.includes('aaaa'));
  openInStore(o.sprite);
  const p = st().toProject();
  const v = P.validateProject(p);
  return { ok: r.sprite.tags[0].name === long && name === 'a'.repeat(255) && !!line && !line.includes('\u{1F600}') && !line.includes('ab') && v.ok && p.tags[0].name === name && T.tagsError(p.tags, 1) === null, detail: [name.length, v.ok ? 'valid' : v.error] };
});
await attempt('7b (L1): the opened file\'s notice shows only once the file has opened, not over the refusal', () =>
  /\{openedNotice && noticeOpen && !loadError && \(/.test(read7('src/components/sprites/PixelEditorBody.tsx')));
await attempt('7c (L4): the project name (100) and the download\'s name (80) are cut by whole characters, never through an emoji', () => {
  const name = O.projectNameFor('a'.repeat(99) + '\u{1F600}' + 'z.aseprite');
  const body = read7('src/components/sprites/PixelEditorBody.tsx');
  return { ok: name === 'a'.repeat(99) && O.projectNameFor('a'.repeat(98) + '\u{1F600}' + 'z.ase') === 'a'.repeat(98) + '\u{1F600}' && /a\.download = `\$\{cutName\(\(s\.projectName \|\| 'sprite'\)\.replace\([^`]*\), 80\)\}\.aseprite`;/.test(body), detail: name.length };
});
await attempt('7d (AUDIT ONE): a file of one frame and one layer with a tag keeps the tag through toProject', async () => {
  const r = await oneLayerFile([{ name: 'Idle', from: 0, to: 0, direction: 'forward', repeat: 0 }]);
  const o = AL.openAsepriteLayers(r.sprite, 'one.aseprite');
  openInStore(o.sprite);
  const p = st().toProject();
  return { ok: p.schemaVersion === 2 && same(p.tags.map((t) => [t.name, t.from, t.to]), [['Idle', 0, 0]]) && P.validateProject(p).ok, detail: [p.schemaVersion, p.tags] };
});
await attempt('7e (AUDIT DLPAL): the body\'s download passes the tags and the file\'s palette to the writer\'s document', () =>
  /asepriteLayersDocument\(\{ width: s\.width, height: s\.height, layers: s\.layers, frames, tags: s\.tags, palette: s\.asepriteFile\?\.palette \}\)/.test(read7('src/components/sprites/PixelEditorBody.tsx')));
await attempt('7f (AUDIT RACE): the landing drops a read that a later choice replaced, before and after the Worker', () => {
  const src = read7('src/components/sprites/EditorLanding.tsx');
  const h = src.slice(src.indexOf('async function handleAsepriteFile'), src.indexOf('function handleUploadLoaded'));
  return /const choice = \+\+choiceRef\.current;/.test(h)
    && /if \(!liveRef\.current \|\| choice !== choiceRef\.current\) return null;\s+const read = await readAsepriteLayersInWorker\(bytes, file\.name\);\s+if \(!liveRef\.current \|\| choice !== choiceRef\.current\) return null;\s+if \(!read\.ok\)/.test(h);
});

// ---------------------------------------------------------------------------
// 8. DESIGN 2026-12-24-028 (AUDIT p4 R2-L1): the snap offer past a clean
// layer drawn on; and DESIGN 2026-12-24-027: the download's words.
const stub = (counts) => (k) => counts[k] ?? 0;
const lay = (visible, locked, role) => ({ visible, locked, role });
await attempt('8a (-028): the offer names the layer drawn on while it has colors outside; else the first shown, unlocked art layer, top to bottom; reference layers never', () => {
  const ls = [lay(true, false, 'art'), lay(true, false, 'art'), lay(false, false, 'art'), lay(true, true, 'art'), lay(true, false, 'reference'), lay(true, false, 'art')];
  const r = [
    EL.snapOfferLayer(5, ls, stub({ 5: 2, 1: 9 })), // drawn on has some
    EL.snapOfferLayer(5, ls, stub({ 4: 7, 3: 6, 2: 5, 1: 3, 0: 8 })), // reference, locked, hidden passed over; the higher of 1 and 0
    EL.snapOfferLayer(5, ls, stub({ 4: 7, 3: 6, 2: 5 })), // none that counts
    EL.snapOfferLayer(0, ls, stub({ 1: 4 })),
  ];
  return { ok: same(r, [{ layer: 5, n: 2 }, { layer: 1, n: 3 }, { layer: 5, n: 0 }, { layer: 1, n: 4 }]) && EL.nowDrawingOnLine('Body') === 'Now drawing on "Body".', detail: r };
});
await attempt('8b (-028): Remap\'s colors for any layer are what it lists with that layer drawn on, an equipment layer\'s from its drawing', () => {
  openInStore();
  const out = [];
  for (const scope of ['all', 'frame']) {
    for (const k of [0, 1, 2]) {
      // Asked from another layer, so the equipment layer (2) is read as not drawn on.
      st().setActiveLayer(k === 1 ? 2 : 1);
      const other = st().remapColorsInLayer(scope, k).map((c) => `${c.key}:${c.count}`).join();
      st().setActiveLayer(k);
      const there = st().remapColorsIn(scope).map((c) => `${c.key}:${c.count}`).join();
      out.push([scope, k, other === there && there.length > 0]);
    }
  }
  return { ok: out.every((x) => x[2]), detail: out };
});
await attempt('8c (-028): opened with the layer drawn on clean (Hat, green), the offer names Body, the first shown art layer with colors outside; the locked Shadow and the reference Guide are passed over', () => {
  openInStore();
  const s = st();
  const scope = PP.snapScope(s.selectedFrameIds.length, s.frames.length);
  const count = (pal) => (j) => PP.countOutside(s.remapColorsInLayer(scope, j).map((c) => c.key), pal);
  const a = EL.snapOfferLayer(s.activeLayer, s.layers, count(['#00ff00', '#5a5a5a']));
  const b = EL.snapOfferLayer(s.activeLayer, s.layers, count(['#00ff00', '#ff0000']));
  const c = EL.snapOfferLayer(s.activeLayer, s.layers, count(['#5a5a5a']));
  return { ok: s.layers[s.activeLayer].name === 'Hat' && same(a, { layer: 1, n: 1 }) && same(b, { layer: 2, n: 0 }) && same(c, { layer: 2, n: 1 }) && PP.snapOfferLine(a.n, s.layers[a.layer].name, true).startsWith('Layer "Body" has 1 color'), detail: [s.activeLayer, a, b, c] };
});
await attempt('8d (-028): "Preview snap" first makes the named layer the one drawn on and says so; "Not now" leaves the layer drawn on as it was', () => {
  const body = read7('src/components/sprites/PixelEditorBody.tsx');
  const preview = body.slice(body.indexOf('const previewSnap = useCallback'), body.indexOf('const notNowSnap = useCallback'));
  const notNow = body.slice(body.indexOf('const notNowSnap = useCallback'), body.indexOf('const notNowSnap = useCallback') + 400);
  return /const o = offerCount\(\);/.test(preview) && /if \(o && o\.n > 0 && o\.layerIndex !== st\.activeLayer\) \{\s*st\.setActiveLayer\(o\.layerIndex\);/.test(preview)
    && /say\(nowDrawingOnLine\(now\.layers\[o\.layerIndex\]\?\.name \?\? ''\), PALETTE_LINE_MS\)/.test(preview) && preview.indexOf('setActiveLayer') < preview.indexOf('openRemap(')
    && !/setActiveLayer/.test(notNow);
});
await attempt('8e (-027 item 1): with nothing to say the press downloads at once; the dialog\'s Download has focus; the button carries "Keeps your layers, tags and frame timing." as its description and tooltip', () => {
  const body = read7('src/components/sprites/PixelEditorBody.tsx');
  const dialog = read7('src/components/sprites/EditorAsepriteDialog.tsx');
  return /if \(!ask \|\| \(ask\.lines\.length === 0 && ask\.notKept\.length === 0\)\) \{ void doAsepriteDownload\(\); return; \}/.test(body)
    && /autoFocus\s*onClick=\{onDownload\}/.test(dialog) && !/autoFocus\s*onClick=\{onCancel\}/.test(dialog)
    // The Download menu (HQ 2026-12-29-083): the Aseprite file is its third
    // item, with "Keeps layers and frame timing" under its name.
    && /onAseprite=\{heldWhileRemap\(askAseprite\)\}/.test(body)
    && /item\('aseprite', W\.aseprite, W\.asepriteLine, onAseprite\)/.test(read7('src/components/sprites/EditorDownloadMenu.tsx'))
    && /\{ASE_LAYERS_WORDS\.notKeptHeading\}/.test(dialog) && /notKept\.map\(\(l\) => <li key=\{l\}>\{l\}<\/li>\)/.test(dialog);
});
await attempt('8f (-027 item 5): an opened Aseprite file\'s draft is "from an Aseprite file", and the document keeps the kinds of notes; a bad kind is refused', () => {
  seq = 0;
  const { envelope } = O.openedProject(opened.sprite, 'k', fixedIds(), 1000);
  const withNotes = { ...envelope, asepriteFile: { ...envelope.asepriteFile, fromFile: { ...envelope.asepriteFile.fromFile, notes: ['cels', 'sprite'] } } };
  const bad = [true, ['frames'], ['cels', 'cels'], undefined].map((notes) => P.validateProject({ ...envelope, asepriteFile: { ...envelope.asepriteFile, fromFile: { ...envelope.asepriteFile.fromFile, notes } } }).ok);
  return { ok: envelope.source.kind === 'aseprite' && P.validateProject(withNotes).ok && same(bad, [false, false, false, false]), detail: [envelope.source, bad] };
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
