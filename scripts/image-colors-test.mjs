// scripts/image-colors-test.mjs
//
// "Image colors" from every frame (HQ 2026-12-29-404 item 1; DESIGN -405,
// HQ -407): a color counts by the most of any one frame it covers, so a
// color that matters in one frame (a spark in frame 5) keeps its place among
// the 16, where today's palette took the first 16 colors of the frame showing
// in reading order. Run from the repo root: `node scripts/image-colors-test.mjs`.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.image-colors-test', 'imagePalette.mjs');
await build({ entryPoints: [path.join(ROOT, 'src/lib/imagePalette.ts')], bundle: true, format: 'esm', platform: 'node', outfile: OUT, logLevel: 'silent' });
const P = await import(pathToFileURL(OUT).href);
let failed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  ${JSON.stringify(detail).slice(0, 400)}`}`);
  if (!ok) failed++;
}
const pf = typeof P.paletteFromFrames === 'function' ? P.paletteFromFrames : () => null;
const hex = (c) => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
const W = 16, H = 16;
// A frame from runs of [color, count], in reading order; the rest see-through.
const frame = (runs) => { const d = new Uint8ClampedArray(W * H * 4); let p = 0; for (const [c, n, a = 255] of runs) for (let k = 0; k < n; k++, p++) d.set([...c, a], p * 4); return d; };
const C = Array.from({ length: 20 }, (_, i) => [10 + i * 11, 200 - i * 9, (i * 37) % 256]);

// Six frames: nineteen colors in all; the spark (C[19]) lives only in frame 5, 12 px.
const base = (extra = []) => frame([...Array.from({ length: 16 }, (_, i) => [C[i], 10 - (i % 5)]), ...extra]);
const frames = [base(), base(), base(), base(), base([[C[19], 12]]), base([[C[17], 3], [C[18], 2]])];
const pal = pf(frames, 16);
check('i1: nineteen colors over six frames give sixteen', Array.isArray(pal) && pal.length === 16, pal);
check('i2: the spark that lives only in frame 5, 12 px there, keeps its place among the sixteen', Array.isArray(pal) && pal.includes(hex(C[19])), pal);
check('i3: a color only a few pixels of one frame cover gives way first', Array.isArray(pal) && !pal.includes(hex(C[18])), pal);
// Ranked by the most of one frame a color covers, not by its total: a color at 20 px in one frame ranks above one at 5 px in each of six.
const r2 = pf([frame([[C[0], 5], [C[1], 20]]), frame([[C[0], 5]]), frame([[C[0], 5]]), frame([[C[0], 5]]), frame([[C[0], 5]]), frame([[C[0], 5]])], 1);
check('i4: by the most of any one frame, not the total: 20 px in one frame beats 5 px in each of six', JSON.stringify(r2) === JSON.stringify([hex(C[1])]), r2);
const r3 = pf([frame([[C[3], 4], [C[2], 4]])], 16);
check('i5: ties keep the order they first appear in', JSON.stringify(r3) === JSON.stringify([hex(C[3]), hex(C[2])]), r3);
const r4 = pf([frame([[C[0], 3, 5], [C[1], 3, 9], [C[2], 3, 10]])], 16);
check('i6: nearly see-through pixels (alpha under 10) are not colors, as before', JSON.stringify(r4) === JSON.stringify([hex(C[2])]), r4);
check('i7: no frames, or nothing drawn, gives none', JSON.stringify(pf([], 16)) === '[]' && JSON.stringify(pf([new Uint8ClampedArray(W * H * 4)], 16)) === '[]');
const one = pf([frame([[C[5], 2], [C[6], 9]])], 16);
check('i8: one picture: the color that covers most comes first', JSON.stringify(one) === JSON.stringify([hex(C[6]), hex(C[5])]), one);
// The Aseprite path skips only fully see-through pixels, as its firstColors did.
const a1 = pf([frame([[C[0], 3, 1], [C[1], 2]])], 16, 1);
check('i9: a threshold of 1 keeps faint pixels (the .aseprite opening\'s rule)', JSON.stringify(a1) === JSON.stringify([hex(C[0]), hex(C[1])]), a1);

// The wiring.
const body = fs.readFileSync(path.join(ROOT, 'src/components/sprites/PixelEditorBody.tsx'), 'utf8');
const open = fs.readFileSync(path.join(ROOT, 'src/lib/asepriteEditorOpen.ts'), 'utf8');
check('i10: an animation opened in the editor takes its Image colors from every frame', body.includes('setPalette(paletteFromFrames(list.map((f) => f.pixels), 16));') && !body.includes('extractPaletteFromImageData('));
check('i11: one picture, the same rule', body.includes('setPalette(paletteFromFrames([imageData.data], 16));'));
check('i12: an .aseprite file with no palette of its own: every frame\'s picture, as shown', /const palette = opened\.palette && opened\.palette\.length > 0 \? opened\.palette\.slice\(0, 256\) : paletteFromFrames\(opened\.frames\.map\(\(f\) => compositeCels\(f\.cels, shownLayers, W, H\)\), 16, 1\);/.test(open) && !/firstColors/.test(open));

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
