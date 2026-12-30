// scripts/leftover-settle-test.mjs
//
// Offline tests for the clean's repair (BUILD-2's knight test, room
// 2026-12-30-043; HQ 2026-12-30-046): src/lib/leftoverSettle.ts, the one
// answer the editor's Clean leftover background (src/lib/editorLeftover.ts)
// and the result card's Clean (cleanLeftover in src/lib/resultCheck.ts)
// give for the key pixels they find; Show's marks; the toast's words; and
// the wiring in the store, the editor and the card's picture side, pinned in
// their source.
// Run from the repo root: `node scripts/leftover-settle-test.mjs`. Bundles
// the modules with esbuild into local/.leftover-settle-test/ (gitignored);
// every image is made up here as RGBA arrays. Prints only case names and
// pass or fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.leftover-settle-test');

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
const S = await load('src/lib/leftoverSettle.ts');
const E = await load('src/lib/editorLeftover.ts');
const RC = await load('src/lib/resultCheck.ts');
const src = (rel) => (fs.existsSync(path.join(ROOT, rel)) ? fs.readFileSync(path.join(ROOT, rel), 'utf8') : '');

let failed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  ${JSON.stringify(detail)}`}`);
  if (!ok) failed++;
}
function attempt(name, fn) {
  let r;
  try {
    r = fn();
  } catch (e) {
    check(name, false, String(e && e.message ? e.message : e).slice(0, 160));
    return;
  }
  if (r && typeof r === 'object' && 'ok' in r) check(name, r.ok, r.detail);
  else check(name, !!r);
}

// ---- Made-up pictures ----
const OUTL = [28, 28, 36]; // a dark outline
const LIGHT = [138, 143, 153]; // light armor
const MID = [93, 98, 112]; // armor, not dark
const DARKART = [107, 74, 46]; // a dark glove
const DM = [90, 15, 116]; // the key mixed into the outline (dark)
const DM2 = [125, 24, 139]; // dark too
const BM = [162, 58, 188]; // bright key
const BM2 = [195, 61, 212]; // bright key
const POCKET = [176, 41, 177]; // off-color fill
const GEM = [192, 64, 208];

function pic(W, H) {
  const d = new Uint8ClampedArray(W * H * 4);
  const set = (x, y, c, a = 255) => { const i = (y * W + x) * 4; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = a; };
  const rect = (x0, y0, x1, y1, c) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) set(x, y, c); };
  const at = (x, y) => Array.from(d.subarray((y * W + x) * 4, (y * W + x) * 4 + 4));
  return { W, H, d, set, rect, at };
}
/** A light block (x0..x1, y0..y1) with a 1 px dark outline round it. */
function block(p, x0, y0, x1, y1, fill = LIGHT) {
  p.rect(x0 - 1, y0 - 1, x1 + 1, y1 + 1, OUTL);
  p.rect(x0, y0, x1, y1, fill);
}
const masks = (p, keyTest) => {
  const N = p.W * p.H, cand = new Uint8Array(N), figure = new Uint8Array(N);
  for (let q = 0; q < N; q++) {
    if (p.d[q * 4 + 3] === 0) continue;
    figure[q] = 1;
    if (keyTest(p.d[q * 4], p.d[q * 4 + 1], p.d[q * 4 + 2])) cand[q] = 1;
  }
  return { cand, figure };
};
const isKey = (r, g, b) => Math.min(r, b) - g >= 60;
const settle = (p, size = 1, others = []) => { const { cand, figure } = masks(p, isKey); return S.settleLeftover(p.d, p.W, p.H, cand, figure, size, others); };
const kindAt = (s, p, x, y) => s.kinds[y * p.W + x];
const up = (p, k) => { const q = pic(p.W * k, p.H * k); for (let y = 0; y < q.H; y++) for (let x = 0; x < q.W; x++) q.d.set(p.d.subarray(((y / k | 0) * p.W + (x / k | 0)) * 4, ((y / k | 0) * p.W + (x / k | 0)) * 4 + 4), (y * q.W + x) * 4); return q; };
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// ---- 1. Touching the outside ----

