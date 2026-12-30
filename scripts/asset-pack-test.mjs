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
check('1b: "Free for any project" word for word (HQ 2026-12-30-028 item 3: keep this file with them)', A.licenseText('any', 'My pixel pack', 'Ana') === `My pixel pack by Ana\n\nYou may use, change and share these sprites for any project, free,\nincluding in commercial games. Credit is welcome but not required.\n\nIf you share them, keep this file with them.\n\n${FIXED}\n\nThe sprites are provided as they are, with no warranty.\n`);
check('2c2: HQ -028 item 3: "Free with credit" asks the same, just before the training line; "I\'ll write my own" does not', A.licenseText('credit', 'P', 'Pixel Pals').includes(`project lists its credits.\n\nIf you share them, keep this file with them.\n\n${FIXED}`) && !A.licenseText('own', 'P').includes('keep this file'));
check('2c: "Free with credit" names who to credit', A.licenseText('credit', 'P', 'Pixel Pals').includes('if you credit Pixel Pals wherever your\nproject lists its credits.'));
check('2d: "I\'ll write my own" leaves the place for the terms and says why the line stays', /\[Write your terms for these sprites here before you publish\.\]/.test(A.licenseText('own', 'P')) && A.licenseText('own', 'P').endsWith(`${FIXED}\n\nThis last line stays whatever your terms say: these sprites were made\nwith SpriteBrew, whose terms do not allow AI training on them.\n`) && A.licenseText('own', 'P').startsWith('P\n'));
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
check('1e: the AI note, DESIGN\'s words with the pack\'s counts (DESIGN -341)', note.replace(/\n(?!\n)/g, ' ').split('\n').map((x) => x.trim()).filter(Boolean).join('|') === [
  'About the AI in this pack',
  'All 12 sprites in this pack were made with AI in SpriteBrew.',
  '4 were animated from pictures supplied by the person who made this pack. SpriteBrew does not know how those pictures were made.',
  '8 were made from written descriptions, and may also have used reference pictures supplied by the person who made this pack.',
  'The files are as SpriteBrew made them. If anyone changed them after this pack was downloaded, this note does not show it.',
  'This note states facts SpriteBrew recorded. It is not legal advice.',
].join('|'), note);
{
  const none = A.aiNoteText([{ fromPicture: false }, { fromPicture: false }]);
  const all = A.aiNoteText([{ fromPicture: true }, { fromPicture: true }, { fromPicture: true }]);
  // DESIGN 2026-12-29-341, approved in HQ -345: every row of the table, word for word (each paragraph read whole).
  const paras = (t) => t.split('\n\n').map((x) => x.replace(/\n/g, ' ').trim()).filter(Boolean);
  const kinds = (a, c) => [...Array(a)].map(() => ({ fromPicture: true })).concat([...Array(c)].map(() => ({ fromPicture: false })));
  const rows = [
    [1, 0, 'The sprite in this pack was made with AI in SpriteBrew.', 'It was animated from a picture supplied by the person who made this pack. SpriteBrew does not know how that picture was made.', null],
    [2, 0, 'Both sprites in this pack were made with AI in SpriteBrew.', 'Both were animated from pictures supplied by the person who made this pack. SpriteBrew does not know how those pictures were made.', null],
    [3, 0, 'All 3 sprites in this pack were made with AI in SpriteBrew.', 'All of them were animated from pictures supplied by the person who made this pack. SpriteBrew does not know how those pictures were made.', null],
    [0, 1, null, null, 'It was made from a written description, and may also have used a reference picture supplied by the person who made this pack.'],
    [0, 2, null, null, 'Both were made from written descriptions, and may also have used reference pictures supplied by the person who made this pack.'],
    [0, 5, null, null, 'All of them were made from written descriptions, and may also have used reference pictures supplied by the person who made this pack.'],
    [1, 4, null, '1 was animated from a picture supplied by the person who made this pack. SpriteBrew does not know how that picture was made.', '4 were made from written descriptions, and may also have used reference pictures supplied by the person who made this pack.'],
    [3, 1, null, '3 were animated from pictures supplied by the person who made this pack. SpriteBrew does not know how those pictures were made.', '1 was made from a written description, and may also have used a reference picture supplied by the person who made this pack.'],
  ];
  const badRows = [];
  for (const [a, c, l1, l2, l3] of rows) {
    const ps = paras(A.aiNoteText(kinds(a, c)));
    const want = ['About the AI in this pack', l1 ?? ps[1], ...(l2 ? [l2] : []), ...(l3 ? [l3] : []), 'The files are as SpriteBrew made them. If anyone changed them after this pack was downloaded, this note does not show it.', 'This note states facts SpriteBrew recorded. It is not legal advice.'];
    if (JSON.stringify(ps) !== JSON.stringify(want)) badRows.push({ a, c, ps });
  }
  check('13a: the note by count: every row of DESIGN\'s table, a zero count dropped, "the person who made this pack" in full in every line', badRows.length === 0, badRows);
  const pt = (a, n) => A.pageText({ packName: 'P', sprites: kinds(a, n - a).map((k, i) => ({ name: `s${i}`, columns: 1, rows: 1, animated: false, ...k })), choice: 'any' });
  const sent = [[1, 1, "The sprite in this pack is AI-generated. It was animated from the maker's own picture."], [0, 1, 'The sprite in this pack is AI-generated.'], [2, 2, "Both sprites in this pack are AI-generated. They were animated from the maker's own pictures."], [1, 2, "Both sprites in this pack are AI-generated. One was animated from the maker's own picture."], [5, 5, "Every sprite in this pack is AI-generated. They were animated from the maker's own pictures."], [2, 5, "Every sprite in this pack is AI-generated. Some were animated from the maker's own pictures."], [0, 5, 'Every sprite in this pack is AI-generated.']];
  const badSent = sent.filter(([a, n, w]) => !pt(a, n).includes(`(spritebrew.com). ${w}\n`) && !pt(a, n).endsWith(`(spritebrew.com). ${w}`));
  check('13b: the page text\'s AI sentences by count: "Some" only when it is some (AUDIT S4AP-L5)', badSent.length === 0, badSent.map(([a, n]) => pt(a, n)));
  const sixty = A.aiNoteText([...Array(60)].map((_, k) => ({ fromPicture: k % 2 === 0 })));
  const one = A.aiNoteText([{ fromPicture: true }]);
  const allCounts = [];
  for (let n = 1; n <= 60; n++) for (const a of [0, 1, Math.floor(n / 2), n - 1, n]) if (a >= 0 && a <= n) allCounts.push(A.aiNoteText(kinds(a, n - a)));
  check('13c: never "drawn by hand" in any form, and every line under 76 characters, at every mix up to 60', [note, none, all, one, sixty, ...allCounts].every((x) => !/by hand|hand-drawn|hand drawn/i.test(x) && x.split('\n').every((l) => l.length < 76)));
  const sweep = [];
  for (let n = 1; n <= 60; n++) for (const a of new Set([0, 1, Math.floor(n / 2), n - 1, n])) if (a >= 0 && a <= n) sweep.push([a, n]);
  const badSweep = sweep.filter(([a, n]) => { const t = pt(a, n); return !t.includes(`(spritebrew.com). ${A.aiSentences(n, a)}`) || /by hand|hand-drawn|hand drawn/i.test(t) || ((a === 0 || a === n) && /\bSome\b/.test(t)); });
  check('13d: the page text at every mix up to 60: its AI sentences are aiSentences(n, a), never "by hand", and never "Some" when none or all came from pictures', badSweep.length === 0, badSweep.slice(0, 3).map(([a, n]) => [a, n, A.aiSentences(n, a)]));
}
check('1f: the note never uses the spec\'s barred words (6.4)', A.NEVER_WORDS.every((w) => !new RegExp(`\\b${w}\\b`, 'i').test(note.replace('not legal advice', ''))) && !/\blegal\b/i.test(note.replace(/not legal advice/i, '')));

