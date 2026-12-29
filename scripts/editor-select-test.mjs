// scripts/editor-select-test.mjs
//
// Offline tests for the editor's Select tool, phase 1 (DESIGN's scope
// design/editor-select/scope.md; HQ 2026-11-24-166 (a)): the pure picks,
// flips, quarter turns and the put-down in src/lib/editorSelection.ts, then
// the store's lift, move, Done, Cancel, Delete and undo in
// src/components/sprites/editorStore.ts, then a few source checks on the
// editor body. Run from the repo root: `node scripts/editor-select-test.mjs`.
// Bundles with esbuild into local/.editor-select-test/ (gitignored); every
// image is made up here. Prints only case names and pass or fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.editor-select-test');

await build({
  entryPoints: {
    editorSelection: path.join(ROOT, 'src/lib/editorSelection.ts'),
    editorStore: path.join(ROOT, 'src/components/sprites/editorStore.ts'),
    spriteProject: path.join(ROOT, 'src/lib/spriteProject.ts'),
  },
  bundle: true, platform: 'node', format: 'esm', outdir: OUT, logLevel: 'error',
  tsconfig: path.join(ROOT, 'tsconfig.json'), outExtension: { '.js': '.mjs' },
  external: ['zustand', 'zustand/*'],
});
const load = (name) => import(pathToFileURL(path.join(OUT, `${name}.mjs`)).href);
const S = await load('editorSelection');
const { useEditorStore, selectCanUndo, selectCanRedo, selectIsDirty } = await load('editorStore');
const { createBlankProject } = await load('spriteProject');

let failed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  ${JSON.stringify(detail)}`}`);
  if (!ok) failed++;
}
const eq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const cells = (mask, W) => [...mask].flatMap((v, p) => (v ? [[p % W, Math.floor(p / W)]] : []));
const key = (list) => JSON.stringify(list);

// ---- A. Picks ----
{
  const m = S.rectMask(6, 5, 4, 3, 1, 1);
  check('A1: a rectangle takes both corners and everything between, either way round', key(cells(m, 6)) === key([[1, 1], [2, 1], [3, 1], [4, 1], [1, 2], [2, 2], [3, 2], [4, 2], [1, 3], [2, 3], [3, 3], [4, 3]]));
  check('A2b: a box wholly left of the picture, over row 0, selects nothing (AUDIT r1 M1)', S.maskCount(S.rectMask(64, 64, -9, -3, -2, 5)) === 0 && S.maskCount(S.rectMask(8, 8, 2, -9, 5, -1)) === 0 && S.maskCount(S.rectMask(8, 8, 9, 2, 12, 5)) === 0);
  const c = S.rectMask(4, 4, -3, -2, 1, 0);
  check('A2: a rectangle that starts off the picture is clipped to it', key(cells(c, 4)) === key([[0, 0], [1, 0]]));

  const sq = S.polygonMask(6, 6, [[1, 1], [4, 1], [4, 4], [1, 4]]);
  check('A3: a free shape takes the cells whose centre is inside (a 3x3 square)', S.maskCount(sq) === 9 && key(cells(sq, 6)[0]) === key([1, 1]) && key(cells(sq, 6)[8]) === key([3, 3]));
  const tri = S.polygonMask(8, 8, [[0, 0], [6, 0], [0, 6]]);
  // Centre (x + .5, y + .5) is inside x + y + 1 < 6.
  let want = 0;
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if (x + y + 1 < 6) want++;
  check('A4: a slanted edge takes the cells whose centre is inside it', S.maskCount(tri) === want, { got: S.maskCount(tri), want });
  check('A5: two corners make no shape; repeated corners count once', S.maskCount(S.polygonMask(5, 5, [[1, 1], [3, 3]])) === 0 && S.maskCount(S.polygonMask(6, 6, [[1, 1], [1, 1], [4, 1], [4, 4], [4, 4], [1, 4], [1, 1]])) === 9);
  check('A6: a free shape past the picture is clipped', S.maskCount(S.polygonMask(3, 3, [[-5, -5], [10, -5], [10, 10], [-5, 10]])) === 9);
  check('A7: corners snap to the nearest pixel corner', key(S.snapPoint(2.4, 2.6)) === key([2, 3]));

  const a = S.rectMask(4, 1, 0, 0, 1, 0);
  const b = S.rectMask(4, 1, 1, 0, 2, 0);
  const aCopy = new Uint8Array(a);
  check('A8: Shift adds', key(cells(S.combineMasks(a, b, 'add'), 4)) === key([[0, 0], [1, 0], [2, 0]]));
  check('A9: Alt takes away', key(cells(S.combineMasks(a, b, 'subtract'), 4)) === key([[0, 0]]));
  check('A10: a plain pick replaces; nothing selected and Alt gives nothing', key(cells(S.combineMasks(a, b, 'replace'), 4)) === key([[1, 0], [2, 0]]) && S.maskCount(S.combineMasks(null, b, 'subtract')) === 0);
  check('A11: combining never changes its inputs', eq(a, aCopy));
  check('A12: bounds of a mask, and none for an empty one', key(S.maskBounds(S.rectMask(6, 5, 1, 2, 3, 4), 6, 5)) === key({ x: 1, y: 2, w: 3, h: 3 }) && S.maskBounds(new Uint8Array(4), 2, 2) === null);
}

