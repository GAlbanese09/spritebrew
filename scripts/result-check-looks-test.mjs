// scripts/result-check-looks-test.mjs
//
// Offline tests for the result check's three look checks (HQ 2026-12-29-404
// item 2, -407; DESIGN 2026-12-29-405; research/checking-frames-by-code-
// 2026-12-29.md): a color that vanishes or appears, the feet, size or middle
// drifting in a loop that stays in place, and one odd frame; their words,
// places, marks and "Not a problem" on the Animate card. Run from the repo
// root: `node scripts/result-check-looks-test.mjs`.
//
// 1. The library (src/lib/resultCheck.ts): a made-up walker drawn here, with
//    faults painted on copies, and the repo's own strips (public/,
//    showcase/). No customer's or partner's picture is used.
// 2. The card's side (src/lib/resultCheckCard.ts): which checks run for
//    each action, DESIGN's words, the lines and marks on the strip as it
//    stands, and "Not a problem" until the check names another frame.
// 3. Source pins: the hook runs the checks with the card's gates, the block
//    shows each line with its swatch and its own "Not a problem", and no
//    fix button.
// 4. CHK-L1 (AUDIT ship-6-checks-r1; HQ 2026-12-30-019): the look checks in
//    slices, with the page given its turns by the Lows' helper, the same
//    findings as in one go, stopped when the result goes; the leftover
//    lines first.
//
// Writes only its esbuild bundles, to local/.result-check-looks-test
// (gitignored), and prints only case names and pass or fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.result-check-looks-test');
await build({
  entryPoints: { rc: path.join(ROOT, 'src/lib/resultCheck.ts'), card: path.join(ROOT, 'src/lib/resultCheckCard.ts') },
  bundle: true, platform: 'node', format: 'esm', outdir: OUT, logLevel: 'silent',
  tsconfig: path.join(ROOT, 'tsconfig.json'), outExtension: { '.js': '.mjs' },
});
const rc = await import(pathToFileURL(path.join(OUT, 'rc.mjs')).href);
const c = await import(pathToFileURL(path.join(OUT, 'card.mjs')).href);

