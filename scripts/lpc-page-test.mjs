// scripts/lpc-page-test.mjs
//
// The page at /lpc-to-godot (HQ room 2026-12-29-404 item 3, -407): public,
// in the sitemap, no sign-in, nothing uploaded. A dropped LPC sheet, and a
// credits file with it, are read in the browser; the actions play; the
// download is built from src/lib/lpc.ts. The page says we are not the LPC
// project and that its art has its own licenses, and its layout picture is
// a plain labelled grid with no one's art. Reads the source; the browser
// check is build/harness/lpc/. Run from the repo root:
// `node scripts/lpc-page-test.mjs`.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'local', '.lpc-page-test');
fs.mkdirSync(OUT_DIR, { recursive: true });
let failed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  ${JSON.stringify(detail).slice(0, 300)}`}`);
  if (!ok) failed++;
}
const read = (p) => { try { return fs.readFileSync(path.join(ROOT, p), 'utf8'); } catch { return ''; } };
const DASH = String.fromCharCode(0x2014);
let W = null;
try {
  const outfile = path.join(OUT_DIR, 'lpcWords.mjs');
  await build({ entryPoints: [path.join(ROOT, 'src/lib/lpcWords.ts')], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent' });
  W = (await import(pathToFileURL(outfile).href)).LPC_WORDS;
} catch (err) {
  check('the words build', false, String(err).slice(0, 200));
}
const page = read('src/app/lpc-to-godot/page.tsx');
const tool = read('src/components/lpc/LpcToGodot.tsx');

// ── 1. The page (DESIGN's ticket, design/tickets/lpc-to-godot.md 2458bf54, approved in HQ -410) ──
check('1a its title tag (HQ 2026-12-30-004: within 60, like every page), its H1 and the line under it',
  W?.metaTitle === 'LPC Spritesheet to Godot 4 Converter, Free | SpriteBrew' && W.metaTitle.length <= 60 && W?.title === 'LPC sprite sheet to Godot 4' &&
  W?.intro === 'Drop a Universal LPC character sheet and get Godot 4 SpriteFrames, with every action and direction named. It runs in your browser: no sign-up, and your sheet is not uploaded.', [W?.metaTitle, W?.title]);
check('1b its description, within 155 characters, from the line under the H1', typeof W?.metaDescription === 'string' && W.metaDescription.length <= 155 && W.metaDescription.startsWith('Drop a Universal LPC character sheet and get Godot 4 SpriteFrames'), W?.metaDescription?.length);
check('1c the page uses them, shows the tool, and the four answers under it in the Help page\'s details',
  /pageMetadata\(W\.metaTitle, W\.metaDescription\)/.test(page) && /\{W\.title\}/.test(page) && /\{W\.intro\}/.test(page) && /<LpcToGodot \/>/.test(page) && /W\.answers\.map/.test(page) && /<details/.test(page) &&
  W?.answers?.length === 4 && W.answers.map((a) => a.q).join('|') === 'Does it upload my sheet?|Which Godot version?|What about credits?|Can I make my own sprites in this layout?' && W.answers[3].href === '/');
check('1d public and in the sitemap', /SITEMAP_PATHS = \[[^\]]*'\/lpc-to-godot'[^\]]*\]/.test(read('src/lib/seo.ts')) && !/NOINDEX|robots/.test(page));
check('1e the home page\'s free tools link it, beside the resizer', /Free tools \(slicer, editor, exporter,\{' '\}\s*<Link href="\/resize"[^>]*>resizer<\/Link>,\{' '\}\s*<Link href="\/lpc-to-godot"[^>]*>LPC to Godot<\/Link>\s*\) work without AI and without an account\./.test(read('src/app/page.tsx')));
// Export's Godot note links the page (the ticket's URL section; HQ -410: once
// no other branch holds ExportConfig.tsx). Outside the note's live region, so
// it is not read out again with each pick; 44 px tall on a touch screen.
const exportCfg = read('src/components/sprites/ExportConfig.tsx');
check('1f Export\'s Godot note links the page in the ticket\'s words, only for Godot, outside the note\'s live region',
  W?.exportLink === 'Have an LPC sheet? Turn it into Godot files' &&
  /import \{ LPC_WORDS \} from '@\/lib\/lpcWords';/.test(exportCfg) &&
  /: 'Pick your engine to choose the format and settings for it, or pick a format below\.'\}\s*<\/p>\s*(\{\/\*[\s\S]*?\*\/\}\s*)?\{activePreset\?\.target === 'godot-tres' && \(\s*<p data-lpc-export-link="" className="[^"]*">\s*<a href="\/lpc-to-godot" className=\{`\$\{TEXT_LINK\} [^`]*pointer-coarse:min-h-11[^`]*`\}>\{LPC_WORDS\.exportLink\}<\/a>\s*<\/p>\s*\)\}/.test(exportCfg) &&
  (exportCfg.match(/\/lpc-to-godot/g) ?? []).length === 1);

