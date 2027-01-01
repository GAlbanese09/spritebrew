// scripts/normal-map-test.mjs
//
// Offline tests for src/lib/normalMap.ts (normal maps on Export, slice 1:
// the library; specs/normal-maps.md, DESIGN 2026-12-29-014, HQ 2026-12-29-053).
// A normal map is a second picture with the color sheet's layout; each pixel
// says which way that pixel faces, so a game engine can light a 2D sprite
// from any side. It is worked out from the sprite's shape, in the browser.
// Run from the repo root: `node scripts/normal-map-test.mjs`. Bundles the
// library with esbuild into local/.normal-map-test/ (gitignored). Shapes are
// drawn here; the repo's own style examples are the only pictures read.
// Prints only case names and pass or fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.normal-map-test');

let failed = 0;
function check(name, ok, note) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || note === undefined ? '' : ` (${JSON.stringify(note).slice(0, 300)})`}`);
  if (!ok) failed++;
}

async function load(entry, name) {
  const outfile = path.join(OUT, `${name}.mjs`);
  await build({
    entryPoints: [path.join(ROOT, entry)], bundle: true, format: 'esm', platform: 'node', outfile,
    logLevel: 'silent', tsconfig: path.join(ROOT, 'tsconfig.json'),
  });
  return import(pathToFileURL(outfile).href);
}
let N;
try {
  N = await load('src/lib/normalMap.ts', 'normalMap');
} catch (err) {
  check('the library builds', false, String(err).slice(0, 200));
  console.log(`\n${failed} failed`);
  process.exit(1);
}

// ── Pictures ──

const blank = (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
/** Paints (x, y) with an opaque color. */
function paint(img, x, y, rgb = [200, 120, 60]) {
  const i = (y * img.width + x) * 4;
  img.data[i] = rgb[0]; img.data[i + 1] = rgb[1]; img.data[i + 2] = rgb[2]; img.data[i + 3] = 255;
}
function square(img, x0, y0, side, rgb) {
  for (let y = y0; y < y0 + side; y++) for (let x = x0; x < x0 + side; x++) paint(img, x, y, rgb);
  return img;
}
function disc(img, cx, cy, r, rgb) {
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r) paint(img, x, y, rgb);
  }
  return img;
}
const whole = (img) => [{ x: 0, y: 0, w: img.width, h: img.height }];
/** The normal at (x, y) of a normal map, decoded. */
function at(map, x, y) {
  const i = (y * map.width + x) * 4;
  return N.decodeNormal(map.data[i], map.data[i + 1], map.data[i + 2]);
}
function rgbaAt(map, x, y) {
  const i = (y * map.width + x) * 4;
  return [...map.data.subarray(i, i + 4)];
}
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

/** Decodes an 8-bit RGBA, non-interlaced PNG; null for any other kind. */
function readPng(file) {
  const b = fs.readFileSync(path.join(ROOT, file));
  let p = 8, width = 0, height = 0;
  const idat = [];
  while (p < b.length) {
    const len = b.readUInt32BE(p), type = b.toString('latin1', p + 4, p + 8), body = b.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0); height = body.readUInt32BE(4);
      if (body[8] !== 8 || body[9] !== 6 || body[12] !== 0) return null;
    } else if (type === 'IDAT') idat.push(body);
    p += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * 4, data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)], row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? data[y * stride + x - 4] : 0, up = y ? data[(y - 1) * stride + x] : 0, ul = y && x >= 4 ? data[(y - 1) * stride + x - 4] : 0;
      let v = row[x];
      if (f === 1) v += a;
      else if (f === 2) v += up;
      else if (f === 3) v += (a + up) >> 1;
      else if (f === 4) { const pp = a + up - ul, pa = Math.abs(pp - a), pb = Math.abs(pp - up), pc = Math.abs(pp - ul); v += pa <= pb && pa <= pc ? a : pb <= pc ? up : ul; }
      data[y * stride + x] = v & 255;
    }
  }
  return { width, height, data };
}

// ── 1. The encoding ──
check('1a flat is (128, 128, 255): facing the viewer', same(N.encodeNormal(0, 0, 1), [128, 128, 255]) && same([...N.FLAT], [128, 128, 255]));
{
  let worst = 0;
  for (let i = 0; i < 2000; i++) {
    const t = (i * 2.399963) % (2 * Math.PI), z = 0.05 + 0.95 * ((i * 0.618034) % 1), s = Math.sqrt(1 - z * z);
    const n = [s * Math.cos(t), s * Math.sin(t), z];
    const d = N.decodeNormal(...N.encodeNormal(...n));
    worst = Math.max(worst, Math.abs(d[0] - n[0]), Math.abs(d[1] - n[1]), Math.abs(d[2] - n[2]));
  }
  check('1b a round trip loses less than one step (1/127) on 2,000 directions', worst < 1 / 127 + 1e-9, worst);
}
check('1c green is up (the OpenGL convention Godot and Unity read): a normal facing up has green above 128, one facing right red above 128',
  N.encodeNormal(0, 1, 0)[1] === 255 && N.encodeNormal(1, 0, 0)[0] === 255 && N.encodeNormal(0, -1, 0)[1] === 0);

// ── 2. Shapes ──
{
  const img = square(blank(32, 32), 4, 4, 24);
  const map = N.normalMap(img, whole(img));
  check('2a the map has the sheet\'s size and every pixel is opaque', map.width === 32 && map.height === 32 && map.data.length === 32 * 32 * 4 && [...Array(32 * 32).keys()].every((i) => map.data[i * 4 + 3] === 255));
  check('2b transparent pixels are flat (128, 128, 255, 255)', same(rgbaAt(map, 0, 0), [128, 128, 255, 255]) && same(rgbaAt(map, 31, 31), [128, 128, 255, 255]) && same(rgbaAt(map, 2, 16), [128, 128, 255, 255]));
  check('2c a big square is flat in its middle', same(rgbaAt(map, 16, 16), [128, 128, 255, 255]));
  const l = at(map, 4, 16), r = at(map, 27, 16), t = at(map, 16, 4), b = at(map, 16, 27);
  check('2d its edges slope away: the left edge faces left, the right edge right, the top edge up, the bottom edge down',
    l[0] < -0.2 && r[0] > 0.2 && t[1] > 0.2 && b[1] < -0.2 && Math.abs(l[1]) < 0.05 && Math.abs(t[0]) < 0.05, { l, r, t, b });
  check('2e left and right mirror each other, and top and bottom', Math.abs(l[0] + r[0]) < 0.02 && Math.abs(t[1] + b[1]) < 0.02, { l, r, t, b });
  let unit = true;
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) { const n = at(map, x, y); if (Math.abs(Math.hypot(...n) - 1) > 0.02 || n[2] <= 0) unit = false; }
  check('2f every normal is a unit vector facing out of the screen', unit);
}
{
  const img = disc(blank(40, 40), 20, 20, 14);
  const map = N.normalMap(img, whole(img));
  let out = 0, rim = 0;
  for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) {
    const dx = x + 0.5 - 20, dy = y + 0.5 - 20, d = Math.hypot(dx, dy);
    if (d > 9 && d <= 14 && img.data[(y * 40 + x) * 4 + 3] === 255) {
      rim++;
      const n = at(map, x, y);
      // Facing out: along (dx, -dy), since green is up and rows go down.
      if (n[0] * dx - n[1] * dy > 0) out++;
    }
  }
  check('2g a disc\'s rim faces outward all round', rim > 100 && out === rim, { out, rim });
  const c = at(map, 20, 20);
  check('2h a disc\'s middle faces the viewer', c[2] > 0.95, c);
}
{
  const thin = blank(16, 16);
  for (let y = 2; y < 14; y++) paint(thin, 8, y);
  const map = N.normalMap(thin, whole(thin));
  const n = at(map, 8, 8);
  check('2i a one-pixel line stays a valid normal (no NaN) and faces the viewer', n.every(Number.isFinite) && n[2] > 0.9, n);
  const one = blank(5, 5); paint(one, 2, 2);
  check('2j a single pixel is valid', at(N.normalMap(one, whole(one)), 2, 2).every(Number.isFinite));
  const plain = square(blank(16, 16), 4, 4, 8);
  const faint = square(blank(16, 16), 4, 4, 8);
  for (let y = 4; y < 12; y++) { const i = (y * 16 + 3) * 4; faint.data[i] = 200; faint.data[i + 3] = 100; }
  check('2k mostly transparent pixels (alpha below 128) count as transparent: a faint column beside a square changes nothing',
    same([...N.normalMap(faint, whole(faint)).data], [...N.normalMap(plain, whole(plain)).data]));
}

{
  const big = disc(blank(220, 220), 110, 110, 100);
  const map = N.normalMap(big, whole(big));
  const n = at(map, 110 - 100 + 20, 110); // 20 px in from the left rim
  check('2l bigger art slopes further in, so a big figure lights as rounded: 20 px in from a 200 px disc\'s rim it still faces out', n[0] < -0.1, n);
  check('2m the slope is half the art\'s depth, from 4 to 32 px', N.slopeFromDepth(0) === 4 && N.slopeFromDepth(3) === 4 && N.slopeFromDepth(20) === 10 && N.slopeFromDepth(64) === 32 && N.slopeFromDepth(500) === 32 && N.slopeFromDepth(NaN) === 4);
}

// ── 3. Cells: nothing crosses from one frame to the next ──
{
  // Two 16 px cells side by side; a square fills the left cell to its right edge.
  const a = square(blank(32, 16), 2, 2, 14);
  const cells = [{ x: 0, y: 0, w: 16, h: 16 }, { x: 16, y: 0, w: 16, h: 16 }];
  const mapA = N.normalMap(a, cells, { slopePx: 4 });
  const e = at(mapA, 15, 8);
  check('3a a cell\'s edge counts as transparent: art touching it slopes there', e[0] > 0.2, e);
  const b = square(blank(32, 16), 2, 2, 14); square(b, 16, 0, 16, [10, 10, 10]);
  const mapB = N.normalMap(b, cells, { slopePx: 4 });
  let leftSame = true;
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (!same(rgbaAt(mapA, x, y), rgbaAt(mapB, x, y))) leftSame = false;
  check('3b art in the next cell changes no pixel in this one (at the same slope)', leftSame);
  let rightFlat = true;
  for (let y = 0; y < 16; y++) for (let x = 16; x < 32; x++) if (!same(rgbaAt(mapA, x, y), [128, 128, 255, 255])) rightFlat = false;
  check('3c an empty cell is flat', rightFlat);
  // A gap between cells (padding): flat, and never read.
  const p = square(blank(34, 16), 0, 0, 34);
  const mapP = N.normalMap(p, [{ x: 0, y: 0, w: 16, h: 16 }, { x: 18, y: 0, w: 16, h: 16 }]);
  check('3d pixels outside every cell are flat', same(rgbaAt(mapP, 16, 8), [128, 128, 255, 255]) && same(rgbaAt(mapP, 17, 3), [128, 128, 255, 255]));
  const c1 = N.normalMap(p, [{ x: 0, y: 0, w: 16, h: 16 }]), c2 = N.normalMap(square(blank(16, 16), 0, 0, 16), whole(blank(16, 16)));
  let sameCell = true;
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (!same(rgbaAt(c1, x, y), rgbaAt(c2, x, y))) sameCell = false;
  check('3e a cell gives the same map as that frame alone', sameCell);
  // The same square, once touching its cell's right edge and once with transparent pixels beside it.
  const touch = square(blank(16, 16), 6, 4, 10), room = square(blank(24, 16), 6, 4, 10);
  const mt = N.normalMap(touch, whole(touch)), mr = N.normalMap(room, whole(room));
  let edgeSame = true;
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (!same(rgbaAt(mt, x, y), rgbaAt(mr, x, y))) edgeSame = false;
  check('3g art cut by its cell\'s edge slopes exactly as art beside transparent pixels', edgeSame);
  // A small figure in one cell and a big one in the next: the sheet takes its slope from the deepest frame.
  const two = disc(disc(blank(96, 48), 24, 24, 6), 72, 24, 20);
  const small = disc(blank(48, 48), 24, 24, 6);
  const sheetMap = N.normalMap(two, [{ x: 0, y: 0, w: 48, h: 48 }, { x: 48, y: 0, w: 48, h: 48 }]);
  const deep = N.slopeFromDepth(Math.max(N.cellDepth(two, { x: 0, y: 0, w: 48, h: 48 }), N.cellDepth(two, { x: 48, y: 0, w: 48, h: 48 })));
  const aloneAtSheet = N.normalMap(small, whole(small), { slopePx: deep }), alone = N.normalMap(small, whole(small));
  let sheetSlope = true, ownSlope = false;
  for (let y = 0; y < 48; y++) for (let x = 0; x < 48; x++) { if (!same(rgbaAt(sheetMap, x, y), rgbaAt(aloneAtSheet, x, y))) sheetSlope = false; if (!same(rgbaAt(alone, x, y), rgbaAt(aloneAtSheet, x, y))) ownSlope = true; }
  check('3h every frame of a sheet gets one slope, from its deepest frame, so the light does not change from frame to frame', sheetSlope && ownSlope && deep === 10, { sheetSlope, ownSlope, deep });
  let thrown = null;
  try { N.normalMap(p, [{ x: 30, y: 10, w: 16, h: 16 }]); } catch (err) { thrown = String(err); }
  check('3f a cell running past the picture is cut to it, without an error', thrown === null, thrown);
}

// ── 4. Strength ──
{
  const img = square(blank(32, 32), 4, 4, 24);
  const z = (s) => at(N.normalMap(img, whole(img), { strength: s }), 4, 16)[2];
  check('4a stronger tilts the edges more: z at the edge falls as Strength rises', z(0) > z(0.5) && z(0.5) > z(1), [z(0), z(0.5), z(1)]);
  check('4b the softest still tilts the edges, and Strength outside 0 to 1 is held to it', z(0) < 0.995 && z(-3) === z(0) && z(7) === z(1), [z(0), z(-3), z(7), z(1)]);
  check('4c the default is the middle', same([...N.normalMap(img, whole(img)).data], [...N.normalMap(img, whole(img), { strength: N.DEFAULT_STRENGTH }).data]) && N.DEFAULT_STRENGTH === 0.5);
}

// ── 5. Shape only, unless detail is asked for ──
{
  const a = square(blank(32, 32), 4, 4, 24, [220, 220, 220]);
  const b = square(blank(32, 32), 4, 4, 24, [220, 220, 220]);
  for (let x = 4; x < 28; x++) paint(b, x, 16, [20, 20, 20]); // a dark line across
  const ma = N.normalMap(a, whole(a)), mb = N.normalMap(b, whole(b));
  check('5a by default the map is from the shape alone: a dark line changes nothing', same([...ma.data], [...mb.data]));
  const da = N.normalMap(a, whole(a), { detail: 1 }), db = N.normalMap(b, whole(b), { detail: 1 });
  const above = at(db, 16, 15), below = at(db, 16, 17);
  check('5b with detail, a dark line reads as a crease: the pixels beside it face into it', above[1] < -0.05 && below[1] > 0.05 && !same([...da.data], [...db.data]), { above, below });
  check('5c the same picture gives the same map', same([...N.normalMap(b, whole(b)).data], [...mb.data]));
}

// ── 6. The repo's own pictures, and speed ──
{
  const dir = 'public/style-examples';
  let read = 0, bad = [];
  for (const f of fs.readdirSync(path.join(ROOT, dir)).filter((x) => x.endsWith('.png')).sort()) {
    const img = readPng(`${dir}/${f}`);
    if (!img) continue;
    read++;
    const map = N.normalMap(img, whole(img));
    for (let i = 0; i < img.width * img.height; i++) {
      const a = img.data[i * 4 + 3], o = map.data.subarray(i * 4, i * 4 + 4);
      if (o[3] !== 255 || (a < 128 && !(o[0] === 128 && o[1] === 128 && o[2] === 255))) { bad.push(f); break; }
      const n = N.decodeNormal(o[0], o[1], o[2]);
      if (!n.every(Number.isFinite) || n[2] <= 0 || Math.abs(Math.hypot(...n) - 1) > 0.02) { bad.push(f); break; }
    }
  }
  check(`6a the repo's style examples (${read}): every pixel opaque, transparent ones flat, every normal valid and facing out`, read >= 5 && bad.length === 0, bad);
  const sheet = blank(1024, 1024), cells = [];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) { disc(sheet, c * 256 + 128, r * 256 + 128, 100); cells.push({ x: c * 256, y: r * 256, w: 256, h: 256 }); }
  const t0 = performance.now(); N.normalMap(sheet, cells); const ms = performance.now() - t0;
  check('6b a 1024 px sheet of sixteen 256 px frames takes under 1.5 s here (the page does it in slices)', ms < 1500, Math.round(ms));
  const one = blank(256, 256); disc(one, 128, 128, 100);
  const out = new Uint8ClampedArray(256 * 256 * 4);
  N.normalCell(one, { x: 0, y: 0, w: 256, h: 256 }, out);
  check('6c one cell can be made on its own, into a given picture, so the page can do one cell per slice', same([...out], [...N.normalMap(one, whole(one)).data]));
}

console.log(`\n${failed} failed`);
process.exit(failed ? 1 : 0);
