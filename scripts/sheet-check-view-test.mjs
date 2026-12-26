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
  },
  bundle: true, format: 'esm', platform: 'node', outdir: OUT, outExtension: { '.js': '.mjs' }, logLevel: 'silent',
  tsconfig: path.join(ROOT, 'tsconfig.json'),
});
const S = await import(pathToFileURL(path.join(OUT, 'sheet.mjs')).href);
const V = await import(pathToFileURL(path.join(OUT, 'view.mjs')).href);
const W = (await import(pathToFileURL(path.join(OUT, 'words.mjs')).href)).SHEET_CHECK_WORDS;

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
// A real idle at rest, and one whose feet drop 3 px in frames 4 and 5.
const restIdle = Array.from({ length: 8 }, () => clone(hero[2]));
const dropIdle = Array.from({ length: 8 }, (_, i) => (i === 3 || i === 4 ? down(hero[2], 3) : clone(hero[2])));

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
// Read as idles, a walk lifting its feet would get feet drift.
check('2a: (why) a walk read as an idle gets feet drift', S.checkAnimation({ id: 'w', name: 'w', type: 'idle', frames: hero }).some((f) => f.id === 'feet-drift'));
const t1 = panel([{ id: 'walk', name: 'Idle', type: 'idle', frames: hero }, { id: 'idle', name: 'Idle 2', type: 'idle', frames: dropIdle }]);
check('2b: no hints, every row at Idle: the walk gets no feet drift, and nothing else', flagsOf(t1.view, 'walk').length === 0, t1.view.rows[0]);
check('2c: each row is unknown, and carries the line', t1.view.rows.every((r) => r.unknown) && W.unknownRow === 'This row\'s type was not given, so its motion was not checked. Set its type to check it, or check it as idle.');
check('2d: the heading counts the rows: "Nothing flagged · 2 rows not checked for motion"', t1.view.heading === 'Nothing flagged · 2 rows not checked for motion' && t1.view.count === 0 && t1.view.unknownRows === 2, t1.view.heading);

// ── 3. DESIGN's test 2: "Check as idle" on the real idle ──
const t2 = panel([{ id: 'walk', name: 'Idle', type: 'idle', frames: hero }, { id: 'idle', name: 'Idle 2', type: 'idle', frames: dropIdle }], { asIdle: new Set(['idle']) });
check('3a: checked as idle, feet drift runs on it (3 px, frames 4 and 5)', same(flagsOf(t2.view, 'idle'), ['feet-drift']) && t2.view.rows[1].lines[0].text === 'The feet move up and down by 3 px across this loop.', t2.view.rows[1]);
check('3b: its line and its heading count go: "1 to look at · 1 row not checked for motion"', !t2.view.rows[1].unknown && t2.view.rows[0].unknown && t2.view.heading === '1 to look at · 1 row not checked for motion', t2.view.heading);
check('3c: "Check as idle" is the button\'s word', W.checkAsIdle === 'Check as idle');

// ── 4. DESIGN's test 3: the row changed to Walk ──
const still = Array.from({ length: 8 }, () => clone(hero[0]));
const t3a = panel([{ id: 'r', name: 'Idle', type: 'idle', frames: still }]);
const t3b = panel([{ id: 'r', name: 'Idle', type: 'walk', frames: still }]);
check('4a: a still row at Idle: unknown, no flag', t3a.view.rows[0].unknown && t3a.view.count === 0);
check('4b: changed to Walk, it checks as a walk ("barely moves") and the line goes', !t3b.view.rows[0].unknown && same(flagsOf(t3b.view, 'r'), ['barely-moves']) && t3b.view.rows[0].lines[0].text === W.barelyMoves('walk') && t3b.view.heading === '1 to look at', t3b.view);

// ── 5. With hints, Idle is typed ──
const t4 = panel([{ id: 'idle', name: 'Idle', type: 'idle', frames: dropIdle }], { hints: { animationType: 'idle' } });
check('5a: an idle sheet sent from the result card: typed, feet drift runs, no unknown count', !t4.view.rows[0].unknown && same(flagsOf(t4.view, 'idle'), ['feet-drift']) && t4.view.heading === '1 to look at');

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
check('6d: the heading counts every line, then the rows', t5.view.heading === `${t5.view.count} to look at · 3 rows not checked for motion` && t5.view.count === t5.view.set.length + t5.view.rows.reduce((n, r) => n + r.lines.length, 0));

