// "Erase area" on every frame (DESIGN design/point-to-clean.md, HQ
// 2026-12-27-057): the rule, on the repository's own art and made-up
// patches only. Run: node scripts/erase-every-frame-test.mjs
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.erase-every-frame-test');
await build({
  entryPoints: { every: path.join(ROOT, 'src/lib/eraseEveryFrame.ts'), oc: path.join(ROOT, 'src/lib/outlineClean.ts') },
  bundle: true, format: 'esm', platform: 'node', outdir: OUT, outExtension: { '.js': '.mjs' }, logLevel: 'silent',
  tsconfig: path.join(ROOT, 'tsconfig.json'),
});
const E = await import(pathToFileURL(path.join(OUT, 'every.mjs')).href);
const O = await import(pathToFileURL(path.join(OUT, 'oc.mjs')).href);

let failed = 0;
function check(name, ok, note) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || note === undefined ? '' : ` (${JSON.stringify(note).slice(0, 400)})`}`);
  if (!ok) failed++;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Decodes an 8-bit RGBA, non-interlaced PNG (the repo's strips are). */
function readPng(file) {
  const b = fs.readFileSync(path.join(ROOT, file));
  let p = 8, width = 0, height = 0;
  const idat = [];
  while (p < b.length) {
    const len = b.readUInt32BE(p), type = b.toString('latin1', p + 4, p + 8), body = b.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') { width = body.readUInt32BE(0); height = body.readUInt32BE(4); } else if (type === 'IDAT') idat.push(body);
    p += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat)), stride = width * 4, data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)], row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? data[y * stride + x - 4] : 0, up = y ? data[(y - 1) * stride + x] : 0, ul = y && x >= 4 ? data[(y - 1) * stride + x - 4] : 0;
      let v = row[x];
      if (f === 1) v += a; else if (f === 2) v += up; else if (f === 3) v += (a + up) >> 1;
      else if (f === 4) { const pp = a + up - ul, pa = Math.abs(pp - a), pb = Math.abs(pp - up), pc = Math.abs(pp - ul); v += pa <= pb && pa <= pc ? a : pb <= pc ? up : ul; }
      data[y * stride + x] = v & 255;
    }
  }
  return { width, height, data };
}
function cut(img, cols, rows) {
  const fw = img.width / cols, fh = img.height / rows, out = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const d = new Uint8ClampedArray(fw * fh * 4);
    for (let y = 0; y < fh; y++) d.set(img.data.subarray(((r * fh + y) * img.width + c * fw) * 4, ((r * fh + y) * img.width + c * fw + fw) * 4), y * fw * 4);
    out.push(d);
  }
  return out;
}
const W = 64, H = 64;
const hero = cut(readPng('public/hero-wizard-walk.png'), 4, 4);
const copy = (d) => new Uint8ClampedArray(d);
const at = (d, x, y) => Array.from(d.subarray((y * W + x) * 4, (y * W + x) * 4 + 4));
/** A made-up patch of near-white, w x h, at (x, y): left-over background, as on run 02. */
function patch(d, x, y, w = 4, h = 4, rgb = [250, 250, 250]) { const g = copy(d); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) g.set([...rgb, 255], ((y + j) * W + x + i) * 4); return g; }
const T = O.ERASE_AREA_DEFAULT;

// The spot: (2, 2), a corner every hero frame leaves clear.
check('0: the spot (2, 2) is clear on every hero frame', hero.every((d) => at(d, 2, 2)[3] === 0));

// ── 1. A patch on frames 5 to 8, pointed at on frame 5 ──
const run02like = hero.map((d, i) => (i >= 4 && i <= 7 ? patch(d, 1, 1) : d));
const p1 = E.planEveryFrame(run02like, W, H, 4, 2, 2, T);
check('1a: the picked run is the patch (16 px)', p1.picked.count === 16, p1.picked);
check('1b: frames 5 to 8 are marked, 16 px each; the rest have nothing at that spot', same(p1.frames.map((f) => f.count), hero.map((_, i) => (i >= 4 && i <= 7 ? 16 : 0))) && same(p1.frames.map((f) => f.skip), hero.map((_, i) => (i >= 4 && i <= 7 ? null : 'empty'))), p1.frames.map((f) => [f.count, f.skip]));
check('1c: the plan counts 4 frames and 64 pixels', same(p1.total, { frames: 4, pixels: 64 }), p1.total);
const out1 = E.applyEveryFrame(run02like, p1);
check('1d: after: the patch is gone from frames 5 to 8, and every other pixel is as it was', out1.every((d, i) => same(Array.from(d), Array.from(hero[i]))));
check('1e: the frames given are not changed in place', same(at(run02like[4], 2, 2), [250, 250, 250, 255]));

// ── 2. Our wizard's beard: a patch that touches it on one frame ──
// On frame 7 the patch is drawn against the beard, so the run there is the patch and the beard together.
function beardSpot(d) { for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const [r, g, b, a] = at(d, x, y); if (a && r > 230 && g > 220 && b > 220 && O.floodRegion(d, W, H, x, y, T).count >= 20) return { x, y }; } return null; }
const bs = beardSpot(hero[6]);
check('2a: frame 7 has a beard run of 20 px or more at the default tolerance', !!bs, bs);
// The patch on frames 5, 6 and 8 sits at the beard's spot shifted into clear space; on frame 7 it touches the beard.
const beardRun = O.floodRegion(hero[6], W, H, bs.x, bs.y, T);
const left = (() => { for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) if (beardRun.mask[y * W + x]) return { x, y }; return null; })();
const px = left.x - 4, py = left.y - 1;
const touching = hero.map((d, i) => (i >= 4 && i <= 7 ? patch(d, px, py, 4, 3) : d));
// On frames 5, 6 and 8 the beard is not at that spot: clear the figure there so the patch stands alone.
const alone = (d) => { const g = copy(d); for (let y = py - 1; y <= py + 3; y++) for (let x = px - 1; x <= px + 4; x++) if (x >= 0 && y >= 0 && x < W && y < H) { const i = (y * W + x) * 4; if (!(x >= px && x < px + 4 && y >= py && y < py + 3)) g[i + 3] = 0; } return g; };
const beardSet = touching.map((d, i) => (i === 4 || i === 5 || i === 7 ? alone(d) : d));
const p2 = E.planEveryFrame(beardSet, W, H, 4, px, py, T);
check('2b: pointed at on frame 5, the patch alone is the picked run (12 px)', p2.picked.count === 12, p2.picked);
check('2c: frame 7, where the patch touches the beard, is skipped as "something bigger"', p2.frames[6].skip === 'bigger' && p2.frames[6].count === 0, p2.frames[6]);
const out2 = E.applyEveryFrame(beardSet, p2);
check('2d: after: the beard on frame 7 is not eaten (frame 7 unchanged); frames 5, 6 and 8 lost their patch', same(Array.from(out2[6]), Array.from(beardSet[6])) && [4, 5, 7].every((i) => at(out2[i], px, py)[3] === 0));

// ── 3. The same spot in another color ──
const recolored = run02like.map((d, i) => (i === 6 ? patch(hero[6], 1, 1, 4, 4, [40, 60, 160]) : d));
const p3 = E.planEveryFrame(recolored, W, H, 4, 2, 2, T);
check('3a: frame 7, where the spot is blue art, is skipped as "another color"', p3.frames[6].skip === 'color' && p3.frames[6].count === 0, p3.frames[6]);

// ── 4. The whole figure ──
const silhouette = new Uint8ClampedArray(W * H * 4); for (let y = 20; y < 40; y++) for (let x = 20; x < 30; x++) silhouette.set([250, 250, 250, 255], (y * W + x) * 4);
const blob = new Uint8ClampedArray(W * H * 4); for (let y = 20; y < 30; y++) for (let x = 20; x < 30; x++) blob.set([250, 250, 250, 255], (y * W + x) * 4);
// Other art on the frame showing, so the picked run is not all there is (REV-EF-M1: then the test is off; 4d).
const blobAndMore = new Uint8ClampedArray(blob); for (let y = 50; y < 52; y++) for (let x = 50; x < 52; x++) blobAndMore.set([10, 10, 10, 255], (y * W + x) * 4);
const p4 = E.planEveryFrame([blobAndMore, silhouette], W, H, 0, 22, 22, T);
check('4a: a run no more than twice the picked one, but the whole figure there, is skipped as "something bigger"', p4.picked.count === 100 && p4.frames[1].skip === 'bigger', [p4.picked, p4.frames[1]]);
const twice = new Uint8ClampedArray(silhouette); for (let y = 50; y < 52; y++) for (let x = 50; x < 52; x++) twice.set([10, 10, 10, 255], (y * W + x) * 4);
const p4b = E.planEveryFrame([blob, twice], W, H, 0, 22, 22, T);
check('4b: the same run with other art on that frame, at exactly twice the picked run, is erased', p4b.frames[1].skip === null && p4b.frames[1].count === 200, p4b.frames[1]);
const more = new Uint8ClampedArray(twice); more.set([250, 250, 250, 255], (40 * W + 20) * 4);
check('4c: one pixel over twice is skipped', E.planEveryFrame([blob, more], W, H, 0, 22, 22, T).frames[1].skip === 'bigger');
// REV 2026-12-27-097 REV-EF-M1: the frame showing is never held to the whole-figure test, so where the picked run is all that is drawn there, the other frames are not either.
const p4d = E.planEveryFrame([blob, silhouette], W, H, 0, 22, 22, T);
check('4d: REV-EF-M1: the picked run is everything drawn on the frame showing: a whole-figure run within twice on another frame is erased too', p4d.frames[1].skip === null && p4d.frames[1].count === 200, p4d.frames[1]);
const solo = (rgb) => Array.from({ length: 6 }, (_, i) => (i >= 1 && i <= 4 ? patch(new Uint8ClampedArray(W * H * 4), 1, 1, 4, 4, rgb) : new Uint8ClampedArray(W * H * 4)));
const p4e = E.planEveryFrame(solo([248, 250, 250]), W, H, 1, 2, 2, T);
check('4e: REV-EF-M1: a patch alone on frames 2 to 5, pointed at on frame 2: all four marked, frames 1 and 6 "empty"', same(p4e.frames.map((f) => f.count), [0, 16, 16, 16, 16, 0]) && p4e.frames[0].skip === 'empty' && p4e.frames[5].skip === 'empty', p4e.frames.map((f) => [f.count, f.skip]));
// REV-EF-L4: the fill's other keys.
for (const [name, rgb] of [['green', [0, 255, 0]], ['blue', [0, 0, 255]]]) {
  const set = hero.map((d, i) => (i >= 4 && i <= 7 ? patch(d, 1, 1, 4, 4, rgb) : d));
  const pk = E.planEveryFrame(set, W, H, 4, 2, 2, T);
  check(`4f-${name}: a ${name} patch on frames 5 to 8 beside the figure goes on all four`, same(pk.total, { frames: 4, pixels: 64 }) && pk.frames.slice(4, 8).every((f) => f.skip === null), pk.total);
}
const gb = hero.map((d, i) => (i >= 4 && i <= 7 ? patch(d, 1, 1, 4, 4, i === 6 ? [0, 0, 255] : [0, 255, 0]) : d));
check('4g: green picked, blue at the spot on frame 7: "another color"', E.planEveryFrame(gb, W, H, 4, 2, 2, T).frames[6].skip === 'color');
// DESIGN 2026-12-27-100: the plan says when it takes everything drawn on the layer, for the count line.
const soloPlus = solo([248, 250, 250]).map((d, i) => (i === 3 ? patch(d, 40, 40, 2, 2, [10, 10, 10]) : d));
check('4h: "everything": a patch alone on its layer, and a one-color blob and figure, yes; a patch beside the figure, the beard\'s set, a frame that also has other art, or nothing left to erase, no',
  p4e.everything === true && p4d.everything === true && p1.everything === false && p2.everything === false && p4.everything === false
  && E.planEveryFrame(soloPlus, W, H, 1, 2, 2, T).everything === false && E.planEveryFrame(run02like, W, H, 0, 2, 2, T).everything === false
  && E.planEveryFrame(solo([248, 250, 250]).map((d, i) => (i === 1 ? d : new Uint8ClampedArray(W * H * 4))), W, H, 1, 2, 2, T, new Set([1])).everything === false, [p4e.everything, p4d.everything, p1.everything, p2.everything]);
// AUDIT ER2-L1: a patch alone on frames 2 to 5, with other art on frame 4: everything goes in 3 of the 4.
const someWhole = E.planEveryFrame(soloPlus, W, H, 1, 2, 2, T);
check('4i: ER2-L1: the plan counts the marked frames that lose everything (3 of 4), and 4 of 4 when all do; 0 when the picked run is not all',
  someWhole.total.frames === 4 && someWhole.whole === 3 && p4e.whole === 4 && p1.whole === 0 && p2.whole === 0, [someWhole.total.frames, someWhole.whole, p4e.whole, p1.whole]);

// ── 5. Left out, nothing picked, tolerance ──
const p5 = E.planEveryFrame(run02like, W, H, 4, 2, 2, T, new Set([5, 7]));
check('5a: frames left out from the strip are not changed, and say so', p5.frames[5].leftOut && p5.frames[7].leftOut && p5.frames[5].count === 0 && same(p5.total, { frames: 2, pixels: 32 }), [p5.frames[5], p5.total]);
check('5b: the frame showing can be left out too', E.planEveryFrame(run02like, W, H, 4, 2, 2, T, new Set([4])).total.frames === 3);
const p5c = E.planEveryFrame(run02like, W, H, 0, 2, 2, T);
check('5c: pointed at a clear spot: nothing picked, nothing planned', p5c.picked.count === 0 && same(p5c.total, { frames: 0, pixels: 0 }) && p5c.frames.every((f) => f.count === 0));
const tinted = run02like.map((d, i) => (i === 6 ? patch(hero[6], 1, 1, 4, 4, [250 - T - 1, 250, 250]) : d));
check('5d: a patch just past the tolerance from the picked color is "another color"; within it, erased',
  E.planEveryFrame(tinted, W, H, 4, 2, 2, T).frames[6].skip === 'color'
  && E.planEveryFrame(run02like.map((d, i) => (i === 6 ? patch(hero[6], 1, 1, 4, 4, [250 - T, 250, 250]) : d)), W, H, 4, 2, 2, T).frames[6].skip === null);
check('5e: frames of another size are skipped as "empty", never read out of bounds', E.planEveryFrame([run02like[4], new Uint8ClampedArray(16)], W, H, 0, 2, 2, T).frames[1].skip === 'empty');

// ── 7. The editor's store: the plan for the marks, and the erase as one Undo step ──
globalThis.ImageData ??= class ImageData { constructor(data, width, height) { this.data = data; this.width = width; this.height = height; } };
await build({
  entryPoints: { editorStore: path.join(ROOT, 'src/components/sprites/editorStore.ts') },
  bundle: true, platform: 'node', format: 'esm', outdir: OUT, logLevel: 'error',
  tsconfig: path.join(ROOT, 'tsconfig.json'), outExtension: { '.js': '.mjs' }, external: ['zustand', 'zustand/*'],
});
const { useEditorStore } = await import(pathToFileURL(path.join(OUT, 'editorStore.mjs')).href);
const s = () => useEditorStore.getState();
const sameBuf = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);
function open(frames, active) {
  s().reset();
  s().loadFrames(frames.map((px, i) => ({ id: `f${i + 1}`, pixels: copy(px), durationMs: 100 })), W, H, { active });
}
const hasStore = typeof s().eraseAreaPlan === 'function' && typeof s().eraseAreaEveryFrame === 'function';
check('7a: the store has the plan and the erase', hasStore);
if (hasStore) {
  open(run02like, 4);
  const h0 = s().historyIndex;
  const plan = s().eraseAreaPlan(2, 2, T);
  check('7b: the plan reads the live frames, as the rule does, and changes nothing', plan && same(plan.total, { frames: 4, pixels: 64 }) && s().historyIndex === h0 && s().getFrames().every((f, i) => sameBuf(f.pixels, run02like[i])), plan && plan.total);
  const r = s().eraseAreaEveryFrame(2, 2, T);
  const after = s().getFrames().map((f) => copy(f.pixels));
  check('7c: the erase: frames 5 to 8 lose the patch, the rest are as they were, in one step; the frame showing stays',
    r.frames === 4 && r.pixels === 64 && s().historyIndex === h0 + 1 && s().activeFrame === 4 && after.every((px, i) => sameBuf(px, hero[i])) && sameBuf(s().pixels, hero[4]), r);
  s().undo();
  check('7d: one Undo puts every frame back, byte for byte', s().historyIndex === h0 && s().getFrames().every((f, i) => sameBuf(f.pixels, run02like[i])) && sameBuf(s().pixels, run02like[4]));
  s().redo();
  check('7e: Redo erases them all again', s().getFrames().every((f, i) => sameBuf(f.pixels, hero[i])));
  open(run02like, 4);
  const r2 = s().eraseAreaEveryFrame(2, 2, T, ['f6', 'f8']);
  check('7f: frames left out by id keep their patch', r2.frames === 2 && at(s().getFrames()[5].pixels, 2, 2)[3] === 255 && at(s().getFrames()[7].pixels, 2, 2)[3] === 255 && at(s().getFrames()[6].pixels, 2, 2)[3] === 0, r2);
  open(beardSet, 4);
  const r3 = s().eraseAreaEveryFrame(px, py, T);
  check('7g: the beard\'s frame is skipped, and the result names it', r3.frames === 3 && r3.plan.frames[6].skip === 'bigger' && sameBuf(s().getFrames()[6].pixels, beardSet[6]), r3 && { frames: r3.frames });
  open(run02like, 0);
  const h1 = s().historyIndex;
  const r4 = s().eraseAreaEveryFrame(2, 2, T);
  check('7h: nothing at the spot on the frame showing: nothing changes, no step', r4.frames === 0 && r4.pixels === 0 && s().historyIndex === h1, r4);
}

// ── 9. Layers, the refusals and an equipment layer (REV 2026-12-27-097, from REV's probe) ──
if (hasStore) {
  const N = 6, blank = () => new Uint8ClampedArray(W * H * 4);
  const body = Array.from({ length: N }, (_, i) => { let d = patch(blank(), 10, 8, 10, 16, [90, 40, 30]); if (i <= 1) d = patch(d, 1, 1, 4, 4, [250, 250, 250]); return d; });
  const top = Array.from({ length: N }, (_, i) => (i >= 1 && i <= 4 ? patch(blank(), 1, 1, 4, 4, [248, 250, 250]) : blank()));
  const layers = (over = {}) => [{ id: 'L0', name: 'Body', visible: true, locked: false, role: 'art' }, { id: 'L1', name: 'Top', visible: true, locked: false, role: 'art', ...over }];
  const openL = (k, over = {}, active = 2) => { s().reset(); return s().loadFrames(body.map((b, i) => ({ id: `f${i + 1}`, pixels: copy(k === 0 ? b : top[i]), durationMs: 100, cels: [copy(b), copy(top[i])] })), W, H, { active, layers: layers(over), activeLayer: k }); };
  const cel = (i, k) => s().getFrames()[i].cels[k];
  check('9a: a two-layer file opens on "Top"', openL(1) && s().layers.length === 2 && s().activeLayer === 1);
  const h9 = s().historyIndex;
  const p9 = s().eraseAreaPlan(2, 2, T);
  check('9b: REV-EF-M1: a patch alone on its layer: frames 2 to 5 marked', p9 && same(p9.frames.map((f) => f.count), [0, 16, 16, 16, 16, 0]), p9 && p9.frames.map((f) => [f.count, f.skip]));
  const r9 = s().eraseAreaEveryFrame(2, 2, T);
  check('9c: one step: "Top" loses the patch on frames 2 to 5; "Body" keeps its own white', r9.frames === 4 && s().historyIndex === h9 + 1 && [1, 2, 3, 4].every((i) => at(cel(i, 1), 2, 2)[3] === 0) && body.every((b, i) => sameBuf(cel(i, 0), b)), r9);
  s().undo();
  check('9d: one Undo puts the patch back on all four', s().historyIndex === h9 && top.every((t, i) => sameBuf(cel(i, 1), t)));
  openL(1);
  const r9e = s().eraseAreaEveryFrame(2, 2, T, ['f3']);
  check('9e: the frame showing left out keeps its patch; frames 2, 4 and 5 lose theirs', r9e.frames === 3 && at(cel(2, 1), 2, 2)[3] === 255 && [1, 3, 4].every((i) => at(cel(i, 1), 2, 2)[3] === 0), r9e);
  for (const [name, over] of [['locked', { locked: true }], ['hidden', { visible: false }], ['reference', { role: 'reference' }]]) {
    openL(1, over);
    const h = s().historyIndex, before = s().drawRefused;
    const plan = s().eraseAreaPlan(2, 2, T);
    const rr = s().eraseAreaEveryFrame(2, 2, T);
    check(`9f-${name}: REV-EF-M2: no plan (the strip stays plain); the press is refused, counted once, says so, and nothing changes`,
      plan === null && rr.refused === true && rr.pixels === 0 && s().historyIndex === h && s().drawRefused === before + 1 && top.every((t, i) => sameBuf(cel(i, 1), t)), { plan: plan && plan.total, rr: { ...rr, plan: !!rr.plan }, refused: s().drawRefused - before });
  }
  openL(1);
  if (s().addEquipmentLayer()) {
    const k = s().activeLayer;
    check('9g: an equipment layer: no plan', s().eraseAreaPlan(2, 2, T) === null);
    s().commitWhole(patch(blank(), 1, 1, 4, 4, [250, 250, 250]));
    const he = s().historyIndex;
    const re = s().eraseAreaEveryFrame(2, 2, T);
    check('9h: REV-EF-L2: on an equipment layer the erase is Erase area\'s own and says so (equipment), so the page shows Erase area\'s line, never "on 1 frame"',
      re.equipment === true && !re.refused && re.pixels === 16 && re.plan === null && s().historyIndex === he + 1 && s().getFrames().every((f) => at(f.cels[k], 2, 2)[3] === 0), { ...re, plan: !!re.plan });
  } else check('9g: an equipment layer can be added', false);
  // DESIGN -100 test 2: a one-color figure on one layer, pointed at: everything on every frame it marks; one Undo restores every frame.
  const fig = [0, 3, 6].map((dx) => patch(blank(), 20 + dx, 20, 8, 16, [250, 250, 250]));
  open(fig, 0);
  const hf = s().historyIndex, pf = s().eraseAreaPlan(27, 22, T);
  const rf = s().eraseAreaEveryFrame(27, 22, T);
  check('9i: DESIGN -100: a one-color figure on one layer: the plan takes everything on all three frames, one step', pf && pf.everything && pf.total.frames === 3 && rf.frames === 3 && s().historyIndex === hf + 1 && s().getFrames().every((f) => f.pixels.every((v, i) => i % 4 !== 3 || v === 0)), pf && { e: pf.everything, t: pf.total });
  s().undo();
  check('9j: one Undo puts the figure back on every frame', s().historyIndex === hf && s().getFrames().every((f, i) => sameBuf(f.pixels, fig[i])));
  // AUDIT -098 ER1-L2: a lifted piece is set down before the erase.
  open(run02like, 4);
  const sel = new Uint8Array(W * H); for (let y = 30; y < 34; y++) for (let x = 30; x < 34; x++) sel[y * W + x] = 1;
  s().setSelection(sel);
  const lifted = s().liftSelection(false);
  s().moveFloatingBy(1, 0);
  const hs = s().historyIndex;
  const rs = s().eraseAreaEveryFrame(2, 2, T);
  check('9k: AUDIT ER1-L2: a lifted piece is set down first (its own step), then the erase is one more', lifted && s().floating === null && rs.frames === 4 && s().historyIndex === hs + 2 && [4, 5, 6, 7].every((i) => at(s().getFrames()[i].pixels, 2, 2)[3] === 0), { lifted, floating: !!s().floating, rs: rs.frames, steps: s().historyIndex - hs });
}

// ── 8. The words (DESIGN 2026-12-27-093, drafts until HQ approves) ──
await build({
  entryPoints: { words: path.join(ROOT, 'src/lib/eraseEveryFrameWords.ts') },
  bundle: true, format: 'esm', platform: 'node', outdir: OUT, outExtension: { '.js': '.mjs' }, logLevel: 'silent', tsconfig: path.join(ROOT, 'tsconfig.json'),
});
const Wd = (await import(pathToFileURL(path.join(OUT, 'words.mjs')).href)).EVERY_FRAME_WORDS;
check('8a: the choice', Wd.thisFrame === 'This frame' && Wd.everyFrame === 'Every frame');
check('8b: the live count, with and without skips, and one frame', Wd.count(7, 2) === 'Erases on 7 frames, skips 2.' && Wd.count(7, 0) === 'Erases on 7 frames.' && Wd.count(1, 0) === 'Erases on 1 frame.' && Wd.count(1, 1) === 'Erases on 1 frame, skips 1.');
check('8c: the line after, with skipped frames named by the card\'s rule',
  Wd.after(1240, 7, [3, 9]) === 'Erased 1,240 pixels on 7 frames. Skipped frames 3 and 9, where that spot is part of something else.'
  && Wd.after(16, 1, [3]) === 'Erased 16 pixels on 1 frame. Skipped frame 3, where that spot is part of something else.'
  && Wd.after(64, 4, []) === 'Erased 64 pixels on 4 frames.' && Wd.after(1, 1, [1, 2, 3]) === 'Erased 1 pixel on 1 frame. Skipped frames 1 to 3, where that spot is part of something else.');
check('8d: nothing erased', Wd.nothing === 'Nothing at that spot to erase.');
check('8e: the strip\'s tile names', Wd.tile.marked(5) === 'Frame 5, will be erased' && Wd.tile.skipped(3) === 'Frame 3, skipped: part of something else' && Wd.tile.empty(4) === 'Frame 4, nothing at that spot' && Wd.tile.leftOut(6) === 'Frame 6, left out' && Wd.tile.plain(2) === 'Frame 2');
check('8f: what the strip and the count read from a plan: the frames that go, the frames skipped (another color or bigger, from 1), left out and empty not counted',
  same(Wd.tally(p1), { erases: 4, skips: [] }) && Wd.tally(p2).erases === 3 && same(Wd.tally(p2).skips, p2.frames.flatMap((f, i) => (f.skip === 'color' || f.skip === 'bigger' ? [i + 1] : []))) && Wd.tally(p2).skips.includes(7) && same(Wd.tally(p3), { erases: 3, skips: [7] }) && same(Wd.tally(p5), { erases: 2, skips: [] }), [Wd.tally(p1), Wd.tally(p2), Wd.tally(p3), Wd.tally(p5)]);
check('8h: DESIGN -100: the count when the plan takes everything on the layer, and the first tap with Every frame on',
  Wd.count(7, 0, 7) === 'Erases everything on this layer in 7 frames.' && Wd.count(7, 2, 7) === 'Erases everything on this layer in 7 frames, skips 2.' && Wd.count(1, 0, 1) === 'Erases everything on this layer in 1 frame.' && Wd.count(7, 0, 0) === 'Erases on 7 frames.' && Wd.tapAgain === 'Tap again to erase.');
check('8i: DESIGN 2026-12-29-015 (AUDIT ER2-L1): some of the marked frames lose everything: the count says how many',
  Wd.count(4, 0, 3) === 'Erases on 4 frames. Everything on this layer goes in 3 of them.' && Wd.count(4, 2, 3) === 'Erases on 4 frames, skips 2. Everything on this layer goes in 3 of them.' && Wd.count(4, 0, 1) === 'Erases on 4 frames. Everything on this layer goes in 1 of them.' && Wd.count(4, 0) === 'Erases on 4 frames.');
check('8g: a tile\'s state from a plan', Wd.tileState(p2, 6) === 'skipped' && Wd.tileState(p2, 4) === 'marked' && Wd.tileState(p1, 0) === 'empty' && Wd.tileState(p5, 5) === 'left-out' && Wd.tileState(null, 2) === 'plain' && Wd.tileState(p5c, 1) === 'plain');

// ── 10. AUDIT EFL-L1: a touch press on a locked, hidden or reference layer ──
// The first press gives the layer's own line at once, with no mark and no
// "Tap again"; a press inside a mark is the confirm; anything else marks.
check('10a: a first press on a blocked layer: its line, no mark, no confirm step', E.touchErasePress({ inMark: false, blocked: 'This layer is locked. Unlock it to draw.' }) === 'blocked');
check('10b: a press inside the mark erases; a first press on a drawable layer marks', E.touchErasePress({ inMark: true, blocked: null }) === 'erase' && E.touchErasePress({ inMark: false, blocked: null }) === 'mark');
{
  const body = fs.readFileSync(path.join(ROOT, 'src/components/sprites/PixelEditorBody.tsx'), 'utf8');
  check('10c: the editor asks touchErasePress with the active layer\'s blockedReason, and on "blocked" says the line, with no mark and no seed',
    /const step = touchErasePress\(\{ inMark: !!mark && inMark, blocked: why \}\);/.test(body) && /\} else if \(step === 'blocked'\) \{\s*areaHoverRef\.current = null;\s*seed = null;\s*if \(why\) say\(why, 3000\);/.test(body));
}

// ── 6. Hygiene ──
const dash = String.fromCharCode(0x2014);
check('6a: no em dash in the new files', ['src/lib/eraseEveryFrame.ts', 'src/lib/eraseEveryFrameWords.ts', 'scripts/erase-every-frame-test.mjs'].every((f) => !fs.readFileSync(path.join(ROOT, f), 'utf8').includes(dash)));

console.log(failed === 0 ? 'all passed' : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
