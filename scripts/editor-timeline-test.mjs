// scripts/editor-timeline-test.mjs
//
// ED-11 and ED-12, the editor's timeline and per-frame timing (HQ
// 2026-12-01-023; DESIGN's ticket design/tickets/timeline.md v2; the spec
// specs/editor-parity-2.md section 2). The pure frame list in
// src/lib/editorFrames.ts, then the store's frames in
// src/components/sprites/editorStore.ts: one undo stack across frames,
// frame operations as steps, the active frame's buffer as today. Run from
// the repo root: `node scripts/editor-timeline-test.mjs`. Every picture is
// made up here. It runs on a tree without the timeline too, and fails there.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.editor-timeline-test');
const has = (rel) => fs.existsSync(path.join(ROOT, rel));

let failed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  ${JSON.stringify(detail)}`}`);
  if (!ok) failed++;
}
function attempt(name, fn) {
  try {
    const r = fn();
    if (r && typeof r === 'object' && 'ok' in r) check(name, r.ok, r.detail);
    else check(name, !!r);
  } catch (e) { check(name, false, { error: String(e && e.message ? e.message : e).slice(0, 160) }); }
}

const entries = {
  editorStore: path.join(ROOT, 'src/components/sprites/editorStore.ts'),
  spriteProject: path.join(ROOT, 'src/lib/spriteProject.ts'),
};
if (has('src/lib/editorFrames.ts')) entries.editorFrames = path.join(ROOT, 'src/lib/editorFrames.ts');
if (has('src/lib/groupEditing.ts')) entries.groupEditing = path.join(ROOT, 'src/lib/groupEditing.ts');
await build({
  entryPoints: entries,
  bundle: true, platform: 'node', format: 'esm', outdir: OUT, logLevel: 'error',
  tsconfig: path.join(ROOT, 'tsconfig.json'), outExtension: { '.js': '.mjs' },
  external: ['zustand', 'zustand/*'],
});
const load = (name) => (entries[name] ? import(pathToFileURL(path.join(OUT, `${name}.mjs`)).href) : Promise.resolve({}));
const { useEditorStore, selectHasPixelChanges, framesForDraft } = await load('editorStore');
const { createBlankProject } = await load('spriteProject');
const F = await load('editorFrames');
const G = await load('groupEditing');
const s = () => useEditorStore.getState();
const selectChanged = () => selectHasPixelChanges(s());
const key = (v) => JSON.stringify(v);
const sameBuf = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);
const W = 6, H = 5;
// A made-up frame: every pixel says which frame it is, so a mix-up shows.
function frame(n) {
  const px = new Uint8ClampedArray(W * H * 4);
  for (let p = 0; p < W * H; p++) px.set([n * 40 + 10, (p * 7) % 256, n, 255], p * 4);
  return px;
}
const THREE = () => [
  { id: 'fa', pixels: frame(0), durationMs: 100 },
  { id: 'fb', pixels: frame(1), durationMs: 300 },
  { id: 'fc', pixels: frame(2), durationMs: 100 },
];
const INK = '#14141e';
function dot(x, y, color = INK) { s().beginStroke(); s().paintPixel(x, y, color); s().endStroke(); }
const ids = () => s().frames.map((f) => f.id);
const live = () => s().getFrames();

// ---- a. The frame list, pure (src/lib/editorFrames.ts) ----
attempt('a1: DESIGN\'s words, as the ticket writes them', () =>
  F.PLAY_LABEL === 'Play' && F.PAUSE_LABEL === 'Pause' && F.LOOP_LABEL === 'Loop' && F.PING_PONG_LABEL === 'Ping-pong'
  && F.ADD_FRAME_LABEL === 'Add frame' && F.DUPLICATE_FRAME_LABEL === 'Duplicate frame' && F.DELETE_FRAME_LABEL === 'Delete frame'
  && F.LAST_FRAME_REASON === 'An animation needs at least one frame.' && F.FRAMES_SHEET_LABEL === 'Frames'
  && F.DURATION_LABEL === 'Duration' && F.MIXED_LABEL === 'Mixed' && F.DURATION_HELP === 'Use 20 to 5,000 ms, in steps of 10.'
  && F.FRAME_RATE_LABEL === 'Frame rate' && F.APPLY_TO_ALL_LABEL === 'Apply to all' && F.EDIT_ALL_FRAMES_LABEL === 'Edit all frames'
  && F.SET_ALL_LABEL === 'Set all' && F.durationText(100) === '100 ms' && F.setForLabel(3) === 'Set for 3 frames'
  && F.setAllQuestion(125) === 'Set every frame to 125 ms? Frames with their own timing will lose it.'
  && F.oneSpeedWarning('GameMaker', 8) === 'GameMaker plays every frame at one speed, so this animation uses 8 fps there.');
attempt('a2: a typed duration is 20 to 5,000 ms in steps of 10; anything else is refused', () => {
  const ok = [['100', 100], ['20', 20], ['5000', 5000], [' 300 ', 300], ['300 ms', 300], ['1,000', 1000]];
  const bad = ['19', '5010', '105', '', 'abc', '-20', '0', '10', '100.5', '1e3'];
  const r = { ok: ok.every(([t, v]) => F.parseDuration(t) === v), bad: bad.filter((t) => F.parseDuration(t) !== null) };
  return { ok: r.ok && r.bad.length === 0, detail: r };
});
attempt('a3: from a frame rate, 1000 / fps rounded, kept within 20 to 5,000 ms (8 fps is 125 ms, as slicing sets today)', () => {
  const r = [8, 12, 1, 60, 50, 0.1, 0, NaN].map((f) => F.durationFromFps(f));
  return { ok: key(r) === key([125, 83, 1000, 20, 20, 5000, 125, 125]), detail: r };
});
attempt('a4: one shared duration over the chosen frames, or "mixed"', () => {
  const fr = THREE();
  return F.sharedDuration(fr, ['fa', 'fc']) === 100 && F.sharedDuration(fr, ['fa', 'fb']) === 'mixed'
    && F.sharedDuration(fr, ['fb']) === 300 && F.sharedDuration(fr, []) === null && F.sharedDuration(fr, ['nope']) === null;
});
attempt('a5: add a blank frame after one, with that frame\'s duration; duplicate copies the pixels into a new buffer', () => {
  const fr = THREE();
  const a = F.insertBlankAfter(fr, 1, W, H, 'new1');
  const d = F.duplicateAt(fr, 1, 'dup1');
  return key(a.map((f) => f.id)) === key(['fa', 'fb', 'new1', 'fc']) && a[2].durationMs === 300
    && a[2].pixels.length === W * H * 4 && a[2].pixels.every((v) => v === 0) && fr.length === 3
    && key(d.map((f) => f.id)) === key(['fa', 'fb', 'dup1', 'fc']) && d[2].durationMs === 300
    && sameBuf(d[2].pixels, fr[1].pixels) && d[2].pixels !== fr[1].pixels;
});
attempt('a6: delete refuses the last frame; move puts a frame at a new place; nothing changes the list given', () => {
  const fr = THREE();
  const one = [fr[0]];
  const del = F.deleteAt(fr, 1);
  const mv = F.moveFrame(fr, 0, 2);
  const mvBack = F.moveFrame(fr, 2, 0);
  return F.deleteAt(one, 0) === one && key(del.map((f) => f.id)) === key(['fa', 'fc'])
    && key(mv.map((f) => f.id)) === key(['fb', 'fc', 'fa']) && key(mvBack.map((f) => f.id)) === key(['fc', 'fa', 'fb'])
    && F.moveFrame(fr, 1, 1) === fr && F.moveFrame(fr, 0, 9) === fr && key(fr.map((f) => f.id)) === key(['fa', 'fb', 'fc']);
});
attempt('a7: durations set on the chosen frames only, refused off the range or step', () => {
  const fr = THREE();
  const set = F.setDurations(fr, ['fa', 'fc'], 250);
  return key(set.map((f) => f.durationMs)) === key([250, 300, 250]) && set[1] === fr[1]
    && F.setDurations(fr, ['fa'], 105) === fr && F.setDurations(fr, ['fa'], 10) === fr && F.setDurations(fr, ['fa'], 100) === fr;
});
attempt('a8: play order, loop and ping-pong (the ends are not shown twice)', () =>
  key(F.playOrder(3, 'loop')) === key([0, 1, 2]) && key(F.playOrder(3, 'ping-pong')) === key([0, 1, 2, 1])
  && key(F.playOrder(1, 'ping-pong')) === key([0]) && key(F.playOrder(2, 'ping-pong')) === key([0, 1]) && key(F.playOrder(0, 'loop')) === key([]));
