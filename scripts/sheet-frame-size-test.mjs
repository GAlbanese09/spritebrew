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
check('6d the Slicer reads the pixels when no size is handed over', /animateSheetFrameSize\(/.test(slicer));
check('6e the flip guesses nothing: no size, no boxes', !/\?\? *\w*[Gg]uess/.test(mirror) && /if \(!hinted\) return null;/.test(mirror));
// REV-GFS-L1: a read made before this device's history arrived is not kept
// once it arrives: the card reads again with it, and the answers are kept by
// picture and history together.
check('6f the card reads again when the history arrives (the read follows the loaded picture and the history)',
  /useEffect\(\(\) => \{\s*if \(entry\.mode !== 'animate' \|\| !loaded \|\| loaded\.src !== imageUrl\) return;[\s\S]{0,400}?\}, \[entry\.mode, imageUrl, loaded, known\]\);/.test(gallery));
check('6g the kept answers are keyed by picture and history together', /const key = `\$\{src\}\|\$\{known\?\.frameSize \?\? ''\}\|\$\{known\?\.frameCount \?\? ''\}`;/.test(gallery));
check('6h American spelling in the library', !/colour/i.test(src('src/lib/sheetFrameSize.ts')));

console.log(`\n${failed} failed`);
process.exit(failed ? 1 : 0);
