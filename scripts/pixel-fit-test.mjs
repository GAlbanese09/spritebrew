// scripts/pixel-fit-test.mjs
//
// Offline tests for whole pixels in Auto-Prep (build/autoprep-whole-pixels-
// spec-d2.md, HQ 2026-12-03-107 and -111, DESIGN -109): Auto-Prep never
// rescales by a fraction. It finds the figure's own pixel size, then draws it
// at the largest whole scale that fits Room to move's size plus one step
// (never below 1x for a figure that fits the frame), or shrinks a figure
// bigger than the frame by whole steps, keeping the top-left pixel of each
// block, and says in words any size other than the setting. Run from the repo
// root: `node scripts/pixel-fit-test.mjs`. Bundles src/lib/pixelFit.ts and
// src/lib/roomToMove.ts with esbuild into local/.pixel-fit-test/
// (gitignored). Every picture here is made up. Prints only case names and
// pass or fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
async function load(name) {
  const out = path.join(ROOT, 'local', '.pixel-fit-test', `${name}.mjs`);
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

// ── Made-up pictures ──
// A figure w by h on a transparent canvas W by H at (x0, y0). Its pixels are
// a 1 px dark outline round a body whose colour changes every pixel along a
// diagonal, so no run is longer than it must be.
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
// Every pixel of img blown up to an n by n block.
function blowUp(img, n) {
  const out = canvas(img.width * n, img.height * n);
  for (let y = 0; y < out.height; y++) for (let x = 0; x < out.width; x++) { const p = get(img, (x / n) | 0, (y / n) | 0); set(out, x, y, ...p); }
  return out;
}
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// ── 1. Its own pixel size (spec 2.1; HQ -111 point 1) ──
check('1a: a 1x figure with a 1 px outline is its own size (n 1)', pf.nativeScale(figure(25, 54).data, 25, 54) === 1);
check('1b: the same figure blown up 3x reads as n 3', pf.nativeScale(blowUp(figure(25, 54), 3).data, 75, 162) === 3);
attempt('1c: a real 1x sprite with a 2x2 checkerboard floor and a big flat cape is NOT reduced (n 1)', () => {
  const img = figure(40, 48);
  for (let y = 30; y < 46; y++) for (let x = 2; x < 38; x++) { const c = ((x >> 1) + (y >> 1)) % 2 ? 200 : 90; set(img, x, y, c, c, c); }
  for (let y = 4; y < 28; y++) for (let x = 4; x < 36; x++) set(img, x, y, 150, 30, 40);
  return pf.nativeScale(img.data, 40, 48) === 1;
});
attempt('1d: a figure drawn entirely in 2x2 blocks reads as n 2 (harmless: 2.2 scales it back)', () => pf.nativeScale(blowUp(figure(20, 27), 2).data, 40, 54) === 2);
attempt('1e: a smoothed picture (a gradient) is its own size (n 1)', () => {
  const img = canvas(60, 60);
  for (let y = 0; y < 60; y++) for (let x = 0; x < 60; x++) set(img, x, y, (x * 4) % 256, (y * 4) % 256, 128);
  return pf.nativeScale(img.data, 60, 60) === 1;
});
attempt('1f: see-through pixels with stray colour under them still read as clear (a 3x figure with noise in alpha 0 is n 3)', () => {
  const img = blowUp(figure(12, 20, 16, 24, 2, 2), 3);
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) { const p = get(img, x, y); if (p[3] === 0) set(img, x, y, (x * 37) % 256, (y * 11) % 256, 9, 0); }
  return pf.nativeScale(img.data, img.width, img.height) === 3;
});
check('1g: a single opaque pixel is n 1', pf.nativeScale(figure(1, 1).data, 1, 1) === 1);
// One way only: every run along the rows is even, but the columns show 1 px
// detail (and the converse), so both directions are read.
function stretch(img, sx, sy) {
  const out = canvas(img.width * sx, img.height * sy);
  for (let y = 0; y < out.height; y++) for (let x = 0; x < out.width; x++) set(out, x, y, ...get(img, (x / sx) | 0, (y / sy) | 0));
  return out;
}
check('1h: doubled across but not down is n 1 (the columns say so)', pf.nativeScale(stretch(figure(20, 28), 2, 1).data, 40, 28) === 1);
check('1i: doubled down but not across is n 1 (the rows say so)', pf.nativeScale(stretch(figure(20, 28), 1, 2).data, 20, 56) === 1);

