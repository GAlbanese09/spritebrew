// scripts/editor-sheet-clean-test.mjs
//
// Offline tests for the editor store's one Clean on every frame and its
// marks (DESIGN's ticket leftover-on-open, draft 6, sections 3, 7, 8 and
// 8.3; HQ 2026-12-30-086): cleanResidueInSlices, cleanMarked, liveClean
// and scanCleanInSlices in src/components/sprites/editorStore.ts.
// Run from the repo root: `node scripts/editor-sheet-clean-test.mjs`.
// Bundles the store with esbuild into local/.editor-sheet-clean-test/
// (gitignored); every picture is made up here. Prints only case names and
// pass or fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.editor-sheet-clean-test');
async function load(rel, opts = {}) {
  const outfile = path.join(OUT, path.basename(rel).replace(/\.tsx?$/, '.mjs'));
  if (!fs.existsSync(path.join(ROOT, rel))) return {};
  try {
    await build({ entryPoints: [path.join(ROOT, rel)], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent', tsconfig: path.join(ROOT, 'tsconfig.json'), ...opts });
    return await import(pathToFileURL(outfile).href);
  } catch {
    return {};
  }
}
const S = await load('src/components/sprites/editorStore.ts', { external: ['zustand', 'zustand/*'] });
const W2 = await load('src/lib/sheetCleanWords.ts');

let failed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  ${JSON.stringify(detail)}`}`);
  if (!ok) failed++;
}
// One case at a time: they share the store.
async function attempt(name, fn) {
  let r;
  try {
    r = await fn();
  } catch (e) {
    check(name, false, String(e && e.message ? e.message : e).slice(0, 160));
    return;
  }
  if (r && typeof r === 'object' && 'ok' in r) check(name, r.ok, r.detail);
  else check(name, !!r);
}

// ---- A made-up sheet: a body and an arm with a hollow between them ----
const W = 48, H = 48, N = W * H;
const OUTL = [28, 28, 36], ARMOR = [120, 126, 138], SHADE = [92, 98, 112], WHITE = [255, 255, 255], RIM = [232, 239, 246], KEY = [255, 0, 255];
function frame({ patch = false, rim = false, fringe = false } = {}) {
  const d = new Uint8ClampedArray(N * 4);
  const set = (x, y, c) => { if (x < 0 || y < 0 || x >= W || y >= H) return; d.set([...c, 255], (y * W + x) * 4); };
  const rect = (x0, y0, x1, y1, c) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) set(x, y, c); };
  rect(14, 8, 29, 40, OUTL); rect(15, 9, 28, 39, ARMOR); rect(15, 30, 28, 39, SHADE);
  rect(33, 14, 37, 40, OUTL); rect(34, 15, 36, 39, ARMOR);
  rect(29, 14, 33, 15, OUTL);
  if (patch) rect(30, 16, 32, 40, WHITE);
  if (rim) for (let x = 14; x <= 29; x++) { set(x, 7, RIM); set(x, 6, WHITE); set(x, 5, WHITE); }
  if (fringe) for (let y = 12; y <= 36; y++) set(13, y, KEY);
  return d;
}
const PATCH = 3 * 25, FRINGE = 25, RIMS = 48;
const s = () => S.useEditorStore.getState();
const hasStore = () => S.useEditorStore && typeof s().cleanResidueInSlices === 'function' && typeof s().cleanMarked === 'function' && typeof s().liveClean === 'function';
function open(fn, n = 12, active = 0) {
  s().reset();
  const frames = Array.from({ length: n }, (_, i) => ({ id: `f${i + 1}`, pixels: fn(i), durationMs: 100 }));
  s().loadFrames(frames, W, H, { active });
  return frames.map((f) => new Uint8ClampedArray(f.pixels));
}
const framesNow = () => s().getFrames().map((f) => f.pixels);
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const alpha0 = (d, p) => d[p * 4 + 3] === 0;
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

