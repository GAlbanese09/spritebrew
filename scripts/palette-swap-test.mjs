// Recolor variants, slice 2: the Godot half (DESIGN design/tickets/recolor-variants.md, "Slice 2"; HQ
// 2026-12-29-229). Offline: the index sheet, the palette texture, the shader's text, the starter scene with the
// swap, and DESIGN's words. The shader's own arithmetic is done here by hand, so the test says what Godot will
// draw for each row, and checks it against the editor's own variant download (recolorPixels). Made-up art only.
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const OUT = path.join(ROOT, 'local', '.palette-swap-test');
fs.mkdirSync(OUT, { recursive: true });
let failed = 0;
const check = (name, ok, detail) => { console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  ${JSON.stringify(detail).slice(0, 400)}`}`); if (!ok) failed++; };
const swapPath = path.join(ROOT, 'src/lib/paletteSwap.ts');
if (!fs.existsSync(swapPath)) { check('0: src/lib/paletteSwap.ts exists', false); process.exit(1); }
await build({ entryPoints: { sw: swapPath, rv: path.join(ROOT, 'src/lib/recolorVariants.ts'), gs: path.join(ROOT, 'src/lib/godotScene.ts') }, bundle: true, format: 'esm', platform: 'node', outdir: OUT, logLevel: 'silent', alias: { '@': path.join(ROOT, 'src') } });
const SW = await import(pathToFileURL(path.join(OUT, 'sw.js')).href);
const RV = await import(pathToFileURL(path.join(OUT, 'rv.js')).href);
const GS = await import(pathToFileURL(path.join(OUT, 'gs.js')).href);

const hexRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
// A made-up slime: a green ramp of four, a grey ramp of three, and two loose colors.
const palette = { id: 'pal1', name: 'Slime', colors: ['#103010', '#206020', '#40a040', '#80e080', '#202020', '#606060', '#a0a0a0', '#ff0000', '#ffff00'], rows: [[0, 1, 2, 3], [4, 5, 6]] };
// A 6 x 4 sheet: every palette color, a color in no palette, see-through and half see-through pixels.
const W = 6, H = 4;
const px = new Uint8ClampedArray(W * H * 4);
const put = (x, y, hex, a = 255) => { const [r, g, b] = hexRgb(hex); const i = (y * W + x) * 4; px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = a; };
palette.colors.forEach((c, n) => put(n % W, Math.floor(n / W), c));
put(3, 1, '#123456');
put(4, 1, '#40a040', 128);
put(5, 1, '#40a040');
put(0, 2, '#103010'); put(1, 2, '#80e080', 200); put(2, 2, '#606060');
// (3..5, 2) and row 3 stay see-through.
const share = RV.rampShare([px], palette);
let variants = [];
for (let k = 0; k < 3; k++) { const v = RV.newVariant(variants, palette, share); if (v) variants.push(v); }
variants[1].shifts.push({ row: 1, hue: 0, brightness: 20, places: [4, 5, 6], colors: palette.colors.slice(4, 7) });
variants[1].name = 'Gold';

// Godot's draw, by hand: the shader's arithmetic on the files.
function godotDraw(swap, sheet, row) {
  const { indexed, palettes, bands } = swap;
  const rows = palettes.height / bands;
  const r = Math.min(Math.max(row, 0), rows - 1);
  const out = new Uint8ClampedArray(sheet.length);
  for (let i = 0; i < sheet.length; i += 4) {
    const x = indexed.data[i], band = indexed.data[i + 1];
    const y = r * bands + band;
    const j = (y * palettes.width + x) * 4;
    out[i] = palettes.data[j]; out[i + 1] = palettes.data[j + 1]; out[i + 2] = palettes.data[j + 2]; out[i + 3] = sheet[i + 3];
  }
  return out;
}
// Compare only what is drawn: pixels with alpha above 0.
const sameDrawn = (a, b) => { for (let i = 0; i < a.length; i += 4) { if (a[i + 3] !== b[i + 3]) return false; if (a[i + 3] === 0) continue; if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) return false; } return true; };

