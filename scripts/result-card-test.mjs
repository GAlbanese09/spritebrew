// scripts/result-card-test.mjs
//
// Offline tests for the result card, ticket G3 (DESIGN,
// design/generate-pass/g3-ticket.md; generate-pass.md 5.2), option B as HQ
// ruled it (room 2026-12-08-035, -041, -050): the card's kind from the
// result's style and mode, its Next row and the buttons under it, "Face the
// other way, free", the phone order, and the style and mode kept beside the
// card. Run from the repo root: `node scripts/result-card-test.mjs`.
//
// 1. resultKind.ts: one case per kind, A to F, Sprite Collection and an item
//    style as B, every animation style as C, an Animate My Character job
//    with and without a loop as D and E, and a card no job made as F.
// 2. The rows: each kind's Next row in order, primary first, and the
//    buttons under it; nothing twice; no "Animate another action" on D or E
//    until the AnimateForm part ships (DESIGN -045, HQ -050); the mirror on
//    A and B only; the words.
// 3. The phone order: the card first under 1024 px after a result, and back
//    below the form on Show form, Generate Another, a tab press or while
//    Auto-Prep waits.
// 4. The store: the result's style and mode start empty, are kept beside the
//    card, are cleared by a new card image and by clearing the card, and
//    stay through an editor save, a version switch and a handoff.
// 5. Source pins: the card reads the kind and the facing as shown, mirrors
//    with mirrorX and nothing else (no network, no Gallery write), keeps no
//    text under 12 px; the page writes the style and mode at
//    handleGenerated and orders the card by resultCardFirst; the tip.
//
// The harness writes only its esbuild bundle, to local/.result-card-test
// (gitignored), and prints only case names and pass or fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.result-card-test');
await build({
  entryPoints: {
    resultKind: path.join(ROOT, 'src/lib/resultKind.ts'),
    styleRegistry: path.join(ROOT, 'src/lib/styleRegistry.ts'),
    spriteStore: path.join(ROOT, 'src/stores/spriteStore.ts'),
    generateTabs: path.join(ROOT, 'src/lib/generateTabs.ts'),
  },
  bundle: true, platform: 'node', format: 'esm', outdir: OUT, logLevel: 'error',
  tsconfig: path.join(ROOT, 'tsconfig.json'), outExtension: { '.js': '.mjs' },
  external: ['react', 'react/*', 'react-dom', 'react-dom/*', 'zustand', 'zustand/*'],
});
const load = (name) => import(pathToFileURL(path.join(OUT, `${name}.mjs`)).href);
const K = await load('resultKind');
const { GENERATION_STYLES, OFFERED_STYLES } = await load('styleRegistry');
const { useSpriteStore } = await load('spriteStore');
const T = await load('generateTabs');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const DASH = String.fromCharCode(0x2014);

