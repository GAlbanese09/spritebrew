// scripts/editor-palettes-test.mjs
//
// ED-09, reusable and imported palettes (HQ 2026-11-30-130; DESIGN's words
// 2026-11-30-132). The outside audit's acceptance check first (product audit
// r2, Editor backlog, ED-09): "Import four HEX colors, add one and reopen
// with another image. Check name and order; export and read it back. Invalid
// lines identify the problem without replacing the current palette." Then
// the rules: the pure module src/lib/palettes.ts (parsing, the saved list,
// recent colors, the words), and the menu in EditorPalettes.tsx and
// PixelEditorBody.tsx pinned on their source (driven in the browser by the
// probe). Run from the repo root: `node scripts/editor-palettes-test.mjs`.
// Every colour is made up here. It runs on a tree without ED-09 too, and
// fails there.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.editor-palettes-test');
const has = (rel) => fs.existsSync(path.join(ROOT, rel));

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
  } catch (e) { check(name, false, { error: String(e && e.message ? e.message : e).slice(0, 160) }); }
}

const entries = {};
if (has('src/lib/palettes.ts')) entries.palettes = path.join(ROOT, 'src/lib/palettes.ts');
if (Object.keys(entries).length) {
  await build({
    entryPoints: entries,
    bundle: true, platform: 'node', format: 'esm', outdir: OUT, logLevel: 'error',
    tsconfig: path.join(ROOT, 'tsconfig.json'), outExtension: { '.js': '.mjs' },
  });
}
const P = entries.palettes ? await import(pathToFileURL(path.join(OUT, 'palettes.mjs')).href) : {};
const key = (v) => JSON.stringify(v);
// A browser's storage, as the module sees it.
function storage(init = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => m.delete(k), _m: m };
}

// =====================================================================
// The audit's acceptance check
// =====================================================================
const FOUR = '#1A1C2C\n5d275d\nB13E53\n#ef7d57\n';
const FOUR_HEX = ['#1a1c2c', '#5d275d', '#b13e53', '#ef7d57'];
const FIFTH = '#ffcd75';
let st = null;
let book = null;
attempt('ED-09 a1: four HEX colors (with and without #, any case) import as one named palette, in order', () => {
  st = storage();
  const r = P.parseHex(FOUR);
  if (!r.ok) return { ok: false, detail: r };
  book = P.addPalette([], 'Dawn', r.colors, 'p1');
  P.writePalettes(st, book);
  return key(book) === key([{ id: 'p1', name: 'Dawn', colors: FOUR_HEX }]) && P.importedLine(r.colors.length, 'Dawn') === 'Imported 4 colors as "Dawn".';
});
attempt('ED-09 a2: add one: it goes last', () => {
  book = P.addColor(book, 'p1', FIFTH);
  P.writePalettes(st, book);
  return key(book[0].colors) === key([...FOUR_HEX, FIFTH]);
});
attempt('ED-09 a3: reopen with another image: the palette comes back by name, in order; the menu opens on that image\'s own colors', () => {
  const again = P.readPalettes(st);
  const anotherImage = ['#102030', '#405060'];
  return key(again) === key([{ id: 'p1', name: 'Dawn', colors: [...FOUR_HEX, FIFTH] }])
    && P.startView(anotherImage, P.readRecent(st)) === 'image';
});
attempt('ED-09 a4: export and read it back: "Dawn.hex", one RRGGBB a line, the same five in the same order', () => {
  const text = P.toHexFile(P.readPalettes(st)[0].colors);
  const back = P.parseHex(text);
  return P.hexFileName('Dawn') === 'Dawn.hex' && text === '1a1c2c\n5d275d\nb13e53\nef7d57\nffcd75\n'
    && back.ok && key(back.colors) === key([...FOUR_HEX, FIFTH]);
});
attempt('ED-09 a5: one invalid line names the line and the text; nothing is imported and the palettes stay as they were', () => {
  const before = st.getItem(P.PALETTES_KEY);
  const r = P.parseHex('1a1c2c\n5d275d\n#GG0000\nef7d57\n');
  return !r.ok && r.message === 'Line 3, "#GG0000", is not a HEX color. Nothing was imported.'
    && key(r.lines) === key([3]) && st.getItem(P.PALETTES_KEY) === before;
});
attempt('ED-09 a6: several invalid lines: how many and which; more than 256 colors: the limit and the count', () => {
  const lines = ['1a1c2c', 'nope', '5d275d', '0a0b0c', '12345', 'b13e53', 'ef7d57', 'ffcd75', '#zzzzzz'];
  const r = P.parseHex(lines.join('\n'));
  const many = P.parseHex(Array.from({ length: 300 }, (_, i) => (i * 40503).toString(16).padStart(6, '0').slice(-6)).join('\n'));
  return { ok: !r.ok && r.message === '3 lines are not HEX colors (lines 2, 5, 9). Nothing was imported.' && key(r.lines) === key([2, 5, 9])
    && !many.ok && many.message === 'A palette holds up to 256 colors. This has 300.', detail: { r, many: many.message } };
});

