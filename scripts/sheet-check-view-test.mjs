// The sheet check's panel view (src/lib/sheetCheckView.ts): the typed rule
// (DESIGN 2026-12-26-020, HQ 2026-12-26-022), the heading, the lines in
// order with their fixes, the tile marks, and "Not a problem" until a row's
// frames change. On the repo's own strips, with faults painted on copies.
// Run: node scripts/sheet-check-view-test.mjs
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.sheet-check-view-test');
await build({
  entryPoints: {
    sheet: path.join(ROOT, 'src/lib/sheetCheck.ts'),
    view: path.join(ROOT, 'src/lib/sheetCheckView.ts'),
    words: path.join(ROOT, 'src/lib/sheetCheckWords.ts'),
    card: path.join(ROOT, 'src/lib/resultCheckCard.ts'),
  },
  bundle: true, format: 'esm', platform: 'node', outdir: OUT, outExtension: { '.js': '.mjs' }, logLevel: 'silent',
  tsconfig: path.join(ROOT, 'tsconfig.json'),
});
const S = await import(pathToFileURL(path.join(OUT, 'sheet.mjs')).href);
const V = await import(pathToFileURL(path.join(OUT, 'view.mjs')).href);
const W = (await import(pathToFileURL(path.join(OUT, 'words.mjs')).href)).SHEET_CHECK_WORDS;
const Card = await import(pathToFileURL(path.join(OUT, 'card.mjs')).href);

