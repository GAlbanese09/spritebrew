// scripts/editor-replace-test.mjs
//
// ED-06, Replace color (HQ 2026-12-01-055; DESIGN 2026-12-01-056; the
// workbook's ED-06; specs/editor-parity-2.md B). The pure engine in
// src/lib/replaceColor.ts, then the editor store's replacePlan and
// replaceColor: across frames, in a selection, one undo step, preview and
// commit agreeing. Run from the repo root:
// `node scripts/editor-replace-test.mjs`. Every picture is made up here. It
// runs on a tree without Replace color too, and fails there.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.editor-replace-test');
const has = (rel) => fs.existsSync(path.join(ROOT, rel));
const read = (rel) => (has(rel) ? fs.readFileSync(path.join(ROOT, rel), 'utf8') : '');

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

const entries = { editorStore: path.join(ROOT, 'src/components/sprites/editorStore.ts') };
if (has('src/lib/replaceColor.ts')) entries.replaceColor = path.join(ROOT, 'src/lib/replaceColor.ts');
await build({
  entryPoints: entries,
  bundle: true, platform: 'node', format: 'esm', outdir: OUT, logLevel: 'error',
  tsconfig: path.join(ROOT, 'tsconfig.json'), outExtension: { '.js': '.mjs' },
  external: ['zustand', 'zustand/*'],
});
const load = (name) => (entries[name] ? import(pathToFileURL(path.join(OUT, `${name}.mjs`)).href) : Promise.resolve({}));
const { useEditorStore } = await load('editorStore');
const R = await load('replaceColor');
const s = () => useEditorStore.getState();
const key = (v) => JSON.stringify(v);
const sameBuf = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);

// A made-up two-tone coat, 4 by 2: navy body, lighter navy trim, a
// translucent navy edge, a see-through pixel and a gold button.
const NAVY = [20, 30, 90], TRIM = [40, 60, 150], GOLD = [230, 180, 40];
const W = 4, H = 2;
function coat() {
  const px = new Uint8ClampedArray(W * H * 4);
  const put = (p, c, a = 255) => px.set([...c, a], p * 4);
  put(0, NAVY); put(1, NAVY); put(2, TRIM); put(3, [22, 31, 92]);
  put(4, NAVY, 128); put(5, [0, 0, 0], 0); put(6, GOLD); put(7, TRIM);
  return px;
}
const rgbAt = (px, p) => [px[p * 4], px[p * 4 + 1], px[p * 4 + 2], px[p * 4 + 3]];

// ---- a. The engine, pure (src/lib/replaceColor.ts) ----
attempt('a1: DESIGN -056\'s words', () =>
  R.REPLACE_COLOR_LABEL === 'Replace color…' && R.REPLACE_TITLE === 'Replace color' && R.FROM_LABEL === 'From' && R.TO_LABEL === 'To'
  && R.PICK_FROM_PICTURE_LABEL === 'Pick from the picture' && R.USE_CURRENT_LABEL === 'Use current color' && R.THIS_FRAME_LABEL === 'This frame'
  && R.allFramesLabel(6) === 'All 6 frames' && R.SELECTION_LABEL === 'Selection' && R.REPLACE_LABEL === 'Replace'
  && R.NO_MATCH_LINE === 'No pixels match. Raise the tolerance, or pick another color.'
  && R.REPLACE_EVERYWHERE_LABEL === 'Replace this color everywhere'
  && R.PICK_A_COLOR_LABEL === 'Pick a color');
attempt('a2: the count and done lines, with one and many, and "in this frame" for one frame', () =>
  R.willChangeLine(412, 3, false) === '412 pixels in 3 frames will change.' && R.willChangeLine(412, 1, true) === '412 pixels in this frame will change.'
  && R.willChangeLine(1, 1, true) === '1 pixel in this frame will change.' && R.willChangeLine(5, 1, false) === '5 pixels in 1 frame will change.'
  && R.replacedLine(412, 3) === 'Replaced 412 pixels in 3 frames.' && R.replacedLine(1, 1) === 'Replaced 1 pixel in 1 frame.');
