// scripts/editor-remap-test.mjs
//
// ED-16, palette remap across frames (HQ ring Dec 1 16:21 UTC; the audit
// workbook's ED-16: "Preview a palette remap across selected frames. Show
// affected colors and offer a copy of the variant. Keep transparent pixels
// and preserve locked colors."). The pure engine in src/lib/paletteRemap.ts,
// then the editor store's remapPlan and remapColors: one mapping for every
// frame in scope, alpha kept, locked colors kept, one undo step, and a copy
// that leaves the original frames as they were. Run from the repo root:
// `node scripts/editor-remap-test.mjs`. Every picture is made up here. It
// runs on a tree without the remap too, and fails there.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// The store builds an ImageData as a size hint when it loads one picture;
// Node has none, so a plain stand-in.
globalThis.ImageData ??= class ImageData {
  constructor(data, width, height) { this.data = data; this.width = width; this.height = height; }
};

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.editor-remap-test');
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

const entries = { editorStore: path.join(ROOT, 'src/components/sprites/editorStore.ts') };
if (has('src/lib/paletteRemap.ts')) entries.paletteRemap = path.join(ROOT, 'src/lib/paletteRemap.ts');
await build({
  entryPoints: entries,
  bundle: true, platform: 'node', format: 'esm', outdir: OUT, logLevel: 'error',
  tsconfig: path.join(ROOT, 'tsconfig.json'), outExtension: { '.js': '.mjs' },
  external: ['zustand', 'zustand/*'],
});
const load = (name) => (entries[name] ? import(pathToFileURL(path.join(OUT, `${name}.mjs`)).href) : Promise.resolve({}));
const { useEditorStore } = await load('editorStore');
const P = await load('paletteRemap');
const s = () => useEditorStore.getState();
const key = (v) => JSON.stringify(v);
const sameBuf = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);
const fn = (n) => typeof P[n] === 'function';

// A made-up five-color knight, 4 by 2, in three frames: skin, hair, a dark
// and a light shirt, boots; a see-through pixel and a translucent edge.
const SKIN = [232, 180, 140], HAIR = [90, 50, 30], DARK = [150, 30, 40], LIGHT = [210, 70, 80], BOOT = [40, 40, 50];
const W = 4, H = 2;
function knight(swap = false) {
  const px = new Uint8ClampedArray(W * H * 4);
  const put = (p, c, a = 255) => px.set([...c, a], p * 4);
  put(0, HAIR); put(1, SKIN); put(2, swap ? LIGHT : DARK); put(3, swap ? DARK : LIGHT);
  put(4, BOOT); put(5, [0, 0, 0], 0); put(6, DARK, 128); put(7, SKIN);
  return px;
}
// "Team blue": four named colors.
const NAVY = [30, 40, 110], SKY = [90, 140, 220], INK = [20, 20, 30], SAND = [200, 170, 120];
const TEAM = [NAVY, SKY, INK, SAND];
const k = (c) => (c[0] << 16) | (c[1] << 8) | c[2];
const rgbAt = (px, p) => [px[p * 4], px[p * 4 + 1], px[p * 4 + 2], px[p * 4 + 3]];
const colorsOf = (px) => { const out = new Set(); for (let p = 0; p < px.length / 4; p++) if (px[p * 4 + 3] > 0) out.add(k([px[p * 4], px[p * 4 + 1], px[p * 4 + 2]])); return out; };

// ---- a. The engine, pure (src/lib/paletteRemap.ts) ----
attempt('a1: a color key is 0xRRGGBB, and back', () =>
  fn('keyOf') && P.keyOf(1, 2, 3) === 0x010203 && key(P.rgbOfKey(0xa0b0c0)) === key([160, 176, 192]));