attempt('1a the key mixed into the outline (dark, against light art) keeps its alpha and loses its magenta', () => {
  const p = pic(16, 16);
  block(p, 4, 4, 11, 11);
  for (let x = 5; x <= 10; x++) p.set(x, 3, x % 2 ? DM : DM2);
  const s = settle(p);
  const ok = [5, 6, 7, 8, 9, 10].every((x) => kindAt(s, p, x, 3) === S.SETTLE_DESPILL);
  const q = new Uint8ClampedArray(p.d); S.applySettled(q, s);
  const after = Array.from(q.subarray((3 * 16 + 5) * 4, (3 * 16 + 5) * 4 + 4));
  return { ok: ok && after[3] === 255 && Math.min(after[0], after[2]) - after[1] <= 0, detail: { after } };
});
attempt('1b a dark key pixel outside the outline (against the outline only) is cleared, not despilled', () => {
  const p = pic(16, 16);
  block(p, 4, 4, 11, 11);
  for (let y = 5; y <= 9; y++) p.set(2, y, y % 2 ? DM2 : BM);
  const s = settle(p);
  return [5, 6, 7, 8, 9].every((y) => kindAt(s, p, 2, y) === S.SETTLE_CLEAR);
});
attempt('1c a bright key pixel in the outline\'s place is cleared', () => {
  const p = pic(16, 16);
  block(p, 4, 4, 11, 11);
  p.set(7, 3, BM2);
  return kindAt(settle(p), p, 7, 3) === S.SETTLE_CLEAR;
});
attempt('1d at 2 image px per art px both layers of the mixed outline are despilled and both layers of the fringe outside it go; read at 1, only the fringe layer against the outline goes', () => {
  const p = pic(16, 16);
  block(p, 4, 4, 11, 11);
  for (let x = 5; x <= 10; x++) p.set(x, 3, DM);
  for (let y = 5; y <= 9; y++) p.set(2, y, DM2);
  const q = up(p, 2);
  const s = settle(q, 2);
  const outline = [6, 7].every((y) => [12, 13, 14, 15].every((x) => kindAt(s, q, x, y) === S.SETTLE_DESPILL));
  const fringe = [4, 5].every((x) => [12, 14, 16].every((y) => kindAt(s, q, x, y) === S.SETTLE_CLEAR));
  const s1 = settle(q, 1);
  const outerAt1 = kindAt(s1, q, 12, 6) === S.SETTLE_DESPILL && kindAt(s1, q, 12, 7) === S.SETTLE_DESPILL && kindAt(s1, q, 4, 12) === S.SETTLE_DESPILL && kindAt(s1, q, 5, 12) === S.SETTLE_CLEAR;
  return { ok: outline && fringe && outerAt1, detail: { outline, fringe, outerAt1 } };
});

// ---- 2. Closed in by the art ----

attempt('2a dark key closed in by dark art (outline mixed with it) is despilled', () => {
  const p = pic(16, 16);
  block(p, 4, 4, 11, 11, DARKART);
  p.rect(7, 7, 8, 8, [158, 33, 123]);
  const s = settle(p);
  return [[7, 7], [8, 7], [7, 8], [8, 8]].every(([x, y]) => kindAt(s, p, x, y) === S.SETTLE_DESPILL);
});
attempt('2b a one-pixel speck inside the shading takes the color around it, never a hole', () => {
  const p = pic(16, 16);
  block(p, 4, 4, 11, 11);
  p.set(7, 7, BM2);
  const s = settle(p);
  const q = new Uint8ClampedArray(p.d); S.applySettled(q, s);
  return { ok: kindAt(s, p, 7, 7) === S.SETTLE_FILL && same(Array.from(q.subarray((7 * 16 + 7) * 4, (7 * 16 + 7) * 4 + 4)), [...LIGHT, 255]), detail: Array.from(q.subarray((7 * 16 + 7) * 4, (7 * 16 + 7) * 4 + 4)) };
});
attempt('2c a 4 x 3 patch of two purples inside the armor takes the armor\'s color, pixel by pixel', () => {
  const p = pic(20, 20);
  block(p, 3, 3, 16, 16, MID);
  for (let y = 8; y <= 10; y++) for (let x = 8; x <= 11; x++) p.set(x, y, (x + y) % 2 ? BM : BM2);
  const s = settle(p);
  const q = new Uint8ClampedArray(p.d); S.applySettled(q, s);
  let all = true;
  for (let y = 8; y <= 10; y++) for (let x = 8; x <= 11; x++) all = all && kindAt(s, p, x, y) === S.SETTLE_FILL && same(Array.from(q.subarray((y * 20 + x) * 4, (y * 20 + x) * 4 + 4)), [...MID, 255]);
  return { ok: all && s.fill === 12 && s.clear === 0, detail: { fill: s.fill, clear: s.clear } };
});
attempt('2d the nearest art pixel\'s color, across two shades', () => {
  const p = pic(20, 20);
  block(p, 3, 3, 16, 16, MID);
  p.rect(10, 4, 15, 15, LIGHT);
  p.set(9, 8, BM2); p.set(10, 8, BM);
  const s = settle(p);
  const q = new Uint8ClampedArray(p.d); S.applySettled(q, s);
  const a = Array.from(q.subarray((8 * 20 + 9) * 4, (8 * 20 + 9) * 4 + 3)), b = Array.from(q.subarray((8 * 20 + 10) * 4, (8 * 20 + 10) * 4 + 3));
  return { ok: same(a, MID) && same(b, LIGHT), detail: { a, b } };
});

