// Zustand store for the Pixel Editor. Source of truth for pixel data while
// the editor is open; the visible canvas is a render target that mirrors
// store state.
//
// Wave 1 of the Pixel Editor Redesign — replaces the previous dataCanvasRef
// pattern that lived only in DOM, which silently lost user edits on
// backdrop/Esc close. With the store owning pixels, the editor can
// detect isDirty and gate close behind a confirm dialog.

import { tagsAfterDelete, tagsAfterInsert, tagsAfterMove, type SpriteTag } from '@/lib/spriteTags';
import type { SpriteAsepriteFileV2 } from '@/lib/spriteProject';
import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';
import { hexToRgb } from '@/lib/colorUtils';
import { applyLeftover, applyLeftoverSteps, cachedArtPixelRead, cachedKeyScan, cachedPocketSigns, holdsGreenBlueCyan, holdsLeftoverColour, pocketSignsInSlices, scanLeftover, scanLeftoverInSlices, type LeftoverScan } from '@/lib/editorLeftover';
import { turnIfDue } from '@/lib/normalExport';
import { stepsInSlices } from '@/lib/leftoverSettle';
import { applyRecorded, cleanMarkedPixels, cleanSheetInSlices, rgbaAt, type RecordedClean, type SheetClean } from '@/lib/sheetClean';
import { sheetArtPixel, KEY_NAMES, type KeyName } from '@/lib/keyResidue';
import { leftoverArtPixelRead } from '@/lib/artPixelAside';
import { applyMagicFix, planMagicFix, type MagicPlan } from '@/lib/magicFix';
import { applyReplace, replaceMask, type ReplaceOptions } from '@/lib/replaceColor';
import { applyMapping, colorsIn, type ColorCount, type RemapOptions, type RemapScope } from '@/lib/paletteRemap';
import { cleanOutline as cleanOutlinePixels, eraseRegion, floodRegion } from '@/lib/outlineClean';
import { applyEveryFrame, planEveryFrame, type EveryFramePlan } from '@/lib/eraseEveryFrame';
import {
  fillPixels,
  joinBoxes,
  linePoints,
  mirrorChanges,
  mirrorPartners,
  rectPoints,
  type Cell,
  type FillOptions,
} from '@/lib/editorTools';
import { perfectKeeps, perfectStep, startPerfectStroke, type PerfectStroke } from '@/lib/pixelPerfect';
import {
  clampOffset,
  clearMasked,
  clipBox,
  extractPiece,
  flipPiece,
  maskCount,
  piecePosition,
  placePiece,
  sameBytes,
  turnPiece,
  unionBox,
  visibleCount,
  type Box,
  type Piece,
  type SelectMode,
} from '@/lib/editorSelection';
import {
  EDITOR_MAX_DIMENSION,
  EDITOR_MAX_PIXELS,
  editorSizeRefusal,
  type EditorRefusalPlace,
} from '@/lib/editorConstants';
import {
  ACTIVE_FRAME_MEMORY_KEY,
  activeSite,
  createProjectFromImageData,
  projectLayers,
  SPRITE_PROJECT_SCHEMA_VERSION_LAYERS,
  validateProject,
  type SpriteProject,
  type SpriteFrameV2,
  type SpriteProjectSource,
} from '@/lib/spriteProject';
import {
  blockedReason,
  celsOf,
  cleanLayerName,
  compositePixel,
  defaultLayer,
  deleteLayerCels,
  diffRect,
  REVERT_LOCKED_LINE,
  REVERT_LIMIT_LINE,
  frameImage,
  insertLayerCels,
  layersAreDefault,
  layersFit,
  layersMatch,
  livePicture,
  moveLayer as moveLayerIn,
  isReference,
  syncEquipment,
  offDrawing,
  lostOffDrawing,
  maskIntoDrawing,
  framesShowing,
  rematerializeEquipment,
  remapElsewhere as remapElsewhereOf,
  withoutEquipmentCels,
  unshiftInto,
  type EquipmentData,
  offsetOf,
  shiftDrawing,
  nudgeStopped,
  nextEquipmentName,
  copyLayerName,
  duplicateLayerCels,
  mergeDownCels,
  mergeDownRefusal,
  MERGE_BOTTOM_LINE,
  saveRefusal,
  SAVE_REFERENCE_ONLY_LINE,
  moveLayerCels,
  newLayerId,
  nextLayerName,
  GENERATED_LAYER_NAME,
  ART_LAYER_NAME,
  projectFrames,
  withActiveCel,
  type EditorLayer,
} from '@/lib/editorLayers';
import {
  deleteAt,
  duplicateAt,
  durationFromFps,
  insertBlankAfter,
  moveFrame as moveFrameIn,
  newFrameId,
  rangeIds,
  blankCel,
  setDurations,
  setDurationsRaw,
  type EditorFrame,
} from '@/lib/editorFrames';

export type Tool = 'pencil' | 'eraser' | 'eyedropper' | 'erasearea' | 'select' | 'fill' | 'line' | 'rect' | 'magicfix';
/** The tools that draw with the current color: a color pick keeps them in
 *  hand (HQ 2026-12-16-043). */
export const COLOR_TOOLS: readonly Tool[] = ['pencil', 'fill', 'line', 'rect'];
/** The tool to hold after a color is picked, given the tool it was picked
 *  for (the eyedropper's is the tool it came from): a color tool stays, and
 *  so does Select, so a selection or a lifted piece stays (DESIGN
 *  2026-12-20-019); any other tool hands over to Pencil. */
export function toolAfterPick(from: Tool): Tool {
  return COLOR_TOOLS.includes(from) || from === 'select' ? from : 'pencil';
}
/** The shapes the Line and Rectangle tools draw (DESIGN's tools batch, A3). */
export type ShapeKind = 'line' | 'rect';

/**
 * A lifted piece of the picture (the Select tool). While it is lifted,
 * `pixels` holds `base` with the piece laid over it where it now sits, so
 * what shows, downloads and is kept as a draft is what the person sees;
 * history is untouched until Done, as for a stroke. `base` is the picture
 * with the cut made see-through (or as it was, for a copy).
 */
export interface FloatingPiece extends Piece {
  base: Uint8ClampedArray;
  /** Twice the piece's centre: turns keep it, moves add twice the step. */
  cx2: number;
  cy2: number;
  /** The top-left, from the centre (piecePosition). */
  x: number;
  y: number;
  /** Alt+drag: the original stays where it was. */
  copy: boolean;
  /** The selection it was lifted from, for Cancel. */
  from: Uint8Array;
}

/** What Done did: how many pixels showing something were put down, how
 *  many piece cells were cut off at the picture's edge, and whether the
 *  picture changed (no history entry when it did not). */
export interface PutDown {
  moved: number;
  cutOff: number;
  changed: boolean;
  /** Layers L3 (AUDIT layers-l3 r1 M1): on an equipment layer, the pixels
   *  that landed where the drawing does not reach on this frame; cut, and
   *  not counted in `moved`. When every pixel did, nothing moves. */
  offDrawing?: number;
}
export type BrushSize = 1 | 2 | 4 | 8 | 16;
export const VALID_BRUSH_SIZES: readonly BrushSize[] = [1, 2, 4, 8, 16];

const MAX_HISTORY = 50;

// Dimension guardrails — the constants themselves live in @/lib/editorConstants
// (Wave 1b.1 break-the-circular-import lift). Re-exported here so existing
// importers of editorStore see no surface change.
export { EDITOR_MAX_DIMENSION, EDITOR_MAX_PIXELS };

/** The refusal for an image over the caps, in DESIGN's words: `place` says
 *  whether the editor was opened from a result card or on /editor itself. */
export function editorDimsRejectionMessage(w: number, h: number, place: EditorRefusalPlace = 'page'): string {
  return editorSizeRefusal(w, h, place);
}

/** True when (w, h) fit the editor's load caps. */
export function dimsWithinEditorLimits(w: number, h: number): boolean {
  if (!Number.isFinite(w) || !Number.isFinite(h)) return false;
  if (w <= 0 || h <= 0) return false;
  if (w > EDITOR_MAX_DIMENSION || h > EDITOR_MAX_DIMENSION) return false;
  if (w * h > EDITOR_MAX_PIXELS) return false;
  return true;
}

export interface DirtyRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Compute the canvas-clipped bounding box of a brush stamp centered at (cx, cy).
 * Matches applyBrushSquare's footprint exactly: brushSize × brushSize square,
 * `half = floor(brushSize/2)`, dx range [-half, brushSize-half-1].
 *
 * Returns null when the brush is fully off-canvas — callers should treat that
 * as a no-op (no pixel changes, no dirty rect to render).
 */
