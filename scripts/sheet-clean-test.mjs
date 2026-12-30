// scripts/sheet-clean-test.mjs
//
// Offline tests for src/lib/sheetClean.ts (the editor's one Clean on every
// frame: pink and the key colors, a white ring, white patches by rule R8,
// and what it marks) and src/lib/sheetCleanWords.ts (DESIGN's ticket
// leftover-on-open, draft 6, sections 3, 7, 8, 8.2 and 8.3; HQ
// 2026-12-30-086).
// Run from the repo root: `node scripts/sheet-clean-test.mjs`. Bundles the
// modules with esbuild into local/.sheet-clean-test/ (gitignored); every
// picture is made up here. Prints only case names and pass or fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.sheet-clean-test');
async function load(rel) {
  const outfile = path.join(OUT, path.basename(rel).replace(/\.tsx?$/, '.mjs'));
  if (!fs.existsSync(path.join(ROOT, rel))) return {};
  try {
    await build({ entryPoints: [path.join(ROOT, rel)], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent', tsconfig: path.join(ROOT, 'tsconfig.json') });
    return await import(pathToFileURL(outfile).href);
  } catch {
    return {};
  }
}
const C = await load('src/lib/sheetClean.ts');
const Wd = await load('src/lib/sheetCleanWords.ts');

let failed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  ${JSON.stringify(detail)}`}`);
  if (!ok) failed++;
}
const pending = [];
function attempt(name, fn) {
  let r;
  try { r = fn(); } catch (e) { check(name, false, String(e && e.message ? e.message : e).slice(0, 160)); return; }
  const report = (v) => (v && typeof v === 'object' && 'ok' in v ? check(name, v.ok, v.detail) : check(name, !!v));
  if (r && typeof r.then === 'function') pending.push(r.then(report, (e) => check(name, false, String(e && e.message ? e.message : e).slice(0, 160))));
  else report(r);
}

// ---- A made-up sheet: a body and an arm with a hollow between them ----
const W = 48, H = 48;
const OUTL = [28, 28, 36], ARMOR = [120, 126, 138], SHADE = [92, 98, 112], WHITE = [255, 255, 255], RIM = [232, 239, 246], KEY = [255, 0, 255], POCKET = [176, 41, 177];
function frame(i, { patch = false, rim = false, fringe = false, pocket = false, ring = false } = {}) {
  const d = new Uint8ClampedArray(W * H * 4);
  const set = (x, y, c) => { if (x < 0 || y < 0 || x >= W || y >= H) return; d.set([...c, 255], (y * W + x) * 4); };
  const rect = (x0, y0, x1, y1, c) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) set(x, y, c); };
  rect(14, 8, 29, 40, OUTL); rect(15, 9, 28, 39, ARMOR); rect(15, 30, 28, 39, SHADE);
  rect(33, 14, 37, 40, OUTL); rect(34, 15, 36, 39, ARMOR);
  rect(29, 14, 33, 15, OUTL);
  if (pocket) { rect(18, 18, 22, 22, OUTL); rect(19, 19, 21, 21, POCKET); }
  if (patch) rect(30, 16, 32, 40, WHITE);
  if (rim) for (let x = 14; x <= 29; x++) { set(x, 7, RIM); set(x, 6, WHITE); set(x, 5, WHITE); }
  if (fringe) for (let y = 12; y <= 36; y++) set(13, y, KEY);
  if (ring) {
    const solid = (x, y) => x >= 0 && y >= 0 && x < W && y < H && d[(y * W + x) * 4 + 3] > 0;
    for (let k = 0; k < 2; k++) { const add = []; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (!solid(x, y) && (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1))) add.push([x, y]); for (const [x, y] of add) set(x, y, [250, 250, 250]); }
  }
  return d;
}
const sheet = (fn) => Array.from({ length: 12 }, (_, i) => fn(i));
const noTurn = async () => {};
const alpha0 = (d, p) => d[p * 4 + 3] === 0;

