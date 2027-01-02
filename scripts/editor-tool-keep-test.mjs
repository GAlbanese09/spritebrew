// scripts/editor-tool-keep-test.mjs
//
// Offline tests for two editor fixes (HQ 2026-12-16-043, -047; DESIGN
// 2026-12-16-046):
//   1. Picking a color keeps the tool: a palette swatch (or Image colors)
//      keeps Fill, Line, Rectangle or Pencil in hand, and the eyedropper
//      hands back to the tool it came from. Select stays in hand too, so a
//      selection or a lifted piece stays (DESIGN 2026-12-20-019, AUDIT
//      -023 L1). Eraser, Erase area and Magic fix hand over to Pencil, as
//      before.
//   2. Magic fix's bar floats over the bottom of the canvas area: the canvas
//      view keeps its size, so the canvas no longer moves up while the bar
//      shows.
// The store's pickColor in src/components/sprites/editorStore.ts, then
// source checks on the editor body. Run from the repo root:
// `node scripts/editor-tool-keep-test.mjs`. Bundles with esbuild into
// local/.editor-tool-keep-test/ (gitignored). Prints only case names and
// pass or fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.editor-tool-keep-test');

await build({
  entryPoints: {
    editorStore: path.join(ROOT, 'src/components/sprites/editorStore.ts'),
    spriteProject: path.join(ROOT, 'src/lib/spriteProject.ts'),
  },
  bundle: true, platform: 'node', format: 'esm', outdir: OUT, logLevel: 'error',
  tsconfig: path.join(ROOT, 'tsconfig.json'), outExtension: { '.js': '.mjs' },
  external: ['zustand', 'zustand/*'],
});
const store = await import(pathToFileURL(path.join(OUT, 'editorStore.mjs')).href);
const { useEditorStore } = store;
const { createBlankProject } = await import(pathToFileURL(path.join(OUT, 'spriteProject.mjs')).href);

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
  } catch (e) {
    check(name, false, String(e && e.message ? e.message : e));
  }
}
const S = () => useEditorStore.getState();
const fresh = () => S().reset();

// 1. The store.

attempt('1a: the store has pickColor and the color tools are Pencil, Fill, Line and Rectangle', () => ({
  ok: typeof S().pickColor === 'function' && JSON.stringify(store.COLOR_TOOLS) === JSON.stringify(['pencil', 'fill', 'line', 'rect']),
  detail: { pickColor: typeof S().pickColor, tools: store.COLOR_TOOLS },
}));

attempt('1b (HQ -043): with Fill active, a palette pick sets the color and Fill is still active', () => {
  fresh();
  S().setActiveTool('fill');
  S().pickColor('#336699');
  return { ok: S().activeTool === 'fill' && S().foregroundColor === '#336699', detail: { tool: S().activeTool, color: S().foregroundColor } };
});

attempt('1c (HQ -043): with Fill active, the eyedropper then a pick: Fill is active again, with the picked color', () => {
  fresh();
  S().setActiveTool('fill');
  S().setActiveTool('eyedropper');
  S().pickColor('#aa5500');
  return { ok: S().activeTool === 'fill' && S().foregroundColor === '#aa5500', detail: { tool: S().activeTool, color: S().foregroundColor } };
});

for (const t of ['pencil', 'line', 'rect']) {
  attempt(`1d ${t}: a palette pick keeps it, and so does the eyedropper's way back`, () => {
    fresh();
    S().setActiveTool(t);
    S().pickColor('#101010');
    const kept = S().activeTool;
    S().setActiveTool('eyedropper');
    S().pickColor('#202020');
    return { ok: kept === t && S().activeTool === t && S().foregroundColor === '#202020', detail: { kept, back: S().activeTool } };
  });
}

for (const t of ['eraser', 'erasearea', 'magicfix']) {
  attempt(`1e ${t}: it does not draw with the color, so a pick hands over to Pencil, as before (palette and eyedropper)`, () => {
    fresh();
    S().setActiveTool(t);
    S().pickColor('#303030');
    const after = S().activeTool;
    S().setActiveTool(t);
    S().setActiveTool('eyedropper');
    S().pickColor('#404040');
    return { ok: after === 'pencil' && S().activeTool === 'pencil', detail: { palette: after, eyedropper: S().activeTool } };
  });
}

attempt('1f: a palette pick while the eyedropper is in hand also hands back to the tool it came from', () => {
  fresh();
  S().setActiveTool('line');
  S().setActiveTool('eyedropper');
  S().pickColor('#505050');
  return { ok: S().activeTool === 'line', detail: S().activeTool };
});

attempt('1g: choosing the eyedropper twice keeps the tool it first came from; a fresh editor comes from Pencil', () => {
  fresh();
  S().setActiveTool('rect');
  S().setActiveTool('eyedropper');
  S().setActiveTool('eyedropper');
  S().pickColor('#606060');
  const twice = S().activeTool;
  fresh();
  S().setActiveTool('eyedropper');
  S().pickColor('#707070');
  return { ok: twice === 'rect' && S().activeTool === 'pencil', detail: { twice, fresh: S().activeTool } };
});

