// scripts/sheet-frame-size-test.mjs
//
// Offline tests for src/lib/sheetFrameSize.ts (HQ 2026-12-29-077, a live
// fault: the Gallery played 256 px animations cut into quarters, because its
// guess tried 128 and then 64 by arithmetic alone). The frame size of an
// Animate sheet that records none is read from its pixels, and the Gallery
// card, the Slicer and the flip share it. Run from the repo root:
// `node scripts/sheet-frame-size-test.mjs`. Bundles the library with esbuild
// into local/.sheet-frame-size-test/ (gitignored). The sheets are built here
// from the repo's own animation pictures (public/ and showcase/), at every
// size Animate offers and every frame count, with frames tight to their
// cells and on the magenta fill; no customer's or partner's picture is used.
// Prints only case names and pass or fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.sheet-frame-size-test');

let failed = 0;
function check(name, ok, note) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || note === undefined ? '' : ` (${JSON.stringify(note).slice(0, 300)})`}`);
  if (!ok) failed++;
}

async function load(entry, name) {
  const outfile = path.join(OUT, `${name}.mjs`);
  await build({
    entryPoints: [path.join(ROOT, entry)], bundle: true, format: 'esm', platform: 'node', outfile,
    logLevel: 'silent', tsconfig: path.join(ROOT, 'tsconfig.json'),
  });
  return import(pathToFileURL(outfile).href);
}
let F;
try {
  F = await load('src/lib/sheetFrameSize.ts', 'sheetFrameSize');
} catch (err) {
  check('the library builds', false, String(err).slice(0, 200));
  console.log(`\n${failed} failed`);
  process.exit(1);
}

// ── Pictures ──

/** Decodes an 8-bit RGBA, non-interlaced PNG (the repo's strips are). */
function readPng(file) {
  const b = fs.readFileSync(path.join(ROOT, file));
  let p = 8, width = 0, height = 0;
  const idat = [];
  while (p < b.length) {
    const len = b.readUInt32BE(p), type = b.toString('latin1', p + 4, p + 8), body = b.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0); height = body.readUInt32BE(4);
      if (body[8] !== 8 || body[9] !== 6 || body[12] !== 0) throw new Error(`${file}: not 8-bit RGBA, non-interlaced`);
    } else if (type === 'IDAT') idat.push(body);
    p += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * 4, data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)], row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? data[y * stride + x - 4] : 0, up = y ? data[(y - 1) * stride + x] : 0, ul = y && x >= 4 ? data[(y - 1) * stride + x - 4] : 0;
      let v = row[x];
      if (f === 1) v += a;
      else if (f === 2) v += up;
      else if (f === 3) v += (a + up) >> 1;
      else if (f === 4) { const pp = a + up - ul, pa = Math.abs(pp - a), pb = Math.abs(pp - up), pc = Math.abs(pp - ul); v += pa <= pb && pa <= pc ? a : pb <= pc ? up : ul; }
      data[y * stride + x] = v & 255;
    }
  }
  return { width, height, data };
}
const blank = (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
function cut(img, size) {
  const frames = [];
  for (let r = 0; r < img.height / size; r++) for (let c = 0; c < img.width / size; c++) {
    const d = new Uint8ClampedArray(size * size * 4);
    for (let y = 0; y < size; y++) d.set(img.data.subarray(((r * size + y) * img.width + c * size) * 4, ((r * size + y) * img.width + c * size + size) * 4), y * size * 4);
    frames.push({ width: size, height: size, data: d });
  }
  return frames;
}
/** Nearest-neighbour resize to a square of side n. */
function resize(f, n) {
  const g = blank(n, n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const s = (Math.floor((y * f.height) / n) * f.width + Math.floor((x * f.width) / n)) * 4;
    g.data.set(f.data.subarray(s, s + 4), (y * n + x) * 4);
  }
  return g;
}
/** The frame cropped to the square around its art, so the art touches its cell's edges. */
function tight(f) {
  let x0 = f.width, y0 = f.height, x1 = -1, y1 = -1;
  for (let y = 0; y < f.height; y++) for (let x = 0; x < f.width; x++) if (f.data[(y * f.width + x) * 4 + 3] >= 128) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const side = Math.max(x1 - x0 + 1, y1 - y0 + 1), g = blank(side, side);
  const ox = Math.floor((side - (x1 - x0 + 1)) / 2), oy = side - (y1 - y0 + 1);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    g.data.set(f.data.subarray((y * f.width + x) * 4, (y * f.width + x) * 4 + 4), ((y - y0 + oy) * side + (x - x0 + ox)) * 4);
  }
  return g;
}
/** A sheet of `count` frames of side n in `cols` columns, empty cells after;
 *  on the magenta fill when asked. */
function sheet(frames, n, count, cols, fill = false) {
  const rows = Math.ceil(count / cols), s = blank(cols * n, rows * n);
  if (fill) for (let i = 0; i < s.data.length; i += 4) s.data.set([255, 0, 255, 255], i);
  for (let i = 0; i < count; i++) {
    const f = resize(frames[i % frames.length], n), ox = (i % cols) * n, oy = Math.floor(i / cols) * n;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const k = (y * n + x) * 4;
      if (f.data[k + 3] >= 128) s.data.set(f.data.subarray(k, k + 4), ((oy + y) * s.width + ox + x) * 4);
    }
  }
  return s;
}

const SOURCES = {
  wizard: cut(readPng('showcase/wizard-side-walk.png'), 64),
  hero: cut(readPng('public/hero-wizard-walk.png'), 64),
  angles: cut(readPng('public/style-examples/anim-4angle-walking-1.png'), 48),
};
const nonEmpty = (fs_) => fs_.filter((f) => f.data.some((v, i) => i % 4 === 3 && v >= 128));
for (const k of Object.keys(SOURCES)) SOURCES[k] = nonEmpty(SOURCES[k]);
check('0 the source sheets have their frames', SOURCES.wizard.length >= 8 && SOURCES.hero.length >= 8 && SOURCES.angles.length >= 8,
  Object.fromEntries(Object.entries(SOURCES).map(([k, v]) => [k, v.length])));

// ── 1. Candidates ──
check('1a 1024 by 512: 32, 64, 128 and 256', JSON.stringify(F.frameSizeCandidates(1024, 512)) === '[32,64,128,256]', F.frameSizeCandidates(1024, 512));
check('1b 384 by 192: every size that divides both into four or more cells, from 32', JSON.stringify(F.frameSizeCandidates(384, 192)) === '[32,48,64,96]', F.frameSizeCandidates(384, 192));
check('1c one cell is no animation', F.frameSizeCandidates(256, 256).includes(256) === false);
check('1d nothing for a size that is not a whole number', F.frameSizeCandidates(0, 10).length === 0 && F.frameSizeCandidates(10.5, 10).length === 0);

// ── 2. Every size and frame count Animate offers, with our own art ──
const LAYOUTS = [[4, 2], [4, 4], [6, 3], [8, 4], [10, 5], [10, 4], [12, 4], [16, 4], [16, 8]];
const SIZES = [32, 64, 96, 128, 160, 256];
const wrong = [];
let cases = 0, unsure = 0;
for (const [name, frames] of Object.entries(SOURCES)) {
  for (const n of SIZES) {
    for (const [count, cols] of LAYOUTS) {
      for (const [how, fr, fill] of [['loose', frames, false], ['tight', frames.map(tight), false], ['on the fill', frames, true]]) {
        const s = sheet(fr, n, count, cols, fill);
        const got = F.animateSheetFrameSize(s);
        cases++;
        if (got === null) unsure++;
        // A wrong size is the fault. "Not sure" (null) is allowed only for frames tight to their cells.
        if (got === null ? how !== 'tight' : got.frameSize !== n || got.frames !== count) {
          wrong.push(`${name} ${n}px ${count}/${cols} ${how}: ${got ? `${got.frameSize}px x${got.frames}` : 'null'}`);
        }
      }
    }
  }
}
check(`2a every sheet gets its own frame size and count, never a wrong one (${cases} sheets; ${unsure} "not sure", allowed only for frames tight to their cells)`, wrong.length === 0, wrong.slice(0, 12));

// ── 3. George's case: 256 px frames, never quarters ──
for (const [count, cols] of [[8, 4], [6, 3], [4, 4], [16, 4]]) {
  for (const [name, frames] of Object.entries(SOURCES)) {
    const got = F.animateSheetFrameSize(sheet(frames, 256, count, cols));
    check(`3 ${name} at 256 px, ${count} frames in ${cols} columns: 256, not 128 or 64`, got?.frameSize === 256 && got?.frames === count, got);
  }
}
{
  // Frames that fill most of a 256 px cell, as in George's Hurt and Death.
  const big = SOURCES.wizard.map(tight).map((f) => resize(f, 220));
  const s = blank(1024, 512);
  big.slice(0, 8).forEach((f, i) => {
    const ox = (i % 4) * 256 + 18, oy = Math.floor(i / 4) * 256 + 36;
    for (let y = 0; y < 220; y++) for (let x = 0; x < 220; x++) if (f.data[(y * 220 + x) * 4 + 3] >= 128) s.data.set(f.data.subarray((y * 220 + x) * 4, (y * 220 + x) * 4 + 4), ((oy + y) * 1024 + ox + x) * 4);
  });
  const got = F.animateSheetFrameSize(s);
  check('3x a big figure filling a 256 px cell, 8 frames: 256', got?.frameSize === 256 && got?.frames === 8, got);
}

// ── 4. Not sure: the still sheet ──
check('4a an empty sheet', F.animateSheetFrameSize(blank(512, 256)) === null);
{
  const one = sheet(SOURCES.wizard, 128, 1, 4);
  check('4b art in one cell only is no animation', F.animateSheetFrameSize(one) === null, F.animateSheetFrameSize(one));
}
{
  // A picture that is one figure across the whole sheet: every line cuts it.
  const s = resize(SOURCES.wizard.map(tight)[0], 512);
  check('4c one big figure over the whole sheet: nothing plays', F.animateSheetFrameSize(s) === null, F.animateSheetFrameSize(s));
}
check('4d a size Animate does not make (no candidate)', F.animateSheetFrameSize(blank(100, 50)) === null);
check('4e data shorter than the picture', F.animateSheetFrameSize({ width: 64, height: 64, data: new Uint8ClampedArray(10) }) === null);

// ── 5. This device's own record comes first ──
{
  const s = sheet(SOURCES.wizard, 128, 6, 3);
  check('5a the known size and count', JSON.stringify(F.animateSheetFrameSize(s, { frameSize: 128, frameCount: 6 })) === '{"frameSize":128,"frames":6}');
  check('5b a known size with no count: cells to the last with art', JSON.stringify(F.animateSheetFrameSize(sheet(SOURCES.wizard, 128, 7, 4), { frameSize: 128 })) === '{"frameSize":128,"frames":7}');
  check('5c a known size that does not fit the picture is set aside for the pixels', F.animateSheetFrameSize(s, { frameSize: 100, frameCount: 6 })?.frameSize === 128);
  check('5d a known count larger than the cells is set aside', F.animateSheetFrameSize(s, { frameSize: 128, frameCount: 99 })?.frames === 6);
}

// ── 5x. REV's probes (REV 2026-12-29-122, REV-GFS-M1): a figure kept to one
// part of each cell, small sparks, a ball crossing the cell. Never a wrong
// size; "not sure" (still) is allowed.
{
  const block = (n, count, cols, art) => {
    const rows = Math.ceil(count / cols), s = blank(cols * n, rows * n);
    for (let i = 0; i < count; i++) {
      const [x0, y0, x1, y1] = art(i), ox = (i % cols) * n, oy = Math.floor(i / cols) * n;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) s.data.set([40, 120, 200, 255], ((oy + y) * s.width + ox + x) * 4);
    }
    return s;
  };
  const probes = [
    ['a 40 px figure in the lower right quarter of each 128 px cell', 128, block(128, 8, 4, () => [76, 76, 115, 115])],
    ['the same figure in the upper left quarter', 128, block(128, 8, 4, () => [8, 8, 47, 47])],
    ['a 6 px spark at the center of each 256 px cell', 256, block(256, 8, 4, () => [125, 125, 130, 130])],
    ['a 12 px spark at the center of each 256 px cell', 256, block(256, 8, 4, () => [122, 122, 133, 133])],
    ['a 100 px figure centered in each 128 px cell', 128, block(128, 8, 4, () => [14, 14, 113, 113])],
    ['a 10 px ball moving along the middle of each 128 px cell', 128, block(128, 8, 4, (i) => [8 + i * 13, 59, 17 + i * 13, 68])],
  ];
  for (const [name, size, s] of probes) {
    const got = F.animateSheetFrameSize(s);
    check(`5x ${name}: ${size} px or "not sure", never another size`, got === null || (got.frameSize === size && got.frames === 8), got);
  }
}

// ── 6. The three places use it, and the old guess is gone ──
const src = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const geometry = src('src/lib/animationGeometry.ts');
const gallery = src('src/app/gallery/page.tsx');
const slicer = src('src/components/sprites/SlicerConfig.tsx');
const mirror = src('src/lib/mirrorFrames.ts');
check('6a the arithmetic guess is gone', !/galleryFrameSizeGuess/.test(geometry + gallery + slicer + mirror));
check('6b the Gallery card reads the pixels with the shared function', /animateSheetFrameSize\(/.test(gallery));
check('6c the Gallery card hands its size to the Slicer', /deriveSlicerHints\(entry, /.test(gallery));
// AUDIT 2026-12-29-285, GF1-L1: the Slicer's read is a function the tests run (section 8); the Slicer calls it
// for every Animate sheet, first with no pixels (a size handed over needs none), then with the loaded pixels.
check('6d the Slicer reads the pixels when no size is handed over: its read is the shared, tested one, called for every Animate sheet',
  (slicer.match(/if \(isAnimateSheet\) \{\s*const g = animateSlicerGeometry\(\{/g) ?? []).length === 2
  && /animateSlicerGeometry\(\{[^}]*pixels: null[^}]*\}\)/.test(slicer) && /animateSlicerGeometry\(\{[^}]*pixels: imgData[^}]*\}\)/.test(slicer)
  && !/animateSheetFrameSize\(/.test(slicer));
check('6e the flip guesses nothing: no size, no boxes', !/\?\? *\w*[Gg]uess/.test(mirror) && /if \(!hinted\) return null;/.test(mirror));
// REV-GFS-L1: a read made before this device's history arrived is not kept
// once it arrives: the card reads again with it, and the answers are kept by
// picture and history together.
check('6f the card reads again when the history arrives (the read follows the loaded picture and the history)',
  /useEffect\(\(\) => \{\s*if \(entry\.mode !== 'animate' \|\| !loaded \|\| loaded\.src !== imageUrl\) return;[\s\S]{0,400}?\}, \[entry\.mode, imageUrl, loaded, known\]\);/.test(gallery));
check('6g the kept answers are keyed by picture and history together', /const key = `\$\{src\}\|\$\{known\?\.frameSize \?\? ''\}\|\$\{known\?\.frameCount \?\? ''\}`;/.test(gallery));
check('6h American spelling in the library', !/colour/i.test(src('src/lib/sheetFrameSize.ts')));

// ── 7. Twice the size never passes (AUDIT 2026-12-29-285, GF1-M1; HQ -286) ──
// A figure whose height in the cell changes from row to row (a Jump: feet on
// the floor in one row, the head at the top of the cell in the next) crosses
// only every other line of the true grid, so the grid of twice the size reads
// clear. Before a size is taken, half of it is looked at: if any of its lines
// inside the bigger cells is clear, the still sheet. AUDIT's library of these
// sheets is the measure: never a wrong size; the still sheet is allowed.
{
  const put = (sh, x, y, rgba) => { if (x >= 0 && y >= 0 && x < sh.width && y < sh.height) sh.data.set(rgba, (y * sh.width + x) * 4); };
  // A plain figure, narrower at the head and the feet, from `top` to `bot` (shares of the cell).
  const fig = (sh, ox, oy, n, top, bot, sway, hs = 0.8, ls = 0.9) => {
    const hw = Math.round(0.2 * n), cx = Math.round(n / 2) + sway, t = Math.round(top * n), b = Math.round(bot * n) - 1, H = b - t;
    for (let y = t; y <= b; y++) {
      const r = (y - t) / Math.max(1, H), half = Math.max(1, Math.round(hw * (r < 0.25 ? hs : r > 0.7 ? ls : 1)));
      for (let x = cx - half; x <= cx + half; x++) put(sh, ox + x, oy + y, [120, 140, 160, 255]);
    }
  };
  const H = 0.8;
  const motions = {
    'a jump': (i) => { const lift = [0, 0, 0, 0, 0.2, 0.2, 0.2, 0.2, 0.1, 0.1, 0.05, 0.05, 0, 0, 0, 0][i]; return [1 - H - lift, 1 - lift]; },
    'a tall jump': (i) => { const lift = [0, 0, 0, 0, 0.1, 0.1, 0.1, 0.1, 0.05, 0.05, 0.02, 0.02, 0, 0, 0, 0][i]; return [Math.max(0, 0.1 - lift), 1 - lift]; },
    'rows on the floor, then in the air': (i) => (Math.floor(i / 4) % 2 === 0 ? [0.1, 1] : [0, 0.85]),
    'a fall': (i) => { const d = (i / 15) * 0.3; return [Math.min(0.3, d), Math.min(1, 0.7 + d)]; },
  };
  const jump = (n, m = motions['a jump'], sway = 0) => {
    const sh = blank(4 * n, 4 * n);
    for (let i = 0; i < 16; i++) { const [t, b] = m(i); fig(sh, (i % 4) * n, Math.floor(i / 4) * n, n, t, b, sway ? (i % 3) - 1 : 0); }
    return sh;
  };
  const j128 = F.animateSheetFrameSize(jump(128));
  check('7a a 16-frame Jump at 128 px in four columns: 128 px or the still sheet, never 256 (four figures at once)', j128 === null || (j128.frameSize === 128 && j128.frames === 16), j128);
  const wrong4 = [];
  let n4 = 0, still4 = 0;
  for (const [name, m] of Object.entries(motions)) for (const n of [32, 48, 64, 96, 128]) for (const sway of [0, 1]) {
    const got = F.animateSheetFrameSize(jump(n, m, sway));
    n4++;
    if (got === null) still4++;
    else if (got.frameSize !== n || got.frames !== 16) wrong4.push(`${name} ${n}px sway ${sway}: ${got.frameSize}px x${got.frames}`);
  }
  check(`7b AUDIT's library: 16 frames in four columns, the figure's height changing by row, ${n4} sheets: none at a wrong size (${still4} still)`, n4 === 40 && wrong4.length === 0, wrong4.slice(0, 8));
  // A figure that fills its cell top to bottom (a slime, a tall knight), side margins only.
  const tall = (sh, ox, oy, n, hs, ls, sway) => {
    const hw = Math.round(0.22 * n), cx = Math.round(n / 2) + sway;
    for (let y = 0; y < n; y++) {
      const half = Math.max(1, Math.round(hw * (y < n * 0.25 ? hs : y > n * 0.7 ? ls : 1)));
      for (let x = cx - half; x <= cx + half; x++) put(sh, ox + x, oy + y, [120, 140, 160, 255]);
    }
  };
  const wrongT = [];
  let nT = 0;
  for (const [count, cols] of [[16, 8], [16, 4], [12, 6], [8, 4]]) for (const n of [32, 48, 64, 96, 128, 160, 256]) for (const [hs, ls] of [[0.6, 0.8], [0.8, 0.8], [1, 1], [0.7, 1]]) {
    const sh = blank(cols * n, Math.ceil(count / cols) * n);
    for (let i = 0; i < count; i++) tall(sh, (i % cols) * n, Math.floor(i / cols) * n, n, hs, ls, (i % 3) - 1);
    const got = F.animateSheetFrameSize(sh);
    nT++;
    if (got !== null && (got.frameSize !== n || got.frames !== count)) wrongT.push(`${count}/${cols} ${n}px head ${hs} feet ${ls}: ${got.frameSize}px x${got.frames}`);
  }
  check(`7c AUDIT's library: a figure filling its cell top to bottom, ${nT} sheets: none at a wrong size`, nT === 112 && wrongT.length === 0, wrongT.slice(0, 8));
  // Art that crosses every other column line and no row line (a beam joining
  // each pair of frames): the bigger cells' column lines are not clear, their
  // row lines inside are, so the row lines decide.
  for (const n of [64, 128]) {
    const sh = blank(4 * n, 4 * n);
    for (let i = 0; i < 16; i++) {
      const c = i % 4, ox = c * n, oy = Math.floor(i / 4) * n, mid = Math.floor(n / 2);
      for (let y = Math.round(n * 0.25); y < Math.round(n * 0.75); y++) for (let x = mid - 8; x < mid + 8; x++) put(sh, ox + x, oy + y, [200, 80, 40, 255]);
      const [x0, x1] = c % 2 === 0 ? [mid, n] : [0, mid];
      for (let y = mid - 4; y < mid + 4; y++) for (let x = x0; x < x1; x++) put(sh, ox + x, oy + y, [200, 80, 40, 255]);
    }
    const got = F.animateSheetFrameSize(sh);
    check(`7d a beam joining each pair of ${n} px frames, no row line crossed: ${n} px or the still sheet, never ${2 * n}`, got === null || (got.frameSize === n && got.frames === 16), got);
  }
}