const swap = SW.paletteSwap({ width: W, height: H, data: px }, palette, variants);
check('1a: the index sheet is the sheet\'s size, and opaque everywhere (so a canvas writes it exactly)', swap.indexed.width === W && swap.indexed.height === H && (() => { for (let i = 3; i < swap.indexed.data.length; i += 4) if (swap.indexed.data[i] !== 255) return false; return true; })());
check('1b: 10 colors drawn (9 in the palette and one outside it; half see-through ones share their color\'s place), one band', swap.colors === 10 && swap.bands === 1 && swap.palettes.width === 10, { colors: swap.colors, bands: swap.bands, w: swap.palettes.width });
check('1c: the palette texture has a row per variant, the original first', swap.rows === 4 && swap.palettes.height === 4);
check('1d: row 0 draws the sheet exactly as it is', sameDrawn(godotDraw(swap, px, 0), px));
let rowsOk = true; const bad = [];
variants.forEach((v, k) => { const want = RV.recolorPixels(px, RV.variantMapping(palette, v.shifts)); if (!sameDrawn(godotDraw(swap, px, k + 1), want)) { rowsOk = false; bad.push(k + 1); } });
check('1e: each row draws exactly what the editor\'s download of that variant holds', rowsOk, bad);
check('1f: a row past the last draws the last, and below 0 the original (the shader clamps)', sameDrawn(godotDraw(swap, px, 9), RV.recolorPixels(px, RV.variantMapping(palette, variants[2].shifts))) && sameDrawn(godotDraw(swap, px, -2), px));
check('1g: a color in no ramp and the loose colors are the same in every row', [1, 2, 3].every((r) => { const d = godotDraw(swap, px, r); const at = (x, y) => [...d.slice((y * W + x) * 4, (y * W + x) * 4 + 3)].join(); return at(3, 1) === '18,52,86' && at(1, 1) === '255,0,0' && at(2, 1) === '255,255,0'; }));
check('1h: the palette texture is opaque', (() => { for (let i = 3; i < swap.palettes.data.length; i += 4) if (swap.palettes.data[i] !== 255) return false; return true; })());
check('1i: a see-through pixel points at place 0', swap.indexed.data[(3 * W + 0) * 4] === 0 && swap.indexed.data[(3 * W + 0) * 4 + 1] === 0);

// More than 256 colors: bands.
{
  const w = 40, h = 20; const big = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { big[i * 4] = i % 256; big[i * 4 + 1] = Math.floor(i / 256) * 40; big[i * 4 + 2] = 7; big[i * 4 + 3] = 255; }
  for (let i = 0; i < 4; i++) { const [r, g, b] = hexRgb(palette.colors[i]); big[i * 4] = r; big[i * 4 + 1] = g; big[i * 4 + 2] = b; }
  const s = SW.paletteSwap({ width: w, height: h, data: big }, palette, variants);
  check('2a: 800 colors: 256 places across, 4 bands per row, so 16 rows in all', s.colors === 800 && s.bands === 4 && s.palettes.width === 256 && s.palettes.height === 16, { c: s.colors, b: s.bands, w: s.palettes.width, h: s.palettes.height });
  check('2b: with bands, row 0 and every variant still draw exactly', sameDrawn(godotDraw(s, big, 0), big) && variants.every((v, k) => sameDrawn(godotDraw(s, big, k + 1), RV.recolorPixels(big, RV.variantMapping(palette, v.shifts)))));
}
{
  const empty = SW.paletteSwap({ width: 2, height: 2, data: new Uint8ClampedArray(16) }, palette, variants);
  check('2c: a sheet with nothing drawn still gives a 1-wide texture, never a crash', empty.colors === 0 && empty.palettes.width === 1 && empty.palettes.height === 4 && empty.bands === 1);
  check('2d: no variants: just the original row', SW.paletteSwap({ width: W, height: H, data: px }, palette, []).palettes.height === 1);
  check('2e: the most places is 256 x 256', SW.SWAP_COLUMNS === 256 && SW.SWAP_MAX_COLORS === 65536);
}

