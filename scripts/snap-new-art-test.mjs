// scripts/snap-new-art-test.mjs
//
// The project palette, slice P3 (snap on new art; specs/project-palette.md
// section 2; the plan build/project-palette-3-plan.md): src/lib/snapNewArt.ts,
// the pure part. Snapping is P1's snapPixels (each color to its nearest
// palette color in OKLab, locked colors kept, see-through pixels untouched).
// What is new is the count the person reads, "Snapped to {name}: {n} colors
// changed.", which follows the plan's answer to AUDIT's sweep L1: a solid
// pixel's color is exact through every canvas, so solid changes always
// count; a half see-through pixel's color drifts by up to ceil(127.5 / alpha)
// levels when a canvas premultiplies it, so it counts as changed only when
// it moves by more than that. Run from the repo root:
// `node scripts/snap-new-art-test.mjs`. Every color here is made up.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.snap-new-art-test');
const has = (rel) => fs.existsSync(path.join(ROOT, rel));
let failed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  ${JSON.stringify(detail).slice(0, 300)}`}`);
  if (!ok) failed++;
}
async function attempt(name, fn) {
  try {
    const r = await fn();
    if (r && typeof r === 'object' && 'ok' in r) check(name, r.ok, r.detail);
    else check(name, !!r);
  } catch (e) { check(name, false, { error: String(e && e.message ? e.message : e).slice(0, 200) }); }
}
const entries = {};
if (has('src/lib/snapNewArt.ts')) entries.snapNewArt = path.join(ROOT, 'src/lib/snapNewArt.ts');
entries.palettes = path.join(ROOT, 'src/lib/palettes.ts');
entries.projectPalette = path.join(ROOT, 'src/lib/projectPalette.ts');
await build({ entryPoints: entries, bundle: true, platform: 'node', format: 'esm', outdir: OUT, logLevel: 'error', tsconfig: path.join(ROOT, 'tsconfig.json'), outExtension: { '.js': '.mjs' } });
const S = entries.snapNewArt ? await import(pathToFileURL(path.join(OUT, 'snapNewArt.mjs')).href) : {};
const P = await import(pathToFileURL(path.join(OUT, 'palettes.mjs')).href);
const PP = await import(pathToFileURL(path.join(OUT, 'projectPalette.mjs')).href);
const key = (v) => JSON.stringify(v);
const rgba = (list) => new Uint8ClampedArray(list.flat());
const PAL = ['#1a1c2c', '#5d275d', '#b13e53', '#ef7d57'];

// ---- Words (spec section 2) ----
await attempt('w1 the toggle, the lines and the buttons, word for word', () => ({
  ok: S.TOGGLE_LABEL === 'Project palette' && S.ORIGINAL_LINE === 'Showing the original colors.' && S.SNAP_BUTTON === 'Snap to project palette' && S.UNDO_LABEL === 'Undo'
    && S.snappedLine('Endesga 32', 18) === 'Snapped to Endesga 32: 18 colors changed.' && S.snappedLine('Made Up 4', 1) === 'Snapped to Made Up 4: 1 color changed.'
    && S.snappedLine('Made Up 4', 1200) === 'Snapped to Made Up 4: 1,200 colors changed.',
  detail: [S.TOGGLE_LABEL, S.ORIGINAL_LINE, S.SNAP_BUTTON, S.UNDO_LABEL, S.snappedLine && S.snappedLine('Endesga 32', 18)],
}));

// ---- The drift bound ----
await attempt('d1 the canvas rounding a half see-through color can take: ceil(127.5 / alpha); none for solid or see-through', () => {
  const r = [S.driftBound(255), S.driftBound(0), S.driftBound(128), S.driftBound(64), S.driftBound(32), S.driftBound(1), S.driftBound(200)];
  return { ok: key(r) === key([0, 0, 1, 2, 4, 128, 1]), detail: r };
});

