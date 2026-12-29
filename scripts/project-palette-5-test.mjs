// scripts/project-palette-5-test.mjs
//
// Offline tests for the project palette's ramps, the palette half (P5;
// specs/project-palette.md section 3, Ramps; build/project-palette-5-plan.md;
// HQ 2026-12-23-073). Run from the repo root:
// `node scripts/project-palette-5-test.mjs`.
//
// 1. Rows saved with the palette: read back, checked, kept right when a
//    color is removed.
// 2. Moving colors: into a row in dark-to-light place, between rows, into a
//    new row, out of a row.
// 3. "Shift ramp": the math in OKLCH (hue turns, lightness moves, chroma kept
//    and lowered only as far as sRGB needs), and the palette keeps its order.
// 8. The editor half (HQ 2026-12-26-042): Apply recolors the layer drawn on
//    in every frame as one undo step, the editor's line, and an Undo that
//    takes the art back only while that step is still the newest and
//    nothing is lifted (BUILD-2 2026-12-24-013).
//
// The harness writes only its esbuild bundle, to local/.project-palette-5-test
// (gitignored), and prints only case names and pass or fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.project-palette-5-test');
await build({
  entryPoints: { pal: path.join(ROOT, 'src/lib/palettes.ts'), ramps: path.join(ROOT, 'src/lib/paletteRamps.ts'), pp: path.join(ROOT, 'src/lib/projectPalette.ts') },
  bundle: true, platform: 'node', format: 'esm', outdir: OUT, logLevel: 'silent',
  tsconfig: path.join(ROOT, 'tsconfig.json'), outExtension: { '.js': '.mjs' },
}).catch(() => {});
const load = async (n) => { try { return await import(pathToFileURL(path.join(OUT, `${n}.mjs`)).href); } catch { return {}; } };
const pal = await load('pal');
const R = await load('ramps');
const PP = await load('pp');