attempt('a3: at Exact only the navy matches: the lighter trim, a near navy, the gold and the see-through pixel do not', () => {
  const { mask, count } = R.replaceMask(coat(), W, H, NAVY, 0);
  return { ok: count === 3 && key([...mask]) === key([1, 1, 0, 0, 1, 0, 0, 0]), detail: { count, mask: [...mask] } };
});
attempt('a4: the tolerance is per channel on R, G and B; alpha is not compared; a fully see-through pixel never matches', () => {
  const at2 = R.replaceMask(coat(), W, H, NAVY, 2);
  const wide = R.replaceMask(coat(), W, H, [0, 0, 0], 64);
  return at2.count === 4 && at2.mask[3] === 1 && at2.mask[4] === 1 && wide.mask[5] === 0;
});
attempt('a5: within a mask (a selection) only its pixels match', () => {
  const sel = new Uint8Array([0, 1, 0, 0, 1, 0, 0, 0]);
  const { mask, count } = R.replaceMask(coat(), W, H, NAVY, 0, sel);
  return count === 2 && mask[0] === 0 && mask[1] === 1 && mask[4] === 1;
});
attempt('a6: a replace takes To\'s color and keeps each pixel\'s own alpha; the source is not touched', () => {
  const src = coat();
  const before = new Uint8ClampedArray(src);
  const { mask } = R.replaceMask(src, W, H, NAVY, 0);
  const out = R.applyReplace(src, mask, GOLD);
  return out !== src && sameBuf(src, before) && key(rgbAt(out, 0)) === key([...GOLD, 255]) && key(rgbAt(out, 4)) === key([...GOLD, 128])
    && key(rgbAt(out, 2)) === key([...TRIM, 255]) && key(rgbAt(out, 5)) === key([0, 0, 0, 0]);
});
attempt('a7: colors from hex; a bad one is null', () =>
  key(R.rgbFromHex('#1a2b3c')) === key([26, 43, 60]) && key(R.rgbFromHex('#FFFFFF')) === key([255, 255, 255])
  && R.rgbFromHex('#12345') === null && R.rgbFromHex('red') === null && R.hexFromRgb([26, 43, 60]) === '#1a2b3c');

