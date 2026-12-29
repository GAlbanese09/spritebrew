// scripts/editor-layers-test.mjs
//
// Layers L1 (HQ 2026-12-21-031; build/layers-plan.md and
// build/layers-l1-design.md; DESIGN's words 2026-12-21-035): the document's
// schema v2 in src/lib/spriteProject.ts, the pure layer helpers in
// src/lib/editorLayers.ts, the store's layers in
// src/components/sprites/editorStore.ts, and a layered draft through the
// real IndexedDbDraftStore over an in-memory stand-in for idb. Run from the
// repo root: `node scripts/editor-layers-test.mjs`. Every picture is made up
// here. It runs on a tree without layers too, and fails there.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.editor-layers-test');
fs.mkdirSync(OUT, { recursive: true });
const has = (rel) => fs.existsSync(path.join(ROOT, rel));
const read = (rel) => (has(rel) ? fs.readFileSync(path.join(ROOT, rel), 'utf8') : '');

let failed = 0;
let passed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  ${JSON.stringify(detail)}`}`);
  if (ok) passed++; else failed++;
}
async function attempt(name, fn) {
  try {
    const r = await fn();
    if (r && typeof r === 'object' && 'ok' in r) check(name, r.ok, r.detail);
    else check(name, !!r);
  } catch (e) { check(name, false, { error: String(e && e.message ? e.message : e).slice(0, 200) }); }
}

// An in-memory stand-in for the idb package: enough of openDB for the draft
// store (keyPath manifests with two indexes, out-of-line payloads).
const FAKE_IDB = `
const dbs = (globalThis.__idb ??= new Map());
function storeOf(db, name) {
  if (!db.stores.has(name)) db.stores.set(name, new Map());
  return db.stores.get(name);
}
function api(db, name) {
  const m = storeOf(db, name);
  return {
    async get(k) { return m.get(k); },
    async put(v, k) { m.set(k ?? v.draftId, v); },
    async delete(k) { m.delete(k); },
    async getAll() { return [...m.values()]; },
    async getAllKeys() { return [...m.keys()]; },
  };
}
export async function openDB(name) {
  if (!dbs.has(name)) dbs.set(name, { stores: new Map() });
  const db = dbs.get(name);
  return {
    get: (s, k) => api(db, s).get(k),
    getAllFromIndex: async (s, index, value) => {
      const all = [...storeOf(db, s).values()];
      const field = index === 'by-projectKey' ? 'projectKey' : 'updatedAt';
      const hit = value === undefined ? all : all.filter((m) => m[field] === value);
      return hit.sort((a, b) => a[field] < b[field] ? -1 : a[field] > b[field] ? 1 : 0);
    },
    transaction: (stores) => {
      const list = Array.isArray(stores) ? stores : [stores];
      return { objectStore: (s) => api(db, s), store: api(db, list[0]), done: Promise.resolve() };
    },
    close() {},
  };
}
`;
fs.writeFileSync(path.join(OUT, 'fake-idb.mjs'), FAKE_IDB);

const entries = {
  spriteProject: path.join(ROOT, 'src/lib/spriteProject.ts'),
  editorFrames: path.join(ROOT, 'src/lib/editorFrames.ts'),
  editorStore: path.join(ROOT, 'src/components/sprites/editorStore.ts'),
};
if (has('src/lib/editorLayers.ts')) entries.editorLayers = path.join(ROOT, 'src/lib/editorLayers.ts');
entries.draftStore = path.join(ROOT, 'src/lib/editorRecovery/indexedDbDraftStore.ts');
entries.editorCopy = path.join(ROOT, 'src/lib/editorCopy.ts');
await build({
  entryPoints: entries,
  bundle: true, platform: 'node', format: 'esm', outdir: OUT, logLevel: 'error',
  tsconfig: path.join(ROOT, 'tsconfig.json'), outExtension: { '.js': '.mjs' },
  external: ['zustand', 'zustand/*'],
  plugins: [{ name: 'fake-idb', setup(b) { b.onResolve({ filter: /^idb$/ }, () => ({ path: path.join(OUT, 'fake-idb.mjs') })); } }],
});
const load = (name) => (entries[name] ? import(pathToFileURL(path.join(OUT, `${name}.mjs`)).href) : Promise.resolve({}));
const P = await load('spriteProject');
const F = await load('editorFrames');
const S = await load('editorStore');
const Ly = await load('editorLayers');
const D = await load('draftStore');
const { useEditorStore, selectHasPixelChanges, selectHasPictureChanges, framesForDraft } = S;

globalThis.ImageData ??= class ImageData {
  constructor(data, width, height) { this.data = data; this.width = width; this.height = height; }
};

// ---- Pictures ----
const W = 4, H = 3, SIZE = W * H * 4;
const px = (rgba) => { const b = new Uint8ClampedArray(SIZE); for (let i = 0; i < SIZE; i += 4) b.set(rgba, i); return b; };
const at = (buf, x, y) => Array.from(buf.slice((y * W + x) * 4, (y * W + x) * 4 + 4));
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const RED = [200, 10, 10, 255], BLUE = [10, 10, 200, 255];
const key = (r, g, b) => (r << 16) | (g << 8) | b;
const toGreen = () => new Map([[key(0, 0, 255), key(0, 255, 0)]]);
const st = () => useEditorStore.getState();
function fresh(frames = 1) {
  st().reset();
  if (frames === 1) {
    st().loadFrame('current', px(RED), W, H);
  } else {
    st().loadFrames(Array.from({ length: frames }, (_, i) => ({ id: `f${i}`, durationMs: 100, pixels: px([i * 40, 0, 0, 255]) })), W, H);
  }
}
const projected = () => st().frames.every((f) => !f.cels || f.cels[st().activeLayer] === f.pixels);
const stroke = (x, y, color = '#0000ff') => { st().beginStroke(); st().paintPixel(x, y, color); st().endStroke(); };

const v1 = () => P.createBlankProject?.({ width: W, height: H }) ?? null;
function v2Doc(over = {}) {
  const base = P.createBlankProject({ width: W, height: H });
  const layers = [
    { id: 'la', name: 'Layer 1', visible: true, locked: false, role: 'art' },
    { id: 'lb', name: 'Layer 2', visible: true, locked: false, role: 'art' },
  ];
  const frames = base.frames.map((f) => ({ ...f, cels: layers.map((l) => ({ layerId: l.id, pixelRef: { kind: 'memory', key: `cel:${f.id}@${l.id}` } })) }));
  return { ...base, schemaVersion: 2, layers, frames, ...over };
}

// ---- a. The document (schema v2) ----
await attempt('a1: v2 is its own version beside v1, which stays the current one', () =>
  P.SPRITE_PROJECT_SCHEMA_VERSION === 1 && P.SPRITE_PROJECT_SCHEMA_VERSION_LAYERS === 2 && P.DEFAULT_LAYER_NAME === 'Layer 1');
await attempt('a2: a v1 document still validates', () => P.validateProject(v1()).ok === true);
await attempt('a3: a v2 document with layers and aligned cels validates', () => {
  const r = P.validateProject(v2Doc());
  return { ok: r.ok === true, detail: r };
});
await attempt('a4: v2 is refused with no layers, a duplicate id, an id with @, no name, or non-boolean flags', () => {
  const d = v2Doc();
  const bad = [
    { ...d, layers: [] },
    { ...d, layers: [d.layers[0], { ...d.layers[1], id: 'la' }], frames: d.frames.map((f) => ({ ...f, cels: f.cels.map((c) => ({ ...c, layerId: 'la' })) })) },
    { ...d, layers: [d.layers[0], { ...d.layers[1], id: 'l@b' }] },
    { ...d, layers: [d.layers[0], { ...d.layers[1], name: '   ' }] },
    { ...d, layers: [d.layers[0], { ...d.layers[1], visible: 'yes' }] },
    { ...d, layers: [d.layers[0], { ...d.layers[1], locked: 1 }] },
    { ...d, layers: [d.layers[0], { ...d.layers[1], role: 'equipment' }] },
  ];
  const r = bad.map((b) => P.validateProject(b).ok);
  return { ok: r.every((x) => x === false), detail: r };
});
await attempt('a5: v2 is refused when a frame\'s cels do not follow the layers one for one, in order, with valid refs', () => {
  const d = v2Doc();
  const f = d.frames[0];
  const bad = [
    { ...d, frames: [{ ...f, cels: undefined }] },
    { ...d, frames: [{ ...f, cels: [f.cels[0]] }] },
    { ...d, frames: [{ ...f, cels: [f.cels[1], f.cels[0]] }] },
    { ...d, frames: [{ ...f, cels: [f.cels[0], { layerId: 'lb', pixelRef: { kind: 'nope' } }] }] },
  ];
  const r = bad.map((b) => P.validateProject(b).ok);
  return { ok: r.every((x) => x === false), detail: r };
});
await attempt('a6: versions other than 1 and 2 are still refused; v1 never needs layers', () =>
  P.validateProject({ ...v1(), schemaVersion: 3 }).ok === false && P.validateProject({ ...v1(), layers: 'ignored' }).ok === true);
await attempt('a7: celIds: a v1 document\'s are its frame ids, a v2 document\'s frameId@layerId frame by frame', () => {
  const d = v2Doc();
  const fid = d.frames[0].id;
  const one = v1();
  return same(P.celIds(one), [one.frames[0].id]) && same(P.celIds(d), [`${fid}@la`, `${fid}@lb`]);
});
await attempt('a8: projectLayers gives v1 one default layer; activeSite finds the cel with the active key', () => {
  const one = P.projectLayers(v1(), 'x');
  const d = v2Doc();
  d.frames[0].cels[1].pixelRef = { kind: 'memory', key: P.ACTIVE_FRAME_MEMORY_KEY };
  const s2 = P.activeSite(d);
  return one.length === 1 && one[0].id === 'x' && one[0].name === 'Layer 1' && one[0].visible && !one[0].locked
    && s2.frame === 0 && s2.layer === 1 && P.isDefaultLayer(one[0]) && !P.isDefaultLayer({ ...one[0], name: 'Hero' });
});

// ---- b. The pure helpers ----
await attempt('b1: DESIGN -035 words, as given', () =>
  Ly.LAYERS_LABEL === 'Layers' && Ly.ADD_LAYER_LABEL === 'Add layer' && Ly.DELETE_LAYER_LABEL === 'Delete layer'
  && Ly.MOVE_LAYER_UP_LABEL === 'Move layer up' && Ly.MOVE_LAYER_DOWN_LABEL === 'Move layer down' && Ly.RENAME_LAYER_LABEL === 'Rename layer'
  && Ly.LAST_LAYER_REASON === 'A sprite needs at least one layer.'
  && Ly.LOCKED_LAYER_LINE === 'This layer is locked. Unlock it to draw.'
  && Ly.HIDDEN_LAYER_LINE === 'This layer is hidden. Show it to draw on it.'
  && Ly.LAYER_LIMIT_LINE === 'No room for another layer at this size and frame count. Delete a layer, or work with fewer frames.'
  && Ly.visibilityLabel('Hero', true) === 'Hide layer Hero' && Ly.visibilityLabel('Hero', false) === 'Show layer Hero'
  && Ly.lockLabel('Hero', false) === 'Lock layer Hero' && Ly.lockLabel('Hero', true) === 'Unlock layer Hero');
await attempt('b2: next layer names go one past the highest "Layer N"; names are trimmed to 64, empty refused', () => {
  const L = (names) => names.map((name, i) => ({ id: `l${i}`, name, visible: true, locked: false, role: 'art' }));
  return Ly.nextLayerName(L(['Layer 1'])) === 'Layer 2' && Ly.nextLayerName(L(['Layer 1', 'Layer 3'])) === 'Layer 4'
    && Ly.nextLayerName(L(['Hero', 'Sword'])) === 'Layer 3'
    && Ly.cleanLayerName('  a   b ') === 'a b' && Ly.cleanLayerName('   ') === null && Ly.cleanLayerName('x'.repeat(80)).length === 64;
});
await attempt('b3: a locked layer says so first, then a hidden one; a shown, unlocked layer allows drawing', () => {
  const l = { id: 'a', name: 'A', visible: true, locked: false, role: 'art' };
  return Ly.blockedReason(l) === null && Ly.blockedReason({ ...l, locked: true, visible: false }) === Ly.LOCKED_LAYER_LINE
    && Ly.blockedReason({ ...l, visible: false }) === Ly.HIDDEN_LAYER_LINE && Ly.blockedReason(undefined) === null;
});
await attempt('b4: inserting, deleting and moving cels keeps every frame\'s pixels on the active layer, and never changes a cel', () => {
  const a = px(RED), b = px(BLUE);
  const frames = [{ id: 'f', durationMs: 100, pixels: a }];
  const two = Ly.insertLayerCels(frames, 1, SIZE, 1);
  const ok1 = two[0].cels.length === 2 && two[0].cels[0] === a && two[0].pixels === two[0].cels[1] && two[0].cels[1].every((v) => v === 0);
  const withB = [{ ...two[0], cels: [a, b], pixels: b }];
  const moved = Ly.moveLayerCels(withB, 1, 0, 0);
  const ok2 = moved[0].cels[0] === b && moved[0].cels[1] === a && moved[0].pixels === b;
  const gone = Ly.deleteLayerCels(withB, 1, 0);
  const ok3 = gone[0].cels.length === 1 && gone[0].cels[0] === a && gone[0].pixels === a;
  const last = Ly.deleteLayerCels(gone, 0, 0);
  return { ok: ok1 && ok2 && ok3 && last[0].cels.length === 1 && same(a, px(RED)), detail: [ok1, ok2, ok3] };
});
await attempt('b5: the composite lays visible layers bottom to top at full opacity; hidden ones are left out; one shown layer is itself', () => {
  const base = px(RED);
  const top = new Uint8ClampedArray(SIZE); top.set(BLUE, 0); top.set([0, 255, 0, 128], 4);
  const L = [{ id: 'a', visible: true }, { id: 'b', visible: true }];
  const c = Ly.compositeCels([base, top], L, W, H);
  const p1 = at(c, 0, 0), p2 = at(c, 1, 0), p3 = at(c, 2, 0);
  const hidden = Ly.compositeCels([base, top], [L[0], { id: 'b', visible: false }], W, H);
  const none = Ly.compositeCels([base, top], [{ id: 'a', visible: false }, { id: 'b', visible: false }], W, H);
  return {
    ok: same(p1, BLUE) && same(p3, RED) && p2[3] === 255 && p2[1] > 100 && p2[0] < 120
      && hidden === base && none.every((v) => v === 0),
    detail: [p1, p2, p3],
  };
});
await attempt('b6: one pixel of the composite matches the whole composite there, live buffer included', () => {
  const base = px(RED);
  const top = new Uint8ClampedArray(SIZE); top.set([0, 255, 0, 128], 4);
  const live = new Uint8ClampedArray(SIZE); live.set([9, 9, 9, 200], 8);
  const L = [{ id: 'a', visible: true }, { id: 'b', visible: true }];
  const whole = Ly.compositeCels([base, top], L, W, H, { layer: 1, pixels: live });
  return [0, 4, 8, 12].every((i) => same(Ly.compositePixel([base, top], L, i, { layer: 1, pixels: live }), Array.from(whole.slice(i, i + 4))));
});
await attempt('b7: the limit counts frames times layers times the size', () =>
  Ly.layersFit(512, 512, 64, 1) === true && Ly.layersFit(512, 512, 64, 2) === false && Ly.layersFit(512, 512, 32, 2) === true
  && Ly.layersFit(256, 256, 64, 4) === true && Ly.layersFit(256, 256, 64, 5) === false);
await attempt('b8: a blank frame has a blank cel on every layer and a copy copies every cel, each on the same layer', () => {
  const a = px(RED), b = px(BLUE);
  const frames = [{ id: 'f', durationMs: 120, pixels: b, cels: [a, b] }];
  const blank = F.insertBlankAfter(frames, 0, W, H, 'g');
  const copy = F.duplicateAt(frames, 0, 'h');
  const nb = blank[1], nc = copy[1];
  return nb.cels.length === 2 && nb.pixels === nb.cels[1] && nb.cels.every((c) => c.every((v) => v === 0)) && nb.durationMs === 120
    && nc.cels.length === 2 && nc.pixels === nc.cels[1] && nc.cels[0] !== a && same(nc.cels[0], a) && same(nc.cels[1], b);
});
await attempt('b9: frames of one layer are made as before', () => {
  const frames = [{ id: 'f', durationMs: 100, pixels: px(RED) }];
  return F.insertBlankAfter(frames, 0, W, H, 'g')[1].cels === undefined && F.duplicateAt(frames, 0, 'h')[1].cels === undefined;
});

