// scripts/project-palette-4-test.mjs
//
// Offline tests for the project palette's part in the Pixel Editor (P4;
// specs/project-palette.md sections 2 and 3; build/project-palette-plan.md
// P4; HQ 2026-12-23-060; BUILD-2 2026-12-21-016 question 3: count what
// exports, a reference layer never counts). Run from the repo root:
// `node scripts/project-palette-4-test.mjs`.
//
// 1. The words: the off-palette line, "Show them" and its card line, the
//    snap offer and its two buttons.
// 2. The counts: one frame's off-palette pixels and colors (what Save
//    writes), the colors outside across every frame for the offer, the
//    marks for "Show them".
// 3. The swatches: the project palette's colors first.
// 4. Source pins: where the editor counts, marks, offers and opens Remap
//    colors matched to the project palette; the phone Colors sheet scrolls.
//
// The harness writes only its esbuild bundle, to local/.project-palette-4-test
// (gitignored), and prints only case names and pass or fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.project-palette-4-test');
await build({
  entryPoints: { pp: path.join(ROOT, 'src/lib/projectPalette.ts'), cards: path.join(ROOT, 'src/lib/editorToolCards.ts') },
  bundle: true, platform: 'node', format: 'esm', outdir: OUT, logLevel: 'silent',
  tsconfig: path.join(ROOT, 'tsconfig.json'), outExtension: { '.js': '.mjs' },
});
const pp = await import(pathToFileURL(path.join(OUT, 'pp.mjs')).href);
const cards = await import(pathToFileURL(path.join(OUT, 'cards.mjs')).href);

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
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const px = (...rgba) => new Uint8ClampedArray(rgba.flat());

// ── 1. The words ──

check('1a: the off-palette line, as the spec words it', () => [pp.offPaletteLine(12, 3) === '12 pixels in 3 colors are outside the project palette.', pp.offPaletteLine(12, 3)]);
check('1b: one pixel in one color', () => [pp.offPaletteLine(1, 1) === '1 pixel in 1 color is outside the project palette.', pp.offPaletteLine(1, 1)]);
check('1c: "Show them", and its card line', () => [pp.SHOW_OFF_PALETTE_LABEL === 'Show them'
  && cards.CARD_WORDS?.showoffpalette?.line === 'Marks pixels whose colors are not in your project palette.', cards.CARD_WORDS?.showoffpalette]);
check('1d: the snap offer and its buttons', () => [pp.snapOfferLine(9) === 'This art has 9 colors outside your project palette. Snap them?'
  && pp.snapOfferLine(1) === 'This art has 1 color outside your project palette. Snap it?'
  && pp.PREVIEW_SNAP_LABEL === 'Preview snap' && pp.NOT_NOW_LABEL === 'Not now', [pp.snapOfferLine(9), pp.snapOfferLine(1)]]);

check('1e (DESIGN -075): when the flag clears, "All colors are in the project palette."', () => [pp.ALL_IN_PALETTE_LINE === 'All colors are in the project palette.', pp.ALL_IN_PALETTE_LINE]);
check('1f (DESIGN -075): the phone\'s Colors button names the flag while the sheet is closed', () => [pp.colorsButtonLabel('Colors', true) === 'Colors (colors outside the project palette)'
  && pp.colorsButtonLabel('Colors, opacity 50%', true) === 'Colors, opacity 50% (colors outside the project palette)' && pp.colorsButtonLabel('Colors', false) === 'Colors', pp.colorsButtonLabel?.('Colors', true)]);

// ── 2. The counts ──

{
  const pal = ['#ff0000', '#00ff00'];
  // red, red, blue, see-through blue, white, half-alpha white
  const f = px([255, 0, 0, 255], [255, 0, 0, 255], [0, 0, 255, 255], [0, 0, 255, 0], [255, 255, 255, 255], [255, 255, 255, 128]);
  const g = px([0, 255, 0, 255], [0, 0, 255, 255], [10, 20, 30, 255]);
  check('2a: a frame\'s off-palette pixels and colors; see-through pixels never count', () => {
    const o = pp.offPalette(f, pal);
    return [o.pixels === 3 && o.colors === 2 && eq([...o.mask], [0, 0, 1, 0, 1, 1]), o];
  });
  check('2b: across frames, each color outside is counted once; a see-through one never', () => pp.offPaletteColorsIn([f, g], pal) === 3 && pp.offPaletteColorsIn([], pal) === 0
    && pp.offPaletteColorsIn([px([9, 9, 9, 0], [255, 0, 0, 255])], pal) === 0);
  const marks = () => pp.offPaletteOverlay(pp.offPalette(f, pal).mask);
  check('2c: the marks are drawn only on the counted pixels', () => {
    const ov = marks();
    return ov.length === 24 && ov[3] === 0 && ov[11] > 0 && ov[15] === 0 && ov[19] > 0 && ov[23] > 0;
  });
  check('2d: the marks stand apart from Show leftover background\'s (not magenta)', () => {
    const ov = marks();
    return ov[11] > 0 && !(ov[8] === 255 && ov[9] === 0 && ov[10] === 255);
  });
}

