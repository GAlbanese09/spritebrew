// scripts/result-check-test.mjs
//
// Offline tests for the result check's library, src/lib/resultCheck.ts
// (design/tickets/result-check.md, draft 2; HQ 2026-12-23-015, -018, -022,
// -034). Run from the repo root: `node scripts/result-check-test.mjs`. Bundles
// the library with esbuild into local/.result-check-test/ (gitignored). The
// strips are the repo's own animation pictures (public/ and showcase/), with
// faults painted onto copies here; no customer's or partner's picture is used.
// Prints only case names and pass or fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.result-check-test', 'resultCheck.mjs');
await build({
  entryPoints: [path.join(ROOT, 'src/lib/resultCheck.ts')],
  bundle: true, format: 'esm', platform: 'node', outfile: OUT, logLevel: 'silent',
  tsconfig: path.join(ROOT, 'tsconfig.json'),
});
const rc = await import(pathToFileURL(OUT).href);
const src = fs.readFileSync(path.join(ROOT, 'src/lib/resultCheck.ts'), 'utf8');

let failed = 0;
function check(name, ok, note) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || note === undefined ? '' : ` (${JSON.stringify(note).slice(0, 300)})`}`);
  if (!ok) failed++;
}

// ── Pictures ──

/** Decodes an 8-bit RGBA, non-interlaced PNG (all the repo's strips are). */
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
const blank = (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
function scale(f, k) {
  const g = blank(f.width * k, f.height * k);
  for (let y = 0; y < g.height; y++) for (let x = 0; x < g.width; x++) {
    const s = (Math.floor(y / k) * f.width + Math.floor(x / k)) * 4;
    g.data.set(f.data.subarray(s, s + 4), (y * g.width + x) * 4);
  }
  return g;
}

// ── Faults painted onto copies ──

function put(f, x, y, rgb, a, behind) {
  const i = (y * f.width + x) * 4;
  if (behind && f.data[i + 3] >= 128) return;
  f.data[i] = rgb[0]; f.data[i + 1] = rgb[1]; f.data[i + 2] = rgb[2]; f.data[i + 3] = a;
}
/** A disc behind the figure (the ticket's pale disc by default). */
function disc(f, rgb = [214, 224, 246]) {
  const g = clone(f), R = 0.42 * f.width, c = f.width / 2;
  for (let y = 0; y < f.height; y++) for (let x = 0; x < f.width; x++) if ((x - c) ** 2 + (y - c) ** 2 <= R * R) put(g, x, y, rgb, 255, true);
  return g;
}
/** A glow ring around the figure, half see-through. */
function ring(f) {
  const g = clone(f), R = 0.44 * f.width, W = Math.max(1.5, 0.05 * f.width), c = f.width / 2;
  for (let y = 0; y < f.height; y++) for (let x = 0; x < f.width; x++) if (Math.abs(Math.hypot(x - c, y - c) - R) <= W / 2) put(g, x, y, [255, 236, 120], 200, true);
  return g;
}
/** A red slash arc drawn over the figure. */
function slash(f) {
  const g = clone(f), cx = 0.35 * f.width, cy = 0.55 * f.height, R = 0.42 * f.width, W = Math.max(2, f.width / 16);
  for (let y = 0; y < f.height; y++) for (let x = 0; x < f.width; x++) {
    const a = Math.atan2(y - cy, x - cx);
    if (Math.abs(Math.hypot(x - cx, y - cy) - R) <= W / 2 && a > -1.2 && a < 1.2) put(g, x, y, [232, 40, 48], 255, false);
  }
  return g;
}
/** Another palette: the channels turned round. */
function swap(f) {
  const g = clone(f);
  for (let i = 0; i < g.data.length; i += 4) { const r = g.data[i]; g.data[i] = g.data[i + 2]; g.data[i + 2] = g.data[i + 1]; g.data[i + 1] = r; }
  return g;
}
/** A Destroy that fades, made from a good frame: alpha steps down to 0 as the figure sinks. */
function fade(f, n = 8, over = null) {
  return Array.from({ length: n }, (_, k) => {
    const t = k / (n - 1), g = blank(f.width, f.height), drop = Math.round(t * f.height * 0.25);
    for (let y = drop; y < f.height; y++) for (let x = 0; x < f.width; x++) {
      const s = ((y - drop) * f.width + x) * 4, i = (y * f.width + x) * 4, a = f.data[s + 3] / 255;
      if (over) {
        // An opaque background: the figure mixes into it.
        const m = a * (1 - t);
        for (let c = 0; c < 3; c++) g.data[i + c] = Math.round(f.data[s + c] * m + over[c] * (1 - m));
        g.data[i + 3] = 255;
      } else {
        for (let c = 0; c < 3; c++) g.data[i + c] = f.data[s + c];
        g.data[i + 3] = Math.round(f.data[s + 3] * (1 - t));
      }
    }
    if (over) for (let y = 0; y < drop; y++) for (let x = 0; x < f.width; x++) { const i = (y * f.width + x) * 4; g.data.set([...over, 255], i); }
    return g;
  });
}
/** The frame drawn at `k` times its size, about its middle, cut to the frame. */
function zoom(f, k) {
  const g = blank(f.width, f.height), c = f.width / 2;
  for (let y = 0; y < f.height; y++) for (let x = 0; x < f.width; x++) {
    const sx = Math.floor(c + (x - c) / k), sy = Math.floor(c + (y - c) / k);
    if (sx < 0 || sy < 0 || sx >= f.width || sy >= f.height) continue;
    g.data.set(f.data.subarray((sy * f.width + sx) * 4, (sy * f.width + sx) * 4 + 4), (y * f.width + x) * 4);
  }
  return g;
}
const flagged = (r) => [...r.added, ...r.changed].map((i) => i + 1).sort((a, b) => a - b);
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, k) => a + k);

// The repo's strips: [name, file, cols, rows, attack]
const STRIPS = [
  ['the hero wizard walk', 'public/hero-wizard-walk.png', 4, 4, false],
  ['the side-view wizard walk', 'showcase/wizard-side-walk.png', 4, 4, false],
  ['the turning walk', 'public/style-examples/anim-4angle-walking-1.png', 4, 4, false],
  ['the sword attack with slash arcs', 'public/style-examples/anim-any-1.png', 4, 4, true],
];
const loaded = STRIPS.map(([name, file, cols, rows, attack]) => ({ name, attack, frames: cut(readPng(file), cols, rows) }));

// ── 1. The thresholds are frozen (HQ -034): the values the strips were checked at ──
check('1a: the thresholds are the frozen values', JSON.stringify(rc.THRESHOLDS) === JSON.stringify({
  near: 48, figureAlpha: 128, backgroundNear: 24, addedShare: 0.045, addedMinPixels: 12, boxGrow: 0.25,
  changedNearShare: 0.5, growMax: 2.5, fadeMin: 0.6, runMin: 2, groupNear: 24, excessFactor: 2, excessSlack: 0.01, mixMax: 0.5,
  solidRadius: 1, maxReferenceColors: 1024, maxFrameColors: 16384, keptMin: 0.6,
}), rc.THRESHOLDS);
check('1b: the library is pure: no import at all, no DOM, no network', !/^\s*import /m.test(src) && !/\b(document|window|fetch|XMLHttpRequest|HTMLCanvasElement)\b/.test(src.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')));

// ── 2. Good strips stay quiet ──
for (const { name, attack, frames } of loaded) {
  const noStart = rc.checkResult({ frames, checkAdded: !attack });
  check(`2a: ${name}, no start: quiet, compared with frame 1`, noStart.added.length === 0 && noStart.changed.length === 0 && noStart.reference === 'frame-1', flagged(noStart));
  const withStart = rc.checkResult({ frames, start: clone(frames[0]), checkAdded: !attack });
  check(`2b: ${name}, a clean frame kept aside as the start: quiet`, flagged(withStart).length === 0 && withStart.reference === 'start', flagged(withStart));
}
{
  const { frames } = loaded[0];
  const r = rc.checkResult({ frames: fade(frames[0], 8), start: clone(frames[0]) });
  check('2c: a Destroy that fades (made from a good frame): quiet', flagged(r).length === 0, flagged(r));
  const bg = [255, 0, 255];
  const r2 = rc.checkResult({ frames: fade(frames[0], 8, bg), start: clone(frames[0]), background: bg });
  check('2d: the same fade into an opaque background: quiet (its mixes count as the start\'s colors)', flagged(r2).length === 0, flagged(r2));
  const r3 = rc.checkResult({ frames: [...frames.slice(0, 12), blank(64, 64), blank(64, 64), blank(64, 64), blank(64, 64)], start: clone(frames[0]) });
  check('2e: empty frames are quiet for both checks', flagged(r3).length === 0 && r3.measures[15].count === 0, flagged(r3));
}

// ── 3. Every painted fault is caught (on the walks, with a clean frame kept aside as the start) ──
for (const { name, frames } of loaded.slice(0, 2)) {
  const start = clone(frames[0]);
  // The sword knight: another figure, in other colors, drawn at this
  // character's size (a smaller one is quiet for check 2 by the fade rule).
  const count = (f) => { let n = 0; for (let i = 3; i < f.data.length; i += 4) if (f.data[i] >= 128) n++; return n; };
  const fitFigure = (f, target) => {
    const k = Math.sqrt(target / count(f)), g = blank(f.width, f.height), c = f.width / 2;
    for (let y = 0; y < f.height; y++) for (let x = 0; x < f.width; x++) {
      const sx = Math.floor(c + (x - c) / k), sy = Math.floor(c + (y - c) / k);
      if (sx >= 0 && sy >= 0 && sx < f.width && sy < f.height) g.data.set(f.data.subarray((sy * f.width + sx) * 4, (sy * f.width + sx) * 4 + 4), (y * f.width + x) * 4);
    }
    return g;
  };
  const other = loaded[3].frames.map((f, i) => fitFigure(f, count(frames[i])));
  const cases = [
    ['the pale disc in frames 1 and 2', frames.map((f, i) => (i < 2 ? disc(f) : f)), [1, 2]],
    ['a blue-gray disc in frames 1 and 2', frames.map((f, i) => (i < 2 ? disc(f, [158, 163, 192]) : f)), [1, 2]],
    ['a glow ring in frames 1 to 3', frames.map((f, i) => (i < 3 ? ring(f) : f)), [1, 2, 3]],
    ['a red slash arc in frame 3', frames.map((f, i) => (i === 2 ? slash(f) : f)), [3]],
    ['another figure of ours in frames 7 to 12', frames.map((f, i) => (i >= 6 && i <= 11 ? other[i] : f)), range(7, 12)],
    ['another palette in frames 9 to 16', frames.map((f, i) => (i >= 8 ? swap(f) : f)), range(9, 16)],
  ];
  for (const [label, fr, want] of cases) {
    const r = rc.checkResult({ frames: fr, start });
    check(`3: ${name}: ${label} is caught, and nothing else`, same(flagged(r), want), { got: flagged(r), want });
  }
}
{
  const { frames } = loaded[0];
  const r = rc.checkResult({ frames: frames.map((f, i) => (i < 2 ? disc(f) : f)), start: clone(frames[0]) });
  check('3g: the pale disc is check 1, "something added"', same(r.added, [0, 1]) && r.changed.length === 0, r);
  const s = rc.checkResult({ frames: frames.map((f, i) => (i >= 8 ? swap(f) : f)), start: clone(frames[0]) });
  check('3h: another palette is check 2, "the character changed"', same(s.changed, range(8, 15)) && s.added.length === 0, s);
  // A disc in half the frames moves the mix past the limit, but the character's
  // own shades are all still there: something added, not someone else (HQ -037).
  const d8 = rc.checkResult({ frames: frames.map((f, i) => (i >= 8 ? disc(f, [158, 163, 192]) : f)), start: clone(frames[0]) });
  check('3i: a disc in frames 9 to 16, its mix past the limit, is check 1, not check 2', same(d8.added, range(8, 15)) && d8.changed.length === 0 && d8.measures[8].mix > 0.5 && d8.measures[8].shadesKept, d8.measures[8]);
}

// ── 4. The rules ──
{
  const { frames } = loaded[0];
  const start = clone(frames[0]);
  const one = rc.checkResult({ frames: frames.map((f, i) => (i === 9 ? swap(f) : f)), start });
  check('4a: check 2 flags only runs of two or more neighboring frames: one odd frame (a hit flash) is quiet, for check 1 too', one.changed.length === 0 && one.added.length === 0, one);
  const two = rc.checkResult({ frames: frames.map((f, i) => (i === 9 || i === 10 ? swap(f) : f)), start });
  check('4b: two neighbors are a run', same(two.changed, [9, 10]), two);
  const both = rc.checkResult({ frames: frames.map((f, i) => (i >= 8 ? disc(swap(f)) : f)), start });
  check('4c: a check 2 flag overrides check 1 for its frame', same(both.changed, range(8, 15)) && both.added.length === 0, both);
  const noAdded = rc.checkResult({ frames: frames.map((f, i) => (i < 2 ? disc(f) : f)), start, checkAdded: false });
  check('4d: check 1 off (an Attack result): the disc is not flagged by it', noAdded.added.length === 0, noAdded);
  const ringed = frames.map((f, i) => (i === 1 || i === 2 ? ring(f) : f));
  const noStart = rc.checkResult({ frames: ringed });
  check('4e: without a start, check 1 does not run (a ring in frames 2 and 3, which it would catch with one)', noStart.added.length === 0 && noStart.reference === 'frame-1'
    && same(rc.checkResult({ frames: ringed, start }).added, [1, 2]), noStart);
  const big = scale(start, 2);
  const other = rc.checkResult({ frames, start: big });
  check('4f: a start of another size gives its colors only ("start-colors"), and the walk stays quiet', other.reference === 'start-colors' && flagged(other).length === 0, other);
  check('4g: no frames, or an empty start and frame 1: nothing to say', rc.checkResult({ frames: [] }).reference === 'none'
    && rc.checkResult({ frames: [blank(8, 8), blank(8, 8)], start: blank(8, 8) }).reference === 'none');
  // The size rule (HQ -034): the larger of the start's figure and the frames' median.
  const small = blank(64, 64);
  for (let y = 28; y < 36; y++) for (let x = 28; x < 36; x++) small.data.set([40, 40, 80, 255], (y * 64 + x) * 4);
  const r = rc.checkResult({ frames, start: small, checkAdded: false });
  const m = r.measures.filter((x) => x.count);
  check('4h: sizes compare with the larger of the start\'s figure and the frames\' median', Math.abs(m.map((x) => x.size).sort((a, b) => a - b)[m.length >> 1] - 1) < 0.05, m.map((x) => x.size.toFixed(2)));
  const fr = fade(frames[0], 12);
  const rf = rc.checkResult({ frames: fr, start });
  check('4i: a long fade pulls the median down, and the start holds the size: frame 1 measures 1', Math.abs(rf.measures[0].size - 1) < 1e-9 && flagged(rf).length === 0, rf.measures[0]);
  const away = Array.from({ length: 12 }, (_, k) => zoom(frames[0], 1 - 0.065 * k));
  const ra = rc.checkResult({ frames: away, start });
  check('4n: a figure that shrinks away: quiet, and the start holds the size (frame 1 measures 1)', flagged(ra).length === 0 && Math.abs(ra.measures[0].size - 1) < 1e-9, { flags: flagged(ra), size: ra.measures[0].size });
}

// Each of these is caught by one rule alone (mutants in build/harness/result-check/).
{
  const { frames } = loaded[0];
  const start = clone(frames[0]);
  const grow = rc.checkResult({ frames: frames.map((f, i) => (i === 8 || i === 9 ? zoom(f, 2) : f)), start });
  check('4j: a figure drawn at twice the size, in its own colors, is caught; its shades are all still there, so as check 1 (HQ -037)', same(grow.added, [8, 9]) && grow.changed.length === 0 && grow.measures[8].size > 2.5 && grow.measures[8].shadesKept, grow.measures[8]);
  const shrunk = rc.checkResult({ frames: frames.map((f, i) => (i >= 12 ? swap(zoom(f, 0.7)) : f)), start });
  const small4 = shrunk.measures.slice(12);
  check('4k: a small figure in other colors (under 60% of the size, its mix past the limit) is never check 2', shrunk.changed.length === 0 && small4.every((m) => m.size < 0.6 && m.mix > 0.5), small4);
  // A padded frame (192 px, the figure in the middle 64), and a half-size copy of
  // the figure in its own colors in a corner, outside the start's box grown by a quarter.
  const pad = (f) => { const g = blank(192, 192); for (let y = 0; y < 64; y++) g.data.set(f.data.subarray(y * 256, y * 256 + 256), ((y + 64) * 192 + 64) * 4); return g; };
  const corner = (f) => {
    const g = pad(f);
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) { const s = ((y * 2) * 64 + x * 2) * 4; if (f.data[s + 3] >= 128) g.data.set(f.data.subarray(s, s + 4), (y * 192 + x) * 4); }
    return g;
  };
  const padded = frames.map(pad);
  const box = rc.checkResult({ frames: padded.map((f, i) => (i === 4 ? corner(frames[4]) : f)), start: pad(frames[0]) });
  check('4l: an area wholly outside the start\'s box, grown by a quarter of the frame, is check 1 whatever its colors', same(box.added, [4]) && box.changed.length === 0 && box.measures[4].farArea === 0, box);
  const quiet = rc.checkResult({ frames: padded, start: pad(frames[0]) });
  check('4m: the padded walk itself is quiet', flagged(quiet).length === 0, flagged(quiet));
}

// ── 6. A change of pose is not "something added" (AUDIT 2026-12-23-036 M1) ──
{
  const { frames } = loaded[0];
  const start = clone(frames[0]);
  // The start's lightest color, the shade a pale disc matches.
  let light = [0, 0, 0], best = -1;
  for (let i = 0; i < start.data.length; i += 4) if (start.data[i + 3] >= 128 && start.data[i] + start.data[i + 1] + start.data[i + 2] > best) { best = start.data[i] + start.data[i + 1] + start.data[i + 2]; light = [start.data[i], start.data[i + 1], start.data[i + 2]]; }
  /** A thin line in that shade, like a raised sword: `w` pixels wide. */
  const line = (f, w) => { const g = clone(f); for (let y = 2; y < 62; y++) for (let k = 0; k < w; k++) put(g, 4 + k, y, light, 255, false); return g; };
  const thin = rc.checkResult({ frames: frames.map((f, i) => (i === 4 || i === 5 ? line(f, 2) : f)), start });
  check('6a: a thin line in the start\'s lightest shade (a raised sword) is quiet: its pixels make no solid area', flagged(thin).length === 0, thin.measures[4]);
  const thick = rc.checkResult({ frames: frames.map((f, i) => (i === 4 || i === 5 ? disc(f, light) : f)), start });
  check('6b: a disc in that same shade is caught', same(flagged(thick), [5, 6]), flagged(thick));
}

// ── 7. The 12-pixel floor: a small figure, where 4.5% of it is under 12 pixels ──
{
  // A 100-pixel figure in two colors, on 32 px frames.
  const body = (f) => { for (let y = 10; y < 20; y++) for (let x = 11; x < 21; x++) f.data.set(y < 14 ? [200, 160, 120, 255] : [40, 60, 140, 255], (y * 32 + x) * 4); return f; };
  const frames = Array.from({ length: 8 }, () => body(blank(32, 32)));
  const blob = (f, n) => { const g = clone(f); let k = 0; for (let y = 22; y < 26 && k < n; y++) for (let x = 12; x < 16 && k < n; x++, k++) g.data.set([250, 40, 200, 255], (y * 32 + x) * 4); return g; };
  const eleven = rc.checkResult({ frames: frames.map((f, i) => (i === 3 ? blob(f, 11) : f)), start: clone(frames[0]) });
  const twelve = rc.checkResult({ frames: frames.map((f, i) => (i === 3 ? blob(f, 12) : f)), start: clone(frames[0]) });
  check('7a: on a small figure, an added area of 11 pixels is quiet and 12 is caught', eleven.added.length === 0 && same(twelve.added, [3]), { eleven: eleven.added, twelve: twelve.added });
}

// ── 8. Many colors (AUDIT 2026-12-23-036 L3) ──
{
  const smooth = (seed) => { const g = blank(128, 128); for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) if ((x - 64) ** 2 + (y - 64) ** 2 < 50 * 50) g.data.set([(x * 2 + seed) & 255, (y * 2) & 255, (x + y + seed * 3) & 255, 255], (y * 128 + x) * 4); return g; };
  const frames = Array.from({ length: 16 }, (_, i) => smooth(i * 7));
  let t0 = performance.now();
  const r = rc.checkResult({ frames, start: smooth(3) });
  let ms = performance.now() - t0;
  check(`8a: a smooth start with thousands of colors is not pixel art: nothing is said, in under 150 ms (${ms.toFixed(0)} ms here)`, r.reference === 'none' && flagged(r).length === 0 && ms < 150, { reference: r.reference, ms });
  const pixel = scale(loaded[0].frames[0], 2);
  t0 = performance.now();
  const rp = rc.checkResult({ frames, start: pixel });
  ms = performance.now() - t0;
  check(`8b: a pixel-art start with smooth frames of over 16384 colors together: nothing is said, quickly (${ms.toFixed(0)} ms here)`, rp.reference === 'none' && ms < 500, { reference: rp.reference, ms });
  const bg = [255, 0, 255];
  t0 = performance.now();
  const rb = rc.checkResult({ frames, start: pixel, background: bg });
  ms = performance.now() - t0;
  check(`8d: the same with a background color: nothing is said, quickly (${ms.toFixed(0)} ms here)`, rb.reference === 'none' && ms < 500, { reference: rb.reference, ms });
  const few = Array.from({ length: 2 }, (_, k) => { const g = blank(128, 128); for (let i = 0; i < 8192; i++) g.data.set([i & 255, (i >> 8) + k * 32, 77, 255], i * 4); return g; });
  const fewStart = blank(128, 128); for (let i = 0; i < 64; i++) fewStart.data.set([i * 4, 0, 77, 255], i * 4);
  check('8e: 16384 frame colors together still checks; one more says nothing', rc.checkResult({ frames: few, start: fewStart }).reference === 'start'
    && rc.checkResult({ frames: [...few, (() => { const g = clone(few[0]); g.data.set([1, 2, 3, 255], 8192 * 4); return g; })()], start: fewStart }).reference === 'none');
  const edge = blank(64, 64);
  for (let i = 0; i < 1024; i++) edge.data.set([i & 31, (i >> 5) * 8, 100, 255], i * 4);
  const over = clone(edge); over.data.set([255, 255, 255, 255], 1024 * 4);
  check('8c: 1024 colors in the start still checks; 1025 says nothing', rc.checkResult({ frames: [edge, edge], start: edge }).reference === 'start' && rc.checkResult({ frames: [over, over], start: over }).reference === 'none');
}

// ── 9. Rules each caught by one test alone ──
{
  // A figure in a fine two-color check: no solid area anywhere, so only the
  // size can tell that frames 9 and 10 are drawn far too big.
  const checker = () => { const g = blank(64, 64); for (let y = 22; y < 42; y++) for (let x = 22; x < 42; x++) g.data.set((x + y) % 2 ? [200, 60, 60, 255] : [40, 40, 120, 255], (y * 64 + x) * 4); return g; };
  const frames = Array.from({ length: 16 }, checker);
  const big = rc.checkResult({ frames: frames.map((f, i) => (i === 8 || i === 9 ? zoom(f, 2.2) : f)), start: checker() });
  check('9a: a figure drawn far too big, in its own colors and mix, is caught by its size alone, as check 1', same(big.added, [8, 9]) && big.changed.length === 0 && big.measures[8].excess === 0 && big.measures[8].farArea === 0, big.measures[8]);
  // Colors either side of a 48-wide cell edge are still near.
  const block = (rgb) => { const g = blank(16, 16); for (let y = 4; y < 12; y++) for (let x = 4; x < 12; x++) g.data.set([...rgb, 255], (y * 16 + x) * 4); return g; };
  const edge = rc.checkResult({ frames: Array.from({ length: 4 }, () => block([49, 49, 49])), start: block([47, 47, 47]) });
  check('9b: a color just across a cell edge from a start color is near it', edge.measures.every((m) => m.nearShare === 1) && flagged(edge).length === 0, edge.measures[0]);
  // A start drawn bigger than the run (another Room to move): the character's
  // own size is the smaller one, so a disc in half the frames is still check 1.
  const { frames: walk } = loaded[0];
  const bigStart = zoom(walk[0], 1.4);
  const d = rc.checkResult({ frames: walk.map((f, i) => (i >= 8 ? disc(f, [158, 163, 192]) : f)), start: bigStart });
  check('9c: with a start drawn bigger than the run, a disc in frames 9 to 16 is check 1, not check 2', d.changed.length === 0 && d.added.length > 0 && d.added.every((i) => i >= 8), { added: d.added, changed: d.changed });
}

// ── 10. A start drawn smaller than the run (AUDIT 2026-12-23-039 R2-L1) ──
{
  const { frames: walk } = loaded[0];
  const pad = (f) => { const g = blank(192, 192); for (let y = 0; y < 64; y++) g.data.set(f.data.subarray(y * 256, y * 256 + 256), ((y + 64) * 192 + 64) * 4); return g; };
  const padded = walk.map(pad);
  const smallStart = pad(zoom(walk[0], 0.5));
  // A piece of the figure, in its own colors, just left of it: outside the
  // small start's box grown by a quarter, inside the frames' box grown.
  const piece = (f) => { const g = clone(f); for (let y = 0; y < 12; y++) for (let x = 0; x < 6; x++) { const s = (((y + 96) * 192) + 88 + x) * 4; const d = (((y + 92) * 192) + 26 + x) * 4; if (f.data[s + 3] >= 128) g.data.set(f.data.subarray(s, s + 4), d); else g.data.set(f.data.subarray(((96 * 192) + 92) * 4, ((96 * 192) + 92) * 4 + 4), d); } return g; };
  const r = rc.checkResult({ frames: padded.map((f, i) => (i === 5 ? piece(f) : f)), start: smallStart, checkAdded: true });
  check('10a: with a start drawn smaller than the run, the box is the larger of the start\'s and the frames\': a piece just beside the figure is quiet', flagged(r).length === 0, { flags: flagged(r), m: r.measures[5] });
}

// ── 5. Speed: a 16-frame, 256 px strip in under 150 ms (ticket section 5) ──
{
  const frames = loaded[0].frames.map((f) => scale(f, 4));
  const start = clone(frames[0]);
  rc.checkResult({ frames, start });
  const t0 = performance.now();
  rc.checkResult({ frames: frames.map((f, i) => (i < 2 ? disc(f) : f)), start });
  const ms = performance.now() - t0;
  check(`5a: 16 frames of 256 px in under 150 ms (${ms.toFixed(0)} ms here)`, ms < 150, ms);
}

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
