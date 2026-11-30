// scripts/editor-knight-blade-test.mjs
//
// The outside audit's acceptance check for ED-01, the Select tool (product
// audit r2, Editor backlog, ED-01): "Use fixtures/editor/knight-blade.png.
// Move only the blade to the hilt. Cancel restores the input. One Undo after
// committing restores all pixels."
//
// The knight here is made up, drawn below in code (no art of anyone's), and
// written to local/.editor-knight-blade/knight-blade.png (gitignored) so the
// browser check can load the same picture. Its blade lies below the hand,
// away from the hilt, as in George's example (design/editor-select/scope.md).
// Run from the repo root: `node scripts/editor-knight-blade-test.mjs`. It
// runs on a tree without the Select tool too, and fails there.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.editor-knight-blade');
const has = (rel) => fs.existsSync(path.join(ROOT, rel));

let failed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  ${JSON.stringify(detail)}`}`);
  if (!ok) failed++;
}
function attempt(name, fn) {
  try { check(name, fn()); } catch (e) { check(name, false, { error: String(e && e.message ? e.message : e).slice(0, 120) }); }
}

// ---- The made-up knight, 32 by 32, side view ----
const W = 32, H = 32;
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const C = {
  helmet: hex('#8a8f99'), visor: hex('#2b2f36'), tunic: hex('#3a5fb0'), belt: hex('#6b4a2b'),
  legs: hex('#2d3142'), boots: hex('#4a3424'), skin: hex('#e0b48a'), grip: hex('#7a4b26'), gold: hex('#d9b23a'),
  steel: hex('#c9d3dd'), steelShade: hex('#b8c2cc'), steelTip: hex('#dde6ee'),
};
function knight() {
  const px = new Uint8ClampedArray(W * H * 4);
  const put = (x, y, c) => px.set(c, (y * W + x) * 4);
  const rect = (x0, y0, x1, y1, c) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) put(x, y, c); };
  rect(8, 3, 13, 8, C.helmet);
  rect(10, 6, 13, 6, C.visor);
  rect(7, 9, 14, 18, C.tunic);
  rect(7, 16, 14, 16, C.belt);
  rect(8, 19, 9, 26, C.legs);
  rect(12, 19, 13, 26, C.legs);
  rect(8, 27, 9, 28, C.boots);
  rect(12, 27, 13, 28, C.boots);
  rect(15, 12, 18, 13, C.tunic); // the arm
  rect(19, 12, 20, 13, C.skin); // the hand
  rect(21, 11, 21, 15, C.grip); // the grip, in the hand
  rect(19, 10, 23, 10, C.gold); // the crossguard
  put(21, 16, C.gold); // the pommel
  return { px, put, rect };
}
// The blade, two columns by eight rows, the tip on top.
const BLADE_W = 2, BLADE_H = 8;
function drawBlade(put, x0, y0) {
  for (let y = 0; y < BLADE_H; y++) {
    put(x0, y0 + y, y === 0 ? C.steelTip : C.steel);
    put(x0 + 1, y0 + y, y === 0 ? C.steelTip : C.steelShade);
  }
}
const FROM = { x: 25, y: 20 }; // misplaced: below the hand, away from the hilt
const TO = { x: 21, y: 2 }; // on the hilt: its lowest row sits on the crossguard
const input = (() => { const k = knight(); drawBlade(k.put, FROM.x, FROM.y); return k.px; })();
const expected = (() => { const k = knight(); drawBlade(k.put, TO.x, TO.y); return k.px; })();

// Write the fixture as a PNG for the browser check (and the evidence folder).
function png(px, w, h) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; Buffer.from(px.buffer, px.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1); }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'knight-blade.png'), png(input, W, H));
fs.writeFileSync(path.join(OUT, 'knight-blade-expected.png'), png(expected, W, H));

// ---- The fixture itself ----
const at = (buf, x, y) => [...buf.slice((y * W + x) * 4, (y * W + x) * 4 + 4)];
const isSteel = (c) => [C.steel, C.steelShade, C.steelTip].some((s) => s.every((v, i) => v === c[i]));
const bladeCells = [];
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (isSteel(at(input, x, y))) bladeCells.push([x, y]);
{
  const touchesHilt = bladeCells.some(([x, y]) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
    const n = [x + dx, y + dy];
    if (n[0] < 0 || n[1] < 0 || n[0] >= W || n[1] >= H) return false;
    const c = at(input, n[0], n[1]);
    return c[3] > 0 && !isSteel(c);
  }));
  check('K0: the made-up knight has a 16-pixel blade lying apart from the hilt, below the hand', bladeCells.length === BLADE_W * BLADE_H && !touchesHilt && FROM.y > 13);
  let diff = 0;
  for (let p = 0; p < W * H; p++) for (let i = 0; i < 4; i++) if (input[p * 4 + i] !== expected[p * 4 + i]) { diff++; break; }
  check('K0b: on the hilt, the blade stands on the crossguard; the two pictures differ only in the blade\'s two places', diff === 2 * BLADE_W * BLADE_H && at(expected, TO.x, TO.y + BLADE_H)[0] === C.gold[0] && at(expected, TO.x, TO.y + BLADE_H)[2] === C.gold[2]);
}