// ── 3. The swatches ──

{
  const image = ['#123456', '#ff0000', '#abcdef', '#00ff00'];
  check('3a: the project palette\'s colors come first, in its order; the rest keep theirs', () => {
    const got = pp.projectColorsFirst(image, ['#00FF00', '#ff0000', '#000000']);
    return [eq(got, ['#00ff00', '#ff0000', '#123456', '#abcdef']), got];
  });
  check('3b: no project palette: the order is as it was, and no color is added', () => eq(pp.projectColorsFirst(image, null), image) && pp.projectColorsFirst(image, ['#000000']).length === 4);
}

// ── 4. Source pins ──

{
  const ed = read('src/components/sprites/PixelEditorBody.tsx');
  const remap = read('src/components/sprites/EditorRemapColors.tsx');
  check('4a: the flag counts the frame as Save writes it (a reference layer never counts), after edits pause',
    /const shown = project \? useEditorStore\.getState\(\)\.getShownPixels\(\) : null;/.test(ed) && /offPalette\(shown, project\)/.test(ed) && /OFF_PALETTE_RESCAN_MS/.test(ed));
  check('4b: the flag shows only with a project palette and something outside it, with "Show them" as a toggle and its card',
    /offPaletteLine\(offPal\.pixels, offPal\.colors\)/.test(ed) && /aria-pressed=\{showOffPalette\}/.test(ed) && /\{SHOW_OFF_PALETTE_LABEL\}/.test(ed)
    && /cards\.anchorProps\('showoffpalette'/.test(ed) && /case 'showoffpalette':/.test(ed));
  check('4c: "Show them" marks those pixels on their own layer over the image', /data-offpalette-overlay=""/.test(ed) && /offPaletteOverlay\(/.test(ed));
  check('4d: the offer comes once per art, only while snapping new art is on, counting every frame as Save writes it',
    /offeredArt\.has\(draftKey\)/.test(ed) && /offeredArt\.add\(draftKey\)/.test(ed) && /projectSetting\.snapNew/.test(ed)
    && /offPaletteColorsIn\(useEditorStore\.getState\(\)\.getFramesForSave\(\)\.map\(\(f\) => f\.pixels\)/.test(ed));
  check('4e: "Preview snap" opens Remap colors matched to the project palette; "Not now" only closes the offer',
    /\{PREVIEW_SNAP_LABEL\}/.test(ed) && /\{NOT_NOW_LABEL\}/.test(ed) && /matchOnOpen=\{remapMatch/.test(ed) && /setRemapMatch\(project\.id\)/.test(ed));
  check('4f: Remap colors, opened matched, starts on that palette with its targets filled (no effect sets them)',
    /matchOnOpen\?: string/.test(remap) && /useState<string \| null>\(matchOnOpen \?\?/.test(remap) && /useState<ReadonlyMap<ColorKey, ColorKey>>\(\(\) =>/.test(remap));
  check('4g: the swatches get the project palette\'s colors first', /projectColorsFirst\(palette, palettes\.project\?\.colors \?\? null\)/.test(ed)
    && (ed.match(/imageColors=\{swatchColors\}/g) ?? []).length === 2);
  check('4h: the phone Colors sheet scrolls in itself and keeps its top on screen (HQ -060)',
    /data-colors-sheet=""[\s\S]{0,400}max-h-\[90dvh\] overflow-y-auto overscroll-contain/.test(ed) && /data-colors-sheet=""[\s\S]{0,300}touchAction: 'pan-y'/.test(ed));
  check('4j (DESIGN -075): the flag is said only when it comes or clears; a count that changes while it stays up is not',
    /data-offpalette-status=""/.test(ed) && /if \(!prevOff && next\) setOffPalSay\(offPaletteLine\(next\.pixels, next\.colors\)\);/.test(ed)
    && /else if \(prevOff && !next && project\) setOffPalSay\(ALL_IN_PALETTE_LINE\);/.test(ed));
  check('4k (DESIGN -075): a cyan dot on the phone\'s Colors button while the flag is up and the sheet closed, named in its label',
    /aria-label=\{colorsButtonLabel\(colorControlName\('Colors', colorAlpha\), !!offPal && !sheetOpen\)\}/.test(ed) && /\{offPal && !sheetOpen && <span aria-hidden="true" data-offpalette-dot=""/.test(ed));
  check('4i: no em dash added', !read('src/lib/projectPalette.ts').includes('\u2014') && !remap.includes('\u2014'));
}

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log('\nall passed');