await attempt('b10: the canvas\'s picture: one shown layer is the live buffer itself; with more, the visible layers with the live one; a rectangle matches the whole', () => {
  const base = px(RED), live = new Uint8ClampedArray(SIZE); live.set(BLUE, 4 * 5);
  const one = [{ id: 'a', visible: true }];
  const two = [{ id: 'a', visible: true }, { id: 'b', visible: true }];
  const f1 = { id: 'f', durationMs: 100, pixels: base };
  const f2 = { id: 'f', durationMs: 100, pixels: new Uint8ClampedArray(SIZE), cels: [base, new Uint8ClampedArray(SIZE)] };
  const whole = Ly.livePicture(f2, two, W, H, 1, live);
  const rect = { x: 1, y: 1, w: 2, h: 2 };
  const part = Ly.liveRegion(f2, two, W, rect, 1, live);
  let match = true;
  for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) if (!same(at(whole, x + 1, y + 1), Array.from(part.slice((y * 2 + x) * 4, (y * 2 + x) * 4 + 4)))) match = false;
  const plainPart = Ly.liveRegion(f1, one, W, rect, 0, base);
  return Ly.livePicture(f1, one, W, H, 0, live) === live && same(at(whole, 1, 1), BLUE) && same(at(whole, 0, 0), RED) && match && same(Array.from(plainPart.slice(0, 4)), RED)
    && Ly.livePicture(f1, [{ id: 'a', visible: false }], W, H, 0, live).every((v) => v === 0);
});
await attempt('b11: a frame as shown is laid down once per cel list and layer list; switching the layer drawn on keeps it', () => {
  const two = [{ id: 'a', visible: true }, { id: 'b', visible: true }];
  const f = { id: 'f', durationMs: 100, pixels: px(RED), cels: [px(RED), px(BLUE)] };
  f.pixels = f.cels[1];
  const a = Ly.frameShown(f, two, W, H), b = Ly.frameShown(f, two, W, H);
  const moved = Ly.projectFrames([f], 0)[0];
  const c = Ly.frameShown(moved, two, W, H);
  const hidden = [two[0], { id: 'b', visible: false }];
  const d = Ly.frameShown(f, hidden, W, H);
  return a === b && c === a && d !== a && same(at(a, 0, 0), BLUE) && same(at(d, 0, 0), RED) && Ly.frameShown(f, [{ id: 'a', visible: true }], W, H) === f.pixels;
});

// ---- c. The store ----
await attempt('c1: a picture opens with one default layer and is written as v1', () => {
  fresh();
  const p = st().toProject();
  return st().layers.length === 1 && st().layers[0].name === 'Layer 1' && st().activeLayer === 0 && p.schemaVersion === 1 && P.validateProject(p).ok;
});
await attempt('c2: Add layer puts a blank "Layer 2" above the active one, active, as one step; the document becomes v2', () => {
  fresh();
  const before = st().historyIndex;
  const ok = st().addLayer();
  const s = st();
  const p = s.toProject();
  return {
    ok: ok && s.layers.length === 2 && s.layers[1].name === 'Layer 2' && s.activeLayer === 1 && s.historyIndex === before + 1
      && s.pixels.every((v) => v === 0) && projected() && p.schemaVersion === 2 && P.validateProject(p).ok
      && p.frames[0].cels[1].pixelRef.key === P.ACTIVE_FRAME_MEMORY_KEY && p.frames[0].pixelRef.key === p.frames[0].cels[0].pixelRef.key,
    detail: { layers: s.layers.length, active: s.activeLayer, v: p.schemaVersion },
  };
});
await attempt('c3: drawing on Layer 2 leaves Layer 1 as it was, and the canvas shows both', () => {
  fresh(); st().addLayer();
  stroke(1, 1, '#0000ff');
  const f = st().frames[0];
  const shown = Ly.frameImage(f, st().layers, W, H);
  return same(at(f.cels[0], 1, 1), RED) && same(at(f.cels[1], 1, 1), [0, 0, 255, 255]) && same(at(f.cels[1], 0, 0), [0, 0, 0, 0])
    && same(at(shown, 1, 1), [0, 0, 255, 255]) && same(at(shown, 0, 0), RED) && projected();
});
await attempt('c4: Undo takes the layer away again and Redo brings it back, blank', () => {
  fresh(); st().addLayer();
  st().undo();
  const a = st().layers.length === 1 && st().activeLayer === 0 && same(at(st().pixels, 0, 0), RED) && !selectHasPixelChanges(st());
  st().redo();
  return a && st().layers.length === 2 && st().activeLayer === 1 && st().pixels.every((v) => v === 0) && projected();
});
await attempt('c5: the last layer cannot be deleted; deleting the active layer makes the one below active', () => {
  fresh();
  const refused = st().deleteLayer() === false && st().layers.length === 1;
  st().addLayer(); st().addLayer();
  const names = st().layers.map((l) => l.name).join(',');
  const ok = st().deleteLayer();
  const top = refused && names === 'Layer 1,Layer 2,Layer 3' && ok && st().layers.map((l) => l.name).join(',') === 'Layer 1,Layer 2' && st().activeLayer === 1 && projected();
  // A middle layer going: the one below it, not the one above, is active.
  st().addLayer(); st().setActiveLayer(1);
  st().deleteLayer();
  return { ok: top && st().activeLayer === 0 && st().layers.map((l) => l.name).join(',') === 'Layer 1,Layer 3', detail: { top, active: st().activeLayer, names: st().layers.map((l) => l.name) } };
});
await attempt('c6: deleting another layer keeps the active one; Undo brings the deleted layer and its art back, shown', () => {
  fresh(); st().addLayer(); stroke(2, 2, '#0000ff');
  st().setActiveLayer(0);
  const keep = st().layers[0].id;
  st().deleteLayer(1);
  const a = st().layers.length === 1 && st().layers[0].id === keep && st().activeLayer === 0;
  st().undo();
  return a && st().layers.length === 2 && st().activeLayer === 1 && same(at(st().pixels, 2, 2), [0, 0, 255, 255]) && projected();
});
await attempt('c7: rename, move up and down are steps; a blank or unchanged name changes nothing', () => {
  fresh(); st().addLayer();
  const i0 = st().historyIndex;
  const r1 = st().renameLayer(1, '  Sword ');
  const r2 = st().renameLayer(1, 'Sword') === false && st().renameLayer(1, '  ') === false;
  const id = st().layers[1].id;
  const m1 = st().moveLayer(1, 0);
  const a = st().layers[0].id === id && st().activeLayer === 0 && projected();
  const m2 = st().moveLayer(0, 1) && st().layers[1].id === id && st().activeLayer === 1;
  const m3 = st().moveLayer(1, 2) === false && st().moveLayer(1, 1) === false;
  return r1 && r2 && st().layers[1].name === 'Sword' && m1 && a && m2 && m3 && st().historyIndex === i0 + 3;
});
await attempt('c8: hide and lock are steps; drawing on a hidden or locked layer changes nothing and is counted once a press', () => {
  fresh(); st().addLayer();
  st().setLayerVisible(1, false);
  const n0 = st().drawRefused, i0 = st().historyIndex;
  st().beginStroke(); st().paintPixel(1, 1, '#00ff00'); st().paintLine(0, 0, 3, 2, '#00ff00'); st().endStroke();
  const hidden = st().drawRefused === n0 + 1 && st().historyIndex === i0 && st().pixels.every((v) => v === 0);
  st().setLayerVisible(1, true); st().setLayerLocked(1, true);
  const n1 = st().drawRefused;
  st().beginStroke(); st().erasePixel(1, 1); st().endStroke();
  const fill = st().fillAt(0, 0, '#00ff00', { contiguous: true, tolerance: 0 });
  return { ok: hidden && st().drawRefused === n1 + 2 && fill === 0 && st().pixels.every((v) => v === 0), detail: { hidden, n: st().drawRefused - n1, fill } };
});
await attempt('c9: whole-picture changes, Replace, Remap and lifting a selection are refused on a locked layer', () => {
  fresh(); st().addLayer(); stroke(0, 0, '#0000ff');
  st().setLayerLocked(1, true);
  const i0 = st().historyIndex;
  st().flipHorizontal();
  st().commitWhole(px(BLUE));
  const rep = st().replaceColor({ from: [0, 0, 255], to: [0, 255, 0], tolerance: 0, scope: 'all' });
  const rem = st().remapColors({ mapping: toGreen(), scope: 'all' });
  const sel = new Uint8Array(W * H); sel[0] = 1;
  st().setSelection(sel);
  const lifted = st().liftSelection(false);
  const gone = st().deleteSelection();
  const kept = st().selection !== null;
  const outline = st().cleanOutline(), area = st().eraseArea(0, 0, 0);
  const blocked = st().historyIndex === i0 && rep.pixels === 0 && rem.pixels === 0 && lifted === false && outline === 0 && area === 0 && gone === 0 && kept
    && same(at(st().pixels, 0, 0), [0, 0, 255, 255]);
  // Unlocked, the same Replace and Remap would change it.
  st().setLayerLocked(1, false);
  const plan = st().replacePlan({ from: [0, 0, 255], tolerance: 0, scope: 'all' });
  return { ok: blocked && plan.pixels === 1 && st().remapPlan({ mapping: toGreen(), scope: 'all' }).pixels === 1, detail: { i: st().historyIndex - i0, rep, rem, lifted, outline, area, gone, plan: plan.pixels } };
});
await attempt('c10: the eyedropper picks what the canvas shows, through an empty layer and past a hidden one', () => {
  fresh(); st().addLayer();
  const through = st().eyedrop(0, 0);
  stroke(1, 0, '#0000ff');
  const top = st().eyedrop(1, 0);
  st().setLayerVisible(1, false);
  const past = st().eyedrop(1, 0);
  return { ok: through === '#c80a0a' && top === '#0000ff' && past === '#c80a0a', detail: [through, top, past] };
});
await attempt('c11: Save writes the visible layers as one picture, and says which frames changed', () => {
  fresh(); st().addLayer();
  const s0 = st().getFramesForSave();
  stroke(1, 1, '#0000ff');
  const s1 = st().getFramesForSave();
  st().setLayerVisible(1, false);
  const s2 = st().getFramesForSave();
  return { ok: s0[0].changed === false && s0[0].cels === undefined && s1[0].changed === true && same(at(s1[0].pixels, 1, 1), [0, 0, 255, 255])
    && same(at(s1[0].pixels, 0, 0), RED) && s2[0].changed === false && same(at(s2[0].pixels, 1, 1), RED), detail: [s0[0].changed, s1[0].changed, s2[0].changed] };
});
await attempt('c12: frames and layers: a new frame has a blank cel on every layer; a copy copies every cel; delete and move carry them', () => {
  fresh(2); st().addLayer(); stroke(0, 0, '#0000ff');
  st().addFrame();
  const nf = st().frames[1];
  const a = nf.cels.length === 2 && nf.cels.every((c) => c.every((v) => v === 0)) && st().activeLayer === 1 && projected();
  st().setActiveFrame(0); st().duplicateFrame();
  const dup = st().frames[1];
  const b = same(dup.cels[0], st().frames[0].cels[0]) && same(at(dup.cels[1], 0, 0), [0, 0, 255, 255]) && dup.cels[1] !== st().frames[0].cels[1];
  st().moveFrame(1, 3);
  const c = st().frames[3].id === dup.id && st().frames[3].cels.length === 2 && projected();
  st().deleteFrame();
  return { ok: a && b && c && st().frames.every((f) => f.cels.length === 2) && projected(), detail: [a, b, c] };
});
await attempt('c13: no room: Add layer is refused past the pixel cap, and so is a new frame', () => {
  st().reset();
  const big = 512 * 512 * 4;
  const list = Array.from({ length: 32 }, (_, i) => ({ id: `b${i}`, durationMs: 100, pixels: new Uint8ClampedArray(big) }));
  st().loadFrames(list, 512, 512);
  const add1 = st().addLayer();
  const add2 = st().addLayer();
  const n = st().frames.length;
  st().addFrame();
  return { ok: add1 === true && add2 === false && st().layers.length === 2 && st().frames.length === n, detail: { add1, add2, frames: st().frames.length } };
});
await attempt('c14: switching layers is no step; Undo shows the layer the undone step changed', () => {
  fresh(); st().addLayer(); stroke(1, 1, '#0000ff');
  const i0 = st().historyIndex;
  st().setActiveLayer(0);
  const a = st().historyIndex === i0 && st().activeLayer === 0 && same(at(st().pixels, 1, 1), RED) && projected();
  st().undo();
  return { ok: a && st().activeLayer === 1 && st().pixels.every((v) => v === 0) && projected(), detail: { a, active: st().activeLayer } };
});
await attempt('c15: changes count for Save and Undo: a hidden layer is a change, undoing it is not', () => {
  fresh(); st().addLayer(); st().undo();
  const clean = !selectHasPixelChanges(st());
  st().addLayer(); st().setLayerVisible(0, false);
  const dirty = selectHasPixelChanges(st());
  st().undo(); st().undo();
  return clean && dirty && !selectHasPixelChanges(st()) && st().hasAttemptedEdit === false;
});
await attempt('c16: a draft hands over one buffer per cel under celIds\' ids; one layer keeps frame ids as before', () => {
  fresh(2);
  const one = framesForDraft(st());
  const ok1 = one.length === 2 && one.map((f) => f.id).join() === 'f0,f1';
  st().addLayer();
  const p = st().toProject();
  const cels = framesForDraft(st());
  return { ok: ok1 && cels.length === 4 && same(cels.map((c) => c.id), P.celIds(p)), detail: cels.map((c) => c.id) };
});
await attempt('c17: one frame with two layers hands a draft over too (two cels)', () => {
  fresh(); st().addLayer();
  const d = framesForDraft(st());
  return Array.isArray(d) && d.length === 2;
});
await attempt('c18: a layered session round-trips: toProject and its cels open as the same layers, cels, frame and layer', () => {
  fresh(2); st().addLayer(); stroke(3, 2, '#0000ff'); st().renameLayer(1, 'Sword'); st().setLayerLocked(0, true); st().setActiveFrame(1);
  const p = JSON.parse(JSON.stringify(st().toProject()));
  const cels = framesForDraft(st()).map((c) => new Uint8ClampedArray(c.bytes));
  const before = { layers: JSON.stringify(st().layers), frame: st().activeFrame, layer: st().activeLayer, f0: Array.from(st().frames[0].cels[1]) };
  st().reset();
  const ok = st().loadProject(p, cels[0], cels);
  return { ok: ok && JSON.stringify(st().layers) === before.layers && st().activeFrame === before.frame && st().activeLayer === before.layer
    && same(Array.from(st().frames[0].cels[1]), before.f0) && projected() && !selectHasPixelChanges(st()), detail: { ok, frame: st().activeFrame, layer: st().activeLayer } };
});
await attempt('c19: a layered document is never opened flattened: without its cels, or with too few, it is refused', () => {
  fresh(); st().addLayer();
  const p = JSON.parse(JSON.stringify(st().toProject()));
  const cels = framesForDraft(st()).map((c) => new Uint8ClampedArray(c.bytes));
  st().reset();
  const a = st().loadProject(p, cels[0]) === false && st().pixels === null;
  const b = st().loadProject(p, cels[0], [cels[0]]) === false;
  return a && b;
});
await attempt('c20: a v1 draft of several frames still opens as before, one default layer', () => {
  fresh(3); st().setActiveFrame(2);
  const p = JSON.parse(JSON.stringify(st().toProject()));
  const frames = framesForDraft(st()).map((c) => new Uint8ClampedArray(c.bytes));
  st().reset();
  return st().loadProject(p, frames[0], frames) && st().frames.length === 3 && st().activeFrame === 2 && st().layers.length === 1 && p.schemaVersion === 1;
});
await attempt('c21: Apply to a copy gives the frame as shown with the layer drawn on remapped', () => {
  fresh(); st().addLayer(); stroke(1, 1, '#0000ff');
  const r = st().remapCopies({ mapping: toGreen(), scope: 'all' });
  const c = r.copies[0].pixels;
  return { ok: r.pixels === 1 && same(at(c, 1, 1), [0, 255, 0, 255]) && same(at(c, 0, 0), RED), detail: [at(c, 1, 1), at(c, 0, 0)] };
});
await attempt('c22: Replace across frames changes the layer drawn on in every frame and leaves the others', () => {
  fresh(2); st().addLayer(); stroke(0, 0, '#0000ff'); st().setActiveFrame(1); stroke(0, 0, '#0000ff');
  const r = st().replaceColor({ from: [0, 0, 255], to: [0, 255, 0], tolerance: 0, scope: 'all' });
  const ok = st().frames.every((f) => same(at(f.cels[1], 0, 0), [0, 255, 0, 255]) && !same(at(f.cels[0], 0, 0), [0, 255, 0, 255]));
  return { ok: r.frames === 2 && ok && projected(), detail: r };
});
await attempt('c23: Revert to original goes back to what the layer drawn on opened with (a new layer has none)', () => {
  fresh(); stroke(0, 0, '#0000ff');
  const orig = st().originalPixels;
  st().addLayer();
  const none = st().originalPixels === null;
  st().setActiveLayer(0);
  const back = st().originalPixels !== null && same(at(st().originalPixels, 0, 0), RED);
  st().setActiveLayer(1);
  return orig !== null && none && back && st().originalPixels === null;
});
await attempt('c24: opened layered, a hidden layer alone counts as a change; so does a change to a layer not drawn on now', () => {
  fresh(); st().addLayer(); st().setActiveLayer(0);
  const p = JSON.parse(JSON.stringify(st().toProject()));
  const cels = framesForDraft(st()).map((c) => new Uint8ClampedArray(c.bytes));
  st().reset(); st().loadProject(p, cels[0], cels);
  const clean = !selectHasPixelChanges(st()) && st().activeLayer === 0;
  st().setLayerVisible(1, false);
  const hidden = selectHasPixelChanges(st());
  st().undo();
  st().setActiveLayer(1); stroke(2, 2, '#0000ff'); st().setActiveLayer(0);
  return { ok: clean && hidden && selectHasPixelChanges(st()), detail: { clean, hidden, after: selectHasPixelChanges(st()) } };
});

