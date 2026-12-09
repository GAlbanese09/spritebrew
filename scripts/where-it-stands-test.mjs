// scripts/where-it-stands-test.mjs
//
// Offline tests for "Where it stands" (headroom Part 2; build/headroom-part2-
// spec.md, approved by HQ 2026-12-08-017, words by DESIGN -012): a two-way
// switch in step 2 under Room to move. Centered is today's placement, byte
// for byte, and the default; On the ground puts the figure's lowest opaque
// row, as drawn, max(2, round(T x 0.04)) px above the frame's bottom edge,
// centred across on its opaque columns with floor (an odd pixel goes on the
// right), and never higher than Centered puts it (DESIGN 2026-12-08-030 1):
// the bottom gap is the smaller of the two, so a tall figure keeps Centered's
// row. After a move that cannot be made, one amber line says so (-030 2).
// Placement never
// changes the size: whole pixels holds. A character with Auto-Prep's base
// re-fits; one with pixel edits (or kept from before) is moved as it stands,
// every pixel together, and pressing back gives its picture byte for byte.
// The setting is saved with the other Animate settings and templates; an old
// save reads Centered.
// Run from the repo root: `node scripts/where-it-stands-test.mjs`. Bundles
// src/lib/pixelFit.ts, roomToMove.ts, animateConfig.ts and animateCharacter.ts
// with esbuild into local/.where-it-stands-test/ (gitignored). Every picture
// here is made up. Prints only case names and pass or fail.

import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
async function load(name) {
  const out = path.join(ROOT, 'local', '.where-it-stands-test', `${name}.mjs`);
  await build({
    entryPoints: [path.join(ROOT, `src/lib/${name}.ts`)],
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile: out,
    logLevel: 'silent',
    tsconfig: path.join(ROOT, 'tsconfig.json'),
  });
  return import(pathToFileURL(out).href);
}
const pf = await load('pixelFit');
const words = await load('roomToMove');
const ch = await load('animateCharacter');

// A localStorage for the config loaders, in node, before animateConfig loads.
const store = new Map();
globalThis.window = {
  localStorage: {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  },
};
const cfg = await load('animateConfig');

let failed = 0;
function check(name, ok) {
  console.log(`${ok ? 'pass' : 'FAIL'} ${name}`);
  if (!ok) failed++;
}
function attempt(name, fn) {
  let ok = false;
  try { ok = fn() === true; } catch { ok = false; }
  check(name, ok);
}
async function attemptAsync(name, fn) {
  let ok = false;
  try { ok = (await fn()) === true; } catch { ok = false; }
  check(name, ok);
}

// ── Made-up pictures (as scripts/pixel-fit-test.mjs draws them) ──
function canvas(W, H) { return { width: W, height: H, data: new Uint8ClampedArray(W * H * 4) }; }
function set(img, x, y, r, g, b, a = 255) { const i = (y * img.width + x) * 4; img.data[i] = r; img.data[i + 1] = g; img.data[i + 2] = b; img.data[i + 3] = a; }
function get(img, x, y) { const i = (y * img.width + x) * 4; return [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]]; }
function figure(w, h, W = w, H = h, x0 = 0, y0 = 0) {
  const img = canvas(W, H);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const edge = x === 0 || y === 0 || x === w - 1 || y === h - 1;
    if (edge) set(img, x0 + x, y0 + y, 20, 12, 30);
    else set(img, x0 + x, y0 + y, 60 + ((x * 7 + y * 3) % 150), 90 + ((x + y) % 2) * 40, 120);
  }
  return img;
}
function blowUp(img, n) {
  const out = canvas(img.width * n, img.height * n);
  for (let y = 0; y < out.height; y++) for (let x = 0; x < out.width; x++) set(out, x, y, ...get(img, (x / n) | 0, (y / n) | 0));
  return out;
}
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const gapOf = (T) => Math.max(2, Math.round(T * 0.04));

