// scripts/editor-tools-batch-test.mjs
//
// The editor tools batch (DESIGN's spec design/tickets/editor-tools-batch.md,
// part A; HQ 2026-11-30-001 item 2): Fill (ED-02), Line and Rectangle
// (ED-03) and Mirror drawing (ED-04), with the outside audit's acceptance
// checks for each first (product audit r2, Editor backlog), then the spec's
// rules. The pure maths in src/lib/editorTools.ts, then the store in
// src/components/sprites/editorStore.ts. ED-05 (the phone bar and the keys)
// is checked in the browser. Run from the repo root:
// `node scripts/editor-tools-batch-test.mjs`. Every picture is made up here.
// It runs on a tree without the batch too, and fails there.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.editor-tools-batch-test');
const has = (rel) => fs.existsSync(path.join(ROOT, rel));

let failed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  ${JSON.stringify(detail)}`}`);
  if (!ok) failed++;
}
function attempt(name, fn) {
  try {
    const r = fn();
    if (r && typeof r === 'object' && 'ok' in r) check(name, r.ok, r.detail);
    else check(name, !!r);
  } catch (e) { check(name, false, { error: String(e && e.message ? e.message : e).slice(0, 140) }); }
}

const entries = {
  editorStore: path.join(ROOT, 'src/components/sprites/editorStore.ts'),
  spriteProject: path.join(ROOT, 'src/lib/spriteProject.ts'),
};
if (has('src/lib/editorTools.ts')) entries.editorTools = path.join(ROOT, 'src/lib/editorTools.ts');
if (has('src/lib/editorToolbar.ts')) entries.editorToolbar = path.join(ROOT, 'src/lib/editorToolbar.ts');
await build({
  entryPoints: entries,
  bundle: true, platform: 'node', format: 'esm', outdir: OUT, logLevel: 'error',
  tsconfig: path.join(ROOT, 'tsconfig.json'), outExtension: { '.js': '.mjs' },
  external: ['zustand', 'zustand/*'],
});
const load = (name) => (entries[name] ? import(pathToFileURL(path.join(OUT, `${name}.mjs`)).href) : Promise.resolve(null));
const { useEditorStore, selectCanRedo } = await load('editorStore');
const { createBlankProject } = await load('spriteProject');
const T = await load('editorTools');
const TB = await load('editorToolbar');
const s = () => useEditorStore.getState();
const eq = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);
const key = (v) => JSON.stringify(v);
const RED = [220, 40, 40, 255];
const INK = [20, 20, 30, 255];
const at = (buf, W, x, y) => [...buf.slice((y * W + x) * 4, (y * W + x) * 4 + 4)];
function picture(W, H, paint) {
  const px = new Uint8ClampedArray(W * H * 4);
  // Most real sheets carry colour under alpha 0: so does this one.
  for (let p = 0; p < W * H; p++) px.set([(p * 37) % 256, (p * 11) % 256, (p * 5) % 256, 0], p * 4);
  paint((x, y, c) => px.set(c, (y * W + x) * 4));
  return px;
}
function open(W, H, px) {
  s().reset();
  s().loadProject(createBlankProject({ width: W, height: H, name: 'tools batch' }), new Uint8ClampedArray(px));
  if (typeof s().setMirror === 'function') { s().setMirror(false); s().setMirrorHorizontal(false); }
}
const changedCells = (a, b, W) => { const out = []; for (let p = 0; p < a.length / 4; p++) for (let i = 0; i < 4; i++) if (a[p * 4 + i] !== b[p * 4 + i]) { out.push([p % W, Math.floor(p / W)]); break; } return out; };
const hexOf = (c) => `#${c.slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join('')}`;