await attempt('s1 Clean takes the fringe and the white patches in every frame as one step, says how many, in which frames and where white went; one Undo brings every frame back, Redo cleans again', async () => {
  if (!hasStore()) return false;
  const before = open((i) => frame({ fringe: i % 2 === 0, patch: i >= 3 }));
  const h0 = s().historyIndex;
  const r = await s().cleanResidueInSlices();
  const after = framesNow().map((f) => new Uint8ClampedArray(f));
  const want = before.reduce((n, _, i) => n + (i % 2 === 0 ? FRINGE : 0) + (i >= 3 ? PATCH : 0), 0);
  const cleaned = after.every((f, i) => (i % 2 !== 0 || alpha0(f, 20 * W + 13)) && (i < 3 || alpha0(f, 20 * W + 31)));
  const step = s().historyIndex === h0 + 1;
  s().undo();
  const back = framesNow().every((f, i) => same(f, before[i]));
  const one = s().historyIndex === h0;
  s().redo();
  const again = framesNow().every((f, i) => same(f, after[i]));
  return { ok: !!r && r.pixels === want && r.frames === 11 && r.whiteFrames.join() === range(4, 12).join() && r.marked === 0 && r.markedFrames.length === 0 && r.colors === 1 && cleaned && step && back && one && again && s().activeFrame === 0,
    detail: { r, cleaned, step, back, one, again } };
});

await attempt('s2 white it cannot tell from art is left and marked, by frame, with the color each pixel has after the Clean; the result says so, white only', async () => {
  if (!hasStore()) return false;
  open((i) => frame({ fringe: true, rim: i >= 3 }));
  const r = await s().cleanResidueInSlices();
  const live = s().liveClean();
  const c = live && live.clean;
  const nowPx = framesNow();
  const rgba = (px, p) => ((px[p * 4] << 24) | (px[p * 4 + 1] << 16) | (px[p * 4 + 2] << 8) | px[p * 4 + 3]) >>> 0;
  const recorded = !!c && [...c.byFrame.entries()].every(([id, m]) => {
    const i = Number(id.slice(1)) - 1;
    return m.idx.length === RIMS && m.white === RIMS && m.idx.every((p, k) => m.rgba[k] === rgba(nowPx[i], p) && !alpha0(nowPx[i], p));
  });
  return { ok: !!r && r.marked === RIMS * 9 && r.markedFrames.join() === range(4, 12).join() && r.whiteOnly === true && r.pixels === FRINGE * 12 && !!live && live.second === false && c.took === true && c.byFrame.size === 9 && recorded,
    detail: { r, live: !!live, size: c && c.byFrame.size, recorded } };
});

await attempt('s3 the second press takes every marked pixel in every frame as a step of its own; one Undo brings back only it, with the marks; a second Undo the Clean; Redo walks forward again', async () => {
  if (!hasStore()) return false;
  open((i) => frame({ fringe: true, rim: i >= 3 }));
  await s().cleanResidueInSlices();
  const h1 = s().historyIndex;
  const afterClean = framesNow().map((f) => new Uint8ClampedArray(f));
  const m = s().cleanMarked();
  const taken = framesNow().every((f, i) => i < 3 || [5, 6, 7].every((y) => alpha0(f, y * W + 20)));
  const step = s().historyIndex === h1 + 1;
  const l2 = s().liveClean();
  s().undo();
  const l1 = s().liveClean();
  const backToClean = framesNow().every((f, i) => same(f, afterClean[i]));
  s().undo();
  const l0 = s().liveClean();
  s().redo();
  const r1 = s().liveClean();
  s().redo();
  const r2 = s().liveClean();
  const again = s().cleanMarked();
  return { ok: m.pixels === RIMS * 9 && m.frames === 9 && taken && step && !!l2 && l2.second === true && l2.clean.more.pixels === RIMS * 9 && !!l1 && l1.second === false && backToClean && l0 === null && !!r1 && r1.second === false && !!r2 && r2.second === true && again.pixels === 0,
    detail: { m, taken, step, l2: !!l2, l1: !!l1, backToClean, l0: !!l0, r1: !!r1, r2: !!r2, again } };
});

await attempt('s4 an edit puts the marks away: the second press then does nothing and adds no step; undoing the edit brings them back', async () => {
  if (!hasStore()) return false;
  open((i) => frame({ fringe: true, rim: i >= 3 }), 12, 5);
  await s().cleanResidueInSlices();
  s().beginStroke();
  s().paintPixel(2, 2, '#00ff00');
  s().endStroke();
  const h = s().historyIndex;
  const gone = s().liveClean() === null;
  const m = s().cleanMarked();
  const noStep = s().historyIndex === h;
  s().undo();
  const back = s().liveClean();
  return { ok: gone && m.pixels === 0 && noStep && !!back && back.second === false, detail: { gone, m, noStep, back: !!back } };
});