/** A body with a slot cut in it, the outline round the slot, the slot filled with flat key `h` rows tall. */
function slotted(h, key = POCKET) {
  const p = pic(24, 24);
  block(p, 3, 3, 20, 20, MID);
  p.rect(9, 6, 12, 7 + h, OUTL);
  p.rect(10, 7, 11, 6 + h, key);
  return p;
}
const signOf = (h) => S.settleLeftover(slotted(h).d, 24, 24, ...Object.values(masks(slotted(h), isKey)), 1).pockets;
attempt('2e a flat pocket with the outline round it, in a picture with no other frames: marked, not opened', () => {
  const p = slotted(8);
  const s = settle(p);
  return { ok: s.ask === 16 && s.clear === 0 && s.pockets.length === 1 && s.pockets[0].art === 16 && s.pockets[0].w === 2 && s.pockets[0].h === 8, detail: { ask: s.ask, pockets: s.pockets } };
});
attempt('2f the same pocket opens when the other frames show it changing (a gap the arm makes)', () => {
  const others = [signOf(5), signOf(3), signOf(8), signOf(5), signOf(3)];
  const s = settle(slotted(8), 1, others);
  return { ok: s.clear === 16 && s.ask === 0, detail: { clear: s.clear, ask: s.ask } };
});
attempt('2g the same pocket is marked when it holds its color and shape in two thirds of the other frames', () => {
  const s = settle(slotted(8), 1, [signOf(8), signOf(8), signOf(5)]);
  const t = settle(slotted(8), 1, [signOf(8), signOf(5), signOf(3)]);
  return { ok: s.ask === 16 && s.clear === 0 && t.clear === 16, detail: { s: [s.ask, s.clear], t: [t.ask, t.clear] } };
});
attempt('2h an opened pocket keeps its dark rim pixels, despilled', () => {
  const p = slotted(8);
  p.set(10, 7, DM);
  const s = settle(p, 1, [signOf(5), signOf(3)]);
  return { ok: kindAt(s, p, 10, 7) === S.SETTLE_DESPILL && kindAt(s, p, 11, 9) === S.SETTLE_CLEAR, detail: [kindAt(s, p, 10, 7), kindAt(s, p, 11, 9)] };
});
attempt('2i a drawn 2 x 2 gem and a drawn 1 px trim inside the armor are marked, never changed', () => {
  const p = pic(24, 24);
  block(p, 3, 3, 20, 20, MID);
  p.rect(6, 6, 7, 7, GEM);
  for (let x = 6; x <= 17; x++) p.set(x, 12, [144, 48, 160]);
  const s = settle(p, 1, [[], []]);
  const q = new Uint8ClampedArray(p.d); S.applySettled(q, s);
  return { ok: s.ask === 16 && s.clear + s.despill + s.fill === 0 && same(q, p.d), detail: { ask: s.ask, clear: s.clear, despill: s.despill, fill: s.fill } };
});
attempt('2j a 3 x 3 gem with a dark rim and a band with dark lines on both sides, steady in every frame: marked', () => {
  const p = pic(24, 24);
  block(p, 3, 3, 20, 20, MID);
  p.rect(5, 5, 9, 9, OUTL); p.rect(6, 6, 8, 8, GEM);
  p.rect(4, 13, 19, 13, OUTL); p.rect(4, 14, 19, 15, [176, 64, 192]); p.rect(4, 16, 19, 16, OUTL);
  const own = settle(p).pockets;
  const s = settle(p, 1, [own, own, own]);
  return { ok: s.ask === 9 + 32 && s.clear + s.despill + s.fill === 0, detail: { ask: s.ask, clear: s.clear, own } };
});

