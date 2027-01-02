// scripts/editor-leftover-test.mjs
//
// Offline tests for the editor's Show and Clean leftover background, the
// four key colors (George, Nov 11, 2026: "What if the other tool is unable
// to do it because it's focused on Megenta?"; HQ 2026-11-11-065 and -068;
// DESIGN ticket editor-magic-fix, Part 1): src/lib/editorLeftover.ts, the
// reach option in src/lib/residueCleanup.ts, the store's scanLeftover and
// cleanResidue (src/components/sprites/editorStore.ts), and the editor's
// words and wiring, pinned in the source of PixelEditorBody.tsx.
// Run from the repo root: `node scripts/editor-leftover-test.mjs`. Bundles
// the modules with esbuild into local/.editor-leftover-test/ (gitignored);
// every image is made up here as RGBA arrays. Prints only case names and
// pass or fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.editor-leftover-test');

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
const L = await load('src/lib/editorLeftover.ts');
const R = await load('src/lib/residueCleanup.ts');
const K = await load('src/lib/keyResidue.ts');
const S = await load('src/components/sprites/editorStore.ts', { external: ['zustand', 'zustand/*'] });

let failed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  ${JSON.stringify(detail)}`}`);
  if (!ok) failed++;
}
/** Runs a case that may throw (a function missing on main): a throw fails it. */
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
const fn = (mod, name) => typeof mod[name] === 'function';
const sameBuf = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// ---- Made-up images ----
const MAGENTA = [255, 0, 255];
const GREEN = [0, 255, 0];
const BLUE = [0, 0, 255];
const CYAN = [0, 255, 255];
const GOBLIN = [176, 41, 177]; // residue as George's goblin had it (Oct 31)
const SEAM = [85, 1, 89]; // dark residue: outline blended with the fill
const SKIN = [150, 90, 50];
const SHIRT = [70, 120, 70];
const LEAF = [40, 200, 60]; // a vivid green the art uses: not a key color
const image = (W, H, at) => {
  const px = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = at(x, y);
    if (c) px.set([c[0], c[1], c[2], c[3] ?? 255], (y * W + x) * 4);
  }
  return px;
};
const count = (px, pred) => {
  let n = 0;
  for (let i = 0; i < px.length; i += 4) if (px[i + 3] !== 0 && pred(px[i], px[i + 1], px[i + 2], px[i + 3])) n++;
  return n;
};
const isRgb = (c) => (r, g, b) => r === c[0] && g === c[1] && b === c[2];

/** A body 12 x 12 art pixels with a one art pixel ring of `ring` round it,
 *  in a 20 x 20 art pixel frame, at `s` image pixels per art pixel. The
 *  body has a two-tone pattern, so the frame's art pixel can be read. */
function ringed(ring, s = 1) {
  const A = 20;
  return image(A * s, A * s, (x, y) => {
    const ax = Math.floor(x / s), ay = Math.floor(y / s);
    if (ax >= 4 && ax <= 15 && ay >= 4 && ay <= 15) return (ax + ay) % 3 === 0 ? SHIRT : SKIN;
    if (ring && ax >= 3 && ax <= 16 && ay >= 3 && ay <= 16) return ring;
    return null;
  });
}
const RING_ART = 14 * 14 - 12 * 12; // 52 art pixels in the ring

/** George's speck shapes (BUILD-2 build/magic-fix/scale4.mjs, Nov 11): a
 *  64 x 64 art pixel frame at `s` image pixels per art pixel, a body 20 x 40,
 *  key color specks 1x1, 1x2, 1x3, 1x4, 2x1, 2x3 on its right edge and 4x2
 *  on its top (26 art pixels, touching the art), and two detached by one art
 *  pixel on its left (3 art pixels, touching nothing). */
function specks(key, s) {
  const A = 64, W = A * s;
  const px = new Uint8ClampedArray(W * W * 4);
  const put = (ax, ay, w, h, c) => {
    for (let y = ay * s; y < (ay + h) * s; y++) for (let x = ax * s; x < (ax + w) * s; x++) px.set([c[0], c[1], c[2], 255], (y * W + x) * 4);
  };
  put(22, 12, 20, 40, SKIN);
  put(26, 16, 12, 10, SHIRT);
  put(42, 14, 1, 1, key); put(42, 20, 1, 2, key); put(42, 26, 1, 3, key); put(42, 32, 1, 4, key); put(42, 40, 2, 1, key); put(42, 44, 2, 3, key);
  put(20, 18, 1, 1, key); put(20, 30, 1, 2, key);
  put(30, 10, 4, 2, key);
  return { px, W };
}

/** A made-up character 48 x 48 art pixels (as AUDIT's round 1 drew one), at
 *  `s` image pixels per art pixel: a dark outline round a two-tone body (x 15
 *  to 32, y 5 to 44), so its art pixel can be read. Options: `specks`, a key
 *  color left in 12 places along the outside edge (14 art pixels), as a
 *  background a fill left behind; `more`, a second key color in 6 other
 *  places on the edge; `eyes`, two 2x2 cyan eyes; `gem`, a 3x3 blue gem;
 *  `strip`, 5 px of residue magenta on the right edge; `seam`, a dark magenta
 *  seam inside the body. */
const DARK = [30, 24, 40];
const SPECKS = [[14, 8], [14, 9], [14, 15], [14, 22], [14, 30], [33, 9], [33, 10], [33, 17], [33, 26], [33, 38], [20, 4], [27, 4], [18, 45], [29, 45]];
const MORE = [[14, 12], [14, 26], [14, 36], [33, 13], [33, 22], [33, 42]];
const SPECK_ART = SPECKS.length;
function figure(o = {}, s = 1) {
  const A = 48;
  const cells = new Map();
  const put = (x, y, c) => cells.set(y * A + x, c);
  for (let y = 5; y <= 44; y++) for (let x = 15; x <= 32; x++) put(x, y, x === 15 || x === 32 || y === 5 || y === 44 ? DARK : (x + y) % 3 === 0 ? SHIRT : SKIN);
  if (o.specks) for (const [x, y] of SPECKS) put(x, y, o.specks);
  if (o.few) for (const [x, y] of [[14, 15], [33, 26], [27, 4]].slice(0, o.few)) put(x, y, GREEN);
  if (o.more) for (const [x, y] of MORE) put(x, y, o.more);
  if (o.eyes) for (const [x, y] of [[19, 12], [20, 12], [19, 13], [20, 13], [27, 12], [28, 12], [27, 13], [28, 13]]) put(x, y, CYAN);
  if (o.gem) for (let y = 27; y <= 29; y++) for (let x = 22; x <= 24; x++) put(x, y, BLUE);
  if (o.strip) for (let y = 30; y <= 34; y++) put(33, y, GOBLIN);
  if (o.seam) for (let y = 30; y <= 33; y++) put(24, y, SEAM);
  if (o.run) for (let y = 20; y <= 22; y++) put(14, y, o.run);
  return image(A * s, A * s, (x, y) => cells.get(Math.floor(y / s) * A + Math.floor(x / s)) ?? null);
}