// ── 2. The scale (spec 2.2 and 2.3) ──
// [w, h at its own size, frame, pct] => [mode, k, drawn long side, used %, better frame]
const CELLS = [
  [[25, 54, 64, 100], ['up', 1, 54, 84, null]],
  [[25, 54, 64, 85], ['up', 1, 54, 84, null]],
  [[25, 54, 64, 75], ['up', 1, 54, 84, 128]],
  [[25, 54, 64, 65], ['up', 1, 54, 84, 128]],
  [[25, 54, 128, 100], ['up', 2, 108, 84, null]],
  [[25, 54, 128, 85], ['up', 2, 108, 84, null]],
  [[25, 54, 128, 75], ['up', 1, 54, 42, null]],
  [[25, 54, 128, 65], ['up', 1, 54, 42, null]],
  [[25, 54, 256, 100], ['up', 4, 216, 84, null]],
  [[25, 54, 256, 65], ['up', 3, 162, 63, null]],
  [[25, 54, 32, 100], ['down', 2, 27, 84, 64]],
  [[50, 108, 64, 100], ['down', 2, 54, 84, 128]],
  [[50, 108, 64, 65], ['down', 3, 36, 56, 128]],
  [[50, 108, 128, 100], ['up', 1, 108, 84, null]],
  [[50, 108, 128, 65], ['up', 1, 108, 84, 256]],
  [[50, 108, 256, 100], ['up', 2, 216, 84, null]],
  [[50, 108, 256, 75], ['up', 1, 108, 42, null]],
  [[48, 49, 64, 100], ['up', 1, 49, 77, null]],
  [[48, 49, 64, 65], ['up', 1, 49, 77, 128]],
  [[48, 49, 128, 100], ['up', 2, 98, 77, null]],
  [[48, 49, 128, 85], ['up', 2, 98, 77, null]],
  [[48, 49, 128, 75], ['up', 2, 98, 77, null]], // the step up: 98 is over 96 (75%) but within 102
  [[48, 49, 128, 65], ['up', 1, 49, 38, null]],
  [[48, 49, 256, 85], ['up', 4, 196, 77, null]],
  [[48, 49, 256, 100], ['up', 5, 245, 96, null]],
  [[48, 49, 256, 65], ['up', 3, 147, 57, null]],
  [[55, 140, 64, 100], ['down', 3, 47, 73, 256]],
  [[55, 140, 64, 85], ['down', 3, 47, 73, 256]],
  [[55, 140, 64, 65], ['down', 4, 35, 55, 256]],
  [[55, 140, 128, 100], ['down', 2, 70, 55, 256]],
  [[55, 140, 128, 65], ['down', 2, 70, 55, 256]],
  [[55, 140, 256, 100], ['up', 1, 140, 55, null]],
  [[55, 140, 256, 65], ['up', 1, 140, 55, null]],
  [[100, 300, 256, 100], ['down', 2, 150, 59, null]],
  [[33, 33, 64, 100], ['up', 1, 33, 52, null]],
  [[64, 64, 64, 50], ['up', 1, 64, 100, 128]], // a bigger frame that lands exactly on the setting counts
];
for (const [[w, h, T, p], [mode, k, drawn, used, better]] of CELLS) {
  attempt(`2: ${w}x${h} at ${T}, Room to move ${p}: ${mode === 'up' ? `${k}x` : `1/${k}`}, ${drawn} px, ${used}%, better frame ${better}`, () => {
    const f = pf.pixelFitPlan(w, h, T, p);
    return f.mode === mode && f.k === k && Math.max(f.width, f.height) === drawn && f.usedPct === used && f.betterFrame === better && f.frame === T && f.pct === p;
  });
}
attempt('2z: whatever the inputs, the drawn figure is never bigger than the frame and never fractional', () => {
  for (const T of [32, 64, 128, 256]) for (const p of [50, 55, 65, 75, 85, 100]) for (let L = 1; L <= 400; L += 7) {
    const f = pf.pixelFitPlan(Math.max(1, L >> 1), L, T, p);
    if (f.width > T || f.height > T || !Number.isInteger(f.k) || f.k < 1) return false;
    if (f.mode === 'up' && f.height !== L * f.k) return false;
    if (f.mode === 'down' && f.height !== Math.ceil(L / f.k)) return false;
  }
  return true;
});

