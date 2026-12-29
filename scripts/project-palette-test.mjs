// scripts/project-palette-test.mjs
//
// The project palette, slice P1 (HQ 2026-12-21-009, -012; DESIGN's spec
// specs/project-palette.md, sections 1, 2, 3 and 7). The pure parts first:
// src/lib/projectPalette.ts (which saved palette is the project palette and
// the snap setting, kept in this browser; snapping through paletteRemap's
// nearestMapping and applyMapping; the off-palette count) and src/lib/
// palettes.ts (the .gpl reader beside .hex, color names kept). Run from the
// repo root: `node scripts/project-palette-test.mjs`. Every colour here is
// made up. It runs on a tree without P1 too, and fails there.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.project-palette-test');
const has = (rel) => fs.existsSync(path.join(ROOT, rel));

let failed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  ${JSON.stringify(detail).slice(0, 300)}`}`);
  if (!ok) failed++;
}
function attempt(name, fn) {
  try {
    const r = fn();
    if (r && typeof r === 'object' && 'ok' in r) check(name, r.ok, r.detail);
    else check(name, !!r);
  } catch (e) { check(name, false, { error: String(e && e.message ? e.message : e).slice(0, 200) }); }
}

const entries = {};
if (has('src/lib/palettes.ts')) entries.palettes = path.join(ROOT, 'src/lib/palettes.ts');
if (has('src/lib/projectPalette.ts')) entries.projectPalette = path.join(ROOT, 'src/lib/projectPalette.ts');
await build({
  entryPoints: entries, bundle: true, platform: 'node', format: 'esm', outdir: OUT, logLevel: 'error',
  tsconfig: path.join(ROOT, 'tsconfig.json'), outExtension: { '.js': '.mjs' },
});
const P = await import(pathToFileURL(path.join(OUT, 'palettes.mjs')).href);
const PP = entries.projectPalette ? await import(pathToFileURL(path.join(OUT, 'projectPalette.mjs')).href) : {};
const key = (v) => JSON.stringify(v);
function storage(init = {}, { throws = false } = {}) {
  const m = new Map(Object.entries(init));
  return {
    getItem: (k) => { if (throws) throw new Error('blocked'); return m.has(k) ? m.get(k) : null; },
    setItem: (k, v) => { if (throws) throw new Error('blocked'); m.set(k, String(v)); },
    _m: m,
  };
}

// ---------------------------------------------------------------------
// Words (DESIGN's spec, section 1)
// ---------------------------------------------------------------------
attempt('w1 the menu, the setting and the import label, word for word', () => ({
  ok: PP.USE_AS_PROJECT_LABEL === 'Use as project palette'
    && PP.STOP_PROJECT_LABEL === 'Stop using as project palette'
    && PP.SNAP_SETTING_LABEL === 'Snap new art to the project palette'
    && P.IMPORT_LABEL === 'Import palette file (.hex, .gpl)\u2026',
  detail: [PP.USE_AS_PROJECT_LABEL, PP.STOP_PROJECT_LABEL, PP.SNAP_SETTING_LABEL, P.IMPORT_LABEL],
}));
attempt('w2 the panel heading: "Project palette: {name} · {n} colors", one color singular, unset "No project palette"', () => {
  const a = PP.projectHeading({ id: 'p1', name: 'Endesga 32', colors: Array(32).fill('#000000') });
  const b = PP.projectHeading({ id: 'p2', name: 'One', colors: ['#000000'] });
  const c = PP.projectHeading(null);
  return { ok: a === 'Project palette: Endesga 32 \u00b7 32 colors' && b === 'Project palette: One \u00b7 1 color' && c === 'No project palette', detail: [a, b, c] };
});

