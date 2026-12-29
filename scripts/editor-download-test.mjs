// The editor's Download menu (DESIGN design/editor-crowded.md pick 1,
// design/editor-panel.md, room 2026-12-29-104; HQ 2026-12-29-083, -100):
// the sheet's layout, its pixels and its words; the keys named for the
// machine (HQ -086). Made-up art only. Run: node scripts/editor-download-test.mjs
import { build } from 'esbuild';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.editor-download-test');
await build({
  entryPoints: { dl: path.join(ROOT, 'src/lib/editorDownload.ts'), keys: path.join(ROOT, 'src/lib/editorKeys.ts') },
  bundle: true, format: 'esm', platform: 'node', outdir: OUT, outExtension: { '.js': '.mjs' }, logLevel: 'silent',
  tsconfig: path.join(ROOT, 'tsconfig.json'),
});
const D = await import(pathToFileURL(path.join(OUT, 'dl.mjs')).href);
const K = await import(pathToFileURL(path.join(OUT, 'keys.mjs')).href);

let failed = 0;
function check(name, ok, note) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || note === undefined ? '' : ` (${JSON.stringify(note).slice(0, 400)})`}`);
  if (!ok) failed++;
}

// ── 1. The layout: one row, wrapping before a row passes 4,096 px.
check('1a: 12 frames of 64 px: one row of 12', D.sheetAcross(12, 64) === 12);
check('1b: 16 frames of 256 px: 16 across would be 4,096, so all 16 fit in one row', D.sheetAcross(16, 256) === 16);
check('1c: 20 frames of 256 px: 16 across, then a second row', D.sheetAcross(20, 256) === 16 && D.sheetRows(20, 256) === 2);
check('1d: 3 frames of 300 px: 3 across (900 px)', D.sheetAcross(3, 300) === 3);
check('1e: 30 frames of 300 px: 13 across (3,900 px)', D.sheetAcross(30, 300) === 13 && D.sheetRows(30, 300) === 3);
check('1f: a frame wider than 4,096 px: one across', D.sheetAcross(4, 5000) === 1);
check('1g: the limit is 4,096', D.SHEET_MAX_PX === 4096);

// ── 2. The pixels: frames left to right, then the next row; the rest clear.
const fw = 3, fh = 2;
const frames = [1, 2, 3, 4, 5].map((n) => { const d = new Uint8ClampedArray(fw * fh * 4); for (let p = 0; p < fw * fh; p++) d.set([n * 10, p, 0, 255], p * 4); return d; });
const s = D.assembleSheet(frames, fw, fh, 2);
const at = (x, y) => [...s.data.slice((y * s.width + x) * 4, (y * s.width + x) * 4 + 4)];
check('2a: 5 frames, 2 across: 6 by 6', s.width === 6 && s.height === 6);
check('2b: frame 2 sits right of frame 1; frame 3 starts the second row', at(3, 0)[0] === 20 && at(0, 2)[0] === 30 && at(4, 3)[0] === 40 && at(2, 1)[1] === 5);
check('2c: the cell after the last frame is clear', at(3, 4)[3] === 0 && at(5, 5)[3] === 0);
check('2d: frame 5 is whole', at(0, 4)[0] === 50 && at(2, 5)[1] === 5);

// ── 3. The words (DESIGN, drafts until HQ approves).
const W = D.DOWNLOAD_WORDS;
check('3a: the button and the three items', W.button === 'Download' && W.sheet === 'Sheet (PNG)' && W.frame === 'This frame (PNG)' && W.aseprite === 'Aseprite file');
check('3b: the line under "Sheet (PNG)" with the real numbers', W.sheetLine(12, 4) === '12 frames, 4 across' && W.sheetLine(12, 12) === '12 frames in one row' && W.sheetLine(2, 2) === '2 frames in one row');
check('3c: the other lines', W.frameLine(3) === 'Frame 3 only' && W.asepriteLine === 'Keeps layers and frame timing');
check('3d: the status by the title', W.kept === 'Kept in this browser');
check('3e: the heading\'s frame count, at 1280 and on a phone', W.framesTitle(12) === ' · 12 frames' && W.framesShort(12) === ' · 12' && W.framesTitle(1) === '');
check('3f: the file names by kind (DESIGN -129): {name}.png, {name}_frame-3.png, "sprite" with no name', D.sheetFileName('Slime walk') === 'Slime walk.png' && D.sheetFileName('a/b:c') === 'a-b-c.png' && D.sheetFileName('') === 'sprite.png'
  && D.frameFileName('Slime walk', 3) === 'Slime walk_frame-3.png' && D.frameFileName('', 1) === 'sprite_frame-1.png');
check('3f2: a long name is cut at 80, never inside an emoji (REV-DM-L1)', D.sheetFileName('a'.repeat(79) + '\u{1F600}x') === 'a'.repeat(79) + '.png'
  && D.sheetFileName('b'.repeat(100)) === 'b'.repeat(80) + '.png' && D.frameFileName('c'.repeat(78) + '\u{1F600}', 2) === 'c'.repeat(78) + '\u{1F600}_frame-2.png');
check('3g: one picture: "Image (PNG)" with its size under it (DESIGN -129)', W.image === 'Image (PNG)' && W.imageLine(64, 32) === '64 × 32');

// ── 4. The keys, named for the machine (HQ -086).
check('4a: Cmd on a Mac, Ctrl elsewhere', K.keyCombo(true, 'Z') === 'Cmd+Z' && K.keyCombo(false, 'Z') === 'Ctrl+Z');
check('4b: with Shift', K.keyCombo(true, 'Shift', 'Z') === 'Cmd+Shift+Z' && K.keyCombo(false, 'Shift', 'Z') === 'Ctrl+Shift+Z');
check('4c: a Mac, an iPad and an iPhone count as Apple; Windows, Linux and Android do not',
  ['Mozilla/5.0 (Macintosh; Intel Mac OS X 14_2)', 'Mozilla/5.0 (iPad; CPU OS 17_0)', 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)'].every((ua) => K.isAppleAgent(ua))
  && ['Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Mozilla/5.0 (X11; Linux x86_64)', 'Mozilla/5.0 (Linux; Android 14)'].every((ua) => !K.isAppleAgent(ua)));
check('4d: the undo and redo titles', K.undoTitle(true) === 'Undo (Cmd+Z)' && K.undoTitle(false) === 'Undo (Ctrl+Z)' && K.redoTitle(true) === 'Redo (Cmd+Shift+Z)' && K.redoTitle(false) === 'Redo (Ctrl+Shift+Z)');

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