// A 8 by 8 picture with a 4 by 4 square of one color, and that square selected.
function withSelection() {
  fresh();
  const W = 8; const H = 8;
  const px = new Uint8ClampedArray(W * H * 4);
  const mask = new Uint8Array(W * H);
  for (let y = 2; y < 6; y++) for (let x = 2; x < 6; x++) { px.set([200, 40, 40, 255], (y * W + x) * 4); mask[y * W + x] = 1; }
  S().loadProject(createBlankProject({ width: W, height: H, name: 'tool keep test' }), px);
  S().setActiveTool('select');
  S().setSelection(mask);
  return mask;
}

attempt('1h (DESIGN -019, AUDIT -023 L1): with Select and a selection up, a palette pick keeps Select in hand and the selection as it was', () => {
  const mask = withSelection();
  S().pickColor('#123456');
  const sel = S().selection;
  return { ok: S().activeTool === 'select' && !!sel && sel.every((v, i) => v === mask[i]) && S().foregroundColor === '#123456', detail: { tool: S().activeTool, kept: !!sel } };
});

attempt('1i: a lifted piece stays lifted through a palette pick', () => {
  withSelection();
  const lifted = S().liftSelection(false);
  S().pickColor('#654321');
  return { ok: lifted && S().activeTool === 'select' && !!S().floating, detail: { lifted, tool: S().activeTool, floating: !!S().floating } };
});

attempt('1j: choosing the eyedropper from Select ends the selection, as choosing any tool does, and its pick hands back to Select', () => {
  withSelection();
  S().setActiveTool('eyedropper');
  const ended = S().selection === null && S().floating === null;
  S().pickColor('#abcdef');
  return { ok: ended && S().activeTool === 'select', detail: { ended, back: S().activeTool } };
});

attempt('1k: choosing Pencil from Select still ends the selection (nothing else changed there)', () => {
  withSelection();
  S().setActiveTool('pencil');
  return S().selection === null && S().activeTool === 'pencil';
});

// 2. The editor body.

const body = fs.readFileSync(path.join(ROOT, 'src/components/sprites/PixelEditorBody.tsx'), 'utf8');

attempt('2a: no pick in the editor sets Pencil by itself any more: the eyedropper and both palettes call pickColor', () => {
  const eyedrop = /const hex = eyedrop\(x, y\);\s*if \(hex\) pickColor\(hex\);/.test(body);
  const panel = /onPick=\{\(c\) => pickColor\(c\)\}/.test(body);
  const sheet = /onPick=\{\(c\) => \{ pickColor\(c\); setSheetOpen\(false\); \}\}/.test(body);
  const stray = (body.match(/setColor\([^)]*\);\s*setTool\('pencil'\)/g) || []).length;
  return { ok: eyedrop && panel && sheet && stray === 0, detail: { eyedrop, panel, sheet, stray } };
});

attempt('2b: the color picker still only sets the color', () => (body.match(/onChange=\{\(e\) => setColor\(e\.target\.value\)\}/g) || []).length === 2);

attempt('2c (DESIGN -046): the canvas view keeps its size while Magic fix\'s bar shows; no magic inset on it', () => {
  const m = body.match(/ref=\{containerRef\}[\s\S]*?touchAction: 'none'/);
  return { ok: !!m && !/magicRoom|magicBarAt|magicInset/.test(m[0]), detail: m ? m[0].match(/.*magic(Room|BarAt|Inset).*/g) : 'no container' };
});

attempt('2d: the bar no longer makes the view refit (no keep-whole nudge, no magic inset ref)', () => ({
  // Two nudges, neither from Magic fix: the Select and Every frame bars, and the frame strip growing (XF-L1).
  ok: !/magicInsetRef/.test(body) && (body.match(/keepWholeRef\.current = true/g) || []).length === 2 && body.includes('else if (v > old) keepWholeRef.current = true;'),
  detail: { insetRef: /magicInsetRef/.test(body), nudges: (body.match(/keepWholeRef\.current = true/g) || []).length },
}));

attempt('2e (DESIGN -019, -029): the bar floats on the elevated surface with a border and a shadow that shows on the dark theme, over the canvas, above the zoom pill', () =>
  /data-magic-bar=""\s*className="absolute z-20 [^"]*bg-bg-elevated border border-border-strong shadow-lg shadow-black\/50 [^"]*"\s*style=\{\{ bottom: magicBarAt\.bottom \}\}/.test(body)
  && !/data-magic-bar=""\s*className="[^"]*shadow-md/.test(body));

attempt('2f: the brush-size notice sits 8 px above the bar while it shows, since the view no longer ends above it', () =>
  /style=\{magicRoom && magicBarAt\.top > 0 \? \{ bottom: magicBarAt\.top \+ 8 \} : undefined\}\s*>\s*\{brushToast\}/.test(body));

attempt('2g: no em dash in this test or in the lines of this change (the two source files hold older ones)', () => {
  const dash = String.fromCharCode(0x2014);
  const own = fs.readFileSync(path.join(ROOT, 'scripts/editor-tool-keep-test.mjs'), 'utf8').includes(dash);
  const src = fs.readFileSync(path.join(ROOT, 'src/components/sprites/editorStore.ts'), 'utf8') + body;
  const mine = src.split('\n').filter((l) => /pickColor|COLOR_TOOLS|toolBeforeEyedropper|toolAfterPick|2026-12-16-04[367]|2026-12-20-019|2026-12-20-029|shadow-lg/.test(l) && l.includes(dash));
  return { ok: !own && mine.length === 0, detail: { own, mine } };
});

if (failed) {
  console.log(`${failed} failed`);
  process.exit(1);
}
console.log('all passed');
