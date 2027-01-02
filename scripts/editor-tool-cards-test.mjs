// scripts/editor-tool-cards-test.mjs
//
// The editor's tool cards (DESIGN's spec design/tickets/editor-tool-cards.md,
// HQ 2026-12-14-029 and 2026-12-15-002): the name tip, the card, the panel's
// line and demo, the off switch and the demos, plus the editor's own h1
// while editing (AUDIT 2026-12-14-046 L1). The pure parts in
// src/lib/editorToolCards.ts are checked here in node; the browser checks
// live in the harness. Run from the repo root:
// `node scripts/editor-tool-cards-test.mjs`. It runs on a tree without the
// cards too, and fails there.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.editor-tool-cards-test');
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

const LIB = 'src/lib/editorToolCards.ts';
let C = null;
if (has(LIB)) {
  await build({
    entryPoints: { cards: path.join(ROOT, LIB) },
    bundle: true, platform: 'node', format: 'esm', outdir: OUT, logLevel: 'error',
    tsconfig: path.join(ROOT, 'tsconfig.json'), outExtension: { '.js': '.mjs' },
  });
  C = await import(pathToFileURL(path.join(OUT, 'cards.mjs')).href);
}
check('0: src/lib/editorToolCards.ts exists and loads', !!C);
const lib = C ?? {};

// ---------------------------------------------------------------------------
// 1. The words: the 21 lines, the greyed sentences and the off switch, exactly
//    as HQ approved them (2026-12-14-029; DESIGN's table, section 6), with
//    DESIGN's four rewords where the tool won (2026-12-15-018).
const APPROVED = {
  pencil: ['Draws pixels in the current color. Set the brush size in its options.'],
  eraser: ['Erases pixels, leaving them see-through.'],
  eyedropper: ['Picks a color from the image to draw with.'],
  fill: ['Fills a connected area of one color with the current color.'],
  select: ['Selects part of the image to move, flip, turn or delete.'],
  line: ['Draws a straight line between two points.'],
  rect: ['Draws a rectangle, as an outline or filled.'],
  erasearea: ['Erases a patch of one color in one click, such as a leftover speck of background. Tolerance sets how close a color must be.'],
  magicfix: ['Draw a loop around specks to fix them.'],
  mirror: ['Mirrors what you draw, erase or fill onto the other side.'],
  showleftover: ['Marks leftover background pixels so you can see them.', 'Available once the image has pixels.'],
  // "White edge" (DESIGN pick 2) is one with leftover background since DESIGN's ticket leftover-on-open, draft 6, section 7 (HQ 2026-12-30-086).
  onion: ['Shows the frames before and after this one, faintly, to line up a motion.'],
  undo: ['Takes back your last change.'],
  redo: ['Puts back a change you took back.'],
  revert: ['Puts the image back as it was when you opened it. You can undo this.', 'Available once you change something.'],
  flip: ['Flips the image left to right, or the frame shown when frames are open.', 'Available once the image has pixels.'],
  replace: ['Swaps one color for another, in the frames or selection you choose.', 'Available once the image has pixels.'],
  remap: ["Matches the image's colors to a palette you choose.", 'Available once the image has pixels.'],
  // One Clean for pink, the key colors and white: its card (DESIGN's ticket leftover-on-open, draft 6, section 7).
  cleanleftover: ['Removes bits of the old background left around the sprite: pink, green, blue, cyan or white.', 'Available once the image has pixels.'],
  // Project palette P4 (DESIGN's spec, section 3).
  showoffpalette: ['Marks pixels whose colors are not in your project palette.'],
  // "Show marks" (DESIGN design/editor-panel.md, pick 7). DESIGN's words,
  // ticket leftover-on-open draft 7, section 8.4.2 (HQ 2026-12-30-120).
  showmarks: ['Marks one thing on the canvas at a time: leftover background, or colors outside your project palette. For leftover background, solid marks are what Clean takes and dashed ones are left for you to check.', 'Available once the image has pixels.'],
};
attempt('1a: 21 buttons have words, and only those', () => {
  const ids = Object.keys(lib.CARD_WORDS ?? {}).sort();
  return { ok: ids.length === 21 && JSON.stringify(ids) === JSON.stringify(Object.keys(APPROVED).sort()), detail: ids };
});
for (const [id, [line, greyed]] of Object.entries(APPROVED)) {
  attempt(`1b ${id}: the line${greyed ? ' and its greyed sentence' : ''} as approved`, () => {
    const w = lib.CARD_WORDS[id];
    return { ok: w.line === line && (w.greyed ?? undefined) === greyed, detail: w };
  });
}
attempt('1c: the greyed sentence follows the line only while greyed', () =>
  lib.cardLine('revert', false) === APPROVED.revert[0]
  && lib.cardLine('revert', true) === `${APPROVED.revert[0]} ${APPROVED.revert[1]}`
  && lib.cardLine('pencil', true) === APPROVED.pencil[0]);