// ---- Snapping and the count ----
await attempt('s1 solid off-palette colors snap and count: two solid colors off the palette, three pixels, give 2 colors and 3 pixels changed', () => {
  const px = rgba([[30, 30, 50, 255], [30, 30, 50, 255], [240, 120, 90, 255], [26, 28, 44, 255], [0, 0, 0, 0]]);
  const r = S.snapNewArt(px, PAL, []);
  return { ok: r.colorsChanged === 2 && r.pixelsChanged === 3 && key(Array.from(r.out.slice(0, 12))) === key([26, 28, 44, 255, 26, 28, 44, 255, 239, 125, 87, 255]) && key(Array.from(r.out.slice(16))) === key([0, 0, 0, 0]), detail: r };
});
await attempt('s2 a palette color at alpha 128, drifted by 1 level (the bound), snaps back and does not count', () => {
  const px = rgba([[27, 28, 44, 128], [26, 29, 45, 128]]);
  const r = S.snapNewArt(px, PAL, []);
  return { ok: r.colorsChanged === 0 && r.pixelsChanged === 0 && key(Array.from(r.out)) === key([26, 28, 44, 128, 26, 28, 44, 128]), detail: r };
});
await attempt('s3 at alpha 32 the bound is 4: a 4-level drift does not count, a 5-level move does', () => {
  const a = S.snapNewArt(rgba([[30, 28, 44, 32]]), PAL, []);
  const b = S.snapNewArt(rgba([[31, 28, 44, 32]]), PAL, []);
  return { ok: a.colorsChanged === 0 && b.colorsChanged === 1 && b.pixelsChanged === 1 && b.out[0] === 26 && b.out[3] === 32, detail: { a, b } };
});
await attempt('s4 a half see-through color far off the palette counts, and keeps its own alpha', () => {
  const r = S.snapNewArt(rgba([[0, 255, 0, 128]]), PAL, []);
  return { ok: r.colorsChanged === 1 && r.pixelsChanged === 1 && r.out[3] === 128, detail: r };
});
await attempt('s4b one color with soft edges counts once: its half see-through copies, drifted within their bound of a counted color, are the same color (AUDIT 2026-12-22-257, L1)', () => {
  const soft = S.snapNewArt(rgba([[0, 255, 0, 255], [1, 254, 0, 192], [1, 254, 0, 128], [2, 253, 1, 64], [4, 251, 3, 32], [8, 247, 7, 16]]), PAL, []);
  const halfOnly = S.snapNewArt(rgba([[1, 254, 0, 128], [2, 253, 1, 64], [4, 251, 3, 32]]), PAL, []);
  const two = S.snapNewArt(rgba([[0, 255, 0, 255], [40, 200, 0, 128]]), PAL, []);
  return { ok: soft.colorsChanged === 1 && soft.pixelsChanged === 6 && halfOnly.colorsChanged === 1 && two.colorsChanged === 2, detail: [soft.colorsChanged, soft.pixelsChanged, halfOnly.colorsChanged, two.colorsChanged] };
});
await attempt('s4c a soft color with no solid core (a glow) counts once, in any pixel order: two soft copies within the sum of their bounds are one color (AUDIT 2026-12-22-262, R2-L1)', () => {
  const glow = [[1, 254, 0, 128], [0, 253, 2, 64], [4, 255, 0, 32], [0, 247, 8, 16]];
  const orders = [glow, [...glow].reverse(), [glow[2], glow[0], glow[3], glow[1]], [glow[3], glow[1], glow[0], glow[2]]];
  const r = orders.map((o) => S.snapNewArt(rgba(o), PAL, []).colorsChanged);
  return { ok: r.every((n) => n === 1), detail: r };
});
await attempt('s4e two soft copies of one color farther apart than the softer one\'s bound but within the sum of both are one color, whichever comes first (R2-L1)', () => {
  // Twenty far solid colors beside them, counted too, so the look goes by the grid.
  const far = Array.from({ length: 20 }, (_, i) => [0, i * 12, 250, 255]);
  const r = [
    S.snapNewArt(rgba([...far, [120, 200, 100, 16], [111, 200, 100, 128]]), PAL, []).colorsChanged,
    S.snapNewArt(rgba([...far, [114, 200, 100, 16], [105, 200, 100, 128]]), PAL, []).colorsChanged,
    S.snapNewArt(rgba([...far, [105, 200, 100, 128], [114, 200, 100, 16]]), PAL, []).colorsChanged,
    S.snapNewArt(rgba([...far, [113, 200, 100, 128], [110, 200, 100, 64]]), PAL, []).colorsChanged,
  ];
  return { ok: r.every((n) => n === 21), detail: r };
});
await attempt('s4d many soft colors are counted quickly: 60,000 different half see-through colors in under 1.5 s (AUDIT -262, R2-L2)', () => {
  // Spread out, so few are near each other and nearly all are counted.
  const n = 60000; const px = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) { px[i * 4] = (i & 63) * 4; px[i * 4 + 1] = ((i >> 6) & 63) * 4; px[i * 4 + 2] = ((i >> 12) & 15) * 16; px[i * 4 + 3] = 200; }
  const t0 = performance.now(); const r = S.snapNewArt(px, PAL, []); const ms = performance.now() - t0;
  return { ok: ms < 1500 && r.colorsChanged > 0, detail: { ms: Math.round(ms), colors: r.colorsChanged } };
});
await attempt('s5 a locked color is kept and not counted; the input is left unchanged', () => {
  const px = rgba([[30, 30, 50, 255], [240, 120, 90, 255]]);
  const copy = Array.from(px);
  const r = S.snapNewArt(px, PAL, ['#1e1e32']);
  return { ok: r.colorsChanged === 1 && key(Array.from(r.out.slice(0, 4))) === key([30, 30, 50, 255]) && key(Array.from(px)) === key(copy), detail: r };
});
await attempt('s6 art already in the palette: nothing changes, 0 colors', () => {
  const r = S.snapNewArt(rgba([[26, 28, 44, 255], [93, 39, 93, 255], [0, 0, 0, 0]]), PAL, []);
  return { ok: r.colorsChanged === 0 && r.pixelsChanged === 0, detail: r };
});
await attempt('s7 an empty palette snaps nothing', () => {
  const r = S.snapNewArt(rgba([[30, 30, 50, 255]]), [], []);
  return { ok: r.colorsChanged === 0 && key(Array.from(r.out)) === key([30, 30, 50, 255]), detail: r };
});