// ── 3. The drawn picture is whole (spec 5) ──
attempt('3a: a 54 px figure at 64, Room to move 100: its pixels are the input\'s, centred as today', () => {
  const src = figure(25, 54);
  const { data, fit } = pf.fitPixels(src, 64, 100);
  const ox = Math.round((64 - 25) / 2), oy = Math.round((64 - 54) / 2);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const inside = x >= ox && x < ox + 25 && y >= oy && y < oy + 54;
    const want = inside ? get(src, x - ox, y - oy) : [0, 0, 0, 0];
    const i = (y * 64 + x) * 4;
    if (!same([data[i], data[i + 1], data[i + 2], data[i + 3]], want)) return false;
  }
  return data.length === 64 * 64 * 4 && fit.k === 1 && fit.mode === 'up';
});
attempt('3b: at 128 the same figure is an exact 2x: every 2x2 block is one input pixel', () => {
  const src = figure(25, 54);
  const { data, fit } = pf.fitPixels(src, 128, 100);
  const ox = Math.round((128 - 50) / 2), oy = Math.round((128 - 108) / 2);
  for (let y = 0; y < 108; y++) for (let x = 0; x < 50; x++) {
    const i = ((oy + y) * 128 + ox + x) * 4;
    if (!same([data[i], data[i + 1], data[i + 2], data[i + 3]], get(src, x >> 1, y >> 1))) return false;
  }
  return fit.k === 2;
});
attempt('3c: a picture already blown up 3x is reduced to its own size first (162 tall at 128 is 2x of 54, not 0.79x of 162)', () => {
  const art = figure(25, 54);
  const { data, fit } = pf.fitPixels(blowUp(art, 3), 128, 100);
  const ox = Math.round((128 - 50) / 2), oy = Math.round((128 - 108) / 2);
  for (let y = 0; y < 108; y++) for (let x = 0; x < 50; x++) {
    const i = ((oy + y) * 128 + ox + x) * 4;
    if (!same([data[i], data[i + 1], data[i + 2], data[i + 3]], get(art, x >> 1, y >> 1))) return false;
  }
  return fit.native === 3 && fit.k === 2 && fit.mode === 'up';
});
attempt('3d: a shrink keeps the top-left pixel of each k by k block (140 tall at 128: by half)', () => {
  const src = figure(55, 140);
  const { data, fit } = pf.fitPixels(src, 128, 100);
  const w = Math.ceil(55 / 2), h = 70;
  const ox = Math.round((128 - w) / 2), oy = Math.round((128 - h) / 2);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = ((oy + y) * 128 + ox + x) * 4;
    if (!same([data[i], data[i + 1], data[i + 2], data[i + 3]], get(src, x * 2, y * 2))) return false;
  }
  return fit.mode === 'down' && fit.k === 2;
});
attempt('3e: clear margins round the figure are trimmed first, so they do not change the result', () => {
  const tight = pf.fitPixels(figure(25, 54), 128, 75).data;
  const loose = pf.fitPixels(figure(25, 54, 61, 80, 17, 9), 128, 75).data;
  return same(Array.from(tight), Array.from(loose));
});
attempt('3f: no colour is made up and no alpha changes: every drawn pixel is a source pixel or clear', () => {
  const src = figure(48, 49);
  const colours = new Set(); for (let i = 0; i < src.data.length; i += 4) colours.add(src.data.slice(i, i + 4).join());
  for (const T of [32, 64, 128, 256]) for (const p of [50, 65, 100]) {
    const { data } = pf.fitPixels(src, T, p);
    for (let i = 0; i < data.length; i += 4) { if (data[i + 3] === 0) continue; if (!colours.has(data.slice(i, i + 4).join())) return false; }
  }
  return true;
});
attempt('3g: an image edited after a 2x fit, then fitted again, is not doubled or dropped (DESIGN -109 6)', () => {
  const first = pf.fitPixels(figure(25, 54), 128, 100); // 2x, 108 tall
  const edited = { width: 128, height: 128, data: new Uint8ClampedArray(first.data) };
  const ox = Math.round((128 - 50) / 2), oy = Math.round((128 - 108) / 2);
  set(edited, ox + 7, oy + 31, 250, 250, 10); // one single-pixel edit
  const again = pf.fitPixels(edited, 128, 100);
  return again.fit.native === 1 && again.fit.k === 1 && again.fit.mode === 'up' && same(Array.from(again.data), Array.from(edited.data));
});
attempt('3h: a clear picture gives a clear frame and a plan of 1x, with no error', () => {
  const { data, fit } = pf.fitPixels(canvas(40, 40), 64, 100);
  return data.length === 64 * 64 * 4 && data.every((v) => v === 0) && fit.k === 1;
});