let failed = 0;
function check(name, ok, note) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || note === undefined ? '' : ` (${JSON.stringify(note).slice(0, 300)})`}`);
  if (!ok) failed++;
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const stripComments = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

// ── A made-up walker ──

const W = 48, H = 48;
const BODY = [48, 80, 160], SKIN = [224, 176, 144], GLOVE = [0x3a, 0x6e, 0xa5], GLOVE2 = [0x3c, 0x70, 0xa8], TRIM = [208, 160, 32], BOOT = [60, 40, 30];
const blank = () => ({ width: W, height: H, data: new Uint8ClampedArray(W * H * 4) });
function rect(f, x0, y0, x1, y1, rgb) {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if (x < 0 || y < 0 || x >= f.width || y >= f.height) continue;
    const i = (y * f.width + x) * 4;
    f.data[i] = rgb[0]; f.data[i + 1] = rgb[1]; f.data[i + 2] = rgb[2]; f.data[i + 3] = 255;
  }
}
/** One frame of the walk: legs swap, the arm and its glove swing a pixel,
 *  the feet stay on row 45. */
function walker(phase, { glove = true, gloveShade2 = false, trim = true } = {}) {
  const f = blank();
  rect(f, 20, 4, 27, 11, SKIN);
  rect(f, 18, 12, 29, 37, BODY);
  if (trim) rect(f, 18, 36, 29, 37, TRIM);
  const lift = phase % 2;
  rect(f, 19, 38, 22, 45 - lift, BODY);
  rect(f, 25, 38, 28, 45 - (1 - lift), BODY);
  rect(f, 19, 44 - lift, 22, 45 - lift, BOOT);
  rect(f, 25, 44 - (1 - lift), 28, 45 - (1 - lift), BOOT);
  const swing = phase % 4 < 2 ? 0 : 1;
  rect(f, 30, 14 + swing, 31, 23 + swing, BODY);
  if (glove) {
    rect(f, 30, 24 + swing, 32, 27 + swing, GLOVE);
    if (gloveShade2) rect(f, 30, 27 + swing, 32, 27 + swing, GLOVE2);
  } else rect(f, 30, 24 + swing, 32, 27 + swing, SKIN);
  return f;
}
const walk = (n = 8, opts) => Array.from({ length: n }, (_, i) => walker(i, opts));
const clone = (f) => ({ width: f.width, height: f.height, data: new Uint8ClampedArray(f.data) });
function shift(f, dx, dy) {
  const g = blank();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const sx = x - dx, sy = y - dy;
    if (sx < 0 || sy < 0 || sx >= W || sy >= H) continue;
    g.data.set(f.data.subarray((sy * W + sx) * 4, (sy * W + sx) * 4 + 4), (y * W + x) * 4);
  }
  return g;
}
/** The figure squeezed in height to k, its feet kept on their row. */
function squeeze(f, k, feet = 45) {
  const g = blank();
  for (let y = 0; y < H; y++) {
    const sy = Math.round(feet - (feet - y) / k);
    if (sy < 0 || sy >= H) continue;
    for (let x = 0; x < W; x++) g.data.set(f.data.subarray((sy * W + x) * 4, (sy * W + x) * 4 + 4), (y * W + x) * 4);
  }
  return g;
}
function flipX(f) {
  const g = blank();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) g.data.set(f.data.subarray((y * W + (W - 1 - x)) * 4, (y * W + (W - 1 - x)) * 4 + 4), (y * W + x) * 4);
  return g;
}
const paint = (f, rgb, x0, y0, x1, y1) => { const g = clone(f); rect(g, x0, y0, x1, y1, rgb); return g; };
const recolor = (f, from, to) => {
  const g = clone(f);
  for (let i = 0; i < g.data.length; i += 4) if (g.data[i + 3] && g.data[i] === from[0] && g.data[i + 1] === from[1] && g.data[i + 2] === from[2]) { g.data[i] = to[0]; g.data[i + 1] = to[1]; g.data[i + 2] = to[2]; }
  return g;
};
const erase = (f, rgb) => { const g = clone(f); for (let i = 0; i < g.data.length; i += 4) if (g.data[i] === rgb[0] && g.data[i + 1] === rgb[1] && g.data[i + 2] === rgb[2]) g.data[i + 3] = 0; return g; };
const withFrame = (frames, i, f) => frames.map((x, j) => (j === i ? f : x));
const ALL = { vanish: true, appear: true, drift: true, sideways: true, odd: true, loops: true };
const looks = (frames, on = ALL, extra = {}) => rc.checkLooks({ frames, ...on, ...extra });
const NONE = { vanish: null, appear: null, drift: null, odd: null };

// ── 1. The library ──

check('1a: the made-up walk is quiet with every check on', eq(looks(walk()), NONE), looks(walk()));
check('1b: the glove erased in frame 5 names frame 5 and the glove\'s color',
  eq(looks(withFrame(walk(), 4, erase(walker(4), GLOVE))).vanish, { frame: 4, color: '#3A6EA5' }));
check('1c: the glove drawn as skin in frame 5 (George\'s case) names frame 5 too',
  eq(looks(withFrame(walk(), 4, recolor(walker(4), GLOVE, SKIN))).vanish, { frame: 4, color: '#3A6EA5' }));
{
  const hid = walk().map((f, i) => (i >= 3 && i <= 5 ? walker(i, { glove: false }) : f));
  check('1d: a color gone for three frames in a row is a change, not one frame: nothing (each named frame needs both neighbors to hold 75% of the usual amount)', looks(hid).vanish === null);
  const fade = walk().map((f, i) => (i === 3 || i === 5 ? paint(walker(i), BODY, 30, 24, 32, 26) : i === 4 ? erase(walker(i), GLOVE) : f));
  check('1e: a glove that shrinks into a frame and grows out of it (an arm going behind the body) is not named', looks(fade).vanish === null);
}
{
  const tiny = walk().map((f) => paint(f, [250, 250, 250], 22, 7, 22, 7));
  const gone = withFrame(tiny, 4, paint(tiny[4], SKIN, 22, 7, 22, 7));
  check('1f: a color under 1% of the figure (a 1 px eye) is never named when it goes', eq(looks(tiny), NONE) && looks(gone).vanish === null);
}
{
  const two = walk(8, { gloveShade2: true });
  check('1g: near shades count as one color (within 24): the glove in two shades erased names it once; one shade alone is too little to name',
    eq(looks(two), NONE) && looks(withFrame(two, 4, erase(erase(two[4], GLOVE), GLOVE2))).vanish?.frame === 4
    && looks(withFrame(two, 4, erase(two[4], GLOVE2))).vanish === null);
}
{
  const big = withFrame(walk(), 2, paint(walker(2), [30, 230, 60], 20, 16, 27, 19));
  const small = withFrame(walk(), 2, paint(walker(2), [30, 230, 60], 20, 16, 23, 17));
  const twice = walk().map((f, i) => (i === 2 || i === 3 ? paint(f, [30, 230, 60], 20, 16, 27, 19) : f));
  const pink = withFrame(walk(), 2, paint(walker(2), [255, 0, 255], 20, 16, 27, 19));
  check('1h: a new color over 2% of one frame names that frame and the color; 8 px (under 2%) is not named; the same color in two frames in a row is not one frame\'s',
    eq(looks(big).appear, { frame: 2, color: '#1EE63C' }) && looks(small).appear === null && looks(twice).appear === null);
  check('1h2: the fill\'s pink is never the extra color: it is the leftover check\'s, with its own line and Clean', looks(pink).appear === null);
}
{
  const up = withFrame(walk(), 5, shift(walker(5), 0, -3));
  check('1i: a frame standing 3 px higher names it, for the feet', eq(looks(up).drift, { frame: 5, cause: 'feet' }));
  const short = withFrame(walk(), 5, squeeze(walker(5), 0.85));
  check('1j: a frame 15% shorter, feet kept, names it for its size', eq(looks(short).drift, { frame: 5, cause: 'size' }));
  const side = withFrame(walk(), 5, shift(walker(5), 4, 0));
  check('1k: a frame 4 px to one side names it for sideways, and only with sideways on',
    eq(looks(side).drift, { frame: 5, cause: 'sideways' }) && looks(side, { ...ALL, sideways: false }).drift === null);
  const both = withFrame(walk(), 5, shift(squeeze(walker(5), 0.8), 0, -3));
  check('1l: feet and size failing on one frame: the feet line, first in DESIGN\'s order', eq(looks(both).drift, { frame: 5, cause: 'feet' }));
  const bob = walk().map((f, i) => shift(f, 0, -[0, 0, 1, 2, 3, 2, 1, 0][i]));
  check('1m: a slow bob over several frames is not one frame: nothing', looks(bob).drift === null);
  const seam = walk().map((f, i) => (i === 0 || i === 7 ? shift(f, 0, -3) : f));
  check('1m2: in a loop the last frame is the first one\'s neighbor: two frames raised across the seam are a change, not one frame', looks(seam).drift === null
    && eq(looks(seam, { ...ALL, loops: false }).drift?.cause, 'feet'));
  const speck = walk().map((f) => f);
  speck[3] = paint(walker(3), [200, 200, 200], 10, 47, 10, 47);
  check('1n: a 1 px speck below the feet is not the feet', looks(speck).drift === null);
  check('1o: drift only with drift on: the same frame 3 px higher says nothing with drift and sideways off', looks(up, { ...ALL, drift: false, sideways: false }).drift === null);
}
{
  const other = paint(paint(flipX(walker(4)), [200, 40, 40], 14, 12, 26, 30), [240, 220, 60], 18, 4, 26, 11);
  const odd = withFrame(walk(), 4, other);
  check('1p: a frame swapped for another drawing names it as the odd one', eq(looks(odd).odd, { frame: 4 }), looks(odd));
  check('1q: the first frame of a strip that does not loop has one neighbor: never the odd one', looks(withFrame(walk(), 0, other), { ...ALL, loops: false }).odd === null
    && eq(looks(withFrame(walk(), 0, other)).odd, { frame: 0 }));
  check('1r: under 6 frames there is no odd frame (in a short loop every frame is far from its neighbors)', looks(withFrame(walk(5), 2, other)).odd === null);
}
{
  const two = withFrame(withFrame(walk(), 2, erase(walker(2), TRIM)), 5, erase(walker(5), GLOVE));
  check('1s: two colors gone in two frames: the line names the worst, the larger loss (the 24 px trim over the 12 px glove)', looks(two).vanish?.frame === 2 && looks(two).vanish?.color === '#D0A020');
}
check('1t: under 4 frames with a figure, nothing; an empty frame is skipped, not a frame that lost every color',
  eq(looks(withFrame(walk(3), 1, erase(walker(1), GLOVE))), NONE) && eq(looks(withFrame(walk(), 3, blank())), NONE));
check('1u: every check is off unless asked for', eq(rc.checkLooks({ frames: withFrame(walk(), 4, shift(erase(walker(4), GLOVE), 0, -3)) }), NONE));
{
  const bg = [20, 120, 40];
  const onBg = (f) => { const g = clone(f); for (let i = 0; i < g.data.length; i += 4) if (!g.data[i + 3]) { g.data[i] = bg[0]; g.data[i + 1] = bg[1]; g.data[i + 2] = bg[2]; g.data[i + 3] = 255; } return g; };
  const frames = walk().map(onBg);
  check('1v: on an opaque background the walk is quiet, and the glove gone to the background color is named',
    eq(rc.checkLooks({ frames, background: bg, ...ALL }), NONE)
    && rc.checkLooks({ frames: withFrame(frames, 4, recolor(frames[4], GLOVE, bg)), background: bg, ...ALL }).vanish?.frame === 4);
}
{
  const many = walk().map(() => { const g = { width: 160, height: 160, data: new Uint8ClampedArray(160 * 160 * 4) }; for (let p = 0; p < 160 * 160; p++) { g.data[p * 4] = p & 255; g.data[p * 4 + 1] = (p >> 8) & 255; g.data[p * 4 + 2] = (p * 5) & 255; g.data[p * 4 + 3] = 255; } return g; });
  check('1w: frames with more than 16384 colors together are not pixel art: nothing is said', rc.lookMeasures({ frames: many }).notPixelArt === true && eq(looks(many), NONE));
}
{
  const m = rc.lookMeasures({ frames: withFrame(walk(), 5, shift(walker(5), 0, -1)) });
  check('1x: the limits are an argument: the same measures name a 1 px rise under tighter feet limits only',
    rc.lookFlagsFrom(m, ALL).drift === null && eq(rc.lookFlagsFrom(m, ALL, { ...rc.LOOK_LIMITS, feetPx: 0, feetShare: 0, driftNeighbors: 0.5 }).drift, { frame: 5, cause: 'feet' }));
  const L = rc.LOOK_LIMITS;
  check('1y: the tuned limits (BUILD-2, tuned on one half of 288 good animations, reported on the other)',
    eq([L.minFrames, L.colorMerge, L.lostMinPx, L.lostMinShare, L.lostBelow, L.lostNeighbors, L.gainedShare, L.gainedUsualBelow, L.gainedNeighbors],
      [4, 24, 4, 0.01, 0.25, 0.75, 0.02, 0.1, true])
    && eq([L.feetPx, L.feetShare, L.sizePx, L.sizeShare, L.sidePx, L.sideShare, L.driftNeighbors, L.speckMin, L.speckShare], [1, 0.02, 2, 0.06, 2, 0.05, 1, 3, 0.005])
    && eq([L.oddShift, L.oddMinFrames, L.oddBelow, L.oddNeighbors], [3, 6, 0.5, 0.3]));
}

// The repo's own strips (8-bit RGBA PNGs).
function readPng(file) {
  const b = fs.readFileSync(path.join(ROOT, file));
  let p = 8, width = 0, height = 0;
  const idat = [];
  while (p < b.length) {
    const len = b.readUInt32BE(p), type = b.toString('latin1', p + 4, p + 8), body = b.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') { width = body.readUInt32BE(0); height = body.readUInt32BE(4); } else if (type === 'IDAT') idat.push(body);
    p += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * 4, data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)], row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? data[y * stride + x - 4] : 0, up = y ? data[(y - 1) * stride + x] : 0, ul = y && x >= 4 ? data[(y - 1) * stride + x - 4] : 0;
      let v = row[x];
      if (f === 1) v += a; else if (f === 2) v += up; else if (f === 3) v += (a + up) >> 1;
      else if (f === 4) { const pp = a + up - ul, pa = Math.abs(pp - a), pb = Math.abs(pp - up), pc = Math.abs(pp - ul); v += pa <= pb && pa <= pc ? a : pb <= pc ? up : ul; }
      data[y * stride + x] = v & 255;
    }
  }
  return { width, height, data };
}
const cut = (img, n) => { const fw = img.width / n, fh = img.height / n, out = []; for (let r = 0; r < n; r++) for (let q = 0; q < n; q++) { const d = new Uint8ClampedArray(fw * fh * 4); for (let y = 0; y < fh; y++) d.set(img.data.subarray(((r * fh + y) * img.width + q * fw) * 4, ((r * fh + y) * img.width + q * fw + fw) * 4), y * fw * 4); out.push({ width: fw, height: fh, data: d }); } return out; };
{
  const hero = cut(readPng('public/hero-wizard-walk.png'), 4);
  const swing = cut(readPng('showcase/knight-sword-swing.png'), 4);
  const g = (s) => (typeof c.lookChecksFor === 'function' ? c.lookChecksFor(s) : ALL);
  check('1z: our own walk (public/hero-wizard-walk.png) is quiet under the walk\'s checks', eq(rc.checkLooks({ frames: hero, ...g('rd_advanced_animation__walking') }), NONE));
  check('1aa: our own sword swing (showcase/knight-sword-swing.png) is quiet under Attack\'s checks; with the extra color on it would name the slash\'s white, which is why Attack has it off (HQ -407)',
    eq(rc.checkLooks({ frames: swing, ...g(c.ATTACK_STYLE) }), NONE) && eq(rc.checkLooks({ frames: swing, appear: true }).appear, { frame: 7, color: '#FFFFFF' }));
  // The walk's detail colors (1% to 6% of the figure in every frame); each
  // erased in frame 9 with its near shades is named there.
  const m = rc.lookMeasures({ frames: hero });
  const details = m.colors.map((v, k) => k).filter((k) => m.colorCounts.every((cc, i) => cc[k] >= 0.01 * m.count[i] && cc[k] <= 0.06 * m.count[i]));
  const near = (d, i, v) => (d[i] - (v >> 16)) ** 2 + (d[i + 1] - ((v >> 8) & 255)) ** 2 + (d[i + 2] - (v & 255)) ** 2 < 576;
  const named = details.filter((k) => {
    const f = clone(hero[8]);
    for (let i = 0; i < f.data.length; i += 4) if (f.data[i + 3] >= 128 && near(f.data, i, m.colors[k])) f.data[i + 3] = 0;
    return rc.checkLooks({ frames: withFrame(hero, 8, f), ...g('rd_advanced_animation__walking') }).vanish?.frame === 8;
  });
  check('1ab: the same walk with one of its detail colors erased in frame 9 names frame 9, for each such color', details.length >= 3 && named.length === details.length, { details: details.length, named: named.length });
}

// ── 2. The card's side ──

const seqOf = (order) => ({ order: [...order], fps: 8, pingPong: false });
{
  const S = (a) => `rd_advanced_animation__${a}`;
  const gate = (a) => c.lookChecksFor(a === null ? null : S(a));
  const loop = { vanish: true, appear: true, drift: true, sideways: true, odd: true, loops: true };
  const other = { vanish: true, appear: true, drift: false, sideways: false, odd: true, loops: false };
  check('2a: walking, idle and subtle motion (loops in place) get every check, drift and sideways included, and their frames loop',
    ['walking', 'idle', 'subtle_motion'].every((a) => eq(gate(a), loop)));
  check('2b: jump, crouch and custom actions get the colors and the odd frame, no drift (HQ -407)', ['jump', 'crouch', 'custom_action'].every((a) => eq(gate(a), other)));
  check('2c: Attack keeps the vanishing color only: no extra color (a slash or a flash), no odd frame (its swings are far apart), no drift',
    eq(gate('attack'), { vanish: true, appear: false, drift: false, sideways: false, odd: false, loops: false }));
  check('2d: Destroy keeps the odd frame only: colors go and come as it breaks', eq(gate('destroy'), { vanish: false, appear: false, drift: false, sideways: false, odd: true, loops: false }));
  check('2e: a result with no style gets what an unknown action gets', eq(gate(null), other));
}
{
  const F = { vanish: { frame: 4, color: '#3A6EA5' }, appear: { frame: 4, color: '#1EE63C' }, drift: { frame: 3, cause: 'feet' }, odd: { frame: 5 } };
  const v = c.lookView(F, seqOf([0, 1, 2, 3, 4, 5, 6, 7]), {});
  check('2f: DESIGN\'s lines, in DESIGN\'s order, each naming its frame, the colors with their swatch',
    eq(v.lines.map((l) => [l.reason, l.text, l.color]), [
      ['vanish', 'Frame 5 may be missing a color the other frames have, such as a glove or a trim.', '#3A6EA5'],
      ['appear', "Frame 5 may have a color the other frames don't.", '#1EE63C'],
      ['drift', 'Frame 4 may stand higher or lower than the others, so the character can bob in place.', null],
      ['odd', 'Frame 6 may not match the frames on either side of it.', null],
    ]), v.lines);
  const words = (mark, nums) => c.lookLineFor(mark, nums);
  check('2g: the size and sideways lines, and the odd line for a frame copied by hand',
    words('size', [4]) === 'Frame 4 may be taller or shorter than the others.'
    && words('sideways', [4]) === 'Frame 4 may sit off to one side of the others, so the character can slide in place.'
    && words('odd', [2, 7]) === 'Frames 2 and 7 may not match the frames on either side of them.'
    && words('vanish', [2, 7]) === 'Frames 2 and 7 may be missing a color the other frames have, such as a glove or a trim.');
  check('2h: the tiles\' short forms, after the frame number',
    eq(['vanish', 'appear', 'feet', 'size', 'sideways', 'odd'].map((m) => c.tileLabel(4, m)), [
      'Frame 5, may be missing a color', 'Frame 5, may have an extra color', 'Frame 5, may stand higher or lower', 'Frame 5, may be a different size', 'Frame 5, may sit to one side', 'Frame 5, may not match its neighbors',
    ]) && c.tileLabel(4, 'leftover') === 'Frame 5, may show leftover background' && c.tileLabel(4, null) === 'Frame 5');
  check('2i: one mark a tile: frame 5 marked by two checks shows the first; the marks follow the strip',
    eq(v.marks, [null, null, null, 'feet', 'vanish', 'odd', null, null]));
  const moved = c.lookView(F, seqOf([4, 0, 1, 2, 3, 5, 6, 7]), {});
  check('2j: after a move the lines name the frame\'s new place', moved.lines[0].text.startsWith('Frame 1 may be missing') && moved.lines[2].text.startsWith('Frame 5 may stand') && eq(moved.marks.slice(0, 2), ['vanish', null]));
  const removed = c.lookView(F, seqOf([0, 1, 2, 3, 5, 6, 7]), {});
  check('2k: a frame taken out of the loop takes its lines with it', eq(removed.lines.map((l) => l.reason), ['drift', 'odd']));
  const dup = c.lookView({ ...NONE, odd: { frame: 5 } }, seqOf([0, 1, 2, 3, 4, 5, 6, 5]), {});
  check('2l: a frame copied by hand: both places named and marked', dup.lines[0].text === 'Frames 6 and 8 may not match the frames on either side of them.' && dup.marks[5] === 'odd' && dup.marks[7] === 'odd');
  const answered = c.lookView(F, seqOf([0, 1, 2, 3, 4, 5, 6, 7]), { vanish: 4, odd: 5 });
  check('2m: "Not a problem" puts a line away with its mark, while the check names the same frame', eq(answered.lines.map((l) => l.reason), ['appear', 'drift']) && answered.marks[5] === null && answered.marks[4] === 'appear');
  const again = c.lookView({ ...F, vanish: { frame: 6, color: '#3A6EA5' } }, seqOf([0, 1, 2, 3, 4, 5, 6, 7]), { vanish: 4 });
  check('2n: the line comes back when the check names another frame (after an edit)', again.lines[0].reason === 'vanish' && again.lines[0].text.startsWith('Frame 7'));
  check('2o: nothing found, nothing shown', eq(c.lookView(NONE, seqOf([0, 1, 2]), {}), { lines: [], marks: [null, null, null] }));
  check('2p: "Not a problem" is the card\'s one name for putting a line away (DESIGN -405, HQ -407)', c.NOT_A_PROBLEM === 'Not a problem');
}

// ── 3. Source pins ──

{
  const card = stripComments(read('src/components/sprites/GenerationResult.tsx'));
  const hook = read('src/components/sprites/useResultCheck.ts');
  const block = read('src/components/sprites/ResultCheckBlock.tsx');
  const image = read('src/lib/resultCheckImage.ts');
  const lib = read('src/lib/resultCheckCard.ts');
  check('3a: the card sets the checks by its result\'s action, once per style',
    /const lookGates = useMemo\(\(\) => lookChecksFor\(resultStyle\), \[resultStyle\]\);/.test(card) && /looks: lookGates,/.test(card)
    && /lookLines=\{resultCheck\.looks\}/.test(card) && /onDismissLook=\{resultCheck\.dismissLook\}/.test(card));
  check('3b: the picture side runs the look checks on the same frames and background as the leftover check',
    /const background = sheetBackground\(sheet\.data, sheet\.width, sheet\.height\);/.test(image)
    && /const looks = await checkLooksInSlices\(\{ frames, background, \.\.\.opts\.looks \}, turnIfDue, stopped\);/.test(image));
  check('3c: the hook keeps the findings with the picture they were made on, and its answers with the result',
    /setFound\(\{ key: resultKey, src: pictureUrl, flags: \{ leftover: r\.leftover \}, looks: r\.looks \}\);/.test(hook)
    && /lookAnswered !== null && lookAnswered\.key === resultKey \? lookAnswered\.dismissed : NO_LOOKS_DISMISSED/.test(hook)
    && /lookView\(looksNow, sequence, lookDismissed\)/.test(hook));
  check('3d: "Not a problem" on a look line keeps the frame the check named, so it comes back for another frame',
    /dismissed: \{ \.\.\.was, \[which\]: f\.frame \}/.test(hook) && /const f = looksNow\?\.\[which\];/.test(hook));
  check('3e: a tile marked by the leftover check keeps that mark; otherwise a look check\'s',
    /const mark = view\.marks\[pos\] \?\? lookShown\.marks\[pos\] \?\? null;/.test(hook));
  const looksPart = block.slice(block.indexOf('{lookLines.map('));
  check('3f: each look line has its own "Not a problem" and no fix button: no Clean, no Take out (DESIGN -405, HQ -407)',
    looksPart.length > 0 && /dismissLook\(line\.reason\)/.test(looksPart) && /\{NOT_A_PROBLEM\}/.test(looksPart)
    && !/onClean|onTakeOut|CLEAN|takeOut/.test(looksPart));
  check('3g: the color goes after the line as a 16 px square with a 1 px border, named by its hex code for screen readers (DESIGN -405)',
    /role="img"/.test(looksPart) && /aria-label=\{`color \$\{line\.color\}`\}/.test(looksPart) && /w-4 h-4/.test(looksPart) && /\bborder border-border-default\b/.test(looksPart)
    && /style=\{\{ backgroundColor: line\.color \}\}/.test(looksPart));
  check('3h: the look lines sit in the same polite live region, last, after the leftover block and its notes; amber at 12 px; the block spaces itself when only they show',
    block.indexOf('{lookLines.map(') > block.indexOf("block.kind === 'tookOut'") && block.indexOf('{lookLines.map(') > block.indexOf('{note &&') &&
    /className=\{block\.kind === 'none' && lookLines\.length === 0 \? undefined : 'mt-3 space-y-2'\}/.test(block) && /className=\{LINE\} data-check-line=\{line\.mark\}/.test(looksPart));
  check('3i: no network, no storage, no number or score in the words, no "error" or "wrong", no em dash',
    ![hook, lib, image, block].some((t) => /\bfetch\(|localStorage|sessionStorage/.test(t))
    && !/error|wrong|score/i.test(Object.values(c).filter((x) => typeof x === 'string').join(' '))
    && [hook, lib, image, block, read('src/lib/resultCheck.ts')].every((t) => !t.includes('\u2014')));
}

// ── 4. CHK-L1: in slices ──

{
  const heroBig = (() => {
    const hero = cut(readPng('public/hero-wizard-walk.png'), 4);
    const up = (f, k) => { const S2 = f.width * k, d = new Uint8ClampedArray(S2 * S2 * 4); for (let y = 0; y < S2; y++) for (let x = 0; x < S2; x++) { const q = (((y / k) | 0) * f.width + ((x / k) | 0)) * 4; d.set(f.data.subarray(q, q + 4), (y * S2 + x) * 4); } return { width: S2, height: S2, data: d }; };
    return hero.map((f) => up(f, 4));
  })();
  const sets = [
    ['the made-up walk', walk()],
    ['the glove gone', withFrame(walk(), 4, recolor(walker(4), GLOVE, SKIN))],
    ['a frame swapped', withFrame(walk(), 4, paint(paint(flipX(walker(4)), [200, 40, 40], 14, 12, 26, 30), [240, 220, 60], 18, 4, 26, 11))],
    ['our walk at 256 px by 16', heroBig],
  ];
  const can = typeof rc.lookMeasuresInSlices === 'function' && typeof rc.checkLooksInSlices === 'function' && typeof rc.checkResultInSlices === 'function';
  let same = can, turns = 0, frames = 0;
  if (can) for (const [, fr] of sets) {
    let k = 0;
    const m = await rc.lookMeasuresInSlices({ frames: fr }, async () => { k++; }, () => false);
    const withStart = { frames: fr, start: fr[0], checkLeftover: true };
    same = same && eq(m, rc.lookMeasures({ frames: fr })) && eq(await rc.checkLooksInSlices({ frames: fr, ...ALL }, async () => {}, () => false), looks(fr))
      && eq(await rc.checkResultInSlices(withStart, async () => {}, () => false), rc.checkResult(withStart));
    turns += k; frames += fr.length;
  }
  check('4a: in slices, the leftover check, the look measures and the findings are the same as in one go, and the work stops for a turn more than once a frame', same && turns > 2 * frames, { turns, frames });
  // AUDIT ship-6 (2026-12-30-026): one run read 20 ms on a busy machine. The
  // leftover check made in one go takes about 19 ms here, so the bar stays at
  // 15 ms and the best of three runs counts: work that never gives a turn
  // fails every run, a machine that stalls once does not.
  let gap = Infinity;
  const gaps = [];
  if (can) for (let run = 0; run < 3 && gap >= 15; run++) {
    let g = 0;
    let at = performance.now();
    const t = async () => { const now = performance.now(); g = Math.max(g, now - at); await new Promise((r) => setImmediate(r)); at = performance.now(); };
    await rc.checkResultInSlices({ frames: heroBig, start: heroBig[0], checkLeftover: true }, t, () => false);
    await rc.checkLooksInSlices({ frames: heroBig, ...ALL }, t, () => false);
    gaps.push(Math.round(g));
    gap = Math.min(gap, g);
  }
  check('4b: at 256 px by 16 frames no stretch of work between two turns, leftover check or look checks, comes near 50 ms (under 15 here, the best of three runs)', gap < 15, gaps);
  let after = -1, n = 0;
  if (can) {
    after = 0;
    let stop = false;
    const r = await rc.lookMeasuresInSlices({ frames: heroBig }, async () => { n++; if (stop) after++; if (n === 5) stop = true; }, () => stop);
    let n2 = 0, after2 = 0, stop2 = false;
  const r2 = await rc.checkResultInSlices({ frames: heroBig, start: heroBig[0], checkLeftover: true }, async () => { n2++; if (stop2) after2++; if (n2 === 3) stop2 = true; }, () => stop2);
  check('4c: stopped (the result replaced or left), the run ends at its next turn with nothing, the leftover check as the look checks', r === null && after <= 1 && r2 === null && after2 <= 1, { after, n, after2, n2 });
  } else check('4c: stopped (the result replaced or left), the run ends at its next turn with nothing', false);

  // Where the work stops for a turn, counted on the made-up walk (8 frames, under 256 colors): the look measures
  // after each frame's figure, colors, color map and box, and after each row of shifts of each of the 16
  // overlaps (7 rows); the leftover check after each frame's figure, colors, shades and measures. A batch of
  // 256 colors is a piece too: 600 colors add 2.
  const count = async (fn) => { let k = 0; await fn(async () => { k++; }); return k; };
  const w8 = walk();
  const colorful = walk().map((f, i) => { const g = clone(f); let q = 0; for (let p = 0; p < W * H; p++) if (g.data[p * 4 + 3] && p % 3 === 0) { const c = (q++ * 7 + i * 75) % 600; g.data.set([(c * 37) % 256, (c * 59) % 256, (c * 11) % 256], p * 4); } return g; });
  const colorCount = can ? rc.lookMeasures({ frames: colorful }).colors.length : 0;
  const counts = can ? [
    await count((t) => rc.lookMeasuresInSlices({ frames: w8 }, t, () => false)),
    await count((t) => rc.checkResultInSlices({ frames: w8, start: w8[0], checkLeftover: true }, t, () => false)),
    await count((t) => rc.lookMeasuresInSlices({ frames: colorful }, t, () => false)),
  ] : [];
  let exact = 0;
  if (can) { const tot = new Map(); for (const f of colorful) for (let p = 0; p < W * H; p++) if (f.data[p * 4 + 3]) { const v = (f.data[p * 4] << 16) | (f.data[p * 4 + 1] << 8) | f.data[p * 4 + 2]; tot.set(v, 1); } exact = tot.size; }
  check('4g: the pieces: 144 stops for the look measures and 32 for the leftover check on 8 frames; a batch of 256 colors is a piece of its own',
    eq(counts.slice(0, 2), [144, 32]) && counts[2] === 144 + Math.floor(exact / 256), { counts, exact, colorCount });

  const image = read('src/lib/resultCheckImage.ts');
  const hook = read('src/components/sprites/useResultCheck.ts');
  const lows = read('src/lib/normalExport.ts');
  check('4d: one helper: the Lows\' turnIfDue (8 ms of work, then a turn by a message) is the one the checks use; no second channel or timer in the check\'s files',
    /export async function turnIfDue\(\): Promise<void> \{/.test(lows) && /import \{ turnIfDue \} from '@\/lib\/normalExport';/.test(image)
    && ![image, hook, read('src/lib/resultCheck.ts')].some((t) => /MessageChannel|setInterval|requestIdleCallback/.test(t)));
  check('4e: a turn before the leftover check, which runs in slices too, its lines handed over first, then the look checks in slices; each step stops if the result went',
    /await turnIfDue\(\);\s*if \(stopped\(\)\) return null;\s*const result = await checkResultInSlices\(/.test(image)
    && /\}, turnIfDue, stopped\);\s*if \(!result\) return null;\s*opts\.onLeftover\?\.\(result\);/.test(image)
    && image.indexOf('opts.onLeftover?.(result);') < image.indexOf('checkLooksInSlices(') && /if \(!looks\) return null;/.test(image));
  check('4f: the hook shows the leftover lines as soon as they are known, the look lines when they come, and stops the old run when the result or the picture changes',
    /onLeftover: \(r\) => \{\s*if \(!cancelled\) setFound\(\{ key: resultKey, src: pictureUrl, flags: \{ leftover: r\.leftover \}, looks: null \}\);\s*\},/.test(hook)
    && /stopped: \(\) => cancelled,/.test(hook) && /found\.src === pictureUrl \? found\.looks : null/.test(hook));
}

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log('\nall passed');
