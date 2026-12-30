// scripts/result-check-test.mjs
//
// Offline tests for the result check's library, src/lib/resultCheck.ts
// (design/tickets/result-check.md, draft 2; HQ 2026-12-23-015, -018, -022,
// -034; HQ 2026-12-27-018: leftover background, and check 2 kept for the
// sheet check; HQ 2026-12-27-023 and AUDIT 2026-12-27-028: the fill's pink
// only, the pale half out, and the clean). Run from the repo root: `node scripts/result-check-test.mjs`. Bundles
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
const flagged = (r) => [...r.leftover, ...r.changed].map((i) => i + 1).sort((a, b) => a - b);
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, k) => a + k);
const left = (r) => r.leftover.map((i) => i + 1);

// Leftover background, painted onto copies.
const FILL_PINK = [248, 139, 250];
const WHITE = [254, 255, 254];
const isFig = (f, x, y) => x >= 0 && y >= 0 && x < f.width && y < f.height && f.data[(y * f.width + x) * 4 + 3] >= 128;
/** A one-pixel band in `rgb` just outside the figure (a fringe or a halo). */
function halo(f, rgb = FILL_PINK) {
  const g = clone(f);
  for (let y = 0; y < f.height; y++) for (let x = 0; x < f.width; x++) {
    if (isFig(f, x, y)) continue;
    if (isFig(f, x - 1, y) || isFig(f, x + 1, y) || isFig(f, x, y - 1) || isFig(f, x, y + 1)) put(g, x, y, rgb, 255, false);
  }
  return g;
}
/** `n` pixels in `rgb` on clear ground, ten to a row from (x0, y0). */
function dots(f, n, rgb = FILL_PINK, x0 = 1, y0 = 1) {
  const g = clone(f);
  for (let k = 0; k < n; k++) put(g, x0 + (k % 10), y0 + Math.floor(k / 10), rgb, 255, false);
  return g;
}
/** An n by n square in `rgb` with its top left at (x0, y0). */
function square(f, n, rgb = WHITE, x0 = 1, y0 = 1) {
  const g = clone(f);
  for (let y = y0; y < y0 + n; y++) for (let x = x0; x < x0 + n; x++) put(g, x, y, rgb, 255, false);
  return g;
}
/** Every pixel of color `from` turned to `to` (a character drawn in another color). */
function recolor(f, from, to) {
  const g = clone(f);
  for (let i = 0; i < g.data.length; i += 4) if (g.data[i + 3] >= 128 && g.data[i] === from[0] && g.data[i + 1] === from[1] && g.data[i + 2] === from[2]) g.data.set(to, i);
  return g;
}
/** The figure's colors, most used first. */
function colorsOf(f) {
  const m = new Map();
  for (let i = 0; i < f.data.length; i += 4) if (f.data[i + 3] >= 128) { const k = (f.data[i] << 16) | (f.data[i + 1] << 8) | f.data[i + 2]; m.set(k, (m.get(k) ?? 0) + 1); }
  return [...m.entries()].sort((x, y) => y[1] - x[1]).map(([k]) => [(k >> 16) & 255, (k >> 8) & 255, k & 255]);
}
/** The start's lightest pale color: leftover background in our renders is snapped to the character's own palette. */
function lightPale(f) {
  return colorsOf(f).filter((c) => Math.min(...c) >= 180 && Math.max(...c) - Math.min(...c) <= 50).sort((a, b) => b[0] + b[1] + b[2] - a[0] - a[1] - a[2])[0];
}
const clearAt = (f, x0, y0, n) => { for (let y = y0; y < y0 + n; y++) for (let x = x0; x < x0 + n; x++) if (isFig(f, x, y)) return false; return true; };

// The repo's strips: [name, file, cols, rows, attack]
const STRIPS = [
  ['the hero wizard walk', 'public/hero-wizard-walk.png', 4, 4, false],
  ['the side-view wizard walk', 'showcase/wizard-side-walk.png', 4, 4, false],
  ['the turning walk', 'public/style-examples/anim-4angle-walking-1.png', 4, 4, false],
  ['the sword attack with slash arcs', 'public/style-examples/anim-any-1.png', 4, 4, true],
];
const loaded = STRIPS.map(([name, file, cols, rows, attack]) => ({ name, attack, frames: cut(readPng(file), cols, rows) }));