function computeStampBbox(
  cx: number,
  cy: number,
  brushSize: number,
  width: number,
  height: number
): DirtyRect | null {
  const half = Math.floor(brushSize / 2);
  const left = Math.max(0, cx - half);
  const top = Math.max(0, cy - half);
  const right = Math.min(width - 1, cx + brushSize - half - 1);
  const bottom = Math.min(height - 1, cy + brushSize - half - 1);
  if (right < left || bottom < top) return null;
  return { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
}

/**
 * Union bbox of two brush stamps at (x0,y0) and (x1,y1) — used as the dirty
 * rect for a Bresenham-interpolated line. The line is monotonic in each axis
 * within this AABB, so the union of endpoints fully covers all intermediate
 * stamps too. Clipped to canvas bounds.
 */
function computeLineBbox(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  brushSize: number,
  width: number,
  height: number
): DirtyRect | null {
  const half = Math.floor(brushSize / 2);
  const left = Math.max(0, Math.min(x0, x1) - half);
  const top = Math.max(0, Math.min(y0, y1) - half);
  const right = Math.min(width - 1, Math.max(x0, x1) + brushSize - half - 1);
  const bottom = Math.min(height - 1, Math.max(y0, y1) + brushSize - half - 1);
  if (right < left || bottom < top) return null;
  return { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
}

export interface PixelEditorState {
  // ── Document model (Wave 1b) ───────────────────────────────────────────
  // The editor's runtime backs ONE frame of a SpriteProjectV1 document.
  // Today: single-frame, but the document carries frames[] so save/import
  // never need a frames migration (Wave 5 lights up the multi-buffer
  // runtime on top of this same shape).

  /** Server-side project identifier, set when the project has been saved.
   *  Null for unsaved in-memory documents. Wave 3 will populate this. */
  projectId: string | null;
  /** Human-facing project name. Defaults to "Untitled project" until the
   *  user (or a future Save dialog) renames. */
  projectName: string;
  /** Origin lineage — see SpriteProjectSource. Null when unknown. */
  source: SpriteProjectSource | null;

  // ── Active-frame runtime state ─────────────────────────────────────────
  // Pixel data: source of truth at native frame resolution. RGBA bytes,
  // length = width * height * 4. Stored as Uint8ClampedArray (not ImageData)
  // because ImageData's internal buffer is non-cloneable and breaks
  // Zustand's structural sharing.
  pixels: Uint8ClampedArray | null;
  /** Active frame's stable id (matches frames[activeIndex].id in the
   *  document). Today there is exactly one frame, so this is the only id
   *  getFramePixels accepts. */
  frameId: string | null;
  width: number;
  height: number;

  // Undo/redo timeline. historyStack[0] = initial loaded frame UNTIL the
  // 50-entry cap forces a shift; after overflow, historyStack[0] is no longer
  // the loaded baseline — use `originalPixels` for that instead. Each
  // subsequent entry = post-stroke snapshot. historyIndex points to the
  // entry that currently matches `pixels`.
  historyStack: Uint8ClampedArray[];
  historyIndex: number; // -1 = empty, 0 = initial state, 1+ = edits

  // ── Frames (ED-11, the timeline) ────────────────────────────────────────
  /** The session's frames as committed. frames[activeFrame].pixels is
   *  historyStack[historyIndex]; `pixels` is that frame's live buffer, so
   *  every tool works on one frame as before. One frame for a single image. */
  frames: EditorFrame[];
  activeFrame: number;
  /** The frames a duration change applies to; always holds the active one. */
  selectedFrameIds: string[];
  /** Beside historyStack, one document per entry: the frames after it, the
   *  frame active then, and the frame it changed. Undo and Redo restore it
   *  and show the frame the step changed (one stack across frames, spec
   *  section 2). Unchanged frames share their buffers between entries. */
  historyDocs: HistoryDoc[];
  /** The frames as opened: what "unchanged" means for Save and Undo. */
  loadedFrames: EditorFrame[];

  // ── Layers (L1, build/layers-l1-design.md) ─────────────────────────────
  /** The sprite's layers, bottom to top; one default layer for a picture
   *  opened without any. Every frame holds one cel per layer
   *  (EditorFrame.cels), and every frame's `pixels` is the cel of
   *  `activeLayer`, so the tools draw on that layer. */
  layers: EditorLayer[];
  activeLayer: number;
  /** Layers L4 (HQ 2026-12-23-069): an opened file's tags, by frame index,
   *  moved with their frames by Aseprite's rules (spriteTags.ts), kept in
   *  every history entry so undo puts them back, and written back by the
   *  Aseprite download. Not shown or edited in L4. */
  tags: SpriteTag[];
  /** Layers L4: what an opened .aseprite file had (its own palette, what a
   *  save drops, each layer's marks by id), for the download; null for a
   *  sprite that came from no file. */
  asepriteFile: SpriteAsepriteFileV2 | null;
  /** The layers as opened: with loadedFrames, what "unchanged" means. */
  loadedLayers: EditorLayer[];
  /** Bumps each time drawing is refused on a hidden or locked layer, so the
   *  editor can say why (blockedReason). */
  drawRefused: number;
  /** Layers L3: bumps when an equipment drawing first changes on this page
   *  load with more than one frame, so the editor can say it changed every
   *  frame; equipmentNoticed is set then, for the page load (DESIGN
   *  2026-12-22-075: what "session" means in 1.4). */
  equipmentNotices: number;
  equipmentNoticed: boolean;
  /** Layers L3 (AUDIT layers-l3 r1 M1): bumps when pixels put on the strip
   *  of canvas an equipment drawing does not reach at this frame's offset
   *  are not kept, so the editor can say why; equipmentLostLast is how many
   *  (0 for a press there that drew nothing). */
  equipmentLost: number;
  equipmentLostLast: number;
  /**
   * Bumps on every history write that changes what the editor holds (load,
   * a stroke end that changed pixels, undo, redo, revert, flip, reset). The
   * "something changed" signal for
   * subscribers such as useEditorRecovery: historyIndex alone stops moving
   * once the stack is at MAX_HISTORY, because endStroke shifts the stack and
   * leaves the index at MAX_HISTORY - 1.
   */
  revision: number;

  /**
   * Flips true on the first paint-pointer-down (see beginStroke) and survives
   * cancelStroke. Only loadProject / reset clear it. Lets selectIsDirty stay
   * true even when iOS interrupts the only stroke a user has attempted —
   * cancelStroke unwinds historyIndex back to 0, which would otherwise read
   * as "clean" and let the unsaved-changes confirm be silently skipped.
   */
  hasAttemptedEdit: boolean;

  /**
   * Loaded-frame baseline, captured by loadFrame and independent of the
   * history stack. Survives history overflow so "Revert to original" remains
   * possible after >50 strokes. Cleared by reset() between frame loads.
   */
  originalPixels: Uint8ClampedArray | null;

  activeTool: Tool;
  /** The tool in hand when the eyedropper was chosen: a pick hands back to it. */
  toolBeforeEyedropper: Tool;
  foregroundColor: string;
  brushSize: BrushSize;

  /** The Select tool's way to pick. */
  selectMode: SelectMode;
  /** The selected cells (width * height, 1 = selected), or null for none.
   *  Null while a piece is lifted: the piece is then the selection. */
  selection: Uint8Array | null;
  /** The lifted piece, or null. */
  floating: FloatingPiece | null;

  /** Mirror drawing (the tools batch, A4): what the Pencil, Eraser, Line,
   *  Rectangle and Fill change is written across the vertical axis at the
   *  image's centre too, and across the horizontal one with
   *  `mirrorHorizontal`. */
  mirror: boolean;
  mirrorHorizontal: boolean;

  /**
   * Per-event dirty rect for the brush-smoothness fix: when set, only this
   * sub-region of the canvas needs re-rendering (chrome — checkerboard, grid —
   * is preserved across patches). When null, signals "full repaint needed"
   * (mount, undo/redo, frame load, stroke end). The Body subscribes to `pixels`
   * and reads this field via getState to decide between full vs patch render.
   */
  lastDirtyRect: DirtyRect | null;

  /**
   * The seam (Wave 1b). Returns the bytes for a given frame id, or null if
   * the editor doesn't have that frame loaded. Today only the active frame's
   * id is recognized; Wave 5 multi-buffer runtime will broaden this.
   */
  getFramePixels: (frameId: string) => Uint8ClampedArray | null;

  /**
   * Materialize a SpriteProjectV1 into the editor's runtime. Validates the
   * envelope first (boundary check from the Plan); on failure returns false
   * and leaves state untouched. On success: copies pixels into the active
   * buffer, captures the originalPixels baseline, resets history, populates
   * document fields. The `framePixels` argument supplies the bytes for
   * frames[0] — for {kind:'memory'} pixelRefs the bytes can't live inside
   * the JSON envelope, so they're passed in alongside.
   *
   * ED-11: `allFrames` (a draft of several frames) holds every frame's bytes
   * in the project's frame order; every frame opens, with its id and
   * duration, at the frame that was showing (its pixelRef is the active
   * key). Refused when it does not hold one buffer of the canvas's size per
   * frame.
   */
  loadProject: (
    project: SpriteProject,
    framePixels: Uint8ClampedArray,
    allFrames?: readonly Uint8ClampedArray[]
  ) => boolean;

  /**
   * Serialize the current runtime state into a SpriteProjectV1 envelope.
   * The bytes themselves are NOT embedded — frames[0].pixelRef points to
   * the active-memory key, and a future caller (Wave 3 Save) will fetch
   * the bytes via getFramePixels(frames[0].id).
   */
  toProject: () => SpriteProject | null;

  loadFrame: (
    frameId: string,
    pixels: Uint8ClampedArray,
    width: number,
    height: number,
    source?: SpriteProjectSource,
  ) => void;

  /** ED-11: open an animation's frames, each with its id and duration; the
   *  canvas shows `active`. Refused (false, nothing changed) for an empty
   *  list, a buffer of the wrong size, or a session over the cap. */
  loadFrames: (
    list: readonly { id?: string; pixels: Uint8ClampedArray; durationMs: number; cels?: readonly Uint8ClampedArray[] }[],
    width: number,
    height: number,
    opts?: { active?: number; name?: string; source?: SpriteProjectSource; layers?: readonly EditorLayer[]; activeLayer?: number; tags?: readonly SpriteTag[]; asepriteFile?: SpriteAsepriteFileV2 | null },
  ) => boolean;
  /** Every frame as it stands, the active one with its live pixels. */
  getFrames: () => EditorFrame[];
  /** The picture on screen for the frame drawn on: its visible layers laid
   *  down, the layer drawn on live (the live buffer itself with one shown
   *  layer). What Save writes for one picture, from the header and from
   *  the Unsaved changes question alike (AUDIT layers-l1 r1 HIGH-1). */
  getShownPixels: () => Uint8ClampedArray | null;
  /** Each frame as Save writes it: its visible layers laid down as one
   *  picture (Layers L1), with whether that differs from what it opened
   *  with (true for a frame added here). */
  getFramesForSave: () => (EditorFrame & { changed: boolean })[];
  /** The frames as the canvas shows them (as Save writes them), without the
   *  comparison with the frame as opened: for counting, not saving (AUDIT
   *  VAR-M1). */
  getFramesShown: () => { id: string; durationMs: number; pixels: Uint8ClampedArray }[];
  /** Revert to original: the frame drawn on as opened, as one step. With
   *  layers (DESIGN 2026-12-21-084), the picture as opened: the layers as
   *  opened (added ones removed, deleted ones back, the opened order,
   *  names, eyes and locks), the frame drawn on with its opened cels, and
   *  the other frames keeping their own pixels on the layers kept. Refused
   *  with a locked layer (the line returned); null otherwise. */
  revertToOriginal: () => string | null;
  /** Layers L1. Each operation is one undo step (no confirm); false when
   *  refused or nothing changed. Add puts "Layer N" above the active layer
   *  and makes it active; it is refused past the session's pixel cap
   *  (LAYER_LIMIT_LINE). Delete never removes the last layer
   *  (LAST_LAYER_REASON) and makes the layer below active. */
  addLayer: () => boolean;
  deleteLayer: (index?: number) => boolean;
  /** Layers L3: a copy of the active layer above it, made active; a copy of
   *  Generated is art. One step; false with no room. */
  duplicateLayer: () => boolean;
  /** Layers L3: the active layer laid onto the one below in every frame, as
   *  one step; the lower keeps its name (Generated becomes art). Returns the
   *  refusal's line, or null when merged. */
  mergeDown: () => string | null;
  /** Layers L3: a new, empty equipment layer above the active one, made
   *  active: one drawing on every frame. One step; false with no room. */
  addEquipmentLayer: () => boolean;
  /** Layers L3: the active equipment layer moved by dx, dy on this frame
   *  only, as one step; false when stopped (nudgeStopped) or not one. */
  nudgeEquipment: (dx: number, dy: number) => boolean;
  /** Layers L3: this frame's offset back to 0, 0, as one step. */
  resetEquipmentOffset: () => boolean;
  renameLayer: (index: number, name: string) => boolean;
  moveLayer: (from: number, to: number) => boolean;
  setLayerVisible: (index: number, visible: boolean) => boolean;
  setLayerLocked: (index: number, locked: boolean) => boolean;
  /** Layers L2: make a layer a reference layer (shown at half opacity on the
   *  canvas, never saved or exported) or art again. One step, keeping the
   *  layer drawn on, as the eye. A generated layer may become a reference
   *  layer; art again makes it art. */
  setLayerReference: (index: number, reference: boolean) => boolean;
  /** Layers L2: a picture (width by height, already placed) as a new
   *  reference layer above the active one, the same in every frame, made
   *  active. One step; false with no room. */
  addReferenceLayer: (pixels: Uint8ClampedArray, name: string) => boolean;
  /** Layers L2: why Save (and Apply to a copy) refuse, or null: nothing
   *  that saves is shown, or a reference shows and every frame Save would
   *  write is fully clear (DESIGN 2026-12-22-002, AUDIT layers-l2 r1 L2). */
  saveHeld: () => string | null;
  /** Draw on another layer. No step, as switching frames; a lifted piece is
   *  put down first; ignored while a stroke is in flight. */
  setActiveLayer: (index: number) => void;
  /** Show another frame. No step; a lifted piece is put down first; ignored
   *  while a stroke is in flight. */
  setActiveFrame: (index: number) => void;
  /** A click ('only': active and alone), Shift ('range' from the active
   *  frame) or Ctrl or Cmd ('toggle'); the last two keep the active frame. */
  selectFrame: (index: number, how: 'only' | 'range' | 'toggle') => void;
  /** Frame operations, each one undo step. */
  addFrame: () => void;
  duplicateFrame: () => void;
  deleteFrame: () => void;
  moveFrame: (from: number, to: number) => void;
  /** Durations on the given frames (20 to 5,000 ms, steps of 10); false when
   *  refused or unchanged. */
  setFrameDurations: (ids: readonly string[], ms: number) => boolean;
  /** Every frame at round(1000 / fps). */
  setDurationsFromFps: (fps: number) => void;
  // Stroke boundaries: endStroke pushes the post-stroke pixel snapshot as a
  // single history entry, dropping any redo branch first, when the stroke
  // changed pixels; a stroke that changed nothing, or one cancelled, keeps
  // the history and Redo as they were (SB-27).
  // Editor calls these on mousedown / mouseup so each stroke = one undo
  // entry (matches the original PixelEditor behaviour).
  beginStroke: () => void;
  endStroke: () => void;
  paintPixel: (x: number, y: number, color: string) => void;
  erasePixel: (x: number, y: number) => void;
  /** Stamp the brush at every cell from (x0,y0) to (x1,y1) via Bresenham, in
   *  a single store mutation (one subscription fire instead of N). Used by
   *  Body for mid-stroke interpolation to close the per-event gap. With
   *  `pixelPerfect` and a 1 px brush the Pencil's stroke takes out its
   *  doubled corners as it goes (ED-17). */
  paintLine: (x0: number, y0: number, x1: number, y1: number, color: string, opts?: PencilOptions) => void;
  eraseLine: (x0: number, y0: number, x1: number, y1: number) => void;
  eyedrop: (x: number, y: number) => string | null;
  undo: () => void;
  redo: () => void;
  /**
   * Restore the loaded-frame baseline as a new undoable history entry. No-ops
   * if there's no baseline or the current pixels already byte-match it. The
   * revert itself is undoable (pushes onto historyStack like a normal stroke).
   * Layers L1: see the second declaration below; returns a refusal's line.
   */
  /**
   * Mirror the whole canvas left to right as one undoable history entry.
   * No-ops with no pixels or when the flip changes nothing (symmetric image).
   */
  flipHorizontal: () => void;
  /**
   * What "Clean leftover background" would change in the frame showing
   * (src/lib/editorLeftover.ts: magenta, green, blue and cyan, the reach in
   * the frames' art pixels), without changing anything: what "Show leftover
   * background" marks. Null with no pixels.
   */
  scanLeftover: () => LeftoverScan | null;
  /**
   * Clean the leftover background in the frame showing (scanLeftover's
   * scan) as one undoable history entry and return what changed and how
   * many key colors it took. No entry when nothing did.
   */
  cleanResidue: () => { cleared: number; despilled: number; filled: number; asked: number; colors: number; left: KeyName[] };
  /**
   * scanLeftover in slices, giving the page a turn when one is due, so a
   * big sheet's first scan never holds it (HQ 2026-12-30-069). Null when
   * `stopped` says so, or the picture changed meanwhile.
   */
  scanLeftoverInSlices: (stopped: () => boolean) => Promise<LeftoverScan | null>;
  /**
   * cleanResidue with its scan in slices: the same entry and the same
   * result; null, with nothing changed, when the picture changed while it
   * read.
   */
  cleanResidueInSlices: () => Promise<SheetCleanDone | null>;
  /**
   * The second press, "Clean the marked pixels too" (DESIGN's ticket
   * leftover-on-open, section 8): every pixel the last Clean marked, in
   * every frame, that still holds the color it had then, made see-through,
   * as one history entry of its own. How many, and in how many frames.
   */
  cleanMarked: () => { pixels: number; frames: number };
  /** The last Clean while the picture is as it left it (section 8.3): its
   *  own step showing, or the second press's step right after it. Any
   *  other edit puts it away; Undo and Redo onto those steps bring it back.
   *  Null otherwise. */
  liveClean: () => LiveClean | null;
  /** What the last Clean did and marked (see liveClean). */
  lastClean: LastClean | null;
  /**
   * Marks handed to the editor (the result card's "See it in the editor",
   * HQ 2026-12-30-093): pixels by frame index, kept as a Clean that took
   * nothing and marked them, so its line and "Clean the marked pixels too"
   * follow. Only pixels that are there (not see-through) are marked. No
   * history entry. How many were marked.
   */
  takeMarks: (marks: readonly { frame: number; idx: Int32Array }[]) => number;
  /**
   * The opening line's Clean (DESIGN's ticket leftover-on-open, section 4):
   * what the scan found as the sprite opened (`rec`, frames by `ids`), made
   * only on pixels that still hold the color they had then, as one step, its
   * marks kept as the last Clean's. Null when the layer refuses.
   */
  cleanAsOpened: (rec: RecordedClean, ids: readonly string[]) => SheetCleanDone | null;
  /**
   * What Clean would take and mark in the frame showing, without changing
   * anything, for Show marks (section 7: one mark for pink, the key colors
   * and white). In slices; null when `stopped` says so or the picture
   * changed meanwhile.
   */
  scanCleanInSlices: (stopped: () => boolean) => Promise<CleanPreview | null>;
  /**
   * Magic fix (src/lib/magicFix.ts): what a fix inside the loop's mask would
   * do to the frame showing, without changing anything; gaps filled only
   * with `fillGaps`, closed-in key color Clean would leave as art only with
   * `fixArt`. The speck and gap limits are counted in the frames' art
   * pixels. Null with no pixels.
   */
  magicPlan: (mask: Uint8Array, opts?: { fillGaps?: boolean; fixArt?: boolean }) => MagicPlan | null;
  /** Makes that fix as one undoable history entry and says what changed. No
   *  entry when nothing did. */
  magicFix: (mask: Uint8Array, opts?: { fillGaps?: boolean; fixArt?: boolean }) => { removed: number; filled: number };
  /**
   * ED-06: what Replace color would change, without changing anything: the
   * frame showing's mask (for the preview's marks), and how many pixels in
   * how many frames. Scope 'all' looks at every frame; 'selection' at the
   * selection in the frame showing.
   */
  replacePlan: (opts: Omit<ReplaceOptions, 'to'>) => { mask: Uint8Array | null; pixels: number; frames: number };
  /**
   * ED-06: replace From with To in the scope, as one undo step across every
   * frame it touched (none when nothing matches). A lifted piece is put down
   * first. Not mirrored: it already covers every match. Returns how many
   * pixels in how many frames.
   */
  replaceColor: (opts: ReplaceOptions) => { pixels: number; frames: number };
  /** ED-16: the colors in the frames in scope, most used first. */
  remapColorsIn: (scope: RemapScope) => ColorCount[];
  /** The same for any layer: what Remap colors would list with that layer
   *  drawn on (DESIGN 2026-12-24-028: the snap offer looks past a clean
   *  layer drawn on). */
  remapColorsInLayer: (scope: RemapScope, layer: number) => ColorCount[];
  /** AUDIT main sweep M1: why the list is empty, when the colors shown in
   *  scope sit on other layers ('other') or only on reference layers. */
  remapElsewhere: (scope: RemapScope) => 'other' | 'reference' | null;
  /** ED-16: what a palette remap would do, read only: the pixels and frames
   *  that would change, and each frame that changes with the mapping applied,
   *  by id (the one picture with no frames is ''), for the preview. */
  remapPlan: (opts: RemapOptions) => { pixels: number; frames: number; previews: Map<string, Uint8ClampedArray> };
  /** ED-16: the remap applied to every frame in scope in one undo step.
   *  Nothing while a stroke is open or when nothing would change. */
  remapColors: (opts: RemapOptions) => { pixels: number; frames: number };
  /** ED-16, "Apply to a copy": what Apply would give (every frame, in order,
   *  with its duration, the frames in scope remapped), for a new animation
   *  on Upload & Slice; `frames` counts the frames that change. Reads only:
   *  the editor's frames and history stay as they are. */
  remapCopies: (opts: RemapOptions) => { copies: { sourceId: string; durationMs: number; pixels: Uint8ClampedArray }[]; pixels: number; frames: number };
  /** "Clean outline" (DESIGN's outline ticket): clear the white outline as
   *  one undoable history entry and return how many pixels went. No entry
   *  when none is found. */
  cleanOutline: () => number;
  /** "Erase area": clear the 4-way connected run of colours within
   *  `tolerance` of the pixel at (x, y), as one undoable history entry, and
   *  return how many pixels went. No entry when none did (a transparent
   *  pixel, or outside the image). */
  eraseArea: (x: number, y: number, tolerance: number) => number;
  /** "Erase area" with "Every frame" (DESIGN design/point-to-clean.md): what
   *  pointing at (x, y) on the frame showing would erase on every frame, for
   *  the strip's marks. Reads only. Null for a single picture or an
   *  equipment layer, where Erase area is the whole of it. `leftOut` holds
   *  frame ids the person left out. */
  eraseAreaPlan: (x: number, y: number, tolerance: number, leftOut?: readonly string[]) => EveryFramePlan | null;
  /** The same, done: every marked frame's run goes, as one undoable step
   *  (Undo shows the frame that was showing). On a single picture or an
   *  equipment layer it is Erase area (plan null). No step when nothing went. */
  /** `refused`: the layer refused the press and the editor's own line says
   *  why (REV-EF-M2). `equipment`: Erase area's own erase on an equipment
   *  layer, whose drawing is on every frame (REV-EF-L2). */
  eraseAreaEveryFrame: (x: number, y: number, tolerance: number, leftOut?: readonly string[]) => { pixels: number; frames: number; plan: EveryFramePlan | null; refused?: boolean; equipment?: boolean };
  /** Push a whole new image as one undoable history entry (used by
   *  cleanOutline and eraseArea). */
  commitWhole: (next: Uint8ClampedArray) => void;
  /** Discard an in-progress stroke: restore the pre-stroke snapshot.
   *  A partial stroke's pixels are live in `pixels` but not yet in history
   *  (endStroke hasn't fired), so restoring historyStack[historyIndex]
   *  drops them. Used by gesture arbitration when a second finger lands. */
  cancelStroke: () => void;

  // ── The tools batch (DESIGN's spec design/tickets/editor-tools-batch.md) ─
  /** Fill (A1): the connected area of the clicked colour takes `color`, as
   *  one undoable history entry (mirrored with Mirror on). Returns how many
   *  pixels changed; a fill that changes nothing adds no entry. */
  fillAt: (x: number, y: number, color: string, opts: FillOptions) => number;
  /** Line or Rectangle while dragging (A3): the picture as it was when the
   *  stroke began, with the shape drawn at the brush size (and mirrored).
   *  Not in history: endStroke on release adds the one step, cancelStroke
   *  drops it. Call beginStroke first. */
  previewShape: (
    kind: ShapeKind,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    color: string,
    opts: { filled: boolean },
  ) => void;
  setMirror: (on: boolean) => void;
  setMirrorHorizontal: (on: boolean) => void;

  // ── The Select tool (DESIGN's scope design/editor-select/scope.md) ─────
  setSelectMode: (mode: SelectMode) => void;
  /** Replace the selection (an empty mask means none). A lifted piece is
   *  put down first. No history entry: a selection changes no pixel. */
  setSelection: (mask: Uint8Array | null) => void;
  /** Lift the selection off the picture: the place it leaves becomes
   *  see-through, or stays as it was for a copy. Opens a stroke; nothing
   *  reaches history until Done, and the redo branch goes only when Done or
   *  Delete changed pixels (REV-M1). False when there is no selection. True
   *  when a piece is already lifted. */
  liftSelection: (copy: boolean) => boolean;
  /** Move the lifted piece by whole pixels, or to a top-left. At least one
   *  column and one row of its box stay over the picture. */
  moveFloatingBy: (dx: number, dy: number) => void;
  moveFloatingTo: (x: number, y: number) => void;
  /** Flip or turn the piece (lifting the selection first). */
  transformSelection: (kind: 'flipH' | 'flipV' | 'left' | 'right') => void;
  /** Done: put the lifted piece down as one undo step (none when the
   *  picture did not change); the selection ends. */
  putDownSelection: () => PutDown;
  /** Cancel: the lifted piece goes back as it was, and the selection it
   *  came from stays. No lifted piece: the selection ends. */
  cancelSelection: () => void;
  /** Delete: the selected pixels become see-through, as one undo step; a
   *  lifted piece is dropped (its cut stays). Returns how many pixels that
   *  showed something went. */
  deleteSelection: () => number;
  /** Put down any lifted piece and end the selection: before any change to
   *  the whole picture, a stroke, or another tool. */
  settleSelection: () => void;

  setActiveTool: (tool: Tool) => void;
  /** A color picked from a palette or by the eyedropper: it becomes the
   *  current color, and the tool follows toolAfterPick. */
  pickColor: (hex: string) => void;
  setForegroundColor: (color: string) => void;
  setBrushSize: (size: BrushSize) => void;
  reset: () => void;
}

// hexToRgb lifted to @/lib/colorUtils in Wave 1b — single source of truth for
// editor paint + spriteProject validation. Behavior is byte-identical to the
// Wave 1a private version.

/**
 * Mirror drawing (the tools batch, A4): with Mirror on, what changed between
 * `before` and `next` is written to its partners too; returns the buffer and
 * the box to repaint (the change's own box joined with its partners').
 */
function mirrored(
  st: Pick<PixelEditorState, 'mirror' | 'mirrorHorizontal' | 'width' | 'height'>,
  before: Uint8ClampedArray,
  next: Uint8ClampedArray,
  box: DirtyRect | null,
): { next: Uint8ClampedArray; box: DirtyRect | null } {
  if (!st.mirror) return { next, box };
  const m = mirrorChanges(before, next, st.width, st.height, st.mirrorHorizontal, box);
  return { next: m.next, box: box ? joinBoxes(box, m.box) : null };
}

function applyBrushSquare(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  cx: number,
  cy: number,
  brushSize: number,
  rgba: [number, number, number, number]
) {
  // Square footprint, Aseprite convention. brushSize=1 → 1×1 at (cx, cy).
  // brushSize=4 → 4×4 spanning (cx-2..cx+1, cy-2..cy+1).
  const half = Math.floor(brushSize / 2);
  for (let dy = -half; dy < brushSize - half; dy++) {
    for (let dx = -half; dx < brushSize - half; dx++) {
      const px = cx + dx;
      const py = cy + dy;
      if (px < 0 || px >= width || py < 0 || py >= height) continue;
      const idx = (py * width + px) * 4;
      pixels[idx] = rgba[0];
      pixels[idx + 1] = rgba[1];
      pixels[idx + 2] = rgba[2];
      pixels[idx + 3] = rgba[3];
    }
  }
}

/**
 * Return a new buffer with each row's RGBA pixels reversed (left-right mirror).
 * Pixels move as whole 4-byte units, so channel order is preserved.
 */
export function flipPixelsHorizontal(
  pixels: Uint8ClampedArray,
  width: number,
  height: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(pixels.length);
  for (let y = 0; y < height; y++) {
    const row = y * width * 4;
    for (let x = 0; x < width; x++) {
      const src = row + x * 4;
      const dst = row + (width - 1 - x) * 4;
      out[dst] = pixels[src];
      out[dst + 1] = pixels[src + 1];
      out[dst + 2] = pixels[src + 2];
      out[dst + 3] = pixels[src + 3];
    }
  }
  return out;
}

/**
 * True when `pixels` byte-matches the loaded baseline. Lets undo/redo clear
 * hasAttemptedEdit only on a genuine return to the original load — not on a
 * bare history index that merely happens to be 0 after the 50-entry buffer
 * shifts. Returns false when the baseline is unknown (fail toward "dirty",
 * never toward silently clean). Early-exit loop; cheap at editor sizes.
 */
export interface HistoryDoc {
  frames: EditorFrame[];
  /** Layers L3 (AUDIT layers-l3 r1 M3): kept without its equipment cels;
   *  restoreDoc puts them back from the drawings. */
  lean?: boolean;
  /** The frame showing when the entry was made (re-pointed when the person
   *  switches frames on it). */
  active: number;
  /** The frame the entry changed; null for the loaded state. */
  changed: string | null;
  /** Layers L1: the layers after the entry, the layer drawn on then
   *  (re-pointed when the person switches layers on it), and the layer the
   *  entry changed, by id (null for the loaded state). */
  layers: EditorLayer[];
  activeLayer: number;
  changedLayer: string | null;
  /** The last Clean's tag on its step, or the second press's (lastClean). */
  cleanStep?: object;
  /** Layers L4: the tags after the entry. */
  tags?: SpriteTag[];
}

/** A stroke is in flight (beginStroke until endStroke or cancelStroke): the
 *  frame cannot change under it. */
let strokeOpen = false;
/** Layers L1: the open stroke began on a hidden or locked layer; its end
 *  counts one refusal (AUDIT layers-l1 r1 LOW-2). */
let refusedStroke = false;

/** The same frames, in the same order, with the same durations and bytes. */
function framesMatch(a: readonly EditorFrame[], b: readonly EditorFrame[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].id !== b[i].id || a[i].durationMs !== b[i].durationMs) return false;
    // Layers L1: every cel, in the layers' order.
    const ca = celsOf(a[i]), cb = celsOf(b[i]);
    if (ca.length !== cb.length) return false;
    for (let j = 0; j < ca.length; j++) {
      if (ca[j] !== cb[j] && !pixelsMatchOriginal(ca[j], cb[j])) return false;
    }
  }
  return true;
}
/** The live pixels in their frame: the active frame's active cel (Layers L1). */
function liveFrames(st: Pick<PixelEditorState, 'frames' | 'activeFrame' | 'activeLayer' | 'pixels'>): EditorFrame[] {
  if (!st.pixels) return st.frames;
  const px = st.pixels;
  return st.frames.map((f, i) => (i === st.activeFrame ? withActiveCel(f, st.activeLayer, px) : f));
}
/** Layers L1: Revert to original with layers (DESIGN 2026-12-21-084). The
 *  layers as opened; the frame drawn on with its cels as opened; the other
 *  frames keep their pixels on the layers kept, and a deleted layer comes
 *  back with its opened cels (blank in a frame added since). One step;
 *  refused while any layer is locked, and when the layers as opened would
 *  not fit the frames there are now (AUDIT layers-l1 r3 R3-M1: past the
 *  cap, the next draft could not be restored). Returns the refusal's line
 *  or null. */
