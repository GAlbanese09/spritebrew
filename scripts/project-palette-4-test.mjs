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

check('1g (AUDIT M1, DESIGN -094): with several art layers, the offer names the layer it will snap, in quotes; with several frames, "across its frames"', () => [
  pp.snapOfferLine(2, 'Layer 2') === 'Layer "Layer 2" has 2 colors outside your project palette. Snap them?'
  && pp.snapOfferLine(1, 'Hair') === 'Layer "Hair" has 1 color outside your project palette. Snap it?'
  && pp.snapOfferLine(9, null) === 'This art has 9 colors outside your project palette. Snap them?'
  && pp.snapOfferLine(2, null, true) === 'This art has 2 colors outside your project palette across its frames. Snap them?'
  && pp.snapOfferLine(1, 'Hair', true) === 'Layer "Hair" has 1 color outside your project palette across its frames. Snap it?', [pp.snapOfferLine(2, 'Layer 2'), pp.snapOfferLine(2, null, true)]]);
check('1h (AUDIT M1, DESIGN -094): Remap colors names the other layers still holding colors outside', () => [
  pp.otherLayersLine(['Layer 1']) === 'Layer "Layer 1" also has colors outside the project palette. Choose it in Layers to snap it.'
  && pp.otherLayersLine(['A', 'B']) === 'Layers "A" and "B" also have colors outside the project palette. Choose one in Layers to snap it.'
  && pp.otherLayersLine(['A', 'B', 'C']) === 'Layers "A", "B" and "C" also have colors outside the project palette. Choose one in Layers to snap it.'
  && pp.otherLayersLine(['A', 'B', 'C', 'D']) === 'Layers "A", "B" and 2 more also have colors outside the project palette. Choose one in Layers to snap it.'
  && pp.otherLayersLine(['A', 'B', 'C', 'D', 'E']) === 'Layers "A", "B" and 3 more also have colors outside the project palette. Choose one in Layers to snap it.'
  && pp.otherLayersLine([]) === '', [pp.otherLayersLine(['A', 'B']), pp.otherLayersLine(['A', 'B', 'C', 'D'])]]);
check('1i (AUDIT L1, DESIGN -094): with several frames, the flag says "in this frame"', () => [
  pp.offPaletteLine(12, 3, true) === '12 pixels in 3 colors in this frame are outside the project palette.'
  && pp.offPaletteLine(1, 1, true) === '1 pixel in 1 color in this frame is outside the project palette.' && pp.offPaletteLine(12, 3) === '12 pixels in 3 colors are outside the project palette.'
  && pp.flagStep(null, { pixels: 2, colors: 1 }, false, true, true).say === '2 pixels in 1 color in this frame are outside the project palette.', pp.offPaletteLine(12, 3, true)]);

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