// =====================================================================
// Parsing and export
// =====================================================================
attempt('ED-09 b1: blank lines, spaces and Windows line ends are allowed; line numbers count every line', () => {
  const r = P.parseHex('\r\n  1a1c2c  \r\n\r\n#5D275D\r\nxyz\r\n');
  const g = P.parseHex('  1a1c2c\n\n#5D275D\n');
  return !r.ok && r.message === 'Line 5, "xyz", is not a HEX color. Nothing was imported.' && g.ok && key(g.colors) === key(['#1a1c2c', '#5d275d']);
});
attempt('ED-09 b2: only #RRGGBB or RRGGBB: three, four and eight digits are not HEX colors here', () =>
  ['#abc', 'abcd', '#11223344', '##112233', '1122 33'].every((t) => !P.parseHex(t).ok));
attempt('ED-09 b3: nothing to import is not a palette (an empty paste or file)', () => {
  const r = P.parseHex('\n  \n');
  return !r.ok && r.message === P.NOTHING_TO_IMPORT;
});
attempt('ED-09 b4: exactly 256 colors import; the same color twice keeps both, in order', () => {
  const r = P.parseHex(Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(6, '0')).join('\n'));
  const d = P.parseHex('111111\n222222\n111111');
  return r.ok && r.colors.length === 256 && d.ok && key(d.colors) === key(['#111111', '#222222', '#111111']);
});
attempt('ED-09 b5: a file name keeps the palette\'s name, with the characters files cannot hold replaced', () =>
  P.hexFileName('Dawn') === 'Dawn.hex' && P.hexFileName('a/b:c*?"<>|\\d') === 'a-b-c-------d.hex' && P.hexFileName('   ') === 'Palette.hex');

// AUDIT ED-09 r1 L2: big pastes and files gave a very long error.
attempt('ED-09 b6: more than five bad lines: the first five, then how many more', () => {
  const r = P.parseHex(['x1', 'x2', 'x3', 'x4', 'x5', 'x6', 'x7', '123456'].join('\n'));
  return !r.ok && r.message === '7 lines are not HEX colors (lines 1, 2, 3, 4, 5, and 2 more). Nothing was imported.' && r.lines.length === 7;
});
attempt('ED-09 b7: a long bad line is quoted to 40 characters and an ellipsis', () => {
  const long = 'z'.repeat(5000);
  const r = P.parseHex(`112233\n${long}`);
  return !r.ok && r.message === `Line 2, "${'z'.repeat(40)}\u2026", is not a HEX color. Nothing was imported.`;
});
attempt('ED-09 b8: a file over 16 KB is not a .hex palette (a 256-color one is under 2 KB)', () =>
  P.HEX_FILE_MAX_BYTES === 16 * 1024 && P.toHexFile(Array.from({ length: 256 }, () => '#ffffff')).length < 2048);