function revertLayers(get: StoreGet, set: StoreSet): string | null {
  const st = get();
  if (st.layers.some((l) => l.locked)) return REVERT_LOCKED_LINE;
  const live = liveFrames(st);
  const a = st.activeFrame;
  const opened = st.loadedFrames.find((x) => x.id === live[a]?.id);
  if (!opened || st.loadedLayers.length === 0) return null;
  if (!layersFit(st.width, st.height, live.length, st.loadedLayers.length)) return REVERT_LIMIT_LINE;
  const size = st.width * st.height * 4;
  // Layers L3: an equipment layer kept goes back to its drawing as opened
  // (one drawing, so on every frame), and only this frame's offset goes
  // back; the others keep theirs (AUDIT layers-l3 r1 L3).
  const fid = live[a]?.id;
  const layers = st.loadedLayers.map((l) => {
    const now = st.layers.find((x) => x.id === l.id);
    if (!l.equipment || !now?.equipment || fid === undefined) return { ...l };
    const offsets = { ...now.equipment.offsets };
    const back = l.equipment.offsets[fid];
    if (back) offsets[fid] = back; else delete offsets[fid];
    return { ...l, equipment: { drawing: l.equipment.drawing, offsets } };
  });
  const ids = layers.map((l) => l.id);
  const nowIndex = new Map(st.layers.map((l, i) => [l.id, i]));
  const activeId = st.layers[st.activeLayer]?.id;
  const activeLayer = Math.max(0, activeId !== undefined && ids.includes(activeId) ? ids.indexOf(activeId) : Math.min(st.activeLayer, ids.length - 1));
  const frames: EditorFrame[] = live.map((f, i) => {
    const was = i === a ? opened : st.loadedFrames.find((x) => x.id === f.id);
    const now = celsOf(f);
    const cels = ids.map((id, j) => {
      const k = nowIndex.get(id);
      if (i !== a && k !== undefined) return now[k];
      return was ? (celsOf(was)[j] ?? blankCel(size)) : blankCel(size);
    });
    return ids.length > 1 ? { ...f, pixels: cels[activeLayer], cels } : { id: f.id, durationMs: f.durationMs, pixels: cels[0] };
  });
  // Every equipment cel follows its drawing (M2: a lone equipment layer took
  // the one-buffer path and shifted it).
  const framesEq = layers.some((l) => l.equipment) ? rematerializeEquipment(frames, layers, st.width, st.height, activeLayer) : frames;
  frames.splice(0, frames.length, ...framesEq);
  if (layersMatch(layers, st.layers) && framesMatch(frames, live)) return null;
  const clean = layersMatch(layers, st.loadedLayers) && framesMatch(frames, st.loadedFrames);
  pushStep(get, set, frames, a, frames[a].id, {
    layers, activeLayer, pixels: new Uint8ClampedArray(frames[a].pixels),
    originalPixels: celsOf(opened)[activeLayer] ?? null,
    lastDirtyRect: null, selection: null, hasAttemptedEdit: !clean,
  }, null);
  return null;
}

/** The layer being drawn on is hidden or locked. */
function drawBlocked(st: Pick<PixelEditorState, 'layers' | 'activeLayer'>): boolean {
  return blockedReason(st.layers[st.activeLayer]) !== null;
}
/** The layer being drawn on refuses it (hidden or locked): the reason, after
 *  counting the refusal so the editor can say it. Null when drawing is
 *  allowed (no layers known counts as allowed). */
function refusal(get: StoreGet, set: StoreSet): string | null {
  const st = get();
  const why = blockedReason(st.layers[st.activeLayer]);
  if (why) set({ drawRefused: st.drawRefused + 1 });
  return why;
}
/** ED-16: the frames a remap covers, in order: the one showing, the strip's
 *  selection (which always holds the one showing), or every frame. */
function remapIndices(st: Pick<PixelEditorState, 'frames' | 'activeFrame' | 'selectedFrameIds'>, scope: RemapScope): number[] {
  if (scope === 'all') return st.frames.map((_, i) => i);
  if (scope === 'selected') {
    const on = new Set(st.selectedFrameIds);
    // The frame showing is always in the strip's selection (selectFrame
    // keeps it; moving to a frame selects that frame alone).
    const at = st.frames.flatMap((f, i) => (on.has(f.id) ? [i] : []));
    if (at.length > 0) return at;
  }
  return [st.activeFrame];
}

/** What a frame's cel on a layer opened with (by ids): null for a frame or
 *  layer added here. Layer omitted: the active layer of `st`. */
function loadedPixelsOf(st: Pick<PixelEditorState, 'loadedFrames' | 'loadedLayers' | 'layers' | 'activeLayer'>, id: string, layerId?: string): Uint8ClampedArray | null {
  const f = st.loadedFrames.find((x) => x.id === id);
  if (!f) return null;
  const lid = layerId ?? st.layers[st.activeLayer]?.id;
  // A session with no layers known reads its frames' pixels, as before L1.
  const j = st.loadedLayers.length === 0 ? 0 : st.loadedLayers.findIndex((l) => l.id === lid);
  return j < 0 ? null : (celsOf(f)[j] ?? null);
}

type StoreGet = () => PixelEditorState;
type StoreSet = (partial: Partial<PixelEditorState>) => void;
/**
 * One history step: drop any redo branch, add the entry (the active frame's
 * committed pixels on historyStack, the whole document on historyDocs),
 * keep MAX_HISTORY, and make the given frames the editor's.
 */
/** Layers L4: the opened file's record for the document, its layer marks
 *  only for layers still there. */
function fileRecordFor(rec: SpriteAsepriteFileV2, layers: readonly EditorLayer[]): SpriteAsepriteFileV2 {
  const ids = new Set(layers.map((l) => l.id));
  return { ...rec, layers: Object.fromEntries(Object.entries(rec.layers).filter(([id]) => ids.has(id))) };
}

function pushStep(get: StoreGet, set: StoreSet, framesIn: EditorFrame[], active: number, changed: string | null, extraIn: Partial<PixelEditorState> = {}, changedLayer?: string | null) {
  const st = get();
  const activeLayer = extraIn.activeLayer ?? st.activeLayer;
  // Layers L3: an equipment layer's cels and its one drawing stay as one.
  const synced = syncEquipment(st.frames, st.layers, framesIn, extraIn.layers ?? st.layers, st.width, st.height, active, activeLayer);
  const frames = synced.frames;
  let extra = extraIn;
  if (synced.layers !== (extraIn.layers ?? st.layers)) extra = { ...extra, layers: synced.layers };
  if (frames !== framesIn && frames[active]) extra = { ...extra, pixels: new Uint8ClampedArray(frames[active].pixels) };
  // The first change to an equipment drawing with more than one frame says
  // that it changed every frame (DESIGN 2026-12-22-047).
  if (synced.drawingChanged && frames.length > 1 && !st.equipmentNoticed) extra = { ...extra, equipmentNoticed: true, equipmentNotices: st.equipmentNotices + 1 };
  // What the drawing could not hold is said (AUDIT layers-l3 r1 M1), unless
  // the put-down says it in its own words.
  if (synced.lost > 0 && !quietLost) extra = { ...extra, equipmentLost: st.equipmentLost + 1, equipmentLostLast: synced.lost };
  const at = frames[active];
  const keep = st.historyIndex + 1;
  const layers = extra.layers ?? st.layers;
  const stack = [...st.historyStack.slice(0, keep), at.pixels];
  // Older entries keep no equipment cels: the drawings say what they are,
  // and every frame's cel at every step would cost a frame-sized buffer per
  // offset per step (AUDIT layers-l3 r1 M3).
  const docs = [...alignedDocs(st).slice(0, keep).map(leanDoc), {
    frames, active, changed, layers, activeLayer,
    changedLayer: changedLayer === undefined ? (layers[activeLayer]?.id ?? null) : changedLayer,
    tags: extra.tags ?? st.tags,
  }];
  while (stack.length > MAX_HISTORY) { stack.shift(); docs.shift(); }
  set({
    frames, activeFrame: active, frameId: at.id,
    historyStack: stack, historyDocs: docs, historyIndex: stack.length - 1,
    revision: st.revision + 1,
    ...extra,
  });
}
/** Layers L3: the active equipment layer's offset on the frame showing set
 *  to `o`, as one step; its cel there follows (the drawing itself does not
 *  change). The step names no layer, as the eye's. */
function setEquipmentOffset(get: StoreGet, set: StoreSet, o: { x: number; y: number }): boolean {
  const st = get();
  const k = st.activeLayer, a = st.activeFrame;
  const l = st.layers[k], f = st.frames[a];
  if (!l?.equipment || !f) return false;
  const offsets = { ...l.equipment.offsets };
  if (o.x === 0 && o.y === 0) delete offsets[f.id]; else offsets[f.id] = o;
  const equipment = { drawing: l.equipment.drawing, offsets };
  const layers = st.layers.map((x, i) => (i === k ? { ...x, equipment } : x));
  const cel = shiftDrawing(equipment.drawing, st.width, st.height, o);
  const frames = st.frames.map((x, i) => (i === a ? withActiveCel(x, k, cel) : x));
  pushStep(get, set, frames, a, f.id, { layers, pixels: new Uint8ClampedArray(cel), lastDirtyRect: null, hasAttemptedEdit: true }, null);
  return true;
}

/** A history entry without its equipment cels (once only). */
function leanDoc(doc: HistoryDoc): HistoryDoc {
  if (doc.lean) return doc;
  const frames = withoutEquipmentCels(doc.frames, doc.layers ?? [], doc.activeLayer ?? 0);
  return frames ? { ...doc, frames, lean: true } : doc;
}

/** Layers L3: the active layer when it is an equipment layer, with this
 *  frame's offset; null otherwise. */
function eqActive(st: Pick<PixelEditorState, 'layers' | 'activeLayer' | 'frames' | 'activeFrame'>): { k: number; eq: EquipmentData; off: { x: number; y: number } } | null {
  const l = st.layers[st.activeLayer];
  const f = st.frames[st.activeFrame];
  if (!l || l.role !== 'equipment' || !l.equipment || !f) return null;
  return { k: st.activeLayer, eq: l.equipment, off: offsetOf(l.equipment, f.id) };
}
/** Layers L3 (AUDIT layers-l3 r1 H1): a frame-wide command's result on the
 *  active equipment layer's whole drawing, as one step; every frame's cel
 *  follows (syncEquipment). False when nothing changed. */
function commitDrawing(get: StoreGet, set: StoreSet, next: Uint8ClampedArray): boolean {
  const st = get();
  const e = eqActive(st);
  if (!e || sameBytes(next, e.eq.drawing)) return false;
  const layers = st.layers.map((l, i) => (i === e.k ? { ...l, equipment: { drawing: next, offsets: e.eq.offsets } } : l));
  pushStep(get, set, st.frames, st.activeFrame, st.frames[st.activeFrame].id, { layers, lastDirtyRect: null, selection: null, hasAttemptedEdit: true });
  return true;
}
/** One byte per pixel: 1 where `a` and `b` differ. */
function changedMask(a: Uint8ClampedArray, b: Uint8ClampedArray): Uint8Array {
  const m = new Uint8Array(a.length >> 2);
  for (let p = 0, i = 0; p < m.length; p++, i += 4) if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2] || a[i + 3] !== b[i + 3]) m[p] = 1;
  return m;
}
/** Layers L3 (AUDIT layers-l3 r1 M1): live drawing on an equipment layer
 *  stops at the drawing's edge, as at the canvas's: whatever `next` holds
 *  on the strip the drawing does not reach at this frame's offset is
 *  cleared (it is clear in the cel), and the stroke remembers it tried. */
let stripHit = false;
let quietLost = false;
function clipToDrawing(st: Pick<PixelEditorState, 'layers' | 'activeLayer' | 'frames' | 'activeFrame' | 'width' | 'height'>, next: Uint8ClampedArray): Uint8ClampedArray {
  const e = eqActive(st);
  if (!e || (e.off.x === 0 && e.off.y === 0)) return next;
  const { width, height } = st;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!offDrawing(width, height, e.off, x, y)) continue;
      const i = (y * width + x) * 4;
      if (next[i + 3] > 0) stripHit = true;
      next[i] = 0; next[i + 1] = 0; next[i + 2] = 0; next[i + 3] = 0;
    }
  }
  return next;
}
/** A press on that strip by a tool that works on the drawing (Fill, Erase
 *  area): counted so the editor says why nothing changed. */
function refuseOffDrawing(get: StoreGet, set: StoreSet, x: number, y: number): boolean {
  const st = get();
  const e = eqActive(st);
  if (!e || !offDrawing(st.width, st.height, e.off, x, y)) return false;
  set({ equipmentLost: st.equipmentLost + 1, equipmentLostLast: 0 });
  return true;
}

/** A pixel step on the active frame: `committed` becomes its pixels. */
function pushPixels(get: StoreGet, set: StoreSet, committed: Uint8ClampedArray, extra: Partial<PixelEditorState> = {}) {
  // Layers L1: nothing is written to a hidden or locked layer.
  if (refusal(get, set)) {
    const now = get();
    // Whatever was drawn live goes back (endStroke counted the press already).
    if (now.pixels && now.historyIndex >= 0 && now.historyStack[now.historyIndex] && !sameBytes(now.pixels, now.historyStack[now.historyIndex])) {
      set({ pixels: new Uint8ClampedArray(now.historyStack[now.historyIndex]), lastDirtyRect: null });
    }
    return;
  }
  const st = get();
  if (st.frames.length === 0) {
    // No frames known (a caller set the state by hand): the old one-buffer step.
    const keep = st.historyIndex + 1;
    const stack = [...st.historyStack.slice(0, keep), committed];
    while (stack.length > MAX_HISTORY) stack.shift();
    set({ historyStack: stack, historyIndex: stack.length - 1, revision: st.revision + 1, ...extra });
    return;
  }
  const a = st.activeFrame;
  // Layers L3 (AUDIT layers-l3 r1 M1): on an equipment layer, a change the
  // drawing cannot keep at all adds no step; the pixels go back and the
  // editor says why.
  const e = eqActive(st);
  if (e && (e.off.x !== 0 || e.off.y !== 0)) {
    const lost = lostOffDrawing(committed, st.width, st.height, e.off);
    if (lost > 0 && unshiftInto(e.eq.drawing, committed, st.width, st.height, e.off) === e.eq.drawing) {
      const back = st.historyStack[st.historyIndex];
      set({ ...(quietLost ? {} : { equipmentLost: st.equipmentLost + 1, equipmentLostLast: lost }), ...(back ? { pixels: new Uint8ClampedArray(back), lastDirtyRect: null } : {}) });
      return;
    }
  }
  const frames = st.frames.map((f, i) => (i === a ? withActiveCel(f, st.activeLayer, committed) : f));
  pushStep(get, set, frames, a, frames[a].id, extra);
}
/** The art pixel Show and Clean leftover background count the reach in: what
 *  most of the frames read (keyResidue's sheetArtPixel, as /upload reads a
 *  sheet), the frame showing by its live pixels, the others once each, so a
 *  frame too plain to read takes its animation's (AUDIT clean-frames r1 M5).
 *  1 when none can say. */
function leftoverArtPixel(st: PixelEditorState): number {
  const { pixels, width, height, frames, activeFrame } = st;
  if (!pixels) return 1;
  const all: (number | null)[] = [leftoverArtPixelRead(pixels, width, height)];
  frames.forEach((f, i) => {
    if (i !== activeFrame && f.pixels.length === width * height * 4) all.push(cachedArtPixelRead(f.pixels, width, height));
  });
  return sheetArtPixel(all);
}

/** What Show leftover background marks and Clean changes in the frame
 *  showing: its scan at the frames' art pixel, each key color judged with
 *  the other frames' key scans and a magenta pocket with their pocket signs
 *  (each read once). Null with no pixels. */
function leftoverScan(st: PixelEditorState): LeftoverScan | null {
  const { pixels, width, height, frames, activeFrame } = st;
  if (!pixels || width <= 0 || height <= 0) return null;
  // Most pictures hold no key color: nothing more to read.
  if (!holdsLeftoverColour(pixels)) return scanLeftover(pixels, width, height, 1);
  const size = leftoverArtPixel(st);
  const rest = frames.filter((f, i) => i !== activeFrame && f.pixels.length === width * height * 4);
  const others = rest.map((f) => cachedKeyScan(f.pixels, width, height, size));
  const pockets = rest.map((f) => cachedPocketSigns(f.pixels, width, height, size));
  return scanLeftover(pixels, width, height, size, others, pockets);
}

/** leftoverScan in slices: the art pixel, the other frames' key scans and
 *  pocket signs (each read once, a frame a piece) and the scan itself, the
 *  page given a turn when one is due. Null with no pixels, or once
 *  `stopped` says so. */
async function leftoverScanInSlices(st: PixelEditorState, stopped: () => boolean): Promise<LeftoverScan | null> {
  const { pixels, width, height, frames, activeFrame } = st;
  if (!pixels || width <= 0 || height <= 0) return null;
  if (!holdsLeftoverColour(pixels)) return scanLeftover(pixels, width, height, 1);
  const rest = frames.filter((f, i) => i !== activeFrame && f.pixels.length === width * height * 4);
  // The other frames' key scans matter only when this frame holds green,
  // blue or cyan.
  const keys = holdsGreenBlueCyan(pixels);
  await turnIfDue();
  if (stopped()) return null;
  const all: (number | null)[] = [leftoverArtPixelRead(pixels, width, height)];
  for (const f of rest) {
    await turnIfDue();
    if (stopped()) return null;
    all.push(cachedArtPixelRead(f.pixels, width, height));
  }
  const size = sheetArtPixel(all);
  const others = [];
  const pockets = [];
  for (const f of rest) {
    await turnIfDue();
    if (stopped()) return null;
    if (keys) others.push(cachedKeyScan(f.pixels, width, height, size));
    const signs = await pocketSignsInSlices(f.pixels, width, height, size, turnIfDue, stopped);
    if (!signs) return null;
    pockets.push(signs);
  }
  return scanLeftoverInSlices(pixels, width, height, size, others, pockets, turnIfDue, stopped);
}

/** Clean leftover background's change, from a scan of the frame showing
 *  (or, on an equipment layer, of its whole drawing): one history entry,
 *  none when nothing changes, and what it did. */
type CleanDone = { cleared: number; despilled: number; filled: number; asked: number; colors: number; left: KeyName[] };

/** The one Clean on every frame (DESIGN's ticket leftover-on-open, sections
 *  3, 7 and 8): the old counts, and what the words need. Frames count from 1. */
export type SheetCleanDone = CleanDone & {
  /** Pixels the clean changed, over every frame. */
  pixels: number;
  /** Frames it changed. */
  frames: number;
  /** Frames where it took white. */
  whiteFrames: number[];
  /** Pixels it left and marked, over every frame. */
  marked: number;
  /** Frames with marks. */
  markedFrames: number[];
  /** Whether every mark is white. */
  whiteOnly: boolean;
};

/** One frame's marks: the pixels, and the color each had when marked, so a
 *  pixel drawn over since is never taken nor shown. */
export interface FrameMarks { idx: Int32Array; rgba: Uint32Array; white: number }

/** The last Clean: what it did, what it marked by frame id ('' for a
 *  picture without frames), and its history steps, found by tag. */
export interface LastClean {
  done: SheetCleanDone;
  byFrame: Map<string, FrameMarks>;
  /** The step showing after the Clean (its own, or the one before when it
   *  took nothing), and the second press's step once pressed. */
  first: object;
  second: object | null;
  /** Whether the Clean made a step of its own (so "Undo cleaning" undoes it). */
  took: boolean;
  /** The second press's counts. */
  more: { pixels: number; frames: number } | null;
}

/** liveClean: the last Clean, and whether the second press is showing. */
export interface LiveClean { clean: LastClean; second: boolean }

/** scanCleanInSlices: the frame showing, what Clean takes there (a leftover
 *  scan's kinds, and white as 1) and what it marks. */
export interface CleanPreview {
  width: number;
  height: number;
  scan: LeftoverScan | null;
  white: Uint8Array;
  marked: Int32Array;
}

function applyCleanScan(get: StoreGet, set: StoreSet, scan: LeftoverScan | null, onEquipment: boolean): CleanDone {
  if (!scan || scan.clear + scan.despill + scan.fill === 0) return { cleared: 0, despilled: 0, filled: 0, asked: scan?.ask ?? 0, colors: 0, left: scan?.left ?? [] };
  const done: CleanDone = { cleared: scan.clear, despilled: scan.despill, filled: scan.fill, asked: scan.ask, colors: scan.colors.length, left: scan.left };
  const base = cleanBase(get, onEquipment);
  if (!base) return { cleared: 0, despilled: 0, filled: 0, asked: 0, colors: 0, left: [] };
  const cleaned = new Uint8ClampedArray(base.pixels);
  applyLeftover(cleaned, scan);
  commitCleaned(get, set, cleaned, base.onDrawing);
  return done;
}

/** applyCleanScan in slices (HQ 2026-12-30-069): the change made in steps,
 *  then a turn of the page, then one history entry; null, changing nothing,
 *  once `changed` says the picture changed meanwhile. */
async function applyCleanScanInSlices(get: StoreGet, set: StoreSet, scan: LeftoverScan, onEquipment: boolean, changed: () => boolean): Promise<CleanDone | null> {
  const base = scan.clear + scan.despill + scan.fill === 0 ? null : cleanBase(get, onEquipment);
  if (!base) return applyCleanScan(get, set, scan, onEquipment);
  const cleaned = new Uint8ClampedArray(base.pixels);
  if (!(await stepsInSlices(applyLeftoverSteps(cleaned, scan), turnIfDue, changed))) return null;
  await turnIfDue();
  if (changed() || refusal(get, set)) return null;
  commitCleaned(get, set, cleaned, base.onDrawing);
  return { cleared: scan.clear, despilled: scan.despill, filled: scan.fill, asked: scan.ask, colors: scan.colors.length, left: scan.left };
}