attempt('a2: the colors in some frames, counted where alpha > 0, most used first, ties by key; a mask counts only its pixels', () => {
  if (!fn('colorsIn')) return false;
  const all = P.colorsIn([knight(), knight(true), knight()]);
  // At 6 each, dark (0x961e28) comes before skin (0xe8b48c): ties by key.
  const want = [[k(DARK), 6], [k(SKIN), 6], [k(BOOT), 3], [k(HAIR), 3], [k(LIGHT), 3]];
  const masked = P.colorsIn([knight()], new Uint8Array([1, 1, 0, 0, 0, 1, 1, 0]));
  return { ok: key(all.map((c) => [c.key, c.count])) === key(want) && key(masked.map((c) => [c.key, c.count])) === key([[k(DARK), 1], [k(SKIN), 1], [k(HAIR), 1]].sort((a, b) => b[1] - a[1] || a[0] - b[0])), detail: { all, masked } };
});
attempt('a3: OKLab: black is 0, white is L 1; near colors are nearer than far ones', () => {
  if (!fn('oklab') || !fn('oklabDistance2')) return false;
  const b = P.oklab([0, 0, 0]), w = P.oklab([255, 255, 255]);
  const near = P.oklabDistance2(DARK, LIGHT), far = P.oklabDistance2(DARK, SKY);
  return { ok: Math.abs(b[0]) < 1e-6 && Math.abs(w[0] - 1) < 1e-3 && Math.abs(w[1]) < 1e-3 && Math.abs(w[2]) < 1e-3 && near < far, detail: { b, w, near, far } };
});
attempt('a3b: OKLab matches the reference values (Ottosson): sRGB red is L 0.62796, a 0.22486, b 0.12585; mid grey #777777 is L 0.56926, a and b 0', () => {
  if (!fn('oklab')) return false;
  const [l, a, b] = P.oklab([255, 0, 0]);
  const [gl, ga, gb] = P.oklab([119, 119, 119]);
  const near = (x, y) => Math.abs(x - y) < 5e-4;
  return { ok: near(l, 0.62796) && near(a, 0.22486) && near(b, 0.12585) && near(gl, 0.56926) && Math.abs(ga) < 1e-4 && Math.abs(gb) < 1e-4, detail: { red: [l, a, b], grey: [gl, ga, gb] } };
});
attempt('a4: the nearest mapping sends each unlocked color to its nearest palette color; a locked color keeps itself', () => {
  if (!fn('nearestMapping')) return false;
  const m = P.nearestMapping([k(SKIN), k(HAIR), k(DARK), k(LIGHT), k(BOOT)], TEAM, new Set([k(SKIN)]));
  // Worked out apart from the code (Python, the same OKLab matrices): hair is
  // nearest navy (0.0325, ink 0.0340), the dark shirt navy (0.0678), the
  // light shirt sand (0.0487, sky 0.0745), boots ink (0.0072).
  const exp = new Map([[k(SKIN), k(SKIN)], [k(HAIR), k(NAVY)], [k(DARK), k(NAVY)], [k(LIGHT), k(SAND)], [k(BOOT), k(INK)]]);
  return { ok: key([...m]) === key([...exp]), detail: [...m].map(([a, b]) => [a.toString(16), b.toString(16)]) };
});
attempt('a5: a tie goes to the earlier palette color', () => {
  if (!fn('nearestMapping')) return false;
  const m = P.nearestMapping([k([100, 100, 100])], [[90, 100, 100], [110, 100, 100]], new Set());
  const m2 = P.nearestMapping([k([100, 100, 100])], [[110, 100, 100], [90, 100, 100]], new Set());
  // Not a true tie in OKLab, so build one: the same color twice.
  const m3 = P.nearestMapping([k([100, 100, 100])], [[10, 20, 30], [10, 20, 30]], new Set());
  return { ok: m.size === 1 && m2.size === 1 && m3.get(k([100, 100, 100])) === k([10, 20, 30]), detail: null };
});
attempt('a6: a mapping applied keeps each pixel\'s alpha, leaves see-through and unmapped pixels, writes a new buffer, and counts the pixels whose color changed', () => {
  if (!fn('applyMapping')) return false;
  const src = knight();
  const before = new Uint8ClampedArray(src);
  const m = new Map([[k(DARK), k(NAVY)], [k(SKIN), k(SKIN)]]);
  const r = P.applyMapping(src, m);
  return { ok: r.out !== src && sameBuf(src, before) && r.changed === 2
    && key(rgbAt(r.out, 2)) === key([...NAVY, 255]) && key(rgbAt(r.out, 6)) === key([...NAVY, 128])
    && key(rgbAt(r.out, 1)) === key([...SKIN, 255]) && key(rgbAt(r.out, 0)) === key([...HAIR, 255]) && key(rgbAt(r.out, 5)) === key([0, 0, 0, 0]), detail: { changed: r.changed } };
});
attempt('a6b: a see-through pixel keeps its bytes even when its color is mapped', () => {
  if (!fn('applyMapping')) return false;
  const px = new Uint8ClampedArray([...DARK, 0, ...DARK, 255]);
  const r = P.applyMapping(px, new Map([[k(DARK), k(NAVY)]]));
  return { ok: key(Array.from(r.out)) === key([...DARK, 0, ...NAVY, 255]) && r.changed === 1, detail: Array.from(r.out) };
});
attempt('a7: a mask limits the mapping to its pixels', () => {
  if (!fn('applyMapping')) return false;
  const r = P.applyMapping(knight(), new Map([[k(DARK), k(NAVY)]]), new Uint8Array([0, 0, 0, 0, 0, 0, 1, 0]));
  return { ok: r.changed === 1 && key(rgbAt(r.out, 2)) === key([...DARK, 255]) && key(rgbAt(r.out, 6)) === key([...NAVY, 128]), detail: r.changed };
});
attempt('a8: the workbook\'s check: five colors to four named ones with skin locked; one mapping in every frame, and no color outside the palette and the lock', () => {
  if (!fn('nearestMapping') || !fn('applyMapping') || !fn('colorsIn')) return false;
  const frames = [knight(), knight(true), knight()];
  const m = P.nearestMapping(P.colorsIn(frames).map((c) => c.key), TEAM, new Set([k(SKIN)]));
  const outs = frames.map((f) => P.applyMapping(f, m).out);
  const allowed = new Set([...TEAM.map(k), k(SKIN)]);
  const used = new Set(outs.flatMap((o) => [...colorsOf(o)]));
  // The same source color lands on the same color in every frame.
  const same = [0, 1, 2].every((p) => { const src = frames.map((f) => k(f.slice(p * 4, p * 4 + 3))); const dst = outs.map((o) => k(o.slice(p * 4, p * 4 + 3))); return src.every((c, i) => m.get(c) === dst[i]); });
  return { ok: [...used].every((c) => allowed.has(c)) && same && used.has(k(SKIN)) && used.size <= 5, detail: [...used].map((c) => c.toString(16)) };
});