attempt('1c2: a greyed card holds the line, and the greyed sentence apart (DESIGN -018)', () => {
  const g = lib.cardParts('revert', true); const n = lib.cardParts('revert', false); const t = lib.cardParts('pencil', true);
  return { ok: g.line === APPROVED.revert[0] && g.greyed === APPROVED.revert[1] && n.greyed === null && t.greyed === null, detail: { g, n, t } };
});
attempt('1c3: the panel\'s demo box is named for its tool (DESIGN -018)', () => lib.demoLabel('Fill') === 'Play Fill demo' && lib.demoLabel('Erase area') === 'Play Erase area demo');
attempt("1d: Magic fix's line is its approved hint, with a capital (MAGIC_FIX_HINT)", () => {
  const src = read('src/lib/magicFix.ts');
  const hint = /MAGIC_FIX_HINT = '([^']+)'/.exec(src)?.[1] ?? '';
  return { ok: lib.CARD_WORDS.magicfix.line === `${hint[0].toUpperCase()}${hint.slice(1)}.` && /MAGIC_FIX_HINT/.test(read(LIB)), detail: hint };
});
attempt('1e: the off switch, the footer and the IMAGE control, word for word', () =>
  lib.CARDS_SWITCH_LABEL === 'Show tool cards on hover'
  && lib.CARD_FOOTER === 'Turn cards off under Tool.'
  && lib.IMAGE_LINES_LABEL === 'What do these do?');
attempt('1f: Undo and Redo get the tip only: no card, no demo', () =>
  lib.hasCard('undo') === false && lib.hasCard('redo') === false && lib.hasCard('fill') === true && lib.hasCard('cleanleftover') === true
  && lib.demoSrc('undo') === null && lib.demoSrc('redo') === null);
attempt('1g: no em dash in the words or the new files', () => {
  const dash = String.fromCharCode(0x2014);
  const files = [LIB, 'src/components/sprites/EditorToolCards.tsx', 'scripts/editor-demos/make-demos.mjs', 'scripts/editor-tool-cards-test.mjs'];
  const words = JSON.stringify(lib.CARD_WORDS ?? {});
  return { ok: files.every((f) => has(f) && !read(f).includes(dash)) && !words.includes(dash), detail: files.filter((f) => !has(f) || read(f).includes(dash)) };
});

