/**
 * Turns an Aseprite import into Upload & Slice's sheet (S2; HQ
 * 2026-12-20-126): the sheet image, a data URL per frame, "All Frames" and a
 * group per tag, as one SheetSessionState the store takes whole
 * (restoreSheetSession), as the sample sheet does. Unlike the sample, the
 * sheet is the person's own, so it is saved on this device like a sliced
 * sheet. The Worker has already drawn and encoded every image (AUDIT
 * 2026-12-21-010, M1), so nothing here draws; the plan itself is
 * src/lib/asepriteImport.ts.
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
  const { generateFrameId } = await import('./spriteUtils');
  if (sprite.frameUrls.length !== plan.frames.length) throw new Error('frames and plan differ');
  const W = plan.frameWidth;
  const H = plan.frameHeight;
  const frames: SpriteFrame[] = [];
  const urls = new Map<string, string>();
  plan.frames.forEach((at, i) => {
    const id = generateFrameId();
    urls.set(id, sprite.frameUrls[i]);
    frames.push({ id, imageData: null, x: at.x, y: at.y, width: W, height: H, duration: at.durationMs });
  });
  const spriteSheet: SpriteSheet = {
    id: `sheet-${stamp}`,
    name,
    sourceImage: URL.createObjectURL(sprite.sheet),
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
  // An Aseprite file carries no AI mark in version one (specs/ai-mark.md).
  return { spriteSheet, animations, frameDataUrls: urls, currentSheetMetadata: null, generationStyle: null, sheetAi: null };
}
