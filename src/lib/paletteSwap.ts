/**
 * Recolor variants, slice 2: the Godot half (DESIGN design/tickets/recolor-variants.md,
 * "Slice 2"; HQ 2026-12-29-229). With variants made, Godot 4's download can
 * carry them as a palette swap: three files beside the sheet and its
 * SpriteFrames, which stay exactly as they are, so the .tres works with or
 * without the shader.
 *
 * - NAME_indexed.png: the sheet's size and layout, each drawn pixel's place in
 *   the palette texture held in red (the column) and green (the band). It is
 *   opaque everywhere, so a browser canvas writes it exactly; the shader takes
 *   the alpha from the sprite itself.
 * - NAME_palettes.png: one row per variant, the original first. A row holds
 *   256 places at most; with more colors each variant takes several rows,
 *   one band each, so the texture is never wider than 256.
 * - palette_swap.gdshader: reads the index sheet at the sprite's own UV (an
 *   AtlasTexture's UV is the whole sheet's), the color from the chosen row by
 *   texelFetch, and the alpha from the sprite, times the node's modulate and
 *   self_modulate, kept from the vertex (REV-VG-L1), so a fade or a hurt
 *   flash still works. The palette is read as color (source_color), so with
 *   HDR 2D on (Forward+, Mobile) the swap shows as the plain sprite does; the
 *   index sheet holds places and is read as data (PILOT 2026-12-30-064 case
 *   6; HQ 2026-12-30-065).
 *
 * Only exact ramp colors change in a variant (variantMapping), so each row
 * draws what the editor's download of that variant holds. Pure, so it is
 * tested offline (scripts/palette-swap-test.mjs).
 */
import { keyOf, rgbOfKey, type ColorKey } from './paletteRemap';
import { variantMapping, type RecolorVariant } from './recolorVariants';
import type { SavedPalette } from './palettes';

/** Places in one row of the palette texture (red holds the column). */
export const SWAP_COLUMNS = 256;
/** Places in all (green holds the band). */
export const SWAP_MAX_COLORS = SWAP_COLUMNS * 256;

/** DESIGN's words (drafts until HQ approves them). */
export const SWAP_WORDS = {
  label: 'Add the variants as a palette swap',
  hint: 'Godot gets one indexed sheet, a palette texture with a row per variant, and a shader. Pick a row in the starter scene to recolor in the game.',
  note: 'With variants, the starter scene recolors: change palette_row on its material, 0 for the original.',
  /** DESIGN 2026-12-29-259, item 3: past 65,536 colors, the sheet's own
   *  count and the way out. */
  tooMany: (count: number) => `This sheet has ${count.toLocaleString('en-US')} colors, more than a palette swap can hold, so the download has no swap files. Snapping it to the project palette brings the count down.`,
};

export interface Pixels {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface PaletteSwap {
  indexed: Pixels;
  palettes: Pixels;
  /** Rows of the texture per variant: 1 up to 256 colors. */
  bands: number;
  /** The original and each variant. */
  rows: number;
  /** Colors drawn in the sheet. */
  colors: number;
}

/** The index sheet and the palette texture for `sheet`, or null past
 *  SWAP_MAX_COLORS. A color is its red, green and blue: pixels of one color
 *  with different alpha share a place. */
export function paletteSwap(sheet: Pixels, palette: SavedPalette, variants: readonly RecolorVariant[]): PaletteSwap | null {
  const { width, height, data } = sheet;
  const place = new Map<ColorKey, number>();
  const keys: ColorKey[] = [];
  const out = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < out.length; i += 4) {
    out[i + 3] = 255;
    if (data[i + 3] === 0) continue;
    const k = keyOf(data[i], data[i + 1], data[i + 2]);
    let n = place.get(k);
    if (n === undefined) {
      if (keys.length >= SWAP_MAX_COLORS) return null;
      n = keys.length;
      place.set(k, n);
      keys.push(k);
    }
    out[i] = n % SWAP_COLUMNS;
    out[i + 1] = Math.floor(n / SWAP_COLUMNS);
  }
  const bands = Math.max(1, Math.ceil(keys.length / SWAP_COLUMNS));
  const pw = Math.max(1, Math.min(keys.length, SWAP_COLUMNS));
  const rows = 1 + variants.length;
  const ph = rows * bands;
  const pal = new Uint8ClampedArray(pw * ph * 4);
  for (let j = 3; j < pal.length; j += 4) pal[j] = 255;
  const maps: (Map<ColorKey, ColorKey> | null)[] = [null, ...variants.map((v) => variantMapping(palette, v.shifts))];
  maps.forEach((m, r) => {
    keys.forEach((k, n) => {
      const [R, G, B] = rgbOfKey(m?.get(k) ?? k);
      const j = (((r * bands + Math.floor(n / SWAP_COLUMNS)) * pw) + (n % SWAP_COLUMNS)) * 4;
      pal[j] = R;
      pal[j + 1] = G;
      pal[j + 2] = B;
    });
  });
  return { indexed: { width, height, data: out }, palettes: { width: pw, height: ph, data: pal }, bands, rows, colors: keys.length };
}

/** The colors drawn in `sheet` (red, green and blue of every pixel with any
 *  alpha), for the too-many line. */
export function sheetColorCount(sheet: Pixels): number {
  const seen = new Set<ColorKey>();
  for (let i = 0; i < sheet.data.length; i += 4) if (sheet.data[i + 3] !== 0) seen.add(keyOf(sheet.data[i], sheet.data[i + 1], sheet.data[i + 2]));
  return seen.size;
}

/** The three files' names for a download named `stem`. */
export function swapFileNames(stem: string): { indexed: string; palettes: string; shader: string } {
  return { indexed: `${stem}_indexed.png`, palettes: `${stem}_palettes.png`, shader: 'palette_swap.gdshader' };
}

/** The rows' names, for the starter scene: "original", then each variant. */
export function rowNames(variants: readonly RecolorVariant[]): string[] {
  return ['original', ...variants.map((v) => v.name)];
}

/** The shader, for Godot 4 (plain ASCII). */
export const PALETTE_SWAP_SHADER = `shader_type canvas_item;

// SpriteBrew's palette swap, for Godot 4.
// index_sheet is the sheet with each pixel's place in the palette: red is the
// column, green the band. palette has a row per variant, the original first.
// Set palette_row on this material: 0 is the original. The node's modulate
// and self_modulate still apply.
// palette is color, so it is read as sRGB (source_color) and HDR 2D shows it as drawn; index_sheet holds places, not color.
uniform sampler2D index_sheet : filter_nearest;
uniform sampler2D palette : source_color, filter_nearest;
uniform int palette_row = 0;
uniform int palette_bands = 1;

varying vec4 v_modulate;

void vertex() {
	v_modulate = COLOR;
}

void fragment() {
	vec4 c = texture(TEXTURE, UV);
	vec4 i = texture(index_sheet, UV);
	int rows = max(textureSize(palette, 0).y / max(palette_bands, 1), 1);
	int row = clamp(palette_row, 0, rows - 1);
	ivec2 at = ivec2(int(round(i.r * 255.0)), row * max(palette_bands, 1) + int(round(i.g * 255.0)));
	vec4 p = texelFetch(palette, at, 0);
	COLOR = vec4(p.rgb, c.a) * v_modulate;
}
`;
