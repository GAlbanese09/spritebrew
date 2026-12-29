// Recolor variants, slice 1, the pure part (HQ 2026-12-29-006, DESIGN
// design/tickets/recolor-variants.md, BUILD-2 build/recolor-variants-plan.md):
// the share of the art in a ramp, the defaults, the mapping, the recolor, file
// names, and what is kept. Made-up art only: an invented slime drawn here.
// Run: node scripts/recolor-variants-test.mjs
import { build } from 'esbuild';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.recolor-variants-test');
await build({
  entryPoints: { rv: path.join(ROOT, 'src/lib/recolorVariants.ts'), ramps: path.join(ROOT, 'src/lib/paletteRamps.ts'), words: path.join(ROOT, 'src/lib/recolorVariantsWords.ts') },
  bundle: true, format: 'esm', platform: 'node', outdir: OUT, outExtension: { '.js': '.mjs' }, logLevel: 'silent',
  tsconfig: path.join(ROOT, 'tsconfig.json'),
});
const R = await import(pathToFileURL(path.join(OUT, 'rv.mjs')).href);
const P = await import(pathToFileURL(path.join(OUT, 'ramps.mjs')).href);
const { RV_WORDS: Wd } = await import(pathToFileURL(path.join(OUT, 'words.mjs')).href);