let failed = 0;
// A case is a value or a function; one that throws (a piece not built yet)
// fails alone and the rest still run.
function check(name, ok, note) {
  if (typeof ok === 'function') {
    try {
      const r = ok();
      [ok, note] = Array.isArray(r) ? r : [r, undefined];
    } catch (e) {
      [ok, note] = [false, String(e?.message ?? e)];
    }
  }
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || note === undefined ? '' : ` (${JSON.stringify(note).slice(0, 300)})`}`);
  if (!ok) failed++;
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const mem = (v) => ({ v, getItem() { return this.v; }, setItem(k, x) { this.v = x; } });
// dark to light: navy, a mid blue, a pale blue; a red; a near white
const COLORS = ['#7fb2ff', '#10204a', '#c84040', '#3f66c8', '#f4f4f4'];
const P = (rows) => ({ id: 'p', name: 'Blues', colors: [...COLORS], ...(rows ? { rows } : {}) });

// ── 1. Rows saved with the palette ──

check('1a: rows are read back with the palette', () => {
  const s = mem(JSON.stringify({ v: 1, palettes: [P([[1, 3, 0]])] }));
  const got = pal.readPalettes(s);
  return [eq(got[0].rows, [[1, 3, 0]]), got[0]];
});
check('1b: a palette with no rows reads as before, with no rows', () => {
  const got = pal.readPalettes(mem(JSON.stringify({ v: 1, palettes: [P()] })));
  return [got.length === 1 && !('rows' in got[0]), got[0]];
});
check('1c: rows that are not right are mended: a place out of range, a color twice, not a whole number, an empty row', () => {
  const got = pal.readPalettes(mem(JSON.stringify({ v: 1, palettes: [P([[1, 9, 3], [3, 0], [2.5], [], [4]])] })));
  return [eq(got[0].rows, [[1, 3], [0], [4]]), got[0].rows];
});
check('1d: rows that are not a list are dropped, and the palette is kept', () => {
  const got = pal.readPalettes(mem(JSON.stringify({ v: 1, palettes: [{ ...P(), rows: 'x' }] })));
  return [got.length === 1 && !('rows' in got[0]), got[0]];
});
check('1e: rows are saved and come back', () => {
  const s = mem(null);
  pal.writePalettes(s, [P([[1, 3]])]);
  return eq(pal.readPalettes(s)[0].rows, [[1, 3]]);
});
check('1f: removing a color keeps every row right; a row left empty goes', () => {
  const out = pal.removeColorAt([P([[1, 3, 0], [2]])], 'p', 3)[0];
  const out2 = pal.removeColorAt([out], 'p', 2)[0];
  return [eq(out.rows, [[1, 0], [2]]) && eq(out.colors, ['#7fb2ff', '#10204a', '#c84040', '#f4f4f4']) && eq(out2.rows, [[1, 0]]), [out.rows, out2.rows]];
});
check('1f2: removing a color before a row\'s colors moves their places down one', () => {
  const out = pal.removeColorAt([P([[1, 3], [4]])], 'p', 0)[0];
  return [JSON.stringify(out.rows) === JSON.stringify([[0, 2], [3]]), out.rows];
});
check('1g: adding a color leaves the rows, the new one in no row', () => {
  const out = pal.addColor([P([[1, 3]])], 'p', '#000000')[0];
  return eq(out.rows, [[1, 3]]) && out.colors.length === 6;
});

// ── 2. Moving colors ──

check('2a: the colors in no row, in the palette\'s order', () => eq(R.rowsOf(P([[1, 3]])), { rows: [[1, 3]], loose: [0, 2, 4] }));
check('2b: a color joins a row in dark-to-light place', () => {
  const out = R.moveToRow(P([[1, 3]]), 0, 0);
  const mid = R.moveToRow(P([[1, 0]]), 3, 0);
  return [eq(out.rows, [[1, 3, 0]]) && eq(mid.rows, [[1, 3, 0]]), [out.rows, mid.rows]];
});
const darkToLight = (p, row) => p.rows[row].every((c, k, a) => k === 0 || R.lightness(p.colors[a[k - 1]]) <= R.lightness(p.colors[c]));
check('2c: from one row to another, each kept dark to light; a row left empty goes', () => {
  const out = R.moveToRow(P([[1, 3], [2]]), 2, 0);
  const out2 = R.moveToRow(P([[1, 3], [2]]), 3, 1);
  return [out.rows.length === 1 && eq([...out.rows[0]].sort(), [1, 2, 3]) && darkToLight(out, 0)
    && eq(out2.rows[0], [1]) && eq([...out2.rows[1]].sort(), [2, 3]) && darkToLight(out2, 1), [out.rows, out2.rows]];
});
check('2d: into a new row, at the end', () => eq(R.moveToRow(P([[1, 3]]), 2, 'new').rows, [[1, 3], [2]]));
check('2e: out of its row', () => eq(R.takeOut(P([[1, 3, 0]]), 3).rows, [[1, 0]]) && !('rows' in R.takeOut(P([[1]]), 1)));
check('2f: nothing else in the palette changes', () => {
  const out = R.moveToRow(P([[1, 3]]), 0, 0);
  return eq(out.colors, COLORS) && out.id === 'p' && out.name === 'Blues';
});

// ── 3. Shift ramp ──

const isHex = (h) => /^#[0-9a-f]{6}$/.test(h);
check('3a: no turn and no move is no change', () => R.shiftColor('#3f66c8', 0, 0) === '#3f66c8' && R.shiftColor('#c84040', 0, 0) === '#c84040');
check('3b: a full turn of the hue is no change', () => [R.shiftColor('#3f66c8', 360, 0) === '#3f66c8' && R.shiftColor('#c84040', -360, 0) === '#c84040', [R.shiftColor('#3f66c8', 360, 0)]]);
check('3c: half a turn makes red a blue-green', () => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(R.shiftColor('#c84040', 180, 0).slice(i, i + 2), 16));
  return [g > r && b > r, R.shiftColor('#c84040', 180, 0)];
});
check('3d: brightness moves lightness and clamps at white and black', () => [R.lightness(R.shiftColor('#3f66c8', 0, 10)) > R.lightness('#3f66c8')
  && R.shiftColor('#3f66c8', 0, 100) === '#ffffff' && R.shiftColor('#3f66c8', 0, -100) === '#000000', [R.shiftColor('#3f66c8', 0, 100), R.shiftColor('#3f66c8', 0, -100)]]);
check('3e: a grey has no hue to turn', () => R.shiftColor('#808080', 90, 0) === '#808080');
check('3f: every result is a color in sRGB, over many turns and moves', () => {
  for (const c of COLORS) for (let h = -180; h <= 180; h += 30) for (let l = -50; l <= 50; l += 10) if (!isHex(R.shiftColor(c, h, l))) return [false, [c, h, l, R.shiftColor(c, h, l)]];
  return true;
});
// OKLab here, to check the hue the library gives.
const okHue = (hex) => {
  const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16)));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const q = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * q, B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * q;
  return (Math.atan2(B, A) * 180) / Math.PI;
};
const angle = (a, b) => { const d = ((a - b) % 360 + 540) % 360 - 180; return Math.abs(d); };
check('3c2: the hue turns the way the slider says: red forward toward green, back toward blue', () => {
  const fwd = R.shiftColor('#c84040', 120, 0), back = R.shiftColor('#c84040', -120, 0);
  const g = (h, i) => parseInt(h.slice(i, i + 2), 16);
  return [g(fwd, 3) > g(fwd, 5) && g(back, 5) > g(back, 3), [fwd, back]];
});
check('3f2: past the edge of sRGB, chroma is lowered and the hue kept (not clipped into another hue)', () => {
  const bad = [];
  for (const c of ['#41a6f6', '#73eff7', '#b13e53', '#3b5dc9']) for (const h of [60, 120, 180, -90]) {
    const out = R.shiftColor(c, h, 0);
    const want = okHue(c) + h;
    if (angle(okHue(out), want) > 4) bad.push([c, h, out, Math.round(okHue(out)), Math.round(((want % 360) + 540) % 360 - 180)]);
  }
  return [bad.length === 0, bad];
});
check('3g: the shift changes only the row\'s colors and keeps every place', () => {
  const p = P([[1, 3, 0]]);
  const prev = R.shiftRow(p, 0, 40, 5);
  const out = R.applyShift(p, 0, 40, 5);
  return [prev.length === 5 && prev[2] === COLORS[2] && prev[4] === COLORS[4] && prev[1] !== COLORS[1] && eq(out.colors, prev) && eq(out.rows, [[1, 3, 0]]), prev];
});
check('3h: a row that does not exist changes nothing', () => eq(R.shiftRow(P([[1]]), 4, 40, 5), COLORS));

// ── 4. The panel (DESIGN 2026-12-23-087) ──

check('4a: the words, as DESIGN set them', () => [R.SHOW_RAMPS_LABEL === 'Show as ramps' && R.rampName(2) === 'Ramp 2' && R.NOT_IN_RAMP_LABEL === 'Not in a ramp' && R.NEW_RAMP_LABEL === 'New ramp'
  && R.moveToRampLabel(3) === 'Move to Ramp 3' && R.MOVE_TO_NEW_RAMP_LABEL === 'Move to a new ramp' && R.takeOutLabel(1) === 'Take out of Ramp 1'
  && R.SHIFT_RAMP_LABEL === 'Shift ramp' && R.HUE_LABEL === 'Hue' && R.BRIGHTNESS_LABEL === 'Brightness' && R.rampShiftedLine(2) === 'Ramp 2 shifted.', R.takeOutLabel?.(1)]);
check('4b: the readouts carry their units, with a sign away from 0', () => [R.hueReadout(12) === 'Hue: +12°' && R.hueReadout(0) === 'Hue: 0°' && R.hueReadout(-5) === 'Hue: -5°'
  && R.brightnessReadout(-5) === 'Brightness: -5' && R.brightnessReadout(0) === 'Brightness: 0' && R.brightnessReadout(7) === 'Brightness: +7', [R.hueReadout?.(12), R.brightnessReadout?.(7)]]);
check('4c: Hue from minus 180 to 180 degrees, Brightness from minus 30 to 30, in steps of 1', () => eq(R.HUE_RANGE, [-180, 180]) && eq(R.BRIGHTNESS_RANGE, [-30, 30]));
{
  const ed = fs.readFileSync(path.join(ROOT, 'src/components/sprites/EditorPalettes.tsx'), 'utf8');
  check('4d: "Show as ramps" is a pressed toggle, shown for the project palette, kept for the visit only (the book, not storage)',
    /aria-pressed=\{book\.ramps\}/.test(ed) && /\{SHOW_RAMPS_LABEL\}/.test(ed) && /const isProject = !!saved && saved\.id === book\.project\?\.id;/.test(ed) && /const rampsOn = part !== 'swatches' && isProject && book\.ramps;/.test(ed) && /const \[ramps, setRamps\] = useState\(false\);/.test(ed));
  check('4e: the rows, the colors in no row and the new-ramp target; a swatch dragged onto a row joins it', /data-ramp=\{r\}/.test(ed) && /\{NOT_IN_RAMP_LABEL\}/.test(ed) && /data-new-ramp=""/.test(ed)
    && /book\.replacePalette\(moveToRow\(saved, from, r\)\)/.test(ed) && /book\.replacePalette\(moveToRow\(saved, from, 'new'\)\)/.test(ed) && /draggable=\{rampsOn\}/.test(ed));
  check('4f: the swatch\'s menu moves it, starts a new ramp, takes it out, or removes it', /moveToRampLabel\(k \+ 1\)/.test(ed) && /\{MOVE_TO_NEW_RAMP_LABEL\}/.test(ed) && /takeOutLabel\(inRow \+ 1\)/.test(ed) && /\{REMOVE_LABEL\}/.test(ed));
  check('4g: "Shift ramp": two sliders with their readouts, a preview on the row, Apply and Cancel, then the line with Undo',
    /type="range"[\s\S]{0,240}min=\{HUE_RANGE\[0\]\}/.test(ed) && /type="range"[\s\S]{0,240}min=\{BRIGHTNESS_RANGE\[0\]\}/.test(ed) && /aria-valuetext=\{hueReadout\(shift\.hue\)\}/.test(ed)
    && /shiftRow\(saved, shift\.row, shift\.hue, shift\.bright\)/.test(ed) && /const after = applyShift\(saved, shift\.row, shift\.hue, shift\.bright\);[\s\S]{0,400}?book\.replacePalette\(after\);/.test(ed)
    && /rampShiftedLine\(shifted\.row \+ 1\)/.test(ed));
}

// ── 6. AUDIT's round 1 (audit/project-palette-p5-r1.md) ──

check('6a (L1): a place twice in one row from storage is kept once', () => [eq(R.cleanRows([[0, 0, 1]], 3), [[0, 1]]) && eq(R.cleanRows([[2, 0, 2], [0, 1]], 3), [[2, 0], [1]]), R.cleanRows([[0, 0, 1]], 3)]);
check('6b (M1): the shift\'s Undo stands only while the palette is as Apply left it', () => {
  const after = R.applyShift(P([[1, 3, 0]]), 0, 30, 0);
  const added = { ...after, colors: [...after.colors, '#123456'] };
  const out = R.takeOut(after, 3);
  const moved = R.moveToRow(after, 4, 'new');
  return [R.shiftUndoStands(after, after) && R.shiftUndoStands({ ...after }, after)
    && !R.shiftUndoStands(added, after) && !R.shiftUndoStands(out, after) && !R.shiftUndoStands(moved, after) && !R.shiftUndoStands(null, after),
    [R.shiftUndoStands?.(after, after), R.shiftUndoStands?.(added, after)]];
});
check('6c (L2): during a shift\'s preview, a row\'s swatch picks the palette\'s own color, not the previewed one', () => {
  const ed = fs.readFileSync(path.join(ROOT, 'src/components/sprites/EditorPalettes.tsx'), 'utf8');
  return /const swatch = \(c: string, i: number, pick\?: string\) =>/.test(ed) && /onClick=\{\(\) => onPick\(pick \?\? c\)\}/.test(ed)
    && /row\.map\(\(i\) => swatch\(shown\[i\], i, p\.colors\[i\]\)\)/.test(ed) && /loose\.map\(\(i\) => swatch\(shown\[i\], i, p\.colors\[i\]\)\)/.test(ed);
});
check('6d (M1): the line and Undo go once anything else changes the palette', () => {
  const ed = fs.readFileSync(path.join(ROOT, 'src/components/sprites/EditorPalettes.tsx'), 'utf8');
  return /setShifted\(\{ row: shift\.row, before, after(, art: [^}]+)? \}\)/.test(ed) && /shifted && shifted\.row === r && !shift && shiftUndoStands\(saved, shifted\.after\)/.test(ed);
});
check('6f (r2 L1): Undo of a shift puts back only the colors and rows, onto the palette as it is now, so a rename stays', () => {
  const before = P([[1, 3, 0]]);
  const after = R.applyShift(before, 0, 30, 0);
  const renamed = { ...after, name: 'Renamed Ramps' };
  const undone = R.undoShift(renamed, before);
  const flat = R.undoShift({ ...R.applyShift(P(), 0, 0, 0), name: 'X' }, P());
  return [undone.name === 'Renamed Ramps' && eq(undone.colors, before.colors) && eq(undone.rows, before.rows) && undone.id === before.id
    && flat.name === 'X' && !('rows' in flat), undone];
});
check('6g (r2 L1): the line\'s Undo uses it', () => /book\.replacePalette\(undoShift\(saved \?\? shifted\.after, shifted\.before\)\)/.test(fs.readFileSync(path.join(ROOT, 'src/components/sprites/EditorPalettes.tsx'), 'utf8')));
check('6e (AUDIT -065, P4): Remap\'s other-layers line passes over a locked layer, as it does hidden and reference ones', () => {
  const px = (c) => [{ cels: [new Uint8ClampedArray([0, 0, 0, 255]), new Uint8ClampedArray(c), new Uint8ClampedArray(c)] }];
  const red = [200, 10, 10, 255];
  const layers = [{ name: 'Art', visible: true, role: 'art', locked: false }, { name: 'Ink', visible: true, role: 'art', locked: true }, { name: 'Shade', visible: true, role: 'art', locked: false }];
  return [eq(PP.layersWithOutside(px(red), layers, 0, ['#000000']), ['Shade']), PP.layersWithOutside?.(px(red), layers, 0, ['#000000'])];
});

// ── 7. REV's review (build/project-palette-5-rev.md) ──

check('7a (REV-L1): rowsKey names the palette and its rows: kept through a shift and a rename, changed when the rows or the palette change', () => {
  const p = P([[1, 3], [2]]);
  const k = R.rowsKey(p);
  const same = R.rowsKey(R.applyShift(p, 0, 40, 5)) === k && R.rowsKey({ ...p, name: 'Renamed' }) === k;
  const moved = R.rowsKey(R.takeOut(p, 1)) !== k && R.rowsKey(R.moveToRow(p, 0, 1)) !== k && R.rowsKey(R.moveToRow(p, 4, 'new')) !== k
    && R.rowsKey(pal.removeColorAt([p], 'p', 0)[0]) !== k && R.rowsKey({ ...p, id: 'q' }) !== k;
  return [same && moved, { same, moved }];
});
{
  const ed = fs.readFileSync(path.join(ROOT, 'src/components/sprites/EditorPalettes.tsx'), 'utf8');
  check('7b (REV-L1): an open "Shift ramp" holds the rows it was opened on and closes once they change', /const shift = shiftState && saved && shiftState\.key === rowsKey\(saved\) \? shiftState : null;/.test(ed)
    && /setShift\(shift\?\.row === r \? null : \{ row: r, hue: 0, bright: 0, key: rowsKey\(saved\) \}\)/.test(ed));
  const menu = (ed.split("// The swatch's menu:")[1] ?? '').split("window.addEventListener('keydown', onKey, true);")[0];
  check('7c (REV-L2): the swatch\'s menu: Down and Up wrap, Home goes to the first item, End to the last, each focusing it',
    /if \(e\.key === 'ArrowDown'\) to = \(i \+ 1\) % list\.length;/.test(menu) && /else if \(e\.key === 'ArrowUp'\) to = \(i - 1 \+ list\.length\) % list\.length;/.test(menu)
    && /else if \(e\.key === 'Home'\) to = 0;/.test(menu) && /else if \(e\.key === 'End'\) to = list\.length - 1;/.test(menu) && /list\[to\]\?\.focus\(\);/.test(menu));
  check('7d (REV-L2): a swatch dropped among the colors in no ramp is taken out of its row',
    /const dropOut = \(e: React\.DragEvent\) => \{[\s\S]{0,160}book\.replacePalette\(takeOut\(saved, from\)\);/.test(ed)
    && /aria-label=\{NOT_IN_RAMP_LABEL\} onDragOver=\{allowDrop\} onDrop=\{dropOut\}/.test(ed));
}
check('7e (REV-L2): Apply keeps every place even when the hue turn changes which color is darker', () => {
  const p = { id: 'p', name: 'Pair', colors: ['#0066ff', '#996666', '#f4f4f4'], rows: [[0, 1]] };
  const out = R.applyShift(p, 0, 90, 0);
  const flipped = R.lightness(p.colors[0]) < R.lightness(p.colors[1]) && R.lightness(out.colors[0]) > R.lightness(out.colors[1]);
  return [flipped && eq(out.rows, [[0, 1]]) && out.colors[2] === '#f4f4f4' && out.colors[0] === R.shiftColor('#0066ff', 90, 0), out];
});

// ── 8. The editor half (HQ 2026-12-26-042) ──

const keyHex = (h) => parseInt(h.slice(1), 16);
check('8a: the recolor maps each of the row\'s colors that changed to its shifted color, and nothing else', () => {
  const before = P([[1, 3]]);
  const after = R.applyShift(before, 0, 40, 5);
  const m = R.rampRecolorMapping(before, after, 0);
  const want = [[keyHex(COLORS[1]), keyHex(after.colors[1])], [keyHex(COLORS[3]), keyHex(after.colors[3])]];
  return [m instanceof Map && m.size === 2 && want.every(([a, b]) => m.get(a) === b), m && [...m]];
});
check('8b: no turn and no move maps nothing; a row that does not exist maps nothing', () => {
  const p = P([[1, 3]]);
  return R.rampRecolorMapping(p, R.applyShift(p, 0, 0, 0), 0).size === 0 && R.rampRecolorMapping(p, R.applyShift(p, 4, 40, 5), 4).size === 0;
});
check('8c: the editor\'s line, as DESIGN set it (-087), with "1 pixel" and "1 frame"', () => [
  R.rampShiftedEditorLine(1, 58, 4, null) === 'Ramp 1 shifted: 58 pixels recolored in 4 frames.'
  && R.rampShiftedEditorLine(2, 1, 1, null) === 'Ramp 2 shifted: 1 pixel recolored in 1 frame.',
  [R.rampShiftedEditorLine?.(1, 58, 4, null), R.rampShiftedEditorLine?.(2, 1, 1, null)]]);
check('8d: with several art layers the line names the layer drawn on, in quotes (DESIGN -028\'s rule)', () => [
  R.rampShiftedEditorLine(1, 58, 4, 'Ink') === 'Ramp 1 shifted: 58 pixels recolored on layer "Ink" in 4 frames.', R.rampShiftedEditorLine?.(1, 58, 4, 'Ink')]);
check('8e: the art\'s Undo stands only while its marked entry is the newest and nothing is lifted (AUDIT p5 r5)', () => {
  const ok = R.artUndoStands({ index: 4, floating: false }, 4);
  const moved = !R.artUndoStands({ index: 5, floating: false }, 4) && !R.artUndoStands({ index: 3, floating: false }, 4);
  const gone = !R.artUndoStands({ index: 4, floating: false }, -1);
  const lifted = !R.artUndoStands({ index: 4, floating: true }, 4);
  return [ok && moved && gone && lifted, { ok, moved, gone, lifted }];
});
check('8m: none of the shifted colors on the layer drawn on: the line says so (DESIGN 2026-12-26-045)', () => [
  R.rampNothingRecoloredLine(1, null) === 'Ramp 1 shifted. None of its colors are in the art.'
  && R.rampNothingRecoloredLine(2, 'Ink') === 'Ramp 2 shifted. None of its colors are on layer "Ink".',
  [R.rampNothingRecoloredLine?.(1, null), R.rampNothingRecoloredLine?.(2, 'Ink')]]);
check('8n: a refused shift: the layer\'s own line, then "Nothing was shifted." (DESIGN -045)', () => [
  R.refusedShiftLine('This layer is locked. Unlock it to draw.') === 'This layer is locked. Unlock it to draw. Nothing was shifted.', R.refusedShiftLine?.('This layer is locked. Unlock it to draw.')]);
{
  const ed = fs.readFileSync(path.join(ROOT, 'src/components/sprites/EditorPalettes.tsx'), 'utf8');
  const body = fs.readFileSync(path.join(ROOT, 'src/components/sprites/PixelEditorBody.tsx'), 'utf8');
  check('8f: Apply asks the art to recolor first; a refusal changes nothing, palette included, and says why',
    /const done = art \? art\.recolor\(rampRecolorMapping\(before, after, shift\.row\), \{ before, after \}\) : null;/.test(ed)
    && /if \(done && done\.refused\) \{ sayLine\(refusedShiftLine\(done\.refused\)\); return; \}/.test(ed)
    && /book\.replacePalette\(after\);\s*setShifted\(\{ row: shift\.row, before, after, art: done\?\.step \?\? null, nothing: done\?\.nothing \?\? null \}\);/.test(ed));
  check('8g: the line names what was recolored when the art changed, says why when none of the colors are there (DESIGN -045), and is the palette\'s own line outside the editor',
    /shifted\.art \? rampShiftedEditorLine\(shifted\.row \+ 1, shifted\.art\.pixels, shifted\.art\.frames, shifted\.art\.layer\) : shifted\.nothing \? rampNothingRecoloredLine\(shifted\.row \+ 1, shifted\.nothing\.layer\) : rampShiftedLine\(shifted\.row \+ 1\)/.test(ed));
  check('8h: Undo shows only while the palette and the art both stand; with the art, it undoes the art\'s step, which puts the palette back with it (AUDIT p5 r4 M1); without, it puts the palette back',
    /shiftUndoStands\(saved, shifted\.after\) && \(!shifted\.art \|\| !!art\?\.stands\(shifted\.art\)\)/.test(ed)
    && /if \(shifted\.art\) \{ art\?\.undo\(shifted\.art\); setShifted\(null\); return; \}\s*book\.replacePalette\(undoShift\(saved \?\? shifted\.after, shifted\.before\)\);/.test(ed));
  // The panel's three parts (DESIGN design/editor-panel.md) and the Colors sheet.
  check('8i: the editor gives every palette (the panel\'s three parts and the Colors sheet) the art', (body.match(/<EditorPalettes[\s\S]{0,600}?art=\{rampArt\}/g) || []).length === 4);
  check('8j: the editor\'s recolor: refused on a blocked layer before anything changes; the layer drawn on, every frame, one step; the step recorded as it stands',
    /const why = blockedReason\(st\.layers\[st\.activeLayer\]\);\s*if \(why\) return \{ step: null, refused: why, nothing: null \};/.test(body)
    && /useEditorStore\.getState\(\)\.remapColors\(\{ mapping, scope: 'all' \}\)/.test(body)
    && /if \(r\.pixels === 0\) return \{ step: null, refused: null, nothing: \{ layer \} \};/.test(body)
    && /const step: RampArtStep = \{ pixels: r\.pixels, frames: r\.frames, layer, index: i, entry: token \};/.test(body)
    && /const layer = rampLayerName\(st\.layers, st\.activeLayer\);/.test(body));
  check('8k: the editor\'s Undo: only while artUndoStands, then the store\'s undo() once', /if \(!artUndoStands\(rampNow\(\), markAt\(useEditorStore\.getState\(\), step\.entry\)\)\) return false;\s*useEditorStore\.getState\(\)\.undo\(\);\s*return true;/.test(body));
  check('8l: the editor renders again when the history moves or a piece is lifted, so the palette re-reads the art\'s state', /\n  useEditorStore\(\(s\) => `\$\{s\.historyIndex\}:\$\{s\.floating \? 1 : 0\}`\);/.test(body)
    && /const rampArt = useMemo<RampArt>\(\(\) => \(\{[\s\S]{0,4000}?\}\), \[rampNow\]\);/.test(body));
}

// AUDIT's round 4 (audit/project-palette-p5-r4.md)
check('8o (r4 L1): the line names the layer drawn on only with more than one art layer; a reference layer does not count', () => {
  const L = (name, role = 'art') => ({ name, role, visible: true, locked: false, id: name });
  const one = R.rampLayerName([L('Layer 1')], 0) === null;
  const withRef = R.rampLayerName([L('Layer 1'), L('Trace', 'reference')], 0) === null;
  const two = R.rampLayerName([L('Layer 1'), L('Ink')], 1) === 'Ink' && R.rampLayerName([L('Layer 1'), L('Trace', 'reference'), L('Ink')], 0) === 'Layer 1';
  return [one && withRef && two, { one, withRef, two }];
});
check('8p (r5 M1, M2): a recolor\'s history entry carries a mark that a copy keeps (an undo, a redo, a layer switch and a lean entry copy it), and is found wherever the entries shift', () => {
  const token = {};
  const doc = { frames: [1] };
  R.markEntry(doc, token);
  const copied = { ...doc, frames: [2], lean: true };
  const found = R.markedIndex([{}, {}, copied, {}], token) === 2 && R.markedIndex([copied, {}], token) === 0;
  const gone = R.markedIndex([{}, { frames: [1] }], token) === -1 && R.markedIndex([undefined, null], token) === -1;
  const own = R.markedIndex([{ ...doc }], {}) === -1;
  return [found && gone && own, { found, gone, own }];
});
check('8s (r5 M1, M2): which recolors change side as the history moves: back over later ones first, forward over earlier ones first; an entry no longer in the history lets go', () => {
  const r = {
    // a stroke between: the recolor at 5, the history back at 4 after two undos
    strokeBetween: R.rampFollow([{ at: 5, side: 'after' }], 4),
    // two shifts, at 5 and 6, then Ctrl+Z twice in one move
    twoShifts: R.rampFollow([{ at: 5, side: 'after' }, { at: 6, side: 'after' }], 4),
    // and forward again
    twoRedos: R.rampFollow([{ at: 5, side: 'before' }, { at: 6, side: 'before' }], 6),
    // a lock after an undo: the new step drops the recolor's entry from the history
    lockAfterUndo: R.rampFollow([{ at: -1, side: 'before' }], 5),
    stays: R.rampFollow([{ at: 5, side: 'after' }], 7),
  };
  const want = {
    strokeBetween: { flips: [{ i: 0, to: 'before' }], gone: [] },
    twoShifts: { flips: [{ i: 1, to: 'before' }, { i: 0, to: 'before' }], gone: [] },
    twoRedos: { flips: [{ i: 0, to: 'after' }, { i: 1, to: 'after' }], gone: [] },
    lockAfterUndo: { flips: [], gone: [0] },
    stays: { flips: [], gone: [] },
  };
  return [eq(r, want), r];
});
{
  const body = fs.readFileSync(path.join(ROOT, 'src/components/sprites/PixelEditorBody.tsx'), 'utf8');
  check('8q (r5 M1, M2): the palette follows each recolor\'s own entry, whichever side the history stands on, however many steps lie between, and only while it is as the other side left it',
    /useEffect\(\(\) => useEditorStore\.subscribe\(\(st, prev\) => \{/.test(body)
    && /const \{ flips, gone \} = rampFollow\(ws\.map\(\(w\) => \(\{ at: markAt\(st, w\.token\), side: w\.side \}\)\), st\.historyIndex\);/.test(body)
    && /if \(f\.to === 'before'\) \{\s*if \(current && shiftUndoStands\(current, w\.after\)\) \{ const next = undoShift\(current, w\.before\); book\.replacePalette\(next\); now\.set\(w\.after\.id, next\); w\.side = 'before'; \} else drop\.add\(f\.i\);/.test(body)
    && /\} else if \(current && shiftUndoStands\(current, w\.before\)\) \{ const next = undoShift\(current, w\.after\); book\.replacePalette\(next\); now\.set\(w\.after\.id, next\); w\.side = 'after'; \} else drop\.add\(f\.i\);/.test(body)
    && /rampWatchesRef\.current = ws\.filter\(\(_, k\) => !drop\.has\(k\)\);/.test(body));
  check('8r (r5 M1, M2): the recolor marks its own entry (its document; the picture only when there is none, since a frame left as it was shares its pixels with other entries), and its Undo stands by that mark', /const doc = after\.historyDocs\[i\];\s*if \(doc\) markEntry\(doc, token\);\s*else markEntry\(after\.historyStack\[i\], token\);/.test(body)
    && /if \(k >= 0 \|\| st\.historyDocs\.length === st\.historyStack\.length\) return k;\s*return markedIndex\(st\.historyStack, token\);/.test(body)
    && /rampWatchesRef\.current = \[\.\.\.rampWatchesRef\.current, \{ token, before: palettes\.before, after: palettes\.after, side: 'after' \}\];/.test(body)
    && /stands: \(step\) => artUndoStands\(rampNow\(\), markAt\(useEditorStore\.getState\(\), step\.entry\)\)/.test(body));
}

// ── 5. Hygiene ──

check('5a: no em dash in the new code', () => !fs.readFileSync(path.join(ROOT, 'src/lib/paletteRamps.ts'), 'utf8').includes('\u2014') && !fs.readFileSync(path.join(ROOT, 'src/components/sprites/EditorPalettes.tsx'), 'utf8').includes('\u2014'));

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log('\nall passed');