// =====================================================================
// ED-02, Fill. The audit: "A closed pocket fills in one click. A diagonal
// neighbor stays unchanged with default settings. A second identical fill
// consumes no history; Undo restores the exact RGBA buffer."
// =====================================================================
// A 9 by 7 picture: a closed ring (a pocket 3 by 3 inside), and to its right
// a pocket that touches the ring's inside only at a corner.
const W2 = 9, H2 = 7;
const pocketPic = picture(W2, H2, (put) => {
  for (let x = 1; x <= 5; x++) { put(x, 1, INK); put(x, 5, INK); }
  for (let y = 1; y <= 5; y++) { put(1, y, INK); put(5, y, INK); }
});
// Inside the ring: (2..4, 2..4). (5,5) is ink; (6,6) outside touches (5,5)'s corner.
const diagPic = picture(5, 5, (put) => {
  // A diagonal wall from (0,4) to (4,0): the cells either side touch only at corners.
  for (let i = 0; i < 5; i++) put(i, 4 - i, INK);
});
attempt('ED-02 a: a closed pocket fills in one click (9 pixels, nothing outside the ring)', () => {
  open(W2, H2, pocketPic);
  const n = s().fillAt(3, 3, hexOf(RED), { tolerance: T.FILL_TOLERANCE_DEFAULT, diagonals: false });
  const after = s().pixels;
  const changed = changedCells(pocketPic, after, W2);
  const inside = changed.every(([x, y]) => x >= 2 && x <= 4 && y >= 2 && y <= 4);
  return { ok: n === 9 && changed.length === 9 && inside && key(at(after, W2, 3, 3)) === key(RED) && s().historyIndex === 1, detail: { n, changed: changed.length, idx: s().historyIndex } };
});
attempt('ED-02 b: with the default settings a diagonal neighbour stays unchanged', () => {
  open(5, 5, diagPic);
  const n = s().fillAt(0, 0, hexOf(RED), { tolerance: T.FILL_TOLERANCE_DEFAULT, diagonals: false });
  const after = s().pixels;
  // (0,0)..: the cells above the wall: x + y < 4. Across a corner: x + y > 4.
  const above = changedCells(diagPic, after, 5).every(([x, y]) => x + y < 4);
  return { ok: n === 10 && above && at(after, 5, 4, 4)[3] === 0, detail: { n } };
});
attempt('ED-02 c: a second identical fill consumes no history (and keeps Redo)', () => {
  open(W2, H2, pocketPic);
  s().fillAt(3, 3, hexOf(RED), { tolerance: 0, diagonals: false });
  const idx = s().historyIndex;
  const again = s().fillAt(3, 3, hexOf(RED), { tolerance: 0, diagonals: false });
  const noStep = again === 0 && s().historyIndex === idx;
  s().undo();
  const again2 = s().fillAt(0, 0, hexOf(INK), { tolerance: 0, diagonals: false }); // ink on ink outside? (0,0) is see-through: a real fill
  s().undo();
  s().fillAt(1, 1, hexOf(INK), { tolerance: 0, diagonals: false }); // ink over ink: nothing
  return { ok: noStep && again2 > 0 && selectCanRedo(s()), detail: { again, idx: s().historyIndex } };
});
attempt('ED-02 d: Undo restores the exact RGBA buffer, colour under alpha 0 included', () => {
  open(W2, H2, pocketPic);
  s().fillAt(0, 0, hexOf(RED), { tolerance: 0, diagonals: false });
  const filledOutside = at(s().pixels, W2, 8, 6);
  s().undo();
  return eq(s().pixels, pocketPic) && key(filledOutside) === key(RED);
});
// The spec's rules (A1).
attempt('ED-02 b2: a diagonal neighbour on the left stays unchanged too (a wall on the other diagonal; AUDIT tools r1 L2)', () => {
  const wall = picture(5, 5, (put) => { for (let i = 0; i < 5; i++) put(i, i, INK); });
  const m = T.fillMask(wall, 5, 5, 4, 0, { tolerance: 0, diagonals: false });
  const leak = [...m.mask].some((v, p) => v && (p % 5) < Math.floor(p / 5));
  return { ok: m.count === 10 && !leak, detail: { count: m.count } };
});
attempt('ED-02 e: every fully see-through pixel counts as one colour, whatever RGB it carries', () => {
  const m = T.fillMask(pocketPic, W2, H2, 0, 0, { tolerance: 0, diagonals: false });
  // Outside the ring: 63 - 16 ring - 9 pocket = 38 cells, each with different RGB under alpha 0.
  return m.count === 38;
});
attempt('ED-02 f: "Diagonals too" goes through corners', () => {
  const m = T.fillMask(diagPic, 5, 5, 0, 0, { tolerance: 0, diagonals: true });
  return m.count === 20;
});
attempt('ED-02 g: each pixel is compared with the clicked one, not its neighbour: a soft ramp does not creep', () => {
  const ramp = picture(10, 1, (put) => { for (let x = 0; x < 10; x++) put(x, 0, [100 + 3 * x, 50, 50, 255]); });
  const m = T.fillMask(ramp, 10, 1, 0, 0, { tolerance: 7, diagonals: false });
  return { ok: m.count === 3, detail: { count: m.count } };
});
attempt('ED-02 h: the tolerance reads alpha too', () => {
  const p = picture(3, 1, (put) => { put(0, 0, [10, 10, 10, 255]); put(1, 0, [10, 10, 10, 250]); put(2, 0, [10, 10, 10, 200]); });
  return T.fillMask(p, 3, 1, 0, 0, { tolerance: 5, diagonals: false }).count === 2 && T.fillMask(p, 3, 1, 0, 0, { tolerance: 0, diagonals: false }).count === 1;
});
attempt('ED-02 h2: a pixel exactly at the tolerance matches, one past it does not (AUDIT tools r1 L2)', () => {
  const p = picture(3, 1, (put) => { put(0, 0, [10, 10, 10, 255]); put(1, 0, [10, 10, 15, 255]); put(2, 0, [10, 10, 21, 255]); });
  const q = picture(2, 1, (put) => { put(0, 0, [10, 10, 10, 255]); put(1, 0, [10, 10, 16, 255]); });
  return T.fillMask(p, 3, 1, 0, 0, { tolerance: 5, diagonals: false }).count === 2 && T.fillMask(q, 2, 1, 0, 0, { tolerance: 5, diagonals: false }).count === 1;
});
// AUDIT tools r2 (L2 in part): h2 pinned the edge on blue only. Each channel,
// alpha included, matches exactly at the tolerance and not one past it.
attempt('ED-02 h3: the tolerance edge holds on every channel (red, green, blue, alpha)', () => {
  const seed = [100, 100, 100, 200];
  for (let c = 0; c < 4; c++) {
    const at = [...seed]; at[c] += 5;
    const past = [...seed]; past[c] += 6;
    const p = picture(2, 1, (put) => { put(0, 0, seed); put(1, 0, at); });
    const q = picture(2, 1, (put) => { put(0, 0, seed); put(1, 0, past); });
    if (T.fillMask(p, 2, 1, 0, 0, { tolerance: 5, diagonals: false }).count !== 2) return { ok: false, detail: { channel: c, at: 'missed' } };
    if (T.fillMask(q, 2, 1, 0, 0, { tolerance: 5, diagonals: false }).count !== 1) return { ok: false, detail: { channel: c, past: 'taken' } };
  }
  return true;
});
attempt('ED-02 i: the range is 0 to 64, "Exact" (0) by default; a click off the picture fills nothing', () =>
  T.FILL_TOLERANCE_MAX === 64 && T.FILL_TOLERANCE_DEFAULT === 0 && T.fillMask(pocketPic, W2, H2, -1, 0, { tolerance: 0, diagonals: false }).count === 0 && T.fillMask(pocketPic, W2, H2, 9, 0, { tolerance: 0, diagonals: false }).count === 0);
