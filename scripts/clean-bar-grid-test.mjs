// scripts/clean-bar-grid-test.mjs
//
// The bar as a grid (HQ 2026-12-30-128): every item on the bar (eyes, teeth,
// shine, magenta capes wide and narrow, a violet outline, a white cat, snow)
// through the editor's one Clean (sheetClean.cleanSheetInSlices), with and
// without a key halo hugging the figure, with a thin outline that steps
// diagonally and a thick one, at 1 and 2 image px per art px, and at 2 with
// a halo of 1 image px. In every box: 0 art pixels changed, and a halo is
// never left whole with nothing said (each halo pixel taken or marked).
// Then AUDIT's own sheets from ship 7 rounds 1 and 2 (S7-H1, S7-H2,
// S7-R2-M1), drawn the same way here. Every picture is made up here.
// Run from the repo root: `node scripts/clean-bar-grid-test.mjs`.
// Bundles with esbuild into local/.clean-bar-grid-test/ (gitignored).
// Prints only case names and pass or fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.clean-bar-grid-test');
async function load(rel) {
  const outfile = path.join(OUT, path.basename(rel).replace(/\.tsx?$/, '.mjs'));
  if (!fs.existsSync(path.join(ROOT, rel))) return {};
  try {
    await build({ entryPoints: [path.join(ROOT, rel)], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent', tsconfig: path.join(ROOT, 'tsconfig.json') });
    return await import(pathToFileURL(outfile).href);
  } catch {
    return {};
  }
}
const SC = await load('src/lib/sheetClean.ts');

let failed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  ${JSON.stringify(detail)}`}`);
  if (!ok) failed++;
}
async function attempt(name, fn) {
  let r;
  try {
    r = await fn();
  } catch (e) {
    r = { ok: false, detail: String(e).slice(0, 200) };
  }
  check(name, r.ok, r.detail);
}

const KEY = [255, 0, 255];
const DARK = [30, 18, 36];
const ARMOR = [120, 126, 138], SHADE = [92, 98, 112];
const n4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const n8 = [...n4, [1, 1], [1, -1], [-1, 1], [-1, -1]];
const B = 64; // a frame at 1 image px per art px

// The items. Each gives, for frame t, the fill at an art pixel (null outside the figure), its outline color, and the
// details drawn after the outline; `bare` names a fill drawn with no outline of its own. dy bobs the figure, sx sways
// the cape.
const bob = (t) => [0, 0, 1, 1, 0, 0][t];
const inEll = (x, y, cx, cy, rx, ry) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
const knight = (x, y, t) => {
  const dy = bob(t);
  if (inEll(x, y, 34, 14 + dy, 6, 6)) return ARMOR;
  if (inEll(x, y, 34, 34 + dy, 9, 13)) return y > 40 + dy ? SHADE : ARMOR;
  return null;
};
const wideCape = (x, y, t) => knight(x, y, t) ?? (inEll(x, y, 23 - (t % 2), 36 + bob(t), 7, 14) ? (y > 40 + bob(t) ? [138, 31, 115] : [192, 48, 159]) : null);
const narrowCape = (x, y, t) => {
  const k = knight(x, y, t);
  if (k) return k;
  const dy = bob(t);
  if (y >= 22 + dy && y <= 48 + dy && x <= 26 && x >= 26 - 3 - Math.floor((y - 22 - dy) / 6) - (t % 2)) return (x + y) % 3 === 0 ? [138, 31, 115] : [192, 48, 159];
  return null;
};
const blobAt = (body, shade) => (x, y, t) => {
  const dy = bob(t);
  if (inEll(x, y, 30, 36 + dy, 16, 9)) return y > 40 + dy || x > 42 ? shade : body;
  if (inEll(x, y, 44, 24 + dy, 6, 6)) return body;
  return null;
};
const WHITE = [255, 255, 255];
const ITEMS = {
  eyes: { fill: knight, outline: DARK, details: (set, t) => { const dy = bob(t); for (const x of [31, 36]) { set(x, 13 + dy, WHITE); set(x + 1, 13 + dy, WHITE); set(x, 14 + dy, WHITE); set(x + 1, 14 + dy, [16, 16, 20]); } } },
  teeth: { fill: knight, outline: DARK, details: (set, t) => { for (let x = 31; x <= 37; x++) set(x, 17 + bob(t), x % 2 ? [250, 250, 246] : [40, 30, 30]); } },
  shine: { fill: knight, outline: DARK, details: (set, t) => { const dy = bob(t); set(29, 28 + dy, WHITE); set(38, 32 + dy, WHITE); set(34, 10 + dy, WHITE); for (let y = 30; y <= 36; y++) set(30, y + dy, [244, 244, 242]); } },
  'wide magenta cape': { fill: wideCape, outline: DARK },
  'narrow magenta cape': { fill: narrowCape, outline: DARK },
  'flat narrow magenta cape (one color)': { fill: (x, y, t) => { const c = narrowCape(x, y, t); return c && c[0] === 138 ? [192, 48, 159] : c; }, outline: DARK },
  'flat wide magenta cape (one color)': { fill: (x, y, t) => { const c = wideCape(x, y, t); return c && c[0] === 138 ? [192, 48, 159] : c; }, outline: DARK },
  'flat narrow magenta cape with no outline of its own (S7-R2-M1)': { fill: (x, y, t) => { const c = narrowCape(x, y, t); return c && c[0] === 138 ? [192, 48, 159] : c; }, outline: DARK, bare: (c) => c[0] === 192 },
  'violet outline #6E1E82': { fill: knight, outline: [110, 30, 130] },
  'violet outline (90,0,90)': { fill: knight, outline: [90, 0, 90] },
  'white cat': { fill: blobAt([246, 246, 244], [218, 218, 226]), outline: [42, 42, 48] },
  'snow (its shade at the edge)': { fill: blobAt([248, 248, 250], [216, 220, 230]), outline: [216, 220, 230] },
};

