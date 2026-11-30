// scripts/editor-pixel-perfect-test.mjs
//
// ED-17, the pixel-perfect pencil (HQ 2026-11-30-130; DESIGN's words
// 2026-11-30-131). The outside audit's acceptance check first (product
// audit r2, Editor backlog, ED-17): "Replay a right-angle stair-step and a
// deliberate corner with the toggle on and off. Confirm documented output
// and reversible strokes." Then the rules: the pure maths in
// src/lib/pixelPerfect.ts, the Pencil's stroke in
// src/components/sprites/editorStore.ts, and the control in
// PixelEditorBody.tsx (pinned on its source here, driven in the browser by
// the probe). Run from the repo root: `node scripts/editor-pixel-perfect-test.mjs`.
// Every picture is made up here. It runs on a tree without ED-17 too, and
// fails there.
//
// The documented output (what the checks below hold the pencil to):
// - Off, the default: today's pencil, every cell the pointer crosses.
// - On, with a 1 px brush: where three cells in a row make an L (the first
//   and last touch at a corner), the middle one is taken out and goes back
//   to what the stroke found there. A corner whose two sides are both two
//   pixels or longer is a deliberate corner: it comes back as soon as the
//   second side shows its second pixel. A corner with a side of one pixel
//   is a stair-step and stays out.
// - Each stroke is one Undo step either way.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.editor-pixel-perfect-test');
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
  } catch (e) { check(name, false, { error: String(e && e.message ? e.message : e).slice(0, 160) }); }
}

const entries = {
  editorStore: path.join(ROOT, 'src/components/sprites/editorStore.ts'),
  spriteProject: path.join(ROOT, 'src/lib/spriteProject.ts'),
  editorTools: path.join(ROOT, 'src/lib/editorTools.ts'),
};
if (has('src/lib/pixelPerfect.ts')) entries.pixelPerfect = path.join(ROOT, 'src/lib/pixelPerfect.ts');
await build({
  entryPoints: entries,
  bundle: true, platform: 'node', format: 'esm', outdir: OUT, logLevel: 'error',
  tsconfig: path.join(ROOT, 'tsconfig.json'), outExtension: { '.js': '.mjs' },
  external: ['zustand', 'zustand/*'],
});
const load = (name) => (entries[name] ? import(pathToFileURL(path.join(OUT, `${name}.mjs`)).href) : Promise.resolve({}));
const { useEditorStore } = await load('editorStore');
const { createBlankProject } = await load('spriteProject');
const T = await load('editorTools');
const P = await load('pixelPerfect');
const s = () => useEditorStore.getState();
const key = (v) => JSON.stringify(v);
const INK = [20, 20, 30, 255];
const INK_HEX = '#14141e';
const at = (buf, W, x, y) => [...buf.slice((y * W + x) * 4, (y * W + x) * 4 + 4)];
function picture(W, H, paint) {
  const px = new Uint8ClampedArray(W * H * 4);
  // Most real sheets carry colour under alpha 0: so does this one, so a
  // corner put back must bring back all four bytes, not just "empty".
  for (let p = 0; p < W * H; p++) px.set([(p * 37) % 256, (p * 11) % 256, (p * 5) % 256, 0], p * 4);
  if (paint) paint((x, y, c) => px.set(c, (y * W + x) * 4));
  return px;
}
function open(W, H, px) {
  s().reset();
  s().loadProject(createBlankProject({ width: W, height: H, name: 'pixel-perfect' }), new Uint8ClampedArray(px));
  s().setMirror(false);
  s().setMirrorHorizontal(false);
  s().setBrushSize(1);
}
// A stroke as the editor sends it: pointer down on the first cell
// (paintPixel), then one paintLine per pointer move. `moves` are the cells
// the pointer reports; each move is a segment from the last one.
function stroke(moves, perfect, color = INK_HEX) {
  const opts = { pixelPerfect: perfect };
  s().beginStroke();
  s().paintPixel(moves[0][0], moves[0][1], color);
  for (let i = 1; i < moves.length; i++) s().paintLine(moves[i - 1][0], moves[i - 1][1], moves[i][0], moves[i][1], color, opts);
  s().endStroke();
}
// The picture the documented output promises: the base with the ink at
// exactly `cells` (and their mirror partners, when given).
function expected(base, W, H, cells, partners) {
  const out = new Uint8ClampedArray(base);
  for (const [x, y] of cells) {
    const all = partners ? partners(x, y) : [[x, y]];
    for (const [px, py] of all) out.set(INK, (py * W + px) * 4);
  }
  return out;
}
const sameBuf = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);
const diffCells = (a, b, W) => { const out = []; for (let p = 0; p < a.length / 4; p++) for (let i = 0; i < 4; i++) if (a[p * 4 + i] !== b[p * 4 + i]) { out.push([p % W, Math.floor(p / W)]); break; } return out; };