// ── 4. The words (spec 3; DESIGN -109) ──
const plan = (w, h, T, p) => pf.pixelFitPlan(w, h, T, p);
check('4a: Auto-Prep\'s row at its own size, with the setting when they differ',
  words.characterSizeDetail(plan(25, 54, 64, 75), 75) === '84% of the frame, at its own pixel size. Room to move is 75%.');
check('4b: Auto-Prep\'s row at 2x', words.characterSizeDetail(plan(25, 54, 128, 100), 100) === '84% of the frame, at 2x. Room to move is 100%.');
check('4c: Auto-Prep\'s row for a shrink', words.characterSizeDetail(plan(55, 140, 128, 100), 100) === '55% of the frame, shrunk by half. Room to move is 100%.');
check('4d: Auto-Prep\'s row when the size used is the setting', words.characterSizeDetail(plan(32, 64, 64, 100), 100) === '100% of the frame, at its own pixel size');
check('4e: Auto-Prep\'s row before any fit says "up to" (DESIGN 2026-12-23-013, section 4)', words.characterSizeDetail(null, 100) === 'up to 100% of the frame, set in step 2' && words.characterSizeDetail(null, 75) === 'up to 75% of the frame, set in step 2');
// Larger than the setting at its own pixel size (design/forms-after-jan30.md
// item B; HQ 2026-12-26-021): the picture's own size stops it, so the line
// says so, then the larger frame, or a smaller picture when there is none.
// Pins changed on purpose: 4f and 4g said "the largest size".
attempt('4f: under Room to move, larger than the setting at its own pixel size, with the bigger frame named', () => {
  const l = words.usedLine(plan(50, 108, 128, 65), 65, 128);
  return l.amber === false && l.text === 'Used: 84%. At its own pixel size this picture fills 84% of the frame, and any smaller would drop pixels. For more room, pick 256 under More settings.';
});
attempt('4g: larger than the setting at its own pixel size at 256, the largest frame: "start from a smaller picture"', () => {
  const l = words.usedLine(plan(100, 230, 256, 65), 65, 256);
  return l.amber === false && l.text === 'Used: 90%. At its own pixel size this picture fills 90% of the frame, and any smaller would drop pixels. For more room, start from a smaller picture.';
});
attempt('4g2: the 201-pixel knight in 256 (PILOT 2026-12-24-137): 79% under 75 and under 65', () => {
  const a = words.usedLine(plan(120, 201, 256, 75), 75, 256), b = words.usedLine(plan(120, 201, 256, 65), 65, 256);
  const want = 'Used: 79%. At its own pixel size this picture fills 79% of the frame, and any smaller would drop pixels. For more room, start from a smaller picture.';
  return a.amber === false && a.text === want && b.text === want;
});
attempt('4h: smaller than the setting', () => {
  const l = words.usedLine(plan(25, 54, 128, 65), 65, 128);
  return l.amber === false && l.text === 'Used: 42%, the largest size that keeps every pixel whole.';
});
attempt('4i: a shrink is amber and says what is lost and the free fix, at 128 (by half)', () => {
  const l = words.usedLine(plan(55, 140, 128, 100), 100, 128);
  return l.amber === true && l.text === 'Used: 55%. This picture is bigger than the 128 frame, so it is shrunk by half and some pixels are dropped. Pick 256 under More settings to keep every pixel.';
});
attempt('4j: a shrink at 64 to a third, and to a quarter, both amber (HQ -111 point 2)', () => {
  const a = words.usedLine(plan(55, 140, 64, 100), 100, 64), b = words.usedLine(plan(55, 140, 64, 65), 65, 64);
  return a.amber && b.amber && a.text === 'Used: 73%. This picture is bigger than the 64 frame, so it is shrunk to a third and some pixels are dropped. Pick 256 under More settings to keep every pixel.'
    && b.text === 'Used: 55%. This picture is bigger than the 64 frame, so it is shrunk to a quarter and some pixels are dropped. Pick 256 under More settings to keep every pixel.';
});
attempt('4k: a shrink at 256 is amber with no frame to name (HQ -111 point 2)', () => {
  const l = words.usedLine(plan(100, 300, 256, 100), 100, 256);
  return l.amber === true && l.text === 'Used: 59%. This picture is bigger than the 256 frame, so it is shrunk by half and some pixels are dropped.';
});
attempt('4l: a shrink is said even when it lands on the setting', () => {
  const f = plan(50, 108, 64, 85); // 1/2, 54 px, 84%
  const l = words.usedLine({ ...f, usedPct: 85, pct: 85 }, 85, 64);
  return l !== null && l.amber === true;
});
check('4m: no line when the size used is the setting', words.usedLine(plan(32, 64, 64, 100), 100, 64) === null);
check('4n: no line before Use This, or while a new size is being fitted (no shrink)', words.usedLine(null, 65, 128) === null && words.usedLine(plan(50, 108, 128, 65), 75, 128) === null);
attempt('4p: a shrink stays amber when Room to move changes and the image is not re-fitted (an edited character offers Prepare at)', () => {
  const l = words.usedLine(plan(55, 140, 128, 100), 65, 128);
  return l !== null && l.amber === true && l.text === 'Used: 55%. This picture is bigger than the 128 frame, so it is shrunk by half and some pixels are dropped. Pick 256 under More settings to keep every pixel.';
});
check('4q: no line when the character is not the frame\'s size (the bar\'s size warning says it)', words.usedLine(plan(55, 140, 64, 100), 100, 128) === null && words.usedLine(plan(25, 54, 64, 75), 75, 128) === null);
attempt('4r: smaller than the setting never names a frame, whatever the plan carries', () => {
  const l = words.usedLine({ ...plan(25, 54, 128, 65), betterFrame: 256 }, 65, 128);
  return l !== null && l.text === 'Used: 42%, the largest size that keeps every pixel whole.';
});
// At 2x or more the fit is the largest whole scale within one slider step
// over the setting, so a smaller whole size exists (DESIGN 2026-12-26-031).
attempt('4t: larger than the setting at 25x in 256: the 2x-and-more line, nothing after it with no larger frame', () => {
  const f = plan(8, 8, 256, 75); // 25x, 200 px, 78%
  const l = words.usedLine(f, 75, 256);
  return f.k === 25 && f.usedPct === 78 && f.betterFrame === null && l.amber === false
    && l.text === 'Used: 78%. At 25x this picture fills 78% of the frame, the largest whole-pixel size within one slider step of your 75%.';
});
attempt('4t2: the same pattern at 34x, 80%', () => {
  const f = plan(6, 6, 256, 75); // 34x, 204 px, 80%
  const l = words.usedLine(f, 75, 256);
  return f.k === 34 && f.usedPct === 80 && l.text === 'Used: 80%. At 34x this picture fills 80% of the frame, the largest whole-pixel size within one slider step of your 75%.';
});
attempt('4t3: at 2x or more with a larger frame: the line, then the frame sentence', () => {
  const f = plan(9, 9, 64, 65); // 5x, 45 px, 70%; 128 reaches 65 with no shrink
  const l = words.usedLine(f, 65, 64);
  return f.k === 5 && f.usedPct === 70 && f.betterFrame === 128
    && l.text === 'Used: 70%. At 5x this picture fills 70% of the frame, the largest whole-pixel size within one slider step of your 65%. For more room, pick 128 under More settings.';
});
check('4o: shrink words for 2 to 5', ['by half', 'to a third', 'to a quarter', 'to a fifth'].every((w, i) => pf.shrinkWords(i + 2) === w));