let pass = 0, fail = 0;
const check = (name, ok, detail) => {
  if (ok) { pass++; console.log(`pass  ${name}`); } else { fail++; console.log(`FAIL  ${name}${detail === undefined ? '' : `  ${JSON.stringify(detail)}`}`); }
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ── 1. The kind ──

const kindOf = (style, mode, loop = false) => K.resultKind(style, mode, loop);
const characterStills = GENERATION_STYLES.filter((s) => s.category === 'characters' && !s.isAnimation && s.id !== 'pro-spritesheet');
check('1a: a create job from a character style is A (each of them)', characterStills.length >= 3 && characterStills.every((s) => kindOf(s.id, 'create') === 'A'),
  characterStills.map((s) => [s.id, kindOf(s.id, 'create')]));
check('1b: Sprite Collection is B, though its category is characters', kindOf('pro-spritesheet', 'create') === 'B');
check('1c: an item style is B, and so is every other still style', kindOf('pro-inventory', 'create') === 'B'
  && GENERATION_STYLES.filter((s) => !s.isAnimation && s.category !== 'characters').every((s) => kindOf(s.id, 'create') === 'B'));
const animStyles = OFFERED_STYLES.filter((s) => s.isAnimation);
check('1d: each of the five offered animation styles is C, and so is any animation style', animStyles.length === 5
  && GENERATION_STYLES.filter((s) => s.isAnimation).every((s) => kindOf(s.id, 'create') === 'C'));
check('1e: an Animate My Character job with a loop is D, without one E', kindOf('any_animation_walking', 'animate', true) === 'D'
  && kindOf('any_animation_walking', 'animate', false) === 'E' && kindOf('any_animation_custom_action', 'animate', true) === 'D');
check('1f: a card no job made (an editor save, the Gallery\'s Send to Slicer) is F', kindOf(null, null) === 'F' && kindOf(null, null, true) === 'F'
  && kindOf('pro-default', null) === 'F' && kindOf(null, 'create') === 'F');
check('1g: a loop never turns a create job into D or E', kindOf('pro-default', 'create', true) === 'A' && kindOf('anim-vfx', 'create', true) === 'C');
check('1h: a create job whose style is no longer listed is a still (B), not A', kindOf('retired-style', 'create') === 'B');

// ── 2. The rows ──

const KINDS = ['A', 'B', 'C', 'D', 'E', 'F'];
check('2a: A\'s Next row: Animate this (primary), Edit, Download PNG', same(K.nextRow('A'), ['animate', 'edit', 'download-png']));
check('2b: B\'s Next row: Download PNG (primary), Edit, Animate this', same(K.nextRow('B'), ['download-png', 'edit', 'animate']));
check('2c: C\'s Next row: Download PNG (primary), Send to Slicer, Edit frames', same(K.nextRow('C'), ['download-png', 'slicer', 'edit-frames']));
check('2d: D\'s Next row: Download GIF (primary), Download for (beside it, DESIGN 2026-12-10-035), Edit frames, and no Animate another action (DESIGN -045)', same(K.nextRow('D'), ['download-gif', 'download-for', 'edit-frames']));
check('2e: E\'s Next row: Download PNG (primary), Edit frames, and no Animate another action (DESIGN -045)', same(K.nextRow('E'), ['download-png', 'edit-frames']));
check('2f: F has no Next row (today\'s card)', same(K.nextRow('F'), []));
check('2g: the buttons under the row: A and B Send to Slicer, View Gallery, Generate Another', same(K.lowerRow('A'), ['slicer', 'gallery', 'another']) && same(K.lowerRow('B'), ['slicer', 'gallery', 'another']));
check('2h: C: View Gallery, Generate Another', same(K.lowerRow('C'), ['gallery', 'another']));
check('2i: D: Send to Slicer, Download PNG, Download as delivered, View Gallery, Generate Another', same(K.lowerRow('D'), ['slicer', 'download-png', 'delivered', 'gallery', 'another']));
check('2j: E: Send to Slicer, View Gallery, Generate Another', same(K.lowerRow('E'), ['slicer', 'gallery', 'another']));
check('2k: nothing on a card twice', KINDS.every((k) => { const all = [...K.nextRow(k), ...K.lowerRow(k)]; return new Set(all).size === all.length; }));
check('2l: no kind offers Animate another action in this round', KINDS.every((k) => ![...K.nextRow(k), ...K.lowerRow(k)].includes('another-action')));
check('2m: the labels, today\'s and the ticket\'s', same(K.ACTION_LABELS, {
  animate: 'Animate this', edit: 'Edit', 'edit-frames': 'Edit frames', 'download-png': 'Download PNG', 'download-gif': 'Download GIF',
  slicer: 'Send to Slicer', delivered: 'Download as delivered', gallery: 'View Gallery', another: 'Generate Another',
  'download-for': 'Download for',
}));
check('2p: Download for is on D only', KINDS.filter((k) => [...K.nextRow(k), ...K.lowerRow(k)].includes('download-for')).join('') === 'D');
check('2n: "Face the other way, free" on A and B only', same(KINDS.filter((k) => K.canMirror(k)), ['A', 'B']));
check('2o: the words', K.NEXT_HEADING === 'Next' && K.MIRROR_LABEL === 'Face the other way, free' && K.MIRROR_UNDO_LABEL === 'Show as made'
  && K.MIRRORED_LEFT_LINE === 'Mirrored to face left, free. Your Gallery keeps it as made.');
check('2p: the mirror opens on its own only for a sprite asked to face left, on A or B', K.opensMirrored('A', 'left') && K.opensMirrored('B', 'left')
  && !K.opensMirrored('A', 'right') && !K.opensMirrored('A', 'three-quarter') && !K.opensMirrored('A', null) && !K.opensMirrored('C', 'left') && !K.opensMirrored('F', 'left'));

// ── 3. The phone order ──

const first = (o) => K.resultCardFirst({ narrow: true, hasResult: true, showForm: false, prepPending: false, ...o });
check('3a: under 1024 px, after a result, the card comes first', first({}) === true);
check('3b: from 1024 px up the order is today\'s', first({ narrow: false }) === false);
check('3c: back below the form once the form shows (Show form, Generate Another, a tab press)', first({ showForm: true }) === false);
check('3d: below the form while Auto-Prep waits', first({ prepPending: true }) === false);
check('3e: no result, no move', first({ hasResult: false }) === false);
check('3f: the blocks in order: tabs, form, card; or tabs, card, form when the card comes first', same(K.inPhoneOrder(false, ['tabs', 'form', 'card']), ['tabs', 'form', 'card'])
  && same(K.inPhoneOrder(true, ['tabs', 'form', 'card']), ['tabs', 'card', 'form']));

// ── 4. The store ──

const store = () => useSpriteStore.getState();
const INITIAL = useSpriteStore.getState();
check('4a: the result\'s style and mode start empty', INITIAL.resultStyle === null && INITIAL.resultMode === null);
store().setGeneratedImage('data:a', 'data:a');
store().setResultKind('pro-default', 'create');
check('4b: kept beside the card', store().resultStyle === 'pro-default' && store().resultMode === 'create');
store().saveEditedImage('data:edit');
store().showCardVersion('before');
store().showCardVersion('edited');
check('4c: an editor save and a version switch keep them', store().resultStyle === 'pro-default' && store().resultMode === 'create');
store().setWorkingImage('data:handed');
check('4d: a handoff keeps them', store().resultStyle === 'pro-default' && store().resultMode === 'create');
store().setGeneratedImage('data:b', 'data:b');
check('4e: a new card image clears them, so a card no job made is F', store().resultStyle === null && store().resultMode === null);
store().setResultKind('any_animation_idle', 'animate');
store().clearGeneratedImage();
check('4f: clearing the card clears them', store().resultStyle === null && store().resultMode === null);
useSpriteStore.setState(INITIAL, true);

// ── 5. Source pins ──

const card = read('src/components/sprites/GenerationResult.tsx');
const page = read('src/app/generate/page.tsx');
check('5a: the card picks its kind with resultKind from the kept style and mode and the loop',
  /import \{[^}]*\bresultKind\b[^}]*\} from '@\/lib\/resultKind';/.test(card)
  && card.includes('useSpriteStore((s) => s.resultStyle)') && card.includes('useSpriteStore((s) => s.resultMode)')
  && card.includes('const kind = resultKind(resultStyle, resultMode, playedSheetReady);'));