// The shader.
{
  const t = SW.PALETTE_SWAP_SHADER;
  check('3a: a canvas_item shader with the index sheet, the palette, palette_row and palette_bands', /^shader_type canvas_item;/m.test(t) && /uniform sampler2D index_sheet : filter_nearest;/.test(t) && /uniform sampler2D palette : source_color, filter_nearest;/.test(t) && /uniform int palette_row = 0;/.test(t) && /uniform int palette_bands = 1;/.test(t), t);
  // PILOT 2026-12-30-064 case 6, HQ -065: with HDR 2D on (Forward+, Mobile)
  // Godot works in linear light, and a palette handed over as it is shows
  // washed out. The palette is color, so it is read as sRGB; the index sheet
  // holds places, not color, so it is not.
  check('3e: the palette is read as color (source_color) and the index sheet is not, and the comment says why in one line (PILOT -064 case 6; HQ -065)',
    (t.match(/source_color/g) || []).length === 2 && !/index_sheet : source_color/.test(t)
    && /^\/\/ palette is color, so it is read as sRGB \(source_color\) and HDR 2D shows it as drawn; index_sheet holds places, not color\.$/m.test(t), t);
  check('3b: it reads the index at the sprite\'s own UV, the color by texelFetch, the alpha from the sprite, and clamps the row', /texture\(index_sheet, UV\)/.test(t) && /texelFetch\(palette, at, 0\)/.test(t) && /COLOR = vec4\(p\.rgb, c\.a\) \* v_modulate;/.test(t) && /clamp\(palette_row, 0, rows - 1\)/.test(t) && /round\(i\.r \* 255\.0\)/.test(t) && /round\(i\.g \* 255\.0\)/.test(t), t);
  check('3d: modulate and self_modulate still apply (REV-VG-L1): the vertex color is kept in a varying and multiplied in', /varying vec4 v_modulate;/.test(t) && /void vertex\(\) \{\s*v_modulate = COLOR;\s*\}/.test(t) && (t.match(/COLOR =/g) || []).length === 1, t);
  check('3c: plain ASCII, no em dash', /^[\x09\x0a\x20-\x7e]*$/.test(t));
}

// The starter scene with the swap; without it, byte for byte as before.
{
  const base = { tresFile: 'slime.tres', nodeName: 'slime', animation: 'idle', animations: ['idle'], frameWidth: 32, frameHeight: 32 };
  const before = GS.godotStarterScene(base);
  check('4a: without the swap the scene is exactly as before', before === GS.godotStarterScene({ ...base, swap: undefined }) && !/Shader/.test(before) && before.startsWith('[gd_scene load_steps=2 format=3]'));
  const s = GS.godotStarterScene({ ...base, swap: { shaderFile: 'palette_swap.gdshader', indexedFile: 'slime_indexed.png', palettesFile: 'slime_palettes.png', bands: 1, rowNames: ['original', 'Green', 'Gold', 'Variant 3'] } });
  const want = [
    '[gd_scene load_steps=6 format=3]',
    '',
    '[ext_resource type="SpriteFrames" path="res://slime.tres" id="1"]',
    '[ext_resource type="Shader" path="res://palette_swap.gdshader" id="2"]',
    '[ext_resource type="Texture2D" path="res://slime_indexed.png" id="3"]',
    '[ext_resource type="Texture2D" path="res://slime_palettes.png" id="4"]',
    '',
    '[sub_resource type="ShaderMaterial" id="palette_swap"]',
    'shader = ExtResource("2")',
    'shader_parameter/index_sheet = ExtResource("3")',
    'shader_parameter/palette = ExtResource("4")',
    'shader_parameter/palette_row = 0',
    'shader_parameter/palette_bands = 1',
    '',
    '[node name="slime" type="AnimatedSprite2D"]',
    'material = SubResource("palette_swap")',
    'texture_filter = 1',
    'sprite_frames = ExtResource("1")',
    'animation = &"idle"',
    'autoplay = "idle"',
    'centered = false',
    'offset = Vector2(-16, -32)',
    'metadata/palette_rows = PackedStringArray("original", "Green", "Gold", "Variant 3")',
    '',
  ].join('\n');
  check('4b: with the swap: the shader and both textures loaded, a ShaderMaterial on the node at row 0, and the rows named', s === want, s);
  const q = GS.godotStarterScene({ ...base, swap: { shaderFile: 'palette_swap.gdshader', indexedFile: 'a "b"_indexed.png', palettesFile: 'p.png', bands: 3, rowNames: ['original', 'say "hi"'] } });
  check('4c: names are escaped as Godot strings; the bands are passed', /path="res:\/\/a \\"b\\"_indexed\.png"/.test(q) && /shader_parameter\/palette_bands = 3/.test(q) && /PackedStringArray\("original", "say \\"hi\\""\)/.test(q), q);
}