/** Art that uses a near-pure key color (AUDIT four-hue clean r1, M1, its
 *  art.mjs), 48 x 48 art pixels: cyan eyes, a blue gem, a slime's lime
 *  highlights, a lightning bolt's 1 px cyan glow, blue ripple lines on pale
 *  water, a 1 px green outline. /upload calls each of them art. */
const PALE = [200, 240, 255];
const WHITE = [250, 250, 250];
function artPicture(name, s = 1) {
  const A = 48;
  const cells = new Map();
  const put = (x, y, c) => cells.set(y * A + x, c);
  const rect = (x0, y0, x1, y1, c) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) put(x, y, c); };
  if (name === 'slime') {
    rect(10, 20, 38, 40, DARK); rect(11, 21, 37, 39, [70, 190, 70]);
    rect(15, 24, 16, 25, [40, 255, 40]); rect(30, 26, 30, 27, [40, 255, 40]); rect(20, 33, 21, 33, [40, 255, 40]);
  } else if (name === 'glow') {
    for (let y = 4; y < 44; y++) { const x = 24 + Math.round(4 * Math.sin(y / 4)); put(x, y, WHITE); put(x - 1, y, [0, 240, 255]); put(x + 1, y, [0, 240, 255]); }
  } else if (name === 'ripples') {
    rect(6, 20, 41, 30, PALE); for (const y of [22, 25, 28]) rect(8, y, 38, y, [20, 40, 250]);
  } else if (name === 'outline') {
    rect(14, 4, 33, 45, GREEN); rect(15, 5, 32, 44, SHIRT); rect(17, 6, 30, 20, SKIN);
  } else {
    return figure({ eyes: name === 'eyes', gem: name === 'gem' }, s);
  }
  return image(A * s, A * s, (x, y) => cells.get(Math.floor(y / s) * A + Math.floor(x / s)) ?? null);
}

