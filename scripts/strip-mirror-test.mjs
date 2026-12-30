// scripts/strip-mirror-test.mjs
//
// Offline tests for "Face the other way, free" on animation results (DESIGN,
// design/tickets/g3-strip-mirror.md, after G3), and for REV-L1 of PR #123
// (build/g3-result-rev.md): the card keeps the facing and subject it saw
// when its result arrived. Run from the repo root:
// `node scripts/strip-mirror-test.mjs`.
//
// 1. mirrorFrames: each frame box turned inside itself, alpha included,
//    every pixel a copy of one source pixel, the frame order and the layout
//    kept, pixels outside the boxes untouched, twice gives the bytes back;
//    on a 4-frame and an 8-frame strip and a 2-row sheet.
// 2. The boxes: from the card's sheet geometry (the frame walk's), from the
//    slicer's rule for an Animate sheet (the hinted size, or the gallery
//    guess), and from the frame size a text animation's style locks.
// 3. Where it shows: C where the style locks the frame size, D and E,
//    except the styles whose rows are directions (four_angle_walking,
//    walking_and_idle, 8_dir_rotation); every Animate action; never VFX
//    (its size is the person's), A, B (the whole-picture mirror) or F.
// 4b. The store keeps the facing and subject with the result (REV-L1).
// 4. mirrorFramesX drives the page's path with a stand-in boundary.
// 5. Source pins on the card: the frames mirror for C, D and E; the sheet,
//    the Playing view, the frame walk and the GIF from the mirrored sheet;
//    the Original and Animated pair turned together; Download as delivered
//    as delivered; REV-L1's facing and subject kept with the result.
//
// The harness writes only its esbuild bundle, to local/.strip-mirror-test
// (gitignored), and prints only case names and pass or fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.strip-mirror-test');
await build({
  entryPoints: {
    mirrorFrames: path.join(ROOT, 'src/lib/mirrorFrames.ts'),
    spriteStore: path.join(ROOT, 'src/stores/spriteStore.ts'),
    animationGeometry: path.join(ROOT, 'src/lib/animationGeometry.ts'),
    styleRegistry: path.join(ROOT, 'src/lib/styleRegistry.ts'),
  },
  bundle: true, platform: 'node', format: 'esm', outdir: OUT, logLevel: 'error',
  tsconfig: path.join(ROOT, 'tsconfig.json'), outExtension: { '.js': '.mjs' },
  external: ['react', 'react/*', 'react-dom', 'react-dom/*', 'zustand', 'zustand/*'],
});
const load = (name) => import(pathToFileURL(path.join(OUT, `${name}.mjs`)).href);
const F = await load('mirrorFrames');
const { useSpriteStore } = await load('spriteStore');
const { sheetGeometry } = await load('animationGeometry');
const { GENERATION_STYLES } = await load('styleRegistry');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const DASH = String.fromCharCode(0x2014);

let pass = 0, fail = 0;
const check = (name, ok, detail) => {
  if (ok) { pass++; console.log(`pass  ${name}`); } else { fail++; console.log(`FAIL  ${name}${detail === undefined ? '' : `  ${JSON.stringify(detail)}`}`); }
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// A sheet whose every pixel is different, alpha included.
const sheet = (width, height) => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) { data[i * 4] = i % 251; data[i * 4 + 1] = (i * 7) % 253; data[i * 4 + 2] = (i * 13) % 255; data[i * 4 + 3] = (i * 3) % 256; }
  return { width, height, data };
};
const px = (img, x, y) => Array.from(img.data.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 4));
const inside = (b, x, y) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;
const perFrameExact = (src, out, boxes) => {
  for (let y = 0; y < src.height; y++) for (let x = 0; x < src.width; x++) {
    const b = boxes.find((bb) => inside(bb, x, y));
    const want = b ? px(src, b.x + (b.w - 1 - (x - b.x)), y) : px(src, x, y);
    if (!same(px(out, x, y), want)) return { x, y };
  }
  return null;
};

// ── 1. mirrorFrames ──

for (const [name, w, h, frame, cols, rows, frames] of [
  ['a 4-frame strip', 128, 32, 32, 4, 1, 4],
  ['an 8-frame strip', 512, 64, 64, 8, 1, 8],
  ['a 2-row small_sprites sheet', 128, 64, 32, 4, 2, 8],
  ['a sheet with an empty last cell', 96, 64, 32, 3, 2, 5],
]) {
  const src = sheet(w, h);
  const before = Array.from(src.data);
  const g = { frameW: frame, frameH: frame, cols, rows, frames };
  const boxes = F.boxesOfGeometry(g);
  const out = F.mirrorFrames(src, boxes);
  check(`1: ${name}: each pixel is its own box's mirrored pixel; outside the boxes untouched`, out.width === w && out.height === h && perFrameExact(src, out, boxes) === null, perFrameExact(src, out, boxes));
  check(`1: ${name}: twice gives the bytes back, and the input is not changed`, same(Array.from(F.mirrorFrames(out, boxes).data), before) && same(Array.from(src.data), before));
}
{
  const src = sheet(128, 32);
  const boxes = F.boxesOfGeometry({ frameW: 32, frameH: 32, cols: 4, rows: 1, frames: 4 });
  const out = F.mirrorFrames(src, boxes);
  const whole = { width: 128, height: 32, data: new Uint8ClampedArray(128 * 32 * 4) };
  for (let y = 0; y < 32; y++) for (let x = 0; x < 128; x++) whole.data.set(src.data.slice((y * 128 + (127 - x)) * 4, (y * 128 + (127 - x)) * 4 + 4), (y * 128 + x) * 4);
  check('1: the frame order is kept: frame 0 stays leftmost (a whole-sheet mirror would play the walk backwards)', same(px(out, 31, 0), px(src, 0, 0)) && !same(Array.from(out.data), Array.from(whole.data)));
}