// ---------------------------------------------------------------------
// Which palette, and the setting, kept in this browser
// ---------------------------------------------------------------------
attempt('s1 nothing stored: no project palette, snapping on (the default once one is set)', () => {
  const r = PP.readProjectPalette(storage());
  return { ok: PP.PROJECT_PALETTE_KEY === 'spritebrew_project_palette' && r.id === null && r.snapNew === true, detail: r };
});
attempt('s2 written and read back: the palette id and the setting', () => {
  const st = storage();
  const w = PP.writeProjectPalette(st, { id: 'p7', snapNew: false });
  const r = PP.readProjectPalette(st);
  return { ok: w === true && r.id === 'p7' && r.snapNew === false, detail: { w, r, raw: st._m.get('spritebrew_project_palette') } };
});
attempt('s3 a broken or foreign value reads as unset; blocked storage reads as unset and a write says false', () => {
  const a = PP.readProjectPalette(storage({ spritebrew_project_palette: '{not json' }));
  const b = PP.readProjectPalette(storage({ spritebrew_project_palette: JSON.stringify({ v: 9, id: 'x' }) }));
  const c = PP.readProjectPalette(storage({}, { throws: true }));
  const d = PP.writeProjectPalette(storage({}, { throws: true }), { id: 'p1', snapNew: true });
  const e = PP.readProjectPalette(null);
  return { ok: [a, b, c, e].every((r) => r.id === null && r.snapNew === true) && d === false, detail: { a, b, c, d, e } };
});
attempt('s4 the project palette is the saved palette with that id; once that palette is deleted there is none', () => {
  const list = [{ id: 'p1', name: 'A', colors: ['#111111'] }, { id: 'p2', name: 'B', colors: ['#222222'] }];
  const a = PP.resolveProjectPalette({ id: 'p2', snapNew: true }, list);
  const b = PP.resolveProjectPalette({ id: 'p3', snapNew: true }, list);
  const c = PP.resolveProjectPalette({ id: null, snapNew: true }, list);
  return { ok: a && a.name === 'B' && b === null && c === null, detail: { a, b, c } };
});
attempt('s5 "Stop using as project palette" clears the id and keeps the setting; art is not this module\'s to change', () => {
  const r = PP.stopProjectPalette({ id: 'p2', snapNew: false });
  return { ok: r.id === null && r.snapNew === false, detail: r };
});

// ---------------------------------------------------------------------
// .gpl (GIMP, Aseprite and Krita palettes)
// ---------------------------------------------------------------------
const GPL = 'GIMP Palette\nName: Made Up 4\nColumns: 4\n#\n# a comment\n 26  28  44\tNight\n93 39 93 Plum dark\n177\t62\t83\n\n239 125 87 Ember\n';
attempt('g1 header, Name and Columns lines, comments, blank lines, spaces or tabs: colors in order, names kept', () => {
  const r = P.parseGpl(GPL);
  return {
    ok: r.ok && key(r.colors) === key(['#1a1c2c', '#5d275d', '#b13e53', '#ef7d57'])
      && key(r.names) === key(['Night', 'Plum dark', '', 'Ember']) && r.name === 'Made Up 4',
    detail: r,
  };
});
attempt('g1b the first "Name:" line names the palette; a later one is ignored', () => {
  const r = P.parseGpl('GIMP Palette\nName: First\n1 2 3\nName: Second\n');
  return { ok: r.ok && r.name === 'First' && r.colors.length === 1, detail: r };
});
attempt('g2 CRLF line ends and a leading byte-order mark read the same', () => {
  const r = P.parseGpl('\ufeff' + GPL.replace(/\n/g, '\r\n'));
  return { ok: r.ok && r.colors.length === 4 && r.names[3] === 'Ember', detail: r };
});
attempt('g3 no "GIMP Palette" first line: refused, nothing imported', () => {
  const r = P.parseGpl('Name: x\n1 2 3\n');
  return { ok: !r.ok && /GIMP Palette/.test(r.message) && /Nothing was imported\.$/.test(r.message), detail: r };
});
attempt('g4 one bad line is named with its text; a value over 255 is bad', () => {
  const r = P.parseGpl('GIMP Palette\n1 2 3\n1 2 300 Too bright\n');
  return { ok: !r.ok && key(r.lines) === key([3]) && r.message.startsWith('Line 3, "1 2 300 Too bright",') && r.message.endsWith('Nothing was imported.'), detail: r };
});
attempt('g5 several bad lines are counted and listed, as Import HEX does', () => {
  const r = P.parseGpl('GIMP Palette\nred\n1 2\n4 5 6\nblue\n');
  return { ok: !r.ok && key(r.lines) === key([2, 3, 5]) && r.message.startsWith('3 lines are not palette colors (lines 2, 3, 5).'), detail: r };
});
attempt('g6 no colors: "There are no colors to import."; more than 256: refused with the count', () => {
  const a = P.parseGpl('GIMP Palette\nName: Empty\n');
  const many = 'GIMP Palette\n' + Array.from({ length: 257 }, (_, i) => `${i % 256} 0 0`).join('\n');
  const b = P.parseGpl(many);
  return { ok: !a.ok && a.message === P.NOTHING_TO_IMPORT && !b.ok && /257/.test(b.message), detail: { a, b } };
});
attempt('g7 one reader for the import: a text that starts "GIMP Palette" reads as .gpl, any other as .hex', () => {
  const a = P.parsePaletteText(GPL);
  const b = P.parsePaletteText('#1A1C2C\n5d275d\n');
  return { ok: a.ok && a.colors.length === 4 && a.names.length === 4 && b.ok && key(b.colors) === key(['#1a1c2c', '#5d275d']) && b.names === undefined, detail: { a, b } };
});
attempt('g8 a file over 16 KB is refused before it is read (the same cap as .hex), with words that fit both kinds', () => {
  return { ok: P.HEX_FILE_MAX_BYTES === 16 * 1024 && P.FILE_TOO_BIG === 'That file is too big to be a palette file. Nothing was imported.', detail: P.FILE_TOO_BIG };
});