check('5b: Animate this waits for the picture shown (AUDIT g3-result-r1 L1), then writes the facing as shown and the subject (kept with the result in the store, REV-L1 of #123), then runs today\'s handoff',
  /const handleAnimateThis = useCallback\(\(\) => \{\s*if \(!actionUrl\) return;\s*setHandoff\(facingAsShown\(resultFacing, mirrored\), resultSubject\);\s*handleSendToAnimator\(\);\s*\}/.test(card));
check('5j: every button acts on the picture shown: Download PNG, Edit, Send to Slicer and Animate this take actionUrl, the mirrored picture while the mirror is on, and do nothing while it is being made (AUDIT g3-result-r1 L1)',
  // Project palette P3: nothing either while the snapped picture is being made.
  /const actionUrl = snapPending \? null : mirrored \? \(mirroredShown \?\? null\) : displayImageDataUrl;/.test(card)
  // Through saveCardPicture since the AI mark (specs/ai-mark.md).
  && /if \(!actionUrl \|\| sheetPreparing\) return;\s*void saveCardPicture\(actionUrl, `spritebrew_generated_/.test(card)
  && /const url = actionUrl;\s*if \(!url \|\| openingEditor\) return;/.test(card)
  && (card.match(/const handed = actionUrl;\s*if \(!handed\) return;\s*setWorkingImage\(handed\);/g) ?? []).length === 1
  // Send to Slicer also waits while it makes an edited loop's sheet, and
  // hands over actionUrl on both its roads (HQ 2026-12-10-031).
  && (card.match(/const handed = actionUrl;\s*if \(!handed \|\| slicerPreparing\) return;/g) ?? []).length === 1
  && (card.match(/setWorkingImage\(handed\);/g) ?? []).length === 3
  && !/if \(handed\) setWorkingImage/.test(card));
check('5c: the mirror is mirrorX, on this device: the card makes no network call and writes no Gallery',
  /import \{ mirrorX \} from '@\/lib\/mirrorImage';/.test(card) && /mirrorX\(/.test(card) && !/\bfetch\(/.test(card) && !card.includes('/api/'));
check('5d: no text under 12 px on the card, its frame strip included', !/text-\[(?:[0-9]|1[01])px\]/.test(card)
  && !/text-\[(?:[0-9]|1[01])px\]/.test(read('src/components/sprites/LoopFrameStrip.tsx')));
check('5k: the frame strip\'s buttons keep 44 px wherever the pointer is a finger, at any width',
  (() => { const strip = read('src/components/sprites/LoopFrameStrip.tsx');
    return strip.includes('const actionClass = `${TAP_TOUCH} inline-flex') && /className=\{`\$\{TAP_TOUCH\} inline-flex items-center justify-center px-2\.5 py-1 rounded text-xs font-mono cursor-pointer transition-colors\s*\$\{sequence\.pingPong/.test(strip); })());
check('5e: Send to Animator and Send to Editor stay only on today\'s card (F)', (card.match(/^\s*Send to Animator$/gm) ?? []).length === 1
  && (card.match(/^\s*Send to Editor$/gm) ?? []).length === 1);
check('5f: the page keeps the style and mode at handleGenerated, before its first await',
  /const isAnimate = style\.startsWith\('any_animation_'\);[\s\S]*?setResultKind\(style, isAnimate \? 'animate' : 'create'\);[\s\S]*?await addToHistory\(/.test(page)
  && page.includes('const setResultKind = useSpriteStore((s) => s.setResultKind);'));
check('5g: the page orders the card by resultCardFirst, as a keyed sibling of the form',
  /resultCardFirst\(\{/.test(page) && /key="result"/.test(page) && /key="tabs"/.test(page) && /key="panel"/.test(page));
check('5l: after a new result, under 1024 px, <main> goes to the top; an editor save or a handoff (the same result) moves nothing (AUDIT g3-result-r1 L2)',
  page.includes('const resultKey = useSpriteStore((s) => s.originalGeneratedImageDataUrl ?? s.generatedImageDataUrl);')
  && /useEffect\(\(\) => \{\s*const isNew = resultKey !== null && resultKey !== prevResultKey\.current;\s*prevResultKey\.current = resultKey;\s*if \(isNew && narrow\) document\.querySelector\('main'\)\?\.scrollTo\(\{ top: 0 \}\);\s*\}, \[resultKey, narrow\]\);/.test(page)
  && page.includes('const prevResultKey = useRef(resultKey);'));
check('5h: the Create Sprite tip names Animate this', same(T.tipsFor('create', null).tips.slice(-1), ['Actions come later: use Animate this on your sprite.']));
const dashes = (f) => read(f).split(DASH).length - 1;
check('5i: no em dash in the new files or the changed lines; older comments keep theirs (the card 11, the page 4 of its 6, the store 4)',
  ['src/lib/resultKind.ts', 'scripts/result-card-test.mjs', 'src/lib/generateTabs.ts', 'src/lib/motionWords.ts', 'src/hooks/useBelowLg.ts'].every((f) => dashes(f) === 0)
  && dashes('src/components/sprites/GenerationResult.tsx') === 11 && dashes('src/app/generate/page.tsx') === 4 && dashes('src/stores/spriteStore.ts') === 4);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