// ── 6. Pixel edits on a shrunk picture (AUDIT 2026-12-04-005 L1; DESIGN -020
// words). The edit carries the shrink, so every later fit of it says the
// upload's pixels are gone. ──
// AUDIT's path: a 104 by 140 figure at 128 is shrunk by half (52 by 70);
// the edit is then re-fitted at 256, Room to move 85: 3x, 82%.
const shrunk = plan(104, 140, 128, 100);
attempt('6a: an edit on a shrink carries it: 1/2, and the smallest frame that holds the upload (256)', () => {
  const m = pf.copyMark(shrunk);
  return shrunk.mode === 'down' && shrunk.k === 2 && m !== undefined && m.k === 2 && m.keepFrame === 256;
});
check('6b: an edit on a whole fit carries nothing', pf.copyMark(plan(25, 54, 128, 100)) === undefined && pf.copyMark(undefined) === undefined);
attempt('6c: an edit on an edited copy keeps its mark; a copy shrunk again multiplies it', () => {
  const copy = pf.withCopy(plan(52, 70, 256, 85), { k: 2, keepFrame: 256 });
  const again = pf.withCopy(plan(52, 70, 32, 100), { k: 2, keepFrame: 256 });
  const a = pf.copyMark(copy), b = pf.copyMark(again);
  return copy.k === 3 && a.k === 2 && a.keepFrame === 256 && again.mode === 'down' && again.k === 3 && b.k === 6 && b.keepFrame === 256;
});
check('6d: withCopy with no mark is the fit itself', (() => { const f = plan(25, 54, 128, 100); return pf.withCopy(f, undefined) === f; })());
const copy256 = pf.withCopy(plan(52, 70, 256, 85), { k: 2, keepFrame: 256 });
check("6e: Auto-Prep's row for the copy, as DESIGN set it", words.characterSizeDetail(copy256, 85) === '82% of the frame: a half-size copy at 3x. Room to move is 85%.'
  && words.characterSizeDetail({ ...copy256, usedPct: 85 }, 85) === '85% of the frame: a half-size copy at 3x');
