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
const M = await load('src/lib/cleanMarks.ts');
const O = await load('src/lib/openingLine.ts');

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


// ---- The line after Clean (sections 3, 7, 8, 8.3), put together ----
const base = { pixels: 0, frames: 0, whiteFrames: [], marked: 0, markedFrames: [], whiteOnly: false, left: [], took: false };
attempt('2b the line after Clean, case by case: the lead form with its smaller sentence and the main second press; taken more than marked; nothing marked; nothing found; green left as art; after the second press', () => {
  const L = Wd.cleanLine;
  if (typeof L !== 'function') return false;
  const want = [
    [L({ ...base, pixels: 74, frames: 1, marked: 753, markedFrames: [5, 6, 7, 8, 9, 10, 11, 12], whiteOnly: true, took: true }),
      { text: "Some white near your character in frames 5 to 12 was left and marked, because it may be part of your art. If it isn't, clean it too.", after: '74 pixels were cleaned.', marked: 'main', undo: true }],
    [L({ ...base, marked: 40, markedFrames: [2, 3], whiteOnly: false }),
      { text: "Some pixels near your character in frames 2 and 3 were left and marked, because they may be part of your art. If they aren't, clean them too.", after: '', marked: 'main', undo: false }],
    [L({ ...base, pixels: 1284, frames: 12, whiteFrames: [5, 9], marked: 61, markedFrames: [3, 4, 5, 6, 7, 8, 9, 10], took: true }),
      { text: 'Cleaned 1,284 pixels in 12 frames. White was taken in frames 5 and 9. Some pixels near your character in frames 3 to 10 may be part of your art, so they were left and marked.', after: '', marked: 'plain', undo: true }],
    [L({ ...base, pixels: 412, frames: 8, marked: 30, markedFrames: [3, 4, 5], whiteOnly: true, took: true }),
      { text: 'Cleaned 412 pixels in 8 frames. White near the edge in frames 3 to 5 may be part of your art, so it was left and marked.', after: '', marked: 'plain', undo: true }],
    [L({ ...base, pixels: 1284, frames: 12, took: true }), { text: 'Cleaned 1,284 pixels in 12 frames.', after: '', marked: null, undo: true }],
    [L({ ...base, pixels: 14, frames: 1, left: ['cyan'], took: true }),
      { text: "Cleaned 14 pixels in 1 frame. The cyan here looks like part of your art, so it was left. If it isn't, Erase area takes each speck in one click.", after: '', marked: null, undo: true }],
    [L({ ...base }), { text: 'Nothing cleaned. It looks for pink, green, blue or cyan specks and white patches at the outside of your sprite. For a patch it missed, use Erase area.', after: '', marked: null, undo: false }],
    [L({ ...base, left: ['green', 'cyan'] }), { text: "Nothing cleaned. The green and cyan here look like part of your art, so they were left. If they aren't, Erase area takes each speck in one click.", after: '', marked: null, undo: false }],
    [L({ ...base, pixels: 74, frames: 1, marked: 753, markedFrames: [5], took: true }, { pixels: 61, frames: 8 }), { text: 'Cleaned 61 more pixels in 8 frames.', after: '', marked: null, undo: true }],
  ];
  const bad = want.filter(([got, w]) => JSON.stringify(got) !== JSON.stringify(w));
  return { ok: bad.length === 0, detail: bad.slice(0, 2) };
});

