/**
 * Normal maps on Export, the files (specs/normal-maps.md "What and where"
 * and "Engines"; DESIGN room 2026-12-29-014). The normal map is made from
 * the very canvas the exporter writes, after any resize or snap, with the
 * cells it lays out, so every rect matches by construction. One slope for
 * the whole export (src/lib/normalMap.ts): the light is the same on every
 * frame and every file. It is always plain RGBA: a normal map cannot be
 * palette-indexed.
 */
import { cellDepth, normalMap, slopeFromDepth, type CellRect } from '@/lib/normalMap';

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

/** The slope for an export: from the deepest of its frames. */
export function exportSlope(frames: readonly HTMLCanvasElement[]): number {
  let depth = 0;
  for (const f of frames) {
    if (f.width < 1 || f.height < 1) continue;
    depth = Math.max(depth, cellDepth(pixelsOf(f), { x: 0, y: 0, w: f.width, h: f.height }));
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

/** The normal map of a written canvas, as a canvas of the same size. */
export function normalCanvas(source: HTMLCanvasElement, cells: readonly CellRect[], slopePx: number, choice: NormalMapChoice): HTMLCanvasElement {
  const map = normalMap(pixelsOf(source), cells, { strength: choice.strength, slopePx });
  const out = document.createElement('canvas');
  out.width = source.width;
  out.height = source.height;
  const ctx = out.getContext('2d')!;
  const img = ctx.getImageData(0, 0, out.width, out.height);
  img.data.set(map.data);
  ctx.putImageData(img, 0, 0);
  return out;
}