attempt('6f: the Used line, amber, when the frame already holds the upload: start again from it', () => {
  const l = words.usedLine(copy256, 85, 256);
  return l !== null && l.amber === true && l.text === "Used: 82%. Your edits are on a half-size copy, so some of the upload's pixels are gone. To keep every pixel, start again from the upload. Your edits will not carry over.";
});
attempt('6g: in a frame too small for the upload, it names the frame and the card\'s button', () => {
  const c = pf.withCopy(plan(52, 70, 128, 65), { k: 2, keepFrame: 256 });
  const l = words.usedLine(c, 65, 128);
  return c.mode === 'up' && c.k === 1 && l !== null && l.amber === true
    && l.text === "Used: 55%. Your edits are on a half-size copy, so some of the upload's pixels are gone. To keep every pixel, pick 256 under More settings, then press Prepare at 256x256. Your edits will not carry over.";
});
attempt('6h: when no frame holds the upload, the line ends after "gone."', () => {
  const l = words.usedLine(pf.withCopy(plan(52, 70, 128, 100), { k: 6, keepFrame: null }), 100, 128);
  return l !== null && l.amber === true && l.text.endsWith("so some of the upload's pixels are gone.") && l.text.includes('a copy at 1/6 size');
});
check('6i: like any shrink line, it shows whatever the setting, and not for a character of another frame size',
  words.usedLine(copy256, 65, 256)?.amber === true && words.usedLine(copy256, 85, 128) === null);
check('6j: a third-size and a quarter-size copy; from 1/5 on, a copy at 1/5 size',
  ['a half-size copy', 'a third-size copy', 'a quarter-size copy', 'a copy at 1/5 size'].every((w, i) => pf.copyWords(i + 2) === w));
attempt('6k: a copy shrunk again says both, in that order', () => {
  const again = pf.withCopy(plan(52, 70, 32, 100), { k: 2, keepFrame: 256 });
  return words.characterSizeDetail(again, 100) === `${again.usedPct}% of the frame: a half-size copy, shrunk to a third. Room to move is 100%.`;
});

