/**
 * The editor's Download menu (DESIGN design/editor-crowded.md pick 1 and
 * design/editor-panel.md, with room 2026-12-29-104; HQ 2026-12-29-083,
 * -100): "Sheet (PNG)" first, every frame laid out in rows, one row that
 * wraps before it would pass 4,096 px; then "This frame (PNG)" and the
 * Aseprite file. The editor is never handed the grid a sheet came in as, so
 * the sheet always takes the one-row rule. Words are DESIGN's drafts until
 * HQ approves them.
 *
 * Pure, so it is tested offline (scripts/editor-download-test.mjs).
 */

import { cutName } from './editorLayers';

export const SHEET_MAX_PX = 4096;

/** Frames per row: all of them, unless a row would pass 4,096 px. */
export function sheetAcross(frames: number, frameWidth: number): number {
  return Math.max(1, Math.min(Math.max(1, frames), Math.floor(SHEET_MAX_PX / Math.max(1, frameWidth))));
}

export function sheetRows(frames: number, frameWidth: number): number {
  return Math.ceil(Math.max(1, frames) / sheetAcross(frames, frameWidth));
}

/** The frames left to right, then the next row; any cell after the last
 *  frame stays clear. */
export function assembleSheet(frames: readonly Uint8ClampedArray[], width: number, height: number, across: number): { width: number; height: number; data: Uint8ClampedArray } {
  const cols = Math.max(1, across);
  const rows = Math.ceil(Math.max(1, frames.length) / cols);
  const W = cols * width;
  const data = new Uint8ClampedArray(W * rows * height * 4);
  frames.forEach((f, n) => {
    const cx = (n % cols) * width;
    const cy = Math.floor(n / cols) * height;
    for (let y = 0; y < height; y++) data.set(f.subarray(y * width * 4, (y + 1) * width * 4), ((cy + y) * W + cx) * 4);
  });
  return { width: W, height: rows * height, data };
}

/** The project's name made safe for a file; "sprite" with none. */
function fileBaseOf(projectName: string): string {
  // Cut at 80 as the Aseprite name is, never inside an emoji (REV-DM-L1).
  return cutName((projectName || '').replace(/[\\/:*?"<>|]+/g, '-').trim(), 80) || 'sprite';
}

/** "Sheet (PNG)" and "Image (PNG)": {name}.png (DESIGN 2026-12-29-129). */
export function sheetFileName(projectName: string): string {
  return `${fileBaseOf(projectName)}.png`;
}

/** "This frame (PNG)": {name}_frame-3.png, so it never takes the sheet's
 *  place in the same folder. */
export function frameFileName(projectName: string, frame: number): string {
  return `${fileBaseOf(projectName)}_frame-${frame}.png`;
}

export const DOWNLOAD_WORDS = {
  button: 'Download',
  sheet: 'Sheet (PNG)',
  sheetLine: (frames: number, across: number) => (across >= frames ? `${frames} frames in one row` : `${frames} frames, ${across} across`),
  frame: 'This frame (PNG)',
  frameLine: (n: number) => `Frame ${n} only`,
  /** One picture, no frames: the PNG of it, with its size under it. */
  image: 'Image (PNG)',
  imageLine: (width: number, height: number) => `${width} × ${height}`,
  aseprite: 'Aseprite file',
  asepriteLine: 'Keeps layers and frame timing',
  kept: 'Kept in this browser',
  framesTitle: (n: number) => (n > 1 ? ` · ${n} frames` : ''),
  framesShort: (n: number) => (n > 1 ? ` · ${n}` : ''),
} as const;