/** One frame: { data, art } at s image px per art px; halo 0 (none), 1 (one art px) or 'fine' (one image px). */
function frame(item, t, { thick, halo, s }) {
  const W = B * s, N = W * W;
  const data = new Uint8ClampedArray(N * 4), art = new Uint8Array(N);
  const fillAt = (x, y) => (x < 0 || y < 0 || x >= B || y >= B ? null : item.fill(x, y, t));
  const cells = new Array(B * B).fill(null);
  for (let y = 0; y < B; y++) for (let x = 0; x < B; x++) {
    const c = fillAt(x, y);
    if (!c) continue;
    const edge = (thick ? n8 : n4).some(([dx, dy]) => !fillAt(x + dx, y + dy));
    cells[y * B + x] = edge && !(item.bare && item.bare(c)) ? item.outline : c;
  }
  const set = (x, y, c) => { if (x >= 0 && y >= 0 && x < B && y < B && cells[y * B + x]) cells[y * B + x] = c; };
  if (item.details) item.details(set, t);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const c = cells[Math.floor(y / s) * B + Math.floor(x / s)];
    if (!c) continue;
    data.set([...c, 255], (y * W + x) * 4);
    art[y * W + x] = 1;
  }
  if (halo) {
    // Outside pixels 8-adjacent to the figure: art pixels for a halo of one art px, image pixels for a fine one.
    const step = halo === 'fine' ? 1 : s;
    const solid = (x, y) => x >= 0 && y >= 0 && x < W && y < W && art[y * W + x] === 1;
    const hal = [];
    for (let y = 0; y < W; y += step) for (let x = 0; x < W; x += step) {
      if (solid(x, y)) continue;
      if (n8.some(([dx, dy]) => solid(x + dx * step, y + dy * step))) hal.push([x, y]);
    }
    for (const [x, y] of hal) for (let j = 0; j < step; j++) for (let i = 0; i < step; i++) data.set([...KEY, 255], ((y + j) * W + x + i) * 4);
  }
  return { W, data, art };
}

/** Runs the one Clean: art pixels changed, halo pixels left whole and unmarked, taken, marked. */
async function box(frames) {
  const W = frames[0].W;
  const r = await SC.cleanSheetInSlices(frames.map((f) => new Uint8ClampedArray(f.data)), W, W, async () => {}, () => false);
  let artChanged = 0, haloLeft = 0, haloTaken = 0, marked = 0;
  frames.forEach((f, i) => {
    const o = r.frames[i].out ?? f.data;
    const mk = new Set(r.frames[i].marked);
    for (let p = 0; p < W * W; p++) {
      if (f.data[p * 4 + 3] === 0) continue;
      const moved = [0, 1, 2, 3].some((k) => o[p * 4 + k] !== f.data[p * 4 + k]);
      if (f.art[p]) { if (moved) artChanged++; }
      else if (moved) haloTaken++;
      else if (!mk.has(p)) haloLeft++;
      if (mk.has(p)) marked++;
    }
  });
  return { artChanged, haloLeft, haloTaken, marked };
}