// ── 5. The wiring (source pins; HQ -111: one line in AnimateForm.tsx) ──
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const form = read('src/components/sprites/AnimateForm.tsx');
const room = read('src/components/sprites/RoomToMove.tsx');
const prep = read('src/components/sprites/CharacterAutoPrep.tsx');
const utils = read('src/lib/spriteUtils.ts');
check('5a: AnimateForm passes the accepted character\'s plan to Room to move, in one line', form.includes('          fit={character?.fit ?? null}\n'));
check('5b: Room to move shows the Used line from that plan, amber for a shrink', room.includes('usedLine(fit, characterSizePct, frameSize)') && room.includes('data-room-used') && room.includes("used.amber ? 'text-accent-amber' : 'text-text-secondary'"));
check('5c: Auto-Prep fits whole and its row says how', prep.includes('fitToTransparentSquareWhole(') && prep.includes('characterSizeDetail(prepared?.fit ?? null, characterSizePct)'));
check('5d: Use This carries the plan with the character', /pct: prepared\.pct,\s*base,\s*fit: prepared\.fit,\s*\}\);/.test(prep));
check('5f: a pixel edit in Auto-Prep keeps the plan of the image it was made on', /const handleEditorSave = useCallback\([\s\S]*?fit: p\?\.fit,\s*\}\)\);/.test(prep));
// REV 2026-12-04-015: nothing called the two old wrappers, so they go.
const srcFiles = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? srcFiles(path.join(dir, e.name)) : /\.(ts|tsx)$/.test(e.name) ? [path.join(dir, e.name)] : []);
const oldFits = srcFiles(path.join(ROOT, 'src')).filter((f) => /fitToTransparentSquare(Padded)?\b(?!Whole)/.test(fs.readFileSync(f, 'utf8')));
check('5g: an edit on a shrunk fit marks the copy, and the copy\'s re-fits carry the mark',
  /const handleEditorSave = useCallback\([\s\S]*?copyMarkRef\.current = copyMark\(prepared\?\.fit\);/.test(prep)
  && /const mark = copyMarkRef\.current;[\s\S]*?show\(\{ \.\.\.made, fit: withCopy\(made\.fit, mark\) \}\)/.test(prep));
check('5h: a new base (source, tolerance, the skip toggle) clears the mark with the edits', /const setEditedBase = useCallback\(\(url: string \| null\) => \{[\s\S]*?if \(url === null\) copyMarkRef\.current = undefined;/.test(prep));
check('5e: the old fit functions are gone: only the whole-pixel fit is left in src', oldFits.length === 0 && /export function fitToTransparentSquareWhole\(/.test(utils) && !/Math\.min\(innerSize \/ srcW, innerSize \/ srcH\)/.test(utils), oldFits.map((f) => path.relative(ROOT, f)));

// ── 7. The shrink line in "Check your character" (DESIGN 2026-12-23-013, section 4; HQ -015) ──
// The same amber line as under Room to move, shown under the pictures while a
// shrunk fit is on display. Only the plain shrink: the copy's line names
// "Prepare at", which is on the character card, not in this panel.
attempt('7a: a shrunk fit gives the Room to move line, word for word', () => {
  const f = plan(55, 140, 128, 100);
  return words.prepShrinkLine(f, 100, 128) === words.usedLine(f, 100, 128).text
    && words.prepShrinkLine(f, 100, 128) === 'Used: 55%. This picture is bigger than the 128 frame, so it is shrunk by half and some pixels are dropped. Pick 256 under More settings to keep every pixel.';
});
attempt('7b: no line for a fit that is not a shrink, for another frame, for the copy, or before a fit', () =>
  words.prepShrinkLine(plan(25, 54, 64, 75), 75, 64) === null
  && words.prepShrinkLine(plan(50, 108, 128, 65), 65, 128) === null
  && words.prepShrinkLine(plan(55, 140, 128, 100), 100, 256) === null
  && words.prepShrinkLine(pf.withCopy(plan(52, 70, 256, 85), { k: 2, keepFrame: 256 }), 85, 256) === null
  // An edited copy of a shrunk fit: its own line names "Prepare at" (AUDIT 2026-12-23-025 L1).
  && words.prepShrinkLine(pf.withCopy(plan(55, 140, 128, 100), { k: 2, keepFrame: 256 }), 100, 128) === null
  && words.usedLine(pf.withCopy(plan(55, 140, 128, 100), { k: 2, keepFrame: 256 }), 100, 128).amber === true
  && words.prepShrinkLine(null, 100, 128) === null);
check('7c: the panel shows it in amber under the size line, only while the fit on display is current',
  /import \{[^}]*\bprepShrinkLine\b[^}]*\} from '@\/lib\/roomToMove';/.test(prep)
  && /const shrinkLine = fitCurrent && prepared \? prepShrinkLine\(prepared\.fit, characterSizePct, targetSize\) : null;/.test(prep)
  && /\{shrinkLine && \(\s*<p data-prep-shrink className="text-xs font-mono text-accent-amber">\{shrinkLine\}<\/p>\s*\)\}/.test(prep)
  && prep.indexOf('data-prep-shrink') > prep.indexOf('Prepared at {prepared.size} by {prepared.size} px.')
  && prep.indexOf('data-prep-shrink') < prep.indexOf('{roomToMoveStepOneLine(characterSizePct)}'));

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