attempt('1a every frame in one go: the magenta fringe is cleared in every frame, the white in the hollow taken from frame 4 on, frames with nothing left as they are (null)', async () => {
  const frames = sheet((i) => frame(i, { patch: i >= 3, fringe: i % 2 === 0 }));
  const r = await C.cleanSheetInSlices(frames, W, H, noTurn, () => false);
  const fringePx = 25, patchPx = 75;
  const ok = r.frames.every((f, i) => {
    const want = (i % 2 === 0 ? fringePx : 0) + (i >= 3 ? patchPx : 0);
    if (want === 0) return f.out === null && f.taken === 0;
    return f.out !== null && f.taken === want && f.white === (i >= 3 ? patchPx : 0) && (i < 3 || alpha0(f.out, 20 * W + 31)) && (i % 2 !== 0 || alpha0(f.out, 20 * W + 13));
  });
  return { ok: ok && r.colors.includes('magenta'), detail: r.frames.map((f) => [f.taken, f.white, f.out === null]) };
});
attempt('1b a pale-rimmed white from frame 4 on is marked, not taken, and named by pixel; a closed-in off-color pocket held still in every frame is marked too', async () => {
  const frames = sheet((i) => frame(i, { rim: i >= 3, pocket: true }));
  const r = await C.cleanSheetInSlices(frames, W, H, noTurn, () => false);
  const f4 = r.frames[4], f0 = r.frames[0];
  return { ok: f4.taken === 0 && f4.whiteMarked === 48 && f4.marked.length === 48 + 9 && f0.whiteMarked === 0 && f0.marked.length === 9 && f4.out === null, detail: { f4: [f4.taken, f4.whiteMarked, f4.marked.length], f0: [f0.marked.length] } };
});
attempt('1c a white sticker ring round every frame is taken by the ring test, as white', async () => {
  const frames = sheet(() => frame(0, { ring: true }));
  const r = await C.cleanSheetInSlices(frames, W, H, noTurn, () => false);
  return { ok: r.frames.every((f) => f.white > 0 && f.white === f.taken && f.out !== null), detail: r.frames.map((f) => [f.taken, f.white]) };
});
attempt('1d stopped: the clean ends with null; frames of another size give nothing to do', async () => {
  const frames = sheet((i) => frame(i, { patch: i >= 3 }));
  let n = 0;
  const r = await C.cleanSheetInSlices(frames, W, H, async () => { n++; }, () => n >= 3);
  const odd = await C.cleanSheetInSlices([frames[0], new Uint8ClampedArray(16)], W, H, noTurn, () => false);
  return { ok: r === null && odd.frames.length === 0, detail: { r, n } };
});
attempt('1e the second press clears a marked pixel only while it holds the color it had; one drawn over since stays', () => {
  const px = frame(0, { rim: true });
  const marked = Int32Array.from([6 * W + 20, 6 * W + 21, 7 * W + 20]);
  const colors = Uint32Array.from([...marked].map((p) => C.rgbaAt(px, p)));
  px.set([10, 200, 10, 255], (6 * W + 21) * 4);
  const r = C.cleanMarkedPixels(px, marked, colors);
  const none = C.cleanMarkedPixels(px, new Int32Array(0), new Uint32Array(0));
  return { ok: r.n === 2 && alpha0(r.out, 6 * W + 20) && alpha0(r.out, 7 * W + 20) && !alpha0(r.out, 6 * W + 21) && !alpha0(px, 6 * W + 20) && none.out === null && none.n === 0, detail: r.n };
});
attempt('1f Show marks reads one frame: with only, that frame carries its leftover scan and the white it takes, and white counts once; the other frames are left empty', async () => {
  const frames = sheet((i) => frame(i, { patch: i >= 3, fringe: i % 2 === 0, rim: i >= 3 }));
  const all = await C.cleanSheetInSlices(frames, W, H, noTurn, () => false);
  const r = await C.cleanSheetInSlices(frames, W, H, noTurn, () => false, { only: 6 });
  const f = r.frames[6], g = all.frames[6];
  const whiteN = f.whiteTaken ? f.whiteTaken.reduce((n, x) => n + x, 0) : -1;
  const others = r.frames.every((x, i) => i === 6 || (x.out === null && x.taken === 0 && x.marked.length === 0 && x.scan === undefined));
  return { ok: f.taken === g.taken && f.white === g.white && whiteN === g.white && !!f.scan && f.marked.length === g.marked.length && f.out && g.out && f.out.every((v, k) => v === g.out[k]) && g.scan === undefined && others,
    detail: { taken: [f.taken, g.taken], white: [f.white, whiteN], others } };
});

// ---- The words ----
attempt('2a the lines, word for word (draft 6, sections 3, 7, 8, 8.2, 8.3)', () => {
  const want = [
    [Wd.cleanedInFramesLine(1284, 12), 'Cleaned 1,284 pixels in 12 frames.'],
    [Wd.cleanedInFramesLine(1, 1), 'Cleaned 1 pixel in 1 frame.'],
    [Wd.whiteTakenLine([5, 9]), 'White was taken in frames 5 and 9.'],
    [Wd.markedLine([3, 4, 5, 6, 7, 8, 9, 10], false), 'Some pixels near your character in frames 3 to 10 may be part of your art, so they were left and marked.'],
    [Wd.markedLine([3, 4, 5, 6, 7, 8, 9, 10], true), 'White near the edge in frames 3 to 10 may be part of your art, so it was left and marked.'],
    [Wd.leadLine([5, 6, 7, 8, 9, 10, 11, 12], true), "Some white near your character in frames 5 to 12 was left and marked, because it may be part of your art. If it isn't, clean it too."],
    [Wd.leadLine([5, 6, 7, 8, 9, 10, 11, 12], false), "Some pixels near your character in frames 5 to 12 were left and marked, because they may be part of your art. If they aren't, clean them too."],
    [Wd.leadAfterLine(74), '74 pixels were cleaned.'],
    [Wd.leadAfterLine(1), '1 pixel was cleaned.'],
    [Wd.leadAfterLine(0), ''],
    [Wd.cleanedMoreLine(61, 8), 'Cleaned 61 more pixels in 8 frames.'],
    [Wd.CLEAN_MARKED_TOO, 'Clean the marked pixels too'],
    [Wd.CHANGED_WHILE_LINE, 'The picture changed while Clean was working, so nothing was cleaned. Press it again.'],
    [Wd.NOTHING_FOUND_LINE, 'Nothing cleaned. It looks for pink, green, blue or cyan specks and white patches at the outside of your sprite. For a patch it missed, use Erase area.'],
    [Wd.CLEAN_ALL_CARD, 'Removes bits of the old background left around the sprite: pink, green, blue, cyan or white.'],
    [Wd.SHOWING_LEFTOVER, 'Showing: leftover background'],
    [Wd.NOTHING_MARKED, 'Leftover background: nothing marked'],
  ];
  const bad = want.filter(([a, b]) => a !== b);
  return { ok: bad.length === 0 && Wd.leadsWithMarked(691, 74) && !Wd.leadsWithMarked(74, 74), detail: bad };
});

await Promise.all(pending);
if (failed > 0) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log('\nall passed');