// =====================================================================
// The saved list and recent colors
// =====================================================================
attempt('ED-09 c1: "Palette {n}" by default, the first number not taken', () =>
  P.defaultPaletteName([]) === 'Palette 1'
  && P.defaultPaletteName([{ id: 'a', name: 'Palette 1', colors: [] }]) === 'Palette 2'
  && P.defaultPaletteName([{ id: 'a', name: 'Palette 2', colors: [] }]) === 'Palette 3'
  && P.defaultPaletteName([{ id: 'a', name: 'Dawn', colors: [] }, { id: 'b', name: 'Palette 3', colors: [] }]) === 'Palette 4');
attempt('ED-09 c2: rename, delete, remove a color by its place; the others keep their order', () => {
  let b = P.addPalette([], 'A', ['#111111', '#222222', '#333333'], 'x');
  b = P.addPalette(b, 'B', ['#444444'], 'y');
  b = P.renamePalette(b, 'x', '  Night  ');
  b = P.removeColorAt(b, 'x', 1);
  const kept = b;
  b = P.deletePalette(b, 'y');
  return key(kept) === key([{ id: 'x', name: 'Night', colors: ['#111111', '#333333'] }, { id: 'y', name: 'B', colors: ['#444444'] }])
    && key(b) === key([{ id: 'x', name: 'Night', colors: ['#111111', '#333333'] }]);
});
attempt('ED-09 c3: a palette holds 256 at most: adding to a full one changes nothing; a blank name changes nothing', () => {
  const full = P.addPalette([], 'F', Array.from({ length: 256 }, (_, i) => `#${i.toString(16).padStart(6, '0')}`), 'f');
  const same = P.addColor(full, 'f', '#ffffff');
  return same === full && P.renamePalette(full, 'f', '   ') === full && P.addPalette(full, '  ', ['#111111'], 'g') === full;
});
attempt('ED-09 c4: storage that is off, broken or tampered with gives an empty list, never an error; bad entries are dropped', () => {
  const off = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
  const broken = storage({ [P.PALETTES_KEY]: '{not json' });
  const mixed = storage({ [P.PALETTES_KEY]: JSON.stringify({ v: 1, palettes: [{ id: 'a', name: 'Ok', colors: ['#112233'] }, { id: 'b', name: 'Bad', colors: ['red'] }, { name: 'NoId', colors: [] }, 7] }) });
  return key(P.readPalettes(off)) === '[]' && P.writePalettes(off, []) === false && key(P.readPalettes(broken)) === '[]' && key(P.readPalettes(null)) === '[]'
    && key(P.readPalettes(mixed)) === key([{ id: 'a', name: 'Ok', colors: ['#112233'] }]);
});
attempt('ED-09 c5: recent colors: the last used first, each once, 16 at most, opaque, kept in this browser', () => {
  const s2 = storage();
  let r = [];
  for (const c of ['#111111', '#222222', '#111111', '#333333cc']) r = P.pushRecent(r, c);
  P.writeRecent(s2, r);
  let many = [];
  for (let i = 0; i < 20; i++) many = P.pushRecent(many, `#${i.toString(16).padStart(6, '0')}`);
  return key(r) === key(['#333333', '#111111', '#222222']) && key(P.readRecent(s2)) === key(r)
    && many.length === 16 && many[0] === '#000013' && P.pushRecent(r, 'nope') === r;
});
attempt('ED-09 c6: the menu opens on the image\'s colors; on blank art on Recent colors when there are some', () =>
  P.startView(['#111111'], ['#222222']) === 'image' && P.startView([], ['#222222']) === 'recent' && P.startView([], []) === 'image');