attempt('a9: DESIGN\'s words (design/tickets/remap-colors.md), one and many', () =>
  P.REMAP_COLORS_LABEL === 'Remap colors\u2026' && P.REMAP_TITLE === 'Remap colors'
  && P.REMAP_LEAD === 'Change colors across frames in one go. Nothing changes until you apply.'
  && P.MATCH_TO_LABEL === 'Match to' && P.MATCH_LABEL === 'Match' && P.NO_PALETTE_LINE === 'Save or import a palette first, under Color.'
  && P.GO_TO_PALETTES_LABEL === 'Go to palettes' && P.CURRENT_COLOR_LABEL === 'Current color' && P.KEEP_THIS_COLOR_LABEL === 'Keep this color'
  && P.KEPT_LABEL === 'Kept' && P.KEEP_LABEL === 'Keep' && P.LIST_NOTE === 'Locked colors keep themselves. See-through pixels are never changed.'
  && P.SHOW_ORIGINAL_LABEL === 'Show original' && P.NO_COLORS_CHANGE_LINE === 'No colors change yet.' && P.APPLY_LABEL === 'Apply'
  && P.APPLY_COPY_LABEL === 'Apply to a copy' && P.COPY_REMOVE_HINT === 'Remove it on Upload & Slice if you change your mind.' && P.REMAP_ROW_CAP === 64
  && P.selectedFramesLabel(3) === 'Selected frames (3)' && P.pxLabel(412) === '412 px'
  && P.changeLabel('#1f3a8a', '#d4a72c') === 'Change #1f3a8a to #d4a72c' && P.keepLabel('#1f3a8a') === 'Keep #1f3a8a' && P.lockLabel('#e0ac69') === 'Lock #e0ac69'
  && P.matchedLine(12, 'Pico-8') === '12 colors matched to "Pico-8". Locked colors kept.' && P.matchedLine(1, 'Dawn') === '1 color matched to "Dawn". Locked colors kept.'
  && P.capLine(212) === 'Showing the 64 most used of 212 colors. "Match to a palette" maps every color, listed or not.'
  && P.colorsChangeLine(8, 6) === '8 colors change in 6 frames.' && P.colorsChangeLine(1, 1) === '1 color changes in 1 frame.'
  && P.recoloredLine(8, 6) === 'Recolored 8 colors in 6 frames.' && P.recoloredLine(1, 1) === 'Recolored 1 color in 1 frame.'
  && P.copyAddedLine('Walk recolor') === 'Added a new animation, "Walk recolor", on Upload & Slice. Your original is unchanged.');
attempt('a10: the panel\'s mapping: each color in scope to its target; locked colors, colors with no target and colors mapped to themselves are left out', () => {
  if (!fn('effectiveMapping')) return false;
  const m = P.effectiveMapping([k(SKIN), k(HAIR), k(DARK), k(LIGHT)], new Map([[k(SKIN), k(SAND)], [k(HAIR), k(HAIR)], [k(DARK), k(NAVY)], [k(BOOT), k(INK)]]), new Set([k(SKIN)]));
  return { ok: key([...m]) === key([[k(DARK), k(NAVY)]]), detail: [...m] };
});

