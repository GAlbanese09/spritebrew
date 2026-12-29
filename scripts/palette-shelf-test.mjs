// scripts/palette-shelf-test.mjs
//
// Offline tests for the palette shelf in the editor's Palette panel
// (design/five-bets.md bet 6; HQ 2026-12-22-088, 2026-12-23-047; DESIGN's
// words 2026-12-23-048). Run from the repo root:
// `node scripts/palette-shelf-test.mjs`.
//
// 1. The list: the palettes HQ chose, in order, each with its maker or its
//    machine, its Lospec page, its terms, and its colors as the source gives
//    them; nothing without stated terms or a machine's colors.
// 2. PALETTE-CREDITS.md: one section per palette on the shelf and no other,
//    each with its Lospec page and its terms, PICO-8's maker quoted.
// 3. The words: bylines, terms lines and their links, the button's name,
//    the line after a click.
// 4. The no-copy rule: a saved palette with the same colors is used, not
//    saved again; the shelf's palettes save as palettes.
// 5. Source pins: the shelf in EditorPalettes.tsx, closed by default, links
//    that open in a new tab, no network.
//
// The harness writes only its esbuild bundle, to local/.palette-shelf-test
// (gitignored), and prints only case names and pass or fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.palette-shelf-test');
await build({
  entryPoints: { shelf: path.join(ROOT, 'src/lib/paletteShelf.ts'), palettes: path.join(ROOT, 'src/lib/palettes.ts') },
  bundle: true, platform: 'node', format: 'esm', outdir: OUT, logLevel: 'silent',
  tsconfig: path.join(ROOT, 'tsconfig.json'), outExtension: { '.js': '.mjs' },
});
const s = await import(pathToFileURL(path.join(OUT, 'shelf.mjs')).href);
const pal = await import(pathToFileURL(path.join(OUT, 'palettes.mjs')).href);

let failed = 0;
function check(name, ok, note) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || note === undefined ? '' : ` (${JSON.stringify(note).slice(0, 300)})`}`);
  if (!ok) failed++;
}
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const hex = (t) => t.split(' ').map((h) => `#${h}`);

// The colors as each source gives them (read Dec 23, 2026), in order.
const SOURCE = {
  'pico-8': hex('000000 1d2b53 7e2553 008751 ab5236 5f574f c2c3c7 fff1e8 ff004d ffa300 ffec27 00e436 29adff 83769c ff77a8 ffccaa'),
  'sweetie-16': hex('1a1c2c 5d275d b13e53 ef7d57 ffcd75 a7f070 38b764 257179 29366f 3b5dc9 41a6f6 73eff7 f4f4f4 94b0c2 566c86 333c57'),
  'deep-sea': hex('020810 040e1e 061828 082535 0a3848 0d5068 1080a0 20b0d0 00d4ff 00ff9d 80ffcc ff6090 ff9040 ffe060 c0e8f8 ffffff'),
  'western-desert': hex('120a04 201408 3a2010 5c3418 8a5428 b87840 d4a060 f0c880 e8603a c83820 a06820 608840 386030 507898 a09870 f8e8c8'),
  'horror-dark': hex('050508 0d0a12 150f1e 221830 352545 4a3860 6a5580 9080a0 b0ff60 60dd20 ff4040 990000 cc44ff ff9900 d0c8e0 ffffff'),
  'game-boy': hex('081820 346856 88c070 e0f8d0'),
  'commodore-64': hex('000000 626262 898989 adadad ffffff 9f4e44 cb7e75 6d5412 a1683c c9d487 9ae29b 5cab5e 6abfc6 887ecb 50459b a057a3'),
  cga: hex('000000 555555 aaaaaa ffffff 0000aa 5555ff 00aa00 55ff55 00aaaa 55ffff aa0000 ff5555 aa00aa ff55ff aa5500 ffff55'),
  'zx-spectrum': hex('000000 0000d8 0000ff d80000 ff0000 d800d8 ff00ff 00d800 00ff00 00d8d8 00ffff d8d800 ffff00 d8d8d8 ffffff'),
};
const LOSPEC = {
  'pico-8': 'pico-8', 'sweetie-16': 'sweetie-16', 'deep-sea': 'deep-sea', 'western-desert': 'western-desert', 'horror-dark': 'horror-dark',
  'game-boy': 'nintendo-gameboy-bgb', 'commodore-64': 'commodore64', cga: 'color-graphics-adapter', 'zx-spectrum': 'zx-spectrum',
};