await attempt('s5 a Clean that takes nothing but marks some adds no step and cannot be undone from its line; the marks stand and the second press is one step', async () => {
  if (!hasStore()) return false;
  open((i) => frame({ rim: i >= 3 }));
  const h0 = s().historyIndex;
  const r = await s().cleanResidueInSlices();
  const live = s().liveClean();
  const noStep = s().historyIndex === h0;
  const m = s().cleanMarked();
  const step = s().historyIndex === h0 + 1;
  s().undo();
  const back = s().liveClean();
  return { ok: !!r && r.pixels === 0 && r.frames === 0 && r.marked === RIMS * 9 && noStep && !!live && live.clean.took === false && m.pixels === RIMS * 9 && step && !!back && back.second === false,
    detail: { r, noStep, took: live && live.clean.took, m, step, back: !!back } };
});

await attempt('s6 nothing to clean and nothing marked: no step, nothing kept, zeros', async () => {
  if (!hasStore()) return false;
  open(() => frame());
  const h0 = s().historyIndex;
  const r = await s().cleanResidueInSlices();
  return { ok: !!r && r.pixels === 0 && r.frames === 0 && r.marked === 0 && s().historyIndex === h0 && s().lastClean === null && s().liveClean() === null, detail: r };
});

await attempt('s7 the picture changes while Clean reads it: null, nothing cleaned, no step but the stroke', async () => {
  if (!hasStore()) return false;
  const before = open((i) => frame({ fringe: true, patch: i >= 3 }));
  const p = s().cleanResidueInSlices();
  s().beginStroke();
  s().paintPixel(2, 2, '#00ff00');
  s().endStroke();
  const h = s().historyIndex;
  const r = await p;
  const untouched = framesNow().every((f, i) => i === 0 || same(f, before[i]));
  return { ok: r === null && s().historyIndex === h && untouched && s().liveClean() === null, detail: { r: r && r.pixels, untouched } };
});

await attempt('s8 with the history full, the Clean and its second press are still found by their steps: one Undo still brings the marks back', async () => {
  if (!hasStore()) return false;
  open((i) => frame({ fringe: true, rim: i >= 3 }), 4, 3);
  for (let k = 0; k < 60; k++) {
    s().beginStroke();
    s().paintPixel(1 + (k % 10), 44, Math.floor(k / 10) % 2 ? '#102030' : '#203040');
    s().endStroke();
  }
  const full = s().historyIndex;
  await s().cleanResidueInSlices();
  const m = s().cleanMarked();
  const atCap = s().historyIndex === full;
  const l2 = s().liveClean();
  s().undo();
  const l1 = s().liveClean();
  return { ok: atCap && m.pixels === RIMS && !!l2 && l2.second === true && !!l1 && l1.second === false, detail: { full, now: s().historyIndex, m, l2: !!l2, l1: !!l1 } };
});

await attempt('s9 Show marks\' preview reads what Clean would take and mark in the frame showing, and changes nothing', async () => {
  if (!hasStore() || typeof s().scanCleanInSlices !== 'function') return false;
  open((i) => frame({ fringe: true, patch: i >= 3, rim: i >= 3 }), 12, 6);
  const h0 = s().historyIndex;
  const before = framesNow().map((f) => new Uint8ClampedArray(f));
  const v = await s().scanCleanInSlices(() => false);
  const white = v ? v.white.reduce((n, x) => n + x, 0) : -1;
  const fringe = v && v.scan ? range(12, 36).filter((y) => v.scan.kinds[y * W + 13] !== 0).length : -1;
  const untouched = s().historyIndex === h0 && framesNow().every((f, i) => same(f, before[i]));
  const stopped = await s().scanCleanInSlices(() => true);
  return { ok: !!v && v.width === W && v.height === H && white === PATCH && fringe === FRINGE && v.marked.length === RIMS && untouched && stopped === null, detail: { white, fringe, marked: v && v.marked.length, untouched } };
});