// ---- B. Pieces: cut, flip, turn, put down ----
// A 4x3 picture, pixel n = [n, 100 + n, 200 - n, 255].
const W0 = 4, H0 = 3;
const pic = new Uint8ClampedArray(W0 * H0 * 4);
for (let n = 0; n < W0 * H0; n++) pic.set([n, 100 + n, 200 - n, 255], n * 4);
const px = (buf, W, x, y) => [...buf.slice((y * W + x) * 4, (y * W + x) * 4 + 4)];
{
  const mask = S.rectMask(W0, H0, 1, 0, 2, 1);
  mask[1 * W0 + 2] = 0; // an L: (1,0), (2,0), (1,1)
  const p = S.extractPiece(pic, W0, H0, mask);
  check('B1: a piece is cut to its box, see-through where the box is not selected', p.x === 1 && p.y === 0 && p.w === 2 && p.h === 2 && key(px(p.pixels, 2, 1, 1)) === key([0, 0, 0, 0]) && key(px(p.pixels, 2, 0, 1)) === key(px(pic, W0, 1, 1)));
  const cleared = S.clearMasked(pic, mask);
  check('B2: the cut leaves see-through cells, the rest unchanged', key(px(cleared, W0, 1, 0)) === key([0, 0, 0, 0]) && key(px(cleared, W0, 2, 1)) === key(px(pic, W0, 2, 1)) && key(px(pic, W0, 1, 0)) === key([1, 101, 199, 255]));

  const r = S.turnPiece(p, 'right');
  check('B3: a quarter turn right swaps width and height and moves each pixel whole', r.w === 2 && r.h === 2 && key(px(r.pixels, 2, 1, 0)) === key(px(p.pixels, 2, 0, 0)) && key(px(r.pixels, 2, 0, 0)) === key(px(p.pixels, 2, 0, 1)));
  const wide = { pixels: pic.slice(0, 3 * 4 * 2), mask: new Uint8Array(6).fill(1), w: 3, h: 2 };
  const wr = S.turnPiece(wide, 'right');
  check('B4: a 3x2 piece turned right is 2x3, its top-left pixel now top-right', wr.w === 2 && wr.h === 3 && key(px(wr.pixels, 2, 1, 0)) === key(px(wide.pixels, 3, 0, 0)) && key(px(wr.pixels, 2, 0, 2)) === key(px(wide.pixels, 3, 2, 1)));
  const back = S.turnPiece(S.turnPiece(wide, 'right'), 'left');
  check('B5: right then left gives the piece back exactly', back.w === 3 && eq(back.pixels, wide.pixels) && eq(back.mask, wide.mask));
  let four = wide;
  for (let i = 0; i < 4; i++) four = S.turnPiece(four, 'right');
  check('B6: four turns the same way give it back exactly', eq(four.pixels, wide.pixels) && four.w === 3);
  const fh = S.flipPiece(wide, 'h');
  const fv = S.flipPiece(wide, 'v');
  check('B7: flips mirror the piece, and twice gives it back', key(px(fh.pixels, 3, 0, 0)) === key(px(wide.pixels, 3, 2, 0)) && key(px(fv.pixels, 3, 0, 0)) === key(px(wide.pixels, 3, 0, 1)) && eq(S.flipPiece(fh, 'h').pixels, wide.pixels) && eq(S.flipPiece(fv, 'v').pixels, wide.pixels));

  // Twice the centre: a turn and the turn back land on the same top-left,
  // for even and odd sizes alike.
  let ok = true;
  for (const [x, y, w, h] of [[3, 5, 3, 2], [0, 0, 4, 1], [7, 2, 5, 5], [-2, 4, 2, 7]]) {
    const cx2 = 2 * x + w, cy2 = 2 * y + h;
    const turned = S.piecePosition(cx2, cy2, h, w);
    const backAt = S.piecePosition(cx2, cy2, w, h);
    if (backAt.x !== x || backAt.y !== y) ok = false;
    if (Math.abs(turned.x + h / 2 - (x + w / 2)) > 0.5) ok = false;
  }
  check('B8: a turn keeps the centre, and turning back lands exactly where it was', ok);
  // Half a pixel off centre rounds down, the same way every time: a 2 by 3
  // piece at (4, 4) turned is 3 by 2 at (3, 4), not (4, 5).
  check('B8b: half a pixel off centre goes up and left', key(S.piecePosition(2 * 4 + 2, 2 * 4 + 3, 3, 2)) === key({ x: 3, y: 4 }));
  check('B9: a piece keeps one column and one row over the picture', S.clampOffset(-50, 3, 10) === -2 && S.clampOffset(50, 3, 10) === 9 && S.clampOffset(4, 3, 10) === 4);

  const dst = new Uint8ClampedArray(3 * 1 * 4);
  dst.set([10, 10, 10, 255, 0, 0, 0, 0, 50, 60, 70, 255]);
  const piece = { pixels: new Uint8ClampedArray([0, 0, 0, 0, 200, 0, 0, 128, 255, 255, 255, 128, 1, 2, 3, 255]), mask: new Uint8Array([1, 1, 1, 1]), w: 4, h: 1 };
  const res = S.placePiece(dst, 3, 1, piece, 0, 0);
  check('B10: a see-through piece pixel leaves what is under it', key(px(dst, 3, 0, 0)) === key([10, 10, 10, 255]));
  check('B11: a partly see-through pixel over nothing is copied as it is', key(px(dst, 3, 1, 0)) === key([200, 0, 0, 128]));
  check('B12: a partly see-through pixel over art is laid over it', key(px(dst, 3, 2, 0)) === key([Math.round((255 * (128 / 255) + 50 * (1 - 128 / 255)) / 1), Math.round(255 * (128 / 255) + 60 * (1 - 128 / 255)), Math.round(255 * (128 / 255) + 70 * (1 - 128 / 255)), 255]), px(dst, 3, 2, 0));
  check('B13: cells off the picture are dropped and counted', res.inside === 3 && res.outside === 1 && res.shown === 2);
  check('B14: cellsOutside counts the same cells', S.cellsOutside(3, 1, piece, 0, 0) === 1 && S.cellsOutside(3, 1, piece, -3, 0) === 3);
  const placed = S.placedMask(3, 2, { mask: new Uint8Array([1, 0, 1, 1]), w: 2, h: 2 }, 2, 0);
  check('B15: the lifted piece shows on the picture where it sits, clipped', key(cells(placed, 3)) === key([[2, 0], [2, 1]]));
}

