// scripts/export-engine-test.mjs
//
// Behaviour tests for src/lib/exportEngine.ts's TexturePacker and Godot
// exporters (W3; audit r1 on PR #45): the files they write, run on the real
// module under a stand-in DOM. Canvases truncate fractional sizes as real
// ones do; downloads and zips are captured instead of saved. Covers the tag
// ranges when a frame has no image, whole-pixel rects for a fractional frame
// size, and the .tres's speed, loop and name literals. Run from the repo
// root: `node scripts/export-engine-test.mjs`. Bundles with esbuild into
// local/.export-engine-test/ (gitignored). Prints only case names and pass or
// fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'local', '.export-engine-test');
fs.mkdirSync(OUT_DIR, { recursive: true });

// Stand-ins for the two browser-bound modules exportEngine imports.
const STUB_DOWNLOADS = `
const captured = (globalThis.__exportCaptured ??= []);
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
export function sanitizeFilename(s) { return String(s).replace(/[^a-z0-9_-]+/gi, '_') || 'sheet'; }
export function resizeFrame(_c, w, h) { return canvas(w, h); }
export function assembleGridSheet(frames, cols, padding) {
  const fw = frames[0].width, fh = frames[0].height, rows = Math.ceil(frames.length / cols);
  return canvas(cols * fw + (cols - 1) * padding, rows * fh + (rows - 1) * padding);
}
export function assembleStripSheet(frames) { return canvas(frames.reduce((a, f) => a + f.width, 0), frames[0].height); }
export async function canvasToBlob(c) { return { png: true, w: c.width, h: c.height }; }
export function downloadFile(data, name) { captured.push({ name, data }); }
export async function downloadAsZip(files, name) { captured.push({ zip: name, files }); }
`;
const STUB_SPRITE_UTILS = `
// A frame's data URL is "img:<w>x<h>"; the image has that natural size.
export async function loadImage(url) {
  const m = /^img:(\\d+)x(\\d+)$/.exec(url);
  if (!m) throw new Error('bad url ' + url);
  return { naturalWidth: Number(m[1]), naturalHeight: Number(m[2]) };
}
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

// A canvas whose width and height truncate, like a real one.
class FakeCanvas {
  constructor() { this._w = 300; this._h = 150; }
  get width() { return this._w; }
  set width(v) { this._w = Math.max(0, Math.trunc(Number(v)) || 0); }
  get height() { return this._h; }
  set height(v) { this._h = Math.max(0, Math.trunc(Number(v)) || 0); }
  getContext() {
    const w = () => this._w;
    const h = () => this._h;
    return {
      imageSmoothingEnabled: true,
      drawImage() { globalThis.__draws = (globalThis.__draws ?? 0) + 1; },
      getImageData() { return { width: w(), height: h(), data: new Uint8ClampedArray(w() * h() * 4) }; },
      putImageData() {},
      fillRect() {},
      clearRect() {},
    };
  }
}
globalThis.document = { createElement: (tag) => { if (tag !== 'canvas') throw new Error(tag); return new FakeCanvas(); } };

const outfile = path.join(OUT_DIR, 'exportEngine.mjs');
await build({
  entryPoints: [path.join(ROOT, 'src/lib/exportEngine.ts')],
  bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent',
  alias: { '@': path.join(ROOT, 'src') },
  plugins: [stubs],
});
const engine = await import(pathToFileURL(outfile).href);
const captured = (globalThis.__exportCaptured ??= []);

let failed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  ${JSON.stringify(detail)}`}`);
  if (!ok) failed++;
}

function anim(id, name, n, { fps = 8, loop = true, missing = [], size = '32x32' } = {}) {
  return { id, name, type: 'walk', fps, loop, frames: Array.from({ length: n }, (_, i) => ({ id: `${id}-${i}`, missing: missing.includes(i), size })) };
}
function urls(...anims) {
  const m = new Map();
  for (const a of anims) for (const f of a.frames) if (!f.missing) m.set(f.id, `img:${f.size}`);
  return m;
}
function opts(anims, extra = {}) {
  return { animations: anims, frameDataUrls: urls(...anims), frameWidth: 32, frameHeight: 32, padding: 0, powerOfTwo: false, includeMetadata: true, sheetName: 'sheet', ...extra };
}
function lastZipText(suffix) {
  const z = captured[captured.length - 1];
  const f = z.files.find((x) => x.name.endsWith(suffix));
  return f ? f.data : null;
}

// 1. TexturePacker tags follow the frames written.
{
  const walk = anim('w', 'Walk', 3, { missing: [1] });
  const idle = anim('i', 'Idle', 2);
  await engine.exportTexturePacker(opts([walk, idle]));
  const json = JSON.parse(lastZipText('.json'));
  const tags = json.meta.frameTags.map((t) => [t.name, t.from, t.to]);
  check('TexturePacker: a frame with no image shortens only its own tag', JSON.stringify(tags) === JSON.stringify([['Walk', 0, 1], ['Idle', 2, 3]]), tags);
  check('TexturePacker: as many frames as written (4)', Object.keys(json.frames).length === 4, Object.keys(json.frames).length);
}

// 2. A fractional frame size: rects in whole pixels, on the canvases.
{
  const walk = anim('w', 'Walk', 4);
  await engine.exportTexturePacker(opts([walk], { frameWidth: 32.5, frameHeight: 32.5, padding: 1 }));
  const json = JSON.parse(lastZipText('.json'));
  const rects = Object.values(json.frames).map((f) => f.frame);
  check('TexturePacker: a 32.5 frame size writes 32 px rects', rects.every((r) => r.w === 32 && r.h === 32), rects[0]);
  check('TexturePacker: every rect is in whole pixels', rects.every((r) => Object.values(r).every(Number.isInteger)), rects);
  check('TexturePacker: the second column starts at 33 (32 + padding 1)', rects[1].x === 33, rects[1]);
}

// 3. Godot .tres literals.
{
  const walk = anim('w', 'Walk "fast" \\ run', 2, { fps: 12.5, loop: false });
  const idle = anim('i', 'Idle', 2, { fps: 8 });
  await engine.exportGodot(opts([walk, idle], { frameWidth: 32.5 }));
  const tres = lastZipText('.tres');
  check('Godot: a fractional fps is a valid float (12.5, never 12.5.0)', /"speed": 12\.5\n/.test(tres) && !/12\.5\.0/.test(tres));
  check('Godot: a whole fps keeps the .0 (8.0)', /"speed": 8\.0\n/.test(tres));
  check('Godot: the loop flag is the animation\'s own', /"loop": false,\n\s*"name": "Walk/.test(tres) && /"loop": true,\n\s*"name": "Idle"/.test(tres));
  check('Godot: quotes and backslashes in a name are escaped', tres.includes('"name": "Walk \\"fast\\" \\\\ run"'));
  check('Godot: regions in whole pixels for a 32.5 frame size', /region = Rect2\(32, 0, 32, 32\)/.test(tres) && !/Rect2\([^)]*\.5/.test(tres));
}


// 4. RPG Maker never downloads a blank sheet (external audit r2, SB-02).
{
  const idle = anim('i', 'Idle', 2);
  const walk = anim('w', 'Walk', 3);
  // Idle checked, Walk not: the exporter gets only the checked animations,
  // while Down still names Walk and the other three directions are empty.
  const before = captured.length;
  globalThis.__draws = 0;
  const blank = await engine.exportRPGMaker(opts([idle], { rpgFrameWidth: 48, rpgFrameHeight: 48, directionMap: ['w', null, null, null] }));
  check('RPG Maker: no direction with a checked animation downloads nothing and says why',
    captured.length === before && blank.warnings.length === 1 && blank.warnings[0] === 'No direction is set to a checked animation, so no sheet was downloaded.', { downloads: captured.length - before, warnings: blank.warnings });
  globalThis.__draws = 0;
  const one = await engine.exportRPGMaker(opts([idle], { rpgFrameWidth: 48, rpgFrameHeight: 48, directionMap: ['i', null, null, null] }));
  const file = captured[captured.length - 1];
  check('RPG Maker: a single mapped Idle row still exports ($sheet.png, 144x192), the other rows left empty on purpose',
    captured.length === before + 1 && file.name === '$sheet.png' && file.data.w === 144 && file.data.h === 192 && one.warnings.length === 0, { name: file?.name, data: file?.data, warnings: one.warnings });
  check('RPG Maker: that row draws its three cells', globalThis.__draws >= 3, globalThis.__draws);
  void walk;
}

// 5. ED-12 (DESIGN's ticket design/tickets/timeline.md section 4): a group
//    whose frames have their own timing exports each frame's duration in
//    the Aseprite JSON, the .aseprite file, Godot's SpriteFrames (as
//    multiples of the speed) and the PNG frames manifest; a group that plays
//    its fps exports exactly what it always has.
{
  const timed = (a, ms) => ({ ...a, frames: a.frames.map((f, i) => ({ ...f, duration: ms[i] })) });
  const aseDurations = async (blob) => {
    const b = new Uint8Array(await blob.arrayBuffer());
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const out = [];
    for (let o = 128, n = v.getUint16(6, true); n > 0; n--) { out.push(v.getUint16(o + 8, true)); o += v.getUint32(o, true); }
    return out;
  };
  const mixed = timed(anim('w', 'Walk', 3), [100, 300, 100]);
  await engine.exportAseprite(opts([mixed]));
  const json = JSON.parse(lastZipText('.json'));
  check('Aseprite JSON: own timing writes 100, 300, 100', json.frames.map((f) => f.duration).join() === '100,300,100', json.frames.map((f) => f.duration));
  const ase = captured[captured.length - 1].files.find((x) => x.name.endsWith('.aseprite'));
  const aseMs = ase ? await aseDurations(ase.data) : null;
  check('.aseprite: own timing reads back 100, 300, 100', aseMs && aseMs.join() === '100,300,100', aseMs);
  const gap = timed(anim('g', 'Gap', 3, { missing: [1] }), [100, 300, 200]);
  await engine.exportAseprite(opts([gap]));
  check('Aseprite JSON: a frame with no image takes its own duration with it (100, 200)', JSON.parse(lastZipText('.json')).frames.map((f) => f.duration).join() === '100,200');
  const fast = timed(anim('f', 'Fast', 2, { fps: 60 }), [20, 20]);
  await engine.exportAseprite(opts([fast]));
  const fastJson = JSON.parse(lastZipText('.json'));
  const fastAse = await aseDurations(captured[captured.length - 1].files.find((x) => x.name.endsWith('.aseprite')).data);
  check('Aseprite: a group playing its fps (60) writes what it always has: 17 ms, not its stored 20', fastJson.frames.every((f) => f.duration === 17) && fastAse.join() === '17,17', { json: fastJson.frames.map((f) => f.duration), ase: fastAse });

  await engine.exportGodot(opts([timed(anim('w', 'Walk', 3, { fps: 10 }), [100, 300, 100])]));
  const tres = lastZipText('.tres');
  const rel = [...tres.matchAll(/"duration": ([0-9.]+)/g)].map((m) => m[1]);
  check('Godot: own timing as multiples of the speed: 1.0, 3.0, 1.0 at speed 10.0', rel.join() === '1.0,3.0,1.0' && /"speed": 10\.0\n/.test(tres), rel);
  await engine.exportGodot(opts([timed(anim('w', 'Walk', 2, { fps: 12 }), [83, 160])]));
  const rel12 = [...lastZipText('.tres').matchAll(/"duration": ([0-9.]+)/g)].map((m) => m[1]);
  check('Godot: 83 and 160 ms at 12 fps are 0.996 and 1.92', rel12.join() === '0.996,1.92', rel12);
  await engine.exportGodot(opts([timed(anim('w', 'Walk', 2, { fps: 12 }), [83, 83])]));
  check('Godot: a group playing its fps keeps 1.0 for every frame', [...lastZipText('.tres').matchAll(/"duration": ([0-9.]+)/g)].every((m) => m[1] === '1.0'));

  await engine.exportRawFrames({ ...opts([timed(anim('w', 'Walk', 3), [100, 300, 100])]), includeManifest: true });
  const man = JSON.parse(lastZipText('manifest.json'));
  check('PNG frames: the manifest gains a duration per frame (durationsMs)', JSON.stringify(man.animations[0].durationsMs) === '[100,300,100]', man.animations[0]);
  await engine.exportRawFrames({ ...opts([anim('w', 'Walk', 3)]), includeManifest: true });
  const plain = JSON.parse(lastZipText('manifest.json'));
  check('PNG frames: a group playing its fps writes the manifest it always has', JSON.stringify(Object.keys(plain.animations[0])) === JSON.stringify(['name', 'type', 'fps', 'loop', 'frameCount', 'files']), Object.keys(plain.animations[0]));
}

// ---------------------------------------------------------------------------
// 9. The starter scene and snake_case names (export check G1 to G3; HQ
//    2026-12-21-031). Godot 4's scene format: an AnimatedSprite2D using the
//    .tres, nearest filtering (CanvasItem.TEXTURE_FILTER_NEAREST = 1), and
//    centered off with an offset that puts the frame's bottom edge on the
//    node's origin in whole pixels.
{
  const sceneOut = path.join(OUT_DIR, 'godotScene.mjs');
  await build({ entryPoints: [path.join(ROOT, 'src/lib/godotScene.ts')], bundle: true, format: 'esm', platform: 'node', outfile: sceneOut, logLevel: 'silent', alias: { '@': path.join(ROOT, 'src') } });
  const G = await import(pathToFileURL(sceneOut).href);
  const namesOut = path.join(OUT_DIR, 'exportNames.mjs');
  await build({ entryPoints: [path.join(ROOT, 'src/lib/exportNames.ts')], bundle: true, format: 'esm', platform: 'node', outfile: namesOut, logLevel: 'silent', alias: { '@': path.join(ROOT, 'src') } });
  const N = await import(pathToFileURL(namesOut).href);

  const snake = ['Jump Anticipation', 'walkNE', 'Door-in', 'Run (Bomb)', 'HTTPServer', 'Tag 2', 'Élan', '  idle_S ', '!!!', 'walk_ne'].map(N.snakeName);
  check('G1: snake_case names: words lower case and joined by _, accents dropped, nothing left gives ""',
    JSON.stringify(snake) === JSON.stringify(['jump_anticipation', 'walk_ne', 'door_in', 'run_bomb', 'http_server', 'tag_2', 'elan', 'idle_s', '', 'walk_ne']), snake);
  // AUDIT godot-starter r1 L1 (HQ 2026-12-21-043): letters of every script stay.
  const world = ['歩く', 'Ходьба Влево', 'Straße', 'नमस्ते', 'ジャンプ', 'Ｗａｌｋ', 'idleΣ', 'Αλμα', 'walk 歩く', '攻撃_NE'].map(N.snakeName);
  check('G1: letters of every script stay, lower-cased where they have case; Devanagari keeps its marks; full-width Latin becomes Latin',
    JSON.stringify(world) === JSON.stringify(['歩く', 'ходьба_влево', 'straße', 'नमस्ते', 'ジャンプ', 'walk', 'idle_σ', 'αλμα', 'walk_歩く', '攻撃_ne']), world);
  const labels = N.snakeLabels(['Walk', 'walk', 'WALK', '!!!', 'Animation', 'Empty'], (i) => i === 5);
  check('G1: snake_case names stay unique (walk, walk_2, walk_3); a nameless group is "animation" and gives way to one really named that; empty groups are not numbered',
    JSON.stringify(labels) === JSON.stringify(['walk', 'walk_2', 'walk_3', 'animation_2', 'animation', 'empty']), labels);

  const scene = G.godotStarterScene({ tresFile: 'hero.tres', nodeName: 'hero', animation: 'walk', frameWidth: 33, frameHeight: 48 });
  check('G2, G3: the scene text, line by line', scene === [
    '[gd_scene load_steps=2 format=3]', '',
    '[ext_resource type="SpriteFrames" path="res://hero.tres" id="1"]', '',
    '[node name="hero" type="AnimatedSprite2D"]',
    'texture_filter = 1', 'sprite_frames = ExtResource("1")', 'animation = &"walk"', 'autoplay = "walk"', 'centered = false', 'offset = Vector2(-16, -48)', '',
  ].join('\n'), scene);
  const odd = G.godotStarterScene({ tresFile: 'a "b".tres', nodeName: 'a.b:c@d/e"f%g', animation: null, frameWidth: 31.7, frameHeight: 0 });
  const neg = G.godotStarterScene({ tresFile: 'a.tres', nodeName: 'a', animation: null, frameWidth: -4, frameHeight: -9 });
  const kept = G.godotStarterScene({ tresFile: 'a.tres', nodeName: 'a', animation: 'walk', animations: ['walk', 'idle'], frameWidth: 8, frameHeight: 8 });
  const lacked = G.godotStarterScene({ tresFile: 'a.tres', nodeName: 'a', animation: 'run', animations: ['walk'], frameWidth: 8, frameHeight: 8 });
  check('G4 (HQ 2026-12-22-077): an animation the SpriteFrames holds keeps both lines; one it lacks leaves both out',
    kept.includes('animation = &"walk"') && kept.includes('autoplay = "walk"') && !lacked.includes('animation') && !lacked.includes('autoplay'), [kept, lacked]);
  check('G2, G3: odd input: names escaped, a node name without . : @ / " %, no animation lines without an animation, sizes whole and at least 1',
    odd.includes('path="res://a \\"b\\".tres"') && odd.includes('[node name="a_b_c_d_e_f_g"') && !odd.includes('animation') && odd.includes('offset = Vector2(-15, -1)') && neg.includes('offset = Vector2(0, -1)'), [odd, neg]);

  await engine.exportGodot(opts([anim('w', 'Walk Cycle', 3, { size: '24x40' }), anim('i', 'Idle', 2, { size: '24x40' })], { frameWidth: 24, frameHeight: 40, sheetName: 'My Hero', snakeCaseNames: true }));
  const z = captured[captured.length - 1];
  const tscn = z.files.find((f) => f.name.endsWith('.tscn'));
  const tresS = z.files.find((f) => f.name.endsWith('.tres')).data;
  check('G1 to G3 through exportGodot: the zip holds the PNG, the .tres and the .tscn; names in snake_case; the scene points at the .tres and plays the first animation',
    // The stand-in sanitizeFilename keeps case ("My_Hero"); the real one lower-cases.
    JSON.stringify(z.files.map((f) => f.name)) === JSON.stringify(['My_Hero.png', 'My_Hero.tres', 'My_Hero.tscn'])
      && /"name": "walk_cycle"/.test(tresS) && /"name": "idle"/.test(tresS)
      && tscn.data.includes('path="res://My_Hero.tres"') && tscn.data.includes('animation = &"walk_cycle"') && tscn.data.includes('autoplay = "walk_cycle"') && tscn.data.includes('offset = Vector2(-12, -40)') && tscn.data.includes('texture_filter = 1'),
    { files: z.files.map((f) => f.name), tscn: tscn && tscn.data });
  await engine.exportGodot(opts([anim('w', 'Walk Cycle', 2)]));
  check('G1: without the option, names stay as typed (the default for callers that do not ask)', /"name": "Walk Cycle"/.test(lastZipText('.tres')));
  await engine.exportGodot(opts([anim('w', 'Walk', 2)], { includeMetadata: false }));
  const plainPng = captured[captured.length - 1];
  check('G2: with metadata off, the PNG alone, as before (no scene without its .tres)', plainPng.name === 'sheet.png' && !plainPng.zip, plainPng);

  const cfg = fs.readFileSync(path.join(ROOT, 'src/components/sprites/ExportConfig.tsx'), 'utf8');
  const card = fs.readFileSync(path.join(ROOT, 'src/components/sprites/GenerationResult.tsx'), 'utf8');
  check('G1 wiring: the Export page passes snake_case for Godot from a checkbox on by default; the result card\'s Godot download asks for it too',
    /const \[snakeNames, setSnakeNames\] = useState\(true\);/.test(cfg)
      && /snakeCaseNames: selectedEngine === 'godot-tres' && snakeNames,/.test(cfg) && /\{selectedEngine === 'godot-tres' && includeMetadata && \([\s\S]{0,300}checked=\{snakeNames\}[\s\S]{0,300}\{GODOT_SNAKE_LABEL\}/.test(cfg)
      && /exportGodot\(\{ \.\.\.opts, snakeCaseNames: true \}\)/.test(card));
}

if (failed > 0) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log('\nall pass');