// ---- b. The store: replacePlan and replaceColor ----
const NAVY_FRAME = (k) => { const px = coat(); px[0] = k; return px; }; // frames differ in pixel 0's red
function openThree(active = 0) {
  s().reset();
  return s().loadFrames([
    { id: 'fa', pixels: coat(), durationMs: 100 },
    { id: 'fb', pixels: (() => { const px = new Uint8ClampedArray(W * H * 4); px.set([...GOLD, 255], 0); return px; })(), durationMs: 100 },
    { id: 'fc', pixels: NAVY_FRAME(20), durationMs: 100 },
  ], W, H, { active });
}
function openOne() {
  s().reset();
  return s().loadFrames([{ id: 'one', pixels: coat(), durationMs: 100 }], W, H, {});
}
attempt('b1: one frame: navy to gold in one undo step; Undo restores the source byte for byte', () => {
  openOne();
  const before = new Uint8ClampedArray(s().pixels);
  const h0 = s().historyIndex;
  const r = s().replaceColor({ from: NAVY, to: GOLD, tolerance: 0, scope: 'frame' });
  const after = new Uint8ClampedArray(s().pixels);
  const h1 = s().historyIndex;
  s().undo();
  return { ok: r.pixels === 3 && r.frames === 1 && h1 === h0 + 1 && key(rgbAt(after, 0)) === key([...GOLD, 255]) && key(rgbAt(after, 2)) === key([...TRIM, 255])
    && sameBuf(s().pixels, before) && s().historyIndex === h0, detail: { r, h0, h1 } };
});
attempt('b2: All frames: every frame with a match changes, in one step; the frame showing stays; Undo restores them all', () => {
  openThree(1);
  const before = s().getFrames().map((f) => new Uint8ClampedArray(f.pixels));
  const plan = s().replacePlan({ from: NAVY, to: GOLD, tolerance: 0, scope: 'all' });
  const r = s().replaceColor({ from: NAVY, to: GOLD, tolerance: 0, scope: 'all' });
  const after = s().getFrames().map((f) => new Uint8ClampedArray(f.pixels));
  const shown = s().activeFrame;
  s().undo();
  const back = s().getFrames();
  return { ok: plan.pixels === 6 && plan.frames === 2 && r.pixels === 6 && r.frames === 2 && shown === 1
    && sameBuf(after[1], before[1]) && !sameBuf(after[0], before[0]) && !sameBuf(after[2], before[2])
    && back.every((f, i) => sameBuf(f.pixels, before[i])) && s().activeFrame === 1, detail: { plan, r, shown } };
});
attempt('b3: This frame: only the frame showing changes', () => {
  openThree(2);
  const r = s().replaceColor({ from: NAVY, to: GOLD, tolerance: 0, scope: 'frame' });
  const f = s().getFrames();
  return r.frames === 1 && key(rgbAt(f[2].pixels, 1)) === key([...GOLD, 255]) && key(rgbAt(f[0].pixels, 1)) === key([...NAVY, 255]);
});
attempt('b4: Selection: only the selected pixels change, and the selection stays', () => {
  openOne();
  const sel = new Uint8Array([0, 1, 0, 0, 0, 0, 0, 0]);
  useEditorStore.setState({ selection: sel });
  const r = s().replaceColor({ from: NAVY, to: GOLD, tolerance: 0, scope: 'selection' });
  return r.pixels === 1 && key(rgbAt(s().pixels, 0)) === key([...NAVY, 255]) && key(rgbAt(s().pixels, 1)) === key([...GOLD, 255]) && s().selection === sel;
});
attempt('b5: no match: nothing changes and no step is added', () => {
  openOne();
  const h0 = s().historyIndex, rev = s().revision;
  const r = s().replaceColor({ from: [1, 2, 3], to: GOLD, tolerance: 0, scope: 'frame' });
  return r.pixels === 0 && r.frames === 0 && s().historyIndex === h0 && s().revision === rev;
});
attempt('b6: the preview and the replace agree: the plan\'s mask is exactly the pixels that change in the frame showing', () => {
  openOne();
  const before = new Uint8ClampedArray(s().pixels);
  const plan = s().replacePlan({ from: NAVY, to: GOLD, tolerance: 2, scope: 'frame' });
  s().replaceColor({ from: NAVY, to: GOLD, tolerance: 2, scope: 'frame' });
  const changed = [...Array(W * H).keys()].map((p) => (rgbAt(before, p).join() !== rgbAt(s().pixels, p).join() ? 1 : 0));
  return { ok: key([...plan.mask]) === key(changed) && plan.pixels === 4, detail: { mask: [...plan.mask], changed } };
});
attempt('b7: with Mirror on, Replace is not mirrored', () => {
  openOne();
  useEditorStore.setState({ mirror: true });
  const r = s().replaceColor({ from: GOLD, to: NAVY, tolerance: 0, scope: 'frame' });
  useEditorStore.setState({ mirror: false });
  return r.pixels === 1 && key(rgbAt(s().pixels, 6)) === key([...NAVY, 255]) && key(rgbAt(s().pixels, 5)) === key([0, 0, 0, 0]);
});
attempt('b8: the plan changes nothing: no pixel, no step', () => {
  openThree(0);
  const before = s().getFrames().map((f) => new Uint8ClampedArray(f.pixels));
  const h0 = s().historyIndex, rev = s().revision;
  s().replacePlan({ from: NAVY, to: GOLD, tolerance: 64, scope: 'all' });
  return s().historyIndex === h0 && s().revision === rev && s().getFrames().every((f, i) => sameBuf(f.pixels, before[i]));
});
attempt('b9: a lifted piece is put down before Replace looks at the picture', () => {
  openOne();
  const sel = new Uint8Array([1, 1, 0, 0, 0, 0, 0, 0]);
  useEditorStore.setState({ selection: sel });
  s().liftSelection(false);
  const lifted = !!s().floating;
  const r = s().replaceColor({ from: NAVY, to: GOLD, tolerance: 0, scope: 'frame' });
  return { ok: lifted && !s().floating && r.pixels === 3, detail: { lifted, r } };
});