// ---- C. The outline drawn round a selection ----
{
  const one = S.rectMask(3, 3, 1, 1, 1, 1);
  check('C1: one cell is outlined by its four edges, at the zoom', S.outlinePath(one, 3, 3, 8) === 'M8 8H16M8 16H16M8 8V16M16 8V16');
  const two = S.rectMask(4, 1, 1, 0, 2, 0);
  check('C2: edges join into runs', S.outlinePath(two, 4, 1, 1) === 'M1 0H3M1 1H3M1 0V1M3 0V1');
  check('C3: nothing selected, no outline', S.outlinePath(new Uint8Array(4), 2, 2, 4) === '');
}

// ---- D. Words ----
{
  check('D1: the status line after Done, with plurals', S.movedLine(1) === 'Moved 1 pixel.' && S.movedLine(1234) === 'Moved 1,234 pixels.');
  check('D2: DESIGN\'s words', S.SELECT_LABEL === 'Select' && S.SELECT_MODES.map((m) => m.label).join('|') === 'Rectangle|Free shape|Same color' &&
    [S.FLIP_H_LABEL, S.FLIP_V_LABEL, S.TURN_LEFT_LABEL, S.TURN_RIGHT_LABEL, S.DELETE_LABEL, S.CANCEL_LABEL, S.DONE_LABEL].join('|') === 'Flip horizontally|Flip vertically|Turn left|Turn right|Delete|Cancel|Done' &&
    S.CROP_WARNING === 'Parts outside the picture will be cut off.');
  check('D3: the arrow steps', S.NUDGE === 1 && S.NUDGE_SHIFT === 4);
}