// ── 1. The list ──

const ids = s.SHELF.map((p) => p.id);
check('1a: the palettes HQ chose, stated terms first, then the machines', eq(ids, Object.keys(SOURCE)), ids);
check('1b: each palette\'s colors are the source\'s, in order', s.SHELF.every((p) => eq(p.colors, SOURCE[p.id])),
  s.SHELF.filter((p) => !eq(p.colors, SOURCE[p.id])).map((p) => p.id));
check('1c: each links its own Lospec page', s.SHELF.every((p) => p.lospec === `https://lospec.com/palette-list/${LOSPEC[p.id]}`));
check('1d: terms: CC0 for PICO-8 and the three Paleto palettes, MIT for Sweetie 16, a machine\'s colors for the rest',
  eq(s.SHELF.map((p) => p.terms.kind), ['cc0', 'mit-tic80', 'cc0', 'cc0', 'cc0', 'machine', 'machine', 'machine', 'machine']));
check('1e: makers named where the source names them; machines have none',
  eq(s.SHELF.map((p) => p.author), ['Lexaloffle', 'GrafxKid', 'Paleto', 'Paleto', 'Paleto', null, null, null, null]));
check('1f: no artist palette without stated terms, and no NES (no single palette for it)',
  !s.SHELF.some((p) => /endesga|resurrect|aap|dawnbringer|apollo|nes/i.test(p.id + p.name)));