// ---------------------------------------------------------------------------
// 2. The timing (section 2 and 3): tip at 150 ms, card at 700 ms, a
//    neighbour's card at 150 ms once one has shown, until the pointer has
//    been out of the group for 500 ms; the next tip at once while one shows;
//    the demo's request at 200 ms of hover; focus never opens the card.
function fakeTimers() {
  let now = 0; let seq = 0; const q = new Map();
  return {
    timers: {
      set: (fn, ms) => { const id = ++seq; q.set(id, { at: now + ms, fn }); return id; },
      clear: (id) => { q.delete(id); },
    },
    tick(ms) {
      const end = now + ms;
      for (;;) {
        let next = null;
        for (const [id, t] of q) if (t.at <= end && (!next || t.at < next[1].at)) next = [id, t];
        if (!next) break;
        q.delete(next[0]); now = next[1].at; next[1].fn();
      }
      now = end;
    },
  };
}
function hover() {
  const ft = fakeTimers();
  const log = { preload: [] };
  const h = new lib.CardHover({ timers: ft.timers, onChange: () => {}, onPreload: (id) => log.preload.push(id) });
  h.setCardsAllowed(true);
  return { h, ft, log, st: () => h.state };
}
attempt('2a: the tip shows at 150 ms of hover, not before', () => {
  const { h, ft, st } = hover();
  h.groupEnter('rail'); h.enter('fill', { card: true });
  ft.tick(149); const before = st();
  ft.tick(1); const at = st();
  return { ok: before === null && at && at.id === 'fill' && at.mode === 'tip', detail: { before, at } };
});
attempt('2b: the card shows at 700 ms of hover, in place of the tip', () => {
  const { h, ft, st } = hover();
  h.groupEnter('rail'); h.enter('fill', { card: true });
  ft.tick(699); const before = st();
  ft.tick(1); const at = st();
  return { ok: before?.mode === 'tip' && at?.mode === 'card' && at.id === 'fill', detail: { before, at } };
});
attempt("2c: the demo's request starts at 200 ms of hover", () => {
  const { h, ft, log } = hover();
  h.groupEnter('rail'); h.enter('fill', { card: true });
  ft.tick(199); const before = log.preload.length;
  ft.tick(1);
  return { ok: before === 0 && log.preload.join() === 'fill', detail: log };
});
attempt('2d: leaving the button closes the tip or card at once', () => {
  const { h, ft, st } = hover();
  h.groupEnter('rail'); h.enter('fill', { card: true }); ft.tick(800);
  h.leave('fill');
  return { ok: st() === null };
});
attempt("2e: once a card has shown, the next button's tip is at once and its card at 150 ms", () => {
  const { h, ft, st } = hover();
  h.groupEnter('rail'); h.enter('fill', { card: true }); ft.tick(800);
  h.leave('fill'); h.enter('line', { card: true });
  const tipNow = st();
  ft.tick(149); const before = st();
  ft.tick(1); const at = st();
  return { ok: tipNow?.id === 'line' && tipNow.mode === 'tip' && before?.mode === 'tip' && at?.mode === 'card' && at.id === 'line', detail: { tipNow, before, at } };
});
attempt('2f: the quick card lasts until the pointer has been out of the group for 500 ms', () => {
  const { h, ft, st } = hover();
  h.groupEnter('rail'); h.enter('fill', { card: true }); ft.tick(800);
  h.leave('fill'); h.groupLeave('rail'); ft.tick(499); h.groupEnter('rail'); h.enter('line', { card: true }); ft.tick(150);
  const stillQuick = st()?.mode === 'card';
  h.leave('line'); h.groupLeave('rail'); ft.tick(500); h.groupEnter('rail'); h.enter('rect', { card: true });
  const none = st(); ft.tick(150); const tip = st(); ft.tick(549); const notYet = st(); ft.tick(1); const card = st();
  return { ok: stillQuick && none === null && tip?.mode === 'tip' && notYet?.mode === 'tip' && card?.mode === 'card', detail: { stillQuick, none, tip, notYet, card } };
});
attempt('2g: Escape, a click, a key or a scroll closes it, and it stays closed on that button', () => {
  const { h, ft, st } = hover();
  h.groupEnter('rail'); h.enter('fill', { card: true }); ft.tick(800);
  h.dismiss(); const closed = st(); ft.tick(2000);
  return { ok: closed === null && st() === null };
});
attempt('2h: keyboard focus shows the tip and never the card; blur hides it', () => {
  const { h, ft, st } = hover();
  h.focus('fill'); ft.tick(150); const tip = st(); ft.tick(2000); const later = st();
  h.blur('fill');
  return { ok: tip?.mode === 'tip' && later?.mode === 'tip' && st() === null, detail: { tip, later } };
});
attempt('2i: cards off (the switch, or a coarse pointer): the tip stays, no card and no request', () => {
  const { h, ft, st, log } = hover();
  h.setCardsAllowed(false);
  h.groupEnter('rail'); h.enter('fill', { card: true }); ft.tick(2000);
  return { ok: st()?.mode === 'tip' && log.preload.length === 0, detail: { s: st(), log } };
});
attempt('2j: a button with no card (Undo, Redo) gets the tip only, and no request', () => {
  const { h, ft, st, log } = hover();
  h.groupEnter('rail'); h.enter('undo', { card: false }); ft.tick(2000);
  return { ok: st()?.mode === 'tip' && log.preload.length === 0 };
});
attempt('2k: turning cards off while one shows leaves the tip', () => {
  const { h, ft, st } = hover();
  h.groupEnter('rail'); h.enter('fill', { card: true }); ft.tick(800);
  h.setCardsAllowed(false);
  return { ok: st()?.mode === 'tip' && st().id === 'fill' };
});
attempt('2l: the constants are the spec\'s', () =>
  lib.TIP_MS === 150 && lib.CARD_MS === 700 && lib.NEXT_CARD_MS === 150 && lib.WARM_MS === 500 && lib.PRELOAD_MS === 200);

