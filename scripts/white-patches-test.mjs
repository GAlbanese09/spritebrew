// scripts/white-patches-test.mjs
//
// Offline tests for src/lib/whitePatches.ts, the white patch finder (rule
// R8, HQ 2026-12-30-050, -084, -086; BUILD-2's counts in rooms -083 and
// -085): white it is sure of is taken, white it cannot tell is marked, and
// white the person drew is never taken.
// Run from the repo root: `node scripts/white-patches-test.mjs`. Bundles the
// module with esbuild into local/.white-patches-test/ (gitignored); every
// picture is made up here as RGBA arrays. Prints only case names and pass or
// fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.white-patches-test');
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
const L = await load('src/lib/whitePatches.ts');
const src = (rel) => (fs.existsSync(path.join(ROOT, rel)) ? fs.readFileSync(path.join(ROOT, rel), 'utf8') : '');

let failed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  ${JSON.stringify(detail)}`}`);
  if (!ok) failed++;
}
function attempt(name, fn) {
  try {
    const r = fn();
    if (r && typeof r === 'object' && 'ok' in r) check(name, r.ok, r.detail);
    else check(name, !!r);
  } catch (e) {
    check(name, false, String(e && e.message ? e.message : e).slice(0, 160));
  }
}

// ---- A made-up figure: a body and an arm with a hollow between them, open below ----
const W = 48, H = 48;
const OUTL = [28, 28, 36], ARMOR = [120, 126, 138], SHADE = [92, 98, 112], WHITE = [255, 255, 255], RIM = [232, 239, 246];
function frame(i, { patch = false, rim = false, slash = '', highlights = true, beard = false, foot = false, pale = false, closed = false, cut = [], bits = [] } = {}) {
  const d = new Uint8ClampedArray(W * H * 4), kind = new Uint8Array(W * H);
  const set = (x, y, c, k = 0) => { if (x < 0 || y < 0 || x >= W || y >= H) return; d.set([...c, 255], (y * W + x) * 4); if (k) kind[y * W + x] = k; };
  const bob = [0, 0, 1, 1, 1, 0, 0, 0, 1, 1, 1, 0][i % 12];
  const rect = (x0, y0, x1, y1, c) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) set(x, y + bob, c); };
  rect(14, 8, 29, 40, OUTL); rect(15, 9, 28, 39, ARMOR); rect(15, 30, 28, 39, SHADE); // body
  rect(33, 14, 37, 40, OUTL); rect(34, 15, 36, 39, ARMOR); // arm, 3 px from the body
  rect(29, 14, 33, 15, OUTL); // shoulder joins them at the top: a hollow below it, open at the bottom
  if (highlights) for (const [x, y] of [[18, 12], [19, 12], [18, 13], [24, 20], [24, 21], [35, 22], [35, 23]]) set(x, y + bob, WHITE, 7);
  if (beard) { for (let y = 30; y <= 36; y++) for (let x = 18; x <= 24; x++) set(x, y + bob, [246, 246, 244], 8); if (i >= 3) for (let y = 37; y <= 40; y++) for (let x = 18; x <= 24; x++) set(x, y + bob, [246, 246, 244], 8); }
  if (foot) for (let y = 41; y <= 42; y++) for (let x = 15; x <= 17; x++) set(x, y + bob, WHITE, 9);
  if (pale) for (let y = 16; y <= 40; y++) { set(29, y + bob, [221, 226, 232], 11); set(33, y + bob, [221, 226, 232], 11); }
  if (patch) for (let y = 16; y <= 40; y++) for (let x = 30; x <= 32; x++) set(x, y + bob, WHITE, 6);
  if (rim) { for (let x = 14; x <= 29; x++) { set(x, 7 + bob, RIM, 6); set(x, 6 + bob, WHITE, 6); set(x, 5 + bob, WHITE, 6); } }
  if (slash === 'out') for (let y = 20; y <= 28; y++) { const r = Math.round(4 - Math.abs(y - 24) * 0.8); for (let x = 38; x <= 38 + Math.max(0, r); x++) set(x, y + bob, WHITE, 10); }
  if (slash === 'across') for (let y = 10; y <= 38; y++) { const cx = Math.round(16 + (y - 10) * 0.4); for (let x = cx; x <= cx + 2; x++) set(x, y + bob, WHITE, 10); }
  if (closed) rect(29, 39, 33, 40, OUTL); // the gap closed below too: a closed hollow
  for (const [x, y] of cut) d.fill(0, ((y + bob) * W + x) * 4, ((y + bob) * W + x) * 4 + 4);
  for (const [x, y] of bits) set(x, y + bob, WHITE, 12); // small white the person drew (a sparkle) or left
  return { width: W, height: H, data: d, kind };
}
const sheet = (fn) => Array.from({ length: 12 }, (_, i) => fn(i));
const tally = (frames, marks) => {
  const t = {};
  frames.forEach((f, i) => { for (let p = 0; p < f.width * f.height; p++) { const k = f.kind[p]; const v = marks[i][p]; if (!k && !v) continue; const key = `${k || 'other'}:${v === 1 ? 'take' : v === 2 ? 'ask' : 'left'}`; t[key] = (t[key] || 0) + 1; } });
  return t;
};
const run = (frames, size = 1) => tally(frames, L.whitePatches(frames, size));
// The same frame drawn k image pixels per art pixel.
const scale = (f, k) => { if (k === 1) return f; const S = f.width * k, d = new Uint8ClampedArray(S * S * 4), kind = new Uint8Array(S * S); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const q = Math.floor(y / k) * f.width + Math.floor(x / k); d.set(f.data.subarray(q * 4, q * 4 + 4), (y * S + x) * 4); kind[y * S + x] = f.kind[q]; } return { width: S, height: S, data: d, kind }; };