attempt('a9: the frame shown at a time plays the stored durations (100, 300, 100 ms)', () => {
  const d = [100, 300, 100];
  const loop = [0, 99, 100, 399, 400, 499, 500, 1000].map((t) => F.frameAtTime(d, 'loop', t));
  // Ping-pong: 0 (100), 1 (300), 2 (100), 1 (300), so 800 ms a pass.
  const pp = [0, 100, 400, 500, 799, 800].map((t) => F.frameAtTime(d, 'ping-pong', t));
  return { ok: key(loop) === key([0, 0, 1, 1, 2, 2, 0, 0]) && key(pp) === key([0, 1, 2, 1, 1, 0]), detail: { loop, pp } };
});
attempt('a10: the session cap is 16,777,216 pixels across frames (64 frames of 512 by 512), refused before opening with the editor\'s pattern', () =>
  F.SESSION_MAX_PIXELS === 16 * 1024 * 1024 && F.sessionFits(512, 512, 64) && !F.sessionFits(512, 512, 65) && F.sessionFits(256, 256, 256)
  && F.sessionRefusal(512, 512, 65) === 'This animation is 65 frames of 512 by 512 pixels, 17,039,360 in all. The editor opens animations up to 16,777,216 pixels, such as 64 frames of 512 by 512.');
attempt('a11: uniform timing is every frame at round(1000 / fps), the timing exports keep byte for byte', () =>
  F.isUniformAt([125, 125, 125], 8) && !F.isUniformAt([125, 130, 125], 8) && !F.isUniformAt([100, 100], 8) && F.isUniformAt([83, 83], 12)
  && F.hasMixedTiming([100, 300, 100]) && !F.hasMixedTiming([100, 100]) && !F.hasMixedTiming([]));
attempt('a12: a range of frames between two (either order), by id', () => {
  const fr = THREE();
  return key(F.rangeIds(fr, 0, 2)) === key(['fa', 'fb', 'fc']) && key(F.rangeIds(fr, 2, 1)) === key(['fb', 'fc']);
});

// ---- b. The store's frames ----
function openThree(active = 0) {
  s().reset();
  return s().loadFrames(THREE(), W, H, { active, name: 'three' });
}
attempt('b1: loadFrames opens every frame; the active one is the canvas buffer; durations kept', () => {
  const ok = openThree(1);
  return ok === true && key(ids()) === key(['fa', 'fb', 'fc']) && s().activeFrame === 1 && s().frameId === 'fb'
    && sameBuf(s().pixels, frame(1)) && key(s().frames.map((f) => f.durationMs)) === key([100, 300, 100])
    && s().historyIndex === 0 && key(s().selectedFrameIds) === key(['fb']);
});
attempt('b2: loadFrames refuses a session over the cap, a wrong buffer size and an empty list, and changes nothing', () => {
  openThree(0);
  const before = s().frames;
  const big = Array.from({ length: 65 }, (_, i) => ({ id: `g${i}`, pixels: new Uint8ClampedArray(512 * 512 * 4), durationMs: 100 }));
  const r1 = s().loadFrames(big, 512, 512);
  const r2 = s().loadFrames([{ id: 'x', pixels: new Uint8ClampedArray(3), durationMs: 100 }], W, H);
  const r3 = s().loadFrames([], W, H);
  return r1 === false && r2 === false && r3 === false && s().frames === before;
});
attempt('b3: switching frames puts the canvas on that frame, adds no step, and a stroke there starts from its own pixels', () => {
  openThree(0);
  dot(1, 1);
  const idx = s().historyIndex;
  s().setActiveFrame(2);
  const okSwitch = s().activeFrame === 2 && s().frameId === 'fc' && sameBuf(s().pixels, frame(2)) && s().historyIndex === idx
    && sameBuf(s().historyStack[s().historyIndex], frame(2)) && s().lastDirtyRect === null;
  dot(2, 2);
  const f = live();
  const exp0 = frame(0); exp0.set([20, 20, 30, 255], (1 * W + 1) * 4);
  const exp2 = frame(2); exp2.set([20, 20, 30, 255], (2 * W + 2) * 4);
  return okSwitch && sameBuf(f[0].pixels, exp0) && sameBuf(f[1].pixels, frame(1)) && sameBuf(f[2].pixels, exp2);
});
attempt('b4: one undo stack across frames: Undo goes back to the frame it changed and restores it; Redo brings it back', () => {
  openThree(0);
  dot(1, 1);            // on fa
  s().setActiveFrame(1);
  dot(3, 3);            // on fb
  s().setActiveFrame(2); // looking at fc
  s().undo();           // undoes fb's dot: fb active, fb as loaded
  const a = s().activeFrame === 1 && sameBuf(s().pixels, frame(1)) && !sameBuf(live()[0].pixels, frame(0));
  s().undo();           // undoes fa's dot
  const b = s().activeFrame === 0 && sameBuf(s().pixels, frame(0)) && sameBuf(live()[1].pixels, frame(1));
  s().redo();
  const c = s().activeFrame === 0 && !sameBuf(s().pixels, frame(0));
  s().redo();
  const d = s().activeFrame === 1 && !sameBuf(s().pixels, frame(1));
  return { ok: a && b && c && d, detail: { a, b, c, d } };
});
attempt('b5: the audit\'s check 1: edit one frame of three; the other two stay byte for byte, through reorder and Undo', () => {
  openThree(0);
  s().setActiveFrame(1);
  dot(0, 0);
  s().moveFrame(1, 0);
  const moved = key(ids()) === key(['fb', 'fa', 'fc']) && s().activeFrame === 0;
  s().undo();
  const back = key(ids()) === key(['fa', 'fb', 'fc']);
  const f = live();
  return moved && back && sameBuf(f[0].pixels, frame(0)) && sameBuf(f[2].pixels, frame(2)) && !sameBuf(f[1].pixels, frame(1));
});
attempt('b6: Add frame puts a blank one after the active frame and shows it; one undo step takes it away', () => {
  openThree(1);
  const n = s().historyIndex;
  s().addFrame();
  const f = s().frames;
  const added = f.length === 4 && s().activeFrame === 2 && f[2].pixels.every((v) => v === 0) && f[2].durationMs === 300
    && sameBuf(s().pixels, f[2].pixels) && s().historyIndex === n + 1 && !['fa', 'fb', 'fc'].includes(f[2].id);
  s().undo();
  return added && key(ids()) === key(['fa', 'fb', 'fc']) && s().activeFrame === 1 && s().historyIndex === n;
});
attempt('b7: Duplicate frame copies the active frame after it, live edits included; one undo step', () => {
  openThree(0);
  dot(2, 2);
  const painted = new Uint8ClampedArray(s().pixels);
  s().duplicateFrame();
  const ok = s().frames.length === 4 && s().activeFrame === 1 && sameBuf(s().frames[1].pixels, painted) && s().frames[1].durationMs === 100;
  s().undo();
  return ok && s().frames.length === 3 && s().activeFrame === 0 && sameBuf(s().pixels, painted);
});
attempt('b8: Delete frame removes the active one and shows its neighbour; refused on the last frame; one undo step', () => {
  openThree(2);
  s().deleteFrame();
  const a = key(ids()) === key(['fa', 'fb']) && s().activeFrame === 1 && sameBuf(s().pixels, frame(1));
  s().undo();
  const b = key(ids()) === key(['fa', 'fb', 'fc']) && s().activeFrame === 2 && sameBuf(s().pixels, frame(2));
  s().reset();
  s().loadFrames([{ id: 'only', pixels: frame(0), durationMs: 100 }], W, H);
  const n = s().historyIndex;
  s().deleteFrame();
  return { ok: a && b && s().frames.length === 1 && s().historyIndex === n, detail: { a, b } };
});
attempt('b9: durations: set on the selected frames as one step; refused off the range; Undo restores them', () => {
  openThree(0);
  s().selectFrame(2, 'range');
  const sel = key(s().selectedFrameIds) === key(['fa', 'fb', 'fc']) && s().activeFrame === 0;
  const n = s().historyIndex;
  const r1 = s().setFrameDurations(s().selectedFrameIds, 200);
  const r2 = s().setFrameDurations(['fa'], 205);
  const set = key(s().frames.map((f) => f.durationMs)) === key([200, 200, 200]) && s().historyIndex === n + 1;
  s().undo();
  return sel && r1 === true && r2 === false && set && key(s().frames.map((f) => f.durationMs)) === key([100, 300, 100]);
});
attempt('b10: from a frame rate, every frame at round(1000 / fps), one step', () => {
  openThree(0);
  s().setDurationsFromFps(8);
  const a = key(s().frames.map((f) => f.durationMs)) === key([125, 125, 125]);
  s().undo();
  return a && key(s().frames.map((f) => f.durationMs)) === key([100, 300, 100]);
});
attempt('b11: selecting: a click makes a frame active and alone; Shift adds the range; Ctrl or Cmd toggles one; neither moves the active frame', () => {
  openThree(0);
  s().selectFrame(2, 'toggle');
  const t = key(s().selectedFrameIds) === key(['fa', 'fc']) && s().activeFrame === 0;
  s().selectFrame(0, 'toggle');
  const keepsActive = key(s().selectedFrameIds) === key(['fa', 'fc']);
  s().selectFrame(1, 'only');
  return t && keepsActive && s().activeFrame === 1 && key(s().selectedFrameIds) === key(['fb']);
});
attempt('b12: the history cap (50) holds across frames', () => {
  openThree(0);
  for (let i = 0; i < 60; i++) { s().setActiveFrame(i % 3); dot(i % W, Math.floor(i / W) % H, i < 30 ? INK : '#ff0000'); }
  return s().historyStack.length === 50 && s().historyDocs.length === 50 && s().historyIndex === 49;
});
attempt('b13: toProject carries every frame, in order, with its duration', () => {
  openThree(0);
  s().moveFrame(2, 0);
  const p = s().toProject();
  return p && key(p.frames.map((f) => [f.id, f.index, f.durationMs])) === key([['fc', 0, 100], ['fa', 1, 100], ['fb', 2, 300]]);
});
attempt('b14: one frame still opens as today (loadProject): one frame, and every old path keeps working', () => {
  s().reset();
  const ok = s().loadProject(createBlankProject({ width: W, height: H, name: 'one' }), frame(0));
  dot(1, 1);
  s().undo();
  return ok && s().frames.length === 1 && s().activeFrame === 0 && sameBuf(s().pixels, frame(0)) && s().frames[0].id === s().frameId;
});
attempt('b15: a lifted piece is put down before the frame changes, on its own frame', () => {
  openThree(0);
  const mask = new Uint8Array(W * H); mask[0] = 1;
  s().setSelection(mask);
  s().liftSelection(false);
  s().moveFloatingBy(1, 0);
  s().setActiveFrame(1);
  const f = live();
  return s().floating === null && s().activeFrame === 1 && sameBuf(f[1].pixels, frame(1)) && !sameBuf(f[0].pixels, frame(0));
});
attempt('b16: a stroke in flight is not split across frames: switching waits until it ends (a switch mid-stroke is ignored)', () => {
  openThree(0);
  s().beginStroke();
  s().paintPixel(1, 1, INK);
  s().setActiveFrame(2);
  const still = s().activeFrame === 0;
  s().endStroke();
  return still;
});