// ---- E. The store ----
const s = () => useEditorStore.getState();
const W = 6, H = 5;
function fresh() {
  const bytes = new Uint8ClampedArray(W * H * 4);
  // A dark "blade" at (1,1)..(1,3), a hilt at (3,2), the rest see-through.
  for (const [x, y] of [[1, 1], [1, 2], [1, 3]]) bytes.set([90, 90, 110, 255], (y * W + x) * 4);
  bytes.set([140, 80, 30, 255], (2 * W + 3) * 4);
  s().reset();
  s().loadProject(createBlankProject({ width: W, height: H, name: 'select test' }), bytes);
  s().setActiveTool('select');
  return new Uint8ClampedArray(bytes);
}
const blade = () => S.rectMask(W, H, 1, 1, 1, 3);
{
  let orig = fresh();
  check('E1: no selection, nothing to lift', s().liftSelection(false) === false && s().floating === null);
  s().setSelection(new Uint8Array(W * H));
  check('E2: an empty mask is no selection', s().selection === null);

  s().setSelection(blade());
  check('E3: a selection changes no pixel and adds no history', s().historyIndex === 0 && eq(s().pixels, orig));
  s().liftSelection(false);
  check('E4: a lift shows the same picture and is not in history', s().floating !== null && s().selection === null && eq(s().pixels, orig) && s().historyIndex === 0);
  check('E5: a lift counts as an edit, as a stroke does', selectIsDirty(s()));
  const r0 = s().putDownSelection();
  check('E6: Done with nothing moved adds no history entry', r0.changed === false && s().historyIndex === 0 && s().floating === null && eq(s().pixels, orig));

  orig = fresh();
  s().setSelection(blade());
  s().liftSelection(false);
  s().moveFloatingBy(1, 0);
  check('E7: while lifted, the piece shows where it sits and the place it left is see-through', key(px(s().pixels, W, 2, 1)) === key([90, 90, 110, 255]) && key(px(s().pixels, W, 1, 1)) === key([0, 0, 0, 0]) && s().historyIndex === 0);
  check('E8: Undo is on (it puts the piece back); Redo is off', selectCanUndo(s()) && !selectCanRedo(s()));
  s().moveFloatingBy(0, -1);
  s().moveFloatingTo(2, 0);
  const r1 = s().putDownSelection();
  check('E9: Done after moves is one undo step and says how many pixels moved', r1.changed && r1.moved === 3 && s().historyIndex === 1 && s().selection === null);
  const moved = new Uint8ClampedArray(s().pixels);
  s().undo();
  check('E10: Undo after Done restores the picture exactly', eq(s().pixels, orig) && s().historyIndex === 0);
  s().redo();
  check('E11: Redo brings the move back', eq(s().pixels, moved));

  orig = fresh();
  s().setSelection(blade());
  s().liftSelection(false);
  s().moveFloatingBy(2, 1);
  s().transformSelection('right');
  s().transformSelection('flipV');
  s().cancelSelection();
  check('E12: Cancel puts the piece back as it was, keeps the selection, adds no history', eq(s().pixels, orig) && s().floating === null && s().selection !== null && eq(s().selection, blade()) && s().historyIndex === 0);
  s().cancelSelection();
  check('E13: a second Cancel ends the selection', s().selection === null);

  orig = fresh();
  s().setSelection(blade());
  s().transformSelection('right');
  check('E14: a turn lifts the selection first', s().floating !== null && s().floating.w === 3 && s().floating.h === 1);
  s().transformSelection('left');
  check('E15: right then left puts it back exactly, and Done adds nothing', eq(s().pixels, orig) && s().putDownSelection().changed === false && s().historyIndex === 0);
  s().setSelection(blade());
  for (let i = 0; i < 4; i++) s().transformSelection('right');
  check('E16: four turns put it back exactly', eq(s().pixels, orig) && s().putDownSelection().changed === false);
  s().setSelection(blade());
  s().transformSelection('right');
  const turned = new Uint8ClampedArray(s().pixels);
  check('E17: a turned blade lies across its old centre', key([0, 1, 2].map((x) => px(turned, W, x, 2)[3])) === key([255, 255, 255]) && px(turned, W, 1, 1)[3] === 0);
  s().putDownSelection();
  check('E18: Done after a turn is one undo step', s().historyIndex === 1);

  orig = fresh();
  s().setSelection(blade());
  s().liftSelection(true);
  s().moveFloatingBy(3, 0);
  s().putDownSelection();
  check('E19: a copy (Alt) leaves the original where it was', key(px(s().pixels, W, 1, 2)) === key([90, 90, 110, 255]) && key(px(s().pixels, W, 4, 2)) === key([90, 90, 110, 255]) && s().historyIndex === 1);

  orig = fresh();
  s().setSelection(S.rectMask(W, H, 0, 0, 2, 4));
  const gone = s().deleteSelection();
  check('E20: Delete makes the selected pixels see-through in one step, and counts the ones that showed', gone === 3 && s().historyIndex === 1 && px(s().pixels, W, 1, 2)[3] === 0 && key(px(s().pixels, W, 3, 2)) === key([140, 80, 30, 255]) && s().selection === null);
  s().undo();
  check('E21: Undo brings them back', eq(s().pixels, orig));

  orig = fresh();
  s().setSelection(blade());
  s().liftSelection(false);
  s().moveFloatingBy(2, 0);
  const gone2 = s().deleteSelection();
  check('E22: Delete on a lifted piece drops it; the cut stays; one step', gone2 === 3 && s().historyIndex === 1 && px(s().pixels, W, 1, 2)[3] === 0 && px(s().pixels, W, 3, 1)[3] === 0 && s().floating === null);

  orig = fresh();
  s().setSelection(blade());
  s().liftSelection(true);
  check('E23: Delete on a lifted copy changes nothing', s().deleteSelection() === 0 && s().historyIndex === 0 && eq(s().pixels, orig));

  orig = fresh();
  s().setSelection(blade());
  s().liftSelection(false);
  s().moveFloatingBy(1, 0);
  s().undo();
  check('E24: Undo while lifted puts the piece back (nothing else is undone)', eq(s().pixels, orig) && s().floating === null && s().historyIndex === 0);

  fresh();
  s().setSelection(blade());
  s().liftSelection(false);
  s().moveFloatingBy(1, 0);
  s().setActiveTool('pencil');
  check('E25: another tool puts the piece down (one step) and ends the selection', s().floating === null && s().selection === null && s().historyIndex === 1 && px(s().pixels, W, 2, 2)[3] === 255);

  fresh();
  s().setSelection(blade());
  s().liftSelection(false);
  s().moveFloatingBy(1, 0);
  s().flipHorizontal();
  check('E26: a whole-picture change puts the piece down first: two steps', s().historyIndex === 2 && s().floating === null);

  fresh();
  s().setSelection(blade());
  s().liftSelection(false);
  s().moveFloatingBy(1, 0);
  s().beginStroke();
  s().paintPixel(5, 4, '#ff0000');
  s().endStroke();
  check('E27: a stroke puts the piece down first', s().historyIndex === 2 && s().floating === null);

  fresh();
  s().setSelection(blade());
  s().liftSelection(false);
  s().moveFloatingBy(-1000, 1000);
  const f = s().floating;
  check('E28: a piece keeps one column and one row over the picture', f.x === 0 && f.y === H - 1);
  const r2 = s().putDownSelection();
  check('E29: Done cuts off what lies outside, and says how much', r2.cutOff === 2 && r2.moved === 1 && px(s().pixels, W, 0, H - 1)[3] === 255);

  fresh();
  s().setSelection(blade());
  s().liftSelection(false);
  s().moveFloatingBy(1, 0);
  const lifted = s().floating;
  s().moveFloatingBy(0, 0);
  check('E30: a move of nothing changes nothing', s().floating === lifted);
  s().loadProject(createBlankProject({ width: W, height: H, name: 'select test 2' }), new Uint8ClampedArray(W * H * 4));
  check('E31: a new picture ends any selection', s().floating === null && s().selection === null);

  fresh();
  s().setSelection(blade());
  s().undo();
  check('E32: Undo with a selection (nothing lifted) ends it', s().selection === null);

  // AUDIT r1 L1: a long strip at the left edge, turned, stays over the
  // picture, as a move does.
  fresh();
  s().setSelection(S.rectMask(W, H, 0, 0, 5, 0));
  s().liftSelection(false);
  s().moveFloatingBy(-5, 0);
  s().transformSelection('right');
  const tf = s().floating;
  check('E34: a turned piece keeps one column and one row over the picture (as a move does)', tf.w === 1 && tf.h === 6 && tf.x >= 0 && tf.x <= W - 1 && tf.y >= 1 - tf.h && tf.y <= H - 1, { x: tf.x, y: tf.y, w: tf.w, h: tf.h });
  s().transformSelection('left');
  const back = s().floating;
  check('E35: and the turn back keeps it over the picture too', back.w === 6 && back.x >= 1 - back.w && back.x <= W - 1, { x: back.x, y: back.y });

  // AUDIT round 2, L1: the turn's row clamp, and the centre moving with the
  // clamp, each held. A tall strip (a column of 5) pushed up to its last row
  // over the picture, then turned: it lands on row 0, not above the picture.
  fresh();
  s().setSelection(S.rectMask(W, H, 2, 0, 2, 4));
  s().liftSelection(false);
  s().moveFloatingBy(0, -9);
  const up = s().floating;
  s().transformSelection('right');
  const lay = s().floating;
  check('E36: a tall strip at the top edge, turned, keeps a row over the picture', up.y === -4 && lay.w === 5 && lay.h === 1 && lay.y === 0, { up: up.y, x: lay.x, y: lay.y, w: lay.w, h: lay.h });
  // Two turns in a row at the edge: the second turns about where the first
  // was kept, so the strip stands up again two rows below where it began.
  s().transformSelection('left');
  const stand = s().floating;
  check('E37: two turns in a row at an edge: the second follows where the first was kept', stand.w === 1 && stand.h === 5 && stand.x === 2 && stand.y === -2, { x: stand.x, y: stand.y, w: stand.w, h: stand.h });
}
{
  // REV-M1 (REV 2026-11-30-091): a lift that ends with the picture as it was
  // keeps Redo, as a stroke that changes nothing does (SB-27). Each case
  // starts from one stroke made and undone, so Redo is on.
  const undone = () => {
    fresh();
    s().beginStroke();
    s().paintPixel(4, 4, '#ff0000');
    s().endStroke();
    const painted = new Uint8ClampedArray(s().pixels);
    s().undo();
    s().setSelection(blade());
    return painted;
  };
  const kept = (painted) => {
    const on = selectCanRedo(s()) && s().historyIndex === 0 && s().historyStack.length === 2;
    s().redo();
    return on && eq(s().pixels, painted) && s().historyIndex === 1;
  };
  let painted = undone();
  s().liftSelection(false);
  s().moveFloatingBy(1, 0);
  s().cancelSelection();
  check('E38: a lift, a move, then Cancel keeps Redo', kept(painted), { i: s().historyIndex, n: s().historyStack.length });

  painted = undone();
  s().liftSelection(false);
  s().moveFloatingBy(1, 0);
  s().undo();
  check('E39: Undo while lifted puts the piece back and keeps Redo', kept(painted), { i: s().historyIndex, n: s().historyStack.length });

  painted = undone();
  s().transformSelection('left');
  s().transformSelection('right');
  const r = s().putDownSelection();
  check('E40: Turn left, Turn right, Done changes nothing and keeps Redo', r.changed === false && kept(painted), { i: s().historyIndex, n: s().historyStack.length });

  painted = undone();
  s().liftSelection(true);
  s().putDownSelection();
  check('E41: a copy put down where it was lifted changes nothing and keeps Redo', kept(painted), { i: s().historyIndex, n: s().historyStack.length });

  undone();
  s().liftSelection(false);
  s().moveFloatingBy(1, 0);
  s().putDownSelection();
  check('E42: a real move then Done is one step and ends the redo branch', s().historyIndex === 1 && s().historyStack.length === 2 && !selectCanRedo(s()));

  undone();
  s().liftSelection(false);
  s().deleteSelection();
  check('E43: deleting a lifted piece is one step and ends the redo branch', s().historyIndex === 1 && s().historyStack.length === 2 && !selectCanRedo(s()));

  // With the redo branch kept through a lift, Redo must still wait until the
  // piece is put down: the keys call redo() even while the button is off.
  undone();
  s().liftSelection(false);
  s().moveFloatingBy(1, 0);
  const lifted = new Uint8ClampedArray(s().pixels);
  check('E44: while lifted, Redo is off though a step waits to be redone', !selectCanRedo(s()) && s().historyStack.length === 2);
  s().redo();
  check('E45: Redo pressed while lifted does nothing: the piece stays lifted where it was', s().floating !== null && s().historyIndex === 0 && eq(s().pixels, lifted));
}

