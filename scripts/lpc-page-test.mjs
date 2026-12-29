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

// ── 1. The page ──
check('1a its title and description, within 60 and 155 characters',
  W?.metaTitle === 'LPC Spritesheet to Godot 4: Free Converter | SpriteBrew' && W.metaTitle.length <= 60 &&
  W?.metaDescription === 'Drop an LPC character sheet and get Godot 4 files: the sheet, its SpriteFrames and a starter scene. Free, in your browser, nothing uploaded.' && W.metaDescription.length <= 155, [W?.metaTitle, W?.metaDescription?.length]);
check('1b the page uses them, and shows its heading, the tool, the not-the-LPC-project line and the licenses line',
  /pageMetadata\(W\.metaTitle, W\.metaDescription\)/.test(page) && /\{W\.title\}/.test(page) && /<LpcToGodot \/>/.test(page) && /\{W\.notTheProject\}/.test(page) && /\{W\.licenses\}/.test(page));
check('1c public and in the sitemap', /SITEMAP_PATHS = \[[^\]]*'\/lpc-to-godot'[^\]]*\]/.test(read('src/lib/seo.ts')) && !/NOINDEX|robots/.test(page));

// ── 2. The tool ──
check('2a one chooser takes the sheet and a credits file: PNG, CSV or text, several at once', /'use client'/.test(tool) && /type="file"/.test(tool) && /\bmultiple\b/.test(tool) && /accept="image\/png,\.png,\.csv,\.txt"/.test(tool));
check('2b a drop works the same as choosing, and the zone is a label for the chooser', /onDrop=/.test(tool) && /<label[^>]*data-lpc-drop/.test(tool) && /takeFiles\(Array\.from\(e\.dataTransfer\.files/.test(tool) && /takeFiles\(Array\.from\(e\.target\.files/.test(tool));
check('2c what it found, or why not, is said in a live region', /aria-live="polite"/.test(tool) && /data-lpc-status/.test(tool));
check('2d the actions play at the sheet\'s speed, stilled when motion is reduced, with a button to play or pause', /LPC_FPS/.test(tool) && /prefers-reduced-motion: reduce/.test(tool) && /data-lpc-play/.test(tool) && /aria-pressed/.test(tool));
check('2e the download is the library\'s zip, saved in the browser: nothing is fetched or uploaded, and nothing is marked',
  /lpcZipEntries\(/.test(tool) && /downloadAsZip\(/.test(tool) && !/fetch\(|XMLHttpRequest|sendBeacon/.test(tool) && !/aiMark|markFiles/.test(tool));
check('2f the layout picture is a plain grid, labelled by action, with no picture in it', /data-lpc-layout/.test(tool) && /LPC_ACTIONS\.map/.test(tool) && !/<img\b|backgroundImage/.test(tool));
check('2g the sheet is read from the file the person chose, as bytes, so it goes into the zip as it came', /arrayBuffer\(\)/.test(tool) && /png: sheet\.bytes/.test(tool));

// ── 3. Words ──
check('3a no em dash on the page or in the tool', !page.includes(DASH) && !tool.includes(DASH));

console.log(`\n${failed} failed`);
process.exit(failed ? 1 : 0);
