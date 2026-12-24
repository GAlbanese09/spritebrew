// The sheet check's "barely moves" (src/lib/motionCheck.ts; plan
// build/sheet-check-plan.md section 5). On the repo's own strips only, with
// stills and bobs made from copies of their frames. Run: node scripts/motion-check-test.mjs
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.motion-check-test');
await build({
  entryPoints: { motion: path.join(ROOT, 'src/lib/motionCheck.ts'), words: path.join(ROOT, 'src/lib/sheetCheckWords.ts') },
  bundle: true, format: 'esm', platform: 'node', outdir: OUT, outExtension: { '.js': '.mjs' }, logLevel: 'silent',
  tsconfig: path.join(ROOT, 'tsconfig.json'),
});
const M = await import(pathToFileURL(path.join(OUT, 'motion.mjs')).href);
const Wd = (await import(pathToFileURL(path.join(OUT, 'words.mjs')).href)).SHEET_CHECK_WORDS;
const src = fs.readFileSync(path.join(ROOT, 'src/lib/motionCheck.ts'), 'utf8');

let failed = 0;
function check(name, ok, note) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || note === undefined ? '' : ` (${JSON.stringify(note).slice(0, 300)})`}`);
  if (!ok) failed++;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Decodes an 8-bit RGBA, non-interlaced PNG (the repo's strips are), as
 *  BUILD's result-check-test does. */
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
function cut(img, cols, rows) {
  const fw = img.width / cols, fh = img.height / rows, frames = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const d = new Uint8ClampedArray(fw * fh * 4);
    for (let y = 0; y < fh; y++) d.set(img.data.subarray(((r * fh + y) * img.width + c * fw) * 4, ((r * fh + y) * img.width + c * fw + fw) * 4), y * fw * 4);
    frames.push({ width: fw, height: fh, data: d });
  }
  return frames;
}
const clone = (f) => ({ width: f.width, height: f.height, data: new Uint8ClampedArray(f.data) });
/** The frame moved down by `dy` px (rows off the bottom are lost). */
function down(f, dy) {
  const g = { width: f.width, height: f.height, data: new Uint8ClampedArray(f.data.length) };
  for (let y = 0; y + dy < f.height; y++) g.data.set(f.data.subarray(y * f.width * 4, (y + 1) * f.width * 4), (y + dy) * f.width * 4);
  return g;
}
/** The frame with every figure pixel in rows y0..y1 recolored. */
function recolor(f, y0, y1, rgb) {
  const g = clone(f);
  for (let y = y0; y <= y1; y++) for (let x = 0; x < f.width; x++) {
    const i = (y * f.width + x) * 4;
    if (g.data[i + 3] >= 128) { g.data[i] = rgb[0]; g.data[i + 1] = rgb[1]; g.data[i + 2] = rgb[2]; }
  }
  return g;
}
/** The figure's box. */
function box(f) {
  let y0 = f.height, y1 = -1;
  for (let y = 0; y < f.height; y++) for (let x = 0; x < f.width; x++) if (f.data[(y * f.width + x) * 4 + 3] >= 128) { if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return { y0, y1 };
}

// The repo's own strips, with what the private harness's Python probe measured (largest change from frame 1).
const STRIPS = [
  ['hero wizard walk', 'public/hero-wizard-walk.png', 4, 4, 'walk', 0.770],
  ['wizard side walk', 'showcase/wizard-side-walk.png', 4, 4, 'walk', 0.575],
  ['4-angle walking', 'public/style-examples/anim-4angle-walking-1.png', 4, 4, 'walk', 0.840],
  ['anim any, a sword with slash arcs', 'public/style-examples/anim-any-1.png', 4, 4, 'attack', 0.909],
];
const strips = STRIPS.map(([name, file, c, r, type, probe]) => ({ name, frames: cut(readPng(file), c, r), type, probe }));

// ── 1. The rule as pinned ──
check('1a: MOTION is the first guess, frozen: 1 px shift, near 48, alpha 128, background 24, under 0.2, 3 frames, 4194304 pixels',
  same({ ...M.MOTION }, { shift: 1, near: 48, figureAlpha: 128, backgroundNear: 24, barelyBelow: 0.2, minFrames: 3, maxPixels: 4194304 }));
check('1b: only types meant to move are checked: walk, run, attack, jump, destroy, death', same(M.MOVING_TYPES, ['walk', 'run', 'attack', 'jump', 'destroy', 'death']));
check('1c: an Animate action becomes the sheet\'s type; a type id is kept',
  same(['any_animation_walking', 'walking', 'any_animation_destroy', 'idle', 'subtle_motion', 'custom_action', 'any_animation_crouch', 'run', null].map(M.motionTypeOf), ['walk', 'walk', 'destroy', 'idle', 'subtle', 'custom', 'crouch', 'run', null]));
check('1d: the library imports nothing (the card and the grid both use it)', !/^\s*import\s/m.test(src));

// ── 2. Quiet on every good strip of ours ──
for (const s of strips) {
  const r = M.barelyMoves({ frames: s.frames, type: s.type });
  check(`2a: ${s.name} (${s.type}): checked and quiet, its motion as the probe measured (${s.probe})`,
    r.checked && !r.flagged && Math.abs(r.measure.largest - s.probe) < 0.01 && r.measure.reference === 0 && r.measure.fromFirst[0] === 0,
    r.checked ? r.measure.largest : r);
}
const lowest = Math.min(...strips.map((s) => M.measureMotion(s.frames).largest));
check('2b: the lowest good strip here sits at least twice the line', lowest >= 2 * M.MOTION.barelyBelow, lowest);
for (const type of ['idle', 'subtle', 'crouch', 'custom', 'all', 'cast', 'hurt', null, 'any_animation_idle', 'any_animation_subtle_motion', 'any_animation_custom_action']) {
  const r = M.barelyMoves({ frames: strips[0].frames, type });
  check(`2c: a row of type ${type} is never checked`, !r.checked && r.why === 'type', r);
}

// ── 3. Stills and small changes, made from our frames ──
const f0 = strips[0].frames[0];
const { y0, y1 } = box(f0);
const still = Array.from({ length: 8 }, () => clone(f0));
const bob = Array.from({ length: 8 }, (_, i) => (i % 2 ? down(f0, 1) : clone(f0)));
const r3a = M.barelyMoves({ frames: still, type: 'walk' });
check('3a: a Walk that is one frame eight times is flagged, at 0', r3a.checked && r3a.flagged && r3a.measure.largest === 0, r3a);
const r3b = M.barelyMoves({ frames: bob, type: 'any_animation_walking' });
check('3b: a 1 px bob is no motion: flagged, at 0, by the card\'s action name too', r3b.checked && r3b.flagged && r3b.measure.largest === 0, r3b);
const small = still.map((f, i) => (i === 3 || i === 4 ? recolor(f, y1 - 2, y1, [10, 250, 10]) : f));
const r3c = M.barelyMoves({ frames: small, type: 'destroy' });
check('3c: a wobble (3 rows of the figure changed in two frames) is still barely moving', r3c.checked && r3c.flagged && r3c.measure.largest > 0 && r3c.measure.largest < 0.2, r3c.checked ? r3c.measure.largest : r3c);
const half = Math.floor((y0 + y1) / 2);
const big = still.map((f, i) => (i % 2 ? recolor(f, half, y1, [10, 250, 10]) : f));
const r3d = M.barelyMoves({ frames: big, type: 'walk' });
check('3d: half the figure changing is motion: quiet', r3d.checked && !r3d.flagged && r3d.measure.largest >= 0.2, r3d.checked ? r3d.measure.largest : r3d);
const r3e = M.barelyMoves({ frames: still.map((f, i) => (i % 2 ? down(f, 3) : f)), type: 'jump' });
check('3e: the whole figure 3 px up and down is past the 1 px shift: it counts as change', r3e.checked && r3e.measure.largest > 0, r3e.checked ? r3e.measure.largest : r3e);

// ── 4. An opaque background, empty frames, and what says nothing ──
const onBg = (f, rgb) => { const g = clone(f); for (let i = 0; i < g.data.length; i += 4) if (g.data[i + 3] < 128) { g.data[i] = rgb[0]; g.data[i + 1] = rgb[1]; g.data[i + 2] = rgb[2]; g.data[i + 3] = 255; } return g; };
const BG = [255, 0, 255];
const walkOnBg = strips[0].frames.map((f) => onBg(f, BG));
const r4a = M.barelyMoves({ frames: walkOnBg, type: 'walk', background: BG });
const r4b = M.barelyMoves({ frames: still.map((f) => onBg(f, BG)), type: 'walk', background: BG });
check('4a: on an opaque background named as background, the walk is the same motion, and a still is flagged',
  r4a.checked && !r4a.flagged && Math.abs(r4a.measure.largest - M.measureMotion(strips[0].frames).largest) < 0.001 && r4b.checked && r4b.flagged, [r4a.checked && r4a.measure.largest, r4b.checked && r4b.flagged]);
const empty = { width: f0.width, height: f0.height, data: new Uint8ClampedArray(f0.data.length) };
const r4c = M.barelyMoves({ frames: [empty, ...still.slice(0, 3), empty], type: 'walk' });
check('4c: frames with no figure are left out, and frame 1 is the first that has one', r4c.checked && r4c.measure.reference === 1 && r4c.measure.fromFirst[0] === null && r4c.measure.fromFirst[4] === null && r4c.flagged, r4c);
check('4d: fewer than 3 frames with a figure say nothing', M.barelyMoves({ frames: [still[0], still[1], empty], type: 'walk' }).why === 'too-few' && M.barelyMoves({ frames: [], type: 'walk' }).why === 'too-few');
const huge = { width: 1024, height: 1024, data: new Uint8ClampedArray(4) };
check('4e: frames past 4194304 pixels together say nothing', M.barelyMoves({ frames: [huge, huge, huge, huge, huge], type: 'walk' }).why === 'too-big');
const odd = { width: f0.width + 1, height: f0.height, data: new Uint8ClampedArray((f0.width + 1) * f0.height * 4) };
check('4f: frames of different sizes say nothing', M.barelyMoves({ frames: [still[0], still[1], odd], type: 'walk' }).why === 'too-few');

// ── 5. Words (DESIGN, design/sheet-check-words.md, e4d7d46a) ──
check('5a: the line, the short name, the button and the heading are DESIGN\'s',
  Wd.barelyMoves('walk') === 'This walk hardly changes from frame to frame, so it may not read as a walk in your game.'
  && Wd.barelyMovesShort === 'barely moves' && Wd.button === 'Check this sheet' && Wd.heading(0) === 'Nothing flagged' && Wd.heading(1) === '1 to look at' && Wd.heading(3) === '3 to look at'
  && Wd.showFlaggedOnly === 'Show flagged only' && Wd.notAProblem === 'Not a problem' && Wd.heightLabel === 'Height limit' && Wd.heightUnit === 'px'
  && Wd.heightHint === 'Frames taller than this are flagged. Leave it empty for no limit.');

// ── 6. Speed and hygiene ──
const t0 = performance.now();
for (const s of strips) M.measureMotion(s.frames);
const ms = performance.now() - t0;
console.log(`  speed: the four strips (16 frames each, up to 64 px) in ${ms.toFixed(0)} ms`);
const big16 = Array.from({ length: 16 }, (_, i) => { const g = { width: 256, height: 256, data: new Uint8ClampedArray(256 * 256 * 4) }; for (let p = 0; p < 256 * 256; p++) if ((p % 256) > 64 + i && (p % 256) < 192 && p > 256 * 40 && p < 256 * 220) { g.data[p * 4] = 200; g.data[p * 4 + 3] = 255; } return g; });
const t1 = performance.now(); M.measureMotion(big16); const ms2 = performance.now() - t1;
check('6a: 16 frames of 256 px in under 1.5 s in Node', ms2 < 1500, ms2);
console.log(`  speed: 16 frames of 256 px in ${ms2.toFixed(0)} ms`);
const dash = String.fromCharCode(0x2014);
check('6b: no em dash in the new files', ['src/lib/motionCheck.ts', 'src/lib/sheetCheckWords.ts', 'scripts/motion-check-test.mjs'].every((f) => !fs.readFileSync(path.join(ROOT, f), 'utf8').includes(dash)));

console.log(failed === 0 ? 'all passed' : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
