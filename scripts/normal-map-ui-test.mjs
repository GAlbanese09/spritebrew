// scripts/normal-map-ui-test.mjs
//
// Normal maps on Export, slice 3: the block on the Export page and its lit
// preview (specs/normal-maps.md "Export page", "Preview under a moving
// light", "FEEL"; DESIGN room 2026-12-29-014 parts 1 to 5; HQ
// 2026-12-29-053, -252; REV 2026-12-29-233). The words and the light's arithmetic are run; the
// page and the preview are read as text for what must be there. The look
// at 1280, 820 and 390 covers the rest. Run from the repo root:
// `node scripts/normal-map-ui-test.mjs`. Bundles with esbuild into
// local/.normal-map-ui-test/ (gitignored). Prints only case names and pass
// or fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.normal-map-ui-test');
let failed = 0;
function check(name, ok, note) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || note === undefined ? '' : ` (${JSON.stringify(note).slice(0, 300)})`}`);
  if (!ok) failed++;
}
async function load(entry, name) {
  const outfile = path.join(OUT, `${name}.mjs`);
  await build({ entryPoints: [path.join(ROOT, entry)], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent', alias: { '@': path.join(ROOT, 'src') } });
  return import(pathToFileURL(outfile).href);
}
const read = (f) => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch { return ''; } };
let W, L, N, P, SW;
try {
  W = await load('src/lib/normalMapWords.ts', 'words');
  L = await load('src/lib/normalLight.ts', 'light');
  N = await load('src/lib/normalMap.ts', 'normalMap');
  P = await load('src/lib/exportPresets.ts', 'presets');
  SW = await load('src/lib/paletteSwap.ts', 'paletteSwap');
} catch (err) {
  check('the modules build', false, String(err).slice(0, 200));
  console.log(`\n${failed} failed`);
  process.exit(1);
}
const page = read('src/components/sprites/ExportConfig.tsx');
const prev = read('src/components/sprites/NormalMapPreview.tsx');

// ── 1. The words (DESIGN room 2026-12-29-014) ──
check('1a the heading, the checkbox, the hint (the limit first), Strength from Soft to Strong',
  W.LIGHTING_HEADING === '2D lighting' && W.NORMAL_MAP_LABEL === 'Add a normal map for 2D lighting'
  && W.NORMAL_MAP_HINT === "It is worked out from your sprite's shape, not drawn, so every part lights as if it were rounded. Godot and Unity use it to light your sprite from any side. You get a matching file beside each PNG, with _normal in its name."
  && W.STRENGTH_LABEL === 'Strength' && W.STRENGTH_SOFT === 'Soft' && W.STRENGTH_STRONG === 'Strong');
check('1b the preview\'s words, its name and its one announcement',
  W.PREVIEW_HEADING === 'Lit preview' && W.VIEW_LIT === 'Lit' && W.VIEW_NORMAL === 'Normal map'
  && W.PREVIEW_HINT === 'Drag on the preview or use the arrow keys to move the light.' && W.NORMAL_READY === 'Normal map ready.' && W.previewName('walk') === 'Lit preview of walk');
check('1c every format but RPG Maker and the GIF offers it; those two say why',
  ['texturepacker', 'aseprite', 'gamemaker', 'godot-tres', 'raw-frames'].every((e) => W.normalMapOffered(e) && W.noNormalLine(e) === null)
  && !W.normalMapOffered('rpgmaker') && !W.normalMapOffered('animated-gif')
  && W.noNormalLine('rpgmaker') === 'RPG Maker has no 2D lighting, so no normal map is added.' && W.noNormalLine('animated-gif') === 'A GIF cannot carry a normal map.');
{
  const godot = P.enginePreset('godot').note, unity = P.enginePreset('unity').note, gm = P.enginePreset('gamemaker').note;
  const g = W.noteWithNormalMap('godot', godot, true);
  // DESIGN 2026-12-29-276: what holds for every Godot zip first (the starter scene, then the crisp-pixels advice),
  // then each extra in the page's order. The page shows the palette swap's box (with Godot's options) above the
  // 2D lighting block, so palette_row comes before lighting, as DESIGN says to follow the page.
  check('1d Godot\'s note: the lighting sentence comes after the crisp-pixels advice, at the end', g === `${godot} ${W.GODOT_NORMAL_NOTE}` && godot.trim().endsWith('Default Texture Filter to Nearest.'), g.slice(-300));
  const both = P.presetNote(W.noteWithNormalMap('godot', `${godot} ${SW.SWAP_WORDS.note}`, true), 'hero');
  const order = ['so it stands on the floor where you place it.', 'Default Texture Filter to Nearest.', 'change palette_row on its material', 'With a normal map, hero.tscn is already set up for light'].map((t) => both.indexOf(t));
  check('1h with both extras, as the page puts them together: starter scene, crisp pixels, palette_row, lighting', order.every((i, k) => i >= 0 && (k === 0 || i > order[k - 1])), order);
  check('1e Unity\'s note ends with what the .aseprite file cannot carry and how to light it', W.noteWithNormalMap('unity', unity, true) === `${unity} ${W.UNITY_NORMAL_NOTE}`
    && W.UNITY_NORMAL_NOTE === "The .aseprite file cannot carry a normal map. For lighting, use the PNG sliced by cell size: set NAME_normal.png's Texture Type to Normal Map (sRGB off), then add it in the Sprite Editor's Secondary Textures as _NormalMap. Lights need URP's 2D Renderer.");
  check('1f off, or GameMaker, the note is as before', W.noteWithNormalMap('godot', godot, false) === godot && W.noteWithNormalMap('unity', unity, false) === unity && W.noteWithNormalMap('gamemaker', gm, true) === gm);
  const shown = P.presetNote(W.noteWithNormalMap('unity', unity, true), 'hero');
  check('1g the note names the real files: hero_normal.png, hero.tscn', shown.includes("set hero_normal.png's Texture Type") && P.presetNote(W.noteWithNormalMap('godot', godot, true), 'hero').includes('With a normal map, hero.tscn is already set up'), shown.slice(-260));
}

// ── 2. The light ──
{
  const w = 32, h = 32, color = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if ((x + 0.5 - 16) ** 2 + (y + 0.5 - 16) ** 2 <= 144) color.data.set([200, 200, 200, 255], (y * w + x) * 4);
  const normals = N.normalMap(color, [{ x: 0, y: 0, w, h }]);
  const lum = (img, x, y) => img.data[(y * w + x) * 4];
  const fromLeft = L.litFrame(color, normals, { x: -16, y: 16 });
  check('2a lit from the left, the left rim is brighter than the right', lum(fromLeft, 5, 16) > lum(fromLeft, 26, 16) + 40, [lum(fromLeft, 5, 16), lum(fromLeft, 26, 16)]);
  const fromTop = L.litFrame(color, normals, { x: 16, y: -16 });
  check('2b lit from the top, the top rim is brighter than the bottom (green-up read the right way)', lum(fromTop, 16, 5) > lum(fromTop, 16, 26) + 40, [lum(fromTop, 16, 5), lum(fromTop, 16, 26)]);
  check('2c transparent pixels stay transparent', fromLeft.data[3] === 0 && fromLeft.data[(16 * w + 16) * 4 + 3] === 255);
  const c0 = L.circleAt(0, w, h), cq = L.circleAt(L.CIRCLE_MS / 4, w, h), cf = L.circleAt(L.CIRCLE_MS, w, h);
  check('2d the light circles: right of the middle, then below, and round again', c0.x > 16 && Math.abs(c0.y - 16) < 1e-9 && cq.y > 16 && Math.abs(cq.x - 16) < 1e-9 && Math.abs(cf.x - c0.x) < 1e-9);
  const k = L.lightAfterKey({ x: 16, y: 16 }, 'ArrowLeft', w, h), u = L.lightAfterKey({ x: 16, y: 16 }, 'ArrowUp', w, h);
  let far = { x: 16, y: 16 }; for (let i = 0; i < 200; i++) far = L.lightAfterKey(far, 'ArrowRight', w, h);
  check('2e the arrow keys move the light a sixteenth of the frame, no further than half a frame past the edge; other keys do nothing',
    k.x === 14 && k.y === 16 && u.y === 14 && far.x === 48 && L.lightAfterKey({ x: 1, y: 1 }, 'Enter', w, h) === null, { k, u, far });
  const p = L.lightFromPoint(150, 50, 300, 300, 32, 32);
  check('2f a point on the drawn preview places the light at that spot of the frame', Math.abs(p.x - 16) < 1e-9 && Math.abs(p.y - 32 / 6) < 1e-9, p);
  // REV 2026-12-29-264 nit, HQ -265: the preview draws only when the light, the frame or the picture changes.
  const places = new Set();
  let still = true;
  for (let ms = 0; ms < L.CIRCLE_MS; ms++) {
    const c = L.circleAt(ms, w, h);
    places.add(`${c.x},${c.y}`);
    if (ms > 0 && Math.floor((ms * 96) / L.CIRCLE_MS) === Math.floor(((ms - 1) * 96) / L.CIRCLE_MS) && !L.sameLight?.(c, L.circleAt(ms - 1, w, h))) still = false;
  }
  check('2g the circling light moves in 96 steps a turn (16 a second), and stays put all through a step', L.CIRCLE_STEPS === 96 && places.size === 96 && still, { steps: L.CIRCLE_STEPS, places: places.size, still });
  check('2h two lights at the same place are the same light; anywhere else they are not', typeof L.sameLight === 'function' && L.sameLight({ x: 1, y: 2 }, { x: 1, y: 2 }) && !L.sameLight({ x: 1, y: 2 }, { x: 1, y: 2.5 }) && !L.sameLight({ x: 0, y: 2 }, { x: 1, y: 2 }));
}

// ── 3. The Export page ──
check('3a the block has its heading, in the same style as "Or pick a format yourself", below the format settings',
  /<label className="block text-xs font-mono text-text-secondary uppercase tracking-wider mb-3">\s*\{LIGHTING_HEADING\}\s*<\/label>/.test(page)
  && page.indexOf('{LIGHTING_HEADING}') > page.indexOf('Include manifest.json') && page.indexOf('{LIGHTING_HEADING}') < page.indexOf('{/* Preview */}'));
check('3b the checkbox is off by default, with its label and the hint', /const \[normalOn, setNormalOn\] = useState\(false\);/.test(page) && page.includes('{NORMAL_MAP_LABEL}') && page.includes('{NORMAL_MAP_HINT}'));
check('3c Strength, from Soft to Strong, shows only with the box on', /\{normalOn && \(/.test(page) && page.includes('{STRENGTH_LABEL}') && page.includes('{STRENGTH_SOFT}') && page.includes('{STRENGTH_STRONG}') && /type="range"/.test(page));
check('3d the export gets a normal map only when the format can carry one and the box is on',
  page.includes('normalMap: normalMapOffered(selectedEngine) && normalOn ? { strength: normalStrength / 100 } : undefined,'));
check('3e RPG Maker and the GIF say why, in place of the box', page.includes('noNormalLine(selectedEngine)'));
check('3f the preset note gains its sentence while the box is on, after the palette swap\'s line when that is chosen too',
  page.includes("? presetNote(noteWithNormalMap(activePreset.id, `${activePreset.note}${swapChosen && activePreset.target === 'godot-tres' ? ` ${SWAP_WORDS.note}` : ''}`, normalOn && normalMapOffered(activePreset.target)), sheetFileBase(spriteSheet?.name))"));
check('3g the choice carries over between format picks: only the checkbox sets it', (page.match(/setNormalOn\(/g) || []).length === 1 && /onChange=\{\(e\) => setNormalOn\(e\.target\.checked\)\}/.test(page));
check('3h the preview shows the first chosen animation, under Strength, only with the box on', /<NormalMapPreview\s+animation=\{activeAnimations\[0\]\}/.test(page));

// ── 4. The preview ──
check('4a it is named for its animation ("Lit preview of walk"), and takes the keyboard', prev.includes('aria-label={previewName(animation.name)}') && prev.includes('tabIndex={0}') && prev.includes('role="img"'));
check('4b reduced motion: no circling and no playing; a frame stepper instead', prev.includes("'(prefers-reduced-motion: reduce)'") && prev.includes('Previous frame') && prev.includes('Next frame'));
check('4c the light moves by the arrow keys and by pointing, and once moved it stops circling for good', prev.includes('lightAfterKey(') && prev.includes('lightFromPoint(') && /moved\.current = true/.test(prev));
check('4d it circles only while it is on screen', prev.includes('IntersectionObserver'));
check('4e one announcement when the map is ready', prev.includes('{ready ? NORMAL_READY : \'\'}') && prev.includes('aria-live="polite"'));
check('4f the maps are made one frame per task, so the page never freezes', /await new Promise\(\(r\) => setTimeout\(r, 0\)\)/.test(prev));
check('4g the "Lit · Normal map" switch: two pressed-state buttons, 44 px on phones', /viewButton\('lit', VIEW_LIT\)/.test(prev) && /viewButton\('normal', VIEW_NORMAL\)/.test(prev) && prev.includes('aria-pressed={view === v}') && prev.includes('pointer-coarse:min-h-11'));
check('4h at least 200 px tall, full width on a phone', prev.includes('min-h-[200px]') && prev.includes('w-full'));
check('4i the preview\'s hint is there', prev.includes('{PREVIEW_HINT}'));
check('4j Strength changes the preview live: the maps are made again when it changes', /\[[^\]]*strength[^\]]*\]\);/.test(prev));
{
  const sets = prev.match(/setLight\(/g) ?? [], gated = prev.match(/setLight\(\(prev\) => \(sameLight\(prev, /g) ?? [];
  check('4k it draws only on a change: the light is set only when it moves, by the circle, a point or a key', sets.length === 3 && gated.length === 3, { sets: sets.length, gated: gated.length });
  check('4l the loop stops when nothing more can change: the light moved and only one frame', prev.includes('if (moved.current && normals.length < 2) return;'));
  check('4m the canvas is sized only when its size changes', prev.includes('if (canvas.width !== w) canvas.width = w;') && prev.includes('if (canvas.height !== h) canvas.height = h;') && !/\n\s*canvas\.width = w;/.test(prev));
}

// ── 5. Both with the palette swap, and a normal map that fails (HQ 2026-12-29-252; REV 2026-12-29-233 nit) ──
{
  const swapStart = page.indexOf("{selectedEngine === 'godot-tres' && includeMetadata && variants.length > 0 && (");
  const swapBlock = swapStart < 0 ? '' : page.slice(swapStart, page.indexOf('{SWAP_WORDS.hint}', swapStart));
  const lightBlock = page.slice(page.indexOf('{LIGHTING_HEADING}'), page.indexOf('{/* Preview */}'));
  check('5a with Godot, both boxes can be on at once: neither hides, turns off or depends on the other',
    swapBlock.length > 0 && lightBlock.length > 0 && !/normal/i.test(swapBlock) && !/swap/i.test(lightBlock)
    && (page.match(/setSwapOn\(/g) || []).length === 1 && (page.match(/setNormalOn\(/g) || []).length === 1);
  const shown = (fn, arg) => new RegExp(`const result = await ${fn}\\(${arg}\\);\\s*if \\(result\\.warnings\\.length > 0\\) setWarnings\\(result\\.warnings\\);`).test(page);
  check('5b TexturePacker, Aseprite, GameMaker and raw frames show their lines, as Godot does',
    shown('exportTexturePacker', 'baseOpts') && shown('exportAseprite', 'baseOpts') && shown('exportGameMaker', 'baseOpts') && shown('exportRawFrames', '\\{ \\.\\.\\.baseOpts, includeManifest \\}') && shown('exportGodot', 'baseOpts'));
}

console.log(`\n${failed} failed`);
process.exit(failed ? 1 : 0);
