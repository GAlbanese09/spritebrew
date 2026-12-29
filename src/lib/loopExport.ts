/**
 * "Generate here, polish anywhere" (HQ 2026-12-10-031; ENG -023): the Animate
 * result card's loop, as it plays (the order after Remove and Duplicate,
 * ping-pong written out, the speed shown), carried to the Slicer and written
 * for Aseprite, Unity and Godot by the writers /export uses today.
 *
 * Pure, so it is tested offline (scripts/loop-export-test.mjs).
 *
 * The loop the card hands the Slicer, and how the card keeps its own hints
 * meanwhile, are in src/lib/slicerLoop.ts (re-exported here).
 */

import type { SlicerHints } from '@/lib/generationHistory';
import type { ExportOptions } from '@/lib/exportEngine';
import type { SpriteAnimation } from '@/lib/types';
import { ANIMATION_TYPES } from '@/lib/constants';
import { exportNames } from '@/lib/exportNames';
import { ENGINE_PRESETS } from '@/lib/exportPresets';
import { durationFromFps } from '@/lib/editorFrames';

export {
  cardHintsOf,
  handOverOf,
  hintsWithoutLoop,
  sameHandOver,
  sameHints,
  slicerImageOf,
  type HandOver,
  type SlicerLoop,
} from '@/lib/slicerLoop';

/** The Slicer's hints for the loop: its frame count and speed, and its rows
 *  when the card's hints name rows. Everything else is the card's. */
export function loopSlicerHints(card: SlicerHints, played: number, cols: number, fps: number): SlicerHints {
  const next: SlicerHints = { ...card, frameCount: played, fps };
  if (card.rows !== undefined) next.rows = Math.ceil(played / Math.max(1, Math.floor(cols)));
  return next;
}

/** The speed Auto-assign gives a row the hints name: the hints' own (a loop
 *  sent from the card), else the type's default. */
export function hintFps(hints: SlicerHints | null, fallback: number): number {
  const fps = hints?.fps;
  return typeof fps === 'number' && Number.isInteger(fps) && fps > 0 ? fps : fallback;
}

/** The animation's name, from the action the card's hints carry: the type's
 *  label ("Jump", "Destroy"); "Custom" for a Custom Action, a short stable
 *  name rather than its text (DESIGN 2026-12-10-035); "Animation" for
 *  anything else. */
export function loopAnimationName(hints: SlicerHints | null): string {
  const type = hints?.animationType;
  if (type === 'custom') return 'Custom';
  return ANIMATION_TYPES.find((t) => t.id === type)?.label ?? 'Animation';
}

function loopAnimationType(hints: SlicerHints | null): string {
  const type = hints?.animationType;
  return type && ANIMATION_TYPES.some((t) => t.id === type) ? type : 'custom';
}

/**
 * The writers' input for the loop: one animation named after the action, its
 * frames as played (each its own frame, a duplicate included; the .aseprite
 * writer links identical frames), each frame at the loop's speed, within the
 * writers' 20 to 5000 ms as the editor keeps it (durationFromFps). The files
 * are named after the action through exportNames.ts, as DESIGN asked
 * (2026-12-10-035): jump.aseprite, jump.tres. The export page names its own
 * files after the sheet.
 */
export function loopExportOptions(
  frameUrls: readonly string[],
  frameW: number,
  frameH: number,
  fps: number,
  hints: SlicerHints | null
): Omit<ExportOptions, 'aiMark' | 'aiEdited'> {
  const name = loopAnimationName(hints);
  const duration = durationFromFps(fps);
  const frameDataUrls = new Map<string, string>();
  const frames: SpriteAnimation['frames'] = frameUrls.map((url, i) => {
    const id = `loop_${i}`;
    frameDataUrls.set(id, url);
    return { id, imageData: null, x: 0, y: 0, width: frameW, height: frameH, duration };
  });
  const animation: SpriteAnimation = { id: 'loop', name, type: loopAnimationType(hints), frames, fps, loop: true };
  return {
    animations: [animation],
    frameDataUrls,
    frameWidth: frameW,
    frameHeight: frameH,
    padding: 0,
    powerOfTwo: false,
    includeMetadata: true,
    sheetName: exportNames([name])[0].file,
  };
}

/** The writer an item uses: Unity is the .aseprite route, as the export
 *  page's Unity preset. */
export type EngineDownload = 'aseprite' | 'unity' | 'godot';

function presetLine(id: 'unity' | 'godot'): string {
  return ENGINE_PRESETS.find((p) => p.id === id)?.summary ?? '';
}

/** The card's "Download for" menu, in DESIGN's words (2026-12-10-035; the
 *  Aseprite line -045, AUDIT engine-downloads-1 r1 L7). Unity's
 *  and Godot's lines are the export page's own, so both say the same. */
export const ENGINE_DOWNLOADS: readonly { id: EngineDownload; label: string; line: string }[] = [
  { id: 'aseprite', label: 'Aseprite (.aseprite)', line: 'A zip: the .aseprite file (frames, timing and one tag) with its PNG and JSON.' },
  { id: 'unity', label: 'Unity', line: presetLine('unity') },
  { id: 'godot', label: 'Godot 4', line: presetLine('godot') },
];

/** The button's name for a screen reader. */
export const DOWNLOAD_FOR_NAME = 'Download for an editor or engine';

/** Shown under the Next row's buttons when the files cannot be made. */
export const ENGINE_ERROR = 'Could not make the files. Try again, or use Send to Slicer and export from there.';

/** Shown when Send to Slicer cannot make the loop's sheet (AUDIT
 *  engine-downloads-1 r1 L6; DESIGN 2026-12-10-045). */
export const SLICER_ERROR = "Could not make the loop's sheet. Try again, or press Reset to send the whole sheet.";