// Round 1's mutants that lived (mutants-replace.py U5, U6, U9, U10, U12).
attempt('a8: each of R, G and B on its own can put a pixel out of the tolerance', () => {
  const px = new Uint8ClampedArray(3 * 4);
  px.set([30, 30, 90, 255], 0); px.set([20, 40, 90, 255], 4); px.set([20, 30, 100, 255], 8);
  const { count } = R.replaceMask(px, 3, 1, NAVY, 5);
  return { ok: count === 0, detail: { count } };
});
attempt('a9: a tolerance above 64 is 64: a pixel 65 away does not match, one 64 away does', () => {
  const px = new Uint8ClampedArray(2 * 4);
  px.set([20 + 65, 30, 90, 255], 0); px.set([20 + 64, 30, 90, 255], 4);
  const { mask } = R.replaceMask(px, 2, 1, NAVY, 200);
  return { ok: mask[0] === 0 && mask[1] === 1, detail: { mask: [...mask] } };
});
attempt('b10: This frame\'s plan counts the frame showing only', () => {
  openThree(0);
  const one = s().replacePlan({ from: NAVY, tolerance: 0, scope: 'frame' });
  const all = s().replacePlan({ from: NAVY, tolerance: 0, scope: 'all' });
  return { ok: one.pixels === 3 && one.frames === 1 && all.pixels === 6 && all.frames === 2, detail: { one, all } };
});
attempt('b11: while a stroke is open Replace changes nothing', () => {
  openOne();
  const before = new Uint8ClampedArray(s().pixels);
  s().beginStroke();
  const r = s().replaceColor({ from: NAVY, to: GOLD, tolerance: 0, scope: 'frame' });
  const same = sameBuf(s().pixels, before);
  s().cancelStroke();
  return { ok: r.pixels === 0 && same, detail: { r, same } };
});
attempt('b12: Selection with no selection changes nothing and plans nothing', () => {
  openOne();
  useEditorStore.setState({ selection: null });
  const before = new Uint8ClampedArray(s().pixels);
  const h0 = s().historyIndex;
  const plan = s().replacePlan({ from: NAVY, tolerance: 0, scope: 'selection' });
  const r = s().replaceColor({ from: NAVY, to: GOLD, tolerance: 0, scope: 'selection' });
  return { ok: plan.pixels === 0 && r.pixels === 0 && sameBuf(s().pixels, before) && s().historyIndex === h0, detail: { plan, r } };
});

// ---- d. Round 3 (AUDIT -109 L2): what the phone sheet's view and the
// scope switch's keys decide, as pure functions (src/lib/replaceColor.ts).
const V0 = { zoom: 7, pan: { x: 0, y: 0 } };
const F1 = { zoom: 14.9, pan: { x: 0, y: -12 } };
const F2 = { zoom: 9.5, pan: { x: 0, y: -12 } };
const fn = (n) => typeof R[n] === 'function';
attempt('d1: the first reach over the canvas saves the view from before and asks for a fit', () => {
  if (!fn('sheetInset')) return { ok: false, detail: 'no sheetInset' };
  const r = R.sheetInset(R.SHEET_VIEW_START, 230, V0);
  return { ok: r.step === 'fit' && r.state.inset === 230 && key(r.state.saved) === key(V0) && r.state.fitted === null, detail: r };
});
attempt('d2: the same reach again changes nothing', () => {
  if (!fn('sheetInset')) return false;
  const a = R.sheetInset(R.SHEET_VIEW_START, 230, V0);
  const b = R.sheetInset(a.state, 230, V0);
  return { ok: b.step === 'none' && b.state === a.state, detail: b };
});
attempt('d3: a new reach fits again while the view is still the one fitted; the saved view stays the first', () => {
  if (!fn('sheetInset') || !fn('sheetFitted')) return false;
  const a = R.sheetFitted(R.sheetInset(R.SHEET_VIEW_START, 230, V0).state, F1);
  const b = R.sheetInset(a, 393, F1);
  const c = R.sheetInset(R.sheetFitted(b.state, F2), 230, F2);
  return { ok: b.step === 'fit' && c.step === 'fit' && key(c.state.saved) === key(V0) && key(a.fitted) === key(F1), detail: { b, c } };
});
attempt('d4: a view the person moved since the fit is kept (zoom, or a pan of more than half a pixel); a smaller drift is not a move', () => {
  if (!fn('sheetInset') || !fn('sheetFitted')) return false;
  const a = R.sheetFitted(R.sheetInset(R.SHEET_VIEW_START, 393, V0).state, F1);
  const zoomed = R.sheetInset(a, 230, { zoom: 32, pan: F1.pan });
  const panned = R.sheetInset(a, 230, { zoom: F1.zoom, pan: { x: 1, y: -12 } });
  const drift = R.sheetInset(a, 230, { zoom: F1.zoom, pan: { x: 0.3, y: -12.3 } });
  return { ok: zoomed.step === 'keep' && panned.step === 'keep' && drift.step === 'fit' && key(zoomed.state.saved) === key(V0), detail: { zoomed, panned, drift } };
});
attempt('d5: closing brings back the view from before the sheet, exactly, and starts afresh; with nothing saved, nothing', () => {
  if (!fn('sheetClosed')) return false;
  const a = R.sheetFitted(R.sheetInset(R.SHEET_VIEW_START, 230, V0).state, F1);
  const shut = R.sheetClosed(R.sheetInset(a, 393, { zoom: 32, pan: { x: 5, y: 5 } }).state);
  const none = R.sheetClosed(R.SHEET_VIEW_START);
  return { ok: key(shut.restore) === key(V0) && key(shut.state) === key(R.SHEET_VIEW_START) && none.restore === null, detail: { shut, none } };
});
attempt('d6: a sheet that never reached over the canvas saves nothing', () => {
  if (!fn('sheetInset')) return false;
  const r = R.sheetInset(R.SHEET_VIEW_START, 0, V0);
  return { ok: r.step === 'none' && r.state.saved === null, detail: r };
});
attempt('d6b: XF-R1 (AUDIT ship-6-repairs-r1): the sheet counts only where it reaches past the view\'s bottom; with the frame strip ending the view higher, it asks for nothing, saves nothing and leaves nothing to put back later', () => {
  if (!fn('sheetReach') || !fn('sheetInset')) return { ok: false, detail: 'no sheetReach' };
  const under = R.sheetInset(R.SHEET_VIEW_START, R.sheetReach(229, 231), { zoom: 11.19, pan: { x: 0, y: -8 } });
  return { ok: R.sheetReach(230, 0) === 230 && R.sheetReach(230, 229) === 230 && R.sheetReach(229, 231) === 0 && R.sheetReach(231, 231) === 0 && R.sheetReach(0, 0) === 0
    && under.step === 'none' && under.state.saved === null && R.sheetClosed(under.state).restore === null, detail: under };
});
attempt('d7: the scope switch\'s keys: Right and Down to the next, Left and Up to the one before, round the ends; Home the first, End the last; any other key is not its', () => {
  if (!fn('scopeKeyTarget')) return false;
  const t = (k, at, n = 3) => R.scopeKeyTarget(k, at, n);
  return { ok: t('ArrowRight', 0) === 1 && t('ArrowDown', 2) === 0 && t('ArrowLeft', 0) === 2 && t('ArrowUp', 1) === 0
    && t('Home', 2) === 0 && t('End', 0) === 2 && t('Enter', 0) === null && t(' ', 0) === null && t('a', 1) === null, detail: null };
});

