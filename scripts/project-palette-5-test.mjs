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
  entryPoints: { pal: path.join(ROOT, 'src/lib/palettes.ts'), ramps: path.join(ROOT, 'src/lib/paletteRamps.ts') },
  bundle: true, platform: 'node', format: 'esm', outdir: OUT, logLevel: 'silent',
  tsconfig: path.join(ROOT, 'tsconfig.json'), outExtension: { '.js': '.mjs' },
}).catch(() => {});
const load = async (n) => { try { return await import(pathToFileURL(path.join(OUT, `${n}.mjs`)).href); } catch { return {}; } };
const pal = await load('pal');
const R = await load('ramps');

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
check('3g: the shift changes only the row\'s colors and keeps every place', () => {
  const p = P([[1, 3, 0]]);
  const prev = R.shiftRow(p, 0, 40, 5);
  const out = R.applyShift(p, 0, 40, 5);
  return [prev.length === 5 && prev[2] === COLORS[2] && prev[4] === COLORS[4] && prev[1] !== COLORS[1] && eq(out.colors, prev) && eq(out.rows, [[1, 3, 0]]), prev];
});
check('3h: a row that does not exist changes nothing', () => eq(R.shiftRow(P([[1]]), 4, 40, 5), COLORS));

// ── 4. Hygiene ──

check('4a: no em dash in the new code', () => !fs.readFileSync(path.join(ROOT, 'src/lib/paletteRamps.ts'), 'utf8').includes('\u2014'));

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log('\nall passed');