/** The pixels a Clean changes: on an equipment layer, its whole drawing. */
function cleanBase(get: StoreGet, onEquipment: boolean): { pixels: Uint8ClampedArray; onDrawing: boolean } | null {
  const e = onEquipment ? eqActive(get()) : null;
  if (e) return { pixels: e.eq.drawing, onDrawing: true };
  const { pixels } = get();
  return pixels ? { pixels, onDrawing: false } : null;
}

function emptySheetDone(): SheetCleanDone {
  return { cleared: 0, despilled: 0, filled: 0, asked: 0, colors: 0, left: [], pixels: 0, frames: 0, whiteFrames: [], marked: 0, markedFrames: [], whiteOnly: false };
}

/** Tags the step showing, so the last Clean can find it again wherever the
 *  history has moved it (an entry dropped off the front moves every index).
 *  With frames, the tag sits on the step's document; without, the step's
 *  own buffer is the tag (pushPixels pushes a fresh copy). */
function tagStep(get: StoreGet, set: StoreSet): object {
  const st = get();
  const i = st.historyIndex;
  const docs = st.historyDocs;
  if (docs.length === st.historyStack.length && docs[i]) {
    const tag = {};
    const next = docs.slice();
    next[i] = { ...docs[i], cleanStep: tag };
    set({ historyDocs: next });
    return tag;
  }
  return st.historyStack[i] ?? {};
}
function stepIs(st: PixelEditorState, i: number, tag: object | null): boolean {
  if (!tag || i < 0) return false;
  const d = st.historyDocs.length === st.historyStack.length ? st.historyDocs[i] : undefined;
  return d?.cleanStep === tag || st.historyStack[i] === tag;
}
/** The last Clean while it stands: its step showing, or the second press's
 *  step right after it (so its Undo brings the marks back, section 8.3). */
function cleanLive(st: PixelEditorState): LiveClean | null {
  const c = st.lastClean;
  if (!c) return null;
  const i = st.historyIndex;
  if (stepIs(st, i, c.first)) return { clean: c, second: false };
  if (c.second && stepIs(st, i, c.second) && stepIs(st, i - 1, c.first)) return { clean: c, second: true };
  return null;
}

/** The one Clean's change on every frame as one history entry, its marks
 *  kept, and what the words need. `live` null for a single picture. */
function commitSheetClean(get: StoreGet, set: StoreSet, r: SheetClean, live: EditorFrame[] | null): SheetCleanDone {
  const st = get();
  const byFrame = new Map<string, FrameMarks>();
  let pixels = 0, frames = 0, marked = 0, whiteMarked = 0, cleared = 0, despilled = 0, filled = 0;
  const whiteFrames: number[] = [], markedFrames: number[] = [];
  r.frames.forEach((f, i) => {
    pixels += f.taken;
    cleared += f.cleared;
    despilled += f.despilled;
    filled += f.filled;
    if (f.out) frames++;
    if (f.white > 0) whiteFrames.push(i + 1);
    if (f.marked.length > 0) {
      markedFrames.push(i + 1);
      marked += f.marked.length;
      whiteMarked += f.whiteMarked;
      const after = f.out ?? (live ? live[i].pixels : (st.pixels as Uint8ClampedArray));
      byFrame.set(live ? live[i].id : '', { idx: f.marked, rgba: Uint32Array.from(f.marked, (p) => rgbaAt(after, p)), white: f.whiteMarked });
    }
  });
  const done: SheetCleanDone = { cleared, despilled, filled, asked: marked, colors: r.colors.length, left: r.left, pixels, frames, whiteFrames, marked, markedFrames, whiteOnly: marked > 0 && whiteMarked === marked };
  return commitCleanStep(get, set, st, r.frames.map((f) => f.out), live, done, byFrame);
}

/** A Clean's new frames (null: unchanged) as one step on every frame, its
 *  marks kept as the last Clean. */
function commitCleanStep(get: StoreGet, set: StoreSet, st: PixelEditorState, outs: (Uint8ClampedArray | null)[], live: EditorFrame[] | null, done: SheetCleanDone, byFrame: Map<string, FrameMarks>): SheetCleanDone {
  const frames = outs.filter(Boolean).length, marked = done.marked;
  if (frames > 0) {
    if (!live) {
      const out = outs[0] as Uint8ClampedArray;
      pushPixels(get, set, new Uint8ClampedArray(out), { pixels: out, lastDirtyRect: null, hasAttemptedEdit: !pixelsMatchOriginal(out, get().originalPixels) });
    } else {
      const next = live.map((f, i) => {
        const out = outs[i];
        return out ? withActiveCel(f, st.activeLayer, out) : st.frames[i];
      });
      const a = st.activeFrame;
      const activeChanged = next[a] !== st.frames[a];
      // One step for every frame; Undo shows the frame that was showing.
      pushStep(get, set, next, a, next[a].id, {
        ...(activeChanged ? { pixels: new Uint8ClampedArray(next[a].pixels) } : {}),
        lastDirtyRect: null,
        hasAttemptedEdit: true,
      });
    }
  }
  // A Clean that took nothing and marked nothing has nothing to come back
  // to, and leaves the last one as it was: its line and Undo cleaning stay
  // (AUDIT S7-L2).
  const took = frames > 0 && get().historyIndex >= 0 && get().historyStack !== st.historyStack;
  if (took || marked > 0) set({ lastClean: { done, byFrame, first: tagStep(get, set), second: null, took, more: null } });
  return done;
}

/** The opening line's Clean (DESIGN's ticket leftover-on-open, section 4):
 *  what the scan found as the sprite opened, made only on pixels that still
 *  hold what they held then, by frame id; its marks likewise. */
function commitAsOpened(get: StoreGet, set: StoreSet, rec: RecordedClean, ids: readonly string[]): SheetCleanDone {
  const st = get();
  const live = st.getFrames();
  const one = live.length === 0;
  const pics = one ? (st.pixels ? [{ id: ids[0] ?? '', px: st.pixels }] : []) : live.map((f) => ({ id: f.id, px: f.pixels }));
  const at = new Map(ids.map((id, i) => [id, i]));
  const byFrame = new Map<string, FrameMarks>();
  const whiteFrames: number[] = [], markedFrames: number[] = [];
  let pixels = 0, marked = 0, allWhite = true;
  const outs = pics.map((f, i) => {
    const k = at.get(f.id);
    const r = k === undefined ? null : rec.frames[k];
    if (!r) return null;
    const { out, n } = applyRecorded(f.px, r);
    if (n > 0) {
      pixels += n;
      if (r.white > 0) whiteFrames.push(i + 1);
    }
    const now = out ?? f.px;
    const keep: number[] = [];
    for (let j = 0; j < r.marked.length; j++) {
      const p = r.marked[j];
      if (now[p * 4 + 3] !== 0 && rgbaAt(now, p) === r.markedRgba[j]) keep.push(p);
    }
    if (keep.length > 0) {
      const idx = Int32Array.from(keep);
      byFrame.set(one ? '' : f.id, { idx, rgba: Uint32Array.from(idx, (p) => rgbaAt(now, p)), white: r.whiteMarked });
      markedFrames.push(i + 1);
      marked += keep.length;
      if (r.whiteMarked !== r.marked.length) allWhite = false;
    }
    return out;
  });
  const frames = outs.filter(Boolean).length;
  const done: SheetCleanDone = { ...emptySheetDone(), cleared: pixels, asked: marked, colors: rec.colors, left: rec.left, pixels, frames, whiteFrames, marked, markedFrames, whiteOnly: marked > 0 && allWhite };
  return commitCleanStep(get, set, st, outs, one ? null : live, done, byFrame);
}

/** A Clean's change as one history entry. */
function commitCleaned(get: StoreGet, set: StoreSet, cleaned: Uint8ClampedArray, onDrawing: boolean): void {
  if (onDrawing) {
    commitDrawing(get, set, cleaned);
    return;
  }
  // Same shape as flipHorizontal: drop any redo branch, push, cap.
  pushPixels(get, set, new Uint8ClampedArray(cleaned), {
    pixels: cleaned,
    lastDirtyRect: null, // wholesale replacement, full repaint
    hasAttemptedEdit: !pixelsMatchOriginal(cleaned, get().originalPixels),
  });
}

/** historyDocs as long as historyStack: an entry made without a document
 *  (state set by hand) reads as the frames now. */
function alignedDocs(st: PixelEditorState): HistoryDoc[] {
  if (st.historyDocs.length === st.historyStack.length) return st.historyDocs;
  return st.historyStack.map((_, i) => st.historyDocs[i] ?? { frames: st.frames, active: st.activeFrame, changed: null, layers: st.layers, activeLayer: st.activeLayer, changedLayer: null, tags: st.tags });
}

/** Undo or Redo onto entry `index`: its frames, showing `changed` when that
 *  frame is in it, else the frame that showed then. */
function restoreDoc(get: StoreGet, set: StoreSet, index: number, changed: string | null, changedLayer: string | null = null) {
  const st = get();
  const doc = st.historyDocs[index];
  let active = changed ? doc.frames.findIndex((f) => f.id === changed) : -1;
  if (active < 0) active = Math.min(doc.active, doc.frames.length - 1);
  // Layers L1: the layer the step changed when it is there. A step that
  // names none (an eye or a lock) keeps the layer drawn on now (AUDIT
  // layers-l1 r1 MED-2); else the one drawn on then. Every frame's pixels
  // point at it.
  const layers = doc.layers ?? st.layers;
  let layer = changedLayer ? layers.findIndex((l) => l.id === changedLayer) : -1;
  if (layer < 0 && !changedLayer) {
    const now = st.layers[st.activeLayer]?.id;
    layer = now ? layers.findIndex((l) => l.id === now) : -1;
  }
  if (layer < 0) layer = Math.max(0, Math.min(doc.activeLayer ?? 0, layers.length - 1));
  // Layers L3: an entry kept without its equipment cels gets them back.
  const full = doc.lean ? rematerializeEquipment(doc.frames, layers, st.width, st.height, layer) : doc.frames;
  const frames = projectFrames(full, layer);
  const at = frames[active];
  const stack = [...st.historyStack];
  stack[index] = at.pixels;
  const docs = [...st.historyDocs];
  docs[index] = { ...doc, frames, active, layers, activeLayer: layer, lean: false };
  set({
    historyIndex: index,
    historyStack: stack,
    historyDocs: docs,
    frames,
    activeFrame: active,
    frameId: at.id,
    selectedFrameIds: [at.id],
    layers,
    activeLayer: layer,
    tags: doc.tags ?? st.tags,
    pixels: new Uint8ClampedArray(at.pixels),
    originalPixels: loadedPixelsOf({ ...st, layers, activeLayer: layer }, at.id),
    revision: st.revision + 1,
    lastDirtyRect: null, // wholesale pixel replacement → full repaint
    // Clean again only when every frame and layer is as it was opened
    // (after history overflow index 0 is not the load, so the index alone
    // cannot say).
    ...(framesMatch(frames, st.loadedFrames) && layersMatch(layers, st.loadedLayers) ? { hasAttemptedEdit: false } : {}),
  });
}

function pixelsMatchOriginal(
  pixels: Uint8ClampedArray,
  originalPixels: Uint8ClampedArray | null
): boolean {
  if (originalPixels == null) return false;
  if (pixels.length !== originalPixels.length) return false;
  for (let i = 0; i < pixels.length; i++) {
    if (pixels[i] !== originalPixels[i]) return false;
  }
  return true;
}

/** The lifted piece's box on the picture (clipped), or null when it is all
 *  off the picture. */
function floatingBox(f: Pick<FloatingPiece, 'x' | 'y' | 'w' | 'h'>, W: number, H: number): Box | null {
  return clipBox({ x: f.x, y: f.y, w: f.w, h: f.h }, W, H);
}

/**
 * The picture with the lifted piece moved from where `before` sat to where
 * `after` sits: `before`'s box gets `base` back, then `after` is laid over.
 * Returns the new buffer and the box that changed (null when none did).
 */
function relayPiece(
  pixels: Uint8ClampedArray,
  W: number,
  H: number,
  before: FloatingPiece | null,
  after: FloatingPiece,
): { next: Uint8ClampedArray; dirty: Box | null } {
  const next = new Uint8ClampedArray(pixels);
  const old = before ? floatingBox(before, W, H) : null;
  if (old && before) {
    for (let y = old.y; y < old.y + old.h; y++) {
      const i = (y * W + old.x) * 4;
      next.set(before.base.subarray(i, i + old.w * 4), i);
    }
  }
  placePiece(next, W, H, after, after.x, after.y);
  return { next, dirty: unionBox(old, floatingBox(after, W, H)) };
}

/** The Pencil's options (ED-17). Off by default: today's pencil. */
export interface PencilOptions {
  pixelPerfect?: boolean;
}

// The Pencil's stroke while Pixel-perfect is on with a 1 px brush (ED-17):
// the picture as the stroke found it, the cells it keeps, and the picture
// it last wrote. A stroke's bookkeeping, not part of the document. It holds
// only while the picture is the one it last wrote: when anything else has
// written pixels since (the pointer down's stamp, Undo, Redo, Flip image, a
// wider brush, any whole-picture action), the next move begins it afresh
// from the picture as it is then (AUDIT ED-17 r1 L1). Dropped when the
// stroke ends.
let perfect: { base: Uint8ClampedArray; stroke: PerfectStroke; wrote: Uint8ClampedArray } | null = null;

// paintLine's way with Pixel-perfect on and a 1 px brush (ED-17).
function perfectLine(
  st: Pick<PixelEditorState, 'mirror' | 'mirrorHorizontal' | 'width' | 'height'>,
  pixels: Uint8ClampedArray,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  rgba: [number, number, number, number],
  bbox: DirtyRect,
): { pixels: Uint8ClampedArray; lastDirtyRect: DirtyRect | null } {
  const { width, height } = st;
  if (!perfect || perfect.wrote !== pixels) {
    perfect = { base: new Uint8ClampedArray(pixels), stroke: startPerfectStroke(x0, y0), wrote: pixels };
  }
  const { base, stroke } = perfect;
  const next = new Uint8ClampedArray(pixels);
  const out: Cell[] = [];
  let box: DirtyRect | null = bbox;
  // Each cell is painted as it comes; a corner put back is painted again
  // (it may have gone back to the picture on an earlier move).
  for (const [cx, cy] of linePoints(x0, y0, x1, y1)) {
    applyBrushSquare(next, width, height, cx, cy, 1, rgba);
    const r = perfectStep(stroke, cx, cy);
    if (r.out) out.push(r.out);
    if (r.back) {
      applyBrushSquare(next, width, height, r.back[0], r.back[1], 1, rgba);
      box = joinBoxes(box, { x: r.back[0], y: r.back[1], w: 1, h: 1 });
    }
  }
  const m = mirrored(st, pixels, next, box);
  box = m.box ?? box;
  // A corner taken out goes back to what the stroke found there, and so do
  // its mirror partners, each to its own pixel. Not a cell the stroke still
  // keeps, nor a partner of one: those stay painted.
  const partners = (x: number, y: number): Cell[] =>
    st.mirror ? mirrorPartners(x, y, width, height, st.mirrorHorizontal) : [[x, y]];
  for (const [ox, oy] of out) {
    for (const [px, py] of partners(ox, oy)) {
      if (partners(px, py).some(([kx, ky]) => perfectKeeps(stroke, kx, ky))) continue;
      const i = (py * width + px) * 4;
      m.next[i] = base[i];
      m.next[i + 1] = base[i + 1];
      m.next[i + 2] = base[i + 2];
      m.next[i + 3] = base[i + 3];
      box = joinBoxes(box, { x: px, y: py, w: 1, h: 1 });
    }
  }
  perfect.wrote = m.next;
  return { pixels: m.next, lastDirtyRect: box };
}