// The box round every pixel that is not clear, in a T by T frame.
function opaqueBox(data, W, H = W) {
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (data[(y * W + x) * 4 + 3] !== 0) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return x1 < 0 ? null : { x0, y0, x1, y1, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
function crop(data, W, b) {
  const out = [];
  for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) { const i = (y * W + x) * 4; out.push(data[i], data[i + 1], data[i + 2], data[i + 3]); }
  return out;
}

// Today's fit (main d5b74727, before this change), written out here on its
// own: trimmed to the figure, reduced to its own pixel size, scaled by k or
// shrunk to 1/k keeping each block's top-left pixel, and centred with
// Math.round on the drawn box. The plan (nativeScale, pixelFitPlan) is
// unchanged by this change and is pixel-fit-test.mjs's to hold.
function today(src, T, p) {
  const out = new Uint8ClampedArray(T * T * 4);
  const b = opaqueBox(src.data, src.width, src.height);
  if (!b) return out;
  const box = new Uint8ClampedArray(b.w * b.h * 4);
  for (let y = 0; y < b.h; y++) box.set(src.data.subarray(((b.y0 + y) * src.width + b.x0) * 4, ((b.y0 + y) * src.width + b.x0 + b.w) * 4), y * b.w * 4);
  const n = pf.nativeScale(box, b.w, b.h);
  const fit = pf.pixelFitPlan(b.w / n, b.h / n, T, p, n);
  const ox = Math.round((T - fit.width) / 2), oy = Math.round((T - fit.height) / 2);
  for (let y = 0; y < fit.height; y++) for (let x = 0; x < fit.width; x++) {
    const ax = fit.mode === 'up' ? Math.floor(x / fit.k) : x * fit.k;
    const ay = fit.mode === 'up' ? Math.floor(y / fit.k) : y * fit.k;
    const from = (ay * n * b.w + ax * n) * 4, to = ((oy + y) * T + ox + x) * 4;
    for (let c = 0; c < 4; c++) out[to + c] = box[from + c];
  }
  return out;
}

// The shapes of pixel-fit-test 2's cells, and a few more: one exactly as
// tall as the frame less the gap, one a pixel taller, a 3x blow-up, a single
// pixel, and margins round a figure.
// AUDIT 2026-12-08-020 L1: shrinks whose drawn top row, or first column, is
// clear (pixels on odd places only), so the figure stands on its opaque box,
// not its drawn box.
function topClear() {
  const img = canvas(40, 101);
  const body = figure(40, 100);
  img.data.set(body.data, 40 * 4);
  for (let x = 1; x < 40; x += 2) set(img, x, 0, 200, 40, 40);
  return img;
}
// Round 2's mutant N3: a shrink as tall as the frame whose last drawn row
// is clear (feet on odd columns, 127 tall, by half at 64). Centered's
// opaque lowest row is 62, inside the gap, so it keeps 62, not the drawn
// box's 63.
function feetTall() {
  const img = canvas(40, 127);
  img.data.set(figure(40, 126).data, 0);
  for (let x = 1; x < 40; x += 2) set(img, x, 126, 200, 40, 40);
  return img;
}
function leftClear() {
  const img = canvas(41, 100);
  const body = figure(40, 100);
  for (let y = 0; y < 100; y++) img.data.set(body.data.subarray(y * 40 * 4, (y + 1) * 40 * 4), (y * 41 + 1) * 4);
  for (let y = 1; y < 100; y += 2) set(img, 0, y, 40, 200, 40);
  return img;
}
const SHAPES = [
  ['25x54', () => figure(25, 54)], ['50x108', () => figure(50, 108)], ['48x49', () => figure(48, 49)],
  ['55x140', () => figure(55, 140)], ['100x300', () => figure(100, 300)], ['33x33', () => figure(33, 33)],
  ['64x64', () => figure(64, 64)], ['104x140', () => figure(104, 140)], ['30x61', () => figure(30, 61)],
  ['30x62', () => figure(30, 62)], ['25x54 at 3x', () => blowUp(figure(25, 54), 3)], ['1x1', () => figure(1, 1)],
  ['25x54 in margins', () => figure(25, 54, 61, 80, 17, 9)], ['clear', () => canvas(40, 40)],
  ['top row clear when shrunk', topClear], ['first column clear when shrunk', leftClear],
  ['as tall as the frame, last row clear when shrunk', feetTall],
];
const FRAMES = [32, 64, 128, 256];
const PCTS = [50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 100];

// ── 1. The rule (spec 2) ──
check('1a: the ground gap is 4% of the frame, at least 2: 2, 3, 5 and 10 at 32, 64, 128 and 256',
  typeof pf.groundGap === 'function' && [2, 3, 5, 10].every((g, i) => pf.groundGap(FRAMES[i]) === g));
attempt('1b: Centered is byte for byte today\'s fit, by default and when asked, at every shape, frame and size here', () => {
  for (const [, make] of SHAPES) { const src = make(); for (const T of FRAMES) for (const p of PCTS) {
    const want = today(src, T, p);
    const a = pf.fitPixels(src, T, p), b = pf.fitPixels(src, T, p, 'center');
    if (!same(a.data, want) || !same(b.data, want)) return false;
    if (a.fit.anchor !== 'center' || a.fit.grounded !== false || b.fit.anchor !== 'center' || b.fit.grounded !== false) return false;
  } }
  return true;
});
attempt('1c: placement never changes the size: the plan is the same either way (whole pixels holds)', () => {
  for (const [, make] of SHAPES) { const src = make(); for (const T of FRAMES) for (const p of PCTS) {
    const c = pf.fitPixels(src, T, p, 'center').fit, g = pf.fitPixels(src, T, p, 'ground').fit;
    for (const k of ['native', 'mode', 'k', 'frame', 'pct', 'width', 'height', 'usedPct', 'betterFrame']) if (c[k] !== g[k]) return false;
  } }
  return true;
});
let grounded = 0, kept = 0;
attempt('1d: On the ground: the lowest opaque row is T - 1 - gap or Centered\'s, whichever is lower; the side gaps differ by at most 1 (extra on the right); the pixels are the centred picture\'s, moved; grounded', () => {
  for (const [, make] of SHAPES) { const src = make(); for (const T of FRAMES) for (const p of PCTS) {
    const c = pf.fitPixels(src, T, p, 'center'), g = pf.fitPixels(src, T, p, 'ground');
    const bc = opaqueBox(c.data, T);
    if (!bc) { if (g.fit.grounded !== false || !same(g.data, c.data)) return false; continue; }
    const bg = opaqueBox(g.data, T);
    const left = bg.x0, right = T - 1 - bg.x1;
    if (bg.y1 !== Math.max(bc.y1, T - 1 - gapOf(T)) || right - left < 0 || right - left > 1) return false;
    if (g.fit.anchor !== 'ground' || g.fit.grounded !== true) return false;
    if (!same(crop(g.data, T, bg), crop(c.data, T, bc))) return false;
    let n = 0, m = 0; for (let i = 3; i < c.data.length; i += 4) { if (c.data[i]) n++; if (g.data[i]) m++; }
    if (n !== m) return false;
    if (bg.y1 === bc.y1) kept++;
    grounded++;
  } }
  return grounded > 200 && kept > 20;
});
attempt('1e: never higher than Centered: for every height from T - 2 x gap to T, at 32, 64, 128 and 256, the lowest row On the ground is at or below Centered\'s, and is Centered\'s where Centered leaves no more than the gap', () => {
  for (const T of FRAMES) for (let h = T - 2 * pf.groundGap(T); h <= T; h++) {
    const src = figure(Math.min(20, T - 4), h);
    const c = pf.fitPixels(src, T, 100, 'center'), g = pf.fitPixels(src, T, 100, 'ground');
    const bc = opaqueBox(c.data, T), bg = opaqueBox(g.data, T);
    const gapC = T - 1 - bc.y1;
    if (bg.y1 < bc.y1) return false;
    if (gapC <= pf.groundGap(T) ? bg.y1 !== bc.y1 : bg.y1 !== T - 1 - pf.groundGap(T)) return false;
    if (g.fit.grounded !== true || bg.h !== bc.h) return false;
  }
  return true;
});
attempt('1f: the edges: 61 and 62 tall at 64 keep Centered\'s row (62), 59 tall keeps 61, 124 tall at 128 keeps 125, and 55 tall at 64 goes down from 59 to 60; all on the ground', () => {
  const at = (w, h, T) => { const g = pf.fitPixels(figure(w, h), T, 100, 'ground'); return [opaqueBox(g.data, T).y1, g.fit.grounded]; };
  const [a, ga] = at(30, 61, 64), [b, gb] = at(30, 62, 64), [c, gc] = at(30, 62, 128), [d, gd] = at(30, 55, 64), [e, ge] = at(30, 59, 64);
  const d0 = opaqueBox(pf.fitPixels(figure(30, 55), 64, 100).data, 64).y1;
  return a === 62 && b === 62 && c === 125 && e === 61 && d0 === 59 && d === 60 && ga && gb && gc && gd && ge && pf.fitPixels(figure(30, 62), 128, 100).fit.height === 124;
});
// A shrink can drop the figure's last row: a body 40 by 100 with a row of
// feet on odd columns only, shrunk by half at 64, keeps columns 0, 2, 4...
// so its last drawn row (the feet) is clear. It stands on the row it shows.
function feet() {
  const img = canvas(40, 101);
  const body = figure(40, 100);
  img.data.set(body.data, 0);
  for (let x = 1; x < 40; x += 2) set(img, x, 100, 200, 40, 40);
  return img;
}
attempt('1g: a shrink whose last row drops grounds on its drawn row, not its drawn box', () => {
  const g = pf.fitPixels(feet(), 64, 100, 'ground');
  const b = opaqueBox(g.data, 64);
  return g.fit.mode === 'down' && g.fit.k === 2 && g.fit.height === 51 && b.h === 50 && b.y1 === 64 - 1 - 3 && g.fit.grounded === true;
});
attempt('1j: a shrink whose top row, or first column, drops stands on what it shows: its lowest row, its sides and its pixels as Centered draws them (AUDIT -020 L1)', () => {
  for (const make of [topClear, leftClear]) for (const T of [32, 64]) {
    const c = pf.fitPixels(make(), T, 100, 'center'), g = pf.fitPixels(make(), T, 100, 'ground');
    const bc = opaqueBox(c.data, T), bg = opaqueBox(g.data, T);
    const left = bg.x0, right = T - 1 - bg.x1;
    if (g.fit.mode !== 'down') return false;
    if (bg.y1 !== Math.max(bc.y1, T - 1 - pf.groundGap(T)) || right - left < 0 || right - left > 1) return false;
    if (!same(crop(g.data, T, bg), crop(c.data, T, bc))) return false;
  }
  const t = pf.fitPixels(topClear(), 64, 100), l = pf.fitPixels(leftClear(), 64, 100);
  const bt = opaqueBox(t.data, 64), bl = opaqueBox(l.data, 64);
  return bt.y0 === Math.round((64 - t.fit.height) / 2) + 1 && bl.x0 === Math.round((64 - l.fit.width) / 2) + 1;
});
attempt('1k: a shrink as tall as the frame whose last row drops keeps Centered\'s opaque row (62 at 64), not its drawn box\'s (63)', () => {
  const c = pf.fitPixels(feetTall(), 64, 100, 'center'), g = pf.fitPixels(feetTall(), 64, 100, 'ground');
  return c.fit.mode === 'down' && c.fit.height === 64 && opaqueBox(c.data, 64).y1 === 62 && opaqueBox(g.data, 64).y1 === 62 && g.fit.grounded === true;
});
attempt('1h: across, the figure is centred on its opaque columns with floor: 25 wide at 64 has 19 on the left and 20 on the right', () => {
  const g = pf.fitPixels(figure(25, 54), 64, 100, 'ground');
  const b = opaqueBox(g.data, 64);
  return b.x0 === 19 && 64 - 1 - b.x1 === 20 && b.y1 === 60;
});
attempt('1i: no colour is made up and no alpha changes on the ground', () => {
  const src = figure(48, 49);
  const colours = new Set(); for (let i = 0; i < src.data.length; i += 4) colours.add(src.data.slice(i, i + 4).join());
  for (const T of FRAMES) for (const p of [50, 65, 100]) {
    const { data } = pf.fitPixels(src, T, p, 'ground');
    for (let i = 0; i < data.length; i += 4) { if (data[i + 3] === 0) continue; if (!colours.has(data.slice(i, i + 4).join())) return false; }
  }
  return true;
});

// ── 2. Moving a picture as it stands (placeFigure; spec 2, "Changing it") ──
// A 2x fit at 128 with two pixel edits: one on the body and one sparkle
// clear of it, which counts as part of the figure as drawn.
function edited() {
  const first = pf.fitPixels(figure(25, 54), 128, 100);
  const img = { width: 128, height: 128, data: new Uint8ClampedArray(first.data) };
  set(img, 39 + 7, 10 + 31, 250, 250, 10);
  set(img, 100, 6, 10, 250, 250);
  return img;
}
// The single offset that takes every pixel of a to b, or null.
function moved(a, b, T) {
  const ba = opaqueBox(a.data, T), bb = opaqueBox(b.data, T);
  if (!ba || !bb) return null;
  const dx = bb.x0 - ba.x0, dy = bb.y0 - ba.y0;
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const want = (x - dx >= 0 && x - dx < T && y - dy >= 0 && y - dy < T) ? get(a, x - dx, y - dy) : [0, 0, 0, 0];
    const got = get(b, x, y);
    if (want[3] === 0 && got[3] === 0) continue;
    if (!same(want, got)) return null;
  }
  let n = 0, m = 0; for (let i = 3; i < a.data.length; i += 4) { if (a.data[i]) n++; if (b.data[i]) m++; }
  return n === m ? { dx, dy } : null;
}
attempt('2a: placeFigure on an edited picture moves every pixel together and changes none; it stands at T - 1 - gap', () => {
  const src = edited();
  const r = pf.placeFigure(src, 128, 'ground');
  const out = { width: 128, height: 128, data: r.data };
  const b = opaqueBox(r.data, 128);
  const left = b.x0, right = 127 - b.x1;
  return r.grounded === true && moved(src, out, 128) !== null && b.y1 === 122 && right - left >= 0 && right - left <= 1;
});
attempt('2b: placeFigure Centered on a whole fit gives the same picture back, byte for byte', () => {
  for (const [w, h, T] of [[25, 54, 64], [25, 54, 128], [48, 49, 256], [33, 33, 64]]) {
    const f = pf.fitPixels(figure(w, h), T, 100);
    const r = pf.placeFigure({ width: T, height: T, data: f.data }, T, 'center');
    if (!same(r.data, f.data) || r.grounded !== false) return false;
  }
  return true;
});
attempt('2c: moved to the ground and back to Centered, its opaque pixels are centred with Math.round, all moved together', () => {
  const src = edited();
  const g = pf.placeFigure(src, 128, 'ground');
  const c = pf.placeFigure({ width: 128, height: 128, data: g.data }, 128, 'center');
  const b = opaqueBox(c.data, 128);
  return moved(src, { width: 128, height: 128, data: c.data }, 128) !== null && b.x0 === Math.round((128 - b.w) / 2) && b.y0 === Math.round((128 - b.h) / 2) && c.grounded === false;
});
attempt('2d: a clear picture gives a clear frame, not grounded; one whose feet are already within the gap keeps its row (never moved up), on the ground', () => {
  const clear = pf.placeFigure(canvas(64, 64), 64, 'ground');
  const big = pf.fitPixels(figure(64, 64), 64, 100), low = pf.fitPixels(figure(30, 61), 64, 100);
  const r = pf.placeFigure({ width: 64, height: 64, data: big.data }, 64, 'ground'), q = pf.placeFigure({ width: 64, height: 64, data: low.data }, 64, 'ground');
  return clear.data.length === 64 * 64 * 4 && clear.data.every((v) => v === 0) && clear.grounded === false && same(r.data, big.data) && r.grounded === true
    && same(q.data, low.data) && q.grounded === true;
});
attempt('2e: a picture moved to the ground is the same picture the fit stands there (a whole fit with no edits, short and tall)', () => {
  for (const [w, h] of [[25, 54], [30, 61], [30, 62], [64, 64], [48, 49]]) for (const T of FRAMES) for (const p of [50, 75, 100]) {
    const f = pf.fitPixels(figure(w, h), T, p), g = pf.fitPixels(figure(w, h), T, p, 'ground');
    const r = pf.placeFigure({ width: T, height: T, data: f.data }, T, 'ground');
    if (!same(r.data, g.data) || r.grounded !== g.fit.grounded) return false;
  }
  return true;
});