await attempt('s10 marks handed over by the result card (HQ 2026-12-30-093) are kept as a Clean that took nothing: no step, the line\'s counts, only pixels that are there, the second press takes them as one step, and an edit puts them away', async () => {
  if (!hasStore() || typeof s().takeMarks !== 'function') return false;
  open(() => frame({ rim: true }), 4, 0);
  const h0 = s().historyIndex;
  const rimAt = []; for (let x = 14; x <= 29; x++) rimAt.push(5 * W + x, 6 * W + x, 7 * W + x);
  const n = s().takeMarks([{ frame: 1, idx: Int32Array.from([...rimAt, 0, 1]) }, { frame: 3, idx: Int32Array.from(rimAt) }, { frame: 9, idx: Int32Array.from(rimAt) }]);
  const live = s().liveClean();
  const d = live && live.clean.done;
  const noStep = s().historyIndex === h0;
  const m = s().cleanMarked();
  const taken = framesNow().every((f, i) => (i === 1 || i === 3) === rimAt.every((p) => alpha0(f, p)));
  return { ok: n === 96 && !!live && live.second === false && live.clean.took === false && d.marked === 96 && d.markedFrames.join() === '2,4' && d.pixels === 0 && !d.whiteOnly && noStep
    && m.pixels === 96 && m.frames === 2 && s().historyIndex === h0 + 1 && taken, detail: { n, d, noStep, m, taken } };
});

const C = await load('src/lib/sheetClean.ts');
await attempt('s11 the opening line\'s Clean (section 4): what the scan found as the sprite opened, made in one step only where pixels still hold what they held, a stroke since left as drawn; its marks kept; Undo brings every frame back', async () => {
  if (!hasStore() || typeof s().cleanAsOpened !== 'function' || typeof C.recordedClean !== 'function') return false;
  const opened = open((i) => frame({ fringe: true, rim: i >= 3 }), 6, 0);
  const ids = s().getFrames().map((f) => f.id);
  const r = await C.cleanSheetInSlices(framesNow(), W, H, async () => {}, () => false);
  const rec = C.recordedClean(framesNow(), r);
  s().beginStroke();
  for (const y of [20, 21]) s().paintPixel(13, y, '#ff10ff');
  s().endStroke();
  const h = s().historyIndex;
  const done = s().cleanAsOpened(rec, ids);
  const now = framesNow();
  const keptStroke = [20, 21].every((y) => !alpha0(now[0], y * W + 13)) && alpha0(now[0], 22 * W + 13) && alpha0(now[1], 20 * W + 13);
  const live = s().liveClean();
  s().undo();
  const back = s().historyIndex === h && framesNow().every((f, i) => i === 0 || same(f, opened[i]));
  return { ok: !!done && done.pixels === FRINGE * 6 - 2 && done.frames === 6 && done.marked === RIMS * 3 && done.markedFrames.join() === '4,5,6' && keptStroke && !!live && live.clean.took && back,
    detail: { done: done && { pixels: done.pixels, frames: done.frames, marked: done.marked }, keptStroke, back } };
});