attempt('ED-02 j: a 1024 by 1024 fill is a scanline fill, quick (under 250 ms here)', () => {
  const N = 1024;
  const big = new Uint8ClampedArray(N * N * 4);
  for (let y = 0; y < N; y += 8) for (let x = 0; x < N; x++) if ((x + y) % 64 !== 0) big.set(INK, (y * N + x) * 4);
  const t0 = performance.now();
  const r = T.fillPixels(big, N, N, 1, 1, RED, { tolerance: 0, diagonals: false });
  const ms = performance.now() - t0;
  return { ok: !!r && r.changed > 0 && ms < 250, detail: { ms: Math.round(ms) } };
});
attempt('ED-02 k: a fill that would change nothing returns nothing', () => T.fillPixels(pocketPic, W2, H2, 1, 1, INK, { tolerance: 0, diagonals: false }) === null);

// =====================================================================
// ED-03, Line and Rectangle. The audit: "Check an 8 px diagonal and 5 x 3
// rectangle. Corners are continuous, preview creates no history, Undo
// removes the completed shape in one step."
// =====================================================================
const blank = (W, H) => picture(W, H, () => {});
attempt('ED-03 a: an 8 px diagonal is 8 pixels, each a corner step from the last, with no doubled corner', () => {
  const pts = T.linePoints(0, 0, 7, 7);
  const steps = pts.slice(1).every(([x, y], i) => x - pts[i][0] === 1 && y - pts[i][1] === 1);
  return { ok: pts.length === 8 && steps, detail: pts };
});
attempt('ED-03 b: a 5 by 3 rectangle: 12 outline pixels, every corner there, every pixel joined to two others side by side', () => {
  const cells = T.rectPoints(0, 0, 4, 2, false);
  const set = new Set(cells.map(([x, y]) => `${x},${y}`));
  const corners = [[0, 0], [4, 0], [0, 2], [4, 2]].every(([x, y]) => set.has(`${x},${y}`));
  const joined = cells.every(([x, y]) => [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => set.has(`${x + dx},${y + dy}`)).length === 2);
  return { ok: cells.length === 12 && set.size === 12 && corners && joined, detail: cells.length };
});
attempt('ED-03 c: the preview creates no history; release adds one step; one Undo removes the whole shape', () => {
  const pic = blank(10, 6);
  open(10, 6, pic);
  s().setActiveTool('line');
  s().beginStroke();
  s().previewShape('line', 0, 0, 3, 3, hexOf(RED), { filled: false });
  s().previewShape('line', 0, 0, 7, 5, hexOf(RED), { filled: false });
  const mid = s().historyIndex;
  s().previewShape('line', 0, 0, 7, 7, hexOf(RED), { filled: false }); // past the bottom: clipped
  s().endStroke();
  const lineIdx = s().historyIndex;
  s().setActiveTool('rect');
  s().beginStroke();
  s().previewShape('rect', 2, 1, 6, 3, hexOf(INK), { filled: false });
  const midR = s().historyIndex;
  s().endStroke();
  const drawn = changedCells(pic, s().pixels, 10).length;
  s().undo();
  const afterOne = new Uint8ClampedArray(s().pixels);
  s().undo();
  return { ok: mid === 0 && midR === 1 && lineIdx === 1 && s().historyIndex === 0 && eq(s().pixels, pic) && changedCells(pic, afterOne, 10).length === 6 && drawn > 6, detail: { mid, midR, lineIdx } };
});
attempt('ED-03 d: a preview moved back over itself leaves no trace of the earlier one', () => {
  const pic = blank(8, 8);
  open(8, 8, pic);
  s().beginStroke();
  s().previewShape('line', 0, 0, 7, 0, hexOf(RED), { filled: false });
  s().previewShape('line', 0, 0, 0, 7, hexOf(RED), { filled: false });
  const cells = changedCells(pic, s().pixels, 8);
  s().cancelStroke();
  return cells.length === 8 && cells.every(([x]) => x === 0) && eq(s().pixels, pic) && s().historyIndex === 0;
});
attempt('ED-03 e: Filled rectangle: 15 pixels for 5 by 3', () => T.rectPoints(4, 2, 0, 0, true).length === 15);
attempt('ED-03 f: Shift holds a line to 0, 90 and 45 degrees and 2:1 and 1:2, a 2:1 or 1:2 ending one step short on each axis, on its last whole run of two (AUDIT tools r1 M1)', () => {
  const cases = [[[9, 4], [7, 3]], [[7, 1], [7, 0]], [[5, 6], [6, 6]], [[1, -7], [0, -7]], [[-3, 7], [-2, 5]], [[-9, -5], [-9, -4]]];
  const got = cases.map(([[x, y]]) => T.snapLine(0, 0, x, y));
  return { ok: cases.every(([, want], i) => key(got[i]) === key(want)), detail: got };
});
attempt('ED-03 g: Shift keeps a rectangle square (the longer side)', () => key(T.snapSquare(2, 2, 6, 3)) === key([6, 6]) && key(T.snapSquare(5, 5, 3, 0)) === key([0, 0]));
attempt('ED-03 h: a Shift-snapped 2:1 or 1:2 line, any length and way round, is whole runs of two with no one-pixel tail (spec A3; AUDIT tools r1 M1)', () => {
  const bad = [];
  for (let k = 1; k <= 12; k++) for (const sx of [1, -1]) for (const sy of [1, -1]) for (const [ux, uy] of [[2, 1], [1, 2]]) {
    const [ex, ey] = T.snapLine(0, 0, k * ux * sx, k * uy * sy);
    const pts = T.linePoints(0, 0, ex, ey);
    // Runs: consecutive points sharing the row (2:1) or the column (1:2).
    const runs = [];
    for (const [x, y] of pts) {
      const keyv = ux === 2 ? y : x;
      if (runs.length && runs[runs.length - 1].k === keyv) runs[runs.length - 1].n++;
      else runs.push({ k: keyv, n: 1 });
    }
    if (pts.length !== 2 * k || runs.length !== k || runs.some((r) => r.n !== 2)) bad.push({ k, sx, sy, ux, end: [ex, ey], runs: runs.map((r) => r.n) });
  }
  return { ok: bad.length === 0, detail: bad.slice(0, 3) };
});
attempt('ED-03 i: the line and rectangle draw at the brush size', () => {
  open(10, 10, blank(10, 10));
  s().setBrushSize(2);
  s().beginStroke();
  s().previewShape('line', 2, 2, 6, 2, hexOf(RED), { filled: false });
  s().endStroke();
  const n = changedCells(blank(10, 10), s().pixels, 10).length;
  s().setBrushSize(1);
  return { ok: n === 12, detail: { n } };
});