// ── 1. The thresholds are frozen: the values the ten runs were judged at (build/background-card-gate.md) ──
check('1a: the thresholds are the frozen values', JSON.stringify(rc.THRESHOLDS) === JSON.stringify({
  near: 48, figureAlpha: 128, backgroundNear: 24,
  fillOver: 60, fillRedBlue: 90, fillMinPixels: 60, fillShare: 0.004,
  changedNearShare: 0.5, growMax: 2.5, fadeMin: 0.6, runMin: 2, groupNear: 24, mixMax: 0.5,
  maxReferenceColors: 1024, maxFrameColors: 16384, keptMin: 0.6,
}), rc.THRESHOLDS);
check('1b: the library is pure: no import but leftoverSettle, the clean it shares with the editor and pure too (HQ 2026-12-30-046), no DOM, no network',
  (src.match(/^\s*import /gm) ?? []).length === 1 && /^import \{[^}]*\} from '\.\/leftoverSettle';$/m.test(src) && !/\b(document|window|fetch|XMLHttpRequest|HTMLCanvasElement)\b/.test(src.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')));
check('1c: the rule that marked a redrawn cape is gone: no over-full shades, no far-color area, no box', !/excess|farArea|boxGrow|addedShare|solidRadius/.test(src));
check('1d: the pale half is gone (AUDIT 2026-12-27-028 M1: it marked a white beard and dust, and Clean cut into them)', !/paleOutside|paleMin|paleBlock|paleShare|\bpale:/.test(src));

// ── 2. Good strips stay quiet ──
for (const { name, attack, frames } of loaded) {
  const noStart = rc.checkResult({ frames, checkLeftover: !attack });
  check(`2a: ${name}, no start: quiet, compared with frame 1`, flagged(noStart).length === 0 && noStart.reference === 'frame-1', flagged(noStart));
  const withStart = rc.checkResult({ frames, start: clone(frames[0]), checkLeftover: !attack });
  check(`2b: ${name}, a clean frame kept aside as the start: quiet`, flagged(withStart).length === 0 && withStart.reference === 'start', flagged(withStart));
}
{
  const { frames } = loaded[0];
  const r = rc.checkResult({ frames: fade(frames[0], 8), start: clone(frames[0]) });
  check('2c: a Destroy that fades (made from a good frame): quiet', flagged(r).length === 0, flagged(r));
  const bg = [255, 0, 255];
  const r2 = rc.checkResult({ frames: fade(frames[0], 8, bg), start: clone(frames[0]), background: bg });
  check('2d: the same fade into the fill as an opaque background: quiet (its mixes count as the start\'s colors)', flagged(r2).length === 0, flagged(r2));
  const r3 = rc.checkResult({ frames: [...frames.slice(0, 12), blank(64, 64), blank(64, 64), blank(64, 64), blank(64, 64)], start: clone(frames[0]) });
  check('2e: empty frames are quiet for both checks', flagged(r3).length === 0 && r3.measures[15].count === 0, flagged(r3));
}

// ── 3. Leftover background is found (on the walks, with a clean frame kept aside as the start) ──
for (const { name, frames } of loaded.slice(0, 2)) {
  const start = clone(frames[0]);
  const light = lightPale(start);
  const corner = clearAt(frames[6], 1, 1, 10);
  check(`3: ${name}: frame 7's top left corner is clear ground, and the start has a pale color of its own`, corner && !!light, light);
  const cases = [
    ['a fringe of the fill\'s pink around the figure in frames 1 and 2', frames.map((f, i) => (i < 2 ? halo(f) : f)), [1, 2]],
    ['60 sparks of the fill\'s pink in frame 5', frames.map((f, i) => (i === 4 ? dots(f, 60) : f)), [5]],
    ['a fill-pink square on clear ground in frame 7', frames.map((f, i) => (i === 6 ? square(f, 8, FILL_PINK) : f)), [7]],
  ];
  for (const [label, fr, want] of cases) {
    const r = rc.checkResult({ frames: fr, start });
    check(`3: ${name}: ${label} is found, and nothing else`, same(left(r), want) && r.changed.length === 0, { got: left(r), want });
  }
}

// ── 4. What is not leftover background stays quiet (the ten runs: build/result-check-ten-runs.md) ──
{
  const { frames } = loaded[0];
  const start = clone(frames[0]);
  const quiet = (label, fr, st = start, opts = {}) => { const r = rc.checkResult({ frames: fr, start: st, ...opts }); check(`4: ${label}: quiet`, r.leftover.length === 0, { leftover: left(r), m: r.measures.find((m) => m.fill || m.pale) }); };
  // The wrong marks of the first version: a cape redrawn in one flatter shade.
  const [c1, c2] = colorsOf(start).filter((c) => Math.min(...c) < 180);
  quiet('4a: the most used shade spread over the next one in frames 6 to 9 (a cape redrawn in one red)', frames.map((f, i) => (i >= 5 && i <= 8 ? recolor(f, c2, c1) : f)));
  quiet('4b: a blue-gray disc, a glow ring and a red slash (not background, and not looked for)', frames.map((f, i) => (i === 1 ? disc(f, [158, 163, 192]) : i === 2 ? ring(f) : i === 3 ? slash(f) : f)));
  quiet('4c: 59 sparks of the fill\'s pink (one under the floor)', frames.map((f, i) => (i === 4 ? dots(f, 59) : f)));
  const light = lightPale(start);
  // Pale is not looked for (AUDIT 2026-12-27-028 M1): a character's own pale art, its beard, its dust, its hat.
  quiet('4r: an 8 px square in the start\'s lightest pale color on the outside (pale is not looked for)', frames.map((f, i) => (i === 6 ? square(f, 8, light) : f)));
  quiet('4s: a disc in that color behind the figure in frames 1 and 2', frames.map((f, i) => (i < 2 ? disc(f, light) : f)));
  quiet('4d: a 7 px square in the start\'s lightest pale color', frames.map((f, i) => (i === 6 ? square(f, 7, light) : f)));
  quiet('4e: a thin line of that color two pixels wide, like a blade', frames.map((f, i) => (i === 4 ? square(square(f, 2, light, 2, 1), 2, light, 2, 3) : f)));
  // A pale square walled in by a dark one: not on the outside.
  const walled = (f) => square(square(f, 12, [30, 30, 40], 1, 1), 8, light, 3, 3);
  quiet('4f: a square of that color walled in by a dark one (not on the outside)', frames.map((f, i) => (i === 6 ? walled(f) : f)), walled(start));
  // A pale thing in a color the character does not have is new to it (steam, a glow, a prop), not background.
  quiet('4p: the ticket\'s pale disc, in a color the start does not have', frames.map((f, i) => (i < 2 ? disc(f) : f)));
  quiet('4q: an 8 px pale square in a color the start does not have', frames.map((f, i) => (i === 6 ? square(f, 8, [222, 210, 240]) : f)));
  // A character that is itself the fill's pink, or white.
  const main = colorsOf(start)[0];
  quiet('4g: a character drawn in the fill\'s pink, start and frames', frames.map((f) => recolor(f, main, FILL_PINK)), recolor(start, main, FILL_PINK));
  quiet('4h: a character drawn in white, start and frames', frames.map((f) => recolor(f, main, WHITE)), recolor(start, main, WHITE));
  // A white figure with no outline, moving: its flat white is the start's own.
  const box = (dx, n = 20) => square(blank(64, 64), n, WHITE, 20 + dx, 22 - (n - 20) / 2);
  quiet('4i: a white square figure with no outline, moving a pixel a frame', Array.from({ length: 8 }, (_, k) => box(k - 4)), box(0));
  quiet('4o: the same figure growing to over twice its area: its flat white is the start\'s own color there', Array.from({ length: 4 }, (_, k) => box(-10, 20 + 4 * k)), box(0));
  // Off, or with no start.
  const marked = frames.map((f, i) => (i < 2 ? halo(f) : f));
  quiet('4j: the check off (Attack and Destroy): a pink fringe is not looked for', marked, start, { checkLeftover: false });
  const noStart = rc.checkResult({ frames: marked });
  check('4k: with no start, leftover background is not looked for (a pink fringe in frames 1 and 2)', noStart.leftover.length === 0 && noStart.reference === 'frame-1', noStart.leftover);
  // An opaque sheet on the fill: the fill is background, its fringe is not.
  const bg = [255, 0, 255];
  const onFill = (f) => { const g = clone(f); for (let i = 0; i < g.data.length; i += 4) if (g.data[i + 3] < 128) g.data.set([...bg, 255], i); return g; };
  const rbg = rc.checkResult({ frames: frames.map(onFill), start: onFill(start), background: bg });
  check('4l: an opaque sheet on the fill is quiet: the fill is the background', flagged(rbg).length === 0, flagged(rbg));
  const rsq = rc.checkResult({ frames: frames.map((f, i) => onFill(i === 6 ? square(f, 8, light) : f)), start: onFill(start), background: bg });
  check('4m: on the fill, an 8 px pale square is quiet (pale is not looked for)', rsq.leftover.length === 0, left(rsq));
  const rfr = rc.checkResult({ frames: frames.map((f, i) => onFill(i < 2 ? halo(f) : f)), start: onFill(start), background: bg });
  check('4n: on the fill, a pink fringe reads as the figure\'s edge mixing into it, so it is not counted (a limit, in the header)', rfr.leftover.length === 0, left(rfr));
}

// ── 5. Check 2, kept for the sheet check (the card does not show it) ──
{
  const { frames } = loaded[0];
  const start = clone(frames[0]);
  const s = rc.checkResult({ frames: frames.map((f, i) => (i >= 8 ? swap(f) : f)), start });
  check('5a: another palette in frames 9 to 16 is check 2, "the character changed", and not leftover background', same(s.changed, range(8, 15)) && s.leftover.length === 0, s.changed);
  const one = rc.checkResult({ frames: frames.map((f, i) => (i === 9 ? swap(f) : f)), start });
  check('5b: check 2 flags only runs of two or more neighboring frames: one odd frame (a hit flash) is quiet', one.changed.length === 0 && one.leftover.length === 0, one.changed);
  const two = rc.checkResult({ frames: frames.map((f, i) => (i === 9 || i === 10 ? swap(f) : f)), start });
  check('5c: two neighbors are a run', same(two.changed, [9, 10]), two.changed);
  const big = scale(start, 2);
  const other = rc.checkResult({ frames, start: big });
  check('5d: a start of another size gives its colors only ("start-colors"), and the walk stays quiet', other.reference === 'start-colors' && flagged(other).length === 0, other.reference);
  check('5e: no frames, or an empty start and frame 1: nothing to say', rc.checkResult({ frames: [] }).reference === 'none'
    && rc.checkResult({ frames: [blank(8, 8), blank(8, 8)], start: blank(8, 8) }).reference === 'none');
  const small = blank(64, 64);
  for (let y = 28; y < 36; y++) for (let x = 28; x < 36; x++) small.data.set([40, 40, 80, 255], (y * 64 + x) * 4);
  const r = rc.checkResult({ frames, start: small, checkLeftover: false });
  const m = r.measures.filter((x) => x.count);
  check('5f: sizes compare with the larger of the start\'s figure and the frames\' median', Math.abs(m.map((x) => x.size).sort((a, b) => a - b)[m.length >> 1] - 1) < 0.05, m.map((x) => x.size.toFixed(2)));
  const rf = rc.checkResult({ frames: fade(frames[0], 12), start });
  check('5g: a long fade pulls the median down, and the start holds the size: frame 1 measures 1', Math.abs(rf.measures[0].size - 1) < 1e-9 && flagged(rf).length === 0, rf.measures[0]);
  const away = Array.from({ length: 12 }, (_, k) => zoom(frames[0], 1 - 0.065 * k));
  const ra = rc.checkResult({ frames: away, start });
  check('5h: a figure that shrinks away: quiet, and the start holds the size (frame 1 measures 1)', flagged(ra).length === 0 && Math.abs(ra.measures[0].size - 1) < 1e-9, { flags: flagged(ra), size: ra.measures[0].size });
  const shrunk = rc.checkResult({ frames: frames.map((f, i) => (i >= 12 ? swap(zoom(f, 0.7)) : f)), start });
  const small4 = shrunk.measures.slice(12);
  check('5i: a small figure in other colors (under 60% of the size, its mix past the limit) is never check 2', shrunk.changed.length === 0 && small4.every((x) => x.size < 0.6 && x.mix > 0.5), small4);
  const grow = rc.checkResult({ frames: frames.map((f, i) => (i === 8 || i === 9 ? zoom(f, 2) : f)), start });
  check('5j: a figure drawn at twice the size in its own colors: its shades are all still there, so not check 2, and not leftover background', grow.changed.length === 0 && grow.leftover.length === 0 && grow.measures[8].size > 2.5 && grow.measures[8].shadesKept, grow.measures[8]);
  const block = (rgb) => { const g = blank(16, 16); for (let y = 4; y < 12; y++) for (let x = 4; x < 12; x++) g.data.set([...rgb, 255], (y * 16 + x) * 4); return g; };
  const edge = rc.checkResult({ frames: Array.from({ length: 4 }, () => block([49, 49, 49])), start: block([47, 47, 47]) });
  check('5k: a color just across a cell edge from a start color is near it', edge.measures.every((x) => x.nearShare === 1) && flagged(edge).length === 0, edge.measures[0]);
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

// ── 7. The clean: the leftover the check counts, cleaned in place on the frames named (HQ 2026-12-27-023) ──
{
  const { frames } = loaded[0];
  const start = clone(frames[0]);
  const light = lightPale(start);
  const alpha = (f, x, y) => f.data[(y * f.width + x) * 4 + 3];
  const rgbAt = (f, x, y) => Array.from(f.data.subarray((y * f.width + x) * 4, (y * f.width + x) * 4 + 3));
  const diff = (a, b) => { let n = 0; for (let i = 0; i < a.data.length; i += 4) if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2] || a.data[i + 3] !== b.data[i + 3]) n++; return n; };
  // A fringe in frame 2, sparks in frame 5, a fill-pink square in frame 7.
  const dirty = frames.map((f, i) => (i === 1 ? halo(f) : i === 4 ? dots(f, 60) : i === 6 ? square(f, 8, FILL_PINK) : f));
  const work = dirty.map(clone);
  const r = rc.cleanLeftover({ frames: work, start }, [1, 4, 6]);
  check('7a: the clean takes the pink fringe, the sparks and the pink square, so the check is quiet after it',
    rc.checkResult({ frames: work, start }).leftover.length === 0 && r.cleared > 0, { r, after: left(rc.checkResult({ frames: work, start })) });
  // HQ 2026-12-30-046: a speck closed in by one shade takes the color around
  // it. The fringe filled one one-pixel hole inside a single shade of the
  // wizard (27, 44): that pixel now has the shade, the rest is as it was.
  const shadeAt = (f, x, y) => Array.from(f.data.subarray((y * f.width + x) * 4, (y * f.width + x) * 4 + 4));
  // AUDIT S7-L4 (HQ 2026-12-30-128): a speck of one or two pixels closed in by the art opens only when it is the key
  // itself, so the fringe's pink in the wizard's tiny see-through holes is left as it was and marked (34 pixels).
  const marked1 = new Set((r.askedAt.find((a) => a.frame === 1) || { idx: [] }).idx);
  let unmarkedDiff = 0;
  for (let p = 0; p < work[1].width * work[1].height; p++) if ([0, 1, 2, 3].some((c) => work[1].data[p * 4 + c] !== frames[1].data[p * 4 + c]) && !marked1.has(p)) unmarkedDiff++;
  const markedLeft = [...marked1].every((p) => [0, 1, 2, 3].every((c) => work[1].data[p * 4 + c] === dirty[1].data[p * 4 + c]));
  check('7b: what it clears is see-through, and every other pixel is as it was (the frames match the clean ones), but for one one-pixel hole inside a single shade, which takes that shade (HQ 2026-12-30-046), and the specks in tiny holes, left and marked (S7-L4)',
    [4, 6].every((i) => diff(work[i], frames[i]) === 0) && unmarkedDiff === 1 && marked1.size === 34 && r.asked === 34 && markedLeft && alpha(frames[1], 27, 44) === 0 && shadeAt(work[1], 27, 44).join() === shadeAt(work[1], 27, 43).join() && alpha(work[4], 1, 1) === 0, { diffs: [1, 4, 6].map((i) => diff(work[i], frames[i])), unmarkedDiff, marked: marked1.size, asked: r.asked });
  const only = dirty.map(clone);
  rc.cleanLeftover({ frames: only, start }, [4]);
  check('7c: frames not named are left as they are', diff(only[1], dirty[1]) === 0 && diff(only[6], dirty[6]) === 0 && diff(only[4], frames[4]) === 0);
  const again = work.map(clone);
  const r2 = rc.cleanLeftover({ frames: again, start }, [1, 4, 6]);
  check('7d: a second clean changes nothing', r2.cleared === 0 && r2.despilled === 0 && again.every((f, i) => diff(f, work[i]) === 0), r2);
  // A dark magenta on the outline (the fill blended into it). HQ 2026-12-30-063
  // (research 13): a dark color that is the whole outline is the art's own
  // (an outline drawn in violet) and is left; the key mixed into part of an
  // outline, in two strengths, keeps its place and alpha and takes the clean
  // color among its neighbors, or goes where it is a fringe against the
  // outline (HQ -046), the outline then the edge: no hole.
  const darkPink = [120, 10, 130], darkPink2 = [96, 14, 118];
  const outlined = (f, part) => { const g = clone(f); for (let y = 0; y < f.height; y++) for (let x = 0; x < f.width; x++) { if (!isFig(f, x, y)) continue; if (part && y >= f.height / 2) continue; if (!isFig(f, x - 1, y) || !isFig(f, x + 1, y) || !isFig(f, x, y - 1) || !isFig(f, x, y + 1)) put(g, x, y, part && (x + y) % 2 ? darkPink2 : darkPink, 255, false); } return g; };
  const od = frames.map((f, i) => (i === 2 ? outlined(f, false) : f)).map(clone);
  const before = clone(od[2]);
  const rWhole = rc.cleanLeftover({ frames: od, start }, [2]);
  const op = frames.map((f, i) => (i === 2 ? outlined(f, true) : f)).map(clone);
  const beforeP = clone(op[2]);
  rc.cleanLeftover({ frames: op, start }, [2]);
  const darkAt = (f, x, y) => x >= 0 && y >= 0 && x < f.width && y < f.height && f.data[(y * f.width + x) * 4 + 3] >= 128 && 0.299 * f.data[(y * f.width + x) * 4] + 0.587 * f.data[(y * f.width + x) * 4 + 1] + 0.114 * f.data[(y * f.width + x) * 4 + 2] <= 90;
  const isPink = (d, i) => (d[i] === darkPink[0] && d[i + 1] === darkPink[1] && d[i + 2] === darkPink[2]) || (d[i] === darkPink2[0] && d[i + 1] === darkPink2[1] && d[i + 2] === darkPink2[2]);
  let keptAlpha = 0, unpinked = true, gone = 0, goneOnOutline = true;
  for (let i = 0; i < beforeP.data.length; i += 4) {
    if (!isPink(beforeP.data, i)) continue;
    const x = (i / 4) % beforeP.width, y = Math.floor(i / 4 / beforeP.width);
    if (op[2].data[i + 3] === 255) {
      keptAlpha++;
      if (Math.min(op[2].data[i], op[2].data[i + 2]) - op[2].data[i + 1] >= 20) unpinked = false;
    } else {
      gone++;
      let dark = false;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (darkAt(op[2], x + dx, y + dy)) dark = true;
      if (!dark) goneOnOutline = false;
    }
  }
  check('7e: the whole outline in one dark magenta is the art\'s own (research 13: an outline drawn in violet) and is left; the key mixed into part of the outline keeps its place and alpha and takes a clean color (no magenta excess of 20 or more), or goes as a fringe against the outline, the outline then the edge: no hole (HQ 2026-12-30-046, -063)',
    rWhole.cleared + rWhole.despilled + rWhole.filled === 0 && diff(od[2], before) === 0 && keptAlpha > gone && keptAlpha > 0 && unpinked && goneOnOutline, { rWhole, keptAlpha, gone, unpinked, goneOnOutline });
  // Bright pink closed in by the art: fill left in a gap, cleared as the residue cleaner clears it.
  const inner = (f) => square(square(f, 12, [30, 30, 40], 1, 1), 8, FILL_PINK, 3, 3);
  const io = frames.map((f, i) => (i === 6 ? inner(f) : f)).map(clone);
  rc.cleanLeftover({ frames: io, start }, [6]);
  check('7f: bright pink closed in by the art is cleared (fill left in a gap), and the art around it stays', alpha(io[6], 5, 5) === 0 && alpha(io[6], 1, 1) === 255, [alpha(io[6], 5, 5), alpha(io[6], 1, 1)]);
  // REV 2026-12-27-042 L2 (c2, c6): a dark pink area that touches no art is
  // cleared, not de-pinked; and areas join on eight sides, so a dark pink
  // pixel touching the art only at a corner keeps its place.
  const G7 = [0, 160, 0];
  const art7 = () => square(blank(24, 24), 4, G7, 10, 10);
  const loose = art7(); put(loose, 2, 2, darkPink, 255, false); put(loose, 3, 2, darkPink, 255, false);
  const corner = art7(); put(corner, 9, 9, darkPink, 255, false);
  const lw = [art7(), loose].map(clone), cw = [art7(), corner].map(clone);
  rc.cleanLeftover({ frames: lw, start: art7() }, [1]);
  rc.cleanLeftover({ frames: cw, start: art7() }, [1]);
  check('7r: a dark pink area that touches no art is cleared, not left as gray specks (REV -042 L2, c2)', alpha(lw[1], 2, 2) === 0 && alpha(lw[1], 3, 2) === 0, [alpha(lw[1], 2, 2), rgbAt(lw[1], 2, 2)]);
  check('7s: a dark pink pixel touching the art only at a corner keeps its place and loses its magenta: areas join on eight sides (REV -042 L2, c6)',
    alpha(cw[1], 9, 9) === 255 && Math.min(rgbAt(cw[1], 9, 9)[0], rgbAt(cw[1], 9, 9)[2]) - rgbAt(cw[1], 9, 9)[1] <= 0, [alpha(cw[1], 9, 9), rgbAt(cw[1], 9, 9)]);
  // The character's own colors are never touched: a character in the fill's pink.
  const main = colorsOf(start)[0];
  const pinkFrames = frames.map((f) => recolor(f, main, FILL_PINK));
  const pw = pinkFrames.map(clone);
  const pr = rc.cleanLeftover({ frames: pw, start: recolor(start, main, FILL_PINK) }, range(0, 15));
  check('7g: a character drawn in the fill\'s pink: the clean changes nothing', pr.cleared === 0 && pr.despilled === 0 && pw.every((f, i) => diff(f, pinkFrames[i]) === 0), pr);
  // Pink close to the character's own pink is left alone, and the clean says
  // so for that frame, so the card can tell the person (DESIGN 2026-12-27-036).
  const near = [240, 130, 244];
  const nearFrames = pinkFrames.map((f, i) => (i === 4 ? dots(f, 120, near) : f));
  const nw = nearFrames.map(clone);
  const nr = rc.cleanLeftover({ frames: nw, start: recolor(start, main, FILL_PINK) }, [1, 4]);
  check('7m: pink close to the character\'s own pink (not its exact color) is left alone, and the clean names that frame as held back',
    nr.cleared === 0 && diff(nw[4], nearFrames[4]) === 0 && JSON.stringify(nr.heldBack) === '[4]', nr);
  check('7n: the character\'s own exact pink is not held back; far pink cleaned is not held back either', JSON.stringify(pr.heldBack) === '[]' && JSON.stringify(r.heldBack) === '[]', [pr.heldBack, r.heldBack]);
  // AUDIT 2026-12-27-039 L1: the count and the exact colors, pinned.
  const n59 = pinkFrames.map((f, i) => (i === 4 ? dots(f, 59, near) : f)).map(clone);
  const r59 = rc.cleanLeftover({ frames: n59, start: recolor(start, main, FILL_PINK) }, [4]);
  check('7p: 59 pixels of pink close to the character\'s own are not enough to name a frame (AUDIT -039 L1)', JSON.stringify(r59.heldBack) === '[]', r59);
  // A small start and big frames: a green figure with a pink badge of the
  // fill's own pink, 10 by 10 in every frame.
  const GREEN = [0, 160, 0];
  const badge = (f, x0, y0) => square(f, 10, FILL_PINK, x0, y0);
  const smallStart = badge(square(blank(32, 32), 20, GREEN, 6, 6), 11, 11);
  const bigFrame = () => badge(square(blank(160, 160), 150, GREEN, 5, 5), 70, 70);
  const big = [bigFrame(), bigFrame(), bigFrame(), bigFrame()];
  const ex = big.map((f, i) => (i === 2 ? dots(f, 70, [255, 0, 255], 20, 20) : f)).map(clone);
  const rex = rc.cleanLeftover({ frames: ex, start: smallStart }, [2]);
  // HQ 2026-12-30-046: the far pink here is a flat block inside one shade,
  // which the clean cannot tell from a drawn patch: it is marked (asked),
  // not cleared. What is held back is what this test is about.
  check('7o: 100 pixels of the character\'s own exact pink in a frame cleaned of far pink: nothing is held back (AUDIT -039 L1)',
    rex.cleared + rex.asked >= 70 && JSON.stringify(rex.heldBack) === '[]', rex);
  const r75 = rc.cleanLeftover({ frames: big.map((f, i) => (i === 1 ? dots(f, 75, near, 20, 20) : f)).map(clone), start: smallStart }, [1]);
  const r120 = rc.cleanLeftover({ frames: big.map((f, i) => (i === 1 ? dots(f, 120, near, 20, 20) : f)).map(clone), start: smallStart }, [1]);
  check('7q: the count to name a frame comes from the same size as the check\'s own (the frames\' median, 22,500 pixels, so 90): 75 near pixels are not enough, 120 are (AUDIT -039 L1)',
    JSON.stringify(r75.heldBack) === '[]' && JSON.stringify(r120.heldBack) === '[1]', [r75.heldBack, r120.heldBack]);
  // The clean walk, and a pale square on the outside in its own pale color: nothing changes.
  const pale = rc.cleanLeftover({ frames: frames.map(clone), start }, range(0, 15));
  check('7h: on the clean walk the clean changes nothing', pale.cleared === 0 && pale.despilled === 0, pale);
  const own = frames.map((f, i) => (i === 6 ? square(f, 8, light) : f));
  const ow = own.map(clone);
  const orr = rc.cleanLeftover({ frames: ow, start }, [6]);
  check('7k: a pale square in the start\'s own color is never cleaned (AUDIT 2026-12-27-028 M1, L1)', orr.cleared === 0 && orr.despilled === 0 && diff(ow[6], own[6]) === 0, orr);
  const off = dirty.map(clone);
  const ro = rc.cleanLeftover({ frames: off }, [1, 4, 6]);
  check('7i: with no start, nothing is cleaned (nothing was looked for)', ro.cleared === 0 && ro.despilled === 0 && off.every((f, i) => diff(f, dirty[i]) === 0), ro);
  // On an opaque sheet a cleared pixel takes the background color.
  const bg = [255, 0, 255];
  // A green square on the fill as an opaque background, with 60 sparks of a pink no fade of green into the fill comes near.
  const green = () => { const g = blank(32, 32); for (let i = 0; i < g.data.length; i += 4) g.data.set([...bg, 255], i); return square(g, 10, [0, 200, 0], 11, 11); };
  const ob = [green(), dots(green(), 60, [200, 60, 120])];
  rc.cleanLeftover({ frames: ob, start: green(), background: bg }, [1]);
  check('7j: on an opaque sheet, cleared sparks take the background color', rgbAt(ob[1], 1, 1).join() === bg.join() && alpha(ob[1], 1, 1) === 255 && diff(ob[1], green()) === 0, rgbAt(ob[1], 1, 1));
}