// c: the panel and its place in the editor (DESIGN -056), pinned in the
// source; the browser probe checks what they do.
const panel = read('src/components/sprites/EditorReplaceColor.tsx');
const body = read('src/components/sprites/PixelEditorBody.tsx');
attempt('c1: the panel is a region named Replace color, and it previews through replacePlan only', () => ({
  ok: /role="region"\s+aria-label=\{REPLACE_TITLE\}/.test(panel)
    && /replacePlan\(\{ from: fromRgb, tolerance, scope: effectiveScope \}\)/.test(panel)
    && (panel.match(/\.replaceColor\(/g) || []).length === 1
    && /onPreview\(plan\.mask\)/.test(panel),
}));
attempt('c2: Replace is aria-disabled while nothing matches, and then does nothing', () => ({
  ok: /aria-disabled=\{!canReplace \|\| undefined\}/.test(panel)
    && /const canReplace = !!fromRgb && !!toRgb && plan\.pixels > 0;/.test(panel)
    && /if \(!canReplace \|\| !fromRgb \|\| !toRgb\) return;/.test(panel),
}));
attempt('c3: the count is said once, 500 ms after the last change, in a polite status', () => ({
  ok: /role="status" aria-live="polite"/.test(panel) && /setTimeout\(\(\) => setSpoken\(line\), 500\)/.test(panel),
}));
attempt('c4: Escape is Cancel, heard before the editor\'s own Escape', () => ({
  ok: /e\.key !== 'Escape'/.test(panel) && /addEventListener\('keydown', onKey, true\)/.test(panel) && /closeRef\.current\(null\)/.test(panel),
}));
attempt('c5: the scope switch shows only when it has a choice', () => ({
  ok: /\{(?:!compact && )?scopes\.length > 1 && \(/.test(panel) && /frameCount > 1 \?/.test(panel) && /hasSelection \?/.test(panel),
}));
attempt('c6: "Replace color..." is in the side panel\'s Image group and in More tools', () => ({
  ok: (body.match(/\{REPLACE_COLOR_LABEL\}/g) || []).length === 2 && /data-replace-trigger=""/.test(body),
}));
attempt('c7: open, the panel takes the Tool group\'s place from 768 px; below, a sheet with no backdrop', () => ({
  ok: /replaceUi && wide \? \(\s*<EditorReplaceColor[\s\S]{0,40}layout="panel"/.test(body)
    && /replaceUi && !wide && \(/.test(body)
    && /layout="sheet"/.test(body),
}));
attempt('c8: while it is open a press draws nothing; picking takes From on release, never a see-through pixel', () => ({
  ok: /if \(size === 1 && !gestureSessionRef\.current && replaceOpenRef\.current\) \{/.test(body)
    && /if \(size === 0 && pendingPickRef\.current\) \{/.test(body)
    && /if \(shown\[3\] === 0\) return;/.test(body),
}));
attempt('c9: opening it puts a lifted piece down', () => ({
  ok: /const openReplace = useCallback\([\s\S]{0,400}if \(st\.floating\) doneSelection\(\);/.test(body),
}));
attempt('c10: Fill\'s options open it with the last fill\'s replaced color, for every frame', () => ({
  ok: /\{REPLACE_EVERYWHERE_LABEL\}/.test(body)
    && /openReplace\(\{\s*from: lastFillFrom,\s*everywhere: true/.test(body)
    && /const was = [^\n]*\n[\s\S]{0,200}fillAt\(at\.x, at\.y/.test(body),
}));

// Round 2, DESIGN -081.
attempt('c11: an empty From says "Pick a color" in its hex\'s place, muted', () => ({
  ok: /\{from === null && <span className="text-xs font-mono text-text-muted">\{PICK_A_COLOR_LABEL\}<\/span>\}/.test(panel),
}));
attempt('c12: on a phone, while picking, the sheet holds only its title, From and Cancel', () => ({
  ok: /const compact = layout === 'sheet' && picking;/.test(panel)
    && /\{compact \? fromBlock : \(/.test(panel)
    && (panel.match(/\{!compact && /g) || []).length >= 4,
}));
attempt('c13: the canvas view ends above the sheet and refits to it, unless the person moved it; the view comes back when it closes', () => ({
  // XF-L1: the view ends above the sheet or the frame strip, whichever reaches further.
  ok: /const viewBottom = Math\.max\(replaceInset, stripInset\);/.test(body) && /\.\.\.\(viewBottom > 0 \? \{ bottom: viewBottom \} : \{\}\)/.test(body)
    && /const forceFit = refitAboveSheetRef\.current;/.test(body)
    && /if \(forceFit\) \{\s*openedUnfittedRef\.current = false;\s*put\(Math\.min\(f, MAX_ZOOM\), \{ x: 0, y: fitPanY\(pad\) \}\);/.test(body)
    && /const restore = restoreViewRef\.current;/.test(body),
}));

// Round 2, AUDIT -087 L2: the scope radios are one Tab stop, moved by arrows.
attempt('c14: the scope switch is one Tab stop (a roving tabindex), and the arrow keys, Home and End move the choice', () => ({
  ok: /tabIndex=\{effectiveScope === id \? 0 : -1\}/.test(panel)
    && /onKeyDown=\{onScopeKey\}/.test(panel),
}));

// Round 3, AUDIT -109 M1 and L1: the Select tool's keys and the tool keys
// wait while Replace color is open; the body and the switch use section d.
attempt('c15: while Replace color is open the Select tool\'s keys (arrows, Escape, Delete, Backspace, Enter) and the tool keys wait; "?" still opens the keys list', () => ({
  ok: /if \(tool !== 'select'\) return;\s*const onKey = \(e: KeyboardEvent\) => \{\s*\/\/[^\n]*\n(?:\s*\/\/[^\n]*\n)*\s*if \(replaceOpenRef\.current\) return;/.test(body)
    && /openKeys\(\);\s*return;\s*\}\s*(?:\/\/[^\n]*\n\s*)*if \(replaceOpenRef\.current\) return;/.test(body),
}));
attempt('c16: the body keeps the sheet\'s view through sheetInset, sheetFitted and sheetClosed; the switch moves by scopeKeyTarget', () => ({
  ok: /sheetInset\(/.test(body) && /sheetFitted\(/.test(body) && /sheetClosed\(/.test(body) && /scopeKeyTarget\(e\.key, at, scopes\.length\)/.test(panel),
}));

// The logged Low from AUDIT 2026-12-01-120, ridden with ED-16 (AUDIT -179):
// a check of its own for the line that moves the focus to the new choice.
attempt('c17: an arrow key on the scope switch moves the focus to the new choice, not only the choice', () => ({
  ok: /setScope\(scopes\[next\]\[0\]\);\s*scopeRef\.current\?\.querySelectorAll<HTMLButtonElement>\('\[role="radio"\]'\)\[next\]\?\.focus\(\);/.test(panel),
}));

console.log(failed === 0 ? 'all passed' : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