// File names and DESIGN's words.
{
  const f = SW.swapFileNames('slime');
  check('5a: NAME_indexed.png, NAME_palettes.png and palette_swap.gdshader', f.indexed === 'slime_indexed.png' && f.palettes === 'slime_palettes.png' && f.shader === 'palette_swap.gdshader');
  check('5b: DESIGN\'s checkbox, hint and the preset note\'s line', SW.SWAP_WORDS.label === 'Add the variants as a palette swap' && SW.SWAP_WORDS.hint === 'Godot gets one indexed sheet, a palette texture with a row per variant, and a shader. Pick a row in the starter scene to recolor in the game.' && SW.SWAP_WORDS.note === 'With variants, the starter scene recolors: change palette_row on its material, 0 for the original.');
  check('5d: too many colors: the count and the way out (DESIGN 2026-12-29-259, item 3)', SW.SWAP_WORDS.tooMany(312) === 'This sheet has 312 colors, more than a palette swap can hold, so the download has no swap files. Snapping it to the project palette brings the count down.' && SW.SWAP_WORDS.tooMany(70000).startsWith('This sheet has 70,000 colors,'));
  check('5e: the count is the sheet\'s own colors drawn', SW.sheetColorCount({ width: W, height: H, data: px }) === 10);
  check('5c: the row names: "original", then each variant\'s name', JSON.stringify(SW.rowNames(variants)) === JSON.stringify(['original', ...variants.map((v) => v.name)]));
}

// The page and the export (read from the files).
{
  const eng = fs.readFileSync(path.join(ROOT, 'src/lib/exportEngine.ts'), 'utf8');
  const cfg = fs.readFileSync(path.join(ROOT, 'src/components/sprites/ExportConfig.tsx'), 'utf8');
  check('6a: the Godot export adds the three files only with the starter scene, and the scene uses them', /if \(includeMetadata && opts\.paletteSwap && opts\.paletteSwap\.variants\.length > 0\) \{/.test(eng) && /paletteSwap\(\{ width: sheet\.width, height: sheet\.height, data: sheetPx \}, opts\.paletteSwap\.palette, opts\.paletteSwap\.variants\)/.test(eng) && /data: PALETTE_SWAP_SHADER/.test(eng) && /swap: swapScene/.test(eng));
  check('6b: the checkbox shows for Godot with metadata and variants kept for the project palette', /\{selectedEngine === 'godot-tres' && includeMetadata && variants\.length > 0 && \(/.test(cfg) && /\{SWAP_WORDS\.label\}/.test(cfg) && /\{SWAP_WORDS\.hint\}/.test(cfg));
  check('6c: only a chosen swap goes into the export, with the palette the variants belong to', /const swapChosen = selectedEngine === 'godot-tres' && includeMetadata && swapOn && variants\.length > 0 && projectPalette !== null;/.test(cfg) && /paletteSwap: swapChosen && projectPalette \? \{ palette: projectPalette, variants \} : undefined,/.test(cfg));
  check('6d: the preset note adds DESIGN\'s line with the swap chosen', /swapChosen && activePreset\.target === 'godot-tres' \? ` \$\{SWAP_WORDS\.note\}` : ''/.test(cfg));
  check('6e: the variants are read again when another tab changes them', /e\.key === VARIANTS_KEY/.test(cfg));
  // The AI mark (specs/ai-mark.md; HQ 2026-12-29-364): the index sheet is the art in another form and carries the
  // art's mark; the palettes texture is the variants' colors, the person's own, and is left as it was, as the
  // palette files are.
  // REV-AIM-L3 (HQ 2026-12-29-370): deliver gives each file its own source, and none to a plain file.
  check('7a: the Godot export marks the index sheet and leaves the palettes texture unmarked', /async function deliver\(files: ExportFile\[\], zipName: string, opts: ExportOptions, alwaysZip = false, plain: ReadonlySet<string> = new Set\(\)\): Promise<void> \{\n  const art = await markFiles\(files, \(f\) => \(plain\.has\(f\.name\) \? null : framesSource\(/.test(eng)
    && /swapPalettes = names\.palettes;/.test(eng)
    && /await deliver\(files, 'spritebrew_export_godot\.zip', opts, false, new Set\(swapPalettes \? \[swapPalettes\] : \[\]\)\);/.test(eng));
}
for (const f of ['src/lib/paletteSwap.ts', 'src/lib/godotScene.ts', 'scripts/palette-swap-test.mjs']) if (fs.existsSync(path.join(ROOT, f))) check(`9: no em dash in ${f}`, !fs.readFileSync(path.join(ROOT, f), 'utf8').includes(String.fromCharCode(0x2014)));
console.log(failed === 0 ? 'all passed' : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