// ---- b. The store: remapPlan and remapColors ----
function openThree(active = 0) {
  s().reset();
  return s().loadFrames([
    { id: 'f1', pixels: knight(), durationMs: 100 },
    { id: 'f2', pixels: knight(true), durationMs: 150 },
    { id: 'f3', pixels: knight(), durationMs: 200 },
  ], W, H, { active });
}
const TEAM_MAP = () => new Map([[k(SKIN), k(SKIN)], [k(HAIR), k(INK)], [k(DARK), k(NAVY)], [k(LIGHT), k(SKY)], [k(BOOT), k(INK)]]);
const hasStore = () => typeof s().remapPlan === 'function' && typeof s().remapColors === 'function';
attempt('b1: the colors in scope, and the plan for this frame: what would change, and the remapped frame for the preview; nothing changes', () => {
  if (!hasStore() || typeof s().remapColorsIn !== 'function') return false;
  openThree(1);
  const before = s().getFrames().map((f) => new Uint8ClampedArray(f.pixels));
  const h0 = s().historyIndex;
  const colors = s().remapColorsIn('frame');
  const all = s().remapColorsIn('all');
  const plan = s().remapPlan({ mapping: TEAM_MAP(), scope: 'frame' });
  const same = s().getFrames().every((f, i) => sameBuf(f.pixels, before[i])) && s().historyIndex === h0;
  return { ok: key(colors.map((c) => c.key)) === key([k(DARK), k(SKIN), k(BOOT), k(HAIR), k(LIGHT)]) && all[0].count === 6
    && plan.frames === 1 && plan.pixels === 5 && plan.previews.size === 1 && sameBuf(plan.previews.get('f2'), P.applyMapping(knight(true), TEAM_MAP()).out) && same,
    detail: { frames: plan.frames, pixels: plan.pixels, n: plan.previews.size } };
});
attempt('b1b: the plan for all frames previews every frame that changes, by id', () => {
  if (!hasStore()) return false;
  openThree(0);
  const plan = s().remapPlan({ mapping: new Map([[k(LIGHT), k(SKY)]]), scope: 'all' });
  return { ok: plan.frames === 3 && plan.pixels === 3 && key([...plan.previews.keys()]) === key(['f1', 'f2', 'f3']), detail: { frames: plan.frames, keys: [...plan.previews.keys()] } };
});
attempt('b1c: the plan previews only the frames in scope that change', () => {
  if (!hasStore()) return false;
  s().reset();
  const plain = new Uint8ClampedArray(W * H * 4).fill(0);
  plain.set([...BOOT, 255], 0);
  s().loadFrames([
    { id: 'f1', pixels: knight(), durationMs: 100 },
    { id: 'f2', pixels: plain, durationMs: 150 },
    { id: 'f3', pixels: knight(), durationMs: 200 },
  ], W, H, { active: 0 });
  const plan = s().remapPlan({ mapping: new Map([[k(LIGHT), k(SKY)]]), scope: 'all' });
  return { ok: plan.frames === 2 && key([...plan.previews.keys()]) === key(['f1', 'f3']), detail: { frames: plan.frames, keys: [...plan.previews.keys()] } };
});
attempt('b2: All frames: every frame remapped by the one mapping, in one step; the frame showing stays; Undo puts all back byte for byte', () => {
  if (!hasStore()) return false;
  openThree(1);
  const before = s().getFrames().map((f) => new Uint8ClampedArray(f.pixels));
  const h0 = s().historyIndex;
  const r = s().remapColors({ mapping: TEAM_MAP(), scope: 'all' });
  const after = s().getFrames().map((f) => new Uint8ClampedArray(f.pixels));
  const h1 = s().historyIndex;
  const shown = s().activeFrame;
  s().undo();
  const back = s().getFrames();
  return { ok: r.frames === 3 && r.pixels === 15 && h1 === h0 + 1 && shown === 1 && after.every((px, i) => sameBuf(px, P.applyMapping(before[i], TEAM_MAP()).out))
    && sameBuf(s().pixels, before[1]) && back.every((f, i) => sameBuf(f.pixels, before[i])) && s().historyIndex === h0, detail: r };
});
attempt('b3: Selected frames: only the strip\'s selection changes', () => {
  if (!hasStore()) return false;
  openThree(0);
  s().selectFrame(2, 'toggle');
  const before = s().getFrames().map((f) => new Uint8ClampedArray(f.pixels));
  const r = s().remapColors({ mapping: TEAM_MAP(), scope: 'selected' });
  const f = s().getFrames();
  return { ok: key(s().selectedFrameIds) === key(['f1', 'f3']) && r.frames === 2 && !sameBuf(f[0].pixels, before[0]) && sameBuf(f[1].pixels, before[1]) && !sameBuf(f[2].pixels, before[2]), detail: r };
});
attempt('b3b: the frame showing is always in the strip\'s selection, so Selected frames covers it: a toggle keeps it, and moving to a frame selects that frame alone', () => {
  if (!hasStore()) return false;
  openThree(0);
  s().selectFrame(0, 'toggle');
  s().selectFrame(2, 'toggle');
  const a = key(s().selectedFrameIds);
  s().setActiveFrame(1);
  const b = key(s().selectedFrameIds);
  const before = s().getFrames().map((f) => new Uint8ClampedArray(f.pixels));
  const r = s().remapColors({ mapping: TEAM_MAP(), scope: 'selected' });
  const f = s().getFrames();
  return { ok: a === key(['f1', 'f3']) && b === key(['f2']) && r.frames === 1 && sameBuf(f[0].pixels, before[0]) && !sameBuf(f[1].pixels, before[1]) && sameBuf(f[2].pixels, before[2]), detail: { a, b, r } };
});
attempt('b4: copies for "Apply to a copy": what Apply would give, every frame in order with its duration, the frames in scope remapped; the editor\'s frames and history are not changed', () => {
  if (!hasStore() || typeof s().remapCopies !== 'function') return false;
  openThree(0);
  s().selectFrame(1, 'toggle');
  const before = s().getFrames().map((f) => new Uint8ClampedArray(f.pixels));
  const h0 = s().historyIndex;
  const r = s().remapCopies({ mapping: TEAM_MAP(), scope: 'selected' });
  const same = s().getFrames().every((f, i) => sameBuf(f.pixels, before[i])) && s().historyIndex === h0 && s().getFrames().length === 3;
  return { ok: r.frames === 2 && r.pixels === 10 && key(r.copies.map((c) => [c.sourceId, c.durationMs])) === key([['f1', 100], ['f2', 150], ['f3', 200]])
    && sameBuf(r.copies[0].pixels, P.applyMapping(before[0], TEAM_MAP()).out) && sameBuf(r.copies[1].pixels, P.applyMapping(before[1], TEAM_MAP()).out)
    && sameBuf(r.copies[2].pixels, before[2]) && r.copies[2].pixels !== s().getFrames()[2].pixels && same, detail: { frames: r.frames, pixels: r.pixels, n: r.copies.length } };
});
attempt('b5: with nothing to change there are no copies', () => {
  if (!hasStore() || typeof s().remapCopies !== 'function') return false;
  openThree(0);
  const r = s().remapCopies({ mapping: new Map([[k(SKIN), k(SKIN)]]), scope: 'all' });
  return { ok: r.copies.length === 0 && r.pixels === 0, detail: r };
});
attempt('b6: a mapping that changes nothing takes no step', () => {
  if (!hasStore()) return false;
  openThree(0);
  const h0 = s().historyIndex;
  const r = s().remapColors({ mapping: new Map([[k(SKIN), k(SKIN)]]), scope: 'all' });
  return { ok: r.pixels === 0 && s().historyIndex === h0, detail: r };
});
attempt('b7: while a stroke is open the remap changes nothing', () => {
  if (!hasStore()) return false;
  openThree(0);
  const before = new Uint8ClampedArray(s().pixels);
  s().beginStroke();
  const r = s().remapColors({ mapping: TEAM_MAP(), scope: 'frame' });
  const same = sameBuf(s().pixels, before);
  s().cancelStroke();
  return { ok: r.pixels === 0 && same, detail: r };
});
attempt('b8: a lifted piece is put down first; the remap then sees it', () => {
  if (!hasStore()) return false;
  openThree(0);
  useEditorStore.setState({ selection: new Uint8Array([1, 1, 0, 0, 0, 0, 0, 0]) });
  s().liftSelection(false);
  const lifted = !!s().floating;
  const r = s().remapColors({ mapping: TEAM_MAP(), scope: 'frame' });
  return { ok: lifted && !s().floating && r.pixels === 5 && key(rgbAt(s().pixels, 0)) === key([...INK, 255]), detail: r };
});
attempt('b9: one picture (one frame): the remap works on it, in one step, and the scope switch has nothing to add', () => {
  if (!hasStore()) return false;
  s().reset();
  s().loadFrames([{ id: 'one', pixels: knight(), durationMs: 100 }], W, H, {});
  const h0 = s().historyIndex;
  const r = s().remapColors({ mapping: TEAM_MAP(), scope: 'frame' });
  const ok = r.pixels === 5 && sameBuf(s().pixels, P.applyMapping(knight(), TEAM_MAP()).out) && s().historyIndex === h0 + 1;
  s().undo();
  return { ok: ok && sameBuf(s().pixels, knight()), detail: r };
});
attempt('b10: a picture set by hand with no frames (the store\'s one-buffer case): the remap is one step, and Undo puts it back', () => {
  if (!hasStore()) return false;
  s().reset();
  useEditorStore.setState({ pixels: knight(), width: W, height: H, frames: [], historyStack: [knight()], historyIndex: 0 });
  const plan = s().remapPlan({ mapping: TEAM_MAP(), scope: 'frame' });
  const r = s().remapColors({ mapping: TEAM_MAP(), scope: 'frame' });
  const ok = plan.frames === 1 && key([...plan.previews.keys()]) === key(['']) && r.pixels === 5 && r.frames === 1
    && sameBuf(s().pixels, P.applyMapping(knight(), TEAM_MAP()).out) && s().historyIndex === 1;
  s().undo();
  return { ok: ok && sameBuf(s().pixels, knight()) && s().historyIndex === 0, detail: { plan: plan.frames, r, h: s().historyIndex } };
});