// =====================================================================
// ED-04, Mirror drawing. The audit: "On 7 px and 8 px canvases, draw one
// pixel off center. Verify its partner is correct, the center is written
// only once, and Undo removes both."
// =====================================================================
function dot(W, H, x, y, opts = {}) {
  open(W, H, blank(W, H));
  s().setMirror(true);
  s().setMirrorHorizontal(!!opts.horizontal);
  s().beginStroke();
  s().paintPixel(x, y, hexOf(RED));
  s().endStroke();
  return changedCells(blank(W, H), s().pixels, W);
}
attempt('ED-04 a: 7 px wide: a pixel one off the centre column gets its partner one off the other side', () => {
  const c = dot(7, 5, 2, 1);
  return { ok: key(c) === key([[2, 1], [4, 1]]), detail: c };
});
attempt('ED-04 b: 8 px wide: the axis runs between the two middle columns', () => {
  const c = dot(8, 5, 3, 1);
  const d = dot(8, 5, 1, 4);
  return { ok: key(c) === key([[3, 1], [4, 1]]) && key(d) === key([[1, 4], [6, 4]]), detail: { c, d } };
});
attempt('ED-04 c: on the centre column the pixel is its own partner and is written once', () => {
  const parts = T.mirrorPartners(3, 2, 7, 5, false);
  const both = T.mirrorPartners(3, 2, 7, 5, true);
  const c = dot(7, 5, 3, 2);
  return { ok: key(parts) === key([[3, 2]]) && key(both) === key([[3, 2]]) && key(c) === key([[3, 2]]), detail: { parts, both, c } };
});
attempt('ED-04 d: one Undo removes the pixel and its partner', () => {
  dot(8, 5, 2, 3);
  const two = s().historyIndex === 1;
  s().undo();
  return two && eq(s().pixels, blank(8, 5));
});
attempt('ED-04 e: "Top and bottom too" adds the second axis: four partners', () => {
  const c = dot(8, 6, 1, 1, { horizontal: true });
  return { ok: key(c) === key([[1, 1], [6, 1], [1, 4], [6, 4]]), detail: c };
});
attempt('ED-04 f: what a stroke changed is mirrored, not the pointer: a size 2 brush, whose stamp is off-centre, mirrors exactly', () => {
  open(9, 6, blank(9, 6));
  s().setMirror(true);
  s().setBrushSize(2);
  s().beginStroke();
  s().paintPixel(1, 1, hexOf(RED));
  s().endStroke();
  s().setBrushSize(1);
  const c = changedCells(blank(9, 6), s().pixels, 9);
  const set = new Set(c.map(([x, y]) => `${x},${y}`));
  const symmetric = c.every(([x, y]) => set.has(`${8 - x},${y}`));
  return { ok: c.length === 8 && symmetric, detail: c };
});
attempt('ED-04 g: the Eraser, Line, Rectangle and Fill are mirrored too', () => {
  const W = 8, H = 6;
  const full = picture(W, H, (put) => { for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) put(x, y, INK); });
  open(W, H, full);
  s().setMirror(true);
  s().beginStroke(); s().erasePixel(1, 1); s().endStroke();
  const er = at(s().pixels, W, 6, 1)[3] === 0;
  open(W, H, blank(W, H));
  s().setMirror(true);
  s().beginStroke(); s().previewShape('line', 0, 0, 2, 0, hexOf(RED), { filled: false }); s().endStroke();
  const li = at(s().pixels, W, 7, 0)[3] === 255 && at(s().pixels, W, 5, 0)[3] === 255;
  open(W, H, blank(W, H));
  s().setMirror(true);
  s().beginStroke(); s().previewShape('rect', 0, 0, 1, 1, hexOf(RED), { filled: true }); s().endStroke();
  const re = at(s().pixels, W, 6, 1)[3] === 255;
  const wall = picture(W, H, (put) => { for (let y = 0; y < H; y++) put(2, y, INK); });
  open(W, H, wall);
  s().setMirror(true);
  const n = s().fillAt(0, 0, hexOf(RED), { tolerance: 0, diagonals: false });
  const fi = key(at(s().pixels, W, 7, 3)) === key(RED) && at(s().pixels, W, 4, 3)[3] === 0;
  return { ok: er && li && re && fi, detail: { er, li, re, fi, n } };
});
attempt('ED-04 h: with Mirror off nothing is mirrored', () => {
  open(8, 5, blank(8, 5));
  s().beginStroke(); s().paintPixel(1, 1, hexOf(RED)); s().endStroke();
  return changedCells(blank(8, 5), s().pixels, 8).length === 1;
});

