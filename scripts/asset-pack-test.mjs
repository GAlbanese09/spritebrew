// The asset pack builder, the pure part (DESIGN design/tickets/asset-pack.md,
// draft 2, section 9's tests in words; HQ 2026-12-29-071 item 6, -083).
// Made-up names only. Run: node scripts/asset-pack-test.mjs
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.asset-pack-test');
await build({ entryPoints: { ap: path.join(ROOT, 'src/lib/assetPack.ts') }, bundle: true, format: 'esm', platform: 'node', outdir: OUT, outExtension: { '.js': '.mjs' }, logLevel: 'silent', tsconfig: path.join(ROOT, 'tsconfig.json') });
const A = await import(pathToFileURL(path.join(OUT, 'ap.mjs')).href);
let failed = 0;
function check(name, ok, note) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || note === undefined ? '' : ` (${JSON.stringify(note).slice(0, 500)})`}`);
  if (!ok) failed++;
}
const FIXED = 'Not for training AI: you may not use these sprites to train, fine-tune,\nevaluate or improve any AI or machine-learning model, or put them in a\ndataset for that.';

// ── Test 3: names from prompts.
check('3a: the prompt\'s first three words, then the action', A.defaultSpriteName('Armored knight with a blue cape', 'walk') === 'armored-knight-with-walk' && A.defaultSpriteName('Slime, green and wobbly', 'idle') === 'slime-green-and-idle' && A.defaultSpriteName('A tree') === 'a-tree');
check('3b: actions with underscores, accents and symbols come out plain', A.defaultSpriteName('Café sign!!', 'custom_action') === 'cafe-sign-custom-action' && A.defaultSpriteName('   ') === 'sprite');
check('3c: duplicates get "-2", "-3" in order; an edited name is used as typed, hyphenated', JSON.stringify(A.uniqueNames(['slime-idle', 'slime-idle', 'Slime Idle', 'My Hero!'])) === JSON.stringify(['slime-idle', 'slime-idle-2', 'slime-idle-3', 'my-hero']));
check('3d: an empty name becomes "sprite"; a long one is cut at 60 without a trailing hyphen', JSON.stringify(A.uniqueNames(['', '!!!'])) === JSON.stringify(['sprite', 'sprite-2']) && A.hyphenate('a'.repeat(59) + ' b').length <= 60 && !A.hyphenate('a'.repeat(59) + ' b').endsWith('-'));
check('3e: the zip\'s name from the pack name', A.packSlug('My Pixel Pack') === 'my-pixel-pack' && A.packSlug('') === 'my-pixel-pack');

// ── Test 2 and 2b: the licenses.
for (const c of ['any', 'credit', 'own']) {
  check(`2b ${c}: LICENSE.txt holds the fixed line word for word`, A.licenseText(c, 'Pack', 'Ana').includes(FIXED) && A.NO_TRAINING_LINE === FIXED);
}
check('1b: "Free for any project" word for word', A.licenseText('any', 'My pixel pack', 'Ana') === `My pixel pack by Ana\n\nYou may use, change and share these sprites for any project, free,\nincluding in commercial games. Credit is welcome but not required.\n\n${FIXED}\n\nThe sprites are provided as they are, with no warranty.\n`);
check('2c: "Free with credit" names who to credit', A.licenseText('credit', 'P', 'Pixel Pals').includes('if you credit Pixel Pals wherever your\nproject lists its credits.'));
check('2d: "I\'ll write my own" leaves the place for the terms and says why the line stays', /\[Write your terms for these sprites here before you publish\.\]/.test(A.licenseText('own', 'P')) && A.licenseText('own', 'P').endsWith('models, do not allow AI training on them.\n') && A.licenseText('own', 'P').startsWith('P\n'));
check('2e: no Creative Commons anywhere, and no term of art', ['any', 'credit', 'own'].every((c) => !/creative commons|CC0|CC BY|royalty-free|perpetual/i.test(A.licenseText(c, 'P', 'N'))));
check('2f: Download is held with no license or the rights box unticked', !A.canDownload(null, true, 3) && !A.canDownload('any', false, 3) && A.canDownload('any', true, 3) && A.canDownload('own', true, 1));
check('2g: "Free with credit" with no name is held, and has its line', !A.canDownload('credit', true, 3, '') && !A.canDownload('credit', true, 3, '  ') && A.canDownload('credit', true, 3, 'Ana') && A.CREDIT_NEEDS_NAME === 'Add your name or studio above for the credit line.');
check('5: at most 60 sprites; none is nothing to pack', A.PACK_MAX === 60 && !A.canDownload('any', true, 61) && A.canDownload('any', true, 60) && !A.canDownload('any', true, 0) && A.PACK_WORDS.atCap(60) === '60 chosen · the most is 60');

// ── Tests 1 and 4: the zip.
const sprites = [
  { name: 'armored-knight-walk', columns: 4, rows: 1, frameWidth: 64, frameHeight: 64, animated: true },
  { name: 'slime-idle', columns: 4, rows: 2, frameWidth: 64, frameHeight: 64, animated: true },
  { name: 'oak-tree', columns: 1, rows: 1, frameWidth: 128, frameHeight: 128, animated: false },
];
check('1a: the zip: the sheets, a GIF per animation, the cover, the license, the AI note, the README, in that order', JSON.stringify(A.zipFiles({ packName: 'My pixel pack', sprites, aiNote: true })) === JSON.stringify(['my-pixel-pack/sprites/armored-knight-walk.png', 'my-pixel-pack/sprites/armored-knight-walk.gif', 'my-pixel-pack/sprites/slime-idle.png', 'my-pixel-pack/sprites/slime-idle.gif', 'my-pixel-pack/sprites/oak-tree.png', 'my-pixel-pack/my-pixel-pack_cover.png', 'my-pixel-pack/LICENSE.txt', 'my-pixel-pack/ai_disclosure.txt', 'my-pixel-pack/README.txt']));
check('4: the AI note off: no ai_disclosure.txt', !A.zipFiles({ packName: 'P', sprites, aiNote: false }).some((f) => f.endsWith('ai_disclosure.txt')));
const readme = A.readmeText({ packName: 'My pixel pack', sprites, aiNote: true });
check('1c: README lists each sheet\'s layout and frame size, and the one line', readme.includes('- sprites/slime-idle.png: 4 × 2, frames 64 × 64') && readme.includes('- sprites/oak-tree.png: 1 × 1, frames 128 × 128') && readme.includes('Made with SpriteBrew (spritebrew.com).'));
check('1d: the line after the download', A.PACK_WORDS.done('my-pixel-pack.zip', 12, true) === 'Downloaded my-pixel-pack.zip: 12 sprites, a cover, a license and an AI note.' && A.PACK_WORDS.done('p.zip', 1, false) === 'Downloaded p.zip: 1 sprite, a cover and a license.');
const note = A.aiNoteText([...Array(4)].map(() => ({ fromPicture: true })).concat([...Array(8)].map(() => ({ fromPicture: false }))));
// DESIGN 2026-12-29-259, item 1 (REV-AP-L2): what we know, and what we do not.
check('1e: the AI note, DESIGN\'s words with the pack\'s counts', note === [
  'About the AI in this pack', '',
  'All 12 sprites in this pack were made with AI in SpriteBrew, using',
  "Retro Diffusion's image models.", '',
  '4 were animated from a picture supplied by the person who made this',
  'pack. SpriteBrew does not know how that picture was made.', '',
  '8 were made from a written description, and may also have used a',
  'reference picture that person supplied.', '',
  'The files are as SpriteBrew made them. If anyone changed them after',
  'this pack was downloaded, this note does not show it.', '',
  'This note states facts SpriteBrew recorded. It is not legal advice.', '',
].join('\n'), note);
{
  const none = A.aiNoteText([{ fromPicture: false }, { fromPicture: false }]);
  const all = A.aiNoteText([{ fromPicture: true }, { fromPicture: true }, { fromPicture: true }]);
  check('13a: a line with a zero count is dropped', !/animated from a picture/.test(none) && /2 were made from a written description/.test(none) && !/written description/.test(all) && /3 were animated from a picture/.test(all));
  const one = A.aiNoteText([{ fromPicture: true }]);
  check('13b: one sprite reads in the singular', one.includes('The sprite in this pack was made with AI in SpriteBrew, using') && one.includes('1 was animated from a picture supplied by the person who made this'), one);
  const sixty = A.aiNoteText([...Array(60)].map((_, k) => ({ fromPicture: k % 2 === 0 })));
  check('13c: never "drawn by hand" in any form, and every line under 76 characters', [note, none, all, one, sixty].every((x) => !/by hand|hand-drawn|hand drawn/i.test(x) && x.split('\n').every((l) => l.length < 76)));
  const sp = [{ name: 'a', columns: 1, rows: 1, animated: false }, { name: 'b', columns: 4, rows: 1, frameWidth: 32, frameHeight: 32, animated: true, fromPicture: true }];
  check('13d: the page text adds "Some were animated from the maker\'s own pictures." only when some were', A.pageText({ packName: 'P', sprites: sp, choice: 'any' }).includes("Every sprite in this pack is AI-generated. Some were animated from the maker's own pictures.") && !A.pageText({ packName: 'P', sprites: [sp[0]], choice: 'any' }).includes('Some were animated'));
}
check('1f: the note never uses the spec\'s barred words (6.4)', A.NEVER_WORDS.every((w) => !new RegExp(`\\b${w}\\b`, 'i').test(note.replace('not legal advice', ''))) && !/\blegal\b/i.test(note.replace(/not legal advice/i, '')));

// ── Test 7: the page text.
const t = A.pageText({ packName: 'My pixel pack', sprites, choice: 'credit', name: 'Ana' });
check('7a: counts, kinds, GIFs and the sizes the Gallery knows', t.includes('3 pixel art sprites: 2 animations and 1 still. Sheets are PNG, with a GIF preview for each animation. Frame sizes: 64 × 64 and 128 × 128.'), t);
check('7b: the license line matches the choice; "Every sprite in this pack is AI-generated."', t.endsWith('License: free with credit to Ana. Not for training AI.') && t.includes('Every sprite in this pack is AI-generated.') && A.pageText({ packName: 'P', sprites, choice: 'any' }).endsWith('License: free for any project. Not for training AI.') && A.pageText({ packName: 'P', sprites, choice: 'own' }).endsWith('License: see LICENSE.txt. Not for training AI.'));
const unknown = A.pageText({ packName: 'P', sprites: [{ name: 'x', columns: 4, rows: 1, animated: true }, sprites[2]], choice: 'any' });
check('7c: no frame-size sentence when any size is unknown, never a guess', !/Frame size/.test(unknown), unknown);
check('7d: stills only: no GIF sentence and no kinds', A.pageText({ packName: 'P', sprites: [sprites[2]], choice: 'any' }).includes('1 pixel art sprite. Sheets are PNG. Frame size: 128 × 128.'));
check('7d2: animations only: no kinds, the GIF sentence', A.pageText({ packName: 'P', sprites: sprites.slice(0, 2), choice: 'any' }).includes('2 pixel art sprites. Sheets are PNG, with a GIF preview for each animation. Frame size: 64 × 64.'));
check('7e: no claims', !/high quality|game-ready|perfect for/i.test(t));

// ── Test 6: the cover.
const many = Array.from({ length: 15 }, (_, i) => ({ w: 32 + (i % 3) * 32, h: 32 + (i % 2) * 32 }));
const cov = A.coverLayout(many);
check('6a: at most 12 sprites on the cover', cov.cells.length === 12 && cov.columns * cov.rows >= 12);
check('6b: whole-number scales only, at least 1', cov.cells.every((c) => Number.isInteger(c.scale) && c.scale >= 1 && c.w === many[cov.cells.indexOf(c)].w * c.scale));
check('6c: each sprite inside its cell and the cover, centred', cov.cells.every((c, i) => { const cw = Math.floor(630 / cov.columns), ch = Math.floor(500 / cov.rows); const col = i % cov.columns, row = Math.floor(i / cov.columns); return c.x >= col * cw && c.y >= row * ch && c.x + c.w <= (col + 1) * cw && c.y + c.h <= (row + 1) * ch && Math.abs((c.x - col * cw) - ((col + 1) * cw - c.x - c.w)) <= 1; }));
check('6d: one sprite fills the cover as far as whole numbers go', (() => { const one = A.coverLayout([{ w: 64, h: 64 }]); return one.columns === 1 && one.cells[0].scale === 7 && one.cells[0].w === 448; })());
check('6e: 630 × 500 and nothing on an empty pack', A.COVER_W === 630 && A.COVER_H === 500 && A.coverLayout([]).cells.length === 0);

// ── The cover's pixels and the zip's entries (sections 5 and 7).
{
  const red = { w: 2, h: 2, data: new Uint8ClampedArray([255,0,0,255, 255,0,0,255, 255,0,0,255, 0,0,0,0]) };
  const px = A.coverPixels([red]);
  const cell = A.coverLayout([{ w: 2, h: 2 }]).cells[0];
  const at = (x, y) => Array.from(px.slice((y * 630 + x) * 4, (y * 630 + x) * 4 + 4)).join(',');
  check('6f: the cover is 630 × 500, opaque, dark ground, the frame scaled whole and centred; a clear pixel shows the ground', px.length === 630 * 500 * 4 && at(0, 0) === '24,22,20,255' && at(cell.x, cell.y) === '255,0,0,255' && at(cell.x + cell.w - 1, cell.y + cell.h - 1) === '24,22,20,255' && at(cell.x + cell.scale, cell.y) === '255,0,0,255', { cell, a: at(cell.x, cell.y) });
  check('6g: no pixel of the cover is anything but the ground or the frame\'s red (no text)', (() => { for (let i = 0; i < px.length; i += 4) { const k = `${px[i]},${px[i + 1]},${px[i + 2]}`; if (k !== '24,22,20' && k !== '255,0,0') return false; } return true; })());
  const png = new Uint8Array([137, 80, 78, 71]);
  const e = A.packEntries({ packName: 'My pixel pack', name: 'Ana', choice: 'any', aiNote: false, cover: png, sprites: [{ ...sprites[0], png, gif: new Uint8Array([71, 73, 70]) }, { ...sprites[2], png }] });
  check('1g: the entries in the zip\'s order, the license text A, no AI note when it is off', JSON.stringify(e.map((x) => x.path)) === JSON.stringify(['my-pixel-pack/sprites/armored-knight-walk.png', 'my-pixel-pack/sprites/armored-knight-walk.gif', 'my-pixel-pack/sprites/oak-tree.png', 'my-pixel-pack/my-pixel-pack_cover.png', 'my-pixel-pack/LICENSE.txt', 'my-pixel-pack/README.txt']) && e[4].data === A.licenseText('any', 'My pixel pack', 'Ana'));
  check('1h: the entries match zipFiles for the same pack', JSON.stringify(A.packEntries({ packName: 'P', choice: 'own', aiNote: true, cover: png, sprites: sprites.map((s) => ({ ...s, png, gif: s.animated ? png : undefined })) }).map((x) => x.path)) === JSON.stringify(A.zipFiles({ packName: 'P', sprites, aiNote: true })));
}

// ── Step 1 of the flow, choosing on the Gallery (read from the page; a browser check comes with the pack page).
{
  const g = fs.existsSync(path.join(ROOT, 'src/app/gallery/page.tsx')) ? fs.readFileSync(path.join(ROOT, 'src/app/gallery/page.tsx'), 'utf8') : '';
  if (g.includes('PACK_WORDS')) {
    check('10a: "Make an asset pack" in the header, not shown with nothing to pack or while choosing', /\{entries\.length > 0 && !choosing && \(\s*<Button variant="secondary" onClick=\{\(\) => setChoosing\(true\)\} data-make-pack=""/.test(g) && /\{PACK_WORDS\.galleryButton\}/.test(g));
    check('10b: each card a checkbox named "Add {first words} to the pack"; past 60 the others disable; its own buttons step back', /aria-label=\{PACK_WORDS\.checkbox\(entry\.prompt\.trim\(\)\.split\(\/\\s\+\/\)\.slice\(0, 4\)\.join\(' '\)\)\}/.test(g) && /disabled: !chosen\.includes\(entry\.jobId\) && chosen\.length >= PACK_MAX/.test(g) && /<div inert=\{!!choose\}/.test(g));
    check('10c: the bar: "{n} chosen", at the cap "{n} chosen · the most is 60", then Make pack and Cancel; the choice is by job, so a filter keeps it', /\{chosen\.length >= PACK_MAX \? PACK_WORDS\.atCap\(chosen\.length\) : PACK_WORDS\.chosen\(chosen\.length\)\}/.test(g) && /c\.length >= PACK_MAX \? c : \[\.\.\.c, jobId\]/.test(g) && /\{PACK_WORDS\.makePack\}/.test(g) && /\{PACK_WORDS\.cancel\}/.test(g));
  }
}

// ── Step 2 of the flow, the pack page (read from the component; the browser check is BUILD-2's live probe).
{
  const f = path.join(ROOT, 'src/components/gallery/AssetPackPanel.tsx');
  const c = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
  if (c) {
    const g = fs.readFileSync(path.join(ROOT, 'src/app/gallery/page.tsx'), 'utf8');
    check('11a: Download pack only with a license, the rights box, a sprite and, for credit, a name; and once the sheets are read', /const allowed = canDownload\(choice, rights, items\.length, author\) && ready && !busy;/.test(c) && /disabled=\{!allowed\}/.test(c));
    check('11b: no license picked to start; the AI note on to start', /useState<LicenseChoice \| null>\(null\)/.test(c) && /const \[aiNote, setAiNote\] = useState\(true\);/.test(c));
    check('11c: the zip is built in the browser; the only read is each chosen sheet the Gallery already holds', (c.match(/fetch\(/g) || []).length === 1 && /await fetch\(it\.url\)/.test(c) && /new JSZip\(\)/.test(c) && /packEntries\(\{ packName, name: author, choice, aiNote, sprites: withBytes, cover: /.test(c));
    check('11d: a GIF for each animation at scale 1 and the Gallery\'s speed; first frames for the cover', /encodeGif\(frames, \{ scale: 1, fps: GALLERY_FPS \}\)/.test(c) && /coverPixels\(firsts\)/.test(c));
    check('11e: the name or studio kept in this browser only', /const AUTHOR_KEY = 'spritebrew_pack_author';/.test(c) && /window\.localStorage\.setItem\(AUTHOR_KEY, author\)/.test(c));
    check('11f: Make pack opens the page with the cleaned sheet for an animation, the picture for a still', /disabled=\{chosen\.length === 0\}/.test(g) && /entry\.mode === 'animate' \? await cleanedUrl\(id\) : imageUrls\[id\]/.test(g) && /<AssetPackPanel/.test(g));
    check('11g: after the download, the line and the Gallery as it was', /onDone=\{\(line\) => \{ setPackItems\(null\); stopChoosing\(\); setPackLine\(line\); \}\}/.test(g) && /onDone\(PACK_WORDS\.done\(file, items\.length, aiNote\)\)/.test(c));
  }
}

// ── REV 2026-12-29-240: REV-AP-M1 (an animation whose frames are not known is never a still with a made-up size),
// REV-AP-L1 (the Gallery is inert while the pack page is open), and the two nits.
{
  const known = { name: 'walk', columns: 4, rows: 4, frameWidth: 64, frameHeight: 64, animated: true };
  const unknown = { name: 'wave', animated: true, framesKnown: false };
  const still = { name: 'chest', columns: 1, rows: 1, frameWidth: 32, frameHeight: 32, animated: false };
  const rd = A.readmeText({ packName: 'P', sprites: [known, unknown, still], aiNote: false });
  check('12a: README gives a sheet\'s layout only when it is known; an animation of unknown frames gets no "1 × 1" and no GIF line', rd.includes('- sprites/walk.png: 4 × 4, frames 64 × 64') && rd.includes('- sprites/wave.png\n') && !rd.includes('wave.png: 1 × 1') && !rd.includes('wave.gif') && rd.includes('- sprites/walk.gif'), rd);
  const pt = A.pageText({ packName: 'P', sprites: [known, unknown, still], choice: 'any' });
  check('12b: the page text still counts it as an animation, gives no frame size, and drops "a GIF for each animation" when one has none', pt.includes('3 pixel art sprites: 2 animations and 1 still. Sheets are PNG.') && !/Frame size/.test(pt), pt);
  const pt2 = A.pageText({ packName: 'P', sprites: [known, still], choice: 'any' });
  check('12c: with every animation\'s frames known, as before', pt2.includes('Sheets are PNG, with a GIF preview for each animation. Frame sizes: 64 × 64 and 32 × 32.'), pt2);
  check('12d: the zip lists no GIF for an animation without one', JSON.stringify(A.zipFiles({ packName: 'P', sprites: [known, unknown], aiNote: false })) === JSON.stringify(['p/sprites/walk.png', 'p/sprites/walk.gif', 'p/sprites/wave.png', 'p/p_cover.png', 'p/LICENSE.txt', 'p/README.txt']));
  check('12e: a chosen sprite that could not be read is named (DESIGN 2026-12-29-259, item 2)', A.PACK_WORDS.missing(['armored-knight-walk']) === '1 chosen sprite could not be read, so it is left out: armored-knight-walk.' && A.PACK_WORDS.missing(['armored-knight-walk', 'slime-idle', 'wizard-cast']) === '3 chosen sprites could not be read, so they are left out: armored-knight-walk, slime-idle, wizard-cast.' && A.PACK_WORDS.noneRead === 'None of the chosen sprites could be read, so there is nothing to pack.');
  const f = path.join(ROOT, 'src/components/gallery/AssetPackPanel.tsx');
  if (fs.existsSync(f)) {
    const c = fs.readFileSync(f, 'utf8');
    const g = fs.readFileSync(path.join(ROOT, 'src/app/gallery/page.tsx'), 'utf8');
    check('12f: the kind is the Gallery\'s own (entryKind), so an Animate from Text sheet is read as an animation', /const kind = entryKind\(item\.entry\);/.test(c) && /kind === 'animate' \? animateSheetFrameSize\(/.test(c) && !/item\.entry\.mode === 'animate'/.test(c));
    check('12g: an animation whose frames are not found keeps no layout and no size, and gets no GIF', /if \(kind === 'animate' && !size\) return \{ img, unknown: true/.test(c) || /unknown: kind === 'animate' && !size/.test(c));
    check('12h: the page sits on the page\'s body through a portal, with everything else inert while it is open', /createPortal\(/.test(c) && /setAttribute\('inert', ''\)/.test(c) && /removeAttribute\('inert'\)/.test(c));
    check('12i: "Back to Gallery" waits while the zip builds', /disabled=\{busy\} onClick=\{onClose\}/.test(c));
    check('12j: the choice counts only sprites still in the Gallery; the cap is checked on those', /const chosen = useMemo\(\(\) => \{ const live = new Set\(entries\.map\(\(e\) => e\.jobId\)\); return chosenIds\.filter\(\(id\) => live\.has\(id\)\); \}, \[chosenIds, entries\]\);/.test(g) && /const c = all\.filter\(\(x\) => live\.has\(x\)\);/.test(g));
    check('12k: sprites that could not be read are named on the pack page; with none read, the page says so and Download stays held', /missing=\{packMissing\}/.test(g) && /\{packItems !== null && \(/.test(g) && /\{missing\.length > 0 && <p[^>]*data-pack-missing=""[^>]*>\{chosen\.length === 0 \? PACK_WORDS\.noneRead : PACK_WORDS\.missing\(missing\)\}<\/p>\}/.test(c) && /const allowed = canDownload\(choice, rights, items\.length, author\)/.test(c));
    check('13e: the AI note and its Copy note use the sprites\' kinds: Animate My Character is from a picture', /aiNoteText\(sprites\)/.test(c) && /fromPicture: it\.entry\.mode === 'animate'/.test(c));
  }
}

// ── Words and no em dash.
check('8: DESIGN\'s words', A.PACK_WORDS.rights === 'I have the right to share every picture in this pack, including any I uploaded.' && A.PACK_WORDS.notAdvice === 'SpriteBrew does not give legal advice, and makes no promise that these sprites are unique or free of anyone else\'s rights.' && A.PACK_WORDS.licenses.own.label === 'I\'ll write my own' && A.PACK_WORDS.download === 'Download pack (.zip)');
for (const f of ['src/lib/assetPack.ts', 'scripts/asset-pack-test.mjs', 'src/components/gallery/AssetPackPanel.tsx']) check(`9: no em dash in ${f}`, !fs.readFileSync(path.join(ROOT, f), 'utf8').includes(String.fromCharCode(0x2014)));
console.log(failed === 0 ? 'all passed' : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
