/**
 * "Edit" on a Gallery card (DESIGN 2026-12-29-103 part 2, approved HQ -107):
 * the sheet is handed to the editor once, in this page's memory only, with
 * the grid its frames sit on. Nothing is stored and nothing is sent; a
 * reload drops it, as the Resize handoff does (editorResizeHandoff.ts).
 *
 * When the Gallery card is sure of the frame size (src/lib/sheetFrameSize.ts),
 * it hands the sheet over with that grid. When it is not, it sends the sheet
 * to the Slicer and asks it to offer "Open in the editor", so the person
 * sees the grid before anything is cut; the Slicer then hands it over with
 * the grid the person checked. The editor cuts the frames and opens them on
 * one layer, with one tag named for the action.
 */

import type { OpenedSprite } from '@/lib/asepriteLayers';
import { framesAlong } from '@/lib/sliceGrid';
import type { SheetPixels } from '@/lib/sheetFrameSize';
import { ANIMATE_ACTION_TO_SLICER_TYPE } from '@/lib/galleryTypes';
import type { AiSource } from '@/lib/aiMark';

/** Where the frames sit on the sheet, read row-major (the Slicer's grid). */
export interface EditorGrid {
  frameW: number;
  frameH: number;
  offsetX: number;
  offsetY: number;
  padding: number;
  /** Frames to take, at most; null for every cell. */
  count: number | null;
}

export interface GalleryEditorHandoff {
  /** The sheet, as a URL this page can load (an object URL). */
  url: string;
  /** Null: the whole picture is one frame (a still sprite). */
  grid: EditorGrid | null;
  /** The tag over every frame, named for the action ("walk"); null for none. */
  tag: string | null;
  /** Frames a second, as the card plays it. */
  fps: number;
  /** The project's name in the editor (the prompt's first words). */
  name: string;
  /** The Gallery entry, for the project's source. */
  jobId: string | null;
  /** Where the picture came from, for the AI mark (specs/ai-mark.md). */
  aiMark?: AiSource | null;
  /** The result card's "See it in the editor" (DESIGN's ticket
   *  leftover-on-open, section 8.1; HQ 2026-12-30-093): the pixels its Clean
   *  left because they may be art, by frame on the grid (indices within the
   *  frame), which the editor shows as its marks. */
  marks?: { frame: number; idx: Int32Array }[];
}

/** The Gallery card's speed (src/app/gallery/page.tsx, SheetLoop fps). */
export const GALLERY_FPS = 8;

/** The tag's name for an Animate action, by the Slicer's own map ("walking"
 *  is "walk"; AUDIT 2026-12-29-293, ED1-L1); an action the map lacks keeps
 *  its name; none, no tag. */
export function editorTagOf(action: string | null | undefined): string | null {
  if (!action) return null;
  return ANIMATE_ACTION_TO_SLICER_TYPE[action] ?? action;
}

/** What the Slicer needs to hand the sheet on: the project's name, the tag
 *  and the Gallery entry. */
export type SlicerEditorAsk = Pick<GalleryEditorHandoff, 'name' | 'tag' | 'jobId'>;

let forEditor: GalleryEditorHandoff | null = null;
let slicerAsk: SlicerEditorAsk | null = null;

/** The Gallery card or the Slicer hands a sheet over. */
export function sendGalleryToEditor(handoff: GalleryEditorHandoff): void {
  forEditor = handoff;
}

/** /editor takes it once. */
export function takeGalleryForEditor(): GalleryEditorHandoff | null {
  const h = forEditor;
  forEditor = null;
  return h;
}

/** "Edit" on a card that is not sure of its frame size: the Slicer it opens
 *  offers "Open in the editor", with DESIGN's line. */
export function askSlicerForEditor(ask: SlicerEditorAsk): void {
  slicerAsk = ask;
}

/** The Slicer takes the ask once. */
export function takeSlicerEditorAsk(): SlicerEditorAsk | null {
  const ask = slicerAsk;
  slicerAsk = null;
  return ask;
}

/** The project's name: the prompt's first six words. */
export function editorNameOf(prompt: string): string {
  const words = prompt.trim().split(/\s+/).filter(Boolean).slice(0, 6).join(' ');
  return words || 'Gallery sprite';
}

/** DESIGN 2026-12-29-103 part 2: the line at the Slicer's top. */
export const SLICER_EDITOR_LINE = 'Check the frame size, then press Open in the editor.';

/** The top-left corner of each frame the grid takes, row-major. */
export function framePlaces(width: number, height: number, grid: EditorGrid): { x: number; y: number }[] {
  const gap = Math.max(0, grid.padding);
  const cols = framesAlong(width, grid.frameW, grid.padding, grid.offsetX);
  const rows = framesAlong(height, grid.frameH, grid.padding, grid.offsetY);
  const all = cols * rows;
  const n = grid.count !== null && grid.count >= 0 ? Math.min(grid.count, all) : all;
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i < n; i++) {
    out.push({ x: grid.offsetX + (i % cols) * (grid.frameW + gap), y: grid.offsetY + Math.floor(i / cols) * (grid.frameH + gap) });
  }
  return out;
}

/**
 * The sheet as the editor opens it: one layer, "Art", a frame per cell of the
 * grid (or the whole picture), each shown for 1000 / fps ms, and one tag over
 * them all when the handoff names one. Null when the grid takes no frame.
 */
export function openedFromSheet(sheet: SheetPixels, handoff: Pick<GalleryEditorHandoff, 'grid' | 'tag' | 'fps'>): OpenedSprite | null {
  const { width: W, height: H, data } = sheet;
  if (!(W > 0 && H > 0) || data.length < W * H * 4) return null;
  const grid: EditorGrid = handoff.grid ?? { frameW: W, frameH: H, offsetX: 0, offsetY: 0, padding: 0, count: 1 };
  const fw = grid.frameW, fh = grid.frameH;
  if (!(Number.isInteger(fw) && Number.isInteger(fh) && fw > 0 && fh > 0)) return null;
  const places = framePlaces(W, H, grid);
  if (places.length === 0) return null;
  const durationMs = Math.round(1000 / (handoff.fps > 0 ? handoff.fps : GALLERY_FPS));
  const frames = places.map(({ x, y }) => {
    const cel = new Uint8ClampedArray(fw * fh * 4);
    for (let row = 0; row < fh; row++) {
      const sy = y + row;
      if (sy < 0 || sy >= H) continue;
      const from = Math.max(0, x), to = Math.min(W, x + fw);
      if (to <= from) continue;
      cel.set(data.subarray((sy * W + from) * 4, (sy * W + to) * 4), (row * fw + (from - x)) * 4);
    }
    return { durationMs, cels: [cel] };
  });
  const tag = handoff.tag && handoff.tag.trim() ? handoff.tag.trim() : null;
  return {
    width: fw,
    height: fh,
    layers: [{ name: 'Art', visible: true, locked: false, role: 'art', asNormal: false, inGroup: false, reordered: false, background: false }],
    frames,
    tags: tag ? [{ name: tag, from: 0, to: frames.length - 1, direction: 'forward', repeat: 0 }] : [],
    fromFile: { indexed: false, grayscale: false, slices: false, pixelRatio: null, notes: [] },
    notice: { title: '', lines: [] },
  };
}