// ---------------------------------------------------------------------------
// 3. Placement: beside its own button, centred on it, clamped to the
//    viewport, and never over the button (or under the pointer on it).
attempt('3a: right of a rail button, centred, with the pointer at its middle', () => {
  const p = lib.placeFloat({ left: 4, top: 300, width: 32, height: 32 }, { width: 120, height: 24 }, { width: 1280, height: 800 }, 'right');
  return { ok: p.left === 4 + 32 + 8 && p.top === 300 + 16 - 12 && p.arrow === 12, detail: p };
});
attempt('3b: clamped at the bottom of the screen, the pointer still on the button', () => {
  const p = lib.placeFloat({ left: 4, top: 760, width: 32, height: 32 }, { width: 240, height: 220 }, { width: 1280, height: 800 }, 'right');
  return { ok: p.top + 220 <= 800 - 8 && p.top >= 8 && p.top + p.arrow === 776, detail: p };
});
attempt('3c: left of the panel for an IMAGE button, never over it', () => {
  const r = { left: 1012, top: 400, width: 256, height: 32 };
  const p = lib.placeFloat(r, { width: 240, height: 200 }, { width: 1280, height: 800 }, 'left');
  return { ok: p.left + 240 <= r.left - 8 + 0.001 && p.side === 'left', detail: p };
});
attempt('3d: never over its button, whatever the screen', () => {
  for (const vw of [800, 1024, 1280]) for (const top of [0, 50, 400, 780]) {
    const r = { left: 4, top, width: 32, height: 32 };
    const p = lib.placeFloat(r, { width: 240, height: 220 }, { width: vw, height: 820 }, 'right');
    if (p.left < r.left + r.width) return { ok: false, detail: { vw, top, p } };
  }
  return true;
});

// ---------------------------------------------------------------------------
// 4. The panel's demo scales by whole pixels only: 192, then 96.
attempt('4a: whole-pixel sizes only', () =>
  lib.demoScale(400) === 192 && lib.demoScale(192) === 192 && lib.demoScale(191) === 96 && lib.demoScale(96) === 96 && lib.demoScale(40) === 96);
attempt('4b: a strip of N frames is N times 192 wide', () => lib.demoFrames(192 * 30) === 30 && lib.demoFrames(192 * 24) === 24);

// ---------------------------------------------------------------------------
// 5. The off switch is remembered on the device, and storage that fails
//    leaves it on (section 7). The IMAGE lines start open the first time on a
//    touch device only.
function store(init = {}, broken = false) {
  const m = new Map(Object.entries(init));
  return {
    m,
    getItem: (k) => { if (broken) throw new Error('off'); return m.has(k) ? m.get(k) : null; },
    setItem: (k, v) => { if (broken) throw new Error('off'); m.set(k, String(v)); },
  };
}
attempt('5a: on by default; off once switched off; the key is sb-editor-cards', () => {
  const s = store();
  const first = lib.readCardsOn(s);
  lib.writeCardsOn(false, s);
  return { ok: lib.CARDS_KEY === 'sb-editor-cards' && first === true && lib.readCardsOn(s) === false && s.m.get('sb-editor-cards') === '0', detail: [...s.m] };
});
attempt('5b: storage that throws: on, and nothing thrown', () => {
  const s = store({}, true);
  lib.writeCardsOn(false, s);
  return lib.readCardsOn(s) === true && lib.readCardsOn(null) === true;
});
attempt('5c: IMAGE lines: closed on a fine pointer; open the first time on touch, then closed', () => {
  const s = store();
  const fine = lib.imageLinesStartOpen(false, s);
  const t1 = lib.imageLinesStartOpen(true, s);
  const t2 = lib.imageLinesStartOpen(true, s);
  return { ok: fine === false && t1 === true && t2 === false, detail: { fine, t1, t2 } };
});

// ---------------------------------------------------------------------------
// 6. The demos: one per row that has one, lossless WebP, 192 by 144 a frame,
//    2 to 3 s at 12 frames a second, 40 KB each and 600 KB for the set; and
//    the script that makes them is in the repo.
const DEMO_IDS = ['pencil', 'eraser', 'eyedropper', 'fill', 'select', 'line', 'rect', 'erasearea', 'magicfix',
  'mirror', 'showleftover', 'onion', 'revert', 'flip', 'replace', 'remap', 'cleanleftover'];