const COLUMNS = [];
for (const halo of [0, 1]) for (const thick of [false, true]) for (const s of [1, 2]) COLUMNS.push({ halo, thick, s });
for (const thick of [false, true]) COLUMNS.push({ halo: 'fine', thick, s: 2 });
const colName = (c) => `${c.halo === 'fine' ? 'halo of 1 image px' : c.halo ? 'key halo' : 'no halo'}, ${c.thick ? 'thick' : 'thin stepped'} outline, ${c.s}x`;

if (!SC.cleanSheetInSlices) check('the one Clean loads', false);
else {
  for (const [name, item] of Object.entries(ITEMS)) {
    await attempt(`g ${name}: 0 art pixels changed in all ${COLUMNS.length} boxes, and no halo left whole unsaid`, async () => {
      const bad = [];
      for (const c of COLUMNS) {
        const r = await box(Array.from({ length: 6 }, (_, t) => frame(item, t, c)));
        if (r.artChanged > 0 || (c.halo && r.haloLeft > 0)) bad.push({ box: colName(c), ...r });
      }
      return { ok: bad.length === 0, detail: bad.slice(0, 3) };
    });
  }

  // AUDIT's own sheets, ship 7 round 1 (`audit/ship-7-r1/mine/repro.cjs`), drawn here the same way: 64 px, six frames.
  const figure = (fillAt, { outline, outlineColor, halo }) => {
    const W = 64, data = new Uint8ClampedArray(W * W * 4), art = new Uint8Array(W * W);
    const S = (x, y) => fillAt(x, y) !== null;
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
      if (S(x, y)) {
        const edge = (outline === 'thin' ? n4 : n8).some(([dx, dy]) => !S(x + dx, y + dy));
        data.set([...(outline && edge ? outlineColor : fillAt(x, y)), 255], (y * W + x) * 4);
        art[y * W + x] = 1;
      } else if (halo && n8.some(([dx, dy]) => S(x + dx, y + dy))) data.set([...KEY, 255], (y * W + x) * 4);
    }
    return { W, data, art };
  };
  const A1 = [130, 135, 150], A2 = [100, 104, 120], C1 = [200, 40, 170], C2 = [170, 30, 140], C3 = [230, 70, 200], OUTA = [30, 18, 36];
  const capeFig = (t) => (x, y) => {
    if (x >= 26 && x <= 37 && y >= 14 && y <= 46) return (x + y) % 5 === 0 ? A2 : A1;
    if (inEll(x, y, 31 + (t % 2), 32, 17, 20)) { const k = (x * 3 + y * 7 + t) % 7; return k === 0 ? C2 : k === 1 ? C3 : C1; }
    return null;
  };
  const narrowFig = (every, w0) => (t) => (x, y) => {
    if (x >= 30 && x <= 40 && y >= 12 && y <= 50) return (x + y) % 5 === 0 ? A2 : A1;
    if (y >= 16 && y <= 46 && x < 30 && x >= 30 - w0 - Math.floor((y - 16) / every) - (t % 2)) { const k = (x + 2 * y) % 3; return k === 0 ? C1 : k === 1 ? C2 : C3; }
    return null;
  };
  const cornerFig = (capeTop, bodyTop) => (t) => (x, y) => {
    if (x >= 30 && x <= 40 && y >= bodyTop && y <= 50) return (x + y) % 5 === 0 ? A2 : A1;
    if (y >= capeTop && y <= 46 && x < 30 && x >= 25 - Math.floor((y - capeTop) / 6) - (t % 2)) { const k = (x + 2 * y) % 3; return k === 0 ? C1 : k === 1 ? C2 : C3; }
    return null;
  };
  const SKIN = [230, 180, 150];
  const bodyFig = (t) => (x, y) => { if (inEll(x, y, 32, 20 + (t % 2), 8, 8)) return SKIN; if (x >= 24 && x <= 40 && y >= 28 && y <= 52) return (x + t) % 6 === 0 ? A2 : A1; return null; };
  const sheets = [
    ['S7-H1, the wide cape with a thin stepped outline and a key halo: the halo goes, the cape stays', capeFig, OUTA],
    ['S7-H1, a narrow cape widening every 4 rows', narrowFig(4, 3), OUTA],
    ['S7-H1, a narrow cape widening every 6 rows (its corner joins the halo)', narrowFig(6, 4), OUTA],
    ['S7-H1, a narrow cape widening every 3 rows', narrowFig(3, 2), OUTA],
    ['S7-H1, a cape 4 rows above the body', cornerFig(16, 20), OUTA],
    ['S7-H1, a cape 1 row above the body', cornerFig(19, 20), OUTA],
    ['S7-H1, a cape level with the body', cornerFig(20, 20), OUTA],
    ['S7-H2, a violet outline (90,0,90) round skin and armour', bodyFig, [90, 0, 90]],
  ];
  for (const [name, fig, oc] of sheets) {
    await attempt(`a ${name}: thin and thick outline, key halo, 0 art pixels changed and the halo all taken`, async () => {
      const res = {};
      let ok = true;
      for (const outline of ['thin', 'thick']) {
        const r = await box([0, 1, 2, 3, 4, 5].map((t) => figure(fig(t), { outline, outlineColor: oc, halo: true })));
        res[outline] = r;
        ok = ok && r.artChanged === 0 && r.haloLeft === 0;
      }
      return { ok, detail: res };
    });
  }
}

