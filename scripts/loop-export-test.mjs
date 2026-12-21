// scripts/loop-export-test.mjs
//
// Offline tests for src/lib/loopExport.ts, "generate here, polish anywhere"
// (HQ 2026-12-10-031; ENG -023): the Animate result card's loop, as it plays,
// carried to the Slicer and written for Aseprite, Unity and Godot.
// 1. The Slicer's hints for the loop: its frame count, rows and speed.
// 2. The card keeps its own hints while the Slicer works on a loop sent
//    from it, and the Slicer loads the loop only for the card it came from.
// 3. The speed the Slicer's Auto-assign takes from the hints.
// 4. The animation's name, from the action the card knows.
// 5. The export options for the writers: one animation, the frames as
//    played, the loop's speed.
// 6. Through the real exportAseprite and exportGodot (exportEngine.ts) under
//    a stand-in DOM: the tag, the durations, the .tres's name, speed and loop.
// 7. Source pins: AnimationPanel.tsx takes the hints' speed.
// 8. The card's menu, in DESIGN's words.
// 9. The store (AUDIT engine-downloads-1 r1 H1, L9, L10): any other change of
//    the card's picture drops the loop and gives the card its hints back.
// 10. Source pins for the card, the menu and the Slicer (r1 M1, L1 to L6,
//     L10).
// Run from the repo root: `node scripts/loop-export-test.mjs`. Bundles with
// esbuild into local/.loop-export-test/ (gitignored). Prints only case names
// and pass or fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'local', '.loop-export-test');
fs.mkdirSync(OUT_DIR, { recursive: true });

let failed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  ${JSON.stringify(detail)}`}`);
  if (!ok) failed++;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// A check whose code is not there yet fails rather than stopping the run.
const T = (f) => { try { return f(); } catch { return false; } };

// The writers' two browser-bound modules, stood in as export-engine-test does.
fs.writeFileSync(path.join(OUT_DIR, 'downloadUtils.stub.mjs'), `
const captured = (globalThis.__exportCaptured ??= []);
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
export function sanitizeFilename(name) { return String(name).toLowerCase().replace(/[^a-z0-9_.-]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, ''); }
export function resizeFrame(_c, w, h) { return canvas(w, h); }
export function assembleGridSheet(frames, cols, padding) {
  const fw = frames[0].width, fh = frames[0].height, rows = Math.ceil(frames.length / cols);
  return canvas(cols * fw + (cols - 1) * padding, rows * fh + (rows - 1) * padding);
}
export function assembleStripSheet(frames) { return canvas(frames.reduce((a, f) => a + f.width, 0), frames[0].height); }
export async function canvasToBlob(c) { return { png: true, w: c.width, h: c.height }; }
export function downloadFile(data, name) { captured.push({ name, data }); }
export async function downloadAsZip(files, name) { captured.push({ zip: name, files }); }
`);
fs.writeFileSync(path.join(OUT_DIR, 'spriteUtils.stub.mjs'), `
export async function loadImage(url) {
  const m = /^img:(\\d+)x(\\d+)(?::\\d+)?$/.exec(url);
  if (!m) throw new Error('bad url ' + url);
  return { naturalWidth: Number(m[1]), naturalHeight: Number(m[2]) };
}
`);
const stubs = {
  name: 'stubs',
  setup(b) {
    b.onResolve({ filter: /^@\/lib\/downloadUtils$/ }, () => ({ path: path.join(OUT_DIR, 'downloadUtils.stub.mjs') }));
    b.onResolve({ filter: /^@\/lib\/spriteUtils$/ }, () => ({ path: path.join(OUT_DIR, 'spriteUtils.stub.mjs') }));
  },
};
class FakeCanvas {
  constructor() { this._w = 300; this._h = 150; }
  get width() { return this._w; }
  set width(v) { this._w = Math.max(0, Math.trunc(Number(v)) || 0); }
  get height() { return this._h; }
  set height(v) { this._h = Math.max(0, Math.trunc(Number(v)) || 0); }
  getContext() {
    const w = () => this._w;
    const h = () => this._h;
    return {
      imageSmoothingEnabled: true,
      drawImage() {},
      getImageData() { return { width: w(), height: h(), data: new Uint8ClampedArray(w() * h() * 4) }; },
      putImageData() {},
      fillRect() {},
      clearRect() {},
    };
  }
}
globalThis.document = { createElement: (tag) => { if (tag !== 'canvas') throw new Error(tag); return new FakeCanvas(); } };