check('1g: every color is #rrggbb, lower case, once per palette', s.SHELF.every((p) => p.colors.every((c) => /^#[0-9a-f]{6}$/.test(c)) && new Set(p.colors).size === p.colors.length));

// ── 2. The credits file ──

{
  const credits = read('PALETTE-CREDITS.md');
  const sections = credits.split(/^## /m).slice(1);
  const heads = sections.map((t) => t.split('\n')[0].trim());
  check('2a: one section per palette on the shelf, in its order, and no other', eq(heads, s.SHELF.map((p) => p.name)), heads);
  check('2b: each section has its Lospec page and its terms', s.SHELF.every((p, i) => sections[i].includes(p.lospec) && /Terms:/.test(sections[i])));
  check('2c: PICO-8 quotes its maker\'s FAQ, with the page and the date read', sections[0].includes('https://www.lexaloffle.com/pico-8.php?page=faq')
    && sections[0].includes('The palette and font are both available under a CC-0 license.') && /December 23, 2026/.test(sections[0]));
  check('2d: Sweetie 16 names TIC-80\'s MIT license file; the CC0 palettes their Lospec description; the machines say no license is stated',
    sections[1].includes(s.TIC80_LICENSE_URL) && [2, 3, 4].every((i) => sections[i].includes('CC0 pixel art color palettes'))
    && [5, 6, 7, 8].every((i) => /No license is stated\./.test(sections[i])));
  check('2e: the Game Boy section says whose rendition it is', /bgb/.test(sections[5]));
  check('2f: no em dash', !credits.includes('\u2014'));
  check('2g (HQ -085): Sweetie 16 carries TIC-80\'s copyright and permission notice, its source in TIC-80\'s code, and that GrafxKid states no terms; it claims nothing for GrafxKid',
    sections[1].includes('Copyright (c) 2017 Vadim Grigoruk') && sections[1].includes('Permission is hereby granted, free of charge, to any person obtaining a copy')
    && sections[1].includes('THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND')
    && sections[1].includes('https://github.com/nesbox/TIC-80/blob/3f80fb39cdb07e1d4d71ec631edae0b6dc94dd21/src/cart.c')
    && sections[1].includes('Part of TIC-80, which is under the MIT license.') && /no statement of terms/i.test(sections[1]) && !/free to use/i.test(sections[1]));
}

// ── 3. The words ──

{
  const by = (id) => s.SHELF.find((p) => p.id === id);
  check('3a: the controls and lines in DESIGN\'s words', s.BROWSE_LABEL === 'Browse palettes'
    && s.SHELF_INTRO === 'Ready-made palettes. Each one lists its maker and its terms.' && s.VIEW_ON_LOSPEC === 'View on Lospec'
    && s.YOUR_PROJECT_PALETTE === 'Your project palette' && s.CREDITS_LINE === 'Makers, sources and terms for every palette: '
    && s.CREDITS_FILE === 'PALETTE-CREDITS.md' && s.CREDITS_URL === 'https://github.com/GAlbanese09/spritebrew/blob/main/PALETTE-CREDITS.md');
  check('3b: bylines: "{name} by {author}"; a machine, its name alone (DESIGN -050)',
    s.shelfByline(by('sweetie-16')) === 'Sweetie 16 by GrafxKid' && s.shelfByline(by('pico-8')) === 'PICO-8 by Lexaloffle' && s.shelfByline(by('zx-spectrum')) === 'ZX Spectrum'
    && s.shelfByline(by('game-boy')) === 'Game Boy (DMG)', [s.shelfByline(by('sweetie-16')), s.shelfByline(by('zx-spectrum')), s.shelfByline(by('game-boy'))]);
  const cc0 = s.termsParts(by('deep-sea'));
  const mit = s.termsParts(by('sweetie-16'));
  const gb = s.termsParts(by('game-boy'));
  check('3c: CC0 terms, with "CC0" linking the deed', cc0.before === 'Free for any use, no credit needed (' && cc0.link?.text === 'CC0'
    && cc0.link?.href === 'https://creativecommons.org/publicdomain/zero/1.0/' && cc0.after === ')', cc0);
  check('3c2: PICO-8\'s CC0 links its maker\'s FAQ answer instead (DESIGN -050)', s.termsParts(by('pico-8')).link?.href === 'https://www.lexaloffle.com/pico-8.php?page=faq'
    && s.termsParts(by('pico-8')).before === cc0.before);
  check('3d (HQ -085): Sweetie 16 says only what TIC-80\'s license says: "Part of TIC-80, which is under the MIT license."', mit.before === 'Part of TIC-80, which is under the ' && mit.link?.text === 'MIT license'
    && mit.link?.href === 'https://github.com/nesbox/TIC-80/blob/main/LICENSE' && mit.after === '.', mit);
  // TIC-80's own values: src/cart.c, `Sweetie16`, at commit 3f80fb39cdb07e1d4d71ec631edae0b6dc94dd21 (read Dec 23, 2026).
  const TIC80_SWEETIE16 = [0x1a, 0x1c, 0x2c, 0x5d, 0x27, 0x5d, 0xb1, 0x3e, 0x53, 0xef, 0x7d, 0x57, 0xff, 0xcd, 0x75, 0xa7, 0xf0, 0x70, 0x38, 0xb7, 0x64, 0x25, 0x71, 0x79, 0x29, 0x36, 0x6f, 0x3b, 0x5d, 0xc9, 0x41, 0xa6, 0xf6, 0x73, 0xef, 0xf7, 0xf4, 0xf4, 0xf4, 0x94, 0xb0, 0xc2, 0x56, 0x6c, 0x86, 0x33, 0x3c, 0x57];
  const fromTic = Array.from({ length: 16 }, (_, i) => '#' + TIC80_SWEETIE16.slice(i * 3, i * 3 + 3).map((v) => v.toString(16).padStart(2, '0')).join(''));
  check('3e (HQ -085): Sweetie 16\'s colors are TIC-80\'s own, in its order', eq(by('sweetie-16').colors, fromTic), by('sweetie-16').colors);
  check('3e: a machine\'s terms claim nothing: no link, no "free"', gb.before === 'The colors of the Game Boy. No license is stated.' && gb.link === undefined && gb.after === ''
    && s.SHELF.filter((p) => p.terms.kind === 'machine').every((p) => !/free/i.test(s.termsParts(p).before)), gb);
  check('3h: the last line names the palette menu\'s import item as it reads', s.LOSPEC_MORE.after.includes('Import palette file')
    && pal.IMPORT_LABEL.startsWith('Import palette file'));
  check('3f: the names a screen reader hears, and the line after a click', s.viewLabel(by('pico-8')) === 'View PICO-8 on Lospec (opens in a new tab)'
    && s.projectButtonLabel(by('pico-8')) === 'Use PICO-8 as project palette' && s.adoptedLine(by('pico-8')) === 'PICO-8 is now your project palette.');
  check('3g: the last line, in DESIGN\'s words (-056: the menu item as it reads), links the palette list as "on Lospec", named for a new tab', s.LOSPEC_MORE.href === 'https://lospec.com/palette-list'
    && `${s.LOSPEC_MORE.before}${s.LOSPEC_MORE.link}${s.LOSPEC_MORE.after}` === 'More palettes, such as Endesga 32 and Resurrect 64, are on Lospec. Download one as .hex, then use Import palette file in the palette menu.'
    && s.LOSPEC_MORE.link === 'on Lospec' && s.LOSPEC_MORE.label === 'on Lospec (opens in a new tab)');
}

// ── 4. The no-copy rule ──

{
  const p8 = s.SHELF[0];
  const saved = [
    { id: 'a', name: 'Mine', colors: ['#112233'] },
    { id: 'b', name: 'My PICO', colors: p8.colors.map((c) => c.toUpperCase()) },
  ];
  check('4a: a saved palette with the same colors in the same order is used, whatever its name or case', s.savedMatch(saved, p8)?.id === 'b');
  check('4b: a subset or another order is not the same palette', s.savedMatch([{ id: 'c', name: 'x', colors: p8.colors.slice(1) }], p8) === null
    && s.savedMatch([{ id: 'd', name: 'x', colors: [...p8.colors].reverse() }], p8) === null);
  check('4c: sameColors compares in order', s.sameColors(['#aabbcc', '#000000'], ['#AABBCC', '#000000']) && !s.sameColors(['#000000', '#aabbcc'], ['#aabbcc', '#000000']));
  const added = s.SHELF.reduce((list, p, i) => pal.addPalette(list, p.name, p.colors, `id${i}`), []);
  check('4d: every shelf palette saves as a palette, under PALETTE_MAX, colors kept', added.length === s.SHELF.length
    && added.every((a, i) => eq(a.colors, s.SHELF[i].colors) && a.name === s.SHELF[i].name && a.colors.length <= pal.PALETTE_MAX));
}

// ── 5. Source pins ──

{
  const ui = read('src/components/sprites/EditorPalettes.tsx');
  const lib = read('src/lib/paletteShelf.ts');
  check('5a: "Browse palettes" is a disclosure, closed on each visit', /const \[shelfOpen, setShelfOpen\] = useState\(false\)/.test(ui)
    && /aria-expanded=\{shelfOpen\}/.test(ui) && /\{BROWSE_LABEL\}/.test(ui));
  check('5b: links open in a new tab without the opener', (ui.match(/target="_blank"/g) ?? []).length >= 3 && (ui.match(/rel="noopener noreferrer"/g) ?? []).length === (ui.match(/target="_blank"/g) ?? []).length);
  check('5c: the click uses a saved palette with those colors, or saves it, then makes it the project palette and says so',
    /savedMatch\(book\.palettes, p\)/.test(ui) && /book\.save\(p\.name, p\.colors\)/.test(ui) && /book\.useAsProject\(/.test(ui) && /sayLine\(adoptedLine\(p\)\)/.test(ui));
  check('5c2: a click uses the saved palette with the same colors rather than saving a copy (REV 2026-12-24-048 L1)',
    /const have = savedMatch\(book\.palettes, p\);[\s\S]{0,80}if \(have\) \{\s*book\.useAsProject\(have\.id\);[\s\S]{0,120}return;\s*\}\s*const r = book\.save\(p\.name, p\.colors\);/.test(ui));
  check('5c3: the Lospec line renders its words before the link, the link, and its words after', /\{LOSPEC_MORE\.before\}\s*<a href=\{LOSPEC_MORE\.href\}[\s\S]{0,240}\{LOSPEC_MORE\.link\}\s*<\/a>\s*\{LOSPEC_MORE\.after\}/.test(ui));
  check('5d: the palette already in use shows "Your project palette", not a button', /\{YOUR_PROJECT_PALETTE\}/.test(ui) && /sameColors\(book\.project\.colors, p\.colors\)/.test(ui));
  check('5f: in the Colors sheet, which does not scroll, the shelf scrolls in its own box', /where === 'sheet' \? ' max-h-\[min\(40dvh,24rem\)\] overflow-y-auto overscroll-contain/.test(ui));
  check('5e: no network and no em dash in the shelf', ![ui, lib].some((t) => /\bfetch\(|XMLHttpRequest/.test(t)) && ![lib].some((t) => t.includes('\u2014')));
}

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log('\nall passed');