// ---- The editor ----
const entries = {
  editorStore: path.join(ROOT, 'src/components/sprites/editorStore.ts'),
  spriteProject: path.join(ROOT, 'src/lib/spriteProject.ts'),
};
if (has('src/lib/editorSelection.ts')) entries.editorSelection = path.join(ROOT, 'src/lib/editorSelection.ts');
if (has('src/lib/outlineClean.ts')) entries.outlineClean = path.join(ROOT, 'src/lib/outlineClean.ts');
await build({
  entryPoints: entries,
  bundle: true, platform: 'node', format: 'esm', outdir: OUT, logLevel: 'error',
  tsconfig: path.join(ROOT, 'tsconfig.json'), outExtension: { '.js': '.mjs' },
  external: ['zustand', 'zustand/*'],
});
const load = (name) => (entries[name] ? import(pathToFileURL(path.join(OUT, `${name}.mjs`)).href) : Promise.resolve(null));
const { useEditorStore } = await load('editorStore');
const { createBlankProject } = await load('spriteProject');
const S = await load('editorSelection');
const O = await load('outlineClean');
const s = () => useEditorStore.getState();
const eq = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);
function open() {
  s().reset();
  s().loadProject(createBlankProject({ width: W, height: H, name: 'knight blade' }), new Uint8ClampedArray(input));
  if (typeof s().setActiveTool === 'function') s().setActiveTool('select');
}
// The blade by Rectangle: a box from its top-left to its bottom-right pixel.
const bladeBox = () => S.rectMask(W, H, FROM.x, FROM.y, FROM.x + BLADE_W - 1, FROM.y + BLADE_H - 1);
// The arrow presses that carry it to the hilt: Shift steps first, then single steps.
function arrowSteps(dx, dy) {
  const out = [];
  for (const [d, axis] of [[dx, 'x'], [dy, 'y']]) {
    const sign = Math.sign(d);
    let left = Math.abs(d);
    while (left >= S.NUDGE_SHIFT) { out.push(axis === 'x' ? [sign * S.NUDGE_SHIFT, 0] : [0, sign * S.NUDGE_SHIFT]); left -= S.NUDGE_SHIFT; }
    while (left > 0) { out.push(axis === 'x' ? [sign * S.NUDGE, 0] : [0, sign * S.NUDGE]); left -= S.NUDGE; }
  }
  return out;
}

// 1. Rectangle, drag to the hilt, Done; one Undo; Redo.
attempt('K1: Rectangle round the blade selects the blade and nothing else', () => {
  open();
  s().setSelection(bladeBox());
  const sel = s().selection;
  return !!sel && S.maskCount(sel) === 16 && bladeCells.every(([x, y]) => sel[y * W + x] === 1);
});
attempt('K2: lifted and dragged onto the hilt, then Done: only the blade has moved, onto the hilt', () => {
  s().liftSelection(false);
  s().moveFloatingTo(TO.x, TO.y);
  const r = s().putDownSelection();
  return r.changed && r.moved === 16 && r.cutOff === 0 && eq(s().pixels, expected) && s().floating === null;
});
attempt('K3: Done made one undo step', () => s().historyIndex === 1);
attempt('K4: one Undo after Done restores every pixel of the input', () => { s().undo(); return eq(s().pixels, input) && s().historyIndex === 0; });
attempt('K5: Redo puts the blade back on the hilt', () => { s().redo(); return eq(s().pixels, expected); });

// 2. Same color, by arrows, Done; one Undo.
attempt('K6: Same color on the blade (the default tolerance) takes the whole blade and nothing else', () => {
  open();
  const pick = O.floodRegion(s().pixels, W, H, FROM.x, FROM.y + 3, O.ERASE_AREA_DEFAULT);
  s().setSelection(S.combineMasks(null, pick.mask, 'replace'));
  const sel = s().selection;
  return !!sel && S.maskCount(sel) === 16 && bladeCells.every(([x, y]) => sel[y * W + x] === 1);
});
attempt('K7: moved by the arrow keys\' steps (Shift and single), then Done: the same result as the drag', () => {
  s().liftSelection(false);
  for (const [dx, dy] of arrowSteps(TO.x - FROM.x, TO.y - FROM.y)) s().moveFloatingBy(dx, dy);
  const r = s().putDownSelection();
  return r.moved === 16 && eq(s().pixels, expected) && s().historyIndex === 1;
});
attempt('K8: one Undo after Done restores every pixel of the input', () => { s().undo(); return eq(s().pixels, input) && s().historyIndex === 0; });

// 3. Cancel.
attempt('K9: lifted, moved to the hilt, turned and flipped, then Cancel: the input, exactly, with no history added', () => {
  open();
  s().setSelection(bladeBox());
  s().liftSelection(false);
  s().moveFloatingTo(TO.x, TO.y);
  const midway = eq(s().pixels, expected);
  s().transformSelection('right');
  s().transformSelection('flipV');
  s().cancelSelection();
  return midway && eq(s().pixels, input) && s().floating === null && s().historyIndex === 0;
});
attempt('K10: after Cancel, Undo has nothing to undo and the picture stays the input', () => { s().undo(); return eq(s().pixels, input) && s().historyIndex === 0; });

console.log(`\n${failed === 0 ? 'all passed' : `${failed} failed`}`);
process.exit(failed === 0 ? 0 : 1);
