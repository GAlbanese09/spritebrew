// scripts/editor-demos/make-demos.mjs
//
// Makes the editor's tool demos (DESIGN's spec
// design/tickets/editor-tool-cards.md, section 5): one short clip per tool
// card, made by driving our own editor in a headless browser on our own
// sample sprite, public/hero-wizard-walk.png. No customer art, ever.
//
// For each demo it opens /editor on one frame of the sample (with a few
// specks or an outline added where the tool needs them), sets the zoom to
// 400% (4 screen px per art pixel), then steps the page's clock one frame at
// a time at 12 frames a second, acting through the mouse and the keyboard as
// a person would, and takes each frame as a still of the canvas region only.
// A pointer is drawn onto each frame where the mouse is; nothing else is
// added but the eyedropper's color chip. The frames are joined side by side
// into one lossless WebP, public/editor-demos/{id}.webp, 192 px a frame by
// 144 high, and their sha256 goes to scripts/editor-demos/demos.json, so a
// second run can show it made the same frames. The first 8 hex digits of
// each file's sha256 go to src/lib/editorDemoVersions.ts, the ?v= on the
// demo's address (HQ 2026-12-20-082), so a remade strip reaches browsers at
// once instead of after the 4 hours they may keep the old one.
//
// Usage: start the app (`npm run dev`), then from the repo root
//   node scripts/editor-demos/make-demos.mjs [--base http://localhost:3000] [--only fill,line] [--check]
// --check makes the frames again and compares them with demos.json, writing
// nothing. Needs Playwright and its Chromium (`npm i --no-save playwright`,
// `npx playwright install chromium`) and sharp (installed with Next).

import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const sharp = require('sharp');

const ROOT = process.cwd();
const args = process.argv.slice(2);
const arg = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : dflt;
};
const BASE = arg('base', 'http://localhost:3000');
const ONLY = arg('only', '') ? arg('only', '').split(',') : null;
const CHECK = args.includes('--check');
const FRAMES_DIR = arg('frames', null);

const SAMPLE = path.join(ROOT, 'public', 'hero-wizard-walk.png');
const OUT_DIR = path.join(ROOT, 'public', 'editor-demos');
const MANIFEST = path.join(ROOT, 'scripts', 'editor-demos', 'demos.json');
const VERSIONS = path.join(ROOT, 'src', 'lib', 'editorDemoVersions.ts');

const W = 192; // a frame's width, screen px
const H = 144;
const ZOOM = 4; // screen px per art pixel (the editor's 400%, key 3)
const FPS = 12;
const TICK = 1000 / FPS;
const VIEW = { width: 1280, height: 800 };
const START = new Date('2026-12-15T12:00:00Z');

// ---- The picture: frame 1 of the sample, 64 by 64 ----

async function sampleFrame() {
  const { data } = await sharp(SAMPLE).extract({ left: 0, top: 0, width: 64, height: 64 }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return new Uint8ClampedArray(data);
}
const px = (buf, x, y) => buf.subarray((y * 64 + x) * 4, (y * 64 + x) * 4 + 4);
const opaque = (buf, x, y) => x >= 0 && y >= 0 && x < 64 && y < 64 && px(buf, x, y)[3] > 0;
function put(buf, x, y, rgba) {
  if (x < 0 || y < 0 || x >= 64 || y >= 64) return;
  px(buf, x, y).set(rgba);
}
/** The see-through pixels that touch the art, side or corner. */
function rim(buf) {
  const out = [];
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    if (opaque(buf, x, y)) continue;
    let touch = false;
    for (let dy = -1; dy <= 1 && !touch; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && opaque(buf, x + dx, y + dy)) { touch = true; break; }
    if (touch) out.push([x, y]);
  }
  return out;
}
const MAGENTA = [255, 0, 255, 255];
const WHITE = [255, 255, 255, 255];
const GREY = [200, 200, 196, 255];

/** The sample with what a demo needs added: leftover background (magenta
 *  specks touching the art), a white outline, or loose specks. */
