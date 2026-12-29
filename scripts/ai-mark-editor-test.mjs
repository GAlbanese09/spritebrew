// scripts/ai-mark-editor-test.mjs
//
// The editor's own downloads carry the hidden AI mark (specs/ai-mark.md
// section 1; HQ room 2026-12-29-356 item 1: BUILD's four lines in
// PixelEditorBody.tsx, BUILD-2 reviews them). Save and Download PNG, the
// Download menu's Sheet and This frame, and Send to Animator take the editor
// sprite's source (editorAiMark.ts); the Aseprite download stays unmarked in
// version one. Runs editorAiMark.ts from an esbuild bundle in
// local/.ai-mark-editor-test/ (gitignored) and reads the body's source. Run
// from the repo root: `node scripts/ai-mark-editor-test.mjs`.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.ai-mark-editor-test');

let failed = 0;
function check(name, ok, note) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || note === undefined ? '' : ` (${JSON.stringify(note).slice(0, 300)})`}`);
  if (!ok) failed++;
}
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
function body(src, name) {
  const at = src.indexOf(`const ${name} = useCallback(`);
  if (at < 0) return '';
  const end = src.indexOf('\n  }, [', at);
  return src.slice(at, end < 0 ? undefined : end);
}

// ─── 1. The editor sprite's source ───

let E, ES;
try {
  // One bundle, so the test sets the same store editorMarkNow reads.
  await build({
    stdin: { contents: "export { editorMarkNow } from './src/components/sprites/editorAiMark';\nexport { useEditorStore } from './src/components/sprites/editorStore';", resolveDir: ROOT, loader: 'ts' },
    bundle: true, platform: 'node', format: 'esm', outfile: path.join(OUT, 'editorAiMark.mjs'), logLevel: 'silent',
    tsconfig: path.join(ROOT, 'tsconfig.json'),
    external: ['react', 'react/*', 'react-dom', 'react-dom/*', 'zustand', 'zustand/*'],
  });
  E = await import(pathToFileURL(path.join(OUT, 'editorAiMark.mjs')).href);
  ES = E.useEditorStore;
} catch (err) {
  check('0 editorAiMark builds', false, String(err && err.message));
}
if (E && ES) {
  // One frame, one layer: changed when its pixels differ from the opening.
  const opened = new Uint8ClampedArray([0, 0, 0, 0, 40, 80, 160, 255]);
  const set = (s, pixels = opened) => ES.setState({ pixels: new Uint8ClampedArray(pixels), originalPixels: new Uint8ClampedArray(opened), frames: [], loadedFrames: [], layers: [], loadedLayers: [], historyIndex: 0, hasAttemptedEdit: false, ...s });
  const painted = [255, 0, 0, 255, 40, 80, 160, 255];
  const made = { createdAt: 7, action: 'created', editedByPerson: false };
  set({ source: { kind: 'generation', aiMark: made } });
  check('1a a result opened and not changed: as made', JSON.stringify(E.editorMarkNow()) === JSON.stringify(made));
  set({ source: { kind: 'generation', aiMark: made } }, painted);
  check('1b its pixels changed since it opened: edited by a person', E.editorMarkNow().editedByPerson === true && E.editorMarkNow().createdAt === 7);
  set({ source: { kind: 'gallery', aiMark: made }, hasAttemptedEdit: true, historyIndex: 2 });
  check('1c a stroke cancelled or undone back to the opening is no change (BUILD-2 -359)', E.editorMarkNow().editedByPerson === false);
  set({ source: { kind: 'gallery', aiMark: made }, originalPixels: null });
  check('1c2 an unknown opening counts as changed, as Save does', E.editorMarkNow().editedByPerson === true);
  set({ source: { kind: 'blank' } }, painted);
  check('1d a blank sprite: no mark', E.editorMarkNow() === null);
  set({ source: { kind: 'upload' } }, painted);
  check('1e an upload without our mark: no mark', E.editorMarkNow() === null);
  set({ source: null }, painted);
  check('1f no source: no mark', E.editorMarkNow() === null);

  // HQ 2026-12-29-364 items 1 and 2 (BUILD-2 -363): the picture Save would
  // write decides, and per file: the shown frame's own change for a file of
  // the shown frame, the whole picture for the Sheet.
  const st = () => ES.getState();
  const px = (v) => new Uint8ClampedArray([v, 0, 0, 255, v, 0, 0, 255]);
  const two = () => st().loadFrames([{ id: 'f1', pixels: px(10), durationMs: 100 }, { id: 'f2', pixels: px(20), durationMs: 100 }], 2, 1, { source: { kind: 'gallery', aiMark: made } });
  two();
  check('1g two frames as opened: the shown frame and the Sheet as made', E.editorMarkNow('shown').editedByPerson === false && E.editorMarkNow('sheet').editedByPerson === false);
  // Frame 2 painted (its stored pixels changed), frame 1 shown and untouched.
  ES.setState({ frames: st().frames.map((f) => (f.id === 'f2' ? { ...f, pixels: px(99), cels: undefined } : f)) });
  check('1h frame 1 shown, untouched, frame 2 painted: frame 1\'s own file says as made, the Sheet edited (per file)', E.editorMarkNow('shown').editedByPerson === false && E.editorMarkNow('sheet').editedByPerson === true && E.editorMarkNow().editedByPerson === true);
  st().setActiveFrame(1);
  check('1i frame 2 shown: its own file says edited', E.editorMarkNow('shown').editedByPerson === true && E.editorMarkNow('sheet').editedByPerson === true);
  two();
  const added = typeof st().addLayer === 'function' ? st().addLayer() : false;
  check('1j an empty layer added changes no picture: as made (B2-AIM-L1)', added && E.editorMarkNow('sheet').editedByPerson === false && E.editorMarkNow('shown').editedByPerson === false, { added, sheet: E.editorMarkNow('sheet') });
  // REV-AIM-L3 (HQ 2026-12-29-370): a group opened from the Slicer, where a
  // person saved frame 1 before. Frame 2's own file says as made; frame 1's
  // and the Sheet say edited.
  const fromSlicer = (edited) => st().loadFrames([{ id: 'f1', pixels: px(10), durationMs: 100 }, { id: 'f2', pixels: px(20), durationMs: 100 }], 2, 1, { source: { kind: 'sheet-import', aiMark: made, ...(edited ? { editedFrames: edited } : {}) } });
  fromSlicer(['f1']);
  st().setActiveFrame(1);
  check('1k REV-AIM-L3 a Slicer group, frame 1 saved before, frame 2 shown: frame 2\'s file as made, the Sheet edited', E.editorMarkNow('shown').editedByPerson === false && E.editorMarkNow('sheet').editedByPerson === true, { shown: E.editorMarkNow('shown'), sheet: E.editorMarkNow('sheet') });
  st().setActiveFrame(0);
  check('1l frame 1 shown: its file says edited, though unchanged since it opened', E.editorMarkNow('shown').editedByPerson === true);
  fromSlicer(null);
  check('1m a Slicer group with no frame saved before: as made', E.editorMarkNow('shown').editedByPerson === false && E.editorMarkNow('sheet').editedByPerson === false);
  fromSlicer(['f9']);
  check('1n a saved frame no longer in the editor counts for nothing', E.editorMarkNow('sheet').editedByPerson === false);
  // AUDIT S4AIM-L3 and L4 (ship 5): timing alone changes no PNG; a frame
  // copied from an AI frame as made is the AI's picture.
  two();
  ES.setState({ frames: st().frames.map((f) => ({ ...f, durationMs: f.durationMs + 50 })) });
  check('1o S4AIM-L3 only the timing changed: the Sheet and the shown frame as made', E.editorMarkNow('sheet').editedByPerson === false && E.editorMarkNow('shown').editedByPerson === false, { sheet: E.editorMarkNow('sheet') });
  two();
  ES.setState({ frames: [...st().frames, { ...st().frames[0], id: 'f1copy', cels: undefined, pixels: px(10) }] });
  st().setActiveFrame(2);
  check('1p S4AIM-L4 a copy of an AI frame as made, shown: its file as made; the Sheet, with a frame more, edited', E.editorMarkNow('shown').editedByPerson === false && E.editorMarkNow('sheet').editedByPerson === true, { shown: E.editorMarkNow('shown'), sheet: E.editorMarkNow('sheet') });
  st().setActiveFrame(0);
  ES.setState({ frames: st().frames.map((f) => (f.id === 'f1copy' ? { ...f, pixels: px(77) } : f)) });
  st().setActiveFrame(2);
  check('1q a copy painted afterwards: edited', E.editorMarkNow('shown').editedByPerson === true);
  fromSlicer(['f1']);
  ES.setState({ frames: [...st().frames, { ...st().frames[0], id: 'f1copy', cels: undefined, pixels: px(10) }] });
  st().setActiveFrame(2);
  check('1r a copy of a frame a person saved in the Slicer: edited', E.editorMarkNow('shown').editedByPerson === true);
}

// ─── 2. The four lines ───

const B = read('src/components/sprites/PixelEditorBody.tsx');
// Per file (HQ -364 item 2): the shown frame's own change for Save and Download PNG, This frame and Send to Animator; the whole picture for the Sheet.
check('2a Save and Download PNG: the shown frame', /savePicture\(dataUrl, `spritebrew-edit-[^`]*`, editorMarkNow\('shown'\)\)/.test(body(B, 'doSaveAsDownload')));
check('2b the Download menu\'s Sheet (PNG): the whole picture', /savePicture\(pixelsToPngDataUrl\(sheet\.data, sheet\.width, sheet\.height\), sheetFileName\(st\.projectName\), editorMarkNow\('sheet'\)\)/.test(body(B, 'doSheetDownload')));
check('2c the Download menu\'s This frame (PNG): the shown frame', /savePicture\(dataUrl, frameFileName\(st\.projectName, st\.activeFrame \+ 1\), editorMarkNow\('shown'\)\)/.test(body(B, 'doFrameDownload')));
check('2d Send to Animator hands the card the shown frame\'s source', /setGeneratedImage\(dataUrl, dataUrl, editorMarkNow\('shown'\)\)/.test(body(B, 'handleSendToAnimator')));
check('2e the Aseprite download stays unmarked in version one', !/editorMarkNow|savePicture|markBlob/.test(body(B, 'doAsepriteDownload')));
check('2f no other place in the body writes a download name', (B.match(/a\.download = /g) || []).length === 1);
check('3 no em dash in the editor\'s new lines or this test', !read('src/components/sprites/editorAiMark.ts').includes('\u2014') && !read('scripts/ai-mark-editor-test.mjs').includes('\u2014') &&
  !B.split('\n').filter((l) => /editorMarkNow|savePicture/.test(l)).join('\n').includes('\u2014'));

console.log(`\n${failed} failed`);
process.exit(failed ? 1 : 0);