// ── Test 7: the page text.
const t = A.pageText({ packName: 'My pixel pack', sprites, choice: 'credit', name: 'Ana' });
check('7a: counts, kinds, GIFs and the sizes the Gallery knows', t.includes('3 pixel art sprites: 2 animations and 1 still. Sheets are PNG, with a GIF preview for each animation. Frame sizes: 64 × 64 and 128 × 128.'), t);
check('7b: the license line matches the choice; "Every sprite in this pack is AI-generated."', t.endsWith('License: free with credit to Ana. Not for training AI.') && t.includes('Every sprite in this pack is AI-generated.') && A.pageText({ packName: 'P', sprites, choice: 'any' }).endsWith('License: free for any project. Not for training AI.') && A.pageText({ packName: 'P', sprites, choice: 'own' }).endsWith('License: see LICENSE.txt. Not for training AI.'));
check('7b2: HQ -028 item 2: the page text says "Made with AI in SpriteBrew (spritebrew.com)." and the AI sentences, in one paragraph', t.includes('\n\nMade with AI in SpriteBrew (spritebrew.com). Every sprite in this pack is AI-generated.\n\n'), t);
{
  // HQ -028 items 1 and 2 (rule 2026-11-18-012): nothing a pack carries names the AI provider.
  const every = ['any', 'credit', 'own'].map((c) => A.licenseText(c, 'P', 'N'))
    .concat(['any', 'credit', 'own', null].map((c) => A.pageText({ packName: 'P', sprites, choice: c, name: 'N' })))
    .concat([A.readmeText({ packName: 'P', sprites, aiNote: true }), A.aiNoteText([{ fromPicture: true }, { fromPicture: false }]), A.aiNoteText([{ fromPicture: false }])]);
  check('7b3: no pack text names Retro Diffusion or "the company behind its AI"', every.every((x) => !/retro diffusion|company behind/i.test(x)));
}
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
    check('10a: "Make an asset pack" in the header, not shown with nothing to pack or while choosing', /\{entries\.length > 0 && !choosing && \(\s*<Button variant="secondary" onClick=\{\(\) => \{ setChoosing\(true\); refocus\('\[data-pack-pick\]'\); \}\} data-make-pack=""/.test(g) && /\{PACK_WORDS\.galleryButton\}/.test(g));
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
    check('11d: a GIF for each animation at scale 1 and the Gallery\'s speed; first frames for the cover', /encodeGif\(frames, \{ scale: 1, fps: GALLERY_FPS \}\)/.test(c) && /coverPixels\(coverIds\.map\(\(id\) => reads\.get\(id\)!\.first\)\)/.test(c));
    check('11e: the name or studio kept in this browser only', /const AUTHOR_KEY = 'spritebrew_pack_author';/.test(c) && /window\.localStorage\.setItem\(AUTHOR_KEY, author\)/.test(c));
    check('11f: Make pack opens the page with the cleaned sheet for an animation, the picture for a still', /disabled=\{chosen\.length === 0\}/.test(g) && /entry\.mode === 'animate' \? await cleanedUrl\(id\) : imageUrls\[id\]/.test(g) && /<AssetPackPanel/.test(g));
    check('11g: after the download, the line and the Gallery as it was', /onDone=\{\(line\) => \{ setPackItems\(null\); stopChoosing\(\); setPackLine\(line\); refocus\('\[data-make-pack\]'\); \}\}/.test(g) && /onDone\(PACK_WORDS\.done\(file, items\.length, aiNote\)\)/.test(c));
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
    check('12k: sprites that could not be read are named on the pack page; with none read, the page says so and Download stays held', /missing=\{packMissing\}/.test(g) && /\{packItems !== null && \(/.test(g) && /\{unread\.length > 0 && <p[^>]*data-pack-missing=""[^>]*>\{noneRead \? PACK_WORDS\.noneRead : PACK_WORDS\.missing\(unread\)\}<\/p>\}/.test(c) && /const allowed = canDownload\(choice, rights, items\.length, author\)/.test(c));
    check('13e: the AI note and its Copy note use the sprites\' kinds: Animate My Character is from a picture', /aiNoteText\(sprites\)/.test(c) && /fromPicture: it\.entry\.mode === 'animate'/.test(c));
  }
}

// ── AUDIT 2026-12-29-338 (ship 4, round 1): S4AP-M2, the cover at 256 px; and the nits.
{
  const inside = (L) => L.cells.every((c) => c.x >= 0 && c.y >= 0 && c.x + c.w <= A.COVER_W && c.y + c.h <= A.COVER_H);
  const apart = (L) => L.cells.every((a, i) => L.cells.every((b, j) => i >= j || a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y));
  const big = (n) => Array.from({ length: n }, () => ({ w: 256, h: 256 }));
  const res = [1, 2, 3, 6, 12].map((n) => { const L = A.coverLayout(big(n)); return { n, shown: L.cells.length, inside: inside(L), apart: apart(L), scale: L.cells.every((c) => c.scale >= 1 && (c.divisor ?? 1) === 1) }; });
  check('6h: S4AP-M2: sprites of 256 never overlap and never run off the cover; fewer are shown rather than shrunk', res.every((r) => r.inside && r.apart && r.scale && r.shown >= 1 && r.shown <= r.n), res);
  check('6i: two 256 px sprites fit side by side; three or more show two', res.map((r) => r.shown).join() === '1,2,2,2,2', res.map((r) => r.shown));
  const mixed = A.coverLayout([{ w: 256, h: 256 }, ...Array.from({ length: 11 }, () => ({ w: 64, h: 64 }))]);
  check('6j: one 256 among eleven 64s: the eleven that fit are shown, in order, and the cells say which sprite', mixed.cells.length === 11 && mixed.cells.every((c, k) => c.i === k + 1) && inside(mixed) && apart(mixed), mixed.cells.map((c) => c.i));
  const huge = A.coverLayout([{ w: 1024, h: 1024 }]);
  check('6k: a frame larger than the cover is shrunk by a whole divisor, and only then', huge.cells.length === 1 && huge.cells[0].divisor === 3 && huge.cells[0].scale === 1 && huge.cells[0].w === Math.floor(1024 / 3) && inside(huge), huge.cells);
  const small = A.coverLayout(Array.from({ length: 12 }, (_, k) => ({ w: 32 + 8 * (k % 4), h: 32 + 8 * (k % 3) })));
  check('6l: small sprites as before: all twelve, whole scales', small.cells.length === 12 && inside(small) && apart(small) && small.cells.every((c) => c.scale >= 1));
  // The pixels follow the cell's sprite and divisor.
  // Top half white, bottom half blue, right half's top row red: the shrunk picture keeps where each part is.
  const tall = { w: 1024, h: 1024, data: new Uint8ClampedArray(1024 * 1024 * 4) };
  for (let y = 0; y < 1024; y++) for (let x = 0; x < 1024; x++) tall.data.set(y < 512 ? (x >= 512 && y < 8 ? [255, 0, 0, 255] : [255, 255, 255, 255]) : [0, 0, 255, 255], (y * 1024 + x) * 4);
  const px = A.coverPixels([tall]); const cell = huge.cells[0];
  const at = (x, y) => [...px.slice((y * A.COVER_W + x) * 4, (y * A.COVER_W + x) * 4 + 4)].join();
  check('6m: a shrunk sprite is drawn inside its cell, each part where it was, and nothing outside it', at(cell.x + 5, cell.y + 5) === '255,255,255,255' && at(cell.x + 5, cell.y + cell.h - 3) === '0,0,255,255' && at(cell.x + cell.w - 3, cell.y + 1) === '255,0,0,255' && at(cell.x - 2, cell.y + 5) !== '255,255,255,255');
  check('14a: nit: a name Windows keeps for itself gets "-sprite"', JSON.stringify(A.uniqueNames(['con', 'AUX', 'com1', 'lpt9', 'console'])) === JSON.stringify(['con-sprite', 'aux-sprite', 'com1-sprite', 'lpt9-sprite', 'console']) && A.packSlug('nul') === 'nul-pack');
  check('14b: nit: ß becomes ss, as other letters lose only their marks', A.hyphenate('Straße Größe') === 'strasse-grosse');
  const pt0 = A.pageText({ packName: 'P', sprites: [{ name: 'a', columns: 1, rows: 1, animated: false }], choice: null });
  check('14c: nit: no license line until a license is picked', !/License:/.test(pt0) && /License: free for any project/.test(A.pageText({ packName: 'P', sprites: [{ name: 'a', columns: 1, rows: 1, animated: false }], choice: 'any' })), pt0);
}

// ── AUDIT 2026-12-29-338: S4AP-M1, L1, L2, L3 and the empty-pack nit, read from the files (the browser checks them too).
{
  const c = fs.readFileSync(path.join(ROOT, 'src/components/gallery/AssetPackPanel.tsx'), 'utf8');
  const g = fs.readFileSync(path.join(ROOT, 'src/app/gallery/page.tsx'), 'utf8');
  check('15a: S4AP-M1: a picture that did not decode is unread: out of the list, the text and the zip, and named with the others; with none read, the page says so', /const failed = useMemo\(\(\) => chosen\.filter\(\(it\) => reads\.get\(it\.entry\.jobId\) === null\)/.test(c) && /const unread = useMemo\(\(\) => \[\.\.\.missing, \.\.\.failed\.map\(\(it\) => it\.name\)\]/.test(c) && /const noneRead = failed\.length === chosen\.length;/.test(c) && /chosen\.filter\(\(it\) => !removed\.has\(it\.entry\.jobId\) && reads\.get\(it\.entry\.jobId\) !== null\)/.test(c));
  check('15b: S4AP-L1: every chosen sprite\'s file name comes from one list, made before the pictures are read', /const names = uniqueNames\(chosen\.map\(/.test(g) && /name: names\[k\] \} : null;/.test(g) && /it\.name\]\)\)\);/.test(c));
  check('15c: S4AP-L2: the focus goes back to the opening button, to "Make an asset pack" after a download, and to the next sprite after Remove', /onClose=\{\(\) => \{ setPackItems\(null\); refocus\('\[data-pack-make\]'\); \}\}/.test(g) && /\(b \?\? firstRef\.current\)\?\.focus\(\);/.test(c));
  check('15d: S4AP-L3: each row\'s field and Remove are named for their sprite', /aria-label=\{`File name for \$\{it\.name\}`\}/.test(c) && /aria-label=\{`Remove \$\{names\[id\] \|\| it\.entry\.prompt\}`\}/.test(c));
  check('15e: nit: no page text for a pack with nothing in it', /const text = items\.length > 0 \? pageText\(\{ packName, sprites, choice, name: author \}\) : '';/.test(c));
}

// ── Ship 5's Lows: AUDIT 2026-12-29-360 S4R2-AP-L1, L2's last place, L3's repeated name; REV -362 REV-PK2-L1.
{
  const inside = (L) => L.cells.every((c) => c.x >= 0 && c.y >= 0 && c.x + c.w <= A.COVER_W && c.y + c.h <= A.COVER_H);
  const apart = (L) => L.cells.every((a, i) => L.cells.every((b, j) => i >= j || a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y));
  const least = (L) => Math.min(...L.cells.map((c) => c.scale));
  const same = (n, s) => Array.from({ length: n }, () => ({ w: s, h: s }));
  const a = A.coverLayout(same(11, 32)); const b = A.coverLayout(same(5, 64));
  check('16a: S4R2-AP-L1: eleven of 32 px are 4 x 3 at scale 4, and five of 64 px are 3 x 2 at scale 3, as round 1 drew them', a.columns === 4 && a.rows === 3 && a.cells.length === 11 && a.cells.every((c) => c.scale === 4) && b.columns === 3 && b.rows === 2 && b.cells.length === 5 && b.cells.every((c) => c.scale === 3), { a: [a.columns, a.rows, least(a)], b: [b.columns, b.rows, least(b)] });
  // Every grid, worked out here on its own: how many it shows at scale 1 and its smallest scale.
  const grids = (sizes) => { const out = []; for (let c = 1; c <= 12; c++) for (let r = 1; c * r <= 12; r++) { const cw = Math.floor(A.COVER_W / c), ch = Math.floor(A.COVER_H / r); const shown = sizes.slice(0, 12).filter((s) => s.w + 8 <= cw && s.h + 8 <= ch).slice(0, c * r); if (shown.length) out.push({ shown: shown.length, scale: Math.min(...shown.map((s) => Math.max(1, Math.floor(Math.min((cw - 8) / s.w, (ch - 8) / s.h))))) }); } return out; };
  const bad = [];
  for (let n = 1; n <= 12; n++) for (const s of [8, 16, 24, 32, 48, 64, 96, 128, 200, 256]) {
    const L = A.coverLayout(same(n, s)); const g = grids(same(n, s)); const most = Math.max(...g.map((x) => x.shown)); const top = Math.max(...g.filter((x) => x.shown === most).map((x) => x.scale));
    if (L.cells.length !== most || least(L) !== top || !inside(L) || !apart(L)) bad.push({ n, s, shown: L.cells.length, most, scale: least(L), top });
  }
  // And mixed sizes, from a fixed seed: the grid is chosen by its smallest sprite's scale.
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const pick = [8, 16, 24, 32, 48, 64, 96, 128, 200];
  for (let t = 0; t < 400; t++) {
    const n = 2 + Math.floor(rnd() * 11); const sizes = Array.from({ length: n }, () => ({ w: pick[Math.floor(rnd() * pick.length)], h: pick[Math.floor(rnd() * pick.length)] }));
    const L = A.coverLayout(sizes); const g = grids(sizes); const most = Math.max(...g.map((x) => x.shown)); const top = Math.max(...g.filter((x) => x.shown === most).map((x) => x.scale));
    if (L.cells.length !== most || least(L) !== top || !inside(L) || !apart(L)) bad.push({ sizes: sizes.map((z) => `${z.w}x${z.h}`).join(' '), shown: L.cells.length, most, scale: least(L), top });
  }
  check('16b: S4R2-AP-L1: for every same-size pack up to 12, and 400 mixed ones, the grid shows the most and, among those, draws its smallest sprite at the largest scale; still inside and apart', bad.length === 0, bad.slice(0, 4));
  // REV-PK2-L1: one 256 passed over, eleven 32s each its own color; every cell shows its own sprite.
  const solid = (w, h, rgb) => { const d = new Uint8ClampedArray(w * h * 4); for (let k = 0; k < w * h; k++) d.set([...rgb, 255], k * 4); return { w, h, data: d }; };
  const frames = [solid(256, 256, [250, 250, 250]), ...Array.from({ length: 11 }, (_, k) => solid(32, 32, [20 * (k + 1), 255 - 20 * k, 7 * k]))];
  const L = A.coverLayout(frames.map((f) => ({ w: f.w, h: f.h }))); const px = A.coverPixels(frames);
  const at = (x, y) => [...px.slice((y * A.COVER_W + x) * 4, (y * A.COVER_W + x) * 4 + 3)].join();
  const wrong = L.cells.filter((c) => at(c.x + 1, c.y + 1) !== [...frames[c.i].data.slice(0, 3)].join() || at(c.x + c.w - 2, c.y + c.h - 2) !== [...frames[c.i].data.slice(0, 3)].join());
  let white = 0; for (let k = 0; k < A.COVER_W * A.COVER_H; k++) if (px[k * 4] === 250 && px[k * 4 + 1] === 250 && px[k * 4 + 2] === 250) white++;
  check('16c: REV-PK2-L1: with a sprite passed over, every cell draws its own sprite, and the one passed over is drawn nowhere', L.cells.length === 11 && L.cells.every((c, k) => c.i === k + 1) && wrong.length === 0 && white === 0, { cells: L.cells.length, wrong: wrong.map((c) => c.i), white });
  // REV-S5-L1 (ship 5): among grids that show as many sprites at the same scale, the one with fewest empty cells wins.
  const emptyBad = [];
  for (let n = 1; n <= 12; n++) for (const s of [8, 16, 24, 32, 48, 64, 96, 128, 200, 256]) {
    const sizes = same(n, s); const Lc = A.coverLayout(sizes); const opts = [];
    for (let c = 1; c <= 12; c++) for (let r = 1; c * r <= 12; r++) { const cw = Math.floor(A.COVER_W / c), ch = Math.floor(A.COVER_H / r); const shown = sizes.slice(0, 12).filter((z) => z.w + 8 <= cw && z.h + 8 <= ch).slice(0, c * r); if (shown.length) opts.push({ shown: shown.length, scale: Math.min(...shown.map((z) => Math.max(1, Math.floor(Math.min((cw - 8) / z.w, (ch - 8) / z.h))))), empty: c * r - shown.length }); }
    const most = Math.max(...opts.map((o) => o.shown)); const top = Math.max(...opts.filter((o) => o.shown === most).map((o) => o.scale));
    const fewest = Math.min(...opts.filter((o) => o.shown === most && o.scale === top).map((o) => o.empty));
    if (Lc.columns * Lc.rows - Lc.cells.length !== fewest) emptyBad.push({ n, s, grid: `${Lc.columns}x${Lc.rows}`, fewest });
  }
  const three = A.coverLayout(same(3, 64));
  check('16d: REV-S5-L1: for every same-size pack up to 12, a tie in count and scale goes to the grid with fewest empty cells: three 64 px sprites are 3 x 1, not 3 x 2', emptyBad.length === 0 && three.columns === 3 && three.rows === 1, { emptyBad: emptyBad.slice(0, 4), three: [three.columns, three.rows] });
  const g = fs.readFileSync(path.join(ROOT, 'src/app/gallery/page.tsx'), 'utf8');
  const c = fs.readFileSync(path.join(ROOT, 'src/components/gallery/AssetPackPanel.tsx'), 'utf8');
  check('16d: L2\'s last place: "Make an asset pack" puts the focus on the first card\'s box, and Cancel gives it back to "Make an asset pack"', /onClick=\{\(\) => \{ setChoosing\(true\); refocus\('\[data-pack-pick\]'\); \}\}/.test(g) && /onClick=\{\(\) => \{ stopChoosing\(\); refocus\('\[data-make-pack\]'\); \}\}/.test(g));
  check('16e: L3: each row\'s field is named for its own file name, so two rows with one prompt never share a name', /aria-label=\{`File name for \$\{it\.name\}`\}/.test(c) && !/File name for \$\{it\.entry\.prompt\}/.test(c));
}

// ── The AI mark on the pack (specs/ai-mark.md; HQ 2026-12-29-364): a new download, marked by the same rule.
{
  const made = (t, action, edited) => ({ createdAt: t, action, editedByPerson: edited });
  const cs = typeof A.coverSource === 'function' ? A.coverSource : () => ({});
  const one = cs([made(5, 'created', false)]);
  const two = cs([made(5, 'created', false), made(5, 'created', false)]);
  const mixed = cs([made(5, 'created', false), made(9, 'altered', false)]);
  const hand = cs([made(5, 'created', false), made(5, 'created', true)]);
  const unknown = cs([made(5, 'created', false), { createdAt: 5, action: 'created' }]);
  check('17a: the cover\'s source: what every sprite on it agrees on, and nothing it does not know', JSON.stringify(one) === JSON.stringify(made(5, 'created', false)) && JSON.stringify(two) === JSON.stringify(made(5, 'created', false))
    && JSON.stringify(mixed) === JSON.stringify({ editedByPerson: false }) && hand.editedByPerson === true && !('editedByPerson' in unknown) && unknown.createdAt === 5 && cs([]) === null, { one, two, mixed, hand, unknown });
  const c = fs.readFileSync(path.join(ROOT, 'src/components/gallery/AssetPackPanel.tsx'), 'utf8');
  check('17b: each sprite\'s PNG and GIF carry that sprite\'s own source, from the Gallery item', /const png = markedBytes\(new Uint8Array\(await \(await fetch\(it\.url\)\)\.arrayBuffer\(\)\), ai\);/.test(c) && /gif = markedBytes\(new Uint8Array\(await encodeGif\(frames, \{ scale: 1, fps: GALLERY_FPS \}\)\.arrayBuffer\(\)\), ai\);/.test(c) && /const ai = gallerySource\(it\.entry\);/.test(c));
  check('17c: the cover carries the source of the sprites it shows, the same ones the canvas draws', /const coverIds = useMemo\(/.test(c) && /coverPixels\(coverIds\.map\(\(id\) => reads\.get\(id\)!\.first\)\)/.test(c)
    && /const shown = coverLayout\(coverIds\.map\(\(id\) => reads\.get\(id\)!\.first\)\)\.cells\.map\(\(cell\) => coverIds\[cell\.i\]\);/.test(c)
    && /cover: markedBytes\(new Uint8Array\(await cover\.arrayBuffer\(\)\), coverSource\(shown\.map\(\(id\) => gallerySource\(items\.find\(\(it\) => it\.entry\.jobId === id\)!\.entry\)\)\)\)/.test(c));
  check('17d: the text files are left as they are: only pictures are marked', !/markedBytes\([^)]*(licenseText|readmeText|aiNoteText)/.test(c));
}

// ── The pack page shows Export's line about the hidden mark (HQ 2026-12-29-375), the same words.
{
  const c = fs.readFileSync(path.join(ROOT, 'src/components/gallery/AssetPackPanel.tsx'), 'utf8');
  check('18a: under Download, Export\'s line and its link, the same words, while the pack has a sprite in it', /\{items\.length > 0 && \(\s*<p data-ai-mark-line="" className="[^"]*">\s*\{EXPORT_MARK_LINE\}\{' '\}<a href=\{AI_MARK_PATH\}/.test(c) && /import \{ AI_MARK_PATH, EXPORT_MARK_LINE, EXPORT_MARK_LINK \} from '@\/lib\/aiMarkWords';/.test(c) && c.indexOf('data-pack-download') < c.indexOf('data-ai-mark-line'));
  check('18b: the link opens in a new tab and says so, so the pack being made is not lost', /<a href=\{AI_MARK_PATH\} target="_blank" rel="noopener noreferrer" aria-label=\{`\$\{EXPORT_MARK_LINK\} \(opens in a new tab\)`\} className=\{`\$\{TEXT_LINK\} whitespace-nowrap`\}>\{EXPORT_MARK_LINK\}<\/a>/.test(c));
}

// ── Words and no em dash.
check('8: DESIGN\'s words', A.PACK_WORDS.rights === 'I have the right to share every picture in this pack, including any I uploaded.' && A.PACK_WORDS.notAdvice === 'SpriteBrew does not give legal advice, and makes no promise that these sprites are unique or free of anyone else\'s rights.' && A.PACK_WORDS.licenses.own.label === 'I\'ll write my own' && A.PACK_WORDS.download === 'Download pack (.zip)');
for (const f of ['src/lib/assetPack.ts', 'scripts/asset-pack-test.mjs', 'src/components/gallery/AssetPackPanel.tsx']) check(`9: no em dash in ${f}`, !fs.readFileSync(path.join(ROOT, f), 'utf8').includes(String.fromCharCode(0x2014)));
console.log(failed === 0 ? 'all passed' : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