// ---- a. The library ----
attempt('a1: the words, as DESIGN wrote them (ticket editor-magic-fix, Part 1)', () => {
  if (!fn(L, 'cleanedLeftoverLine')) return false;
  return L.SHOW_LEFTOVER_LABEL === 'Show leftover background' && L.CLEAN_LEFTOVER_LABEL === 'Clean leftover background'
    && L.NO_LEFTOVER_LINE === 'No leftover background found.'
    && L.cleanedLeftoverLine(1, 1) === 'Cleaned 1 pixel' && L.cleanedLeftoverLine(23, 1) === 'Cleaned 23 pixels'
    && L.cleanedLeftoverLine(23, 2) === 'Cleaned 23 pixels (2 colors)' && L.cleanedLeftoverLine(1204, 3) === 'Cleaned 1,204 pixels (3 colors)';
});
attempt('a2: green, blue and cyan left in 12 places along the outside edge are found and cleaned; the character is left as it was', () => {
  if (!fn(L, 'cleanLeftover')) return false;
  const out = [];
  for (const key of [GREEN, BLUE, CYAN]) {
    const px = figure({ specks: key });
    const scan = L.scanLeftover(px, 48, 48, 1);
    const r = L.cleanLeftover(px, 48, 48, 1);
    out.push({ clear: scan.clear, colors: scan.colors, r, left: count(px, isRgb(key)), same: sameBuf(px, figure()) });
  }
  const names = ['green', 'blue', 'cyan'];
  return { ok: out.every((o, i) => o.clear === SPECK_ART && o.colors.join() === names[i] && o.r.cleared === SPECK_ART && o.r.despilled === 0 && o.r.colors === 1 && o.left === 0 && o.same), detail: out };
});
attempt('a3: magenta: residueCleanup finds the runs (thick runs kept), and leftoverSettle says what each becomes (HQ 2026-12-30-046): the ring at the outside cleared, the one-pixel pocket inside the skin given the skin\'s color, the dark seam inside the light skin marked as unsure, the thick patch left', () => {
  if (!fn(L, 'scanLeftover')) return false;
  // An outside ring, an enclosed bright pocket, an enclosed dark seam, and a
  // thick violet patch (5 px across: art).
  const px = image(24, 24, (x, y) => {
    if (x >= 16 && x <= 20 && y >= 2 && y <= 6) return GOBLIN;
    if (x >= 4 && x <= 13 && y >= 4 && y <= 13) {
      if (x === 7 && y === 7) return GOBLIN;
      if (x === 10 && y >= 6 && y <= 11) return SEAM;
      return SKIN;
    }
    if (x >= 3 && x <= 14 && y >= 3 && y <= 14) return GOBLIN;
    return null;
  });
  const want = R.scanResidue(px, 24, 24);
  const got = L.scanLeftover(px, 24, 24, 1);
  // The ring and the pocket were cleared, the seam despilled, before.
  const at = (x, y) => got.kinds[y * 24 + x];
  const ring = [[3, 3], [14, 3], [3, 14], [14, 14], [8, 3], [3, 9]].every(([x, y]) => at(x, y) === R.RESIDUE_CLEAR);
  const seam = [6, 7, 8, 9, 10, 11].every((y) => at(10, y) === 5);
  const thick = [[16, 2], [18, 4], [20, 6]].every(([x, y]) => at(x, y) === 0);
  return { ok: ring && at(7, 7) === 4 && seam && thick && got.clear === want.clear - 1 && got.fill === 1 && got.ask === 6 && got.despill === 0 && want.keep === 25 && want.despill === 6 && got.colors.join() === 'magenta', detail: { got: [got.clear, got.despill, got.fill, got.ask], want: [want.clear, want.despill, want.keep], ring, seam, thick, pocket: at(7, 7) } };
});
attempt('a4: the reach is counted in art pixels: George\'s speck shapes at 1, 2 and 4 image pixels per art pixel, every speck touching the art is cleaned and the two detached are left', () => {
  if (!fn(L, 'scanLeftover')) return false;
  const rows = [];
  for (const s of [1, 2, 4]) {
    const { px, W } = specks(GREEN, s);
    const r = L.cleanLeftover(px, W, W, s);
    rows.push({ s, cleared: r.cleared, left: count(px, isRgb(GREEN)) });
  }
  return { ok: rows.every(({ s, cleared, left }) => cleared === 26 * s * s && left === 3 * s * s), detail: rows };
});
attempt('a5: magenta at 4 image pixels per art pixel: a one art pixel ring (4 px thick) is cleaned; residueCleanup\'s own 3 px reach alone keeps it whole', () => {
  if (!fn(L, 'cleanLeftover')) return false;
  const px = ringed(GOBLIN, 4);
  const today = R.scanResidue(px, 80, 80);
  const r = L.cleanLeftover(px, 80, 80, 4);
  return { ok: today.clear === 0 && today.keep === RING_ART * 16 && r.cleared === RING_ART * 16 && r.colors === 1 && sameBuf(px, ringed(null, 4)), detail: { today: [today.clear, today.keep], r } };
});
attempt('a6: what the art uses is left: a vivid green that is not a key color, and a near-pure green patch thicker than the reach (a slime)', () => {
  if (!fn(L, 'scanLeftover')) return false;
  const leaf = ringed(LEAF);
  const slime = image(24, 24, (x, y) => (x >= 2 && x <= 9 && y >= 2 && y <= 21 ? SKIN : x >= 10 && x <= 18 && y >= 2 && y <= 21 ? GREEN : null));
  const a = L.scanLeftover(leaf, 20, 20, 1);
  const b = L.scanLeftover(slime, 24, 24, 1);
  return { ok: a.clear + a.despill === 0 && b.clear + b.despill === 0 && a.colors.length === 0 && b.colors.length === 0, detail: { a: [a.clear, a.despill], b: [b.clear, b.despill] } };
});
attempt('a7: magenta and green on one image: both cleaned in one pass, two colors', () => {
  if (!fn(L, 'cleanLeftover')) return false;
  const px = figure({ specks: GREEN, strip: true });
  const r = L.cleanLeftover(px, 48, 48, 1);
  return { ok: r.cleared === SPECK_ART + 5 && r.colors === 2 && sameBuf(px, figure()), detail: r };
});
attempt('a8: a second scan of a cleaned image finds nothing, at 1 and at 4 image pixels per art pixel, every key color', () => {
  if (!fn(L, 'cleanLeftover')) return false;
  const res = [];
  for (const key of [MAGENTA, GOBLIN, GREEN, BLUE, CYAN]) for (const s of [1, 4]) {
    const magenta = key === MAGENTA || key === GOBLIN;
    const px = magenta ? ringed(key, s) : figure({ specks: key }, s);
    const W = (magenta ? 20 : 48) * s;
    const first = L.cleanLeftover(px, W, W, s);
    const again = L.scanLeftover(px, W, W, s);
    res.push([first.cleared, again.clear + again.despill]);
  }
  return { ok: res.every(([a, b]) => a > 0 && b === 0), detail: res };
});
attempt('a9: a faint key pixel counts only when it joins a sure one, as on /upload', () => {
  if (!fn(L, 'scanLeftover')) return false;
  const px = figure({ specks: GREEN });
  // (14,9) is a speck's second pixel: faint but joined. (0,0) faint and alone.
  px.set([0, 255, 0, 8], (9 * 48 + 14) * 4);
  px.set([0, 255, 0, 8], 0);
  const scan = L.scanLeftover(px, 48, 48, 1);
  return { ok: scan.kinds[9 * 48 + 14] === R.RESIDUE_CLEAR && scan.kinds[0] === 0 && scan.clear === SPECK_ART, detail: { joined: scan.kinds[9 * 48 + 14], alone: scan.kinds[0], clear: scan.clear } };
});
attempt('a10: a fully opaque image (its background never removed) has no green, blue or cyan leftover, as on /upload', () => {
  if (!fn(L, 'scanLeftover')) return false;
  const px = image(20, 20, (x, y) => (x >= 4 && x <= 15 && y >= 4 && y <= 15 ? SKIN : x >= 3 && x <= 16 && y >= 3 && y <= 16 ? GREEN : [30, 30, 30]));
  const scan = L.scanLeftover(px, 20, 20, 1);
  return { ok: scan.clear + scan.despill === 0, detail: [scan.clear, scan.despill] };
});
attempt('a11: Show\'s marks are exactly what Clean changes: cyan where a pixel is cleared, yellow where it is despilled, and red #E8341C on a cyan key color, where cyan would not show and yellow means filled (AUDIT r1 L1, DESIGN -057); and a dotted outline, white and black in turn, on what it leaves as unsure, which Clean does not change (HQ 2026-12-30-046)', () => {
  if (!fn(L, 'leftoverOverlay')) return false;
  const px = figure({ specks: GREEN, more: CYAN, strip: true, seam: true });
  const before = new Uint8ClampedArray(px);
  const scan = L.scanLeftover(px, 48, 48, 1);
  const ov = L.leftoverOverlay(scan);
  L.cleanLeftover(px, 48, 48, 1);
  // The dark seam inside the light body (x 24, y 30 to 33) is now marked as
  // unsure (a 1 px line, like a drawn trim), 4 pixels, all on its edge.
  let ok = ov.length === 48 * 48 * 4 && scan.despill === 0 && scan.ask === 4 && scan.clear === SPECK_ART + MORE.length + 5;
  const bad = [];
  for (let p = 0; p < 48 * 48; p++) {
    const i = p * 4;
    const changed = before[i] !== px[i] || before[i + 1] !== px[i + 1] || before[i + 2] !== px[i + 2] || before[i + 3] !== px[i + 3];
    const marked = ov[i + 3] === 255;
    const cyanKey = before[i] === 0 && before[i + 1] === 255 && before[i + 2] === 255;
    const x = p % 48, y = Math.floor(p / 48);
    const asked = scan.kinds[p] === 5;
    const want = asked ? (changed ? 'changed' : (x + y) % 2 === 0 ? L.OVERLAY_ASK_LIGHT : L.OVERLAY_ASK_DARK) : !changed ? null : cyanKey ? [232, 52, 28] : px[i + 3] === 0 ? R.OVERLAY_CLEAR : R.OVERLAY_DESPILL;
    const got = marked ? [ov[i], ov[i + 1], ov[i + 2]] : null;
    if (String(want) !== String(got)) { ok = false; if (bad.length < 4) bad.push({ p, want, got }); }
  }
  const red = L.OVERLAY_CYAN_KEY;
  return { ok: ok && scan.colors.join() === 'magenta,green,cyan' && !!red && red.join() === '232,52,28', detail: { bad, colors: scan.colors, red } };
});
attempt('a12: an image with no key color at all: an empty scan, nothing changed', () => {
  if (!fn(L, 'cleanLeftover')) return false;
  const px = ringed(LEAF);
  const before = new Uint8ClampedArray(px);
  const r = L.cleanLeftover(px, 20, 20);
  return { ok: r.cleared + r.despilled === 0 && r.colors === 0 && sameBuf(px, before), detail: r };
});
attempt('a13: without an art pixel given, the image\'s own read is used (a 4x image cleans its 4 px specks)', () => {
  if (!fn(L, 'cleanLeftover')) return false;
  const px = figure({ specks: GREEN }, 4);
  const r = L.cleanLeftover(px, 192, 192);
  return { ok: r.cleared === SPECK_ART * 16, detail: r };
});
attempt('a14: residueCleanup takes a reach; without one it is 3 px, as the Animate cleanup uses it', () => {
  if (!fn(R, 'scanResidue')) return false;
  const px = ringed(GOBLIN, 4);
  const a = R.scanResidue(px, 80, 80);
  const b = R.scanResidue(px, 80, 80, [], { reach: 12 });
  const c = R.scanResidue(px, 80, 80, [], { reach: 3 });
  return { ok: a.clear === 0 && b.clear === RING_ART * 16 && c.clear === a.clear && c.keep === a.keep, detail: [a.clear, b.clear, c.clear] };
});
attempt('a15: the cached art pixel read gives the frame\'s own read, the same on a second call', () => {
  if (!fn(L, 'cachedArtPixelRead')) return false;
  const px = ringed(GREEN, 4);
  const a = L.cachedArtPixelRead(px, 80, 80);
  const b = L.cachedArtPixelRead(px, 80, 80);
  return { ok: a === 4 && b === 4 && a === K.artPixelRead(px, 80, 80), detail: [a, b] };
});