attempt('2k a flat key pixel between parts of different colors (no outline, not one shade) is a pocket: opens when the frames show it changing, marked alone', () => {
  const p = pic(16, 16);
  block(p, 3, 3, 12, 12, [155, 76, 38]);
  p.rect(9, 3, 12, 12, [88, 134, 198]);
  p.rect(8, 9, 8, 12, [88, 134, 198]);
  p.set(8, 7, BM2); p.set(8, 8, BM2);
  const alone = settle(p);
  const changing = settle(p, 1, [[], [], []]);
  return { ok: kindAt(alone, p, 8, 7) === S.SETTLE_ASK && kindAt(changing, p, 8, 7) === S.SETTLE_CLEAR && changing.clear === 2, detail: [kindAt(alone, p, 8, 7), kindAt(changing, p, 8, 7)] };
});
attempt('2l a one-pixel speck inside one color\'s lighter and darker shades takes the color around it, dark shading being no outline, whatever the other frames hold', () => {
  const p = pic(16, 16);
  block(p, 3, 3, 12, 12, [93, 98, 112]);
  p.rect(8, 3, 12, 12, [59, 63, 74]);
  p.set(8, 7, BM2);
  const a = settle(p), b = settle(p, 1, [[], [], []]);
  return { ok: kindAt(a, p, 8, 7) === S.SETTLE_FILL && kindAt(b, p, 8, 7) === S.SETTLE_FILL, detail: [kindAt(a, p, 8, 7), kindAt(b, p, 8, 7)] };
});

// ---- 3. Touching no art ----

attempt('3a a key area that touches no art is cleared by the settle (the caller picks which it passes)', () => {
  const p = pic(16, 16);
  block(p, 6, 6, 11, 11);
  p.set(1, 1, BM2);
  return kindAt(settle(p), p, 1, 1) === S.SETTLE_CLEAR;
});

// ---- 4. applySettled ----

attempt('4a apply: cleared to see-through with its color zeroed, or to the background on an opaque sheet; a fill copies color and alpha; marked pixels stay', () => {
  const p = pic(4, 1);
  p.set(0, 0, BM); p.set(1, 0, DM); p.set(2, 0, [10, 20, 30], 200); p.set(3, 0, GEM);
  const s = { kinds: Uint8Array.from([S.SETTLE_CLEAR, S.SETTLE_DESPILL, 0, S.SETTLE_ASK]), from: Int32Array.from([-1, -1, -1, -1]), clear: 1, despill: 1, fill: 0, ask: 1, pockets: [] };
  const a = new Uint8ClampedArray(p.d); S.applySettled(a, s);
  const b = new Uint8ClampedArray(p.d); S.applySettled(b, s, [1, 2, 3]);
  const f = new Uint8ClampedArray(p.d); S.applySettled(f, { ...s, kinds: Uint8Array.from([S.SETTLE_FILL, 0, 0, 0]), from: Int32Array.from([2, -1, -1, -1]) });
  return {
    ok: same(Array.from(a.subarray(0, 4)), [0, 0, 0, 0]) && same(Array.from(b.subarray(0, 4)), [1, 2, 3, 255]) && Math.min(a[4], a[6]) - a[5] === 0 && a[7] === 255 && same(Array.from(a.subarray(12, 16)), [...GEM, 255]) && same(Array.from(f.subarray(0, 4)), [10, 20, 30, 200]),
    detail: { a: Array.from(a), f: Array.from(f.subarray(0, 4)) },
  };
});

// ---- 5. The editor's scan ----