// White edge's two demos went with its buttons (DESIGN's ticket leftover-on-open, draft 6, section 7).
// A demo's address carries the first 8 hex digits of its file's sha256
// (HQ 2026-12-20-082), so a remade strip reaches browsers at once instead of
// after the 4 hours they may keep the old one.
const sha8 = (id) => {
  const f = path.join(ROOT, 'public', 'editor-demos', `${id}.webp`);
  return fs.existsSync(f) ? createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 8) : null;
};
attempt('6a: the 17 demos named in the lib, Undo and Redo none, each address versioned by its file', () => {
  const wrong = DEMO_IDS.filter((id) => lib.demoSrc?.(id) !== `/editor-demos/${id}.webp?v=${sha8(id)}`);
  return {
    ok: JSON.stringify([...(lib.DEMO_IDS ?? [])].sort()) === JSON.stringify([...DEMO_IDS].sort()) && wrong.length === 0,
    detail: wrong.map((id) => [id, lib.demoSrc?.(id) ?? null]).slice(0, 4),
  };
});
function webpInfo(buf) {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') return null;
  let off = 12; const chunks = [];
  while (off + 8 <= buf.length) {
    const tag = buf.toString('ascii', off, off + 4); const size = buf.readUInt32LE(off + 4);
    chunks.push({ tag, off, size }); off += 8 + size + (size & 1);
  }
  const l = chunks.find((c) => c.tag === 'VP8L');
  if (!l) return { chunks: chunks.map((c) => c.tag), lossless: false };
  const b = buf.subarray(l.off + 8);
  if (b[0] !== 0x2f) return { chunks: chunks.map((c) => c.tag), lossless: false };
  const bits = b[1] | (b[2] << 8) | (b[3] << 16) | (b[4] << 24);
  return { chunks: chunks.map((c) => c.tag), lossless: true, width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1, animated: chunks.some((c) => c.tag === 'ANIM' || c.tag === 'ANMF') };
}
let total = 0;
for (const id of DEMO_IDS) {
  attempt(`6b ${id}: lossless, 192 by 144 a frame, 24 to 36 frames, within 40 KB`, () => {
    const f = path.join(ROOT, 'public', 'editor-demos', `${id}.webp`);
    if (!fs.existsSync(f)) return { ok: false, detail: 'missing' };
    const buf = fs.readFileSync(f); total += buf.length;
    const i = webpInfo(buf);
    const frames = i && i.width / 192;
    return { ok: !!i && i.lossless && !i.animated && i.height === 144 && Number.isInteger(frames) && frames >= 24 && frames <= 36 && buf.length <= 40 * 1024, detail: { ...i, bytes: buf.length } };
  });
}
attempt('6c: the set within 600 KB', () => ({ ok: total > 0 && total <= 600 * 1024, detail: total }));
attempt('6d: nothing else in public/editor-demos', () => {
  const dir = path.join(ROOT, 'public', 'editor-demos');
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [];
  return { ok: JSON.stringify(files) === JSON.stringify(DEMO_IDS.map((id) => `${id}.webp`).sort()), detail: files };
});
attempt('6e: the demo script is in the repo, drives the editor and uses our own sample only', () => {
  const s = read('scripts/editor-demos/make-demos.mjs');
  return /hero-wizard-walk\.png/.test(s) && /clock/.test(s) && /lossless/.test(s) && /chromium/.test(s);
});

// 6f. No demo jumps (HQ 2026-12-16-042: the live Magic fix demo jumped out
//     of frame and back). Between two frames in a row, no move of the whole
//     picture may explain the change better than the tool's own edit does:
//     where much of a frame changes, every shift up to 64 px each way is
//     tried, and a shift that leaves half the change or less, and little of
//     it, is a jump. The demos are decoded with sharp, installed with Next.
let sharp = null;
try { sharp = createRequire(import.meta.url)('sharp'); } catch { /* reported by 6f */ }
const FW = 192; const FH = 144;
function changed(a, b, dx, dy) {
  let n = 0; let d = 0;
  for (let y = 0; y < FH; y += 3) {
    const ya = y - dy; if (ya < 0 || ya >= FH) continue;
    for (let x = 0; x < FW; x += 3) {
      const xa = x - dx; if (xa < 0 || xa >= FW) continue;
      const i = (y * FW + x) * 4; const j = (ya * FW + xa) * 4;
      n++;
      if (Math.abs(b[i] - a[j]) + Math.abs(b[i + 1] - a[j + 1]) + Math.abs(b[i + 2] - a[j + 2]) > 48) d++;
    }
  }
  return n ? d / n : 1;
}
function demoJump(frames) {
  for (let f = 1; f < frames.length; f++) {
    const still = changed(frames[f - 1], frames[f], 0, 0);
    if (still < 0.08) continue;
    let best = { left: 1, dx: 0, dy: 0 };
    for (let dy = -64; dy <= 64; dy++) for (let dx = -64; dx <= 64; dx++) {
      if (!dx && !dy) continue;
      const left = changed(frames[f - 1], frames[f], dx, dy);
      if (left < best.left) best = { left, dx, dy };
    }
    if (best.left <= still / 2 && best.left < 0.08) return { frame: f, still: +still.toFixed(3), ...best, left: +best.left.toFixed(3) };
  }
  return null;
}
const jumps = {};
if (sharp) {
  for (const id of DEMO_IDS) {
    const f = path.join(ROOT, 'public', 'editor-demos', `${id}.webp`);
    if (!fs.existsSync(f)) { jumps[id] = 'missing'; continue; }
    const { data, info } = await sharp(f).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const frames = [];
    for (let k = 0; k < info.width / FW; k++) {
      const fr = new Uint8Array(FW * FH * 4);
      for (let y = 0; y < FH; y++) fr.set(data.subarray((y * info.width + k * FW) * 4, (y * info.width + k * FW + FW) * 4), y * FW * 4);
      frames.push(fr);
    }
    jumps[id] = demoJump(frames);
  }
}
for (const id of DEMO_IDS) {
  attempt(`6f ${id}: the picture never jumps between frames (HQ -042)`, () => ({ ok: !!sharp && jumps[id] === null, detail: sharp ? jumps[id] : 'sharp did not load' }));
}