// ---- f. AUDIT layers-l1 round 1 fixes ----
await attempt('f1 (HIGH-1): the picture Save writes for one picture is every visible layer, whichever layer is drawn on', () => {
  fresh(); st().addLayer(); stroke(1, 1, '#0000ff');
  const a = st().getShownPixels();
  st().setActiveLayer(0);
  const b = st().getShownPixels();
  const ok = [a, b].every((p) => same(at(p, 1, 1), [0, 0, 255, 255]) && same(at(p, 0, 0), RED));
  st().setLayerVisible(1, false);
  const c = st().getShownPixels();
  return { ok: ok && same(at(c, 1, 1), RED), detail: [at(a, 1, 1), at(b, 1, 1), at(c, 1, 1)] };
});
await attempt('f2 (HIGH-1): with one shown layer it is the live buffer itself, as before', () => {
  fresh(); stroke(0, 0, '#0000ff');
  return st().getShownPixels() === st().pixels;
});
await attempt('f3 (MED-2): Undo and Redo of another layer\'s eye or lock keep the layer drawn on', () => {
  fresh(); st().addLayer(); st().addLayer(); st().setActiveLayer(0);
  const keep = st().layers[0].id;
  st().setLayerVisible(2, false); st().undo();
  const a = st().layers[st().activeLayer].id === keep;
  st().redo();
  const b = st().layers[st().activeLayer].id === keep && st().layers[2].visible === false;
  st().setLayerLocked(1, true); st().undo();
  const c = st().layers[st().activeLayer].id === keep;
  st().redo();
  const d = st().layers[st().activeLayer].id === keep && st().layers[1].locked;
  // Switched after the step: Undo keeps the layer switched to.
  st().setActiveLayer(1); st().undo();
  const e = st().activeLayer === 1 && !st().layers[1].locked;
  return { ok: a && b && c && d && e && projected(), detail: [a, b, c, d, e] };
});
await attempt('f4 (MED-2): a stroke\'s Undo still shows the layer it changed', () => {
  fresh(); st().addLayer(); stroke(1, 1, '#0000ff'); st().setActiveLayer(0); st().undo();
  return st().activeLayer === 1;
});
await attempt('f5 (MED-3, R2-L1): a layer switch is no revision (no draft save per switch); the plans read the new layer and the panels follow activeLayer', () => {
  fresh(); st().addLayer(); stroke(0, 0, '#0000ff');
  const r0 = st().revision;
  const before = st().replacePlan({ from: [0, 0, 255], tolerance: 0, scope: 'all' }).pixels;
  st().setActiveLayer(0);
  const after = st().replacePlan({ from: [0, 0, 255], tolerance: 0, scope: 'all' }).pixels;
  const rep = read('src/components/sprites/EditorReplaceColor.tsx'), rem = read('src/components/sprites/EditorRemapColors.tsx');
  const wired = /\}, \[from, tolerance, effectiveScope, revision, activeFrame, activeLayer\]\);/.test(rep)
    && /\}, \[effectiveScope, revision, activeFrame, activeLayer, selectedKey\]\);/.test(rem) && /\}, \[mapping, effectiveScope, revision, activeLayer\]\);/.test(rem);
  return { ok: st().revision === r0 && before === 1 && after === 0 && wired, detail: { r: st().revision - r0, before, after, wired } };
});
await attempt('f6 (MED-4): one shown picture per frame, however many Move layer presses; forgetShown drops frames that are gone', () => {
  Ly.forgetShown();
  fresh(4); st().addLayer(); st().addLayer();
  for (let k = 0; k < 20; k++) {
    st().moveLayer(st().activeLayer, st().activeLayer === 0 ? 1 : st().activeLayer - 1);
    for (const f of st().frames) Ly.frameShown(f, st().layers, W, H);
  }
  const held = Ly.shownCount();
  Ly.forgetShown(st().frames.slice(0, 2).map((f) => f.id));
  const kept = Ly.shownCount();
  Ly.forgetShown();
  return { ok: held === 4 && kept === 2 && Ly.shownCount() === 0, detail: { held, kept } };
});
await attempt('f7 (MED-5): blank cels share one zeroed buffer per size, which no change ever writes into', () => {
  fresh(3); st().addLayer();
  const blank = st().frames[0].cels[1];
  const shared = st().frames.every((f) => f.cels[1] === blank) && blank.every((v) => v === 0);
  stroke(1, 1, '#0000ff'); st().addFrame(); st().duplicateFrame(); st().replaceColor({ from: [0, 0, 255], to: [0, 255, 0], tolerance: 0, scope: 'all' });
  st().fillAt(0, 0, '#00ff00', { contiguous: true, tolerance: 0 }); st().flipHorizontal(); st().undo(); st().undo();
  const frameBlank = st().frames.find((f) => f.cels.some((c) => c === blank));
  return { ok: shared && blank.every((v) => v === 0) && !!frameBlank, detail: { shared, zero: blank.every((v) => v === 0) } };
});
await attempt('f8 (MED-5): 25 Add and Delete layer pairs hold no more distinct buffers than the frames had', () => {
  fresh(4);
  const held = () => { const set = new Set(); for (const d of st().historyDocs) for (const f of d.frames) for (const c of Ly.celsOf(f)) set.add(c); return set.size; };
  const base = held();
  for (let k = 0; k < 25; k++) { st().addLayer(); st().deleteLayer(); }
  return { ok: held() <= base + 1, detail: { base, after: held() } };
});
await attempt('f9 (LOW-2): a press on a blocked layer that turns into a two-finger gesture says nothing; one that ends says it once', () => {
  fresh(); st().addLayer(); st().setLayerLocked(1, true);
  const n0 = st().drawRefused;
  st().beginStroke(); st().paintPixel(1, 1, '#00ff00'); st().cancelStroke();
  // A release after the gesture ended the stroke says nothing either.
  st().endStroke();
  const gesture = st().drawRefused === n0;
  st().beginStroke(); st().paintPixel(1, 1, '#00ff00'); st().endStroke();
  return gesture && st().drawRefused === n0 + 1 && st().pixels.every((v) => v === 0);
});
await attempt('f10 (LOW-11): Save has nothing to write after an empty layer, a rename, a lock, or a layer drawn on then hidden', () => {
  fresh(); st().addLayer();
  const empty = selectHasPictureChanges(st()) === false && selectHasPixelChanges(st()) === true;
  st().renameLayer(1, 'Sword'); st().setLayerLocked(0, true);
  const words = selectHasPictureChanges(st()) === false;
  st().setLayerLocked(0, false); stroke(1, 1, '#0000ff');
  const drawn = selectHasPictureChanges(st()) === true;
  st().setLayerVisible(1, false);
  const hidden = selectHasPictureChanges(st()) === false;
  st().setLayerVisible(0, false);
  const allHidden = selectHasPictureChanges(st()) === true;
  return { ok: empty && words && drawn && hidden && allHidden, detail: { empty, words, drawn, hidden, allHidden } };
});
await attempt('f11 (LOW-11): with frames, a new order or duration is still a change to save', () => {
  fresh(3); st().addLayer();
  const a = selectHasPictureChanges(st()) === false;
  st().moveFrame(0, 2);
  const moved = selectHasPictureChanges(st()) === true;
  st().undo();
  const back = selectHasPictureChanges(st()) === false;
  st().setFrameDurations([st().frames[1].id], 250);
  return { ok: a && moved && back && selectHasPictureChanges(st()) === true, detail: { a, moved, back } };
});
await attempt('f12 (LOW-14): a shape\'s preview marks only the rectangle that changed, the old shape\'s place included', () => {
  fresh(); st().addLayer();
  st().beginStroke();
  st().previewShape('line', 0, 0, 1, 0, '#0000ff', { filled: false });
  const r1 = st().lastDirtyRect;
  st().previewShape('line', 0, 2, 1, 2, '#0000ff', { filled: false });
  const r2 = st().lastDirtyRect;
  st().cancelStroke();
  return { ok: !!r1 && r1.x === 0 && r1.y === 0 && r1.w === 2 && r1.h === 1 && !!r2 && r2.y === 0 && r2.h === 3 && r2.w === 2, detail: { r1, r2 } };
});
await attempt('f13 (LOW-14): diffRect gives null for the same bytes and the bounds of what differs', () => {
  const a = px(RED), b = new Uint8ClampedArray(a); b.set([1, 2, 3, 4], ((2 * W) + 3) * 4);
  const r = Ly.diffRect(a, b, W, H);
  return Ly.diffRect(a, new Uint8ClampedArray(a), W, H) === null && r.x === 3 && r.y === 2 && r.w === 1 && r.h === 1;
});
await attempt('f14 (LOW-16): v2 refuses layer and cel fields it does not know (opacity, blend, bounds)', () => {
  const d = v2Doc();
  const r = [
    P.validateProject({ ...d, layers: [{ ...d.layers[0], opacity: 128 }, d.layers[1]] }).ok,
    P.validateProject({ ...d, layers: [d.layers[0], { ...d.layers[1], blend: 'multiply' }] }).ok,
    P.validateProject({ ...d, frames: d.frames.map((f) => ({ ...f, cels: [f.cels[0], { ...f.cels[1], bounds: [0, 0, 1, 1] }] })) }).ok,
  ];
  return { ok: r.every((x) => x === false) && P.validateProject(d).ok, detail: r };
});
await attempt('f15 (LOW-18): erasing, a shape and a refused whole change leave a blocked layer as it was, the live pixels put back', () => {
  fresh(); st().addLayer(); stroke(1, 1, '#0000ff'); st().setLayerLocked(1, true);
  const before = new Uint8ClampedArray(st().pixels);
  st().beginStroke(); st().erasePixel(1, 1); st().eraseLine(0, 0, 3, 2); st().previewShape('rect', 0, 0, 3, 2, '#00ff00', { filled: true }); st().endStroke();
  const a = same(st().pixels, before);
  st().commitWhole(px(BLUE));
  return a && same(st().pixels, before) && st().cleanOutline() === 0 && st().cleanResidue().cleared === 0 && st().magicFix(new Uint8Array(W * H).fill(1)).removed === 0;
});
await attempt('f16 (LOW-18): the cap counts layers for Duplicate frame and for opening frames', () => {
  st().reset();
  const big = 512 * 512 * 4;
  st().loadFrames(Array.from({ length: 32 }, (_, i) => ({ id: `b${i}`, durationMs: 100, pixels: new Uint8ClampedArray(big) })), 512, 512);
  st().addLayer();
  const n = st().frames.length;
  st().duplicateFrame();
  const dup = st().frames.length === n;
  st().reset();
  const layers = [{ id: 'a', name: 'Layer 1', visible: true, locked: false, role: 'art' }, { id: 'b', name: 'Layer 2', visible: true, locked: false, role: 'art' }];
  const list = Array.from({ length: 33 }, (_, i) => ({ id: `c${i}`, durationMs: 100, pixels: new Uint8ClampedArray(big), cels: [new Uint8ClampedArray(big), new Uint8ClampedArray(big)] }));
  const open = st().loadFrames(list, 512, 512, { layers }) === false;
  const badCels = st().loadFrames([{ id: 'x', durationMs: 100, pixels: px(RED), cels: [px(RED)] }], W, H, { layers }) === false;
  return { ok: dup && open && badCels, detail: { dup, open, badCels } };
});
await attempt('f17 (LOW-18): a lone "Layer 1" that is hidden or locked is written as v2; hide and lock are undo steps', () => {
  fresh(); st().setLayerVisible(0, false);
  const v2a = st().toProject().schemaVersion === 2;
  st().undo();
  const back = st().layers[0].visible && st().toProject().schemaVersion === 1;
  st().setLayerLocked(0, true);
  const v2b = st().toProject().schemaVersion === 2;
  st().undo();
  return v2a && back && v2b && !st().layers[0].locked;
});
await attempt('f18 (LOW-18): switching layers re-points the current history entry, puts a lifted piece down, and waits for a stroke to end; Add layer mid-stroke is refused', () => {
  fresh(); st().addLayer(); stroke(1, 1, '#0000ff');
  st().setActiveLayer(0);
  const doc = st().historyDocs[st().historyIndex];
  const repointed = doc.activeLayer === 0 && st().historyStack[st().historyIndex] === st().frames[0].cels[0];
  const sel = new Uint8Array(W * H); sel[0] = 1; st().setSelection(sel); st().liftSelection(false);
  st().setActiveLayer(1);
  const putDown = st().floating === null && st().activeLayer === 1;
  st().beginStroke();
  st().setActiveLayer(0);
  const waited = st().activeLayer === 1 && st().addLayer() === false;
  st().endStroke();
  return { ok: repointed && putDown && waited, detail: { repointed, putDown, waited } };
});
await attempt('f19 (LOW-18): the stroke patch leaves hidden layers out', () => {
  const base = px(RED), top = px(BLUE);
  const f = { id: 'f', durationMs: 100, pixels: top, cels: [base, top] };
  const part = Ly.liveRegion(f, [{ id: 'a', visible: false }, { id: 'b', visible: true }], W, { x: 0, y: 0, w: 1, h: 1 }, 1, top);
  const part2 = Ly.liveRegion(f, [{ id: 'a', visible: true }, { id: 'b', visible: false }], W, { x: 0, y: 0, w: 1, h: 1 }, 1, top);
  return same(Array.from(part.slice(0, 4)), BLUE) && same(Array.from(part2.slice(0, 4)), RED);
});
await attempt('f20 (LOW-18): a restored layered draft opens with every frame on the layer that was drawn on', () => {
  fresh(2); st().addLayer(); st().setActiveFrame(1); stroke(0, 0, '#0000ff'); st().setActiveLayer(0); st().setActiveLayer(1);
  const p = JSON.parse(JSON.stringify(st().toProject()));
  const cels = framesForDraft(st()).map((c) => new Uint8ClampedArray(c.bytes));
  st().reset(); st().loadProject(p, cels[0], cels);
  return st().activeLayer === 1 && st().frames.every((f) => f.pixels === f.cels[1]) && same(at(st().pixels, 0, 0), [0, 0, 255, 255]);
});

// ---- g. DESIGN 2026-12-21-084 ----
await attempt('g1: DESIGN -084 words, as given', () =>
  Ly.LOCKED_DELETE_LINE === 'This layer is locked. Unlock it to delete it.'
  && Ly.FRAME_LIMIT_LINE === 'No room for another frame at this size and layer count. Delete a frame or a layer.'
  && Ly.SAVE_HIDDEN_LINE === 'Hidden layers are left out of the saved picture.' && Ly.SAVE_ALL_HIDDEN_LINE === 'Show a layer to save.'
  && Ly.someHidden([{ visible: true }, { visible: false }]) && !Ly.someHidden([{ visible: false }]) && Ly.allHidden([{ visible: false }]) && !Ly.allHidden([]));
await attempt('g2: a locked layer refuses Delete, by the active layer or by index, and can still move', () => {
  fresh(); st().addLayer(); st().addLayer(); st().setLayerLocked(2, true);
  const i0 = st().historyIndex;
  const refused = st().deleteLayer() === false && st().deleteLayer(2) === false && st().layers.length === 3 && st().historyIndex === i0;
  const moved = st().moveLayer(2, 1) && st().layers[1].locked;
  return refused && moved;
});
await attempt('g3: Revert with layers puts back the picture as opened: added layers removed, a deleted layer back, order, names and eyes as opened, as one step', () => {
  fresh(2); st().addLayer(); stroke(0, 0, '#0000ff'); st().setActiveLayer(0); stroke(1, 1, '#0000ff');
  // Save this as the opened state: a v2 document with two layers.
  const p = JSON.parse(JSON.stringify(st().toProject()));
  const cels = framesForDraft(st()).map((c) => new Uint8ClampedArray(c.bytes));
  st().reset(); st().loadProject(p, cels[0], cels);
  const opened = { layers: JSON.stringify(st().layers), f0: st().frames[0].cels.map((c) => Array.from(c)), f1: st().frames[1].cels.map((c) => Array.from(c)) };
  // Change it: on frame 1, draw on layer 1 (kept); on frame 0, rename and hide layer 1, add a layer and
  // draw on it, then delete layer 0.
  st().setActiveFrame(1); st().setActiveLayer(1); stroke(3, 2, '#00ff00');
  st().setActiveFrame(0);
  st().renameLayer(1, 'Sword'); st().setLayerVisible(1, false); st().addLayer(); stroke(2, 2, '#00ff00');
  st().setActiveLayer(0); st().deleteLayer();
  const steps = st().historyIndex;
  const why = st().revertToOriginal();
  const back = why === null && JSON.stringify(st().layers) === opened.layers && st().historyIndex === steps + 1
    && st().frames[0].cels.every((c, j) => same(Array.from(c), opened.f0[j])) && projected();
  // Frame 1 keeps its own pixels on the layers kept (its stroke on layer 1); the deleted layer 0 is back as opened there.
  const f1 = st().frames[1].cels;
  const other = same(Array.from(f1[0]), opened.f1[0]) && same(at(f1[1], 3, 2), [0, 255, 0, 255]);
  st().undo();
  const undone = st().layers.some((l) => l.name === 'Layer 3') && st().layers.length === 2;
  return { ok: back && other && undone, detail: { why, back, other, undone, layers: st().layers.map((l) => l.name) } };
});
await attempt('g4: Revert with layers is refused while a layer is locked, with its line; a frame added here has nothing to revert to', () => {
  fresh(); st().addLayer(); stroke(1, 1, '#0000ff'); st().setLayerLocked(0, true);
  const i0 = st().historyIndex;
  const refused = st().revertToOriginal() === Ly.REVERT_LOCKED_LINE && st().historyIndex === i0 && st().layers.length === 2;
  st().setLayerLocked(0, false);
  const reverted = st().revertToOriginal() === null && st().layers.length === 1 && st().toProject().schemaVersion === 1 && !selectHasPixelChanges(st());
  fresh(2); st().addLayer(); st().addFrame();
  const i1 = st().historyIndex;
  const none = st().revertToOriginal() === null && st().historyIndex === i1;
  return { ok: refused && reverted && none, detail: { refused, reverted, none } };
});
await attempt('g5: one layer as opened: Revert puts the frame back as before L1', () => {
  fresh(); stroke(0, 0, '#0000ff');
  const r = st().revertToOriginal();
  return r === null && same(at(st().pixels, 0, 0), RED) && st().layers.length === 1 && !selectHasPixelChanges(st());
});
await attempt('g12: DESIGN -092 words, as given', () =>
  Ly.REVERT_LOCKED_LINE === 'Some layers are locked. Unlock them to revert.'
  && Ly.REVERT_LIMIT_LINE === 'No room to bring back the deleted layers at this size and frame count. Delete some frames, then revert.'
  && Ly.LEAVE_ALL_HIDDEN_LINE === 'Every layer is hidden. Keep editing and show a layer to save a copy.');