/** A small knight-like frame: a block with the outline mixed with the key on top, a fringe at its side, a patch inside, a speck off it. */
function frame({ fringe = true, patch = true, speck = true, gem = false } = {}) {
  const p = pic(24, 24);
  block(p, 6, 6, 17, 17, MID);
  for (let x = 8; x <= 15; x++) p.set(x, 5, x % 2 ? DM : DM2);
  if (fringe) for (let y = 8; y <= 12; y++) p.set(4, y, DM2);
  if (patch) for (let y = 10; y <= 12; y++) for (let x = 10; x <= 13; x++) p.set(x, y, (x + y) % 2 ? BM : BM2);
  if (speck) p.set(2, 15, BM2);
  if (gem) p.rect(8, 14, 9, 15, GEM);
  return p;
}
attempt('5a the editor: outline despilled, fringe cleared, patch filled, speck off the art marked', () => {
  const p = frame();
  const s = E.scanLeftover(p.d, 24, 24, 1);
  const k = (x, y) => s.kinds[y * 24 + x];
  const ok = k(9, 5) === 2 && k(4, 10) === 1 && k(11, 11) === S.SETTLE_FILL && k(2, 15) === S.SETTLE_ASK;
  return { ok: ok && s.despill === 8 && s.clear === 5 && s.fill === 12 && s.ask === 1, detail: { despill: s.despill, clear: s.clear, fill: s.fill, ask: s.ask, k: [k(9, 5), k(4, 10), k(11, 11), k(2, 15)] } };
});
attempt('5b applyLeftover: the patch takes the armor\'s color, the marked speck stays, the outline keeps its alpha', () => {
  const p = frame();
  const s = E.scanLeftover(p.d, 24, 24, 1);
  const a = new Uint8ClampedArray(p.d); E.applyLeftover(a, s);
  const at = (x, y) => Array.from(a.subarray((y * 24 + x) * 4, (y * 24 + x) * 4 + 4));
  return { ok: same(at(11, 11), [...MID, 255]) && same(at(2, 15), [...BM2, 255]) && at(9, 5)[3] === 255 && at(4, 10)[3] === 0, detail: [at(11, 11), at(2, 15), at(9, 5)] };
});
attempt('5c a speck off the art is not marked in a frame with no other leftover, nor when it sits farther than SPECK_NEAR art pixels', () => {
  const p = pic(24, 24);
  block(p, 6, 6, 17, 17, MID);
  p.set(2, 15, BM2);
  const s = E.scanLeftover(p.d, 24, 24, 1);
  const q = frame({ speck: false });
  q.set(0, 22, BM2);
  const t = E.scanLeftover(q.d, 24, 24, 1);
  return { ok: E.SPECK_NEAR === 3 && s.ask === 0 && s.clear + s.despill + s.fill === 0 && t.kinds[22 * 24] === 0, detail: { s: s.ask, t: t.kinds[22 * 24] } };
});
attempt('5d a drawn gem is marked, and cleanLeftover takes the rest, counting the fills; a second clean changes nothing', () => {
  const p = frame({ gem: true });
  const s = E.scanLeftover(p.d, 24, 24, 1);
  const a = new Uint8ClampedArray(p.d);
  const r = E.cleanLeftover(a, 24, 24, 1);
  const b = new Uint8ClampedArray(a);
  const r2 = E.cleanLeftover(b, 24, 24, 1);
  return { ok: s.kinds[14 * 24 + 8] === S.SETTLE_ASK && r.filled === 12 && r.despilled === 8 && r.cleared === 5 && r2.cleared + r2.despilled + r2.filled === 0 && same(a, b), detail: { r, r2 } };
});
attempt('5e the pocket signs of the other frames decide a pocket in the editor too (cachedPocketSigns)', () => {
  const p = slotted(8), q5 = slotted(5), q3 = slotted(3);
  const alone = E.scanLeftover(p.d, 24, 24, 1);
  const changing = E.scanLeftover(p.d, 24, 24, 1, [], [E.cachedPocketSigns(q5.d, 24, 24, 1), E.cachedPocketSigns(q3.d, 24, 24, 1)]);
  const holding = E.scanLeftover(p.d, 24, 24, 1, [], [E.cachedPocketSigns(slotted(8).d, 24, 24, 1), E.cachedPocketSigns(slotted(8).d, 24, 24, 1)]);
  const cached = E.cachedPocketSigns(q5.d, 24, 24, 1) === E.cachedPocketSigns(q5.d, 24, 24, 1);
  return { ok: alone.ask === 16 && alone.clear === 0 && changing.clear === 16 && holding.ask === 16 && cached, detail: { alone: [alone.ask, alone.clear], changing: changing.clear, holding: holding.ask } };
});
attempt('5f a thick purple run (a cape) is still left whole and unmarked', () => {
  const p = pic(24, 24);
  block(p, 6, 6, 17, 17, MID);
  p.rect(7, 7, 14, 16, [144, 48, 160]);
  const s = E.scanLeftover(p.d, 24, 24, 1);
  return s.clear + s.despill + s.fill + s.ask === 0;
});