// Aseprite's own .gpl writer (AUDIT project-palette-1 r1 M1 and L1): a
// "Channels: RGBA" line when the palette has alpha, four numbers a row, each
// name "Untitled". These are its exact bytes.
const ASE_RGBA = 'GIMP Palette\nChannels: RGBA\n#\n  0   0   0   0\tUntitled\n 34  32  52 255\tUntitled\n 69  40  60 255\tUntitled\n255 255 255 255\tUntitled\n';
const ASE_OPAQUE = 'GIMP Palette\n#\n 34  32  52\tUntitled\n 69  40  60\tUntitled\n255 255 255\tUntitled\n';
attempt('g9 Aseprite\'s RGBA palette imports: the fourth number is alpha, a clear entry (alpha 0) is a see-through slot and is left out, a partly clear one keeps its color', () => {
  const r = P.parseGpl(ASE_RGBA);
  const half = P.parseGpl('GIMP Palette\nChannels: RGBA\n10 20 30 128 Half\n');
  return { ok: r.ok && key(r.colors) === key(['#222034', '#45283c', '#ffffff']) && half.ok && key(half.colors) === key(['#0a141e']) && key(half.names) === key(['Half']), detail: { r, half } };
});
attempt('g10 Aseprite\'s "Untitled" is no name, in either kind', () => {
  const a = P.parseGpl(ASE_RGBA);
  const b = P.parseGpl(ASE_OPAQUE);
  return { ok: a.ok && key(a.names) === key(['', '', '']) && b.ok && key(b.names) === key(['', '', '']) && key(b.colors) === key(['#222034', '#45283c', '#ffffff']), detail: { a, b } };
});
attempt('g11 "Channels: RGB" reads as three numbers; other "Key: value" lines are passed over; an unknown channel set is named as a bad line', () => {
  const a = P.parseGpl('GIMP Palette\nChannels: RGB\nDescription: made up\n1 2 3 One\n');
  const b = P.parseGpl('GIMP Palette\nChannels: CMYK\n1 2 3\n');
  return { ok: a.ok && key(a.colors) === key(['#010203']) && key(a.names) === key(['One']) && !b.ok && key(b.lines) === key([2]), detail: { a, b } };
});
attempt('g12 with "Channels: RGBA", a row of three numbers, or an alpha over 255, is a bad line', () => {
  const r = P.parseGpl('GIMP Palette\nChannels: RGBA\n1 2 3 Three\n1 2 3 300 Bright\n4 5 6 255\n');
  return { ok: !r.ok && key(r.lines) === key([3, 4]), detail: r };
});
attempt('g13 a palette of clear entries only has nothing to import', () => {
  const r = P.parseGpl('GIMP Palette\nChannels: RGBA\n0 0 0 0\n');
  return { ok: !r.ok && r.message === P.NOTHING_TO_IMPORT, detail: r };
});