// ── 7. Lines, fixes and words ──
const tallRow = hero.map((f, i) => (i === 5 ? (() => { const g = clone(f); let y0 = 0; for (let y = 0; y < f.height && !y0; y++) for (let x = 0; x < f.width; x++) if (f.data[(y * f.width + x) * 4 + 3] >= 128) { y0 = y; break; } for (let k = 1; k <= 6; k++) for (let x = 0; x < f.width; x++) { const s = (y0 * f.width + x) * 4; if (f.data[s + 3] >= 128) g.data.set(f.data.subarray(s, s + 4), ((y0 - k) * f.width + x) * 4); } return g; })() : f));
const t6 = panel([{ id: 'w', name: 'Walk', type: 'walk', frames: tallRow.map((f, i) => (i >= 2 && i <= 9 ? residue(f) : f)) }], { opts: { knownKeys: ['magenta'], projectPalette: first } });
const l6 = t6.view.rows[0].lines;
check('7a: a row\'s lines come in DESIGN\'s order', same(l6.map((l) => l.flag), ['size-jump', 'leftover', 'off-palette']), l6.map((l) => l.flag));
check('7b: size jump opens the editor at its frame, with DESIGN\'s line', l6[0].fix === 'editor' && l6[0].at === 5 && l6[0].text === 'Frame 6 is 6 px taller than the frames beside it.', l6[0]);
check('7c: leftover cleans, off palette snaps; their lines name frames by the card\'s rule', l6[1].fix === 'clean' && l6[1].text === 'Frames 3 to 10 still have bits of the old background.' && l6[2].fix === 'snap' && /^Frames .* have \d+ colors? outside the project palette\.$/.test(l6[2].text), l6);
const fakeResult = (rows, set = []) => ({ rows, set });
const vr = V.buildView([{ id: 'r', name: 'Walk', frames: 8, unknown: false }], fakeResult([{ id: 'r', flags: [
  { id: 'off-palette', frames: [1], colors: 1 }, { id: 'changed', frames: [1, 2, 3] }, { id: 'added', frames: [4] },
  { id: 'barely-moves', frames: [], motion: 0.1, type: 'walk' }, { id: 'feet-drift', frames: [6], px: 2 },
] }]), new Set());
check('7d: changed, added, barely moves, feet drift, off palette: order, fixes and words',
  same(vr.rows[0].lines.map((l) => [l.flag, l.fix]), [['changed', 'editor'], ['added', 'editor'], ['barely-moves', null], ['feet-drift', 'align'], ['off-palette', 'snap']])
  && vr.rows[0].lines[0].text === 'Frames 2 to 4 may show a different character.' && vr.rows[0].lines[0].at === 1
  && vr.rows[0].lines[1].text === 'Frame 5 may show something that is not in your character, such as a glow or a ring.'
  && vr.rows[0].lines[3].scope === 'r' && vr.rows[0].lines[4].text === 'Frame 2 has 1 color outside the project palette.', vr.rows[0].lines);
check('7e: the tile marks: short names per frame, in order, and the label joins them', same(vr.rows[0].marks[1], ['different character', 'off palette']) && W.tile(1, vr.rows[0].marks[1]) === 'Frame 2, different character and off palette' && W.tile(0, []) === 'Frame 1' && W.tile(4, vr.rows[0].marks[4]) === 'Frame 5, something added');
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
  && V.buildView([{ id: 'a', name: 'Attack', frames: 4, unknown: false }], fakeResult([], [{ id: 'height', limit: 48, rows: [{ id: 'a', frames: [1] }], frames: 1 }]), new Set(['set:height'])).rows[0].marks.every((m) => m.length === 0));
check('7j: one frame "has", more "have" (DESIGN\'s "{Frames} have", read for one frame)', W.leftover([3]) === 'Frame 4 still has bits of the old background.' && W.leftover([3, 4]) === 'Frames 4 and 5 still have bits of the old background.' && W.offPalette([0, 0], 2) === 'Frame 1 has 2 colors outside the project palette.');
check('7i: the heading words', W.heading(0) === 'Nothing flagged' && W.heading(1) === '1 to look at' && W.heading(3, 1) === '3 to look at · 1 row not checked for motion' && W.heading(0, 2) === 'Nothing flagged · 2 rows not checked for motion');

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
check('12h: the editor\'s words', W.editor.unknownTag === 'This tag\'s name is not an action, so its motion was not checked.' && W.editor.unknownAll === 'These frames have no tag, so their motion was not checked.' && W.editor.checkAs === 'Check as' && W.editor.checkAsItem('walk') === 'Check as walk' && W.editor.goToFrame(6) === 'Go to frame 6' && W.editor.allFrames === 'All frames');

// ── 11. Hygiene ──
const dash = String.fromCharCode(0x2014);
check('11a: no em dash in the new files', ['src/lib/sheetCheckView.ts', 'src/lib/sheetCheckWords.ts', 'src/components/sprites/CheckGrid.tsx', 'src/components/sprites/SheetCheckPanel.tsx', 'scripts/sheet-check-view-test.mjs'].every((f) => !fs.readFileSync(path.join(ROOT, f), 'utf8').includes(dash)));
void side;

console.log(failed === 0 ? 'all passed' : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