// ---- Which palette, and whether new art is offered snapped ----
const store = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); } }; };
const END = { id: 'p1', name: 'Made Up 4', colors: PAL };
await attempt('n1 the setting this browser keeps: the project palette and "Snap new art", read together; none, or a deleted palette, is null', () => {
  const a = store(); P.writePalettes(a, [END]); PP.writeProjectPalette(a, { id: 'p1', snapNew: true });
  const b = store(); P.writePalettes(b, [END]); PP.writeProjectPalette(b, { id: 'p1', snapNew: false });
  const c = store(); P.writePalettes(c, [END]);
  const d = store(); P.writePalettes(d, []); PP.writeProjectPalette(d, { id: 'p1', snapNew: true });
  const r = [S.newArtSettingIn(a), S.newArtSettingIn(b), S.newArtSettingIn(c), S.newArtSettingIn(d), S.newArtSettingIn(null)];
  return { ok: r[0].palette && r[0].palette.name === 'Made Up 4' && r[0].snapNew === true && r[1].palette && r[1].snapNew === false
    && r[2].palette === null && r[3].palette === null && r[4].palette === null, detail: r };
});
await attempt('n2 what a result or an upload offers: nothing without a project palette; the snap with the setting on; only the button with it off, until pressed', () => {
  const r = [S.snapOffer({ palette: null, snapNew: true }, false), S.snapOffer({ palette: END, snapNew: true }, false), S.snapOffer({ palette: END, snapNew: false }, false), S.snapOffer({ palette: END, snapNew: false }, true), S.snapOffer({ palette: { ...END, colors: [] }, snapNew: true }, false)];
  return { ok: key(r) === key(['none', 'snap', 'button', 'snap', 'none']), detail: r };
});
await attempt('n3 the palette key changes when the palette or its colors change, so an old snap is never shown for a new palette', () => {
  const k = [S.paletteKey(END), S.paletteKey({ ...END, colors: [...PAL, '#ffffff'] }), S.paletteKey({ ...END, id: 'p2' }), S.paletteKey(null)];
  return { ok: new Set(k).size === 4 && k[3] === '', detail: k };
});

await attempt('n4 across a sheet\'s frames, a color changed in two frames counts once', () => {
  const a = S.snapNewArt(rgba([[30, 30, 50, 255], [240, 120, 90, 255]]), PAL, []);
  const b = S.snapNewArt(rgba([[30, 30, 50, 255], [0, 255, 0, 255]]), PAL, []);
  return { ok: a.changedColors.size === 2 && S.colorsChangedAcross([a.changedColors, b.changedColors]) === 3, detail: [a.colorsChanged, b.colorsChanged] };
});