await attempt('g8 (R3-M1): Revert refuses, with its line and no step, when the layers as opened would not fit the frames there are now; the cap is never passed, and a fit still reverts', () => {
  // 1024 by 1024 frames: the 16 MP cap holds 16 cels (AUDIT's case).
  const big = 1024, n = big * big * 4;
  st().reset();
  st().loadFrames([{ id: 'b0', durationMs: 100, pixels: new Uint8ClampedArray(n) }, { id: 'b1', durationMs: 100, pixels: new Uint8ClampedArray(n) }], big, big);
  st().addLayer();
  const p = JSON.parse(JSON.stringify(st().toProject()));
  const cels = framesForDraft(st()).map((c) => new Uint8ClampedArray(c.bytes));
  st().reset(); st().loadProject(p, cels[0], cels);
  const opened2 = st().layers.length === 2 && st().frames.length === 2;
  st().setActiveLayer(1); st().deleteLayer();
  for (let k = 0; k < 20; k++) st().addFrame();
  const before = { frames: st().frames.length, layers: st().layers.length, i: st().historyIndex };
  st().setActiveFrame(0);
  const why = st().revertToOriginal();
  const refused = why === Ly.REVERT_LIMIT_LINE && st().historyIndex === before.i && st().layers.length === 1
    && Ly.layersFit(big, big, st().frames.length, st().layers.length);
  // Back to two frames, the opened layers fit again: Revert puts them back.
  // The added frames sit at 1 to 14; down to 8 frames the opened layers fit (8 by 2 = 16 cels).
  st().setActiveFrame(1); for (let k = 0; k < 8; k++) st().deleteFrame();
  st().setActiveFrame(0);
  const fits = st().frames.length === 8 && st().revertToOriginal() === null && st().layers.length === 2
    && Ly.layersFit(big, big, st().frames.length, st().layers.length);
  return { ok: opened2 && before.frames === 16 && before.layers === 1 && refused && fits, detail: { opened2, before, why, refused, fits, frames: st().frames.length, layers: st().layers.length } };
});
await attempt('g9 (R3-L4): Revert is dimmed only for a frame added here, not for a layer added here', () => {
  fresh(2);
  const start = S.selectNoOriginal(st()) === false;
  st().addLayer(); stroke(0, 0, '#0000ff');
  const addedLayer = S.selectNoOriginal(st()) === false && st().originalPixels === null;
  st().addFrame();
  const addedFrame = S.selectNoOriginal(st()) === true;
  return { ok: start && addedLayer && addedFrame, detail: { start, addedLayer, addedFrame } };
});
await attempt('g10 (R3-L4): Revert with layers at the picture as opened adds no step', () => {
  fresh(2); st().addLayer(); stroke(0, 0, '#0000ff');
  const p = JSON.parse(JSON.stringify(st().toProject()));
  const cels = framesForDraft(st()).map((c) => new Uint8ClampedArray(c.bytes));
  st().reset(); st().loadProject(p, cels[0], cels);
  const i0 = st().historyIndex;
  const r1 = st().revertToOriginal();
  st().setActiveFrame(1); st().setActiveLayer(0);
  const r2 = st().revertToOriginal();
  return { ok: st().layers.length === 2 && r1 === null && r2 === null && st().historyIndex === i0, detail: { r1, r2, i0, i: st().historyIndex } };
});
const copy = await import(pathToFileURL(path.join(OUT, 'editorCopy.mjs')).href).catch(() => ({}));
await attempt('g6: the leave question\'s words with layers say they are merged (DESIGN -084); one layer reads as before', () =>
  copy.leaveEditorText('unsaved', true) === 'Your edits could not be saved on this device. Use Download PNG to keep a copy of what shows, with the layers merged into one, or keep editing.'
  && copy.leaveEditorText('unsaved') === 'Your edits could not be saved on this device. Use Download PNG to keep a copy, or keep editing.'
  && copy.leaveDialogView('unsaved', false, true, true).text === copy.leaveEditorText('unsaved', true));
// ---- d. Drafts through the real draft store ----
await attempt('d1: a layered draft saves one record per cel and loads back cel for cel', async () => {
  fresh(2); st().addLayer(); stroke(2, 1, '#0000ff'); st().setActiveFrame(1);
  const project = st().toProject();
  const frames = framesForDraft(st());
  const store = new D.IndexedDbDraftStore();
  const c = await store.saveDraft({ projectKey: 'k1', project, bytes: frames[0].bytes, frames, reason: 'edit' });
  const recs = c.manifest.frameRecords;
  const loaded = await store.loadDraft('k1');
  const ok = recs.length === 4 && same(recs.map((r) => r.frameId), P.celIds(project)) && loaded.frames.length === 4
    && loaded.frames.every((b, i) => same(Array.from(b), Array.from(frames[i].bytes)));
  return { ok, detail: { recs: recs?.length, loaded: loaded.frames?.length } };
});
await attempt('d2: a draft whose records do not match its cels is refused as corrupt', async () => {
  const store = new D.IndexedDbDraftStore();
  fresh(); st().addLayer();
  const project = st().toProject();
  const frames = framesForDraft(st());
  await store.saveDraft({ projectKey: 'k2', project, bytes: frames[0].bytes, frames, reason: 'edit' });
  const db = globalThis.__idb.values().next().value;
  const manifests = [...db.stores.values()].find((m) => m.has('k2'));
  const m = manifests.get('k2');
  manifests.set('k2', { ...m, frameRecords: [m.frameRecords[1], m.frameRecords[0]] });
  try { await store.loadDraft('k2'); return false; } catch (e) { return /lists frames its project does not/.test(String(e.message)); }
});
await attempt('d3: a v2 draft of one cel (a renamed layer) saves as one payload and opens with its layer', async () => {
  fresh(); st().renameLayer(0, 'Hero');
  const project = st().toProject();
  const d = framesForDraft(st());
  const store = new D.IndexedDbDraftStore();
  await store.saveDraft({ projectKey: 'k3', project, bytes: new Uint8ClampedArray(st().pixels), reason: 'edit' });
  const loaded = await store.loadDraft('k3');
  st().reset();
  const ok = st().loadProject(loaded.project, loaded.bytes, loaded.frames);
  return { ok: project.schemaVersion === 2 && d === undefined && ok && st().layers[0].name === 'Hero' && same(at(st().pixels, 0, 0), RED), detail: { v: project.schemaVersion, d, ok } };
});

await attempt('d4 (AUDIT main sweep L4): after a one-cel v2 draft, a save of several cels keeps its payload as the first cel\'s fallback, and a broken first record loads it', async () => {
  fresh(); st().renameLayer(0, 'Hero');
  const store = new D.IndexedDbDraftStore();
  await store.saveDraft({ projectKey: 'k4', project: st().toProject(), bytes: new Uint8ClampedArray(st().pixels), reason: 'edit' });
  stroke(1, 1, '#0000ff'); st().addLayer();
  const project = st().toProject();
  const frames = framesForDraft(st());
  const c = await store.saveDraft({ projectKey: 'k4', project, bytes: frames[0].bytes, frames, reason: 'edit' });
  const first = c.manifest.frameRecords[0];
  const fallback = (c.manifest.previousFrameRecords ?? []).find((r) => r.frameId === first.frameId);
  const db = globalThis.__idb.values().next().value;
  const payloads = [...db.stores.values()].find((m) => m.has(first.key));
  payloads.set(first.key, new Blob([new Uint8Array(8)]));
  let loaded = null;
  try { loaded = await store.loadDraft('k4'); } catch (e) { return { ok: false, detail: { error: String(e.message), fallback: !!fallback } }; }
  const ok = !!fallback && first.frameId === P.celIds(project)[0] && loaded.frames.length === 2 && same(at(loaded.frames[0], 1, 1), RED) && same(Array.from(loaded.frames[1]), Array.from(frames[1].bytes));
  return { ok, detail: { fallback: !!fallback, id: first.frameId, n: loaded.frames.length } };
});

// ---- e. Wiring ----
const recovery = read('src/components/sprites/useEditorRecovery.ts');
const draftStoreSrc = read('src/lib/editorRecovery/indexedDbDraftStore.ts');
await attempt('e1: the saver checks a layered draft against celIds, and the draft store reads records by cel', () =>
  /if \(frames && frames\.length === celIds\(project\)\.length\)/.test(recovery)
  && /const ids = celIds\(project\);\s*if \(records\.length !== ids\.length \|\| records\.some\(\(r, i\) => r\.frameId !== ids\[i\]\)\)/.test(draftStoreSrc));

const body = read('src/components/sprites/PixelEditorBody.tsx');
const strip = read('src/components/sprites/EditorFrameStrip.tsx');
const panelSrc = read('src/components/sprites/EditorLayersPanel.tsx');
await attempt('e2: the canvas, its stroke patches, the stroke-end repaint and Save draw the visible layers; a change of layers repaints', () =>
  /const shown = livePicture\(frames\[activeFrame\], layers, width, height, activeLayer, live, REFERENCE_ALPHA\);/.test(body)
  && /const subData = liveRegion\(frames\[activeFrame\], layers, width, rect, activeLayer, pixels, REFERENCE_ALPHA\);/.test(body)
  && /new ImageData\(new Uint8ClampedArray\(livePicture\(frames\[activeFrame\], layers, width, height, activeLayer, pixels, REFERENCE_ALPHA\)\), width, height\)/.test(body)
  && /const shown = st\.getShownPixels\(\);\s*if \(!shown\) return null;\s*return pixelsToPngDataUrl\(shown, st\.width, st\.height\);/.test(body)
  && /useEditorStore\.subscribe\(\(s\) => s\.layers, \(\) => renderFullRef\.current\(\)\)/.test(body));
await attempt('e3: onion skin, thumbnails and the preview show frames with their visible layers; the strip\'s cap counts layers', () =>
  /pixels: frameShown\(f, storeLayers, editorWidth, editorHeight\)/.test(body) && /storeFrames, storeActive, storeLayers\]\);/.test(body)
  && /<FrameThumb pixels=\{framePicture\(f, layers, activeLayer, width, height, previews\?\.get\(f\.id\)\)\}/.test(strip)
  && /useEditorStore\.subscribe\(\(s\) => s\.layers, paint\)/.test(strip)
  && /const canGrow = layersFit\(width, height, frames\.length \+ 1, Math\.max\(1, layers\.length\)\);/.test(strip));