// ── 3. The words (spec 3; DESIGN 2026-12-08-012) ──
const plan = (w, h, T, p) => pf.pixelFitPlan(w, h, T, p);
const onGround = (f) => ({ ...f, anchor: 'ground', grounded: true });
check('3a: the label is "Where it stands"', words.WHERE_IT_STANDS_LABEL === 'Where it stands');
check('3b: the switch reads "Centered" then "On the ground"', JSON.stringify(words.WHERE_IT_STANDS_OPTIONS) === JSON.stringify([['center', 'Centered'], ['ground', 'On the ground']]));
check('3c: Auto-Prep\'s row adds ", on the ground" when the rule was met, before Room to move\'s sentence',
  words.characterSizeDetail(onGround(plan(25, 54, 64, 75)), 75) === '84% of the frame, at its own pixel size, on the ground. Room to move is 75%.'
  && words.characterSizeDetail(onGround({ ...plan(25, 54, 64, 100), usedPct: 84, pct: 84 }), 84) === '84% of the frame, at its own pixel size, on the ground');
check('3d: and for a scale, a shrink and an edited copy',
  words.characterSizeDetail(onGround(plan(25, 54, 128, 100)), 100) === '84% of the frame, at 2x, on the ground. Room to move is 100%.'
  && words.characterSizeDetail(onGround(plan(55, 140, 128, 100)), 100) === '55% of the frame, shrunk by half, on the ground. Room to move is 100%.'
  && words.characterSizeDetail(onGround(pf.withCopy(plan(52, 70, 256, 85), { k: 2, keepFrame: 256 })), 85) === '82% of the frame: a half-size copy at 3x, on the ground. Room to move is 85%.');