// ── 2. The boxes ──

check('2a: the frame walk\'s geometry, read row-major, the empty last cell left out', same(F.boxesOfGeometry({ frameW: 32, frameH: 32, cols: 3, rows: 2, frames: 5 }),
  [{ x: 0, y: 0, w: 32, h: 32 }, { x: 32, y: 0, w: 32, h: 32 }, { x: 64, y: 0, w: 32, h: 32 }, { x: 0, y: 32, w: 32, h: 32 }, { x: 32, y: 32, w: 32, h: 32 }]));
check('2b: an Animate sheet with hints: the hinted size and count, as the slicer slices it',
  same(F.animateSheetBoxes(512, 128, { source: 'animate', frameSize: 128, frameCount: 4 }), F.boxesOfGeometry(sheetGeometry({ imageW: 512, imageH: 128, frameSize: 128, frameCount: 4 }))));
check('2c: an Animate sheet without a size: no boxes, so nothing is flipped (HQ 2026-12-29-077: a guess from the measurements cut 256 px frames into quarters)', F.animateSheetBoxes(512, 128, { source: 'animate' }) === null && F.animateSheetBoxes(1024, 512, { source: 'animate' }) === null);
check('2d: hints that do not fit the picture give no boxes (no mirror), as the slicer', F.animateSheetBoxes(500, 128, { source: 'animate', frameSize: 128, frameCount: 4 }) === null
  && F.animateSheetBoxes(0, 0, null) === null);
// A text animation: the frame size its style locks (AUDIT sm-mirror-r1 L2:
// the slicer's Auto-detect can fall back to 16 px tiles and scramble every
// frame, so it is not used).
check('2e: a text animation from a style with a locked size: that size\'s cells (Small Sprites 32, Custom Animation 64)',
  same(F.lockedFrameBoxes('anim-small-sprites', 128, 64), F.boxesOfGeometry({ frameW: 32, frameH: 32, cols: 4, rows: 2, frames: 8 }))
  && same(F.lockedFrameBoxes('anim-any', 256, 64), F.boxesOfGeometry({ frameW: 64, frameH: 64, cols: 4, rows: 1, frames: 4 }))
  // the locked size even where another size would also tile the sheet
  // (256 by 128 tiles at 64, the gallery guess, as well as at 32)
  && same(F.lockedFrameBoxes('anim-small-sprites', 256, 128), F.boxesOfGeometry({ frameW: 32, frameH: 32, cols: 8, rows: 4, frames: 32 })));
check('2f: no boxes where the size is not locked (VFX) or does not fit the picture', F.lockedFrameBoxes('anim-vfx', 96, 24) === null
  && F.lockedFrameBoxes('anim-small-sprites', 100, 64) === null && F.lockedFrameBoxes(null, 128, 64) === null && F.lockedFrameBoxes('anim-any', 0, 0) === null);

// ── 3. Where it shows ──

const styleOf = (id) => GENERATION_STYLES.find((s) => s.id === id);
check('3a: hidden for the styles whose rows are directions', ['anim-4angle-walking', 'anim-walking-idle', 'anim-8dir'].every((id) => styleOf(id) && F.rowsAreDirections(id))
  && ['animation__four_angle_walking', 'animation__walking_and_idle', 'animation__8_dir_rotation'].every((id) => F.rowsAreDirections(id)));
check('3b: the rows of small_sprites, any_animation, vfx and every Animate action are not directions', ['anim-small-sprites', 'anim-any', 'anim-vfx', 'any_animation_walking', 'any_animation_custom_action', 'any_animation_idle', 'any_animation_attack'].every((id) => !F.rowsAreDirections(id)));
const offered = (kind, style) => F.framesMirrorOffered(kind, style);
check('3c: offered on C (a locked size: Small Sprites, Custom Animation), D and E only; never on a direction style, nor on VFX, whose frame size the card does not know (AUDIT sm-mirror-r1 L2)', offered('C', 'anim-small-sprites') && offered('C', 'anim-any') && !offered('C', 'anim-vfx') && offered('D', 'any_animation_walking') && offered('E', 'any_animation_idle')
  && !offered('C', 'anim-4angle-walking') && !offered('C', 'anim-8dir') && !offered('C', 'anim-walking-idle')
  && !offered('A', 'pro-default') && !offered('B', 'pro-spritesheet') && !offered('F', null) && !offered('C', null));