// ---- c. "Apply to a copy" on Upload & Slice (DESIGN's ticket, section 6):
// a new animation beside the original (src/lib/groupEditing.ts).
const G = await (async () => {
  if (!has('src/lib/groupEditing.ts')) return {};
  await build({
    entryPoints: { groupEditing: path.join(ROOT, 'src/lib/groupEditing.ts') },
    bundle: true, platform: 'node', format: 'esm', outdir: OUT, logLevel: 'error',
    tsconfig: path.join(ROOT, 'tsconfig.json'), outExtension: { '.js': '.mjs' },
  });
  return import(pathToFileURL(path.join(OUT, 'groupEditing.mjs')).href);
})();
attempt('c1: the copy\'s name: "{Walk} recolor", then "{Walk} recolor 2" and on while a name is taken', () =>
  typeof G.recolorName === 'function' && G.recolorName('Walk', new Set()) === 'Walk recolor'
  && G.recolorName('Walk', new Set(['Walk recolor'])) === 'Walk recolor 2'
  && G.recolorName('Walk', new Set(['Walk recolor', 'Walk recolor 2'])) === 'Walk recolor 3');
attempt('c2: the copy is a new animation: its own animation id and frame ids, the group\'s type, fps and loop, each frame\'s duration, an image for each frame; the group is not changed', () => {
  if (typeof G.copyGroup !== 'function') return false;
  const group = { id: 'walk', name: 'Walk', type: 'walk', fps: 8, loop: true, frames: [
    { id: 'a', imageData: null, x: 0, y: 0, width: 32, height: 32, duration: 125 },
    { id: 'b', imageData: null, x: 32, y: 0, width: 32, height: 32, duration: 125 },
  ] };
  const before = key(group);
  let n = 0;
  const out = G.copyGroup(group, [{ dataUrl: 'data:image/png;base64,AA', durationMs: 125 }, { dataUrl: 'data:image/png;base64,BB', durationMs: 300 }], 'Walk recolor', () => 'anim-new', () => `frame-new${n++}`);
  const a = out.animation;
  return { ok: key(group) === before && a.id === 'anim-new' && a.name === 'Walk recolor' && a.type === 'walk' && a.fps === 8 && a.loop === true
    && key(a.frames.map((f) => [f.id, f.width, f.height, f.duration, f.imageData, f.x, f.y])) === key([['frame-new0', 32, 32, 125, null, 0, 0], ['frame-new1', 32, 32, 300, null, 0, 0]])
    && key(out.images) === key([['frame-new0', 'data:image/png;base64,AA'], ['frame-new1', 'data:image/png;base64,BB']]), detail: out };
});