// ---- The marks, drawn (section 8) ----
attempt('3a the marks: only pixels still holding their color and not see-through; a run outlined along its edge when its box is 6 screen px or more both ways, else a box of at least 6 px round it; corner to corner is one run', () => {
  if (typeof M.marksDrawing !== 'function') return false;
  const px = new Uint8ClampedArray(10 * 10 * 4);
  for (const p of [11, 12, 22]) px.set([250, 250, 250, 255], p * 4);
  const rgba = (p) => ((px[p * 4] << 24) | (px[p * 4 + 1] << 16) | (px[p * 4 + 2] << 8) | px[p * 4 + 3]) >>> 0;
  const idx = Int32Array.from([11, 12, 22, 55]);
  const cols = Uint32Array.from([rgba(11), 0x11223344, rgba(22), rgba(55)]);
  const held = M.marksStillHeld(px, idx, cols);
  // One 3x3 block and one lone pixel; a diagonal pair.
  const block = [0, 1, 2, 10, 11, 12, 20, 21, 22], lone = [88];
  const at8 = M.marksDrawing(Int32Array.from([...block, ...lone]), 10, 10, 8);
  const at1 = M.marksDrawing(Int32Array.from([...block, ...lone]), 10, 10, 1);
  const diag = M.marksDrawing(Int32Array.from([44, 55]), 10, 10, 1);
  const at2 = M.marksDrawing(Int32Array.from([...block, 77, 78, 87, 88]), 10, 10, 2);
  return { ok: Array.from(held).join() === '11,22' && at8.runs === 2 && at8.boxes.length === 0 && at8.path.length > 0
    && at1.runs === 2 && at1.boxes.length === 2 && at1.path === '' && at1.boxes.some((b) => b.w === 6 && b.h === 6 && b.x === 8.5 - 3 && b.y === 8.5 - 3)
    && diag.runs === 1 && at2.runs === 2 && at2.boxes.length === 1 && at2.boxes[0].w === 6 && at2.path.length > 0
    && M.MARK_AMBER === '#d4871c' && M.MARK_DASH === '2 2' && M.MARK_MIN_BOX === 6,
    detail: { held: Array.from(held), at8: [at8.runs, at8.boxes.length], at1: at1.boxes, diag: diag.runs, at2: [at2.runs, at2.boxes] } };
});
attempt('3b Show marks\' solid layer: what Clean takes as before, white it takes in the cleared color, and nothing where it would mark (that is dashed)', async () => {
  if (typeof M.cleanOverlay !== 'function') return false;
  const frames = sheet((i) => frame(i, { patch: i >= 3, fringe: i % 2 === 0, rim: i >= 3, pocket: true }));
  const r = await C.cleanSheetInSlices(frames, W, H, noTurn, () => false, { only: 4 });
  const f = r.frames[4];
  const o = M.cleanOverlay(W, H, f.scan, f.whiteTaken);
  const on = (p) => o[p * 4 + 3] === 255;
  const fringe = Array.from({ length: 25 }, (_, k) => (12 + k) * W + 13).every(on);
  const patch = on(20 * W + 31) && o[(20 * W + 31) * 4] === 0 && o[(20 * W + 31) * 4 + 1] === 229 && o[(20 * W + 31) * 4 + 2] === 255;
  const marks = Array.from(f.marked).every((p) => !on(p));
  return { ok: fringe && patch && marks && f.marked.length > 0, detail: { fringe, patch, marks, n: f.marked.length } };
});


// ---- The opening line (sections 1 to 4) ----
attempt('4a the opening scan kept by pixel: made later only where a pixel still holds what it held, so a pixel drawn over since stays; the marks with their colors then', async () => {
  if (typeof C.recordedClean !== 'function' || typeof C.applyRecorded !== 'function') return false;
  const frames = sheet((i) => frame(i, { fringe: i % 2 === 0, patch: i >= 3, rim: i >= 3 }));
  const r = await C.cleanSheetInSlices(frames, W, H, noTurn, () => false);
  const rec = C.recordedClean(frames, r);
  const f4 = rec.frames[4];
  const drawn = new Uint8ClampedArray(frames[4]);
  drawn.set([10, 200, 10, 255], (20 * W + 13) * 4);
  const a = C.applyRecorded(drawn, f4);
  const whole = C.applyRecorded(frames[4], f4);
  const same = whole.out.every((v, k) => v === r.frames[4].out[k]);
  return { ok: rec.frames.length === 12 && f4.idx.length === r.frames[4].taken && f4.marked.length === r.frames[4].marked.length && same
    && a.n === f4.idx.length - 1 && a.out[(20 * W + 13) * 4 + 3] === 255 && a.out[(20 * W + 13) * 4 + 1] === 200 && a.out[(21 * W + 13) * 4 + 3] === 0
    && f4.markedRgba.every((c, k) => c === C.rgbaAt(frames[4], f4.marked[k])) && rec.frames[1] === null && rec.colors === 1,
    detail: { n: a.n, idx: f4.idx.length, same, f1: rec.frames[1] } };
});
attempt('4b the opening line\'s words and when it is wanted: the AI\'s own pictures only, never Attack or Destroy; answered once for a draft, kept in this browser, the oldest dropped past the cap', () => {
  if (typeof O.openingLineWords !== 'function') return false;
  const store = (() => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; })();
  const words = O.openingLineWords([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) === 'Frames 1 to 12 may still have bits of the old background, such as pink, purple or white specks near your character.'
    && O.openingLineWords([1]) === 'Frame 1 may still have bits of the old background, such as pink, purple or white specks near your character.' && O.SHOW_WHERE === 'Show where';
  const wanted = O.openingWanted('gallery', ['walk']) && O.openingWanted('generation', []) && !O.openingWanted('upload', []) && !O.openingWanted('sheet-import', []) && !O.openingWanted('aseprite', [])
    && !O.openingWanted(undefined, []) && !O.openingWanted('gallery', ['attack']) && !O.openingWanted('gallery', ['Destroy']);
  const before = O.openingAnswered('page:a', store);
  O.answerOpening('page:a', store);
  O.answerOpening(null, store);
  const after = O.openingAnswered('page:a', store) && !O.openingAnswered('page:b', store) && !O.openingAnswered(null, store);
  for (let k = 0; k < O.OPENING_KEEP; k++) O.answerOpening(`page:x${k}`, store);
  const capped = JSON.parse(store.getItem(O.OPENING_STORE_KEY)).length === O.OPENING_KEEP && !O.openingAnswered('page:a', store);
  return { ok: words && wanted && !before && after && capped && O.OPENING_STORE_KEY === 'sb.leftover-line.v1', detail: { words, wanted, before, after, capped } };
});

await Promise.all(pending);
if (failed > 0) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log('\nall passed');