// ---- Upload & Slice (ProjectPaletteSnap.tsx on the upload page), pinned on its source ----
const up = has('src/app/upload/page.tsx') ? fs.readFileSync(path.join(ROOT, 'src/app/upload/page.tsx'), 'utf8') : '';
const ps = has('src/components/sprites/ProjectPaletteSnap.tsx') ? fs.readFileSync(path.join(ROOT, 'src/components/sprites/ProjectPaletteSnap.tsx'), 'utf8') : '';
await attempt('u1 after slicing or reading, the notice sits under the sheet, and commits through the page\'s one commit (as Align frames and the leftover clean do)', () =>
  /\{spriteSheet && \(\s*<ProjectPaletteSnap sheet=\{spriteSheet\} frameDataUrls=\{frameDataUrls\} onCommit=\{handleAlignCommit\} readAgain=\{filePaletteUsed\} \/>\s*\)\}/.test(up));
await attempt('u2 nothing without a project palette; the button, then the line with Undo for the frames it committed', () =>
  /if \(!newArt\.palette \|\| newArt\.palette\.colors\.length === 0\) return null;/.test(ps)
  && /\{SNAP_BUTTON\}/.test(ps) && /\{UNDO_LABEL\}/.test(ps)
  && /const open = snapped !== null && snapped\.sheetId === sheet\.id && snapped\.urls === frameDataUrls;/.test(ps));