// ---- d. The panel and the editor (DESIGN's ticket, sections 1 to 6), read
// from the source; the harness probe checks the same in a browser.
const read = (rel) => (has(rel) ? fs.readFileSync(path.join(ROOT, rel), 'utf8') : '');
const body = read('src/components/sprites/PixelEditorBody.tsx');
const panel = read('src/components/sprites/EditorRemapColors.tsx');
const strip = read('src/components/sprites/EditorFrameStrip.tsx');
const groupEd = read('src/components/sprites/useGroupEditor.tsx');
const editor = read('src/components/sprites/PixelEditor.tsx');
attempt('d1: "Remap colors..." follows "Replace color..." in the side panel\'s Image group and in More tools', () => {
  const at = (re) => { const m = re.exec(body); return m ? m.index : -1; };
  const panelReplace = at(/<Replace size=\{14\} \/> \{REPLACE_COLOR_LABEL\}/), panelRemap = at(/<Palette size=\{14\} \/> \{REMAP_COLORS_LABEL\}/);
  const moreReplace = at(/<Replace size=\{18\} \/><span>\{REPLACE_COLOR_LABEL\}/), moreRemap = at(/<Palette size=\{18\} \/><span>\{REMAP_COLORS_LABEL\}/);
  return { ok: panelReplace > 0 && panelRemap > panelReplace && moreReplace > 0 && moreRemap > moreReplace && /data-remap-trigger=""/.test(body)
    && (body.match(/\{REMAP_COLORS_LABEL\}/g) || []).length === 2, detail: { panelReplace, panelRemap, moreReplace, moreRemap } };
});
attempt('d2: open, the panel takes the Tool group\'s place from 768 px; below, a sheet with no backdrop that keeps the canvas view as Replace color\'s does', () => ({
  ok: /remapOpen && wide \? \(\s*<EditorRemapColors\s*layout="panel"/.test(body)
    && /remapOpen && !wide && \(\s*<div\s*ref=\{replaceSheetRef\}\s*data-remap-sheet=""/.test(body)
    && /<EditorRemapColors\s*layout="sheet"/.test(body)
    && /const sheetKind = wide \? null : replaceUi \? 'replace' : remapOpen \? 'remap' : null;/.test(body)
    && /\}, \[replaceSheetShown, sheetKind\]\);/.test(body)
    && /role="region" aria-label=\{REMAP_TITLE\}/.test(panel),
}));
attempt('d3: while it is open a press draws nothing, and the Select tool\'s keys and the tool keys wait', () => ({
  ok: /if \(size === 1 && !gestureSessionRef\.current && remapOpenRef\.current\) \{\s*(?:\/\/[^\n]*\n\s*)*return;\s*\}/.test(body)
    && (body.match(/if \(replaceOpenRef\.current\) return;\s*if \(remapOpenRef\.current\) return;/g) || []).length === 2,
}));
attempt('d4: Remap colors and Replace color never open together; opening either puts a lifted piece down', () => ({
  ok: /const openRemap = useCallback\([\s\S]{0,200}if \(st\.floating\) doneSelection\(\);\s*if \(replaceOpenRef\.current\) \{[\s\S]{0,250}setReplaceUi\(null\);/.test(body)
    && /const openReplace = useCallback\([\s\S]{0,400}if \(remapOpenRef\.current\) \{[\s\S]{0,120}setRemapOpen\(false\);/.test(body),
}));
attempt('d5: the preview: the frame showing is drawn remapped, and the strip\'s thumbnails in scope and its animation preview show remapped', () => ({
  // Layers L1: the remapped buffer is the layer drawn on, laid down with the
  // other visible layers (livePicture; framePicture in the strip).
  ok: /const live = remapPreviewRef\.current\?\.get\(frames\[activeFrame\]\?\.id \?\? ''\) \?\? pixels;\s*const shown = livePicture\(frames\[activeFrame\], layers, width, height, activeLayer, live, REFERENCE_ALPHA\);/.test(body)
    && /new ImageData\(new Uint8ClampedArray\(shown\), width, height\)/.test(body)
    && /previews=\{remapPreview\}/.test(body)
    && /<FrameThumb pixels=\{framePicture\(f, layers, activeLayer, width, height, previews\?\.get\(f\.id\)\)\}/.test(strip)
    && /<FramePreview playing=\{playing\} mode=\{mode\} previews=\{previews\} \/>/.test(strip) && /return framePicture\(f, s\.layers, s\.activeLayer, width, height, previews\?\.get\(f\.id\)\);/.test(strip)
    && /if \(!preview\) return frameShown\(f, layers, width, height\);/.test(strip)
    && /onPreview\(original \? null : plan\.previews\)/.test(panel),
}));
attempt('d6: "Apply to a copy" is offered only when the editor was opened from an animation, and writes a new animation there', () => ({
  ok: (body.match(/onApplyCopy=\{framesMode \? onSaveCopy : undefined\}/g) || []).length === 2
    && /\{onApplyCopy && \(/.test(panel)
    && /onSaveCopy=\{saveCopy\}/.test(groupEd) && /recolorName\(group\.name, /.test(groupEd) && /copyGroup\(group, copies, name, generateAnimationId, generateFrameId\)/.test(groupEd)
    && /st\.addAnimation\(out\.animation\)/.test(groupEd) && /onSaveCopy=\{onSaveCopy\}/.test(editor),
}));
attempt('d7: Escape closes an open target menu first, else is Cancel, heard before the editor\'s own Escape; a list opened over the editor keeps its Escape', () => ({
  ok: /e\.key !== 'Escape'/.test(panel) && /addEventListener\('keydown', onKey, true\)/.test(panel)
    && /if \(menuRef\.current !== null\) \{/.test(panel) && /closeRef\.current\(null\)/.test(panel)
    && /closest\?\.\('\[aria-modal="true"\]'\)/.test(panel),
}));
attempt('d8: "Show original" is a toggle (aria-pressed) that also shows the frames as they are while held', () => ({
  ok: /aria-pressed=\{original\}/.test(panel) && /onPointerDown=\{startHold\}/.test(panel) && /onPointerUp=\{endHold\}/.test(panel)
    && /const original = showOriginal \|\| holding;/.test(panel),
}));
attempt('d9: the count is a polite live region said half a second after the last change; Apply is dimmed and does nothing while nothing changes', () => ({
  ok: /setTimeout\(\(\) => setSpoken\(line\), 500\)/.test(panel) && /className="sr-only" role="status" aria-live="polite">\{spoken\}/.test(panel)
    && /const canApply = changing > 0 && plan\.pixels > 0;/.test(panel) && /if \(!canApply\) return;/.test(panel)
    && (panel.match(/aria-disabled=\{!canApply \|\| undefined\}/g) || []).length === 2,
}));
attempt('d10: the list shows the 64 most used colors, then the cap line; Match maps every color in scope', () => ({
  ok: /colors\.slice\(0, REMAP_ROW_CAP\)/.test(panel) && /colors\.length > REMAP_ROW_CAP && <p[^>]*>\{capLine\(colors\.length\)\}/.test(panel)
    && /nearestMapping\(colors\.map\(\(c\) => c\.key\), cols, locked\)/.test(panel),
}));
attempt('d11: with no saved palette, "Go to palettes" opens the palette menu under Color', () => ({
  ok: /\{NO_PALETTE_LINE\}/.test(panel) && /onClick=\{onGoToPalettes\}/.test(panel)
    && /button\[aria-haspopup="menu"\]\[aria-label\^="\$\{PALETTE_LABEL\}: "\]/.test(body)
    && (body.match(/onGoToPalettes=\{goToPalettes\}/g) || []).length === 2,
}));
attempt('d12: the lock is a toggle named "Lock {hex}"; a locked row reads "Kept" and its target does not open', () => ({
  ok: /aria-pressed=\{isLocked\}/.test(panel) && /aria-label=\{lockLabel\(hex\)\}/.test(panel)
    && /\{isLocked \? KEPT_LABEL : /.test(panel) && /onClick=\{\(\) => \{ if \(!isLocked\) setMenuFor/.test(panel),
}));

// Round 2: AUDIT 2026-12-01-179.
attempt('d13: (L1) closing the panel takes the preview away, so Cancel leaves nothing on screen; Apply uses the panel\'s scope', () => ({
  ok: /useEffect\(\(\) => \(\) => onPreview\(null\), \[onPreview\]\);/.test(panel)
    && /remapColors\(\{ mapping, scope: effectiveScope \}\)/.test(panel)
    && /remapCopies\(\{ mapping, scope: effectiveScope \}\)/.test(panel),
}));
attempt('d14: (L2; DESIGN -201) a target\'s menu is named "New color for {hex}"; opening it moves the focus in; the arrow keys, Home and End move between its items', () => ({
  ok: /aria-label=\{targetMenuLabel\(hex\)\}/.test(panel) && fn('targetMenuLabel') && P.targetMenuLabel('#5a321e') === 'New color for #5a321e'
    && /if \(menuFor === null\) return;[\s\S]{0,500}\.focus\(\)/.test(panel) && /onKeyDown=\{onMenuKey\}/.test(panel)
    && /case 'ArrowRight':/.test(panel) && /case 'Home':/.test(panel) && /case 'End':/.test(panel),
}));
attempt('d15: (M1) while the panel is open, Save, Download PNG, "Save (download PNG)" and "Send to Animator" are held: dimmed, and a press says to apply or cancel first', () => ({
  ok: fn('remapHoldLine') || typeof P.REMAP_HOLD_LINE === 'string'
    ? P.REMAP_HOLD_LINE === 'Apply or cancel Remap colors first.'
      && /const heldWhileRemap = useCallback\(/.test(body)
      && /if \(remapOpenRef\.current\) \{ say\(REMAP_HOLD_LINE, PALETTE_LINE_MS\); return; \}/.test(body)
      // The page's Save became the Download menu (HQ 2026-12-29-083): its
      // items are held the same way, and so is its button.
      && (body.match(/onClick=\{heldWhileRemap\((?:doSaveAsDownload|doSaveAndDismiss|handleSendToAnimator)\)\}/g) || []).length === 3
      && /onSheet=\{heldWhileRemap\(doSheetDownload\)\}/.test(body) && /onFrame=\{heldWhileRemap\(doSaveAsDownload\)\}/.test(body) && /held=\{remapOpen\}/.test(body)
      && (body.match(/aria-disabled=\{remapOpen \|\| undefined\}/g) || []).length >= 3
    : false,
}));

attempt('d16: an arrow key on the scope switch moves the focus to the new choice, not only the choice', () => ({
  ok: /setScope\(scopes\[next\]\[0\]\);\s*scopeRef\.current\?\.querySelectorAll<HTMLButtonElement>\('\[role="radio"\]'\)\[next\]\?\.focus\(\);/.test(panel),
}));

// Round 3: AUDIT 2026-12-01-184.
attempt('d17: (L2) the target menu: a choice closes it and gives the focus back to the row\'s target, as Escape does; Tab closes it; it opens on the current color; the arrows wrap', () => ({
  ok: /const setTarget = \(from: ColorKey, to: ColorKey\) => \{\s*setTargets\(\(t\) => new Map\(t\)\.set\(from, to\)\);\s*setMenuFor\(null\);\s*focusTarget\(from\);/.test(panel)
    && /const focusTarget = \(c: ColorKey\) => requestAnimationFrame\(\(\) => regionRef\.current\?\.querySelector<HTMLElement>\(`\[data-remap-target="\$\{c\}"\]`\)\?\.focus\(\)\);/.test(panel)
    && /focusTarget\(at\);/.test(panel)
    && /if \(e\.key === 'Tab'\) \{ setMenuFor\(null\); return; \}/.test(panel)
    && /querySelector<HTMLElement>\('\[role="menuitem"\]\[data-current\]'\)/.test(panel) && /data-current=\{toHex === h \|\| undefined\}/.test(panel)
    && /to = \(at \+ 1\) % items\.length;/.test(panel) && /to = \(at - 1 \+ items\.length\) % items\.length;/.test(panel),
}));
attempt('d18: (M1) leaving while the panel is open (the X, the backdrop, the browser\'s Back, Back on /editor, a link) cancels the remap first, so the question asked shows what will be kept', () => ({
  ok: /useEffect\(\(\) => \{\s*if \(\(leaving \|\| leaveAsk !== null\) && remapOpenRef\.current\) dropRemap\(\);\s*\}, \[leaving, leaveAsk, dropRemap\]\);/.test(body)
    && /const dropRemap = useCallback\(\(\) => \{\s*remapReturnRef\.current = \(\) => null;\s*closeRemap\(null\);\s*\}, \[closeRemap\]\);/.test(body)
    && /leaving=\{confirmOpen\}/.test(editor),
}));

// DESIGN 2026-12-01-201: the hold's line is each held button's description.
attempt('d19: (DESIGN -201) while the panel is open, each held button is described by "Apply or cancel Remap colors first."', () => ({
  ok: /const holdLineId = useId\(\);/.test(body) && /<span id=\{holdLineId\} hidden>\{REMAP_HOLD_LINE\}<\/span>/.test(body)
    && /aria-describedby=\{remapOpen \? `\$\{downloadHintId\} \$\{holdLineId\}` : downloadHintId\}/.test(body)
    && (body.match(/aria-describedby=\{remapOpen \? holdLineId : undefined\}/g) || []).length === 2
    // The Download menu's button (HQ 2026-12-29-083), which holds the
    // Aseprite file too.
    && /describedBy=\{remapOpen \? holdLineId : undefined\}/.test(body),
}));

console.log(failed === 0 ? 'all passed' : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