check('3e: nothing is added when the fit is not grounded',
  words.characterSizeDetail({ ...plan(25, 54, 64, 75), anchor: 'center', grounded: false }, 75) === '84% of the frame, at its own pixel size. Room to move is 75%.'
  && words.characterSizeDetail({ ...plan(64, 64, 64, 100), anchor: 'ground', grounded: false }, 100) === '100% of the frame, at its own pixel size');
attempt('3f: the Used line is the same whichever way it stands', () => {
  for (const f of [plan(25, 54, 128, 65), plan(55, 140, 128, 100), plan(50, 108, 128, 65), pf.withCopy(plan(52, 70, 128, 65), { k: 2, keepFrame: 256 })]) {
    const a = words.usedLine(f, 65, 128), b = words.usedLine(onGround(f), 65, 128);
    if (JSON.stringify(a) !== JSON.stringify(b)) return false;
  }
  return true;
});
// AUDIT 2026-12-08-060 L2 and REV 2026-12-08-107 REV-L1 (the small-fix PR):
// the line names the two presses that retry, since a press on the side
// already pressed does nothing, and spells "centered" as the switch does.
// Words as DESIGN 2026-12-09-024 gave them, the goal first.
attempt('3h: after a move that could not be made, one line says so and how to try again, for a move either way', () =>
  words.unmovedLine('ground') === 'The picture could not be moved, so it is still centered. To try again, press Centered, then On the ground.'
  && words.unmovedLine('center') === 'The picture could not be moved, so it is still on the ground. To try again, press On the ground, then Centered.');