// ── 4. mirrorFramesX ──
{
  const src = sheet(128, 32);
  const io = { decode: async () => src, encode: (img) => img };
  const boxes = F.boxesOfGeometry({ frameW: 32, frameH: 32, cols: 4, rows: 1, frames: 4 });
  const out = await F.mirrorFramesX('data:x', () => boxes, io);
  const none = await F.mirrorFramesX('data:x', () => null, io);
  check('4: mirrorFramesX decodes, takes the boxes for that picture, mirrors each and encodes; no boxes, no picture', out && perFrameExact(src, out, boxes) === null && none === null);
}

// ── 4b. The store keeps the facing and subject with the result (AUDIT sm-mirror-r1 L1, REV-L1 of #123) ──
{
  const store = () => useSpriteStore.getState();
  const INITIAL = store();
  check('4b: they start empty', INITIAL.resultFacing === null && INITIAL.resultSubject === null);
  store().setLastCreate('right', 'a small knight');
  store().setGeneratedImage('data:knight', 'data:knight');
  const kept = [store().resultFacing, store().resultSubject];
  store().setLastCreate('front', 'a wizard in a blue hat');
  check('4c: a result keeps the facing and subject Create Sprite had when it arrived; a later job that is accepted (and fails) does not change them', same(kept, ['right', 'a small knight'])
    && store().resultFacing === 'right' && store().resultSubject === 'a small knight');
  store().saveEditedImage('data:edit'); store().setWorkingImage('data:handed');
  check('4d: an editor save and a handoff keep them', store().resultFacing === 'right' && store().resultSubject === 'a small knight');
  store().setGeneratedImage('data:wizard', 'data:wizard');
  check('4e: the next result takes the facing and subject of its own job', store().resultFacing === 'front' && store().resultSubject === 'a wizard in a blue hat');
  store().clearGeneratedImage();
  check('4f: clearing the card clears them', store().resultFacing === null && store().resultSubject === null);
  useSpriteStore.setState(INITIAL, true);
}

// ── 5. Source pins ──

const card = read('src/components/sprites/GenerationResult.tsx');
check('5a: the card mirrors C, D and E frame by frame with mirrorFramesX, A and B whole with mirrorX; C\'s boxes from its style\'s locked size, no Auto-detect', /import \{[^}]*\bmirrorFramesX\b[^}]*\} from '@\/lib\/mirrorFrames';/.test(card)
  && /lockedFrameBoxes\(resultStyle, naturalDims\.w, naturalDims\.h\)/.test(card) && !/detectedBoxes|detectSlicerGrid/.test(card)
  && /framesMirrorOffered\(kind, resultStyle\)/.test(card) && /mirrorFramesX\(/.test(card) && /mirrorX\(/.test(card));
check('5b: the sheet, the Playing view and the frame walk draw the mirrored sheet', (card.match(/src=\{shownDrawnUrl \?\? generatedImageDataUrl\}/g) ?? []).length === 3);
check('5c: Download PNG of the played sheet and Download GIF cut their frames from the picture shown', /const handleDownloadPlayed = useCallback\(async \(\) => \{[\s\S]*?const src = actionUrl;[\s\S]*?\}, \[actionUrl,/.test(card)
  && /const handleDownloadGif = useCallback\(async \(\) => \{[\s\S]*?const src = actionUrl;[\s\S]*?\}, \[actionUrl,/.test(card));
// Through saveCardPicture since the AI mark, with the source as made (specs/ai-mark.md).
check('5d: Download as delivered stays as delivered', /const handleDownloadOriginal = useCallback\(\(\) => \{\s*const delivered = deliveredOf\(card\);\s*if \(!delivered\) return;\s*(\/\/[^\n]*\n\s*)?void saveCardPicture\(delivered, `[^`]*`, resultAi\)/.test(card));
check('5e: the Original and Animated pair turns with the sheet (Original: the start kept with the result, HQ 2026-12-23-060)', /const mirroredOriginal = useMirrored\(cardStartDataUrl, framesMirror && mirrorWanted\);/.test(card)
  && /src=\{\(framesMirror && mirrorWanted \? mirroredOriginal : null\) \?\? cardStartDataUrl\}/.test(card));
check('5f: REV-L1: Animate this and the open-mirrored rule read the facing and subject kept with the result in the store, so a later job or a card mounted again cannot change them',
  card.includes('const resultFacing = useSpriteStore((s) => s.resultFacing);') && card.includes('const resultSubject = useSpriteStore((s) => s.resultSubject);')
  && /setHandoff\(facingAsShown\(resultFacing, mirrored\), resultSubject\);/.test(card)
  && /opensMirrored\(kind, resultFacing\)/.test(card) && !/lastCreateFacing|lastCreateSubject|createSeen/.test(card));
check('5g: no em dash in the new and changed files', ['src/lib/mirrorFrames.ts', 'scripts/strip-mirror-test.mjs'].every((f) => !read(f).includes(DASH))
  && read('src/components/sprites/GenerationResult.tsx').split(DASH).length - 1 === 11);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