// =====================================================================
// ED-05, where the tools sit and the keys (the spec's A5 and A6). The
// audit's check itself ("At 390 px, draw, undo, select and reopen tool
// options using touch or keyboard. No invisible controls take focus;
// shortcuts ignore text-entry fields.") runs in the browser; these check
// the rules it rests on.
// =====================================================================
const body = has('src/components/sprites/PixelEditorBody.tsx') ? fs.readFileSync(path.join(ROOT, 'src/components/sprites/PixelEditorBody.tsx'), 'utf8') : '';
const sheetSrc = has('src/components/sprites/EditorSheet.tsx') ? fs.readFileSync(path.join(ROOT, 'src/components/sprites/EditorSheet.tsx'), 'utf8') : '';
attempt('ED-05 a: the tools in the spec\'s order with their keys: Pencil B, Eraser E, Eyedropper I, Fill G, Select M, Line L, Rectangle U, Erase area (no key), then Magic fix W (DESIGN 2026-12-02-066)', () => {
  const got = TB.TOOL_DEFS.map((t) => `${t.label}:${t.key}`);
  return { ok: got.join(' ') === 'Pencil:B Eraser:E Eyedropper:I Fill:G Select:M Line:L Rectangle:U Erase area:null Magic fix:W', detail: got };
});
attempt('ED-05 b: on a phone the bar keeps Pencil, Eraser, Fill and (from 360 px) Select; the rest live in More tools', () => {
  const where = Object.fromEntries(TB.TOOL_DEFS.map((t) => [t.id, t.phone]));
  return where.pencil === 'bar' && where.eraser === 'bar' && where.fill === 'bar' && where.select === 'bar360' && where.eyedropper === 'more' && where.line === 'more' && where.rect === 'more' && where.erasearea === 'more' && where.magicfix === 'more';
});
attempt('ED-05 c: the words: tooltips with their key, the More button while a tool kept there is in use, the options hint, the mirror note by input', () =>
  TB.toolTitle('Fill', 'G') === 'Fill (G)' && TB.toolTitle('Erase area', null) === 'Erase area'
  && TB.moreToolsName(null) === 'More tools' && TB.moreToolsName('Line') === 'More tools, Line selected'
  && TB.OPTIONS_HINT('Fill') === 'Tap Fill again for its options.'
  && TB.mirrorNoteText('keyboard') === 'Mirror drawing on. Press S to turn it off.'
  && TB.mirrorNoteText('phone') === 'Mirror drawing on. Turn it off in More tools.'
  && TB.mirrorNoteText('tablet') === 'Mirror drawing on. Tap Mirror to turn it off.'
  && T.DIAGONALS_LABEL === 'Diagonals too' && T.TOLERANCE_LABEL === 'Tolerance' && T.EXACT_LABEL === 'Exact' && T.FILLED_LABEL === 'Filled'
  && T.MIRROR_HORIZONTAL_LABEL === 'Top and bottom too' && T.MIRROR_HINT === 'Mirrors across the whole image.');
