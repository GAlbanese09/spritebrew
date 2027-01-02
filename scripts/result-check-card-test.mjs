// scripts/result-check-card-test.mjs
//
// Offline tests for the result check on the Animate card
// (design/tickets/result-check.md, draft 2, sections 2 to 5; HQ
// 2026-12-23-015, -018, -022, -041; HQ 2026-12-27-018: one check, leftover
// background). Run from the repo root:
// `node scripts/result-check-card-test.mjs`.
//
// 1. The words: frame lists, the line, the button and its fallback over
//    40 characters, the line after Take out, the most-flagged line.
// 2. The strip places: flags on sheet frames become places in the strip as
//    it stands, after a Remove, a move and a Duplicate.
// 3. Take out and Put them back, Not a problem, the marks and their labels,
//    the most-flagged rule at 3 frames and at a third.
// 4. The picture helpers: frames cut by the card's geometry, the background
//    keyed the way the card's background removal reads it.
// 5. Source pins: where the card runs the check and shows the block, the
//    marks on the strip, no network, Download and its kin follow the loop.
//
// The harness writes only its esbuild bundle, to local/.result-check-card-test
// (gitignored), and prints only case names and pass or fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.result-check-card-test');
await build({
  entryPoints: {
    card: path.join(ROOT, 'src/lib/resultCheckCard.ts'),
    image: path.join(ROOT, 'src/lib/resultCheckImage.ts'),
    seq: path.join(ROOT, 'src/lib/loopSequence.ts'),
    store: path.join(ROOT, 'src/stores/spriteStore.ts'),
  },
  bundle: true, platform: 'node', format: 'esm', outdir: OUT, logLevel: 'silent',
  tsconfig: path.join(ROOT, 'tsconfig.json'), outExtension: { '.js': '.mjs' },
  external: ['react', 'react/*', 'react-dom', 'react-dom/*', 'zustand', 'zustand/*'],
});
const c = await import(pathToFileURL(path.join(OUT, 'card.mjs')).href);
const img = await import(pathToFileURL(path.join(OUT, 'image.mjs')).href);
const s = await import(pathToFileURL(path.join(OUT, 'seq.mjs')).href);
const { useSpriteStore } = await import(pathToFileURL(path.join(OUT, 'store.mjs')).href);

