/**
 * Lays an Aseprite import's frames out as Upload & Slice's sheet (S2; HQ
 * 2026-12-20-126): the sheet image, a data URL per frame, "All Frames" and
 * a group per tag, as one SheetSessionState the store takes whole
 * (restoreSheetSession), as the sample sheet does. Unlike the sample, the
 * sheet is the person's own, so it is saved on this device like a sliced
 * sheet. Browser only (canvas); the plan itself is src/lib/asepriteImport.ts.
 */

import type { ImportPlan } from './asepriteImport';
import type { AseImportSprite } from './asepriteImportClient';
import type { SheetSessionState } from './sheetSession';
import type { SpriteAnimation, SpriteFrame, SpriteSheet } from './types';

/** The sheet's name: the file's name without its extension (DESIGN 2026-12-20-128). */
export function importSheetName(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '') || 'aseprite_sprite';
}

export async function buildImportSession(sprite: AseImportSprite, plan: ImportPlan, name: string, stamp: number = Date.now()): Promise<SheetSessionState> {
  const { generateFrameId, frameToDataURL } = await import('./spriteUtils');
  const W = plan.frameWidth;
  const H = plan.frameHeight;
  const sheetCanvas = document.createElement('canvas');
  sheetCanvas.width = plan.columns * W;
  sheetCanvas.height = plan.rows * H;
  const sheetCtx = sheetCanvas.getContext('2d');
  const frameCanvas = document.createElement('canvas');
  frameCanvas.width = W;
  frameCanvas.height = H;
  const frameCtx = frameCanvas.getContext('2d');
  if (!sheetCtx || !frameCtx) throw new Error('no 2d context');

  const frames: SpriteFrame[] = [];
  const urls = new Map<string, string>();
  sprite.frames.forEach((f, i) => {
    const image = new ImageData(new Uint8ClampedArray(f.pixels), W, H);
    const at = plan.frames[i];
    sheetCtx.putImageData(image, at.x, at.y);
    frameCtx.clearRect(0, 0, W, H);
    frameCtx.putImageData(image, 0, 0);
    const id = generateFrameId();
    urls.set(id, frameToDataURL(frameCanvas));
    frames.push({ id, imageData: null, x: at.x, y: at.y, width: W, height: H, duration: at.durationMs });
  });

  const blob = await new Promise<Blob | null>((resolve) => sheetCanvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('the sheet could not be drawn');
  const spriteSheet: SpriteSheet = {
    id: `sheet-${stamp}`,
    name,
    sourceImage: URL.createObjectURL(blob),
    frameWidth: W,
    frameHeight: H,
    columns: plan.columns,
    rows: plan.rows,
    totalFrames: frames.length,
    animations: [{ id: 'all-frames', name: 'All Frames', type: 'all', frames, fps: plan.allFps, loop: true }],
    padding: 0,
  };
  const animations: SpriteAnimation[] = plan.groups.map((g, i) => ({
    id: `aseprite-${stamp}-${i}`,
    name: g.name,
    type: g.type,
    frames: g.frames.map((k) => frames[k]),
    fps: g.fps,
    loop: g.loop,
  }));
  return { spriteSheet, animations, frameDataUrls: urls, currentSheetMetadata: null, generationStyle: null };
}