// ---------------------------------------------------------------------
// Color names stay with their colors
// ---------------------------------------------------------------------
attempt('n1 a palette saved with names keeps them through a save and a read; a bad names list is dropped, the colors kept', () => {
  const st = storage();
  let list = P.addPalette([], 'Made Up 4', ['#1a1c2c', '#5d275d'], 'p1', ['Night', 'Plum dark']);
  P.writePalettes(st, list);
  const back = P.readPalettes(st);
  const bad = P.readPalettes(storage({ spritebrew_palettes: JSON.stringify({ v: 1, palettes: [{ id: 'p2', name: 'X', colors: ['#000000'], names: ['a', 'b'] }] }) }));
  return { ok: key(back[0].names) === key(['Night', 'Plum dark']) && bad.length === 1 && bad[0].names === undefined && key(bad[0].colors) === key(['#000000']), detail: { back, bad } };
});
attempt('n2 adding a color adds an empty name; removing one removes its name; a palette without names stays without', () => {
  let list = P.addPalette([], 'N', ['#111111', '#222222'], 'p1', ['one', 'two']);
  list = P.addColor(list, 'p1', '#333333');
  const added = list[0].names;
  list = P.removeColorAt(list, 'p1', 0);
  const removed = list[0];
  let plain = P.addPalette([], 'Plain', ['#111111'], 'p2');
  plain = P.addColor(plain, 'p2', '#222222');
  return { ok: key(added) === key(['one', 'two', '']) && key(removed.names) === key(['two', '']) && key(removed.colors) === key(['#222222', '#333333']) && !('names' in plain[0]), detail: { added, removed, plain } };
});

// ---------------------------------------------------------------------
// Snapping (spec section 2): today's "Reduce to palette", nearest in OKLab
// ---------------------------------------------------------------------
function px(list) { return new Uint8ClampedArray(list.flat()); }
const PAL = ['#000000', '#ffffff', '#ff0000'];
attempt('n0 snapping: every opaque color lands on a palette color, the same color always on the same one', () => {
  const src = px([[250, 250, 250, 255], [10, 5, 5, 255], [240, 20, 20, 255], [250, 250, 250, 255], [12, 12, 12, 255]]);
  const r = PP.snapPixels(src, PAL, []);
  const out = Array.from(r.out);
  const at = (i) => out.slice(i * 4, i * 4 + 4).join(',');
  return { ok: at(0) === '255,255,255,255' && at(3) === at(0) && at(1) === '0,0,0,255' && at(4) === '0,0,0,255' && at(2) === '255,0,0,255' && r.changed === 5 && r.colorsChanged === 4, detail: { out, r: { changed: r.changed, colorsChanged: r.colorsChanged } } };
});
attempt('n3 see-through pixels are untouched, whatever their color; a half see-through pixel keeps its alpha', () => {
  const src = px([[250, 0, 0, 0], [250, 250, 250, 128]]);
  const r = PP.snapPixels(src, PAL, []);
  const out = Array.from(r.out);
  return { ok: key(out.slice(0, 4)) === key([250, 0, 0, 0]) && key(out.slice(4)) === key([255, 255, 255, 128]) && r.changed === 1 && r.colorsChanged === 1, detail: { out, changed: r.changed, colorsChanged: r.colorsChanged } };
});
attempt('n4 a locked color is never snapped (the skin tone a person keeps is theirs)', () => {
  const src = px([[200, 150, 120, 255], [250, 250, 250, 255]]);
  const r = PP.snapPixels(src, PAL, ['#c89678']);
  const out = Array.from(r.out);
  return { ok: key(out.slice(0, 4)) === key([200, 150, 120, 255]) && key(out.slice(4)) === key([255, 255, 255, 255]) && r.changed === 1, detail: out };
});
attempt('n5 the input is not changed; an empty palette changes nothing; a color already in the palette is not counted', () => {
  const src = px([[0, 0, 0, 255], [250, 250, 250, 255]]);
  const copy = Array.from(src);
  const r = PP.snapPixels(src, PAL, []);
  const e = PP.snapPixels(src, [], []);
  return { ok: key(Array.from(src)) === key(copy) && r.changed === 1 && r.colorsChanged === 1 && e.changed === 0 && key(Array.from(e.out)) === key(copy), detail: { r: r.changed, e: e.changed } };
});