async function picture(kind) {
  const buf = await sampleFrame();
  if (kind === 'leftover') {
    // Every third pixel round the art.
    rim(buf).forEach(([x, y], i) => { if (i % 3 === 0) put(buf, x, y, MAGENTA); });
  } else if (kind === 'outline') {
    for (const [x, y] of rim(buf)) put(buf, x, y, WHITE);
  } else if (kind === 'speck') {
    put(buf, 50, 54, GREY); put(buf, 51, 54, GREY); put(buf, 50, 55, GREY); put(buf, 51, 55, GREY);
  } else if (kind === 'specks') {
    put(buf, 40, 4, GREY); put(buf, 46, 6, GREY);
  }
  return sharp(Buffer.from(buf.buffer), { raw: { width: 64, height: 64, channels: 4 } }).png().toBuffer();
}

// ---- The pointer, drawn at screen size, its tip at the mouse ----

const ARROW = [
  'X..........',
  'XX.........',
  'XWX........',
  'XWWX.......',
  'XWWWX......',
  'XWWWWX.....',
  'XWWWWWX....',
  'XWWWWWWX...',
  'XWWWWWWWX..',
  'XWWWWWWWWX.',
  'XWWWWWXXXXX',
  'XWWXWWX....',
  'XWX.XWWX...',
  'XX..XWWX...',
  'X....XWWX..',
  '.....XWWX..',
  '......XX...',
];
function drawPointer(rgba, fx, fy) {
  ARROW.forEach((row, dy) => [...row].forEach((c, dx) => {
    if (c === '.') return;
    const x = Math.round(fx) + dx; const y = Math.round(fy) + dy;
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    rgba.set(c === 'X' ? [17, 17, 17, 255] : [250, 250, 250, 255], (y * W + x) * 4);
  }));
}
/** The eyedropper's color chip, bottom right: the color it will draw with. */
function drawChip(rgba, hex) {
  const n = parseInt(hex.slice(1), 16);
  const fill = [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255];
  for (let y = H - 22; y < H - 4; y++) for (let x = W - 22; x < W - 4; x++) {
    const edge = y === H - 22 || y === H - 5 || x === W - 22 || x === W - 5;
    rgba.set(edge ? [250, 250, 250, 255] : fill, (y * W + x) * 4);
  }
}

// ---- One demo ----

// A palette of our own for Remap colors' demo, saved in the browser as a
// person's would be.
const DEMO_PALETTE = { v: 1, palettes: [{ id: 'demo-dusk', name: 'Dusk', colors: ['#1b1428', '#3b2a4f', '#6b3d5c', '#a8505a', '#d98c5f', '#f2d28b', '#f5eee0', '#4f7a6b'] }] };

const EDITOR_CANVAS = 'canvas.block.relative:not([aria-hidden])';

/** Opens the editor on the demo's picture (or, for Onion skin, on the sample's
 *  Walk frames from Upload), at 400%, and returns where its canvas is. */
async function open(page, demo) {
  if (demo.open === 'frames') {
    await page.goto(`${BASE}/upload`, { waitUntil: 'load' });
    await page.getByRole('button', { name: 'Try with a sample' }).click({ timeout: 60000 });
    await page.getByRole('button', { name: 'Edit frame 1', exact: true }).click({ timeout: 60000 });
    await page.waitForSelector(`[role="dialog"] ${EDITOR_CANVAS}`, { timeout: 60000 });
  } else {
    await page.goto(`${BASE}/editor`, { waitUntil: 'load' });
    await page.waitForSelector('input[type="file"]', { state: 'attached', timeout: 60000 });
    await page.setInputFiles('input[type="file"]', { name: `${demo.id}.png`, mimeType: 'image/png', buffer: await picture(demo.picture) });
    await page.waitForSelector('aside[aria-label="Tools"] button[aria-label="Pencil"]', { timeout: 60000 });
  }
  // Line and Rectangle's size readout is words by the pointer: hidden, so
  // the picture holds no words (DESIGN's spec, section 5).
  await page.addStyleTag({ content: '[data-shape-readout] { visibility: hidden !important; }' });
  await page.clock.runFor(500);
  await page.keyboard.press('3');
  await page.clock.runFor(1500);
  const canvas = page.locator(EDITOR_CANVAS).last();
  const box = await canvas.boundingBox();
  if (!box) throw new Error('no canvas');
  return box;
}