// ---------------------------------------------------------------------------
// 7. The editor's wiring (read from the source; the browser checks the rest).
const body = read('src/components/sprites/PixelEditorBody.tsx');
const cardsUi = read('src/components/sprites/EditorToolCards.tsx');
attempt("7a: the editor's own heading is an h1 on the page, h2 in the dialog (AUDIT -046 L1)", () =>
  /layout === 'page' \? 'h1' : 'h2'/.test(body) && !/<h2 className="flex-1 min-w-0 truncate/.test(body));
attempt("7b: \"Pixel Editor\" is read on a phone too, not display:none", () =>
  /<span className="sr-only md:not-sr-only">Pixel Editor<\/span>/.test(body));
attempt('7b2: the heading\'s name and size are apart in its text, not just by a margin (AUDIT r1 L2)', () =>
  // On the page the size shows on a phone too, with the frame count (DESIGN design/editor-panel.md).
  /<span className="sr-only md:not-sr-only">Pixel Editor<\/span>\{' '\}\s*<span className=\{`\$\{layout === 'page' \? '' : 'sr-only md:not-sr-only '\}text-text-muted/.test(body));
attempt('7c: the rail and the IMAGE buttons have no native title any more', () => {
  const rail = body.slice(body.indexOf('aria-label="Tools"'), body.indexOf('aria-label="Tools"', body.indexOf('aria-label="Tools"') + 20));
  // The Image group became Fix and check, Recolor and Image (DESIGN design/editor-panel.md).
  const image = body.slice(body.indexOf("{panelSection('fix'"), body.indexOf('Onion skin settings'));
  return { ok: rail.length > 100 && image.length > 100 && !/\stitle=/.test(rail) && !/\stitle=/.test(image), detail: { railTitle: /\stitle=/.test(rail), imageTitle: /\stitle=/.test(image) } };
});
attempt('7d: the card is a tooltip that never takes the pointer or the focus', () =>
  /role="tooltip"/.test(cardsUi) && /pointer-events-none/.test(cardsUi) && !/tabIndex=\{0\}/.test(cardsUi) && /aria-describedby/.test(body + cardsUi));
attempt('7e: the demo is a plain img, async, pixelated, on a checkerboard', () =>
  /<img/.test(cardsUi) && /decoding="async"/.test(cardsUi) && /pixelated/.test(cardsUi) && /CHECKER|checker/i.test(cardsUi));
// Since DESIGN 2026-12-29-174, 1 (HQ -177) the switch is in the header's "?"
// menu, checked when on; on a touch screen the "?" is a link to the help page.
attempt('7f: the off switch is the header\'s "?" menu\'s checked item, on fine pointers only', () => {
  const help = read('src/components/sprites/EditorHelpMenu.tsx');
  return /role="menuitemcheckbox" aria-checked=\{cardsOn\}[^>]*onClick=\{\(\) => \{ onCardsChange\(!cardsOn\); close\(true\); \}\}[\s\S]{0,200}\{CARDS_SWITCH_LABEL\}/.test(help)
    && /if \(coarse\) \{\s*return \(\s*<a href=\{HELP_MENU\.href\} target="_blank"/.test(help)
    && /<EditorHelpMenu coarse=\{coarse\} onKeys=\{openKeys\} cardsOn=\{cardsOn\} onCardsChange=\{changeCardsOn\}/.test(body) && !/\{CARDS_SWITCH_LABEL\}/.test(body);
});
attempt('7h: in the card the greyed sentence is its own line, in the same 11 px (DESIGN -018)', () =>
  /info\.greyed && \(\s*<p className="[^"]*text-\[11px\][^"]*">\{info\.greyed\}<\/p>/.test(cardsUi));
attempt('7i: More tools is back to icon and name: no line row (DESIGN -018)', () => {
  const more = body.slice(body.indexOf('<EditorSheet open={moreOpen}'), body.indexOf('{mirrorOptions}', body.indexOf('<EditorSheet open={moreOpen}')));
  return more.length > 100 && !/truncate text-\[11px\]/.test(more) && !/CARD_WORDS\[id\]/.test(more);
});
attempt('7j: a pressable demo box is a button with its name, reachable by keyboard (DESIGN -018)', () =>
  /role=\{pressable \? 'button' : undefined\}/.test(cardsUi) && /aria-label=\{pressable \? demoLabel\(name\) : undefined\}/.test(cardsUi)
  && /tabIndex=\{pressable \? 0 : undefined\}/.test(cardsUi) && /e\.key === 'Enter' \|\| e\.key === ' '/.test(cardsUi));
attempt('7k: Enter and Space on the box replay it and stop the key from scrolling the page (AUDIT r2 N1)', () =>
  /if \(e\.key === 'Enter' \|\| e\.key === ' '\) \{\s*e\.preventDefault\(\);\s*replay\(\);\s*\}/.test(cardsUi));
// Since DESIGN 2026-12-29-165, 1 (HQ -168) the side panel shows no demo: it
// plays only in the rail's hover card, and on a phone in the tool's sheet.
attempt('7l: the sheets\' box takes the tool\'s own name, not its id (AUDIT r2 N1); the side panel has no box of its own', () => {
  const sheet = /<EditorToolDemo key=\{id\} id=\{id\} name=\{toolDef\(id\)\?\.label \?\? id\}/.test(body);
  const boxes = (body.match(/<EditorToolDemo\b/g) || []).length;
  return { ok: sheet && boxes === 1 && !/panelDemoWidth/.test(body), detail: { sheet, boxes } };
});
// ---------------------------------------------------------------------------
// 8. REV-L1 (REV 2026-12-15-053, placed by HQ 2026-12-20-082): the Escape
//    that closes a tip or card stops there. In the frame editor it closed
//    the card and the editor too; on /editor it also ended a selection. Any
//    other key still closes the tip or card and goes on to do its own work.
//    An Escape held down after it closed one keeps stopping as it repeats,
//    until a new key is pressed.
const step = (key, repeat, shown, held) => (typeof lib.keyOnShown === 'function' ? lib.keyOnShown(key, repeat, shown, held) : null);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
attempt('8a: Escape with a tip or card showing closes it and stops', () =>
  same(step('Escape', false, true, false), { stop: true, close: true, held: true }));
attempt('8b: Escape with nothing showing goes on (closes the dialog, ends a selection)', () =>
  same(step('Escape', false, false, false), { stop: false, close: false, held: false }));
attempt('8c: another key closes the tip or card and goes on to do its work', () =>
  same(step('e', false, true, false), { stop: false, close: true, held: false })
  && same(step('Enter', false, true, false), { stop: false, close: true, held: false }));
attempt('8d: the held Escape keeps stopping as it repeats, nothing showing', () =>
  same(step('Escape', true, false, true), { stop: true, close: false, held: true }));
attempt('8e: a new press of Escape after that goes on', () =>
  same(step('Escape', false, false, true), { stop: false, close: false, held: false }));
attempt('8f: a repeat of an Escape that closed nothing goes on', () =>
  same(step('Escape', true, false, false), { stop: false, close: false, held: false }));
attempt('8g: another key ends the hold', () =>
  same(step('a', false, false, true), { stop: false, close: false, held: false })
  && same(step('a', true, false, true), { stop: false, close: false, held: false }));
attempt('8h: the key listener is added once, as the editor mounts, ahead of the editor\'s own, on the window\'s capture phase', () => {
  const hook = cardsUi.slice(cardsUi.indexOf('export function useToolCards'), cardsUi.indexOf('export interface FloatInfo'));
  const keyFx = /useEffect\(\(\) => \{\s*const onKey = \(e: KeyboardEvent\) => \{[\s\S]*?keyOnShown\(e\.key, e\.repeat,[\s\S]*?window\.addEventListener\('keydown', onKey, true\);\s*return \(\) => window\.removeEventListener\('keydown', onKey, true\);\s*\}, \[ctl\]\);/.exec(hook);
  const stops = !!keyFx && /e\.preventDefault\(\);\s*e\.stopImmediatePropagation\(\);/.test(keyFx[0]);
  const call = body.indexOf('useToolCards(');
  const firstKeys = body.indexOf("addEventListener('keydown'");
  return { ok: !!keyFx && stops && call > 0 && call < firstKeys, detail: { keyFx: !!keyFx, stops, callBeforeEditorKeys: call > 0 && call < firstKeys } };
});
attempt('8m: the listener does what keyOnShown says: keeps the hold, and closes the tip or card on close (AUDIT 2026-12-20-086 L1)', () => {
  const hook = cardsUi.slice(cardsUi.indexOf('export function useToolCards'), cardsUi.indexOf('export interface FloatInfo'));
  const fx = /const onKey = \(e: KeyboardEvent\) => \{[\s\S]*?\n {4}\};/.exec(hook);
  const src = fx ? fx[0] : '';
  const held = /const next = keyOnShown\(e\.key, e\.repeat, !!ctlRef\.current\?\.state, heldRef\.current\);\s*heldRef\.current = next\.held;/.test(src);
  const closes = /\n {6}if \(next\.close\) ctl\(\)\.dismiss\(\);\n/.test(src);
  const stopOnly = /\n {6}if \(next\.stop\) \{\s*e\.preventDefault\(\);\s*e\.stopImmediatePropagation\(\);\s*\}\n/.test(src);
  return { ok: held && closes && stopOnly, detail: { found: !!fx, held, closes, stopOnly } };
});
attempt('8i: the pointer, scroll and wheel still close it; no second key listener', () => {
  const hook = cardsUi.slice(cardsUi.indexOf('export function useToolCards'), cardsUi.indexOf('export interface FloatInfo'));
  const keys = (hook.match(/addEventListener\('keydown'/g) || []).length;
  return { ok: keys === 1 && /addEventListener\('pointerdown', close, true\)/.test(hook) && /addEventListener\('scroll', close, true\)/.test(hook) && /addEventListener\('wheel', close, opts\)/.test(hook), detail: { keys } };
});

// 8j to 8l. The demo versions: made by the demo script into their own file,
// one per demo, each equal to the file's own sha256 and to demos.json.
const VERS = 'src/lib/editorDemoVersions.ts';
attempt('8j: the demo script writes the versions file', () => {
  const s = read('scripts/editor-demos/make-demos.mjs');
  return /editorDemoVersions\.ts/.test(s) && /file_sha256\.slice\(0, 8\)/.test(s);
});
attempt('8k: one version per demo, each the first 8 hex digits of its file and of demos.json', () => {
  const text = read(VERS);
  const got = Object.fromEntries([...text.matchAll(/^\s+(\w+): '([0-9a-f]{8})',$/gm)].map((m) => [m[1], m[2]]));
  const manifest = has('scripts/editor-demos/demos.json') ? JSON.parse(read('scripts/editor-demos/demos.json')) : {};
  const wrong = DEMO_IDS.filter((id) => got[id] !== sha8(id) || manifest[id]?.file_sha256?.slice(0, 8) !== got[id]);
  return { ok: text.length > 0 && same(Object.keys(got).sort(), [...DEMO_IDS].sort()) && wrong.length === 0, detail: { keys: Object.keys(got).length, wrong } };
});
attempt('8l: no em dash in the versions file or the lib', () => {
  const dash = String.fromCharCode(0x2014);
  return has(VERS) && !read(VERS).includes(dash) && !read(LIB).includes(dash) && !cardsUi.includes(dash);
});

attempt('7g: none of the four held files is touched by the cards', () =>
  ['src/components/sprites/AnimateForm.tsx', 'src/components/sprites/GenerationForm.tsx', 'src/app/generate/page.tsx', 'src/app/buy-tokens/page.tsx']
    .every((f) => !read(f).includes('editorToolCards') && !read(f).includes('EditorToolCards')));

console.log(`\n${failed === 0 ? 'all passed' : `${failed} failed`}`);
process.exit(failed === 0 ? 0 : 1);