// AUDIT's own sheet from ship 7 round 2 (S7-R2-M1, `audit/ship-7-r2/mine/grid.cjs`, its capeFlat rows), drawn the
// same way here: a knight 40 art px, six frames, a flat narrow cape of (192,48,159) that sways, with no outline of its
// own, so it touches the key halo round the figure. The halo and the cape are one run, too thick for the reach; the
// halo a person can see is still taken, and the cape is left and marked (HQ 2026-12-30-156).
if (SC.cleanSheetInSlices) {
  const A = 40;
  const SK = [230, 180, 150], AR = [130, 135, 150], AR2 = [100, 104, 120], LG = [70, 50, 40], OL = [30, 22, 30], CAPE = [192, 48, 159];
  const capeFlat = (t, outline, halo, S) => {
    const bobT = t % 2, fill = new Map();
    for (let y = 0; y < A; y++) for (let x = 0; x < A; x++) {
      if ((x - 20) ** 2 + (y - 9 - bobT) ** 2 <= 16) fill.set(y * A + x, SK);
      else if (x >= 15 && x <= 25 && y >= 14 && y <= 26) fill.set(y * A + x, (x + y) % 6 === 0 ? AR2 : AR);
      else if (((x >= 15 && x <= 18) || (x >= 22 && x <= 25)) && y >= 27 && y <= 34) fill.set(y * A + x, LG);
    }
    for (let y = 12; y <= 32; y++) for (let x = 11 - Math.floor((y - 12) / 6) - bobT; x < 15; x++) fill.set(y * A + x, CAPE);
    const inS = (x, y) => x >= 0 && y >= 0 && x < A && y < A && fill.has(y * A + x);
    const W = A * S, data = new Uint8ClampedArray(W * W * 4), art = new Uint8Array(W * W), cape = new Uint8Array(W * W);
    const paint = (ax, ay, c, kind) => { for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const p = (ay * S + j) * W + ax * S + i; data.set([...c, 255], p * 4); if (kind) art[p] = 1; if (kind === 'cape') cape[p] = 1; } };
    for (const [p, c] of fill) {
      const x = p % A, y = (p - x) / A;
      const edge = (outline === 'thin' ? n4 : n8).some(([dx, dy]) => !inS(x + dx, y + dy));
      const bare = c === CAPE;
      paint(x, y, edge && !bare ? OL : c, bare ? 'cape' : 'art');
    }
    if (halo === 'key') for (let y = 0; y < A; y++) for (let x = 0; x < A; x++) if (!inS(x, y) && n8.some(([dx, dy]) => inS(x + dx, y + dy))) paint(x, y, KEY, null);
    if (halo === 'fine') {
      const ring = [];
      for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) if (!art[y * W + x] && n8.some(([dx, dy]) => x + dx >= 0 && y + dy >= 0 && x + dx < W && y + dy < W && art[(y + dy) * W + x + dx])) ring.push(y * W + x);
      for (const p of ring) data.set([...KEY, 255], p * 4);
    }
    return { W, data, art, cape };
  };
  await attempt('r S7-R2-M1, AUDIT\'s flat cape with no outline touching the key halo, its six boxes: 0 art pixels changed, every halo pixel taken, every cape pixel left and marked', async () => {
    const bad = [];
    for (const [S, halo] of [[1, 'key'], [2, 'key'], [2, 'fine']]) for (const outline of ['thin', 'thick']) {
      const frames = [0, 1, 2, 3, 4, 5].map((t) => capeFlat(t, outline, halo, S));
      const W = frames[0].W;
      const r = await SC.cleanSheetInSlices(frames.map((f) => new Uint8ClampedArray(f.data)), W, W, async () => {}, () => false);
      let art = 0, haloN = 0, haloTaken = 0, capeN = 0, capeMarked = 0;
      frames.forEach((f, i) => {
        const o = r.frames[i].out ?? f.data, mk = new Set(r.frames[i].marked);
        for (let p = 0; p < W * W; p++) {
          if (f.data[p * 4 + 3] === 0) continue;
          const ch = [0, 1, 2, 3].some((k) => o[p * 4 + k] !== f.data[p * 4 + k]);
          if (f.art[p]) { if (ch) art++; if (f.cape[p]) { capeN++; if (mk.has(p)) capeMarked++; } }
          else { haloN++; if (ch && !mk.has(p)) haloTaken++; }
        }
      });
      if (art || haloTaken !== haloN || capeMarked !== capeN) bad.push({ box: `${S}x ${halo} ${outline}`, art, haloN, haloTaken, capeN, capeMarked });
    }
    return { ok: bad.length === 0, detail: bad };
  });
}