// The two strokes of the audit's check, one pointer report per cell, as a
// slow hand gives them.
// A right-angle stair-step: right one, down one, four times. Its doubled
// corners are (1,1), (2,2), (3,3), (4,4).
const STAIR = [[0, 1], [1, 1], [1, 2], [2, 2], [2, 3], [3, 3], [3, 4], [4, 4], [4, 5]];
const STAIR_CLEAN = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5]];
// A deliberate corner: right five, then down five.
const CORNER = [[1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [6, 1], [6, 2], [6, 3], [6, 4], [6, 5], [6, 6]];
const W = 9, H = 8;
const base = picture(W, H, (put) => { put(2, 2, [200, 120, 40, 255]); put(6, 1, [90, 160, 60, 128]); });

// =====================================================================
// The audit's acceptance check
// =====================================================================
attempt('ED-17 a1: toggle off, the stair-step is drawn as today, every cell with its doubled corners', () => {
  open(W, H, base);
  stroke(STAIR, false);
  return { ok: sameBuf(s().pixels, expected(base, W, H, STAIR)), detail: diffCells(s().pixels, expected(base, W, H, STAIR), W) };
});
attempt('ED-17 a2: toggle on, the stair-step comes out a clean diagonal; each corner pixel goes back exactly as it was (art, and colour under alpha 0)', () => {
  open(W, H, base);
  stroke(STAIR, true);
  const want = expected(base, W, H, STAIR_CLEAN);
  return { ok: sameBuf(s().pixels, want) && key(at(s().pixels, W, 2, 2)) === key([200, 120, 40, 255]), detail: diffCells(s().pixels, want, W) };
});
attempt('ED-17 a3: toggle off, the deliberate corner is drawn as today', () => {
  open(W, H, base);
  stroke(CORNER, false);
  return sameBuf(s().pixels, expected(base, W, H, CORNER));
});
attempt('ED-17 a4: toggle on, the deliberate corner keeps its corner pixel (both sides are 2 px or longer)', () => {
  open(W, H, base);
  stroke(CORNER, true);
  return { ok: sameBuf(s().pixels, expected(base, W, H, CORNER)), detail: diffCells(s().pixels, expected(base, W, H, CORNER), W) };
});
attempt('ED-17 a5: reversible: each stroke, on or off, is one Undo step back to the exact bytes, and Redo brings it back', () => {
  for (const [moves, perfect] of [[STAIR, true], [STAIR, false], [CORNER, true], [CORNER, false]]) {
    open(W, H, base);
    const idx = s().historyIndex;
    stroke(moves, perfect);
    const drawn = new Uint8ClampedArray(s().pixels);
    if (s().historyIndex !== idx + 1) return { ok: false, detail: { perfect, idx: s().historyIndex } };
    s().undo();
    if (!sameBuf(s().pixels, base)) return { ok: false, detail: { perfect, undo: 'not the bytes before' } };
    s().redo();
    if (!sameBuf(s().pixels, drawn)) return { ok: false, detail: { perfect, redo: 'not the stroke' } };
  }
  return true;
});
attempt('ED-17 a6: the toggle is off by default (no option passed draws as today)', () => {
  open(W, H, base);
  s().beginStroke();
  s().paintPixel(STAIR[0][0], STAIR[0][1], INK_HEX);
  for (let i = 1; i < STAIR.length; i++) s().paintLine(STAIR[i - 1][0], STAIR[i - 1][1], STAIR[i][0], STAIR[i][1], INK_HEX);
  s().endStroke();
  return sameBuf(s().pixels, expected(base, W, H, STAIR));
});

// =====================================================================
// The maths (src/lib/pixelPerfect.ts)
// =====================================================================
const cellsOf = (list) => key(list);
attempt('ED-17 b1: a one-pixel side loses its corner: right four then down one ends without (4,0)', () =>
  cellsOf(P.perfectCells([[0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [4, 1]])) === cellsOf([[0, 0], [1, 0], [2, 0], [3, 0], [4, 1]]));
attempt('ED-17 b2: a 2:1 line drawn freehand comes out a clean 2:1 line', () =>
  cellsOf(P.perfectCells([[0, 0], [1, 0], [2, 0], [2, 1], [3, 1], [4, 1], [4, 2], [5, 2], [6, 2]]))
  === cellsOf([[0, 0], [1, 0], [2, 1], [3, 1], [4, 2], [5, 2], [6, 2]]));
attempt('ED-17 b3: a steep line drawn freehand has no doubled corner left', () => {
  const kept = P.perfectCells([[0, 0], [0, 1], [0, 2], [1, 2], [1, 3], [1, 4], [1, 5], [2, 5], [2, 6]]);
  return noL(kept) && cellsOf(kept) === cellsOf([[0, 0], [0, 1], [1, 2], [1, 3], [1, 4], [2, 5], [2, 6]]);
});
attempt('ED-17 b4: the same cell twice in a row counts once', () =>
  cellsOf(P.perfectCells([[0, 0], [0, 0], [1, 0], [1, 0], [1, 1]])) === cellsOf([[0, 0], [1, 1]]));
attempt('ED-17 b5: a side of two pixels before and two after is deliberate; one after (the stroke ends) is not', () =>
  cellsOf(P.perfectCells([[0, 0], [1, 0], [2, 0], [2, 1], [2, 2]])) === cellsOf([[0, 0], [1, 0], [2, 0], [2, 1], [2, 2]])
  && cellsOf(P.perfectCells([[1, 0], [2, 0], [2, 1], [2, 2]])) === cellsOf([[1, 0], [2, 1], [2, 2]])
  && cellsOf(P.perfectCells([[0, 0], [1, 0], [2, 0], [2, 1]])) === cellsOf([[0, 0], [1, 0], [2, 1]]));
attempt('ED-17 b6: perfectStep reports each cell it takes out and each it puts back', () => {
  const st = P.startPerfectStroke(0, 0);
  const r = [[1, 0], [2, 0], [2, 1], [2, 2]].map(([x, y]) => P.perfectStep(st, x, y));
  return key(r) === key([{ out: null, back: null }, { out: null, back: null }, { out: [2, 0], back: null }, { out: null, back: [2, 0] }]);
});
attempt('ED-17 b7: cells that only touch at a corner, or that jump, are never taken for an L', () =>
  cellsOf(P.perfectCells([[0, 0], [3, 0], [1, 1]])) === cellsOf([[0, 0], [3, 0], [1, 1]])
  && cellsOf(P.perfectCells([[0, 0], [1, 1], [2, 2], [3, 3]])) === cellsOf([[0, 0], [1, 1], [2, 2], [3, 3]])
  && cellsOf(P.perfectCells([[0, 0], [1, 0], [3, 1]])) === cellsOf([[0, 0], [1, 0], [3, 1]]));
attempt('ED-17 b8: going back over the last pixel takes nothing out', () =>
  cellsOf(P.perfectCells([[0, 0], [1, 0], [0, 0]])) === cellsOf([[0, 0], [1, 0], [0, 0]]));
attempt('ED-17 b9: a corner after a diagonal step has a side of one pixel: it stays out though the side after runs on', () =>
  cellsOf(P.perfectCells([[0, 1], [1, 0], [2, 0], [2, 1], [2, 2]])) === cellsOf([[0, 1], [1, 0], [2, 1], [2, 2]]));
function noL(cells) {
  for (let i = 2; i < cells.length; i++) {
    const [a, b, c] = [cells[i - 2], cells[i - 1], cells[i]];
    const diag = Math.abs(a[0] - c[0]) === 1 && Math.abs(a[1] - c[1]) === 1;
    const orth = Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]) === 1 && Math.abs(b[0] - c[0]) + Math.abs(b[1] - c[1]) === 1;
    if (diag && orth) {
      // Allowed only as a deliberate corner: two before and two after, each straight.
      const before = i >= 3 ? cells[i - 3] : null;
      const after = i + 1 < cells.length ? cells[i + 1] : null;
      const ok = before && after && b[0] - a[0] === a[0] - before[0] && b[1] - a[1] === a[1] - before[1] && after[0] - c[0] === c[0] - b[0] && after[1] - c[1] === c[1] - b[1];
      if (!ok) return false;
    }
  }
  return true;
}