attempt('ED-05 d: a tool key is a plain letter: never with Ctrl, Cmd or Alt, never a repeat, never typed into a field', () => {
  const k = (key, more = {}) => ({ key, ctrlKey: false, metaKey: false, altKey: false, repeat: false, target: { tagName: 'DIV' }, ...more });
  return TB.isPlainLetter(k('g')) && TB.isPlainLetter(k('H', { shiftKey: true }))
    && !TB.isPlainLetter(k('g', { ctrlKey: true })) && !TB.isPlainLetter(k('g', { metaKey: true })) && !TB.isPlainLetter(k('g', { altKey: true }))
    && !TB.isPlainLetter(k('g', { repeat: true })) && !TB.isPlainLetter(k('ArrowUp')) && !TB.isPlainLetter(k('1'))
    && ['INPUT', 'TEXTAREA', 'SELECT'].every((tagName) => !TB.isPlainLetter(k('g', { target: { tagName } })))
    && !TB.isPlainLetter(k('g', { target: { tagName: 'DIV', isContentEditable: true } }));
});
attempt('ED-05 e: the key handler skips fields and keys aimed outside the editor, and waits while a sheet, the zoom menu or the leave question is open', () =>
  /if \(sheetOpenRef\.current \|\| leaveAskOpenRef\.current \|\| zoomMenuOpenRef\.current\) return;\s*const t = e\.target as HTMLElement \| null;[\s\S]{0,160}?const root = rootRef\.current;\s*const host = root\?\.closest\('\[role="dialog"\]'\) \?\? root;\s*if \(t && t !== document\.body && !\(host && host\.contains\(t\)\)\) return;\s*if \(t && \(t\.isContentEditable \|\| \/\^\(INPUT\|TEXTAREA\|SELECT\)\$\/\.test\(t\.tagName\)\)\) return;/.test(body)
  && /sheetOpenRef\.current = sheetOpen \|\| moreOpen \|\| optionsOpen \|\| keysOpen( \|\| paletteUiOpen)?( \|\| framesUiOpen)?( \|\| downloadOpen)?( \|\| helpOpen)?( \|\| marksOpen)?( \|\| layerMenuOpen)?;/.test(body));
