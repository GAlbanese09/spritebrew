// scripts/normal-export-test.mjs
//
// Normal maps on Export, slice 2 (specs/normal-maps.md "What and where" and
// "Engines"; DESIGN room 2026-12-29-014 part 1; HQ 2026-12-29-053): with a
// normal map asked for, every sheet format writes a matching file beside
// each color PNG, from the same canvases, so every rect matches. Godot's
// starter scene gets the shader and the normal sheet; with the variants'
// palette swap too, one shader does both (HQ 2026-12-29-252: neither, swap
// only, light only, both). Without a normal map, nothing changes, memory
// included (REV-NM2-L1); raw frames use one slope (REV-NM2-L2); a normal
// map that fails leaves the color files, with a line. Runs the real
// exportEngine.ts under a stand-in DOM whose canvases hold pixels; downloads
// and zips are captured instead of saved. Run from the repo root:
// `node scripts/normal-export-test.mjs`. Bundles with esbuild into
// local/.normal-export-test/ (gitignored). Prints only case names and pass
// or fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'local', '.normal-export-test');
fs.mkdirSync(OUT_DIR, { recursive: true });

let failed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  ${JSON.stringify(detail).slice(0, 300)}`}`);
  if (!ok) failed++;
}

// ── A canvas that holds pixels ──
class PixelCanvas {
  constructor() { this._w = 300; this._h = 150; this.data = new Uint8ClampedArray(300 * 150 * 4); }
  get width() { return this._w; }
  set width(v) { this._w = Math.max(0, Math.trunc(Number(v)) || 0); this.data = new Uint8ClampedArray(this._w * this._h * 4); }
  get height() { return this._h; }
  set height(v) { this._h = Math.max(0, Math.trunc(Number(v)) || 0); this.data = new Uint8ClampedArray(this._w * this._h * 4); }
  getContext() {
    // Arrow functions keep this canvas as `this`.
    return {
      imageSmoothingEnabled: true,
      drawImage: (src, dx = 0, dy = 0) => {
        const sw = src.width ?? src.naturalWidth, sh = src.height ?? src.naturalHeight, sd = src.data ?? src.__data;
        for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
          const tx = x + dx, ty = y + dy;
          if (tx < 0 || ty < 0 || tx >= this._w || ty >= this._h) continue;
          const s = (y * sw + x) * 4, t = (ty * this._w + tx) * 4;
          if (sd[s + 3] === 0) continue;
          this.data.set(sd.subarray(s, s + 4), t);
        }
      },
      getImageData: (x, y, w, h) => {
        const out = new Uint8ClampedArray(w * h * 4);
        for (let r = 0; r < h; r++) out.set(this.data.subarray(((y + r) * this._w + x) * 4, ((y + r) * this._w + x + w) * 4), r * w * 4);
        return { width: w, height: h, data: out };
      },
      putImageData: (img, x = 0, y = 0) => {
        for (let r = 0; r < img.height; r++) this.data.set(img.data.subarray(r * img.width * 4, (r + 1) * img.width * 4), ((y + r) * this._w + x) * 4);
      },
      fillRect() {},
      clearRect() {},
    };
  }
}
globalThis.document = { createElement: (tag) => { if (tag !== 'canvas') throw new Error(tag); return new PixelCanvas(); } };
globalThis.ImageData ??= class ImageData { constructor(data, width, height) { this.data = data; this.width = width; this.height = height; } };