// =====================================================================
// The stroke in the store
// =====================================================================
// A seeded walk of 8-neighbour steps, mostly orthogonal (a slow hand), with
// a turn now and then, and pointer reports that skip cells (a fast hand).
function rng(seed) { let x = seed >>> 0; return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; }; }
function walk(r, W, H, n) {
  const cells = [[Math.floor(r() * W), Math.floor(r() * H)]];
  let d = [1, 0];
  for (let i = 0; i < n; i++) {
    const t = r();
    if (t < 0.25) d = [[1, 0], [0, 1], [-1, 0], [0, -1]][Math.floor(r() * 4)];
    else if (t < 0.35) d = [[1, 1], [1, -1], [-1, 1], [-1, -1]][Math.floor(r() * 4)];
    const [x, y] = cells[cells.length - 1];
    const nx = Math.min(W - 1, Math.max(0, x + d[0]));
    const ny = Math.min(H - 1, Math.max(0, y + d[1]));
    cells.push([nx, ny]);
  }
  return cells;
}
// The pointer reports: a subset of the walk's cells. Segments between them
// are drawn as straight lines by paintLine, so the cells the stroke covers
// are the lines through the reports.
function reports(r, cells) {
  const out = [cells[0]];
  let i = 0;
  while (i < cells.length - 1) { i = Math.min(cells.length - 1, i + 1 + (r() < 0.3 ? Math.floor(r() * 4) : 0)); out.push(cells[i]); }
  return out;
}
function coveredCells(moves) {
  const all = [moves[0]];
  for (let i = 1; i < moves.length; i++) for (const c of T.linePoints(moves[i - 1][0], moves[i - 1][1], moves[i][0], moves[i][1])) all.push(c);
  return all;
}
attempt('ED-17 c1: 300 seeded strokes, one cell or several per report: the picture is the base with ink at exactly the cells the maths keeps', () => {
  const r = rng(17);
  const WW = 24, HH = 20;
  const pic = picture(WW, HH, (put) => { for (let i = 0; i < 40; i++) put(i % WW, (i * 7) % HH, [i * 5, 200 - i, 90, 255]); });
  for (let k = 0; k < 300; k++) {
    const moves = reports(r, walk(r, WW, HH, 10 + Math.floor(r() * 50)));
    open(WW, HH, pic);
    stroke(moves, true);
    const want = expected(pic, WW, HH, P.perfectCells(coveredCells(moves)));
    if (!sameBuf(s().pixels, want)) return { ok: false, detail: { k, moves: moves.slice(0, 12), diff: diffCells(s().pixels, want, WW).slice(0, 6) } };
  }
  return true;
});
attempt('ED-17 c2: with Mirror on (and Top and bottom too), the same: ink at the kept cells and their partners; a corner and its partners go back to their own pixels', () => {
  const r = rng(29);
  const WW = 15, HH = 12;
  // Every pixel differs from the ink and from its partners.
  const pic = picture(WW, HH, (put) => { for (let y = 0; y < HH; y++) for (let x = 0; x < WW; x++) if ((x + y) % 3 === 0) put(x, y, [x * 9, y * 13, 77, 255]); });
  for (const horizontal of [false, true]) {
    for (let k = 0; k < 150; k++) {
      const moves = reports(r, walk(r, WW, HH, 8 + Math.floor(r() * 30)));
      open(WW, HH, pic);
      s().setMirror(true);
      s().setMirrorHorizontal(horizontal);
      stroke(moves, true);
      const want = expected(pic, WW, HH, P.perfectCells(coveredCells(moves)), (x, y) => T.mirrorPartners(x, y, WW, HH, horizontal));
      if (!sameBuf(s().pixels, want)) return { ok: false, detail: { horizontal, k, moves: moves.slice(0, 12), diff: diffCells(s().pixels, want, WW).slice(0, 6) } };
    }
  }
  return true;
});
attempt('ED-17 c3: a stroke that crosses itself keeps a corner it painted earlier in the same stroke', () => {
  // Down column 2, then back across row 3 and up through (2,3)'s neighbour:
  // the L at (2,3) on the way back would take a cell the first pass painted.
  const moves = [[2, 0], [2, 1], [2, 2], [2, 3], [2, 4], [2, 5], [3, 5], [4, 5], [4, 4], [3, 4], [3, 3], [2, 3], [2, 2]];
  open(W, H, base);
  stroke(moves, true);
  const kept = P.perfectCells(coveredCells(moves));
  const want = expected(base, W, H, kept);
  return { ok: sameBuf(s().pixels, want) && key(at(s().pixels, W, 2, 3)) === key(INK), detail: diffCells(s().pixels, want, W) };
});
attempt('ED-17 c4: a brush larger than 1 px draws as today with the toggle on', () => {
  for (const size of [2, 3, 4]) {
    open(W, H, base); s().setBrushSize(size); stroke(STAIR, false); const off = new Uint8ClampedArray(s().pixels);
    open(W, H, base); s().setBrushSize(size); stroke(STAIR, true);
    if (!sameBuf(s().pixels, off)) return { ok: false, detail: { size } };
  }
  return true;
});
attempt('ED-17 c5: a second finger (cancelStroke) puts the picture back, and the next stroke starts fresh', () => {
  open(W, H, base);
  s().beginStroke();
  s().paintPixel(0, 1, INK_HEX);
  s().paintLine(0, 1, 1, 1, INK_HEX, { pixelPerfect: true });
  s().cancelStroke();
  if (!sameBuf(s().pixels, base) || s().historyIndex !== 0) return { ok: false, detail: 'cancel' };
  // Begins next to where the cancelled stroke ended: no L may join them.
  stroke([[1, 2], [2, 2], [2, 3]], true);
  return sameBuf(s().pixels, expected(base, W, H, [[1, 2], [2, 3]]));
});
attempt('ED-17 c9: after a stroke ends, a move with no pointer down first never reaches back into it', () => {
  open(W, H, base);
  stroke([[0, 3], [1, 3]], true);
  const after = new Uint8ClampedArray(s().pixels);
  // (0,3), (1,3) then (1,4) would be an L whose middle is the ended stroke's.
  s().paintLine(1, 4, 2, 4, INK_HEX, { pixelPerfect: true });
  return key(at(s().pixels, W, 1, 3)) === key(INK) && key(at(after, W, 1, 3)) === key(INK);
});
attempt('ED-17 c5b: a stroke cancelled, the picture changed (a Fill), then a stroke: its corners go back to the picture as it is now', () => {
  open(W, H, base);
  s().beginStroke();
  s().paintPixel(0, 1, INK_HEX);
  s().paintLine(0, 1, 1, 1, INK_HEX, { pixelPerfect: true });
  s().cancelStroke();
  const RED = [200, 30, 30, 255];
  const filled = new Uint8ClampedArray(base);
  for (let p = 0; p < W * H; p++) filled.set(RED, p * 4);
  s().commitWhole(filled);
  stroke(STAIR, true);
  return sameBuf(s().pixels, expected(filled, W, H, STAIR_CLEAN));
});
// AUDIT ED-17 r1 L1: the stroke's copy of the picture held through
// Undo, Redo and Flip image pressed mid-stroke, so a corner taken out
// afterwards brought back the picture from before the key. Now the stroke
// begins afresh from the picture as it is whenever anything else wrote it.
const DAB = [40, 90, 200, 255];
const DAB_HEX = '#285ac8';
function dab(x, y) { s().beginStroke(); s().paintPixel(x, y, DAB_HEX); s().endStroke(); }
attempt('ED-17 c10: Undo pressed mid-stroke: a corner taken out afterwards goes back to the picture after the Undo, not the undone dab', () => {
  open(W, H, base);
  dab(4, 3);
  const opts = { pixelPerfect: true };
  s().beginStroke();
  s().paintPixel(1, 3, INK_HEX);
  s().paintLine(1, 3, 2, 3, INK_HEX, opts);
  s().paintLine(2, 3, 3, 3, INK_HEX, opts);
  s().undo();
  s().paintLine(3, 3, 4, 3, INK_HEX, opts);
  s().paintLine(4, 3, 4, 4, INK_HEX, opts);
  s().endStroke();
  const want = expected(base, W, H, [[3, 3], [4, 4]]);
  return { ok: sameBuf(s().pixels, want), detail: { at43: at(s().pixels, W, 4, 3), diff: diffCells(s().pixels, want, W) } };
});
attempt('ED-17 c11: Redo pressed mid-stroke: a corner taken out afterwards keeps the redone dab', () => {
  open(W, H, base);
  dab(4, 3);
  s().undo();
  const opts = { pixelPerfect: true };
  s().beginStroke();
  s().paintPixel(1, 3, INK_HEX);
  s().paintLine(1, 3, 2, 3, INK_HEX, opts);
  s().paintLine(2, 3, 3, 3, INK_HEX, opts);
  s().redo();
  const redone = new Uint8ClampedArray(s().pixels);
  s().paintLine(3, 3, 4, 3, INK_HEX, opts);
  s().paintLine(4, 3, 4, 4, INK_HEX, opts);
  s().endStroke();
  const want = expected(redone, W, H, [[3, 3], [4, 4]]);
  return { ok: sameBuf(s().pixels, want) && key(at(s().pixels, W, 4, 3)) === key(DAB), detail: diffCells(s().pixels, want, W) };
});
attempt('ED-17 c12: Flip image mid-stroke: a corner taken out afterwards goes back to the flipped picture', () => {
  // A pixel at (2,3) lands on (6,3) when the 9 px wide picture flips.
  const GREEN = [10, 200, 120, 255];
  const pic = picture(W, H, (put) => { put(2, 3, GREEN); });
  open(W, H, pic);
  const opts = { pixelPerfect: true };
  s().beginStroke();
  s().paintPixel(4, 3, INK_HEX);
  s().paintLine(4, 3, 5, 3, INK_HEX, opts);
  s().flipHorizontal();
  const flipped = new Uint8ClampedArray(s().pixels);
  s().paintLine(5, 3, 6, 3, INK_HEX, opts);
  s().paintLine(6, 3, 6, 4, INK_HEX, opts);
  s().endStroke();
  const want = expected(flipped, W, H, [[5, 3], [6, 4]]);
  return { ok: sameBuf(s().pixels, want) && key(at(s().pixels, W, 6, 3)) === key(GREEN), detail: diffCells(s().pixels, want, W) };
});
attempt('ED-17 c13: the brush widened and narrowed mid-stroke: a corner the wide brush painted keeps its ink (AUDIT r1 mutant B8)', () => {
  open(W, H, base);
  const opts = { pixelPerfect: true };
  s().beginStroke();
  s().paintPixel(0, 5, INK_HEX);
  s().paintLine(0, 5, 1, 5, INK_HEX, opts);
  s().setBrushSize(2);
  s().paintLine(1, 5, 5, 5, INK_HEX, opts);
  s().setBrushSize(1);
  s().paintLine(5, 5, 5, 4, INK_HEX, opts);
  s().paintLine(5, 4, 6, 4, INK_HEX, opts);
  s().endStroke();
  // A 2 px stamp at (x, 5) covers x - 1 to x, rows 4 and 5: (5,4) is the wide brush's.
  return key(at(s().pixels, W, 5, 4)) === key(INK) && key(at(s().pixels, W, 6, 4)) === key(INK);
});
attempt('ED-17 c6: the Eraser keeps today\'s stroke (it takes no option)', () => {
  const inked = expected(base, W, H, [[0, 0], [1, 0], [2, 0], [3, 0], [0, 1], [1, 1], [2, 1], [3, 1]]);
  open(W, H, inked);
  s().beginStroke();
  s().erasePixel(0, 0);
  s().eraseLine(0, 0, 1, 0);
  s().eraseLine(1, 0, 1, 1);
  s().eraseLine(1, 1, 2, 1);
  s().endStroke();
  return s().erasePixel.length === 2 && s().eraseLine.length === 4
    && [[0, 0], [1, 0], [1, 1], [2, 1]].every(([x, y]) => at(s().pixels, W, x, y)[3] === 0);
});
attempt('ED-17 c7: a stroke that changes nothing adds no step, toggle on', () => {
  const inked = expected(base, W, H, STAIR_CLEAN);
  open(W, H, inked);
  // Along the clean diagonal only: every cell is ink already.
  stroke(STAIR_CLEAN, true);
  return s().historyIndex === 0 && sameBuf(s().pixels, inked);
});
attempt('ED-17 c8: the dirty box covers every pixel a move changed, corners put back included', () => {
  open(W, H, base);
  s().setMirror(true);
  const opts = { pixelPerfect: true };
  // Right then down, and down then right: a corner put back, and its
  // mirror partner, can sit outside the move's own cells.
  const DOWN_RIGHT = STAIR.map(([x, y]) => [y - 1, x + 1]);
  for (const moves of [STAIR, DOWN_RIGHT, CORNER]) {
    s().beginStroke();
    s().paintPixel(moves[0][0], moves[0][1], INK_HEX);
    let before = new Uint8ClampedArray(s().pixels);
    for (let i = 1; i < moves.length; i++) {
      s().paintLine(moves[i - 1][0], moves[i - 1][1], moves[i][0], moves[i][1], INK_HEX, opts);
      const box = s().lastDirtyRect;
      const changed = diffCells(before, s().pixels, W);
      const inside = changed.every(([x, y]) => box && x >= box.x && x < box.x + box.w && y >= box.y && y < box.y + box.h);
      if (!inside) return { ok: false, detail: { i, box, changed } };
      before = new Uint8ClampedArray(s().pixels);
    }
    s().endStroke();
  }
  return true;
});