let L;
let engine;
try {
  await build({
    entryPoints: [path.join(ROOT, 'src/lib/loopExport.ts'), path.join(ROOT, 'src/lib/exportEngine.ts')],
    bundle: true, format: 'esm', platform: 'node', outdir: OUT_DIR, outExtension: { '.js': '.mjs' }, logLevel: 'silent',
    alias: { '@': path.join(ROOT, 'src') },
    plugins: [stubs],
  });
  L = await import(pathToFileURL(path.join(OUT_DIR, 'loopExport.mjs')).href);
  engine = await import(pathToFileURL(path.join(OUT_DIR, 'exportEngine.mjs')).href);
} catch (e) {
  check('loopExport.ts builds and loads', false, String(e).slice(0, 200));
  console.log(`\n${failed} FAILED`);
  process.exit(1);
}
const captured = (globalThis.__exportCaptured ??= []);

const JUMP = { source: 'animate', animationType: 'jump', frameCount: 8, directional: false, frameSize: 128 };
// DESIGN's words for r1 L6 and L7 (asked in room 2026-12-10-044; DESIGN -045).
const ASEPRITE_LINE = 'A zip: the .aseprite file (frames, timing and one tag) with its PNG and JSON.';
const SLICER_LINE = "Could not make the loop's sheet. Try again, or press Reset to send the whole sheet.";

// 1. The Slicer's hints for the loop as it plays.
{
  const h = L.loopSlicerHints(JUMP, 5, 4, 12);
  check('1a: the loop\'s hints: 5 frames, its speed 12, the frame size and the rest kept', same(h, { ...JUMP, frameCount: 5, fps: 12 }), h);
  check('1b: the card\'s hints are not changed', JUMP.frameCount === 8 && JUMP.fps === undefined, JUMP);
  const withGrid = { ...JUMP, rows: 2, cols: 4 };
  check('1c: rows follow the frames left, in the sheet\'s columns (5 in 4 columns: 2 rows)', L.loopSlicerHints(withGrid, 5, 4, 8).rows === 2 && L.loopSlicerHints(withGrid, 5, 4, 8).cols === 4);
  check('1d: 3 frames in 4 columns: 1 row', L.loopSlicerHints(withGrid, 3, 4, 8).rows === 1, L.loopSlicerHints(withGrid, 3, 4, 8));
  check('1e: no rows in the card\'s hints: none added', !('rows' in L.loopSlicerHints(JUMP, 5, 4, 8)));
}

// 2. The card keeps its own hints; the Slicer loads the loop only for its card.
{
  const loopHints = L.loopSlicerHints(JUMP, 5, 4, 12);
  const loop = { from: 'data:card', image: 'data:loop', hints: loopHints, cardHints: JUMP };
  check('2a: while the Slicer has the loop, the card reads its own hints', L.cardHintsOf(loopHints, loop, 'data:card') === JUMP);
  check('2b: the same by value (a saved slicer session gives a copy)', L.cardHintsOf({ ...loopHints }, loop, 'data:card') === JUMP);
  const fresh = { ...JUMP, frameCount: 6 };
  check('2c: a new result\'s hints win (another generation or a history pick)', L.cardHintsOf(fresh, loop, 'data:card') === fresh);
  check('2d: another picture on the card: the store\'s hints', L.cardHintsOf(loopHints, loop, 'data:other') === loopHints);
  check('2e: no loop sent: the store\'s hints', L.cardHintsOf(JUMP, null, 'data:card') === JUMP);
  check('2f: hints cleared (a file uploaded in the Slicer): none', L.cardHintsOf(null, loop, 'data:card') === null);
  check('2g: the Slicer loads the loop for the card it came from', L.slicerImageOf(loop, 'data:card') === 'data:loop');
  check('2h: and the picture itself for any other', L.slicerImageOf(loop, 'data:other') === 'data:other' && L.slicerImageOf(null, 'data:card') === 'data:card');
  check('2i: nothing to load: null', L.slicerImageOf(loop, null) === null);
  // r1 L5: the same picture at a new speed is a new hand-over.
  check('2j: a hand-over is the picture the Slicer loads and the loop\'s speed', T(() => same(L.handOverOf(loop, 'data:card'), { image: 'data:loop', fps: 12 }) && same(L.handOverOf(loop, 'data:other'), { image: 'data:other' }) && L.handOverOf(loop, null) === null));
  const unedited8 = { from: 'data:card', image: 'data:card', hints: { ...loopHints, fps: 8 }, cardHints: JUMP };
  const unedited16 = { ...unedited8, hints: { ...loopHints, fps: 16 } };
  check('2k: the same picture at another speed is not the same hand-over; the same both ways is', T(() => !L.sameHandOver(L.handOverOf(unedited8, 'data:card'), L.handOverOf(unedited16, 'data:card'))
    && L.sameHandOver(L.handOverOf(unedited8, 'data:card'), L.handOverOf({ ...unedited8 }, 'data:card'))
    && L.sameHandOver(L.handOverOf(null, 'data:x'), L.handOverOf(null, 'data:x')) && !L.sameHandOver(null, L.handOverOf(null, 'data:x'))));
  check('2l: hints put back when a loop is forgotten: the card\'s, also from a copy; anything else stays', T(() => L.hintsWithoutLoop(loopHints, loop) === JUMP && L.hintsWithoutLoop({ ...loopHints }, loop) === JUMP && L.hintsWithoutLoop(fresh, loop) === fresh && L.hintsWithoutLoop(null, loop) === null));
}