let failed = 0;
function check(name, ok, note) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || note === undefined ? '' : ` (${JSON.stringify(note).slice(0, 300)})`}`);
  if (!ok) failed++;
}
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const stripComments = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const seqOf = (order, fps = 8, pingPong = false) => ({ order: [...order], fps, pingPong });
const NONE = { leftover: false };
// DESIGN 2026-12-27-024's words, magenta only as DESIGN -036 words it; the
// cleaned line says what was done, not that the frames are clear (AUDIT
// -028 L2), with a sentence when pink close to the character's own colors
// was held back.
const LINE = (w) => `${w} may still have bits of the old background, such as a pink fringe or pink specks near your character.`;
const MOST = 'Most frames may still have bits of the old background, such as a pink fringe or pink specks near your character.';
const CLEANED = (w) => `Cleaned the pink the check found in ${w}. Download saves the cleaned frames.`;
const HELD = ' Pink close to your character\'s own colors was left alone.';
const DELIVERED = ' Download as delivered keeps them as they came.';
const NOT_REACHED = (w) => `Cleaning did not reach ${w}.`;

// ── 1. The words ──

check('1a: one frame reads "frame 2"', c.frameListWords([2]) === 'frame 2', c.frameListWords([2]));
check('1b: a run reads "frames 1 to 3"', c.frameListWords([1, 2, 3]) === 'frames 1 to 3', c.frameListWords([1, 2, 3]));
check('1c: two or more apart read "frames 1, 2 and 5"', c.frameListWords([1, 2, 5]) === 'frames 1, 2 and 5', c.frameListWords([1, 2, 5]));
check('1d: two runs read "frames 1 to 3 and 7 to 12"', c.frameListWords([...range(1, 3), ...range(7, 12)]) === 'frames 1 to 3 and 7 to 12',
  c.frameListWords([...range(1, 3), ...range(7, 12)]));
check('1e: two next to each other read "frames 1 and 2"; the list is sorted and counted once',
  c.frameListWords([1, 2]) === 'frames 1 and 2' && c.frameListWords([5, 2, 1, 2]) === 'frames 1, 2 and 5');
check('1f: the leftover background line, with a capital', c.lineFor('leftover', [1, 2, 3]) === LINE('Frames 1 to 3'), c.lineFor('leftover', [1, 2, 3]));
check('1g: one frame', c.lineFor('leftover', [2]) === LINE('Frame 2'), c.lineFor('leftover', [2]));
check('1h: the button names its frames', c.takeOutLabel([1, 2, 3]) === 'Take out frames 1 to 3'
  && c.takeOutLabel([...range(1, 3), ...range(7, 12)]) === 'Take out frames 1 to 3 and 7 to 12');
{
  const at40 = [1, 3, 5, 7, 9, 11, 13];
  const over = [1, 3, 5, 7, 9, 11, 13, 15];
  const l40 = 'Take out frames 1, 3, 5, 7, 9, 11 and 13';
  check('1i: 40 characters keep the words; over 40 reads "Take out these frames"', l40.length === 40
    && c.takeOutLabel(at40) === l40 && c.takeOutLabel(over) === 'Take out these frames', [c.takeOutLabel(at40), c.takeOutLabel(over)]);
}
check('1j: the line after Take out', c.tookOutLine([1, 2, 3]) === 'Took out frames 1 to 3. Download saves the frames that are left.'
  && c.tookOutLine([4]) === 'Took out frame 4. Download saves the frames that are left.');
check('1k: the most-flagged line with cleaning, and the button words, as DESIGN wrote them (DESIGN 2026-12-27-024)',
  c.MOST_LINE === MOST && c.MOST_FLAGGED_LINE === undefined && c.NOT_A_PROBLEM === 'Not a problem' && c.PUT_BACK === 'Put them back');
check('1l: each tile\'s label carries its reason after its place', c.tileLabel(2, 'leftover') === 'Frame 3, may show leftover background'
  && c.tileLabel(0, null) === 'Frame 1');
check('1n: the clean button is "Clean leftover background", the sheet check\'s fix name; the lines after it; Undo cleaning (DESIGN 2026-12-27-024)',
  c.CLEAN === 'Clean leftover background' && c.cleanLabel === undefined && c.CLEAN_FALLBACK === undefined
  && c.cleanedLine([5, 6, 7, 8, 9, 10, 11, 12]) === CLEANED('frames 5 to 12') && c.notReachedLine([7, 9]) === NOT_REACHED('frames 7 and 9')
  && c.UNDO_CLEAN === 'Undo cleaning',
  [c.CLEAN, c.cleanedLine([5, 6, 7, 8, 9, 10, 11, 12]), c.notReachedLine?.([7, 9]), c.UNDO_CLEAN]);
check('1m: the card has one reason only: "a different character" and "something that is not in your character" are gone',
  !/different character|not in your character|'added'|'changed'/.test(read('src/lib/resultCheckCard.ts')));

// ── 2. The strip places ──

{
  const flags = { leftover: range(6, 11) };
  const handRemoved = s.remove(s.createSequence(12), 0);
  const v = c.checkView(flags, handRemoved, NONE, null);
  check('2a: frame 1 removed by hand, a flag on sheet frames 7 to 12 reads "Frames 6 to 11" and marks those tiles',
    v.block.kind === 'lines' && v.block.lines.length === 1 && v.block.lines[0].text === LINE('Frames 6 to 11')
    && eq(v.marks.map((m, i) => (m ? i : -1)).filter((i) => i >= 0), range(5, 10)) && v.marks[5] === 'leftover', v);
  const moved = s.move(s.createSequence(6), 4, -1); // [0,1,2,4,3,5]
  const v2 = c.checkView({ leftover: [3] }, moved, NONE, null);
  check('2b: after a move, the number is the frame\'s place now', v2.block.kind === 'lines' && v2.block.lines[0].text.startsWith('Frame 5 may still have'), v2.block);
  const dup = s.duplicate(s.createSequence(5), 2); // [0,1,2,2,3,4]
  const v3 = c.checkView({ leftover: [2] }, dup, NONE, null);
  check('2c: a duplicated flagged frame is marked at both places and counted at both',
    eq(v3.marks.map((m) => m ?? '-'), ['-', '-', 'leftover', 'leftover', '-', '-']) && v3.block.kind === 'lines'
    && v3.block.lines[0].text.startsWith('Frames 3 and 4 may still have') && v3.block.button.label === 'Take out frames 3 and 4', v3);
  const gone = s.remove(s.createSequence(6), 2);
  const v4 = c.checkView({ leftover: [2] }, gone, NONE, null);
  check('2d: a flagged frame removed by hand drops out; a line with no places left goes away', v4.block.kind === 'none' && v4.marks.every((m) => m === null), v4);
  check('2e: placesOf gives every place holding a flagged frame, in order', eq(c.placesOf([0, 1, 2, 2, 3, 1], [1, 2]), [1, 2, 3, 5]));
  const v5 = c.checkView({ leftover: [] }, s.createSequence(8), NONE, null);
  check('2f: nothing flagged: nothing shows, no "all clear" line', v5.block.kind === 'none' && v5.marks.length === 8 && v5.marks.every((m) => m === null));
}

// ── 3. Take out, Put them back, Not a problem, most flagged ──

{
  const flags = { leftover: [0, 1, 2, ...range(6, 11)] };
  const seq = s.createSequence(16);
  const v = c.checkView(flags, seq, NONE, null);
  check('3a: one line for every marked frame, and one button for them',
    v.block.kind === 'lines' && v.block.lines.length === 1 && v.block.lines[0].reason === 'leftover' && v.block.lines[0].text === LINE('Frames 1 to 3 and 7 to 12')
    && v.block.button.label === 'Take out frames 1 to 3 and 7 to 12' && eq(v.block.button.frames, [0, 1, 2, ...range(6, 11)]), v.block);

  const t = c.takeOut(seq, v.block.button.frames);
  check('3b: Take out removes those frames as one change, the same as Remove on each',
    eq(t.after.order, [3, 4, 5, ...range(12, 15)]) && t.before === seq && eq(t.removed, [0, 1, 2, ...range(6, 11)])
    && t.after.fps === seq.fps && t.after.pingPong === seq.pingPong && t.words === 'frames 1 to 3 and 7 to 12', t);
  const vt = c.checkView(flags, t.after, NONE, t);
  check('3c: after the press, the line says what was taken out; the marks go with the tiles',
    vt.block.kind === 'tookOut' && vt.block.text === 'Took out frames 1 to 3 and 7 to 12. Download saves the frames that are left.'
    && vt.marks.every((m) => m === null), vt.block);
  const back = c.putBack(t, t.after);
  check('3d: Take out, then Put them back, gives the same order', eq(back, seq) && back !== seq, back);
  check('3e: after Put them back the block returns to its lines', eq(c.checkView(flags, back, NONE, null), v));

  const hand = s.move(s.move(seq, 5, 1), 0, 1); // a hand reorder before the press
  const th = c.takeOut(hand, c.checkView(flags, hand, NONE, null).block.button.frames);
  check('3f: Take out after a hand reorder, then Put them back, gives the hand order', eq(c.putBack(th, th.after), hand), c.putBack(th, th.after));

  const oneGone = s.remove(seq, 1);
  const v1 = c.checkView(flags, oneGone, NONE, null);
  const to = c.takeOut(oneGone, v1.block.button.frames);
  check('3g: Take out with one frame already removed by hand skips it', eq(to.removed, [0, 2, ...range(6, 11)])
    && v1.block.button.label === 'Take out frames 1, 2 and 6 to 11' && eq(v1.block.button.frames, [0, 2, ...range(6, 11)])
    && eq(c.putBack(to, to.after), oneGone), [to.removed, v1.block.button]);

  const dupSeq = s.duplicate(seq, 1);
  const td = c.takeOut(dupSeq, c.checkView(flags, dupSeq, NONE, null).block.button.frames);
  check('3h: a duplicated flagged frame is taken out at both places, and put back at both', !td.after.order.includes(1)
    && td.removed.filter((f) => f === 1).length === 2 && eq(c.putBack(td, td.after), dupSeq));

  // Changed since the press: only those frames go back, at their sheet
  // places, and the other changes stay.
  const later = s.setFps(s.remove(t.after, 0), 12); // frame 3 removed by hand, speed changed
  const pb = c.putBack(t, later);
  check('3i: the loop changed since the press: Put them back returns only those frames, at their sheet places, and keeps the rest',
    eq(pb.order, [0, 1, 2, 4, 5, ...range(6, 11), ...range(12, 15)]) && pb.fps === 12 && !pb.order.includes(3), pb);

  check('3j: the "Took out" line holds while none of those frames is back; a Reset brings back the lines',
    c.takenOutHolds(t, later) && !c.takenOutHolds(t, s.createSequence(16)) && c.checkView(flags, s.createSequence(16), NONE, t).block.kind === 'lines');

  check('3t: the line offers "Clean leftover background" first, for the same frames as Take out (HQ 2026-12-27-023, DESIGN -024)',
    v.block.clean && v.block.clean.label === 'Clean leftover background' && eq(v.block.clean.frames, v.block.button.frames), v.block);
  const W12 = 'frames 1 to 3 and 7 to 12';
  const vc = c.checkView(flags, seq, NONE, null, { words: W12, left: [] });
  check('3u: once cleaned with nothing left marked, the block says what was done without promising the frames are clear (AUDIT 2026-12-27-028 L2), Undo cleaning only, and the marks go',
    vc.block.kind === 'cleaned' && vc.block.text === CLEANED(W12) && vc.block.left === null && vc.marks.every((m) => m === null), vc);
  const vcd = c.checkView(flags, seq, NONE, null, { words: W12, left: [], asDelivered: true });
  check('3u2: with Download as delivered on the card, the cleaned line adds that it keeps the frames as they came (DESIGN -024)',
    vcd.block.kind === 'cleaned' && vcd.block.text === CLEANED(W12) + DELIVERED, vcd.block);
  const vch = c.checkView(flags, seq, NONE, null, { words: W12, left: [], heldBack: true, asDelivered: true });
  check('3u3: when the clean held back pink close to the character\'s own colors, and only then, the line says so, before the Download as delivered sentence (DESIGN -036)',
    vch.block.kind === 'cleaned' && vch.block.text === CLEANED(W12) + HELD + DELIVERED
    && c.checkView(flags, seq, { leftover: true }, null, { words: W12, left: [7, 8], heldBack: true }).block.text === CLEANED(W12) + HELD, vch.block);
  const vl = c.checkView(flags, seq, NONE, null, { words: W12, left: [7, 8], asDelivered: true });
  check('3x: frames the check still marks after the clean keep their marks; the line says cleaning did not reach them, with Take out for them and no second Clean (AUDIT -028 L2, DESIGN -024)',
    vl.block.kind === 'cleaned' && vl.block.text === NOT_REACHED('frames 8 and 9') && vl.block.left !== null
    && eq(vl.block.left.button, { label: 'Take out frames 8 and 9', frames: [7, 8] }) && !('clean' in vl.block)
    && eq(vl.marks.map((m, i) => (m ? i : -1)).filter((i) => i >= 0), [7, 8]) && vl.marks[7] === 'leftover', vl);
  const cl = { words: W12, left: [7, 8] };
  const t2 = c.takeOut(seq, vl.block.left?.button?.frames ?? [7, 8]);
  const vt2 = c.checkView(flags, t2.after, NONE, t2, cl);
  const back2 = c.putBack(t2, t2.after);
  check('3v: Take out after a clean says what it took out, with Put them back; with them back the cleaned block returns; Undo cleaning (no clean) brings the first lines back',
    vt2.block.kind === 'tookOut' && vt2.block.text === 'Took out frames 8 and 9. Download saves the frames that are left.'
    && eq(c.checkView(flags, back2, NONE, null, cl).block, vl.block.left && c.checkView(flags, seq, NONE, null, cl).block)
    && eq(c.checkView(flags, seq, NONE, null, null), v), vt2.block);
  const vy = c.checkView(flags, seq, { leftover: true }, null, cl);
  check('3y: Not a problem after a clean hides the line and its marks, and keeps the cleaned line with Undo cleaning',
    vy.block.kind === 'cleaned' && vy.block.text === CLEANED(W12) && vy.block.left === null && vy.marks.every((m) => m === null), vy);
  const vz = c.checkView({ leftover: range(0, 11) }, s.createSequence(12), NONE, null, { words: 'frames 1 to 12', left: range(0, 8) });
  check('3z: after a clean that leaves most frames marked, there is no Take out (it would leave too little to play)',
    vz.block.kind === 'cleaned' && vz.block.text === NOT_REACHED('frames 1 to 9') && vz.block.left !== null && vz.block.left.button === null, vz.block);
  const dB = c.checkView(flags, seq, { leftover: true }, null);
  check('3l: its Not a problem hides the line, the button and every mark', dB.block.kind === 'none' && dB.marks.every((m) => m === null));
}
{
  // The most-flagged rule: fewer than 3 frames left, or fewer than a third.
  check('3m: the rule at 3 frames: 5 frames, 2 flagged leave 3 (button); 4 frames, 2 flagged leave 2 (no button)',
    !c.mostFlagged(5, 2) && c.mostFlagged(4, 2));
  check('3n: the rule at a third: 12 frames, 8 flagged leave 4 (button); 9 flagged leave 3 (no button)', !c.mostFlagged(12, 8) && c.mostFlagged(12, 9));
  const flags = { leftover: range(0, 8) };
  const v = c.checkView(flags, s.createSequence(12), NONE, null);
  check('3o: most flagged: one line, no Take out, marks still on the tiles', v.block.kind === 'most' && v.block.text === MOST
    && v.marks.filter((m) => m === 'leftover').length === 9 && !v.block.button, v.block);
  check('3w: most flagged still offers Clean, for every marked frame (cleaning leaves all twelve)', v.block.clean && eq(v.block.clean.frames, range(0, 8)) && v.block.clean.label === 'Clean leftover background', v.block);
  const vd = c.checkView(flags, s.createSequence(12), { leftover: true }, null);
  check('3p: its Not a problem hides it and every mark', vd.block.kind === 'none' && vd.marks.every((m) => m === null));
  const six = c.checkView({ leftover: range(0, 5) }, s.createSequence(8), NONE, null);
  const three = c.checkView({ leftover: [0, 1, 2] }, s.createSequence(8), NONE, null);
  check('3q: the rule on 8 frames: 6 marked is most; 3 marked is not',
    six.block.kind === 'most' && three.block.kind === 'lines' && three.block.button.label === 'Take out frames 1 to 3');
  check('3r: takeOut never leaves the order empty', eq(c.takeOut(seqOf([0, 1]), [0, 1]).after.order, [0, 1]));
  const copies = c.checkView({ leftover: [0] }, seqOf([0, 0, 0, 1, 2]), NONE, null);
  check('3s: the rule counts places, copies included: one frame at 3 of 5 places leaves 2, so no button', copies.block.kind === 'most', copies.block);
}

// ── 4. The picture helpers ──

{
  const W = 6, H = 4; // a 3 x 2 sheet of 2 x 2 frames, frame i filled with value i
  const px = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const f = Math.floor(y / 2) * 3 + Math.floor(x / 2);
    px.set([f * 10, f, 0, 255], (y * W + x) * 4);
  }
  const frames = img.cutFrames(px, W, H, { frameW: 2, frameH: 2, cols: 3, rows: 2, frames: 5 });
  check('4a: frames cut row-major by the card\'s geometry, as many as it counts', frames.length === 5
    && frames.every((f, i) => f.width === 2 && f.height === 2 && f.data[0] === i * 10 && f.data[12] === i * 10));
  check('4b: a geometry the sheet cannot hold gives no frames', img.cutFrames(px, W, H, { frameW: 4, frameH: 2, cols: 3, rows: 2, frames: 6 }).length === 0);
  const opaque = new Uint8ClampedArray(16 * 4);
  for (let i = 0; i < 16; i++) opaque.set([200, 10, 200, 255], i * 4);
  opaque.set([210, 20, 190, 255], 0);
  check('4c: an opaque sheet\'s background is its four corners\' average, as background removal reads it',
    eq(img.sheetBackground(opaque, 4, 4), [203, 13, 198]), img.sheetBackground(opaque, 4, 4));
  const clear = new Uint8ClampedArray(opaque); clear[7] = 0;
  check('4d: a sheet with transparency has no background color', img.sheetBackground(clear, 4, 4) === null);
  const start = { width: 4, height: 4, data: new Uint8ClampedArray(opaque) };
  start.data.set([20, 30, 40, 255], (1 * 4 + 1) * 4);
  const keyed = img.keyedStart(start);
  check('4e: an opaque start has its corner color keyed out (within 15), and keeps its figure',
    keyed.data[3] === 0 && keyed.data[(1 * 4 + 1) * 4 + 3] === 255 && keyed.data[15 * 4 + 3] === 0 && start.data[3] === 255);
  check('4f: a start with transparency is used as it is', img.keyedStart({ width: 4, height: 4, data: clear }).data === clear);
}

{
  // Frames pasted back into the sheet at the geometry's places (the clean's last step).
  const W = 6, H = 4, g = { frameW: 2, frameH: 2, cols: 3, rows: 2, frames: 5 };
  const px = new Uint8ClampedArray(W * H * 4).map((_, i) => i & 255);
  const frames = img.cutFrames(px, W, H, g);
  frames[4].data.fill(7);
  const out = new Uint8ClampedArray(px);
  img.pasteFrames(out, W, H, g, frames, [4]);
  const back = img.cutFrames(out, W, H, g);
  check('4g: pasteFrames puts the frames named back at their places, and nothing else changes',
    back[4].data.every((v) => v === 7) && [0, 1, 2, 3].every((i) => eq(Array.from(back[i].data), Array.from(img.cutFrames(px, W, H, g)[i].data))), Array.from(back[4].data));
}

{
  // The delivered sheet the check and the clean count pink against (REV
  // 2026-12-27-047 LO6-L1; AUDIT 2026-12-29-310, FU2-L2): used only when it
  // is given, is another picture than the one checked, and has its size.
  // Run here with the picture loader handed in, so no DOM is needed.
  const W = 6, H = 4, g = { frameW: 2, frameH: 2, cols: 3, rows: 2, frames: 5 };
  const sheet = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4) };
  const d = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4).map((_, i) => (i * 7) & 255) };
  const asked = [];
  const loader = (pic) => async (url) => { asked.push(url); return pic; };
  const run = async (url, pic) => (typeof img.deliveredFramesOf === 'function' ? img.deliveredFramesOf(url, 'blob:sheet', sheet, g, loader(pic)) : 'missing');
  const got = await run('blob:delivered', d);
  check('4h: a delivered sheet of the same size, another picture: its frames, cut by the card\'s geometry',
    Array.isArray(got) && got.length === 5 && eq(Array.from(got[1].data), Array.from(img.cutFrames(d.data, W, H, g)[1].data)) && eq(asked, ['blob:delivered']), { got: Array.isArray(got) ? got.length : got, asked });
  asked.length = 0;
  const same = await run('blob:sheet', d), none = await run(null, d);
  check('4i: the same picture as the one checked, or none: not used, and not even read', same === undefined && none === undefined && asked.length === 0, { same, none, asked });
  const other = await run('blob:delivered', { width: W, height: H * 2, data: new Uint8ClampedArray(W * H * 8) });
  const broken = await run('blob:delivered', null);
  const tiny = await run('blob:delivered', { width: W, height: H, data: new Uint8ClampedArray(W * H * 4) });
  check('4j: a delivered sheet of another size, or one that does not decode: not used; one of the same size is used',
    other === undefined && broken === undefined && Array.isArray(tiny) && tiny.length === 5, { other, broken, tiny: Array.isArray(tiny) ? tiny.length : tiny });
  const cut = typeof img.deliveredFramesFrom === 'function' ? img.deliveredFramesFrom : () => 'missing';
  check('4k: the size and cut decision is a pure helper: same size gives the cut frames, another size or none gives nothing, a geometry the sheet cannot hold gives nothing',
    cut(d, sheet, g)?.length === 5 && cut(null, sheet, g) === undefined && cut({ ...d, width: W + 1 }, sheet, g) === undefined
    && cut(d, sheet, { frameW: 4, frameH: 2, cols: 3, rows: 2, frames: 6 }) === undefined);
}

// ── 5. Source pins ──

{
  const card = stripComments(read('src/components/sprites/GenerationResult.tsx'));
  const strip = read('src/components/sprites/LoopFrameStrip.tsx');
  const block = read('src/components/sprites/ResultCheckBlock.tsx');
  const hook = read('src/components/sprites/useResultCheck.ts');
  const lib = read('src/lib/resultCheckCard.ts');
  const image = read('src/lib/resultCheckImage.ts');
  check('5a: the card runs the check only on an Animate My Character result with a loop (kind D), on the picture it works on, against the start kept with that result',
    /useResultCheck\(\{[^}]*enabled: kind === 'D'/.test(card) && /pictureUrl: leftoverSource,/.test(card) && !/sheetUrl: deliveredOf\(card\)/.test(card)
    && /startUrl: cardStartDataUrl/.test(card) && /const cardStartDataUrl = useSpriteStore\(\(s\) => s\.cardStartDataUrl\);/.test(card));
  check('5b: the check is off on Attack and Destroy, on for every other style, Custom Action included',
    /checkLeftover: leftoverCheckOn\(resultStyle\)/.test(card) && c.leftoverCheckOn('rd_advanced_animation__custom_action') && c.leftoverCheckOn('rd_advanced_animation__walking')
    && !c.leftoverCheckOn('rd_advanced_animation__attack') && !c.leftoverCheckOn('rd_advanced_animation__destroy') && c.leftoverCheckOn(null));
  const cardRaw = read('src/components/sprites/GenerationResult.tsx');
  check('5n: the card holds the clean with the picture it was made from and the result, and every button takes the cleaned picture',
    /const snapRawUrl = leftoverCleanedUrl \?\? outlineCleanedUrl \?\? bgShownUrl;/.test(card) && /pictureUrl: leftoverSource,/.test(card)
    && /const leftoverSource = handedOrigin \?\? outlineCleanedUrl \?\? bgShownUrl;/.test(card)
    && /leftoverCleaned !== null && leftoverCleaned\.src === leftoverSource && leftoverCleaned\.key === resultKey/.test(card)
    && /onCleaned: setLeftoverCleaned/.test(card) && /onUndoClean=\{resultCheck\.undoCleanNow\}/.test(cardRaw) && /onClean=\{resultCheck\.cleanNow\}/.test(cardRaw));
  check('5v: the check reads the picture the card works on, the one Clean starts from, and its flags are kept with that picture, so a picture made from the cleaned one (an editor save, a hand-on) is checked again and an old line never comes back on clean frames (REV 2026-12-27-042 H1)',
    /runResultCheck\(\{\s*sheetUrl: pictureUrl,\s*deliveredUrl,\s*startUrl,\s*geometry: \{ frameW, frameH, cols, rows, frames \},\s*checkLeftover,\s*looks,/.test(hook)
    && /setFound\(\{ key: resultKey, src: pictureUrl, flags: \{ leftover: r\.leftover \}, looks: r\.looks \}\);/.test(hook)
    && /found !== null && found\.key === resultKey && found\.src === pictureUrl \? found\.flags : null/.test(hook)
    && /found !== null && found\.key === resultKey && found\.src === pictureUrl \? found\.looks : null/.test(hook)
    && /\[enabled, resultKey, pictureUrl, deliveredUrl, startUrl, frameW, frameH, cols, rows, frames, checkLeftover, looks\]/.test(hook)
    && /runLeftoverClean\(\{ sheetUrl: src, deliveredUrl, startUrl, geometry, frames: b\.clean\.frames, checkLeftover, stopped \}\)/.test(hook) && /const src = pictureUrl;/.test(hook)
    && !/sheetUrl|cleanSourceUrl/.test(hook.replace(/sheetUrl: (pictureUrl|src)/g, '')));
  check('5w: a Clean that changes nothing is not passed over in silence: the block says so under its line, naming the frames as at the press (REV 2026-12-27-042 H1; DESIGN -046)',
    c.CLEAN_MISSED === undefined && c.cleanMissedLine([5, 6, 7, 8, 9, 10, 11, 12]) === 'Cleaning changed nothing in frames 5 to 12.'
    && c.cleanMissedLine([5]) === 'Cleaning changed nothing in frame 5.' && c.CLEAN_MISSED_MOST === 'Cleaning changed nothing in most frames.'
    // Since DESIGN's ticket leftover-on-open, section 8.1: pink left because it may be art says so (L3); else, as before.
    && /if \(r && askedAt\.length > 0\) setMissed\(\{ key, src, text: askedNothingLine\(askedAt\.map\(\(p\) => p \+ 1\)\), see: true, askedAt: r\.askedAt \}\);\s*else setMissed\(\{ key, src, text: missedText \}\);/.test(hook)
    && /const missedText = b\.kind === 'most' \? CLEAN_MISSED_MOST : cleanMissedLine\(nums\);/.test(hook)
    && /const noteShown = missed !== null && missed\.key === resultKey && missed\.src === pictureUrl && \(view\.block\.kind === 'lines' \|\| view\.block\.kind === 'most'\);\s*const cleanNote = noteShown \? missed\.text : null;/.test(hook)
    && /note=\{resultCheck\.cleanNote\}/.test(cardRaw) && /\{note && <p className=\{LINE\} data-check-note>\{note\}<\/p>\}/.test(block));
  // Since section 8.1 a clean that changes nothing hands back what it left, with no picture; the hook holds a clean only with a picture.
  check('5z: a clean that changes no pixel hands back no picture, so the card never says "Cleaned" for it (REV 2026-12-27-047 L2, break c9); a pixel given the color around it is a change (HQ 2026-12-30-046)',
    /const done = await cleanLeftoverInSlices\(input, opts\.frames, turnIfDue, stopped\);\s*if \(!done\) return null;\s*\/\/[^\n]*\n\s*\/\/[^\n]*\n\s*if \(done\.cleared \+ done\.despilled \+ done\.filled === 0\) return \{ url: null, left: \[\], \.\.\.done \};/.test(image)
    && /if \(r && r\.url\) \{\s*onCleaned\(/.test(hook) && /onCleaned\(r && r\.url \? \{ \.\.\.carry,/.test(hook));
  check('5y: the line goes on the next press of any button: Not a problem (a look line\'s too), Take out, Put them back, Clean and Undo cleaning each clear it (DESIGN -046)',
    (hook.match(/setMissed\(null\);/g) ?? []).length === 6);
  check('5x: Clean moves focus to Undo cleaning from both blocks, works on the "Most frames" block, and a double press runs one clean (REV 2026-12-27-042 L2: c14, c21, c24)',
    (block.match(/pendingFocus\.current = 'undoClean';\s*onClean\(\);/g) ?? []).length === 2
    && /if \(pendingFocus\.current === 'undoClean' && undoCleanRef\.current\) \{\s*undoCleanRef\.current\?\.focus\(\);/.test(block)
    && /cleaning\.current \|\| \(b\.kind !== 'lines' && b\.kind !== 'most'\)\) return;/.test(hook)
    && /cleaning\.current = true;/.test(hook) && /cleaning\.current = false;/.test(hook));
  const linesPart = block.slice(block.indexOf("block.kind === 'lines'"), block.indexOf("block.kind === 'most'"));
  const cleanedPart = block.slice(block.indexOf("block.kind === 'cleaned'"), block.indexOf("block.kind === 'tookOut'"));
  check('5o: the buttons go Clean, Take out, Not a problem, in one row that wraps in that order; Clean is the main button; the cleaned line has Undo cleaning; focus goes to Undo after Clean and back after Undo (DESIGN -024)',
    linesPart.indexOf('onClean()') > 0 && linesPart.indexOf('onClean()') < linesPart.indexOf('onTakeOut()') && linesPart.indexOf('onTakeOut()') < linesPart.indexOf('dismiss(')
    && /const MAIN_BUTTON = `[^`]*bg-accent-amber text-bg-primary/.test(block) && /ref=\{cleanRef\}[\s\S]{0,200}?className=\{MAIN_BUTTON\}/.test(block)
    && /\{UNDO_CLEAN\}/.test(block)
    && /pendingFocus\.current = 'undoClean'/.test(block) && /pendingFocus\.current = 'clean'/.test(block) && /undoCleanRef\.current\?\.focus\(\)/.test(block));
  check('5s: after a clean with frames left, the block offers Take out, Not a problem and Undo cleaning, and no second Clean (DESIGN -024)',
    cleanedPart.includes('onTakeOut()') && cleanedPart.includes("dismiss('leftover')") && cleanedPart.includes('onUndoClean()') && !cleanedPart.includes('onClean()')
    && cleanedPart.indexOf('onTakeOut()') < cleanedPart.indexOf("dismiss('leftover')") && cleanedPart.indexOf("dismiss('leftover')") < cleanedPart.indexOf('onUndoClean()'));
  check('5t: Take out acts on the cleaned block\'s frames left, and Undo cleaning clears a Not a problem given after the clean, so the first line comes back',
    /const button = b\.kind === 'lines' \? b\.button : b\.kind === 'cleaned' \? b\.left\?\.button \?\? null : null;/.test(hook)
    && /const undoCleanNow = useCallback\(\(\) => \{\s*setMissed\(null\);\s*setAnswered\(null\);\s*onCleaned\(null\);\s*\}, \[onCleaned\]\);/.test(hook));
  check('5p: the clean runs the library\'s cleanLeftover on the frames named, against the keyed start, at the frames\' art pixel (HQ 2026-12-30-046), and makes a PNG',
    // HQ 2026-12-30-069: the background is read as a piece of its own, before the input.
    /cleanLeftoverInSlices\(input, opts\.frames, turnIfDue, stopped\)/.test(image) && /const background = sheetBackground\(sheet\.data, sheet\.width, sheet\.height\);/.test(image)
    && /const input = \{ frames, start, background, checkLeftover: opts\.checkLeftover, delivered, artPixel \};/.test(image)
    && /pasteFrames\(/.test(image) && /toDataURL\('image\/png'\)/.test(image));
  check('5q: after the clean it checks the cleaned frames again, and hands back the ones still marked (AUDIT 2026-12-27-028 L2)',
    /const after = await checkResultInSlices\(input, turnIfDue, stopped\);\s*if \(!after\) return null;\s*const left = after\.leftover\.filter\(\(f\) => opts\.frames\.includes\(f\)\);/.test(image) && /left,/.test(image)
    // Section 8.1: the clean held carries what it cleaned and left too.
    && /onCleaned\(\{ src, key, root: rootUrl, frames: \[\.\.\.b\.clean\.frames\], url: r\.url, words, left: r\.left, heldBack: r\.heldBack\.length > 0, pixels: r\.cleared \+ r\.despilled \+ r\.filled, asked: r\.asked, askedFrames: r\.askedFrames, askedAt: r\.askedAt \}\);/.test(hook) && /cleaned: leftoverShown \? \{ words: leftoverShown\.words, left: leftoverShown\.left, heldBack: leftoverShown\.heldBack, asDelivered: playedSheetReady, pixels: leftoverShown\.pixels, asked: leftoverShown\.asked, askedFrames: leftoverShown\.askedFrames \} : null,/.test(card));
  check('5r: after a hand-on with the snap comes back, a Clean starts from the picture it was made from and is the one shown (AUDIT 2026-12-27-028, a lead)',
    /const handedOrigin = snapHanded !== null && snapHanded\.key === resultKey && snapHanded\.url === generatedImageDataUrl \? snapHanded\.origin : null;/.test(card)
    && /const snapBaseUrl = leftoverCleanedUrl \?\? handedOrigin \?\? snapRawUrl;/.test(card));
  check('5u: pink a person draws is not leftover: the card hands the delivered sheet to the check and the clean, which count only pink it had at that pixel; a delivered sheet of another size, or the same picture, is not used (REV 2026-12-27-047 LO6-L1, option 2)',
    /deliveredUrl: deliveredOf\(card\),/.test(card)
    && /export async function deliveredFramesOf\(\s*url: string \| null,\s*sheetUrl: string,\s*sheet: RgbaImage,\s*g: CheckGeometry,\s*load: PixelsLoader = loadPixels,?\s*\): Promise<RgbaImage\[\] \| undefined> \{/.test(image)
    && (image.match(/const delivered = await deliveredFramesOf\(opts\.deliveredUrl, opts\.sheetUrl, sheet, opts\.geometry\);/g) ?? []).length === 2
    && /checkLeftover: opts\.checkLeftover,\s*delivered,\s*\}, turnIfDue, stopped\);/.test(image));
  check('5aa: Clean outline after Clean keeps the clean: a clean held for the picture before Clean outline is made again on the new picture, for the same frames, and the card shows it meanwhile (REV 2026-12-27-042 L1)',
    /const leftoverRoot = handedOrigin \?\? bgShownUrl;/.test(card)
    && /const leftoverCarry = leftoverCleaned !== null && leftoverHeld === null && leftoverCleaned\.key === resultKey && leftoverCleaned\.root === leftoverRoot \? leftoverCleaned : null;/.test(card)
    && /const leftoverShown = leftoverHeld \?\? leftoverCarry;/.test(card) && /const leftoverCleanedUrl = leftoverShown \? leftoverShown\.url : null;/.test(card)
    && /rootUrl: leftoverRoot,/.test(card) && /carry: leftoverCarry,/.test(card)
    && /if \(!carry \|\| !pictureUrl \|\| !geometry \|\| carry\.src === pictureUrl\) return;/.test(hook)
    && /runLeftoverClean\(\{ sheetUrl: src, deliveredUrl, startUrl, geometry, frames: carry\.frames, checkLeftover, stopped: \(\) => cancelled \}\)/.test(hook)
    && /onCleaned\(r && r\.url \? \{ \.\.\.carry, src, url: r\.url, left: r\.left, heldBack: r\.heldBack\.length > 0, pixels: r\.cleared \+ r\.despilled \+ r\.filled, asked: r\.asked, askedFrames: r\.askedFrames, askedAt: r\.askedAt \} : null\);/.test(hook));
  check('5m: the card asks the library for leftover background and the look checks (scripts/result-check-looks-test.mjs), and never shows "the character changed"',
    /flags: \{ leftover: r\.leftover \}, looks: r\.looks/.test(hook) && !/r\.changed|r\.added/.test(hook) && /checkLeftover: opts\.checkLeftover/.test(image));
  check('5c: the block sits right under the frame strip, inside its wrapper (so Sheet view hides it with the strip), above Zoom and Download',
    /<LoopFrameStrip[\s\S]*?\/>\s*<ResultCheckBlock[\s\S]*?\/>\s*<\/div>\s*\)\}\s*\{\/\* Zoom controls \*\/\}/.test(read('src/components/sprites/GenerationResult.tsx')));
  check('5d: the strip gets the marks from the card and draws them without a new import',
    /flags=\{resultCheck\.flags\}/.test(card) && /flags\?: readonly \(\{ label: string \} \| null\)\[\]/.test(strip)
    && /aria-label=\{flag\?\.label \?\? `Frame \$\{pos \+ 1\}`\}/.test(strip) && /title=\{flag\?\.label\}/.test(strip));
  check('5e: the mark is a 10 px red-400 badge with a dark "!", hidden from screen readers, drawn without text',
    /data-check-mark/.test(strip) && /aria-hidden="true"/.test(strip.slice(strip.indexOf('data-check-mark') - 200, strip.indexOf('data-check-mark') + 400))
    && /w-2\.5 h-2\.5/.test(strip) && /text-red-400/.test(strip) && /fill="currentColor"/.test(strip) && /relative/.test(strip));
  check('5f: the block is a polite live region, amber at 12 px, buttons 44 px on touch',
    /aria-live="polite"/.test(block) && /text-xs/.test(block) && /text-accent-amber/.test(block) && /min-h-11/.test(block) && /pointer-coarse:min-h-11/.test(block));
  check('5g: focus moves to Put them back after Take out, and back to the button after Put them back',
    /putBackRef\.current\?\.focus\(\)/.test(block) && /takeOutRef\.current\?\.focus\(\)/.test(block));
  check('5k: after Not a problem, focus goes to the button left, else the next Not a problem, else the strip\'s first tile (AUDIT -051 L1)',
    /pendingFocus\.current = 'afterDismiss'/.test(block) && /takeOutRef\.current\.focus\(\)/.test(block)
    && /button\[aria-label\^="Frame "\]/.test(block));
  check('5l: the "Original" thumbnail shows the start kept with the result (HQ -060), mirrored with the sheet',
    /\{cardStartDataUrl && \(/.test(card) && /const mirroredOriginal = useMirrored\(cardStartDataUrl, framesMirror && mirrorWanted\);/.test(card)
    && /\?\? cardStartDataUrl\}/.test(card) && !/\{originalCharacterDataUrl && \(/.test(card));
  check('5h: no network, no storage, no store write in the new files; the check runs after the card\'s first paint',
    ![hook, lib, image, block].some((t) => /\bfetch\(|localStorage|sessionStorage|\/api\//.test(t)) && !/useSpriteStore/.test(hook + lib + image + block)
    && /setTimeout\(/.test(hook));
  check('5i: Take out and Put them back go through the card\'s own loop change, so Download, the GIF, Download for and Send to Slicer follow',
    /onChange: handleLoopChange/.test(card) && /framesFromSheet\(img, loopGeometry, loopPlayback\)/.test(card)
    && /const loopPlayback = useMemo\(\(\) => playback\(loopSeq\), \[loopSeq\]\)/.test(card)
    && (card.match(/loopPlayback/g) ?? []).length >= 8);
  check('5j: no em dash and no text under 12 px in the new files', [strip, block, hook, lib, image].every((t) => !t.includes('\u2014') && !/text-\[(?:[0-9]|1[01])px\]/.test(t)));
}

// ── 6. The start kept with its result (AUDIT -051 M1) ──

{
  const st = () => useSpriteStore.getState();
  const R1 = 'data:image/png;base64,UjE=', R2 = 'data:image/png;base64,UjI=';
  st().clearGeneratedImage();
  st().setOriginalCharacter('start-1');
  st().setGeneratedImage(R1, R1);
  check('6a: a result keeps the start it was made from', st().cardStartDataUrl === 'start-1');
  st().setOriginalCharacter('start-2');
  check('6b: a new job\'s Generate with another character, then the job fails: the result on screen keeps its own start',
    st().cardStartDataUrl === 'start-1' && st().generatedImageDataUrl === R1);
  st().setGeneratedImage(R2, R2);
  check('6c: the new job\'s result takes the new start', st().cardStartDataUrl === 'start-2');
  st().saveEditedImage('data:image/png;base64,RWQ=');
  st().showCardVersion('beforeEdit');
  st().setWorkingImage('data:image/png;base64,SGE=');
  check('6d: an editor save, a version switch and a handoff keep it', st().cardStartDataUrl === 'start-2');
  st().clearGeneratedImage();
  check('6e: clearing the card clears it', st().cardStartDataUrl === null);
  st().setGeneratedImage(R1, R1);
  check('6f: a result with no start set (a job resumed after a reload) has none, so nothing is looked for', st().cardStartDataUrl === null);
  st().setOriginalCharacter('start-3');
  st().setGeneratedImage(R2, R2);
  st().setOriginalCharacter(null);
  check('6g: the editor sends its own art to the card (the start cleared after): the card keeps no start', st().cardStartDataUrl === null && st().originalCharacterDataUrl === null);
  st().setOriginalCharacter('start-4');
  st().setGeneratedImage(R1, R1);
  st().setOriginalCharacter('start-5');
  check('6h: a new start for the next job leaves the card\'s own', st().cardStartDataUrl === 'start-4');
  st().clearGeneratedImage();
}

// ---- DESIGN's ticket leftover-on-open, sections 8.1, 8.2 and 8.3 (HQ 2026-12-30-081, -089) ----
check('L1: the card\'s words when its Clean left pink that may be art: cleaned first, or what was left first when it left more; nothing cleaned; the button; the picture changed mid-read',
  typeof c.askedCleanedLine === 'function'
  && c.askedCleanedLine(312, 40, range(2, 9)) === 'Cleaned 312 pixels. Some pink in frames 2 to 9 was left, because it may be part of the animation.'
  && c.askedCleanedLine(74, 753, range(2, 9)) === 'Some pink in frames 2 to 9 was left, because it may be part of the animation. 74 pixels were cleaned.'
  && c.askedCleanedLine(1, 2, [4]) === 'Some pink in frame 4 was left, because it may be part of the animation. 1 pixel was cleaned.'
  && c.askedNothingLine(range(2, 9)) === 'Nothing cleaned: the pink in frames 2 to 9 may be part of the animation, so it was left.'
  && c.SEE_IN_EDITOR === 'See it in the editor'
  && c.CHANGED_WHILE_LINE === 'The picture changed while Clean was working, so nothing was cleaned. Press it again.');
{
  const seq = seqOf(range(0, 9));
  const v = c.checkView({ leftover: range(1, 8) }, seq, NONE, null, { words: 'frames 2 to 9', left: [3, 4], pixels: 312, asked: 40, askedFrames: range(1, 8), heldBack: true });
  const old = c.checkView({ leftover: range(1, 8) }, seq, NONE, null, { words: 'frames 2 to 9', left: [], pixels: 312, asked: 0, askedFrames: [] });
  check('L2: after a clean that left pink that may be art, the card says so in place of the cleaned line, offers See it in the editor and no Take out, and the frames it leaves keep their marks; with none left, as before',
    v.block.kind === 'cleaned' && v.block.see === true && v.block.left === null
    && v.block.text === 'Cleaned 312 pixels. Some pink in frames 2 to 9 was left, because it may be part of the animation.' + HELD
    && v.marks[3] === 'leftover' && v.marks[4] === 'leftover' && v.marks[2] === null
    && old.block.kind === 'cleaned' && !old.block.see && old.block.text === CLEANED('frames 2 to 9'), { v, old: old.block });
}
{
  const hook = stripComments(read('src/components/sprites/useResultCheck.ts'));
  const block = stripComments(read('src/components/sprites/ResultCheckBlock.tsx'));
  const card = stripComments(read('src/components/sprites/GenerationResult.tsx'));
  const page = stripComments(read('src/app/editor/page.tsx'));
  const body = stripComments(read('src/components/sprites/PixelEditorBody.tsx'));
  const hand = stripComments(read('src/lib/galleryEditorHandoff.ts'));
  check('L3: the card\'s Clean stops when its picture changes and says so; a clean that changed nothing but left pink says so with the way into the editor; a clean holds what it cleaned and left',
    hook.includes('const stopped = () => keyNow.current !== key || pictureNow.current !== src;')
    && hook.includes('if (pictureNow.current) setMissed({ key, src: pictureNow.current, text: CHANGED_WHILE_LINE });')
    && hook.includes('pixels: r.cleared + r.despilled + r.filled, asked: r.asked, askedFrames: r.askedFrames, askedAt: r.askedAt')
    && hook.includes("if (r && askedAt.length > 0) setMissed({ key, src, text: askedNothingLine(askedAt.map((p) => p + 1)), see: true, askedAt: r.askedAt });")
    && hook.includes('const cleanNoteSee = noteShown && missed.see === true;') && hook.includes('const cleanNoteAsked = cleanNoteSee ? missed.askedAt ?? null : null;')
    && card.includes('pixels: leftoverShown.pixels, asked: leftoverShown.asked, askedFrames: leftoverShown.askedFrames'));
  // HQ 2026-12-30-093, option 1: what the card left goes with it, per frame, and the editor shows it as its marks.
  check('L4: "See it in the editor" opens the picture the card shows the way Gallery\'s Edit does, on the card\'s grid, with what its Clean left by frame (turned with a mirrored picture); the editor takes them as its marks once the frames are in',
    /\{block\.see && onSeeInEditor && \(\s*<button type="button" onClick=\{onSeeInEditor\} className=\{BUTTON\} data-see-in-editor="">\s*\{SEE_IN_EDITOR\}/.test(block)
    && /\{note && noteSee && onSeeInEditor && \(/.test(block)
    && /sendGalleryToEditor\(\{\s*url,\s*grid: \{ frameW: loopGeometry\.frameW, frameH: loopGeometry\.frameH, offsetX: 0, offsetY: 0, padding: 0, count: loopGeometry\.frames \},[\s\S]*?marks,\s*\}\);\s*router\.push\('\/editor'\);/.test(card)
    && card.includes('const asked = leftoverShown?.askedAt ?? resultCheck.cleanNoteAsked;') && card.includes('idx: Int32Array.from(m.idx, (p) => p - (p % fw) + (fw - 1 - (p % fw)))')
    && card.includes('onSeeInEditor={handleSeeInEditor}') && card.includes('noteSee={resultCheck.cleanNoteSee}')
    && /marks\?: \{ frame: number; idx: Int32Array \}\[\];/.test(hand) && page.includes('...(handed.marks && handed.marks.length > 0 ? { marks: handed.marks } : {})') && page.includes('(pending.marks ? { openMarks: pending.marks } : {})')
    && /if \(!openMarks \|\| marksOpenedRef\.current \|\| !hasPixels\) return;\s*marksOpenedRef\.current = true;\s*useEditorStore\.getState\(\)\.takeMarks\(openMarks\);/.test(body));
}

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log('\nall passed');