// ---------------------------------------------------------------------
// The off-palette count (spec section 3), for the flag and the export
// ---------------------------------------------------------------------
attempt('o1 pixels and colors outside the palette, see-through pixels not counted, and the mask marks exactly those pixels', () => {
  const src = px([[0, 0, 0, 255], [1, 2, 3, 255], [1, 2, 3, 255], [9, 9, 9, 255], [9, 9, 9, 0], [255, 0, 0, 255]]);
  const r = PP.offPalette(src, PAL);
  const marked = Array.from(r.mask);
  return { ok: r.pixels === 3 && r.colors === 2 && key(marked) === key([0, 1, 1, 1, 0, 0]) && marked.reduce((a, b) => a + b, 0) === r.pixels, detail: { pixels: r.pixels, colors: r.colors, marked } };
});
attempt('o2 a snapped image has no off-palette pixels except locked ones', () => {
  const src = px([[200, 150, 120, 255], [250, 250, 250, 255], [3, 3, 3, 255]]);
  const s = PP.snapPixels(src, PAL, ['#c89678']);
  const r = PP.offPalette(s.out, PAL);
  return { ok: r.pixels === 1 && r.colors === 1, detail: { pixels: r.pixels, colors: r.colors } };
});

// ---------------------------------------------------------------------
// "Use this file's palette as the project palette" (slice P3)
// ---------------------------------------------------------------------
attempt('f1 a file\'s palette is saved as a palette named for the file and made the project palette; the snap setting is kept', () => {
  const st = storage(); P.writePalettes(st, [{ id: 'old', name: 'Old', colors: ['#000000'] }]); PP.writeProjectPalette(st, { id: 'old', snapNew: false });
  const r = PP.adoptAsProjectPalette(st, 'knight', ['#1a1c2c', '#5d275d']);
  const list = P.readPalettes(st); const setting = PP.readProjectPalette(st);
  return { ok: !!r && r.name === 'knight' && JSON.stringify(r.colors) === JSON.stringify(['#1a1c2c', '#5d275d']) && list.length === 2 && setting.id === r.id && setting.snapNew === false, detail: { r, list, setting } };
});
attempt('f2 no colors, or a browser that does not keep it, gives null and changes nothing it can', () => {
  const st = storage();
  const a = PP.adoptAsProjectPalette(st, 'knight', []);
  const refusing = { getItem: () => null, setItem: () => { throw new Error('full'); } };
  const b = PP.adoptAsProjectPalette(refusing, 'knight', ['#1a1c2c']);
  return { ok: a === null && b === null && P.readPalettes(st).length === 0, detail: { a, b } };
});