await attempt('u3 every frame and the sheet itself are snapped, and the snapped sheet is what is committed; the count is of colors across the frames (AUDIT -257, L3)', () =>
  /for \(const \[id, url\] of frameDataUrls\)/.test(ps) && /const whole = await snapPicture\(sheet\.sourceImage, colors\);/.test(ps) && /return \{ sourceImage: whole\.url, urls \};/.test(ps) && /colorsChangedAcross\(/.test(ps));
await attempt('u6 "Use this file\'s palette" stays used after leaving the page and coming back, so a second press cannot save a second copy (AUDIT -257, L2)', () =>
  /let importPaletteUsed: \{ sheetId: string; line: string \} \| null = null;/.test(up)
  && /useState<\{ sheetId: string; line: string \} \| null>\(\(\) => importPaletteUsed\)/.test(up) && /importPaletteUsed = used;/.test(up));
await attempt('u4 Undo puts back the sheet and frames from before, only while they are still the snapped ones', () =>
  /onCommit\(async \(\) => \(useSpriteStore\.getState\(\)\.frameDataUrls === last\.urls \? last\.before : null\)\)/.test(ps));
await attempt('u5 after an .aseprite import: "Use this file\'s palette as the project palette" when the file has one', () =>
  /\{filePalette\?\.sheetId === spriteSheet\.id && \(/.test(up) && /\{USE_FILE_PALETTE_LABEL\}/.test(up) && S.USE_FILE_PALETTE_LABEL === "Use this file's palette as the project palette");

// ---- The result card (GenerationResult.tsx), pinned on its source; driven in the browser by the look ----
const card = has('src/components/sprites/GenerationResult.tsx') ? fs.readFileSync(path.join(ROOT, 'src/components/sprites/GenerationResult.tsx'), 'utf8') : '';
await attempt('r1 the snap is the last step before every button: it takes the picture after Remove background and Clean outline, and the card shows and hands on the snapped one while the toggle is on', () =>
  /const snapRawUrl = leftoverCleanedUrl \?\? outlineCleanedUrl \?\? bgShownUrl;/.test(card)
  && /const displayImageDataUrl = snapShowing && snapReady \? snapReady\.url : snapBaseUrl;/.test(card));
await attempt('r2 no button acts while the snapped picture is being made', () =>
  /const actionUrl = snapPending \? null : mirrored \? \(mirroredShown \?\? null\) : displayImageDataUrl;/.test(card));
await attempt('r3 the setting is read here, read again when the card\'s editor closes, and nothing shows without a project palette', () =>
  /const newArt = useNewArtSetting\(editorSnapshot === null\);/.test(card)
  && /\{snapOffered !== 'none' && !snapFailed && \(/.test(card));
await attempt('r4 the toggle is a switch named "Project palette"; with the setting off only "Snap to project palette" shows until pressed', () =>
  /role="switch"\s+aria-checked=\{snapWanted\}\s+aria-labelledby=\{snapTitleId\}/.test(card)
  && /\{TOGGLE_LABEL\}/.test(card) && /onClick=\{handlePressSnap\}[\s\S]{0,300}\{SNAP_BUTTON\}/.test(card));
await attempt('r5 its line: "Snapped to {name}: {n} colors changed." with the toggle on, "Showing the original colors." off', () =>
  /snapWanted \? snappedLine\(newArt\.palette\.name, snapReady\.colorsChanged\) : ORIGINAL_LINE/.test(card));
await attempt('r6 the switch and the press are kept with the result (resultKeyOf), which outlives an editor save and a handoff; a new result starts as the setting says (AUDIT 2026-12-22-257, M1 and L3)', () =>
  /setSnapPick\(\{ key: resultKey, on: !snapWanted \}\)/.test(card) && /setSnapPressedFor\(resultKey\)/.test(card)
  && /snapPick !== null && snapPick\.key === resultKey && !snapPick\.on/.test(card) && /snapPressedFor !== null && snapPressedFor === resultKey/.test(card));
await attempt('r7 a picture the card handed on while its switch was on starts its snap again from the picture it was made from, so Off shows the original colors (AUDIT -257, M1)', () =>
  /const handedOrigin = snapHanded !== null && snapHanded\.key === resultKey && snapHanded\.url === generatedImageDataUrl \? snapHanded\.origin : null;/.test(card)
  && /const snapBaseUrl = leftoverCleanedUrl \?\? handedOrigin \?\? snapRawUrl;/.test(card)
  && /const origin = mirrored \? mirroredBase : snapBaseUrl;/.test(card) && /setSnapHanded\(\{ key: resultKey, url: handed, origin \}\);/.test(card)
  && (card.match(/setWorkingImage\(handed\);\s*noteHanded\(handed\);/g) ?? []).length === 3);
await attempt('r9 the switch, the press and the handoff\'s record are kept outside the card too, so they come back after Send to Slicer and Back (AUDIT -257, M1)', () =>
  /let snapMemory: SnapMemory \| null = null;/.test(card)
  && /rememberSnap\(resultKey, \{ on: !snapWanted \}\);/.test(card) && /rememberSnap\(resultKey, \{ pressed: true, on: null \}\);/.test(card) && /rememberSnap\(resultKey, \{ handed: \{ url: handed, origin \} \}\);/.test(card)
  && /useState<\{ key: string; on: boolean \} \| null>\(\s*\(\) => \(snapMemory !== null && snapMemory\.on !== null/.test(card));
await attempt('r10 the handoff\'s record and the press are read back from outside the card when it is mounted again (AUDIT -262, R2-L3)', () =>
  /useState<\{ key: string; url: string; origin: string \} \| null>\(\s*\(\) => \(snapMemory\?\.handed \? \{ key: snapMemory\.key, \.\.\.snapMemory\.handed \} : null\),\s*\)/.test(card)
  && /useState<string \| null>\(\(\) => \(snapMemory\?\.pressed \? snapMemory\.key : null\)\)/.test(card));
await attempt('r8 the card and the notice read the setting again when another tab changes the palettes or the project palette (AUDIT -257, L3)', () => {
  const hook = fs.readFileSync(path.join(ROOT, 'src/lib/snapPicture.ts'), 'utf8');
  return /if \(e\.key === null \|\| e\.key === PALETTES_KEY \|\| e\.key === PROJECT_PALETTE_KEY\) read\(\);/.test(hook) && /window\.addEventListener\('storage', onStorage\);/.test(hook) && /return \(\) => window\.removeEventListener\('storage', onStorage\);/.test(hook);
});

await attempt('d2 no em dash in snapNewArt.ts, snapPicture.ts or ProjectPaletteSnap.tsx, and none added to GenerationResult.tsx (11 before P3) or the upload page (9)', () => {
  const n = (f) => (has(f) ? fs.readFileSync(path.join(ROOT, f), 'utf8').split('\u2014').length - 1 : -1);
  const r = [n('src/lib/snapNewArt.ts'), n('src/lib/snapPicture.ts'), n('src/components/sprites/ProjectPaletteSnap.tsx'), n('src/components/sprites/GenerationResult.tsx'), n('src/app/upload/page.tsx')];
  return { ok: key(r) === key([0, 0, 0, 11, 9]), detail: r };
});

console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
