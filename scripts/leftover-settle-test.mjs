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
const RCC = await load('src/lib/resultCheckCard.ts');
const KR = await load('src/lib/keyResidue.ts');
const AP = await load('src/lib/artPixelAside.ts');
const RES = await load('src/lib/residueCleanup.ts');
const src = (rel) => (fs.existsSync(path.join(ROOT, rel)) ? fs.readFileSync(path.join(ROOT, rel), 'utf8') : '');

let failed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  ${JSON.stringify(detail)}`}`);
  if (!ok) failed++;
}
const pending = [];
function attempt(name, fn) {
  let r;
  try {
    r = fn();
  } catch (e) {
    check(name, false, String(e && e.message ? e.message : e).slice(0, 160));
    return;
  }
  const report = (v) => {
    if (v && typeof v === 'object' && 'ok' in v) check(name, v.ok, v.detail);
    else check(name, !!v);
  };
  if (r && typeof r.then === 'function') pending.push(r.then(report, (e) => check(name, false, String(e && e.message ? e.message : e).slice(0, 160))));
  else report(r);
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
const settle = (p, size = 1, others = [], opts = {}) => { const { cand, figure } = masks(p, isKey); return S.settleLeftover(p.d, p.W, p.H, cand, figure, size, others, opts); };
// The card's settle (resultCheck): a pocket that changes across the frames opens; the editor's never (HQ -1xx).
const CARD = { openChanging: true };
const kindAt = (s, p, x, y) => s.kinds[y * p.W + x];
const up = (p, k) => { const q = pic(p.W * k, p.H * k); for (let y = 0; y < q.H; y++) for (let x = 0; x < q.W; x++) q.d.set(p.d.subarray(((y / k | 0) * p.W + (x / k | 0)) * 4, ((y / k | 0) * p.W + (x / k | 0)) * 4 + 4), (y * q.W + x) * 4); return q; };
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// ---- 1. Touching the outside ----

attempt('1a the key mixed into the outline (dark, against light art) keeps its place and alpha and takes the outline\'s own color (research 13: the clean color among its neighbors, the outline first)', () => {
  const p = pic(16, 16);
  block(p, 4, 4, 11, 11);
  for (let x = 5; x <= 10; x++) p.set(x, 3, x % 2 ? DM : DM2);
  const s = settle(p);
  const ok = [5, 6, 7, 8, 9, 10].every((x) => kindAt(s, p, x, 3) === S.SETTLE_DESPILL);
  const q = new Uint8ClampedArray(p.d); S.applySettled(q, s);
  const row = [5, 6, 7, 8, 9, 10].map((x) => Array.from(q.subarray((3 * 16 + x) * 4, (3 * 16 + x) * 4 + 4)));
  return { ok: ok && row.every((c) => same(c, [...OUTL, 255])), detail: { row } };
});
attempt('1a2 with no art near to take a color from, a dark key pixel at the edge still keeps its alpha and loses its magenta', () => {
  const s = { kinds: Uint8Array.from([S.SETTLE_DESPILL]), from: Int32Array.from([-1]), clear: 0, despill: 1, fill: 0, ask: 0, own: 0, pockets: [] };
  const q = Uint8ClampedArray.from([...DM, 255]); S.applySettled(q, s);
  return { ok: q[3] === 255 && Math.min(q[0], q[2]) - q[1] === 0, detail: Array.from(q) };
});
attempt('1b a dark key pixel outside the outline (against the outline only) is cleared, not despilled', () => {
  const p = pic(16, 16);
  block(p, 4, 4, 11, 11);
  for (let y = 5; y <= 9; y++) p.set(2, y, y % 2 ? DM2 : BM);
  const s = settle(p);
  return [5, 6, 7, 8, 9].every((y) => kindAt(s, p, 2, y) === S.SETTLE_CLEAR);
});
attempt('1c a bright key pixel in the outline\'s place is cleared when it is no mix of the key and the outline (mostly key, or another color with it)', () => {
  const p = pic(16, 16);
  block(p, 4, 4, 11, 11);
  p.set(7, 3, BM2); p.set(8, 3, [255, 0, 255]);
  const s = settle(p);
  return kindAt(s, p, 7, 3) === S.SETTLE_CLEAR && kindAt(s, p, 8, 3) === S.SETTLE_CLEAR;
});
attempt('1c2 a bright key pixel in the outline\'s place that is a mix of the key and the outline (a 35% or more) takes the outline\'s color: an outline pixel more than half key keeps its place (HQ 2026-12-30-063)', () => {
  const p = pic(16, 16);
  block(p, 4, 4, 11, 11);
  const mix = (a) => [0, 1, 2].map((c) => Math.round(a * OUTL[c] + (1 - a) * [255, 0, 255][c]));
  p.set(7, 3, mix(0.35)); p.set(8, 3, mix(0.1));
  const s = settle(p);
  const q = new Uint8ClampedArray(p.d); S.applySettled(q, s);
  return { ok: kindAt(s, p, 7, 3) === S.SETTLE_DESPILL && same(Array.from(q.subarray((3 * 16 + 7) * 4, (3 * 16 + 7) * 4 + 4)), [...OUTL, 255]) && kindAt(s, p, 8, 3) === S.SETTLE_CLEAR, detail: [mix(0.35), kindAt(s, p, 7, 3), kindAt(s, p, 8, 3)] };
});
attempt('1c3 a halo of light pink round a light part of the art, with an outline elsewhere, goes: it is no mix of the outline, and is not painted as that part', () => {
  const p = pic(20, 16);
  block(p, 4, 4, 15, 11);
  p.rect(12, 3, 16, 12, [244, 241, 246]);
  for (let y = 3; y <= 12; y++) p.set(17, y, [248, 139, 250]);
  const s = settle(p);
  return [3, 6, 9, 12].every((y) => kindAt(s, p, 17, y) === S.SETTLE_CLEAR);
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

attempt('2a dark key closed in by dark art (outline mixed with it) keeps its place and takes the dark art\'s color', () => {
  const p = pic(16, 16);
  block(p, 4, 4, 11, 11, DARKART);
  p.rect(7, 7, 8, 8, [158, 33, 123]);
  const s = settle(p);
  const q = new Uint8ClampedArray(p.d); S.applySettled(q, s);
  return [[7, 7], [8, 7], [7, 8], [8, 8]].every(([x, y]) => kindAt(s, p, x, y) === S.SETTLE_DESPILL && same(Array.from(q.subarray((y * 16 + x) * 4, (y * 16 + x) * 4 + 4)), [...DARKART, 255]));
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
attempt('2f the same pocket opens on the card when the other frames show it changing (a gap the arm makes); the editor marks it, as it does a swaying flat cape (the bar grid, HQ -128 L4)', () => {
  const others = [signOf(5), signOf(3), signOf(8), signOf(5), signOf(3)];
  const s = settle(slotted(8), 1, others, CARD), e = settle(slotted(8), 1, others);
  return { ok: s.clear === 16 && s.ask === 0 && e.ask === 16 && e.clear === 0, detail: { card: [s.clear, s.ask], editor: [e.clear, e.ask] } };
});
attempt('2g the same pocket is marked when it holds its color and shape in two thirds of the other frames', () => {
  const s = settle(slotted(8), 1, [signOf(8), signOf(8), signOf(5)], CARD);
  const t = settle(slotted(8), 1, [signOf(8), signOf(5), signOf(3)], CARD);
  return { ok: s.ask === 16 && s.clear === 0 && t.clear === 16, detail: { s: [s.ask, s.clear], t: [t.ask, t.clear] } };
});
attempt('2g2 a flat pocket of the key itself (within 24 of #FF00FF in every channel) opens even when it holds still in every frame or stands alone: nobody shades art in pure key (HQ 2026-12-30-069); off-color fill held still stays marked', () => {
  const pure = slotted(8, [251, 6, 249]);
  const signPure = S.settleLeftover(pure.d, 24, 24, ...Object.values(masks(pure, isKey)), 1).pockets;
  const alone = settle(pure);
  const still = settle(slotted(8, [251, 6, 249]), 1, [signPure, signPure, signPure]);
  const hairP = slotted(8, [230, 25, 232]);
  const signHair = S.settleLeftover(hairP.d, 24, 24, ...Object.values(masks(hairP, isKey)), 1).pockets;
  const hair = settle(hairP, 1, [signHair, signHair]);
  const off = settle(slotted(8), 1, [signOf(8), signOf(8), signOf(8)]);
  return { ok: alone.clear === 16 && still.clear === 16 && hair.ask === 16 && off.ask === 16 && off.clear === 0, detail: { alone: alone.clear, still: still.clear, hair: [hair.clear, hair.ask], off: [off.clear, off.ask] } };
});
attempt('2h an opened pocket keeps its dark rim pixels, despilled', () => {
  const p = slotted(8);
  p.set(10, 7, DM);
  const s = settle(p, 1, [signOf(5), signOf(3)], CARD);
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

attempt('2k flat key between parts of different colors (no outline, not one shade) is a pocket: on the card three pixels open when the frames show it changing, marked alone; the editor marks them; two pixels are a speck, marked either way (AUDIT S7-L4)', () => {
  const at = (n) => {
    const p = pic(16, 16);
    block(p, 3, 3, 12, 12, [155, 76, 38]);
    p.rect(9, 3, 12, 12, [88, 134, 198]);
    p.rect(8, 9, 8, 12, [88, 134, 198]);
    for (let y = 9 - n; y <= 8; y++) p.set(8, y, BM2);
    return p;
  };
  const p3 = at(3), p2 = at(2);
  const alone = settle(p3, 1, [], CARD), changing = settle(p3, 1, [[], [], []], CARD), editor = settle(p3, 1, [[], [], []]);
  const speck = settle(p2, 1, [], CARD), speckChanging = settle(p2, 1, [[], [], []], CARD);
  return { ok: kindAt(alone, p3, 8, 7) === S.SETTLE_ASK && kindAt(changing, p3, 8, 7) === S.SETTLE_CLEAR && changing.clear === 3 && editor.ask === 3 && editor.clear === 0 && speck.ask === 2 && speckChanging.ask === 2 && speckChanging.clear === 0, detail: { alone: kindAt(alone, p3, 8, 7), changing: [kindAt(changing, p3, 8, 7), changing.clear], speck: speck.ask, speckChanging: [speckChanging.ask, speckChanging.clear] } };
});
attempt('2l a one-pixel speck inside one color\'s lighter and darker shades takes the color around it, dark shading being no outline, whatever the other frames hold', () => {
  const p = pic(16, 16);
  block(p, 3, 3, 12, 12, [93, 98, 112]);
  p.rect(8, 3, 12, 12, [59, 63, 74]);
  p.set(8, 7, BM2);
  const a = settle(p), b = settle(p, 1, [[], [], []]);
  return { ok: kindAt(a, p, 8, 7) === S.SETTLE_FILL && kindAt(b, p, 8, 7) === S.SETTLE_FILL, detail: [kindAt(a, p, 8, 7), kindAt(b, p, 8, 7)] };
});

attempt('2p a dark key area closed in by dark art but bigger than a blend (over 16 art pixels: a drawn violet cape, say) is not repainted: it is marked', () => {
  const p = pic(24, 24);
  block(p, 3, 3, 20, 20, DARKART);
  p.rect(6, 6, 11, 11, [144, 48, 160]); p.rect(6, 9, 11, 11, [96, 28, 112]);
  const s = settle(p, 1, [[], []]);
  return { ok: s.ask === 36 && s.despill === 0 && s.clear === 0, detail: { ask: s.ask, despill: s.despill, clear: s.clear } };
});

attempt('2q a key area that meets the outside only at a corner, where an outline steps diagonally, is closed in, not at the edge', () => {
  const p = pic(16, 16);
  p.rect(4, 4, 11, 11, OUTL); p.rect(5, 5, 10, 10, MID);
  p.set(4, 4, [0, 0, 0], 0);
  p.rect(5, 5, 7, 7, POCKET);
  const s = settle(p);
  return { ok: kindAt(s, p, 5, 5) === S.SETTLE_ASK && s.clear === 0, detail: { k: kindAt(s, p, 5, 5), clear: s.clear, ask: s.ask } };
});

// ---- 2b. The art's own colors (research 13; HQ 2026-12-30-063) ----

attempt('2m an outline drawn in one dark violet all round is the art\'s own: nothing changes, and it is counted as kept', () => {
  const p = pic(16, 16);
  p.rect(3, 3, 12, 12, [110, 30, 130]); p.rect(4, 4, 11, 11, LIGHT);
  const s = settle(p);
  return { ok: s.own === 36 && s.clear + s.despill + s.fill + s.ask === 0, detail: { own: s.own, clear: s.clear, despill: s.despill } };
});
// REV-CR-H1 (room 2026-12-30-074): a color used inside may be a cape or a thick patch of leftover, so where it
// reaches the outside it is marked, never taken, and no longer left unsaid; it was "left as the art's own" before.
attempt('2n a magenta cape the art uses deep inside, reaching the outside, is marked, never taken (REV-CR-H1); a halo of key round a picture is not (on the edge, not inside, and bright)', () => {
  const p = pic(32, 32);
  block(p, 4, 4, 27, 27);
  p.rect(5, 5, 14, 26, [192, 48, 159]);
  p.rect(4, 4, 4, 27, [192, 48, 159]); p.rect(3, 5, 3, 26, [192, 48, 159]);
  const s = settle(p);
  const h = pic(16, 16);
  h.rect(2, 2, 13, 13, [176, 41, 177]); h.rect(3, 3, 12, 12, LIGHT);
  const t = settle(h);
  return { ok: s.own === 0 && s.ask > 0 && s.clear + s.despill + s.fill === 0 && kindAt(s, p, 3, 10) === S.SETTLE_ASK && t.own === 0 && t.clear === 44, detail: { own: s.own, ask: s.ask, k: kindAt(s, p, 3, 10), t: [t.own, t.clear] } };
});
attempt('2o the key mixed into part of an outline in several strengths is not the art\'s own', () => {
  const p = pic(24, 16);
  block(p, 3, 3, 20, 12);
  for (let x = 5; x <= 12; x++) p.set(x, 2, x % 2 ? DM : DM2);
  const s = settle(p);
  return { ok: s.own === 0 && s.despill === 8, detail: { own: s.own, despill: s.despill } };
});

// REV-CR-H1: leftover that reaches the outside cannot vouch for itself. REV's pictures: a plain outlined figure.
const REV_OUT = [30, 24, 40], REV_ARM = [140, 150, 160], REV_SKIN = [220, 170, 130], PINK = [255, 0, 255];
function revFigure(W = 64, H = 56) {
  const p = pic(W, H);
  p.rect(20, 10, 43, 45, REV_OUT); p.rect(21, 11, 42, 44, REV_ARM);
  p.rect(26, 4, 37, 11, REV_OUT); p.rect(27, 5, 36, 10, REV_SKIN);
  return p;
}
function revHalo(th, col = PINK) {
  const base = revFigure(), p = pic(64, 56);
  for (let y = 0; y < 56; y++) for (let x = 0; x < 64; x++) {
    let near = false;
    for (let dy = -th; dy <= th && !near; dy++) for (let dx = -th; dx <= th; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < 64 && yy < 56 && base.d[(yy * 64 + xx) * 4 + 3]) { near = true; break; } }
    if (near) p.set(x, y, col);
  }
  for (let q = 0; q < 64 * 56; q++) if (base.d[q * 4 + 3]) p.d.set(base.d.subarray(q * 4, q * 4 + 4), q * 4);
  return p;
}
const pinkLeft = (d) => { let n = 0; for (let q = 0; q < d.length; q += 4) if (d[q + 3] > 0 && d[q] > 200 && d[q + 1] < 60 && d[q + 2] > 200) n++; return n; };
const cardClean = (p, start) => { const fr = { width: p.W, height: p.H, data: new Uint8ClampedArray(p.d) }; const r = RC.cleanLeftover({ frames: [fr], start: { width: start.W, height: start.H, data: start.d }, checkLeftover: true, artPixel: 1 }, [0]); return { r, left: pinkLeft(fr.data), data: fr.data }; };
attempt('2r a pink halo 3 to 5 px thick round a figure is cleared by the card, and at 3 px by the editor\'s Show and Clean, as before the repair (REV-CR-H1)', () => {
  const res = [3, 4, 5].map((th) => { const c = cardClean(revHalo(th), revFigure()); return { th, cleared: c.r.cleared, asked: c.r.asked, left: c.left }; });
  const h = revHalo(3);
  const s = E.scanLeftover(h.d, 64, 56, 1);
  const ed = new Uint8ClampedArray(h.d); E.applyLeftover(ed, s);
  return { ok: res.every((r) => r.left === 0 && r.asked === 0) && res[0].cleared === 432 && s.clear === 432 && s.ask === 0 && pinkLeft(ed) === 0, detail: { res, editor: [s.clear, s.ask, pinkLeft(ed)] } };
});
attempt('2s a 12 px pink blob attached outside, one of two near-pure shades, and pink between two legs open below are cleared by the card (REV-CR-H1)', () => {
  const blob = revFigure(); blob.rect(44, 18, 55, 29, PINK);
  const two = revFigure(); for (let y = 18; y < 30; y++) for (let x = 44; x < 56; x++) two.set(x, y, (x + y) % 2 ? PINK : [240, 10, 235]);
  const legs = pic(64, 64);
  legs.rect(18, 6, 45, 35, REV_OUT); legs.rect(19, 7, 44, 34, REV_ARM);
  legs.rect(18, 35, 25, 62, REV_OUT); legs.rect(19, 36, 24, 61, REV_ARM);
  legs.rect(38, 35, 45, 62, REV_OUT); legs.rect(39, 36, 44, 61, REV_ARM);
  legs.rect(26, 36, 37, 63, PINK);
  const legsStart = pic(64, 64); legsStart.d.set(legs.d); for (let y = 36; y <= 63; y++) for (let x = 26; x <= 37; x++) legsStart.set(x, y, [0, 0, 0], 0);
  const a = cardClean(blob, revFigure()), b = cardClean(two, revFigure()), c = cardClean(legs, legsStart);
  return { ok: a.r.cleared === 144 && a.left === 0 && b.r.cleared === 144 && b.left === 0 && c.r.cleared === 336 && c.left === 0, detail: [[a.r.cleared, a.left], [b.r.cleared, b.left], [c.r.cleared, c.left]] };
});
attempt('2t a flat dark magenta shadow under the feet (not pure key, used thickly) is marked by the card, never taken and never left unsaid (REV-CR-H1, HQ 2026-12-30-063: what it cannot tell, it marks)', () => {
  const p = revFigure(); p.rect(22, 46, 41, 50, [110, 0, 110]);
  const fr = { width: 64, height: 56, data: new Uint8ClampedArray(p.d) };
  const r = RC.cleanLeftover({ frames: [fr], start: { width: 64, height: 56, data: revFigure().d }, checkLeftover: true, artPixel: 1 }, [0]);
  return { ok: r.asked === 100 && r.cleared + r.despilled + r.filled === 0 && same(fr.data, p.d), detail: r };
});
attempt('2t2 the card names the frames, and the pixels, where it left pink it could not tell from art (DESIGN\'s ticket leftover-on-open, section 8.1; HQ 2026-12-30-093), and none when it left none', () => {
  const p = revFigure(); p.rect(22, 46, 41, 50, [110, 0, 110]);
  const fr = { width: 64, height: 56, data: new Uint8ClampedArray(p.d) };
  const clean = { width: 64, height: 56, data: new Uint8ClampedArray(revFigure().d) };
  const r = RC.cleanLeftover({ frames: [clean, fr], start: { width: 64, height: 56, data: revFigure().d }, checkLeftover: true, artPixel: 1 }, [0, 1]);
  const none = RC.cleanLeftover({ frames: [new Uint8ClampedArray(revFigure().d)].map((d) => ({ width: 64, height: 56, data: d })), start: { width: 64, height: 56, data: revFigure().d }, checkLeftover: true, artPixel: 1 }, [0]);
  // HQ 2026-12-30-093: and the pixels, by frame, for "See it in the editor".
  const at = r.askedAt && r.askedAt[0];
  const want = []; for (let y = 46; y <= 50; y++) for (let x = 22; x <= 41; x++) want.push(y * 64 + x);
  return { ok: r.asked === 100 && Array.isArray(r.askedFrames) && r.askedFrames.join() === '1' && Array.isArray(none.askedFrames) && none.askedFrames.length === 0
    && r.askedAt.length === 1 && at.frame === 1 && Array.from(at.idx).join() === want.join() && none.askedAt.length === 0, detail: { r: { asked: r.asked, askedFrames: r.askedFrames, at: at && [at.frame, at.idx.length] }, none: none.askedFrames } };
});
attempt('2u a filled patch takes every pixel from art, never from a key pixel nearer in (REV-CR-L1): a 4 x 4 patch over two shades, its middle two steps in, each source outside the patch', () => {
  const p = pic(24, 24);
  block(p, 3, 3, 20, 20, MID);
  p.rect(10, 4, 19, 19, LIGHT);
  for (let y = 9; y <= 12; y++) for (let x = 8; x <= 11; x++) p.set(x, y, (x * 3 + y) % 4 ? BM : BM2);
  const { cand, figure } = masks(p, isKey);
  const s = S.settleLeftover(p.d, p.W, p.H, cand, figure, 1, []);
  let fills = 0, fromKey = 0, deep = 0;
  for (let y = 9; y <= 12; y++) for (let x = 8; x <= 11; x++) {
    const q = y * 24 + x;
    if (s.kinds[q] !== S.SETTLE_FILL) continue;
    fills++;
    if (s.from[q] < 0 || cand[s.from[q]] === 1) fromKey++;
    if (Math.min(y - 8, 13 - y) >= 2 && Math.min(x - 7, 12 - x) >= 2) deep++;
  }
  const q2 = new Uint8ClampedArray(p.d); S.applySettled(q2, s);
  let art = true;
  for (let y = 9; y <= 12; y++) for (let x = 8; x <= 11; x++) { const c = Array.from(q2.subarray((y * 24 + x) * 4, (y * 24 + x) * 4 + 3)); art = art && (same(c, MID) || same(c, LIGHT)); }
  return { ok: fills === 16 && fromKey === 0 && deep === 4 && art, detail: { fills, fromKey, deep, art } };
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
attempt('5e the editor marks a flat off-key pocket, whatever its other frames show, and reads no pocket signs: a swaying flat cape looks the same (HQ -128 L4, the bar grid); a pocket of the key itself opens', () => {
  const p = slotted(8), pure = slotted(8, [251, 6, 249]);
  const s = E.scanLeftover(p.d, 24, 24, 1), sp = E.scanLeftover(pure.d, 24, 24, 1);
  return { ok: s.ask === 16 && s.clear === 0 && sp.clear === 16 && E.scanLeftover.length <= 5 && typeof E.cachedPocketSigns === 'undefined' && typeof E.pocketSignsInSlices === 'undefined', detail: { off: [s.ask, s.clear], pure: sp.clear, params: E.scanLeftover.length } };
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

// ---- 8b. In slices (HQ 2026-12-30-069) ----

const big = () => { const p = up(frame({ gem: true }), 4); return p; };
const turns = () => { let n = 0; return { turn: async () => { n++; }, count: () => n }; };
attempt('8e the settle in steps: several pieces on a big picture, and in slices the same answer as in one go', async () => {
  const p = big();
  const { cand, figure } = masks(p, isKey);
  let pieces = 0;
  const it = S.settleSteps(p.d, p.W, p.H, cand, figure, 4, []);
  let r = it.next();
  while (!r.done) { pieces++; r = it.next(); }
  const one = S.settleLeftover(p.d, p.W, p.H, cand, figure, 4, []);
  const t = turns();
  const sliced = await S.stepsInSlices(S.settleSteps(p.d, p.W, p.H, cand, figure, 4, []), t.turn, () => false);
  return { ok: pieces >= 5 && same(Array.from(sliced.kinds), Array.from(one.kinds)) && same(Array.from(sliced.from), Array.from(one.from)) && t.count() === pieces && same(Array.from(r.value.kinds), Array.from(one.kinds)), detail: { pieces, turns: t.count() } };
});
attempt('8f stopped: the sliced settle ends with null at the first piece after it says so', async () => {
  const p = big();
  const { cand, figure } = masks(p, isKey);
  let n = 0;
  const r = await S.stepsInSlices(S.settleSteps(p.d, p.W, p.H, cand, figure, 4, []), async () => { n++; }, () => n >= 2);
  return { ok: r === null && n === 2, detail: { r, n } };
});
attempt('8g the editor\'s scan in slices gives the scan in one go, and a stopped one gives nothing', async () => {
  const p = big();
  const one = E.scanLeftover(p.d, p.W, p.H, 4);
  const sliced = await E.scanLeftoverInSlices(p.d, p.W, p.H, 4, [], async () => {}, () => false);
  const stopped = await E.scanLeftoverInSlices(p.d, p.W, p.H, 4, [], async () => {}, () => true);
  return { ok: !!sliced && same(Array.from(sliced.kinds), Array.from(one.kinds)) && sliced.fill === one.fill && sliced.ask === one.ask && stopped === null, detail: { stopped } };
});
attempt('8h the card\'s Clean in slices cleans the same pixels as in one go; stopped, it hands back null', async () => {
  const start = pic(24, 24); block(start, 6, 6, 17, 17, MID);
  const mk = () => [0, 1, 2].map(() => ({ width: 24, height: 24, data: new Uint8ClampedArray(frame({ speck: false, gem: true }).d) }));
  const a = mk(), b = mk(), c = mk();
  const st = { width: 24, height: 24, data: start.d };
  const ra = RC.cleanLeftover({ frames: a, start: st, checkLeftover: true, artPixel: 1 }, [0, 1, 2]);
  const t = turns();
  const rb = await RC.cleanLeftoverInSlices({ frames: b, start: st, checkLeftover: true, artPixel: 1 }, [0, 1, 2], t.turn, () => false);
  const rc = await RC.cleanLeftoverInSlices({ frames: c, start: st, checkLeftover: true, artPixel: 1 }, [0, 1, 2], async () => {}, () => true);
  return { ok: JSON.stringify(ra) === JSON.stringify(rb) && a.every((f, i) => same(f.data, b[i].data)) && rc === null && t.count() > 6, detail: { ra, rb, turns: t.count() } };
});
attempt('8j the check for green, blue or cyan (which skips the other frames\' key scans without it) agrees with keyIndexOf on every channel step of 8 and at the key\'s edges', () => {
  const vals = [...new Set([...Array.from({ length: 33 }, (_, i) => Math.min(255, i * 8)), KR.KEY_LOW - 1, KR.KEY_LOW, KR.KEY_LOW + 1, KR.KEY_HIGH - 1, KR.KEY_HIGH, KR.KEY_HIGH + 1])];
  let bad = 0, n = 0;
  for (const r of vals) for (const g of vals) for (const b of vals) {
    n++;
    const want = KR.keyIndexOf(r, g, b) > 0;
    if (E.holdsGreenBlueCyan(new Uint8ClampedArray([r, g, b, 255])) !== want) bad++;
    if (E.holdsGreenBlueCyan(new Uint8ClampedArray([r, g, b, 0]))) bad++;
  }
  return { ok: bad === 0 && n > 30000, detail: { bad, n } };
});
attempt('8k the settle\'s picture-wide passes give the page a turn at least every quarter of a 256 px frame: many more pieces than passes, the same answer', async () => {
  const p = up(frame({ gem: true }), 11);
  const { cand, figure } = masks(p, isKey);
  let pieces = 0;
  const it = S.settleSteps(p.d, p.W, p.H, cand, figure, 11, []);
  let r = it.next();
  while (!r.done) { pieces++; r = it.next(); }
  const signs = S.settleSteps(p.d, p.W, p.H, cand, figure, 11, [], { signsOnly: true });
  let sp = 0;
  for (let q = signs.next(); !q.done; q = signs.next()) sp++;
  const one = S.settleLeftover(p.d, p.W, p.H, cand, figure, 11, []);
  const quarters = Math.ceil((p.W * p.H) / 16384);
  return { ok: p.W * p.H >= 65536 && pieces >= 8 * quarters && sp >= 7 * quarters && same(Array.from(r.value.kinds), Array.from(one.kinds)) && same(Array.from(r.value.from), Array.from(one.from)), detail: { W: p.W, pieces, sp, quarters } };
});
// AUDIT S7-M1: one area is settled in many pieces, its own pixels' work counted. AUDIT's sheet (`mine/repro-m1.cjs`):
// a 512 px frame at 8 image px per art px, a head and body with a 1 art px outline, a key halo one art px thick, one
// area. Timed after a warm run, the best of three: no step over 15% of the settle (at 6afb686f the halo was one
// step, about 47%; at this end about 2%, 6% on a loaded machine), and the same answer as in one go.
const m1Frame = (W, S) => {
  const A = Math.floor(W / S), p = pic(W, W);
  const shape = (x, y) => (((x - A / 2) ** 2 + (y - A * 0.25) ** 2 <= (A * 0.12) ** 2) ? [230, 180, 150] : (x >= A * 0.35 && x <= A * 0.65 && y >= A * 0.38 && y <= A * 0.85) ? ((x + y) % 6 === 0 ? [100, 104, 120] : [130, 135, 150]) : null);
  for (let y = 0; y < A; y++) for (let x = 0; x < A; x++) {
    let c = shape(x, y);
    if (c) { if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => !shape(x + dx, y + dy))) c = [30, 22, 30]; }
    else { let near = false; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (shape(x + dx, y + dy)) near = true; if (near) c = [255, 0, 255]; }
    if (c) p.rect(x * S, y * S, x * S + S - 1, y * S + S - 1, c);
  }
  return p;
};
attempt('8n one area at a big art pixel is many pieces (AUDIT S7-M1): on a 512 px frame at 8 image px per art px with a key halo, no step of the settle is over 15% of it, and the answer is the same as in one go', () => {
  const p = m1Frame(512, 8);
  const { cand, figure } = masks(p, isKey);
  const one = S.settleLeftover(p.d, p.W, p.H, cand, figure, 8, []);
  let best = Infinity, steps = 0, r = null;
  for (let run = 0; run < 3; run++) {
    const it = S.settleSteps(p.d, p.W, p.H, cand, figure, 8, []);
    let longest = 0, n = 0;
    const t0 = performance.now();
    let last = t0;
    for (r = it.next(); !r.done; r = it.next()) { const now = performance.now(); longest = Math.max(longest, now - last); n++; last = now; }
    const total = performance.now() - t0;
    best = Math.min(best, longest / total);
    steps = n;
  }
  return { ok: best <= 0.15 && one.clear > 0 && same(Array.from(r.value.kinds), Array.from(one.kinds)) && same(Array.from(r.value.from), Array.from(one.from)), detail: { share: Math.round(best * 1000) / 1000, steps, clear: one.clear } };
});
attempt('8n2 PIECE_WORK is a budget of pixel reads, the same as a whole-picture pass', () => ({ ok: S.PIECE_WORK === S.PASS_PIXELS && S.PASS_PIXELS === 8192, detail: { work: S.PIECE_WORK, pass: S.PASS_PIXELS } }));
attempt('8n3 the art pixel read and the residue scan in steps too (AUDIT S7-M1, at CPU x4 they were the long pieces on 384 px frames): artPixelReadSteps, leftoverArtPixelReadSteps and scanResidueSteps give the answers of one go, in many pieces; the editor\'s Clean reads in slices', () => {
  const p = m1Frame(384, 8);
  const count = (it) => { let n = 0, r = it.next(); while (!r.done) { n++; r = it.next(); } return { n, v: r.value }; };
  const a = KR.artPixelReadSteps ? count(KR.artPixelReadSteps(p.d, p.W, p.H)) : { n: 0 };
  const b = AP.leftoverArtPixelReadSteps ? count(AP.leftoverArtPixelReadSteps(p.d, p.W, p.H)) : { n: 0 };
  const c = RES.scanResidueSteps ? count(RES.scanResidueSteps(p.d, p.W, p.H, [], { reach: 24 })) : { n: 0 };
  const one = RES.scanResidue(p.d, p.W, p.H, [], { reach: 24 });
  const sc = src('src/lib/sheetClean.ts');
  const ok = a.n >= 17 && a.v === KR.artPixelRead(p.d, p.W, p.H) && b.n >= 30 && b.v === AP.leftoverArtPixelRead(p.d, p.W, p.H) && b.v === 8
    && c.n >= 17 && same(Array.from(c.v.kinds), Array.from(one.kinds)) && c.v.clear === one.clear && c.v.keep === one.keep
    && sc.includes('const read = await stepsInSlices(boxed(cachedArtPixelReadSteps(f, W, H)), turn, stopped);') && /const m = yield\* scanResidueSteps\(px, W, H, \[\], \{ reach: RESIDUE_REACH \* size \}\);/.test(src('src/lib/editorLeftover.ts'));
  return { ok, detail: { art: [a.n, a.v], aside: [b.n, b.v], residue: c.n } };
});
// The pair's mutants (M1, M2): pieces counted, not timed, so they are exact. The same head and body at art pixel 8,
// every fourth outline cell mixed with the key (dark: repainted, each read of a clean color counted).
attempt('8n4 the settle counts its work inside an area: on the 512 px frame with key mixed into its outline, at least 570 pieces (572 here; without the flood\'s, the outline read\'s or the clean color\'s cost counted, 499 to 561)', () => {
  const p = m1Frame(512, 8);
  const A = 64;
  for (let y = 0; y < A; y++) for (let x = 0; x < A; x++) { const q = (y * 8 * 512 + x * 8) * 4; if (p.d[q] === 30 && p.d[q + 1] === 22 && (x + y) % 4 === 0) p.rect(x * 8, y * 8, x * 8 + 7, y * 8 + 7, [110, 20, 120]); }
  const { cand, figure } = masks(p, isKey);
  let n = 0;
  const it = S.settleSteps(p.d, p.W, p.H, cand, figure, 8, []);
  let r = it.next();
  while (!r.done) { n++; r = it.next(); }
  return { ok: n >= 570 && r.value.despill > 2000, detail: { pieces: n, despill: r.value.despill } };
});
attempt('8n5 the art pixel read sets near-white aside too (S7-M2): a 2x frame with a fringe of one image px in near-white reads 2, the plain read 1; and the masking stops every 8192 pixels', () => {
  const W = 128, p = pic(W, W);
  const shape = (x, y) => (x >= 20 && x <= 44 && y >= 10 && y <= 54 && !(x >= 30 && x <= 33 && y >= 40));
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if (shape(x, y)) p.rect(x * 2, y * 2, x * 2 + 1, y * 2 + 1, (x + y) % 5 === 0 ? [92, 98, 112] : [[30, 22, 30], [120, 126, 138], [200, 160, 120]][(x * 3 + y) % 3]);
  const solid = (x, y) => x >= 0 && y >= 0 && x < W && y < W && p.d[(y * W + x) * 4 + 3] !== 0;
  const ring = [];
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) if (!solid(x, y) && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => solid(x + dx, y + dy))) ring.push([x, y]);
  for (const [x, y] of ring) p.set(x, y, [236, 236, 240]);
  const plain = KR.artPixelRead(p.d, W, W), aside = AP.leftoverArtPixelRead ? AP.leftoverArtPixelRead(p.d, W, W) : null;
  const big = m1Frame(384, 8);
  let n = 0; const it = AP.leftoverArtPixelReadSteps(big.d, 384, 384); for (let r = it.next(); !r.done; r = it.next()) n++;
  return { ok: plain === 1 && aside === 2 && n >= 50, detail: { plain, aside, pieces: n } };
});
attempt('8n6 opening a big pocket of the key itself gives way too: a hole 30 art px wide at art pixel 8, filled with the key, is cleared whole in at least 500 pieces (503 here; 496 without the turn inside the opening)', () => {
  const p = pic(512, 512);
  for (let y = 10; y < 54; y++) for (let x = 10; x < 54; x++) {
    const inner = x >= 17 && x < 47 && y >= 17 && y < 47, edge = x === 10 || y === 10 || x === 53 || y === 53 || ((x === 16 || x === 47) && y >= 16 && y <= 47) || ((y === 16 || y === 47) && x >= 16 && x <= 47);
    p.rect(x * 8, y * 8, x * 8 + 7, y * 8 + 7, inner ? [255, 0, 255] : edge ? [30, 22, 30] : [130, 135, 150]);
  }
  const { cand, figure } = masks(p, isKey);
  let n = 0;
  const it = S.settleSteps(p.d, p.W, p.H, cand, figure, 8, []);
  let r = it.next();
  while (!r.done) { n++; r = it.next(); }
  return { ok: n >= 500 && r.value.clear === 57600 && r.value.ask === 0, detail: { pieces: n, clear: r.value.clear } };
});
attempt('8m the change in steps: applyLeftoverSteps and applySettledSteps give the same pixels as in one go, in several pieces on a 256 px frame; the card changes its frames in steps too', () => {
  const p = up(frame({ gem: true }), 11);
  const scan = E.scanLeftover(p.d, p.W, p.H, 11);
  const a = new Uint8ClampedArray(p.d); E.applyLeftover(a, scan);
  const b = new Uint8ClampedArray(p.d);
  let pieces = 0;
  const it = E.applyLeftoverSteps(b, scan);
  let r = it.next();
  while (!r.done) { pieces++; r = it.next(); }
  const { cand, figure } = masks(p, isKey);
  const st = S.settleLeftover(p.d, p.W, p.H, cand, figure, 11, []);
  const c = new Uint8ClampedArray(p.d); S.applySettled(c, st);
  const d = new Uint8ClampedArray(p.d);
  let sp = 0;
  const it2 = S.applySettledSteps(d, st);
  let q2 = it2.next();
  while (!q2.done) { sp++; q2 = it2.next(); }
  const rc = src('src/lib/resultCheck.ts');
  return { ok: scan.clear + scan.despill + scan.fill > 0 && same(a, b) && r.value === true && pieces >= 16 && same(c, d) && sp >= 7 && /yield\* applySettledSteps\(f\.data, settled, background\);/.test(rc) && !/[^.]applySettled\(/.test(rc), detail: { pieces, sp, n: p.W * p.H } };
});
attempt('8i the words while it works: "Cleaning…" on both Clean buttons, after 200 ms (DESIGN sets the final words)', () => {
  const CARD = RCC;
  return E.CLEAN_LEFTOVER_BUSY === 'Cleaning…' && E.CLEAN_BUSY_MS === 200 && CARD.CLEANING_LABEL === 'Cleaning…' && CARD.CLEAN_BUSY_MS === 200;
});

// ---- 9. The wiring, pinned in the source ----

attempt('9a the store reads the other frames\' key scans, no pocket signs, and returns what was filled and marked', () => {
  const s = src('src/components/sprites/editorStore.ts');
  return !s.includes('PocketSigns') && s.includes('return scanLeftover(pixels, width, height, size, others);') && s.includes('filled: scan.fill, asked: scan.ask') && s.includes('scan.clear + scan.despill + scan.fill === 0');
});
attempt('9a2 the store\'s sliced scan and Clean (HQ 2026-12-30-069): the art pixel and key scans a frame a piece with the page\'s turns, the scan in slices, and a Clean that gives up, changing nothing, when the picture changed while it read', () => {
  const s = src('src/components/sprites/editorStore.ts');
  const f = s.match(/\nasync function leftoverScanInSlices\([\s\S]*?\n\}/);
  const c = s.match(/\n {4}cleanResidueInSlices: async \(\) => \{[\s\S]*?\n {4}\},/);
  return { ok: !!f && !!c && /import \{ turnIfDue \} from '@\/lib\/normalExport';/.test(s)
    && (f[0].match(/await turnIfDue\(\);\s*if \(stopped\(\)\) return null;/g) ?? []).length === 3
    && /const keys = holdsGreenBlueCyan\(pixels\);\s*await turnIfDue\(\);/.test(f[0]) && /if \(keys\) others\.push\(cachedKeyScan\(f\.pixels, width, height, size\)\);/.test(f[0])
    && !/pocketSigns/i.test(f[0]) && /return scanLeftoverInSlices\(pixels, width, height, size, others, turnIfDue, stopped\);/.test(f[0])
    && /if \(scan\) await turnIfDue\(\);\s*if \(!scan \|\| changed\(\) \|\| refusal\(get, set\)\) return null;/.test(c[0])
    // HQ 2026-12-30-086: on an equipment layer the drawing's Clean as before; every other layer, the one Clean on every frame (editor-sheet-clean-test).
    && /const done = await applyCleanScanInSlices\(get, set, scan, true, changed\);/.test(c[0]) && /const r = await cleanSheetInSlices\(pics, st\.width, st\.height, turnIfDue, changed\);\s*\/\/[^\n]*\n\s*if \(r\) await turnIfDue\(\);\s*if \(!r \|\| changed\(\) \|\| refusal\(get, set\)\) return null;/.test(c[0])
    // HQ 2026-12-30-069: the change itself in steps too, then a turn, then the one history entry.
    && /if \(!\(await stepsInSlices\(applyLeftoverSteps\(cleaned, scan\), turnIfDue, changed\)\)\) return null;\s*await turnIfDue\(\);\s*if \(changed\(\) \|\| refusal\(get, set\)\) return null;\s*commitCleaned\(get, set, cleaned, base\.onDrawing\);/.test(s), detail: { f: !!f, c: !!c } };
});
// Since the one Clean on every frame (DESIGN's ticket leftover-on-open, draft 6; HQ 2026-12-30-086) the count and the marks go to the line above the canvas, not a toast.
attempt('9b the editor counts a fill as cleaned and says what was marked in the line after Clean', () => {
  const s = src('src/components/sprites/PixelEditorBody.tsx'), c = src('src/lib/sheetClean.ts'), st = src('src/components/sprites/editorStore.ts');
  return c.includes('taken: (scan ? scan.clear + scan.despill + scan.fill : 0) + whiteTaken,') && st.includes('pixels += f.taken;') && st.includes('marked += f.marked.length;')
    && s.includes('? cleanLine({ ...cleanShown.done, took: cleanShown.took }, cleanStage === 2 ? cleanShown.more : null)') && !s.includes('cleanToast(');
});
attempt('9c the card\'s picture side gives the clean the frames\' art pixel, keeps a clean that only filled, and works in slices that a replaced result stops (HQ 2026-12-30-069)', () => {
  const s = src('src/lib/resultCheckImage.ts');
  return s.includes('const it = leftoverArtPixelReadSteps(f.data, f.width, f.height);') && /while \(!r\.done\) \{\s*await turnIfDue\(\);\s*if \(stopped\(\)\) return null;\s*r = it\.next\(\);\s*\}\s*reads\.push\(r\.value\);/.test(s) && s.includes('const artPixel = sheetArtPixel(reads);') && s.includes('delivered, artPixel };')
    // A clean that changed nothing hands back what it left, with no picture (DESIGN's ticket leftover-on-open, section 8.1).
    && s.includes('await cleanLeftoverInSlices(input, opts.frames, turnIfDue, stopped)') && s.includes('if (!done) return null;') && s.includes('if (done.cleared + done.despilled + done.filled === 0) return { url: null, left: [], ...done };') && s.includes('await checkResultInSlices(input, turnIfDue, stopped)')
    && !/[^.]cleanLeftover\(/.test(s) && !/checkResult\(input\)/.test(s);
});
attempt('9f the card\'s picture side reads each picture as a piece of its own, the sheet decoded once before it is drawn and read in bands of rows, the sheet\'s background too, and turns before it puts the frames back and before it makes the PNG (HQ 2026-12-30-069)', () => {
  const s = src('src/lib/resultCheckImage.ts');
  const f = s.match(/\nexport async function runLeftoverClean\([\s\S]*?\n\}\n/);
  if (!f) return { ok: false, detail: 'no runLeftoverClean' };
  const order = ['const sheet = await pixelsInSlices(el, stopped);', 'const frames = cutFrames(', 'const decoded = pixelsOf(await decode(opts.startUrl));', 'const start = keyedStart(decoded);', 'const background = sheetBackground(sheet.data, sheet.width, sheet.height);', 'const input = { frames, start, background, checkLeftover: opts.checkLeftover, delivered, artPixel };', 'pasteFrames(', 'ctx.putImageData(', "url: canvas.toDataURL('image/png')"].map((x) => f[0].indexOf(x));
  const between = (a, b) => /await turnIfDue\(\);\s*if \(stopped\(\)\) return null;/.test(f[0].slice(order[a], order[b]));
  return { ok: order.every((i, k) => i >= 0 && (k === 0 || i > order[k - 1])) && between(0, 1) && between(1, 2) && between(2, 3) && between(3, 4) && between(6, 7) && between(7, 8)
    && /data\.set\(ctx\.getImageData\(0, y, W, Math\.min\(band, H - y\)\)\.data, y \* W \* 4\);/.test(s) && /for \(let y = 0; y < H; y \+= band\) \{\s*await turnIfDue\(\);\s*if \(stopped\(\)\) return null;/.test(s)
    && /bitmap = typeof createImageBitmap === 'function' && !isGecko\(\) \? await createImageBitmap\(el, \{ premultiplyAlpha: 'none' \}\) : null;/.test(s) && /ctx\.drawImage\(bitmap \?\? el, 0, 0\);\s*bitmap\?\.close\(\);/.test(s), detail: order };
});
attempt('9e the card\'s Clean says it is working after a blink, and a result replaced or left stops it (HQ 2026-12-30-069)', () => {
  const hook = src('src/components/sprites/useResultCheck.ts'), block = src('src/components/sprites/ResultCheckBlock.tsx'), card = src('src/components/sprites/GenerationResult.tsx');
  // DESIGN's ticket leftover-on-open, section 8.2: a picture that changes mid-read stops it too, and the card says so (result-check-card-test L3).
  return /const slow = setTimeout\(\(\) => setCleanBusy\(true\), CLEAN_BUSY_MS\);/.test(hook) && /const stopped = \(\) => keyNow\.current !== key \|\| pictureNow\.current !== src;/.test(hook) && /clearTimeout\(slow\);\s*cleaning\.current = false;\s*setCleanBusy\(false\);\s*\/\/[^\n]*\n\s*\/\/[^\n]*\n\s*if \(keyNow\.current !== key\) return;/.test(hook)
    && /cleanNow, cleanBusy, undoCleanNow/.test(hook) && (block.match(/\{cleaning \? CLEANING_LABEL : block\.clean\.label\}/g) ?? []).length === 2 && (block.match(/aria-busy=\{cleaning \|\| undefined\}/g) ?? []).length === 2
    && /cleaning=\{resultCheck\.cleanBusy\}/.test(card);
});
attempt('9d resultCheck stays pure: its one import is leftoverSettle, which imports nothing', () => {
  const r = src('src/lib/resultCheck.ts'), l = src('src/lib/leftoverSettle.ts');
  const imports = r.split('\n').filter((x) => /^import /.test(x));
  return imports.length === 1 && imports[0].includes("from './leftoverSettle'") && !/^import /m.test(l);
});

await Promise.all(pending);
console.log(failed === 0 ? '\nall passed' : `\n${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
