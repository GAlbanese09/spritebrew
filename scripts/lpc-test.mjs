// scripts/lpc-test.mjs
//
// The LPC sheet to Godot 4 page's library (HQ room 2026-12-29-404 item 3,
// -407): src/lib/lpc.ts and its words, src/lib/lpcWords.ts. An LPC sheet
// (Liberated Pixel Cup, and the Universal LPC generator's full sheet) is
// read by the generator's own layout: 64 px frames, 13 a row, each action's
// rows facing up, left, down, right, each played in the generator's order
// at 8 frames a second (Universal-LPC-Spritesheet-Character-Generator,
// sources/state/constants.ts, Dec 23, 2026). The download is the sheet
// itself, byte for byte, a SpriteFrames that points into it, a starter
// scene and a README; a credits file dropped with it goes in unchanged.
// Run from the repo root: `node scripts/lpc-test.mjs`. Bundles with esbuild
// into local/.lpc-test/ (gitignored). Prints only case names and pass or
// fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'local', '.lpc-test');
fs.mkdirSync(OUT_DIR, { recursive: true });

let failed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  ${JSON.stringify(detail).slice(0, 400)}`}`);
  if (!ok) failed++;
}
async function load(entry, name) {
  const outfile = path.join(OUT_DIR, `${name}.mjs`);
  await build({ entryPoints: [path.join(ROOT, entry)], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent', alias: { '@': path.join(ROOT, 'src') } });
  return import(pathToFileURL(outfile).href);
}
let L, W;
try {
  L = await load('src/lib/lpc.ts', 'lpc');
  W = await load('src/lib/lpcWords.ts', 'lpcWords');
} catch (err) {
  check('the modules build', false, String(err).slice(0, 300));
  console.log(`\n${failed} failed`);
  process.exit(1);
}
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const DASH = String.fromCharCode(0x2014);
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

// ── 1. The layout, as the generator has it ──
check('1a 64 px frames, 13 a row, facing up, left, down, right, 8 frames a second, 21 or 54 rows',
  L.LPC_FRAME === 64 && L.LPC_COLUMNS === 13 && L.LPC_FPS === 8 && JSON.stringify(L.LPC_FACINGS) === '["up","left","down","right"]' && L.LPC_CLASSIC_ROWS === 21 && L.LPC_FULL_ROWS === 54);
// The generator's ANIMATION_CONFIGS, as exported (watering and 1h_slash are not exported; 1h_backslash is the backslash rows).
const GENERATOR = [
  ['spellcast', 0, 4, range(0, 6)], ['thrust', 4, 4, range(0, 7)], ['walk', 8, 4, range(1, 8)], ['slash', 12, 4, range(0, 5)],
  ['shoot', 16, 4, range(0, 12)], ['hurt', 20, 1, range(0, 5)], ['climb', 21, 1, range(0, 5)], ['idle', 22, 4, [0, 0, 1]],
  ['jump', 26, 4, [0, 1, 2, 3, 4, 1]], ['sit', 30, 4, [0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2]], ['emote', 34, 4, [0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2]],
  ['run', 38, 4, range(0, 7)], ['combat_idle', 42, 4, [0, 0, 1]], ['backslash', 46, 4, [0, 1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12]], ['halfslash', 50, 4, range(0, 5)],
];
const LOOPS = ['walk', 'run', 'idle', 'combat_idle', 'climb'];
check('1b each action\'s rows, facings and frame order are the generator\'s; walk, run, idle, combat idle and climb loop, the rest play once',
  L.LPC_ACTIONS.length === GENERATOR.length && GENERATOR.every(([name, row, facings, frames], i) => {
    const a = L.LPC_ACTIONS[i];
    return a.name === name && a.row === row && a.facings === facings && JSON.stringify(a.frames) === JSON.stringify(frames) && a.loop === LOOPS.includes(name);
  }), L.LPC_ACTIONS.map((a) => [a.name, a.row, a.facings, a.loop]));
const owner = new Map();
for (const a of L.LPC_ACTIONS) for (let f = 0; f < a.facings; f++) { const r = a.row + f; owner.set(r, (owner.get(r) ?? 0) + 1); }
check('1c the full sheet\'s 54 rows each belong to exactly one action; the classic sheet\'s 21 to spellcast through hurt',
  range(0, 53).every((r) => owner.get(r) === 1) && L.LPC_ACTIONS.filter((a) => a.row + a.facings <= 21).map((a) => a.name).join() === 'spellcast,thrust,walk,slash,shoot,hurt');
check('1d every frame the actions play is one of the row\'s 13', L.LPC_ACTIONS.every((a) => a.frames.every((c) => Number.isInteger(c) && c >= 0 && c < 13)));

// ── 2. What size of sheet is read, and what is said otherwise ──
const lay = (w, h) => L.lpcLayoutOf(w, h);
const classic = lay(832, 1344), full = lay(832, 3456), tall = lay(832, 3456 + 192);
check('2a 832 x 1344 is a classic sheet of 21 rows; 832 x 3456 a full sheet of 54', classic.ok && classic.kind === 'classic' && classic.rows === 21 && !classic.rowsBelow && full.ok && full.kind === 'full' && full.rows === 54 && !full.rowsBelow, { classic, full });
check('2b a full sheet with rows below it (the larger weapon frames) is read to row 54, and says the rest is not read', tall.ok && tall.kind === 'full' && tall.rows === 54 && tall.rowsBelow === true, tall);
const odd = [[800, 1344], [832, 1400], [832, 2000], [832, 2048], [832, 1280], [832, 1408], [1152, 3456], [0, 0], [832, 3456 + 100]].map(([w, h]) => [w, h, lay(w, h)]);
check('2c any other size is refused, never guessed: the words say what was expected and what came',
  odd.every(([w, h, r]) => !r.ok && typeof r.reason === 'string' && r.reason.includes(`${w}`) && r.reason.includes(`${h}`) && r.reason.includes('832') && r.reason.includes('1,344') && r.reason.includes('3,456')), odd.map(([w, h, r]) => [w, h, r.ok, r.reason]));
check('2d the words for a wrong size', W.LPC_WORDS.wrongSize(800, 1344) === 'This picture is 800 x 1344 px. The page reads LPC sheets 832 px wide and 1,344 px (21 rows) or 3,456 px (54 rows) tall.');

// ── 3. Which rows are drawn ──
function picture(w, h) { return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; }
function dot(p, x, y) { const o = (y * p.width + x) * 4; p.data[o] = 200; p.data[o + 1] = 100; p.data[o + 2] = 50; p.data[o + 3] = 255; }
const pFull = picture(832, 3456);
for (const r of [8, 9, 10, 11]) dot(pFull, 64 * 3 + 30, 64 * r + 40); // walk, frame 3, every facing
dot(pFull, 64 * 2 + 10, 64 * 20 + 10); // hurt, frame 2
dot(pFull, 64 * 0 + 5, 64 * 38 + 5); // run up, frame 0
dot(pFull, 64 * 12 + 5, 64 * 4 + 5); // thrust up, column 12: thrust plays 0 to 7 only
const found = L.lpcAnimations(pFull, full);
check('3a only the rows with a drawn frame they play become animations, named action_facing, or the action alone with one facing',
  JSON.stringify(found.animations.map((a) => a.name)) === JSON.stringify(['walk_up', 'walk_left', 'walk_down', 'walk_right', 'hurt', 'run_up']), found.animations.map((a) => a.name));
check('3b a mark only in a column the action never plays does not count it as drawn (thrust up, column 12)', !found.animations.some((a) => a.name.startsWith('thrust')) && found.empty.includes('thrust_up'), found.empty.slice(0, 6));
check('3c the empty rows are listed by name, in the sheet\'s order', found.empty[0] === 'spellcast_up' && found.empty.length === 54 - 6 && !found.empty.includes('walk_up') && found.empty.includes('climb') && found.empty.at(-1) === 'halfslash_right', found.empty.length);
const pWalkStand = picture(832, 1344);
dot(pWalkStand, 10, 64 * 10 + 10); // walk down, column 0: the standing frame, which walk does not play
check('3d a walk row with only its standing frame drawn is empty (walk plays columns 1 to 8)', L.lpcAnimations(pWalkStand, classic).animations.length === 0);
const cAll = picture(832, 1344);
for (let r = 0; r < 21; r++) dot(cAll, 64 * 1 + 1, 64 * r + 1);
const classicFound = L.lpcAnimations(cAll, classic);
check('3e a classic sheet drawn in every row gives its 21 animations, and reads no row past 21', classicFound.animations.length === 21 && classicFound.empty.length === 0 && classicFound.animations.at(-1).name === 'hurt', classicFound.animations.map((a) => a.name));

// ── 4. Frames and their timing ──
const pAll = picture(832, 3456);
for (let r = 0; r < 54; r++) for (let c = 0; c < 13; c++) dot(pAll, 64 * c + 1, 64 * r + 1);
const all = L.lpcAnimations(pAll, full).animations;
const byName = (n) => all.find((a) => a.name === n);
const frames = (n) => byName(n).frames.map((f) => [f.column, f.duration]);
check('4a every action and facing of a full sheet drawn whole: 54 animations', all.length === 54 && all.every((a) => a.fps === 8));
check('4b a frame the generator shows twice in a row is one frame that lasts twice as long: idle down is frame 0 for 2, then frame 1',
  JSON.stringify(frames('idle_down')) === '[[0,2],[1,1]]' && JSON.stringify(frames('sit_left')) === '[[0,5],[1,5],[2,5]]', [frames('idle_down'), frames('sit_left')]);
check('4c a frame shown again later is listed again: jump plays 0 1 2 3 4 1; walk 1 to 8; backslash skips 6',
  JSON.stringify(frames('jump_down').map((f) => f[0])) === '[0,1,2,3,4,1]' && JSON.stringify(frames('walk_right').map((f) => f[0])) === '[1,2,3,4,5,6,7,8]' && !frames('backslash_up').some((f) => f[0] === 6));
check('4d each animation knows its row: walk down is row 10, hurt 20, halfslash right 53', byName('walk_down').row === 10 && byName('hurt').row === 20 && byName('halfslash_right').row === 53);

// ── 5. The SpriteFrames: it points into the sheet as it is ──
const tres = L.lpcSpriteFrames(all, 'hero.png');
const subs = [...tres.matchAll(/\[sub_resource type="AtlasTexture" id="(f_\d+_\d+)"\]\natlas = ExtResource\("1"\)\nregion = Rect2\((\d+), (\d+), 64, 64\)/g)];
const usedCells = new Set(all.flatMap((a) => a.frames.map((f) => `${a.row}:${f.column}`)));
check('5a a Godot 4 SpriteFrames, format 3, on res://hero.png, with one AtlasTexture per cell played, each cut where the cell is',
  tres.startsWith(`[gd_resource type="SpriteFrames" load_steps=${usedCells.size + 2} format=3]\n\n[ext_resource type="Texture2D" path="res://hero.png" id="1"]\n`) &&
  subs.length === usedCells.size && subs.every((m) => { const [, id, x, y] = m; const [, r, c] = id.split('_').map(Number); return Number(x) === c * 64 && Number(y) === r * 64; }), { subs: subs.length, cells: usedCells.size });
const animBlock = (name) => { const at = tres.indexOf(`"name": "${name}"`); return at < 0 ? '' : tres.slice(tres.lastIndexOf('"frames": [', at), tres.indexOf('}', at) + 1); };
const idle = animBlock('idle_down');
check('5b an animation lists its frames by cell, with the generator\'s timing, its loop and 8 frames a second',
  /"duration": 2\.0,\s*"texture": SubResource\("f_24_0"\)/.test(idle) && /"duration": 1\.0,\s*"texture": SubResource\("f_24_1"\)/.test(idle) && /"loop": true/.test(idle) && /"speed": 8\.0/.test(idle) && /"loop": false/.test(animBlock('slash_up')), idle.slice(0, 200));
check('5c the animations come in the sheet\'s order, names as written', [...tres.matchAll(/"name": "([^"]+)"/g)].map((m) => m[1]).join() === all.map((a) => a.name).join());
const quoted = L.lpcSpriteFrames(all.slice(0, 1), 'my "hero".png');
check('5d a file name with a quote is written as a Godot string', quoted.includes('path="res://my \\"hero\\".png"'));

// ── 6. The starter scene, the file names ──
check('6a the first animation shown is idle down, else walk down, else the first there is',
  L.firstAnimation(all) === 'idle_down' && L.firstAnimation(all.filter((a) => !a.name.startsWith('idle'))) === 'walk_down' && L.firstAnimation(found.animations.filter((a) => a.name === 'hurt')) === 'hurt' && L.firstAnimation([]) === null);
check('6b the file stem comes from the dropped file\'s name, made safe; with nothing left, lpc_character',
  L.lpcFileStem('My Hero (v2).png') === 'my_hero_v2' && L.lpcFileStem('walk.PNG') === 'walk' && L.lpcFileStem('.png') === 'lpc_character' && L.lpcFileStem('??.png') === 'lpc_character');

// ── 7. The zip: the sheet byte for byte, never marked ──
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5]);
const credits = { name: 'CREDITS.csv', data: new Uint8Array([65, 44, 66, 10]) };
const entries = L.lpcZipEntries({ png, fileName: 'Hero.png', animations: all, credits });
const entry = (n) => entries.find((e) => e.name === n);
check('7a the zip holds the sheet, its SpriteFrames, a starter scene, a README and the credits file',
  JSON.stringify(entries.map((e) => e.name)) === JSON.stringify(['hero.png', 'hero.tres', 'hero.tscn', 'README.txt', 'CREDITS.csv']), entries.map((e) => e.name));
check('7b the sheet and the credits file go in as they came: the same bytes, untouched', entry('hero.png').data === png && entry('CREDITS.csv').data === credits.data);
check('7c the scene loads hero.tres and shows idle down, crisp and standing on the frame\'s bottom edge',
  /path="res:\/\/hero\.tres"/.test(entry('hero.tscn').data) && /animation = &"idle_down"/.test(entry('hero.tscn').data) && /texture_filter = 1/.test(entry('hero.tscn').data) && /offset = Vector2\(-32, -64\)/.test(entry('hero.tscn').data), entry('hero.tscn').data.slice(0, 300));
check('7d without a credits file, no credits entry; the README asks to keep the generator\'s', !L.lpcZipEntries({ png, fileName: 'Hero.png', animations: all }).some((e) => /credit/i.test(e.name)) && entry('README.txt').data.includes(W.LPC_WORDS.keepCredits));
const twin = L.lpcZipEntries({ png, fileName: 'credits.png', animations: all, credits: { name: 'credits.png', data: credits.data } });
check('7e a credits file that shares a name with the sheet keeps both, the credits one renamed', JSON.stringify(twin.map((e) => e.name)) === JSON.stringify(['credits.png', 'credits.tres', 'credits.tscn', 'README.txt', 'credits_credits.png']), twin.map((e) => e.name));
check('7f the library never touches the AI mark: the art is not our AI\'s', !/aiMark|markFiles|deliver\(/.test(read('src/lib/lpc.ts')));

// ── 8. The words ──
const words = W.LPC_WORDS;
const readme = entry('README.txt').data;
check('8a the page says we are not the LPC project, and that its art has its own licenses the person must follow', typeof words.notTheProject === 'string' && /not the LPC project|not part of the Liberated Pixel Cup/i.test(words.notTheProject) && typeof words.licenses === 'string' && /licen[cs]e/i.test(words.licenses) && /follow/i.test(words.licenses));
check('8b the README carries both lines and what each file is', readme.includes(words.notTheProject) && readme.includes(words.licenses) && ['hero.png', 'hero.tres', 'hero.tscn'].every((n) => readme.includes(n)));
const LICENSE_NAMES = /\bCC[- ]?BY|\bCC0\b|Creative Commons|\bGPL\b|\bOGA\b|Attribution-ShareAlike/i;
const sample = (v) => { try { return v(1, 2); } catch { return v(['walk_up', 'hurt'], 2); } };
const allWords = JSON.stringify(words, (k, v) => (typeof v === 'function' ? sample(v) : v));
check('8c no license is named as the one: they differ by part', !LICENSE_NAMES.test(allWords) && !LICENSE_NAMES.test(readme));
check('8d no em dash in the words or the README', !allWords.includes(DASH) && !readme.includes(DASH));

console.log(`\n${failed} failed`);
process.exit(failed ? 1 : 0);