attempt('ED-09 c8: storage that cannot be read gives the list held so far; storage that holds none gives none (AUDIT r1 M1)', () => {
  const blocked = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
  const held = [{ id: 'h', name: 'Held', colors: ['#010203'] }];
  return key(P.readPalettes(blocked, held)) === key(held) && key(P.readPalettes(null, held)) === key(held)
    && key(P.readPalettes(storage(), held)) === '[]' && key(P.readRecent(blocked, ['#010203'])) === key(['#010203']);
});
attempt('ED-09 c7: a saved palette is the one source of its order: what is written is what is read', () => {
  const s3 = storage();
  const b = P.addPalette([], 'Order', ['#030303', '#010101', '#020202'], 'o');
  P.writePalettes(s3, b);
  return key(P.readPalettes(s3)[0].colors) === key(['#030303', '#010101', '#020202']) && JSON.parse(s3.getItem(P.PALETTES_KEY)).v === 1;
});

// =====================================================================
// The words (DESIGN 2026-11-30-132; the import label, the file chooser and
// the too-big line take .gpl too with the project palette, P1)
// =====================================================================
attempt('ED-09 d1: the menu\'s words', () =>
  P.PALETTE_LABEL === 'Palette' && P.IMAGE_COLORS === 'Image colors' && P.RECENT_COLORS === 'Recent colors'
  && P.SAVE_AS_LABEL === 'Save as palette…' && P.IMPORT_LABEL === 'Import palette file (.hex, .gpl)…' && P.EXPORT_LABEL === 'Export HEX'
  && P.RENAME_LABEL === 'Rename…' && P.DELETE_LABEL === 'Delete palette…' && P.SAVED_NOTE === 'Palettes are saved in this browser.'
  && P.ADD_CURRENT_LABEL === 'Add current color' && P.REMOVE_LABEL === 'Remove from palette');
attempt('ED-09 d2: the dialogs\' words', () =>
  P.NAME_FIELD === 'Palette name' && P.PASTE_FIELD === 'Paste HEX colors, one per line' && P.CHOOSE_FILE === 'Choose a .hex or .gpl file'
  && P.deleteQuestion('Dawn') === 'Delete "Dawn"? Your art keeps its colors.' && P.importedLine(1, 'One') === 'Imported 1 color as "One".');
attempt('ED-09 d4: the words for a browser that does not keep palettes and for a file too big (DESIGN 2026-11-30-148)', () =>
  P.NOT_KEPT_LINE === 'This browser did not keep the palette. Use Export HEX to keep a copy.'
  && P.NOT_SAVING_NOTE === 'This browser is not saving palettes. Use Export HEX to keep them.'
  && P.FILE_TOO_BIG === 'That file is too big to be a palette file. Nothing was imported.');
attempt('ED-09 d3: each swatch is named by its color, and says when it is the current one', () =>
  P.swatchName('#d4871c', false) === '#d4871c' && P.swatchName('#d4871c', true) === '#d4871c, current color');

// =====================================================================
// The control (pinned on its source; driven in the browser by the probe)
// =====================================================================
const body = fs.readFileSync(path.join(ROOT, 'src/components/sprites/PixelEditorBody.tsx'), 'utf8');
const comp = has('src/components/sprites/EditorPalettes.tsx') ? fs.readFileSync(path.join(ROOT, 'src/components/sprites/EditorPalettes.tsx'), 'utf8') : '';
// Since the editor panel (DESIGN design/editor-panel.md) the side panel shows the
// control in three parts: the swatches in Draw, the palettes in "Colors and
// palettes", the ramps in Recolor; the phone's Colors sheet shows it whole.
attempt('ED-09 e1: the side panel (in its three parts) and the phone\'s Colors sheet show the one palette control, over one shared state', () =>
  (body.match(/<EditorPalettes\b/g) ?? []).length === 4 && /const palettes = useEditorPalettes\(palette\);/.test(body)
  && (body.match(/book=\{palettes\}/g) ?? []).length === 4 && ['swatches', 'palettes', 'ramps'].every((k) => body.includes(`part="${k}"`)) && !/where="sheet"\s+part=/.test(body));