// =====================================================================
// The words and the control (DESIGN 2026-11-30-131)
// =====================================================================
attempt('ED-17 d1: the words', () =>
  P.PIXEL_PERFECT_LABEL === 'Pixel-perfect'
  && P.PIXEL_PERFECT_HELP === 'Removes the doubled corner pixels from 1 px lines.'
  && P.PIXEL_PERFECT_HELP_WIDE === 'Works with a 1 px brush.'
  && P.PIXEL_PERFECT_TITLE === 'Pixel-perfect: no doubled corners on 1 px lines');
const body = fs.readFileSync(path.join(ROOT, 'src/components/sprites/PixelEditorBody.tsx'), 'utf8');
attempt('ED-17 d2: a checkbox under Brush size, for the Pencil only, off until this browser says otherwise', () =>
  /if \(tool === 'pencil'\) \{\s*rows\.push\(\s*<div key="pixelperfect"/.test(body)
  && /useState\(false\);\s*\/\/ ED-17/.test(body)
  && /localStorage\.getItem\(PIXEL_PERFECT_KEY\) === '1'/.test(body)
  && /localStorage\.setItem\(PIXEL_PERFECT_KEY, on \? '1' : '0'\)/.test(body)
  && body.indexOf('key="brush"') < body.indexOf('key="pixelperfect"'));
attempt('ED-17 d3: with a brush over 1 px it is dimmed and still focusable (aria-disabled, not disabled), keeps its value, and says why', () =>
  /aria-disabled=\{brushSize !== 1 \|\| undefined\}/.test(body)
  && /onChange=\{\(e\) => \{ if \(brushSize === 1\) changePixelPerfect\(e\.target\.checked\); \}\}/.test(body)
  && /\{brushSize === 1 \? PIXEL_PERFECT_HELP : PIXEL_PERFECT_HELP_WIDE\}/.test(body)
  && /title=\{PIXEL_PERFECT_TITLE\}/.test(body)
  && !/key="pixelperfect"[\s\S]{0,900}\sdisabled=\{/.test(body));
attempt('ED-17 d4: only the Pencil\'s moves pass the option (its pointer down\'s cell is never taken out); the Eraser\'s calls do not', () =>
  /paintPixel\(x, y, color\);/.test(body)
  && /paintLine\(x0, y0, x1, y1, color, \{ pixelPerfect: pixelPerfectRef\.current \}\)/.test(body)
  && /erasePixel\(x, y\);/.test(body) && /eraseLine\(x0, y0, x1, y1\);/.test(body));
attempt('ED-17 d5: no new key and nothing new in the status line', () =>
  !/PIXEL_PERFECT[A-Z_]*\s*\}[^\n]*setStatus|announce\([^)]*[Pp]ixel-perfect/.test(body));

console.log(failed === 0 ? 'all passed' : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