// ── 9. Pink a person draws is not leftover: with the delivered sheet given, only pink it had at that pixel counts (REV 2026-12-27-047 LO6-L1, option 2; HQ 2026-12-29-002) ──
{
  const { frames } = loaded[0];
  const start = clone(frames[0]);
  const diff = (a, b) => { let n = 0; for (let i = 0; i < a.data.length; i += 4) if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2] || a.data[i + 3] !== b.data[i + 3]) n++; return n; };
  // 60 sparks of the fill's pink in frame 5 of the picture; the delivered sheet had none there.
  const drawn = frames.map((f, i) => (i === 4 ? dots(f, 60) : f));
  check('9a: without the delivered sheet, pink is marked as before', same(left(rc.checkResult({ frames: drawn, start })), [5]), left(rc.checkResult({ frames: drawn, start })));
  check('9b: with the delivered sheet given, pink it did not have at that pixel is not leftover', left(rc.checkResult({ frames: drawn, start, delivered: frames })).length === 0, left(rc.checkResult({ frames: drawn, start, delivered: frames })));
  check('9c: pink the delivered sheet had at that pixel still counts', same(left(rc.checkResult({ frames: drawn, start, delivered: drawn })), [5]));
  const w9 = drawn.map(clone);
  const r9 = rc.cleanLeftover({ frames: w9, start, delivered: frames }, [4]);
  check('9d: Clean leaves drawn pink alone', r9.cleared === 0 && r9.despilled === 0 && diff(w9[4], drawn[4]) === 0, r9);
  const w9b = drawn.map(clone);
  rc.cleanLeftover({ frames: w9b, start, delivered: drawn }, [4]);
  check('9e: and still cleans pink the delivered sheet had', diff(w9b[4], frames[4]) === 0, diff(w9b[4], frames[4]));
  // The delivered sheet had the first 30 sparks only: the other 30 were drawn.
  const half = frames.map((f, i) => (i === 4 ? dots(f, 30) : f));
  const w9c = drawn.map(clone);
  rc.cleanLeftover({ frames: w9c, start, delivered: half }, [4]);
  check('9f: on one frame, only the pixels the delivered sheet had pink are cleaned', diff(w9c[4], drawn[4]) === 30 && diff(w9c[4], frames[4]) === 30, [diff(w9c[4], drawn[4]), diff(w9c[4], frames[4])]);
  check('9g: 30 delivered sparks are under the count that marks a frame, so the frame is quiet', left(rc.checkResult({ frames: drawn, start, delivered: half })).length === 0);
  // A delivered frame of another size than the picture's frame is not used.
  const other = frames.map((f) => blank(f.width + 2, f.height));
  check('9h: a delivered frame of another size is not used, and pink counts as before', same(left(rc.checkResult({ frames: drawn, start, delivered: other })), [5]));
  // Pink close to the character's own, drawn by the person: not held back either.
  const main = colorsOf(start)[0];
  const pinkStart = recolor(start, main, FILL_PINK);
  const pinkFrames = frames.map((f) => recolor(f, main, FILL_PINK));
  const nearDrawn = pinkFrames.map((f, i) => (i === 4 ? dots(f, 120, [240, 130, 244]) : f));
  const rh = rc.cleanLeftover({ frames: nearDrawn.map(clone), start: pinkStart, delivered: pinkFrames }, [4]);
  check('9i: near pink the person drew is not counted as held back', JSON.stringify(rh.heldBack) === '[]', rh);
}

// ── 6. Speed: a 16-frame, 256 px strip in under 150 ms (ticket section 5) ──
{
  const frames = loaded[0].frames.map((f) => scale(f, 4));
  const start = clone(frames[0]);
  rc.checkResult({ frames, start });
  const t0 = performance.now();
  rc.checkResult({ frames: frames.map((f, i) => (i < 2 ? halo(disc(f)) : f)), start });
  const ms = performance.now() - t0;
  check(`6a: 16 frames of 256 px in under 150 ms (${ms.toFixed(0)} ms here)`, ms < 150, ms);
}

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