export const useEditorStore = create<PixelEditorState>()(
  subscribeWithSelector((set, get) => ({
    // Document fields (Wave 1b)
    projectId: null,
    projectName: 'Untitled project',
    source: null,

    pixels: null,
    frameId: null,
    width: 0,
    height: 0,
    historyStack: [],
    historyIndex: -1,
    lastClean: null,
    frames: [],
    activeFrame: 0,
    selectedFrameIds: [],
    historyDocs: [],
    loadedFrames: [],
    layers: [],
    activeLayer: 0,
    tags: [],
    asepriteFile: null,
    loadedLayers: [],
    drawRefused: 0,
    equipmentNotices: 0,
    equipmentNoticed: false,
    equipmentLost: 0,
    equipmentLostLast: 0,
    revision: 0,
    originalPixels: null,
    hasAttemptedEdit: false,
    activeTool: 'pencil',
    toolBeforeEyedropper: 'pencil',
    foregroundColor: '#d4871c',
    brushSize: 1,
    lastDirtyRect: null,
    selectMode: 'rect',
    selection: null,
    floating: null,
    mirror: false,
    mirrorHorizontal: false,

    getFramePixels: (frameId) => {
      const s = get();
      // The active frame's live buffer, or another frame's committed one.
      if (s.frameId && s.frameId === frameId) return s.pixels;
      return s.frames.find((f) => f.id === frameId)?.pixels ?? null;
    },

    loadProject: (project, framePixels, allFrames) => {
      // Boundary validator first (defense in depth; Wave 3 untrusted loads
      // will hit this same path). On failure, leave state untouched.
      const result = validateProject(project);
      if (!result.ok) {
        if (process.env.NODE_ENV !== 'production') {
          console.error('[editorStore.loadProject] validation failed:', result.error);
        }
        return false;
      }
      const p = result.project;
      // Layers L4: a v2 document's tags and opened-file record.
      const fileFields = p.schemaVersion === SPRITE_PROJECT_SCHEMA_VERSION_LAYERS
        ? { tags: p.tags ?? [], asepriteFile: p.asepriteFile ?? null }
        : { tags: [] as SpriteTag[], asepriteFile: null };
      // Layers L1: a v2 document's layers, bottom to top, with one buffer per
      // cel, frame by frame, in allFrames; v1 has one default layer.
      const layers: EditorLayer[] = projectLayers(p, newLayerId()).map((l) => ({ id: l.id, name: l.name, visible: l.visible, locked: l.locked, role: l.role }));
      const L = layers.length;
      const site = activeSite(p);
      const cels = p.frames.length * L;
      // Layers L3: each equipment layer's drawing follows the cels.
      const equipmentAt = layers.flatMap((l, k) => (l.role === 'equipment' ? [k] : []));
      const total = cels + equipmentAt.length;

      // Cross-check the supplied pixel bytes against the document's declared
      // canvas dims. A length mismatch is an integration bug — refuse rather
      // than corrupt the buffer.
      const expectedLength = p.canvas.width * p.canvas.height * 4;
      if (framePixels.length !== expectedLength) {
        if (process.env.NODE_ENV !== 'production') {
          console.error(
            '[editorStore.loadProject] pixel buffer size mismatch:',
            `expected ${expectedLength} bytes for ${p.canvas.width}x${p.canvas.height}, got ${framePixels.length}`,
          );
        }
        return false;
      }

      // ED-11: a draft of several frames opens every frame; Layers L1: one
      // of several cels opens every cel. A layered document without its
      // cels is refused, never opened flattened.
      if (p.schemaVersion === SPRITE_PROJECT_SCHEMA_VERSION_LAYERS && total > 1 && !allFrames) return false;
      if (allFrames && total > 1) {
        if (allFrames.length !== total || allFrames.some((b) => b.length !== expectedLength)) return false;
        // Layers L3: an equipment layer's cels are its drawing at each
        // frame's offset, rebuilt here, so a draft's cels never disagree.
        equipmentAt.forEach((k, e) => {
          const offsets: Record<string, { x: number; y: number }> = {};
          for (const f of p.frames as SpriteFrameV2[]) {
            const o = f.cels[k].offset;
            if (o && (o.x !== 0 || o.y !== 0)) offsets[f.id] = { x: o.x, y: o.y };
          }
          layers[k] = { ...layers[k], equipment: { drawing: allFrames[cels + e], offsets } };
        });
        const celsFor = (i: number) => allFrames.slice(i * L, (i + 1) * L).map((c, k) => {
          const eq = layers[k].equipment;
          return eq ? shiftDrawing(eq.drawing, p.canvas.width, p.canvas.height, offsetOf(eq, p.frames[i].id)) : c;
        });
        const ok = get().loadFrames(
          p.frames.map((f, i) => {
            const fc = celsFor(i);
            return { id: f.id, durationMs: f.durationMs, pixels: fc[site.layer], ...(L > 1 || equipmentAt.length > 0 ? { cels: fc } : {}) };
          }),
          p.canvas.width, p.canvas.height,
          { active: site.frame, name: p.name, source: p.source, layers, activeLayer: site.layer, ...fileFields },
        );
        if (ok) set({ projectId: p.projectId ?? null, foregroundColor: p.color.foreground });
        return ok;
      }
      const frame0 = p.frames[0];

      // Capture three independent copies of the source bytes (matches the
      // prior loadFrame contract exactly).
      const liveCopy = new Uint8ClampedArray(framePixels);
      const historySeed = new Uint8ClampedArray(framePixels);
      const baselineCopy = new Uint8ClampedArray(framePixels);

      strokeOpen = false;
      const seeded: EditorFrame[] = [{ id: frame0.id, durationMs: frame0.durationMs, pixels: historySeed }];
      set({
        projectId: p.projectId ?? null,
        projectName: p.name,
        source: p.source ?? null,
        frameId: frame0.id,
        width: p.canvas.width,
        height: p.canvas.height,
        pixels: liveCopy,
        historyStack: [historySeed],
        historyIndex: 0,
        frames: seeded,
        activeFrame: 0,
        selectedFrameIds: [frame0.id],
        historyDocs: [{ frames: seeded, active: 0, changed: null, layers, activeLayer: 0, changedLayer: null, tags: fileFields.tags.filter((t) => t.to < 1) }],
        loadedFrames: [{ id: frame0.id, durationMs: frame0.durationMs, pixels: baselineCopy }],
        layers,
        activeLayer: 0,
        tags: fileFields.tags.filter((t) => t.to < 1),
        asepriteFile: fileFields.asepriteFile,
        loadedLayers: layers,
        revision: get().revision + 1,
        originalPixels: baselineCopy,
        hasAttemptedEdit: false, // fresh load — no edit attempts yet
        foregroundColor: p.color.foreground,
        lastDirtyRect: null, // full repaint needed for a fresh frame
        selection: null,
        floating: null,
      });

      // Dev-only round-trip assert (Wave 1b): the freshly loaded state must
      // serialize back to a valid project. Catches regressions in the
      // document <-> runtime translation on every editor open.
      if (process.env.NODE_ENV !== 'production') {
        const roundTripped = get().toProject();
        const reValidated = roundTripped ? validateProject(roundTripped) : { ok: false as const, error: 'toProject returned null' };
        console.assert(
          reValidated.ok === true,
          '[editorStore] toProject round-trip failed:',
          reValidated.ok === false ? reValidated.error : '',
        );
        if (reValidated.ok) {
          console.assert(
            reValidated.project.canvas.width === p.canvas.width &&
            reValidated.project.canvas.height === p.canvas.height,
            '[editorStore] round-trip dims drifted',
          );
        }
      }

      return true;
    },

    toProject: () => {
      const s = get();
      if (!s.pixels || !s.frameId || s.width === 0 || s.height === 0) return null;
      const now = Date.now();
      const list = s.frames.length > 0 ? s.frames : [{ id: s.frameId, durationMs: Math.round(1000 / 12) }];
      // Layers L1: more than the one default layer is written as v2, a cel
      // per layer in every frame; the cel on screen has the active key.
      // Layers L4: tags or an opened file's record need v2 too.
      const v2 = (s.layers.length > 0 && !layersAreDefault(s.layers)) || s.tags.length > 0 || s.asepriteFile !== null;
      const head = {
        schema: 'spritebrew.project' as const,
        projectId: s.projectId ?? undefined,
        name: s.projectName,
        createdAt: now,
        updatedAt: now,
        canvas: { width: s.width, height: s.height, transparent: true as const },
        color: {
          mode: 'rgba' as const,
          palette: [],
          recentColors: [],
          foreground: s.foregroundColor,
          background: 'none' as const,
        },
        animation: { fps: 12, playback: 'loop' as const },
        source: s.source ?? undefined,
      };
      if (v2) {
        return {
          ...head,
          schemaVersion: SPRITE_PROJECT_SCHEMA_VERSION_LAYERS,
          // Layers L3: an equipment layer carries its drawing; its cels, their
          // offsets when not 0, 0.
          layers: s.layers.map((l) => ({ id: l.id, name: l.name, visible: l.visible, locked: l.locked, role: l.role, ...(l.role === 'equipment' && l.equipment ? { drawing: { kind: 'memory' as const, key: `drawing:${l.id}` } } : {}) })),
          frames: list.map((f, i) => {
            const cels = s.layers.map((l, j) => {
              const o = l.role === 'equipment' && l.equipment ? offsetOf(l.equipment, f.id) : null;
              return {
                layerId: l.id,
                pixelRef: { kind: 'memory' as const, key: f.id === s.frameId && j === s.activeLayer ? ACTIVE_FRAME_MEMORY_KEY : `cel:${f.id}@${l.id}` },
                ...(o && (o.x !== 0 || o.y !== 0) ? { offset: { x: o.x, y: o.y } } : {}),
              };
            });
            return { id: f.id, index: i, durationMs: f.durationMs, pixelRef: cels[0].pixelRef, cels };
          }),
          ...(s.tags.length > 0 ? { tags: s.tags.map((t) => ({ ...t })) } : {}),
          ...(s.asepriteFile ? { asepriteFile: fileRecordFor(s.asepriteFile, s.layers) } : {}),
        };
      }
      return {
        schema: 'spritebrew.project',
        schemaVersion: 1,
        projectId: s.projectId ?? undefined,
        name: s.projectName,
        createdAt: now,
        updatedAt: now,
        canvas: { width: s.width, height: s.height, transparent: true },
        color: {
          mode: 'rgba',
          palette: [], // Palette lives in PixelEditorBody local state today;
                      // Wave 3 Save will source it from the caller.
          recentColors: [],
          foreground: s.foregroundColor,
          background: 'none',
        },
        // Every frame, in order, with its own duration; the bytes come from
        // getFramePixels(id) (the active frame's from the live buffer).
        frames: list.map((f, i) => ({
          id: f.id,
          index: i,
          durationMs: f.durationMs,
          pixelRef: { kind: 'memory' as const, key: f.id === s.frameId ? ACTIVE_FRAME_MEMORY_KEY : `frame:${f.id}` },
        })),
        animation: { fps: 12, playback: 'loop' },
        source: s.source ?? undefined,
      };
    },

    loadFrame: (frameId, pixels, width, height, source) => {
      // Wave 1b: route every loadFrame through the document model so the
      // SpriteProjectV1 path is exercised on every editor open (not dead
      // code waiting for Wave 3). The frameId arg is ignored — the document
      // model assigns a fresh id via createProjectFromImageData — because
      // callers today only ever pass the literal 'current', and routing
      // through the project model normalizes that.
      void frameId; // intentionally unused — kept in signature for compat
      // Defense in depth: editor dim caps re-checked here (the canonical
      // entry points already check via dimsWithinEditorLimits, and
      // validateProject inside loadProject checks again).
      if (!dimsWithinEditorLimits(width, height)) {
        if (process.env.NODE_ENV !== 'production') {
          console.error(
            '[editorStore.loadFrame] dims exceed editor caps:',
            editorDimsRejectionMessage(width, height),
          );
        }
        return;
      }
      // Build a one-frame ImageData from the supplied bytes purely for the
      // document factory's dims hint. The bytes themselves are also passed
      // to loadProject; ImageData is not retained.
      const imageData = new ImageData(new Uint8ClampedArray(pixels), width, height);
      const project = createProjectFromImageData(imageData, { source });
      if (source?.kind === 'generation') {
        // Layers L2: a generation opens on its own layer, "Generated", drawn
        // on, under an empty "Art" layer for edits kept apart (DESIGN
        // 2026-12-22-002, AUDIT layers-l2 r1 M1: the tools need pixels under
        // them). That is the state opened: no change to save until an edit.
        // Through loadProject's v2 path, the same as a layered draft.
        const gen = { id: newLayerId(), name: GENERATED_LAYER_NAME, visible: true, locked: false, role: 'generated' as const };
        const art = { id: newLayerId(), name: ART_LAYER_NAME, visible: true, locked: false, role: 'art' as const };
        const f0 = project.frames[0];
        const genRef = { kind: 'memory' as const, key: ACTIVE_FRAME_MEMORY_KEY };
        const layered = {
          ...project,
          schemaVersion: SPRITE_PROJECT_SCHEMA_VERSION_LAYERS,
          layers: [gen, art],
          frames: [{ ...f0, pixelRef: genRef, cels: [{ layerId: gen.id, pixelRef: genRef }, { layerId: art.id, pixelRef: { kind: 'memory' as const, key: `cel:${f0.id}@${art.id}` } }] }],
        };
        const blank = new Uint8ClampedArray(pixels.length);
        get().loadProject(layered as unknown as SpriteProject, pixels, [pixels, blank]);
        return;
      }
      get().loadProject(project, pixels);
    },

    loadFrames: (list, width, height, opts = {}) => {
      // Layers L1: the layers given (a layered draft), else one default.
      const layers: EditorLayer[] = opts.layers && opts.layers.length > 0 ? opts.layers.map((l) => ({ ...l })) : [defaultLayer()];
      const L = layers.length;
      const activeLayer = Math.min(L - 1, Math.max(0, Math.floor(opts.activeLayer ?? 0)));
      if (list.length === 0 || !dimsWithinEditorLimits(width, height) || !layersFit(width, height, list.length, L)) return false;
      const size = width * height * 4;
      if (list.some((f) => f.pixels.length !== size)) return false;
      if (L > 1 && list.some((f) => !f.cels || f.cels.length !== L || f.cels.some((c) => c.length !== size))) return false;
      const seen = new Set<string>();
      const frames: EditorFrame[] = list.map((f) => {
        let id = f.id && !seen.has(f.id) ? f.id : newFrameId();
        while (seen.has(id)) id = newFrameId();
        seen.add(id);
        const ms = Number.isFinite(f.durationMs) && f.durationMs > 0 ? Math.round(f.durationMs) : durationFromFps(8);
        if (L > 1 && f.cels) {
          const cels = f.cels.map((c) => new Uint8ClampedArray(c));
          return { id, durationMs: ms, pixels: cels[activeLayer], cels };
        }
        return { id, durationMs: ms, pixels: new Uint8ClampedArray(f.pixels) };
      });
      const loaded: EditorFrame[] = frames.map((f) => {
        if (!f.cels) return { ...f, pixels: new Uint8ClampedArray(f.pixels) };
        const cels = f.cels.map((c) => new Uint8ClampedArray(c));
        return { ...f, pixels: cels[activeLayer], cels };
      });
      const active = Math.min(frames.length - 1, Math.max(0, Math.floor(opts.active ?? 0)));
      const at = frames[active];
      // Layers L4: tags that fit these frames, and the opened file's record.
      const tags = (opts.tags ?? []).filter((t) => t.from >= 0 && t.from <= t.to && t.to < frames.length).map((t) => ({ ...t }));
      strokeOpen = false;
      set({
        projectId: null,
        projectName: opts.name ?? 'Untitled project',
        source: opts.source ?? null,
        frameId: at.id,
        width,
        height,
        pixels: new Uint8ClampedArray(at.pixels),
        historyStack: [at.pixels],
        historyIndex: 0,
        frames,
        activeFrame: active,
        selectedFrameIds: [at.id],
        historyDocs: [{ frames, active, changed: null, layers, activeLayer, changedLayer: null, tags }],
        loadedFrames: loaded,
        layers,
        activeLayer,
        tags,
        asepriteFile: opts.asepriteFile ?? null,
        loadedLayers: layers,
        revision: get().revision + 1,
        originalPixels: loaded[active].pixels,
        hasAttemptedEdit: false,
        lastDirtyRect: null,
        selection: null,
        floating: null,
      });
      return true;
    },

    getFrames: () => liveFrames(get()),

    getShownPixels: () => {
      const st = get();
      if (!st.pixels) return null;
      return livePicture(st.frames[st.activeFrame], st.layers, st.width, st.height, st.activeLayer, st.pixels);
    },

    getFramesForSave: () => {
      const st = get();
      const { width: W, height: H } = st;
      // Layers L1: what Save writes is what the canvas shows, the visible
      // layers laid down as one picture; changed against the same of the
      // frame as opened.
      return liveFrames(st).map((f) => {
        const pixels = frameImage(f, st.layers, W, H);
        const lf = st.loadedFrames.find((x) => x.id === f.id);
        const before = lf ? frameImage(lf, st.loadedLayers, W, H) : null;
        return { id: f.id, durationMs: f.durationMs, pixels, changed: !pixelsMatchOriginal(pixels, before) };
      });
    },

    getFramesShown: () => {
      const st = get();
      return liveFrames(st).map((f) => ({ id: f.id, durationMs: f.durationMs, pixels: frameImage(f, st.layers, st.width, st.height) }));
    },

    addLayer: () => {
      if (strokeOpen) return false;
      get().settleSelection();
      const st = get();
      if (!st.pixels || st.frames.length === 0 || st.layers.length === 0) return false;
      if (!layersFit(st.width, st.height, st.frames.length, st.layers.length + 1)) return false;
      const at = st.activeLayer + 1;
      const layer: EditorLayer = { id: newLayerId(), name: nextLayerName(st.layers), visible: true, locked: false, role: 'art' };
      const layers = [...st.layers.slice(0, at), layer, ...st.layers.slice(at)];
      const frames = insertLayerCels(st.frames, at, st.width * st.height * 4, at);
      const a = st.activeFrame;
      pushStep(get, set, frames, a, frames[a].id, {
        layers, activeLayer: at, pixels: new Uint8ClampedArray(frames[a].pixels),
        originalPixels: null, lastDirtyRect: null, selection: null, hasAttemptedEdit: true,
      }, layer.id);
      return true;
    },

    saveHeld: () => {
      const st = get();
      const why = saveRefusal(st.layers);
      if (why) return why;
      if (!st.layers.some((l) => l.visible && l.role === 'reference')) return null;
      const clear = st.getFramesForSave().every((f) => { for (let i = 3; i < f.pixels.length; i += 4) if (f.pixels[i] !== 0) return false; return true; });
      return clear ? SAVE_REFERENCE_ONLY_LINE : null;
    },

    addReferenceLayer: (pixels, name) => {
      if (strokeOpen) return false;
      get().settleSelection();
      const st = get();
      const size = st.width * st.height * 4;
      if (!st.pixels || st.frames.length === 0 || st.layers.length === 0 || pixels.length !== size) return false;
      if (!layersFit(st.width, st.height, st.frames.length, st.layers.length + 1)) return false;
      const at = st.activeLayer + 1;
      const layer: EditorLayer = { id: newLayerId(), name: cleanLayerName(name) ?? nextLayerName(st.layers), visible: true, locked: false, role: 'reference' };
      const layers = [...st.layers.slice(0, at), layer, ...st.layers.slice(at)];
      // One buffer for every frame: cels are never changed in place.
      const pic = new Uint8ClampedArray(pixels);
      const frames = insertLayerCels(st.frames, at, size, at).map((f) => {
        const cels = [...(f.cels as Uint8ClampedArray[])];
        cels[at] = pic;
        return { ...f, cels, pixels: pic };
      });
      const a = st.activeFrame;
      pushStep(get, set, frames, a, frames[a].id, {
        layers, activeLayer: at, pixels: new Uint8ClampedArray(pic),
        originalPixels: null, lastDirtyRect: null, selection: null, hasAttemptedEdit: true,
      }, layer.id);
      return true;
    },

    duplicateLayer: () => {
      if (strokeOpen) return false;
      get().settleSelection();
      const st = get();
      const i = st.activeLayer;
      if (!st.pixels || st.frames.length === 0 || i < 0 || i >= st.layers.length) return false;
      if (!layersFit(st.width, st.height, st.frames.length, st.layers.length + 1)) return false;
      const src = st.layers[i];
      // An equipment copy keeps the drawing and every frame's offset (DESIGN
      // 2026-12-22-047).
      const copy: EditorLayer = { id: newLayerId(), name: copyLayerName(src.name, st.layers), visible: true, locked: false, role: src.role === 'generated' ? 'art' : src.role, ...(src.equipment ? { equipment: { drawing: new Uint8ClampedArray(src.equipment.drawing), offsets: { ...src.equipment.offsets } } } : {}) };
      const layers = [...st.layers.slice(0, i + 1), copy, ...st.layers.slice(i + 1)];
      const frames = duplicateLayerCels(st.frames, i, i + 1);
      const a = st.activeFrame;
      pushStep(get, set, frames, a, frames[a].id, {
        layers, activeLayer: i + 1, pixels: new Uint8ClampedArray(frames[a].pixels),
        originalPixels: null, lastDirtyRect: null, selection: null, hasAttemptedEdit: true,
      }, copy.id);
      return true;
    },

    addEquipmentLayer: () => {
      if (strokeOpen) return false;
      get().settleSelection();
      const st = get();
      const size = st.width * st.height * 4;
      if (!st.pixels || st.frames.length === 0 || st.layers.length === 0) return false;
      if (!layersFit(st.width, st.height, st.frames.length, st.layers.length + 1)) return false;
      const at = st.activeLayer + 1;
      const layer: EditorLayer = {
        id: newLayerId(), name: nextEquipmentName(st.layers), visible: true, locked: false, role: 'equipment',
        equipment: { drawing: new Uint8ClampedArray(size), offsets: {} },
      };
      const layers = [...st.layers.slice(0, at), layer, ...st.layers.slice(at)];
      const frames = insertLayerCels(st.frames, at, size, at);
      const a = st.activeFrame;
      pushStep(get, set, frames, a, frames[a].id, {
        layers, activeLayer: at, pixels: new Uint8ClampedArray(frames[a].pixels),
        originalPixels: null, lastDirtyRect: null, selection: null, hasAttemptedEdit: true,
      }, layer.id);
      return true;
    },

    nudgeEquipment: (dx, dy) => {
      if (strokeOpen) return false;
      get().settleSelection();
      const st = get();
      const l = st.layers[st.activeLayer];
      const f = st.frames[st.activeFrame];
      if (!st.pixels || !f || l?.role !== 'equipment' || !l.equipment) return false;
      if (nudgeStopped(l.equipment, f.id, st.width, st.height, dx, dy)) return false;
      const o = offsetOf(l.equipment, f.id);
      return setEquipmentOffset(get, set, { x: o.x + dx, y: o.y + dy });
    },

    resetEquipmentOffset: () => {
      if (strokeOpen) return false;
      get().settleSelection();
      const st = get();
      const l = st.layers[st.activeLayer];
      const f = st.frames[st.activeFrame];
      if (!st.pixels || !f || l?.role !== 'equipment' || !l.equipment) return false;
      const o = offsetOf(l.equipment, f.id);
      if (o.x === 0 && o.y === 0) return false;
      return setEquipmentOffset(get, set, { x: 0, y: 0 });
    },

    mergeDown: () => {
      // Nothing happens during a stroke, and nothing is said (AUDIT
      // layers-l3 r1 L14): the empty line.
      if (strokeOpen) return '';
      get().settleSelection();
      const st = get();
      const i = st.activeLayer;
      if (!st.pixels || st.frames.length === 0) return MERGE_BOTTOM_LINE;
      const why = mergeDownRefusal(st.layers, i);
      if (why) return why;
      const down = st.layers[i - 1];
      const merged: EditorLayer = { ...down, role: down.role === 'generated' ? 'art' : down.role };
      const layers = [...st.layers.slice(0, i - 1), merged, ...st.layers.slice(i + 1)];
      const frames = mergeDownCels(st.frames, i, st.width, st.height);
      const a = st.activeFrame;
      pushStep(get, set, frames, a, frames[a].id, {
        layers, activeLayer: i - 1, pixels: new Uint8ClampedArray(frames[a].pixels),
        originalPixels: loadedPixelsOf({ ...st, layers, activeLayer: i - 1 }, frames[a].id),
        lastDirtyRect: null, selection: null, hasAttemptedEdit: true,
      // As Delete: Undo shows the layer that went, the one merged down.
      }, st.layers[i].id);
      return null;
    },

    deleteLayer: (index) => {
      if (strokeOpen) return false;
      get().settleSelection();
      const st = get();
      const i = index ?? st.activeLayer;
      if (!st.pixels || st.layers.length <= 1 || i < 0 || i >= st.layers.length) return false;
      // A locked layer refuses Delete; it can still move (DESIGN
      // 2026-12-21-084).
      if (st.layers[i].locked) return false;
      const gone = st.layers[i];
      const layers = [...st.layers.slice(0, i), ...st.layers.slice(i + 1)];
      // The layer below becomes active when the active one goes; another
      // layer going keeps the active one.
      const keepId = i === st.activeLayer ? null : st.layers[st.activeLayer].id;
      const activeLayer = keepId ? layers.findIndex((l) => l.id === keepId) : Math.max(0, i - 1);
      const frames = deleteLayerCels(st.frames, i, activeLayer);
      const a = st.activeFrame;
      pushStep(get, set, frames, a, frames[a].id, {
        layers, activeLayer, pixels: new Uint8ClampedArray(frames[a].pixels),
        originalPixels: loadedPixelsOf({ ...st, layers, activeLayer }, frames[a].id),
        lastDirtyRect: null, selection: null, hasAttemptedEdit: true,
      }, gone.id);
      return true;
    },

    renameLayer: (index, name) => {
      if (strokeOpen) return false;
      const st = get();
      const clean = cleanLayerName(name);
      if (!st.pixels || !clean || index < 0 || index >= st.layers.length || st.layers[index].name === clean) return false;
      const layers = st.layers.map((l, i) => (i === index ? { ...l, name: clean } : l));
      pushStep(get, set, st.frames, st.activeFrame, st.frames[st.activeFrame].id, { layers, hasAttemptedEdit: true }, st.layers[index].id);
      return true;
    },

    moveLayer: (from, to) => {
      if (strokeOpen) return false;
      get().settleSelection();
      const st = get();
      if (!st.pixels) return false;
      const layers = moveLayerIn(st.layers, from, to);
      if (layers === st.layers) return false;
      const activeLayer = layers.findIndex((l) => l.id === st.layers[st.activeLayer].id);
      const frames = moveLayerCels(st.frames, from, to, activeLayer);
      const a = st.activeFrame;
      pushStep(get, set, frames, a, frames[a].id, { layers, activeLayer, lastDirtyRect: null, hasAttemptedEdit: true }, st.layers[from].id);
      return true;
    },

    setLayerVisible: (index, visible) => {
      if (strokeOpen) return false;
      const st = get();
      if (!st.pixels || index < 0 || index >= st.layers.length || st.layers[index].visible === visible) return false;
      // A lifted piece on the layer going out of sight is put down first.
      if (index === st.activeLayer) get().settleSelection();
      const now = get();
      const layers = now.layers.map((l, i) => (i === index ? { ...l, visible } : l));
      // No layer is named as changed: Undo and Redo of an eye keep the
      // layer drawn on (AUDIT layers-l1 r1 MED-2).
      pushStep(get, set, now.frames, now.activeFrame, now.frames[now.activeFrame].id, { layers, lastDirtyRect: null, hasAttemptedEdit: true }, null);
      return true;
    },

    setLayerLocked: (index, locked) => {
      if (strokeOpen) return false;
      const st = get();
      if (!st.pixels || index < 0 || index >= st.layers.length || st.layers[index].locked === locked) return false;
      if (index === st.activeLayer) get().settleSelection();
      const now = get();
      const layers = now.layers.map((l, i) => (i === index ? { ...l, locked } : l));
      // As the eye: Undo and Redo of a lock keep the layer drawn on (MED-2).
      pushStep(get, set, now.frames, now.activeFrame, now.frames[now.activeFrame].id, { layers, hasAttemptedEdit: true }, null);
      return true;
    },

    setLayerReference: (index, reference) => {
      if (strokeOpen) return false;
      const st = get();
      if (!st.pixels || index < 0 || index >= st.layers.length || (st.layers[index].role === 'reference') === reference) return false;
      // Layers L3: an equipment layer cannot be a reference (DESIGN -047).
      if (st.layers[index].role === 'equipment') return false;
      if (index === st.activeLayer) get().settleSelection();
      const now = get();
      // Art again, or Generated again for a layer that opened as one (DESIGN
      // 2026-12-22-002, AUDIT layers-l2 r1 L5).
      // The role before Reference layer was turned on, kept on the layer:
      // a layer merged into Generated is art and stays so (AUDIT layers-l3
      // r1 L10). A layer that opened as a reference turns art.
      const cur = now.layers[index];
      const layers = now.layers.map((l, i) => {
        if (i !== index) return l;
        if (reference) return { ...l, role: 'reference' as const, ...(cur.role === 'generated' ? { refFrom: 'generated' as const } : {}) };
        const { refFrom, ...rest } = l;
        return { ...rest, role: refFrom === 'generated' ? ('generated' as const) : ('art' as const) };
      });
      pushStep(get, set, now.frames, now.activeFrame, now.frames[now.activeFrame].id, { layers, lastDirtyRect: null, hasAttemptedEdit: true }, null);
      return true;
    },

    setActiveLayer: (index) => {
      if (strokeOpen) return;
      const st0 = get();
      if (!st0.pixels || index === st0.activeLayer || index < 0 || index >= st0.layers.length) return;
      get().settleSelection();
      const st = get();
      const frames = projectFrames(st.frames, index);
      const f = frames[st.activeFrame];
      const stack = [...st.historyStack];
      const docs = [...alignedDocs(st)];
      if (st.historyIndex >= 0 && st.historyIndex < stack.length) {
        stack[st.historyIndex] = f.pixels;
        docs[st.historyIndex] = { ...docs[st.historyIndex], frames, activeLayer: index };
      }
      set({
        activeLayer: index,
        frames,
        pixels: new Uint8ClampedArray(f.pixels),
        historyStack: stack,
        historyDocs: docs,
        originalPixels: loadedPixelsOf({ ...st, activeLayer: index }, f.id),
        lastDirtyRect: null,
        selection: null,
        // Not a revision (AUDIT layers-l1 r2 R2-L1: that scheduled a draft
        // save per switch). Replace color's and Remap colors' plans follow
        // activeLayer in their own lists, and Magic fix's preview ends with
        // the new pixels (AUDIT layers-l1 r1 MED-3).
      });
    },

    setActiveFrame: (index) => {
      if (strokeOpen) return;
      const st0 = get();
      if (!st0.pixels || index === st0.activeFrame || index < 0 || index >= st0.frames.length) return;
      get().settleSelection();
      const st = get();
      const f = st.frames[index];
      const stack = [...st.historyStack];
      const docs = [...alignedDocs(st)];
      if (st.historyIndex >= 0 && st.historyIndex < stack.length) {
        stack[st.historyIndex] = f.pixels;
        docs[st.historyIndex] = { ...docs[st.historyIndex], active: index };
      }
      set({
        activeFrame: index,
        frameId: f.id,
        pixels: new Uint8ClampedArray(f.pixels),
        historyStack: stack,
        historyDocs: docs,
        selectedFrameIds: [f.id],
        originalPixels: loadedPixelsOf(st, f.id),
        lastDirtyRect: null,
        selection: null,
      });
    },

    selectFrame: (index, how) => {
      const st = get();
      if (index < 0 || index >= st.frames.length) return;
      if (how === 'only') {
        get().setActiveFrame(index);
        const id = get().frames[index]?.id;
        if (id && get().activeFrame === index) set({ selectedFrameIds: [id] });
        return;
      }
      const activeId = st.frames[st.activeFrame]?.id;
      if (how === 'range') {
        set({ selectedFrameIds: rangeIds(st.frames, st.activeFrame, index) });
        return;
      }
      const id = st.frames[index].id;
      if (id === activeId) return;
      const on = new Set(st.selectedFrameIds);
      if (on.has(id)) on.delete(id); else on.add(id);
      if (activeId) on.add(activeId);
      set({ selectedFrameIds: st.frames.filter((f) => on.has(f.id)).map((f) => f.id) });
    },

    addFrame: () => {
      if (strokeOpen) return;
      get().settleSelection();
      const st = get();
      if (!st.pixels || !layersFit(st.width, st.height, st.frames.length + 1, Math.max(1, st.layers.length))) return;
      const next = insertBlankAfter(st.frames, st.activeFrame, st.width, st.height);
      if (next === st.frames) return;
      const a = st.activeFrame + 1;
      pushStep(get, set, next, a, next[a].id, {
        tags: tagsAfterInsert(st.tags, a),
        pixels: new Uint8ClampedArray(next[a].pixels), selectedFrameIds: [next[a].id],
        originalPixels: null, lastDirtyRect: null, selection: null, hasAttemptedEdit: true,
      });
    },

    duplicateFrame: () => {
      if (strokeOpen) return;
      get().settleSelection();
      const st = get();
      if (!st.pixels || !layersFit(st.width, st.height, st.frames.length + 1, Math.max(1, st.layers.length))) return;
      const next = duplicateAt(st.frames, st.activeFrame);
      if (next === st.frames) return;
      const a = st.activeFrame + 1;
      // Layers L3: the copy keeps each equipment layer's offset (DESIGN -047).
      const srcId = st.frames[st.activeFrame].id, newId = next[a].id;
      const layers = st.layers.map((l) => {
        if (!l.equipment) return l;
        const o = offsetOf(l.equipment, srcId);
        return o.x === 0 && o.y === 0 ? l : { ...l, equipment: { ...l.equipment, offsets: { ...l.equipment.offsets, [newId]: o } } };
      });
      pushStep(get, set, next, a, next[a].id, {
        layers,
        tags: tagsAfterInsert(st.tags, a),
        pixels: new Uint8ClampedArray(next[a].pixels), selectedFrameIds: [next[a].id],
        originalPixels: null, lastDirtyRect: null, selection: null, hasAttemptedEdit: true,
      });
    },

    deleteFrame: () => {
      if (strokeOpen) return;
      get().settleSelection();
      const st = get();
      if (!st.pixels) return;
      const gone = st.frames[st.activeFrame];
      const next = deleteAt(st.frames, st.activeFrame);
      if (next === st.frames) return;
      const a = Math.min(st.activeFrame, next.length - 1);
      pushStep(get, set, next, a, gone.id, {
        tags: tagsAfterDelete(st.tags, st.activeFrame),
        pixels: new Uint8ClampedArray(next[a].pixels), selectedFrameIds: [next[a].id],
        originalPixels: loadedPixelsOf(st, next[a].id), lastDirtyRect: null, selection: null, hasAttemptedEdit: true,
      });
    },

    moveFrame: (from, to) => {
      if (strokeOpen) return;
      get().settleSelection();
      const st = get();
      if (!st.pixels) return;
      const next = moveFrameIn(st.frames, from, to);
      if (next === st.frames) return;
      const activeId = st.frames[st.activeFrame].id;
      const a = next.findIndex((f) => f.id === activeId);
      pushStep(get, set, next, a, st.frames[from].id, { tags: tagsAfterMove(st.tags, from, to), hasAttemptedEdit: true });
    },

    setFrameDurations: (ids, ms) => {
      if (strokeOpen) return false;
      const st = get();
      if (!st.pixels) return false;
      const next = setDurations(st.frames, ids, ms);
      if (next === st.frames) return false;
      pushStep(get, set, next, st.activeFrame, next[st.activeFrame].id, { hasAttemptedEdit: true });
      return true;
    },

    setDurationsFromFps: (fps) => {
      if (strokeOpen) return;
      const st = get();
      if (!st.pixels) return;
      const next = setDurationsRaw(st.frames, st.frames.map((f) => f.id), durationFromFps(fps));
      if (next === st.frames) return;
      pushStep(get, set, next, st.activeFrame, next[st.activeFrame].id, { hasAttemptedEdit: true });
    },

    beginStroke: () => {
      // A stroke never paints under a lifted piece: it is put down first.
      get().settleSelection();
      // Flip hasAttemptedEdit on the FIRST paint-pointer-down. Survives a
      // subsequent cancelStroke (gesture interrupt / pointercancel) so the
      // unsaved-changes confirm fires on dismiss even when iOS unwound the
      // only stroke. Cleared only by loadProject / reset.
      //
      // The redo branch is no longer dropped here: a stroke that is
      // cancelled, or that changes nothing (erasing an empty pixel), keeps
      // Redo (SB-27, the outside audit of Nov 24, 2026). endStroke drops it
      // when the stroke changed pixels.
      strokeOpen = true;
      stripHit = false;
      // Layers L1: a hidden or locked layer takes no drawing. The press is
      // counted when it ends as a stroke, so a press that turns into a
      // two-finger gesture (cancelStroke) says nothing (AUDIT layers-l1 r1
      // LOW-2).
      refusedStroke = drawBlocked(get());
      if (refusedStroke) return;
      if (!get().hasAttemptedEdit) set({ hasAttemptedEdit: true });
    },

    endStroke: () => {
      perfect = null;
      strokeOpen = false;
      if (refusedStroke) { refusedStroke = false; refusal(get, set); }
      if (stripHit) { stripHit = false; set({ equipmentLost: get().equipmentLost + 1, equipmentLostLast: 0 }); }
      const { pixels, historyStack, historyIndex } = get();
      if (!pixels) return;
      // A stroke that left the pixels as they were adds no step and keeps
      // the redo branch (SB-27).
      const current = historyIndex >= 0 ? historyStack[historyIndex] : undefined;
      if (current && sameBytes(current, pixels)) return;
      // A real edit: drop the redo branch, then add the step (on the active
      // frame; the other frames are kept as they are).
      pushPixels(get, set, new Uint8ClampedArray(pixels));
    },

    paintPixel: (x, y, color) => {
      const { pixels, width, height, brushSize } = get();
      if (!pixels) return;
      if (drawBlocked(get())) return;
      const bbox = computeStampBbox(x, y, brushSize, width, height);
      if (!bbox) return; // fully off-canvas — no-op
      const rgba = hexToRgb(color);
      if (!rgba) return; // malformed color — no-op (do NOT silently paint black)
      const next = new Uint8ClampedArray(pixels);
      applyBrushSquare(next, width, height, x, y, brushSize, rgba);
      const m = mirrored(get(), pixels, next, bbox);
      set({ pixels: clipToDrawing(get(), m.next), lastDirtyRect: m.box });
    },

    erasePixel: (x, y) => {
      const { pixels, width, height, brushSize } = get();
      if (!pixels) return;
      if (drawBlocked(get())) return;
      const bbox = computeStampBbox(x, y, brushSize, width, height);
      if (!bbox) return;
      const next = new Uint8ClampedArray(pixels);
      applyBrushSquare(next, width, height, x, y, brushSize, [0, 0, 0, 0]);
      const m = mirrored(get(), pixels, next, bbox);
      set({ pixels: clipToDrawing(get(), m.next), lastDirtyRect: m.box });
    },

    paintLine: (x0, y0, x1, y1, color, opts) => {
      const { pixels, width, height, brushSize } = get();
      if (!pixels) return;
      if (drawBlocked(get())) return;
      const bbox = computeLineBbox(x0, y0, x1, y1, brushSize, width, height);
      if (!bbox) return;
      const rgba = hexToRgb(color);
      if (!rgba) return; // malformed color — no-op
      if (opts?.pixelPerfect && brushSize === 1) {
        const pl = perfectLine(get(), pixels, x0, y0, x1, y1, rgba, bbox);
        set(pl.pixels ? { ...pl, pixels: clipToDrawing(get(), pl.pixels) } : pl);
        return;
      }
      const next = new Uint8ClampedArray(pixels);
      // Bresenham. Both endpoints stamped (idempotent w.r.t. last event's prev).
      const dx = Math.abs(x1 - x0);
      const dy = Math.abs(y1 - y0);
      const sx = x0 < x1 ? 1 : -1;
      const sy = y0 < y1 ? 1 : -1;
      let err = dx - dy;
      let cx = x0;
      let cy = y0;
      while (true) {
        applyBrushSquare(next, width, height, cx, cy, brushSize, rgba);
        if (cx === x1 && cy === y1) break;
        const e2 = 2 * err;
        if (e2 > -dy) { err -= dy; cx += sx; }
        if (e2 < dx) { err += dx; cy += sy; }
      }
      const m = mirrored(get(), pixels, next, bbox);
      set({ pixels: clipToDrawing(get(), m.next), lastDirtyRect: m.box });
    },

    eraseLine: (x0, y0, x1, y1) => {
      const { pixels, width, height, brushSize } = get();
      if (!pixels) return;
      if (drawBlocked(get())) return;
      const bbox = computeLineBbox(x0, y0, x1, y1, brushSize, width, height);
      if (!bbox) return;
      const next = new Uint8ClampedArray(pixels);
      const dx = Math.abs(x1 - x0);
      const dy = Math.abs(y1 - y0);
      const sx = x0 < x1 ? 1 : -1;
      const sy = y0 < y1 ? 1 : -1;
      let err = dx - dy;
      let cx = x0;
      let cy = y0;
      while (true) {
        applyBrushSquare(next, width, height, cx, cy, brushSize, [0, 0, 0, 0]);
        if (cx === x1 && cy === y1) break;
        const e2 = 2 * err;
        if (e2 > -dy) { err -= dy; cx += sx; }
        if (e2 < dx) { err += dx; cy += sy; }
      }
      const m = mirrored(get(), pixels, next, bbox);
      set({ pixels: clipToDrawing(get(), m.next), lastDirtyRect: m.box });
    },

    eyedrop: (x, y) => {
      const st = get();
      const { width, height } = st;
      if (!st.pixels || x < 0 || y < 0 || x >= width || y >= height) return null;
      const idx = (y * width + x) * 4;
      // Layers L1: the pixel as the canvas shows it, every visible layer.
      const f = st.frames[st.activeFrame];
      const [r, g, b, a] = f && st.layers.length > 0
        ? compositePixel(celsOf(f), st.layers, idx, { layer: st.activeLayer, pixels: st.pixels })
        : [st.pixels[idx], st.pixels[idx + 1], st.pixels[idx + 2], st.pixels[idx + 3]];
      // An empty pixel keeps the paint as it is: the Pencil never turns into
      // an eraser (DESIGN 2026-11-25-034). Any other pixel is picked with its
      // opacity, as #rrggbbaa when it is see-through, so the paint writes all
      // four channels as picked (SB-28, the outside audit of Nov 24, 2026).
      if (a === 0) return null;
      const hex = (v: number) => v.toString(16).padStart(2, '0');
      const rgb = `#${hex(r)}${hex(g)}${hex(b)}`;
      return a === 255 ? rgb : `${rgb}${hex(a)}`;
    },

    undo: () => {
      // Undo while a piece is lifted puts it back, as Cancel does: the lift
      // is not in history yet.
      if (get().floating) {
        get().cancelSelection();
        return;
      }
      if (get().selection) set({ selection: null });
      const { historyStack, historyIndex, originalPixels } = get();
      if (historyIndex <= 0) return;
      const newIndex = historyIndex - 1;
      // With frames: restore the document and show the frame the undone
      // step changed (or the one showing before it, for a frame added).
      const docs = get().historyDocs;
      if (docs.length === historyStack.length && docs[newIndex] && docs[historyIndex]) {
        restoreDoc(get, set, newIndex, docs[historyIndex].changed, docs[historyIndex].changedLayer);
        return;
      }
      const restored = new Uint8ClampedArray(historyStack[newIndex]);
      set({
        historyIndex: newIndex,
        revision: get().revision + 1,
        pixels: restored,
        lastDirtyRect: null, // wholesale pixel replacement → full repaint
        // Clear the attempted-edit flag only when the canvas truly equals the
        // loaded baseline. After history overflow (>50 strokes) index 0 is a
        // mid-edit snapshot, not the load — so a bare newIndex===0 check would
        // make an edited canvas read clean and skip the dismiss confirm. Fail
        // toward "dirty" if the baseline is unknown.
        ...(pixelsMatchOriginal(restored, originalPixels) ? { hasAttemptedEdit: false } : {}),
      });
    },

    redo: () => {
      // Nothing to redo while a piece is lifted: the lift is an edit in
      // progress, as a stroke is. The redo branch stays until a change is
      // put down (REV-M1).
      if (get().floating) return;
      if (get().selection) set({ selection: null });
      const { historyStack, historyIndex, originalPixels } = get();
      if (historyIndex >= historyStack.length - 1) return;
      const newIndex = historyIndex + 1;
      const docs = get().historyDocs;
      if (docs.length === historyStack.length && docs[newIndex]) {
        restoreDoc(get, set, newIndex, docs[newIndex].changed, docs[newIndex].changedLayer);
        return;
      }
      const restored = new Uint8ClampedArray(historyStack[newIndex]);
      set({
        historyIndex: newIndex,
        revision: get().revision + 1,
        pixels: restored,
        lastDirtyRect: null, // wholesale pixel replacement → full repaint
        // Same baseline-equality rule as undo (see comment there).
        ...(pixelsMatchOriginal(restored, originalPixels) ? { hasAttemptedEdit: false } : {}),
      });
    },

    revertToOriginal: () => {
      if (strokeOpen) return null;
      get().settleSelection();
      const st0 = get();
      // Layers L1 (DESIGN 2026-12-21-084, AUDIT layers-l1 r1 LOW-12): with
      // layers, the picture as opened, as one step.
      // Layers L3 (AUDIT layers-l3 r1 M2): layersMatch compares equipment
      // drawings and offsets, so a lone equipment layer changed comes here.
      if (st0.pixels && (st0.layers.length > 1 || st0.loadedLayers.length > 1 || !layersMatch(st0.layers, st0.loadedLayers))) {
        return revertLayers(get, set);
      }
      const { originalPixels, pixels } = get();
      if (!originalPixels || !pixels) return null;
      if (originalPixels.length !== pixels.length) return null; // defensive
      // Byte-equal check, early-exit on first diff. Cheap at editor sizes
      // (≤ EDITOR_MAX_PIXELS × 4 bytes = ~4 MB worst case at the total cap).
      let equal = true;
      for (let i = 0; i < originalPixels.length; i++) {
        if (originalPixels[i] !== pixels[i]) { equal = false; break; }
      }
      if (equal) return null; // already at baseline — no-op
      // Truncate any redo branch (same shape as beginStroke), then push the
      // baseline as a new history entry so the revert itself is undoable.
      pushPixels(get, set, new Uint8ClampedArray(originalPixels), {
        pixels: new Uint8ClampedArray(originalPixels),
        lastDirtyRect: null, // wholesale replacement → full repaint
        // Pixels are back at the loaded baseline; drop the attempted-edit flag.
        hasAttemptedEdit: false,
      });
      return null;
    },

    flipHorizontal: () => {
      get().settleSelection();
      const { pixels, width, height, originalPixels } = get();
      if (!pixels || width <= 0 || height <= 0) return;
      // Layers L3 (AUDIT layers-l3 r1 H1): on an equipment layer the whole
      // drawing flips, so every frame shows it flipped.
      const e = eqActive(get());
      if (e) {
        if (refusal(get, set)) return;
        commitDrawing(get, set, flipPixelsHorizontal(e.eq.drawing, width, height));
        return;
      }
      const flipped = flipPixelsHorizontal(pixels, width, height);
      // Symmetric image: nothing changed, so no history entry.
      if (pixelsMatchOriginal(flipped, pixels)) return;
      // Same shape as revertToOriginal: drop any redo branch, push, cap.
      pushPixels(get, set, new Uint8ClampedArray(flipped), {
        pixels: flipped,
        lastDirtyRect: null, // wholesale replacement, full repaint
        // Same baseline rule as undo: clean only on a byte match to the load.
        hasAttemptedEdit: !pixelsMatchOriginal(flipped, originalPixels),
      });
    },

    replacePlan: ({ from, tolerance, scope }) => {
      const st = get();
      if (!st.pixels || st.width <= 0 || st.height <= 0) return { mask: null, pixels: 0, frames: 0 };
      const frames = st.getFrames();
      const within = scope === 'selection' ? st.selection : null;
      // As Replace: Selection with no selection has nothing to change.
      if (scope === 'selection' && !within) return { mask: null, pixels: 0, frames: 0 };
      // Layers L3 (H1): on an equipment layer, the one drawing counts once;
      // the frames are those where a matched pixel shows. The mask shows
      // this frame's matches.
      const e = eqActive(st);
      if (e) {
        const d = replaceMask(e.eq.drawing, st.width, st.height, from, tolerance, within ? maskIntoDrawing(within, st.width, st.height, e.off) : null);
        const shown = replaceMask(st.pixels, st.width, st.height, from, tolerance, within);
        return { mask: shown.mask, pixels: d.count, frames: d.count > 0 ? framesShowing(d.mask, e.eq, frames.map((f) => f.id), st.width, st.height) : 0 };
      }
      let pixels = 0, touched = 0, mask: Uint8Array | null = null;
      frames.forEach((f, i) => {
        if (scope !== 'all' && i !== st.activeFrame) return;
        const m = replaceMask(f.pixels, st.width, st.height, from, tolerance, within);
        if (i === st.activeFrame) mask = m.mask;
        pixels += m.count;
        if (m.count > 0) touched++;
      });
      if (frames.length === 0) {
        const m = replaceMask(st.pixels, st.width, st.height, from, tolerance, within);
        mask = m.mask;
        pixels = m.count;
        touched = m.count > 0 ? 1 : 0;
      }
      return { mask, pixels, frames: touched };
    },

    replaceColor: ({ from, to, tolerance, scope }) => {
      if (strokeOpen) return { pixels: 0, frames: 0 };
      // A lifted piece goes down first (its selection ends with it, so a
      // 'selection' scope then has nothing to look at).
      if (get().floating) get().putDownSelection();
      const st = get();
      if (!st.pixels || st.width <= 0 || st.height <= 0) return { pixels: 0, frames: 0 };
      const within = scope === 'selection' ? st.selection : null;
      if (scope === 'selection' && !within) return { pixels: 0, frames: 0 };
      if (refusal(get, set)) return { pixels: 0, frames: 0 };
      // Layers L3 (AUDIT layers-l3 r1 H1): on an equipment layer, the whole
      // drawing, counted once, whatever the scope.
      const e = eqActive(st);
      if (e) {
        const m = replaceMask(e.eq.drawing, st.width, st.height, from, tolerance, within ? maskIntoDrawing(within, st.width, st.height, e.off) : null);
        if (m.count === 0) return { pixels: 0, frames: 0 };
        commitDrawing(get, set, applyReplace(e.eq.drawing, m.mask, to));
        return { pixels: m.count, frames: framesShowing(m.mask, e.eq, st.frames.map((f) => f.id), st.width, st.height) };
      }
      if (st.frames.length === 0) {
        const m = replaceMask(st.pixels, st.width, st.height, from, tolerance, within);
        if (m.count === 0) return { pixels: 0, frames: 0 };
        const next = applyReplace(st.pixels, m.mask, to);
        pushPixels(get, set, new Uint8ClampedArray(next), { pixels: next, lastDirtyRect: null, hasAttemptedEdit: true });
        return { pixels: m.count, frames: 1 };
      }
      const live = st.getFrames();
      let pixels = 0, touched = 0;
      const next = live.map((f, i) => {
        if (scope !== 'all' && i !== st.activeFrame) return st.frames[i];
        const m = replaceMask(f.pixels, st.width, st.height, from, tolerance, within);
        if (m.count === 0) return st.frames[i];
        pixels += m.count;
        touched++;
        return withActiveCel(f, st.activeLayer, applyReplace(f.pixels, m.mask, to));
      });
      if (pixels === 0) return { pixels: 0, frames: 0 };
      const a = st.activeFrame;
      const activeChanged = next[a] !== st.frames[a];
      // Undo shows the frame that was showing (the step's frame).
      pushStep(get, set, next, a, next[a].id, {
        ...(activeChanged ? { pixels: new Uint8ClampedArray(next[a].pixels) } : {}),
        lastDirtyRect: null,
        hasAttemptedEdit: true,
      });
      return { pixels, frames: touched };
    },

    remapElsewhere: (scope) => {
      const st = get();
      const live = st.getFrames();
      if (!st.pixels || live.length === 0) return null;
      // An equipment layer's colors are its drawing's (H1).
      const e = eqActive(st);
      if (e && e.eq.drawing.some((v, i) => (i & 3) === 3 && v > 0)) return null;
      return remapElsewhereOf(remapIndices(st, scope).map((i) => live[i]), st.layers, st.activeLayer);
    },

    remapColorsIn: (scope) => {
      const st = get();
      if (!st.pixels || st.width <= 0 || st.height <= 0) return [];
      const live = st.getFrames();
      if (live.length === 0) return colorsIn([st.pixels]);
      // Layers L3 (H1): an equipment layer's colors are its drawing's.
      const e = eqActive(st);
      if (e) return colorsIn([e.eq.drawing]);
      return colorsIn(remapIndices(st, scope).map((i) => live[i].pixels));
    },

    remapColorsInLayer: (scope, k) => {
      const st = get();
      if (k === st.activeLayer) return st.remapColorsIn(scope);
      const l = st.layers[k];
      if (!l || !st.pixels || st.width <= 0 || st.height <= 0) return [];
      // An equipment layer's colors are its drawing's, as for the layer drawn on.
      if (l.role === 'equipment' && l.equipment) return colorsIn([l.equipment.drawing]);
      const live = st.getFrames();
      return colorsIn(remapIndices(st, scope).flatMap((i) => (live[i]?.cels?.[k] ? [live[i].cels![k]] : [])));
    },

    remapPlan: ({ mapping, scope }) => {
      const st = get();
      const previews = new Map<string, Uint8ClampedArray>();
      if (!st.pixels || st.width <= 0 || st.height <= 0) return { pixels: 0, frames: 0, previews };
      const live = st.getFrames();
      // Layers L3 (H1): on an equipment layer, the drawing once; each frame
      // in scope previews it at its offset.
      const e = eqActive(st);
      if (e && live.length > 0) {
        const r = applyMapping(e.eq.drawing, mapping);
        if (r.changed === 0) return { pixels: 0, frames: 0, previews };
        const ids = live.map((f) => f.id);
        for (const i of remapIndices(st, scope)) {
          const f = live[i];
          previews.set(f.id, i === st.activeFrame && e.off.x === 0 && e.off.y === 0 ? r.out : shiftDrawing(r.out, st.width, st.height, offsetOf(e.eq, f.id)));
        }
        return { pixels: r.changed, frames: framesShowing(changedMask(e.eq.drawing, r.out), e.eq, ids, st.width, st.height), previews };
      }
      const list = live.length > 0 ? remapIndices(st, scope).map((i) => live[i]) : [{ id: '', pixels: st.pixels }];
      let pixels = 0;
      for (const f of list) {
        const r = applyMapping(f.pixels, mapping);
        if (r.changed === 0) continue;
        previews.set(f.id, r.out);
        pixels += r.changed;
      }
      return { pixels, frames: previews.size, previews };
    },

    remapColors: ({ mapping, scope }) => {
      if (strokeOpen) return { pixels: 0, frames: 0 };
      // A lifted piece goes down first, so the remap sees it in place.
      if (get().floating) get().putDownSelection();
      const st = get();
      if (!st.pixels || st.width <= 0 || st.height <= 0) return { pixels: 0, frames: 0 };
      if (refusal(get, set)) return { pixels: 0, frames: 0 };
      // Layers L3 (AUDIT layers-l3 r1 H1): on an equipment layer, the whole
      // drawing, counted once, whatever the scope.
      const e = eqActive(st);
      if (e) {
        const r = applyMapping(e.eq.drawing, mapping);
        if (r.changed === 0) return { pixels: 0, frames: 0 };
        const frames = framesShowing(changedMask(e.eq.drawing, r.out), e.eq, st.frames.map((f) => f.id), st.width, st.height);
        commitDrawing(get, set, r.out);
        return { pixels: r.changed, frames };
      }
      if (st.frames.length === 0) {
        const r = applyMapping(st.pixels, mapping);
        if (r.changed === 0) return { pixels: 0, frames: 0 };
        pushPixels(get, set, new Uint8ClampedArray(r.out), { pixels: r.out, lastDirtyRect: null, hasAttemptedEdit: true });
        return { pixels: r.changed, frames: 1 };
      }
      const live = st.getFrames();
      const at = remapIndices(st, scope);
      const done = at.map((i) => ({ i, ...applyMapping(live[i].pixels, mapping) }));
      const pixels = done.reduce((n, d) => n + d.changed, 0);
      if (pixels === 0) return { pixels: 0, frames: 0 };
      const touched = done.filter((d) => d.changed > 0).length;
      const byIndex = new Map(done.map((d) => [d.i, d]));
      const next = live.map((f, i) => {
        const d = byIndex.get(i);
        return d && d.changed > 0 ? withActiveCel(f, st.activeLayer, d.out) : st.frames[i];
      });
      const a = st.activeFrame;
      const activeChanged = next[a] !== st.frames[a];
      // Undo shows the frame that was showing (the step's frame).
      pushStep(get, set, next, a, next[a].id, {
        ...(activeChanged ? { pixels: new Uint8ClampedArray(next[a].pixels) } : {}),
        lastDirtyRect: null,
        hasAttemptedEdit: true,
      });
      return { pixels, frames: touched };
    },

    remapCopies: ({ mapping, scope }) => {
      const st = get();
      const live = st.getFrames();
      if (!st.pixels || st.width <= 0 || st.height <= 0 || live.length === 0) return { copies: [], pixels: 0, frames: 0 };
      // What Apply would give: every frame, in order, the ones in scope
      // remapped; each a buffer of its own.
      const inScope = new Set(remapIndices(st, scope));
      const done = live.map((f, i) => (inScope.has(i) ? { f, ...applyMapping(f.pixels, mapping) } : { f, out: new Uint8ClampedArray(f.pixels), changed: 0 }));
      const pixels = done.reduce((n, d) => n + d.changed, 0);
      if (pixels === 0) return { copies: [], pixels: 0, frames: 0 };
      const frames = done.filter((d) => d.changed > 0).length;
      // Layers L1: a copy is one picture, the frame as shown with the layer
      // drawn on remapped (each a buffer of its own).
      // Layers L2: a lone reference layer is never written (AUDIT layers-l2
      // r1 H1); the composite leaves it out.
      const one = st.layers.length <= 1 && (st.layers[0]?.visible ?? true) && !isReference(st.layers[0]);
      const picture = (d: (typeof done)[number]) => (one ? d.out : new Uint8ClampedArray(frameImage(d.f, st.layers, st.width, st.height, { layer: st.activeLayer, pixels: d.out })));
      return { copies: done.map((d) => ({ sourceId: d.f.id, durationMs: d.f.durationMs, pixels: picture(d) })), pixels, frames };
    },

    scanLeftover: () => leftoverScan(get()),

    scanLeftoverInSlices: async (stopped) => {
      const st = get();
      const at = st.pixels;
      return leftoverScanInSlices(st, () => stopped() || get().pixels !== at);
    },

    cleanResidueInSlices: async () => {
      get().settleSelection();
      if (refusal(get, set)) return { ...emptySheetDone() };
      const st = get();
      const e = eqActive(st);
      if (e) {
        // Layers L3 (H1): on an equipment layer, the whole drawing, as before.
        const target = e.eq.drawing;
        const changed = () => {
          const en = eqActive(get());
          return !en || en.eq.drawing !== target;
        };
        const scan = await leftoverScanInSlices({ ...st, pixels: e.eq.drawing }, changed);
        // The change is a piece of its own.
        if (scan) await turnIfDue();
        if (!scan || changed() || refusal(get, set)) return null;
        const before = get().historyStack;
        const done = await applyCleanScanInSlices(get, set, scan, true, changed);
        if (!done) return null;
        const n = done.cleared + done.despilled + done.filled;
        const sheet: SheetCleanDone = { ...emptySheetDone(), ...done, asked: 0, pixels: n, frames: n > 0 ? 1 : 0 };
        // The drawing's Clean marks nothing; it can still be undone from its line.
        const took = n > 0 && get().historyStack !== before;
        if (took) set({ lastClean: { done: sheet, byFrame: new Map(), first: tagStep(get, set), second: null, took, more: null } });
        return sheet;
      }
      // Every frame in one go (DESIGN's ticket leftover-on-open, sections 3,
      // 7 and 8): pink, the key colors, a white ring and white patches.
      const live = st.getFrames();
      const one = live.length === 0;
      const pics = one ? (st.pixels ? [st.pixels] : []) : live.map((f) => f.pixels);
      if (pics.length === 0) return { ...emptySheetDone() };
      const at = st.historyIndex, atEntry = st.historyStack[at], atPixels = st.pixels;
      const changed = () => {
        const now = get();
        return now.historyIndex !== at || now.historyStack[at] !== atEntry || now.pixels !== atPixels;
      };
      const r = await cleanSheetInSlices(pics, st.width, st.height, turnIfDue, changed);
      // The change is a piece of its own.
      if (r) await turnIfDue();
      if (!r || changed() || refusal(get, set)) return null;
      return commitSheetClean(get, set, r, one ? null : live);
    },

    cleanResidue: () => {
      get().settleSelection();
      if (refusal(get, set)) return { cleared: 0, despilled: 0, filled: 0, asked: 0, colors: 0, left: [] };
      // Layers L3 (H1): on an equipment layer, the whole drawing.
      const e = eqActive(get());
      const scan = e ? leftoverScan({ ...get(), pixels: e.eq.drawing }) : leftoverScan(get());
      return applyCleanScan(get, set, scan, !!e);
    },

    cleanMarked: () => {
      get().settleSelection();
      if (refusal(get, set)) return { pixels: 0, frames: 0 };
      const st = get();
      const live = cleanLive(st);
      // Only from the Clean's own step: once pressed, the marks are taken.
      if (!live || live.second || live.clean.byFrame.size === 0) return { pixels: 0, frames: 0 };
      const c = live.clean;
      const frs = st.getFrames();
      let pixels = 0, frames = 0;
      if (frs.length === 0) {
        const m = c.byFrame.get('');
        const r = m && st.pixels ? cleanMarkedPixels(st.pixels, m.idx, m.rgba) : null;
        if (!r || !r.out) return { pixels: 0, frames: 0 };
        pushPixels(get, set, new Uint8ClampedArray(r.out), { pixels: r.out, lastDirtyRect: null, hasAttemptedEdit: true });
        pixels = r.n;
        frames = 1;
      } else {
        const next = frs.map((f, i) => {
          const m = c.byFrame.get(f.id);
          const r = m ? cleanMarkedPixels(f.pixels, m.idx, m.rgba) : null;
          if (!r || !r.out) return st.frames[i];
          pixels += r.n;
          frames++;
          return withActiveCel(f, st.activeLayer, r.out);
        });
        if (pixels === 0) return { pixels: 0, frames: 0 };
        const a = st.activeFrame;
        const activeChanged = next[a] !== st.frames[a];
        // Its own step: one Undo brings back only this press (section 8.3).
        pushStep(get, set, next, a, next[a].id, {
          ...(activeChanged ? { pixels: new Uint8ClampedArray(next[a].pixels) } : {}),
          lastDirtyRect: null,
          hasAttemptedEdit: true,
        });
      }
      if (get().historyStack === st.historyStack) return { pixels: 0, frames: 0 };
      const more = { pixels, frames };
      set({ lastClean: { ...c, second: tagStep(get, set), more } });
      return more;
    },

    liveClean: () => cleanLive(get()),

    cleanAsOpened: (rec, ids) => {
      get().settleSelection();
      if (refusal(get, set) || eqActive(get())) return null;
      return commitAsOpened(get, set, rec, ids);
    },

    takeMarks: (marks) => {
      const st = get();
      const live = st.getFrames();
      const pics = live.length > 0 ? live.map((f) => ({ id: f.id, px: f.pixels })) : st.pixels ? [{ id: '', px: st.pixels }] : [];
      const N = st.width * st.height;
      const byFrame = new Map<string, FrameMarks>();
      const markedFrames: number[] = [];
      let marked = 0;
      for (const m of marks) {
        const f = pics[m.frame];
        if (!f || byFrame.has(f.id)) continue;
        const idx = Int32Array.from(m.idx).filter((p) => p >= 0 && p < N && f.px[p * 4 + 3] !== 0);
        if (idx.length === 0) continue;
        byFrame.set(f.id, { idx, rgba: Uint32Array.from(idx, (p) => rgbaAt(f.px, p)), white: 0 });
        markedFrames.push(m.frame + 1);
        marked += idx.length;
      }
      if (marked === 0 || st.historyIndex < 0) return 0;
      markedFrames.sort((a, b) => a - b);
      const done: SheetCleanDone = { ...emptySheetDone(), asked: marked, marked, markedFrames };
      set({ lastClean: { done, byFrame, first: tagStep(get, set), second: null, took: false, more: null } });
      return marked;
    },

    scanCleanInSlices: async (stopped) => {
      const st = get();
      const live = st.getFrames();
      const one = live.length === 0;
      const pics = one ? (st.pixels ? [st.pixels] : []) : live.map((f) => f.pixels);
      if (pics.length === 0) return null;
      const at = one ? 0 : st.activeFrame;
      const atPixels = st.pixels, atFrames = st.frames;
      const changed = () => stopped() || get().pixels !== atPixels || get().frames !== atFrames;
      const r = await cleanSheetInSlices(pics, st.width, st.height, turnIfDue, changed, { only: at });
      if (!r || changed()) return null;
      const f = r.frames[at];
      return { width: st.width, height: st.height, scan: f.scan ?? null, white: f.whiteTaken ?? new Uint8Array(st.width * st.height), marked: f.marked };
    },

    magicPlan: (mask, opts = {}) => {
      const st = get();
      const { pixels, width, height } = st;
      if (!pixels || width <= 0 || height <= 0 || mask.length !== width * height) return null;
      // The key colors Clean would leave as art in this frame (DESIGN
      // 2026-12-02-075): their closed patches are offered, not filled.
      const left = leftoverScan(st)?.left ?? [];
      const artKeys = new Set(left.map((k) => KEY_NAMES.indexOf(k)));
      return planMagicFix(pixels, width, height, mask, { artPixel: leftoverArtPixel(st), fillGaps: opts.fillGaps, artKeys, fixArt: opts.fixArt });
    },

    magicFix: (mask, opts = {}) => {
      get().settleSelection();
      if (refusal(get, set)) return { removed: 0, filled: 0 };
      const plan = get().magicPlan(mask, opts);
      const { pixels } = get();
      if (!pixels || !plan || plan.removed + plan.filled === 0) return { removed: 0, filled: 0 };
      const fixed = new Uint8ClampedArray(pixels);
      applyMagicFix(fixed, plan);
      get().commitWhole(fixed);
      return { removed: plan.removed, filled: plan.filled };
    },

    cleanOutline: () => {
      get().settleSelection();
      if (refusal(get, set)) return 0;
      const { pixels, width, height } = get();
      if (!pixels || width <= 0 || height <= 0) return 0;
      // Layers L3 (H1): on an equipment layer, the whole drawing.
      const e = eqActive(get());
      if (e) {
        const cleanedD = new Uint8ClampedArray(e.eq.drawing);
        const nd = cleanOutlinePixels(cleanedD, width, height);
        if (nd > 0) commitDrawing(get, set, cleanedD);
        return nd;
      }
      const cleaned = new Uint8ClampedArray(pixels);
      const n = cleanOutlinePixels(cleaned, width, height);
      if (n === 0) return 0;
      get().commitWhole(cleaned);
      return n;
    },

    eraseArea: (x, y, tolerance) => {
      get().settleSelection();
      if (refusal(get, set)) return 0;
      const { pixels, width, height } = get();
      if (!pixels || width <= 0 || height <= 0) return 0;
      // Layers L3 (H1, M1): on an equipment layer the region is the
      // drawing's, found from the drawing's own pixel under the press; a
      // press where the drawing does not reach changes nothing and says so.
      const e = eqActive(get());
      if (e) {
        if (refuseOffDrawing(get, set, x, y)) return 0;
        const rd = floodRegion(e.eq.drawing, width, height, x - e.off.x, y - e.off.y, tolerance);
        if (rd.count === 0) return 0;
        const erasedD = new Uint8ClampedArray(e.eq.drawing);
        eraseRegion(erasedD, rd.mask);
        commitDrawing(get, set, erasedD);
        return rd.count;
      }
      const { mask, count } = floodRegion(pixels, width, height, x, y, tolerance);
      if (count === 0) return 0;
      const erased = new Uint8ClampedArray(pixels);
      eraseRegion(erased, mask);
      get().commitWhole(erased);
      return count;
    },

    eraseAreaPlan: (x, y, tolerance, leftOut = []) => {
      const st = get();
      // A layer that refuses the press (locked, hidden, reference) has no
      // plan: the strip stays plain (REV-EF-M2).
      if (!st.pixels || st.width <= 0 || st.height <= 0 || st.frames.length === 0 || eqActive(st) || blockedReason(st.layers[st.activeLayer])) return null;
      const live = st.getFrames();
      const out = new Set(leftOut);
      return planEveryFrame(live.map((f) => f.pixels), st.width, st.height, st.activeFrame, x, y, tolerance, new Set(live.flatMap((f, i) => (out.has(f.id) ? [i] : []))));
    },

    eraseAreaEveryFrame: (x, y, tolerance, leftOut = []) => {
      get().settleSelection();
      // The layer's own refusal says why, and the caller leaves that line
      // up (REV-EF-M2).
      if (refusal(get, set)) return { pixels: 0, frames: 0, plan: null, refused: true };
      const first = get();
      // A single picture, or an equipment layer (one drawing on every
      // frame): Erase area is the whole of it, with its own refusals.
      if (first.frames.length === 0 || eqActive(first)) {
        if (refuseOffDrawing(get, set, x, y)) return { pixels: 0, frames: 0, plan: null, refused: true };
        const n = get().eraseArea(x, y, tolerance);
        return { pixels: n, frames: n > 0 ? 1 : 0, plan: null, equipment: !!eqActive(first) };
      }
      const plan = get().eraseAreaPlan(x, y, tolerance, leftOut);
      if (!plan || plan.total.pixels === 0) return { pixels: 0, frames: 0, plan };
      const st = get();
      const live = st.getFrames();
      const erased = applyEveryFrame(live.map((f) => f.pixels), plan);
      const next = live.map((f, i) => (erased[i] === f.pixels ? st.frames[i] : withActiveCel(f, st.activeLayer, erased[i])));
      const a = st.activeFrame;
      const activeChanged = next[a] !== st.frames[a];
      // One step for every frame; Undo shows the frame that was showing.
      pushStep(get, set, next, a, next[a].id, {
        ...(activeChanged ? { pixels: new Uint8ClampedArray(next[a].pixels) } : {}),
        lastDirtyRect: null,
        hasAttemptedEdit: true,
      });
      return { pixels: plan.total.pixels, frames: plan.total.frames, plan };
    },

    commitWhole: (next) => {
      // Callers settle first (a lifted piece's Done is its own step); this
      // is the backstop, and a selection never outlives a whole change.
      get().settleSelection();
      const { originalPixels } = get();
      // Same shape as cleanResidue: drop any redo branch, push, cap.
      pushPixels(get, set, new Uint8ClampedArray(next), {
        pixels: next,
        lastDirtyRect: null, // wholesale replacement, full repaint
        hasAttemptedEdit: !pixelsMatchOriginal(next, originalPixels),
      });
    },

    cancelStroke: () => {
      strokeOpen = false;
      refusedStroke = false;
      const { historyStack, historyIndex, pixels } = get();
      if (!pixels) return;
      if (historyIndex < 0 || historyIndex >= historyStack.length) return;
      set({
        pixels: new Uint8ClampedArray(historyStack[historyIndex]),
        lastDirtyRect: null, // wholesale replacement → full repaint
      });
    },

    fillAt: (x, y, color, opts) => {
      get().settleSelection();
      if (refusal(get, set)) return 0;
      const { pixels, width, height } = get();
      if (!pixels || width <= 0 || height <= 0) return 0;
      const rgba = hexToRgb(color);
      if (!rgba) return 0;
      // Layers L3 (AUDIT layers-l3 r1 H1, M1): on an equipment layer Fill
      // floods the drawing from its own pixel under the press, past this
      // frame's edge too; Mirror adds what it mirrors on the canvas.
      const e = eqActive(get());
      if (e) {
        if (refuseOffDrawing(get, set, x, y)) return 0;
        const rd = fillPixels(e.eq.drawing, width, height, x - e.off.x, y - e.off.y, rgba, opts);
        if (!rd) return 0;
        let nextD = rd.next;
        let lostM = 0;
        if (get().mirror) {
          const cel = shiftDrawing(e.eq.drawing, width, height, e.off);
          const mm = mirrored(get(), cel, shiftDrawing(rd.next, width, height, e.off), null);
          lostM = lostOffDrawing(mm.next, width, height, e.off);
          nextD = unshiftInto(rd.next, mm.next, width, height, e.off);
        }
        const nChanged = changedMask(e.eq.drawing, nextD).reduce((n, v) => n + v, 0);
        commitDrawing(get, set, nextD);
        if (lostM > 0) set({ equipmentLost: get().equipmentLost + 1, equipmentLostLast: lostM });
        return nChanged;
      }
      const r = fillPixels(pixels, width, height, x, y, rgba, opts);
      if (!r) return 0;
      const m = mirrored(get(), pixels, r.next, r.box);
      let changed = 0;
      for (let p = 0; p < width * height; p++) {
        const i = p * 4;
        if (pixels[i] !== m.next[i] || pixels[i + 1] !== m.next[i + 1] || pixels[i + 2] !== m.next[i + 2] || pixels[i + 3] !== m.next[i + 3]) changed++;
      }
      get().commitWhole(m.next);
      return changed;
    },

    previewShape: (kind, x0, y0, x1, y1, color, opts) => {
      const { historyStack, historyIndex, width, height, brushSize, pixels } = get();
      const base = historyIndex >= 0 ? historyStack[historyIndex] : undefined;
      if (!base || !pixels || drawBlocked(get())) return;
      const rgba = hexToRgb(color);
      if (!rgba) return;
      const next = new Uint8ClampedArray(base);
      const cells = kind === 'line' ? linePoints(x0, y0, x1, y1) : rectPoints(x0, y0, x1, y1, opts.filled);
      for (const [cx, cy] of cells) applyBrushSquare(next, width, height, cx, cy, brushSize, rgba);
      const m = mirrored(get(), base, next, null);
      // The last preview and this one both repaint: only the pixels that
      // differ from what is on screen, so the canvas lays down that
      // rectangle and not every layer (AUDIT layers-l1 r1 LOW-14).
      clipToDrawing(get(), m.next);
      const box = diffRect(pixels, m.next, width, height);
      if (!box) return;
      set({ pixels: m.next, lastDirtyRect: box });
    },

    setMirror: (on) => set({ mirror: on }),
    setMirrorHorizontal: (on) => set({ mirrorHorizontal: on }),

    setSelectMode: (mode) => set({ selectMode: mode }),

    setSelection: (mask) => {
      if (get().floating) get().putDownSelection();
      const { width, height } = get();
      const ok = mask !== null && mask.length === width * height && maskCount(mask) > 0;
      set({ selection: ok ? mask : null });
    },

    liftSelection: (copy) => {
      const { floating, selection, pixels, width, height, hasAttemptedEdit } = get();
      if (floating) return true;
      if (!selection || !pixels) return false;
      if (refusal(get, set)) return false;
      const cut = extractPiece(pixels, width, height, selection);
      if (!cut) return false;
      // The lift opens a stroke, as beginStroke does: the session counts as
      // edited even if it is cancelled, and history is left alone. A lift
      // that ends with the picture as it was (Cancel, Undo while lifted, a
      // turn and turn back) keeps Redo; Done or Delete that changed pixels
      // ends the redo branch through endStroke (SB-27; REV-M1, REV
      // 2026-11-30-091).
      const piece: FloatingPiece = {
        pixels: cut.pixels,
        mask: cut.mask,
        w: cut.w,
        h: cut.h,
        base: copy ? new Uint8ClampedArray(pixels) : clearMasked(pixels, selection),
        cx2: 2 * cut.x + cut.w,
        cy2: 2 * cut.y + cut.h,
        x: cut.x,
        y: cut.y,
        copy,
        from: selection,
      };
      const { next, dirty } = relayPiece(piece.base, width, height, null, piece);
      set({
        ...(hasAttemptedEdit ? {} : { hasAttemptedEdit: true }),
        floating: piece,
        selection: null,
        pixels: next,
        lastDirtyRect: dirty,
      });
      return true;
    },

    moveFloatingBy: (dx, dy) => {
      const f = get().floating;
      if (!f) return;
      get().moveFloatingTo(f.x + dx, f.y + dy);
    },

    moveFloatingTo: (x, y) => {
      const { floating: f, pixels, width, height } = get();
      if (!f || !pixels) return;
      const nx = clampOffset(Math.round(x), f.w, width);
      const ny = clampOffset(Math.round(y), f.h, height);
      if (nx === f.x && ny === f.y) return;
      const moved: FloatingPiece = { ...f, x: nx, y: ny, cx2: f.cx2 + 2 * (nx - f.x), cy2: f.cy2 + 2 * (ny - f.y) };
      const { next, dirty } = relayPiece(pixels, width, height, f, moved);
      set({ floating: moved, pixels: next, lastDirtyRect: dirty });
    },

    transformSelection: (kind) => {
      if (!get().floating && !get().liftSelection(false)) return;
      const { floating: f, pixels, width, height } = get();
      if (!f || !pixels) return;
      const p = kind === 'flipH' ? flipPiece(f, 'h') : kind === 'flipV' ? flipPiece(f, 'v') : turnPiece(f, kind);
      const at = piecePosition(f.cx2, f.cy2, p.w, p.h);
      // Kept over the picture, as a move is (AUDIT, editor-select r1, L1):
      // the centre moves by what the clamp moved, so later turns follow it.
      const x = clampOffset(at.x, p.w, width);
      const y = clampOffset(at.y, p.h, height);
      const turned: FloatingPiece = { ...f, ...p, x, y, cx2: f.cx2 + 2 * (x - at.x), cy2: f.cy2 + 2 * (y - at.y) };
      const { next, dirty } = relayPiece(pixels, width, height, f, turned);
      set({ floating: turned, pixels: next, lastDirtyRect: dirty });
    },

    putDownSelection: () => {
      const { floating: f, pixels, width, height, historyStack, historyIndex } = get();
      if (!f || !pixels) {
        if (get().selection) set({ selection: null });
        return { moved: 0, cutOff: 0, changed: false };
      }
      // pixels already hold the piece where it sits, cut at the edges.
      const probe = new Uint8ClampedArray(f.base);
      const { shown, outside } = placePiece(probe, width, height, f, f.x, f.y);
      const before = historyStack[historyIndex];
      const changed = !before || !sameBytes(pixels, before);
      // Layers L3 (AUDIT layers-l3 r1 M1, DESIGN 2026-12-22-075): on an
      // equipment layer, what lands where the drawing does not reach is cut
      // and not counted as moved; when all of it does, nothing moves: the
      // piece goes back and there is no step.
      const e = eqActive(get());
      const lost = e ? lostOffDrawing(pixels, width, height, e.off) : 0;
      if (lost > 0 && lost >= shown) {
        set({ floating: null, selection: null, ...(before ? { pixels: new Uint8ClampedArray(before), lastDirtyRect: null } : {}) });
        return { moved: 0, cutOff: outside, changed: false, offDrawing: lost };
      }
      set({ floating: null, selection: null });
      // The put-down says its own line for what fell outside.
      if (changed) { quietLost = true; try { get().endStroke(); } finally { quietLost = false; } }
      return { moved: changed ? shown - lost : 0, cutOff: outside, changed, ...(lost > 0 ? { offDrawing: lost } : {}) };
    },

    cancelSelection: () => {
      const { floating: f, historyStack, historyIndex, pixels } = get();
      if (!f) {
        if (get().selection) set({ selection: null });
        return;
      }
      const before = historyStack[historyIndex];
      set({
        floating: null,
        selection: f.from,
        ...(before && pixels ? { pixels: new Uint8ClampedArray(before), lastDirtyRect: null } : {}),
      });
    },

    deleteSelection: () => {
      const { floating: f, selection, pixels, historyStack, historyIndex } = get();
      if (!pixels) return 0;
      if (f) {
        // The lifted piece is dropped; what it was cut from stays cut.
        const before = historyStack[historyIndex];
        const gone = f.copy ? 0 : visibleCount(f);
        set({ floating: null, selection: null, pixels: new Uint8ClampedArray(f.base), lastDirtyRect: null });
        if (before && !sameBytes(f.base, before)) get().endStroke();
        return gone;
      }
      if (!selection) return 0;
      if (refusal(get, set)) return 0;
      // Layers L3 (AUDIT layers-l3 r1 H1): on an equipment layer, everything
      // selected (Select all) clears the whole drawing.
      const e = eqActive(get());
      if (e && maskCount(selection) === selection.length) {
        let goneD = 0;
        for (let p = 3; p < e.eq.drawing.length; p += 4) if (e.eq.drawing[p] > 0) goneD++;
        set({ selection: null });
        if (goneD === 0) return 0;
        commitDrawing(get, set, new Uint8ClampedArray(e.eq.drawing.length));
        return goneD;
      }
      let gone = 0;
      for (let p = 0; p < selection.length; p++) if (selection[p] && pixels[p * 4 + 3] > 0) gone++;
      set({ selection: null });
      if (gone === 0) return 0;
      get().commitWhole(clearMasked(pixels, selection));
      return gone;
    },

    settleSelection: () => {
      if (get().floating) get().putDownSelection();
      else if (get().selection) set({ selection: null });
    },

    setActiveTool: (tool) => {
      // Another tool puts a lifted piece down and ends the selection.
      if (tool !== 'select') get().settleSelection();
      const was = get().activeTool;
      if (tool === 'eyedropper' && was !== 'eyedropper') set({ activeTool: tool, toolBeforeEyedropper: was });
      else set({ activeTool: tool });
    },
    pickColor: (hex) => {
      // HQ 2026-12-16-043: a pick no longer always hands over to Pencil.
      // With the eyedropper in hand the pick is for the tool it came from.
      const { activeTool, toolBeforeEyedropper } = get();
      const next = toolAfterPick(activeTool === 'eyedropper' ? toolBeforeEyedropper : activeTool);
      set({ foregroundColor: hex });
      if (next !== activeTool) get().setActiveTool(next);
    },
    setForegroundColor: (color) => set({ foregroundColor: color }),
    setBrushSize: (size) => set({ brushSize: size }),

    reset: () =>
      set({
        projectId: null,
        projectName: 'Untitled project',
        source: null,
        pixels: null,
        frameId: null,
        width: 0,
        height: 0,
        historyStack: [],
        historyIndex: -1,
        lastClean: null,
        frames: [],
        activeFrame: 0,
        selectedFrameIds: [],
        historyDocs: [],
        loadedFrames: [],
        layers: [],
        activeLayer: 0,
        tags: [],
        asepriteFile: null,
        loadedLayers: [],
        revision: get().revision + 1,
        originalPixels: null,
        hasAttemptedEdit: false,
        activeTool: 'pencil',
        toolBeforeEyedropper: 'pencil',
        foregroundColor: '#d4871c',
        brushSize: 1,
        lastDirtyRect: null,
        selectMode: 'rect',
        selection: null,
        floating: null,
        mirror: false,
        mirrorHorizontal: false,
      }),
  }))
);