// ---- 6. Show's marks ----

attempt('6a Show: a fill is marked yellow like a despill; a marked area gets a dotted outline, white and black in turn, its inside unmarked; a lone marked pixel is white', () => {
  const p = pic(24, 24);
  block(p, 3, 3, 20, 20, MID);
  p.rect(6, 6, 9, 9, GEM);
  p.set(15, 15, BM2);
  for (let x = 5; x <= 18; x++) p.set(x, 2, DM);
  const s = E.scanLeftover(p.d, 24, 24, 1);
  const o = E.leftoverOverlay(s);
  const at = (x, y) => Array.from(o.subarray((y * 24 + x) * 4, (y * 24 + x) * 4 + 4));
  const fillY = same(at(15, 15), [255, 214, 0, 255]);
  const q = frame();
  const sq = E.scanLeftover(q.d, 24, 24, 1);
  const lone = same(Array.from(E.leftoverOverlay(sq).subarray((15 * 24 + 2) * 4, (15 * 24 + 2) * 4 + 4)), [...E.OVERLAY_ASK_LIGHT, 255]);
  const edge = same(at(6, 6), [...E.OVERLAY_ASK_LIGHT, 255]) && same(at(7, 6), [...E.OVERLAY_ASK_DARK, 255]);
  const inside = at(7, 7)[3] === 0 && at(8, 8)[3] === 0;
  return { ok: fillY && edge && inside && lone && s.kinds[7 * 24 + 7] === S.SETTLE_ASK, detail: { fillY: at(15, 15), edge: [at(6, 6), at(7, 6)], inside: at(7, 7), lone } };
});

// ---- 7. The words ----

attempt('7a after a clean that marked pink: the count, then the marked line; nothing cleaned says so; with a color left, both, in that order', () => {
  const a = E.cleanToast(23, 1, [], 4);
  const b = E.cleanToast(0, 0, [], 4);
  const c = E.cleanToast(5, 2, ['green'], 3);
  const d = E.cleanToast(5, 1, [], 0);
  const line = "Some pink here may be part of your art, so it was left and marked. If it isn't, Erase area takes each patch in one click.";
  return {
    ok: E.ASKED_LINE === line && a === `Cleaned 23 pixels. ${line}` && b === `Nothing cleaned. ${line}` && c.startsWith('Cleaned 5 pixels (2 colors). The green here looks like part of your art') && c.endsWith(line) && d === 'Cleaned 5 pixels',
    detail: { a, b, c, d },
  };
});

// ---- 8. The card's Clean, the same answer ----