// The images: "px:<w>x<h>:<r>#<animation id>" is a w by h picture with a disc
// of radius r in its middle. Each load is logged with its animation's id.
const STUB_SPRITE_UTILS = `
export async function loadImage(url) {
  const m = /^px:(\\d+)x(\\d+):(\\d+)(?:#([\\w-]+))?$/.exec(url);
  if (!m) throw new Error('bad url ' + url);
  (globalThis.__exportLog ??= []).push('load:' + (m[4] ?? ''));
  const w = Number(m[1]), h = Number(m[2]), r = Number(m[3]), d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if ((x + 0.5 - w / 2) ** 2 + (y + 0.5 - h / 2) ** 2 <= r * r) d.set([180, 90, 40, 255], (y * w + x) * 4);
  }
  return { naturalWidth: w, naturalHeight: h, __data: d };
}
`;
// downloadUtils, as the real one lays sheets out; blobs carry their pixels.
const STUB_DOWNLOADS = `
const captured = (globalThis.__exportCaptured ??= []);
const next2 = (n) => { let p = 1; while (p < n) p *= 2; return p; };
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
export function sanitizeFilename(s) { return String(s).replace(/[^a-z0-9_-]+/gi, '_') || 'sheet'; }
export function resizeFrame(c, w, h) { const o = canvas(w, h); o.getContext('2d').drawImage(c, 0, 0); return o; }
export function assembleGridSheet(frames, columns, padding, powerOfTwo) {
  const fw = frames[0].width, fh = frames[0].height, rows = Math.ceil(frames.length / columns);
  let W = columns * fw + (columns - 1) * padding, H = rows * fh + (rows - 1) * padding;
  if (powerOfTwo) { W = next2(W); H = next2(H); }
  const s = canvas(W, H), ctx = s.getContext('2d');
  frames.forEach((f, i) => ctx.drawImage(f, (i % columns) * (fw + padding), Math.floor(i / columns) * (fh + padding)));
  return s;
}
export function assembleStripSheet(frames) {
  const s = canvas(frames.reduce((a, f) => a + f.width, 0), frames[0].height), ctx = s.getContext('2d');
  let x = 0; for (const f of frames) { ctx.drawImage(f, x, 0); x += f.width; }
  return s;
}
export async function canvasToBlob(c) { (globalThis.__exportLog ??= []).push('blob'); return { png: true, width: c.width, height: c.height, data: new Uint8ClampedArray(c.data) }; }
export function downloadFile(data, name) { captured.push({ zip: null, files: [{ name, data }] }); }
export async function downloadAsZip(files, name) { captured.push({ zip: name, files }); }
`;
fs.writeFileSync(path.join(OUT_DIR, 'downloadUtils.stub.mjs'), STUB_DOWNLOADS);
fs.writeFileSync(path.join(OUT_DIR, 'spriteUtils.stub.mjs'), STUB_SPRITE_UTILS);
const stubs = {
  name: 'stubs',
  setup(b) {
    b.onResolve({ filter: /^@\/lib\/downloadUtils$/ }, () => ({ path: path.join(OUT_DIR, 'downloadUtils.stub.mjs') }));
    b.onResolve({ filter: /^@\/lib\/spriteUtils$/ }, () => ({ path: path.join(OUT_DIR, 'spriteUtils.stub.mjs') }));
  },
};
// Switches to make the normal map fail, as a canvas past the browser's limit
// would: every time, or after a number of maps made.
const failSwitch = {
  name: 'fail-switch',
  setup(b) {
    b.onLoad({ filter: /src[\\/]lib[\\/]normalExport\.ts$/ }, (a) => {
      // normalCanvas made a cell per task is async (AUDIT S4NM-L3); the switch wraps it either way.
      const src = fs.readFileSync(a.path, 'utf8'), asyncAt = 'export async function normalCanvas(', syncAt = 'export function normalCanvas(';
      const isAsync = src.includes(asyncAt);
      if (!isAsync && !src.includes(syncAt)) throw new Error('normalCanvas is gone');
      const guard = 'const g = globalThis as { __failNormal?: boolean; __normalsLeft?: number }; if (g.__failNormal) throw new Error("the canvas limit"); if (g.__normalsLeft !== undefined && g.__normalsLeft-- <= 0) throw new Error("the canvas limit");';
      return { contents: isAsync
        ? src.replace(asyncAt, `export async function normalCanvas(...a: Parameters<typeof normalCanvasReal>): Promise<HTMLCanvasElement> { ${guard} return normalCanvasReal(...a); }\nasync function normalCanvasReal(`)
        : src.replace(syncAt, `export function normalCanvas(...a: Parameters<typeof normalCanvasReal>): HTMLCanvasElement { ${guard} return normalCanvasReal(...a); }\nfunction normalCanvasReal(`), loader: 'ts' };
    });
  },
};
async function load(entry, name, plugins = []) {
  const outfile = path.join(OUT_DIR, `${name}.mjs`);
  await build({ entryPoints: [path.join(ROOT, entry)], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent', alias: { '@': path.join(ROOT, 'src') }, plugins });
  return import(pathToFileURL(outfile).href);
}
let engine, N, X, SW, W;
try {
  engine = await load('src/lib/exportEngine.ts', 'exportEngine', [stubs, failSwitch]);
  N = await load('src/lib/normalMap.ts', 'normalMap');
  X = await load('src/lib/normalExport.ts', 'normalExport');
  SW = await load('src/lib/paletteSwap.ts', 'paletteSwap');
  W = await load('src/lib/normalMapWords.ts', 'normalMapWords');
} catch (err) {
  check('the modules build', false, String(err).slice(0, 200));
  console.log(`\n${failed} failed`);
  process.exit(1);
}
const captured = (globalThis.__exportCaptured ??= []);
const last = () => captured[captured.length - 1].files;
const file = (files, name) => files.find((f) => f.name === name);
const names = (files) => files.map((f) => f.name).sort();
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

function anim(id, name, n, size = '32x32', r = 10) {
  return { id, name, type: 'walk', fps: 8, loop: true, frames: Array.from({ length: n }, (_, i) => ({ id: `${id}-${i}`, size, r })) };
}
function opts(anims, extra = {}) {
  const m = new Map();
  for (const a of anims) for (const f of a.frames) m.set(f.id, `px:${f.size}:${f.r}#${a.id}`);
  return { animations: anims, frameDataUrls: m, frameWidth: 32, frameHeight: 32, padding: 0, powerOfTwo: false, includeMetadata: true, sheetName: 'hero', ...extra };
}
/** The normal map the library gives for a captured color PNG, with the cells written in the export. */
function expected(blob, cells, slopePx, strength = 0.5) {
  return N.normalMap({ width: blob.width, height: blob.height, data: blob.data }, cells, { slopePx, strength });
}

// ── 1. Off unless asked ──
{
  const walk = anim('w', 'Walk', 3);
  await engine.exportTexturePacker(opts([walk]));
  check('1a without a normal map, nothing new is written (TexturePacker)', same(names(last()), ['hero.json', 'hero.png']), names(last()));
  await engine.exportGodot(opts([walk]));
  const scene = file(last(), 'hero.tscn').data;
  check('1b without a normal map, the Godot starter scene is as before: no material', !/material|ShaderMaterial|gdshader/.test(scene) && /load_steps=2/.test(scene) && !file(last(), 'hero_normal.png'));
}

// ── 2. TexturePacker and Aseprite: <sheet>_normal.png, the same size, the same rects ──
{
  // Idle fills its frames edge to edge, so a cell placed even 2 px off would change the map.
  const walk = anim('w', 'Walk', 3), idle = anim('i', 'Idle', 2, '32x32', 23);
  await engine.exportTexturePacker(opts([walk, idle], { normalMap: { strength: 0.5 }, padding: 2, powerOfTwo: true }));
  const files = last(), color = file(files, 'hero.png').data, normal = file(files, 'hero_normal.png')?.data;
  check('2a TexturePacker writes hero_normal.png beside hero.png', !!normal && same(names(files), ['hero.json', 'hero.png', 'hero_normal.png']), names(files));
  check('2b it has the color sheet\'s size, padding and power of two included', normal && normal.width === color.width && normal.height === color.height, normal && [normal.width, normal.height, color.width, color.height]);
  const json = JSON.parse(file(files, 'hero.json').data);
  const cells = Object.values(json.frames).map((f) => ({ x: f.frame.x, y: f.frame.y, w: f.frame.w, h: f.frame.h }));
  const slope = N.slopeFromDepth(Math.max(...cells.map((c) => N.cellDepth({ width: color.width, height: color.height, data: color.data }, c))));
  check('2c its pixels are the library\'s map of the color sheet, cell by cell as the JSON lays them out, at one slope from the deepest frame', normal && same([...normal.data], [...expected(color, cells, slope).data]));
}
{
  const walk = anim('w', 'Walk', 2);
  await engine.exportTexturePacker(opts([walk], { normalMap: { strength: 0.5 }, palette: { name: 'hero', colors: ['#b45a28'], indexed: true, snap: true, files: false } }));
  const files = last(), color = file(files, 'hero.png').data, normal = file(files, 'hero_normal.png')?.data;
  check('2d with the palette indexed, the color sheet is indexed and the normal map is still plain RGBA', color instanceof Blob && normal && normal.png === true, [typeof color, normal && normal.png]);
}
{
  const walk = anim('w', 'Walk', 4);
  await engine.exportAseprite(opts([walk], { normalMap: { strength: 0.5 } }));
  const files = last();
  check('2e Aseprite writes hero_normal.png beside hero.png and the .aseprite file', !!file(files, 'hero_normal.png') && !!file(files, 'hero.png') && !!file(files, 'hero.aseprite'), names(files));
}

// ── 3. Godot: the normal sheet, the shader, and the starter scene set up for light ──
{
  const walk = anim('w', 'Walk', 3);
  await engine.exportGodot(opts([walk], { normalMap: { strength: 0.5 } }));
  const files = last();
  check('3a Godot writes hero_normal.png and spritebrew_normal.gdshader', !!file(files, 'hero_normal.png') && !!file(files, 'spritebrew_normal.gdshader'), names(files));
  const shader = file(files, 'spritebrew_normal.gdshader')?.data ?? '';
  check('3b the shader reads the normal sheet, nearest, as NORMAL_MAP', shader === X.GODOT_NORMAL_SHADER && /shader_type canvas_item;/.test(shader) && /uniform sampler2D normal_sheet : filter_nearest;/.test(shader) && /NORMAL_MAP = texture\(normal_sheet, UV\)\.rgb;/.test(shader), shader);
  const scene = file(files, 'hero.tscn')?.data ?? '';
  check('3c one scene, not two: hero.tscn itself gets the material (no _lit scene)', !files.some((f) => /_lit\.tscn$/.test(f.name)) && /material = SubResource\("ShaderMaterial_normal"\)/.test(scene), scene);
  check('3d the scene loads the shader and the normal sheet, and hands the sheet to the shader',
    /\[gd_scene load_steps=5 format=3\]/.test(scene)
    && scene.includes('[ext_resource type="Shader" path="res://spritebrew_normal.gdshader" id="2"]')
    && scene.includes('[ext_resource type="Texture2D" path="res://hero_normal.png" id="3"]')
    && scene.includes('[sub_resource type="ShaderMaterial" id="ShaderMaterial_normal"]\nshader = ExtResource("2")\nshader_parameter/normal_sheet = ExtResource("3")'), scene);
  check('3e the scene keeps its nearest filter, its frames and its bottom pivot', /texture_filter = 1/.test(scene) && /sprite_frames = ExtResource\("1"\)/.test(scene) && /offset = Vector2\(-16, -32\)/.test(scene), scene);
  await engine.exportGodot(opts([walk], { normalMap: { strength: 0.5 }, includeMetadata: false }));
  check('3f without the Godot files, only the two pictures are written', same(names(last()), ['hero.png', 'hero_normal.png']), names(last()));
}

// ── 4. GameMaker and raw frames ──
{
  const walk = anim('w', 'Walk', 3, '32x32', 6), idle = anim('i', 'Idle', 2, '32x32', 15);
  await engine.exportGameMaker(opts([walk, idle], { normalMap: { strength: 0.5 } }));
  const files = last();
  check('4a GameMaker: each strip gets its own, named like Walk_normal_strip3.png', same(names(files), ['Idle_normal_strip2.png', 'Idle_strip2.png', 'Walk_normal_strip3.png', 'Walk_strip3.png']), names(files));
  const ws = file(files, 'Walk_strip3.png').data, wn = file(files, 'Walk_normal_strip3.png').data;
  const cells = [0, 1, 2].map((i) => ({ x: i * 32, y: 0, w: 32, h: 32 }));
  const is = file(files, 'Idle_strip2.png').data, pic = (b) => ({ width: b.width, height: b.height, data: b.data });
  const big = N.slopeFromDepth(N.cellDepth(pic(is), { x: 0, y: 0, w: 32, h: 32 })), small = N.slopeFromDepth(N.cellDepth(pic(ws), cells[0]));
  check('4b one slope for the whole export: the small figure\'s strip uses the big figure\'s depth', big !== small && wn.width === ws.width && same([...wn.data], [...expected(ws, cells, big).data]), { big, small });
}
{
  const walk = anim('w', 'Walk', 2);
  await engine.exportRawFrames({ ...opts([walk], { normalMap: { strength: 0.5 } }), includeManifest: true });
  const files = last();
  check('4c raw frames: each frame gets its own, named like Walk_00_normal.png', same(names(files), ['Walk_00.png', 'Walk_00_normal.png', 'Walk_01.png', 'Walk_01_normal.png', 'manifest.json']), names(files));
  const man = JSON.parse(file(files, 'manifest.json').data);
  check('4d the manifest lists the color frames as before', same(man.animations[0].files, ['Walk_00.png', 'Walk_01.png']));
}

// ── 4x. GameMaker: a normal strip never takes a color strip's name (AUDIT 2026-12-29-337, S4NM-L1) ──
{
  const walk = anim('w', 'walk', 4), wn = anim('n', 'walk normal', 4, '32x32', 6);
  await engine.exportGameMaker(opts([walk, wn], { normalMap: { strength: 0.5 } }));
  const files = last(), ns = names(files);
  const colorWn = file(files, 'walk_normal_strip4.png');
  check('4x GameMaker with "walk" and "walk normal": four files, every name its own; the color strip of "walk normal" is kept, walk\'s normal strip takes a free name that still ends in _strip4',
    files.length === 4 && new Set(ns).size === 4 && same(ns, ['walk_normal2_strip4.png', 'walk_normal_normal_strip4.png', 'walk_normal_strip4.png', 'walk_strip4.png'])
    && colorWn && colorWn.data.data[0] !== 128, ns);
}

// ── 5. Strength, and RPG Maker ──
{
  const walk = anim('w', 'Walk', 2);
  await engine.exportTexturePacker(opts([walk], { normalMap: { strength: 0 } }));
  const soft = file(last(), 'hero_normal.png').data;
  await engine.exportTexturePacker(opts([walk], { normalMap: { strength: 1 } }));
  const strong = file(last(), 'hero_normal.png').data;
  check('5a Strength reaches the file: Soft and Strong differ', !same([...soft.data], [...strong.data]));
  const rpg = anim('r', 'Down', 3);
  await engine.exportRPGMaker({ ...opts([rpg], { normalMap: { strength: 0.5 } }), rpgFrameWidth: 32, rpgFrameHeight: 32, directionMap: ['r', 'r', 'r', 'r'] });
  const rpgFiles = last();
  check('5b RPG Maker never gets a normal map', rpgFiles.length >= 1 && rpgFiles.some((f) => /\.png$/.test(f.name)) && !rpgFiles.some((f) => /normal/.test(f.name)), names(rpgFiles));
}

// ── 6. The names ──
check('6a the names: <sheet>_normal.png, <anim>_normal_strip<n>.png, <anim>_<nn>_normal.png',
  X.normalSheetName('hero') === 'hero_normal.png' && X.normalStripName('Walk', 8) === 'Walk_normal_strip8.png' && X.normalFrameName('Walk', 3) === 'Walk_03_normal.png');

// ── 7. Godot: neither, swap only, light only, both (HQ 2026-12-29-252) ──
// The scenes for neither, swap only and light only are the accepted ones,
// byte for byte (BUILD-2's tree 8797cd5f; slice 2, tree 7f554f8c).
const SCENE_NEITHER = [
    '[gd_scene load_steps=2 format=3]',
    '',
    '[ext_resource type="SpriteFrames" path="res://hero.tres" id="1"]',
    '',
    '[node name="hero" type="AnimatedSprite2D"]',
    'texture_filter = 1',
    'sprite_frames = ExtResource("1")',
    'animation = &"Walk"',
    'autoplay = "Walk"',
    'centered = false',
    'offset = Vector2(-16, -32)',
    '',
  ].join('\n');
const SCENE_SWAP = [
    '[gd_scene load_steps=6 format=3]',
    '',
    '[ext_resource type="SpriteFrames" path="res://hero.tres" id="1"]',
    '[ext_resource type="Shader" path="res://palette_swap.gdshader" id="2"]',
    '[ext_resource type="Texture2D" path="res://hero_indexed.png" id="3"]',
    '[ext_resource type="Texture2D" path="res://hero_palettes.png" id="4"]',
    '',
    '[sub_resource type="ShaderMaterial" id="palette_swap"]',
    'shader = ExtResource("2")',
    'shader_parameter/index_sheet = ExtResource("3")',
    'shader_parameter/palette = ExtResource("4")',
    'shader_parameter/palette_row = 0',
    'shader_parameter/palette_bands = 1',
    '',
    '[node name="hero" type="AnimatedSprite2D"]',
    'material = SubResource("palette_swap")',
    'texture_filter = 1',
    'sprite_frames = ExtResource("1")',
    'animation = &"Walk"',
    'autoplay = "Walk"',
    'centered = false',
    'offset = Vector2(-16, -32)',
    'metadata/palette_rows = PackedStringArray("original", "Green")',
    '',
  ].join('\n');
const SCENE_LIGHT = [
    '[gd_scene load_steps=5 format=3]',
    '',
    '[ext_resource type="SpriteFrames" path="res://hero.tres" id="1"]',
    '[ext_resource type="Shader" path="res://spritebrew_normal.gdshader" id="2"]',
    '[ext_resource type="Texture2D" path="res://hero_normal.png" id="3"]',
    '',
    '[sub_resource type="ShaderMaterial" id="ShaderMaterial_normal"]',
    'shader = ExtResource("2")',
    'shader_parameter/normal_sheet = ExtResource("3")',
    '',
    '[node name="hero" type="AnimatedSprite2D"]',
    'texture_filter = 1',
    'sprite_frames = ExtResource("1")',
    'material = SubResource("ShaderMaterial_normal")',
    'animation = &"Walk"',
    'autoplay = "Walk"',
    'centered = false',
    'offset = Vector2(-16, -32)',
    '',
  ].join('\n');
const SCENE_BOTH = [
    '[gd_scene load_steps=7 format=3]',
    '',
    '[ext_resource type="SpriteFrames" path="res://hero.tres" id="1"]',
    '[ext_resource type="Shader" path="res://palette_swap_lit.gdshader" id="2"]',
    '[ext_resource type="Texture2D" path="res://hero_indexed.png" id="3"]',
    '[ext_resource type="Texture2D" path="res://hero_palettes.png" id="4"]',
    '[ext_resource type="Texture2D" path="res://hero_normal.png" id="5"]',
    '',
    '[sub_resource type="ShaderMaterial" id="palette_swap"]',
    'shader = ExtResource("2")',
    'shader_parameter/index_sheet = ExtResource("3")',
    'shader_parameter/palette = ExtResource("4")',
    'shader_parameter/palette_row = 0',
    'shader_parameter/palette_bands = 1',
    'shader_parameter/normal_sheet = ExtResource("5")',
    '',
    '[node name="hero" type="AnimatedSprite2D"]',
    'material = SubResource("palette_swap")',
    'texture_filter = 1',
    'sprite_frames = ExtResource("1")',
    'animation = &"Walk"',
    'autoplay = "Walk"',
    'centered = false',
    'offset = Vector2(-16, -32)',
    'metadata/palette_rows = PackedStringArray("original", "Green")',
    '',
  ].join('\n');
const palette = { id: 'p1', name: 'hero', colors: ['#b45a28'], rows: [[0]] };
const variants = [{ id: 'v1', name: 'Green', shifts: [{ row: 0, hue: 120, brightness: 0, places: [0], colors: ['#b45a28'] }] }];
const paletteSwap = { palette, variants };
const LIT_LINES = ['uniform sampler2D normal_sheet : filter_nearest;', '\tNORMAL_MAP = texture(normal_sheet, UV).rgb;'];
{
  const walk = anim('w', 'Walk', 3);
  await engine.exportGodot(opts([walk]));
  let files = last();
  check('7a neither: the sheet, its SpriteFrames and the starter scene, as today', same(names(files), ['hero.png', 'hero.tres', 'hero.tscn']) && file(files, 'hero.tscn').data === SCENE_NEITHER, names(files));
  await engine.exportGodot(opts([walk], { paletteSwap }));
  files = last();
  const swapPalettes = file(files, 'hero_palettes.png')?.data;
  check('7b swap only: the swap\'s three files and its scene, as accepted, and nothing of the light', same(names(files), ['hero.png', 'hero.tres', 'hero.tscn', 'hero_indexed.png', 'hero_palettes.png', 'palette_swap.gdshader']) && file(files, 'palette_swap.gdshader').data === SW.PALETTE_SWAP_SHADER && file(files, 'hero.tscn').data === SCENE_SWAP, names(files));
  await engine.exportGodot(opts([walk], { normalMap: { strength: 0.5 } }));
  files = last();
  const lightNormal = file(files, 'hero_normal.png')?.data;
  check('7c light only: the normal sheet, its shader and its scene, as accepted, and nothing of the swap', same(names(files), ['hero.png', 'hero.tres', 'hero.tscn', 'hero_normal.png', 'spritebrew_normal.gdshader']) && file(files, 'spritebrew_normal.gdshader').data === X.GODOT_NORMAL_SHADER && file(files, 'hero.tscn').data === SCENE_LIGHT, names(files));
  await engine.exportGodot(opts([walk], { paletteSwap, normalMap: { strength: 0.5 } }));
  files = last();
  check('7d both: the swap\'s two pictures, the normal sheet, and one shader, not two', same(names(files), ['hero.png', 'hero.tres', 'hero.tscn', 'hero_indexed.png', 'hero_normal.png', 'hero_palettes.png', 'palette_swap_lit.gdshader']), names(files));
  const scene = file(files, 'hero.tscn')?.data ?? '';
  check('7e both: one material on the node, the swap\'s, and it is handed the normal sheet too', scene === SCENE_BOTH && (scene.match(/^material = /gm) ?? []).length === 1, scene);
  const litShader = file(files, 'palette_swap_lit.gdshader')?.data ?? '';
  const litLines = litShader.split('\n'), swapLines = SW.PALETTE_SWAP_SHADER.split('\n');
  const colorAt = litLines.findIndex((l) => l.startsWith('\tCOLOR = '));
  check('7f the one shader is the swap\'s, modulate and all, plus the normal sheet read as NORMAL_MAP at the same UV',
    LIT_LINES.every((l) => litLines.includes(l))
    && same(litLines.filter((l) => !LIT_LINES.includes(l)).filter((_, i) => i !== 2), swapLines.filter((_, i) => i !== 2))
    && litLines[2] === '// SpriteBrew\'s palette swap with a normal map, for Godot 4. Add a PointLight2D to see the light.'
    && litLines.indexOf(LIT_LINES[0]) < litLines.indexOf('void vertex() {')
    && litLines.indexOf(LIT_LINES[1]) === colorAt + 1 && litLines[colorAt + 2] === '}', litShader);
  const c = file(files, 'hero.png')?.data, ix = file(files, 'hero_indexed.png')?.data, nm = file(files, 'hero_normal.png')?.data;
  check('7g both: the color, index and normal sheets are one size, so one UV reads all three', c && ix && nm && c.width === ix.width && c.width === nm.width && c.height === ix.height && c.height === nm.height);
  check('7h both: the normal sheet and the palettes are the same as with each alone', nm && lightNormal && swapPalettes && same([...nm.data], [...lightNormal.data]) && same([...file(files, 'hero_palettes.png').data.data], [...swapPalettes.data]));
  let guard = false;
  try { X.litSwapShader('shader_type canvas_item;\n'); } catch { guard = true; }
  check('7i a swap shader without the places the light goes is refused, not passed on without the light', typeof X.litSwapShader === 'function' && guard);
  check('7j the lit swap reads its palette as color too (source_color), and the index and normal sheets as data (PILOT 2026-12-30-064 case 6; HQ -065)',
    litLines.includes('uniform sampler2D palette : source_color, filter_nearest;') && litLines.includes('uniform sampler2D index_sheet : filter_nearest;') && litLines.includes('uniform sampler2D normal_sheet : filter_nearest;'), litShader);
}

// ── 8. Without a normal map, one animation at a time as before (REV-NM2-L1) ──
{
  const walk = anim('w', 'Walk', 3), idle = anim('i', 'Idle', 2);
  const log = (globalThis.__exportLog ??= []);
  log.length = 0;
  await engine.exportGameMaker(opts([walk, idle]));
  check('8a GameMaker without a normal map writes Walk\'s strip before it loads Idle', log.indexOf('blob') >= 0 && log.indexOf('load:i') > log.indexOf('blob'), log.slice(0, 10));
  log.length = 0;
  await engine.exportRawFrames({ ...opts([walk, idle]), includeManifest: true });
  check('8b raw frames without a normal map writes Walk\'s frames before it loads Idle', log.indexOf('blob') >= 0 && log.indexOf('load:i') > log.indexOf('blob'), log.slice(0, 10));
}

// ── 9. Raw frames: one slope for the whole export (REV-NM2-L2) ──
{
  const walk = anim('w', 'Walk', 2, '32x32', 6), idle = anim('i', 'Idle', 2, '32x32', 15);
  await engine.exportRawFrames({ ...opts([walk, idle], { normalMap: { strength: 0.5 } }), includeManifest: false });
  const files = last(), pic = (b) => ({ width: b.width, height: b.height, data: b.data }), cell = { x: 0, y: 0, w: 32, h: 32 };
  const wc = file(files, 'Walk_00.png').data, wn = file(files, 'Walk_00_normal.png').data, ic = file(files, 'Idle_01.png').data, inn = file(files, 'Idle_01_normal.png').data;
  const big = N.slopeFromDepth(N.cellDepth(pic(ic), cell)), small = N.slopeFromDepth(N.cellDepth(pic(wc), cell));
  check('9a raw frames: the small figure\'s frame uses the big figure\'s depth, as the big one does', big !== small && same([...wn.data], [...expected(wc, [cell], big).data]) && same([...inn.data], [...expected(ic, [cell], big).data]), { big, small });
}

// ── 10. A normal map that fails leaves the color files, with a line (REV 2026-12-29-233 nit) ──
{
  // The exporter's own console line for a skipped normal map is expected here.
  const warn = console.warn;
  console.warn = () => {};
  const walk = anim('w', 'Walk', 2), idle = anim('i', 'Idle', 2);
  const nm = { normalMap: { strength: 0.5 } };
  const cases = [
    ['TexturePacker', (o) => engine.exportTexturePacker(opts([walk], o))],
    ['Aseprite', (o) => engine.exportAseprite(opts([walk], o))],
    ['GameMaker', (o) => engine.exportGameMaker(opts([walk, idle], o))],
    ['raw frames', (o) => engine.exportRawFrames({ ...opts([walk, idle], o), includeManifest: true })],
    ['Godot', (o) => engine.exportGodot(opts([walk], o))],
  ];
  for (const [label, run] of cases) {
    await run({});
    const plain = names(last());
    const ok = await run(nm);
    const fine = ok?.warnings ?? null;
    globalThis.__failNormal = true;
    let result = null, threw = null;
    try { result = await run(nm); } catch (err) { threw = String(err); } finally { globalThis.__failNormal = false; }
    const lines = (result?.warnings ?? []).filter((w) => w === W.NORMAL_FAILED);
    check(`10 ${label}: the color files still come, with one line saying the normal map could not be made`, !threw && W.NORMAL_FAILED !== undefined && same(names(last()), plain) && lines.length === 1 && Array.isArray(fine) && !fine.includes(W.NORMAL_FAILED), threw ?? names(last()));
  }
  globalThis.__failNormal = true;
  try {
    await engine.exportGodot(opts([walk], nm));
    const lightScene = file(last(), 'hero.tscn')?.data;
    await engine.exportGodot(opts([walk], { ...nm, paletteSwap }));
    const both = last();
    check('10 Godot: a failed normal map leaves the scene as without one, the swap\'s with the swap\'s own shader', lightScene === SCENE_NEITHER && file(both, 'hero.tscn')?.data === SCENE_SWAP && !!file(both, 'palette_swap.gdshader'), names(both));
  } catch (err) {
    check('10 Godot: a failed normal map leaves the scene as without one, the swap\'s with the swap\'s own shader', false, String(err));
  } finally { globalThis.__failNormal = false; }
  for (const [label, run] of cases.filter(([l]) => l === 'GameMaker' || l === 'raw frames')) {
    await run({});
    const plain = names(last());
    globalThis.__normalsLeft = 1;
    let result = null;
    try { result = await run(nm); } catch { result = null; } finally { delete globalThis.__normalsLeft; }
    check(`10 ${label}: when only the first map can be made, none is kept, so the line stays true`, same(names(last()), plain) && (result?.warnings ?? []).includes(W.NORMAL_FAILED), names(last()));
  }
  console.warn = warn;
  check('10 the words', W.NORMAL_FAILED === 'Could not make the normal map, so this download has the color files only.');
}

// ── 11. AUDIT S4NM-L3: normal maps a cell per task, so the page answers while they are made ──
// The longest stretch the export holds the page, read as the longest gap
// between the ticks of a chain of zero-delay timers running beside it. Round
// 1 measured 155 ms for 64 frames of 128 px made in one go.
// REV-S6L-L1: in this node stand-in one 128 px cell alone takes 20 to 40 ms
// on a busy machine (11a failed 3 runs in 8 at 25 ms), so 11a and 11f hold
// to HQ's bar, 50 ms, and the best of three runs counts. Made in one go, the
// slope and the sheet hold the page 100 ms or more on every run, so the bar
// still catches it.
{
  const HOLD_BAR_MS = 50;
  const longestHold = async (work) => {
    let last = performance.now(), longest = 0, on = true;
    const tick = () => { const now = performance.now(); longest = Math.max(longest, now - last); last = now; if (on) setTimeout(tick, 0); };
    setTimeout(tick, 0);
    const t0 = performance.now();
    const out = await work();
    on = false;
    longest = Math.max(longest, performance.now() - last);
    return { out, longest, total: performance.now() - t0 };
  };
  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const frames = Array.from({ length: 64 }, (_, k) => {
    const c = canvas(128, 128), ctx = c.getContext('2d'), img = ctx.getImageData(0, 0, 128, 128);
    for (let y = 8 + (k % 7); y < 120; y++) for (let x = 12; x < 116 - (k % 5); x++) { const o = (y * 128 + x) * 4; img.data[o] = 90 + k; img.data[o + 1] = 60; img.data[o + 2] = 40; img.data[o + 3] = 255; }
    ctx.putImageData(img, 0, 0);
    return c;
  });
  const columns = 8, sheet = canvas(128 * columns, 128 * 8), sctx = sheet.getContext('2d');
  frames.forEach((f, i) => sctx.drawImage(f, (i % columns) * 128, Math.floor(i / columns) * 128));
  const cells = X.gridCells(64, columns, 128, 128, 0);
  let slope, normal;
  const holds = [];
  for (let run = 0; run < 3; run++) {
    slope = await longestHold(async () => X.exportSlope(frames));
    normal = await longestHold(async () => X.normalCanvas(sheet, cells, slope.out, { strength: 0.5 }));
    holds.push({ slope: [Math.round(slope.longest), Math.round(slope.total)], normal: [Math.round(normal.longest), Math.round(normal.total)] });
    if (slope.longest < HOLD_BAR_MS && normal.longest < HOLD_BAR_MS) break;
  }
  const want = N.normalMap({ width: sheet.width, height: sheet.height, data: sheet.getContext('2d').getImageData(0, 0, sheet.width, sheet.height).data }, cells, { slopePx: slope.out, strength: 0.5 });
  const got = normal.out?.getContext ? normal.out.getContext('2d').getImageData(0, 0, sheet.width, sheet.height).data : null;
  check('11a S4NM-L3 64 frames of 128 px: the export\'s slope and its normal sheet each hold the page under 50 ms at a time (HQ\'s bar, the best of three runs; REV-S6L-L1)', slope.longest < HOLD_BAR_MS && normal.longest < HOLD_BAR_MS, holds);
  check('11b and the normal sheet made a cell at a time is the library\'s, pixel for pixel, at the same slope', !!got && same([...got], [...want.data]) && slope.out === N.slopeFromDepth(Math.max(...frames.map((f) => N.cellDepth({ width: 128, height: 128, data: f.data }, { x: 0, y: 0, w: 128, h: 128 })))));
  // REV-S6L-M1: a turn by message, never by a timer, only when about 8 ms have gone, with one clock for
  // every call, so many small frames finish near the time made in one go, and frames made one by one
  // still give the page its turns.
  const src = fs.readFileSync(path.join(ROOT, 'src/lib/normalExport.ts'), 'utf8');
  check('11d REV-S6L-M1 the page is given its turn by a message, never by a timer, about every 8 ms', !/setTimeout|setInterval/.test(src) && /new MessageChannel\(\)/.test(src) && X.SLICE_MS === 8);
  const small = Array.from({ length: 400 }, (_, k) => {
    const c = canvas(32, 32), ctx = c.getContext('2d'), img = ctx.getImageData(0, 0, 32, 32);
    for (let y = 3 + (k % 5); y < 30; y++) for (let x = 4; x < 28 - (k % 3); x++) { const o = (y * 32 + x) * 4; img.data[o] = 60 + (k % 150); img.data[o + 1] = 90; img.data[o + 2] = 40; img.data[o + 3] = 255; }
    ctx.putImageData(img, 0, 0);
    return c;
  });
  const sCols = 20, sSheet = canvas(32 * sCols, 32 * 20), ssctx = sSheet.getContext('2d');
  small.forEach((f, i) => ssctx.drawImage(f, (i % sCols) * 32, Math.floor(i / sCols) * 32));
  const sCells = X.gridCells(400, sCols, 32, 32, 0);
  const sPx = { width: sSheet.width, height: sSheet.height, data: sSheet.getContext('2d').getImageData(0, 0, sSheet.width, sSheet.height).data };
  const oneGo = () => { const t0 = performance.now(); let d = 0; for (const f of small) d = Math.max(d, N.cellDepth({ width: 32, height: 32, data: f.data }, { x: 0, y: 0, w: 32, h: 32 })); N.normalMap(sPx, sCells, { slopePx: N.slopeFromDepth(d), strength: 0.5 }); return performance.now() - t0; };
  const sliced = async () => { const t0 = performance.now(); const sl = await X.exportSlope(small); await X.normalCanvas(sSheet, sCells, sl, { strength: 0.5 }); return performance.now() - t0; };
  let base = Infinity, ours = Infinity;
  for (let k = 0; k < 3; k++) { base = Math.min(base, oneGo()); ours = Math.min(ours, await sliced()); }
  check('11e REV-S6L-M1 400 frames of 32 px: the slope and the sheet in slices finish near the time made in one go (within a quarter, and 25 ms)', ours <= base * 1.25 + 25, { base: Math.round(base), ours: Math.round(ours) });
  // And it gives a turn only when one is due: counted by the channels it opens.
  const RealChannel = globalThis.MessageChannel;
  let turns = 0;
  globalThis.MessageChannel = class extends RealChannel { constructor() { super(); turns++; } };
  const tc0 = performance.now();
  try { const sl = await X.exportSlope(small); await X.normalCanvas(sSheet, sCells, sl, { strength: 0.5 }); } finally { globalThis.MessageChannel = RealChannel; }
  const tcMs = performance.now() - tc0;
  check('11g and only when about 8 ms have gone: the turns are about the time taken over 8 ms, not one per frame and cell', turns >= 1 && turns <= tcMs / 8 + 3, { turns, ms: Math.round(tcMs) });
  let rawHold;
  const rawHolds = [];
  for (let run = 0; run < 3; run++) {
    rawHold = await longestHold(async () => { for (const f of frames) await X.normalCanvas(f, [{ x: 0, y: 0, w: 128, h: 128 }], slope.out, { strength: 0.5 }); });
    rawHolds.push([Math.round(rawHold.longest), Math.round(rawHold.total)]);
    if (rawHold.longest < HOLD_BAR_MS) break;
  }
  check('11f 64 frames of 128 px made one by one, as raw frames and GameMaker make them, still give the page a turn: one clock across calls (under 50 ms, the best of three runs)', rawHold.longest < HOLD_BAR_MS, rawHolds);
  const one = canvas(1, 1);
  const tiny = await X.normalCanvas(one, [], slope.out, { strength: 0.5 });
  check('11c a sheet with no cells is flat and opaque, as before', [...tiny.getContext('2d').getImageData(0, 0, 1, 1).data].join() === '128,128,255,255');
}

console.log(`\n${failed} failed`);
process.exit(failed ? 1 : 0);
