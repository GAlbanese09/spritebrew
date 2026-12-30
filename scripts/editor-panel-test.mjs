// The editor's side column in sections and "Show marks" (DESIGN
// design/editor-panel.md, picks 4 to 7; HQ 2026-12-29-100): which sections
// open to start, what is remembered, Layers folded but never gone, one set
// of marks at a time and the line that names it.
// Run: node scripts/editor-panel-test.mjs
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.editor-panel-test');
await build({
  entryPoints: { panel: path.join(ROOT, 'src/lib/editorPanel.ts') },
  bundle: true, format: 'esm', platform: 'node', outdir: OUT, outExtension: { '.js': '.mjs' }, logLevel: 'silent',
  tsconfig: path.join(ROOT, 'tsconfig.json'),
});
const P = await import(pathToFileURL(path.join(OUT, 'panel.mjs')).href);

let failed = 0;
function check(name, ok, note) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || note === undefined ? '' : ` (${JSON.stringify(note).slice(0, 400)})`}`);
  if (!ok) failed++;
}
const open = (state, layers) => P.PANEL_SECTIONS.map((s) => (P.sectionOpen(s.id, state, layers) ? 'o' : '-')).join('');

// ── 1. The sections, their order and their words.
check('1a: six sections in DESIGN\'s order', JSON.stringify(P.PANEL_SECTIONS.map((s) => s.title)) === JSON.stringify(['Draw', 'Layers', 'Fix and check', 'Colors and palettes', 'Recolor', 'Image']));
// One Clean now, so "it" (DESIGN's ticket leftover-on-open, draft 6, section 7).
check('1b: the line under Fix and check', P.PANEL_WORDS.fixLine === 'For a patch it misses, use Erase area or Magic fix.');
check('1c: sectionTitle by id', P.sectionTitle('fix') === 'Fix and check' && P.sectionTitle('colors') === 'Colors and palettes');

// ── 2. Open to start: Draw, Fix and check; Layers only with more than one layer.
check('2a: two layers: Draw, Layers and Fix and check open; the rest folded', open({}, 2) === 'ooo---', open({}, 2));
check('2b: one layer: Layers folded, not gone (HQ -100 item 2)', open({}, 1) === 'o-o---', open({}, 1));
check('2c: Draw does not fold, whatever is kept', P.sectionOpen('draw', { draw: false }, 1) === true && ['fix', 'colors', 'recolor', 'image', 'layers', 'layers1'].every((k) => P.sectionOpen('draw', { [k]: false }, 2) === true) && P.toggleSection({}, 'draw', 1) && JSON.stringify(P.toggleSection({}, 'draw', 1)) === '{}');

// ── 3. What is remembered.
{
  let s = P.toggleSection({}, 'colors', 1);
  check('3a: opening Colors and palettes is remembered', P.sectionOpen('colors', s, 1) && P.sectionOpen('colors', s, 5) && s.colors === true);
  s = P.toggleSection(s, 'fix', 1);
  check('3b: folding Fix and check is remembered', !P.sectionOpen('fix', s, 1) && s.fix === false);
  s = P.toggleSection(s, 'colors', 1);
  check('3c: pressing again folds it again', !P.sectionOpen('colors', s, 1));
}
{
  // Layers: the one-layer and the many-layer choices are kept apart.
  const a = P.toggleSection({}, 'layers', 1);
  check('3d: opening Layers on a one-layer sketch keeps it open for one layer', P.sectionOpen('layers', a, 1) && a.layers1 === true && a.layers === undefined);
  const b = P.toggleSection({}, 'layers', 3);
  check('3e: folding Layers on a layered file is kept for layered files only', !P.sectionOpen('layers', b, 3) && P.sectionOpen('layers', b, 2) === false && P.sectionOpen('layers', b, 1) === false && b.layers === false && b.layers1 === undefined);
  const c = P.toggleSection(P.toggleSection({}, 'layers', 1), 'layers', 1);
  check('3f: folding Layers on a sketch does not hide the next layered file\'s layers', !P.sectionOpen('layers', c, 1) && P.sectionOpen('layers', c, 2));
}

// ── 4. Reading and writing what is kept.
{
  const s = { layers1: true, fix: false, colors: true };
  const back = P.parseSections(P.serializeSections(s));
  check('4a: what is written reads back the same', JSON.stringify(back) === JSON.stringify(s), back);
  check('4b: nothing kept, or broken JSON: nothing remembered', JSON.stringify(P.parseSections(null)) === '{}' && JSON.stringify(P.parseSections('')) === '{}' && JSON.stringify(P.parseSections('{bad')) === '{}');
  check('4c: an array, a number or null: nothing remembered', ['[]', '7', 'null', '"x"'].every((r) => JSON.stringify(P.parseSections(r)) === '{}'));
  const odd = P.parseSections(JSON.stringify({ fix: 'yes', colors: 1, image: true, draw: false, extra: true, __proto__x: true }));
  check('4d: only known sections with true or false are kept', JSON.stringify(odd) === '{"image":true}', odd);
  check('4e: the writer drops what is not a section', P.serializeSections({ fix: true, draw: false, other: true }) === '{"fix":true}');
  check('4f: the key is named for SpriteBrew', P.PANEL_STORE_KEY === 'spritebrew-editor-sections');
}

// ── 5. Show marks: one set at a time.
check('5a: the button\'s name', P.SHOW_MARKS_LABEL === 'Show marks');
// White edge is one mark with leftover background since DESIGN's ticket leftover-on-open, draft 6, section 7 (HQ 2026-12-30-086).
check('5b: without a project palette: leftover background', JSON.stringify(P.marksOffered(false)) === '["leftover"]');
check('5c: with one, colors outside the project palette too', JSON.stringify(P.marksOffered(true)) === '["leftover","offpalette"]');
check('5d: the items\' words', P.markLabel('leftover') === 'Leftover background' && P.markLabel('offpalette') === 'Colors outside the project palette' && !P.MARKS.some((m) => /white edge/i.test(m.label)));
check('5e: the line under the canvas', P.showingLine('leftover') === 'Showing: leftover background' && P.showingLine('offpalette') === 'Showing: colors outside the project palette');
check('5f: choosing another replaces the one showing', P.chooseMark('offpalette', 'leftover') === 'leftover' && P.chooseMark(null, 'offpalette') === 'offpalette');
check('5g: choosing the one showing hides it', P.chooseMark('leftover', 'leftover') === null);
check('5h: the project palette stops: its marks go, the others stay', P.markStillOffered('offpalette', false) === null && P.markStillOffered('leftover', false) === 'leftover' && P.markStillOffered('offpalette', true) === 'offpalette' && P.markStillOffered(null, true) === null);

// ── 5b. Pick 3: Layers in the phone's bar.
check('5i: "Layers (2)"', P.PANEL_WORDS.layersBar(2) === 'Layers (2)' && P.PANEL_WORDS.layersBar(12) === 'Layers (12)');
check('5j: in the bar with two layers or more, from 360 px', P.layersInBar(2, false) && P.layersInBar(9, false));
check('5k: one layer, or under 360 px: Layers stays in More', !P.layersInBar(1, false) && !P.layersInBar(0, false) && !P.layersInBar(3, true));

// ── 5c. DESIGN 2026-12-29-165's words (HQ -168), read from their modules.
{
  const layersLib = fs.readFileSync(path.join(ROOT, 'src/lib/editorLayers.ts'), 'utf8');
  const framesLib = fs.readFileSync(path.join(ROOT, 'src/lib/editorFrames.ts'), 'utf8');
  check('5l: "Layer menu", and the line under the list ends "more in the layer menu"', layersLib.includes("export const LAYER_MENU_LABEL = 'Layer menu';") && layersLib.includes("export const LAYER_MENU_LINE = 'more in the layer menu';"));
  check('5m: the strip\'s "Timing"', framesLib.includes("export const TIMING_LABEL = 'Timing';"));
  const sheet = fs.readFileSync(path.join(ROOT, 'src/components/sprites/EditorSheet.tsx'), 'utf8');
  check('5n: an Escape inside a menu in a sheet closes the menu, not the sheet', /if \(e\.key === 'Escape'\) \{[\s\S]{0,200}?if \(target instanceof Element && target\.closest\('\[role="menu"\]'\)\) return;/.test(sheet));
}

// ── 5d. DESIGN 2026-12-29-174 (HQ -177) and the help ticket's three bits (HQ -164).
{
  const rd = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
  check('5o: the "?" menu\'s words: "Help"; on a phone "Help (opens in a new tab)"; "Help page (opens in a new tab)" to /help#fixing-and-editing',
    P.HELP_MENU.label === 'Help' && P.HELP_MENU.pageButton === 'Help (opens in a new tab)' && P.HELP_MENU.page === 'Help page (opens in a new tab)' && P.HELP_MENU.href === '/help#fixing-and-editing');
  const help = rd('src/components/sprites/EditorHelpMenu.tsx');
  check('5p: the menu holds the page (a new tab), Keyboard shortcuts and the cards switch, in that order',
    help.indexOf('data-help-item="page"') < help.indexOf('data-help-item="keys"') && help.indexOf('data-help-item="keys"') < help.indexOf('data-help-item="cards"') && /href=\{HELP_MENU\.href\} target="_blank" rel="noopener noreferrer"/.test(help));
  const side = rd('src/components/layout/Sidebar.tsx');
  check('5q: the footer reads Privacy, Terms, Refunds, Help', side.indexOf('href="/privacy"') < side.indexOf('href="/terms"') && side.indexOf('href="/terms"') < side.indexOf('href="/refund-policy"') && side.indexOf('href="/refund-policy"') < side.indexOf('<a href="/help" onClick={close}'));
  const body = rd('src/components/sprites/PixelEditorBody.tsx');
  check('5r: the recovery draft that would not open gets "What to do" to where-is-my-work', /\{loadError === RECOVERY_FAILED && <>\{' '\}<WhatToDo to=\{HELP_LINKS\.whereIsMyWork\} \/><\/>\}/.test(body) && body.includes("const RECOVERY_FAILED = 'That recovery draft could not be restored.';"));
  const lb = rd('src/components/sprites/LeftoverBackground.tsx');
  check('5s: the sheet check\'s failed clean gets "What to do" to leftover-background, in both its places', (lb.match(/\{note === CLEAN_FAILED && <>\{' '\}<WhatToDo to=\{HELP_LINKS\.leftoverBackground\} \/><\/>\}/g) ?? []).length === 2);
  const cards = rd('src/lib/editorToolCards.ts');
  check('5t: the Pencil\'s card carries the Pixel-perfect note, words unchanged; the column keeps it for screen readers only', /pencil: \{ line: '[^']+', more: PIXEL_PERFECT_HELP \}/.test(cards) && /className=\{where === 'panel' \? 'sr-only' : 'text-xs font-mono text-text-muted'\}/.test(body));
  check('5u: "What do these do?" is a pressed "?" with its words as name and tooltip, on three headings', /aria-pressed=\{imageLinesOpen\}\s*aria-label=\{IMAGE_LINES_LABEL\}\s*title=\{IMAGE_LINES_LABEL\}/.test(body) && (body.match(/action: linesSwitch \}/g) ?? []).length === 3);
}

// ── 6. No em dash in the new files.
for (const f of ['src/lib/editorPanel.ts', 'scripts/editor-panel-test.mjs', 'src/components/sprites/EditorPanelSection.tsx', 'src/components/sprites/EditorMarksMenu.tsx', 'src/components/sprites/EditorLayersPanel.tsx', 'src/components/sprites/EditorFrameStrip.tsx', 'src/components/sprites/EditorHelpMenu.tsx']) {
  check(`6: no em dash in ${f}`, !fs.readFileSync(path.join(ROOT, f), 'utf8').includes(String.fromCharCode(0x2014)));
}

console.log(failed === 0 ? 'all passed' : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