// 3. The speed the Slicer's Auto-assign takes.
check('3a: the hints\' speed', L.hintFps({ ...JUMP, fps: 12 }, 10) === 12);
check('3b: no speed in the hints: the type\'s default', L.hintFps(JUMP, 10) === 10 && L.hintFps(null, 6) === 6);
check('3c: a speed that is not a whole number above 0 is not used', [0, -3, 2.5, NaN, Infinity].every((v) => L.hintFps({ ...JUMP, fps: v }, 10) === 10));

// 4. The animation's name, from the action the card knows.
check('4a: Jump, Destroy, Walk, Subtle Motion', same(['jump', 'destroy', 'walk', 'subtle'].map((t) => L.loopAnimationName({ ...JUMP, animationType: t })), ['Jump', 'Destroy', 'Walk', 'Subtle Motion']));
check('4b: a Custom Action is "Custom" (DESIGN 2026-12-10-035)', L.loopAnimationName({ ...JUMP, animationType: 'custom' }) === 'Custom');
check('4c: an unknown type or no hints: "Animation"', same([L.loopAnimationName({ ...JUMP, animationType: 'zap' }), L.loopAnimationName(null)], ['Animation', 'Animation']));

// 5. The export options for the writers.
const URLS = ['img:128x128:0', 'img:128x128:1', 'img:128x128:2', 'img:128x128:1', 'img:128x128:3'];
const o = L.loopExportOptions(URLS, 128, 128, 12, JUMP);
{
  const a = o.animations;
  check('5a: one animation, named after the action, its type, the loop\'s speed, looping', a.length === 1 && a[0].name === 'Jump' && a[0].type === 'jump' && a[0].fps === 12 && a[0].loop === true, a.map((x) => [x.name, x.type, x.fps, x.loop]));
  check('5b: the frames as played, a duplicate kept (5 frames, each its own id)', a[0].frames.length === 5 && new Set(a[0].frames.map((f) => f.id)).size === 5);
  check('5c: each frame\'s picture, in order', same(a[0].frames.map((f) => o.frameDataUrls.get(f.id)), URLS));
  check('5d: each frame 128 by 128, at the loop\'s duration (1000 / 12, rounded)', a[0].frames.every((f) => f.width === 128 && f.height === 128 && f.duration === 83), a[0].frames[0]);
  check('5e: the writers\' settings: no padding, no power of two, metadata in, 128 px frames', o.padding === 0 && o.powerOfTwo === false && o.includeMetadata === true && o.frameWidth === 128 && o.frameHeight === 128);
  check('5f: the files are named after the action through exportNames.ts, as DESIGN asked (the export page names its own after the sheet): jump', o.sheetName === 'jump', o.sheetName);
  const dur = (fps) => L.loopExportOptions(URLS, 128, 128, fps, JUMP).animations[0].frames[0].duration;
  check('5h: durations round, not cut (r1 L10): 7, 13 and 24 fps give 143, 77 and 42 ms', dur(7) === 143 && dur(13) === 77 && dur(24) === 42, [dur(7), dur(13), dur(24)]);
  check('5i: and keep the writers\' 20 ms floor, as the editor does (r1 L11): 60 fps gives 20 ms; 1 fps 1000', dur(60) === 20 && dur(1) === 1000, [dur(60), dur(1)]);
  check('5g: Subtle Motion: subtle_motion; Custom: custom', L.loopExportOptions(URLS, 128, 128, 4, { ...JUMP, animationType: 'subtle' }).sheetName === 'subtle_motion' && L.loopExportOptions(URLS, 128, 128, 4, { ...JUMP, animationType: 'custom' }).sheetName === 'custom');
}