attempt('3i: the line names the switch\'s own two parts, spelled as the switch spells them', () => {
  const [[, centered], [, ground]] = words.WHERE_IT_STANDS_OPTIONS;
  return words.unmovedLine('ground').endsWith(` To try again, press ${centered}, then ${ground}.`) && words.unmovedLine('center').endsWith(` To try again, press ${ground}, then ${centered}.`)
    && !words.unmovedLine('ground').includes('centred') && !words.unmovedLine('center').includes('centred');
});
attempt('3g: no em dash in any of the new words', () =>
  ![words.WHERE_IT_STANDS_LABEL, ...words.WHERE_IT_STANDS_OPTIONS.flat(), words.characterSizeDetail(onGround(plan(25, 54, 64, 75)), 75), words.unmovedLine('ground'), words.unmovedLine('center')].some((t) => t.includes('\u2014')));

// ── 4. Saved with the Animate settings and templates (spec 2, "Saved") ──
const LATEST = 'spritebrew:animate:latest';
const saved = (fields) => ({ v: 1, selectedAction: 'jump', frameCount: 4, motionPrompt: '', selectedResolution: 128, bgColor: '#ff00ff', paddingEnabled: true, characterSizePct: 75, ...fields });
const restore = (fields) => { store.set(LATEST, JSON.stringify(saved(fields))); return cfg.loadLatestConfig(); };
check('4a: the default is Centered', cfg.DEFAULT_ANCHOR === 'center');
check('4b: a save On the ground restores On the ground; a save Centered restores Centered', restore({ anchor: 'ground' }).anchor === 'ground' && restore({ anchor: 'center' }).anchor === 'center');
check('4c: a save from before "Where it stands", or with a value it does not know, reads Centered',
  restore({}).anchor === 'center' && restore({ anchor: 'feet' }).anchor === 'center' && restore({ anchor: 1 }).anchor === 'center' && restore({ anchor: null }).anchor === 'center');
attempt('4d: the latest save writes it', () => {
  cfg.saveLatestConfig(saved({ anchor: 'ground' }));
  return JSON.parse(store.get(LATEST)).anchor === 'ground' && cfg.loadLatestConfig().anchor === 'ground';
});
attempt('4e: templates keep it, and an old template reads Centered', () => {
  store.set('spritebrew:animate:templates', JSON.stringify([
    { id: 't1', name: 'Old', createdAt: 1, config: saved({}) },
    { id: 't2', name: 'Ground', createdAt: 2, config: saved({ anchor: 'ground' }) },
  ]));
  const t = cfg.loadTemplates();
  const by = (n) => t.find((x) => x.name === n).config.anchor;
  const made = cfg.saveTemplate('New', saved({ anchor: 'ground' }));
  return by('Old') === 'center' && by('Ground') === 'ground' && made.find((x) => x.name === 'New').config.anchor === 'ground'
    && cfg.loadTemplates().find((x) => x.name === 'New').config.anchor === 'ground';
});

// ── 5. The accepted character (spec 2, "Changing it") ──
const SRC = { dataUrl: 'data:src', width: 48, height: 48, skipBgRemoval: false, tolerance: 30 };
const pending = ch.startPrep(SRC);
const FIT = (anchor) => ({ mode: 'up', k: 1, frame: 128, pct: 100, anchor, grounded: anchor === 'ground' });
const accept = (extra) => ch.acceptPrep(pending, { dataUrl: 'data:fit100', width: 128, height: 128, edited: false, skipBgRemoval: false, tolerance: 30, pct: 100, base: 'data:base', fit: FIT('center'), ...extra });
function harness(st, { failLoad = false, tooTall = false } = {}) {
  const h = { state: st, loads: [], fits: [], places: [], updates: 0 };
  h.deps = {
    load: async (src) => { h.loads.push(src); if (failLoad) throw new Error('decode'); return { img: src }; },
    fit: (img, size, pct, anchor) => { h.fits.push([img.img, size, pct, anchor]); return { dataUrl: `data:fit${pct}-${anchor}`, fit: { mode: 'up', k: 1, frame: size, pct, anchor, grounded: anchor === 'ground' } }; },
    place: (img, size, anchor) => { h.places.push([img.img, size, anchor]); return { dataUrl: `data:placed-${anchor}`, grounded: anchor === 'ground' && !tooTall }; },
  };
  h.update = (fn) => { h.updates++; h.state = fn(h.state); };
  return h;
}
const run = (h, pct, anchor, cancelled = () => false) => ch.runRefit(h.state.character, pct, h.deps, h.update, cancelled, anchor);