attempt('a16: an art pixel past 8 is taken as 8, the largest keyResidue reads: a green slab 30 px thick beside the art stays art', () => {
  if (!fn(L, 'scanLeftover')) return false;
  const px = image(48, 40, (x, y) => (x >= 2 && x <= 9 && y >= 2 && y <= 37 ? SKIN : x >= 10 && x <= 39 && y >= 2 && y <= 37 ? GREEN : null));
  const big = L.scanLeftover(px, 48, 40, 100);
  const eight = L.scanLeftover(px, 48, 40, 8);
  return { ok: big.artPixel === 8 && big.clear === 0 && eight.clear === 0, detail: { artPixel: big.artPixel, clear: big.clear } };
});

attempt('a17: magenta as today, by its whole run: a violet cape thicker than the reach, its rim a brighter near-pure magenta in six places, is art and kept whole', () => {
  if (!fn(L, 'scanLeftover')) return false;
  // Body x 2..9; cape x 10..15 of (120,30,120), a residue color; on its outer
  // column x 16, six short runs of #b029b1, a magenta key color on its own,
  // as many places as a background would leave.
  const px = image(24, 20, (x, y) => (y < 2 || y > 17 ? null : x >= 2 && x <= 9 ? SKIN : x >= 10 && x <= 15 ? [120, 30, 120] : x === 16 && y % 3 !== 0 ? GOBLIN : null));
  const scan = L.scanLeftover(px, 24, 20, 1);
  return { ok: scan.clear + scan.despill === 0, detail: [scan.clear, scan.despill] };
});
/** AUDIT S7-R2-M1: a body 6 art px wide (x 13 to 18) with a flat cape of
 *  (192,48,159) on its left (x 8 to 12) and no outline of its own, a dark
 *  outline round the body, in a 30 x 28 art pixel frame at `s` image pixels
 *  per art pixel. `halo`: the thickness, in art pixels, of a ring of `key`
 *  round all of it (it touches the cape), 'band' for 5, 0 for none.
 *  `pocket`: a 1 art pixel hole of the key inside the cape. `step`: the
 *  cape's top row one shorter, with a pixel of the key in the step's inner
 *  corner, which touches the halo only at a corner. */
