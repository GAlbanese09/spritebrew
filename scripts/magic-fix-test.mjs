// scripts/magic-fix-test.mjs
//
// Offline tests for src/lib/magicFix.ts, the editor's Magic fix (George,
// Nov 11, 2026: "draw a circle around an area i want fixed and it magically
// gets fixed"; HQ 2026-11-11-065 and -068; DESIGN ticket editor-magic-fix,
// Part 2): which pixels a loop holds, what a fix inside it removes (key
// color of the four hues, tiny detached specks) and fills (key color closed
// in by art; gaps, only when asked), that nothing outside the loop changes,
// the marks and the words. Run from the repo root:
// `node scripts/magic-fix-test.mjs`. Bundles the module with esbuild into
// local/.magic-fix-test/ (gitignored); every image is made up here as RGBA
// arrays. Prints only case names and pass or fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.magic-fix-test');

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
const M = await load('src/lib/magicFix.ts');
const R = await load('src/lib/residueCleanup.ts');
const TB = await load('src/lib/editorToolbar.ts');
const K = await load('src/lib/keyResidue.ts');
const S = await (async () => {
  const outfile = path.join(OUT, 'editorStore.mjs');
  try {
    await build({ entryPoints: [path.join(ROOT, 'src/components/sprites/editorStore.ts')], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent', tsconfig: path.join(ROOT, 'tsconfig.json'), external: ['zustand', 'zustand/*'] });
    return await import(pathToFileURL(outfile).href);
  } catch {
    return {};
  }
})();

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
const has = (name) => typeof M[name] === 'function';

// ---- Made-up images ----
const GREEN = [0, 255, 0];
const CYAN = [0, 255, 255];
const BLUE = [0, 0, 255];
const MAGENTA = [255, 0, 255];
const GOBLIN = [176, 41, 177];
const LOINCLOTH = [133, 66, 133]; // the skeleton's own violet: a residue color, not a key
const SEAM = [85, 1, 89];
const SKIN = [150, 90, 50];
const SHIRT = [70, 190, 70];
const DARK = [30, 24, 40];
const LEAF = [40, 200, 60];
const BROWN = [110, 70, 30];
function canvas(W, H) {
  const px = new Uint8ClampedArray(W * H * 4);
  const put = (x, y, c, a = 255) => px.set([c[0], c[1], c[2], a], (y * W + x) * 4);
  const rect = (x0, y0, x1, y1, c) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) put(x, y, c); };
  return { px, put, rect };
}
/** A 40 x 40 picture: a dark outline round a skin body (x 10 to 29, y 5 to
 *  34), green specks on its left edge and right edge. */
function body() {
  const c = canvas(40, 40);
  c.rect(10, 5, 29, 34, DARK);
  c.rect(11, 6, 28, 33, SKIN);
  for (const y of [8, 14, 20]) c.put(9, y, GREEN);
  for (const y of [9, 15, 21]) c.put(30, y, GREEN);
  return c;
}
/** A loop as a rectangle of points in image coordinates. */
const box = (x0, y0, x1, y1) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
const at = (px, W, x, y) => Array.from(px.slice((y * W + x) * 4, (y * W + x) * 4 + 4));
const outsideSame = (a, b, mask) => { for (let p = 0; p < mask.length; p++) if (!mask[p]) for (let k = 0; k < 4; k++) if (a[p * 4 + k] !== b[p * 4 + k]) return false; return true; };
const plan = (px, W, H, loop, opts) => M.planMagicFix(px, W, H, M.loopMask(loop, W, H).mask, opts);

// ---- The words (DESIGN ticket editor-magic-fix, Part 2) ----
attempt('m1: the words, as DESIGN wrote them', () => {
  if (!has('fixBarLine')) return false;
  return M.MAGIC_FIX_LABEL === 'Magic fix' && M.MAGIC_FIX_TITLE === 'Magic fix (W): draw a loop around specks to fix them' && M.MAGIC_FIX_KEY === 'W'
    && M.fixBarLine(18, 5) === 'Fix 23 pixels? 18 removed, 5 filled.' && M.fixBarLine(18, 0) === 'Fix 18 pixels? 18 removed.'
    && M.fixBarLine(0, 5) === 'Fix 5 pixels? 5 filled.' && M.fixBarLine(1, 0) === 'Fix 1 pixel? 1 removed.'
    && M.FIX_LABEL === 'Fix' && M.CANCEL_LABEL === 'Cancel' && M.fixedLine(23) === 'Fixed 23 pixels' && M.fixedLine(1) === 'Fixed 1 pixel'
    && M.NOTHING_TO_FIX === 'Nothing to fix here.' && M.fixAnnouncement(23) === '23 pixels to fix. Press Fix or Cancel.'
    && M.fixedAnnouncement(23) === 'Fixed 23 pixels.' && M.fixedLine(1204) === 'Fixed 1,204 pixels';
});

// ---- The loop ----
attempt('m19: the hole tick, DESIGN\'s words (-069; HQ 2026-11-11-068 ruling 1: it starts off): "Also fill 1 hole (9 pixels)"; alone in the loop, "Fill 1 hole (9 pixels)" under "No specks here."', () => {
  if (!has('holeTickLine') || !has('holesAnnouncement')) return false;
  return M.holeTickLine(1, 9) === 'Also fill 1 hole (9 pixels)' && M.holeTickLine(2, 40) === 'Also fill 2 holes (40 pixels)'
    && M.holeTickLine(3, 1204) === 'Also fill 3 holes (1,204 pixels)' && M.holeTickLine(2, 1) === 'Also fill 2 holes (1 pixel)'
    && M.holeTickLine(1, 9, false) === 'Fill 1 hole (9 pixels)' && M.holeTickLine(2, 40, false) === 'Fill 2 holes (40 pixels)'
    && M.NO_SPECKS === 'No specks here.' && M.holesAnnouncement(1) === 'No specks here. 1 hole can be filled.'
    && M.holesAnnouncement(2) === 'No specks here. 2 holes can be filled.' && M.gapTickLine === undefined
    && M.MAGIC_FIX_PHONE_HINT === 'Draw a loop around specks to fix them.';
});
attempt('m2: a pixel is inside the loop when its center is; the loop closes back to its start', () => {
  if (!has('loopMask')) return false;
  const a = M.loopMask(box(2, 2, 6, 6), 10, 10);
  const inside = [];
  for (let p = 0; p < 100; p++) if (a.mask[p]) inside.push([p % 10, Math.floor(p / 10)]);
  const ok1 = a.count === 16 && inside.every(([x, y]) => x >= 2 && x <= 5 && y >= 2 && y <= 5);
  // An open triangle (3 points): closed back to the first.
  const t = M.loopMask([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }], 10, 10);
  const tri = t.mask[0] === 1 && t.mask[9 * 10 + 9] === 0 && t.mask[4 * 10 + 4] === 1 && t.mask[5 * 10 + 5] === 0;
  return { ok: ok1 && tri, detail: { count: a.count, inside: inside.length, tri: t.count } };
});
attempt('m3: a loop with almost no area (under 4 pixels inside) reads as dropped; a loop off the picture holds nothing outside it', () => {
  if (!has('loopMask')) return false;
  const thin = M.loopMask([{ x: 1, y: 1 }, { x: 8, y: 1.2 }, { x: 1, y: 1.4 }], 10, 10);
  const off = M.loopMask(box(-5, -5, 3, 3), 10, 10);
  return { ok: thin.count < M.LOOP_MIN && M.LOOP_MIN === 4 && off.count === 9, detail: { thin: thin.count, off: off.count } };
});

// ---- What a fix does ----
attempt('m4: key color inside the loop is removed, whatever its shape; the specks outside the loop are not touched, nor any pixel outside it', () => {
  if (!has('planMagicFix')) return false;
  const { px } = body();
  const before = new Uint8ClampedArray(px);
  const loop = box(0, 0, 20, 40); // the left half: the left specks only
  const { mask } = M.loopMask(loop, 40, 40);
  const p = M.planMagicFix(px, 40, 40, mask);
  M.applyMagicFix(px, p);
  const leftGone = [8, 14, 20].every((y) => at(px, 40, 9, y)[3] === 0);
  const rightKept = [9, 15, 21].every((y) => at(px, 40, 30, y).join() === [...GREEN, 255].join());
  return { ok: p.removed === 3 && p.filled === 0 && leftGone && rightKept && outsideSame(before, px, mask), detail: { removed: p.removed, filled: p.filled } };
});
attempt('m5: all four key hues are removed: near-pure green, blue, cyan and magenta (the goblin\'s #b029b1 too)', () => {
  if (!has('planMagicFix')) return false;
  const out = [GREEN, BLUE, CYAN, MAGENTA, GOBLIN].map((k) => {
    const c = canvas(20, 20);
    c.rect(5, 5, 14, 14, SKIN);
    c.put(4, 8, k); c.put(4, 9, k);
    return plan(c.px, 20, 20, box(0, 0, 20, 20)).removed;
  });
  return { ok: out.every((n) => n === 2), detail: out };
});
attempt('m6: art colors inside the loop are left: the skeleton\'s violet loincloth, a dark residue seam, a vivid green, a skin', () => {
  if (!has('planMagicFix')) return false;
  const c = canvas(20, 20);
  c.rect(5, 5, 14, 14, SKIN);
  c.rect(6, 10, 13, 12, LOINCLOTH);
  c.rect(9, 6, 9, 9, SEAM);
  c.rect(11, 6, 12, 8, LEAF);
  const p = plan(c.px, 20, 20, box(0, 0, 20, 20));
  return { ok: p.removed + p.filled === 0, detail: { removed: p.removed, filled: p.filled } };
});
attempt('m7: key color closed in by art is filled with the color most of its neighbors have, working inward, not removed (no holes)', () => {
  if (!has('planMagicFix')) return false;
  const c = canvas(20, 20);
  c.rect(4, 4, 15, 15, SKIN);
  c.rect(7, 7, 9, 9, GREEN); // a 3x3 green pocket in the skin
  const p = plan(c.px, 20, 20, box(0, 0, 20, 20));
  M.applyMagicFix(c.px, p);
  let skin = 0;
  for (let y = 7; y <= 9; y++) for (let x = 7; x <= 9; x++) if (at(c.px, 20, x, y).join() === [...SKIN, 255].join()) skin++;
  return { ok: p.filled === 9 && p.removed === 0 && skin === 9, detail: { filled: p.filled, removed: p.removed, skin } };
});
attempt('m8: a fill takes the most common neighbor: a pocket between skin and shirt, mostly skin, is filled skin', () => {
  if (!has('planMagicFix')) return false;
  const c = canvas(20, 20);
  c.rect(4, 4, 15, 15, SKIN);
  c.rect(4, 12, 15, 15, SHIRT);
  c.put(8, 8, GREEN);
  const p = plan(c.px, 20, 20, box(0, 0, 20, 20));
  M.applyMagicFix(c.px, p);
  return { ok: p.filled === 1 && at(c.px, 20, 8, 8).join() === [...SKIN, 255].join(), detail: { filled: p.filled, got: at(c.px, 20, 8, 8) } };
});
attempt('m9: a tiny detached speck of any color, wholly inside the loop, is removed: at most 0.1% of the largest piece of art and never under 4 px', () => {
  if (!has('planMagicFix')) return false;
  // Largest piece 60 x 60 = 3,600 px: 0.1% is 3.6, so the floor of 4 px.
  const c = canvas(80, 80);
  c.rect(10, 10, 69, 69, SKIN);
  c.rect(2, 2, 3, 3, BROWN); // 4 px, detached: removed
  c.rect(74, 2, 76, 3, BROWN); // 6 px, detached: kept
  const p = plan(c.px, 80, 80, box(0, 0, 80, 9));
  // Largest piece 120 x 120 = 14,400 px: 0.1% is 14 px; a 12 px speck goes.
  const d = canvas(140, 140);
  d.rect(10, 10, 129, 129, SKIN);
  d.rect(2, 2, 5, 4, BROWN); // 12 px
  const q = plan(d.px, 140, 140, box(0, 0, 140, 9));
  return { ok: p.removed === 4 && q.removed === 12 && M.SPECK_SHARE === 0.001 && M.SPECK_MIN === 4, detail: { p: p.removed, q: q.removed } };
});
attempt('m10: a speck partly outside the loop, and the largest piece itself, are never removed as specks', () => {
  if (!has('planMagicFix')) return false;
  const c = canvas(40, 40);
  c.rect(10, 10, 12, 12, SKIN); // the only piece: 9 px, the largest
  c.rect(1, 1, 2, 2, BROWN); // 4 px, but the loop cuts it
  const p = plan(c.px, 40, 40, box(0, 0, 40, 40));
  const q = plan(c.px, 40, 40, box(0, 0, 2, 40));
  return { ok: p.removed === 4 && q.removed === 0, detail: { p: p.removed, q: q.removed } };
});
attempt('m11: nothing to fix in the loop: an empty plan', () => {
  if (!has('planMagicFix')) return false;
  const { px } = body();
  const p = plan(px, 40, 40, box(12, 8, 26, 30));
  return { ok: p.removed === 0 && p.filled === 0 && p.gaps.count === 0, detail: p.gaps };
});
attempt('m12: after a fix the same loop finds nothing more', () => {
  if (!has('applyMagicFix')) return false;
  const { px } = body();
  const loop = box(0, 0, 40, 40);
  M.applyMagicFix(px, plan(px, 40, 40, loop));
  const again = plan(px, 40, 40, loop);
  return { ok: again.removed + again.filled === 0, detail: [again.removed, again.filled] };
});

// ---- Gaps (HQ -068 ruling 1: a tick that starts off) ----
function shoulder() {
  const c = canvas(40, 40);
  c.rect(8, 8, 31, 31, DARK);
  c.rect(9, 9, 30, 30, SHIRT);
  c.rect(14, 14, 25, 20, SKIN);
  c.rect(12, 24, 13, 25, [0, 0, 0, 0]); // a 2x2 gap in the shirt
  c.px.set([0, 0, 0, 0], (24 * 40 + 12) * 4); c.px.set([0, 0, 0, 0], (24 * 40 + 13) * 4); c.px.set([0, 0, 0, 0], (25 * 40 + 12) * 4); c.px.set([0, 0, 0, 0], (25 * 40 + 13) * 4);
  return c;
}
attempt('m13: a gap closed in by art inside the loop is counted, and filled only when asked', () => {
  if (!has('planMagicFix')) return false;
  const off = plan(shoulder().px, 40, 40, box(0, 0, 40, 40));
  const c = shoulder();
  const on = plan(c.px, 40, 40, box(0, 0, 40, 40), { fillGaps: true });
  M.applyMagicFix(c.px, on);
  const filled = [[12, 24], [13, 24], [12, 25], [13, 25]].every(([x, y]) => at(c.px, 40, x, y)[3] === 255);
  return { ok: off.gaps.count === 1 && off.gaps.pixels === 4 && off.filled === 0 && on.filled === 4 && filled, detail: { off: [off.gaps, off.filled], on: on.filled } };
});
attempt('m14: a gap is the art its neighbors share: with a key color on the picture, the neighbor closest to it in hue (the green shirt, not the dark outline or skin)', () => {
  if (!has('planMagicFix')) return false;
  const c = shoulder();
  c.put(7, 12, GREEN); c.put(7, 20, GREEN); // green key on the picture, outside the gap
  // Put skin and outline next to the gap too: skin above, outline left.
  c.rect(12, 23, 13, 23, SKIN);
  c.rect(11, 24, 11, 25, DARK);
  const p = plan(c.px, 40, 40, box(10, 22, 16, 27), { fillGaps: true });
  M.applyMagicFix(c.px, p);
  return { ok: p.gaps.count === 1 && at(c.px, 40, 12, 24).join() === [...SHIRT, 255].join(), detail: { gaps: p.gaps, got: at(c.px, 40, 12, 24) } };
});
attempt('m15: with no key color on the picture, a gap takes its most common neighbor that is not the darkest', () => {
  if (!has('planMagicFix')) return false;
  const c = shoulder();
  const p = plan(c.px, 40, 40, box(0, 0, 40, 40), { fillGaps: true });
  M.applyMagicFix(c.px, p);
  return { ok: at(c.px, 40, 13, 25).join() === [...SHIRT, 255].join(), detail: at(c.px, 40, 13, 25) };
});
attempt('m16: not a gap: transparent that reaches the picture\'s edge, one partly outside the loop, or one larger than 64 art pixels', () => {
  if (!has('planMagicFix')) return false;
  const a = plan(shoulder().px, 40, 40, box(0, 0, 12.4, 40)); // cuts the gap
  const b = canvas(40, 40);
  b.rect(2, 2, 37, 37, SHIRT);
  for (let y = 5; y <= 14; y++) for (let x = 5; x <= 11; x++) b.px.set([0, 0, 0, 0], (y * 40 + x) * 4); // 70 px
  const big = plan(b.px, 40, 40, box(0, 0, 40, 40));
  const e = canvas(20, 20);
  e.rect(0, 0, 19, 19, SHIRT);
  e.px.set([0, 0, 0, 0], 0); // a transparent corner on the edge
  const edge = plan(e.px, 20, 20, box(0, 0, 20, 20));
  return { ok: a.gaps.count === 0 && big.gaps.count === 0 && edge.gaps.count === 0 && M.GAP_MAX_ART === 64, detail: [a.gaps, big.gaps, edge.gaps] };
});
attempt('m17: the gap limit is counted in art pixels: at 4 image pixels per art pixel a 70 px gap (about 4 art pixels) is one', () => {
  if (!has('planMagicFix')) return false;
  const b = canvas(80, 80);
  b.rect(4, 4, 75, 75, SHIRT);
  for (let y = 20; y <= 29; y++) for (let x = 20; x <= 26; x++) b.px.set([0, 0, 0, 0], (y * 80 + x) * 4);
  const p = plan(b.px, 80, 80, box(0, 0, 80, 80), { artPixel: 4 });
  return { ok: p.gaps.count === 1 && p.gaps.pixels === 70, detail: p.gaps };
});

attempt('m20: a key patch at the picture\'s edge is open, so removed, even with art all round it inside', () => {
  if (!has('planMagicFix')) return false;
  const c = canvas(20, 20);
  c.rect(0, 0, 10, 19, SKIN);
  c.rect(0, 8, 1, 9, GREEN);
  const p = plan(c.px, 20, 20, box(0, 0, 20, 20));
  return { ok: p.removed === 4 && p.filled === 0, detail: { removed: p.removed, filled: p.filled } };
});
attempt('m21: the largest piece is never a speck, however small the picture\'s art', () => {
  if (!has('planMagicFix')) return false;
  const c = canvas(20, 20);
  c.rect(8, 8, 10, 8, BROWN);
  const p = plan(c.px, 20, 20, box(0, 0, 20, 20));
  return { ok: p.removed === 0 && p.filled === 0, detail: { removed: p.removed } };
});
attempt('m22: with no key color, a gap takes its most common neighbor that is not the darkest, even beside the outline', () => {
  if (!has('planMagicFix')) return false;
  const c = canvas(20, 20);
  c.rect(2, 2, 17, 17, SKIN);
  c.rect(7, 8, 7, 9, DARK);
  for (const [x, y] of [[8, 8], [9, 8], [8, 9], [9, 9]]) c.px.set([0, 0, 0, 0], (y * 20 + x) * 4);
  const p = plan(c.px, 20, 20, box(0, 0, 20, 20), { fillGaps: true });
  M.applyMagicFix(c.px, p);
  return { ok: p.filled === 4 && at(c.px, 20, 8, 8).join() === [...SKIN, 255].join(), detail: at(c.px, 20, 8, 8) };
});
attempt('m23: with a key color on the picture, a gap takes the neighbor closest to it in hue even when another is more common', () => {
  if (!has('planMagicFix')) return false;
  const c = canvas(20, 20);
  c.rect(2, 2, 17, 17, [230, 200, 160]); // a pale cloth, lighter than the shirt: the rule without the key would take it
  c.rect(10, 8, 10, 9, SHIRT);
  c.put(0, 0, GREEN);
  for (const [x, y] of [[8, 8], [9, 8], [8, 9], [9, 9]]) c.px.set([0, 0, 0, 0], (y * 20 + x) * 4);
  const p = plan(c.px, 20, 20, box(0, 0, 20, 20), { fillGaps: true });
  M.applyMagicFix(c.px, p);
  return { ok: at(c.px, 20, 8, 8).join() === [...SHIRT, 255].join(), detail: at(c.px, 20, 8, 8) };
});
attempt('m24: a removed pixel is cleared whole, its color too (0, 0, 0, 0), as Clean does', () => {
  if (!has('planMagicFix')) return false;
  const c = body();
  const p = plan(c.px, 40, 40, box(0, 0, 20, 40));
  M.applyMagicFix(c.px, p);
  return [8, 14, 20].every((y) => at(c.px, 40, 9, y).join() === '0,0,0,0');
});

attempt('m25: a speck is never over 16 art pixels, however large the largest piece (HQ 2026-12-02-070): a 20 px piece is kept beside a 22,500 px one at 1 image pixel per art pixel, taken at 2', () => {
  if (!has('planMagicFix')) return false;
  const make = () => {
    const c = canvas(200, 200);
    c.rect(40, 40, 189, 189, SKIN); // 22,500 px: 0.1% is 22
    c.rect(4, 4, 7, 8, BROWN); // 20 px
    c.rect(4, 20, 7, 23, BROWN); // 16 px
    return c;
  };
  const loop = box(0, 0, 30, 30);
  const one = plan(make().px, 200, 200, loop, { artPixel: 1 });
  const two = plan(make().px, 200, 200, loop, { artPixel: 2 });
  return { ok: M.SPECK_MAX_ART === 16 && one.removed === 16 && one.kinds[4 * 200 + 4] === 0 && one.kinds[20 * 200 + 4] === M.MAGIC_REMOVE && two.removed === 36, detail: { one: one.removed, two: two.removed } };
});

attempt('m26: a loop drawn along inside a band of key color removes its part, never fills it with the art\'s color: open or closed is judged on the whole band (AUDIT magic-fix r1 M1)', () => {
  if (!has('planMagicFix')) return false;
  const c = canvas(40, 40);
  c.rect(10, 5, 32, 34, DARK);
  c.rect(11, 6, 31, 33, SKIN);
  c.rect(33, 12, 34, 30, GREEN); // a 2 px green fringe on the right outline
  // The loop holds rows 16 to 24 of the fringe's inner column only.
  const p = plan(c.px, 40, 40, [{ x: 30, y: 16 }, { x: 33.9, y: 16 }, { x: 33.9, y: 25 }, { x: 30, y: 25 }]);
  const inner = [];
  for (let y = 16; y <= 24; y++) inner.push(y * 40 + 33);
  const outerKept = [];
  for (let y = 12; y <= 30; y++) outerKept.push(p.kinds[y * 40 + 34] === 0);
  const before = new Uint8ClampedArray(c.px);
  M.applyMagicFix(c.px, p);
  const removed = inner.every((q) => p.kinds[q] === M.MAGIC_REMOVE && c.px[q * 4 + 3] === 0);
  // A band the art closes in all round is still filled (the tunic dot\'s rule), even when the loop holds part of it.
  const d = canvas(40, 40);
  d.rect(4, 4, 35, 35, SKIN);
  d.rect(10, 20, 29, 21, GREEN);
  const q = plan(d.px, 40, 40, box(8, 18, 20, 24));
  let fillsIn = 0, outside = 0;
  for (let i = 0; i < 1600; i++) { if (q.kinds[i] === M.MAGIC_FILL) fillsIn++; if (q.kinds[i] && !M.loopMask(box(8, 18, 20, 24), 40, 40).mask[i]) outside++; }
  return { ok: removed && p.removed === 9 && p.filled === 0 && outerKept.every(Boolean) && outsideSame(before, c.px, M.loopMask([{ x: 30, y: 16 }, { x: 33.9, y: 16 }, { x: 33.9, y: 25 }, { x: 30, y: 25 }], 40, 40).mask)
    && q.removed === 0 && fillsIn === 20 && outside === 0, detail: { removed: p.removed, filled: p.filled, q: [q.removed, q.filled, fillsIn, outside] } };
});

attempt('m27: a closed-in patch of a color the frames call art (2x2 cyan eyes) is left and offered, filled only when asked; one touching transparency is still removed; magenta is filled as before (DESIGN -075, AUDIT magic-fix r1 L2)', () => {
  if (!has('planMagicFix')) return false;
  const face = () => {
    const c = canvas(40, 40);
    c.rect(8, 8, 31, 31, SKIN);
    c.rect(13, 14, 14, 15, CYAN); // the eyes
    c.rect(24, 14, 25, 15, CYAN);
    c.rect(18, 24, 18, 24, MAGENTA); // a magenta dot closed in
    c.put(7, 20, CYAN); // a cyan speck on the edge, by transparency
    return c;
  };
  const art = new Set([3]);
  const left = plan(face().px, 40, 40, box(0, 0, 40, 40), { artKeys: art });
  const asked = plan(face().px, 40, 40, box(0, 0, 40, 40), { artKeys: art, fixArt: true });
  const none = plan(face().px, 40, 40, box(0, 0, 40, 40));
  const eyes = [[13, 14], [14, 14], [13, 15], [14, 15], [24, 14], [25, 14], [24, 15], [25, 15]].map(([x, y]) => y * 40 + x);
  const magentaOnly = plan(face().px, 40, 40, box(0, 0, 40, 40), { artKeys: new Set([0]) });
  return { ok: left.art.count === 2 && left.art.pixels === 8 && eyes.every((q) => left.kinds[q] === 0) && left.removed === 1 && left.filled === 1
    && asked.art.count === 2 && eyes.every((q) => asked.kinds[q] === M.MAGIC_FILL) && asked.filled === 9
    && none.art.count === 0 && none.filled === 9 && magentaOnly.art.count === 0 && magentaOnly.filled === 9,
    detail: { left: [left.art, left.removed, left.filled], asked: [asked.art, asked.filled], none: [none.art, none.filled], m: magentaOnly.art } };
});
attempt('m28: the art tick\'s words (DESIGN -075): "Also fix 2 spots that look like art", alone "Fix 1 spot that looks like art"; said "No specks here." with what can be fixed', () => {
  if (!has('artTickLine') || !has('noSpecksAnnouncement')) return false;
  return M.artTickLine(2) === 'Also fix 2 spots that look like art' && M.artTickLine(1) === 'Also fix 1 spot that looks like art'
    && M.artTickLine(1, false) === 'Fix 1 spot that looks like art' && M.artTickLine(3, false) === 'Fix 3 spots that look like art'
    && M.noSpecksAnnouncement(1, 0) === 'No specks here. 1 hole can be filled.' && M.noSpecksAnnouncement(0, 2) === 'No specks here. 2 spots that look like art can be fixed.'
    && M.noSpecksAnnouncement(2, 1) === 'No specks here. 2 holes can be filled. 1 spot that looks like art can be fixed.' && M.holesAnnouncement(1) === M.noSpecksAnnouncement(1, 0);
});

attempt('m29: the speck floor is 4 art pixels, so the same art behaves the same at any scale: beside an 18 x 40 art pixel sprite, a one-art-pixel speck and a 2 x 2 one go at 1, 2, 3 and 4 image pixels per art pixel (HQ 2026-12-02-076, AUDIT magic-fix r1 L1)', () => {
  if (!has('planMagicFix')) return false;
  const got = [1, 2, 3, 4].map((sz) => {
    const W = 30 * sz, H = 44 * sz;
    const c = canvas(W, H);
    const art = (ax, ay, aw, ah, col) => c.rect(ax * sz, ay * sz, (ax + aw) * sz - 1, (ay + ah) * sz - 1, col);
    art(10, 2, 18, 40, SKIN);
    art(2, 5, 1, 1, DARK); // one art pixel
    art(2, 20, 2, 2, DARK); // 2 x 2 art pixels
    const p = plan(c.px, W, H, box(0, 0, 6 * sz, H), { artPixel: sz });
    return p.removed === 5 * sz * sz;
  });
  return { ok: got.every(Boolean), detail: got };
});

// ---- The marks ----
attempt('m18: the preview marks exactly what a fix changes: cyan where removed, red on a removed cyan key (DESIGN -057), yellow where filled, nothing outside the loop', () => {
  if (!has('magicOverlay')) return false;
  const c = body();
  c.rect(15, 15, 16, 16, CYAN); // a cyan pocket in the skin: filled
  c.put(9, 26, CYAN); // a cyan speck on the edge: removed, marked red
  const before = new Uint8ClampedArray(c.px);
  const { mask } = M.loopMask(box(0, 0, 40, 40), 40, 40);
  const p = M.planMagicFix(c.px, 40, 40, mask);
  const ov = M.magicOverlay(p);
  M.applyMagicFix(c.px, p);
  let ok = true;
  for (let q = 0; q < 1600; q++) {
    const i = q * 4;
    const changed = [0, 1, 2, 3].some((k) => before[i + k] !== c.px[i + k]);
    const wasCyan = before[i] === 0 && before[i + 1] === 255 && before[i + 2] === 255;
    const want = !changed ? null : c.px[i + 3] !== 0 ? R.OVERLAY_DESPILL : wasCyan ? [232, 52, 28] : R.OVERLAY_CLEAR;
    const got = ov[i + 3] === 255 ? [ov[i], ov[i + 1], ov[i + 2]] : null;
    if (String(want) !== String(got)) ok = false;
  }
  return { ok: ok && p.removed === 7 && p.filled === 4, detail: { removed: p.removed, filled: p.filled } };
});

// ---- The store ----
const st = () => S.useEditorStore.getState();
const hasStore = () => S.useEditorStore && typeof st().magicPlan === 'function' && typeof st().magicFix === 'function';
function openOne(px, W, H) {
  st().reset();
  return st().loadFrames([{ id: 'one', pixels: px, durationMs: 100 }], W, H, {});
}
attempt('b1: magicPlan reads only: what a fix in the loop would do, and no step', () => {
  if (!hasStore()) return false;
  openOne(body().px, 40, 40);
  const h0 = st().historyIndex;
  const before = new Uint8ClampedArray(st().pixels);
  const p = st().magicPlan(M.loopMask(box(0, 0, 20, 40), 40, 40).mask);
  const same = before.every((v, i) => v === st().pixels[i]) && st().historyIndex === h0;
  return { ok: !!p && p.removed === 3 && p.filled === 0 && same, detail: { removed: p && p.removed, same } };
});
attempt('b2: magicFix is one undo step; nothing outside the loop changes; Undo puts every pixel back', () => {
  if (!hasStore()) return false;
  openOne(body().px, 40, 40);
  const h0 = st().historyIndex;
  const before = new Uint8ClampedArray(st().pixels);
  const { mask } = M.loopMask(box(0, 0, 20, 40), 40, 40);
  const r = st().magicFix(mask);
  const step = st().historyIndex === h0 + 1;
  const outside = outsideSame(before, st().pixels, mask);
  st().undo();
  const back = before.every((v, i) => v === st().pixels[i]);
  return { ok: r.removed === 3 && r.filled === 0 && step && outside && back, detail: { r, step, outside, back } };
});
attempt('b3: nothing to fix: no step, zeros', () => {
  if (!hasStore()) return false;
  openOne(body().px, 40, 40);
  const h0 = st().historyIndex;
  const r = st().magicFix(M.loopMask(box(12, 8, 26, 30), 40, 40).mask);
  return { ok: r.removed === 0 && r.filled === 0 && st().historyIndex === h0, detail: r };
});
attempt('b4: a gap is filled only when asked, as one step with the rest', () => {
  if (!hasStore()) return false;
  openOne(shoulder().px, 40, 40);
  const { mask } = M.loopMask(box(0, 0, 40, 40), 40, 40);
  const off = st().magicPlan(mask);
  const on = st().magicPlan(mask, { fillGaps: true });
  const h0 = st().historyIndex;
  const r = st().magicFix(mask, { fillGaps: true });
  return { ok: off.gaps.count === 1 && off.filled === 0 && on.filled === 4 && r.filled === 4 && st().historyIndex === h0 + 1, detail: { off: off.gaps, on: on.filled, r } };
});

attempt('b5: the store counts the gap limit in the frames\' art pixels: at 4 image pixels per art pixel a gap of 5 art pixels (80 image pixels) is one', () => {
  if (!hasStore()) return false;
  const c = canvas(80, 80);
  for (let ay = 1; ay < 19; ay++) for (let ax = 1; ax < 19; ax++) c.rect(ax * 4, ay * 4, ax * 4 + 3, ay * 4 + 3, (ax + ay) % 2 ? SKIN : SHIRT);
  for (let y = 32; y <= 51; y++) for (let x = 32; x <= 35; x++) c.px.set([0, 0, 0, 0], (y * 80 + x) * 4);
  openOne(c.px, 80, 80);
  const p = st().magicPlan(M.loopMask(box(0, 0, 80, 80), 80, 80).mask);
  return { ok: !!p && p.gaps.count === 1 && p.gaps.pixels === 80, detail: p && p.gaps };
});

attempt('b6: the gap limit is the frames\' art pixel, not the frame showing\'s own read: two frames at 4 outvote one that reads 1', () => {
  if (!hasStore()) return false;
  const frame = (noise) => {
    const c = canvas(80, 80);
    for (let ay = 1; ay < 19; ay++) for (let ax = 1; ax < 19; ax++) c.rect(ax * 4, ay * 4, ax * 4 + 3, ay * 4 + 3, (ax + ay) % 2 ? SKIN : SHIRT);
    if (noise) for (let y = 5; y < 75; y += 3) for (let x = 5; x < 75; x += 5) c.put(x, y, DARK); // 1 px dots: this frame alone reads 1
    for (let y = 32; y <= 51; y++) for (let x = 32; x <= 35; x++) c.px.set([0, 0, 0, 0], (y * 80 + x) * 4);
    return c.px;
  };
  st().reset();
  st().loadFrames([{ id: 'a', pixels: frame(true), durationMs: 100 }, { id: 'b', pixels: frame(false), durationMs: 100 }, { id: 'c', pixels: frame(false), durationMs: 100 }], 80, 80, {});
  if (st().activeFrame !== 0) st().setActiveFrame(0);
  const own = K.artPixelRead(st().pixels, 80, 80);
  const p = st().magicPlan(M.loopMask(box(0, 0, 80, 80), 80, 80).mask);
  return { ok: own === 1 && !!p && p.gaps.count === 1 && p.gaps.pixels === 80, detail: { own, gaps: p && p.gaps } };
});

attempt('b7: the store offers what Clean would leave as art in this frame: the cyan eyes are left and counted, the green dot the tunic closes in is filled (green is leftover on the edge); asked, the eyes are filled too', () => {
  if (!hasStore()) return false;
  const c = body();
  c.rect(15, 12, 16, 13, CYAN);
  c.rect(22, 12, 23, 13, CYAN);
  c.put(19, 25, GREEN);
  openOne(c.px, 40, 40);
  const { mask } = M.loopMask(box(0, 0, 40, 40), 40, 40);
  const p = st().magicPlan(mask);
  const q = st().magicPlan(mask, { fixArt: true });
  const h0 = st().historyIndex;
  const r = st().magicFix(mask, { fixArt: true });
  const eyesGone = [[15, 12], [16, 13], [22, 12], [23, 13]].every(([x, y]) => at(st().pixels, 40, x, y).join() === [...SKIN, 255].join());
  return { ok: !!p && p.art.count === 2 && p.art.pixels === 8 && p.kinds[25 * 40 + 19] === M.MAGIC_FILL && p.kinds[12 * 40 + 15] === 0
    && q.filled === p.filled + 8 && r.filled === q.filled && st().historyIndex === h0 + 1 && eyesGone, detail: { p: p && [p.art, p.removed, p.filled], q: q && q.filled, r } };
});

// ---- The editor, pinned in the source ----
const src = (rel) => {
  try {
    return fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
  } catch {
    return '';
  }
};
const bodySrc = src('src/components/sprites/PixelEditorBody.tsx');
attempt('c1: Magic fix is the last tool, after Erase area, key W, in More tools on phones; the keys list names it (DESIGN -066)', () => {
  if (!TB.TOOL_DEFS) return false;
  const last = TB.TOOL_DEFS[TB.TOOL_DEFS.length - 1];
  const before = TB.TOOL_DEFS[TB.TOOL_DEFS.length - 2];
  const keys = TB.keyGroups(false).find((g) => g.title === 'Tools').rows;
  return { ok: last.id === 'magicfix' && last.label === 'Magic fix' && last.key === 'W' && last.phone === 'more' && before.id === 'erasearea'
    && keys.some((r) => r.name === 'Magic fix' && r.keys === 'W') && TB.toolTitle('Magic fix', 'W', M.MAGIC_FIX_HINT) === M.MAGIC_FIX_TITLE && TB.toolTitle('Fill', 'G') === 'Fill (G)', detail: last };
});
attempt('c2: its icon is lucide Lasso, used nowhere else in the editor (DESIGN -066: Select\'s free shape keeps its own)', () => {
  const uses = (bodySrc.match(/\bLasso\b/g) || []).length;
  return { ok: /magicfix: Lasso,/.test(bodySrc) && uses === 2, detail: uses };
});
attempt('c3: the rail\'s tool buttons take the tooltip with its hint; the cursor is a crosshair; the brush footprint stays hidden', () => {
  // Since the tool cards (DESIGN editor-tool-cards.md, section 2), the rail's
  // name tip carries what its title did: toolTitle's text, with the hint.
  return (/title=\{toolTitle\(label, key, hint\)\}/.test(bodySrc) || /toolTitle\(def\.label, def\.key, def\.hint\)/.test(bodySrc))
    && /tool === 'magicfix' \|\| tool === 'erasearea' \|\| tool === 'fill' \? 'crosshair'/.test(bodySrc)
    && /tool !== 'magicfix' && tool !== 'eyedropper' && tool !== 'erasearea' && tool !== 'select' && tool !== 'fill' \? 'block' : 'none'/.test(bodySrc);
});
attempt('c4: the bar holds DESIGN\'s line, Fix and Cancel, and says the count politely; Fix and the empty loop use the words', () => {
  return /fixBarLine\(magicPreview\.removed, magicPreview\.filled\)/.test(bodySrc) && /\{FIX_LABEL\}/.test(bodySrc) && /\{CANCEL_LABEL\}/.test(bodySrc)
    && /fixAnnouncement\(/.test(bodySrc) && /fixedLine\(/.test(bodySrc) && /NOTHING_TO_FIX/.test(bodySrc) && /data-magic-bar=""/.test(bodySrc);
});

attempt('c5: on a phone the first choice of Magic fix shows DESIGN\'s hint once per browser, in the tools\' hint line (-069)', () => {
  return /if \(phone && id === 'magicfix'\) \{[\s\S]{0,300}?OPTIONS_HINT_KEY \+ id[\s\S]{0,200}?\n\s*if \(!seen\) say\(MAGIC_FIX_PHONE_HINT, 3000\);/.test(bodySrc);
});
attempt('c6: while the bar shows it floats over the bottom of the canvas area and the canvas view keeps its size, so the picture never moves under it (DESIGN 2026-12-16-046, in place of -069\'s room above the bar)', () => {
  const view = bodySrc.match(/ref=\{containerRef\}[\s\S]*?touchAction: 'none'/);
  return /const magicRoom = magicPreview !== null;/.test(bodySrc) && !!view && !/magic/i.test(view[0])
    && !/if \(top > was\) keepWholeRef\.current = true;/.test(bodySrc) && !/magicShown && magicBarAt\.top > 0/.test(bodySrc);
});
attempt('c7: a loop holding only holes says "No specks here." with the tick unworded "Also", and says so politely', () => {
  return /: NO_SPECKS\}/.test(bodySrc) && /holeTickLine\(magicPreview\.gaps\.count, magicPreview\.gaps\.pixels, magicBase\(magicPreview\) > 0\)/.test(bodySrc)
    && /noSpecksAnnouncement\(/.test(bodySrc);
});

// AUDIT magic-fix r1 L4: the parts the brief asked to rule out, pinned, so
// a later change cannot undo them with the scripts still green.
attempt('c8: an edit, Undo or another frame drops the preview (a stale one is never fixed): any change of revision or pixels', () =>
  /useEditorStore\.subscribe\(\(now, was\) => \{\s*if \(now\.revision !== was\.revision \|\| now\.pixels !== was\.pixels\) setMagic\(null\);/.test(bodySrc));
attempt('c9: Enter and Escape stay with Replace color, a sheet, the leave question, the zoom menu, a loop being drawn and Select\'s selection', () =>
  /if \(replaceOpenRef\.current \|\| sheetOpenRef\.current \|\| leaveAskOpenRef\.current \|\| zoomMenuOpenRef\.current\) return;\s*if \(magicPressRef\.current\) return;\s*const st = useEditorStore\.getState\(\);\s*if \(st\.activeTool === 'select' && \(st\.selection \|\| st\.floating\)\) return;/.test(bodySrc));
attempt('c10: Enter on a focused button presses that button, and keys aimed outside the editor are left alone', () =>
  /if \(t && t !== document\.body && !\(host && host\.contains\(t\)\)\) return;/.test(bodySrc.slice(bodySrc.indexOf('const magicShown')))
  && /if \(e\.key === 'Enter' && t\?\.closest\('button, a, \[role="button"\], \[role\^="menuitem"\]'\)\) return;\s*e\.preventDefault\(\);\s*e\.stopPropagation\(\);\s*if \(e\.key === 'Enter'\) fixMagic\(\);\s*else endMagic\(\);/.test(bodySrc));
attempt('c11: Replace color opening drops the preview', () =>
  /useEffect\(\(\) => \{\s*if \(replaceUi\) setMagic\(null\);\s*\}, \[replaceUi, setMagic\]\);/.test(bodySrc));
attempt('c12: a second finger drops a loop being drawn, as it drops a Select press', () =>
  /if \(selPressRef\.current\) abortSelPress\(\);\s*if \(magicPressRef\.current\) \{\s*magicPressRef\.current = null;\s*setMagicDraft\(null\);\s*\}/.test(bodySrc));
attempt('c13: Fix fixes the preview\'s own loop, with its ticks', () =>
  /const r = useEditorStore\.getState\(\)\.magicFix\(p\.mask, \{ fillGaps: p\.fillGaps, fixArt: p\.fixArt \}\);/.test(bodySrc));
attempt('c15: the bar offers the spots that look like art, off, with "Also" only beside other changes, and says so when they are all the loop holds (DESIGN -075)', () =>
  /artTickLine\(magicPreview\.art\.count, magicBase\(magicPreview\) > 0\)/.test(bodySrc) && /holeTickLine\(magicPreview\.gaps\.count, magicPreview\.gaps\.pixels, magicBase\(magicPreview\) > 0\)/.test(bodySrc)
  && /noSpecksAnnouncement\(/.test(bodySrc) && /checked=\{magicPreview\.fixArt\}/.test(bodySrc));
attempt('c14: the bar\'s own controls are the bar: with the focus on its tick, Escape cancels and Enter fixes; a text field elsewhere keeps its keys (AUDIT magic-fix r1 L3)', () =>
  /const inBar = !!t && !!magicBarRef\.current\?\.contains\(t\);\s*if \(!inBar && t && \(t\.isContentEditable \|\| \/\^\(INPUT\|TEXTAREA\|SELECT\)\$\/\.test\(t\.tagName\)\)\) return;/.test(bodySrc));

// AUDIT magic-fix r2 L7: the bar's own rules, pinned beside c15.
attempt('c16: a loop that holds only spots that look like art shows the bar, as one with only holes does', () =>
  /if \(n === 0 && plan\.gaps\.count === 0 && plan\.art\.count === 0\) \{/.test(bodySrc));
attempt('c17: each tick keeps the other\'s state', () =>
  /const fillGaps = next\.fillGaps \?\? p\.fillGaps;\s*const fixArt = next\.fixArt \?\? p\.fixArt;/.test(bodySrc));
attempt('c18: "Also" counts neither tick\'s own pixels, so ticking never rewords the other tick', () =>
  /const magicBase = \(p: MagicPreview\) => p\.removed \+ p\.filled - \(p\.fillGaps \? p\.gaps\.pixels : 0\) - \(p\.fixArt \? p\.art\.pixels : 0\);/.test(bodySrc));

// ED-16 (#106, on main since Magic fix began): Remap colors shows its result
// on the picture, so Magic fix's marks would be stale under it.
attempt('c19: Remap colors opening drops the preview, as Replace color does', () =>
  /useEffect\(\(\) => \{\s*if \(remapOpen\) setMagic\(null\);\s*\}, \[remapOpen, setMagic\]\);/.test(bodySrc));
attempt('c20: Enter and Escape stay with Remap colors', () =>
  /if \(remapOpenRef\.current\) return;\s*if \(replaceOpenRef\.current \|\| sheetOpenRef\.current \|\| leaveAskOpenRef\.current \|\| zoomMenuOpenRef\.current\) return;\s*if \(magicPressRef\.current\) return;/.test(bodySrc));

attempt('b8 (Layers L2): Magic fix works on the layer drawn on: a blank layer above has nothing to fix; on the art layer it fixes the specks, as one step, and leaves the other layer as it was', () => {
  if (!hasStore() || typeof st().addLayer !== 'function') return false;
  openOne(body().px, 40, 40);
  st().addLayer();
  const { mask } = M.loopMask(box(0, 0, 20, 40), 40, 40);
  const top = st().magicPlan(mask);
  const onTop = !top || top.removed + top.filled === 0;
  st().setActiveLayer(0);
  const below = st().magicPlan(mask);
  const h0 = st().historyIndex;
  const aboveBefore = new Uint8ClampedArray(st().frames[0].cels[1]);
  const r = st().magicFix(mask);
  const step = st().historyIndex === h0 + 1;
  const aboveSame = aboveBefore.every((v, i) => v === st().frames[0].cels[1][i]);
  return { ok: onTop && !!below && below.removed === 3 && r.removed === 3 && step && aboveSame, detail: { onTop, below: below && below.removed, r, step, aboveSame } };
});

console.log(failed ? `${failed} FAILED` : 'all pass');
process.exit(failed ? 1 : 0);