// AUDIT's helper's sheets (`audit/ship-7-r1/helper/fixtures.mjs`), drawn the same way here: 48 px, eight frames
// alike; a cape hanging from the right arm in three shades pixel by pixel, a thin outline, a 1 px key halo.
if (SC.cleanSheetInSlices) {
  const W = 48;
  const SKIN = [232, 190, 150], AR = [120, 130, 150], AH = [150, 160, 180], AL = [90, 100, 120], BOOT = [70, 50, 40];
  const CAPES = [[200, 40, 170], [170, 30, 140], [230, 70, 200]];
  const helperSheet = ({ cape = false, thickOutline = false, outline = [26, 16, 32], halo = true } = {}) => {
    const m = new Uint8Array(W * W);
    const put = (x, y) => { if (x >= 0 && y >= 0 && x < W && y < W) m[y * W + x] = 1; };
    for (let y = 5; y <= 18; y++) for (let x = 17; x <= 30; x++) if ((x - 23.5) ** 2 + (y - 12) ** 2 <= 49) put(x, y);
    for (let y = 18; y <= 35; y++) for (let x = 17; x <= 30; x++) put(x, y);
    for (let y = 19; y <= 33; y++) for (let x = 10; x <= 13; x++) put(x, y);
    for (let y = 19; y <= 21; y++) for (let x = 14; x <= 16; x++) put(x, y);
    for (let y = 31; y <= 33; y++) for (let x = 14; x <= 16; x++) put(x, y);
    for (let y = 19; y <= 33; y++) for (let x = 31; x <= 34; x++) put(x, y);
    for (let y = 36; y <= 44; y++) { for (let x = 18; x <= 21; x++) put(x, y); for (let x = 25; x <= 29; x++) put(x, y); }
    if (cape) for (let y = 20; y <= 40; y++) for (let x = 35; x <= 38 + Math.floor((y - 20) / 7); x++) put(x, y);
    const isF = (x, y) => x >= 0 && y >= 0 && x < W && y < W && m[y * W + x] === 1;
    const data = new Uint8ClampedArray(W * W * 4), art = new Uint8Array(W * W);
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
      if (!isF(x, y)) continue;
      art[y * W + x] = 1;
      let edge = !isF(x - 1, y) || !isF(x + 1, y) || !isF(x, y - 1) || !isF(x, y + 1);
      if (thickOutline) edge = edge || !isF(x - 1, y - 1) || !isF(x + 1, y - 1) || !isF(x - 1, y + 1) || !isF(x + 1, y + 1);
      let c = cape && x >= 35 ? CAPES[(x + y) % 3] : y <= 17 ? SKIN : y >= 36 ? BOOT : x <= 21 ? AH : x >= 28 ? AL : AR;
      if (edge) c = outline;
      data.set([...c, 255], (y * W + x) * 4);
    }
    if (halo) for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) if (!isF(x, y) && n8.some(([dx, dy]) => isF(x + dx, y + dy))) data.set([...KEY, 255], (y * W + x) * 4);
    return Array.from({ length: 8 }, () => ({ W, data: new Uint8ClampedArray(data), art }));
  };
  for (const [name, opts] of [
    ['capeOutlined (S7-H1: the Clean cleared 560 cape pixels)', { cape: true }],
    ['capeOutlinedThick', { cape: true, thickOutline: true }],
    ['violetOutline (S7-H2: the outline repainted, 1232 pixels)', { outline: [90, 0, 90] }],
    ['violetOutline, thick', { outline: [90, 0, 90], thickOutline: true }],
  ]) {
    await attempt(`h the helper's ${name}: 0 art pixels changed, the halo all taken`, async () => {
      const r = await box(helperSheet(opts));
      return { ok: r.artChanged === 0 && r.haloLeft === 0, detail: r };
    });
  }
}