attempt('ED-09 e2: a paint that changed the picture (a stroke, a shape, a fill) notes its color as recent', () =>
  /if \(useEditorStore\.getState\(\)\.revision !== rev\) palettes\.noteRecent\(color\);/.test(body)
  && /if \(filled > 0\) palettes\.noteRecent\(/.test(body));
attempt('ED-09 e3: the menu is a menu: a button that says what it opens, radio items, a separator, the note', () =>
  /aria-haspopup="menu"/.test(comp) && /role="menu"/.test(comp) && /role="menuitemradio"/.test(comp) && /role="separator"/.test(comp)
  && /\{book\.kept \? SAVED_NOTE : NOT_SAVING_NOTE\}/.test(comp));
attempt('ED-09 e4: Rename and Delete only for a saved palette; Add current color only on one', () =>
  /\{saved && \(\s*<>\s*<MenuItem label=\{RENAME_LABEL\}[^\n]*\/>\s*<MenuItem label=\{DELETE_LABEL\}/.test(comp)
  // P5: the add swatch is one renderer, used by the grid and the ramps view.
  && /\{saved && addSwatch\(saved\)\}/.test(comp) && /const addSwatch = \(p: SavedPalette\) => \(\s*<button\s*type="button"\s*onClick=\{\(\) => book\.addColor\(p\.id, color\)\}\s*aria-label=\{ADD_CURRENT_LABEL\}/.test(comp));
attempt('ED-09 e5: an import that fails says why inside its dialog and changes nothing', () =>
  /role="alert"/.test(comp) && /if \(!r\.ok\) \{\s*setError\(r\.message\);\s*return;/.test(comp));

attempt('ED-09 e6: a long press opens the remove menu and its ending click picks and removes nothing, wherever it lands', () =>
  /document\.addEventListener\('click', swallow, \{ capture: true, once: true \}\);/.test(comp)
  && /focus\(\{ preventScroll: true \}\)/.test(comp) && /if \(!saved \|\| e\.pointerType === 'mouse'\) return;/.test(comp));
attempt('ED-09 e7: the menu, a dialog or the remove menu holds the editor\'s keys', () =>
  /sheetOpenRef\.current = sheetOpen \|\| moreOpen \|\| optionsOpen \|\| keysOpen \|\| paletteUiOpen( \|\| framesUiOpen)?( \|\| downloadOpen)?( \|\| helpOpen)?( \|\| marksOpen)?( \|\| layerMenuOpen)?;/.test(body)
  && /onOpenChange\(menuOpen \|\| dialog !== null \|\| removeAt !== null\);/.test(comp));

// AUDIT ED-09 r1: M1 two tabs, M2 the phone's Import dialog, L1 a refused
// save, L2 a big file, and the round's four passing mutants.
attempt('ED-09 e8: each change is made to the list as the browser holds it now, and another tab\'s change shows here (M1)', () =>
  /const now = (?:keptRef\.current \? )?readPalettes\(s, palettesRef\.current\)(?: : palettesRef\.current)?;\s*const next = edit\(now\);/.test(comp)
  && /const ok = writePalettes\(s, next\);/.test(comp)
  && /window\.addEventListener\('storage', onStorage\);/.test(comp)
  && /const now = (?:recentKeptRef\.current \? )?readRecent\(s, recentRef\.current\)/.test(comp));
attempt('ED-09 e9: the dialogs open outside the Colors sheet, beside the keys list (M2)', () =>
  /\{dialog && \(dialogHost \? createPortal\(dialogs, dialogHost\) : dialogs\)\}/.test(comp)
  && /\{keysOpen && <EditorKeysDialog[^\n]*\n\s*<div ref=\{setPaletteDialogHost\} \/>/.test(body)
  && (body.match(/dialogHost=\{paletteDialogHost\}/g) ?? []).length === 4);
attempt('ED-09 e10: a save the browser refuses says so, and the menu no longer says palettes are saved (L1)', () =>
  /if \(r\) sayLine\(r\.kept \? importedLine\(colorsIn\.length, n\.trim\(\)\) : NOT_KEPT_LINE\);/.test(comp)
  && /if \(r && !r\.kept\) sayLine\(NOT_KEPT_LINE\);/.test(comp) && /setKept\(ok\);/.test(comp));
attempt('ED-09 e11: a file over the limit is refused before it is read (L2)', () =>
  /if \(file\.size > HEX_FILE_MAX_BYTES\) \{\s*setError\(FILE_TOO_BIG\);\s*return;\s*\}\s*const body = await file\.text\(\);/.test(comp));
attempt('ED-09 e12: the round\'s passing mutants pinned: Shift+F10 opens Remove, a typed name is kept over a file\'s, the Eraser notes no color', () =>
  /e\.key === 'ContextMenu' \|\| \(e\.key === 'F10' && e\.shiftKey\)/.test(comp)
  && /if \(!nameTyped\) setNameIn\(/.test(comp)
  && /if \(tool === 'pencil' \|\| tool === 'line' \|\| tool === 'rect'\) \{\s*if \(useEditorStore\.getState\(\)\.revision !== rev\) palettes\.noteRecent\(color\);/.test(body));

attempt('ED-09 e13: the palette\'s status lines stay 5 s in both places (the longest asks the person to act)', () =>
  P.PALETTE_LINE_MS === 5000
  && /const sayPalette = useCallback\(\(text: string\) => say\(text, PALETTE_LINE_MS\), \[say\]\);/.test(body)
  && /lineTimerRef\.current = setTimeout\(\(\) => setLine\(null\), PALETTE_LINE_MS\);/.test(comp));
// The sheet's own EditorPalettes, from its tag to its end.
const sheetTag = (body.match(/<EditorPalettes\s+where="sheet"[\s\S]*?\/>/) ?? [''])[0];
const panelTag = (body.match(/<EditorPalettes\s+where="panel"[\s\S]*?\/>/) ?? [''])[0];
const panelTags = body.match(/<EditorPalettes\s+(?:part="\w+"\s+)?where="panel"[\s\S]*?\/>/g) ?? [];
attempt('ED-09 e14: on a phone the Colors sheet shows the palette\'s line itself, under the menu; the side panel uses the toast (AUDIT r3 L1)', () =>
  sheetTag !== '' && !/onStatus=/.test(sheetTag) && /onStatus=\{sayPalette\}/.test(panelTag) && panelTags.length === 3 && panelTags.every((t) => /onStatus=\{sayPalette\}/.test(t))
  && /const sayLine = \(text: string\) => \{\s*if \(onStatus\) \{ onStatus\(text\); return; \}/.test(comp)
  && /\{!onStatus && showPalettes && \(\s*<p role="status" aria-live="polite" className="[^"]*\bempty:sr-only\b[^"]*">\{line\}<\/p>\s*\)\}/.test(comp)
  && comp.indexOf('{!onStatus && showPalettes && (') > comp.indexOf('{book.kept ? SAVED_NOTE : NOT_SAVING_NOTE}')
  && comp.indexOf('{!onStatus && showPalettes && (') < comp.indexOf('colors.length === 0 && !saved ?'));
attempt('ED-09 e15: while this browser refuses to write, changes are made to the list held here, so a palette it did not keep is not lost at the next change; recent colors the same (REV 2026-12-01-018, REV-L1)', () =>
  /const keptRef = useRef\(true\);/.test(comp)
  && /const now = keptRef\.current \? readPalettes\(s, palettesRef\.current\) : palettesRef\.current;/.test(comp)
  && /const ok = writePalettes\(s, next\);[\s\S]{0,120}keptRef\.current = ok;/.test(comp)
  && /const recentKeptRef = useRef\(true\);/.test(comp)
  && /const now = recentKeptRef\.current \? readRecent\(s, recentRef\.current\) : recentRef\.current;/.test(comp)
  && /if \(next !== now\) recentKeptRef\.current = writeRecent\(s, next\);/.test(comp));

console.log(failed === 0 ? 'all passed' : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