attempt('5a: Use This takes where it stands from the fit; a character with no fit reads Centered', () =>
  accept({ fit: FIT('ground') }).character.anchor === 'ground' && accept().character.anchor === 'center'
  && ch.anchorOf(accept({ fit: undefined }).character) === 'center' && ch.anchorOf({ dataUrl: 'data:old', width: 128, height: 128, edited: false, source: SRC }) === 'center');
attempt('5b: a character with pixel edits keeps its picture as accepted, with where it stood; one with a base does not need to', () => {
  const e = accept({ edited: true, fit: FIT('ground') }).character;
  return e.base === undefined && e.original && e.original.dataUrl === 'data:fit100' && e.original.anchor === 'ground' && !('original' in accept().character);
});
attempt('5c: what a change of where it stands asks: nothing, a re-fit from the base, or a move as it stands', () => {
  const kept = { dataUrl: 'data:old', width: 128, height: 128, edited: false, source: SRC };
  const dropped = ch.dropRefitBase(accept(), 'data:base').character;
  return ch.placePlan(null, 'ground') === 'none' && ch.placePlan(accept().character, 'center') === 'same'
    && ch.placePlan(accept().character, 'ground') === 'refit' && ch.placePlan(accept({ edited: true }).character, 'ground') === 'move'
    && ch.placePlan(kept, 'ground') === 'move' && ch.placePlan(dropped, 'ground') === 'move' && ch.placePlan(accept({ fit: FIT('ground') }).character, 'ground') === 'same';
});
attempt('5d: Generate waits while a re-fit or a move is due, and not otherwise; Centered by default, as before', () => {
  const b = accept().character, e = accept({ edited: true }).character;
  return ch.refitPending(b, 100, 'ground') === true && ch.refitPending(e, 100, 'ground') === true && ch.refitPending(b, 100, 'center') === false
    && ch.refitPending(e, 100, 'center') === false && ch.refitPending(b, 100) === false && ch.refitPending(b, 65) === true && ch.refitPending(null, 65, 'ground') === false
    && ch.refitPending(e, 65, 'center') === false;
});
await attemptAsync('5e: with a base, a change of where it stands re-fits from the base at the same size', async () => {
  const h = harness(accept());
  await run(h, 100, 'ground');
  const c = h.state.character;
  return h.fits.length === 1 && h.fits[0].join() === 'data:base,128,100,ground' && c.dataUrl === 'data:fit100-ground' && c.anchor === 'ground'
    && c.pct === 100 && c.base === 'data:base' && c.fit.grounded === true && ch.refitPending(c, 100, 'ground') === false && h.places.length === 0;
});
await attemptAsync('5f: a size and a place changed together are one re-fit', async () => {
  const h = harness(accept());
  await run(h, 65, 'ground');
  const c = h.state.character;
  return h.fits.length === 1 && h.fits[0].join() === 'data:base,128,65,ground' && c.pct === 65 && c.anchor === 'ground' && ch.refitPending(c, 65, 'ground') === false;
});
await attemptAsync('5g: with pixel edits, it moves as it stands: from the picture as accepted, edits and size kept, nothing to prepare again', async () => {
  const h = harness(accept({ edited: true }));
  const before = h.state.character;
  await run(h, 100, 'ground');
  const c = h.state.character;
  return h.loads.join() === 'data:fit100' && h.places.length === 1 && h.places[0].join() === 'data:fit100,128,ground' && h.fits.length === 0
    && c.dataUrl === 'data:placed-ground' && c.anchor === 'ground' && c.edited === true && c.base === undefined && c.pct === 100
    && c.fit === before.fit && c.original.dataUrl === 'data:fit100' && c.original.anchor === 'center' && ch.refitPending(c, 100, 'ground') === false
    && ch.sizePlan(c, 100) === 'same';
});
await attemptAsync('5h: pressing back gives the picture as accepted, byte for byte, with no decode', async () => {
  const h = harness(accept({ edited: true }));
  await run(h, 100, 'ground');
  const loads = h.loads.length;
  await run(h, 100, 'center');
  const c = h.state.character;
  return h.loads.length === loads && c.dataUrl === 'data:fit100' && c.anchor === 'center' && ch.refitPending(c, 100, 'center') === false;
});
await attemptAsync('5i: every move starts from the picture as accepted, so moves never add up', async () => {
  const h = harness(accept({ edited: true, fit: FIT('ground') }));
  await run(h, 100, 'center');
  await run(h, 100, 'ground');
  await run(h, 100, 'center');
  return h.loads.every((s) => s === 'data:fit100') && h.places.every(([img]) => img === 'data:fit100') && h.state.character.dataUrl === 'data:placed-center'
    && h.state.character.original.dataUrl === 'data:fit100';
});
await attemptAsync('5j: the move takes the picture as placeFigure makes it, whatever it reports (a tall figure keeps its row there), and Generate is not held', async () => {
  const h = harness(accept({ edited: true }), { tooTall: true });
  await run(h, 100, 'ground');
  const c = h.state.character;
  return h.places.length === 1 && c.dataUrl === 'data:placed-ground' && c.anchor === 'ground' && ch.refitPending(c, 100, 'ground') === false && !c.fit.unmoved;
});
await attemptAsync('5k: a move cancelled while it decodes changes nothing', async () => {
  const h = harness(accept({ edited: true }));
  const st = h.state;
  await run(h, 100, 'ground', () => true);
  return h.updates === 0 && h.state === st && h.places.length === 0;
});
await attemptAsync('5l: a picture that cannot be decoded is left where it stands, and Generate is not held; cancelled, nothing changes', async () => {
  const h = harness(accept({ edited: true }), { failLoad: true });
  await run(h, 100, 'ground');
  const c = h.state.character;
  const h2 = harness(accept({ edited: true }), { failLoad: true });
  const st2 = h2.state;
  await run(h2, 100, 'ground', () => true);
  return c.dataUrl === 'data:fit100' && c.anchor === 'ground' && ch.refitPending(c, 100, 'ground') === false && h2.updates === 0 && h2.state === st2
    && c.fit.unmoved === 'ground' && c.fit.grounded === false && c.fit.anchor === 'center';
});
await attemptAsync('5s: the mark of a move not made clears on the next move that is made, and a new character has none (DESIGN -030 2)', async () => {
  const h = harness(accept({ edited: true }), { failLoad: true });
  await run(h, 100, 'ground');
  const marked = h.state.character.fit.unmoved === 'ground';
  await run(h, 100, 'center');
  const back = h.state.character;
  const h2 = harness(accept({ edited: true }));
  await run(h2, 100, 'ground');
  return marked && back.dataUrl === 'data:fit100' && back.anchor === 'center' && !('unmoved' in back.fit) && !('unmoved' in h2.state.character.fit)
    && !('unmoved' in accept({ edited: true }).character.fit);
});
await attemptAsync('5t: a base re-fit clears the mark too: its fit is the new fit', async () => {
  const st = accept();
  const marked = { ...st, character: { ...st.character, fit: { ...st.character.fit, unmoved: 'ground' } } };
  const h = harness(marked);
  await run(h, 100, 'ground');
  return !('unmoved' in h.state.character.fit) && h.state.character.fit.grounded === true;
});
attempt('5m: a late move for a character since replaced, removed or given a base changes nothing', () => {
  const from = { dataUrl: 'data:fit100', anchor: 'center' };
  const other = accept({ edited: true, dataUrl: 'data:other' });
  const removed = ch.removeCharacter();
  const based = accept();
  const to = { anchor: 'ground', dataUrl: 'data:placed-ground' };
  return ch.applyMove(other, from, to) === other && ch.applyMove(removed, from, to) === removed && ch.applyMove(based, from, to) === based;
});
await attemptAsync('5n: with pixel edits and a new size, the card still offers Prepare at, and a place change still moves it', async () => {
  const h = harness(accept({ edited: true }));
  await run(h, 65, 'ground');
  const c = h.state.character;
  return ch.sizePlan(c, 65) === 'reprep' && c.dataUrl === 'data:placed-ground' && c.pct === 100 && h.fits.length === 0;
});
await attemptAsync('5o: a character kept from before (no fit, no size) moves from its own picture', async () => {
  const st = { character: { dataUrl: 'data:old', width: 64, height: 64, edited: false, source: SRC }, pending: null };
  const h = harness(st);
  await run(h, 100, 'ground');
  const c = h.state.character;
  return h.places[0].join() === 'data:old,64,ground' && c.dataUrl === 'data:placed-ground' && c.original.dataUrl === 'data:old' && c.original.anchor === 'center';
});
await attemptAsync('5p: nothing to do when it already stands there: no decode', async () => {
  const h = harness(accept());
  await run(h, 100, 'center');
  await ch.runRefit(accept({ edited: true }).character, 100, h.deps, h.update, () => false, 'center');
  await ch.runRefit(accept({ edited: true }).character, 100, h.deps, h.update, () => false);
  return h.loads.length === 0 && h.updates === 0;
});
check('5q: Auto-Prep\'s fit is current only at the size, padding, base and placement in force (no placement: Centered)',
  ch.preparedIsCurrent({ dataUrl: 'd', size: 64, pct: 100, baseVersion: 1, anchor: 'ground' }, { size: 64, pct: 100, baseVersion: 1, anchor: 'ground' }) === true
  && ch.preparedIsCurrent({ dataUrl: 'd', size: 64, pct: 100, baseVersion: 1, anchor: 'center' }, { size: 64, pct: 100, baseVersion: 1, anchor: 'ground' }) === false
  && ch.preparedIsCurrent({ dataUrl: 'd', size: 64, pct: 100, baseVersion: 1 }, { size: 64, pct: 100, baseVersion: 1, anchor: 'ground' }) === false
  && ch.preparedIsCurrent({ dataUrl: 'd', size: 64, pct: 100, baseVersion: 1 }, { size: 64, pct: 100, baseVersion: 1 }) === true
  && ch.preparedIsCurrent({ dataUrl: 'd', size: 64, pct: 100, baseVersion: 1 }, { size: 64, pct: 100, baseVersion: 1, anchor: 'center' }) === true);