// ---------------------------------------------------------------------
// The Palette panel (EditorPalettes.tsx), pinned on its source; driven in
// the browser by the look (build/harness/project-palette-1/)
// ---------------------------------------------------------------------
const comp = has('src/components/sprites/EditorPalettes.tsx') ? fs.readFileSync(path.join(ROOT, 'src/components/sprites/EditorPalettes.tsx'), 'utf8') : '';
attempt('e0 the Lospec line under the file chooser, word for word (DESIGN 2026-12-21-015)', () =>
  ({ ok: P.LOSPEC_FILE_LINE === 'From Lospec? Download the palette as .hex and choose it here.' && /\{CHOOSE_FILE\}[\s\S]{0,900}\{LOSPEC_FILE_LINE\}/.test(comp), detail: P.LOSPEC_FILE_LINE }));
attempt('e1 a saved palette\'s menu offers "Use as project palette", and the project palette\'s offers "Stop using as project palette"', () =>
  /saved && saved\.id !== book\.project\?\.id && <MenuItem label=\{USE_AS_PROJECT_LABEL\}/.test(comp)
  && /saved && saved\.id === book\.project\?\.id && <MenuItem label=\{STOP_PROJECT_LABEL\}/.test(comp));
attempt('e2 on Image colors, "Use as project palette" saves them as a palette first (the Save as palette dialog), then uses it', () =>
  /shownView === 'image' && colors\.length > 0 && <MenuItem label=\{USE_AS_PROJECT_LABEL\} onClick=\{\(\) => open\(\{ kind: 'save', thenProject: true \}\)\}/.test(comp)
  && /if \(r && dialog\.thenProject\) book\.useAsProject\(r\.id\);/.test(comp));
attempt('e3 the heading: "Project palette: {name} · {n} colors" or "No project palette", above the menu', () =>
  /\{projectHeading\(book\.project\)\}/.test(comp));
attempt('e4 the import takes .gpl: the file chooser accepts it, a .gpl file is read as one, names go with the colors, its own Name is the default name', () =>
  /accept="\.hex,\.gpl,text\/plain"/.test(comp)
  && /const r = fromGpl \? parseGpl\(text\) : parsePaletteText\(text\);/.test(comp)
  && /onImported\(nameIn, r\.colors, r\.names\)/.test(comp)
  && /book\.save\(n, colorsIn, namesIn\)/.test(comp)
  && /if \(!nameTyped\) setNameIn\(\(gplName \?\? file\.name\.replace\(\/\\\.\(hex\|gpl\)\$\/i, ''\)\)\.slice\(0, 60\) \|\| initialName\);/.test(comp));
attempt('e5 deleting the project palette stops using it; another tab\'s change to the project palette shows here', () =>
  /if \(projectRef\.current\.id === id\) setProjectSetting\(stopProjectPalette\(projectRef\.current\)\);/.test(comp)
  && /e\.key === PROJECT_PALETTE_KEY/.test(comp));
attempt('e6 the snap setting (P3): a checkbox under the heading, only with a project palette, showing and changing snapNew', () =>
  /\{projectHeading\(book\.project\)\}<\/p>\}\s*\{showPalettes && book\.project && \(\s*<label[\s\S]{0,400}<input\s+type="checkbox"\s+checked=\{book\.projectSetting\.snapNew\}\s+onChange=\{\(e\) => book\.setSnapNew\(e\.target\.checked\)\}[\s\S]{0,300}\{SNAP_SETTING_LABEL\}/.test(comp)
  && /const setSnapNew = useCallback\(\(on: boolean\) => \{ setProjectSetting\(\{ \.\.\.projectRef\.current, snapNew: on \}\); \}, \[setProjectSetting\]\);/.test(comp));

// ---------------------------------------------------------------------
// No em dash in what P1 adds
// ---------------------------------------------------------------------
attempt('d1 no em dash in projectPalette.ts, palettes.ts or EditorPalettes.tsx', () => {
  const files = ['src/lib/projectPalette.ts', 'src/lib/palettes.ts', 'src/components/sprites/EditorPalettes.tsx'].filter(has).map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8'));
  return { ok: files.length === 3 && files.every((t) => !t.includes('\u2014')) };
});

console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