const card = (frames, start, which, artPixel) => RC.cleanLeftover({ frames, start, checkLeftover: true, artPixel }, which);
attempt('8a the card: outline despilled, fringe cleared, the patch inside filled with the armor\'s color, never a hole', () => {
  const p = frame({ speck: false });
  const start = pic(24, 24); block(start, 6, 6, 17, 17, MID);
  const f = { width: 24, height: 24, data: new Uint8ClampedArray(p.d) };
  const done = card([f], { width: 24, height: 24, data: start.d }, [0], 1);
  const at = (x, y) => Array.from(f.data.subarray((y * 24 + x) * 4, (y * 24 + x) * 4 + 4));
  return { ok: done.despilled === 8 && done.cleared === 5 && done.filled === 12 && done.asked === 0 && same(at(11, 11), [...MID, 255]) && at(9, 5)[3] === 255, detail: done };
});
attempt('8b the card and the editor give the same pixels on the same frame', () => {
  const p = frame({ speck: false, gem: true });
  const start = pic(24, 24); block(start, 6, 6, 17, 17, MID);
  const f = { width: 24, height: 24, data: new Uint8ClampedArray(p.d) };
  const done = card([f], { width: 24, height: 24, data: start.d }, [0], 1);
  const a = new Uint8ClampedArray(p.d); E.cleanLeftover(a, 24, 24, 1);
  return { ok: same(a, f.data) && done.asked === 4, detail: done };
});
attempt('8c the card counts sizes in art pixels (artPixel): at 2 image px per art px the patch is still a patch', () => {
  const p = up(frame({ speck: false }), 2);
  const start = up((() => { const s = pic(24, 24); block(s, 6, 6, 17, 17, MID); return s; })(), 2);
  const f2 = { width: 48, height: 48, data: new Uint8ClampedArray(p.d) };
  const f1 = { width: 48, height: 48, data: new Uint8ClampedArray(p.d) };
  const two = card([f2], { width: 48, height: 48, data: start.d }, [0], 2);
  const one = card([f1], { width: 48, height: 48, data: start.d }, [0]);
  return { ok: two.filled === 48 && two.asked === 0 && one.filled === 0 && one.asked === 48, detail: { two, one } };
});
attempt('8d the card: a pocket opens only when its frames show it changing; a second clean changes nothing', () => {
  const start = pic(24, 24); block(start, 3, 3, 20, 20, MID); start.rect(9, 6, 12, 15, OUTL); start.rect(10, 7, 11, 14, MID);
  const mk = (h) => ({ width: 24, height: 24, data: new Uint8ClampedArray(slotted(h).d) });
  const changing = [mk(8), mk(5), mk(3)];
  const holding = [mk(8), mk(8), mk(8)];
  const st = { width: 24, height: 24, data: start.d };
  const a = card(changing, st, [0, 1, 2], 1);
  const b = card(holding, st, [0, 1, 2], 1);
  const again = card(changing, st, [0, 1, 2], 1);
  return { ok: a.cleared === 16 + 10 + 6 && b.asked === 48 && b.cleared === 0 && again.cleared + again.despilled + again.filled === 0, detail: { a, b, again } };
});

// ---- 9. The wiring, pinned in the source ----

attempt('9a the store reads the other frames\' pocket signs and returns what was filled and marked', () => {
  const s = src('src/components/sprites/editorStore.ts');
  return s.includes('cachedPocketSigns(f.pixels, width, height, size)') && s.includes('scanLeftover(pixels, width, height, size, others, pockets)') && s.includes('filled: scan.fill, asked: scan.ask') && s.includes('scan.clear + scan.despill + scan.fill === 0') && s.includes('filled: scanD.fill, asked: scanD.ask');
});
attempt('9b the editor counts a fill as cleaned and passes what was marked to the toast, which stays as long as a color-left toast', () => {
  const s = src('src/components/sprites/PixelEditorBody.tsx');
  return s.includes('const n = cleared + despilled + filled;') && s.includes('cleanToast(n, colors, left, asked)') && s.includes('left.length > 0 || asked > 0 ? LEFT_TOAST_MS : 2000');
});
attempt('9c the card\'s picture side gives the clean the frames\' art pixel and keeps a clean that only filled', () => {
  const s = src('src/lib/resultCheckImage.ts');
  return s.includes('sheetArtPixel(frames.map((f) => artPixelRead(f.data, f.width, f.height)))') && s.includes('delivered, artPixel };') && s.includes('done.cleared + done.despilled + done.filled === 0');
});
attempt('9d resultCheck stays pure: its one import is leftoverSettle, which imports nothing', () => {
  const r = src('src/lib/resultCheck.ts'), l = src('src/lib/leftoverSettle.ts');
  const imports = r.split('\n').filter((x) => /^import /.test(x));
  return imports.length === 1 && imports[0].includes("from './leftoverSettle'") && !/^import /m.test(l);
});

console.log(failed === 0 ? '\nall passed' : `\n${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