const CAPE = [192, 48, 159];
function capeFig({ halo = 1, pocket = false, key = MAGENTA, step = false } = {}, s = 1) {
  const A = 30, H = 28;
  const body = (x, y) => x >= 13 && x <= 18 && y >= 8 && y <= 19;
  const cape = (x, y) => x >= (step && y === 10 ? 9 : 8) && x <= 12 && y >= 10 && y <= 17;
  const inF = (x, y) => body(x, y) || cape(x, y);
  const t = halo === 'band' ? 5 : halo;
  const near = (x, y) => { for (let dy = -t; dy <= t; dy++) for (let dx = -t; dx <= t; dx++) if (inF(x + dx, y + dy)) return true; return false; };
  return image(A * s, H * s, (px, py) => {
    const x = Math.floor(px / s), y = Math.floor(py / s);
    if ((pocket && x === 10 && y === 13) || (step && x === 9 && y === 11)) return key;
    if (cape(x, y)) return CAPE;
    if (body(x, y)) return x === 13 || x === 18 || y === 8 || y === 19 ? DARK : (x + y) % 3 === 0 ? SHIRT : SKIN;
    if (t && near(x, y)) return key;
    return null;
  });
}
attempt('a28: AUDIT S7-R2-M1, a flat cape with no outline of its own touching a key halo, at 1x and 2x: residueCleanup keeps the joined run whole, but the scan takes the key that reaches the outside, every pixel of the halo, and leaves the cape, every pixel marked; nothing else changes (HQ 2026-12-30-156)', () => {
  if (!fn(L, 'scanLeftover')) return false;
  const rows = [];
  for (const s of [1, 2]) {
    const px = capeFig({ halo: 1 }, s), W = 30 * s, H = 28 * s;
    const whole = R.scanResidue(px, W, H, [], { reach: 3 * s });
    const scan = L.scanLeftover(px, W, H, s);
    let halo = 0, haloCleared = 0, cape = 0, capeAsked = 0, other = 0;
    for (let p = 0; p < W * H; p++) {
      const c = [px[p * 4], px[p * 4 + 1], px[p * 4 + 2]];
      if (px[p * 4 + 3] === 0) continue;
      if (c.join() === MAGENTA.join()) { halo++; if (scan.kinds[p] === 1) haloCleared++; }
      else if (c.join() === CAPE.join()) { cape++; if (scan.kinds[p] === 5) capeAsked++; }
      else if (scan.kinds[p] !== 0) other++;
    }
    const before = px.slice();
    L.cleanLeftover(px, W, H, s);
    let capeSame = true, haloGone = true;
    for (let p = 0; p < W * H; p++) {
      const c = [before[p * 4], before[p * 4 + 1], before[p * 4 + 2]].join();
      if (c === CAPE.join() && [0, 1, 2, 3].some((k) => px[p * 4 + k] !== before[p * 4 + k])) capeSame = false;
      if (before[p * 4 + 3] && c === MAGENTA.join() && px[p * 4 + 3] !== 0) haloGone = false;
    }
    rows.push({ s, keptWhole: whole.clear === 0 && whole.keep === halo + cape, halo, haloCleared, cape, capeAsked, other, capeSame, haloGone, colors: scan.colors.join() });
  }
  return { ok: rows.every((r) => r.keptWhole && r.halo > 0 && r.haloCleared === r.halo && r.capeAsked === r.cape && r.other === 0 && r.capeSame && r.haloGone && r.colors === 'magenta'), detail: rows };
});
attempt('a29: the key at the outside is taken only where it hugs the art, as residueCleanup judges a run: a band of the key 5 art pixels thick joined to the cape is kept whole and unmarked, as before; a hole of the key inside the cape, which the outside reaches only through the cape, is left and marked beside the cape (HQ 2026-12-30-156)', () => {
  if (!fn(L, 'scanLeftover')) return false;
  const band = capeFig({ halo: 'band' }, 1);
  const b = L.scanLeftover(band, 30, 28, 1);
  const holed = capeFig({ halo: 1, pocket: true }, 1);
  const h = L.scanLeftover(holed, 30, 28, 1);
  const hole = 13 * 30 + 10;
  let haloCleared = 0, halo = 0;
  for (let p = 0; p < 30 * 28; p++) if (p !== hole && holed[p * 4 + 3] && holed[p * 4] === 255 && holed[p * 4 + 1] === 0 && holed[p * 4 + 2] === 255) { halo++; if (h.kinds[p] === 1) haloCleared++; }
  return { ok: b.clear + b.despill + b.fill + b.ask === 0 && h.kinds[hole] === 5 && haloCleared === halo && halo > 0, detail: { band: [b.clear, b.despill, b.fill, b.ask], hole: h.kinds[hole], halo, haloCleared } };
});
attempt('a30: the key at the outside is the key within SETTLE.pureTol of it, as everywhere else: a halo of (240,12,236) touching the cape is taken and the cape marked; a ring exactly the reach thick (3 art pixels) is taken, one of 4 kept whole (HQ 2026-12-30-156)', () => {
  if (!fn(L, 'scanLeftover')) return false;
  const KEYISH = [240, 12, 236];
  const rows = [];
  for (const [name, o, taken] of [['near key, 1 thick', { halo: 1, key: KEYISH }, true], ['key, 3 thick', { halo: 3 }, true], ['key, 4 thick', { halo: 4 }, false]]) {
    const px = capeFig(o, 1);
    const scan = L.scanLeftover(px, 30, 28, 1);
    const k = o.key ?? MAGENTA;
    let ring = 0, ringCleared = 0, cape = 0, capeAsked = 0;
    for (let p = 0; p < 30 * 28; p++) {
      if (!px[p * 4 + 3]) continue;
      const c = [px[p * 4], px[p * 4 + 1], px[p * 4 + 2]].join();
      if (c === k.join()) { ring++; if (scan.kinds[p] === 1) ringCleared++; }
      else if (c === CAPE.join()) { cape++; if (scan.kinds[p] === 5) capeAsked++; }
    }
    const ok = taken ? ringCleared === ring && capeAsked === cape : scan.clear + scan.despill + scan.fill + scan.ask === 0;
    rows.push({ name, ok, ring, ringCleared, cape, capeAsked, all: [scan.clear, scan.ask] });
  }
  return { ok: rows.every((r) => r.ok), detail: rows };
});
attempt('a31: a corner joins only through a side neighbour, as in residueCleanup and leftoverSettle: a pixel of the key in the inner corner of a step in the cape, which touches the halo only at a corner, is marked, not taken; a thick patch that touches the cape only at a corner is its own run, left unmarked, while the halo beside the cape is taken (HQ 2026-12-30-156)', () => {
  if (!fn(L, 'scanLeftover')) return false;
  const stepped = capeFig({ halo: 1, step: true }, 1);
  const st = L.scanLeftover(stepped, 30, 28, 1);
  const inner = 11 * 30 + 9, outerCorner = 10 * 30 + 8;
  // A key strip on the cape's left only (x 7, y 10 to 16), and a 5 x 5 patch of the cape's color (x 2 to 6, y 18 to
  // 22) whose corner meets the cape's corner (8, 17) at (7, 18), with (7, 17) and (8, 18) see-through.
  const strip = image(30, 28, (x, y) => {
    if (x >= 13 && x <= 18 && y >= 8 && y <= 19) return x === 13 || x === 18 || y === 8 || y === 19 ? DARK : (x + y) % 3 === 0 ? SHIRT : SKIN;
    if (x >= 8 && x <= 12 && y >= 10 && y <= 17) return CAPE;
    if (x === 7 && y >= 10 && y <= 16) return MAGENTA;
    if (x >= 3 && x <= 7 && y >= 18 && y <= 22) return CAPE;
    return null;
  });
  const sp = L.scanLeftover(strip, 30, 28, 1);
  let stripCleared = 0, patchKinds = 0, capeAsked = 0;
  for (let y = 10; y <= 16; y++) if (sp.kinds[y * 30 + 7] === 1) stripCleared++;
  for (let y = 18; y <= 22; y++) for (let x = 3; x <= 7; x++) patchKinds += sp.kinds[y * 30 + x];
  for (let y = 10; y <= 17; y++) for (let x = 8; x <= 12; x++) if (sp.kinds[y * 30 + x] === 5) capeAsked++;
  return { ok: st.kinds[inner] === 5 && st.kinds[outerCorner] === 1 && stripCleared === 7 && patchKinds === 0 && capeAsked === 40, detail: { inner: st.kinds[inner], outerCorner: st.kinds[outerCorner], stripCleared, patchKinds, capeAsked } };
});
attempt('a18: at 4 image pixels per art pixel, magenta two art pixels thick (8 px) is cleaned', () => {
  if (!fn(L, 'cleanLeftover')) return false;
  const band = (key) => image(96, 96, (x, y) => (x >= 16 && x <= 79 && y >= 16 && y <= 79 ? ((Math.floor(x / 4) + Math.floor(y / 4)) % 3 === 0 ? SHIRT : SKIN) : x >= 8 && x <= 87 && y >= 8 && y <= 87 ? key : null));
  const out = [GOBLIN].map((key) => { const px = band(key); const r = L.cleanLeftover(px, 96, 96, 4); return { cleared: r.cleared, left: count(px, isRgb(key)) }; });
  const direct = R.scanResidue(band(GOBLIN), 96, 96, [], { reach: 12 });
  return { ok: out.every((o) => o.cleared === 80 * 80 - 64 * 64 && o.left === 0) && direct.clear === 80 * 80 - 64 * 64, detail: { out, direct: direct.clear } };
});

attempt('a19: art drawn in a near-pure green, blue or cyan is left, at 1x and 4x: cyan eyes, a blue gem, lime highlights, a 1 px cyan glow, blue ripples, a green outline (AUDIT r1 M1)', () => {
  if (!fn(L, 'cleanLeftover')) return false;
  const out = [];
  for (const name of ['eyes', 'gem', 'slime', 'glow', 'ripples', 'outline']) for (const s of [1, 4]) {
    const px = artPicture(name, s);
    const before = new Uint8ClampedArray(px);
    const scan = L.scanLeftover(px, 48 * s, 48 * s);
    const r = L.cleanLeftover(px, 48 * s, 48 * s);
    out.push({ name, s, marked: scan.clear + scan.despill, r, same: sameBuf(px, before) });
  }
  return { ok: out.every((o) => o.marked === 0 && o.r.cleared + o.r.despilled === 0 && o.r.colors === 0 && o.same), detail: out.filter((o) => o.marked || !o.same) };
});
attempt('a20: green specks beside cyan eyes: the specks are cleaned, the eyes stay, one color (AUDIT r1 M1)', () => {
  if (!fn(L, 'cleanLeftover')) return false;
  const out = [];
  for (const s of [1, 4]) {
    const px = figure({ specks: GREEN, eyes: true }, s);
    const scan = L.scanLeftover(px, 48 * s, 48 * s);
    const r = L.cleanLeftover(px, 48 * s, 48 * s);
    out.push({ s, r, colors: scan.colors, same: sameBuf(px, figure({ eyes: true }, s)) });
  }
  return { ok: out.every((o) => o.r.cleared === SPECK_ART * o.s * o.s && o.r.colors === 1 && o.colors.join() === 'green' && o.same), detail: out };
});
attempt('a21: a key color is judged across the frames, as /upload judges a sheet: one green run on its own looks like art, and is leftover when the other frames hold green in many places', () => {
  if (!fn(L, 'scanLeftover') || !fn(K, 'scanKeyFrame')) return false;
  const px = figure({ run: GREEN });
  const alone = L.scanLeftover(px, 48, 48, 1);
  const others = [K.scanKeyFrame(figure({ specks: GREEN }), 48, 48, 1), K.scanKeyFrame(figure({ specks: GREEN }), 48, 48, 1)];
  const judged = L.scanLeftover(px, 48, 48, 1, others);
  const eyes = L.scanLeftover(figure({ eyes: true }), 48, 48, 1, [K.scanKeyFrame(figure({ eyes: true }), 48, 48, 1)]);
  return { ok: alone.clear === 0 && judged.clear === 3 && judged.colors.join() === 'green' && eyes.clear === 0, detail: { alone: alone.clear, judged: judged.clear, eyes: eyes.clear } };
});
attempt('a22: the cached key scan of a frame is its scanKeyFrame at that art pixel, kept per size', () => {
  if (!fn(L, 'cachedKeyScan')) return false;
  const px = figure({ specks: GREEN }, 4);
  const a = L.cachedKeyScan(px, 192, 192, 4);
  const b = L.cachedKeyScan(px, 192, 192, 4);
  const c = L.cachedKeyScan(px, 192, 192, 1);
  const want = K.scanKeyFrame(px, 192, 192, 4);
  return { ok: a === b && a !== c && a.artPixel === 4 && c.artPixel === 1 && sameBuf(a.marks, want.marks), detail: [a.artPixel, c.artPixel] };
});