{
  const pal = ['#ff0000', '#00ff00'];
  check('2e (AUDIT M1): the offer counts the colors Remap will list that are outside the palette', () => pp.countOutside([0xff0000, 0x0000ff, 0x123456, 0x00ff00], pal) === 2 && pp.countOutside([], pal) === 0
    && pp.countOutside([0xff0000], ['#FF0000']) === 0);
  const W = 2; // two pixels per cel
  const cel = (...c) => px(...c);
  const frames = [
    { cels: [cel([255, 0, 0, 255], [0, 0, 0, 0]), cel([0, 0, 255, 255], [0, 0, 0, 0]), cel([9, 9, 9, 255], [0, 0, 0, 0]), cel([7, 7, 7, 255], [0, 0, 0, 0]), cel([0, 255, 0, 255], [5, 5, 5, 0])] },
    { cels: [cel([0, 0, 0, 0], [0, 0, 0, 0]), cel([0, 0, 0, 0], [0, 0, 0, 0]), cel([0, 0, 0, 0], [0, 0, 0, 0]), cel([0, 0, 0, 0], [0, 0, 0, 0]), cel([0, 0, 0, 0], [3, 3, 3, 255])] },
  ];
  const layers = [
    { name: 'Body', visible: true, role: 'art' }, { name: 'Hair', visible: true, role: 'art' }, { name: 'Ref', visible: true, role: 'reference' },
    { name: 'Hidden', visible: false, role: 'art' }, { name: 'Cape', visible: true, role: 'art' },
  ];
  check('2f (AUDIT M1): the other shown art layers holding a color outside, in any frame; never the layer drawn on, a reference, a hidden layer or a see-through pixel', () => {
    const got = pp.layersWithOutside(frames, layers, 0, pal);
    const got2 = pp.layersWithOutside(frames, layers, 1, pal);
    return [W === 2 && JSON.stringify(got) === JSON.stringify(['Hair', 'Cape']) && JSON.stringify(got2) === JSON.stringify(['Cape']), [got, got2]];
  });
  check('2g (AUDIT M1): the offer and Remap start on the same frames: selected, else all, else the one', () => pp.snapScope(3, 8) === 'selected' && pp.snapScope(1, 8) === 'all' && pp.snapScope(0, 1) === 'frame' && pp.snapScope(2, 1) === 'selected');
  check('2g2 (DESIGN -094): how many frames the offer counts: the selected, every frame, or one', () => pp.scopeFrames('selected', 3, 8) === 3 && pp.scopeFrames('all', 0, 8) === 8 && pp.scopeFrames('frame', 0, 8) === 1);
  check('2h (AUDIT L2): the offer comes for one color or more, with a project palette, the setting on, not offered yet', () => pp.shouldOffer(1, true, true, false) && pp.shouldOffer(9, true, true, false)
    && !pp.shouldOffer(0, true, true, false) && !pp.shouldOffer(3, false, true, false) && !pp.shouldOffer(3, true, false, false) && !pp.shouldOffer(3, true, true, true));
  check('2i (AUDIT L2; PILOT 2026-12-27-012): the flag\'s step: said only between none and some, and emptied when the project palette is gone; "Show them" goes when the flag clears', () => {
    const a = { pixels: 5, colors: 2 }, b = { pixels: 6, colors: 3 };
    const s1 = pp.flagStep(null, a, false, true), s2 = pp.flagStep(a, b, true, true), s3 = pp.flagStep(b, null, true, true), s4 = pp.flagStep(b, null, true, false), s5 = pp.flagStep(null, null, false, true);
    return [s1.say === '5 pixels in 2 colors are outside the project palette.' && s1.show === false && s2.say === null && s2.show === true
      && s3.say === 'All colors are in the project palette.' && s3.show === false && s4.say === '' && s4.show === false && s5.say === null, [s1, s2, s3, s4, s5]];
  });
  // AUDIT 2026-12-29-310, FU2-L1: the flag cleared ("All colors are in the
  // project palette."), then the palette deleted: the read-out still said so.
  check('2j (AUDIT FU2-L1): with no project palette the read-out is emptied whatever came before, the flag already cleared too', () => {
    const s6 = pp.flagStep(null, null, false, false), s7 = pp.flagStep(null, null, true, false);
    return [s6.say === '' && s6.show === false && s7.say === '' && s7.show === false, [s6, s7]];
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
    /offPaletteLine\(offPal\.pixels, offPal\.colors, frameCount > 1\)/.test(ed) && /aria-pressed=\{showOffPalette\}/.test(ed) && /\{SHOW_OFF_PALETTE_LABEL\}/.test(ed)
    && /cards\.anchorProps\('showoffpalette'/.test(ed) && /case 'showoffpalette':/.test(ed));
  check('4c: "Show them" marks those pixels on their own layer over the image', /data-offpalette-overlay=""/.test(ed) && /offPaletteOverlay\(/.test(ed));
  check('4d: the offer comes once per art, only while snapping new art is on (what it counts: 4l)',
    /offeredArt\.has\(draftKey\)/.test(ed) && /offeredArt\.add\(draftKey\)/.test(ed) && /projectSetting\.snapNew/.test(ed)
    && /shouldOffer\(o\.n, true, projectSetting\.snapNew, offeredArt\.has\(draftKey\)\)/.test(ed));
  check('4e: "Preview snap" opens Remap colors matched to the project palette; "Not now" only closes the offer',
    /\{PREVIEW_SNAP_LABEL\}/.test(ed) && /\{NOT_NOW_LABEL\}/.test(ed) && /matchOnOpen=\{remapMatch/.test(ed) && /setRemapMatch\(project\.id\)/.test(ed));
  check('4f: Remap colors, opened matched, starts on that palette with its targets filled (no effect sets them)',
    /matchOnOpen\?: string/.test(remap) && /useState<string \| null>\(matchOnOpen \?\?/.test(remap) && /useState<ReadonlyMap<ColorKey, ColorKey>>\(\(\) =>/.test(remap));
  check('4g: the swatches get the project palette\'s colors first', /projectColorsFirst\(palette, palettes\.project\?\.colors \?\? null\)/.test(ed)
    // Four since the editor panel: the panel's three parts and the Colors sheet.
    && (ed.match(/imageColors=\{swatchColors\}/g) ?? []).length === 4);
  check('4h: the phone Colors sheet scrolls in itself and keeps its top on screen (HQ -060)',
    /data-colors-sheet=""[\s\S]{0,400}max-h-\[90dvh\] overflow-y-auto overscroll-contain/.test(ed) && /data-colors-sheet=""[\s\S]{0,300}touchAction: 'pan-y'/.test(ed));
  check('4j (DESIGN -075): the flag is said only when it comes or clears; a count that changes while it stays up is not',
    /data-offpalette-status="">\{offPalSay\}/.test(ed) && /if \(step\.say !== null\) setOffPalSay\(step\.say\);/.test(ed)); // the step itself: 2i
  check('4k (DESIGN -075): a cyan dot on the phone\'s Colors button while the flag is up and the sheet closed, named in its label',
    /aria-label=\{colorsButtonLabel\(colorControlName\('Colors', colorAlpha\), !!offPal && !sheetOpen\)\}/.test(ed) && /\{offPal && !sheetOpen && <span aria-hidden="true" data-offpalette-dot=""/.test(ed));
  // Layers L4 (DESIGN 2026-12-24-028): the layer it counts and names is the
  // one drawn on, or the first shown art layer with colors outside when that
  // one is clean; the count is still what Remap colors will list there.
  check('4l (AUDIT M1): the offer counts what Remap colors will list, on the layer it names, from the same frames',
    /const scope = snapScope\(st\.selectedFrameIds\.length, st\.frames\.length\);/.test(ed) && /snapOfferLayer\(st\.activeLayer, st\.layers, \(j\) => countOutside\(st\.remapColorsInLayer\(scope, j\)\.map\(\(c\) => c\.key\), project\.colors\)\)/.test(ed)
    && /useState<RemapScope>\(\(\) => \{\s*const st = useEditorStore\.getState\(\);\s*return snapScope\(st\.selectedFrameIds\.length, st\.frames\.length\);/.test(remap)
    && /layer: art\.length > 1 \? st\.layers\[k\]\?\.name \?\? null : null/.test(ed) && /const art = st\.layers\.filter\(\(l\) => l\.role !== 'reference'\);/.test(ed));
  check('4p (DESIGN -094): the flag and its read-out say "in this frame" with several frames; the offer says "across its frames" when it counts more than one',
    /offPaletteLine\(offPal\.pixels, offPal\.colors, frameCount > 1\)/.test(ed) && /flagStep\(prevOff, next, showOffPaletteRef\.current, !!project, st\.frames\.length > 1\)/.test(ed)
    && /snapOfferLine\(snapOffer\.n, snapOffer\.layer, snapOffer\.many\)/.test(ed) && /many: scopeFrames\(scope, st\.selectedFrameIds\.length, st\.frames\.length\) > 1/.test(ed));
  check('4q (PILOT 2026-12-27-012): after the project palette is deleted, the read-out is emptied, not left saying the old count', /if \(step\.say !== null\) setOffPalSay\(step\.say\);/.test(ed) && !/if \(step\.say\) setOffPalSay/.test(ed));
  check('4m (AUDIT M1): while it is up, the offer recounts, and goes when nothing is left', /if \(offerUpRef\.current\) recountOffer\(\);/.test(ed) && /if \(!o \|\| o\.n === 0\) \{\s*setSnapOffer\(null\);/.test(ed));
  check('4n (AUDIT M1): opened by "Preview snap", Remap colors names the other layers still holding colors outside',
    /layersWithOutside\(/.test(remap) && /data-remap-other-layers=""/.test(remap) && /otherLayersLine\(opening\.others\)/.test(remap));
  check('4o (AUDIT L2): the flag recounts on a layer change and another frame; "Not now" hands a keyboard focus to the canvas; opening Remap closes the offer; closing it drops the match',
    /useEditorStore\.subscribe\(\(s\) => s\.layers, scheduleOffPalette\)/.test(ed) && /useEditorStore\.subscribe\(\(s\) => s\.activeFrame, scheduleOffPalette\)/.test(ed)
    && /if \(had\) containerRef\.current\?\.focus\(\);/.test(ed) && /remapReturnRef\.current = opts\.returnTo;\s*setSnapOffer\(null\);/.test(ed) && /setRemapOpen\(false\);\s*setRemapMatch\(undefined\);/.test(ed)
    && /nearestMapping\(keys, cols, new Set\(\)\)/.test(remap) && /const keys = st\.remapColorsIn\(effectiveScope\)\.map\(\(c\) => c\.key\);/.test(remap) && /const step = flagStep\(prevOff, next, showOffPaletteRef\.current, !!project, st\.frames\.length > 1\);/.test(ed));
  check('4i: no em dash added', !read('src/lib/projectPalette.ts').includes('\u2014') && !remap.includes('\u2014'));
}

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log('\nall passed');