// ---- e. The editor, pinned in the source (sections 3, 7, 8, 8.2, 8.3) ----
const src = (rel) => {
  try {
    return fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
  } catch {
    return '';
  }
};
const body = src('src/components/sprites/PixelEditorBody.tsx');
const strip = src('src/components/sprites/EditorFrameStrip.tsx');
// HQ 2026-12-30-130: a white ring all round (outlineClean's case, George's Nov 24 "white outline around the sprite")
// is taken in the first press; what protects a drawn sticker line is the line, which names the frames where white
// was taken, and one Undo cleaning.
function ringFrame() {
  const d = frame();
  const solid = (x, y) => x >= 0 && y >= 0 && x < W && y < H && d[(y * W + x) * 4 + 3] !== 0;
  const ring = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (!solid(x, y) && [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]].some(([dx, dy]) => solid(x + dx, y + dy))) ring.push(y * W + x);
  for (const p of ring) d.set([250, 250, 250, 255], p * 4);
  return { d, ring };
}
await attempt('s12 a one-tone white ring all round in every frame (HQ -130, S7-L1 closed): taken in the first press as one step; the line names every frame where white was taken; one Undo cleaning brings every pixel back', async () => {
  if (!hasStore()) return false;
  const { ring } = ringFrame();
  const before = open(() => ringFrame().d, 8);
  const h0 = s().historyIndex;
  const r = await s().cleanResidueInSlices();
  const line = r && W2.cleanLine ? W2.cleanLine({ ...r, took: true }).text : '';
  const gone = framesNow().every((f) => ring.every((p) => alpha0(f, p)));
  const live = s().liveClean();
  s().undo();
  const back = framesNow().every((f, i) => same(f, before[i])) && s().historyIndex === h0;
  return { ok: !!r && r.pixels === ring.length * 8 && r.whiteFrames.join() === range(1, 8).join() && r.marked === 0 && /White was taken in frames 1 to 8\./.test(line) && gone && !!live && live.clean.took === true && back, detail: { r, line, n: ring.length, gone, back } };
});
await attempt('s13 a later Clean that finds nothing leaves the first Clean as it was (AUDIT S7-L2): its line and its Undo cleaning stay, no step; nothing found is said as a note', async () => {
  if (!hasStore()) return false;
  const before = open((i) => frame({ fringe: true }));
  await s().cleanResidueInSlices();
  const c1 = s().lastClean, h1 = s().historyIndex;
  const r2 = await s().cleanResidueInSlices();
  const kept = s().lastClean === c1 && s().historyIndex === h1;
  const live = s().liveClean();
  s().undo();
  const back = framesNow().every((f, i) => same(f, before[i]));
  return { ok: !!c1 && c1.took === true && !!r2 && r2.pixels === 0 && r2.marked === 0 && kept && !!live && live.clean === c1 && live.second === false && back
    && /if \(r\.frames === 0 && r\.marked === 0\) setCleanNote\(cleanLine\(\{ \.\.\.r, took: false \}\)\.text\);/.test(src('src/components/sprites/PixelEditorBody.tsx')),
    detail: { kept, live: !!live, r2, back } };
});
await attempt('s14 the second press only from the Clean\'s own step: pressed again from its own step it takes nothing and adds no step (AUDIT S7-L3)', async () => {
  if (!hasStore()) return false;
  open((i) => frame({ fringe: true, rim: i >= 3 }));
  await s().cleanResidueInSlices();
  const m1 = s().cleanMarked();
  const h = s().historyIndex, c = s().lastClean;
  const m2 = s().cleanMarked();
  return { ok: m1.pixels === RIMS * 9 && m2.pixels === 0 && m2.frames === 0 && s().historyIndex === h && s().lastClean === c && s().liveClean().second === true, detail: { m1, m2 } };
});