await attempt('e4: a refused press says why in the status toast', () =>
  /useEditorStore\.subscribe\(\(st\) => st\.drawRefused, \(\) => \{\s*const st = useEditorStore\.getState\(\);\s*const why = blockedReason\(st\.layers\[st\.activeLayer\]\);\s*if \(why\) say\(why, 3000\);/.test(body));
await attempt('e5: the Layers group: below Color in the panel (DESIGN -084) and a section of More tools; Delete and Add stay pressable when refused and say why in the group', () => {
  // In its own section since the editor panel (DESIGN design/editor-panel.md), before Fix and check.
  const panelAt = body.indexOf('<EditorLayersPanel where="panel" bare menuHost={layerMenuHost} onMenuOpenChange={setLayerMenuOpen} />'), colorAt = body.indexOf('<div role="group" aria-label="Color"');
  const imageAt = body.indexOf("{panelSection('fix'");
  const sheetAt = body.indexOf('<EditorSheet open={moreOpen}') > 0 ? body.indexOf('<EditorLayersPanel where="sheet" />') : -1, moreAt = body.indexOf('<EditorSheet open={moreOpen}');
  return panelAt > colorAt && colorAt > 0 && panelAt < imageAt && sheetAt > moreAt && moreAt > 0
    && /if \(!room\) \{ say\(LAYER_LIMIT_LINE\); return; \}/.test(panelSrc) && /if \(last\) \{ say\(LAST_LAYER_REASON\); return; \}/.test(panelSrc)
    // Since the layer menu (DESIGN 2026-12-29-165, 3), Delete is a menu item, held the same way.
    && /aria-disabled=\{!room\}/.test(panelSrc) && /menuItem\(DELETE_LAYER_LABEL, Trash2, 'delete', \{ held: last \|\| lockedHere, title: last \? LAST_LAYER_REASON : lockedHere \? LOCKED_DELETE_LINE : undefined \}\)/.test(panelSrc)
    && /aria-label=\{visibilityLabel\(l\.name, l\.visible\)\}/.test(panelSrc) && /aria-label=\{lockLabel\(l\.name, l\.locked\)\}/.test(panelSrc)
    && /<p ref=\{lineRef\} role="status" aria-live="polite"/.test(panelSrc);
});

const modalSrc = read('src/components/sprites/PixelEditor.tsx');
const leaveSrc = read('src/components/sprites/EditorLeaveDialog.tsx');
await attempt('g7: wiring: Save refuses with every layer hidden and says the hidden line after; the question refuses too; Delete refuses a locked layer; the strip\'s tip; the leave dialog knows layers', () =>
  /const held = useEditorStore\.getState\(\)\.saveHeld\(\);\s*if \(held\) \{ say\(held, PALETTE_LINE_MS\); return; \}\s*fn\(\);\s*if \(someHidden\(layersNow\)\) say\(SAVE_HIDDEN_LINE, PALETTE_LINE_MS\);/.test(body)
  && /const held = useEditorStore\.getState\(\)\.saveHeld\(\);\s*if \(held\) \{ setConfirmLine\(held\); return; \}/.test(modalSrc)
  && /if \(lockedHere\) \{ say\(LOCKED_DELETE_LINE\); return; \}/.test(panelSrc) && /someHidden\(layers\) && <p[^>]*>\{SAVE_HIDDEN_LINE\}/.test(panelSrc)
  && /title=\{canGrow \? ADD_FRAME_LABEL : FRAME_LIMIT_LINE\}/.test(strip) && /title=\{canGrow \? DUPLICATE_FRAME_LABEL : FRAME_LIMIT_LINE\}/.test(strip)
  && /leaveDialogView\(saveState, waitedOut, savingShown, layered(, references)?\)/.test(leaveSrc));
await attempt('g11 (R3-L1, L2, L3): the leave question\'s Download is off and dimmed with every layer hidden, Keep editing has the focus and the line; a move keeps the active row in sight; the line clears the bottom fade; Revert reads its dimming from the store', () => {
  const leave = /const heldLine = useEditorStore\(\(s\) => leaveHeldLine\(s\.layers\)\);\s*const noneShown = heldLine !== null;/.test(leaveSrc)
    && /<button autoFocus=\{noneShown\} onClick=\{onStay\} aria-describedby=\{noneShown \? 'leave-download-held' : undefined\}/.test(leaveSrc)
    && /<button autoFocus=\{!noneShown\} onClick=\{onDownload\} disabled=\{noneShown\} aria-describedby=\{noneShown \? 'leave-download-held' : undefined\} className=\{noneShown \? held : primary\}>/.test(leaveSrc)
    && /const held = `\$\{button\.replace\('cursor-pointer', 'cursor-not-allowed'\)\}[^`]* opacity-50`;/.test(leaveSrc)
    && /view\.download && noneShown && <p id="leave-download-held"[^>]*>\{heldLine\}<\/p>/.test(leaveSrc);
  const move = /\}, \[activeId, active, layers\.length\]\);/.test(panelSrc);
  const fade = /<p ref=\{lineRef\} role="status"[^>]*className="[^"]*scroll-mb-10[^"]*"/.test(panelSrc);
  const dim = /const noOriginal = useEditorStore\(selectNoOriginal\);/.test(body);
  return { ok: leave && move && fade && dim, detail: { leave, move, fade, dim } };
});

// ---- h. Layers L2, part 1: layer roles; reference layers out of every saved picture ----
await attempt('h1: v2 takes the roles art, generated and reference; equipment (L3) is still refused', () => {
  const d = v2Doc();
  const ok = ['art', 'generated', 'reference'].map((role) => P.validateProject({ ...d, layers: [d.layers[0], { ...d.layers[1], role }] }).ok);
  const no = P.validateProject({ ...d, layers: [d.layers[0], { ...d.layers[1], role: 'equipment' }] }).ok;
  return { ok: ok.every(Boolean) && no === false, detail: { ok, no } };
});
await attempt('h2: the composite leaves a reference layer out (refAlpha 0) or lays it down at refAlpha; the eyedropper\'s pixel takes it at full strength (DESIGN -118)', () => {
  const base = px(RED), ref = px(BLUE);
  const layers = [{ id: 'a', name: 'A', visible: true, locked: false, role: 'art' }, { id: 'r', name: 'R', visible: true, locked: false, role: 'reference' }];
  const out = Ly.compositeCels([base, ref], layers, W, H);
  const canvas = Ly.compositeCels([base, ref], layers, W, H, undefined, Ly.REFERENCE_ALPHA);
  const pick = Ly.compositePixel([base, ref], layers, 0);
  const half = at(canvas, 0, 0);
  const asArt = Ly.compositeCels([base, ref], [layers[0], { ...layers[1], role: 'art' }], W, H);
  return { ok: same(at(out, 0, 0), RED) && same(pick, BLUE) && Ly.REFERENCE_ALPHA === 128 && half[2] > 90 && half[2] < 120 && half[0] > 90 && half[0] < 120 && same(at(asArt, 0, 0), BLUE), detail: { out: at(out, 0, 0), half, pick } };
});
await attempt('h3: a lone reference layer saves clear; the canvas shows it at half opacity; noneSaved counts only layers that are saved', () => {
  const ref = [{ id: 'r', name: 'R', visible: true, locked: false, role: 'reference' }];
  const live = px(BLUE);
  const f = { id: 'f', durationMs: 100, pixels: live };
  const saved = Ly.livePicture(f, ref, W, H, 0, live);
  const shown = Ly.livePicture(f, ref, W, H, 0, live, Ly.REFERENCE_ALPHA);
  const none = Ly.noneSaved(ref) && !Ly.noneSaved([{ ...ref[0], role: 'art' }]) && Ly.noneSaved([{ ...ref[0], role: 'art', visible: false }, ref[0]]) && !Ly.noneSaved([]);
  return { ok: saved !== live && at(saved, 0, 0)[3] === 0 && at(shown, 0, 0)[3] === 128 && none, detail: { saved: at(saved, 0, 0), shown: at(shown, 0, 0), none } };
});
await attempt('h4: setLayerReference is one step that keeps the layer drawn on; Save\'s picture leaves the reference out, so the Save gate reads it; the role survives a draft', () => {
  fresh(); st().addLayer(); stroke(0, 0, '#0000ff');
  const before = at(st().getShownPixels(), 0, 0);
  const changedBefore = selectHasPictureChanges(st());
  st().setActiveLayer(0);
  const i0 = st().historyIndex;
  const made = st().setLayerReference(1, true) && st().layers[1].role === 'reference' && st().historyIndex === i0 + 1 && st().activeLayer === 0;
  const again = st().setLayerReference(1, true) === false;
  const after = at(st().getShownPixels(), 0, 0);
  // The only stroke is on the layer made reference: what Save writes is the picture as opened again.
  const changed = changedBefore && selectHasPictureChanges(st()) === false;
  const p = JSON.parse(JSON.stringify(st().toProject()));
  const cels = framesForDraft(st()).map((c) => new Uint8ClampedArray(c.bytes));
  st().reset(); const loaded = st().loadProject(p, cels[0], cels) !== false && st().layers[1].role === 'reference';
  return { ok: same(before, [0, 0, 255, 255]) && made && again && same(after, RED) && changed && p.layers[1].role === 'reference' && loaded, detail: { before, made, again, after, changed, loaded } };
});
await attempt('h5: Undo of a reference step puts the layer back as art and keeps the layer drawn on; art again is a step', () => {
  fresh(); st().addLayer(); stroke(0, 0, '#0000ff'); st().setActiveLayer(0);
  st().setLayerReference(1, true); st().undo();
  const undone = st().layers[1].role === 'art' && st().activeLayer === 0;
  st().redo(); st().setActiveLayer(1);
  const back = st().setLayerReference(1, false) && st().layers[1].role === 'art' && st().activeLayer === 1;
  return { ok: undone && back, detail: { undone, back } };
});
await attempt('h6: wiring: the canvas lays reference layers down at REFERENCE_ALPHA in its three paints; Save, the question and the leave question count only saved layers; the strip shows what is saved', () => {
  const paints = (body.match(/livePicture\(frames\[activeFrame\], layers, width, height, activeLayer, (live|pixels), REFERENCE_ALPHA\)/g) || []).length
    + (body.match(/liveRegion\(frames\[activeFrame\], layers, width, rect, activeLayer, pixels, REFERENCE_ALPHA\)/g) || []).length;
  const gates = /const held = useEditorStore\.getState\(\)\.saveHeld\(\);/.test(body) && /const held = useEditorStore\.getState\(\)\.saveHeld\(\);/.test(modalSrc) && /leaveHeldLine\(s\.layers\)/.test(leaveSrc);
  const stripSaved = !/REFERENCE_ALPHA/.test(strip);
  return { ok: paints === 3 && gates && stripSaved, detail: { paints, gates, stripSaved } };
});

// ---- i. Layers L2, part 3: a generation opens on its own layer ----
const openGen = () => { st().reset(); st().loadFrame('current', px(RED), W, H, { kind: 'generation' }); };
await attempt('i1 (M1, DESIGN 2026-12-22-002): a generation opens on "Generated" (role generated), drawn on, under an empty "Art" layer; nothing counts as a change; Save writes the generation', () => {
  openGen();
  const L = st().layers;
  const shape = L.length === 2 && L[0].name === Ly.GENERATED_LAYER_NAME && L[0].role === 'generated' && L[1].name === Ly.ART_LAYER_NAME && L[1].role === 'art' && st().activeLayer === 0;
  const cels = st().frames[0].cels;
  const content = same(at(cels[0], 0, 0), RED) && at(cels[1], 0, 0)[3] === 0 && same(at(st().pixels, 0, 0), RED);
  const clean = !selectHasPixelChanges(st()) && !selectHasPictureChanges(st()) && st().historyIndex === 0;
  const saved = same(at(st().getShownPixels(), 0, 0), RED);
  const words = Ly.GENERATED_LAYER_NAME === 'Generated' && Ly.ART_LAYER_NAME === 'Art';
  return { ok: shape && content && clean && saved && words && projected(), detail: { shape, content, clean, saved, layers: L.map((l) => `${l.name}:${l.role}`), active: st().activeLayer } };
});
await attempt('i2: the tools work on the generation as before layers (a stroke, Flip); Art stays empty; Revert puts the generation back', () => {
  openGen(); stroke(1, 1, '#0000ff');
  const onGen = same(at(st().frames[0].cels[0], 1, 1), [0, 0, 255, 255]) && at(st().frames[0].cels[1], 1, 1)[3] === 0;
  const i0 = st().historyIndex;
  st().flipHorizontal();
  const flipped = st().historyIndex === i0 + 1;
  const why = st().revertToOriginal();
  const back = why === null && st().layers.length === 2 && st().activeLayer === 0 && same(at(st().pixels, 1, 1), RED) && !selectHasPictureChanges(st());
  return { ok: onGen && flipped && back, detail: { onGen, flipped, why, back } };
});
await attempt('i3: any other source opens on one default layer, as before', () => {
  st().reset(); st().loadFrame('current', px(RED), W, H, { kind: 'upload' });
  const up = st().layers.length === 1 && Ly.layersAreDefault(st().layers) && st().toProject().schemaVersion === 1;
  st().reset(); st().loadFrame('current', px(RED), W, H);
  const none = st().layers.length === 1 && st().toProject().schemaVersion === 1;
  return { ok: up && none, detail: { up, none } };
});
await attempt('i4: an edited generation\'s draft keeps both layers, their roles and the layer drawn on', () => {
  openGen(); st().setActiveLayer(1); stroke(2, 2, '#00ff00');
  const p = JSON.parse(JSON.stringify(st().toProject()));
  const cels = framesForDraft(st()).map((c) => new Uint8ClampedArray(c.bytes));
  st().reset();
  const ok = st().loadProject(p, cels[0], cels) !== false;
  const L = st().layers;
  return { ok: ok && p.schemaVersion === 2 && L.map((l) => l.role).join() === 'generated,art' && st().activeLayer === 1 && same(at(st().pixels, 2, 2), [0, 255, 0, 255]) && same(at(st().frames[0].cels[0], 2, 2), RED), detail: { ok, roles: L.map((l) => l.role), active: st().activeLayer } };
});

// ---- j. Layers L2, part 4: Magic fix names the layer it works on ----
await attempt('j1: with layers, Magic fix\'s card (panel and phone sheet) and its bar name the layer drawn on; one layer shows no name', () => {
  const words = Ly.magicFixLayerLine('Art') === 'On layer: Art';
  const read = /const fixLayerName = useEditorStore\(\(s\) => \(s\.layers\.length > 1 \? s\.layers\[s\.activeLayer\]\?\.name \?\? null : null\)\);/.test(body);
  const panel = /\{activeDef\.id === 'magicfix' && fixLayerName && <p data-magic-layer=""[^>]*>\{magicFixLayerLine\(fixLayerName\)\}<\/p>\}/.test(body);
  const sheet = /\{id === 'magicfix' && fixLayerName && <p data-magic-layer=""[^>]*>\{magicFixLayerLine\(fixLayerName\)\}<\/p>\}/.test(body);
  const bar = /\{fixLayerName && <span data-magic-layer=""[^>]*> \{magicFixLayerLine\(fixLayerName\)\}<\/span>\}/.test(body);
  return { ok: words && read && panel && sheet && bar, detail: { words, read, panel, sheet, bar } };
});

// ---- k. Layers L2, parts 2 and 5: the panel's reference controls; Add reference image ----
const panelL2 = read('src/components/sprites/EditorLayersPanel.tsx');
await attempt('k1: DESIGN -118 words, as given', () =>
  Ly.REFERENCE_LAYER_LABEL === 'Reference layer' && Ly.ADD_REFERENCE_IMAGE_LABEL === 'Add reference image'
  && Ly.REFERENCE_MARK === 'ref' && Ly.GENERATED_MARK === 'gen'
  && Ly.SAVE_REFERENCE_ONLY_LINE === 'Show a layer to save. Reference layers are never saved.'
  && Ly.LEAVE_SAVED_HIDDEN_LINE === 'Every layer that saves is hidden. Keep editing and show a layer to save a copy.'
  && Ly.REFERENCE_UNREADABLE_LINE === 'That image could not be read.'
  && Ly.REFERENCE_TOO_LARGE_LINE === 'That image is too large to add. Try one under 10 MB.'
  && Ly.layerRowLabel({ name: 'Layer 2', role: 'reference' }) === 'Layer 2, reference'
  && Ly.layerRowLabel({ name: 'Generated', role: 'generated' }) === 'Generated, generated'
  && Ly.layerRowLabel({ name: 'Art', role: 'art' }) === null);
await attempt('k2: Save\'s and the leave question\'s lines: every layer hidden keeps the old lines; only references showing gets the new ones; anything saved showing, none', () => {
  const art = { id: 'a', name: 'A', visible: true, locked: false, role: 'art' };
  const ref = { id: 'r', name: 'R', visible: true, locked: false, role: 'reference' };
  const hiddenArt = { ...art, visible: false }, hiddenRef = { ...ref, visible: false };
  const r = [
    Ly.saveRefusal([hiddenArt, hiddenRef]) === Ly.SAVE_ALL_HIDDEN_LINE && Ly.leaveHeldLine([hiddenArt, hiddenRef]) === Ly.LEAVE_ALL_HIDDEN_LINE,
    Ly.saveRefusal([hiddenArt, ref]) === Ly.SAVE_REFERENCE_ONLY_LINE && Ly.leaveHeldLine([hiddenArt, ref]) === Ly.LEAVE_SAVED_HIDDEN_LINE,
    Ly.saveRefusal([art, ref]) === null && Ly.leaveHeldLine([art, hiddenRef]) === null,
  ];
  return { ok: r.every(Boolean), detail: r };
});
await attempt('k3: a reference image is centered at its own size, or scaled down to fit keeping its shape', () => {
  const a = Ly.fitReference(2, 2, 4, 3);
  const b = Ly.fitReference(8, 4, 4, 3);
  const c = Ly.fitReference(3, 9, 4, 3);
  return { ok: a.x === 1 && a.y === 0 && a.w === 2 && a.h === 2 && b.w === 4 && b.h === 2 && b.x === 0 && b.y === 0 && c.h === 3 && c.w === 1 && c.x === 1 && c.y === 0, detail: { a, b, c } };
});
await attempt('k4: addReferenceLayer: one step, a reference layer above the active one, made active, the same picture in every frame, Save leaves it out; Undo takes it away; with no room it is refused', () => {
  fresh(3);
  const pic = px(BLUE);
  const i0 = st().historyIndex;
  const before = at(st().getShownPixels(), 0, 0);
  const ok = st().addReferenceLayer(pic, 'sketch.png'.replace(/\.[^.]+$/, ''));
  const L = st().layers;
  const shape = ok && L.length === 2 && L[1].role === 'reference' && L[1].name === 'sketch' && st().activeLayer === 1 && st().historyIndex === i0 + 1;
  const every = st().frames.every((f) => f.cels && same(at(f.cels[1], 0, 0), BLUE) && f.cels[1] === st().frames[0].cels[1]);
  const saved = same(at(st().getShownPixels(), 0, 0), before);
  st().undo();
  const undone = st().layers.length === 1;
  const sizeRefused = st().addReferenceLayer(new Uint8ClampedArray(8), 'x') === false && st().layers.length === 1;
  return { ok: shape && every && saved && undone && sizeRefused, detail: { shape, every, saved, undone, sizeRefused, layers: L.map((l) => `${l.name}:${l.role}`) } };
});
await attempt('k5: wiring: the row mark and its label; Reference layer is pressed for a reference layer and toggles it; Add reference image checks room, size and decoding, then places the picture centered and scaled down to fit', () => {
  const mark = /\{l\.role !== 'art' && <span data-layer-mark="" aria-hidden="true"[^>]*>\{l\.role === 'reference' \? REFERENCE_MARK : l\.role === 'equipment' \? EQUIPMENT_MARK : GENERATED_MARK\}<\/span>\}/.test(panelL2)
    && /aria-label=\{layerRowLabel\(l\) \?\? undefined\}/.test(panelL2);
  const toggle = /const isRef = layers\[active\]\?\.role === 'reference';\s*const toggleReference = \(\) => \{ if \(isEquipment\) \{ say\(EQUIPMENT_NOT_REFERENCE_TITLE\); return; \} if \(st\(\)\.setLayerReference\(active, !isRef\)\) setLine\(null\); \};/.test(panelL2)
    // In the layer menu since DESIGN 2026-12-29-165, 3: checked for a reference layer.
    && /menuItem\(REFERENCE_LAYER_LABEL, ScanEye, 'reference', \{ checked: isRef, held: isEquipment, title: isEquipment \? EQUIPMENT_NOT_REFERENCE_TITLE : undefined \}\)/.test(panelL2) && /else if \(key === 'reference'\) toggleReference\(\);/.test(panelL2);
  const add = /if \(!room\) \{ say\(LAYER_LIMIT_LINE\); return; \}\s*fileInput\.current\?\.click\(\);/.test(panelL2)
    && /if \(file\.size > REFERENCE_IMAGE_MAX_MB \* 1024 \* 1024\) \{ say\(REFERENCE_TOO_LARGE_LINE\); return; \}/.test(panelL2)
    && /try \{ bitmap = await createImageBitmap\(file\); \} catch \{ if \(alive\.current && st\(\)\.loadedFrames === session\) say\(REFERENCE_UNREADABLE_LINE\); return; \}/.test(panelL2)
    && /const at = fitReference\(bitmap\.width, bitmap\.height, s\.width, s\.height\);/.test(panelL2)
    && /ctx\.drawImage\(bitmap, at\.x, at\.y, at\.w, at\.h\);/.test(panelL2)
    && /<input ref=\{fileInput\} type="file" accept="image\/png,image\/webp,image\/gif,image\/jpeg"/.test(panelL2);
  return { ok: mark && toggle && add, detail: { mark, toggle, add } };
});

// ---- l. Layers L2, AUDIT round 1 fixes (H1, M2, L1, L3, L6, L7) ----
const remapSrc = read('src/components/sprites/EditorRemapColors.tsx');
await attempt('l1 (H1): Apply to a copy never writes a reference: remapCopies with a lone reference gives clear pictures; Apply to a copy refuses with Save\'s line first', () => {
  fresh(2); st().addReferenceLayer(px(BLUE), 'ref');
  st().setActiveLayer(0); st().deleteLayer(0);
  const lone = st().layers.length === 1 && st().layers[0].role === 'reference';
  const r = st().remapCopies({ mapping: new Map([[key(10, 10, 200), key(0, 255, 0)]]), scope: 'all' });
  const clear = r.copies.length > 0 && r.copies.every((c) => c.pixels.every((v, i) => i % 4 !== 3 || v === 0));
  const refused = /const held = st\.saveHeld\(\);\s*if \(held\) \{ setCopyLine\(held\); return; \}[\s\S]{0,300}const r = st\.remapCopies/.test(remapSrc)
    && /<p role="status" aria-live="polite" data-copy-line=""[^>]*>\{copyLine \?\? ''\}<\/p>/.test(remapSrc);
  return { ok: lone && clear && refused, detail: { lone, copies: r.copies.length, clear, refused } };
});
await attempt('l2 (M2, L1): the reference decode is tied to its session and mount, closes its bitmap when dropped, and waits out a stroke in flight instead of saying the limit line', () => {
  const sess = /const session = st\(\)\.loadedFrames;/.test(panelL2)
    && /if \(!alive\.current \|\| s\.loadedFrames !== session \|\| s\.width <= 0 \|\| s\.height <= 0\) \{ bitmap\.close\(\); return; \}/.test(panelL2)
    && /useEffect\(\(\) => \{ alive\.current = true; return \(\) => \{ alive\.current = false; \}; \}, \[\]\);/.test(panelL2);
  const busy = /await new Promise\(\(r\) => setTimeout\(r, 100\)\);/.test(panelL2) && /for \(let tries = 0; tries < 6000; tries\+\+\) \{\s*const now = st\(\);\s*if \(!alive\.current \|\| now\.loadedFrames !== session\) return;\s*if \(!layersFit\(now\.width, now\.height, Math\.max\(1, now\.frames\.length\), now\.layers\.length \+ 1\)\) \{ say\(LAYER_LIMIT_LINE\); return; \}\s*if \(now\.addReferenceLayer\(pic, name\)\) \{ setLine\(null\); return; \}/.test(panelL2);
  return { ok: sess && busy, detail: { sess, busy } };
});
await attempt('l3 (L3): the hidden line ignores hidden reference layers', () =>
  !Ly.someHidden([{ visible: true, role: 'art' }, { visible: false, role: 'reference' }]) && Ly.someHidden([{ visible: true, role: 'art' }, { visible: false, role: 'art' }]));
await attempt('l4 (L7): the stroke patch lays a reference down at REFERENCE_ALPHA, as the whole canvas does; thumbnails, the preview and onion skin (frameShown) leave it out', () => {
  const base = px(RED), ref = px(BLUE);
  const layers = [{ id: 'a', name: 'A', visible: true, locked: false, role: 'art' }, { id: 'r', name: 'R', visible: true, locked: false, role: 'reference' }];
  const f = { id: 'l4f', durationMs: 100, pixels: base, cels: [base, ref] };
  const whole = Ly.livePicture(f, layers, W, H, 0, base, Ly.REFERENCE_ALPHA);
  const patch = Ly.liveRegion(f, layers, W, { x: 1, y: 1, w: 2, h: 1 }, 0, base, Ly.REFERENCE_ALPHA);
  const patchSame = same(Array.from(patch.slice(0, 4)), at(whole, 1, 1));
  Ly.forgetShown();
  const shown = Ly.frameShown(f, layers, W, H);
  return { ok: patchSame && at(whole, 1, 1)[2] > 50 && same(at(shown, 0, 0), RED), detail: { patch: Array.from(patch.slice(0, 4)), whole: at(whole, 1, 1), shown: at(shown, 0, 0) } };
});
await attempt('l5 (L7): the frames path leaves a reference out; a default-named reference layer is not a default layer; Add reference image respects the size cap', () => {
  fresh(2); st().addReferenceLayer(px(BLUE), 'ref');
  const framesOk = st().getFramesForSave().every((f, i) => same(at(f.pixels, 0, 0), at(st().frames[i].cels[0], 0, 0)));
  const notDefault = P.isDefaultLayer({ name: 'Layer 1', visible: true, locked: false, role: 'reference' }) === false && P.isDefaultLayer({ name: 'Layer 1', visible: true, locked: false, role: 'art' }) === true;
  const big = 1024, n = big * big * 4;
  st().reset();
  st().loadFrames(Array.from({ length: 16 }, (_, i) => ({ id: `c${i}`, durationMs: 100, pixels: new Uint8ClampedArray(n) })), big, big);
  const capped = st().addReferenceLayer(new Uint8ClampedArray(n), 'big') === false && st().layers.length === 1;
  return { ok: framesOk && notDefault && capped, detail: { framesOk, notDefault, capped } };
});
await attempt('l6 (L6): a long layer name wraps in Magic fix\'s card and bar', () =>
  (body.match(/data-magic-layer=""[^>]*\[overflow-wrap:anywhere\]/g) || []).length === 3);

// ---- m. Layers L2, AUDIT round 1, DESIGN 2026-12-22-002 (H2, L2, L3, L5) ----
await attempt('m1 (H2): a reference layer refuses drawing with DESIGN\'s line, as a locked layer does; the store\'s strokes leave it untouched', () => {
  const line = Ly.REFERENCE_DRAW_LINE === 'This is a reference layer. Turn off Reference layer to draw on it.'
    && Ly.blockedReason({ visible: true, locked: false, role: 'reference' }) === Ly.REFERENCE_DRAW_LINE
    && Ly.blockedReason({ visible: true, locked: true, role: 'reference' }) === Ly.LOCKED_LAYER_LINE
    && Ly.blockedReason({ visible: true, locked: false, role: 'generated' }) === null;
  fresh(); st().addReferenceLayer(px(BLUE), 'ref');
  const i0 = st().historyIndex, r0 = st().drawRefused;
  stroke(0, 0, '#00ff00');
  const kept = same(at(st().pixels, 0, 0), BLUE) && st().historyIndex === i0 && st().drawRefused === r0 + 1;
  const fill = st().fillAt ? (st().fillAt(1, 1), same(at(st().pixels, 1, 1), BLUE) && st().historyIndex === i0) : true;
  return { ok: line && kept && fill, detail: { line, kept, fill } };
});
await attempt('m2 (L2): with a reference showing and nothing else Save would write, saveHeld refuses with the reference line; with art drawn on, it does not', () => {
  openGen(); st().setLayerReference(0, true);
  const held = st().saveHeld();
  st().setActiveLayer(1); stroke(1, 1, '#00ff00');
  const free = st().saveHeld();
  fresh(); const none = st().saveHeld();
  return { ok: held === Ly.SAVE_REFERENCE_ONLY_LINE && free === null && none === null, detail: { held, free, none } };
});
await attempt('m3 (L3): the leave question says reference layers are left out of the copy when one shows', () =>
  copy.leaveEditorText('unsaved', true, true) === 'Your edits could not be saved on this device. Use Download PNG to keep a copy of what shows, with the layers merged into one, reference layers left out, or keep editing.'
  && copy.leaveDialogView('unsaved', false, true, true, true).text === copy.leaveEditorText('unsaved', true, true)
  && /leaveDialogView\(saveState, waitedOut, savingShown, layered, references\)/.test(leaveSrc));
await attempt('m4 (L5): Generated made a reference and then not goes back to Generated; an art layer goes back to art', () => {
  openGen(); st().setLayerReference(0, true); st().setLayerReference(0, false);
  const gen = st().layers[0].role === 'generated';
  st().setLayerReference(1, true); st().setLayerReference(1, false);
  return { ok: gen && st().layers[1].role === 'art', detail: { roles: st().layers.map((l) => l.role) } };
});

// ---- n. Next fix: DESIGN 2026-12-22-012 (R2-L1), AUDIT layers-l2 r2 R2-L2 ----
const replaceSrcN = read('src/components/sprites/EditorReplaceColor.tsx');
await attempt('n1 (R2-L1): Replace\'s picker takes the color as shown, references included, and marks a color not on the layer drawn on there; nothing matching then says DESIGN\'s other-layer line', () => {
  const words = Ly.OTHER_LAYER_LINE === 'That color is on another layer. Choose that layer in Layers to replace it.';
  const pick = /const shown = st\.layers\.length > 1 \? compositePixel\(celsOf\(f\), st\.layers, i, \{ layer: st\.activeLayer, pixels \}\) : \[pixels\[i\], pixels\[i \+ 1\], pixels\[i \+ 2\], pixels\[i \+ 3\]\];/.test(body)
    && /const holds = \(px: Uint8ClampedArray \| undefined\) => !!px && px\[i \+ 3\] > 0 && px\[i\] === shown\[0\] && px\[i \+ 1\] === shown\[1\] && px\[i \+ 2\] === shown\[2\];\s*const fromOther = !holds\(pixels\) && st\.layers\.some\(\(l, k\) => k !== st\.activeLayer && l\.visible && holds\(cels\[k\]\)\);/.test(body)
    && /setReplaceUi\(\(u\) => \(u \? \{ \.\.\.u, from: hex, fromOther, picking: false \} : u\)\);/.test(body)
    && (body.match(/fromOther=\{replaceUi\.fromOther \?\? false\}/g) || []).length === 2;
  const line = /plan\.pixels === 0 \? \(fromOther \? OTHER_LAYER_LINE : NO_MATCH_LINE\)/.test(replaceSrcN);
  return { ok: words && pick && line, detail: { words, pick, line } };
});

// ---- o. Layers L3, part 1: duplicate layer, merge down ----
const panelL3 = read('src/components/sprites/EditorLayersPanel.tsx');
await attempt('o1: Duplicate layer: one step, a copy above the active layer named "NAME copy", made active, the same cels in every frame; a copy of Generated is art; with no room it is refused', () => {
  fresh(2); st().addLayer(); stroke(0, 0, '#0000ff');
  const i0 = st().historyIndex;
  const ok = st().duplicateLayer();
  const L = st().layers;
  const shape = ok && L.length === 3 && L[2].name === 'Layer 2 copy' && L[2].role === 'art' && st().activeLayer === 2 && st().historyIndex === i0 + 1;
  const same2 = st().frames.every((f) => f.cels[2] === f.cels[1]);
  const shown = same(at(st().getShownPixels(), 0, 0), [0, 0, 255, 255]);
  st().undo();
  const undone = st().layers.length === 2 && st().activeLayer === 1;
  openGen(); st().duplicateLayer();
  const genCopy = st().layers[1].name === 'Generated copy' && st().layers[1].role === 'art' && st().layers[0].role === 'generated';
  const big = 1024, n = big * big * 4;
  st().reset();
  st().loadFrames(Array.from({ length: 16 }, (_, i) => ({ id: `o${i}`, durationMs: 100, pixels: new Uint8ClampedArray(n) })), big, big);
  const capped = st().duplicateLayer() === false && st().layers.length === 1;
  const words = Ly.DUPLICATE_LAYER_LABEL === 'Duplicate layer' && Ly.copyLayerName('x'.repeat(64)).length <= 64;
  return { ok: shape && same2 && shown && undone && genCopy && capped && words, detail: { shape, same2, shown, undone, genCopy, capped, words, layers: L.map((l) => l.name) } };
});
await attempt('o2: Merge down lays the active layer onto the one below in every frame with the Normal blend, as one step; the lower keeps its name; Save\'s picture is unchanged; Undo splits them again', () => {
  fresh(2); st().addLayer(); stroke(0, 0, '#0000ff');
  st().setActiveFrame(1); stroke(1, 0, '#00ff00');
  const before = st().frames.map((f) => Array.from(Ly.frameImage(f, st().layers, W, H)));
  const i0 = st().historyIndex;
  const why = st().mergeDown();
  const L = st().layers;
  const merged = why === null && L.length === 1 && L[0].name === 'Layer 1' && st().activeLayer === 0 && st().historyIndex === i0 + 1;
  const after = st().frames.map((f) => Array.from(Ly.frameImage(f, st().layers, W, H)));
  const kept = before.every((b, k) => b.every((v, j) => v === after[k][j]));
  st().undo();
  const undone = st().layers.length === 2 && st().activeLayer === 1;
  st().redo();
  const redone = st().layers.length === 1 && st().activeLayer === 0;
  return { ok: merged && kept && undone && redone, detail: { why, merged, kept, undone, redone } };
});
await attempt('o3: Merge down refuses, with its line and no step: the bottom layer, a locked or hidden layer either side, a reference either side; merging into Generated makes it art', () => {
  fresh();
  const bottom = st().mergeDown() === Ly.MERGE_BOTTOM_LINE;
  st().addLayer(); st().setLayerLocked(0, true);
  const locked = st().mergeDown() === Ly.MERGE_LOCKED_LINE; st().setLayerLocked(0, false);
  st().setLayerVisible(0, false);
  const hidden = st().mergeDown() === Ly.MERGE_HIDDEN_LINE; st().setLayerVisible(0, true);
  st().setLayerReference(1, true);
  const ref = st().mergeDown() === Ly.MERGE_REFERENCE_LINE;
  const words = Ly.MERGE_DOWN_LABEL === 'Merge down' && Ly.MERGE_BOTTOM_LINE === 'There is no layer below to merge into.' && Ly.MERGE_LOCKED_LINE === 'Unlock both layers to merge.' && Ly.MERGE_HIDDEN_LINE === 'Show both layers to merge.' && Ly.MERGE_REFERENCE_LINE === 'Reference layers do not merge.';
  openGen(); st().setActiveLayer(1); stroke(0, 0, '#0000ff');
  const g = st().mergeDown() === null && st().layers.length === 1 && st().layers[0].role === 'art' && st().layers[0].name === 'Generated';
  return { ok: bottom && locked && hidden && ref && words && g, detail: { bottom, locked, hidden, ref, words, g } };
});
await attempt('o4: wiring: Duplicate layer checks room and says "Duplicated NAME."; Merge down says its refusal or "Merged NAME into NAME BELOW." in the group\'s line; a refusal known before the press is the dimmed button\'s title', () => {
  const dup = /const duplicate = \(\) => \{\s*if \(!room\) \{ say\(LAYER_LIMIT_LINE\); return; \}\s*const name = layers\[active\]\?\.name \?\? '';\s*if \(st\(\)\.duplicateLayer\(\)\) say\(duplicatedLine\(name\)\);/.test(panelL3)
    && /menuItem\(DUPLICATE_LAYER_LABEL, Copy, 'duplicate', \{ held: !room, title: room \? undefined : LAYER_LIMIT_LINE \}\)/.test(panelL3) && /if \(key === 'duplicate'\) duplicate\(\);/.test(panelL3);
  const merge = /const mergeHeld = mergeDownRefusal\(layers, active\);/.test(panelL3) && /const why = st\(\)\.mergeDown\(\);[\s\S]{0,120}if \(why === ''\) return;\s*say\(why \?\? mergedLine\(name, below\)\);/.test(panelL3)
    && /menuItem\(MERGE_DOWN_LABEL, ArrowDownToLine, 'merge', \{ held: mergeHeld !== null, title: mergeHeld \?\? undefined \}\)/.test(panelL3) && /else if \(key === 'merge'\) mergeDown\(\);/.test(panelL3);
  return { ok: dup && merge, detail: { dup, merge } };
});
await attempt('o5: DESIGN -047 words: the status lines, the equipment merge line, and copy names counting up', () => {
  const L = [{ name: 'Hero' }, { name: 'Hero copy' }, { name: 'Hero copy 3' }];
  const long = Ly.copyLayerName('x'.repeat(64), []);
  return Ly.duplicatedLine('Hero') === 'Duplicated Hero.' && Ly.mergedLine('Hero', 'Back') === 'Merged Hero into Back.'
    && Ly.MERGE_EQUIPMENT_LINE === 'Nothing merges into an equipment layer. Merge it down instead, or move this layer under it.'
    && Ly.copyLayerName('Hero', [{ name: 'Hero' }]) === 'Hero copy' && Ly.copyLayerName('Hero', L) === 'Hero copy 4'
    && long.length === 64 && long.endsWith(' copy');
});

// ---- p. Layers L3, part 2: equipment layers ----
const GREEN = [0, 255, 0, 255];
const eqOpen = (frames = 2) => { fresh(frames); st().addEquipmentLayer(); };
await attempt('p1: Add equipment layer: one step, "Equipment" (then "Equipment 2"), role equipment, made active, empty on every frame', () => {
  fresh(2); const i0 = st().historyIndex;
  const ok = st().addEquipmentLayer();
  const L = st().layers;
  const one = ok && L.length === 2 && L[1].name === 'Equipment' && L[1].role === 'equipment' && st().activeLayer === 1 && st().historyIndex === i0 + 1
    && st().frames.every((f) => f.cels[1].every((v) => v === 0)) && L[1].equipment && Object.keys(L[1].equipment.offsets).length === 0;
  st().addEquipmentLayer();
  const two = st().layers[2].name === 'Equipment 2' && Ly.nextEquipmentName([{ name: 'Equipment' }, { name: 'Equipment 5' }]) === 'Equipment 6';
  return { ok: one && two, detail: { one, two, layers: st().layers.map((l) => `${l.name}:${l.role}`) } };
});
await attempt('p2: a stroke on one frame shows on every frame, as one step; the drawing holds it; the first change says the every-frame line once', () => {
  eqOpen(3); const n0 = st().equipmentNotices, i0 = st().historyIndex;
  stroke(1, 1, '#00ff00');
  const step = st().historyIndex === i0 + 1;
  const every = st().frames.every((f) => same(at(f.cels[1], 1, 1), GREEN));
  const drawing = same(at(st().layers[1].equipment.drawing, 1, 1), GREEN);
  const notice = st().equipmentNotices === n0 + 1 && st().equipmentNoticed;
  st().setActiveFrame(2); stroke(2, 1, '#00ff00');
  const once = st().equipmentNotices === n0 + 1 && same(at(st().frames[0].cels[1], 2, 1), GREEN);
  return { ok: step && every && drawing && notice && once, detail: { step, every, drawing, notice, once } };
});
await attempt('p3: a nudge moves the drawing on this frame only, as one step; Undo puts it back; Reset offset returns 0, 0; off-canvas the drawing is kept', () => {
  eqOpen(2); stroke(0, 0, '#00ff00');
  st().setActiveFrame(1);
  const i0 = st().historyIndex;
  const moved = st().nudgeEquipment(1, 0) && st().historyIndex === i0 + 1;
  const here = same(at(st().frames[1].cels[1], 1, 0), GREEN) && at(st().frames[1].cels[1], 0, 0)[3] === 0 && same(at(st().pixels, 1, 0), GREEN);
  const there = same(at(st().frames[0].cels[1], 0, 0), GREEN);
  const readout = Ly.offsetReadout(Ly.offsetOf(st().layers[1].equipment, st().frames[1].id)) === 'Offset on this frame: x 1, y 0';
  st().undo();
  const undone = Ly.offsetOf(st().layers[1].equipment, st().frames[1].id).x === 0 && same(at(st().frames[1].cels[1], 0, 0), GREEN);
  st().redo();
  const reset = st().resetEquipmentOffset() && Ly.offsetOf(st().layers[1].equipment, st().frames[1].id).x === 0 && st().resetEquipmentOffset() === false;
  let k = 0; while (st().nudgeEquipment(1, 0) && k < 20) k++;
  const stopped = k === W && st().nudgeEquipment(1, 0) === false && st().frames[1].cels[1].every((v) => v === 0);
  for (let j = 0; j < W; j++) st().nudgeEquipment(-1, 0);
  const kept = same(at(st().frames[1].cels[1], 0, 0), GREEN);
  return { ok: moved && here && there && readout && undone && reset && stopped && kept, detail: { moved, here, there, readout, undone, reset, k, stopped, kept } };
});
await attempt('p4: a stroke on a nudged frame lands in the drawing where it shows, and the other frames show it at their own offset', () => {
  eqOpen(2); st().setActiveFrame(1); st().nudgeEquipment(1, 0);
  stroke(2, 1, '#00ff00');
  const d = same(at(st().layers[1].equipment.drawing, 1, 1), GREEN);
  const f0 = same(at(st().frames[0].cels[1], 1, 1), GREEN);
  const f1 = same(at(st().frames[1].cels[1], 2, 1), GREEN);
  return { ok: d && f0 && f1, detail: { d, f0, f1 } };
});
await attempt('p5: frames: Duplicate frame copies the offset; a new frame starts at 0, 0 showing the drawing; deleting a frame drops its offset', () => {
  eqOpen(2); stroke(0, 0, '#00ff00'); st().setActiveFrame(1); st().nudgeEquipment(0, 1);
  const srcId = st().frames[1].id;
  st().duplicateFrame();
  const dupId = st().frames[2].id;
  const dup = Ly.offsetOf(st().layers[1].equipment, dupId).y === 1 && same(at(st().frames[2].cels[1], 0, 1), GREEN);
  st().addFrame();
  const newId = st().frames[st().activeFrame].id;
  const fresh0 = Ly.offsetOf(st().layers[1].equipment, newId).y === 0 && same(at(st().frames[st().activeFrame].cels[1], 0, 0), GREEN);
  st().setActiveFrame(1); st().deleteFrame();
  const dropped = !(srcId in st().layers[1].equipment.offsets) && st().frames.every((f) => f.id !== srcId);
  return { ok: dup && fresh0 && dropped, detail: { dup, fresh0, dropped } };
});
await attempt('p6: Duplicate keeps the drawing and offsets; Merge down bakes equipment into the layer below at each offset, cut at the canvas; nothing merges into equipment; equipment is never a reference', () => {
  eqOpen(2); stroke(0, 0, '#00ff00'); st().setActiveFrame(1); st().nudgeEquipment(1, 0);
  st().duplicateLayer();
  const copy = st().layers[2].role === 'equipment' && st().layers[2].name === 'Equipment copy' && Ly.offsetOf(st().layers[2].equipment, st().frames[1].id).x === 1 && same(at(st().frames[1].cels[2], 1, 0), GREEN);
  const into = st().mergeDown() === Ly.MERGE_EQUIPMENT_LINE && st().layers.length === 3;
  st().setActiveLayer(1);
  const merged = st().mergeDown() === null && st().layers.length === 2 && st().layers[0].role === 'art'
    && same(at(st().frames[0].cels[0], 0, 0), GREEN) && same(at(st().frames[1].cels[0], 1, 0), GREEN);
  const noRef = st().setLayerReference(1, true) === false && st().layers[1].role === 'equipment';
  return { ok: copy && into && merged && noRef, detail: { copy, into, merged, noRef } };
});
await attempt('p7: the document and draft carry the drawing and offsets; a round trip keeps them, the off-canvas part included', () => {
  eqOpen(2); stroke(0, 0, '#00ff00'); st().setActiveFrame(1);
  for (let j = 0; j < W; j++) st().nudgeEquipment(1, 0);
  const p = JSON.parse(JSON.stringify(st().toProject()));
  const doc = p.layers[1].drawing && p.layers[1].drawing.kind === 'memory' && p.frames[1].cels[1].offset.x === W && p.frames[0].cels[1].offset === undefined;
  const ids = P.celIds(p);
  const recs = framesForDraft(st());
  const order = ids.length === recs.length && ids[ids.length - 1] === `${st().layers[1].id}@drawing` && recs.every((r, i) => r.id === ids[i]);
  const cels = recs.map((r) => new Uint8ClampedArray(r.bytes));
  st().reset();
  const ok = st().loadProject(p, cels[0], cels) !== false;
  const back = ok && st().layers[1].role === 'equipment' && Ly.offsetOf(st().layers[1].equipment, st().frames[1].id).x === W && st().frames[1].cels[1].every((v) => v === 0);
  st().setActiveFrame(1); st().setActiveLayer(1);
  for (let j = 0; j < W; j++) st().nudgeEquipment(-1, 0);
  const kept = same(at(st().frames[1].cels[1], 0, 0), GREEN);
  return { ok: doc && order && back && kept, detail: { doc, order, ok, back, kept } };
});
await attempt('p8: validation: equipment needs a drawing, only equipment has one, an offset only on equipment cels, whole numbers in reach', () => {
  const d = v2Doc();
  const ref = { kind: 'memory', key: 'drawing:x' };
  const eqL = { ...d.layers[1], role: 'equipment', drawing: ref };
  const ok = P.validateProject({ ...d, layers: [d.layers[0], eqL], frames: d.frames.map((f) => ({ ...f, cels: [f.cels[0], { ...f.cels[1], offset: { x: 2, y: -3 } }] })) }).ok;
  const noDrawing = P.validateProject({ ...d, layers: [d.layers[0], { ...d.layers[1], role: 'equipment' }] }).ok === false;
  const artDrawing = P.validateProject({ ...d, layers: [d.layers[0], { ...d.layers[1], drawing: ref }] }).ok === false;
  const artOffset = P.validateProject({ ...d, frames: d.frames.map((f) => ({ ...f, cels: [{ ...f.cels[0], offset: { x: 1, y: 0 } }, f.cels[1]] })) }).ok === false;
  const badOffset = P.validateProject({ ...d, layers: [d.layers[0], eqL], frames: d.frames.map((f) => ({ ...f, cels: [f.cels[0], { ...f.cels[1], offset: { x: 1.5, y: 0 } }] })) }).ok === false;
  return { ok: ok && noDrawing && artDrawing && artOffset && badOffset, detail: { ok, noDrawing, artDrawing, artOffset, badOffset } };
});
await attempt('p9: Save\'s picture shows equipment at the frame\'s offset, as art', () => {
  eqOpen(2); stroke(0, 0, '#00ff00'); st().setActiveFrame(1); st().nudgeEquipment(0, 1);
  const s1 = st().getShownPixels();
  return { ok: same(at(s1, 0, 1), GREEN) && same(at(s1, 0, 0), at(st().frames[1].cels[0], 0, 0)), detail: { s1: at(s1, 0, 1) } };
});
await attempt('p10: DESIGN -047 words and wiring: the mark, the block, the nudges heard, Reset offset dimmed at 0, 0, the reference button dimmed on equipment, the editor says the every-frame line', () => {
  const words = Ly.ADD_EQUIPMENT_LABEL === 'Add equipment layer' && Ly.EQUIPMENT_MARK === 'equip' && Ly.EQUIPMENT_HINT === 'One drawing on every frame. Nudge it on this frame only.'
    && Ly.EQUIPMENT_EVERY_FRAME_LINE === 'This is an equipment layer, so this changed every frame. Undo brings it back.'
    && Ly.EQUIPMENT_OFF_CANVAS_TITLE === 'The drawing is off the canvas on this side.' && Ly.EQUIPMENT_NOT_REFERENCE_TITLE === 'Equipment layers cannot be reference layers.'
    && Ly.RESET_OFFSET_LABEL === 'Reset offset' && Ly.NUDGES.map((n) => n.heard).join('|') === 'Nudge up 1 pixel, this frame only|Nudge down 1 pixel, this frame only|Nudge left 1 pixel, this frame only|Nudge right 1 pixel, this frame only'
    && Ly.layerRowLabel({ name: 'Hat', role: 'equipment' }) === 'Hat, equipment';
  const panel = /l\.role === 'equipment' \? EQUIPMENT_MARK/.test(panelL3) && /\{eq && \(\s*<div data-equipment-block=""/.test(panelL3)
    && /aria-label=\{n\.heard\} title=\{stopped \? EQUIPMENT_OFF_CANVAS_TITLE : n\.label\}/.test(panelL3)
    && /aria-disabled=\{\(off\.x === 0 && off\.y === 0\) \|\| undefined\} aria-label=\{RESET_OFFSET_LABEL\}/.test(panelL3)
    && /held: isEquipment, title: isEquipment \? EQUIPMENT_NOT_REFERENCE_TITLE : undefined/.test(panelL3);
  const notice = /useEditorStore\.subscribe\(\(st\) => st\.equipmentNotices, \(n\) => \{\s*if \(n > 0\) say\(EQUIPMENT_EVERY_FRAME_LINE, 5000\);/.test(body);
  return { ok: words && panel && notice, detail: { words, panel, notice } };
});

await attempt('p11: the nudge stops once the drawing is wholly off the canvas on that side, with its content, not at the reach', () => {
  eqOpen(2); stroke(2, 0, '#00ff00'); st().setActiveFrame(1);
  let k = 0; while (st().nudgeEquipment(1, 0) && k < 20) k++;
  const right = k === W - 2;
  const titled = Ly.nudgeStopped(st().layers[1].equipment, st().frames[1].id, W, H, 1, 0) && !Ly.nudgeStopped(st().layers[1].equipment, st().frames[1].id, W, H, -1, 0);
  return { ok: right && titled, detail: { k, right, titled } };
});
await attempt('p12: when several frames changed in one step, the drawing comes from the frame showing', () => {
  const size = W * H * 4;
  const eqL = { id: 'e', name: 'Equipment', visible: true, locked: false, role: 'equipment', equipment: { drawing: new Uint8ClampedArray(size), offsets: {} } };
  const blank = new Uint8ClampedArray(size);
  const prev = [{ id: 'a', durationMs: 100, pixels: blank, cels: [blank] }, { id: 'b', durationMs: 100, pixels: blank, cels: [blank] }];
  const ca = px(RED), cb = px(BLUE);
  const next = [{ ...prev[0], pixels: ca, cels: [ca] }, { ...prev[1], pixels: cb, cels: [cb] }];
  const r = Ly.syncEquipment(prev, [eqL], next, [eqL], W, H, 1, 0);
  return { ok: same(at(r.layers[0].equipment.drawing, 0, 0), BLUE) && same(at(r.frames[0].cels[0], 0, 0), BLUE) && r.drawingChanged, detail: { d: at(r.layers[0].equipment.drawing, 0, 0) } };
});
await attempt('q1 (REV-L1, AUDIT r1 L1): Apply to a copy with a hidden or reference layer drawn on says its line instead of writing copies equal to the frames; a locked layer copies', () => {
  const wired = /const blocked = copyRefusal\(st\.layers\[st\.activeLayer\]\);\s*if \(blocked\) \{ setCopyLine\(blocked\); return; \}\s*const r = st\.remapCopies/.test(read('src/components/sprites/EditorRemapColors.tsx'));
  const base = { id: 'a', name: 'A', visible: true, locked: false, role: 'art' };
  const lines = Ly.copyRefusal({ ...base, visible: false }) === Ly.HIDDEN_LAYER_LINE && Ly.copyRefusal({ ...base, role: 'reference' }) === Ly.REFERENCE_DRAW_LINE
    && Ly.copyRefusal({ ...base, locked: true }) === null && Ly.copyRefusal(base) === null && Ly.copyRefusal({ ...base, locked: true, visible: false }) === Ly.HIDDEN_LAYER_LINE;
  return { ok: wired && lines, detail: { wired, lines } };
});

// ---- r. Layers L3, AUDIT round 1 fixes ----
const drawingOf = (k = 1) => st().layers[k].equipment.drawing;
const shown = (buf) => { let n = 0; for (let i = 3; i < buf.length; i += 4) if (buf[i] > 0) n++; return n; };
const nudgedBars = () => { eqOpen(3); stroke(2, 0, '#00ff00'); stroke(3, 0, '#00ff00'); st().setActiveFrame(1); st().nudgeEquipment(1, 0); };
const reopen = () => {
  const p = JSON.parse(JSON.stringify(st().toProject()));
  const cels = framesForDraft(st()).map((r) => new Uint8ClampedArray(r.bytes));
  st().reset();
  return st().loadProject(p, cels[0], cels) !== false;
};
await attempt('r1 (H1): Flip on a nudged frame flips the whole drawing, one step; every frame shows it at its offset; Undo puts it back', () => {
  nudgedBars(); const i0 = st().historyIndex; const before = new Uint8ClampedArray(drawingOf());
  st().flipHorizontal();
  const d = drawingOf();
  const whole = shown(d) === 2 && same(at(d, 0, 0), GREEN) && same(at(d, 1, 0), GREEN) && at(d, 2, 0)[3] === 0 && at(d, 3, 0)[3] === 0;
  const frames = same(at(st().frames[0].cels[1], 1, 0), GREEN) && same(at(st().frames[1].cels[1], 2, 0), GREEN) && same(at(st().frames[1].cels[1], 1, 0), GREEN) && at(st().frames[1].cels[1], 0, 0)[3] === 0;
  const step = st().historyIndex === i0 + 1;
  st().undo();
  const back = same(Array.from(drawingOf()), Array.from(before));
  return { ok: whole && frames && step && back, detail: { whole, frames, step, back } };
});
await attempt('r2 (H1): Replace on a nudged frame, this frame or all frames, covers the whole drawing and counts it once; frames are where it shows; the plan says the same', () => {
  nudgedBars();
  const plan = st().replacePlan({ from: [0, 255, 0], tolerance: 0, scope: 'frame' });
  const r = st().replaceColor({ from: [0, 255, 0], to: [0, 0, 255], tolerance: 0, scope: 'frame' });
  const d = drawingOf();
  const allBlue = same(at(d, 2, 0), [0, 0, 255, 255]) && same(at(d, 3, 0), [0, 0, 255, 255]);
  nudgedBars();
  const r2 = st().replaceColor({ from: [0, 255, 0], to: [0, 0, 255], tolerance: 0, scope: 'all' });
  const once = r.pixels === 2 && r.frames === 3 && r2.pixels === 2 && r2.frames === 3 && plan.pixels === 2 && plan.frames === 3;
  // A pixel only at x 3: off the canvas on frame 2 (at x 1), so it shows on two frames.
  eqOpen(3); stroke(3, 0, '#00ff00'); st().setActiveFrame(1); st().nudgeEquipment(1, 0);
  const r3 = st().replaceColor({ from: [0, 255, 0], to: [0, 0, 255], tolerance: 0, scope: 'all' });
  const two = r3.pixels === 1 && r3.frames === 2 && same(at(drawingOf(), 3, 0), [0, 0, 255, 255]);
  return { ok: allBlue && once && two, detail: { r, r2, r3, plan: { pixels: plan.pixels, frames: plan.frames }, allBlue } };
});
await attempt('r3 (H1): Remap on a nudged frame covers the whole drawing once; its colors and plan are the drawing\'s', () => {
  eqOpen(3); stroke(2, 0); stroke(3, 0); st().setActiveFrame(1); st().nudgeEquipment(1, 0);
  const colors = st().remapColorsIn('frame');
  const plan = st().remapPlan({ mapping: toGreen(), scope: 'frame' });
  const r = st().remapColors({ mapping: toGreen(), scope: 'frame' });
  const d = drawingOf();
  const ok = colors.length === 1 && colors[0].count === 2 && plan.pixels === 2 && r.pixels === 2 && r.frames === 3 && same(at(d, 3, 0), GREEN) && same(at(d, 2, 0), GREEN);
  return { ok, detail: { colors, plan: plan.pixels, r } };
});
await attempt('r4 (H1): Select all then Delete on a nudged frame clears the whole drawing, one step, counting what it held', () => {
  nudgedBars(); const i0 = st().historyIndex;
  st().setSelection(new Uint8Array(W * H).fill(1));
  const n = st().deleteSelection();
  const ok = n === 2 && shown(drawingOf()) === 0 && st().historyIndex === i0 + 1 && st().frames.every((f) => shown(f.cels[1]) === 0);
  return { ok, detail: { n, left: shown(drawingOf()) } };
});
await attempt('r5 (H1, M1): Fill on a nudged frame floods the drawing past this frame\'s edge; a press where the drawing does not reach changes nothing and says so', () => {
  eqOpen(2); st().setActiveFrame(1); st().nudgeEquipment(1, 0);
  const l0 = st().equipmentLost, i0 = st().historyIndex;
  const none = st().fillAt(0, 1, '#00ff00', { tolerance: 0, diagonals: false }) === 0 && st().historyIndex === i0 && st().equipmentLost === l0 + 1;
  const n = st().fillAt(2, 1, '#00ff00', { tolerance: 0, diagonals: false });
  const ok = n === W * H && shown(drawingOf()) === W * H && shown(st().frames[0].cels[1]) === W * H && shown(st().frames[1].cels[1]) === (W - 1) * H;
  const erased = st().eraseArea(0, 1, 0) === 0 && st().equipmentLost === l0 + 2;
  return { ok: none && ok && erased, detail: { none, n, ok, erased } };
});
await attempt('r6 (M1): a stroke where the drawing does not reach draws nothing, adds no step and says so; a stroke into it stops at the drawing\'s edge', () => {
  eqOpen(2); st().setActiveFrame(1); st().nudgeEquipment(1, 0);
  const l0 = st().equipmentLost, i0 = st().historyIndex;
  stroke(0, 1, '#00ff00');
  const none = st().historyIndex === i0 && st().equipmentLost === l0 + 1 && shown(st().pixels) === 0 && shown(drawingOf()) === 0;
  st().beginStroke(); st().paintLine(0, 1, 2, 1, '#00ff00'); const live = at(st().pixels, 0, 1)[3] === 0; st().endStroke();
  const cut = st().historyIndex === i0 + 1 && st().equipmentLost === l0 + 2 && shown(drawingOf()) === 2 && same(at(drawingOf(), 0, 1), GREEN) && same(at(drawingOf(), 1, 1), GREEN);
  return { ok: none && live && cut, detail: { none, live, cut } };
});
await attempt('r7 (M1, DESIGN -075): a piece dropped wholly where the drawing does not reach moves nothing, adds no step and goes back; part of one is cut and counted apart', () => {
  eqOpen(2); stroke(0, 0, '#00ff00'); st().setActiveFrame(1); st().nudgeEquipment(1, 0);
  const l0 = st().equipmentLost, i0 = st().historyIndex;
  const sel = new Uint8Array(W * H); sel[1] = 1;
  st().setSelection(sel); st().liftSelection(false); st().moveFloatingTo(0, 0);
  const r = st().putDownSelection();
  const none = r.moved === 0 && r.changed === false && r.offDrawing === 1 && st().historyIndex === i0 && st().equipmentLost === l0
    && same(at(drawingOf(), 0, 0), GREEN) && same(at(st().pixels, 1, 0), GREEN) && !st().floating;
  eqOpen(2); stroke(0, 0, '#00ff00'); stroke(1, 0, '#00ff00'); st().setActiveFrame(1); st().nudgeEquipment(1, 0);
  const l1 = st().equipmentLost, i1 = st().historyIndex;
  const sel2 = new Uint8Array(W * H); sel2[1] = 1; sel2[2] = 1;
  st().setSelection(sel2); st().liftSelection(false); st().moveFloatingTo(0, 0);
  const r2 = st().putDownSelection();
  const part = r2.moved === 1 && r2.offDrawing === 1 && r2.changed && st().historyIndex === i1 + 1 && st().equipmentLost === l1
    && shown(drawingOf()) === 1 && same(at(drawingOf(), 0, 0), GREEN);
  const words = Ly.equipmentMovedLine(6, 3) === 'Moved 6 pixels. 3 fell outside the equipment drawing.' && Ly.equipmentMovedLine(1, 1) === 'Moved 1 pixel. 1 fell outside the equipment drawing.'
    && Ly.EQUIPMENT_NOTHING_MOVED_LINE === 'Nothing moved: the spot is outside the equipment drawing on this frame.'
    && Ly.EQUIPMENT_OFF_DRAWING_LINE === 'The equipment drawing does not reach this spot on this frame. Nudge it back, or draw here on another frame.';
  const wired = /if \(r\.offDrawing && !r\.changed\) say\(EQUIPMENT_NOTHING_MOVED_LINE\);\s*else if \(r\.offDrawing && r\.moved > 0\) say\(equipmentMovedLine\(r\.moved, r\.offDrawing\)\);\s*else if \(r\.changed && r\.moved > 0\) say\(movedLine\(r\.moved\)\);/.test(read('src/components/sprites/PixelEditorBody.tsx'))
    && /useEditorStore\.subscribe\(\(st\) => st\.equipmentLost, \(n\) => \{\s*if \(n > 0\) say\(EQUIPMENT_OFF_DRAWING_LINE, 5000\);/.test(read('src/components/sprites/PixelEditorBody.tsx'));
  return { ok: none && part && words && wired, detail: { r, r2, none, part, words, wired } };
});
await attempt('r8 (M2, L3): Revert with equipment alone goes back to the drawing as opened and this frame\'s offset; the other frames keep theirs', () => {
  eqOpen(3); stroke(1, 1, '#00ff00'); st().setActiveFrame(2); st().nudgeEquipment(0, 1);
  st().deleteLayer(0);
  const lone = st().layers.length === 1 && st().layers[0].role === 'equipment';
  const opened = reopen();
  const d0 = new Uint8ClampedArray(drawingOf(0));
  st().setActiveFrame(0);
  for (let j = 0; j < 3; j++) st().nudgeEquipment(1, 0);
  st().setActiveFrame(1); st().nudgeEquipment(-1, 0);
  st().setActiveFrame(0);
  const why = st().revertToOriginal();
  const eq = st().layers[0].equipment;
  const ok = why === null && same(Array.from(drawingOf(0)), Array.from(d0)) && Ly.offsetOf(eq, 'f0').x === 0 && Ly.offsetOf(eq, 'f1').x === -1 && Ly.offsetOf(eq, 'f2').y === 1
    && same(at(st().frames[0].cels[0], 1, 1), GREEN) && same(at(st().frames[1].cels[0], 0, 1), GREEN);
  return { ok: lone && opened && ok, detail: { lone, opened, why, offsets: eq.offsets } };
});
await attempt('r9 (M3): history keeps older entries without equipment cels; Undo and Redo bring them back equal; nothing in place is shared wrongly', () => {
  eqOpen(3); st().setActiveFrame(1); st().nudgeEquipment(1, 0); st().setActiveFrame(0);
  stroke(0, 0, '#00ff00'); stroke(1, 0, '#00ff00'); stroke(2, 0, '#00ff00');
  const docs = st().historyDocs, last = docs.length - 1;
  const withEq = docs.slice(0, last).filter((d) => d.layers.some((l) => l.role === 'equipment'));
  const lean = withEq.length >= 4 && withEq.every((d) => d.lean === true && d.frames.every((f) => f.cels[1].length === 0)) && !docs[last].lean;
  const now = st().frames.map((f) => Array.from(f.cels[1]));
  st().undo();
  const undone = shown(drawingOf()) === 2 && st().frames.every((f) => f.cels[1].length === W * H * 4) && at(st().frames[1].cels[1], 3, 0)[3] === 0 && same(at(st().frames[1].cels[1], 2, 0), GREEN);
  const shared = st().frames[0].cels[1] === st().frames[2].cels[1];
  st().redo();
  const redone = st().frames.every((f, i) => same(Array.from(f.cels[1]), now[i]));
  return { ok: lean && undone && shared && redone, detail: { lean, undone, shared, redone } };
});
await attempt('r10 (M3): a fold that changes no byte keeps the drawing and the other frames\' cels', () => {
  eqOpen(3); stroke(1, 1, '#00ff00');
  st().setActiveFrame(1); st().nudgeEquipment(1, 0); st().setActiveFrame(2); st().nudgeEquipment(1, 0); st().setActiveFrame(0);
  const d = drawingOf(), c2 = st().frames[2].cels[1];
  stroke(1, 1, '#00ff00');
  const r = Ly.syncEquipment(st().frames, st().layers, st().frames.map((f, i) => (i === 0 ? { ...f, cels: [f.cels[0], new Uint8ClampedArray(f.cels[1])] } : f)), st().layers, W, H, 0, 1);
  const ok = drawingOf() === d && st().frames[2].cels[1] === c2 && r.layers[1].equipment.drawing === d && r.frames[2].cels[1] === c2 && !r.drawingChanged && r.lost === 0;
  return { ok, detail: { sameDrawing: drawingOf() === d, sameCel: st().frames[2].cels[1] === c2 } };
});
await attempt('r11 (L2 as DESIGN -075, L4): the every-frame line is said once per page load, not again on the next open; a draft written mid-lift on equipment keeps the lifted piece', () => {
  eqOpen(2); stroke(0, 0, '#00ff00');
  const n1 = st().equipmentNotices;
  st().loadFrames([{ id: 'a', durationMs: 100, pixels: px(RED) }, { id: 'b', durationMs: 100, pixels: px(RED) }], W, H);
  const cleared = st().equipmentNoticed === true;
  st().addEquipmentLayer(); stroke(1, 1, '#00ff00');
  const again = st().equipmentNotices === n1;
  const sel = new Uint8Array(W * H); sel[1 * W + 1] = 1;
  st().setSelection(sel); st().liftSelection(false); st().moveFloatingTo(3, 2);
  const recs = framesForDraft(st());
  const dr = recs[recs.length - 1].bytes;
  const kept = same(at(dr, 3, 2), GREEN) && at(dr, 1, 1)[3] === 0;
  return { ok: cleared && again && kept, detail: { cleared, again, kept } };
});
await attempt('r12 (L9, L11, L14): copy names never split a character and count past 999; Duplicate copies the drawing; a far offset can come back; Merge down in a stroke says nothing', () => {
  const emoji = 'a'.repeat(62) + '\u{1F600}';
  const cut = Ly.copyLayerName(emoji);
  const lone = !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(cut) && cut.endsWith(' copy') && cut.length <= 64;
  const big = Ly.copyLayerName('A', [{ name: 'A copy' }, { name: 'A copy 999' }]) === 'A copy 1000' && Ly.copyLayerName('A', [{ name: 'A copy' }, { name: 'A copy 1000' }]) === 'A copy 1001';
  eqOpen(2); stroke(0, 0, '#00ff00'); st().duplicateLayer();
  const own = st().layers[2].equipment.drawing !== st().layers[1].equipment.drawing && same(Array.from(st().layers[2].equipment.drawing), Array.from(st().layers[1].equipment.drawing));
  const far = { drawing: new Uint8ClampedArray(SIZE), offsets: { f0: { x: 8000, y: 0 } } };
  const back = !Ly.nudgeStopped(far, 'f0', W, H, -1, 0) && Ly.nudgeStopped(far, 'f0', W, H, 1, 0);
  st().beginStroke(); const quiet = st().mergeDown() === ''; st().endStroke();
  return { ok: lone && big && own && back && quiet, detail: { lone, big, own, back, quiet } };
});
await attempt('r13 (L10): a layer merged into Generated stays art after Reference layer on and off; Generated turned on and off is Generated again', () => {
  openGen(); st().addLayer(); st().setActiveLayer(1); st().mergeDown();
  const art = st().layers[0].role === 'art';
  st().setLayerReference(0, true); st().setLayerReference(0, false);
  const stays = st().layers[0].role === 'art';
  openGen(); st().setLayerReference(0, true); const ref = st().layers[0].role === 'reference';
  st().setLayerReference(0, false);
  const gen = st().layers[0].role === 'generated' && st().layers[0].refFrom === undefined;
  return { ok: art && stays && ref && gen, detail: { art, stays, ref, gen } };
});
await attempt('r14 (L13): Merge down\'s refusal order and both locks; offsets past the reach or with extra keys are refused', () => {
  const L = (o) => ({ id: Math.random().toString(36), name: 'x', visible: true, locked: false, role: 'art', ...o });
  const order = Ly.mergeDownRefusal([L({ visible: false }), L({ locked: true })], 1) === Ly.MERGE_LOCKED_LINE
    && Ly.mergeDownRefusal([L(), L({ locked: true })], 1) === Ly.MERGE_LOCKED_LINE
    && Ly.mergeDownRefusal([L({ locked: true }), L()], 1) === Ly.MERGE_LOCKED_LINE
    && Ly.mergeDownRefusal([L({ role: 'equipment' }), L({ role: 'reference' })], 1) === Ly.MERGE_REFERENCE_LINE
    && Ly.mergeDownRefusal([L({ role: 'reference' }), L({ visible: false })], 1) === Ly.MERGE_HIDDEN_LINE;
  eqOpen(2); stroke(0, 0, '#00ff00'); st().setActiveFrame(1); st().nudgeEquipment(1, 0);
  const p = JSON.parse(JSON.stringify(st().toProject()));
  const okDoc = P.validateProject(p).ok;
  const far = JSON.parse(JSON.stringify(p)); far.frames[1].cels[1].offset = { x: 8193, y: 0 };
  const extra = JSON.parse(JSON.stringify(p)); extra.frames[1].cels[1].offset = { x: 1, y: 0, z: 1 };
  const reach = JSON.parse(JSON.stringify(p)); reach.frames[1].cels[1].offset = { x: 8192, y: -8192 };
  const valid = okDoc && !P.validateProject(far).ok && !P.validateProject(extra).ok && P.validateProject(reach).ok;
  return { ok: order && valid, detail: { order, okDoc, valid } };
});

await attempt('r15: a stroke on a nudged frame folds back what shows and keeps the part of the drawing off the canvas there', () => {
  eqOpen(2); stroke(3, 0, '#00ff00'); st().setActiveFrame(1); st().nudgeEquipment(1, 0);
  stroke(1, 2, '#00ff00');
  const d = drawingOf();
  const ok = same(at(d, 3, 0), GREEN) && same(at(d, 0, 2), GREEN) && shown(d) === 2 && same(at(st().frames[0].cels[1], 3, 0), GREEN) && same(at(st().frames[0].cels[1], 0, 2), GREEN);
  return { ok, detail: { n: shown(d) } };
});
await attempt('r16 (M1): a whole-picture change that only puts pixels where the drawing does not reach adds no step, says so, and puts the pixels back', () => {
  eqOpen(2); st().setActiveFrame(1); st().nudgeEquipment(1, 0);
  const l0 = st().equipmentLost, i0 = st().historyIndex;
  const next = new Uint8ClampedArray(st().pixels); next.set([0, 255, 0, 255], (1 * W + 0) * 4);
  st().commitWhole(next);
  const ok = st().historyIndex === i0 && st().equipmentLost === l0 + 1 && st().equipmentLostLast === 1 && shown(st().pixels) === 0 && shown(drawingOf()) === 0;
  return { ok, detail: { steps: st().historyIndex - i0, lost: st().equipmentLostLast } };
});

await attempt('r17 (M2): a change to an equipment drawing that shows on no frame still counts as a change to keep', () => {
  fresh(1); st().addEquipmentLayer(); stroke(0, 0, '#00ff00');
  for (let j = 0; j < W + 2; j++) st().nudgeEquipment(1, 0);
  st().deleteLayer(0);
  const opened = reopen();
  const quiet = !selectHasPixelChanges(st());
  const r = st().replaceColor({ from: [0, 255, 0], to: [0, 0, 255], tolerance: 0, scope: 'all' });
  const ok = opened && quiet && r.pixels === 1 && r.frames === 0 && shown(st().pixels) === 0 && selectHasPixelChanges(st());
  return { ok, detail: { opened, quiet, r, changed: selectHasPixelChanges(st()) } };
});

// ---- s. AUDIT main sweep M1: Remap colors with an empty layer active ----
await attempt('s1 (sweep M1, DESIGN -125): with an empty layer active, Remap says the colors are on another layer; only on a reference, it says Remap does not change them; a layer with colors, or one layer, says nothing', () => {
  fresh(2); stroke(1, 1, '#0000ff'); st().addLayer();
  const other = st().remapColorsIn('all').length === 0 && st().remapElsewhere('all') === 'other' && st().remapElsewhere('frame') === 'other';
  st().setLayerVisible(0, false);
  const hidden = st().remapElsewhere('all') === null;
  st().setLayerVisible(0, true); st().setLayerReference(0, true);
  const ref = st().remapElsewhere('all') === 'reference';
  st().setLayerReference(0, false); stroke(0, 0, '#00ff00');
  const own = st().remapElsewhere('all') === null;
  fresh(1);
  const one = st().remapElsewhere('frame') === null;
  eqOpen(2); st().setActiveLayer(0); st().setActiveLayer(1); stroke(0, 0, '#00ff00');
  const eqOwn = st().remapElsewhere('all') === null;
  const words = Ly.REMAP_OTHER_LAYER_LINE === 'This layer has nothing to remap in these frames. The colors you see are on another layer. Choose that layer in Layers to remap them.'
    && Ly.REMAP_REFERENCE_ONLY_LINE === 'This layer has nothing to remap in these frames. The colors you see are on a reference layer, which Remap does not change.';
  const src = read('src/components/sprites/EditorRemapColors.tsx');
  const wired = /return colors\.length === 0 \? useEditorStore\.getState\(\)\.remapElsewhere\(effectiveScope\) : null;/.test(src)
    && /\{elsewhere && <p role="status" data-remap-elsewhere=\{elsewhere\}[^>]*>\{elsewhere === 'reference' \? REMAP_REFERENCE_ONLY_LINE : REMAP_OTHER_LAYER_LINE\}<\/p>\}/.test(src);
  return { ok: other && hidden && ref && own && one && eqOwn && words && wired, detail: { other, hidden, ref, own, one, eqOwn, words, wired } };
});

await attempt('s2 (REV-L1, REV 2026-12-22-173): Remap\'s line follows its scope: "This frame" on a frame where the layer drawn on is empty says the colors are on another layer, while "All frames", where it holds a color on another frame, says nothing', () => {
  // Layer 0 has blue on both frames; layer 1, drawn on, has red on frame 2 only.
  fresh(2); stroke(1, 1, '#0000ff'); st().setActiveFrame(1); stroke(1, 1, '#0000ff');
  st().addLayer(); stroke(2, 2, '#ff0000');
  st().setActiveFrame(0);
  const frame = st().remapElsewhere('frame') === 'other' && st().remapColorsIn('frame').length === 0;
  const all = st().remapElsewhere('all') === null && st().remapColorsIn('all').length === 1;
  st().setActiveFrame(1);
  const own = st().remapElsewhere('frame') === null;
  return { ok: frame && all && own, detail: { frame, all, own, f: st().remapElsewhere('frame'), a: st().remapElsewhere('all') } };
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