// S7-M2 (AUDIT's `mine/repro-m3.cjs`, drawn here): a sheet at 2 image px per art px with a key fringe of 1 image px
// round the figure; a drawn white sparkle of 4, 5 or 9 art px in the 3 art px leg gap in frames 2 to 4, frame 1
// see-through there. The art pixel is read with the leftover set aside, so the sparkle is marked, none taken (HQ -103).
if (SC.cleanSheetInSlices) {
  const W = 64, S2 = 2;
  const SKIN = [230, 180, 150], AR = [130, 135, 150], LEG = [70, 50, 40], OUTL = [30, 22, 30];
  const SP = { 4: [[0, 0], [1, 0], [0, 1], [1, 1]], 5: [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]], 9: [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1], [0, 2], [1, 2], [2, 2]] };
  const frameOf = (t, { fringe, sparkle }) => {
    const data = new Uint8ClampedArray(W * W * 4), spark = new Uint8Array(W * W), art = new Uint8Array(W * W);
    const cell = (cx, cy, c, what) => { for (let j = 0; j < S2; j++) for (let i = 0; i < S2; i++) { const p = (cy * S2 + j) * W + cx * S2 + i; data.set([...c, 255], p * 4); if (what === 'spark') { spark[p] = 1; art[p] = 1; } else art[p] = 1; } };
    const shape = (x, y) => (((x - 16) ** 2 + (y - 7 - (t % 2)) ** 2 <= 16) ? SKIN : (x >= 11 && x <= 21 && y >= 12 && y <= 21) ? AR : ((x >= 11 && x <= 14) || (x >= 18 && x <= 21)) && y >= 22 && y <= 29 ? LEG : null);
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) { const c = shape(x, y); if (c) cell(x, y, n4.some(([dx, dy]) => !shape(x + dx, y + dy)) ? OUTL : c); }
    if (fringe) {
      const ring = [];
      for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) if (!art[y * W + x] && n8.some(([dx, dy]) => x + dx >= 0 && y + dy >= 0 && x + dx < W && y + dy < W && art[(y + dy) * W + x + dx])) ring.push(y * W + x);
      for (const p of ring) data.set([...KEY, 255], p * 4);
    }
    if (sparkle && t >= 1 && t <= 3) for (const [dx, dy] of SP[sparkle]) cell(15 + dx, 25 + dy, WHITE, 'spark');
    return { data, spark, art };
  };
  await attempt('m S7-M2: sparkles of 4, 5 and 9 art px in a 3 art px gap, frames 2 to 4, on a 2x sheet with a 1 image px key fringe and without: marked, none taken, no other art changed', async () => {
    const bad = [];
    for (const n of [4, 5, 9]) for (const fringe of [true, false]) {
      const frames = [0, 1, 2, 3, 4, 5].map((t) => frameOf(t, { fringe, sparkle: n }));
      const r = await SC.cleanSheetInSlices(frames.map((f) => new Uint8ClampedArray(f.data)), W, W, async () => {}, () => false);
      let taken = 0, marked = 0, art = 0;
      frames.forEach((f, i) => {
        const o = r.frames[i].out ?? f.data, mk = new Set(r.frames[i].marked);
        for (let p = 0; p < W * W; p++) {
          const ch = [0, 1, 2, 3].some((k) => o[p * 4 + k] !== f.data[p * 4 + k]);
          if (f.spark[p]) { if (ch) taken++; if (mk.has(p)) marked++; } else if (f.art[p] && ch) art++;
        }
      });
      if (taken || marked !== n * 4 * 3 || art) bad.push({ n, fringe, taken, marked, art });
    }
    return { ok: bad.length === 0, detail: bad };
  });
}

await attempt('z no em dash in this file', () => ({ ok: !fs.readFileSync(path.join(ROOT, 'scripts/clean-bar-grid-test.mjs'), 'utf8').includes(String.fromCharCode(0x2014)) }));

console.log(failed === 0 ? '\nall passed' : `\n${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