await attempt('e1 the line after Clean sits under the header, after the opened notice, in the quiet style (a thin amber rule), its words a live status; its words come from cleanLine on the store\'s last Clean, or a note', () => {
  const at = body.indexOf('data-opened-notice=""'), line = body.indexOf('data-clean-line=""'), end = body.indexOf('aria-label="Tools"');
  const row = line < 0 ? '' : body.slice(line, body.indexOf('</div>\n      )}', line));
  return { ok: at > 0 && line > at && line < end && /border-l-2 border-accent-amber/.test(row) && /role="status" aria-live="polite"/.test(row) && /\{cleanRow\.text\}/.test(row) && /\{cleanRow\.after && <p className="text-\[11px\] text-text-muted">\{cleanRow\.after\}<\/p>\}/.test(body)
    && body.includes('? cleanLine({ ...cleanShown.done, took: cleanShown.took }, cleanStage === 2 ? cleanShown.more : null)') && body.includes("const cleanRow = cleanNote ? { text: cleanNote, after: '', marked: null, undo: false } : cleanShown")
    && body.includes("const cleanStage = useEditorStore((s) => { const l = s.liveClean(); return l ? (l.second ? 2 : 1) : 0; });"), detail: { at, line, end } };
});
await attempt('e2 its buttons: "Clean the marked pixels too", the main one in the lead form, then "Undo cleaning"; 44 px on a touch screen; the second press is cleanMarked, Undo cleaning the toolbar\'s Undo', () => {
  return body.includes("className={cleanRow.marked === 'main' ? LINE_MAIN : LINE_BUTTON}") && body.includes('{CLEAN_MARKED_TOO}') && body.includes('{UNDO_CLEAN}')
    && body.indexOf('{CLEAN_MARKED_TOO}') < body.indexOf('{UNDO_CLEAN}') && /const LINE_TAP = 'min-h-11 md:min-h-8 pointer-coarse:min-h-11';/.test(body) && /const LINE_MAIN = `\$\{LINE_TAP\}[^`]*bg-accent-amber text-bg-primary/.test(body)
    && /const handleCleanMarked = useCallback\(\(\) => \{\s*const m = cleanMarked\(\);/.test(body) && /const handleUndoCleaning = useCallback\(\(\) => \{[\s\S]*?undo\(\);/.test(body);
});
await attempt('e3 a line with nothing marked to press goes after 10 s; one with marks stays while they do; a note goes at the next edit, and while it shows it comes first, the last Clean\'s line back after it (AUDIT S7-L2); the picture changing mid-read is said (section 8.2)', () => {
  return /const CLEAN_LINE_MS = 10_000;/.test(body) && body.includes('const lineWaits = cleanNote ? true : cleanShown ? cleanStage === 2 || cleanShown.done.marked === 0 : false;') && body.includes("const cleanRow = cleanNote ? { text: cleanNote, after: '', marked: null, undo: false } : cleanShown")
    && body.includes('useEffect(() => useEditorStore.subscribe((st) => st.revision, () => setCleanNote(null)), []);') && body.includes('setCleanNote(CHANGED_WHILE_LINE);');
});
await attempt('e4 the marks: a dashed amber outline, 2 on and 2 off, over a 3 px dark stroke, in screen px; from the last Clean at once, else Show marks\' preview; only pixels still holding their color', () => {
  const svg = body.slice(body.indexOf('data-clean-marks=""'), body.indexOf('</svg>', body.indexOf('data-clean-marks=""')));
  return svg.length > 0 && /stroke=\{MARK_EDGE\} strokeWidth=\{3\}/.test(svg) && /stroke=\{MARK_AMBER\} strokeWidth=\{1\} strokeDasharray=\{MARK_DASH\}/.test(svg) && svg.indexOf('MARK_EDGE') < svg.indexOf('MARK_AMBER')
    && body.includes('const dashedIdx = cleanMarksNow ?? previewNow?.idx ?? null;') && body.includes('marksDrawing(dashedIdx, editorWidth, editorHeight, zoom)')
    && body.includes('return m && px ? marksStillHeld(px, m.idx, m.rgba) : null;') && body.includes('if (cleanStage !== 1 || !lastClean || marksHiddenFor === lastClean) return null;');
});
await attempt('e5 Show marks turned off puts the marks away; the frame strip dots the frames with marks (4 px, amber, in the corner); the badge says nothing is marked when nothing is', () => {
  return /else \{\s*[^\n]*\n\s*setPreviewMarks\(null\);\s*setMarksHiddenFor\(useEditorStore\.getState\(\)\.lastClean\);\s*\}/.test(body)
    && body.includes('marked={markedFrameIds}') && /\{marked\?\.has\(f\.id\) && <span aria-hidden="true" data-marked-dot="" className="absolute top-0\.5 right-0\.5 w-1 h-1 rounded-full bg-accent-amber" \/>\}/.test(strip)
    && body.includes("shownMark === 'leftover' && previewNow && !previewNow.any && !(cleanMarksNow && cleanMarksNow.length > 0) ? NOTHING_MARKED : showingLine(shownMark)");
});
// DESIGN's ticket leftover-on-open, draft 7, section 8.4 (HQ 2026-12-30-120: approved, all four).
await attempt('e8 what a screen reader hears of marks (8.4.1): the line ends with "48 pixels marked in 3 frames." in a visually hidden span while marks stand; the badge with marks is named "Showing: leftover background, 48 pixels marked in 3 frames", its visible words hidden from readers; each marked frame\'s tile adds "12 pixels marked", the dot hidden; "1 pixel", "1 frame"', () => {
  const w = W2.markedCountLine && W2.showingMarkedName && W2.frameMarkedWords;
  const words = w && W2.markedCountLine(48, 3) === '48 pixels marked in 3 frames.' && W2.markedCountLine(1, 1) === '1 pixel marked in 1 frame.' && W2.markedCountLine(2, 1) === '2 pixels marked in 1 frame.'
    && W2.showingMarkedName(48, 3) === 'Showing: leftover background, 48 pixels marked in 3 frames' && W2.frameMarkedWords(12) === '12 pixels marked' && W2.frameMarkedWords(1) === '1 pixel marked';
  const row = body.slice(body.indexOf('data-clean-line=""'), body.indexOf('</div>\n      )}', body.indexOf('data-clean-line=""')));
  const line = /\{cleanCount && <span className="sr-only"> \{cleanCount\}<\/span>\}/.test(row)
    && body.includes('const cleanCount = !cleanNote && cleanShown && cleanStage === 1 && cleanShown.done.marked > 0 ? markedCountLine(cleanShown.done.marked, cleanShown.done.markedFrames.length) : null;');
  const badge = body.includes('const marksCount = cleanMarksNow && cleanMarksNow.length > 0 && lastClean ? [lastClean.done.marked, lastClean.done.markedFrames.length] : previewNow && previewNow.idx.length > 0 ? [previewNow.idx.length, 1] : null;')
    && /\{shownMark === 'leftover' && marksCount \? <><span aria-hidden="true">\{SHOWING_LEFTOVER\}<\/span><span className="sr-only">\{showingMarkedName\(marksCount\[0\], marksCount\[1\]\)\}<\/span><\/> :/.test(body);
  const tile = /aria-label=\{`\$\{frameLabel\(i \+ 1\)\}, \$\{durationText\(f\.durationMs\)\}\$\{marked\?\.has\(f\.id\) \? `, \$\{frameMarkedWords\(marked\.get\(f\.id\) \?\? 0\)\}` : ''\}`\}/.test(strip)
    && strip.includes('marked?: ReadonlyMap<string, number> | null;') && body.includes('new Map([...lastClean.byFrame].map(([id, m]) => [id, m.idx.length]))');
  return { ok: !!words && line && badge && tile, detail: { words: !!words, line, badge, tile } };
});
await attempt('e9 Show marks\' card line (8.4.2): "Marks one thing on the canvas at a time: leftover background, or colors outside your project palette. For leftover background, solid marks are what Clean takes and dashed ones are left for you to check."', () => {
  const c = src('src/lib/editorToolCards.ts');
  return c.includes("showmarks: { line: 'Marks one thing on the canvas at a time: leftover background, or colors outside your project palette. For leftover background, solid marks are what Clean takes and dashed ones are left for you to check.', greyed: HAS_PIXELS },");
});
await attempt('e7 the opening line: in the same place as the line after Clean and shown only when that is not; its three buttons in order (Clean the main one, across the row at 390); for the AI\'s own pictures, unanswered drafts, not when opened with the card\'s marks; any Clean answers it; Show where turns the marks on and opens Fix and check', () => {
  const row = body.slice(body.indexOf('data-opening-line=""'), body.indexOf('</div>\n      )}', body.indexOf('data-opening-line=""')));
  const after = body.indexOf('data-clean-line=""');
  return { ok: body.includes('{!cleanRow && openingShown && !loadError && (') && after > 0 && body.indexOf('data-opening-line=""') > after && /border-l-2 border-accent-amber/.test(row)
    && row.indexOf('{CLEAN_LEFTOVER_LABEL}') < row.indexOf('{SHOW_WHERE}') && row.indexOf('{SHOW_WHERE}') < row.indexOf('{NOT_A_PROBLEM}')
    && /className=\{`\$\{LINE_MAIN\} col-span-2`\}/.test(row) && row.includes('{openingLineWords(opening.frames)}')
    && body.includes('if (openingRanRef.current || !hasPixels || openMarks) return;') && body.includes('if (!openingWanted(source?.kind, st.tags.map((t) => t.name)) || openingAnswered(draftKey, safeStorage())) return;')
    && body.includes('void cleanSheetInSlices(pics, st.width, st.height, turnIfDue, () => !aliveRef.current).then((r) => {') && body.includes('const frames = r.frames.flatMap((f, i) => (f.taken > 0 ? [i + 1] : []));')
    && body.includes('if (openingShownRef.current) answerOpeningLine();') && body.includes('const r = now.cleanAsOpened(o.rec, o.ids);')
    && /if \(!showResidueRef\.current\) toggleShowResidue\(\);\s*if \(!sectionOpen\('fix', sections, layerCount\)\) flipSection\('fix'\);/.test(body)
    && /setOpeningDone\(true\);\s*answerOpening\(draftKey, safeStorage\(\)\);/.test(body), detail: { row: row.length } };
});
await attempt('e6 no em dash in the new files', () => {
  const dash = String.fromCharCode(0x2014);
  const files = ['src/lib/cleanMarks.ts', 'src/lib/sheetCleanWords.ts', 'src/lib/sheetClean.ts', 'src/lib/openingLine.ts', 'scripts/editor-sheet-clean-test.mjs'];
  const bad = files.filter((f) => fs.readFileSync(path.join(ROOT, f), 'utf8').includes(dash));
  return { ok: bad.length === 0, detail: bad };
});

console.log(failed === 0 ? '\nall passed' : `\n${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
