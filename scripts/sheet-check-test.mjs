// The sheet check's wave 1 flags (src/lib/sheetCheck.ts; plan
// build/sheet-check-plan.md sections 2 to 4; DESIGN's words in
// src/lib/sheetCheckWords.ts). On the repo's own strips only, with faults
// painted on copies, as BUILD's result-check-test does.
// Run: node scripts/sheet-check-test.mjs
import { build } from 'esbuild';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.sheet-check-test');
await build({
  entryPoints: { sheet: path.join(ROOT, 'src/lib/sheetCheck.ts'), client: path.join(ROOT, 'src/lib/sheetCheckClient.ts') },
  bundle: true, format: 'esm', platform: 'node', outdir: OUT, outExtension: { '.js': '.mjs' }, logLevel: 'silent',
  tsconfig: path.join(ROOT, 'tsconfig.json'),
});
const S = await import(pathToFileURL(path.join(OUT, 'sheet.mjs')).href);
const C = await import(pathToFileURL(path.join(OUT, 'client.mjs')).href);

let failed = 0;
function check(name, ok, note) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || note === undefined ? '' : ` (${JSON.stringify(note).slice(0, 300)})`}`);
  if (!ok) failed++;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const ids = (flags) => flags.map((f) => f.id);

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
/** The figure's box. */
function box(f) {
  let y0 = f.height, y1 = -1;
  for (let y = 0; y < f.height; y++) for (let x = 0; x < f.width; x++) if (f.data[(y * f.width + x) * 4 + 3] >= 128) { if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return { y0, y1 };
}

const blank = (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
/** The figure moved up 3 rows (the top rows that leave the frame are dropped). */
function up3(f) {
  const g = { width: f.width, height: f.height, data: new Uint8ClampedArray(f.data.length) };
  for (let y = 3; y < f.height; y++) g.data.set(f.data.subarray(y * f.width * 4, (y + 1) * f.width * 4), (y - 3) * f.width * 4);
  return g;
}
function put(f, x, y, rgb, a, behind) {
  const i = (y * f.width + x) * 4;
  if (behind && f.data[i + 3] >= 128) return;
  f.data[i] = rgb[0]; f.data[i + 1] = rgb[1]; f.data[i + 2] = rgb[2]; f.data[i + 3] = a;
}
/** A pale disc behind the figure (the result check ticket's). */
function disc(f, rgb = [214, 224, 246]) {
  const g = clone(f), R = 0.42 * f.width, c = f.width / 2;
  for (let y = 0; y < f.height; y++) for (let x = 0; x < f.width; x++) if ((x - c) ** 2 + (y - c) ** 2 <= R * R) put(g, x, y, rgb, 255, true);
  return g;
}
const count = (f) => { let n = 0; for (let i = 3; i < f.data.length; i += 4) if (f.data[i] >= 128) n++; return n; };
/** Another figure drawn at this one's size (BUILD's fitFigure). */
function fitFigure(f, target) {
  const k = Math.sqrt(target / count(f)), g = blank(f.width, f.height), c = f.width / 2;
  for (let y = 0; y < f.height; y++) for (let x = 0; x < f.width; x++) {
    const sx = Math.floor(c + (x - c) / k), sy = Math.floor(c + (y - c) / k);
    if (sx >= 0 && sy >= 0 && sx < f.width && sy < f.height) g.data.set(f.data.subarray((sy * f.width + sx) * 4, (sy * f.width + sx) * 4 + 4), (y * f.width + x) * 4);
  }
  return g;
}
/** The figure made taller by `n` rows: its top row copied upward. */
function taller(f, n) {
  const g = clone(f), { y0 } = box(f);
  for (let k = 1; k <= n; k++) for (let x = 0; x < f.width; x++) {
    const s = (y0 * f.width + x) * 4;
    if (f.data[s + 3] >= 128) g.data.set(f.data.subarray(s, s + 4), ((y0 - k) * f.width + x) * 4);
  }
  return g;
}

const hero = cut(readPng('public/hero-wizard-walk.png'), 4, 4);
const side = cut(readPng('showcase/wizard-side-walk.png'), 4, 4);
const sword = cut(readPng('public/style-examples/anim-any-1.png'), 4, 4);
const turning = cut(readPng('public/style-examples/anim-4angle-walking-1.png'), 4, 4);
const row = (id, type, frames, name = id) => ({ id, name, type, frames });

// ── 1. The rules as pinned ──
check('1a: SHEET_CHECK is the first guess, frozen', same({ ...S.SHEET_CHECK }, { sizeJumpPx: 2, sizeJumpShare: 0.08, neighboursAgreePx: 1, feetDriftPx: 1, feetRowPx: 2, backgroundNear: 24 }));
check('1b: the order on screen is DESIGN\'s, without "something added" (HQ 2026-12-27-054)', same([...S.FLAG_ORDER], ['changed', 'barely-moves', 'size-jump', 'feet-drift', 'leftover', 'fill', 'off-palette']));
check('1c: where each flag runs: no result check on hurt and death; feet drift nowhere and size jump on walk and run only (the gate, HQ 2026-12-27-054); the feet row leaves out jump, death and destroy',
  S.NO_ADDED_TYPES === undefined && same(S.NO_FILL_TYPES, ['attack', 'cast', 'destroy', 'hurt', 'death']) && same(S.NO_RESULT_CHECK_TYPES, ['hurt', 'death']) && same(S.FEET_DRIFT_TYPES, []) && same(S.SIZE_JUMP_TYPES, ['walk', 'run']) && same(S.FEET_ROW_LEFT_OUT, ['jump', 'death', 'destroy']));
const rcSha = crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'src/lib/resultCheck.ts'))).digest('hex');
check('1d: resultCheck.ts is byte for byte BUILD\'s accepted narrower card, tree 4ce3a1f1 (blob 45f1fe1a), not changed here', rcSha === 'fff28bc1b8043d8166a5f78748775fa462c41cbbcaf9bf03d3006796d389563b', rcSha);
const lib = fs.readFileSync(path.join(ROOT, 'src/lib/sheetCheck.ts'), 'utf8');
check('1e: checkResult is called with frame 1 as the start, its leftover check on only where the fill rule runs, and no threshold of its own', /checkResult\(\{ frames, start: frames\[0\], background: bg, checkLeftover: fillOn \}\)/.test(lib) && !/THRESHOLDS/.test(lib) && !/checkAdded|\.added\b/.test(lib));

// ── 2. Quiet on the repo's good strips, with their types ──
for (const [name, type, frames] of [['hero wizard walk', 'walk', hero], ['wizard side walk', 'walk', side], ['turning walk', 'walk', turning], ['sword attack with slash arcs', 'attack', sword]]) {
  const flags = S.checkAnimation(row(name, type, frames));
  check(`2a: ${name} (${type}): no flag`, flags.length === 0, flags);
}
check('2b: an unknown type says nothing of the typed flags, even on a still', S.checkAnimation(row('x', null, Array.from({ length: 8 }, () => clone(hero[0])))).length === 0);

// ── 3. Each painted fault is caught, and nothing else ──
const other = sword.map((f, i) => fitFigure(f, count(hero[i])));
const changedRow = hero.map((f, i) => (i >= 6 && i <= 11 ? other[i] : f));
const fc = S.checkAnimation(row('w', 'walk', changedRow));
check('3a: another figure in frames 7 to 12: "the character changed" on those frames', same(ids(fc), ['changed']) && same(fc[0].frames, [6, 7, 8, 9, 10, 11]), fc);
const discRow = hero.map((f, i) => (i >= 1 && i <= 2 ? disc(f) : f));
const fa = S.checkAnimation(row('w', 'walk', discRow));
check('3b: a pale disc in frames 2 and 3 says nothing now: the card\'s "something added" rule and its pale half are gone, and the sheet\'s line with them (HQ 2026-12-27-054)', fa.length === 0, fa);
check('3c: nor on an attack row', S.checkAnimation(row('a', 'attack', discRow)).length === 0);
check('3e2: nor on a row of unknown type (an attack\'s slash, a hit\'s flash)', S.checkAnimation(row('u', null, changedRow)).length === 0 && S.checkAnimation(row('u', null, discRow)).length === 0);
check('3e: on a hurt or death row the result check does not run', S.checkAnimation(row('h', 'hurt', changedRow)).length === 0 && S.checkAnimation(row('d', 'death', changedRow)).length === 0);
const still = Array.from({ length: 8 }, () => clone(hero[0]));
const fb = S.checkAnimation(row('w', 'walk', still));
check('3f: a walk that is one frame eight times: "barely moves", its type and motion 0', same(ids(fb), ['barely-moves']) && fb[0].type === 'walk' && fb[0].motion === 0, fb);
// Frame 6's body is 52 px with neighbours of 52 px: 6 rows is past both 2 px and 8%.
const tallRow = hero.map((f, i) => (i === 5 ? taller(f, 6) : f));
const fj = S.checkAnimation(row('w', 'walk', tallRow));
check('3g: frame 6 six rows taller: "size jump" on frame 6, 6 px taller', same(ids(fj), ['size-jump']) && same(fj[0].frames, [5]) && fj[0].px === 6 && fj[0].taller, fj);
check('3g2: four rows taller (under 8% of 52 px) is not a size jump', S.checkAnimation(row('w', 'walk', hero.map((f, i) => (i === 5 ? taller(f, 4) : f)))).length === 0);
check('3h: the same frame on an attack or jump row says nothing (a raised weapon, a landing)', S.checkAnimation(row('a', 'attack', tallRow)).every((f) => f.id !== 'size-jump') && S.checkAnimation(row('j', 'jump', tallRow)).every((f) => f.id !== 'size-jump'));
const idle = Array.from({ length: 8 }, (_, i) => (i === 3 || i === 4 ? down(hero[0], 3) : clone(hero[0])));
const fd = S.checkAnimation(row('i', 'idle', idle));
const feetAt = (rows) => rows.map((r) => ({ feetRow: r, centerCol: 30, topRow: r - 50, upperCol: 30, headCol: 30 }));
check('3i: feet drift is off: an idle whose feet drop 3 px in frames 4 and 5 says nothing; the measure kept for wave 2 still finds 3 px on those frames', fd.length === 0 && S.feetDrift(feetAt([60, 60, 60, 63, 63, 60, 60, 60]))?.px === 3 && same(S.feetDrift(feetAt([60, 60, 60, 63, 63, 60, 60, 60])).frames, [3, 4]), fd);
check('3i2: size jump is off on idle: the frame six rows taller says nothing there', S.checkAnimation(row('i', 'idle', tallRow)).length === 0);
// The gate's ghost, in the repo's own art: an idle that floats up and down by 6 px, with a 2 px sparkle 2 px below the feet in two frames.
const upBy = (f, dy) => { const g = { width: f.width, height: f.height, data: new Uint8ClampedArray(f.data.length) }; for (let y = dy; y < f.height; y++) g.data.set(f.data.subarray(y * f.width * 4, (y + 1) * f.width * 4), (y - dy) * f.width * 4); return g; };
const bob = [4, 6, 8, 10, 10, 8, 6, 4];
const sparkle = (f, y) => { const g = clone(f); for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) g.data.set([255, 255, 255, 255], ((y + dy) * f.width + 20 + dx) * 4); return g; };
const lowest = (f) => { for (let y = f.height - 1; y >= 0; y--) for (let x = 0; x < f.width; x++) if (f.data[(y * f.width + x) * 4 + 3] >= 128) return y; return -1; };
const floater = bob.map((d, i) => { const g = upBy(hero[2], d); return i === 3 || i === 6 ? sparkle(g, lowest(g) + 3) : g; });
check('3i3: a floating idle with sparkles below (the gate\'s ghost) says nothing as Idle', S.checkAnimation(row('i', 'idle', floater)).length === 0, S.checkAnimation(row('i', 'idle', floater)));
check('3j: feet drift never runs on a walk (they lift their feet)', S.checkAnimation(row('w', 'walk', hero.map((f, i) => (i % 2 ? down(f, 3) : f)))).every((f) => f.id !== 'feet-drift'));
const colorsOf = (f) => { const s = new Set(); for (let i = 0; i < f.data.length; i += 4) if (f.data[i + 3] > 0) s.add('#' + [0, 1, 2].map((k) => f.data[i + k].toString(16).padStart(2, '0')).join('')); return s; };
const all = new Set(hero.flatMap((f) => [...colorsOf(f)]));
const first = [...colorsOf(hero[0])];
const missing = [...all].filter((c) => !first.includes(c));
const fo = S.checkAnimation(row('w', 'walk', hero), { projectPalette: first });
const wantOff = hero.map((f, i) => ([...colorsOf(f)].some((c) => !first.includes(c)) ? i : -1)).filter((i) => i >= 0);
check('3k: with a project palette of frame 1\'s colors, "off palette" names exactly the frames holding others, and counts them', missing.length > 0 && same(ids(fo), ['off-palette']) && same(fo[0].frames, wantOff) && fo[0].colors === missing.length, { fo, missing: missing.length });
check('3l: with the full palette, or none, no "off palette"', S.checkAnimation(row('w', 'walk', hero), { projectPalette: [...all] }).length === 0 && S.checkAnimation(row('w', 'walk', hero), { projectPalette: [] }).length === 0);

// ── 4. Leftover background: the rows Clean would take ──
/** Bits of a magenta background left on a keyed frame: three short runs on
 *  the cut edge (beside the figure, touching see-through pixels) and one
 *  pocket the figure closes in, as keyResidue's evidence rule wants. */
function residue(f, rgb = [255, 0, 255]) {
  const g = clone(f), w = f.width, h = f.height, A = (x, y) => x >= 0 && y >= 0 && x < w && y < h && f.data[(y * w + x) * 4 + 3] >= 128;
  let edges = 0, pocket = false;
  for (let y = 1; y < h - 1 && (edges < 3 || !pocket); y += 3) for (let x = 1; x < w - 1; x++) {
    if (edges < 3 && !A(x, y) && A(x + 1, y) && !A(x - 1, y)) { put(g, x, y, rgb, 255, false); edges++; break; }
  }
  for (let y = 2; y < h - 2 && !pocket; y++) for (let x = 2; x < w - 2 && !pocket; x++) {
    let inside = true;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!A(x + dx, y + dy)) inside = false;
    if (inside) { put(g, x, y, rgb, 255, false); pocket = true; }
  }
  return g;
}
const resRow = hero.map((f, i) => (i >= 2 && i <= 9 ? residue(f) : f));
const fl = S.checkAnimation(row('w', 'walk', resRow), { knownKeys: ['magenta'] });
check('4a: bits of a known magenta background in frames 3 to 10: "leftover background" on exactly those frames, and nothing else (not also "a different character")', same(ids(fl), ['leftover']) && same(fl[0].frames, [2, 3, 4, 5, 6, 7, 8, 9]), fl);
const heroColors = [...new Set(hero.flatMap((f) => [...colorsOf(f)]))];
check('4a2: those bits are taken out of what the other flags read: with the hero\'s full palette, no "off palette" for the magenta', same(ids(S.checkAnimation(row('w', 'walk', resRow), { knownKeys: ['magenta'], projectPalette: heroColors })), ['leftover']));
check('4b: the same frames with no known key: no leftover flag, as the page\'s strip would not take them by default', S.checkAnimation(row('w', 'walk', resRow)).every((f) => f.id !== 'leftover'));

// ── 5. The set rules ──
// One character's rows: the walk's feet sit on row 57, an idle made from its frame 3 too.
const lowered = hero.map((f) => down(f, 3));
const idle57 = Array.from({ length: 8 }, () => clone(hero[2]));
const fs1 = S.checkSet([row('walk', 'walk', hero, 'Walk'), row('walk2', 'run', hero, 'Run'), row('idle', 'idle', idle57, 'Idle'), row('attack', 'attack', lowered, 'Attack')]);
const fr = fs1.find((f) => f.id === 'feet-row');
check('5a: one animation whose feet sit 3 px lower: "feet row" names it, 3 px, lower', !!fr && fr.rows.length === 1 && fr.rows[0].id === 'attack' && fr.rows[0].px === 3 && fr.rows[0].lower, fs1);
check('5b: a jump sitting lower is left out of the feet row', S.checkSet([row('walk', 'walk', hero), row('idle', 'idle', idle57), row('jump', 'jump', lowered)]).every((f) => f.id !== 'feet-row'));
check('5b2: another character\'s walk 5 px lower is flagged too, by name', S.checkSet([row('walk', 'walk', hero), row('idle', 'idle', idle57), row('side', 'walk', side)]).some((f) => f.id === 'feet-row' && f.rows.length === 1 && f.rows[0].id === 'side' && f.rows[0].px === 5 && f.rows[0].lower));
check('5c: one animation alone has no feet row', S.checkSet([row('walk', 'walk', hero)]).length === 0);
const h0 = Math.max(...hero.map((f) => box(f).y1 - box(f).y0 + 1));
const hs = S.checkSet([row('walk', 'walk', hero), row('tall', 'walk', tallRow)], { heightLimit: h0 });
const hf = hs.find((f) => f.id === 'height');
check('5d: a height limit names the frames taller than it, per animation, with the limit', h0 === 52 && !!hf && hf.limit === 52 && same(hf.rows, [{ id: 'tall', frames: [5] }]) && hf.frames === 1, hs);
check('5e: no limit, or a limit above every frame, says nothing', S.checkSet([row('tall', 'walk', tallRow)], { heightLimit: null }).length === 0 && S.checkSet([row('tall', 'walk', tallRow)], { heightLimit: 999 }).length === 0);
const whole = S.checkSheet([row('walk', 'walk', hero), row('still', 'walk', still), row('attack', 'attack', lowered)]);
check('5f: the whole sheet: each row\'s flags and the set\'s together', same(whole.rows.map((r) => [r.id, ids(r.flags)]), [['walk', []], ['still', ['barely-moves']], ['attack', []]]) && whole.set.some((f) => f.id === 'feet-row'), whole);

// ── 6. An opaque background named as background reads the same ──
const onBg = (f, rgb) => { const g = clone(f); for (let i = 0; i < g.data.length; i += 4) if (g.data[i + 3] < 128) { g.data[i] = rgb[0]; g.data[i + 1] = rgb[1]; g.data[i + 2] = rgb[2]; g.data[i + 3] = 255; } return g; };
const BG = [40, 44, 52];
check('6a: a walk on an opaque background named as background has no flag; its size jump is still found',
  S.checkAnimation(row('w', 'walk', hero.map((f) => onBg(f, BG))), { background: BG }).length === 0
  && same(ids(S.checkAnimation(row('w', 'walk', tallRow.map((f) => onBg(f, BG))), { background: BG })), ['size-jump']));

// A frame on an opaque background with one see-through pixel: the body
// measure would read the whole frame as figure unless the named background is taken out.
const holed = (f) => { const g = onBg(f, BG); g.data[3] = 0; return g; };
check('6b: with one see-through pixel on an opaque background, the named background still gives the size jump', same(ids(S.checkAnimation(row('w', 'walk', tallRow.map(holed)), { background: BG })), ['size-jump']));

// ── 8. AUDIT 2026-12-26-061, round 1: L1 and the boundaries L4 named ──
{
  const walk = (frames) => ({ id: 'w', name: 'Walk', type: 'walk', frames });
  const over = (frames, limit, opts = {}) => S.checkSet([walk(frames)], { ...opts, heightLimit: limit }).some((f) => f.id === 'height');
  let L0 = 1;
  while (L0 < 64 && over(hero, L0)) L0++;
  // Bits of the old magenta above the head, touching it, on four frames.
  const dirty = hero.map((f, i) => {
    if (i > 3) return f;
    const g = residue(f);
    for (let y = 0; y < f.height; y++) {
      const x = [...Array(f.width).keys()].find((xx) => f.data[(y * f.width + xx) * 4 + 3] >= 128);
      if (x !== undefined) { put(g, x, y - 1, [255, 0, 255], 255); put(g, x, y - 2, [255, 0, 255], 255); break; }
    }
    return g;
  });
  const opts = { knownKeys: ['magenta'], heightLimit: L0 };
  const res = S.checkSheet([walk(dirty)], opts);
  check('8a: (why) the clean strip fits a limit of its own height; the bits make frames taller when they count', !over(hero, L0) && over(dirty, L0), L0);
  check('8b: L1: with magenta known, the bits are leftover background, not a taller frame (checkSheet)', res.rows[0].flags.some((f) => f.id === 'leftover') && !res.set.some((f) => f.id === 'height'), res);
  check('8c: L1: checkSet on its own reads the frames the same way', !S.checkSet([walk(dirty)], opts).some((f) => f.id === 'height'));
  check('8d: the bits taken out are the ones Clean takes, and only from the frames that had them', same(S.withoutLeftover(walk(dirty), opts).leftover, res.rows[0].flags.find((f) => f.id === 'leftover').frames) && S.withoutLeftover(walk(dirty), opts).frames[8] === dirty[8]);
  // A frame whose only bit of old background is inside the figure still has leftover.
  const pocketOnly = (f) => {
    const g = clone(f), A = (x, y) => f.data[(y * f.width + x) * 4 + 3] >= 128;
    for (let y = 2; y < f.height - 2; y++) for (let x = 2; x < f.width - 2; x++) {
      let inside = true;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!A(x + dx, y + dy)) inside = false;
      if (inside) { put(g, x, y, [255, 0, 255], 255); return g; }
    }
    return g;
  };
  const withPocket = dirty.map((f, i) => (i === 6 ? pocketOnly(hero[6]) : f));
  const lp = S.checkSheet([walk(withPocket)], { knownKeys: ['magenta'] }).rows[0].flags.find((f) => f.id === 'leftover');
  check('8g: a bit of old background inside the figure alone is leftover too (frame 7)', same(lp?.frames, [0, 1, 2, 3, 6]), lp);
  const idleOf = (dy) => ({ id: 'i', name: 'Idle', type: 'idle', frames: Array.from({ length: 8 }, (_, i) => (i === 3 || i === 4 ? down(hero[2], dy) : clone(hero[2]))) });
  const driftOf = (dy) => S.feetDrift(feetAt([40, 40, 40, 40 + dy, 40 + dy, 40, 40, 40]));
  check('8e: L4: the feet drift measure (off, kept for wave 2): exactly 1 px is quiet; at 2 px it flags, 2 px', !driftOf(1) && driftOf(2)?.px === 2 && S.checkAnimation(idleOf(2)).every((f) => f.id !== 'feet-drift'), [driftOf(1), driftOf(2)]);
  const rest = { id: 'a', name: 'Idle', type: 'idle', frames: Array.from({ length: 4 }, () => clone(hero[2])) };
  const lowBy = (dy) => ({ id: 'b', name: 'Idle 2', type: 'idle', frames: Array.from({ length: 4 }, () => down(hero[2], dy)) });
  const rowOf = (dy) => S.checkSet([rest, lowBy(dy)]).find((f) => f.id === 'feet-row');
  check('8f: L4: two animations exactly 2 px apart flag, naming both (REV L3); 1 px is quiet', !rowOf(1) && rowOf(2)?.apart === 2 && same(rowOf(2)?.rows, [{ id: 'a', px: 2, lower: false }, { id: 'b', px: 2, lower: true }]), [rowOf(1), rowOf(2)]);
}

// ── 9. REV 2026-12-27-005: L1 (the size jump's wrap), L3 (two animations), L2 (in steps, off the thread) ──
{
  const walkOf = (frames) => ({ id: 'w', name: 'Walk', type: 'walk', frames });
  const jumpAt = (i) => S.checkAnimation(walkOf(hero.map((f, k) => (k === i ? taller(f, 6) : f)))).find((f) => f.id === 'size-jump');
  check('9a: L1: a jump in the first frame is found across the wrap (frame 1)', same(jumpAt(0)?.frames, [0]) && jumpAt(0)?.px >= 5 && jumpAt(0)?.taller === true, jumpAt(0));
  check('9b: L1: and in the last frame (frame 16)', same(jumpAt(15)?.frames, [15]) && jumpAt(15)?.px === 6, jumpAt(15));
  const m = (topRow) => ({ feetRow: 40, topRow });
  check('9c: L1: the sizeJump measure wraps both ways on its own: frame 1 against frames 4 and 2, frame 4 against 3 and 1', S.sizeJump([m(2), m(8), m(8), m(8)])?.frame === 0 && S.sizeJump([m(8), m(8), m(8), m(2)])?.frame === 3 && S.sizeJump([m(8), m(8), m(8), m(8)]) === null);
  // REV's probe: Walk stands right, Idle sits 3 px higher.
  const walkRight = { id: 'walk', name: 'Walk', type: 'walk', frames: hero.slice(0, 4) };
  const idleHigh = { id: 'idle', name: 'Idle', type: 'idle', frames: hero.slice(0, 4).map(up3) };
  const pair = S.checkSet([walkRight, idleHigh]).find((f) => f.id === 'feet-row');
  check('9d: L3: Walk right and Idle 3 px higher: both named, 3 px apart, neither taken as the usual row', pair?.apart === 3 && same(pair.rows.map((r) => r.id).sort(), ['idle', 'walk']) && pair.rows.every((r) => r.px === 3), pair);
  const third = { id: 'run', name: 'Run', type: 'run', frames: hero.slice(0, 4).map(clone) };
  const three = S.checkSet([walkRight, third, idleHigh]).find((f) => f.id === 'feet-row');
  check('9e: L3: three animations keep the usual row: the one 3 px off is named, higher', three?.apart === undefined && same(three?.rows, [{ id: 'idle', px: 3, lower: false }]), three);
  const sheets = [[walkRight, idleHigh], [walkRight, third, idleHigh], [walkOf(hero.map((f, k) => (k === 5 ? taller(f, 6) : f)))]];
  let pauses = 0;
  const stepped = await Promise.all(sheets.map((anims) => S.checkSheetInSteps(anims, { heightLimit: 50 }, async () => { pauses++; })));
  check('9f: L2: checkSheetInSteps gives checkSheet\'s answer, pausing once per row', sheets.every((anims, i) => same(stepped[i], S.checkSheet(anims, { heightLimit: 50 }))) && pauses === 6, pauses);
  // The client: no Worker means steps; a Worker's answer by id; a failing Worker falls back for good.
  const anims = [walkRight, idleHigh];
  const want = S.checkSheet(anims, {});
  const none = C.makeSheetCheckRunner({ makeWorker: () => null, pause: async () => {} });
  check('9g: L2: with no Worker the check runs in steps, with the same answer', same(await none.check(anims, {}), want));
  const posted = [];
  const fake = { onmessage: null, onerror: null, terminate() { this.stopped = true; }, postMessage(m) { posted.push(m); setTimeout(() => this.onmessage({ data: { id: m.id, ok: true, result: S.checkSheet(m.anims, m.opts) } }), 0); } };
  let made = 0;
  const viaWorker = C.makeSheetCheckRunner({ makeWorker: () => { made++; return fake; }, pause: async () => {} });
  const [r1, r2] = await Promise.all([viaWorker.check(anims, {}), viaWorker.check([walkRight], { heightLimit: 30 })]);
  check('9h: L2: one Worker serves every check, each answer by its own id', made === 1 && posted.length === 2 && posted[0].id !== posted[1].id && same(r1, want) && same(r2, S.checkSheet([walkRight], { heightLimit: 30 })));
  const broken = { onmessage: null, onerror: null, terminate() { this.stopped = true; }, postMessage() { setTimeout(() => this.onerror({}), 0); } };
  let tries = 0;
  const fallback = C.makeSheetCheckRunner({ makeWorker: () => { tries++; return broken; }, pause: async () => {} });
  const f1 = await fallback.check(anims, {});
  const f2 = await fallback.check(anims, {});
  check('9i: L2: a Worker that fails is stopped; that check and later ones run in steps, with the right answer', same(f1, want) && same(f2, want) && tries === 1 && broken.stopped === true);
  const silentPosts = [];
  const silent = { onmessage: null, onerror: null, terminate() { this.stopped = true; }, postMessage(m) { silentPosts.push(m.id); } };
  let silentMade = 0;
  const late = C.makeSheetCheckRunner({ makeWorker: () => { silentMade++; return silent; }, timeoutMs: 20, pause: async () => {} });
  check('9j: L2: a Worker that does not answer in time: the page checks it in steps', same(await late.check(anims, {}), want));
  const second = await late.check(anims, {});
  check('9m: REV F9-L1: a Worker that timed out is let go on its first timeout: the next check goes straight to steps, nothing more is sent to it', same(second, want) && silent.stopped === true && silentPosts.length === 1 && silentMade === 1, { silentPosts, silentMade });
  // AUDIT -031 L1: the failing Worker's waiting checks are answered by onerror at once, not by the timeout.
  const broken2 = { onmessage: null, onerror: null, terminate() {}, postMessage() { setTimeout(() => this.onerror({}), 0); } };
  const quick = C.makeSheetCheckRunner({ makeWorker: () => broken2, timeoutMs: 60_000, pause: async () => {} });
  const raced = await Promise.race([quick.check(anims, {}).then((r) => ['answer', r]), new Promise((r) => setTimeout(() => r(['timer']), 1000))]);
  check('9n: AUDIT L1: a failing Worker\'s check is answered at once through onerror (well before a 60 s timeout)', raced[0] === 'answer' && same(raced[1], want), raced[0]);
  // REV F9-L2: two checks answered out of order each get their own answer.
  const held = [];
  const reverse = { onmessage: null, onerror: null, terminate() {}, postMessage(m) { held.push(m); if (held.length === 2) setTimeout(() => { for (const x of [...held].reverse()) this.onmessage({ data: { id: x.id, ok: true, result: S.checkSheet(x.anims, x.opts) } }); }, 0); } };
  const ordered = C.makeSheetCheckRunner({ makeWorker: () => reverse, pause: async () => {} });
  const [o1, o2] = await Promise.all([ordered.check(anims, {}), ordered.check([walkRight], { heightLimit: 30 })]);
  check('9o: REV F9-L2: answers that come back in reverse order still reach their own checks, by id', same(o1, want) && same(o2, S.checkSheet([walkRight], { heightLimit: 30 })) && !same(o1, o2));
  const bad = { onmessage: null, onerror: null, terminate() {}, postMessage(m) { setTimeout(() => this.onmessage({ data: { id: m.id, ok: true, result: { rows: 'x' } } }), 0); } };
  check('9k: L2: an answer without the result\'s shape is not used', same(await C.makeSheetCheckRunner({ makeWorker: () => bad, pause: async () => {} }).check(anims, {}), want));
  const noRan = { onmessage: null, onerror: null, terminate() {}, postMessage(m) { setTimeout(() => this.onmessage({ data: { id: m.id, ok: true, result: { rows: [], set: [] } } }), 0); } };
  check('9k2: an answer without what ran is not used either (the quiet line reads it)', same(await C.makeSheetCheckRunner({ makeWorker: () => noRan, pause: async () => {} }).check(anims, {}), want));
  const ws = fs.readFileSync(path.join(ROOT, 'src/lib/sheetCheck.worker.ts'), 'utf8');
  const both = ['src/components/sprites/SheetCheckPanel.tsx', 'src/components/sprites/EditorSheetCheck.tsx'].map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8'));
  check('9l: L2: the Worker answers with checkSheet under the id; both panels check through the runner, never checkSheet on the page',
    ws.includes('scope.postMessage({ id, ok: true, result: checkSheet(anims, opts) });') && both.every((src) => src.includes('runnerRef.current ??= makeSheetCheckRunner();') && src.includes('await runnerRef.current.check(') && !/\bcheckSheet\(/.test(src)));
}

// ── 10. What ran, for the quiet line (DESIGN 2026-12-27-066, HQ -065) ──
{
  const ranOf = (anims, opts = {}) => S.checkSheet(anims, opts).ran;
  check('10a: what ran comes in DESIGN\'s order', same([...S.RAN_ORDER], ['changed', 'barely-moves', 'size-jump', 'leftover', 'off-palette', 'feet-row', 'height']));
  check('10b: a walk alone, no key, palette or limit: a different character, barely moves, size jumps (no leftover: no key is known)', same(ranOf([row('w', 'walk', hero)]), ['changed', 'barely-moves', 'size-jump']), ranOf([row('w', 'walk', hero)]));
  check('10c: one row with no type and no key: nothing ran', same(ranOf([row('u', null, hero)]), []), ranOf([row('u', null, hero)]));
  check('10d: two rows with no type: the feet row only', same(ranOf([row('u', null, hero), row('v', null, side)]), ['feet-row']));
  check('10e: on a row without a type, leftover only with a known key; off palette only with a palette; height only with a limit; in order',
    same(ranOf([row('u', null, hero)], { knownKeys: ['magenta'], projectPalette: first, heightLimit: 40 }), ['leftover', 'off-palette', 'height'])
    && same(ranOf([row('u', null, hero)], { knownKeys: [], projectPalette: [], heightLimit: 0 }), []));
  check('10f: an idle: a different character only (no motion check, no size jump since the gate; no key)', same(ranOf([row('i', 'idle', hero)]), ['changed']), ranOf([row('i', 'idle', hero)]));
  check('10g: a hurt: nothing (no check 2, no leftover rule, no motion check: a hit flashes)', same(ranOf([row('h', 'hurt', hero)]), []), ranOf([row('h', 'hurt', hero)]));
  check('10h: a jump and a walk: the feet row leaves the jump out, so it did not run', !ranOf([row('j', 'jump', hero), row('w', 'walk', side)]).includes('feet-row'));
  check('10i: a walk of two frames: check 2 ran; no size jump (it needs three) and no motion check (too few frames)', same(ranOf([row('w', 'walk', hero.slice(0, 2))]), ['changed']), ranOf([row('w', 'walk', hero.slice(0, 2))]));
  const noisy = hero.map((f) => { const g = clone(f); for (let p = 0, k = 0; p < g.data.length; p += 4, k++) if (g.data[p + 3] >= 128 || k % 2 === 0) { g.data[p] = k & 255; g.data[p + 1] = (k >> 8) & 255; g.data[p + 2] = 77; g.data[p + 3] = 255; } return g; });
  check('10j: check 2 and the leftover rule left alone on a picture of over 1,024 colors: neither named', !ranOf([row('w', 'walk', noisy)]).includes('changed') && !ranOf([row('w', 'walk', noisy)]).includes('leftover'), ranOf([row('w', 'walk', noisy)]));
  const many = [row('w', 'walk', hero), row('i', 'idle', side)];
  check('10k: in steps, the same', same((await S.checkSheetInSteps(many, { knownKeys: ['magenta'] }, async () => {})).ran, ranOf(many, { knownKeys: ['magenta'] })));
  // REV 2026-12-27-070 SC11-L1, wider by AUDIT -080: a first row that lacks a check a later row has, so the order things ran in is not the line's.
  const late = [row('u', null, hero), row('w', 'walk', side)];
  const lateOpts = { projectPalette: first };
  const wantOrder = ['changed', 'barely-moves', 'size-jump', 'off-palette', 'feet-row'];
  check('10l: REV SC11-L1: a row without a type, then a Walk, with a palette: DESIGN\'s order on both paths', same(ranOf(late, lateOpts), wantOrder) && same((await S.checkSheetInSteps(late, lateOpts, async () => {})).ran, wantOrder), [ranOf(late, lateOpts), (await S.checkSheetInSteps(late, lateOpts, async () => {})).ran]);
  // AUDIT -080 SC12-L2: "size jumps" only where a frame and both its neighbours are drawn, as sizeJump needs.
  const blankMid = [hero[0], blank(hero[0].width, hero[0].height), hero[2]];
  check('10m: AUDIT SC12-L2: a Walk of three frames with a blank middle frame: no size jump named; drawn, it is', !ranOf([row('w', 'walk', blankMid)]).includes('size-jump') && ranOf([row('w', 'walk', hero.slice(0, 3))]).includes('size-jump'), [ranOf([row('w', 'walk', blankMid)]), ranOf([row('w', 'walk', hero.slice(0, 3))])]);
}

// ── 11. The card's leftover rule on a sheet (HQ 2026-12-27-065 item 2, DESIGN -086) ──
{
  const boxOf = (f) => { let x0 = f.width, y0 = f.height, x1 = -1, y1 = -1; for (let y = 0; y < f.height; y++) for (let x = 0; x < f.width; x++) if (f.data[(y * f.width + x) * 4 + 3] >= 128) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return { x0, y0, x1, y1 }; };
  /** A 9 x 9 patch of the fill's pink against the figure's right side: too thick for Clean to take by default. */
  const patch = (f, rgb = [255, 0, 255]) => { const g = clone(f), b = boxOf(f), x0 = Math.min(f.width - 9, b.x1), y0 = Math.max(0, ((b.y0 + b.y1) >> 1) - 4); for (let y = y0; y < y0 + 9; y++) for (let x = x0; x < x0 + 9; x++) { const i = (y * f.width + x) * 4; if (g.data[i + 3] < 128) g.data.set([...rgb, 255], i); } return g; };
  const pinkRow = hero.map((f, i) => (i >= 4 && i <= 7 ? patch(f) : f));
  const fp = S.checkAnimation(row('w', 'walk', pinkRow), { knownKeys: ['magenta'] });
  check('11a: a Walk with the fill\'s pink in frames 5 to 8, magenta known: the card\'s rule marks those frames, and nothing else', same(ids(fp), ['fill']) && same(fp[0].frames, [4, 5, 6, 7]), fp);
  // AUDIT 2026-12-27-096 SC14-M1: on a sheet that never had the fill (no key known), pink art that first shows after frame 1 is not "the old background".
  check('11j: AUDIT SC14-M1: with no key known, the rule does not run: the same pink says nothing', S.checkAnimation(row('w', 'walk', pinkRow)).length === 0 && !S.checkSheet([row('w', 'walk', pinkRow)]).ran.includes('leftover'));
  // REV 2026-12-27-102 REV-SC15-L1: the key that turns the rule on is magenta, not any key.
  check('11l: REV-SC15-L1: with green or blue known but not magenta, the rule does not run on the same pink', ['green', 'blue'].every((k) => S.checkAnimation(row('w', 'walk', pinkRow), { knownKeys: [k] }).every((f) => f.id !== 'fill')));
  // keyResidue reads each key across the sheet, and the thick pink makes magenta "thick" there, so its finds here are a green key's.
  const both = pinkRow.map((f, i) => (i === 1 || i === 2 ? residue(f, [0, 255, 0]) : f));
  const fb = S.checkAnimation(row('w', 'walk', both), { knownKeys: ['green', 'magenta'] });
  check('11b: with keyResidue\'s finds in frames 2 and 3 (a known green key) and magenta known: both lines, each on its own frames', same(ids(fb), ['leftover', 'fill']) && same(fb[0].frames, [1, 2]) && same(fb[1].frames, [4, 5, 6, 7]), fb);
  check('11c: off on Attack, Cast, Destroy, Hurt and Death, and on a row without a type; on the rest it runs',
    ['attack', 'cast', 'destroy', 'hurt', 'death', null].every((t) => S.checkAnimation(row('x', t, pinkRow), { knownKeys: ['magenta'] }).every((f) => f.id !== 'fill'))
    && ['idle', 'walk', 'run', 'jump', 'custom'].every((t) => S.checkAnimation(row('x', t, pinkRow), { knownKeys: ['magenta'] }).some((f) => f.id === 'fill')));
  // REV 2026-12-27-088 SC13-M1: a crimson hit flash over the wizard's blue robe makes the fill's pink, in colors frame 1 does not have.
  const flash = (f) => { const g = clone(f); for (let i = 0; i < g.data.length; i += 4) if (g.data[i + 3] >= 128) { g.data[i] = Math.round(g.data[i] / 2 + 127.5); g.data[i + 1] = Math.round(g.data[i + 1] / 2); g.data[i + 2] = Math.round(g.data[i + 2] / 2 + 40); } return g; };
  const hit = Array.from({ length: 8 }, (_, i) => (i === 1 || i === 2 ? flash(hero[2]) : clone(hero[2])));
  check('11i: REV SC13-M1: a Hurt or Death row with a crimson hit flash over blue says nothing (the same flash on an Idle would read as the fill)',
    S.checkAnimation(row('h', 'hurt', hit), { knownKeys: ['magenta'] }).length === 0 && S.checkAnimation(row('d', 'death', hit), { knownKeys: ['magenta'] }).length === 0 && S.checkAnimation(row('i', 'idle', hit), { knownKeys: ['magenta'] }).some((f) => f.id === 'fill'), [S.checkAnimation(row('h', 'hurt', hit), { knownKeys: ['magenta'] }), S.checkAnimation(row('i', 'idle', hit), { knownKeys: ['magenta'] })]);
  // AUDIT -096 SC14-L1: the rule reads the frames after keyResidue's clean. A partial ring of the fill's magenta that Clean takes whole gets keyResidue's line, and the rule then says nothing.
  const leftRing = (f) => { const g = clone(f), A = (x, y) => x >= 0 && y >= 0 && x < f.width && y < f.height && f.data[(y * f.width + x) * 4 + 3] >= 128; for (let y = 0; y < f.height; y++) for (let x = 0; x < 26; x++) if (!A(x, y) && (A(x - 1, y) || A(x + 1, y) || A(x, y - 1) || A(x, y + 1))) g.data.set([255, 0, 255, 255], (y * f.width + x) * 4); return g; };
  const ringRow = hero.map((f, i) => (i >= 4 && i <= 7 ? leftRing(f) : f));
  const fr = S.checkAnimation(row('w', 'walk', ringRow), { knownKeys: ['magenta'] });
  check('11k: AUDIT SC14-L1: pink that Clean takes whole: keyResidue\'s line on frames 5 to 8, and no line from the rule', same(ids(fr), ['leftover']) && same(fr[0].frames, [4, 5, 6, 7]), fr);
  const ownPink = hero.map((f) => patch(f));
  check('11d: pink the character has in frame 1 is its own: not marked', S.checkAnimation(row('w', 'walk', ownPink), { knownKeys: ['magenta'] }).every((f) => f.id !== 'fill'));
  check('11e: pink in frame 1 alone is the stand-in start\'s, so it is not caught (the known limit)', S.checkAnimation(row('w', 'walk', hero.map((f, i) => (i === 0 ? patch(f) : f))), { knownKeys: ['magenta'] }).every((f) => f.id !== 'fill'));
  check('11f: what ran: "leftover" with magenta known (the rule, or keyResidue); not without a key',
    S.checkSheet([row('w', 'walk', hero)], { knownKeys: ['magenta'] }).ran.includes('leftover') && !S.checkSheet([row('w', 'walk', hero)]).ran.includes('leftover'));
  check('11g: the good strips stay quiet with the rule on', [['hero wizard walk', 'walk', hero], ['wizard side walk', 'walk', side], ['turning walk', 'walk', turning]].every(([, t, fr]) => S.checkAnimation(row('g', t, fr), { knownKeys: ['magenta'] }).length === 0));
  const many = [row('w', 'walk', both), row('i', 'idle', side)];
  check('11h: in steps, the same', same((await S.checkSheetInSteps(many, { knownKeys: ['green'] }, async () => {})), S.checkSheet(many, { knownKeys: ['green'] })));
}

// ── 7. Speed and hygiene ──
const t0 = performance.now();
S.checkSheet([row('a', 'walk', hero), row('b', 'walk', side), row('c', 'attack', sword), row('d', 'walk', turning)], { projectPalette: first, heightLimit: 40 });
const ms = performance.now() - t0;
console.log(`  speed: a sheet of four 16-frame animations in ${ms.toFixed(0)} ms`);
check('7a: a sheet of four 16-frame animations in under 2 s in Node', ms < 2000, ms);
const dash = String.fromCharCode(0x2014);
check('7b: no em dash in the new files', ['src/lib/sheetCheck.ts', 'scripts/sheet-check-test.mjs'].every((f) => !fs.readFileSync(path.join(ROOT, f), 'utf8').includes(dash)));

console.log(failed === 0 ? 'all passed' : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