let failed = 0;
function check(name, ok, note) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || note === undefined ? '' : ` (${JSON.stringify(note).slice(0, 400)})`}`);
  if (!ok) failed++;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Decodes an 8-bit RGBA, non-interlaced PNG (the repo's strips are). */
function readPng(file) {
  const b = fs.readFileSync(path.join(ROOT, file));
  let p = 8, width = 0, height = 0;
  const idat = [];
  while (p < b.length) {
    const len = b.readUInt32BE(p), type = b.toString('latin1', p + 4, p + 8), body = b.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') { width = body.readUInt32BE(0); height = body.readUInt32BE(4); }
    else if (type === 'IDAT') idat.push(body);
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
function down(f, dy) {
  const g = { width: f.width, height: f.height, data: new Uint8ClampedArray(f.data.length) };
  for (let y = 0; y + dy < f.height; y++) g.data.set(f.data.subarray(y * f.width * 4, (y + 1) * f.width * 4), (y + dy) * f.width * 4);
  return g;
}
function put(f, x, y, rgb) { const i = (y * f.width + x) * 4; f.data[i] = rgb[0]; f.data[i + 1] = rgb[1]; f.data[i + 2] = rgb[2]; f.data[i + 3] = 255; }
/** Bits of a magenta background left on a keyed frame (sheet-check-test's). */
function residue(f) {
  const g = clone(f), w = f.width, h = f.height, A = (x, y) => x >= 0 && y >= 0 && x < w && y < h && f.data[(y * w + x) * 4 + 3] >= 128;
  let edges = 0, pocket = false;
  for (let y = 1; y < h - 1 && edges < 3; y += 3) for (let x = 1; x < w - 1; x++) {
    if (!A(x, y) && A(x + 1, y) && !A(x - 1, y)) { put(g, x, y, [255, 0, 255]); edges++; break; }
  }
  for (let y = 2; y < h - 2 && !pocket; y++) for (let x = 2; x < w - 2 && !pocket; x++) {
    let inside = true;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!A(x + dx, y + dy)) inside = false;
    if (inside) { put(g, x, y, [255, 0, 255]); pocket = true; }
  }
  return g;
}
const colorsOf = (f) => { const s = new Set(); for (let i = 0; i < f.data.length; i += 4) if (f.data[i + 3] > 0) s.add('#' + [0, 1, 2].map((k) => f.data[i + k].toString(16).padStart(2, '0')).join('')); return s; };

const hero = cut(readPng('public/hero-wizard-walk.png'), 4, 4);
const side = cut(readPng('showcase/wizard-side-walk.png'), 4, 4);
// A real idle at rest, and one that turns into another figure in frames 5
// to 8 (feet drift, the idle's first typed line, is off since the gate, HQ
// 2026-12-27-054; check 2 is the typed line an idle still gets).
const restIdle = Array.from({ length: 8 }, () => clone(hero[2]));
const sword = cut(readPng('public/style-examples/anim-any-1.png'), 4, 4);
const count = (f) => { let n = 0; for (let i = 3; i < f.data.length; i += 4) if (f.data[i] >= 128) n++; return n; };
/** Another figure drawn at this one's size (BUILD's fitFigure). */
function fitFigure(f, target) {
  const k = Math.sqrt(target / count(f)), g = { width: f.width, height: f.height, data: new Uint8ClampedArray(f.data.length) }, c = f.width / 2;
  for (let y = 0; y < f.height; y++) for (let x = 0; x < f.width; x++) {
    const sx = Math.floor(c + (x - c) / k), sy = Math.floor(c + (y - c) / k);
    if (sx >= 0 && sy >= 0 && sx < f.width && sy < f.height) g.data.set(f.data.subarray((sy * f.width + sx) * 4, (sy * f.width + sx) * 4 + 4), (y * f.width + x) * 4);
  }
  return g;
}
const swapIdle = restIdle.map((f, i) => (i >= 4 ? fitFigure(sword[i], count(hero[2])) : f));

/** What the panel does for one press: the typed rule, then the library, then the view. */
function panel(rows, { hints = null, style = null, styleKey = null, asIdle = new Set(), dismissed = new Set(), opts = {} } = {}) {
  const idleHinted = V.idleFromHints(hints, style, styleKey);
  const anims = rows.map((r) => ({ id: r.id, name: r.name, type: V.checkTypeFor(r.type, idleHinted, asIdle.has(r.id)), frames: r.frames }));
  const result = S.checkSheet(anims, opts);
  const view = V.buildView(rows.map((r, i) => ({ id: r.id, name: r.name, frames: r.frames.length, unknown: anims[i].type === null })), result, dismissed);
  return { anims, result, view };
}
const flagsOf = (view, id) => view.rows.find((r) => r.id === id).lines.map((l) => l.flag);

// ── 1. The typed rule ──
check('1a: Idle with no hints is unknown; any other type is typed', V.checkTypeFor('idle', false, false) === null && V.checkTypeFor('walk', false, false) === 'walk' && V.checkTypeFor('attack', true, true) === 'attack');
check('1b: Idle named by the hints, or checked as idle, is typed', V.checkTypeFor('idle', true, false) === 'idle' && V.checkTypeFor('idle', false, true) === 'idle');
check('1c: the hints name Idle: the sheet\'s own type, an idle generation, a style with idle rows',
  V.idleFromHints({ animationType: 'idle' }, null, null) && V.idleFromHints(null, 'any_animation_idle', null)
  && V.idleFromHints(null, 'x', 'walking_and_idle') && V.idleFromHints(null, 'x', 'small_sprites') && V.idleFromHints(null, 'x', 'advanced_animation_idle'));
check('1d: no hints, another type, or a style whose Idle is a stand-in (any_animation, vfx) do not',
  !V.idleFromHints(null, null, null) && !V.idleFromHints({ animationType: 'walk' }, null, null) && !V.idleFromHints({}, null, null)
  && !V.idleFromHints(null, 'x', 'any_animation') && !V.idleFromHints(null, 'x', 'vfx') && !V.idleFromHints(null, 'x', 'four_angle_walking'));
check('1e: the default type is Idle', V.DEFAULT_TYPE === 'idle');

// ── 2. DESIGN's test 1: a sheet with no hints, every row left at Idle ──
// A row left at Idle with no hint says nothing typed, even where check 2 would.
check('2a: (why) the idle that turns into another figure, typed, gets "a different character"', S.checkAnimation({ id: 'i', name: 'i', type: 'idle', frames: swapIdle }).some((f) => f.id === 'changed'));
const t1 = panel([{ id: 'walk', name: 'Idle', type: 'idle', frames: hero }, { id: 'idle', name: 'Idle 2', type: 'idle', frames: swapIdle }]);
check('2b: no hints, every row at Idle: neither row gets a typed line', flagsOf(t1.view, 'walk').length === 0 && flagsOf(t1.view, 'idle').length === 0, t1.view.rows);
check('2c: each row is unknown, and carries the line', t1.view.rows.every((r) => r.unknown) && W.unknownRow === 'This row\'s type was not given, so it was not checked for motion or for a different character. Set its type to check it, or check it as idle.');
check('2d: the heading counts the rows: "Nothing flagged · 2 rows without a type" (DESIGN 2026-12-27-064)', t1.view.heading === 'Nothing flagged · 2 rows without a type' && t1.view.count === 0 && t1.view.unknownRows === 2, t1.view.heading);

// ── 3. DESIGN's test 2: "Check as idle" on the real idle ──
const t2 = panel([{ id: 'walk', name: 'Idle', type: 'idle', frames: hero }, { id: 'idle', name: 'Idle 2', type: 'idle', frames: swapIdle }], { asIdle: new Set(['idle']) });
check('3a: checked as idle, check 2 runs on it (frames 5 to 8), and nothing else', same(flagsOf(t2.view, 'idle'), ['changed']) && t2.view.rows[1].lines[0].text === 'Frames 5 to 8 may show a different character.', t2.view.rows[1]);
check('3b: its line and its heading count go: "1 to look at · 1 row without a type"', !t2.view.rows[1].unknown && t2.view.rows[0].unknown && t2.view.heading === '1 to look at · 1 row without a type', t2.view.heading);
check('3c: "Check as idle" is the button\'s word', W.checkAsIdle === 'Check as idle');

// ── 4. DESIGN's test 3: the row changed to Walk ──
const still = Array.from({ length: 8 }, () => clone(hero[0]));
const t3a = panel([{ id: 'r', name: 'Idle', type: 'idle', frames: still }]);
const t3b = panel([{ id: 'r', name: 'Idle', type: 'walk', frames: still }]);
check('4a: a still row at Idle: unknown, no flag', t3a.view.rows[0].unknown && t3a.view.count === 0);
check('4b: changed to Walk, it checks as a walk ("barely moves") and the line goes', !t3b.view.rows[0].unknown && same(flagsOf(t3b.view, 'r'), ['barely-moves']) && t3b.view.rows[0].lines[0].text === W.barelyMoves('walk') && t3b.view.heading === '1 to look at', t3b.view);

// ── 5. With hints, Idle is typed ──
const t4 = panel([{ id: 'idle', name: 'Idle', type: 'idle', frames: swapIdle }], { hints: { animationType: 'idle' } });
check('5a: an idle sheet sent from the result card: typed, check 2 runs, no unknown count', !t4.view.rows[0].unknown && same(flagsOf(t4.view, 'idle'), ['changed']) && t4.view.heading === '1 to look at');

// ── 6. HQ's check: every row unknown still gives the rest ──
const resWalk = hero.map((f, i) => (i >= 2 && i <= 9 ? residue(f) : f));
const first = [...colorsOf(hero[0])];
const lowered = hero.map((f) => down(f, 3));
const t5 = panel([
  { id: 'a', name: 'Idle', type: 'idle', frames: resWalk },
  { id: 'b', name: 'Idle 2', type: 'idle', frames: restIdle },
  { id: 'c', name: 'Idle 3', type: 'idle', frames: lowered },
], { opts: { knownKeys: ['magenta'], projectPalette: first, heightLimit: 50 } });
check('6a: every row unknown: leftover background and off palette still on their rows', t5.view.rows.every((r) => r.unknown) && flagsOf(t5.view, 'a').includes('leftover') && flagsOf(t5.view, 'a').includes('off-palette'), t5.view.rows[0].lines);
check('6b: the set rules still run: feet row and height', same(t5.view.set.map((l) => l.flag), ['feet-row', 'height']), t5.view.set);
check('6c: no motion flag on any unknown row', t5.view.rows.every((r) => r.lines.every((l) => l.flag === 'leftover' || l.flag === 'off-palette')));
check('6d: the heading counts every line, then the rows', t5.view.heading === `${t5.view.count} to look at · 3 rows without a type` && t5.view.count === t5.view.set.length + t5.view.rows.reduce((n, r) => n + r.lines.length, 0));

// ── 7. Lines, fixes and words ──
const tallRow = hero.map((f, i) => (i === 5 ? (() => { const g = clone(f); let y0 = 0; for (let y = 0; y < f.height && !y0; y++) for (let x = 0; x < f.width; x++) if (f.data[(y * f.width + x) * 4 + 3] >= 128) { y0 = y; break; } for (let k = 1; k <= 6; k++) for (let x = 0; x < f.width; x++) { const s = (y0 * f.width + x) * 4; if (f.data[s + 3] >= 128) g.data.set(f.data.subarray(s, s + 4), ((y0 - k) * f.width + x) * 4); } return g; })() : f));
const t6 = panel([{ id: 'w', name: 'Walk', type: 'walk', frames: tallRow.map((f, i) => (i >= 2 && i <= 9 ? residue(f) : f)) }], { opts: { knownKeys: ['magenta'], projectPalette: first } });
const l6 = t6.view.rows[0].lines;
check('7a: a row\'s lines come in DESIGN\'s order', same(l6.map((l) => l.flag), ['size-jump', 'leftover', 'off-palette']), l6.map((l) => l.flag));
check('7b: size jump opens the editor at its frame, with DESIGN\'s line', l6[0].fix === 'editor' && l6[0].at === 5 && l6[0].text === 'Frame 6 is 6 px taller than the frames beside it.', l6[0]);
check('7c: leftover cleans, off palette snaps; their lines name frames by the card\'s rule', l6[1].fix === 'clean' && l6[1].text === 'Frames 3 to 10 still have bits of the old background.' && l6[2].fix === 'snap' && /^Frames .* have \d+ colors? outside the project palette\.$/.test(l6[2].text), l6);
const fakeResult = (rows, set = [], ran = []) => ({ rows, set, ran });
const vr = V.buildView([{ id: 'r', name: 'Walk', frames: 8, unknown: false }], fakeResult([{ id: 'r', flags: [
  { id: 'off-palette', frames: [1], colors: 1 }, { id: 'changed', frames: [1, 2, 3] },
  { id: 'barely-moves', frames: [], motion: 0.1, type: 'walk' }, { id: 'feet-drift', frames: [6], px: 2 },
] }]), new Set());
check('7d: changed, barely moves, feet drift, off palette: order, fixes and words',
  same(vr.rows[0].lines.map((l) => [l.flag, l.fix]), [['changed', 'editor'], ['barely-moves', null], ['feet-drift', 'align'], ['off-palette', 'snap']])
  && vr.rows[0].lines[0].text === 'Frames 2 to 4 may show a different character.' && vr.rows[0].lines[0].at === 1
  && vr.rows[0].lines[2].scope === 'r' && vr.rows[0].lines[3].text === 'Frame 2 has 1 color outside the project palette.', vr.rows[0].lines);
check('7e: the tile marks: short names per frame, in order, and the label joins them', same(vr.rows[0].marks[1], ['different character', 'off palette']) && W.tile(1, vr.rows[0].marks[1]) === 'Frame 2, different character and off palette' && W.tile(0, []) === 'Frame 1' && (vr.rows[0].marks[4] ?? []).length === 0 && !('added' in W.short) && !('added' in W));
const vs = V.buildView([{ id: 'a', name: 'Attack', frames: 4, unknown: false }, { id: 'd', name: 'Death', frames: 4, unknown: false }], fakeResult([], [
  { id: 'feet-row', rows: [{ id: 'a', px: 3, lower: true }] }, { id: 'height', limit: 48, rows: [{ id: 'a', frames: [1, 2, 3] }, { id: 'd', frames: [5] }], frames: 4 },
]), new Set());
check('7f: the set lines: feet row by the row\'s own name with Align frames on it; height keeps its number, no fix',
  vs.set[0].text === 'The feet in Attack sit 3 px lower than in the other animations.' && vs.set[0].fix === 'align' && vs.set[0].scope === 'a'
  && vs.set[1].text === '4 frames are taller than 48 px: Attack (frames 2 to 4) and Death (frame 6).' && vs.set[1].fix === null, vs.set);
const vs2 = V.buildView([{ id: 'a', name: 'Attack', frames: 4, unknown: false }, { id: 'd', name: 'Death', frames: 4, unknown: false }], fakeResult([], [
  { id: 'feet-row', rows: [{ id: 'a', px: 3, lower: true }, { id: 'd', px: 2, lower: false }] }, { id: 'height', limit: 40, rows: [{ id: 'd', frames: [2] }], frames: 1 },
]), new Set());
check('7g: two animations off the row, and one tall frame: DESIGN\'s other wordings, Align frames on all frames',
  vs2.set[0].text === 'The feet in Attack and Death sit on a different row from the other animations.' && vs2.set[0].scope === undefined
  && vs2.set[1].text === '1 frame is taller than 40 px: Death (frame 3).');
check('7h: the feet row marks no tile; the height flag marks the frames it names, "over height limit" (DESIGN -034)',
  same(vs.rows[0].marks.map((m) => m.length), [0, 1, 1, 1]) && same(vs.rows[0].marks[1], ['over height limit']) && vs.rows[1].marks.every((m) => m.length === 0)
  && W.tile(2, vs.rows[0].marks[2]) === 'Frame 3, over height limit');
const vh = V.buildView([{ id: 'a', name: 'Attack', frames: 4, unknown: false }], fakeResult([{ id: 'a', flags: [{ id: 'off-palette', frames: [1], colors: 1 }] }], [{ id: 'height', limit: 48, rows: [{ id: 'a', frames: [1, 3] }], frames: 2 }]), new Set());
check('7h2: after the row\'s own short names; a dismissed height line takes its marks with it',
  same(vh.rows[0].marks[1], ['off palette', 'over height limit']) && same(vh.rows[0].marks[3], ['over height limit'])
  && V.buildView([{ id: 'a', name: 'Attack', frames: 4, unknown: false }], fakeResult([], [{ id: 'height', limit: 48, rows: [{ id: 'a', frames: [1] }], frames: 1 }]), new Set(['set:height:48'])).rows[0].marks.every((m) => m.length === 0));
check('7j: one frame "has", more "have" (DESIGN\'s "{Frames} have", read for one frame)', W.leftover([3]) === 'Frame 4 still has bits of the old background.' && W.leftover([3, 4]) === 'Frames 4 and 5 still have bits of the old background.' && W.offPalette([0, 0], 2) === 'Frame 1 has 2 colors outside the project palette.');
check('7i: the heading words', W.heading(0) === 'Nothing flagged' && W.heading(1) === '1 to look at' && W.heading(3, 1) === '3 to look at · 1 row without a type' && W.heading(0, 2) === 'Nothing flagged · 2 rows without a type');

// ── 8. "Not a problem" ──
const vd = V.buildView([{ id: 'r', name: 'Walk', frames: 8, unknown: false }], fakeResult([{ id: 'r', flags: [{ id: 'changed', frames: [1] }, { id: 'off-palette', frames: [1], colors: 2 }] }], [{ id: 'feet-row', rows: [{ id: 'r', px: 2, lower: true }] }]), new Set(['r:changed', 'set:feet-row']));
check('8a: a dismissed line goes, with its marks and its count', same(vd.rows[0].lines.map((l) => l.flag), ['off-palette']) && same(vd.rows[0].marks[1], ['off palette']) && vd.set.length === 0 && vd.count === 1 && vd.heading === '1 to look at', vd);
const before = new Map([['r', 's1'], ['q', 's2']]);
const kept = V.keepDismissed(new Set(['r:changed', 'q:leftover', 'set:height']), before, new Map([['r', 's1'], ['q', 's2']]));
check('8b: frames unchanged: every dismissal stays', same([...kept].sort(), ['q:leftover', 'r:changed', 'set:height']));
const moved = V.keepDismissed(new Set(['r:changed', 'r:off-palette', 'q:leftover', 'set:height']), before, new Map([['r', 's9'], ['q', 's2']]));
check('8c: a row\'s frames changed: its dismissals go, and the set\'s; the other row\'s stay', same([...moved].sort(), ['q:leftover']), [...moved]);
const gone = V.keepDismissed(new Set(['r:changed', 'q:leftover']), before, new Map([['q', 's2']]));
check('8d: a row taken away: its dismissals go', same([...gone], ['q:leftover']));
check('8e: the signature moves with one character of one frame, and with the frame order', V.signature(['aaa', 'bbb']) !== V.signature(['aaa', 'bbc']) && V.signature(['aaa', 'bbb']) !== V.signature(['bbb', 'aaa']) && V.signature(['ab', 'c']) !== V.signature(['a', 'bc']) && V.signature(['x']) === V.signature(['x']));

// ── 9. The height limit, kept in this browser ──
check('9a: the box takes a whole number of px from 1; anything else is no limit', V.parseHeightLimit('48') === 48 && V.parseHeightLimit(' 64 ') === 64 && V.parseHeightLimit('') === null && V.parseHeightLimit('0') === null && V.parseHeightLimit('4.5') === null && V.parseHeightLimit('-3') === null && V.parseHeightLimit('abc') === null && V.parseHeightLimit('5000') === null && V.parseHeightLimit('4096') === 4096);
const mem = new Map();
const store = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
check('9b: kept and read back under its own key; none forgets it', V.writeHeightLimit(store, 52) && mem.get('spritebrew_sheet_check_height_limit') === '52' && V.readHeightLimit(store) === 52 && V.writeHeightLimit(store, null) && !mem.has(V.HEIGHT_LIMIT_KEY) && V.readHeightLimit(store) === null);
const refusing = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } };
check('9c: a browser that refuses storage: no limit, and no throw', V.readHeightLimit(refusing) === null && V.writeHeightLimit(refusing, 3) === false && V.readHeightLimit(null) === null && V.writeHeightLimit(null, 3) === false);

// ── 10. The panel's wiring, as written ──
const panelSrc = fs.readFileSync(path.join(ROOT, 'src/components/sprites/SheetCheckPanel.tsx'), 'utf8');
check('10a: "Check as idle" is page state only: a useState, never written to storage; the height limit is the one thing kept',
  /const \[asIdle, setAsIdle\] = useState<ReadonlySet<string>>\(\(\) => new Set\(\)\);/.test(panelSrc) && !/sessionStorage|indexedDB/.test(panelSrc)
  && (panelSrc.match(/localStorage/g) ?? []).length === 1 && (panelSrc.match(/writeHeightLimit\(/g) ?? []).length === 1 && !/setItem\(/.test(panelSrc));
check('10b: the panel reads each row through the typed rule, with the hints and "Check as idle"', panelSrc.includes('const type = checkTypeFor(a.type, idleHinted, asIdle.has(a.id));') && panelSrc.includes('idleFromHints(hints, generationStyle, generationStyle ? resolveStyleRowKey(generationStyle) : null)'));
check('10c: the panel runs on the press, then again on what it reads; a new sheet starts closed and forgets the last check', panelSrc.includes('if (open) void run();') && /useEffect\(\(\) => \{\n    decodedRef\.current = new Map\(\);\n    lastRef\.current = null;\n    setChecked\(null\);\n    setAsIdle\(new Set\(\)\);\n    setDismissed\(new Set\(\)\);\n    setOpen\(false\);\n  \}, \[sheetId\]\);/.test(panelSrc));
const alignSrc = fs.readFileSync(path.join(ROOT, 'src/components/sprites/AlignFramesPanel.tsx'), 'utf8');
check('10d: Align frames takes the asked scope, a gone or empty group falling back to all frames, and the person still presses Align', alignSrc.includes('changeScope(id && animations.some((a) => a.id === id && a.frames.length > 0) ? id : ALL_FRAMES);') && alignSrc.includes('selectRef.current?.focus();'));

// ── 12. The editor's rows (DESIGN 2026-12-26-034, approved by HQ 2026-12-26-043) ──
check('12a: a tag named exactly a type word is typed, in any case, spaces trimmed', V.tagType('Walk') === 'walk' && V.tagType(' walk ') === 'walk' && V.tagType('WALK') === 'walk' && V.tagType('Idle') === 'idle' && V.tagType('attack') === 'attack' && V.tagType('Death') === 'death' && V.tagType('Subtle Motion') === 'subtle');
check('12b: a near miss stays unknown: "Walk Cycle", "walk_left", "Walk 2", "", "Walking"', [ 'Walk Cycle', 'walk_left', 'Walk 2', '', 'Walking', 'Idle!' ].every((n) => V.tagType(n) === null));
check('12c: "Check as" offers the types with motion checks, in lower case', same([...V.CHECK_AS_TYPES], ['walk', 'run', 'idle', 'attack', 'jump', 'destroy', 'death']));
const ve = V.buildView([{ id: 't1', name: 'Walk', frames: 4, unknown: false, offset: 4 }, { id: 't2', name: 'Bob', frames: 4, unknown: true, offset: 8 }], fakeResult([
  { id: 't1', flags: [{ id: 'changed', frames: [1, 2, 3] }, { id: 'size-jump', frames: [2], px: 3, taller: true }] },
  { id: 't2', flags: [{ id: 'off-palette', frames: [0], colors: 2 }] },
], [{ id: 'height', limit: 40, rows: [{ id: 't1', frames: [0] }, { id: 't2', frames: [1, 2] }], frames: 3 }]), new Set());
check('12d: with an offset, the lines name the timeline\'s frames; the fix still opens the strip place',
  ve.rows[0].lines[0].text === 'Frames 6 to 8 may show a different character.' && ve.rows[0].lines[0].at === 1
  && ve.rows[0].lines[1].text === 'Frame 7 is 3 px taller than the frames beside it.' && ve.rows[0].lines[1].at === 2
  && ve.rows[1].lines[0].text === 'Frame 9 has 2 colors outside the project palette.', ve.rows.map((r) => r.lines.map((l) => l.text)));
check('12e: the height line too, and each row keeps its offset for its tiles', ve.set[0].text === '3 frames are taller than 40 px: Walk (frame 5) and Bob (frames 10 and 11).' && ve.rows[0].offset === 4 && ve.rows[1].offset === 8 && W.tile(1 + ve.rows[0].offset, ve.rows[0].marks[1]) === 'Frame 6, different character', ve.set);
check('12f: no offset is 0, as on Upload & Slice', V.buildView([{ id: 'r', name: 'R', frames: 2, unknown: false }], fakeResult([{ id: 'r', flags: [{ id: 'changed', frames: [1] }] }]), new Set()).rows[0].offset === 0);
const b1 = new Uint8ClampedArray([1, 2, 3, 4]), b2 = new Uint8ClampedArray([1, 2, 3, 5]);
check('12g: the pixel hash moves with one byte, and with the length', V.hashBytes(b1) !== V.hashBytes(b2) && V.hashBytes(b1) === V.hashBytes(new Uint8ClampedArray([1, 2, 3, 4])) && V.hashBytes(new Uint8ClampedArray([0])) !== V.hashBytes(new Uint8ClampedArray([0, 0])));
check('12h: the editor\'s words', W.editor.unknownTag === 'This tag\'s name is not an action, so it was not checked for motion or for a different character.' && W.editor.unknownAll === 'These frames have no tag, so they were not checked for motion or for a different character.' && W.editor.checkAs === 'Check as' && W.editor.checkAsItem('walk') === 'Check as walk' && W.editor.goToFrame(6) === 'Go to frame 6' && W.editor.allFrames === 'All frames');

// ── 13. AUDIT 2026-12-26-061 and HQ -064: the six Lows, and the group's type ──
{
  const one = [{ id: 'w', name: 'Walk', frames: 16, unknown: false }];
  const at = (limit, frames) => fakeResult([], [{ id: 'height', limit, rows: [{ id: 'w', frames }], frames: frames.length }]);
  const v12 = V.buildView(one, at(12, [1, 2]), new Set());
  const gone = V.buildView(one, at(12, [1, 2]), new Set([v12.set[0].key]));
  const back = V.buildView(one, at(11, [0, 1, 2, 3, 4, 5, 6, 7]), new Set([v12.set[0].key]));
  check('13a: R1 L2: a height line dismissed at 12 comes back at 11, with its count', gone.set.length === 0 && back.set.length === 1 && back.set[0].text.startsWith('8 frames are taller than 11 px') && back.count === 1 && v12.set[0].key === 'set:height:12', { gone: gone.set, back: back.set });
  check('13b: R1 L3: the box takes digits only, four at most; "64px" is 64', V.heightBoxText('64px') === '64' && V.heightBoxText('12345') === '1234' && V.heightBoxText(' 4 8 ') === '48' && V.heightBoxText('abc') === '');
  check('13c: R1 L3: on leaving the box or Enter: empty is no limit; a number it cannot take keeps the limit in use; the box then shows that limit',
    V.settleHeightLimit('', 48) === null && V.settleHeightLimit('0', 48) === 48 && V.settleHeightLimit('5000', 48) === 48 && V.settleHeightLimit('32', 48) === 32 && V.settleHeightLimit('0', null) === null
    && V.heightBoxShown(48) === '48' && V.heightBoxShown(null) === '' && V.heightBoxShown(V.settleHeightLimit('0', 48)) === '48');
  check('13d: R1 L4: the row signature moves with the type, not only the frames', V.rowSignature('idle', ['a', 'b']) !== V.rowSignature('walk', ['a', 'b']) && V.rowSignature('walk', ['a', 'b']) === V.rowSignature('walk', ['a', 'b']) && V.rowSignature('walk', ['a', 'b']) !== V.rowSignature('walk', ['a', 'c']));
  const small = { width: 2, height: 2, data: new Uint8ClampedArray([1, 1, 1, 255, 2, 2, 2, 255, 3, 3, 3, 255, 4, 4, 4, 255]) };
  const big = { width: 4, height: 3, data: new Uint8ClampedArray(48) };
  const [pb, ps] = V.oneSize([big, small]);
  const px = (f, x, y) => f.data[(y * f.width + x) * 4];
  check('13e: R1 L4: a smaller frame sits bottom center on the largest; the largest is kept as it is', pb === big && ps.width === 4 && ps.height === 3 && px(ps, 1, 1) === 1 && px(ps, 2, 1) === 2 && px(ps, 1, 2) === 3 && px(ps, 2, 2) === 4 && px(ps, 0, 2) === 0 && px(ps, 1, 0) === 0 && V.oneSize([]).length === 0);
  // Step 4 L2: the editor's wiring, as pure functions.
  const tags = [{ name: 'Walk', from: 4, to: 7 }, { name: 'stand', from: 8, to: 9 }, { name: 'gone', from: 9, to: 12 }];
  const er = V.editorRows(tags, 10, 'All frames');
  check('13f: S4 L2: each tag in range is a row from its first frame; a tag past the end is left out', same(er.map((r) => [r.name, r.from, r.to, r.tag]), [['Walk', 4, 7, true], ['stand', 8, 9, true]]));
  check('13g: S4 L2: a tile and "Go to frame" add the tag\'s start: frame 6 of the timeline is place 1 of a tag from frame 5', V.editorFrameOf(er[0], 1) === 5
    && same(V.editorFix({ key: `${er[0].id}:changed`, flag: 'changed', text: '', fix: 'editor', at: 2 }, er[0]), { kind: 'frame', index: 6, label: 'Go to frame 7' }));
  check('13h: S4 L2: off palette keeps Snap; align, clean and none have no fix in the editor',
    same(V.editorFix({ key: 'x:off-palette', flag: 'off-palette', text: '', fix: 'snap' }, er[0]), { kind: 'snap', label: 'Snap to project palette' })
    && V.editorFix({ key: 'x:feet-drift', flag: 'feet-drift', text: '', fix: 'align' }, er[0]) === null && V.editorFix({ key: 'x:leftover', flag: 'leftover', text: '', fix: 'clean' }, er[0]) === null
    && V.editorFix({ key: 'x:barely-moves', flag: 'barely-moves', text: '', fix: null }, er[0]) === null && V.editorFix({ key: 'x:changed', flag: 'changed', text: '', fix: 'editor', at: 0 }, null) === null);
  const ca = V.checkAsChange(new Map([['q', 'run']]), new Set([`${er[1].id}:feet-drift`, `${er[1].id}:off-palette`, `${er[0].id}:changed`, 'set:feet-row']), er[1].id, 'idle');
  check('13i: S4 L2: "Check as" sets the row\'s type and drops only that row\'s answers', ca.checkAs.get(er[1].id) === 'idle' && ca.checkAs.get('q') === 'run' && same([...ca.dismissed].sort(), [`${er[0].id}:changed`, 'set:feet-row'].sort()));
  const keys = Array.from({ length: 10 }, (_, i) => `f${i}:h`);
  const renamed = V.editorRows([{ name: 'Walking', from: 4, to: 7 }], 10, 'All frames');
  check('13j: S4 L2: a renamed tag is a change to its row; its frames unchanged otherwise read the same', V.editorRowSignature(er[0], keys) !== V.editorRowSignature({ ...er[0], name: 'Walking' }, keys) && V.editorRowSignature(er[0], keys) === V.editorRowSignature({ ...er[0] }, keys) && V.editorRowSignature(er[0], keys) !== V.editorRowSignature(er[0], keys.map((k, i) => (i === 5 ? 'f5:x' : k))) && renamed[0].name === 'Walking');
  check('13k: S4 L1: the menu keeps the pick: own types first, then "Check as"', V.editorTypeOf(er[1], new Map([[er[1].id, 'idle']])) === 'idle' && V.editorOwnType(er[1]) === null && V.editorTypeOf(er[0], new Map([[er[0].id, 'idle']])) === 'walk' && V.editorOwnType(er[0]) === 'walk');
  // HQ -064: a group opened from Upload & Slice, by the same rule as a row.
  const gWalk = V.editorRows([], 6, 'All frames', { name: 'Hero walk', type: 'walk' });
  const gIdle = V.editorRows([], 6, 'All frames', { name: 'Hero idle', type: 'idle' });
  check('13l: a group\'s frames: its name; its type counts when set and not the default Idle', same(gWalk.map((r) => [r.name, r.type, r.from, r.to, r.tag]), [['Hero walk', 'walk', 0, 5, false]]) && V.editorTypeOf(gWalk[0], new Map()) === 'walk' && V.editorOwnType(gWalk[0]) === 'walk'
    && gIdle[0].name === 'Hero idle' && V.editorTypeOf(gIdle[0], new Map()) === null && V.editorTypeOf(gIdle[0], new Map([['all-frames', 'idle']])) === 'idle');
  check('13m: no group, no tags: "All frames", unknown; tags win over a group', V.editorRows([], 3, 'All frames')[0].name === 'All frames' && V.editorTypeOf(V.editorRows([], 3, 'All frames')[0], new Map()) === null && V.editorRows([{ name: 'Run', from: 0, to: 2 }], 3, 'All frames', { name: 'G', type: 'walk' })[0].name === 'Run' && V.editorRows([], 0, 'All frames').length === 0);
  check('13r: DESIGN -069: a group left at Idle has its own line; tags and "All frames" keep theirs',
    V.editorUnknownLine(gIdle[0]) === 'This group\'s type was not given, so it was not checked for motion or for a different character.' && W.editor.unknownGroup === V.editorUnknownLine(gIdle[0])
    && V.editorUnknownLine(V.editorRows([], 3, 'All frames')[0]) === W.editor.unknownAll && V.editorUnknownLine(er[1]) === W.editor.unknownTag
    && gIdle[0].group === true && er[1].group === undefined && V.editorRows([], 3, 'All frames')[0].group === false);
  const gHinted = V.editorRows([], 6, 'All frames', { name: 'Hero idle', type: 'idle', idleHinted: true });
  check('13s: AUDIT -096 L1: a group left at Idle on a sheet whose hints name Idle is typed in the group editor, as on Upload & Slice', V.editorTypeOf(gHinted[0], new Map()) === 'idle' && V.editorOwnType(gHinted[0]) === 'idle'
    && V.editorTypeOf(V.editorRows([], 6, 'All frames', { name: 'G', type: 'idle', idleHinted: false })[0], new Map()) === null && V.editorTypeOf(V.editorRows([], 6, 'All frames', { name: 'G', type: 'walk', idleHinted: true })[0], new Map()) === 'walk');
  // REV 2026-12-27-005 L3: two animations, both named, neither blamed.
  const vp = V.buildView([{ id: 'walk', name: 'Walk', frames: 4, unknown: false }, { id: 'idle', name: 'Idle', frames: 4, unknown: false }], fakeResult([], [{ id: 'feet-row', rows: [{ id: 'walk', px: 3, lower: true }, { id: 'idle', px: 3, lower: false }], apart: 3 }]), new Set());
  check('13t: REV L3, DESIGN -009: two animations: "The feet in Walk and Idle sit on rows 3 px apart.", in sheet order; Align frames on all frames (DESIGN\'s fallback); no tile marked',
    vp.set.length === 1 && vp.set[0].text === 'The feet in Walk and Idle sit on rows 3 px apart.' && vp.set[0].fix === 'align' && vp.set[0].scope === undefined && vp.rows.every((r) => r.marks.every((m) => m.length === 0)) && W.feetRowPair('A', 'B', 2) === 'The feet in A and B sit on rows 2 px apart.', vp.set);
  // The components' wiring, as written.
  const grid = fs.readFileSync(path.join(ROOT, 'src/components/sprites/CheckGrid.tsx'), 'utf8');
  const edSrc = fs.readFileSync(path.join(ROOT, 'src/components/sprites/EditorSheetCheck.tsx'), 'utf8');
  check('13n: R1 L4 / S4 L2: "Not a problem" sends focus to the heading; tiles are named with the offset; the menu shows the pick',
    /const dismiss = \(key: string\) => \{\n    p\.onDismiss\(key\);\n    requestAnimationFrame\(\(\) => headingRef\.current\?\.focus\(\)\);/.test(grid)
    && (grid.match(/W\.tile\(place \+ offset, /g) ?? []).length === 3 && grid.includes("value={cell.checkedAs ?? ''}") && grid.includes('(cell.unknown || (p.onCheckAs && cell.checkedAs))'));
  check('13o: S4 L2: the editor\'s fixes and tiles close without sending focus back, and go through the pure functions',
    (edSrc.match(/close\(false\);/g) ?? []).length === 2 && edSrc.includes('const fix = editorFix(line, rowOf(line.key));') && edSrc.includes('onGoToFrame(editorFrameOf(r, place));') && edSrc.includes('const next = checkAsChange(checkAs, dismissed, id, type);')
    && edSrc.includes('checkedAs: editorOwnType(r) === null ? checkAs.get(r.id) : undefined,') && edSrc.includes('unknownLine: editorUnknownLine(r),') && edSrc.includes('const rows = editorRows(st.tags, frames.length, W.editor.allFrames, group);'));
  const ge = fs.readFileSync(path.join(ROOT, 'src/components/sprites/useGroupEditor.tsx'), 'utf8');
  const pe = fs.readFileSync(path.join(ROOT, 'src/components/sprites/PixelEditor.tsx'), 'utf8');
  const pb2 = fs.readFileSync(path.join(ROOT, 'src/components/sprites/PixelEditorBody.tsx'), 'utf8');
  check('13p: the group reaches the check: group editor, editor, body; the hints read as Upload & Slice reads them', ge.includes('idleFromHints(s.currentSheetMetadata, s.generationStyle, s.generationStyle ? resolveStyleRowKey(s.generationStyle) : null)') && ge.includes('{ name: groupName, type: groupType, idleHinted }') && ge.includes('checkGroup={checkGroup}') && pe.includes('checkGroup={checkGroup}') && pb2.includes('useEditorSheetCheck({ onGoToFrame: goToFrame, onPreviewSnap: previewSnap, group: checkGroup })'));
  const both = [fs.readFileSync(path.join(ROOT, 'src/components/sprites/SheetCheckPanel.tsx'), 'utf8'), edSrc];
  check('13q: R1 L3: both height boxes settle on leaving or Enter through settleHeightLimit, and show the limit in use', both.every((src) => src.includes('const next = settleHeightLimit(heightText, heightLimit);') && src.includes('onBlur={settleHeight}') && src.includes("if (e.key === 'Enter') {") && src.includes('setHeightText(heightBoxShown(next));') && src.includes('onChange={(e) => setHeightText(heightBoxText(e.target.value))}')));
}

// ── 11. Hygiene ──
const dash = String.fromCharCode(0x2014);
check('11a: no em dash in the new files', ['src/lib/sheetCheckView.ts', 'src/lib/sheetCheckWords.ts', 'src/components/sprites/CheckGrid.tsx', 'src/components/sprites/SheetCheckPanel.tsx', 'src/components/sprites/EditorSheetCheck.tsx', 'scripts/sheet-check-view-test.mjs'].every((f) => !fs.readFileSync(path.join(ROOT, f), 'utf8').includes(dash)));
void side;

// ── 14. The quiet line under "Nothing flagged" (DESIGN 2026-12-27-066, HQ -065) ──
{
  const TAIL = ' It does not look for white patches or stray marks.';
  check('14a: DESIGN\'s example, word for word', W.quiet(['size-jump', 'leftover', 'feet-row']) === 'Checked for size jumps, leftover background color and the feet row.' + TAIL, W.quiet(['size-jump', 'leftover', 'feet-row']));
  check('14b: one item', W.quiet(['leftover']) === 'Checked for leftover background color.' + TAIL);
  check('14c: every item, in the table\'s order', W.quiet(['changed', 'barely-moves', 'size-jump', 'leftover', 'off-palette', 'feet-row', 'height']) === 'Checked for a different character, frames that barely move, size jumps, leftover background color, colors outside the project palette, the feet row and the height limit.' + TAIL);
  const q1 = panel([{ id: 'w', name: 'Walk', type: 'walk', frames: hero }, { id: 'i', name: 'Idle', type: 'idle', frames: restIdle }], { hints: { animationType: 'idle' }, opts: { knownKeys: ['magenta'] } });
  check('14d: DESIGN\'s test 1: a Walk and an Idle sent to the Slicer, no palette or limit: the line names what ran', q1.view.count === 0 && q1.view.quiet === 'Checked for a different character, frames that barely move, size jumps, leftover background color and the feet row.' + TAIL, q1.view);
  const q3 = panel([{ id: 'w', name: 'Walk', type: 'walk', frames: hero }], { opts: { knownKeys: ['magenta'], projectPalette: [...colorsOf(hero[0]), ...new Set(hero.flatMap((f) => [...colorsOf(f)]))], heightLimit: 200 } });
  check('14e: DESIGN\'s test 3: a palette and a limit join, in order', q3.view.count === 0 && q3.view.quiet === 'Checked for a different character, frames that barely move, size jumps, leftover background color, colors outside the project palette and the height limit.' + TAIL, q3.view);
  check('14f: DESIGN\'s test 4: with a flag showing, no line', t6.view.count > 0 && t6.view.quiet === null);
  const dis = V.buildView([{ id: 'r', name: 'Walk', frames: 8, unknown: false }], fakeResult([{ id: 'r', flags: [{ id: 'changed', frames: [1, 2] }] }], [], ['changed']), new Set(['r:changed']));
  check('14g: once every line is "Not a problem", the quiet line shows what ran', dis.count === 0 && dis.quiet === 'Checked for a different character.' + TAIL, dis);
  // DESIGN 2026-12-27-068: nothing ran, so the heading says so, with how to give the check something to look at.
  const plainIdle = panel([{ id: 'i', name: 'Idle', type: 'idle', frames: restIdle }]);
  check('14h: DESIGN\'s test 1: a plain upload, one row at Idle, no hint, palette or limit: "Nothing checked · 1 row without a type" and the Upload & Slice hint',
    plainIdle.view.heading === 'Nothing checked · 1 row without a type' && plainIdle.view.quiet === 'Set a row\'s type or a project palette to check this sheet.' + TAIL, plainIdle.view);
  const asIdleNow = panel([{ id: 'i', name: 'Idle', type: 'idle', frames: restIdle }], { asIdle: new Set(['i']) });
  check('14i: DESIGN\'s test 2: after "Check as idle", "Nothing flagged" and "Checked for a different character and leftover background color." (the card\'s rule runs on a typed row, -086)', asIdleNow.view.heading === 'Nothing flagged' && asIdleNow.view.quiet === 'Checked for a different character and leftover background color.' + TAIL, asIdleNow.view);
  const inEditor = V.buildView([{ id: 'i', name: 'All frames', frames: 8, unknown: true }], S.checkSheet([{ id: 'i', name: 'All frames', type: null, frames: restIdle }], { knownKeys: [] }), new Set(), 'editor');
  check('14j: DESIGN\'s test 3: the same frames in the editor: "Nothing checked" and the editor\'s hint naming "Check as"', inEditor.heading === 'Nothing checked · 1 row without a type' && inEditor.quiet === 'Use "Check as" on a row, or set a project palette, to check this sheet.' + TAIL, inEditor);
  const slicer = panel([{ id: 'w', name: 'Walk', type: 'walk', frames: hero }], { opts: { knownKeys: ['magenta'] } });
  check('14k: DESIGN\'s test 4: Send to Slicer\'s sheet with a typed row: "Nothing flagged", and the line names leftover background color', slicer.view.heading === 'Nothing flagged' && slicer.view.quiet.includes('leftover background color'), slicer.view);
  const editorSrc = fs.readFileSync(path.join(ROOT, 'src/components/sprites/EditorSheetCheck.tsx'), 'utf8');
  const panelSrc = fs.readFileSync(path.join(ROOT, 'src/components/sprites/SheetCheckPanel.tsx'), 'utf8');
  const gridSrc = fs.readFileSync(path.join(ROOT, 'src/components/sprites/CheckGrid.tsx'), 'utf8');
  check('14m: the editor asks for its own hint, Upload & Slice for the default; both pass the quiet line; the heading is described by it',
    /buildView\([\s\S]*?dismissed,\s*'editor'\s*\)/.test(editorSrc) && /buildView\(inRows, checked\.result, dismissed\)/.test(panelSrc)
    && editorSrc.includes('quiet={view.quiet}') && panelSrc.includes('quiet={view.quiet}') && gridSrc.includes('aria-describedby={quiet ? quietId : undefined}'));
  // DESIGN 2026-12-27-086: the card's rule on a sheet, in the card's own words; and SC12-L1.
  const fillView = V.buildView([{ id: 'w', name: 'Walk', frames: 12, unknown: false }], fakeResult([{ id: 'w', flags: [{ id: 'leftover', frames: [1, 2] }, { id: 'fill', frames: [4, 5, 6, 7] }] }], [], ['leftover']), new Set());
  const fl = fillView.rows[0].lines;
  check('14n: DESIGN -086 tests 1 and 2: keyResidue\'s line with Clean, then the card\'s line word for word, opening the editor at frame 5',
    same(fl.map((l) => [l.flag, l.fix]), [['leftover', 'clean'], ['fill', 'editor']]) && fl[1].text === 'Frames 5 to 8 may still have bits of the old background, such as a pink fringe or pink specks near your character.' && fl[1].at === 4 && W.fix.editor === 'Open in the editor', fl);
  check('14o: one voice: the line is the card\'s own lineFor', fl[1].text === Card.lineFor('leftover', [5, 6, 7, 8]));
  check('14p: the tile says "leftover background" for either rule, once for a frame both name', same(fillView.rows[0].marks[2], ['leftover background']) && same(fillView.rows[0].marks[5], ['leftover background']) && same(V.buildView([{ id: 'w', name: 'Walk', frames: 8, unknown: false }], fakeResult([{ id: 'w', flags: [{ id: 'leftover', frames: [3] }, { id: 'fill', frames: [3] }] }], [], ['leftover']), new Set()).rows[0].marks[3], ['leftover background']));
  const er14 = V.editorRows([{ name: 'Walk', from: 10, to: 21 }], 30, 'All frames');
  const ef = V.buildView([{ id: er14[0].id, name: 'Walk', frames: 12, unknown: false, offset: 10 }], fakeResult([{ id: er14[0].id, flags: [{ id: 'fill', frames: [4, 5] }] }], [], ['leftover']), new Set(), 'editor');
  check('14q: DESIGN -086 test 3: in the editor, "Go to frame 15", and the line names the timeline\'s frames', V.editorFix(ef.rows[0].lines[0], er14[0])?.label === 'Go to frame 15' && ef.rows[0].lines[0].text.startsWith('Frames 15 and 16 may still have'), [ef.rows[0].lines[0], V.editorFix(ef.rows[0].lines[0], er14[0])]);
  const oneFrame = panel([{ id: 'w', name: 'Walk', type: 'walk', frames: [hero[0]] }]);
  check('14r: SC12-L1: every row typed and none checked (one frame): "Nothing checked", with DESIGN\'s hint for it', oneFrame.view.heading === 'Nothing checked' && oneFrame.view.quiet === 'No check applies to these rows as they are. Set a project palette to check their colors.' + TAIL, oneFrame.view);
  const mixed = panel([{ id: 'u', name: 'Idle', type: 'idle', frames: restIdle }, { id: 'j', name: 'Jump', type: 'jump', frames: [hero[0]] }]);
  check('14s: a mix, one row without a type: "Nothing checked · 1 row without a type", with -068\'s hint', mixed.view.heading === 'Nothing checked · 1 row without a type' && mixed.view.quiet === 'Set a row\'s type or a project palette to check this sheet.' + TAIL, mixed.view);
  check('14l: the heading words: "Nothing checked" only when nothing ran', W.heading(0, 0, true) === 'Nothing checked' && W.heading(0, 2, true) === 'Nothing checked · 2 rows without a type' && W.heading(0, 0) === 'Nothing flagged');
}

console.log(failed === 0 ? 'all passed' : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
