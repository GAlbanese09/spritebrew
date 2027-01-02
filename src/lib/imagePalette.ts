/**
 * Extract unique pixel colors from an ImageData, skipping transparent pixels.
 * Returns up to maxColors hex strings (with # prefix), in order of first
 * appearance.
 *
 * Pulled out of PixelEditor.tsx during Phase 1 of the v2 editor refactor so
 * the same logic can seed:
 *   - PixelEditorBody (on frame load, working palette)
 *   - EditorLanding (on image upload, palette preview — future use)
 *
 * Pure function — no React, no DOM, safe to call from any context that has
 * an ImageData in hand.
 */
export function extractPaletteFromImageData(
  imageData: ImageData,
  maxColors = 16
): string[] {
  const colors = new Set<string>();
  for (let i = 0; i < imageData.data.length; i += 4) {
    if (imageData.data[i + 3] < 10) continue;
    const r = imageData.data[i];
    const g = imageData.data[i + 1];
    const b = imageData.data[i + 2];
    colors.add(
      `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`
    );
    if (colors.size >= maxColors) break;
  }
  return Array.from(colors).slice(0, maxColors);
}

/**
 * "Image colors" from every frame (HQ 2026-12-29-404 item 1; DESIGN -405,
 * HQ -407). Each color counts by the most of any one frame it covers (its
 * pixels in that frame; the frames share one size), not by its total, so a
 * color that matters in one frame, a spark in frame 5, keeps its place among
 * the `maxColors` where a color spread thin does not. Ties keep the order
 * colors first appear in, frame by frame in reading order. Pixels with alpha
 * under `minAlpha` are not colors (10, as extractPaletteFromImageData; the
 * .aseprite opening passes 1). One frame: the colors that cover most.
 */
export function paletteFromFrames(
  frames: readonly (Uint8ClampedArray | Uint8Array)[],
  maxColors = 16,
  minAlpha = 10,
): string[] {
  const best = new Map<number, number>();
  const order: number[] = [];
  const here = new Map<number, number>();
  for (const px of frames) {
    here.clear();
    for (let i = 0; i + 3 < px.length; i += 4) {
      if (px[i + 3] < minAlpha) continue;
      const key = (px[i] << 16) | (px[i + 1] << 8) | px[i + 2];
      here.set(key, (here.get(key) ?? 0) + 1);
    }
    for (const [key, n] of here) {
      const was = best.get(key);
      if (was === undefined) order.push(key);
      if (was === undefined || n > was) best.set(key, n);
    }
  }
  const rank = order.map((key, at) => ({ key, at, n: best.get(key) ?? 0 }));
  rank.sort((a, b) => b.n - a.n || a.at - b.at);
  return rank.slice(0, Math.max(0, maxColors)).map(({ key }) => `#${key.toString(16).padStart(6, '0')}`);
}