// ── 6. The wiring (source pins) ──
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const pfSrc = read('src/lib/pixelFit.ts');
const utils = read('src/lib/spriteUtils.ts');
const hook = read('src/components/sprites/useCharacterRefit.ts');
const prep = read('src/components/sprites/CharacterAutoPrep.tsx');
const room = read('src/components/sprites/RoomToMove.tsx');
const form = read('src/components/sprites/AnimateForm.tsx');
check('6a: fitPixels stands the figure where asked, Centered by default', /export function fitPixels\(src: Pixels, frame: number, pct: number, anchor: Anchor = 'center'\)/.test(pfSrc));
check('6b: the app\'s fit passes the placement on; a character with no base is moved by placeFigure',
  /export function fitToTransparentSquareWhole\([\s\S]*?anchor: Anchor = 'center'[\s\S]*?fitPixels\(\{[^}]*\}, targetSize, characterSizePct, anchor\)/.test(utils)
  && /export function placeWhole\([\s\S]*?placeFigure\(\{ width: source\.width, height: source\.height, data: pixels\.data \}, frame, anchor\)/.test(utils));
check('6c: the hook re-fits or moves on the size and the placement, with the real decode, fit and move, and cancels on any change',
  hook.includes('void runRefit(character, characterSizePct, { load: loadImage, fit: fitToTransparentSquareWhole, place: placeWhole }, update, () => cancelled, anchor);')
  && hook.includes('}, [character, characterSizePct, anchor, update]);'));
check('6d: Auto-Prep fits at the placement, both from its base and from an edit, and Use This waits for that fit',
  prep.includes('show(fitToTransparentSquareWhole(base, size, pct, anchor));') && prep.includes('const made = fitToTransparentSquareWhole(img, size, pct, anchor);')
  && prep.includes('setPrepared({ dataUrl, size, pct, baseVersion, anchor, fit });') && prep.includes('  }, [baseVersion, targetSize, effectivePct, anchor]);')
  && prep.includes('preparedIsCurrent(prepared, { size: targetSize, pct: effectivePct, baseVersion, anchor })'));
check('6e: an edit keeps the placement of the picture it was made on', /const handleEditorSave = useCallback\([\s\S]*?anchor: p\?\.anchor \?\? anchor,\s*fit: p\?\.fit,\s*\}\)\);/.test(prep));
check('6f: the switch: its label, a group of two pressed buttons in the Version switch\'s style, 32 px and 44 px by touch, full width in two equal parts on phones',
  room.includes('{WHERE_IT_STANDS_LABEL}') && /role="group"\s+aria-labelledby=\{standsId\}/.test(room) && room.includes('aria-pressed={selected}')
  && room.includes('onClick={() => onAnchorChange(value)}') && room.includes('flex gap-1 rounded-lg bg-bg-secondary p-1 w-fit max-[480px]:w-full')
  && room.includes('px-3 min-h-8 pointer-coarse:min-h-11 max-[480px]:flex-1 rounded-md text-xs font-mono') && room.includes("selected ? 'bg-accent-amber text-bg-primary' : 'text-text-secondary hover:text-text-primary hover:bg-bg-hover'"));