// Derived selectors — pass to useEditorStore(selector) to subscribe.
// Dirty = committed history past initial OR user has attempted a paint (even
// if iOS cancelled the stroke before endStroke could commit). Keeps the
// unsaved-changes confirm from being silently bypassed on dismiss.
export const selectIsDirty = (s: PixelEditorState) =>
  s.historyIndex > 0 || s.hasAttemptedEdit;
/** True when the editor's pixels differ from the image it loaded: whether a
 *  Save has anything to write. The history index cannot answer that: after
 *  more than MAX_HISTORY steps, Undo back to the oldest kept step leaves the
 *  index at 0 with the edits still on the canvas, and a Save that trusted
 *  the index wrote nothing (BUILD-2, Nov 11). An unknown baseline counts as
 *  changed, so a Save never drops work. */
export const selectHasPixelChanges = (s: PixelEditorState) =>
  s.pixels !== null && (
    s.frames.length > 1 || s.loadedFrames.length > 1 || s.layers.length > 1 || s.loadedLayers.length > 1 || !layersMatch(s.layers, s.loadedLayers)
      // Frames and layers: any frame, cel, order, duration or layer differs
      // from the opening.
      ? !framesMatch(liveFrames(s), s.loadedFrames) || !layersMatch(s.layers, s.loadedLayers)
      : !pixelsMatchOriginal(s.pixels, s.originalPixels)
        || (s.frames.length === 1 && s.loadedFrames.length === 1 && s.frames[0].durationMs !== s.loadedFrames[0].durationMs)
  );