// 6. Through the real writers.
{
  captured.length = 0;
  await engine.exportAseprite(o);
  const z = captured[captured.length - 1];
  const names = z && z.files ? z.files.map((f) => f.name).sort() : [];
  check('6a: Aseprite: one zip with the PNG, the JSON and the .aseprite', !!z && z.zip === 'spritebrew_export_aseprite.zip' && same(names, ['jump.aseprite', 'jump.json', 'jump.png']), { zip: z && z.zip, names });
  const json = JSON.parse(z.files.find((f) => f.name.endsWith('.json')).data);
  check('6b: one tag named after the action over all 5 frames', same(json.meta.frameTags.map((t) => [t.name, t.from, t.to]), [['Jump', 0, 4]]), json.meta.frameTags);
  check('6c: every frame at the loop\'s speed (83 ms at 12)', json.frames.length === 5 && json.frames.every((f) => f.duration === 83), json.frames.map((f) => f.duration));
  captured.length = 0;
  await engine.exportGodot(o);
  const g = captured[captured.length - 1];
  const tres = g && g.files ? g.files.find((f) => f.name.endsWith('.tres')).data : '';
  check('6d: Godot: one zip with the PNG, the .tres and the starter scene (export check G2, G3)', !!g && g.zip === 'spritebrew_export_godot.zip' && same(g.files.map((f) => f.name).sort(), ['jump.png', 'jump.tres', 'jump.tscn']));
  check('6e: the SpriteFrames animation: named "Jump", speed 12, looping, 5 frames',
    /"name": "Jump"/.test(tres) && /"speed": 12\.0/.test(tres) && /"loop": true/.test(tres) && (tres.match(/"texture": SubResource/g) || []).length === 5, tres.slice(-300));
  captured.length = 0;
  await engine.exportGodot(L.loopExportOptions(URLS, 128, 128, 60, JUMP));
  const g60 = captured[captured.length - 1];
  const tres60 = g60 && g60.files ? g60.files.find((f) => f.name.endsWith('.tres')).data : '';
  const durs60 = (tres60.match(/"duration": [\d.]+/g) || []);
  check('6f: at 60 fps the .tres plays one speed: every frame "duration": 1.0 (r1 L11)', durs60.length === 5 && durs60.every((d) => d === '"duration": 1.0'), durs60);
}

// 8. The card's menu, in DESIGN's words (2026-12-10-035): three items, each
//    with its line; Unity's and Godot's are the export page's own presets.
{
  let presets;
  try {
    await build({ entryPoints: [path.join(ROOT, 'src/lib/exportPresets.ts')], bundle: true, format: 'esm', platform: 'node', outfile: path.join(OUT_DIR, 'exportPresets.mjs'), logLevel: 'silent', alias: { '@': path.join(ROOT, 'src') }, plugins: [stubs] });
    presets = await import(pathToFileURL(path.join(OUT_DIR, 'exportPresets.mjs')).href);
  } catch { presets = null; }
  const summary = (id) => presets?.ENGINE_PRESETS.find((p) => p.id === id)?.summary;
  const items = L.ENGINE_DOWNLOADS ?? [];
  check('8a: three items: Aseprite (.aseprite), Unity, Godot 4', same(items.map((i) => [i.id, i.label]), [['aseprite', 'Aseprite (.aseprite)'], ['unity', 'Unity'], ['godot', 'Godot 4']]), items);
  check('8b: Aseprite\'s line (DESIGN 2026-12-10-045, r1 L7)', items[0]?.line === ASEPRITE_LINE, items[0]?.line);
  check('8c: Unity\'s and Godot\'s lines are the export page\'s own summaries', !!summary('unity') && items[1]?.line === summary('unity') && !!summary('godot') && items[2]?.line === summary('godot'));
  check('8d: the button, its name for a screen reader, and the error line', L.DOWNLOAD_FOR_NAME === 'Download for an editor or engine'
    && L.ENGINE_ERROR === 'Could not make the files. Try again, or use Send to Slicer and export from there.');
  check('8e: Send to Slicer\'s own failure line (r1 L6)', L.SLICER_ERROR === SLICER_LINE, L.SLICER_ERROR);
}