attempt('1a white in the hollow from frame 3 on, after a clean first frame, is taken in every frame that holds it; highlights inside the art are never touched', () => {
  const t = run(sheet((i) => frame(i, { patch: i >= 3 })));
  return { ok: (t['6:take'] ?? 0) === 9 * 75 && !t['6:ask'] && !t['6:left'] && !t['7:take'] && !t['7:ask'] && !t['other:take'], detail: t };
});
attempt('1b white in every frame from the first on is marked, never taken: the first frame cannot witness', () => {
  const t = run(sheet(() => frame(0, { patch: true })));
  return { ok: !t['6:take'] && (t['6:ask'] ?? 0) === 12 * 75, detail: t };
});
attempt('1b2 one patch in the first frame, elsewhere, takes the witness away: the white in the hollow later is marked, not taken', () => {
  const t = run(sheet((i) => frame(i, { patch: i >= 3, foot: i === 0 })));
  return { ok: !t['6:take'] && (t['6:ask'] ?? 0) === 9 * 75, detail: t };
});
attempt('1k white in a hollow whose edges are drawn pale is never taken: it sits against its own shades, and the first frame had pale there', () => {
  const t = run(sheet((i) => frame(i, { patch: i >= 3, pale: true })));
  return { ok: !t['6:take'] && !t['11:take'] && !t['11:ask'], detail: t };
});
// HQ -086's round, mutant 'no shades test': a frame that holds white elsewhere (a foot patch) still leaves white against its own shades.
attempt('1l white in the hollow against its own pale edges, both only from frame 3 on (the first frame clean), with a white patch at the foot too, is never taken: the sure reading leaves white that sits against its own shades', () => {
  const t = run(sheet((i) => frame(i, { patch: i >= 3, pale: i >= 3, foot: i >= 3 })));
  return { ok: !t['6:take'] && !t['11:take'], detail: t };
});
attempt('1c white with a pale rim along the top, from frame 3 on, is marked, not taken: the rim reads as shading to the sure rule (George\'s frame 5, room -085)', () => {
  const t = run(sheet((i) => frame(i, { rim: i >= 3 })));
  return { ok: !t['6:take'] && (t['6:ask'] ?? 0) === 9 * 48, detail: t };
});
attempt('1d a white slash out from the arm in frames 3 to 5 is marked, never taken: it juts out of the figure, no hollow holds it', () => {
  const t = run(sheet((i) => frame(i, { slash: i >= 3 && i <= 5 ? 'out' : '' })));
  return { ok: !t['10:take'] && (t['10:ask'] ?? 0) > 0, detail: t };
});
attempt('1e a white slash drawn across the body is never taken: the first frame had the character there', () => {
  const t = run(sheet((i) => frame(i, { slash: i >= 3 && i <= 5 ? 'across' : '' })));
  return { ok: !t['10:take'], detail: t };
});
attempt('1f a beard, white in the first frame, that reaches the outside later, is neither taken nor marked', () => {
  const t = run(sheet((i) => frame(i, { beard: true })));
  return { ok: !t['8:take'] && !t['8:ask'], detail: t };
});
function cat(i, flat) {
  const d = new Uint8ClampedArray(W * H * 4), kind = new Uint8Array(W * H);
  const bob = [0, 0, 1, 1, 0, 0][i % 6];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const e = ((x - 24) / 16) ** 2 + ((y - 24 - bob) / 10) ** 2;
    if (e <= 1) { d.set([...(flat || y < 28 + bob ? [246, 246, 244] : [218, 218, 226]), 255], (y * W + x) * 4); kind[y * W + x] = 8; }
    else if (!flat && e <= 1.25) d.set([42, 42, 48, 255], (y * W + x) * 4);
  }
  return { width: W, height: H, data: d, kind };
}
attempt('1g a white cat with a dark outline, and a flat white snow pile with none, are never touched', () => {
  const a = run(Array.from({ length: 6 }, (_, i) => cat(i, false))), b = run(Array.from({ length: 6 }, (_, i) => cat(i, true)));
  return { ok: !a['8:take'] && !a['8:ask'] && !b['8:take'] && !b['8:ask'], detail: { a, b } };
});
attempt('1h sizes count in art pixels: the same sheet drawn 4 image pixels per art pixel gives the same verdicts, 16 pixels for each', () => {
  const up = (f) => { const S = W * 4, d = new Uint8ClampedArray(S * S * 4), kind = new Uint8Array(S * S); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const q = (y >> 2) * W + (x >> 2); d.set(f.data.subarray(q * 4, q * 4 + 4), (y * S + x) * 4); kind[y * S + x] = f.kind[q]; } return { width: S, height: S, data: d, kind }; };
  const frames = sheet((i) => up(frame(i, { patch: i >= 3, slash: i >= 3 && i <= 5 ? 'out' : '' })));
  const m = L.whitePatches(frames, 4);
  let take6 = 0, ask10 = 0, take10 = 0;
  frames.forEach((f, i) => { for (let p = 0; p < f.width * f.height; p++) { if (f.kind[p] === 6 && m[i][p] === 1) take6++; if (f.kind[p] === 10 && m[i][p] === 2) ask10++; if (f.kind[p] === 10 && m[i][p] === 1) take10++; } });
  const base = run(sheet((i) => frame(i, { patch: i >= 3, slash: i >= 3 && i <= 5 ? 'out' : '' })));
  return { ok: take6 === 16 * (base['6:take'] ?? -1) && ask10 === 16 * (base['10:ask'] ?? -1) && take10 === 0, detail: { take6, ask10, base } };
});
// HQ 2026-12-30-103 (REV-S7-M1): small white is marked, never taken. Size decides: a drawn sparkle is four to nine art
// pixels and lives for a frame or three, just as leftover does. The 3 px gap is the one between body and arm.
const SPARKS = { '2 by 2 (4 px)': [[0, 0], [1, 0], [0, 1], [1, 1]], 'plus (5 px)': [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]], '3 by 3 (9 px)': [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1], [0, 2], [1, 2], [2, 2]] };
const at = (shape, x0, y0) => shape.map(([dx, dy]) => [x0 + dx, y0 + dy]);
attempt('1m sparkles of 4, 5 and 9 pixels drawn after a clean first frame, in the 3 px gap and in a closed hollow, for one frame and for three, are all marked and none taken', () => {
  const bad = [];
  for (const closed of [false, true]) for (const [name, shape] of Object.entries(SPARKS)) for (const span of [1, 3]) {
    const t = run(sheet((i) => frame(i, { closed, bits: i >= 3 && i < 3 + span ? at(shape, 30, 24) : [] })));
    if (t['12:take'] || (t['12:ask'] ?? 0) !== shape.length * span || t['other:take'] || t['other:ask']) bad.push({ closed, name, span, t });
  }
  return { ok: bad.length === 0, detail: bad.slice(0, 2) };
});
attempt('1n the line sits at 10 art pixels: white of 2 by 5 in the gap from frame 3 on, after a clean first frame, is taken, and a 3 by 3 is marked; the same drawn 2 image pixels per art pixel', () => {
  const ten = [];
  for (let y = 0; y < 5; y++) for (let x = 0; x < 2; x++) ten.push([x, y]);
  const res = [];
  let ok = true;
  for (const k of [1, 2]) {
    const a = run(sheet((i) => scale(frame(i, { bits: i >= 3 ? at(ten, 30, 24) : [] }), k)), k);
    const b = run(sheet((i) => scale(frame(i, { bits: i >= 3 ? at(SPARKS['3 by 3 (9 px)'], 30, 24) : [] }), k)), k);
    res.push({ k, a, b });
    ok = ok && a['12:take'] === 9 * 10 * k * k && !a['12:ask'] && !b['12:take'] && b['12:ask'] === 9 * 9 * k * k;
  }
  return { ok, detail: res };
});
attempt('1o under that, white down to 3 art pixels is marked where the clean first frame was see-through there, even alone in its frame; bits of 2 and 1 are left, since marking them lit up good sheets (HQ -100, -103); in art pixels', () => {
  const res = [];
  let ok = true;
  for (const k of [1, 2]) {
    const t = [[[0, 0], [1, 0], [0, 1]], [[0, 0], [1, 0]], [[0, 0]]].map((shape) => run(sheet((i) => scale(frame(i, { bits: i === 3 ? at(shape, 30, 24) : [] }), k)), k));
    res.push({ k, t });
    ok = ok && t[0]['12:ask'] === 3 * k * k && !t[0]['12:take'] && t.slice(1).every((x) => !x['12:ask'] && !x['12:take']);
  }
  return { ok, detail: res };
});
attempt('1p no such mark where the first frame held white (no witness), or had the art there: a lone 3 pixel bit is left in both', () => {
  const three = [[0, 0], [1, 0], [0, 1]];
  const a = run(sheet((i) => frame(i, { foot: i === 0, bits: i === 3 ? at(three, 30, 24) : [] })));
  const b = run(sheet((i) => frame(i, { cut: i === 3 ? [[14, 20], [14, 21], [14, 22]] : [], bits: i === 3 ? [[15, 20], [15, 21], [15, 22]] : [] })));
  return { ok: !a['12:take'] && !a['12:ask'] && !b['12:take'] && !b['12:ask'], detail: { a, b } };
});
// The pair's mutants: marks R8 made stay, and the size rule is for pure white only.
attempt('1p2 what R8 marked stays marked: with the first frame holding white (the foot), a 2 by 2 sparkle in the gap later is marked, also where the first frame was pale there, and so is one over the first frame\'s art', () => {
  const a = run(sheet((i) => frame(i, { foot: i === 0, bits: i === 3 ? at(SPARKS['2 by 2 (4 px)'], 30, 24) : [] })));
  const b = run(sheet((i) => frame(i, { cut: i === 3 ? [[14, 20], [14, 21], [14, 22], [14, 23]] : [], bits: i === 3 ? [[15, 20], [15, 21], [15, 22], [15, 23], [16, 21]] : [], foot: i === 3 })));
  // The same with the first frame pale where the sparkle comes (the band reading then marks nothing): the sure reading marks it.
  const c = run(sheet((i) => { const g = frame(i, { foot: i === 0, bits: i === 3 ? at(SPARKS['2 by 2 (4 px)'], 30, 24) : [] }); if (i === 0) for (const [x, y] of at(SPARKS['2 by 2 (4 px)'], 30, 24)) g.data.set([...RIM, 255], (y * W + x) * 4); return g; }));
  return { ok: a['12:ask'] === 4 && !a['12:take'] && b['12:ask'] === 5 && !b['12:take'] && c['12:ask'] === 4 && !c['12:take'], detail: { a, b, c } };
});
attempt('1p3 the size rule is for pure white: a lone near-white 3 pixel bit in the gap, after a clean first frame, is left', () => {
  const f = (i) => { const g = frame(i); if (i === 3) for (const [x, y] of at([[0, 0], [1, 0], [0, 1]], 30, 25)) { g.data.set([...RIM, 255], (y * W + x) * 4); g.kind[y * W + x] = 12; } return g; };
  const t = run(sheet(f));
  return { ok: !t['12:take'] && !t['12:ask'] && t['12:left'] === 3, detail: t };
});
attempt('1q a sparkle drawn inside the armor in frames 3 to 5, never meeting the outside, is never touched (the lone highlight)', () => {
  const t = run(sheet((i) => frame(i, { bits: i >= 3 && i <= 5 ? at(SPARKS['2 by 2 (4 px)'], 20, 24) : [] })));
  return { ok: !t['12:take'] && !t['12:ask'] && t['12:left'] === 12, detail: t };
});
attempt('1r on a tiny figure, white over 15% of it is art: a 3 by 3 shine stuck to a 7 by 7 coin from frame 3 on is left, not marked', () => {
  const coin = (i) => {
    const d = new Uint8ClampedArray(W * H * 4), kind = new Uint8Array(W * H);
    for (let y = 20; y <= 26; y++) for (let x = 20; x <= 26; x++) d.set([...(x === 20 || x === 26 || y === 20 || y === 26 ? OUTL : [212, 168, 60]), 255], (y * W + x) * 4);
    if (i >= 3) for (let y = 21; y <= 23; y++) for (let x = 27; x <= 29; x++) { d.set([...WHITE, 255], (y * W + x) * 4); kind[y * W + x] = 12; }
    return { width: W, height: H, data: d, kind };
  };
  const t = run(sheet(coin));
  return { ok: !t['12:take'] && !t['12:ask'] && t['12:left'] === 81, detail: t };
});
attempt('1i in steps: a frame a piece, and the same answer as in one go; frames of different sizes give nothing', () => {
  const frames = sheet((i) => frame(i, { patch: i >= 3 }));
  const it = L.whitePatchSteps(frames, 1);
  let n = 0, r = it.next();
  while (!r.done) { n++; r = it.next(); }
  const one = L.whitePatches(frames, 1);
  const same = r.value.every((m, i) => m.every((v, p) => v === one[i][p]));
  const odd = L.whitePatches([frames[0], { width: 10, height: 10, data: new Uint8ClampedArray(400) }], 1);
  return { ok: n >= 24 && same && odd.every((m) => m.every((v) => v === 0)), detail: { n, same } };
});
// HQ -086, the round's timing: a frame's first read was one long piece before the page's code warmed up.
attempt('1i2 smaller steps: the first frame\'s own white, then for each reading and frame the closing\'s two halves and the pieces, each a step of its own', () => {
  const frames = sheet((i) => frame(i, { patch: i >= 3 }));
  const it = L.whitePatchSteps(frames, 1);
  let n = 0;
  for (let r = it.next(); !r.done; r = it.next()) n++;
  return { ok: n === 1 + 2 * 3 * frames.length, detail: { n, want: 1 + 2 * 3 * frames.length } };
});
attempt('1j whitePatches stays pure: it imports nothing', () => {
  const s = src('src/lib/whitePatches.ts');
  return s.length > 0 && !/^import /m.test(s);
});

if (failed > 0) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log('\nall passed');