/** ED-11 (spec section 2, "Drafts"): every frame for a draft of several,
 *  in order; undefined for one frame, whose draft is saved as before. The
 *  active frame is what is on screen: the store's own buffer for it when
 *  the screen shows nothing else (so the draft store can keep its record),
 *  else a copy, since the screen's buffer changes as it is drawn on. The
 *  other frames are the store's buffers, which never change in place. */
/** What Save would write differs from what was opened: each frame's
 *  visible layers laid down, against the same of the frames as opened, plus
 *  the frames' order and durations. Layer changes that change no pixel of
 *  the picture (an empty layer, a rename, a lock) are not a change to save;
 *  they still keep the draft (selectHasPixelChanges). AUDIT layers-l1 r1
 *  LOW-11. One layer as opened reads as before. */
export function selectHasPictureChanges(s: PixelEditorState): boolean {
  if (!s.pixels) return false;
  const plainNow = s.layers.length <= 1 && s.loadedLayers.length <= 1 && layersMatch(s.layers, s.loadedLayers);
  if (plainNow) return selectHasPixelChanges(s);
  const live = liveFrames(s);
  if (live.length !== s.loadedFrames.length) return true;
  for (let i = 0; i < live.length; i++) {
    const f = live[i], lf = s.loadedFrames[i];
    if (f.id !== lf.id || f.durationMs !== lf.durationMs) return true;
    if (!pixelsMatchOriginal(frameImage(f, s.layers, s.width, s.height), frameImage(lf, s.loadedLayers, s.width, s.height))) return true;
  }
  return false;
}