attempt('a23: a frame\'s own leftover counts: 12 places in the frame showing are taken though 3 other frames hold green in only 2 places each (AUDIT r2 L1, case 2)', () => {
  if (!fn(L, 'scanLeftover') || !fn(K, 'scanKeyFrame')) return false;
  const others = [0, 1, 2].map(() => K.scanKeyFrame(figure({ few: 2 }), 48, 48, 1));
  const scan = L.scanLeftover(figure({ specks: GREEN }), 48, 48, 1, others);
  return { ok: scan.clear === SPECK_ART && scan.colors.join() === 'green', detail: { clear: scan.clear, colors: scan.colors } };
});
attempt('a24: a frame with no green, blue or cyan on its cut edge keeps that color, whatever the other frames hold: cyan eyes stay beside frames with cyan leftover (AUDIT r2 L1, case 3)', () => {
  if (!fn(L, 'scanLeftover') || !fn(K, 'scanKeyFrame')) return false;
  const others = [0, 1, 2].map(() => K.scanKeyFrame(figure({ specks: CYAN, eyes: true }), 48, 48, 1));
  const scan = L.scanLeftover(figure({ eyes: true }), 48, 48, 1, others);
  return { ok: scan.clear === 0 && scan.colors.length === 0 && (scan.left || []).join() === 'cyan', detail: { clear: scan.clear, left: scan.left } };
});
attempt('a25: the scan names each green, blue or cyan it saw as leftover-shaped but left as art; none when it took them all or there was none', () => {
  if (!fn(L, 'scanLeftover')) return false;
  const left = (px) => (L.scanLeftover(px, 48, 48, 1).left || null);
  const cases = {
    twoSpecks: left(figure({ few: 2 })),
    eyes: left(figure({ eyes: true })),
    gem: left(figure({ gem: true })),
    specksAndEyes: left(figure({ specks: GREEN, eyes: true })),
    specks: left(figure({ specks: GREEN })),
    plain: left(figure()),
    magentaOnly: left(figure({ strip: true })),
  };
  const want = { twoSpecks: 'green', eyes: 'cyan', gem: 'blue', specksAndEyes: 'cyan', specks: '', plain: '', magentaOnly: '' };
  return { ok: Object.entries(want).every(([k, v]) => Array.isArray(cases[k]) && cases[k].join() === v), detail: cases };
});

attempt('a27: a frame\'s own evidence does not outweigh frames that show the color as art: green specks here, a green slab thicker than the reach in the other frames, nothing taken and green named as left', () => {
  if (!fn(L, 'scanLeftover') || !fn(K, 'scanKeyFrame')) return false;
  const slab = image(48, 48, (x, y) => (x >= 15 && x <= 32 && y >= 5 && y <= 44 ? (x >= 18 && x <= 29 && y >= 10 && y <= 30 ? GREEN : SKIN) : null));
  const others = [0, 1].map(() => K.scanKeyFrame(slab, 48, 48, 1));
  const scan = L.scanLeftover(figure({ specks: GREEN }), 48, 48, 1, others);
  return { ok: scan.clear === 0 && (scan.left || []).join() === 'green', detail: { clear: scan.clear, left: scan.left } };
});
attempt('a26: the toast\'s words when Clean leaves a green, blue or cyan as art (DESIGN -061), and as before when it leaves none', () => {
  if (!fn(L, 'cleanToast')) return false;
  const T = L.cleanToast;
  const tail1 = 'If it isn\'t, Erase area takes each speck in one click.';
  const tailN = 'If they aren\'t, Erase area takes each speck in one click.';
  const want = [
    [T(0, 0, []), 'No leftover background found.'],
    [T(14, 1, []), 'Cleaned 14 pixels'],
    [T(23, 2, []), 'Cleaned 23 pixels (2 colors)'],
    [T(0, 0, ['green']), `Nothing cleaned. The green here looks like part of your art, so it was left. ${tail1}`],
    [T(0, 0, ['green', 'cyan']), `Nothing cleaned. The green and cyan here look like part of your art, so they were left. ${tailN}`],
    [T(0, 0, ['green', 'blue', 'cyan']), `Nothing cleaned. The green, blue and cyan here look like part of your art, so they were left. ${tailN}`],
    [T(14, 1, ['cyan']), `Cleaned 14 pixels. The cyan here looks like part of your art, so it was left. ${tail1}`],
    [T(1204, 2, ['blue']), `Cleaned 1,204 pixels (2 colors). The blue here looks like part of your art, so it was left. ${tail1}`],
  ];
  const bad = want.filter(([got, w]) => got !== w);
  return { ok: bad.length === 0 && L.LEFT_TOAST_MS === 6000, detail: { bad, ms: L.LEFT_TOAST_MS } };
});