let failed = 0;
function check(name, ok, note) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || note === undefined ? '' : ` (${JSON.stringify(note).slice(0, 400)})`}`);
  if (!ok) failed++;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ── The made-up slime: a green body ramp (3 colors), a pale belly ramp (2), an
//    outline and an eye shine in no ramp. 16 by 16, two frames.
const W = 16, H = 16;
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const palette = {
  id: 'p1', name: 'Slime',
  colors: ['#1e5a2a', '#2f8f3f', '#57c25a', '#c8e6a0', '#eef7d8', '#101418', '#ffffff'],
  rows: [[0, 1, 2], [3, 4]],
};
function slime(shift = 0) {
  const d = new Uint8ClampedArray(W * H * 4);
  const put = (x, y, h) => { const [r, g, b] = hex(h); d.set([r, g, b, 255], (y * W + x) * 4); };
  for (let y = 4; y < 14; y++) for (let x = 2 + shift; x < 14 + shift && x < W; x++) {
    const edge = y === 4 || y === 13 || x === 2 + shift || x === 13 + shift;
    put(x, y, edge ? '#101418' : y < 7 ? '#57c25a' : y < 10 ? '#2f8f3f' : '#1e5a2a');
  }
  for (let y = 9; y < 12; y++) for (let x = 6 + shift; x < 10 + shift; x++) put(x, y, y === 9 ? '#eef7d8' : '#c8e6a0');
  put(5 + shift, 6, '#ffffff');
  return d;
}
const frames = [slime(0), slime(1)];
const opaqueOf = (d) => { let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n; };

// ── 1. The share.
const sh = R.rampShare(frames, palette);
const total = opaqueOf(frames[0]) + opaqueOf(frames[1]);
const outline = 2 * (2 * 12 + 2 * 8); // the edge ring of a 12 by 10 body, both frames
check('1a: the share counts every drawn pixel of every frame, and those exactly in a ramp', sh.opaque === total && sh.inRamp === total - outline - 2, sh);
check('1b: the share as a whole percent, rounded down (never says 80 at 79.6)', sh.percent === Math.floor((100 * sh.inRamp) / sh.opaque), sh.percent);
check('1c: pixels per ramp; the body ramp is the biggest', sh.rampPixels.length === 2 && sh.rampPixels[0] > sh.rampPixels[1] && R.biggestRamp(sh) === 0, sh.rampPixels);
check('1d: the colors in no ramp: the outline and the shine', sh.loose === 2, sh.loose);
check('1h: two ramps with as many pixels: the first is the biggest', R.biggestRamp({ ...sh, rampPixels: [5, 5, 3] }) === 0 && R.biggestRamp({ ...sh, rampPixels: [0, 4, 4] }) === 1);
check('1e: see-through pixels are not counted', R.rampShare([new Uint8ClampedArray(W * H * 4)], palette).opaque === 0);
const noRamps = { ...palette, rows: undefined };
check('1f: a palette with no ramps: nothing in a ramp, no biggest ramp', R.rampShare(frames, noRamps).inRamp === 0 && R.biggestRamp(R.rampShare(frames, noRamps)) === -1);
// a near color, one step off a ramp color, is not in it (the honest limit)
const near = slime(0); { const i = (5 * W + 5) * 4; near[i] += 1; }
check('1g: a color one step off a ramp color is not in the ramp', R.rampShare([near], palette).inRamp === R.rampShare([frames[0]], palette).inRamp - 1);

// ── 2. The button's state (DESIGN's table).
check('2a: no project palette', R.makeState(null, null) === 'no-palette');
check('2b: a palette with no ramps', R.makeState(noRamps, R.rampShare(frames, noRamps)) === 'no-ramps');
check('2c: none of the art in a ramp', R.makeState(palette, R.rampShare([slime(0).map((v, i) => (i % 4 === 3 ? v : 7))], palette)) === 'none');
check('2d: 80% and over: ready', R.makeState(palette, { ...sh, percent: 80 }) === 'ready' && R.makeState(palette, { ...sh, percent: 94 }) === 'ready');
check('2e: under 80%: low', R.makeState(palette, { ...sh, percent: 79 }) === 'low' && R.makeState(palette, { ...sh, percent: 1 }) === 'low');
check('2f: the line is DESIGN\'s starting 80', R.SHARE_LINE === 80);

// ── 3. New variants start recolored.
const v1 = R.newVariant([], palette, sh);
const v2 = R.newVariant([v1], palette, sh);
const v3 = R.newVariant([v1, v2], palette, sh);
check('3a: Variant 1, 2, 3 at +120, -120 and +60 on the biggest ramp',
  same([v1, v2, v3].map((v) => [v.name, v.shifts.map((s) => [s.row, s.hue, s.brightness])]), [['Variant 1', [[0, 120, 0]]], ['Variant 2', [[0, -120, 0]]], ['Variant 3', [[0, 60, 0]]]]));
check('3b: each shift keeps its ramp\'s places and colors', same(v1.shifts[0].places, [0, 1, 2]) && same(v1.shifts[0].colors, ['#1e5a2a', '#2f8f3f', '#57c25a']));
check('3c: three at most', R.newVariant([v1, v2, v3], palette, sh) === null && R.MAX_VARIANTS === 3);
check('3d: ids differ', new Set([v1.id, v2.id, v3.id]).size === 3);
check('3e: a removed variant\'s name comes back for the next one', R.newVariant([v1, v3], palette, sh).name === 'Variant 2' && R.newVariant([v1, v3], palette, sh).shifts[0].hue === -120);
check('3f: no ramp in the art: no variant', R.newVariant([], noRamps, R.rampShare(frames, noRamps)) === null);

// ── 4. The mapping and the recolor.
const m1 = R.variantMapping(palette, v1.shifts);
const after = P.applyShift(palette, 0, 120, 0);
check('4a: the mapping is Shift ramp\'s own math, exact colors of the shifted ramp only', m1.size === 3 && [0, 1, 2].every((i) => { const [r, g, b] = hex(palette.colors[i]); const [r2, g2, b2] = hex(after.colors[i]); return m1.get((r << 16) | (g << 8) | b) === ((r2 << 16) | (g2 << 8) | b2); }));
const two = { ...v1, id: 'two', name: 'two', shifts: [v1.shifts[0], { row: 1, hue: -40, brightness: 10, places: [3, 4], colors: ['#c8e6a0', '#eef7d8'] }] };
const m2 = R.variantMapping(palette, two.shifts);
check('4b: two ramps shifted: both mapped, nothing else', m2.size === 5);
// the same color in two ramps (two places): the first shift listed decides it
const dup = { ...palette, colors: [...palette.colors, '#2f8f3f'], rows: [[0, 1, 2], [3, 4, 7]] };
const md = R.variantMapping(dup, [{ row: 0, hue: 120, brightness: 0, places: [0, 1, 2], colors: [] }, { row: 1, hue: -90, brightness: 0, places: [3, 4, 7], colors: [] }]);
const k2f = 0x2f8f3f, viaRow0 = R.variantMapping(dup, [{ row: 0, hue: 120, brightness: 0, places: [0, 1, 2], colors: [] }]).get(k2f);
check('4g: a color in two ramps takes the first shift listed', md.get(k2f) === viaRow0 && viaRow0 !== undefined);
check('4c: an unchanged shift (0 and 0) maps nothing', R.variantMapping(palette, [{ row: 0, hue: 0, brightness: 0, places: [0, 1, 2], colors: [] }]).size === 0);
const before0 = new Uint8ClampedArray(frames[0]);
const out0 = R.recolorPixels(frames[0], m1);
check('4d: the recolor is a copy: the sheet is unchanged byte for byte', out0 !== frames[0] && frames[0].every((v, i) => v === before0[i]));
let diff = 0, wrong = 0;
for (let p = 0; p < W * H; p++) {
  const i = p * 4, a = frames[0], b = out0;
  const changed = a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2] || a[i + 3] !== b[i + 3];
  if (changed) { diff++; if (!m1.has((a[i] << 16) | (a[i + 1] << 8) | a[i + 2]) || a[i + 3] !== b[i + 3]) wrong++; }
}
check('4e: only exact ramp colors differ, alpha kept', diff > 0 && wrong === 0 && diff === sh.rampPixels[0] / 2, { diff, wrong });
const seeThrough = new Uint8ClampedArray([...hex('#2f8f3f'), 0]);
check('4f: a see-through pixel keeps its bytes', same([...R.recolorPixels(seeThrough, m1)], [...seeThrough]));

// ── 5. File names (DESIGN's rules).
check('5a: base, an underscore, the name in lower case with hyphens', R.variantFileName('slime', 'Green Slime', 1, []) === 'slime_green-slime.png');
check('5b: only a to z, 0 to 9, hyphens and underscores kept', R.variantFileName('slime', 'Röt! (2)', 1, []) === 'slime_rt-2.png');
check('5c: an empty name falls back to variant-N', R.variantFileName('slime', '  ', 1, []) === 'slime_variant-1.png' && R.variantFileName('slime', '', 3, []) === 'slime_variant-3.png');
check('5d: a second "red" gets -2, a third -3', R.variantFileName('slime', 'red', 2, ['slime_red.png']) === 'slime_red-2.png' && R.variantFileName('slime', 'Red', 3, ['slime_red.png', 'slime_red-2.png']) === 'slime_red-3.png');
check('5e: the names of a set, in order, none repeated', same(R.variantFileNames('slime', ['red', 'red', '']), ['slime_red.png', 'slime_red-2.png', 'slime_variant-3.png']));
check('5f: the zip is named after the sheet', R.zipName('slime') === 'slime_variants.zip');
check('5g: a base with no usable letters is "sprite"', R.variantFileName('***', 'red', 1, []) === 'sprite_red.png' && R.zipName('') === 'sprite_variants.zip');

// ── 6. The sheet: one row of frames, left to right (Export's Strip).
const strip = R.stripSheet([out0, R.recolorPixels(frames[1], m1)], W, H);
check('6a: the sheet is one row, frames left to right, the size of the frames', strip.width === 2 * W && strip.height === H && strip.data.length === 2 * W * H * 4);
const px = (img, x, y) => [...img.data.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 4)];
const out1 = R.recolorPixels(frames[1], m1);
check('6b: the second frame sits to the right of the first, row for row', [0, 5, 8, 15].every((y) => [0, 3, 7, 15].every((x) => same(px(strip, x, y), px({ data: out0, width: W }, x, y)) && same(px(strip, W + x, y), px({ data: out1, width: W }, x, y)))));

// ── 7. Kept: the numbers per project palette, and ramps that change.
const store = new Map();
const storage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
check('7a: written and read back the same', R.writeVariants(storage, palette, [v1, two]) && same(R.readVariants(storage, 'p1', palette), [v1, two]));
check('7b: under one browser key, by palette', R.VARIANTS_KEY === 'spritebrew_recolor_variants' && JSON.parse(store.get(R.VARIANTS_KEY)).v === 1 && Object.keys(JSON.parse(store.get(R.VARIANTS_KEY)).byPalette).join() === 'p1');
check('7c: another palette has its own (none here)', same(R.readVariants(storage, 'p2', palette), []));
R.writeVariants(storage, { ...palette, id: 'p2' }, [v3]);
check('7d: writing one palette keeps the other', same(R.readVariants(storage, 'p1', palette), [v1, two]) && same(R.readVariants(storage, 'p2', palette).map((v) => v.name), ['Variant 3']));
// the body ramp deleted: its colors leave the palette, the belly's places move down
const deleted = { ...palette, colors: palette.colors.slice(3), rows: [[0, 1]] };
const keptD = R.readVariants(storage, 'p1', deleted);
check('7e: a deleted ramp drops out of every variant (a variant left with none stays); the other ramp\'s shift follows its colors to their new places', same(keptD.map((v) => v.shifts.map((s) => [s.row, s.hue, s.places])), [[], [[0, -40, [0, 1]]]]), keptD.map((v) => v.shifts));
// the ramps reordered: the belly ramp first
const reordered = { ...palette, rows: [[3, 4], [0, 1, 2]] };
const keptR = R.readVariants(storage, 'p1', reordered);
check('7f: ramps reordered: each shift follows its ramp by its places', same(keptR[1].shifts.map((s) => [s.row, s.hue]), [[1, 120], [0, -40]]), keptR[1].shifts);
// a color added to the body ramp
const grown = { ...palette, colors: [...palette.colors, '#7ad86a'], rows: [[0, 1, 2, 7], [3, 4]] };
// the body ramp's colors changed in place (Shift ramp applied to the palette): same places, same count
const shifted = P.applyShift(palette, 0, 30, 0);
const keptS = R.readVariants(storage, 'p1', shifted);
check('7f2: a ramp shifted in the palette (new colors, same places) keeps its variant shift', keptS[0].shifts.length === 1 && keptS[0].shifts[0].row === 0 && same(keptS[0].shifts[0].colors, shifted.colors.slice(0, 3)), keptS[0].shifts);
const keptG = R.readVariants(storage, 'p1', grown);
check('7g: a ramp that gained a color keeps its shift, with its places as they are now', keptG[0].shifts[0].row === 0 && same(keptG[0].shifts[0].places, [0, 1, 2, 7]));
store.set(R.VARIANTS_KEY, '{not json');
check('7h: a broken value reads as none, and does not throw', same(R.readVariants(storage, 'p1', palette), []));
store.set(R.VARIANTS_KEY, JSON.stringify({ v: 1, byPalette: { p1: { colors: 7, variants: [{ id: 'x', name: 5, shifts: [{ row: 0, hue: 999, brightness: -99, places: [0, 1, 2], colors: ['#1e5a2a', '#2f8f3f', '#57c25a'] }] }, null, { id: 'y', name: 'ok', shifts: 'no' }, { id: 'z', name: 'a', shifts: [] }, { id: 'w', name: 'b', shifts: [] }, { id: 'u', name: 'c', shifts: [] }] } } }));
const cleaned = R.readVariants(storage, 'p1', palette);
check('7i: bad values mended: hue and brightness held to their ranges, a bad name emptied, bad entries dropped, three at most',
  cleaned.length === 3 && cleaned[0].name === '' && cleaned[0].shifts[0].hue === 180 && cleaned[0].shifts[0].brightness === -30 && same(cleaned[1].shifts, []), cleaned);
store.set(R.VARIANTS_KEY, JSON.stringify({ v: 1, byPalette: { p1: { colors: 7, variants: [{ id: 'd', name: 'd', shifts: [{ hue: 10, brightness: 0, places: [0, 1, 2], colors: ['#1e5a2a'] }, { hue: 50, brightness: 0, places: [0, 1], colors: ['#2f8f3f'] }] }] } } }));
const once = R.readVariants(storage, 'p1', palette);
check('7l: two kept shifts that find the same ramp: the first stays, the second drops', once[0].shifts.length === 1 && once[0].shifts[0].hue === 10, once[0].shifts);
const throwing = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } };
check('7j: storage that throws: none read, the write says false', same(R.readVariants(throwing, 'p1', palette), []) && R.writeVariants(throwing, palette, [v1]) === false);
check('7k: no storage: none, and false', same(R.readVariants(null, 'p1', palette), []) && R.writeVariants(null, palette, [v1]) === false);

// ── 8. The words (DESIGN's ticket, drafts until HQ approves).
check('8a: the five hints, word for word, with this art\'s number', Wd.hint('no-palette', 0) === 'Set a project palette with a ramp to make variants.'
  && Wd.hint('no-ramps', 0) === 'Your project palette has no ramps yet. Use Show as ramps to make one.'
  && Wd.hint('none', 0) === "None of this art's colors are in a ramp. Snap it to the project palette first."
  && Wd.hint('low', 41) === "Only 41% of this art's pixels are in a ramp, so most of it will not change. Snap it to the project palette first."
  && Wd.hint('ready', 94) === "Recolors your ramps on copies of this sheet. 94% of this art's pixels are in a ramp.");
check('8b: the limit line and the button', Wd.limit === 'Art with many near colors maps badly until it is snapped to the project palette.' && Wd.button === 'Make variants');
check('8c: the panel\'s lines', Wd.heading('slime') === 'Variants of slime' && Wd.under === 'Each is a recolored copy. Your sheet does not change.' && Wd.tileName('green') === 'green, variant' && Wd.add === '+ Add a variant' && Wd.downloadAll === 'Download all (.zip)' && Wd.downloaded('slime_green.png') === 'Downloaded slime_green.png.');
check('8f: the layout under a file name (ticket draft 2)', Wd.layout('slime_green.png', 8) === 'slime_green.png · 8 frames in a row' && Wd.layout('a.png', 1) === 'a.png · 1 frame in a row');
check('8g: DESIGN -058: the stepper\'s words (the player\'s own) and the readout', Wd.stepBack === 'Step back' && Wd.stepForward === 'Step forward' && Wd.frameOf(2, 3) === 'Frame 2 of 3');
check('8h: DESIGN -058: under Original, the name the files are built from', R.sheetBaseName('slime') === 'slime' && R.sheetBaseName('Slime Cave') === 'slime-cave' && R.sheetBaseName('***') === 'sprite' && R.variantFileName('Slime Cave', 'green', 1, []) === `${R.sheetBaseName('Slime Cave')}_green.png`);
check('8d: the colors in no ramp, one and many', Wd.loose(1) === '1 color is not in a ramp and stays as it is.' && Wd.loose(2) === '2 colors are not in a ramp and stay as they are.');
check('8e: "Shift ramp"\'s own readouts', Wd.hueReadout(-110) === 'Hue: -110°' && Wd.hueReadout(0) === 'Hue: 0°' && Wd.brightnessReadout(5) === 'Brightness: +5' && Wd.ramp(1) === 'Ramp 1' && Wd.unchanged === 'Unchanged.');

// REV 2026-12-29-199: REV-RV-L1 (a change waiting when the panel closes is kept)
// and REV-RV-L2 (a tile keeps the sprite's shape). The browser checks both too.
{
  const ui = (await import('node:fs')).readFileSync((await import('node:path')).join(process.cwd(), 'src/components/sprites/RecolorVariants.tsx'), 'utf8');
  check('9a: REV-RV-L1: a pending change is written as the panel closes', /useEffect\(\(\) => \(\) => \{\s*const p = pendingRef\.current;\s*if \(p\) writeVariants\(browserStorage\(\), p\.palette, p\.variants\);\s*\}, \[\]\);/.test(ui) && /pendingRef\.current = \{ palette, variants \};/.test(ui));
  check('9b: REV-RV-L2: the tile canvas is never forced square', !/<canvas[^>]*aspect-square/.test(ui.replace(/\n/g, ' ')) && /className="w-full h-auto bg-\[repeating-conic-gradient/.test(ui));
}
// AUDIT 2026-12-29-309 (ship 3, round 1): VAR-M1, VAR-L1, VAR-L2, VAR-L3.
{
  const keptQ = JSON.stringify({ v: 1, byPalette: { p1: { colors: palette.colors.length, variants: [{ id: 'q', name: 'q', shifts: [{ hue: 20, brightness: 0, places: [0, 1, 2], colors: palette.colors.slice(0, 3) }] }] } } });
  store.set(R.VARIANTS_KEY, keptQ);
  const oneShared = { ...palette, rows: [[3, 4], [1, 5, 6]] };
  const kq = R.readVariants(storage, 'p1', oneShared);
  check('10a: VAR-L2: a deleted ramp does not reattach to another ramp that shares one of its colors and one of its places', kq.length === 1 && kq[0].shifts.length === 0, kq[0] && kq[0].shifts);
  const most = { ...palette, rows: [[3, 4], [0, 1, 6]] };
  const km = R.readVariants(storage, 'p1', most);
  check('10b: a ramp that keeps most of its colors is still followed', km[0].shifts.length === 1 && km[0].shifts[0].row === 1, km[0].shifts);
  const other = JSON.stringify({ v: 2, byPalette: { p1: { colors: 7, variants: [{ id: 'z', name: 'two', shifts: [] }] } } });
  store.set(R.VARIANTS_KEY, other);
  check('10c: VAR-L3: a value of another version is not read as this one', same(R.readVariants(storage, 'p1', palette), []));
  store.delete(R.VARIANTS_ASIDE_KEY);
  R.writeVariants(storage, palette, [v1]);
  check('10d: writing over it first keeps the old value aside, whole', store.get(R.VARIANTS_ASIDE_KEY) === other && JSON.parse(store.get(R.VARIANTS_KEY)).v === 1 && same(R.readVariants(storage, 'p1', palette), [v1]));
  R.writeVariants(storage, palette, [v1, two]);
  check('10e: a value of this version is written over as before, with nothing more put aside', store.get(R.VARIANTS_ASIDE_KEY) === other);
  store.set(R.VARIANTS_KEY, '{not json');
  store.delete(R.VARIANTS_ASIDE_KEY);
  R.writeVariants(storage, palette, [v1]);
  check('10f: so is a value that cannot be read at all', store.get(R.VARIANTS_ASIDE_KEY) === '{not json');
  store.set(R.VARIANTS_KEY, JSON.stringify({ v: 3 }));
  R.writeVariants(storage, palette, [v1]);
  check('10g: a value already put aside is never written over', store.get(R.VARIANTS_ASIDE_KEY) === '{not json');
  const ui = (await import('node:fs')).readFileSync((await import('node:path')).join(process.cwd(), 'src/components/sprites/RecolorVariants.tsx'), 'utf8');
  check('10h: VAR-M1: one count for every "Make variants" on the page, only while one is on screen, from the frames as shown, in idle time',
    /function useShare\(palette: SavedPalette \| null, onScreen: boolean\): RampShare \| null \{/.test(ui) && /if \(!palette \|\| !onScreen\) return;/.test(ui) && /requestShare\(palette, art\);/.test(ui) && /requestIdleCallback/.test(ui) && /st\.getFramesShown\(\)/.test(ui) && !/getFramesForSave/.test(ui) && /const onScreen = useOnScreen\(rootRef\);/.test(ui) && /const share = useShare\(palette, onScreen\);/.test(ui) && /closest\('\[inert\]'\)/.test(ui));
  check('10i: VAR-L1: the editor\'s key scope is off while the panel is open, and back on as it closes', /disableScope\(EDITOR_SCOPE\)/.test(ui) && /if \(wasOn\) enableScope\(EDITOR_SCOPE\);/.test(ui));
  const st = (await import('node:fs')).readFileSync((await import('node:path')).join(process.cwd(), 'src/components/sprites/editorStore.ts'), 'utf8');
  check('10j: the store gives the frames as shown, without the comparison with the frame as opened', /getFramesShown: \(\) => \{\s*const st = get\(\);\s*return liveFrames\(st\)\.map\(\(f\) => \(\{ id: f\.id, durationMs: f\.durationMs, pixels: frameImage\(f, st\.layers, st\.width, st\.height\) \}\)\);/.test(st));
}
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