// ---- F. The editor body ----
{
  const body = fs.readFileSync(path.join(ROOT, 'src/components/sprites/PixelEditorBody.tsx'), 'utf8');
  // The tools batch (DESIGN's spec, A5) put Fill between them; the order now lives in editorToolbar.ts.
  const bar = fs.readFileSync(path.join(ROOT, 'src/lib/editorToolbar.ts'), 'utf8');
  check('F1: Select is a tool, after Fill, named by the Select module, with its icon', /\{ id: 'fill', label: FILL_LABEL, key: 'G', phone: 'bar' \},\s*\{ id: 'select', label: SELECT_LABEL, key: 'M', phone: 'bar360' \},/.test(bar) && /select: SquareDashed,/.test(body));
  check('F2: a second finger ends a Select press and undoes its move', /if \(selPressRef\.current\) abortSelPress\(\);/.test(body) && /if \(press\.lifted\) cancelSelection\(\);\s*else if \(press\.from\) moveFloatingTo\(press\.from\.x, press\.from\.y\);/.test(body));
  check('F3: a cancelled pointer ends a Select press too', /if \(selPressRef\.current\?\.pointerId === e\.pointerId\) abortSelPress\(\);/.test(body));
  // Anchored to the Select keys' own listener: since #91 the Colors sheet listens in the capture phase too.
  check('F4: the keys listen in the capture phase, and only while there is a selection', /if \(!st\.selection && !st\.floating\) return;[\s\S]{0,2500}?window\.addEventListener\('keydown', onKey, true\);\s*return \(\) => window\.removeEventListener\('keydown', onKey, true\);\s*\}, \[tool, cancelSelection/.test(body));
  check('F5: Enter on a focused button presses the button, not Done', /if \(t\?\.closest\('button, a, \[role="button"\], \[role\^="menuitem"\]'\)\) return;/.test(body));
  check('F6: the bar is a labelled toolbar with Cancel and Done', /role="toolbar"\s+aria-label="Selection"/.test(body) && /\{CANCEL_LABEL\}/.test(body) && /\{DONE_LABEL\}/.test(body));
  check('F13: each icon-only button in the bar has its words as a title too (DESIGN -013)', /onClick=\{\(\) => transformSelection\(kind\)\}\s+title=\{label\}\s+aria-label=\{label\}/.test(body) && /title=\{DELETE_LABEL\}\s+aria-label=\{DELETE_LABEL\}/.test(body));
  // Erase area's strip, with Every frame on, pushes the view down the same way (design/point-to-clean.md).
  check('F14: the canvas view starts below the bars while Select is on (DESIGN -013)', /\.\.\.\(\(tool === 'select' \|\| everyStripShown\) && selInset > 0 \? \{ top: selInset \} : \{\}\),/.test(body) && /bars\.getBoundingClientRect\(\)\.bottom - area\.getBoundingClientRect\(\)\.top \+ 8/.test(body));
  check('F15: the bar\'s row is kept, unseen and hidden from screen readers, while nothing is selected', /aria-hidden=\{!hasSelection \|\| undefined\}/.test(body) && /\$\{hasSelection \? '' : 'invisible'\}/.test(body));
  check('F17: a picture shown whole stays whole when the bars push the view down', /if \(v > old\) keepWholeRef\.current = true;/.test(body) && /\} else if \(atFit \|\| step === 'fit' \|\| z < minZoomRef\.current - 1e-9\) \{/.test(body) && /const step = keepWhole \? roomTakenStep\(z, prev, f, MAX_ZOOM\) : 'none';/.test(body));
  check('F16: Same color\'s Tolerance sits in the modes\' row', /<\/button>\s+\)\)\}\s+<\/div>\s+\{selectMode === 'color' && toleranceControl\}\s+<\/div>/.test(body));
  check('F7: the crop warning shows only while part of the piece is off the picture', /\{cutOff > 0 && \(/.test(body) && /\{CROP_WARNING\}/.test(body));
  check('F8: the tint shows only below 4x', /const showTint = tool === 'select' && hasSelection && zoom < 4;/.test(body));
  check('F9: the brush footprint is hidden for Select', /tool !== 'erasearea' && tool !== 'select' && tool !== 'fill' \? 'block' : 'none'/.test(body));
  check('F10: the marching edge stops when motion is reduced', /prefers-reduced-motion: reduce\)\{\.sb-ants\{animation:none\}\}/.test(body));
  // Four since Erase area's This frame / Every frame (one mapped button) shares the class (design/point-to-clean.md).
  check('F12: the bars\' buttons are 44 px wherever the pointer is coarse (a tablet too), 28 px otherwise',
    (body.match(/h-7 pointer-coarse:h-11 px-2\.5/g) ?? []).length === 4 && (body.match(/h-7 w-8 pointer-coarse:h-11 pointer-coarse:w-11/g) ?? []).length === 2);
  check('F18: a free shape takes every point the pointer passed through (coalesced moves), so a quick finger does not cut its corners', /native\.getCoalescedEvents\(\) : \[\];/.test(body) && /for \(const ev of passed\.length > 0 \? passed : \[native\]\) \{/.test(body));
  check('F11: no em dash in the Select module', !fs.readFileSync(path.join(ROOT, 'src/lib/editorSelection.ts'), 'utf8').includes(String.fromCharCode(0x2014)));
}

process.exit(failed ? 1 : 0);