// ── 2. The tool ──
check('2a one chooser takes the sheet and a credits file: PNG, CSV or text, several at once', /'use client'/.test(tool) && /type="file"/.test(tool) && /\bmultiple\b/.test(tool) && /accept="image\/png,\.png,\.csv,\.txt"/.test(tool));
check('2b a drop works the same as choosing, and the zone is a label for the chooser', /onDrop=/.test(tool) && /<label[^>]*data-lpc-drop/.test(tool) && /takeFiles\(Array\.from\(e\.dataTransfer\.files/.test(tool) && /takeFiles\(Array\.from\(e\.target\.files/.test(tool));
check('2c a small second chooser for the credits file alone', /data-lpc-credits-drop/.test(tool) && /accept="\.txt,\.csv"/.test(tool) && /\{W\.creditsDrop\}/.test(tool));
check('2d what it found, or why not, is said in a live region', /aria-live="polite"/.test(tool) && /data-lpc-status/.test(tool));
check('2e action chips and direction buttons, pressed when chosen, 44 px on a phone', /data-lpc-chip/.test(tool) && /data-lpc-facing/.test(tool) && (tool.match(/aria-pressed/g) ?? []).length >= 3 && (tool.match(/min-h-11/g) ?? []).length >= 4);
check('2f one speed for the page, 1 to 30, and a loop per action, used by the download', /data-lpc-speed/.test(tool) && /min=\{1\}/.test(tool) && /max=\{30\}/.test(tool) && /data-lpc-loop/.test(tool) && /lpcWithSettings\(/.test(tool));
check('2g the preview plays at 4x on the editor\'s checker, stilled when motion is reduced, with a button to play or pause', /PREVIEW_SCALE = 4/.test(tool) && /linear-gradient\(45deg, #2a2725 25%/.test(tool) && /prefers-reduced-motion: reduce/.test(tool) && /data-lpc-play/.test(tool));
check('2h the download is the library\'s zip, saved in the browser: nothing is fetched or uploaded, and nothing is marked',
  /lpcZipEntries\(/.test(tool) && /downloadAsZip\(/.test(tool) && !/fetch\(|XMLHttpRequest|sendBeacon/.test(tool) && !/aiMark|markFiles/.test(tool));
check('2i the layout before a sheet is plain cells with labels, the full sheet\'s rows in a fold, and no picture', /data-lpc-layout/.test(tool) && /LPC_ACTIONS/.test(tool) && /\{W\.fullRows\}/.test(tool) && /<details/.test(tool) && !/<img\b|url\(/.test(tool));
check('2j the sheet is read as the bytes chosen, so it goes into the zip as it came', /arrayBuffer\(\)/.test(tool) && /png: sheet\.bytes/.test(tool));
check('2m on a full sheet with Walk, the line under the chips says Walk leaves out its standing frame (HQ 2026-12-30-004); the classic line stays; the layout still shows the standing frame\'s cell',
  W?.walkNoStanding === 'Walk leaves out its standing frame, as the LPC generator does.' && W?.idleFromWalk === "Idle uses Walk's standing frame. Walk plays the other eight." &&
  /const walkNoStanding = sheet\?\.kind === 'full' && actionsFound\.some\(\(a\) => a\.name === 'walk'\);/.test(tool) && /\{walkNoStanding && <p className="[^"]*">\{W\.walkNoStanding\}<\/p>\}/.test(tool) &&
  /new Set\(\[\.\.\.action\.frames, \.\.\.\(action\.standingFrame === undefined \? \[\] : \[action\.standingFrame\]\)\]\)/.test(tool) && !/fullSheetFrames/.test(tool));
check('2k the credit line above the download, always shown, with "Not legal advice"; the files listed under the button', /\{W\.credit\}/.test(tool) && /\{W\.notLegalAdvice\}/.test(tool) && /W\.files\(/.test(tool));
check('2l a Name field, filled from the file\'s name', /data-lpc-name/.test(tool) && /lpcFileStem\(file\.name\)/.test(tool));

// ── 3. Words ──
// AUDIT's Lows on 322094ef (audit/ship-6-lpc-r1.md) and DESIGN's note (HQ room 2026-12-30-014).
check('2n LPC-L1: the sheet\'s bytes must start with the PNG signature before they are read; otherwise "This page reads PNG sheets only." and no sheet',
  /const canvas = isPngBytes\(bytes\) \? await decode\(bytes\) : null;/.test(tool) && /if \(!isPngBytes\(bytes\)\) \{\s*dropSheet\(\);\s*setLines\(\[\.\.\.notes, W\.notPng\]\);\s*return;\s*\}/.test(tool));
check('2o LPC-L2: the files listed and the files in the zip have one stem: the Name field, else the sheet\'s name',
  /lpcZipEntries\(\{ png: sheet\.bytes, fileName: sheet\.name, stem: name \|\| sheet\.name, animations, credits: credits \?\? undefined \}\)/.test(tool) &&
  /const zipName = `\$\{lpcFileStem\(name \|\| sheet\.name\)\}_godot\.zip`;/.test(tool) && /const stem = lpcFileStem\(name \|\| sheet\?\.name \|\| ''\);/.test(tool));
check('2p LPC-L3: a credits file has its own turn, so one given while a sheet is read never drops the sheet; reading ends on every way out of the sheet\'s turn',
  /const sheetTurn = useRef\(0\);/.test(tool) && /const creditsTurn = useRef\(0\);/.test(tool) && !/\bturn\.current\b/.test(tool) &&
  /const myCredits = creditFile \? \+\+creditsTurn\.current : 0;/.test(tool) && /if \(myCredits === creditsTurn\.current && \(creditsGoWith === 0 \|\| creditsGoWith === activeTurn\.current\)\) keepCredits\(c, creditsGoWith\);/.test(tool) &&
  /const mine = \+\+sheetTurn\.current;[^]*?setReading\(true\);\s*try \{/.test(tool) && /\} finally \{\s*if \(mine === sheetTurn\.current\) setReading\(false\);\s*\}/.test(tool) &&
  (tool.match(/setReading\(false\)/g) ?? []).length === 1);
check('2q DESIGN\'s note: the left-out lines take the facings whose Walk standing frame is clear', /idleClear: found\.idleClear/.test(tool) && /lpcLeftOut\(sheet\.empty, sheet\.idleClear\)/.test(tool));
// REV-LPC-L1 (build/ship6-lpc-rev.md; HQ room 2026-12-30-035): a credits file goes with one sheet.
check('2r REV-LPC-L1: a credits file goes with the sheet shown or being read when it is given, or, given before any sheet, with the next one; a new sheet given alone takes off one that went with an earlier sheet and says so; a sheet that fails hands it on to the next',
  W?.creditsCleared?.('CREDITS.txt') === "CREDITS.txt came with the last sheet, so it is not in this zip. Add this sheet's own credits file." &&
  /const activeTurn = useRef\(0\);/.test(tool) && /const creditsFor = useRef\(0\);/.test(tool) && /const creditsName = useRef<string \| null>\(null\);/.test(tool) &&
  /let creditsGoWith = activeTurn\.current;/.test(tool) &&
  /if \(myCredits === creditsTurn\.current && \(creditsGoWith === 0 \|\| creditsGoWith === activeTurn\.current\)\) keepCredits\(c, creditsGoWith\);/.test(tool) &&
  /const mine = \+\+sheetTurn\.current;\s*activeTurn\.current = mine;\s*let cleared: string \| null = null;\s*if \(creditFile\) creditsGoWith = mine;\s*else if \(creditsName\.current !== null && creditsFor\.current !== 0\) \{\s*cleared = creditsName\.current;\s*\+\+creditsTurn\.current;\s*keepCredits\(null, 0\);\s*\} else if \(creditsName\.current !== null\) creditsFor\.current = mine;/.test(tool) &&
  /const notes = \[\.\.\.\(pngs\.length > 1 \? \[W\.oneSheet\] : \[\]\), \.\.\.\(ask \? \[ask\] : \[\]\)\];/.test(tool) &&
  (tool.match(/dropSheet\(\);/g) ?? []).length === 3 && /const dropSheet = \(\) => \{\s*setSheet\(null\);\s*activeTurn\.current = 0;\s*if \(creditsFor\.current === mine\) creditsFor\.current = 0;\s*\};/.test(tool));
check('2s REV-LPC-L1: the credits line has a Remove button that takes the file out, says so, and is 44 px tall on touch',
  W?.creditsRemove === 'Remove' && W?.creditsRemoveLabel?.('CREDITS.txt') === 'Remove CREDITS.txt' && W?.creditsRemoved?.('CREDITS.txt') === 'CREDITS.txt is out of the zip.' &&
  /<button type="button" data-lpc-credits-remove="" aria-label=\{W\.creditsRemoveLabel\(credits\.name\)\} onClick=\{removeCredits\} className="[^"]*pointer-coarse:min-h-11[^"]*">\{W\.creditsRemove\}<\/button>/.test(tool) &&
  /const removeCredits = \(\) => \{\s*const gone = creditsName\.current;\s*\+\+creditsTurn\.current;\s*keepCredits\(null, 0\);\s*if \(gone\) \{\s*setCreditsNote\(W\.creditsRemoved\(gone\)\);/.test(tool) &&
  /\{!reading && creditsNote && <p ref=\{creditsNoteView\} tabIndex=\{-1\} data-lpc-credits-note="" className="[^"]*text-text-muted[^"]*">\{creditsNote\}<\/p>\}/.test(tool));
check('2t LPC-L6: once a credits file is in, the line asking for it goes; a sheet given alone asks only while no credits file is kept',
  /const askedFor = useRef<string \| null>\(null\);/.test(tool) &&
  /if \(c && askedFor\.current\) \{\s*const asked = askedFor\.current;\s*askedFor\.current = null;\s*setLines\(\(ls\) => ls\.filter\(\(l\) => l !== asked\)\);\s*\}/.test(tool) &&
  /const ask = cleared && creditsName\.current === null \? W\.creditsCleared\(cleared\) : null;\s*askedFor\.current = ask;/.test(tool) &&
  /const notes = \[\.\.\.\(pngs\.length > 1 \? \[W\.oneSheet\] : \[\]\), \.\.\.\(ask \? \[ask\] : \[\]\)\];/.test(tool));
check('2u LPC-L7: Remove takes its button away, and the focus goes to the line that says so, where the person was working',
  /const creditsNoteView = useRef<HTMLParagraphElement>\(null\);/.test(tool) &&
  /if \(gone\) \{\s*setCreditsNote\(W\.creditsRemoved\(gone\)\);\s*noteFocus\.current = true;\s*\}/.test(tool) &&
  /if \(creditsNote && noteFocus\.current\) \{\s*noteFocus\.current = false;\s*creditsNoteView\.current\?\.focus\(\);\s*\}/.test(tool) &&
  /<p ref=\{creditsNoteView\} tabIndex=\{-1\} data-lpc-credits-note="" className="[^"]*focus-visible:ring-2[^"]*">\{creditsNote\}<\/p>/.test(tool));
check('3a no em dash on the page or in the tool', !page.includes(DASH) && !tool.includes(DASH));

console.log(`\n${failed} failed`);
process.exit(failed ? 1 : 0);