// ---- c. The strip, the keys and the timing in the editor (source pins; the
// probe drives them in a browser) ----
const read = (rel) => (has(rel) ? fs.readFileSync(path.join(ROOT, rel), 'utf8') : '');
const body = read('src/components/sprites/PixelEditorBody.tsx');
const strip = read('src/components/sprites/EditorFrameStrip.tsx');
const modal = read('src/components/sprites/PixelEditor.tsx');
const toolbar = await (async () => {
  if (!has('src/lib/editorToolbar.ts')) return {};
  await build({ entryPoints: { editorToolbar: path.join(ROOT, 'src/lib/editorToolbar.ts') }, bundle: true, platform: 'node', format: 'esm', outdir: OUT, logLevel: 'error', tsconfig: path.join(ROOT, 'tsconfig.json'), outExtension: { '.js': '.mjs' } });
  return import(pathToFileURL(path.join(OUT, 'editorToolbar.mjs')).href);
})();
attempt('c1: the editor opens an animation\'s frames (cap checked before decoding) and shows the strip only then', () =>
  /if \(!sessionFits\(frameWidth, frameHeight, frameSources\.length\)\) \{\s*setLoadError\(sessionRefusal\(frameWidth, frameHeight, frameSources\.length\)\);/.test(body)
  && /useEditorStore\.getState\(\)\.loadFrames\(list, frameWidth, frameHeight, \{ active, source \}\)/.test(body)
  && /\{framesMode && editorWidth > 0 && \(\s*<EditorFrameStrip/.test(body));
attempt('c2: Save hands back every frame with its duration, in both Saves (header and the unsaved-changes dialog)', () =>
  /onSaveFrames\(st\.getFramesForSave\(\)\.map\(\(f\) => \(\{ id: f\.id, durationMs: f\.durationMs, changed: f\.changed, dataUrl: pixelsToPngDataUrl\(f\.pixels, st\.width, st\.height\) \}\)\)\)/.test(body)
  && /onSaveFrames\(state\.getFramesForSave\(\)\.map\(\(f\) => \(\{ id: f\.id, durationMs: f\.durationMs, changed: f\.changed,/.test(modal) && /frames=\{frames\}\s*activeFrameId=\{activeFrameId\}\s*onSaveFrames=\{onSaveFrames\}/.test(modal));
attempt('c3: comma and period step frames, Alt with Left or Right moves the frame; each checked against isBrushKey or bound with Alt only, and only with frames', () =>
  /useHotkeys\(',', \(e\) => \{ if \(framesMode && isBrushKey\(e\)\) stepFrame\(-1\); \}, \{ useKey: true, delimiter: '\|'/.test(body)
  && /useHotkeys\('\.', \(e\) => \{ if \(framesMode && isBrushKey\(e\)\) stepFrame\(\+1\); \}/.test(body)
  && /useHotkeys\('alt\+left', \(e\) => \{ if \(framesMode\) \{ e\.preventDefault\(\); moveActiveFrame\(-1\); \} \}/.test(body)
  && /useHotkeys\('alt\+right', \(e\) => \{ if \(framesMode\) \{ e\.preventDefault\(\); moveActiveFrame\(\+1\); \} \}/.test(body));
attempt('c4: the keys list shows a Frames group only with frames open; without, it is as before', () => {
  const plain = toolbar.keyGroups(false);
  const withF = toolbar.keyGroups(true, true);
  const fr = withF.find((g) => g.title === 'Frames');
  return !plain.some((g) => g.title === 'Frames') && fr && key(fr.rows.map((r) => r.keys)) === key([',', '.', 'Option+Left', 'Option+Right', 'Enter, on the frames'])
    && key(withF.filter((g) => g.title !== 'Frames')) === key(toolbar.keyGroups(true))
    && /keyGroups\(\/Mac\|iPhone\|iPad\|iPod\/\.test\(navigator\.userAgent\), frames\)/.test(read('src/components/sprites/EditorKeysDialog.tsx'))
    && /<EditorKeysDialog onClose=\{closeKeys\} returnFocusTo=\{keysReturnRef\} frames=\{framesMode\} \/>/.test(body);
});
attempt('c5: Delete is dimmed on the last frame and says why; Add and Duplicate are dimmed at the session cap', () =>
  /aria-disabled=\{last \|\| undefined\}/.test(strip) && /title=\{last \? LAST_FRAME_REASON : DELETE_FRAME_LABEL\}/.test(strip)
  && /const last = frames\.length <= 1;/.test(strip) && /const canGrow = layersFit\(width, height, frames\.length \+ 1, Math\.max\(1, layers\.length\)\);/.test(strip)
  && (strip.match(/aria-disabled=\{!canGrow \|\| undefined\}/g) ?? []).length === 2);
attempt('c6: Duration reads the selection ("Mixed" when it differs), refuses off the range with DESIGN\'s line, and sets every selected frame', () =>
  /const shared = sharedDuration\(frames, selected\);/.test(strip) && /placeholder=\{shared === 'mixed' \? MIXED_LABEL : undefined\}/.test(strip)
  && /const ms = parseDuration\(text\);\s*if \(ms === null\) \{ setBad\(true\); return; \}/.test(strip) && /\{bad \? DURATION_HELP :/.test(strip)
  && /useEditorStore\.getState\(\)\.setFrameDurations\(selected, ms\);/.test(strip) && /setForLabel\(selected\.length\)/.test(strip));
attempt('c7: changing the active frame stops playback (a click, comma or period, a move); a stroke does not', () =>
  /if \(i !== st\(\)\.activeFrame\) onPlayingChange\(false\);\s*st\(\)\.selectFrame\(i, 'only'\);/.test(strip)
  && /setPlaying\(false\);\s*st\.selectFrame\(next, 'only'\);/.test(body) && /setPlaying\(false\);\s*st\.moveFrame\(st\.activeFrame, to\);/.test(body)
  && !/beginStroke\(\);[^\n]*setPlaying/.test(body));
attempt('c8: the strip sits above the zoom pill (bottom-11 from 768 px, above the phone bar), its text never under 12 px, its controls 44 px on touch; the side panel\'s 1x preview gives way to the strip\'s', () =>
  /className="absolute inset-x-2 bottom-\[3\.75rem\] md:bottom-11 md:pointer-coarse:bottom-\[3\.75rem\]/.test(strip)
  && !/text-\[(?:[0-9]|1[01])px\]/.test(strip) && /min-h-11 min-w-11 md:min-h-8 md:min-w-8 md:pointer-coarse:min-h-11 md:pointer-coarse:min-w-11/.test(strip)
  && /<div className=\{framesMode \? 'hidden' : 'flex flex-col gap-2'\}>\s*<div className="text-\[9px\] font-mono text-text-muted uppercase tracking-wider">\s*1× preview/.test(body)
  // The timing left the side panel for the strip's "Timing" (DESIGN 2026-12-29-165, 2).
  && /data-timing-panel=""[\s\S]{0,200}<FrameTimingFields \/>/.test(strip) && !/<FrameTimingFields/.test(body));
attempt('c9: onion skin reads the editor\'s own neighbouring frames when frames are open', () =>
  /const onionAvailable = framesMode \? storeFrames\.length > 1 :/.test(body)
  && /const frames = framesMode\s*\? \{ back: \[own\(-1\), own\(-2\), own\(-3\)\], ahead: \[own\(1\), own\(2\), own\(3\)\] \}/.test(body));
attempt('c10: the strip\'s keys and sheet: Enter on the strip plays or pauses; the Frames sheet holds the editor\'s keys and traps the focus', () =>
  /if \(e\.key === 'Enter'\) \{ e\.preventDefault\(\); onPlayingChange\(!playing\); \}/.test(strip)
  && /sheetOpenRef\.current = sheetOpen \|\| moreOpen \|\| optionsOpen \|\| keysOpen \|\| paletteUiOpen \|\| framesUiOpen( \|\| downloadOpen)?( \|\| helpOpen)?( \|\| marksOpen)?( \|\| layerMenuOpen)?;/.test(body)
  && /onSheetChange=\{setFramesUiOpen\}/.test(body) && /nextTrapIndex\(items\.length/.test(strip) && /inert=\{!sheetOpen\}/.test(strip));
attempt('c11: no em dash in the new files', () => ![strip, read('src/lib/editorFrames.ts')].some((t) => t.includes('\u2014')));

// ---- d. A group on Upload & Slice, opened and written back
// (src/lib/groupEditing.ts) ----
const sf = (id, duration = 125) => ({ id, imageData: null, x: 0, y: 0, width: W, height: H, duration });
const URLS = new Map([['g1', 'data:1'], ['g2', 'data:2'], ['g3', 'data:3']]);
attempt('d1: a group opens every frame in order at the clicked one; a frame used twice opens twice under its own editor id', () => {
  const group = { id: 'walk', name: 'Walk', type: 'walk', fps: 8, loop: true, frames: [sf('g1'), sf('g2'), sf('g3'), sf('g2')] };
  const o = G.openGroup(group, URLS, 3);
  return o && key(o.frames.map((f) => f.id)) === key(['g1', 'g2', 'g3', 'g2~1']) && o.activeFrameId === 'g2~1'
    && key(o.frames.map((f) => f.dataUrl)) === key(['data:1', 'data:2', 'data:3', 'data:2']) && key(o.frames.map((f) => f.durationMs)) === key([125, 125, 125, 125])
    && o.opened.animId === 'walk' && o.opened.width === W && G.openGroup({ ...group, frames: [sf('nope')] }, URLS, 0) === null;
});
attempt('d2: durations: a frame\'s own; a group saved before durations were real (all 125 ms, fps not 8) plays its fps', () =>
  key(G.groupDurations({ fps: 12, frames: [sf('a'), sf('b')] })) === key([83, 83])
  && key(G.groupDurations({ fps: 8, frames: [sf('a'), sf('b')] })) === key([125, 125])
  && key(G.groupDurations({ fps: 12, frames: [sf('a', 100), sf('b', 300)] })) === key([100, 300])
  && key(G.groupDurations({ fps: 10, frames: [sf('a', NaN)] })) === key([100]));
attempt('d3: Save writes a changed frame under its id, keeps unchanged ones, and keeps every duration', () => {
  const group = { id: 'walk', name: 'Walk', type: 'walk', fps: 8, loop: true, frames: [sf('g1'), sf('g2'), sf('g3')] };
  const o = G.openGroup(group, URLS, 0);
  const out = G.saveGroup(group, o.opened, [
    { id: 'g1', dataUrl: 'new1', durationMs: 100, changed: true },
    { id: 'g2', dataUrl: 'same2', durationMs: 300, changed: false },
    { id: 'g3', dataUrl: 'same3', durationMs: 100, changed: false },
  ], () => 'x');
  return key(out.frames.map((f) => [f.id, f.duration])) === key([['g1', 100], ['g2', 300], ['g3', 100]]) && key(out.images) === key([['g1', 'new1']]);
});
attempt('d4: a frame used twice: a later use stays the same frame while neither use changed; otherwise it becomes its own, so the group plays what the editor showed', () => {
  const group = { id: 'pp', name: 'PP', type: 'idle', fps: 8, loop: true, frames: [sf('g1'), sf('g2'), sf('g1')] };
  const o = G.openGroup(group, URLS, 0);
  let n = 0;
  const id = () => `new${++n}`;
  const same = G.saveGroup(group, o.opened, [
    { id: 'g1', dataUrl: 'a', durationMs: 125, changed: false }, { id: 'g2', dataUrl: 'b', durationMs: 125, changed: false }, { id: 'g1~1', dataUrl: 'c', durationMs: 125, changed: false },
  ], id);
  const firstChanged = G.saveGroup(group, o.opened, [
    { id: 'g1', dataUrl: 'A', durationMs: 125, changed: true }, { id: 'g2', dataUrl: 'b', durationMs: 125, changed: false }, { id: 'g1~1', dataUrl: 'old', durationMs: 125, changed: false },
  ], id);
  return key(same.frames.map((f) => f.id)) === key(['g1', 'g2', 'g1']) && same.images.length === 0
    && key(firstChanged.frames.map((f) => f.id)) === key(['g1', 'g2', 'new1']) && key(firstChanged.images) === key([['g1', 'A'], ['new1', 'old']]);
});
attempt('d5: frames added, duplicated or reordered in the editor: new ones become frames of their own; a deleted one is just gone from the group', () => {
  const group = { id: 'w', name: 'W', type: 'walk', fps: 8, loop: true, frames: [sf('g1'), sf('g2'), sf('g3')] };
  const o = G.openGroup(group, URLS, 0);
  const out = G.saveGroup(group, o.opened, [
    { id: 'g3', dataUrl: 'c', durationMs: 125, changed: false }, { id: 'fresh', dataUrl: 'blank', durationMs: 125, changed: true }, { id: 'g1', dataUrl: 'a', durationMs: 125, changed: false },
  ], () => 'n1');
  return key(out.frames.map((f) => f.id)) === key(['g3', 'n1', 'g1']) && key(out.images) === key([['n1', 'blank']])
    && out.frames[1].width === W && out.frames[1].height === H;
});
attempt('d6: the store says which frames changed for Save (a new frame counts as changed)', () => {
  openThree(0);
  dot(1, 1);
  s().addFrame();
  const out = s().getFramesForSave();
  return key(out.map((f) => f.changed)) === key([true, true, false, false]);
});

// ---- e. Opening and saving on Upload & Slice (source pins) ----
const panel = read('src/components/sprites/AnimationPanel.tsx');
const grid = read('src/components/sprites/FrameGrid.tsx');
const hook = read('src/components/sprites/useGroupEditor.tsx');
attempt('e1: each group row has "Edit all frames", opening the editor on the group at its first frame', () =>
  /\{anim\.frames\.length > 0 && \(\s*<Button variant="ghost" size="sm" onClick=\{\(\) => editAll\(anim\)\}>\s*\{EDIT_ALL_FRAMES_LABEL\}/.test(panel)
  && /const editAll = \(anim: SpriteAnimation\) => \{\s*if \(groupEditor\.open\(anim\.id, 0\)\) \{ setNoImage\(null\); return; \}/.test(panel)
  && /\{groupEditor\.element\}/.test(panel));
attempt('e2: the Frames grid\'s pencil opens the frame\'s whole group with that frame active; a frame in no group opens alone as before', () =>
  /const g = groups\.find\(\(a\) => a\.frames\.some\(\(f\) => f\.id === frameId\)\);\s*if \(g && groupEditor\.open\(g\.id, g\.frames\.findIndex\(\(f\) => f\.id === frameId\)\)\) return;\s*setEditingFrameId\(frameId\);/.test(grid)
  && /editFrame\(frame\.id\);/.test(grid) && /aria-label=\{`Edit frame \$\{idx \+ 1\}`\}/.test(grid) && /\{groupEditor\.element\}/.test(grid));
attempt('e3: Save writes the images and the group\'s new frame list (with durations) through the sprite store', () =>
  /const out = saveGroup\(group, session\.opened, saved, generateFrameId\);\s*for \(const \[id, url\] of out\.images\) st\.updateFrameData\(id, url\);\s*st\.updateFrameOrder\(group\.id, out\.frames\);/.test(hook)
  && /frames=\{session\.frames\}\s*activeFrameId=\{session\.activeFrameId\}\s*onSaveFrames=\{save\}/.test(hook));

// ---- f. Durations made real on Upload & Slice (spec section 2) ----
const store = read('src/stores/spriteStore.ts');
const player = read('src/components/sprites/AnimationPlayer.tsx');
const drag = read('src/components/sprites/frameDrag.tsx');
attempt('f1: a group\'s fps sets every frame\'s duration; a frame joins a group (Assign or a drop) at the group\'s rate', () =>
  /a\.id === animationId \? \{ \.\.\.a, fps, frames: a\.frames\.map\(\(f\) => \(\{ \.\.\.f, duration: durationFromFps\(fps\) \}\)\) \} : a/.test(store)
  && /const ms = durationFromFps\(a\.fps\);\s*return \{ \.\.\.a, frames: \[\.\.\.a\.frames, \.\.\.framesToAssign\.map\(\(f\) => \(\{ \.\.\.f, duration: ms \}\)\)\] \};/.test(store)
  && /insertAt\(anim\.frames, target\.index, \{ \.\.\.frame, duration: durationFromFps\(anim\.fps\) \}\)/.test(drag));
attempt('f2: when a group\'s frames have their own timing, its FPS reads "Mixed" and a new fps asks first: "Set every frame to N ms? ...", Cancel or Set all', () =>
  /if \(groupHasOwnTiming\(anim\)\) setFpsAsk\(\{ animId: anim\.id, fps \}\);\s*else updateAnimationFps\(anim\.id, fps\);/.test(panel)
  && /placeholder=\{groupSpeedLabel\(anim\) \?\? undefined\}/.test(panel)
  && /\{setAllQuestion\(durationFromFps\(fpsAsk\.fps\)\)\}/.test(panel) && /\{CANCEL_LABEL\}/.test(panel)
  && /onClick=\{\(\) => \{ updateAnimationFps\(anim\.id, fpsAsk\.fps\); setFpsAsk\(null\); \}\}>\{SET_ALL_LABEL\}/.test(panel));
attempt('f3: the preview plays each frame for its stored duration (a group at one speed plays its fps exactly, as before) and shows "Mixed" for mixed timing', () =>
  /const msPerFrame = isUniformAt\(durations, anim\.fps\) \? 1000 \/ \(anim\.fps \* speed\) : \(durations\[frameRef\.current\] \?\? 1000 \/ anim\.fps\) \/ speed;/.test(player)
  && (player.match(/groupSpeedLabel\((?:a|anim)\) \?\? `\$\{(?:a|anim)\.fps\} fps`/g) ?? []).length === 2);
attempt('f4: a saved session\'s groups from before durations were real come back at their fps (sheetSession)', () =>
  /animations: r\.groups\.map\(loadGroup\),/.test(read('src/lib/sheetSession.ts')));

// ---- g. Exports and the one-speed formats (ticket section 4, "Export") ----
attempt('g1: own timing is any timing other than the group\'s fps: mixed, or all alike at another rate', () =>
  F.ownTiming([100, 300, 100], 8) === true && F.ownTiming([125, 125], 8) === false && F.ownTiming([300, 300], 8) === true
  && F.ownTiming([83, 83], 12) === false && F.ownTiming([20, 20], 60) === false && F.ownTiming([], 8) === false);
attempt('g2: frames all at a whole frame rate\'s duration name that rate; anything else names none', () =>
  F.wholeFpsFor([100, 100, 100]) === 10 && F.wholeFpsFor([83, 83]) === 12 && F.wholeFpsFor([20, 20]) === 50 && F.wholeFpsFor([125]) === 8
  && F.wholeFpsFor([300, 300]) === null && F.wholeFpsFor([100, 300]) === null && F.wholeFpsFor([]) === null);
attempt('g3: a group saved before durations were real has no own timing; a mixed one has', () =>
  G.groupHasOwnTiming({ fps: 12, frames: [sf('a'), sf('b')] }) === false
  && G.groupHasOwnTiming({ fps: 8, frames: [sf('a', 100), sf('b', 300)] }) === true
  && G.groupHasOwnTiming({ fps: 8, frames: [sf('a', 300), sf('b', 300)] }) === true);
attempt('g4: an export\'s durations: one per frame with an image, in order; none when the group plays its fps', () => {
  const urls = new Map([['g1', 'data:1'], ['g3', 'data:3']]);
  return key(G.exportDurations({ fps: 8, frames: [sf('g1', 100), sf('g2', 300), sf('g3', 200)] }, urls)) === key([100, 200])
    && G.exportDurations({ fps: 8, frames: [sf('g1'), sf('g3')] }, urls) === null
    && G.exportDurations({ fps: 12, frames: [sf('g1'), sf('g3')] }, urls) === null
    && key(G.exportDurations({ fps: 8, frames: [sf('g1', 300), sf('g3', 300)] }, urls)) === key([300, 300]);
});
attempt('g5: Save sets the group\'s fps when every frame ends up at one whole rate\'s duration, so the FPS and the one-speed formats agree', () => {
  const group = { id: 'w', name: 'W', type: 'walk', fps: 8, loop: true, frames: [sf('g1'), sf('g2')] };
  const o = G.openGroup(group, URLS, 0);
  const at = (ms) => G.saveGroup(group, o.opened, ms.map((d, i) => ({ id: `g${i + 1}`, dataUrl: 'x', durationMs: d, changed: false })), () => 'n');
  return at([100, 100]).fps === 10 && at([125, 125]).fps === undefined && at([300, 300]).fps === undefined && at([100, 300]).fps === undefined;
});
attempt('g6: the group editor applies that fps after writing the frames', () =>
  /st\.updateFrameOrder\(group\.id, out\.frames\);\s*if \(out\.fps !== undefined\) st\.updateAnimationFps\(group\.id, out\.fps\);/.test(hook));
attempt('g7: the one-speed formats, from the exporter (TexturePacker JSON, GameMaker strips, RPG Maker), and DESIGN\'s line', () =>
  key(F.ONE_SPEED_FORMATS) === key({ texturepacker: 'TexturePacker JSON', gamemaker: 'GameMaker', rpgmaker: 'RPG Maker' })
  && F.oneSpeedWarning('GameMaker', 8) === 'GameMaker plays every frame at one speed, so this animation uses 8 fps there.');
const exportCfg = read('src/components/sprites/ExportConfig.tsx');
attempt('g8: Export shows the line, 12 px amber under the format, for each checked group with its own timing when a one-speed format is chosen (RPG Maker: the groups set to a direction)', () =>
  /const oneSpeedFormat = \(ONE_SPEED_FORMATS as Record<string, string \| undefined>\)\[selectedEngine\];/.test(exportCfg)
  && /const oneSpeedPool = selectedEngine === 'rpgmaker' \? activeAnimations\.filter\(\(a\) => rpgMap\.includes\(a\.id\)\) : activeAnimations;/.test(exportCfg)
  && /const oneSpeedGroups = oneSpeedFormat \? oneSpeedPool\.filter\(groupHasOwnTiming\) : \[\];/.test(exportCfg)
  && /const oneSpeedLines = oneSpeedFormat \? oneSpeedText\(oneSpeedFormat, oneSpeedGroups\) : \[\];/.test(exportCfg));
attempt('g9: a GIF plays each frame\'s own duration when the group has its own timing', () =>
  /encodeGif\(frames, \{ scale: opts\.scale, fps: anim\.fps, durationsMs: exportDurations\(anim, opts\.frameDataUrls\) \?\? undefined \}\)/.test(exportCfg));

// ---- h. Drafts: one record per frame plus the manifest (spec section 2,
// "Drafts"; a crash restores every frame). The real draft store, over an
// in-memory stand-in for the idb wrapper written here; node's own gzip and
// SHA-256 do the packing. ----
const IDB_STUB = [
  'const mem = (globalThis.__idb ??= { stores: { manifests: new Map(), payloads: new Map() }, puts: [] });',
  'const copy = (name, v) => (name === "manifests" && v ? structuredClone(v) : v);',
  'function store(name) {',
  '  const m = mem.stores[name];',
  '  return {',
  '    async get(k) { return copy(name, m.get(k)); },',
  '    async put(v, k) { const key = name === "manifests" ? v.draftId : k; mem.puts.push([name, key]); m.set(key, copy(name, v)); },',
  '    async delete(k) { m.delete(k); },',
  '    async getAll() { return [...m.values()].map((v) => copy(name, v)); },',
  '    async getAllKeys() { return [...m.keys()]; },',
  '  };',
  '}',
  'const db = {',
  '  transaction(names) { const list = Array.isArray(names) ? names : [names]; return { objectStore: (n) => store(n), store: store(list[0]), done: Promise.resolve() }; },',
  '  async get(name, k) { const v = await store(name).get(k); if (mem.afterGet) { const f = mem.afterGet; mem.afterGet = null; await f(); } return v; },',
  '  async getAllFromIndex(name, index, key) { const all = await store(name).getAll(); return index === "by-projectKey" ? all.filter((x) => x.projectKey === key) : all.sort((a, b) => a.updatedAt - b.updatedAt); },',
  '  close() {},',
  '};',
  'export async function openDB() { return db; }',
].join(String.fromCharCode(10));
let D = null;
if (has('src/lib/editorRecovery/indexedDbDraftStore.ts')) {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'idb.stub.mjs'), IDB_STUB);
  await build({
    entryPoints: { draftStore: path.join(ROOT, 'src/lib/editorRecovery/indexedDbDraftStore.ts') },
    bundle: true, platform: 'node', format: 'esm', outdir: OUT, logLevel: 'error',
    tsconfig: path.join(ROOT, 'tsconfig.json'), outExtension: { '.js': '.mjs' },
    plugins: [{ name: 'idb-stub', setup(b) { b.onResolve({ filter: /^idb$/ }, () => ({ path: path.join(OUT, 'idb.stub.mjs') })); } }],
  });
  D = await import(pathToFileURL(path.join(OUT, 'draftStore.mjs')).href);
}
const mem = () => globalThis.__idb;
async function attemptAsync(name, fn) {
  try {
    const r = await fn();
    if (r && typeof r === 'object' && 'ok' in r) check(name, r.ok, r.detail);
    else check(name, !!r);
  } catch (e) { check(name, false, { error: String(e && e.message ? e.message : e).slice(0, 160) }); }
}
// What the editor's saver hands the store (framesForDraft): the project,
// and every frame's bytes in its order.
function draftInput(projectKey) {
  const p = s().toProject();
  const frames = framesForDraft(s());
  return { projectKey, project: p, bytes: frames[0].bytes, frames, reason: 'edit' };
}
const payloadPuts = () => mem().puts.filter((x) => x[0] === 'payloads').length;
const sameFrames = (loaded) => !!loaded.frames && loaded.frames.length === s().frames.length
  && s().getFrames().every((f, i) => sameBuf(loaded.frames[i], f.pixels));
await attemptAsync('h1: a draft of three frames keeps one record per frame plus the manifest, and loads every frame back', async () => {
  const store = new D.IndexedDbDraftStore();
  openThree(1);
  dot(1, 1);
  const { manifest } = await store.saveDraft(draftInput('modal:h1'));
  const loaded = await store.loadDraft('modal:h1');
  const recs = manifest.frameRecords ?? [];
  return { ok: recs.length === 3 && key(recs.map((r) => r.frameId)) === key(['fa', 'fb', 'fc']) && new Set(recs.map((r) => r.key)).size === 3
    && manifest.payloadKey === recs[0].key && manifest.summary.frameCount === 3
    && sameFrames(loaded) && sameBuf(loaded.bytes, s().getFrames()[0].pixels), detail: { recs: recs.length } };
});
await attemptAsync('h2: once every frame has two copies, a save writes only the frames that changed; the others keep their records', async () => {
  const store = new D.IndexedDbDraftStore();
  openThree(0);
  await store.saveDraft(draftInput('modal:h2'));
  await store.saveDraft(draftInput('modal:h2')); // the second copies
  const first = (await store.getLatest('modal:h2')).manifest.frameRecords;
  s().setActiveFrame(2);
  dot(2, 2);
  const before = payloadPuts();
  const { manifest } = await store.saveDraft(draftInput('modal:h2'));
  const wrote = payloadPuts() - before;
  const recs = manifest.frameRecords;
  const loaded = await store.loadDraft('modal:h2');
  const prev = manifest.previousFrameRecords;
  return { ok: wrote === 1 && recs[0].key === first[0].key && recs[1].key === first[1].key && recs[2].key !== first[2].key
    && prev[2].key === first[2].key && prev[0].key !== recs[0].key && prev[1].key !== recs[1].key && sameFrames(loaded), detail: { wrote } };
});
await attemptAsync('h3: a one-frame draft is saved and loaded as before: no frame list', async () => {
  const store = new D.IndexedDbDraftStore();
  s().reset();
  s().loadFrames([{ id: 'one', pixels: frame(3), durationMs: 100 }], W, H, {});
  dot(0, 0);
  const p = s().toProject();
  const { manifest } = await store.saveDraft({ projectKey: 'modal:h3', project: p, bytes: new Uint8ClampedArray(s().pixels), reason: 'edit' });
  const loaded = await store.loadDraft('modal:h3');
  return !('frameRecords' in manifest) && !('previousFrameRecords' in manifest) && loaded.frames === undefined && sameBuf(loaded.bytes, s().pixels);
});
await attemptAsync('h4: a damaged frame record falls back to that frame\'s record from the save before; both damaged fails loud', async () => {
  const store = new D.IndexedDbDraftStore();
  openThree(1);
  await store.saveDraft(draftInput('modal:h4'));
  dot(3, 3);
  dot(4, 4);
  await store.saveDraft(draftInput('modal:h4'));
  // The second save's frame fb (both dots) goes bad: the first save's fb
  // (no dots) comes back for it, the other frames as they are.
  const m = (await store.getLatest('modal:h4')).manifest;
  const bad = new Blob([new Uint8Array([1, 2, 3])]);
  mem().stores.payloads.set(m.frameRecords[1].key, bad);
  const fallback = await store.loadDraft('modal:h4');
  const firstFb = frame(1);
  const okFallback = sameBuf(fallback.frames[1], firstFb) && sameBuf(fallback.frames[0], s().getFrames()[0].pixels) && sameBuf(fallback.frames[2], s().getFrames()[2].pixels);
  mem().stores.payloads.set(m.previousFrameRecords[1].key, bad);
  let loud = false;
  try { await store.loadDraft('modal:h4'); } catch (e) { loud = e && e.name === 'RecoveryCorruptError'; }
  return { ok: okFallback && loud, detail: { okFallback, loud } };
});
await attemptAsync('h5: Discard deletes every record of the draft, both saves\' worth; another draft\'s records stay', async () => {
  const store = new D.IndexedDbDraftStore();
  openThree(0);
  await store.saveDraft(draftInput('modal:h5'));
  dot(1, 2);
  await store.saveDraft(draftInput('modal:h5'));
  const m = (await store.getLatest('modal:h5')).manifest;
  const mine = [...m.frameRecords, ...m.previousFrameRecords].map((r) => r.key);
  const other = (await store.getLatest('modal:h4')).manifest.frameRecords.map((r) => r.key);
  await store.deleteDraft('modal:h5');
  const left = mem().stores.payloads;
  return mine.every((k) => !left.has(k)) && other.every((k) => left.has(k)) && !mem().stores.manifests.has('modal:h5');
});
await attemptAsync('h6: the cleanup keeps every frame record a draft holds and removes records no draft holds', async () => {
  const store = new D.IndexedDbDraftStore();
  openThree(2);
  await store.saveDraft(draftInput('modal:h6'));
  await store.cleanup(); // the pass the save started
  mem().stores.payloads.set('orphan::h6', new Blob([new Uint8Array([9])]));
  await store.cleanup();
  const m = (await store.getLatest('modal:h6')).manifest;
  return m.frameRecords.every((r) => mem().stores.payloads.has(r.key)) && !mem().stores.payloads.has('orphan::h6');
});
await attemptAsync('h7: pruning a draft deletes its frame records too', async () => {
  const store = new D.IndexedDbDraftStore();
  const before = (await store.getLatest('modal:h6')).manifest.frameRecords.map((r) => r.key);
  await store.prune(1, 'modal:h3');
  return before.every((k) => !mem().stores.payloads.has(k)) && !mem().stores.manifests.has('modal:h6') && mem().stores.manifests.has('modal:h3');
});
await attemptAsync('h8: a frame whose record went missing behind the store\'s back is written again, never referenced while missing', async () => {
  const store = new D.IndexedDbDraftStore();
  openThree(0);
  await store.saveDraft(draftInput('modal:h8'));
  await store.saveDraft(draftInput('modal:h8')); // every frame has two copies
  const m1 = (await store.getLatest('modal:h8')).manifest;
  // Both saves' manifests lose frame fc's record (as a damaged database might).
  mem().stores.payloads.delete(m1.frameRecords[2].key);
  mem().stores.manifests.set('modal:h8', { ...m1, frameRecords: m1.frameRecords.slice(0, 2).concat([{ ...m1.frameRecords[2], key: 'gone' }]) });
  dot(5, 4);
  const before = payloadPuts();
  const { manifest } = await store.saveDraft(draftInput('modal:h8'));
  const wrote = payloadPuts() - before;
  const loaded = await store.loadDraft('modal:h8');
  // fa (drawn on) and fc (gone) are written; fb keeps its record.
  return { ok: wrote === 2 && manifest.frameRecords.every((r) => mem().stores.payloads.has(r.key)) && sameFrames(loaded), detail: { wrote } };
});
await attemptAsync('h8b: a kept record that goes between the save\'s first read and its write is caught in the write itself, and written again', async () => {
  const store = new D.IndexedDbDraftStore();
  openThree(0);
  await store.saveDraft(draftInput('modal:h8b'));
  await store.saveDraft(draftInput('modal:h8b'));
  const m = (await store.getLatest('modal:h8b')).manifest;
  dot(1, 1);
  const fbKeys = [m.frameRecords[1].key, m.previousFrameRecords[1].key];
  // Right after the save's first read, frame fb's record goes and the
  // manifest stops naming it (as a damaged database might).
  mem().afterGet = async () => {
    for (const k of fbKeys) mem().stores.payloads.delete(k);
    const cur = mem().stores.manifests.get('modal:h8b');
    mem().stores.manifests.set('modal:h8b', { ...cur, frameRecords: cur.frameRecords.map((r, i) => (i === 1 ? { ...r, key: 'gone' } : r)), previousFrameRecords: undefined });
  };
  const { manifest } = await store.saveDraft(draftInput('modal:h8b'));
  const loaded = await store.loadDraft('modal:h8b');
  return { ok: mem().afterGet === null && manifest.frameRecords.every((r) => mem().stores.payloads.has(r.key)) && sameFrames(loaded), detail: { names: manifest.frameRecords.map((r) => mem().stores.payloads.has(r.key)) } };
});
await attemptAsync('h8c: a kept frame\'s second copy that goes between the save\'s first read and its write is caught in the write, so the manifest never names it', async () => {
  const store = new D.IndexedDbDraftStore();
  openThree(0);
  await store.saveDraft(draftInput('modal:h8c'));
  await store.saveDraft(draftInput('modal:h8c'));
  const m = (await store.getLatest('modal:h8c')).manifest;
  dot(1, 1);
  const other = m.previousFrameRecords[1].key;
  // Right after the save's first read, frame fb's second copy goes and the
  // manifest stops naming it.
  mem().afterGet = async () => {
    mem().stores.payloads.delete(other);
    const cur = mem().stores.manifests.get('modal:h8c');
    mem().stores.manifests.set('modal:h8c', { ...cur, previousFrameRecords: cur.previousFrameRecords.map((r, i) => (i === 1 ? { ...r, key: 'gone' } : r)) });
  };
  const { manifest } = await store.saveDraft(draftInput('modal:h8c'));
  const named = [...manifest.frameRecords, ...manifest.previousFrameRecords].map((r) => r.key);
  return { ok: mem().afterGet === null && named.every((k) => mem().stores.payloads.has(k)) && !named.includes(other), detail: { missing: named.filter((k) => !mem().stores.payloads.has(k)) } };
});
await attemptAsync('h9: a record of the wrong size is refused like a damaged one', async () => {
  const store = new D.IndexedDbDraftStore();
  openThree(0);
  await store.saveDraft({ ...draftInput('modal:h9') });
  const m = (await store.getLatest('modal:h9')).manifest;
  // Whole records, hashes intact, but the manifest now says another size.
  mem().stores.manifests.set('modal:h9', { ...m, project: { ...m.project, canvas: { ...m.project.canvas, width: W + 1 } }, previousFrameRecords: undefined });
  let loud = false;
  try { await store.loadDraft('modal:h9'); } catch (e) { loud = e && e.name === 'RecoveryCorruptError'; }
  return loud;
});
attempt('h10: a restored draft opens every frame, with its ids and durations, at the frame that was showing; nothing counts as an edit', () => {
  openThree(2);
  dot(1, 1);
  const input = draftInput('x');
  const want = s().getFrames().map((f) => new Uint8ClampedArray(f.pixels));
  s().reset();
  const ok = s().loadProject(input.project, input.bytes, input.frames.map((f) => f.bytes));
  return { ok: ok === true && key(ids()) === key(['fa', 'fb', 'fc']) && key(s().frames.map((f) => f.durationMs)) === key([100, 300, 100])
    && s().activeFrame === 2 && s().getFrames().every((f, i) => sameBuf(f.pixels, want[i])) && s().historyIndex === 0
    && !selectChanged(), detail: { ok, ids: ids(), active: s().activeFrame } };
});
attempt('h11: a restore with the wrong number of frames, or a frame of the wrong size, is refused and changes nothing', () => {
  openThree(0);
  const input = draftInput('x');
  s().reset();
  const short = s().loadProject(input.project, input.bytes, input.frames.slice(0, 2).map((f) => f.bytes));
  const bad = s().loadProject(input.project, input.bytes, [input.bytes, new Uint8ClampedArray(4), input.bytes]);
  return short === false && bad === false && s().pixels === null;
});
const recoveryHook = read('src/components/sprites/useEditorRecovery.ts');
const editorPage = read('src/app/editor/page.tsx');
const bodySrc = read('src/components/sprites/PixelEditorBody.tsx');
attempt('h12: framesForDraft: every frame, the active one as on screen (the store\'s own buffer when the screen matches it, else a copy), one frame none', () => {
  openThree(1);
  const a = framesForDraft(s());
  const sameObj = a[1].bytes === s().frames[1].pixels && a[0].bytes === s().frames[0].pixels && a[2].bytes === s().frames[2].pixels;
  s().beginStroke();
  s().paintPixel(0, 0, INK);
  const mid = framesForDraft(s());
  const copied = mid[1].bytes !== s().pixels && mid[1].bytes !== s().frames[1].pixels && sameBuf(mid[1].bytes, s().pixels);
  s().endStroke();
  s().reset();
  s().loadFrames([{ id: 'one', pixels: frame(3), durationMs: 100 }], W, H, {});
  return { ok: sameObj && copied && framesForDraft(s()) === undefined, detail: { sameObj, copied } };
});
attempt('h13: the saver hands every frame over; the page restores them; the body opens them with the strip', () =>
  /const frames = framesForDraft\(s\);\s*if \(frames && frames\.length === celIds\(project\)\.length\) return \{ project, bytes: frames\[0\]\.bytes, frames \};/.test(recoveryHook)
  && /await store\.saveDraft\(\{ projectKey, project: snap\.project, bytes: snap\.bytes, frames: snap\.frames, reason, owner, surface \}\);/.test(recoveryHook)
  && /show\(\{ kind: 'restore', draftKey: draftId, envelope: draft\.project, bytes: draft\.bytes, frames: draft\.frames \}\);/.test(editorPage)
  && /restore=\{\{ envelope: pending\.envelope, bytes: pending\.bytes, frames: pending\.frames \}\}/.test(editorPage)
  && /const ok = loadProject\(restore\.envelope, restore\.bytes, restore\.frames\);/.test(bodySrc)
  && /const framesMode = \(!!frameSources && frameSources\.length > 0\) \|\| \(restore\?\.envelope\.frames\.length \?\? 0\) > 1;/.test(bodySrc));

// ---- i. Round 2 (AUDIT 2026-12-01-045, audit/editor-timeline-r1.md; DESIGN
// 2026-12-01-044) ----
const uploadPage = read('src/app/upload/page.tsx');
attempt('i1 (H1): Remove Background re-cuts only the sheet\'s own cells and keeps every other frame\'s image', () =>
  /async function reextractFrames\(\s*sourceUrl: string,\s*sheet: SpriteSheet,\s*current: ReadonlyMap<string, string>,/.test(uploadPage)
  && /const urls = new Map\(current\);/.test(uploadPage)
  && /reextractFrames\(cleanedDataUrl, sheet, useSpriteStore\.getState\(\)\.frameDataUrls, \{ color, tolerance \}\)/.test(uploadPage));
attempt('i2 (H1): a group with a frame that has no image names that frame when Edit all frames cannot open it', () =>
  G.missingImageAt({ frames: [sf('g1'), sf('nope'), sf('g3')] }, URLS) === 1 && G.missingImageAt({ frames: [sf('g1'), sf('g2')] }, URLS) === -1
  && F.noImageLine(2) === 'Frame 2 has no image, so this animation cannot open in the editor. Remove that frame from the animation, then try again.'
  && /setNoImage\(\{ animId: anim\.id, frame: missingImageAt\(anim, useSpriteStore\.getState\(\)\.frameDataUrls\) \+ 1 \}\);/.test(panel)
  && /\{noImage\?\.animId === anim\.id && noImage\.frame > 0 && \(\s*<p role="status" className="text-xs font-mono text-accent-amber leading-relaxed mb-3">\{noImageLine\(noImage\.frame\)\}<\/p>/.test(panel));
attempt('i3 (M1): a touch drag on the strip holds the page still once it is live (a non-passive touchmove guard, mounted with the strip)', () =>
  /window\.addEventListener\('touchmove', guard, \{ passive: false \}\);/.test(strip)
  && /const guard = \(e: TouchEvent\) => \{ if \(dragRef\.current\?\.live && e\.cancelable\) e\.preventDefault\(\); \};/.test(strip));
attempt('i4 (M2): Frame rate follows the frames while it is not typed in: one shared duration gives its rate, mixed gives none', () =>
  F.frameRateFor([83, 83, 83]) === 12 && F.frameRateFor([125]) === 8 && F.frameRateFor([100, 300]) === null && F.frameRateFor([]) === null
  && /const fpsShown = \(\(\) => \{ const r = frameRateFor\(frames\.map\(\(f\) => f\.durationMs\)\); return r === null \? '' : String\(r\); \}\)\(\);/.test(strip)
  && /if \(fpsShownFor !== fpsShown\) \{\s*setFpsShownFor\(fpsShown\);\s*setFps\(fpsShown\);/.test(strip));
attempt('i5 (L5): a duration change alone counts as a change to save, also with several frames', () => {
  openThree(0);
  const before = selectChanged();
  s().setFrameDurations(['fb'], 200);
  return before === false && selectChanged() === true;
});
attempt('i6 (L5): Add and Duplicate are refused past the session cap (64 frames of 512 by 512)', () => {
  s().reset();
  const px = new Uint8ClampedArray(512 * 512 * 4);
  const ok = s().loadFrames(Array.from({ length: 64 }, (_, i) => ({ id: `c${i}`, pixels: px, durationMs: 100 })), 512, 512, {});
  s().addFrame();
  const a = s().frames.length;
  s().duplicateFrame();
  const b = s().frames.length;
  s().reset();
  return { ok: ok === true && a === 64 && b === 64, detail: { ok, a, b } };
});
await attemptAsync('i7 (L1): a frame that did not change keeps two copies, so one damaged record never costs it', async () => {
  const store = new D.IndexedDbDraftStore();
  openThree(0);
  await store.saveDraft(draftInput('modal:i7'));
  dot(2, 2);
  await store.saveDraft(draftInput('modal:i7'));
  dot(3, 3);
  await store.saveDraft(draftInput('modal:i7'));
  const m = (await store.getLatest('modal:i7')).manifest;
  const twoCopies = m.frameRecords.every((r, i) => m.previousFrameRecords[i] && m.previousFrameRecords[i].key !== r.key && mem().stores.payloads.has(m.previousFrameRecords[i].key));
  // fb (never changed) loses its current record; its other copy comes back.
  mem().stores.payloads.set(m.frameRecords[1].key, new Blob([new Uint8Array([1, 2, 3, 4, 5])]));
  const loaded = await store.loadDraft('modal:i7');
  return { ok: twoCopies && sameFrames(loaded), detail: { twoCopies } };
});
attempt('i8 (L2): the Upload & Slice FPS box holds what is typed on a group with its own timing and asks once, on Enter or leaving it', () =>
  /const \[fpsDraft, setFpsDraft\] = useState<\{ animId: string; text: string \} \| null>\(null\);/.test(panel)
  && /value=\{fpsDraft\?\.animId === anim\.id \? fpsDraft\.text : groupHasOwnTiming\(anim\) \? '' : anim\.fps\}/.test(panel)
  && /if \(groupHasOwnTiming\(anim\)\) \{ setFpsDraft\(\{ animId: anim\.id, text: e\.target\.value \}\); return; \}/.test(panel)
  && /onBlur=\{\(\) => commitFps\(anim\)\}/.test(panel) && /if \(e\.key === 'Enter'\) \{ e\.preventDefault\(\); commitFps\(anim\); \}/.test(panel));
attempt('i9 (L3): the strip\'s names: Play one signal (its name), the switch one name (Ping-pong), Left and Right on the list move the active frame; every icon button named by aria-label and title', () =>
  !/aria-pressed=\{playing\}/.test(strip) && /role="switch"\s*aria-checked=\{mode === 'ping-pong'\}\s*aria-label=\{PING_PONG_LABEL\}/.test(strip)
  && /if \(e\.key === 'ArrowLeft' \|\| e\.key === 'ArrowRight'\) \{/.test(strip)
  && (strip.match(/aria-label=\{(?:playing \? PAUSE_LABEL : PLAY_LABEL|PING_PONG_LABEL|ADD_FRAME_LABEL|DUPLICATE_FRAME_LABEL|DELETE_FRAME_LABEL)\}/g) ?? []).length === 5);
attempt('i10 (L4): the strip\'s buttons stay in the Frames sheet below 1024 px, so the frames get the row at tablet width', () =>
  /<div className="hidden lg:flex items-center gap-0\.5 shrink-0">\{buttons\(false\)\}<\/div>/.test(strip)
  && /className=\{`\$\{live\} lg:hidden`\}/.test(strip) && (strip.match(/lg:hidden/g) ?? []).length === 3 && !/md:hidden/.test(strip));
attempt('i11 (DESIGN 1): the FPS reads "{300} ms each" when the frames are alike at a rate no whole fps gives, "Mixed" only when they differ', () =>
  F.msEachLabel(300) === '300 ms each'
  && G.groupSpeedLabel({ fps: 8, frames: [sf('a', 300), sf('b', 300)] }) === '300 ms each'
  && G.groupSpeedLabel({ fps: 8, frames: [sf('a', 100), sf('b', 300)] }) === 'Mixed'
  && G.groupSpeedLabel({ fps: 12, frames: [sf('a'), sf('b')] }) === null && G.groupSpeedLabel({ fps: 8, frames: [sf('a', 125)] }) === null);
attempt('i12 (DESIGN 2, 3): the one-speed lines: one per group, led by the name for two or three; past three, one summary line', () => {
  const g = (name) => ({ name, fps: 8 });
  const one = F.oneSpeedText('GameMaker', [g('Walk')]);
  const two = F.oneSpeedText('GameMaker', [g('Walk'), g('Run')]);
  const three = F.oneSpeedText('GameMaker', [g('A'), g('B'), g('C')]);
  const four = F.oneSpeedText('GameMaker', [g('A'), g('B'), g('C'), g('D')]);
  return key(one) === key(['GameMaker plays every frame at one speed, so this animation uses 8 fps there.'])
    && key(two) === key(['Walk: GameMaker plays every frame at one speed, so this animation uses 8 fps there.', 'Run: GameMaker plays every frame at one speed, so this animation uses 8 fps there.'])
    && three.length === 3 && three.every((l, i) => l.startsWith(`${'ABC'[i]}: GameMaker plays`))
    && key(four) === key(['4 animations have their own timing. GameMaker plays every frame at one speed, so each uses its Preview frame rate there.']);
});
attempt('i13 (DESIGN 2): on a phone the line sits directly under the chosen format\'s card; from 768 px under the list', () =>
  /\{active && oneSpeedLines\.length > 0 && \(\s*<div className="md:hidden col-span-full space-y-1">/.test(exportCfg)
  && /\{oneSpeedLines\.length > 0 && \(\s*<div className="hidden md:block mt-3 space-y-1">/.test(exportCfg));
// The page's Save became the Download menu (HQ 2026-12-29-083): with
// several frames, "This frame (PNG)" names the frame it downloads.
attempt('i14 (DESIGN 4): with several frames the Editor page\'s Download menu names the frame "This frame (PNG)" gives', () =>
  /frame=\{storeActive \+ 1\}/.test(body) && /item\('frame', W\.frame, W\.frameLine\(frame\), onFrame\)/.test(fs.readFileSync(path.join(ROOT, 'src/components/sprites/EditorDownloadMenu.tsx'), 'utf8')));
// DESIGN 2026-12-29-165, 2 (HQ -168): the timing moved from the side panel to
// the strip's "Timing" from 1024 px; below that the Frames sheet holds it, as before.
attempt('i15: the frames\' timing sits on the strip: "Timing" beside Play and Loop from 1024 px, opening the same fields; the Frames sheet keeps them below', () => {
  const t = strip.indexOf('data-timing-button=""'), loop = strip.indexOf('aria-label={PING_PONG_LABEL}'), add = strip.indexOf('aria-label={ADD_FRAME_LABEL}');
  return loop > 0 && t > loop && t < add && /\{!inSheet && \(/.test(strip) && /<span>\{TIMING_LABEL\}<\/span>/.test(strip)
    && /aria-expanded=\{timingOpen\}/.test(strip) && /<div className="grid grid-cols-2 gap-1">\{buttons\(true\)\}<\/div>[\s\S]{0,200}<FrameTimingFields \/>/.test(strip)
    && !/frameGroup/.test(body);
});

attempt('i16 (AUDIT r2 L1): Remove Background runs the same removal (colour and tolerance) on frames of their own', () =>
  /onRemoved: \(cleanedDataUrl: string, color: \{ r: number; g: number; b: number \}, tolerance: number\) => void;/.test(read('src/components/sprites/BgRemovalBanner.tsx'))
  && /onRemoved\(previewUrl, bgColor, tolerance\);/.test(read('src/components/sprites/BgRemovalBanner.tsx'))
  && /reextractFrames\(cleanedDataUrl, sheet, useSpriteStore\.getState\(\)\.frameDataUrls, \{ color, tolerance \}\)/.test(uploadPage)
  && /if \(removal\) \{\s*for \(const \[id, url\] of current\) \{\s*if \(cut\.has\(id\) \|\| !url\) continue;\s*urls\.set\(id, removeBackgroundColor\(await loadImage\(url\), removal\.tolerance, removal\.color\)\.dataUrl\);/.test(uploadPage));

console.log(failed === 0 ? 'all passed' : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