// ---- b. The store ----
const s = () => S.useEditorStore.getState();
const hasStore = () => S.useEditorStore && typeof s().scanLeftover === 'function';
function openOne(px, W, H) {
  s().reset();
  return s().loadFrames([{ id: 'one', pixels: px, durationMs: 100 }], W, H, {});
}
attempt('b1: Clean on green specks: one step that clears them, the count and one color; Undo brings them back, Redo cleans them again', () => {
  if (!hasStore()) return false;
  openOne(figure({ specks: GREEN }), 48, 48);
  const h0 = s().historyIndex;
  const r = s().cleanResidue();
  const cleaned = sameBuf(s().pixels, figure());
  const step = s().historyIndex === h0 + 1;
  s().undo();
  const back = sameBuf(s().pixels, figure({ specks: GREEN }));
  s().redo();
  return { ok: r.cleared === SPECK_ART && r.despilled === 0 && r.colors === 1 && cleaned && step && back && sameBuf(s().pixels, figure()), detail: { r, cleaned, step, back } };
});
attempt('b2: nothing to clean: no step, zero and no color', () => {
  if (!hasStore()) return false;
  openOne(figure(), 48, 48);
  const h0 = s().historyIndex;
  const r = s().cleanResidue();
  return { ok: r.cleared === 0 && r.despilled === 0 && r.colors === 0 && s().historyIndex === h0, detail: r };
});
attempt('b3: a 4x image: the store counts the reach in its art pixels', () => {
  if (!hasStore()) return false;
  openOne(figure({ specks: GREEN }, 4), 192, 192);
  const r = s().cleanResidue();
  return { ok: r.cleared === SPECK_ART * 16 && sameBuf(s().pixels, figure({}, 4)), detail: r };
});
attempt('b4: scanLeftover reads only: it marks what Clean then changes, and changes nothing itself', () => {
  if (!hasStore()) return false;
  openOne(figure({ specks: BLUE }, 4), 192, 192);
  const h0 = s().historyIndex;
  const before = new Uint8ClampedArray(s().pixels);
  const scan = s().scanLeftover();
  const untouched = sameBuf(s().pixels, before) && s().historyIndex === h0;
  s().cleanResidue();
  let agree = true;
  for (let p = 0; p < 192 * 192; p++) {
    const changed = s().pixels[p * 4 + 3] !== before[p * 4 + 3];
    if (changed !== (scan.kinds[p] !== 0)) agree = false;
  }
  return { ok: untouched && agree && scan.clear === SPECK_ART * 16 && scan.artPixel === 4, detail: { untouched, agree, clear: scan.clear, artPixel: scan.artPixel } };
});
attempt('b5: in an animation, a frame too plain to read takes the art pixel most of the frames show, and its two specks are judged by them', () => {
  if (!hasStore()) return false;
  // The frame showing: a plain box with two 4x4 green specks on its sides (no
  // read of its own; two specks alone are too few places to say leftover);
  // the other two: the 4x character with green specks.
  const plain = image(192, 192, (x, y) => (x >= 64 && x <= 127 && y >= 64 && y <= 127 ? SKIN : y >= 92 && y <= 95 && ((x >= 60 && x <= 63) || (x >= 128 && x <= 131)) ? GREEN : null));
  const own = K.artPixelRead(plain, 192, 192);
  const alone = L.scanLeftover(plain, 192, 192, 4).clear;
  s().reset();
  s().loadFrames([
    { id: 'f1', pixels: plain, durationMs: 100 },
    { id: 'f2', pixels: figure({ specks: GREEN }, 4), durationMs: 100 },
    { id: 'f3', pixels: figure({ specks: GREEN }, 4), durationMs: 100 },
  ], 192, 192, { active: 0 });
  const scan = s().scanLeftover();
  const r = s().cleanResidue();
  return { ok: own === null && alone === 0 && scan.artPixel === 4 && r.cleared === 32, detail: { own, alone, artPixel: scan.artPixel, r } };
});
attempt('b6: after a stroke, Show and Clean read the pixels as they are now', () => {
  if (!hasStore()) return false;
  openOne(figure(), 48, 48);
  s().beginStroke();
  for (const [x, y] of [[14, 10], [14, 20], [33, 15], [33, 30]]) s().paintPixel(x, y, '#00ff00');
  s().endStroke();
  const scan = s().scanLeftover();
  const r = s().cleanResidue();
  return { ok: scan.clear === 4 && r.cleared === 4 && sameBuf(s().pixels, figure()), detail: { clear: scan.clear, r } };
});
attempt('b7: the store says how many key colors a clean took: magenta and green, two', () => {
  if (!hasStore()) return false;
  openOne(figure({ specks: GREEN, strip: true }), 48, 48);
  const r = s().cleanResidue();
  return { ok: r.cleared === SPECK_ART + 5 && r.colors === 2, detail: r };
});
attempt('b8: the store judges a key color across its frames: one green run is taken when the other frames hold green specks; cyan eyes in every frame are left', () => {
  if (!hasStore()) return false;
  s().reset();
  s().loadFrames([
    { id: 'f1', pixels: figure({ run: GREEN, eyes: true }), durationMs: 100 },
    { id: 'f2', pixels: figure({ specks: GREEN, eyes: true }), durationMs: 100 },
    { id: 'f3', pixels: figure({ specks: GREEN, eyes: true }), durationMs: 100 },
  ], 48, 48, { active: 0 });
  const r = s().cleanResidue();
  return { ok: r.cleared === 3 && r.colors === 1 && sameBuf(s().pixels, figure({ eyes: true })), detail: r };
});

attempt('b9: the frame showing is counted once: one green run in it is taken when the one other frame holds green specks', () => {
  if (!hasStore()) return false;
  s().reset();
  s().loadFrames([
    { id: 'f1', pixels: figure({ run: GREEN }), durationMs: 100 },
    { id: 'f2', pixels: figure({ specks: GREEN }), durationMs: 100 },
  ], 48, 48, { active: 0 });
  const r = s().cleanResidue();
  return { ok: r.cleared === 3 && sameBuf(s().pixels, figure()), detail: r };
});
attempt('b10: Clean says which green, blue or cyan it left as art: cyan eyes beside green specks', () => {
  if (!hasStore()) return false;
  openOne(figure({ specks: GREEN, eyes: true }), 48, 48);
  const r = s().cleanResidue();
  const none = (() => { openOne(figure({ few: 2 }), 48, 48); return s().cleanResidue(); })();
  return { ok: r.cleared === SPECK_ART && (r.left || []).join() === 'cyan' && none.cleared === 0 && (none.left || []).join() === 'green', detail: { r, none } };
});