async function record(browser, demo) {
  const context = await browser.newContext({ viewport: VIEW, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
  // Tool cards off for the run, so no tip or card covers anything; and the
  // demo palette, for Remap colors.
  await context.addInitScript((pal) => {
    try {
      localStorage.setItem('sb-editor-cards', '0');
      localStorage.setItem('spritebrew_palettes', JSON.stringify(pal));
    } catch { /* not kept */ }
  }, DEMO_PALETTE);
  const page = await context.newPage();
  await page.clock.install({ time: START });
  const ctx = { page, mouseArt: null };
  const place = (box) => {
    ctx.box = box;
    ctx.clip = { x: Math.round(box.x + demo.at[0] * ZOOM), y: Math.round(box.y + demo.at[1] * ZOOM), width: W, height: H };
    ctx.art = (x, y) => ({ x: box.x + (x + 0.5) * ZOOM, y: box.y + (y + 0.5) * ZOOM });
  };
  place(await open(page, demo));
  if (demo.setup) await demo.setup(ctx);
  // Long enough for any first-time note to go. A tool's own bar can move the
  // view as it opens, so the window is measured again after.
  await page.clock.runFor(6000);
  const after = await page.locator(EDITOR_CANVAS).last().boundingBox();
  if (!after) throw new Error(`${demo.id}: no canvas after setup`);
  place(after);
  const first = ctx.box;
  await page.clock.pauseAt(new Date(START.getTime() + 600000));
  const frames = [];
  const moves = [];
  for (let f = 0; f < demo.frames; f++) {
    for (const step of demo.steps.filter((s) => s.at === f)) await step.do(ctx);
    await page.clock.runFor(TICK);
    // The editor can move the canvas mid-demo: Magic fix's bar shortens the
    // canvas view so it never covers the picture, and the canvas centres
    // again in what is left. The window follows the canvas, measured every
    // frame, so the picture stays put in the demo (HQ 2026-12-16-042).
    const now = await page.locator(EDITOR_CANVAS).last().boundingBox();
    if (!now || now.width !== first.width || now.height !== first.height) throw new Error(`${demo.id}: frame ${f}: the canvas changed size`);
    if (now.x !== ctx.box.x || now.y !== ctx.box.y) {
      moves.push(`frame ${f}: ${Math.round(now.x - ctx.box.x)},${Math.round(now.y - ctx.box.y)}`);
      place(now);
    }
    // CSS animations (the selection's marching ants) run on the browser's own
    // clock, not the page's: stilled, so a second run makes the same frames.
    const { clip } = ctx;
    const shot = await page.screenshot({ clip, animations: 'disabled', caret: 'hide' });
    const { data } = await sharp(shot).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const rgba = new Uint8ClampedArray(data);
    if (demo.chip) drawChip(rgba, await page.inputValue('aside[data-card-side] input[type="color"]'));
    // The pointer is drawn where it last went on the picture, so it moves
    // with the picture if the canvas does.
    if (ctx.mouseArt) {
      const p = ctx.art(...ctx.mouseArt);
      drawPointer(rgba, p.x - clip.x, p.y - clip.y);
    }
    frames.push(rgba);
  }
  if (moves.length) console.log(`${demo.id}: the canvas moved, and the window with it, at ${moves.join('; ')}`);
  await context.close();
  return frames;
}

// Mouse helpers: every move goes through page.mouse, so the editor sees real
// pointer events; the pointer drawn on the frame follows it.
function to(x, y) {
  return { do: async (c) => { const p = c.art(x, y); c.mouseArt = [x, y]; await c.page.mouse.move(p.x, p.y); } };
}
function down() { return { do: async (c) => { await c.page.mouse.down(); } }; }
function up() { return { do: async (c) => { await c.page.mouse.up(); } }; }
function key(k) { return { do: async (c) => { await c.page.keyboard.press(k); } }; }
/** A press on a control off the picture, through the DOM, so the pointer
 *  drawn on the picture stays where it is. */
function press(selector, text) {
  return {
    do: async (c) => {
      await c.page.evaluate(([s, t]) => {
        const all = [...document.querySelectorAll(s)];
        const b = t ? all.find((e) => e.textContent.trim() === t) : all[0];
        if (!b) throw new Error(`no ${s} ${t ?? ''}`);
        b.click();
      }, [selector, text ?? null]);
    },
  };
}
/** Sets a field off the picture (a color, a range) as a person would. */
function set(selector, value) {
  return { do: async (c) => { await c.page.locator(selector).first().fill(value); } };
}
/** One point a frame along a path, from frame `from`. */
function walk(from, pts) {
  return pts.map(([x, y], i) => ({ at: from + i, ...to(x, y) }));
}
/** Points on a straight line, both ends included. */
function line(x0, y0, x1, y1, n) {
  return Array.from({ length: n }, (_, i) => [Math.round(x0 + ((x1 - x0) * i) / (n - 1)), Math.round(y0 + ((y1 - y0) * i) / (n - 1))]);
}
/** Points round an ellipse, closed. */
function loop(cx, cy, rx, ry, n) {
  return Array.from({ length: n + 1 }, (_, i) => [Math.round(cx + rx * Math.cos((2 * Math.PI * i) / n)), Math.round(cy + ry * Math.sin((2 * Math.PI * i) / n))]);
}
const at = (f, step) => ({ at: f, ...step });
const run = async (c, ...steps) => { for (const s of steps) await s.do(c); };

const TOOL_PANEL = 'aside[data-card-side] [role="group"][aria-label="Tool"]';
const COLOR = 'aside[data-card-side] input[type="color"]';
const RAIL = (name) => `aside[aria-label="Tools"] button[aria-label="${name}"]`;
const IMAGE = (name) => `aside[data-card-side] [role="group"][aria-label="Image"] button[aria-label="${name}"]`;

// ---- The demos (section 6's last column) ----
// `at` is the window's top left in the picture's art pixels: 48 by 36 of
// them, at 4 screen px each, make the 192 by 144 frame.

const DEMOS = [
  {
    id: 'pencil', at: [8, 22], frames: 30,
    setup: async (c) => { await c.page.keyboard.press('b'); },
    steps: [at(0, to(16, 54)), at(5, to(18, 46)), at(6, down()), ...walk(7, line(19, 46, 34, 46, 8)), at(15, up()), at(16, to(37, 51))],
  },
  {
    id: 'eraser', at: [12, 6], frames: 30,
    // Brush size 2, so the gap shows.
    setup: async (c) => { await c.page.keyboard.press('e'); await c.page.keyboard.press(']'); },
    steps: [at(0, to(56, 36)), at(4, to(41, 27)), at(5, down()), ...walk(6, line(42, 27, 51, 27, 6)), at(12, up()), at(13, to(54, 33))],
  },
  {
    id: 'eyedropper', at: [8, 2], frames: 30, chip: true,
    setup: async (c) => { await c.page.keyboard.press('i'); },
    steps: [at(0, to(44, 32)), ...walk(3, line(42, 29, 29, 11, 7)), at(11, down()), at(12, up())],
  },
  {
    id: 'fill', at: [8, 20], frames: 30,
    setup: async (c) => {
      await c.page.keyboard.press('g');
      await run(c, set(`${TOOL_PANEL} input[type="range"]`, '64'), set(COLOR, '#3f9d5a'));
    },
    steps: [at(0, to(46, 52)), ...walk(3, line(44, 50, 22, 35, 6)), at(10, down()), at(11, up()), at(14, to(26, 41))],
  },
  {
    id: 'select', at: [12, 2], frames: 36,
    setup: async (c) => { await c.page.keyboard.press('m'); },
    steps: [
      at(0, to(42, 26)), at(3, to(45, 7)), at(4, down()), ...walk(5, line(47, 9, 57, 21, 5)), at(10, up()),
      at(13, to(51, 14)), at(14, down()), ...walk(15, line(50, 15, 44, 20, 5)), at(20, up()), at(24, key('Enter')), at(25, to(38, 28)),
    ],
  },
  {
    id: 'line', at: [10, 10], frames: 30,
    setup: async (c) => { await c.page.keyboard.press('l'); },
    steps: [at(0, to(14, 42)), at(3, to(14, 42)), at(4, down()), ...walk(5, line(16, 40, 46, 16, 9)), at(14, up()), at(15, to(50, 20))],
  },
  {
    id: 'rect', at: [8, 22], frames: 36,
    setup: async (c) => { await c.page.keyboard.press('u'); },
    steps: [
      at(0, to(12, 26)), at(2, down()), ...walk(3, line(14, 28, 26, 38, 5)), at(8, up()),
      at(11, press(`${TOOL_PANEL} label`, 'Filled')),
      at(12, to(32, 42)), at(14, down()), ...walk(15, line(34, 44, 46, 54, 5)), at(20, up()), at(21, to(49, 57)),
    ],
  },
  {
    id: 'erasearea', at: [10, 24], frames: 30, picture: 'speck',
    setup: async (c) => { await run(c, press(RAIL('Erase area'))); },
    steps: [at(0, to(30, 52)), ...walk(3, line(34, 53, 50, 54, 5)), at(10, down()), at(11, up()), at(14, to(54, 56))],
  },
  {
    id: 'magicfix', at: [12, 0], frames: 36, picture: 'specks',
    setup: async (c) => { await c.page.keyboard.press('w'); },
    steps: [
      // The drag starts where the loop's first point is, so the loop is one
      // clean oval with no line across it; the specks show marked for half a
      // second before Fix, then the clean picture holds (HQ 2026-12-16-042).
      at(0, to(57, 9)), at(3, to(51, 5)), at(4, down()), ...walk(5, loop(43, 5, 8, 4, 14)), at(20, up()), at(20, to(43, 14)),
      at(26, press('[data-magic-bar] button', 'Fix')),
    ],
  },
  {
    id: 'mirror', at: [8, 22], frames: 30,
    setup: async (c) => { await c.page.keyboard.press('b'); await c.page.keyboard.press('s'); },
    steps: [at(0, to(12, 56)), at(3, to(14, 52)), at(4, down()), ...walk(5, line(15, 52, 22, 49, 7)), at(12, up()), at(13, to(20, 56))],
  },
  {
    id: 'showleftover', at: [8, 24], frames: 30, picture: 'leftover',
    steps: [at(10, press(RAIL('Show leftover background')))],
  },
  {
    id: 'showoutline', at: [8, 20], frames: 30, picture: 'outline',
    steps: [at(10, press(RAIL('Show outline')))],
  },
  {
    id: 'onion', at: [8, 20], frames: 30, open: 'frames',
    // The ghosts a little stronger than the default, so they read at this size.
    setup: async (c) => { await run(c, set('input[aria-label="Onion skin opacity"]', '60')); },
    steps: [at(10, key('o'))],
  },
  {
    id: 'revert', at: [8, 20], frames: 30,
    setup: async (c) => {
      await c.page.keyboard.press('g');
      await run(c, set(`${TOOL_PANEL} input[type="range"]`, '64'), set(COLOR, '#3f9d5a'), to(22, 35), down(), up(), to(35, 44), down(), up());
      c.mouseArt = null;
    },
    steps: [at(12, press(IMAGE('Revert to original')))],
  },
  {
    id: 'flip', at: [8, 14], frames: 30,
    steps: [at(10, press(IMAGE('Flip image')))],
  },
  {
    id: 'replace', at: [8, 20], frames: 36,
    setup: async (c) => { await run(c, press('[data-replace-trigger]')); },
    steps: [
      at(0, to(44, 50)), ...walk(3, line(40, 48, 22, 35, 6)), at(9, down()), at(10, up()),
      at(14, set('[data-replace-color] input[type="color"]', '#9b2f44')),
      at(20, press('[data-replace-color] button', 'Replace')), at(21, to(8, 54)),
    ],
  },
  {
    id: 'remap', at: [8, 14], frames: 30,
    setup: async (c) => { await run(c, press('[data-remap-trigger]')); },
    steps: [at(8, press('[data-remap-colors] button', 'Match')), at(18, press('[data-remap-colors] button', 'Apply'))],
  },
  {
    id: 'cleanleftover', at: [8, 24], frames: 30, picture: 'leftover',
    steps: [at(12, press(IMAGE('Clean leftover background')))],
  },
  {
    id: 'cleanoutline', at: [8, 20], frames: 30, picture: 'outline',
    steps: [at(12, press(IMAGE('Clean outline')))],
  },
];

// ---- Encode, write, check ----

function sha(frames) {
  const h = crypto.createHash('sha256');
  for (const f of frames) h.update(f);
  return h.digest('hex');
}
async function encode(frames) {
  const n = frames.length;
  const strip = Buffer.alloc(n * W * H * 4);
  frames.forEach((f, i) => {
    for (let y = 0; y < H; y++) Buffer.from(f.buffer, f.byteOffset + y * W * 4, W * 4).copy(strip, (y * n * W + i * W) * 4);
  });
  return sharp(strip, { raw: { width: n * W, height: H, channels: 4 } }).webp({ lossless: true, effort: 6, exact: true }).toBuffer();
}

const browser = await chromium.launch();
const manifest = fs.existsSync(MANIFEST) ? JSON.parse(fs.readFileSync(MANIFEST, 'utf8')) : {};
let bad = 0;
for (const demo of DEMOS) {
  if (ONLY && !ONLY.includes(demo.id)) continue;
  const frames = await record(browser, demo);
  const digest = sha(frames);
  if (FRAMES_DIR) {
    fs.mkdirSync(path.join(FRAMES_DIR, demo.id), { recursive: true });
    for (let i = 0; i < frames.length; i++) {
      await sharp(Buffer.from(frames[i].buffer), { raw: { width: W, height: H, channels: 4 } }).png().toFile(path.join(FRAMES_DIR, demo.id, `${String(i).padStart(2, '0')}.png`));
    }
  }
  if (CHECK) {
    const same = manifest[demo.id]?.frames_sha256 === digest;
    if (!same) bad++;
    console.log(`${same ? 'same' : 'DIFFERENT'}  ${demo.id}  ${frames.length} frames  ${digest.slice(0, 12)}`);
    continue;
  }
  const webp = await encode(frames);
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, `${demo.id}.webp`), webp);
  manifest[demo.id] = { frames: frames.length, bytes: webp.length, frames_sha256: digest, file_sha256: crypto.createHash('sha256').update(webp).digest('hex') };
  console.log(`${demo.id}  ${frames.length} frames  ${webp.length} bytes${webp.length > 40 * 1024 ? '  OVER 40 KB' : ''}`);
}
await browser.close();
if (!CHECK) {
  const sorted = Object.fromEntries(Object.keys(manifest).sort().map((k) => [k, manifest[k]]));
  fs.writeFileSync(MANIFEST, `${JSON.stringify(sorted, null, 2)}\n`);
  const lines = Object.keys(sorted).map((k) => `  ${k}: '${sorted[k].file_sha256.slice(0, 8)}',`);
  fs.writeFileSync(VERSIONS, [
    '// Made by scripts/editor-demos/make-demos.mjs from demos.json; do not edit.',
    "// The first 8 hex digits of each demo file's sha256, the ?v= on its address",
    '// (HQ 2026-12-20-082), so a remade strip reaches browsers at once.',
    'export const DEMO_VERSIONS: Readonly<Record<string, string>> = {',
    ...lines,
    '};',
    '',
  ].join('\n'));
}
process.exit(bad ? 1 : 0);