export function framesForDraft(s: PixelEditorState): { id: string; bytes: Uint8ClampedArray }[] | undefined {
  // Layers L1: one record per cel, frame by frame, layer by layer, under
  // the ids celIds(toProject()) gives (a v1 session's are its frame ids).
  const layered = s.layers.length > 0 && !layersAreDefault(s.layers);
  const L = layered ? s.layers.length : 1;
  // Layers L3: each equipment drawing follows the cels (celIds' order).
  const drawings = layered ? s.layers.filter((l) => l.role === 'equipment' && l.equipment) : [];
  if (!s.pixels || s.frames.length * L + drawings.length < 2) return undefined;
  const live = s.pixels;
  return [
    ...s.frames.flatMap((f, i) => {
      const cels = layered ? celsOf(f) : [f.pixels];
      return cels.map((c, j) => {
        const id = layered ? `${f.id}@${s.layers[j].id}` : f.id;
        if (i !== s.activeFrame || (layered && j !== s.activeLayer)) return { id, bytes: c };
        return { id, bytes: pixelsMatchOriginal(live, c) ? c : new Uint8ClampedArray(live) };
      });
    }),
    ...drawings.map((l) => {
      const eq = l.equipment as EquipmentData;
      // A stroke or a lifted piece not put down yet goes into the drawing
      // the draft keeps (AUDIT layers-l3 r1 L4): the cels are rebuilt from it.
      const f = s.frames[s.activeFrame];
      const here = s.layers[s.activeLayer] === l && f && !pixelsMatchOriginal(live, celsOf(f)[s.activeLayer]);
      return { id: `${l.id}@drawing`, bytes: here ? unshiftInto(eq.drawing, live, s.width, s.height, offsetOf(eq, f.id)) : eq.drawing };
    }),
  ];
}
/** Revert to original has nothing to go back to: the frame drawn on was
 *  added here (Layers L1; AUDIT layers-l1 r3 R3-L4 pins it). A layer added
 *  here does not dim it: Revert removes that layer. */
export const selectNoOriginal = (s: PixelEditorState) =>
  s.pixels !== null && !s.loadedFrames.some((f) => f.id === s.frameId);
export const selectCanUndo = (s: PixelEditorState) => s.historyIndex > 0 || s.floating !== null;
export const selectCanRedo = (s: PixelEditorState) =>
  s.floating === null && s.historyIndex >= 0 && s.historyIndex < s.historyStack.length - 1;