// ---- c. The editor, pinned in the source ----
const src = (rel) => {
  try {
    return fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
  } catch {
    return '';
  }
};
const body = src('src/components/sprites/PixelEditorBody.tsx');
attempt('c1: no "Show residue" or "Clean residue" is left for a person to read or hear', () => {
  return { ok: body.length > 0 && !/['"`>]\s*(Show|Clean) residue/.test(body), detail: (body.match(/['"`>]\s*(Show|Clean) residue[^\n]{0,30}/g) || []).slice(0, 4) };
});
// Since the editor panel (DESIGN design/editor-panel.md, pick 7) the rail's
// and the More sheet's Show became one "Show marks" menu, whose "Leftover
// background" turns the marks on, one set at a time.
attempt('c2: the rail\'s and the More sheet\'s "Show marks" hold "Leftover background", which turns the leftover marks on', () => {
  const panel = src('src/lib/editorPanel.ts');
  return /<EditorMarksMenu\s+where="rail"[\s\S]{0,400}?onChoose=\{pickMark\}/.test(body)
    && /<EditorMarksMenu\s+where="sheet"[\s\S]{0,400}?onChoose=\{\(k\) => \{ pickMark\(k\); closeMore\(\); \}\}/.test(body)
    && /if \(next === 'leftover' && !showResidueRef\.current\) toggleShowResidue\(\);/.test(body)
    && /\{ id: 'leftover', label: 'Leftover background' \}/.test(panel);
});
attempt('c3: the panel\'s and the More sheet\'s Clean take the Clean label as their name and their text, and "Cleaning…" as their text while a clean takes longer than a blink (HQ 2026-12-30-069)', () => {
  const panel = body.match(/onClick=\{handleCleanResidue\}[\s\S]{0,500}?<\/button>/);
  const sheet = body.match(/fromMore\(handleCleanResidue\)[\s\S]{0,500}?<\/button>/);
  // HQ 2026-12-30-069: while a clean takes longer than a blink, the text says so; the name stays.
  return panel && sheet && /aria-label=\{CLEAN_LEFTOVER_LABEL\}/.test(panel[0]) && /<Sparkles size=\{14\} \/> \{cleanBusy \? CLEAN_LEFTOVER_BUSY : CLEAN_LEFTOVER_LABEL\}/.test(panel[0])
    && /aria-label=\{CLEAN_LEFTOVER_LABEL\}/.test(sheet[0]) && /<span>\{cleanBusy \? CLEAN_LEFTOVER_BUSY : CLEAN_LEFTOVER_LABEL\}<\/span>/.test(sheet[0])
    && /aria-busy=\{cleanBusy \|\| undefined\}/.test(panel[0]) && /aria-busy=\{cleanBusy \|\| undefined\}/.test(sheet[0]);
});
// Since the one Clean on every frame (DESIGN's ticket leftover-on-open, draft 6, sections 3, 8 and 8.2; HQ 2026-12-30-086) what Clean did is said in the line above the canvas, not a toast; the busy line stays a toast.
attempt('c4: after a clean the line says what it did (from the store\'s last Clean), that nothing was found, or that the picture changed while it read; while it works, "Cleaning…" after a blink (HQ 2026-12-30-069)', () => {
  const h = body.match(/const handleCleanResidue = useCallback\(\(\) => \{[\s\S]*?\}, \[/);
  return !!h && /void cleanResidueInSlices\(\)\.then\(\(r\) => \{/.test(h[0]) && /if \(!r\) \{\s*setCleanNote\(CHANGED_WHILE_LINE\);\s*return;\s*\}/.test(h[0]) && /if \(r\.frames === 0 && r\.marked === 0\) setCleanNote\(cleanLine\(\{ \.\.\.r, took: false \}\)\.text\);/.test(h[0])
    && /if \(cleaningRef\.current\) return;/.test(h[0]) && /setTimeout\(\(\) => \{\s*setCleanBusy\(true\);[\s\S]*?setBrushToast\(CLEAN_LEFTOVER_BUSY\);/.test(h[0]) && /CLEAN_BUSY_MS\)/.test(h[0]) && /if \(saidBusy\) setBrushToast\(null\);/.test(h[0])
    && !/cleanToast\(/.test(h[0]);
});
// Since draft 6, section 7: Show reads what the one Clean takes (white too) and marks, solid and dashed.
attempt('c5: Show\'s layer is drawn from the store\'s scanCleanInSlices and cleanOverlay, so it marks what Clean changes, white included; what Clean would mark goes to the dashed marks', () => {
  const d = body.match(/const drawResidueOverlay = useCallback\(\(\) => \{[\s\S]*?\}, \[/);
  // HQ 2026-12-30-069: in slices; a newer scan or Show turned off stops an older one.
  return d && /useEditorStore\.getState\(\)\.scanCleanInSlices\(\(\) => run !== overlayRunRef\.current \|\| !showResidueRef\.current\)/.test(d[0]) && /if \(!rc \|\| run !== overlayRunRef\.current\) return;/.test(d[0]) && /const solid = cleanOverlay\(width, height, v\.scan, v\.white\);/.test(d[0])
    && /setPreviewMarks\(at \? \{ pixels: at, idx: v\.marked, any \} : null\);/.test(d[0]) && !/scanResidue\(/.test(d[0]);
});
attempt('c6: the store\'s Clean and scanLeftover read one scan: the art pixel and the other frames\' key scans (HQ 2026-12-30-046; no pocket signs since HQ -1xx), and never a protected palette', () => {
  const store = src('src/components/sprites/editorStore.ts');
  const clean = store.match(/\n {4}cleanResidue: \(\) => \{\n[\s\S]*?\n {4}\},/);
  const scan = store.match(/\n {4}scanLeftover: \(\) => [^\n]*/);
  const helper = store.match(/\nfunction leftoverScan\(st: PixelEditorState\)[\s\S]*?\n\}/);
  const apply = store.match(/\nfunction applyCleanScan\([\s\S]*?\n\}/);
  return { ok: !!clean && !!scan && !!helper && !!apply && /leftoverScan\(get\(\)\)/.test(clean[0]) && /leftoverScan\(get\(\)\)/.test(scan[0]) && /applyCleanScan\(get, set, scan, !!e\)/.test(clean[0]) && /applyLeftover\(cleaned, scan\)/.test(apply[0])
    && /leftoverArtPixel\(st\)/.test(helper[0]) && /cachedKeyScan\(f\.pixels, width, height, size\)/.test(helper[0]) && !/PocketSigns/.test(helper[0]) && /scanLeftover\(pixels, width, height, size, others\)/.test(helper[0])
    && !/protect/.test(clean[0] + scan[0] + helper[0]), detail: { clean: !!clean, scan: !!scan, helper: !!helper } };
});
attempt('c7: the toast takes the width of its words, up to the canvas less 8 px a side, so "Cleaned 56 pixels (3 colors)" is one line on a phone', () => {
  const t = body.match(/className=\{`absolute \$\{framesMode \? 'bottom-\[10\.5rem\]' : 'bottom-16'\} left-1\/2 -translate-x-1\/2 z-10 ([^`]*)`\}\s*role="status"/);
  return { ok: !!t && /(^| )w-max( |$)/.test(t[1]) && /(^| )max-w-\[calc\(100%-1rem\)\]( |$)/.test(t[1]), detail: t && t[1] };
});

attempt('c8: the side panel\'s and the phone sheets\' button labels are 12 px, the editor\'s floor (DESIGN -049)', () => {
  const panel = body.match(/const PANEL_BUTTON = `([^`]*)`/);
  const sheet = body.match(/const SHEET_BUTTON = `([^`]*)`/);
  const tiny = /text-\[(8|9|10|11)px\]/;
  return { ok: !!panel && !!sheet && /(^| )text-xs( |$)/.test(panel[1]) && /(^| )text-xs( |$)/.test(sheet[1]) && !tiny.test(panel[1]) && !tiny.test(sheet[1]), detail: [panel && panel[1], sheet && sheet[1]] };
});

console.log(failed ? `${failed} FAILED` : 'all pass');
process.exit(failed ? 1 : 0);