check('6i: under the switch, a polite live line in amber says when a move could not be made, for this frame and this setting only',
  room.includes('const unmoved = fit && fit.frame === frameSize && fit.unmoved === anchor ? unmovedLine(anchor) : null;')
  && /<p data-room-unmoved aria-live="polite" className="text-xs font-mono text-accent-amber">\s*\{unmoved\}\s*<\/p>/.test(room));
// Mutants S2, W4 and W5 (round 1) changed only these lines and no test
// failed, so they are pinned; stands.mjs C1 and B2 check them in a browser.
// DESIGN -030 1: the dashed box too is never higher than centred.
check('6h: before a character, the dashed box stands as the figure will: on the ground, the frame\'s gap scaled to the preview, never higher than centred',
  room.includes('const markGap = Math.round((ROOM_PREVIEW_BOX * groundGap(frameSize)) / frameSize);')
  && room.includes('const markCentre = Math.round((ROOM_PREVIEW_BOX - inner) / 2);')
  && room.includes("const markOnGround = anchor === 'ground';")
  && room.includes('left: markOnGround ? Math.floor((ROOM_PREVIEW_BOX - inner) / 2) : markCentre,')
  && room.includes('top: markOnGround ? Math.max(markCentre, ROOM_PREVIEW_BOX - markGap - inner) : markCentre,'));
// HQ 2026-12-08-017 and -036's condition: in the frozen form, only the
// lines the spec lists. Undoing exactly these gives whole pixels' file
// (#121, git blob 3e1d6137), byte for byte.
const UNDO = [
  ['  DEFAULT_ANCHOR,\n', '', 1],
  ['  const [characterAnchor, setCharacterAnchor] = useState(DEFAULT_ANCHOR);\n', '', 1],
  ['  useCharacterRefit(character, characterSizePct, characterAnchor, setCharState);\n', '  useCharacterRefit(character, characterSizePct, setCharState);\n', 1],
  ['    setCharacterAnchor(saved.anchor);\n', '', 1],
  ['        characterSizePct,\n        anchor: characterAnchor,\n      });\n', '        characterSizePct,\n      });\n', 1],
  ['    characterSizePct,\n    characterAnchor,\n  ]);\n', '    characterSizePct,\n  ]);\n', 2],
  ['    setCharacterAnchor(c.anchor);\n', '', 1],
  ['      characterSizePct,\n      anchor: characterAnchor,\n    });\n', '      characterSizePct,\n    });\n', 1],
  ['!refitPending(character, characterSizePct, characterAnchor);', '!refitPending(character, characterSizePct);', 1],
  ['            characterSizePct={characterSizePct}\n            anchor={characterAnchor}\n', '            characterSizePct={characterSizePct}\n', 1],
  ['          onCharacterSizePctChange={setCharacterSizePct}\n          anchor={characterAnchor}\n          onAnchorChange={setCharacterAnchor}\n', '          onCharacterSizePctChange={setCharacterSizePct}\n', 1],
];
attempt('6g: AnimateForm.tsx changes only the lines the spec lists (one state, its save, restore and template, the three props and the re-fit wait)', () => {
  let text = form;
  for (const [now, was, n] of UNDO) {
    if (text.split(now).length - 1 !== n) return false;
    text = text.split(now).join(was);
  }
  const b = Buffer.from(text, 'utf8');
  const blob = createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex');
  return blob === '3e1d61374075bd610e55384375e1eba52165f2d0' && !/characterAnchor|DEFAULT_ANCHOR/.test(text);
});

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