attempt('ED-05 f: no unseen control takes the focus: the phone bar and the tool column each exist only in their own layout, and a closed sheet is inert', () =>
  /className="\[grid-area:toolbar\] hidden md:flex/.test(body) && /className="\[grid-area:bottombar\] md:hidden flex/.test(body)
  && /inert=\{!open\}/.test(sheetSrc) && /aria-hidden=\{!open\}/.test(sheetSrc));
attempt('ED-05 g: a sheet keeps the keyboard: Escape closes it alone, Tab goes round it, the focus goes in and comes back', () =>
  /window\.addEventListener\('keydown', onKey, true\);/.test(sheetSrc) && /nextTrapIndex\(items\.length/.test(sheetSrc)
  && /sheetRef\.current\?\.focus\(\);/.test(sheetSrc) && /returnFocusTo\.current\?\.focus\(\);/.test(sheetSrc) && /e\.stopPropagation\(\);\s*onClose\(\);/.test(sheetSrc));
attempt('ED-05 h: every tool button says whether it is on (aria-pressed), and the column\'s carry their key in the tooltip', () =>
  (body.match(/aria-pressed=\{tool === id\}/g) || []).length === 3
  // Since the tool cards (DESIGN editor-tool-cards.md, section 2), the column's
  // name tip says what its title said: toolTitle's text.
  && (/title=\{toolTitle\(label, key(, hint)?\)\}/.test(body) || /toolTitle\(def\.label, def\.key, def\.hint\)/.test(body)));
attempt('ED-05 i: 44 px on a touch screen: the column\'s buttons, the phone bar\'s, the option rows and the palette cells', () =>
  /const RAIL_BUTTON = `shrink-0 h-8 w-8 pointer-coarse:h-11 pointer-coarse:w-11/.test(body) && /const BAR_BUTTON = `shrink-0 h-11 w-11/.test(body)
  && (body.match(/min-h-8 pointer-coarse:min-h-11/g) || []).length >= 4
  // The palette cells: in the body, or since ED-09 in EditorPalettes.tsx.
  && /pointer-coarse:w-11 pointer-coarse:h-11 rounded-sm border/.test(body + (has('src/components/sprites/EditorPalettes.tsx') ? fs.readFileSync(path.join(ROOT, 'src/components/sprites/EditorPalettes.tsx'), 'utf8') : ''))
  && /md:pointer-coarse:grid-cols-\[60px_1fr_280px\]/.test(body));
// DESIGN 2026-11-30-049: a small "Keyboard shortcuts" list; "Flip image" in More tools; the
// options hint never sits behind a sheet; More tools' last row reachable.
const keysSrc = has('src/components/sprites/EditorKeysDialog.tsx') ? fs.readFileSync(path.join(ROOT, 'src/components/sprites/EditorKeysDialog.tsx'), 'utf8') : '';
attempt('ED-05 k: the keys list: Tools, Selection, View, History, and only keys bound today (no Copy, Cut or Paste)', () => {
  const g = TB.keyGroups(false);
  const titles = g.map((x) => x.title).join('|');
  const tools = g[0].rows.map((r) => `${r.name}=${r.keys}`);
  const all = g.flatMap((x) => x.rows.map((r) => `${r.name}=${r.keys}`)).join(' ');
  const wantTools = ['Pencil=B', 'Eraser=E', 'Eyedropper=I', 'Fill=G', 'Select=M', 'Line=L', 'Rectangle=U', 'Mirror=S'];
  return { ok: titles === 'Tools|Selection|View|History' && wantTools.every((t) => tools.includes(t))
    && all.includes('Move 4 px=Shift+Arrows') && all.includes('Select all=Ctrl+A') && all.includes('Undo=Ctrl+Z') && all.includes('Redo=Ctrl+Shift+Z')
    && all.includes('Onion skin=O') && all.includes('Keyboard shortcuts=?') && !/Copy|Cut|Paste/.test(all), detail: { titles, tools } };
});
attempt('ED-05 l: the keys list on a Mac says Cmd keys', () => {
  const all = TB.keyGroups(true).flatMap((x) => x.rows.map((r) => r.keys)).join(' ');
  return all.includes('Cmd+A') && all.includes('Cmd+Shift+Z') && !all.includes('Ctrl+');
});
// The link moved into the header's "?" menu (DESIGN 2026-12-29-174, 1), which
// a fine pointer opens; the focus goes back to "Help" before the list opens.
attempt('ED-05 m: ? opens the list; its link is in the header\'s "?" menu on fine pointers; Escape closes the list alone and the focus comes back', () =>
  /if \(e\.key === '\?' && !e\.ctrlKey && !e\.metaKey && !e\.altKey\) \{\s*e\.preventDefault\(\);\s*openKeys\(\);/.test(body)
  && /data-help-item="keys" onClick=\{\(\) => \{ close\(true\); onKeys\(\); \}\}[^>]*>\s*<span className="flex-1">\{KEYS_LINK_LABEL\}<\/span>/.test(fs.readFileSync(path.join(ROOT, 'src/components/sprites/EditorHelpMenu.tsx'), 'utf8')) && /onKeys=\{openKeys\}/.test(body)
  && /window\.addEventListener\('keydown', onKey, true\);/.test(keysSrc) && /e\.stopPropagation\(\);\s*onClose\(\);/.test(keysSrc)
  && /const back = returnFocusTo;\s*return \(\) => \{\s*back\.current\?\.focus\(\);/.test(keysSrc) && /role="dialog"/.test(keysSrc) && /aria-modal="true"/.test(keysSrc)
  && /sheetOpenRef\.current = sheetOpen \|\| moreOpen \|\| optionsOpen \|\| keysOpen( \|\| paletteUiOpen)?( \|\| framesUiOpen)?( \|\| downloadOpen)?( \|\| helpOpen)?( \|\| marksOpen)?( \|\| layerMenuOpen)?;/.test(body));
attempt('ED-05 n: More tools\' Flip reads "Flip image" (it flips the whole picture)', () => /aria-label="Flip image" className=\{SHEET_BUTTON\}>\s*<FlipHorizontal size=\{18\} \/><span>Flip image<\/span>/.test(body));
// AUDIT 2026-11-30-100 L1, DESIGN's word: the side panel's flip of the whole
// picture is "Flip image" too, so the selection bar's "Flip horizontally" is
// the only button by that name.
attempt('ED-05 n2: the side panel\'s Flip reads "Flip image"; no other button is named "Flip horizontally"', () =>
  /onClick=\{flipHorizontal\} disabled=\{!hasPixels\} aria-label="Flip image" className=\{PANEL_BUTTON\}>\s*<FlipHorizontal size=\{14\} \/> Flip image/.test(body)
  && !/aria-label="Flip horizontally"/.test(body) && !/> Flip horizontally\s*</.test(body));
attempt('ED-05 o: a sheet that opens takes the one-line hint away, so it never sits behind one', () =>
  /if \(sheetOpen \|\| moreOpen \|\| optionsOpen\) setBrushToast\(null\);/.test(body));
attempt('ED-05 p: a sheet\'s body scrolls within 90% of the screen, padded for the home indicator', () =>
  /max-h-\[90dvh\] overflow-y-auto/.test(sheetSrc) && /pb-\[calc\(env\(safe-area-inset-bottom\)\+1\.25rem\)\]/.test(sheetSrc));
attempt('ED-05 q: 44 px by touch for the editor\'s other small controls too: Close, the zoom pill, the colour input, the Colors sheet\'s Done (AUDIT tools r1 L1)', () =>
  /min-h-11 min-w-11 flex items-center justify-center md:min-h-0 md:min-w-0 md:pointer-coarse:min-h-11 md:pointer-coarse:min-w-11"\s*aria-label="Close editor"/.test(body)
  && (body.match(/className="h-11 w-11 md:h-7 md:w-8 md:pointer-coarse:h-11 md:pointer-coarse:w-11 rounded-lg/g) || []).length === 2
  && /className="h-11 md:h-7 md:pointer-coarse:h-11 min-w-\[4\.75rem\]/.test(body)
  && (body.match(/w-10 h-10 pointer-coarse:w-11 pointer-coarse:h-11/g) || []).length === 2
  && /onClick=\{\(\) => setSheetOpen\(false\)\}\s*className="min-h-11 text-xs font-mono text-accent-amber/.test(body));
attempt('ED-05 j: no em dash in the batch\'s new files', () => ['src/lib/editorTools.ts', 'src/lib/editorToolbar.ts', 'src/components/sprites/EditorSheet.tsx']
  .concat(['src/components/sprites/EditorKeysDialog.tsx'])
  .every((f) => has(f) && !fs.readFileSync(path.join(ROOT, f), 'utf8').includes(String.fromCharCode(0x2014))));

console.log(`\n${failed === 0 ? 'all passed' : `${failed} failed`}`);
process.exit(failed === 0 ? 0 : 1);
