/**
 * Normal maps on Export, the files (specs/normal-maps.md "What and where"
 * and "Engines"; DESIGN room 2026-12-29-014). The normal map is made from
 * the very canvas the exporter writes, after any resize or snap, with the
 * cells it lays out, so every rect matches by construction. One slope for
 * the whole export (src/lib/normalMap.ts): the light is the same on every
 * frame and every file. It is always plain RGBA: a normal map cannot be
 * palette-indexed.
 */
import { cellDepth, normalCell, normalMap, slopeFromDepth, type CellRect } from '@/lib/normalMap';

/** What the Export page asks for: absent means no normal map. */
export interface NormalMapChoice {
  /** 0 (Soft) to 1 (Strong). */
  strength: number;
}

export const normalSheetName = (stem: string) => `${stem}_normal.png`;
export const normalStripName = (file: string, count: number) => `${file}_normal_strip${count}.png`;
export const normalFrameName = (file: string, index: number) => `${file}_${String(index).padStart(2, '0')}_normal.png`;

/** Godot 4: an AtlasTexture inside a CanvasTexture ignores its region
 *  (godot issue 67936), so the normal sheet goes through this shader. The
 *  canvas shader's UV spans the whole sheet, so one normal sheet serves
 *  every frame. */
export const GODOT_NORMAL_SHADER_FILE = 'spritebrew_normal.gdshader';
export const GODOT_NORMAL_SHADER = `shader_type canvas_item;

uniform sampler2D normal_sheet : filter_nearest;

void fragment() {
\tNORMAL_MAP = texture(normal_sheet, UV).rgb;
}
`;

/** With the palette swap too, one shader does both (HQ 2026-12-29-252):
 *  the swap's shader, which also hands NORMAL_MAP the normal sheet at the
 *  same UV. Its modulate stays as the swap keeps it. */
export const GODOT_LIT_SWAP_SHADER_FILE = 'palette_swap_lit.gdshader';

/** The palette swap's shader with the normal sheet added. Throws when the
 *  swap's shader no longer has the two places it goes, so a change there
 *  cannot silently drop the light. */
export function litSwapShader(swap: string): string {
  const uniformAt = 'uniform int palette_bands = 1;\n';
  const colorAt = /(\tCOLOR = [^\n]*\n)(\})/;
  if (!swap.includes(uniformAt) || !colorAt.test(swap)) throw new Error('the palette swap shader changed: the normal map has no place in it');
  return swap
    .replace('// SpriteBrew\'s palette swap, for Godot 4.', '// SpriteBrew\'s palette swap with a normal map, for Godot 4. Add a PointLight2D to see the light.')
    .replace(uniformAt, `${uniformAt}uniform sampler2D normal_sheet : filter_nearest;\n`)
    .replace(colorAt, '$1\tNORMAL_MAP = texture(normal_sheet, UV).rgb;\n$2');
}

function pixelsOf(canvas: HTMLCanvasElement): { width: number; height: number; data: Uint8ClampedArray } {
  const img = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
  return { width: canvas.width, height: canvas.height, data: img.data };
}

/** About how long the normal maps are worked on before the page gets a
 *  turn (AUDIT S4NM-L3, REV-S6L-M1). */
export const SLICE_MS = 8;

/** Gives the page a turn by a message on a fresh channel, which runs as its
 *  own task, after what is already waiting: never a timer, so there is no
 *  4 ms floor per turn and none of the timer throttling a hidden tab gets
 *  (REV-S6L-M1). Not scheduler.yield: its turn comes back before the page's
 *  own timers run. */
function giveWay(): Promise<void> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });
}

/** One clock for every call, so frames made one by one share it too. */
let sliceStart = 0;

/** After a piece of work: when about SLICE_MS have gone since the page's
 *  last turn, gives it one. Also the result check's (CHK-L1), on the same
 *  clock: one helper for the page. */
export async function turnIfDue(): Promise<void> {
  if (performance.now() - sliceStart < SLICE_MS) return;
  await giveWay();
  sliceStart = performance.now();
}

/** The slope for an export: from the deepest of its frames, in slices. */
export async function exportSlope(frames: readonly HTMLCanvasElement[]): Promise<number> {
  let depth = 0;
  for (const f of frames) {
    if (f.width < 1 || f.height < 1) continue;
    depth = Math.max(depth, cellDepth(pixelsOf(f), { x: 0, y: 0, w: f.width, h: f.height }));
    await turnIfDue();
  }
  return slopeFromDepth(depth);
}

/** The cells of a grid sheet as assembleGridSheet lays them out. */
export function gridCells(count: number, columns: number, fw: number, fh: number, padding: number): CellRect[] {
  return Array.from({ length: count }, (_, i) => ({ x: (i % columns) * (fw + padding), y: Math.floor(i / columns) * (fh + padding), w: fw, h: fh }));
}

/** The cells of a strip as assembleStripSheet lays it out. */
export function stripCells(count: number, fw: number, fh: number): CellRect[] {
  return Array.from({ length: count }, (_, i) => ({ x: i * fw, y: 0, w: fw, h: fh }));
}

/** The normal map of a written canvas, as a canvas of the same size: flat,
 *  then cell by cell in slices, so the page answers while it is made (AUDIT
 *  S4NM-L3, REV-S6L-M1). The pixels are the library's normalMap at this
 *  slope. */
export async function normalCanvas(source: HTMLCanvasElement, cells: readonly CellRect[], slopePx: number, choice: NormalMapChoice): Promise<HTMLCanvasElement> {
  const src = pixelsOf(source);
  const map = normalMap(src, [], { strength: choice.strength, slopePx });
  for (const cell of cells) {
    normalCell(src, cell, map.data, { strength: choice.strength, slopePx });
    await turnIfDue();
  }
  const out = document.createElement('canvas');
  out.width = source.width;
  out.height = source.height;
  const ctx = out.getContext('2d')!;
  const img = ctx.getImageData(0, 0, out.width, out.height);
  img.data.set(map.data);
  ctx.putImageData(img, 0, 0);
  return out;
}