// 7. Source pins: AnimationPanel.tsx takes the hints' speed where the hints
//    or the Animate action name the row.
{
  const src = fs.readFileSync(path.join(ROOT, 'src/components/sprites/AnimationPanel.tsx'), 'utf8');
  check('7a: the hints\' row takes their speed', src.includes('fps: hintFps(sheetMetadata, metaType.defaultFps),'));
  check('7b: an Animate result laid out by hand takes it too', src.includes('fps: hintFps(sheetMetadata, ANIMATION_TYPES.find((t) => t.id === info.type)?.defaultFps ?? info.fps),'));
}

// 9. The store (r1 H1, L9, L10 M6): a loop sent to the Slicer lasts only
//    while the card's picture is the one it was cut from. Any other change of
//    the picture (an editor save, a hand-off of another picture, a new result,
//    Generate Another) drops it and gives the card its hints back.
{
  let useSpriteStore = null;
  try {
    const outfile = path.join(OUT_DIR, 'spriteStore.mjs');
    await build({ entryPoints: [path.join(ROOT, 'src/stores/spriteStore.ts')], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent', alias: { '@': path.join(ROOT, 'src') } });
    ({ useSpriteStore } = await import(pathToFileURL(outfile).href));
  } catch (e) {
    check('9: the store builds and loads', false, String(e).slice(0, 200));
  }
  if (useSpriteStore) try {
    const s = () => useSpriteStore.getState();
    const fresh = () => useSpriteStore.setState(useSpriteStore.getInitialState(), true);
    const send = (from) => {
      s().setWorkingImage(from);
      const loop = { from, image: 'L:' + from, hints: L.loopSlicerHints(JUMP, 5, 4, 12), cardHints: JUMP };
      s().setSlicerLoop(loop);
      return loop;
    };
    const start = () => { fresh(); s().setGeneratedImage('U', 'D'); s().setCurrentSheetMetadata(JUMP); return send('D'); };

    let loop = start();
    check('9a: Send to Slicer: the store holds the loop and its hints', s().slicerLoop === loop && s().currentSheetMetadata === loop.hints);
    s().saveEditedImage('E');
    check('9b: an editor save on the card drops the loop and gives the card its 8-frame hints back (r1 H1)', s().slicerLoop === null && s().currentSheetMetadata === JUMP, { loop: s().slicerLoop, hints: s().currentSheetMetadata });
    loop = send('E');
    s().setWorkingImage('E-bg');
    check('9c: a hand-off of another picture does the same', s().slicerLoop === null && s().currentSheetMetadata === JUMP);
    loop = send('E-bg');
    s().showCardVersion('before');
    check('9d: Before edit is a view change: the loop stays for the Slicer, and the card reads its own hints', s().slicerLoop === loop && L.cardHintsOf(s().currentSheetMetadata, s().slicerLoop, s().generatedImageDataUrl) === JUMP);
    s().setWorkingImage('E-bg');
    check('9e: handing the same picture again keeps the loop (Send to Slicer sets the picture first)', s().slicerLoop === loop);
    s().setGeneratedImage('U2', 'D2');
    const next = { ...JUMP, frameCount: 6 };
    s().setCurrentSheetMetadata(next);
    check('9f: a new result drops the loop; its own hints stand', s().slicerLoop === null && s().currentSheetMetadata === next);
    loop = start();
    s().clearGeneratedImage();
    check('9g: Generate Another drops it and puts the card\'s hints back', s().slicerLoop === null && s().currentSheetMetadata === JUMP);
    loop = start();
    s().restoreSheetSession({ spriteSheet: null, animations: [], frameDataUrls: new Map(), currentSheetMetadata: { ...loop.hints }, generationStyle: null });
    s().saveEditedImage('E3');
    check('9h: the same from a saved slicer session\'s copy of the loop\'s hints (by value)', s().slicerLoop === null && s().currentSheetMetadata === JUMP, s().currentSheetMetadata);
    loop = start();
    s().setSlicerLoop(null);
    check('9i: forgetting a loop puts the card\'s hints back (r1 L10, M6)', s().slicerLoop === null && s().currentSheetMetadata === JUMP);
    loop = start();
    s().setCurrentSheetMetadata(next);
    s().setSlicerLoop(null);
    check('9j: hints the Slicer replaced meanwhile stay', s().currentSheetMetadata === next);
    // r1 L9: the card's loop edit is kept with the result in the store.
    fresh();
    const edit = { src: 'D', frames: 8, seq: { order: [1, 2], mode: 'loop', fps: 12 } };
    s().setCardLoopEdit(edit);
    check('9k: the card\'s loop edit is kept in the store (r1 L9)', s().cardLoopEdit === edit);
    s().clearGeneratedImage();
    check('9l: Generate Another forgets it', s().cardLoopEdit === null);
  } catch (e) {
    check('9: the store runs these steps', false, String(e).slice(0, 160));
  }
}

// 10. Source pins, comments stripped (r1 M1, L1 to L6, L9, L10).
{
  const strip = (src) => src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n').map((l) => l.replace(/(^|[^:'"`])\/\/.*$/, '$1')).join('\n');
  const read = (rel) => strip(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
  const card = read('src/components/sprites/GenerationResult.tsx');
  const menu = read('src/components/sprites/EngineDownloadMenu.tsx');
  const upload = read('src/app/upload/page.tsx');
  const fn = (src, name) => {
    const at = src.indexOf(`const ${name} = useCallback(`);
    if (at < 0) return '';
    const end = src.indexOf('\n  }, [', at);
    return end < 0 ? '' : src.slice(at, src.indexOf(']);', end) + 3);
  };
  const send = fn(card, 'handleSendToSlicer');
  const dl = fn(card, 'handleDownloadFor');
  const show = fn(card, 'handleShowVersion');
  const firstAwait = send.indexOf('await ');
  check('10a: Send to Slicer marks itself busy before it waits (r1 L10 M2)', send.indexOf('setSlicerPreparing(true);') > 0 && send.indexOf('setSlicerPreparing(true);') < firstAwait, { busy: send.indexOf('setSlicerPreparing(true);'), firstAwait });
  check('10b: Send to Slicer and Download for cut the frames as played, not the order (r1 L10 M3a, M3b)',
    send.includes('framesFromSheet(img, loopGeometry, loopPlayback)') && dl.includes('framesFromSheet(img, loopGeometry, loopPlayback)') && !send.includes('loopSeq.order') && !dl.includes('loopSeq.order'));
  check('10c: after its wait, Send to Slicer goes on only if the card is still there with the same picture and loop (r1 L4)',
    /const now = sendNowRef\.current;\s*if \(!now\.mounted \|\| now\.handed !== handed \|\| now\.playback !== loopPlayback \|\| now\.fps !== loopSeq\.fps\) return;/.test(send));
  check('10d: a failure there shows Send to Slicer\'s own line (r1 L6)', send.includes('setSlicerFailedSrc(generatedImageDataUrl)') && !send.includes('setSheetFailedSrc(generatedImageDataUrl)') && /slicerFailedSrc !== null && slicerFailedSrc === generatedImageDataUrl && \(\s*<p className="text-xs font-mono text-red-400" role="alert">\{SLICER_ERROR\}<\/p>/.test(card));
  check('10e: the version switch drops Download for\'s notes too (r1 L2)', show.includes('setEngineReady(null);') && show.includes('setEngineFailedSrc(null);') && show.includes('setSlicerFailedSrc(null);'));
  const nextAt = card.indexOf('const nextRowEl =');
  const nextEnd = card.indexOf('</section>', nextAt);
  const nextEl = card.slice(nextAt, nextEnd);
  check('10f: Download for\'s error line sits in the Next box, under its buttons, and only there (r1 M1)', nextAt > 0 && nextEl.includes('{ENGINE_ERROR}') && (card.match(/\{ENGINE_ERROR\}/g) || []).length === 1);
  check('10g: an Animate card loads the writers when it shows, not at the first press (r1 L1)', /if \(kind !== 'D'\) return;\s*import\('@\/lib\/exportEngine'\)\.catch\(\(\) => \{\}\);/.test(card));
  check('10h: the card\'s loop edit lives in the store (r1 L9)', card.includes('const loopEdit = useSpriteStore((s) => s.cardLoopEdit);') && card.includes('const setLoopEdit = useSpriteStore((s) => s.setCardLoopEdit);') && !/useState<\{ src: string; frames: number; seq: LoopSequence \}/.test(card));
  check('10i: the menu: no key opens it while busy, and a press while busy closes it (r1 L3)',
    /const onButtonKey = \(e: KeyboardEvent<HTMLButtonElement>\) => \{\s*if \(busy\) return;/.test(menu) && /const pick = \(id: EngineDownload\) => \{\s*close\(true\);\s*if \(busy\) return;/.test(menu));
  check('10j: the Slicer keeps its sheet only for the same hand-over, speed included (r1 L5)', /sameHandOver\(consumedHandOver, handOver\)/.test(upload) && !upload.includes('consumedGeneratedImage'));
}

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