// ── 8. The Slicer's own read, run (AUDIT 2026-12-29-285, GF1-L1) ──
// Its general detection, which runs when the read is not sure, would take the
// Jump's twice-the-size grid too (AUDIT: Send to Slicer opened it at 256 by
// 2 by 2); for an Animate sheet it is not trusted where cells may hold two
// frames (mayHoldTwoFrames), and the Slicer says it could not tell.
{
  const put = (sh, x, y, rgba) => { if (x >= 0 && y >= 0 && x < sh.width && y < sh.height) sh.data.set(rgba, (y * sh.width + x) * 4); };
  const jumpAt = (n) => {
    const sh = blank(4 * n, 4 * n), lift = [0, 0, 0, 0, 0.2, 0.2, 0.2, 0.2, 0.1, 0.1, 0.05, 0.05, 0, 0, 0, 0];
    for (let i = 0; i < 16; i++) {
      const ox = (i % 4) * n, oy = Math.floor(i / 4) * n, t = Math.round((0.2 - lift[i]) * n), b = Math.round((1 - lift[i]) * n) - 1, hw = Math.round(0.2 * n), cx = Math.round(n / 2);
      for (let y = t; y <= b; y++) for (let x = cx - hw; x <= cx + hw; x++) put(sh, ox + x, oy + y, [120, 140, 160, 255]);
    }
    return sh;
  };
  const two = typeof F.mayHoldTwoFrames === 'function' ? F.mayHoldTwoFrames : () => undefined;
  check('8f the Jump at 128 px: 256 px cells may hold two frames each, so the general detection\'s 256 is not taken', two(jumpAt(128), 256) === true && two(jumpAt(128), 128) === false);
  check('8g a 256 px sheet: its cells hold one frame each, so a size found for it stands', two(sheet(SOURCES.wizard, 256, 8, 4), 256) === false);
  check('8h the Slicer does not take its general detection\'s size for an Animate sheet whose cells may hold two frames, and says it could not tell',
    /if \(isAnimateSheet && result\.width === result\.height && mayHoldTwoFrames\(imgData, result\.width\)\) \{\s*setSanityWarning\(\{\s*message: 'Auto-detect could not determine frame size\.',/.test(slicer));
}
{
  const g256 = sheet(SOURCES.wizard, 256, 8, 4);
  const read = typeof F.animateSlicerGeometry === 'function' ? F.animateSlicerGeometry : () => undefined;
  const a = read({ imageW: 1024, imageH: 512, pixels: g256 });
  check('8a no size handed over: the Slicer reads the pixels, 256 px, four by two, eight frames', a?.frameW === 256 && a?.frameH === 256 && a?.cols === 4 && a?.rows === 2 && a?.frames === 8, a);
  check('8b no size handed over and no pixels yet: nothing, so the Slicer loads the picture and reads it', read({ imageW: 1024, imageH: 512, pixels: null }) === null);
  const h = read({ imageW: 1024, imageH: 512, hintedFrameSize: 128, hintedFrameCount: 6, pixels: null });
  check('8c a size handed over: it is used, with its count, and the pixels are not needed', h?.frameW === 128 && h?.frames === 6, h);
  check('8d a size handed over wins over the pixels', read({ imageW: 1024, imageH: 512, hintedFrameSize: 128, pixels: g256 })?.frameW === 128);
  check('8e pixels that do not say it clearly: nothing, so the general detection runs', read({ imageW: 512, imageH: 256, pixels: blank(512, 256) }) === null);
}

// ── 9. Small figures play again (AUDIT 2026-12-29-307, GF2-L1 and GF2-L2; HQ -308) ──
// A figure shorter than half its cell, standing on its floor, leaves the top
// half of every cell empty: that half line reads clear, but it is no gap
// between two frames. A clear half line speaks for two frames only when art
// lies on both sides of it inside one cell (a Jump's does; a slime's does not).
{
  const put = (sh, x, y, rgba) => { if (x >= 0 && y >= 0 && x < sh.width && y < sh.height) sh.data.set(rgba, (y * sh.width + x) * 4); };
  // An oval of wf by hf of the cell, on the cell's floor or at its center (AUDIT's probe4 shapes, our own drawing).
  const blob = (sh, ox, oy, n, wf, hf, anchor, dx, dy) => {
    const hw = Math.max(1, Math.round((wf * n) / 2)), hh = Math.max(1, Math.round((hf * n) / 2));
    const cx = Math.round(n / 2) + dx, cy = (anchor === 'bottom' ? n - 1 - hh : Math.round(n / 2)) + dy;
    for (let y = -hh; y <= hh; y++) for (let x = -hw; x <= hw; x++) if ((x * x) / (hw * hw) + (y * y) / (hh * hh) <= 1) put(sh, ox + cx + x, oy + cy + y, [150, 90, 60, 255]);
  };
  const blobs = (count, cols, n, wf, hf, anchor) => {
    const sh = blank(cols * n, Math.ceil(count / cols) * n);
    for (let i = 0; i < count; i++) blob(sh, (i % cols) * n, Math.floor(i / cols) * n, n, wf, hf, anchor, (i % 3) - 1, anchor === 'bottom' ? 0 : i % 2);
    return sh;
  };
  const notRight = [];
  let nS = 0, floorS = 0;
  for (const [count, cols] of [[8, 4], [16, 4], [8, 8], [6, 3]]) for (const n of [64, 128, 256]) for (const [wf, hf] of [[0.4, 0.3], [0.5, 0.45], [0.6, 0.55], [0.3, 0.3]]) for (const anchor of ['bottom', 'center']) {
    const got = F.animateSheetFrameSize(blobs(count, cols, n, wf, hf, anchor));
    nS++;
    if (anchor === 'bottom') floorS++;
    if (got === null || got.frameSize !== n || got.frames !== count) notRight.push(`${count}/${cols} ${n}px ${wf}x${hf} ${anchor}: ${got ? `${got.frameSize}px x${got.frames}` : 'still'}`);
  }
  check(`9a AUDIT's small figures (a slime, a chick, a coin), ${nS} sheets, ${floorS} standing on their floor: every one plays at its own size and count`, nS === 96 && notRight.length === 0, notRight.slice(0, 8));
  // AUDIT's g128blob8: a creature 0.5 by 0.45 of its 128 px cell, on the floor, 8 frames in 4 columns.
  const g128blob8 = blank(512, 256);
  for (let i = 0; i < 8; i++) {
    const ox = (i % 4) * 128, oy = Math.floor(i / 4) * 128, hw = 32, hh = 29, cx = 64 + (i % 3) - 1, cy = 127 - hh;
    for (let y = -hh; y <= hh; y++) for (let x = -hw; x <= hw; x++) if ((x * x) / (hw * hw) + (y * y) / (hh * hh) <= 1) put(g128blob8, ox + cx + x, oy + cy + y, [60 + i * 20, 160, 90, 255]);
  }
  const b = F.animateSheetFrameSize(g128blob8);
  check('9b a small creature on the floor of each 128 px cell, 8 frames: 128 px, 8 frames, as production plays it today', b?.frameSize === 128 && b?.frames === 8, b);
  const two = typeof F.mayHoldTwoFrames === 'function' ? F.mayHoldTwoFrames : () => undefined;
  check('9c the same sheet in the Slicer: its general detection\'s 128 stands (one frame a cell, not two)', two(g128blob8, 128) === false);
  // Inside one cell, not along the whole line: bats hanging from the ceiling
  // and slimes on the floor in turn. Along each half line there is art above
  // (a bat) and below (a slime), but never in the same cell.
  const turns = blank(512, 256);
  for (let i = 0; i < 8; i++) {
    const ox = (i % 4) * 128, oy = Math.floor(i / 4) * 128, hw = 32, hh = 29, cx = 64 + (i % 3) - 1, cy = i % 2 === 0 ? 127 - hh : hh;
    for (let y = -hh; y <= hh; y++) for (let x = -hw; x <= hw; x++) if ((x * x) / (hw * hw) + (y * y) / (hh * hh) <= 1) put(turns, ox + cx + x, oy + cy + y, [90, 60, 150, 255]);
  }
  const t = F.animateSheetFrameSize(turns);
  check('9d art on both sides of a half line counts only inside one cell: bats on the ceiling and slimes on the floor in turn play at 128 px, 8 frames', t?.frameSize === 128 && t?.frames === 8, t);

  // GF2-L2: one sheet per guard of round 1 on which the half check does not
  // fire, so each guard answers on its own.
  // The empty-cell guard (REV-GFS-M1): a figure kept to the lower right quarter
  // of each 128 px cell, crossing the 64 px grid's half lines. At 64 px every
  // line reads clear and the half check finds no cell with art on both sides
  // of a clear half line; only the empty cells before the last say "not sure".
  const quarter = blank(512, 256);
  for (let i = 0; i < 8; i++) for (let y = 76; y <= 115; y++) for (let x = 76; x <= 115; x++) put(quarter, (i % 4) * 128 + x, Math.floor(i / 4) * 128 + y, [40, 120, 200, 255]);
  check('9e the empty-cell guard answers on its own: a figure in one quarter of each 128 px cell is "not sure", and the half check does not fire at 64 px',
    F.animateSheetFrameSize(quarter) === null && two(quarter, 64) === false, { got: F.animateSheetFrameSize(quarter), half: two(quarter, 64) });
  // The unsure guard: 16 frames of 64 px in 8 columns whose neighbours touch
  // across the 64 px lines in some rows and not others, so those lines read
  // neither cut nor clear. Not sure at 64 px means the still sheet, not the
  // next size: at 128 px no line is clear, and no half line is either.
  const touching = blank(512, 128);
  for (let i = 0; i < 16; i++) {
    const c = i % 8, r = Math.floor(i / 8), even = c % 2 === 0;
    const [x0, x1] = r === 0 ? (even ? [16, 63] : [0, 48]) : (even ? [40, 63] : [0, 23]);
    const [y0, y1] = r === 0 ? (even ? [10, 63] : [30, 63]) : (even ? [0, 50] : [0, 30]);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) put(touching, c * 64 + x, r * 64 + y, [200, 150, 40, 255]);
  }
  check('9f the unsure guard answers on its own: lines neither cut nor clear at 64 px give the still sheet, never 128 px, and the half check does not fire at 128 px',
    F.animateSheetFrameSize(touching) === null && two(touching, 128) === false, { got: F.animateSheetFrameSize(touching), half: two(touching, 128) });
  // The one-frame guard: one figure in the first of four 128 px cells. The
  // empty cells' half lines are clear, but no cell has art on both sides.
  const one = sheet(SOURCES.wizard, 128, 1, 4);
  check('9g the one-frame guard answers on its own: one figure in four cells is no animation, and the half check does not fire at 128 px',
    F.animateSheetFrameSize(one) === null && two(one, 128) === false, { got: F.animateSheetFrameSize(one), half: two(one, 128) });
  // REV 2026-12-29-315, REV-GSF-L1: two sheets that pin the check's two
  // halves REV's mutants left loose.
  // Column lines need art on both sides too: a torch on the left wall of
  // each 128 px cell leaves the column half line clear, with art on its left
  // only. It is one frame a cell.
  const torches = blank(512, 256);
  for (let i = 0; i < 8; i++) for (let y = 40; y <= 90; y++) for (let x = 10; x <= 50; x++) put(torches, (i % 4) * 128 + x, Math.floor(i / 4) * 128 + y, [230, 160, 40, 255]);
  const tt = F.animateSheetFrameSize(torches);
  check('9h a torch on the left wall of each 128 px cell plays at 128 px, 8 frames: a clear column half line with art on one side does not count', tt?.frameSize === 128 && tt?.frames === 8, tt);
  // Every cell along a half line is looked at, not only the first: 64 px
  // frames in pairs joined by a beam (so the column half lines of 128 px
  // cells are crossed), with the lower pair of the first 128 px cell in each
  // row empty. The first cell along each row half line has art on one side
  // only; the second has it on both, so 128 px may hold two frames a cell.
  const pairs = blank(256, 256);
  for (let i = 0; i < 16; i++) {
    if ([4, 5, 12, 13].includes(i)) continue;
    const c = i % 4, ox = c * 64, oy = Math.floor(i / 4) * 64;
    for (let y = 16; y < 48; y++) for (let x = 24; x < 40; x++) put(pairs, ox + x, oy + y, [200, 80, 40, 255]);
    const [x0, x1] = c % 2 === 0 ? [32, 64] : [0, 32];
    for (let y = 28; y < 36; y++) for (let x = x0; x < x1; x++) put(pairs, ox + x, oy + y, [200, 80, 40, 255]);
  }
  const pp = F.animateSheetFrameSize(pairs);
  check('9i every cell along a half line counts, not only the first: pairs of 64 px frames with the first pair\'s lower frames empty are never read at 128 px', pp === null || pp.frameSize === 64, pp);
}

// ── 10. Every action we sell, and a sheet that falls to crumbs (HQ 2026-12-29-330) ──
// George's Destroy sheet stood still: the half size of its true size is cut
// through the figure down and across, and one half line that only debris
// crosses, with crumbs below it and dust above it, read as clear. When most of
// the half size's lines each way are cut over a real length of art, it cannot
// be the true size, and one clear line does not outvote that. A Jump keeps its
// half lines clear at least one way; a sword or a beam that crosses a line in a
// few rows is no such cut. Drawn from the repository's own art.
{
  const putF = (sh, f, ox, oy, left, top) => {
    for (let y = 0; y < f.height; y++) for (let x = 0; x < f.width; x++) {
      const k = (y * f.width + x) * 4, X = ox + left + x, Y = oy + top + y;
      if (f.data[k + 3] >= 128 && X >= 0 && Y >= 0 && X < sh.width && Y < sh.height) sh.data.set(f.data.subarray(k, k + 4), (Y * sh.width + X) * 4);
    }
  };
  const crop = (f) => {
    let x0 = f.width, y0 = f.height, x1 = -1, y1 = -1;
    for (let y = 0; y < f.height; y++) for (let x = 0; x < f.width; x++) if (f.data[(y * f.width + x) * 4 + 3] >= 128) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const g = blank(x1 - x0 + 1, y1 - y0 + 1);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) g.data.set(f.data.subarray((y * f.width + x) * 4, (y * f.width + x) * 4 + 4), ((y - y0) * g.width + x - x0) * 4);
    return g;
  };
  const scaleTo = (f, w, h) => {
    const g = blank(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const k = (Math.floor((y * f.height) / h) * f.width + Math.floor((x * f.width) / w)) * 4; g.data.set(f.data.subarray(k, k + 4), (y * w + x) * 4); }
    return g;
  };
  const knight = cut(readPng('showcase/knight-sword-swing.png'), 64);
  const W0 = crop(SOURCES.wizard[0]);
  const stand = (n, hf) => { const h = Math.round(hf * n); return scaleTo(W0, Math.max(1, Math.round((W0.width * h) / W0.height)), h); };
  const sheetOf = (n, count, draw) => { const sh = blank(4 * n, Math.ceil(count / 4) * n); for (let i = 0; i < count; i++) draw(sh, (i % 4) * n, Math.floor(i / 4) * n, i, count); return sh; };
  // Destroy: whole for the first third, then blocks that fall and spread to a
  // heap of crumbs on the floor; with dust above the middle, or a speck that
  // crosses the middle line of the last cell by a few pixels (George's sheet).
  const destroy = (n, dust, tOf) => (sh, ox, oy, i, count) => {
    const f = stand(n, 0.75), left = Math.round((n - f.width) / 2), top = n - 2 - f.height, b = Math.max(2, Math.round(n / 16));
    const t = tOf ? tOf(i) : Math.max(0, (i - count / 3) / (count - 1 - count / 3));
    for (let by = 0; by < f.height; by += b) for (let bx = 0; bx < f.width; bx += b) {
      const blk = blank(Math.min(b, f.width - bx), Math.min(b, f.height - by));
      let any = false;
      for (let y = 0; y < blk.height; y++) for (let x = 0; x < blk.width; x++) { const k = ((by + y) * f.width + bx + x) * 4; if (f.data[k + 3] >= 128) { blk.data.set(f.data.subarray(k, k + 4), (y * blk.width + x) * 4); any = true; } }
      if (!any) continue;
      const fall = Math.round((t >= 1 ? 1 : t * (0.6 + (0.4 * ((bx + by) % 3)) / 2)) * (f.height - by - blk.height)), spread = Math.round(t * (bx - f.width / 2) * 0.6);
      putF(sh, blk, ox, oy, Math.max(0, Math.min(n - blk.width, left + bx + spread)), Math.min(n - 1 - blk.height, top + by + fall));
    }
    const speck = (w, h) => { const g = blank(w, h); for (let k = 0; k < g.data.length; k += 4) g.data.set([200, 190, 170, 255], k); return g; };
    const s = Math.max(1, Math.round(n / 64));
    if (t > 0.5 && dust !== 'none') for (const [k, y] of [Math.round(n * 0.2), Math.round(n * 0.35)].entries()) putF(sh, speck(s, s), ox, oy, Math.round(n * (0.3 + 0.35 * k)) + (i % 2), y);
    if (dust === 'crossing' && i === count - 1) putF(sh, speck(4, 2), ox, oy, Math.round(n * 0.7), n / 2 - 1);
  };
  const ACTIONS = {
    Walk: (n) => (sh, ox, oy, i) => putF(sh, resize(SOURCES.wizard[i % SOURCES.wizard.length], n), ox, oy, 0, 0),
    Idle: (n) => (sh, ox, oy, i) => { const f = stand(n, 0.8); putF(sh, f, ox, oy, Math.round((n - f.width) / 2), n - 2 - f.height - [0, 1, 2, 1][i % 4] * Math.max(1, Math.round(n / 64))); },
    Attack: (n) => (sh, ox, oy, i) => putF(sh, resize(knight[i % knight.length], n), ox, oy, 0, 0),
    Jump: (n) => (sh, ox, oy, i, count) => { const f = stand(n, 0.7); putF(sh, f, ox, oy, Math.round((n - f.width) / 2), n - 2 - f.height - Math.round(Math.sin((Math.PI * i) / (count - 1)) * 0.28 * n)); },
    Crouch: (n) => (sh, ox, oy, i, count) => { const f0 = stand(n, 0.8), f = scaleTo(W0, f0.width, Math.round((0.8 - 0.3 * Math.sin((Math.PI * i) / (count - 1))) * n)); putF(sh, f, ox, oy, Math.round((n - f.width) / 2), n - 2 - f.height); },
    Destroy: (n) => destroy(n, 'none'),
    'Destroy with dust': (n) => destroy(n, 'dust'),
  };
  const wrongA = [], playsA = {}, ofA = {};
  for (const [name, mk] of Object.entries(ACTIONS)) for (const n of [64, 96, 128, 160, 256]) for (const count of [8, 12, 16]) {
    const got = F.animateSheetFrameSize(sheetOf(n, count, mk(n)));
    ofA[name] = (ofA[name] ?? 0) + 1;
    if (got !== null && (got.frameSize !== n || got.frames !== count)) wrongA.push(`${name} ${n}px x${count}: ${got.frameSize}px x${got.frames}`);
    else if (got !== null) playsA[name] = (playsA[name] ?? 0) + 1;
  }
  check(`10a every action we sell (Walk, Idle, Attack, Jump, Crouch, Destroy), from our own art, at 64 to 256 px and 8, 12 and 16 frames: none at a wrong size (plays: ${JSON.stringify(playsA)})`, wrongA.length === 0, wrongA.slice(0, 8));
  check('10b Walk, Idle and Crouch play at every size and count; a Jump at most sizes (a short sheet of small frames stands still)', playsA.Walk === 15 && playsA.Idle === 15 && playsA.Crouch === 15 && (playsA.Jump ?? 0) >= 13, playsA);
  check('10c Destroy, falling to crumbs, plays at every size and count; with dust above the middle, at all but one', playsA.Destroy === 15 && (playsA['Destroy with dust'] ?? 0) >= 14, playsA);
  // Whole in the first row, falling in the second, crumbs on the floor in the third.
  const crossing = F.animateSheetFrameSize(sheetOf(256, 12, destroy(256, 'crossing', (i) => [0, 0.5, 1][Math.floor(i / 4)])));
  check('10d George\'s case: 12 frames of 256 px falling to crumbs, a speck crossing the middle line of the last cell by four pixels, dust above it: 256 px, 12 frames', crossing?.frameSize === 256 && crossing?.frames === 12, crossing);
  // The other side: a few rows of art across a half line are no cut. A Jump
  // with a sword reaching into the next frame, in one row or in every row,
  // keeps the still sheet; it is never read at twice its size.
  const put1 = (sh, x, y, rgba) => { if (x >= 0 && y >= 0 && x < sh.width && y < sh.height) sh.data.set(rgba, (y * sh.width + x) * 4); };
  const swordJump = (n, rows) => {
    const sh = blank(4 * n, 4 * n), lift = [0, 0, 0, 0, 0.2, 0.2, 0.2, 0.2, 0.1, 0.1, 0.05, 0.05, 0, 0, 0, 0];
    for (let i = 0; i < 16; i++) {
      const ox = (i % 4) * n, oy = Math.floor(i / 4) * n, t = Math.round((0.2 - lift[i]) * n), bt = Math.round((1 - lift[i]) * n) - 1, hw = Math.round(0.2 * n), cx = Math.round(n / 2);
      for (let y = t; y <= bt; y++) for (let x = cx - hw; x <= cx + hw; x++) put1(sh, ox + x, oy + y, [120, 140, 160, 255]);
    }
    for (const r of rows) for (let y = Math.round(n * 0.45); y < Math.round(n * 0.45) + Math.max(2, Math.round(n / 16)); y++) for (let x = Math.round(n * 0.6); x < Math.round(n * 1.4); x++) put1(sh, x, r * n + y, [220, 220, 230, 255]);
    return sh;
  };
  const sw = [];
  for (const n of [32, 64, 128]) for (const rows of [[0], [0, 1, 2, 3]]) { const g = F.animateSheetFrameSize(swordJump(n, rows)); if (g !== null && g.frameSize !== n) sw.push(`${n}px rows ${rows.join(',')}: ${g.frameSize}px x${g.frames}`); }
  check('10e a Jump with a sword reaching into the next frame, in one row or in every row: never read at twice its size', sw.length === 0, sw);
  // The rule's three parts, each with a sheet of its own.
  const rect = (sh, x0, y0, x1, y1) => { for (let y = Math.round(y0); y < Math.round(y1); y++) for (let x = Math.round(x0); x < Math.round(x1); x++) put1(sh, x, y, [90, 120, 200, 255]); };
  const capes = [], halves = [], thin = [];
  for (const n of [32, 64, 128]) {
    // Half the lines each way, not one: a Jump in eight columns (heads in the
    // second row touch the first row's floor) with a cape from one frame into
    // the next in one column pair. One of four column half lines is cut.
    const a = blank(8 * n, 2 * n);
    for (let i = 0; i < 16; i++) { const ox = (i % 8) * n, oy = Math.floor(i / 8) * n, r = Math.floor(i / 8); rect(a, ox + 0.35 * n, oy + (r === 0 ? 0.25 : 0) * n, ox + 0.65 * n, oy + (r === 0 ? 1 : 0.75) * n); }
    for (const r of [0, 1]) rect(a, 0.6 * n, r * n + 0.1 * n, 1.4 * n, r * n + 0.9 * n);
    const ga = F.animateSheetFrameSize(a);
    if (ga !== null && ga.frameSize !== n) capes.push(`${n}px: ${ga.frameSize}px x${ga.frames}`);
    // Only cuts count: of four column half lines one is cut, two are neither
    // cut nor clear (neighbours touch in some rows), one is clear.
    const b = blank(8 * n, 4 * n);
    for (let i = 0; i < 32; i++) { const ox = (i % 8) * n, oy = Math.floor(i / 8) * n; rect(b, ox + 0.4 * n, oy + 0.3 * n, ox + 0.6 * n, oy + 0.7 * n); }
    for (let r = 0; r < 4; r++) {
      rect(b, 0.6 * n, r * n + 0.2 * n, 1.4 * n, r * n + 0.8 * n);
      for (const c of [2, 4]) { rect(b, c * n + 0.6 * n, r * n + 0.2 * n, (c + 1) * n, r * n + 0.8 * n); rect(b, (c + 1) * n, r * n + 0.5 * n, (c + 1) * n + 0.4 * n, r * n + 0.8 * n); }
    }
    for (let c = 0; c < 8; c++) { const ox = c * n; rect(b, ox + 0.45 * n, 0.6 * n, ox + 0.55 * n, 1.4 * n); rect(b, ox + 0.2 * n, 2.6 * n, ox + 0.8 * n, 3 * n); if (c % 2 === 0) rect(b, ox + 0.2 * n, 3 * n, ox + 0.8 * n, 3.4 * n); }
    const gb = F.animateSheetFrameSize(b);
    if (gb !== null && gb.frameSize !== n) halves.push(`${n}px: ${gb.frameSize}px x${gb.frames}`);
  }
  for (const n of [64, 128, 256]) {
    // A cut with art along a quarter of the size counts: a thin figure across
    // the middle of its cells, then crumbs on the floor with dust above them.
    const c = blank(4 * n, 2 * n);
    for (let k = 0; k < 4; k++) {
      const ox = k * n;
      rect(c, ox + 0.45 * n, 0.3 * n, ox + 0.55 * n, 0.7 * n);
      rect(c, ox + 0.3 * n, 1.95 * n, ox + 0.7 * n, 1.95 * n + 2);
      rect(c, ox + 0.25 * n, 1.2 * n, ox + 0.25 * n + 2, 1.2 * n + 2); rect(c, ox + 0.7 * n, 1.3 * n, ox + 0.7 * n + 2, 1.3 * n + 2);
    }
    const gc = F.animateSheetFrameSize(c);
    if (!(gc?.frameSize === n && gc?.frames === 8)) thin.push(`${n}px: ${gc ? `${gc.frameSize}px x${gc.frames}` : 'still'}`);
  }
  check('10f half the half lines each way must be cut, not one: a Jump in eight columns with a cape into the next frame in one column pair is never read at twice its size', capes.length === 0, capes);
  check('10g only cuts count: half lines where neighbours touch in some rows are no cuts, so such a sheet is never read at twice its size', halves.length === 0, halves);
  check('10h a cut with art along a quarter of the size counts: a thin figure across the middle of its cells, then crumbs with dust above, plays at its own size', thin.length === 0, thin);
}

console.log(`\n${failed} failed`);
process.exit(failed ? 1 : 0);
