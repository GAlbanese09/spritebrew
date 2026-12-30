'use client';

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Pencil, Eraser, Pipette, Undo2, Redo2, FlipHorizontal, FlipVertical, RotateCcw, RotateCw, Trash2, SquareDashed, History, Save, X, ArrowLeft, Film, AlertCircle, Download, ScanEye, Sparkles, Layers, Minus, Plus, ChevronDown, Check, PaintBucket, Slash, Square, SquareSplitHorizontal, Ellipsis, BrushCleaning, ChevronsDown, Replace, Palette, Lasso, ListChecks, Layers2, CircleHelp } from 'lucide-react';
import { useHotkeys } from 'react-hotkeys-hook';
import Button from '@/components/ui/Button';
import EditorSheet from './EditorSheet';
import EditorKeysDialog from './EditorKeysDialog';
import EditorReplaceColor from './EditorReplaceColor';
import EditorRemapColors from './EditorRemapColors';
import EditorPanelSection from './EditorPanelSection';
import EditorMarksMenu from './EditorMarksMenu';
import EditorHelpMenu from './EditorHelpMenu';
import WhatToDo, { HELP_LINKS } from '@/components/help/WhatToDo';
import { PANEL_STORE_KEY, PANEL_WORDS, SHOW_MARKS_LABEL, chooseMark, layersInBar, marksOffered, parseSections, sectionOpen, sectionTitle, serializeSections, showingLine, toggleSection, type MarkKind, type PanelSectionId, type SectionState } from '@/lib/editorPanel';
import { CHECKERBOARD_STYLE, EditorToolDemo, ToolCardFloat, useCoarsePointer, useToolCards, type FloatInfo } from './EditorToolCards';
import {
  CARD_WORDS,
  IMAGE_LINES_LABEL,
  cardLine,
  cardParts,
  hasCard,
  imageLinesFirstOpen,
  markImageLinesSeen,
  readCardsOn,
  writeCardsOn,
  type CardId,
} from '@/lib/editorToolCards';
import {
  useEditorStore,
  selectCanUndo,
  selectCanRedo,
  selectIsDirty,
  VALID_BRUSH_SIZES,
  dimsWithinEditorLimits,
  editorDimsRejectionMessage,
  type Tool,
  type DirtyRect,
  selectHasPictureChanges,
  selectNoOriginal,
} from './editorStore';
import type { SpriteProject, SpriteProjectSource } from '@/lib/spriteProject';
import type { EditorRefusalPlace } from '@/lib/editorConstants';
import { residueOverlay } from '@/lib/residueCleanup';
import { CLEAN_BUSY_MS, CLEAN_LEFTOVER_BUSY, CLEAN_LEFTOVER_LABEL, SHOW_LEFTOVER_LABEL } from '@/lib/editorLeftover';
import { cleanLine, markedCountLine, showingMarkedName, CHANGED_WHILE_LINE, CLEAN_MARKED_TOO, NOTHING_MARKED, SHOWING_LEFTOVER } from '@/lib/sheetCleanWords';
import { cleanOverlay, marksDrawing, marksStillHeld, MARK_AMBER, MARK_DASH, MARK_EDGE } from '@/lib/cleanMarks';
import { NOT_A_PROBLEM, UNDO_CLEAN } from '@/lib/resultCheckCard';
import { answerOpening, openingAnswered, openingLineWords, openingWanted, SHOW_WHERE } from '@/lib/openingLine';
import { cleanSheetInSlices, recordedClean, type RecordedClean } from '@/lib/sheetClean';
import { turnIfDue } from '@/lib/normalExport';
import type { LastClean } from './editorStore';
import { FIX_LABEL, LOOP_MIN, MAGIC_FIX_LABEL, MAGIC_FIX_PHONE_HINT, NOTHING_TO_FIX, NO_SPECKS, artTickLine, fixAnnouncement, fixBarLine, fixedLine, holeTickLine, loopMask, magicOverlay, noSpecksAnnouncement, type LoopPoint, type MagicPlan } from '@/lib/magicFix';
import { ERASE_AREA_DEFAULT, ERASE_AREA_MAX, erasedLine, floodRegion, tapAgainLine } from '@/lib/outlineClean';
import { touchErasePress, type EveryFramePlan } from '@/lib/eraseEveryFrame';
import { EVERY_FRAME_WORDS } from '@/lib/eraseEveryFrameWords';
import EveryFrameStrip from '@/components/sprites/EveryFrameStrip';
import {
  CANCEL_LABEL,
  CROP_WARNING,
  DELETE_LABEL,
  DONE_LABEL,
  FLIP_H_LABEL,
  FLIP_V_LABEL,
  NUDGE,
  NUDGE_SHIFT,
  SELECT_MODES,
  TURN_LEFT_LABEL,
  TURN_RIGHT_LABEL,
  cellsOutside,
  combineMasks,
  movedLine,
  outlinePath,
  placedMask,
  polygonMask,
  rectMask,
  snapPoint,
  type CombineMode,
} from '@/lib/editorSelection';
import {
  DIAGONALS_LABEL,
  EXACT_LABEL,
  FILLED_LABEL,
  FILL_TOLERANCE_DEFAULT,
  FILL_TOLERANCE_MAX,
  MIRROR_HINT,
  MIRROR_HORIZONTAL_LABEL,
  MIRROR_LABEL,
  TOLERANCE_LABEL,
  lineReadout,
  rectReadout,
  snapLine,
  snapSquare,
} from '@/lib/editorTools';
import { PIXEL_PERFECT_HELP, PIXEL_PERFECT_HELP_WIDE, PIXEL_PERFECT_LABEL, PIXEL_PERFECT_TITLE } from '@/lib/pixelPerfect';
import {
  TOOL_DEFS,
  MIRROR_KEY,
  MORE_TOOLS_LABEL,
  OPTIONS_HINT,
  isPlainLetter,
  mirrorNoteText,
  moreToolsName,
  toolDef,
  toolHasOptions,
  toolTitle,
  type ToolId,
} from '@/lib/editorToolbar';
import {
  fitZoom,
  fitPanY,
  FIT_PAD_TOP,
  FIT_PAD_BOTTOM,
  roomTakenStep,
  sameZoomView,
  type ZoomView,
  minZoomFor,
  openingZoom,
  formatZoomPercent,
  nextZoomStep,
  zoomShortcut,
  zoomNumberKey,
  isBrushKey,
  zoomAllowed,
  zoomMenuMaxHeight,
  ZOOM_MENU_LEVELS,
} from '@/lib/editorZoom';
import { loadImage } from '@/lib/spriteUtils';
import {
  ONION_MAX,
  ONION_DEFAULT_BACK,
  ONION_DEFAULT_AHEAD,
  ONION_DEFAULT_OPACITY,
  onionLayer,
  type OnionFrame,
  type OnionNeighbours,
  decodeOnionSources,
} from '@/lib/onionSkin';

/** How long after the last stroke change "Show residue" scans again. A
 *  scan at the editor's total cap (1,048,576 pixels) takes about 5 to 25 ms (up to about
 *  110 ms on synthetic worst cases), so it never runs per stroke event, only
 *  once the edits pause. A wholesale change (flip, undo, redo, revert, clean,
 *  a new image) rescans at once, so old marks never sit on moved pixels. */
const RESIDUE_RESCAN_MS = 150;

/** The project palette's flag (P4; DESIGN's spec, section 3) counts again
 *  once the edits pause, as the residue marks do. */
const OFF_PALETTE_RESCAN_MS = 150;

/** The snap offer comes once per art (DESIGN's spec, section 2): the arts it
 *  was offered for while this page is open, by their draft key. */
const offeredArt = new Set<string>();

/** Onion skin sources: data URLs of the frames before and after the edited
 *  one, nearest first; null where a frame has no image (W2). */
export type OnionSources = OnionNeighbours<string | null>;

/** The tools' icons (DESIGN's tools batch, A5). */
const TOOL_ICONS: Record<ToolId, typeof Pencil> = {
  pencil: Pencil,
  eraser: Eraser,
  eyedropper: Pipette,
  fill: PaintBucket,
  select: SquareDashed,
  line: Slash,
  rect: Square,
  erasearea: BrushCleaning,
  magicfix: Lasso,
};
/** Magic fix's preview: the closed loop, the pixels it holds, the plan, the
 *  bar's counts and its two ticks: holes, and spots that look like art. */
type MagicPreview = {
  points: LoopPoint[];
  mask: Uint8Array;
  plan: MagicPlan;
  removed: number;
  filled: number;
  gaps: { count: number; pixels: number };
  art: { count: number; pixels: number };
  fillGaps: boolean;
  fixArt: boolean;
};
const previewOf = (points: LoopPoint[], mask: Uint8Array, plan: MagicPlan, fillGaps: boolean, fixArt: boolean): MagicPreview =>
  ({ points, mask, plan, removed: plan.removed, filled: plan.filled, gaps: plan.gaps, art: plan.art, fillGaps, fixArt });
/** What Fix changes with both ticks off: a tick says "Also" only beside it. */
const magicBase = (p: MagicPreview) => p.removed + p.filled - (p.fillGaps ? p.gaps.pixels : 0) - (p.fixArt ? p.art.pixels : 0);
/** localStorage, or null where the browser refuses it. */
function safeStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** The tool column's buttons: 32 px by mouse, 44 px wherever the pointer is
 *  coarse (A5); the phone bar's, 44 px. A visible ring on keyboard focus. */
const FOCUS_RING = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-amber';
const RAIL_BUTTON = `shrink-0 h-8 w-8 pointer-coarse:h-11 pointer-coarse:w-11 rounded flex items-center justify-center cursor-pointer transition-colors disabled:opacity-30 disabled:cursor-not-allowed ${FOCUS_RING}`;
const BAR_BUTTON = `shrink-0 h-11 w-11 rounded flex items-center justify-center cursor-pointer transition-colors disabled:opacity-30 disabled:cursor-not-allowed ${FOCUS_RING}`;
const RAIL_ON = 'bg-accent-amber text-bg-primary';
const RAIL_OFF = 'text-text-muted hover:text-text-primary hover:bg-bg-hover';
/** The span around a rail or IMAGE button that takes its hover for the tool
 *  cards: a disabled button passes the pointer through to it. */
const RAIL_ANCHOR = 'flex has-[:disabled]:cursor-not-allowed [&>button:disabled]:pointer-events-none';
const IMAGE_ANCHOR = 'flex flex-col has-[:disabled]:cursor-not-allowed [&>button:disabled]:pointer-events-none';
/** A labelled button in the side panel or a sheet: 44 px tall by touch. */
/** A button in a phone sheet: icon over its name, 44 px tall at least. */
/** A heading in the phone's More sheet (DESIGN design/editor-panel.md, section 2). */
const SHEET_HEADING = 'text-[10px] font-mono text-text-muted uppercase tracking-wider';
const SHEET_BUTTON = `flex flex-col items-center justify-center gap-1 min-h-14 px-1 py-1.5 rounded text-xs leading-tight font-mono text-center text-text-secondary hover:text-text-primary hover:bg-bg-hover cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed ${FOCUS_RING}`;
// A header action held while Remap colors is open: dimmed, still focusable.
const HELD = 'opacity-40 cursor-not-allowed';
const PANEL_BUTTON = `flex items-center gap-2 px-2 py-1.5 min-h-8 pointer-coarse:min-h-11 rounded text-xs font-mono text-text-secondary hover:text-text-primary hover:bg-bg-hover cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed text-left ${FOCUS_RING}`;
// The line after Clean (DESIGN's ticket leftover-on-open, section 3): a line
// with nothing left to press goes after 10 seconds.
const CLEAN_LINE_MS = 10_000;
// Its buttons: 44 px on a touch screen; the main one in the card's amber.
const LINE_TAP = 'min-h-11 md:min-h-8 pointer-coarse:min-h-11';
const LINE_BUTTON = `${LINE_TAP} inline-flex items-center justify-center px-3 rounded-md text-xs font-mono text-text-primary border border-border-default hover:bg-bg-hover cursor-pointer ${FOCUS_RING}`;
const LINE_MAIN = `${LINE_TAP} inline-flex items-center justify-center px-3 rounded-md text-xs font-mono font-semibold bg-accent-amber text-bg-primary border border-accent-amber hover:opacity-90 cursor-pointer ${FOCUS_RING}`;
// The opening line's last button, "Not a problem": a quiet text button.
const LINE_TEXT = `${LINE_TAP} inline-flex items-center justify-center px-2 rounded-md text-xs font-mono text-text-secondary underline underline-offset-2 hover:text-text-primary cursor-pointer ${FOCUS_RING}`;

/** Scope key for editor hotkeys — keeps brush-size / undo / redo bindings
 *  isolated to the editor subtree so they don't fire when a text input
 *  outside the editor is focused (or when a future input INSIDE the editor
 *  is focused — react-hotkeys-hook's default `enableOnFormTags: false`
 *  also handles that, but scoping is the cleaner contract). The matching
 *  <HotkeysProvider initiallyActiveScopes={['editor']}> lives in
 *  PixelEditor.tsx (modal) and app/editor/page.tsx (page route). */
const EDITOR_HOTKEY_SCOPE = 'editor';

/** Fill's options and the first-time notes, kept per browser (A1, A4, A5). */
const FILL_TOLERANCE_KEY = 'spritebrew_fill_tolerance';
const FILL_DIAGONALS_KEY = 'spritebrew_fill_diagonals';
const MIRROR_NOTE_KEY = 'spritebrew_mirror_note_seen';
const OPTIONS_HINT_KEY = 'spritebrew_tool_options_hint_';
/** The Pencil's Pixel-perfect (ED-17), kept per browser as Fill's options are. */
const PIXEL_PERFECT_KEY = 'spritebrew_pixel_perfect';
/** A draft that would not open; its line gets "What to do" (help ticket, section 4). */
const RECOVERY_FAILED = 'That recovery draft could not be restored.';

// Wave 2a continuous-zoom range. Buttons remain as preset shortcuts inside
// [4, 16], but pinch/wheel can land anywhere from the smallest zoom to
// MAX_ZOOM, including non-integer values. The smallest zoom is 1x, or the
// fitted zoom when the image is too big for 1x (editorZoom.minZoomFor, kept
// in minZoomRef), so zooming out stops with the whole image in view.
const MAX_ZOOM = 32;

/** The zoom control animates only a stack at most this wide or tall, in CSS
 *  px, before and after (see the zoom animation effect). */
const ZOOM_ANIM_MAX_PX = 4096;

/** The browser's decode for onion skin frames: a data URL to RGBA bytes. */
async function decodeImageToFrame(url: string): Promise<OnionFrame> {
  const img = await loadImage(url);
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, c.width, c.height);
  return { pixels: data.data, width: c.width, height: c.height };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
import { useSpriteStore } from '@/stores/spriteStore';
import { paletteFromFrames } from '@/lib/imagePalette';
import EditorPalettes, { useEditorPalettes } from './EditorPalettes';
import EditorFrameStrip from './EditorFrameStrip';
import EditorLayersPanel from './EditorLayersPanel';
import { sessionFits, sessionRefusal, type EditorFrameSource, type PlayMode, type SavedEditorFrame } from '@/lib/editorFrames';
import { blockedReason, celsOf, compositePixel, cutName, nowDrawingOnLine, snapOfferLayer, EQUIPMENT_EVERY_FRAME_LINE, EQUIPMENT_OFF_DRAWING_LINE, EQUIPMENT_NOTHING_MOVED_LINE, equipmentMovedLine, offDrawing, offsetOf, magicFixLayerLine, REFERENCE_ALPHA, frameShown, livePicture, liveRegion, SAVE_HIDDEN_LINE, someHidden } from '@/lib/editorLayers';
import { PALETTE_LABEL, PALETTE_LINE_MS } from '@/lib/palettes';
import { REMAP_COLORS_LABEL, REMAP_HOLD_LINE } from '@/lib/paletteRemap';
import { artUndoStands, markEntry, markedIndex, rampFollow, rampLayerName, shiftUndoStands, undoShift, type RampArt, type RampArtStep } from '@/lib/paletteRamps';
import type { SavedPalette } from '@/lib/palettes';
import { ALL_IN_PALETTE_LINE, NOT_NOW_LABEL, PREVIEW_SNAP_LABEL, SHOW_OFF_PALETTE_LABEL, colorsButtonLabel, countOutside, flagStep, offPalette, offPaletteLine, offPaletteOverlay, projectColorsFirst, scopeFrames, shouldOffer, snapOfferLine, snapScope } from '@/lib/projectPalette';
import { useEditorRecovery, closeEditorDraft, flushEditorDraft } from './useEditorRecovery';
import { useLeaveSaveState } from './useLeaveSaveState';
import DraftDiscardDialog from './DraftDiscardDialog';
import { useEditorHistoryGuard } from './useEditorHistoryGuard';
import { useLeaveByBack } from './useLeaveByBack';
import EditorLeaveDialog from './EditorLeaveDialog';
import EditorRefusalText from './EditorRefusalText';
import { isDevHost } from '@/lib/isDevHost';
import { devRecoverySelfTest } from '@/lib/editorRecovery';
import { pixelsToPngDataUrl } from '@/lib/editorImage';
import { assembleSheet, DOWNLOAD_WORDS, frameFileName, sheetAcross, sheetFileName } from '@/lib/editorDownload';
import { isAppleAgent, redoTitle, undoTitle } from '@/lib/editorKeys';
import EditorDownloadMenu from './EditorDownloadMenu';
import EditorAsepriteDialog from './EditorAsepriteDialog';
import { useEditorSheetCheck } from './EditorSheetCheck';
import { SHEET_CHECK_WORDS } from '@/lib/sheetCheckWords';
import type { EditorGroup } from '@/lib/sheetCheckView';
import { asepriteLayersDocument, downloadLines } from '@/lib/asepriteLayers';
import { encodeAsepriteLayers } from '@/lib/asepriteWriter';
import { ASE_LAYERS_WORDS } from '@/lib/asepriteWords';
import { DOWNLOAD_PNG_LABEL, DOWNLOAD_PNG_SHORT, downloadPngHint, discardBrokenDraftText, MAKE_OPAQUE_LABEL, colorControlName, opacityLine } from '@/lib/editorCopy';
import { hexAlpha, opaqueHex } from '@/lib/colorUtils';
import { REPLACE_COLOR_LABEL, REPLACE_EVERYWHERE_LABEL, SHEET_VIEW_START, hexFromRgb, sheetClosed, sheetFitted, sheetInset, sheetReach, type SheetView } from '@/lib/replaceColor';
import { nextTrapIndex, tabbableIn } from '@/lib/focusTrap';
import { savePicture } from '@/lib/aiMarkFile';
import { editorMarkNow } from './editorAiMark';

/** Module-scope so the dev self-test runs at most once per page load, even
 *  if the editor body remounts (e.g. Strict Mode double-invoke in dev). */
let recoverySelfTestRan = false;

/**
 * Chrome-free Pixel Editor body. Hosts all the Wave 1 logic (store wiring,
 * hotkeys, canvas rendering, beforeunload guard, palette extraction) plus
 * the v2 Phase 1 structural CSS Grid layout that fixes the swatch clip
 * by construction.
 *
 * Two modes:
 *   - layout="modal" — mounted inside <PixelEditor>'s Dialog. Header shows
 *     title + X; footer shows Cancel + Save (existing UX preserved). Save
 *     calls onSave(dataUrl) then onDismiss(); dismiss routes through the
 *     wrapper's confirm-discard logic.
 *   - layout="page" — mounted directly by /editor. Header shows title +
 *     "← Back" link + "Save (download PNG)". No footer. Save triggers a
 *     PNG download via <a download>; the editor stays open. Dismiss is the
 *     parent's responsibility (clears store + landing).
 */

interface PixelEditorBodyProps {
  frameDataUrl: string;
  frameWidth: number;
  frameHeight: number;
  onSave: (newDataUrl: string) => void;
  onDismiss: () => void;
  layout: 'modal' | 'page';
  /** Where a too-large image came from, which picks the refusal's last
   *  sentence: 'page' on /editor, 'card' from a result card, 'plain' where
   *  neither way out exists (/upload's frames, the Animate character). From
   *  the caller, not the layout: the modal opens from all three (AUDIT,
   *  editor size r1, M1). */
  refusalPlace: EditorRefusalPlace;
  /**
   * Origin lineage for the loaded image (Wave 1b). Threaded into the
   * SpriteProjectV1 document via loadFrame so the editor's document model
   * carries provenance. Optional — when omitted, the project's source is
   * left undefined.
   */
  source?: SpriteProjectSource;
  /**
   * Stage 3 crash-recovery restore. When present, the mount-load effect
   * materializes this recovered draft via loadProject (preserving the full
   * envelope: name, source, frameId, palette) instead of decoding frameDataUrl.
   * Page mode only, mount-stable (the body remounts for a restore, so this is
   * read once on mount). Omitted on the normal image-load path.
   */
  restore?: { envelope: SpriteProject; bytes: Uint8ClampedArray; frames?: Uint8ClampedArray[] };
  /**
   * Stage 3 escape hatch for the corrupt-restore loop: when loadProject
   * fails on a recovered envelope, the only natural action (Go back) would
   * land back on the banner offering the same broken draft. Wiring this in
   * surfaces a second "Discard draft" button in the loadError UI so the user
   * isn't stuck looping. Only meaningful when `restore` is set.
   */
  onDiscardDraft?: () => void;
  /**
   * Direct close path used ONLY by the explicit modal Save button. The
   * normal onDismiss routes through the wrapper's attemptDismiss which
   * re-checks isDirty and (correctly) re-pops the confirm dialog — but
   * after an explicit Save, the user just expressed intent to keep their
   * work, so re-prompting them with "Unsaved changes?" reads as a bug.
   * Wrapper supplies this as onClose (bypasses confirm). doSaveAndDismiss
   * prefers it; falls back to onDismiss when omitted (page mode, etc).
   */
  onSaveClose?: () => void;
  /**
   * This editor session's draft key (newDraftKey), or a restored draft's key.
   * The session's work is saved under it as the user edits, on both layouts
   * (useEditorRecovery; BUILD 2026-10-29).
   */
  draftKey: string;
  /**
   * Onion skin (W2, HQ 2026-11-03-021): the neighbouring frames' images,
   * nearest first. Given only where the caller knows the animation
   * (FrameGrid on /upload); omitted, the editor shows no onion controls.
   */
  onion?: OnionSources;
  /**
   * ED-11: an animation's frames, each with its id and duration. With them
   * the editor opens every frame, shows the frame strip with `activeFrameId`
   * active, takes onion skin from its own frames, and Save hands every frame
   * back through onSaveFrames. frameDataUrl is then the active frame's.
   */
  frames?: EditorFrameSource[];
  activeFrameId?: string;
  onSaveFrames?: (frames: SavedEditorFrame[]) => void;
  /** ED-16: with `frames` from an animation, "Apply to a copy" writes a new
   *  animation with these images and durations and gives its name (null
   *  when it cannot). Without it the button is not shown. */
  onSaveCopy?: (copies: { dataUrl: string; durationMs: number }[]) => string | null;
  /** The dialog's own "Unsaved changes" question is open (the X, the
   *  backdrop, the browser's Back): Remap colors is cancelled first, so the
   *  question shows what will be kept (AUDIT -184, M1). */
  leaving?: boolean;
  /**
   * Layers L4 (specs/layers-l3-l4-words.md 2.1): an .aseprite file opened
   * with its layers (mounted through `restore`): its notice, a title and the
   * lines that apply, shown under the header until closed.
   */
  openedNotice?: { title: string; lines: string[] };
  /** The result card's "See it in the editor" (DESIGN's ticket
   *  leftover-on-open, section 8.1; HQ 2026-12-30-093): the pixels its Clean
   *  left, by frame, shown as the editor's marks once the frames are in. */
  openMarks?: { frame: number; idx: Int32Array }[];
  /** The sheet check: the group these frames are, from Upload & Slice. Its
   *  type counts when set and not the default Idle (HQ 2026-12-26-064). */
  checkGroup?: EditorGroup | null;
}


/** Whether two Every frame plans mark the same frames the same way (the
 *  strip and the count need no new render when they do). */
function samePlan(a: EveryFramePlan | null, b: EveryFramePlan | null): boolean {
  if (a === b) return true;
  if (!a || !b || a.picked.count !== b.picked.count || a.total.pixels !== b.total.pixels || a.everything !== b.everything || a.frames.length !== b.frames.length) return false;
  return a.frames.every((f, i) => f.count === b.frames[i].count && f.skip === b.frames[i].skip && f.leftOut === b.frames[i].leftOut);
}

export default function PixelEditorBody({
  frameDataUrl,
  frameWidth,
  frameHeight,
  onSave,
  onDismiss,
  layout,
  refusalPlace,
  source,
  restore,
  onDiscardDraft,
  onSaveClose,
  draftKey,
  onion,
  frames: frameSources,
  activeFrameId,
  onSaveFrames,
  onSaveCopy,
  leaving,
  openedNotice,
  openMarks,
  checkGroup = null,
}: PixelEditorBodyProps) {
  // ED-11: opened on an animation's frames (mount-stable, as the image is).
  // ED-11: an animation's frames, or a draft of several restored (spec
  // section 2, "Drafts").
  // A restored draft of several frames (Layers L1: counted in its frames,
  // not its cel records, which a layered draft of one frame has several of).
  const framesMode = (!!frameSources && frameSources.length > 0) || (restore?.envelope.frames.length ?? 0) > 1;
  const [playing, setPlaying] = useState(false);
  const [playMode, setPlayMode] = useState<PlayMode>('loop');
  const [framesUiOpen, setFramesUiOpen] = useState(false);
  const editorCanvasRef = useRef<HTMLCanvasElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  // Grid overlay: a div whose CSS background draws the grid, sized to the
  // zoomed image. It used to be a canvas at device resolution times the zoom,
  // which on a phone asked for 144 MB for a 512 px sheet at 4x, 655 MB at
  // 8.5x and 1.3 GB at 12x, reallocated after every pinch: the likely reason
  // iOS killed and reloaded the tab mid-session (BUILD 2026-10-29). The
  // browser paints a background at device resolution itself, so it stays
  // crisp and its memory does not grow with the zoom. Sits between the image
  // canvas and the cursor footprint div in the DOM (paint-order stacking).
  const overlayRef = useRef<HTMLDivElement>(null);
  // Tracks the last pointer cell of the active stroke so handleMouseMove can
  // interpolate via Bresenham (paintLine) instead of just stamping discrete
  // points (which left gaps at high pointer speeds).
  const prevCellRef = useRef<{ x: number; y: number } | null>(null);

  // Non-pixel store subscriptions (re-render on change).
  const tool = useEditorStore((s) => s.activeTool);
  const setTool = useEditorStore((s) => s.setActiveTool);
  const color = useEditorStore((s) => s.foregroundColor);
  const setColor = useEditorStore((s) => s.setForegroundColor);
  // A pick keeps a color tool in hand; the eyedropper hands back to the
  // tool it came from (HQ 2026-12-16-043).
  const pickColor = useEditorStore((s) => s.pickColor);
  // See-through paint from the eyedropper (SB-28): its opacity, shown under
  // the swatch with Make opaque; the native pickers show the opaque colour.
  const colorAlpha = hexAlpha(color);
  const seeThrough = colorAlpha < 255;
  const brushSize = useEditorStore((s) => s.brushSize);
  const setBrushSize = useEditorStore((s) => s.setBrushSize);
  const isDirty = useEditorStore((s) => s.historyIndex > 0);
  // Layers L1: a frame added in this session has nothing to revert to, so
  // Revert to original is dimmed there. With layers it puts back the
  // picture as opened (DESIGN 2026-12-21-084; AUDIT layers-l1 r1 LOW-12).
  const noOriginal = useEditorStore(selectNoOriginal);
  // Layers L2: with layers, Magic fix's card and bar name the layer it
  // works on, the layer drawn on.
  const fixLayerName = useEditorStore((s) => (s.layers.length > 1 ? s.layers[s.activeLayer]?.name ?? null : null));
  // The side column's sections (DESIGN design/editor-panel.md, pick 4):
  // which are open, remembered in this browser. Read after mount, so the
  // server's markup and the first render agree.
  const layerCount = useEditorStore((s) => s.layers.length);
  const [sections, setSections] = useState<SectionState>({});
  useEffect(() => {
    setSections(parseSections(safeStorage()?.getItem(PANEL_STORE_KEY) ?? null));
  }, []);
  const flipSection = useCallback((id: PanelSectionId) => {
    setSections((prev) => {
      const next = toggleSection(prev, id, useEditorStore.getState().layers.length);
      try { safeStorage()?.setItem(PANEL_STORE_KEY, serializeSections(next)); } catch { /* kept for this visit only */ }
      return next;
    });
  }, []);
  // Where the Layers section's "Layer menu" goes: its heading row.
  const [layerMenuHost, setLayerMenuHost] = useState<HTMLSpanElement | null>(null);
  const panelSection = (id: PanelSectionId, children: React.ReactNode, extra?: { count?: number; bodyProps?: Record<string, unknown>; action?: React.ReactNode }) => (
    <EditorPanelSection
      id={id}
      title={sectionTitle(id)}
      open={sectionOpen(id, sections, layerCount)}
      onToggle={id === 'draw' ? undefined : () => flipSection(id)}
      count={extra?.count}
      bodyProps={extra?.bodyProps}
      action={extra?.action}
    >
      {children}
    </EditorPanelSection>
  );
  // Broader dirty signal (historyIndex > 0 || hasAttemptedEdit) — used ONLY
  // by the beforeunload guard so an iOS-cancelled-stroke session still
  // prompts on reload/close. Revert button keeps the narrower isDirty above
  // since reverting a non-committed state would push a no-op history entry.
  const isDirtyForGuard = useEditorStore(selectIsDirty);
  const canUndo = useEditorStore(selectCanUndo);
  const canRedo = useEditorStore(selectCanRedo);

  // Send-to-Animator handoff (v0.5.9): the editor → animator round-trip.
  // Selectors are pulled imperatively from spriteStore so they don't trigger
  // unrelated re-renders of the editor body. router is from next/navigation.
  const router = useRouter();
  const setGeneratedImage = useSpriteStore((s) => s.setGeneratedImage);
  const setOriginalCharacter = useSpriteStore((s) => s.setOriginalCharacter);
  const setCurrentSheetMetadata = useSpriteStore((s) => s.setCurrentSheetMetadata);
  const setGenerationStyle = useSpriteStore((s) => s.setGenerationStyle);
  const setPendingAnimatorHandoff = useSpriteStore((s) => s.setPendingAnimatorHandoff);
  const setPendingAnimatorSkipBgRemoval = useSpriteStore((s) => s.setPendingAnimatorSkipBgRemoval);

  const loadFrame = useEditorStore((s) => s.loadFrame);
  const loadProject = useEditorStore((s) => s.loadProject);
  const beginStroke = useEditorStore((s) => s.beginStroke);
  const endStroke = useEditorStore((s) => s.endStroke);
  const cancelStroke = useEditorStore((s) => s.cancelStroke);
  const paintPixel = useEditorStore((s) => s.paintPixel);
  const erasePixel = useEditorStore((s) => s.erasePixel);
  const paintLine = useEditorStore((s) => s.paintLine);
  const eraseLine = useEditorStore((s) => s.eraseLine);
  const eyedrop = useEditorStore((s) => s.eyedrop);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const flipHorizontal = useEditorStore((s) => s.flipHorizontal);
  const cleanResidue = useEditorStore((s) => s.cleanResidue);
  const cleanResidueInSlices = useEditorStore((s) => s.cleanResidueInSlices);
  // A clean that takes longer than a blink says so on its button, and a
  // second press waits for it (HQ 2026-12-30-069).
  const [cleanBusy, setCleanBusy] = useState(false);
  const cleaningRef = useRef(false);
  const cleanMarked = useEditorStore((s) => s.cleanMarked);
  // The last Clean while it stands (DESIGN's ticket leftover-on-open,
  // sections 3, 8 and 8.3): 1 with its own step showing, 2 with the second
  // press's; 0 once an edit put it away.
  const lastClean = useEditorStore((s) => s.lastClean);
  const cleanStage = useEditorStore((s) => { const l = s.liveClean(); return l ? (l.second ? 2 : 1) : 0; });
  // A line with no step behind it: nothing found, or the picture changed
  // while Clean read it (section 8.2). It goes at the next press or edit.
  const [cleanNote, setCleanNote] = useState<string | null>(null);
  // The line put away after 10 s, for one Clean and one stage; and the
  // marks put away with Show marks turned off, for one Clean.
  const [cleanLineHidden, setCleanLineHidden] = useState<{ clean: LastClean; stage: number } | null>(null);
  const [marksHiddenFor, setMarksHiddenFor] = useState<LastClean | null>(null);
  // Show marks' dashed marks in the frame showing, from its preview.
  const [previewMarks, setPreviewMarks] = useState<{ pixels: Uint8ClampedArray; idx: Int32Array; any: boolean } | null>(null);
  const cleanLineRef = useRef<HTMLDivElement>(null);
  const cleanFocusRef = useRef<'undo' | 'marked' | null>(null);
  // The line when a sprite opens (DESIGN's ticket leftover-on-open, sections
  // 1 to 4): what Clean would take as it opened, recorded by pixel, and the
  // frames it would take in; answered once, for the draft.
  const [opening, setOpening] = useState<{ rec: RecordedClean; ids: string[]; frames: number[] } | null>(null);
  const [openingDone, setOpeningDone] = useState(false);
  const openingRanRef = useRef(false);
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);
  const eraseArea = useEditorStore((s) => s.eraseArea);
  const hasPixels = useEditorStore((s) => s.pixels != null);
  const revertToOriginal = useEditorStore((s) => s.revertToOriginal);
  const reset = useEditorStore((s) => s.reset);
  // The Select tool (DESIGN's scope design/editor-select/scope.md, phase 1).
  const selectMode = useEditorStore((s) => s.selectMode);
  const setSelectMode = useEditorStore((s) => s.setSelectMode);
  const selection = useEditorStore((s) => s.selection);
  const floating = useEditorStore((s) => s.floating);
  const setSelection = useEditorStore((s) => s.setSelection);
  const liftSelection = useEditorStore((s) => s.liftSelection);
  const moveFloatingTo = useEditorStore((s) => s.moveFloatingTo);
  const moveFloatingBy = useEditorStore((s) => s.moveFloatingBy);
  const transformSelection = useEditorStore((s) => s.transformSelection);
  const putDownSelection = useEditorStore((s) => s.putDownSelection);
  const cancelSelection = useEditorStore((s) => s.cancelSelection);
  const deleteSelection = useEditorStore((s) => s.deleteSelection);
  // The tools batch (DESIGN's spec design/tickets/editor-tools-batch.md, A).
  const fillAt = useEditorStore((s) => s.fillAt);
  const previewShape = useEditorStore((s) => s.previewShape);
  const mirror = useEditorStore((s) => s.mirror);
  const mirrorHorizontal = useEditorStore((s) => s.mirrorHorizontal);
  const setMirror = useEditorStore((s) => s.setMirror);
  const setMirrorHorizontal = useEditorStore((s) => s.setMirrorHorizontal);

  // Wave 2a refs for pointer-events arbitration + transform-based pan/zoom.
  // containerRef hosts the pointer/wheel handlers (so a finger landing on
  // padding still counts toward the gesture). stackRef is the canvas-stack
  // wrapper that carries the transform during a pinch and the committed pan.
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stackRef = useRef<HTMLDivElement | null>(null);
  const panRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const gestureRef = useRef<{
    startDist: number;
    startMid: { x: number; y: number };
    startPan: { x: number; y: number };
    startZoom: number;
    localCss: { x: number; y: number };
    lastScale: number;
    /** The two pointerIds that initiated this gesture (insertion order on
     *  pointerdown→size===2). Identified explicitly so that a 3rd-finger
     *  arrival followed by one of the originals lifting commits cleanly
     *  rather than continuing with mismatched (B, C) geometry against an
     *  (A, B) baseline. */
    pointerIds: [number, number];
  } | null>(null);
  // True from the moment 2 pointers land until ALL pointers lift. Blocks the
  // leftover finger from accidentally drawing after the user lifts one finger
  // post-pinch (spec arbitration rule 4).
  const gestureSessionRef = useRef<boolean>(false);
  // Set by a committer (gesture-end or wheel) to the post-commit transform
  // string. The useLayoutEffect keyed on [zoom] writes it AFTER React has
  // applied the new canvas CSS size but BEFORE paint — same frame, no flicker.
  const pendingTransformRef = useRef<string | null>(null);

  // Dimension-guardrail error path (Fix #5). If the loaded image exceeds
  // EDITOR_MAX_DIMENSION / EDITOR_MAX_PIXELS, the load effect bails out before
  // touching the store and sets this — the canvas area renders a friendly
  // refusal instead of an empty canvas, and the editor stays in a valid state.
  const [loadError, setLoadError] = useState<string | null>(null);

  const [zoom, setZoom] = useState(8);
  const [isDrawing, setIsDrawing] = useState(false);
  const [palette, setPalette] = useState<string[]>([]);
  // ED-09: saved palettes and recent colors over the image's own colors,
  // one state for the side panel and the Colors sheet.
  const palettes = useEditorPalettes(palette);
  // P5's editor half (HQ 2026-12-26-042): "Shift ramp" recolors the layer
  // drawn on in every frame, as one undo step, and its Undo takes that step
  // back only while it is still the newest and nothing is lifted (BUILD-2
  // 2026-12-24-013). The editor renders again when the history moves or a
  // piece is lifted, so the palette asks again whether its Undo stands.
  useEditorStore((s) => `${s.historyIndex}:${s.floating ? 1 : 0}`);
  const rampNow = useCallback(() => {
    const st = useEditorStore.getState();
    return { index: st.historyIndex, floating: !!st.floating };
  }, []);
  // Each recolor still in the history, with the palette before and after
  // it and which side of it the history stands on, so the editor's own Undo
  // and Redo carry the palette with the art (AUDIT p5 r4 M1, r5 M1 and M2):
  // see the subscription below. A recolor is found by the mark on its own
  // entry (RAMP_MARK), wherever the entries move.
  const rampWatchesRef = useRef<{ token: object; before: SavedPalette; after: SavedPalette; side: 'before' | 'after' }[]>([]);
  // The document carries the mark when there is one; a picture with no
  // documents kept keeps it on its pixels.
  const markAt = (st: { historyDocs: readonly unknown[]; historyStack: readonly unknown[] }, token: unknown) => {
    if (!token || typeof token !== 'object') return -1;
    const k = markedIndex(st.historyDocs, token);
    if (k >= 0 || st.historyDocs.length === st.historyStack.length) return k;
    return markedIndex(st.historyStack, token);
  };
  const rampArt = useMemo<RampArt>(() => ({
    recolor: (mapping, palettes) => {
      const st = useEditorStore.getState();
      const why = blockedReason(st.layers[st.activeLayer]);
      if (why) return { step: null, refused: why, nothing: null };
      if (mapping.size === 0) return { step: null, refused: null, nothing: null };
      // The layer drawn on, named when there are several art layers.
      const layer = rampLayerName(st.layers, st.activeLayer);
      const r = useEditorStore.getState().remapColors({ mapping, scope: 'all' });
      if (r.pixels === 0) return { step: null, refused: null, nothing: { layer } };
      const after = useEditorStore.getState();
      const i = after.historyIndex;
      const token = {};
      // The document when there is one; the picture only when there is
      // none, since a frame the recolor left as it was keeps the same pixels
      // in the entries around it (AUDIT p5 r5 M2).
      const doc = after.historyDocs[i];
      if (doc) markEntry(doc, token);
      else markEntry(after.historyStack[i], token);
      rampWatchesRef.current = [...rampWatchesRef.current, { token, before: palettes.before, after: palettes.after, side: 'after' }];
      const step: RampArtStep = { pixels: r.pixels, frames: r.frames, layer, index: i, entry: token };
      return { step, refused: null, nothing: null };
    },
    stands: (step) => artUndoStands(rampNow(), markAt(useEditorStore.getState(), step.entry)),
    undo: (step) => {
      if (!artUndoStands(rampNow(), markAt(useEditorStore.getState(), step.entry))) return false;
      useEditorStore.getState().undo();
      return true;
    },
  }), [rampNow]);
  const [paletteUiOpen, setPaletteUiOpen] = useState(false);
  // The header's Download menu is open: the one-key tools wait.
  const [downloadOpen, setDownloadOpen] = useState(false);
  // The header's "?" menu is open: the one-key tools wait too.
  const [helpOpen, setHelpOpen] = useState(false);
  // So do the rail's "Show marks" and the Layers section's layer menu.
  const [marksOpen, setMarksOpen] = useState(false);
  const [layerMenuOpen, setLayerMenuOpen] = useState(false);
  // The palette panel shows in parts now (Draw's swatches, "Colors and
  // palettes", Recolor's ramps) and in the Colors sheet: the editor's keys
  // wait while any one of them has a menu or a dialog open.
  const paletteOpenParts = useRef(new Set<string>());
  const paletteOpenFor = useMemo(() => {
    const make = (key: string) => (open: boolean) => {
      if (open) paletteOpenParts.current.add(key); else paletteOpenParts.current.delete(key);
      setPaletteUiOpen(paletteOpenParts.current.size > 0);
    };
    return { swatches: make('swatches'), palettes: make('palettes'), ramps: make('ramps'), sheet: make('sheet') };
  }, []);
  // The palette dialogs open here, beside the keys list, outside the Colors
  // sheet whose slide would hold them (AUDIT ED-09 r1 M2).
  const [paletteDialogHost, setPaletteDialogHost] = useState<HTMLDivElement | null>(null);

  // Crash-recovery capture, on both layouts: the modal used to save nothing,
  // and an iPhone reload in the middle of a modal session lost all of it
  // (BUILD 2026-10-29). Reads the live palette at save time via the closure
  // so the saved envelope includes it (toProject emits an empty palette).
  useEditorRecovery({ enabled: true, getPalette: () => palette, projectKey: draftKey, surface: layout });

  // Mobile-only Colors sheet (Wave 2b-2). Hosts the color picker + palette
  // on phones; never opens at md+ (the close-on-md effect dismisses if the
  // viewport reaches desktop width via rotation).
  const [sheetOpen, setSheetOpen] = useState(false);
  // The sheet and the button that opens it, for the focus: in on opening,
  // back to the button on closing (SB-29, the outside audit of Nov 24, 2026).
  const colorsTriggerRef = useRef<HTMLButtonElement>(null);
  const colorsSheetRef = useRef<HTMLDivElement>(null);

  // Transient toast for keyboard-driven brush-size changes.
  const [brushToast, setBrushToast] = useState<string | null>(null);
  const brushToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // "Show residue" (George, Oct 31; HQ 2026-11-03-007): a layer above the
  // image that marks what "Clean residue" would change. The ref mirrors the
  // state for the pixel subscription, which lives outside React's render.
  const [showResidue, setShowResidue] = useState(false);
  const showResidueRef = useRef(false);
  const residueCanvasRef = useRef<HTMLCanvasElement>(null);
  const residueTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Project palette P4 (DESIGN's spec, sections 2 and 3): the count of the
  // picture's pixels outside the project palette, "Show them" (its marks on
  // their own layer, as "Show residue"), and the snap offer on opening.
  const [offPal, setOffPal] = useState<{ pixels: number; colors: number } | null>(null);
  const offPalRef = useRef<{ pixels: number; colors: number } | null>(null);
  // Said politely only when the flag comes or clears (DESIGN -075).
  const [offPalSay, setOffPalSay] = useState('');
  const [showOffPalette, setShowOffPalette] = useState(false);
  const showOffPaletteRef = useRef(false);
  const offPaletteCanvasRef = useRef<HTMLCanvasElement>(null);
  const offPaletteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const palettesRef = useRef(palettes);
  const openCheckedRef = useRef(false);
  // How many colors the offer names, and the layer it names when there
  // are several art layers (AUDIT p4 r1 M1).
  const [snapOffer, setSnapOffer] = useState<{ n: number; layer: string | null; layerIndex: number; many: boolean } | null>(null);
  // With several frames the flag says "in this frame" (DESIGN -094).
  const frameCount = useEditorStore((s) => s.frames.length);
  const offerUpRef = useRef(false);
  const snapOfferRef = useRef<HTMLDivElement>(null);
  // "Preview snap" opens Remap colors matched to this palette.
  const [remapMatch, setRemapMatch] = useState<string | undefined>(undefined);


  // "Erase area": its tolerance, the cell under the mouse (its run is marked
  // before a click) or the cell a first tap marked on a touch screen, and a
  // press waiting for its release, so a second finger that starts a pinch
  // erases nothing.
  const [eraseTolerance, setEraseTolerance] = useState(ERASE_AREA_DEFAULT);
  const eraseToleranceRef = useRef(ERASE_AREA_DEFAULT);
  const toleranceId = useId();
  const areaCanvasRef = useRef<HTMLCanvasElement>(null);
  const areaHoverRef = useRef<{ x: number; y: number } | null>(null);
  const areaRafRef = useRef<number | null>(null);
  const pendingEraseRef = useRef<{ x: number; y: number; touch: boolean } | null>(null);
  // "Every frame" (DESIGN design/point-to-clean.md, 2026-12-27-093): the
  // choice, the frames the person left out (until the next erase, or the
  // tool or the choice changes), and the plan the strip and the count show.
  const [eraseEvery, setEraseEvery] = useState(false);
  const eraseEveryRef = useRef(false);
  const [everyLeftOut, setEveryLeftOut] = useState<ReadonlySet<string>>(() => new Set());
  const everyLeftOutRef = useRef<ReadonlySet<string>>(new Set());
  const [everyPlan, setEveryPlan] = useState<EveryFramePlan | null>(null);
  const eraseAreaEveryFrame = useEditorStore((s) => s.eraseAreaEveryFrame);
  const toolRef = useRef(tool);

  // The tools batch (DESIGN's spec, A1 to A5). Fill's options are kept per
  // browser; a click waits for its release, so a pinch fills nothing.
  const [fillTolerance, setFillTolerance] = useState(FILL_TOLERANCE_DEFAULT);
  const [fillDiagonals, setFillDiagonals] = useState(false);
  const fillOptsRef = useRef({ tolerance: FILL_TOLERANCE_DEFAULT, diagonals: false });
  useEffect(() => {
    try {
      const t = Number(localStorage.getItem(FILL_TOLERANCE_KEY));
      if (Number.isInteger(t) && t >= 0 && t <= FILL_TOLERANCE_MAX) setFillTolerance(t);
      if (localStorage.getItem(FILL_DIAGONALS_KEY) === '1') setFillDiagonals(true);
    } catch { /* storage off: the defaults */ }
  }, []);
  useEffect(() => {
    fillOptsRef.current = { tolerance: fillTolerance, diagonals: fillDiagonals };
  }, [fillTolerance, fillDiagonals]);
  const changeFillTolerance = useCallback((v: number) => {
    setFillTolerance(v);
    try { localStorage.setItem(FILL_TOLERANCE_KEY, String(v)); } catch { /* not kept */ }
  }, []);
  const changeFillDiagonals = useCallback((on: boolean) => {
    setFillDiagonals(on);
    try { localStorage.setItem(FILL_DIAGONALS_KEY, on ? '1' : '0'); } catch { /* not kept */ }
  }, []);
  const fillToleranceId = useId();

  // The Pencil's Pixel-perfect (ED-17; DESIGN 2026-11-30-131): off by
  // default, kept per browser, and kept as it is while the brush is larger
  // than 1 px (the store draws today's stroke then).
  const [pixelPerfect, setPixelPerfect] = useState(false); // ED-17
  const pixelPerfectRef = useRef(false);
  useEffect(() => {
    try {
      if (localStorage.getItem(PIXEL_PERFECT_KEY) === '1') setPixelPerfect(true);
    } catch { /* storage off: off */ }
  }, []);
  useEffect(() => {
    pixelPerfectRef.current = pixelPerfect;
  }, [pixelPerfect]);
  const changePixelPerfect = useCallback((on: boolean) => {
    setPixelPerfect(on);
    try { localStorage.setItem(PIXEL_PERFECT_KEY, on ? '1' : '0'); } catch { /* not kept */ }
  }, []);
  const pixelPerfectId = useId();
  const pendingFillRef = useRef<{ x: number; y: number } | null>(null);
  // Line and Rectangle: the drag's start and end, the Filled option, and the
  // readout by the pointer (length, or width by height).
  const [rectFilled, setRectFilled] = useState(false);
  const rectFilledRef = useRef(false);
  useEffect(() => { rectFilledRef.current = rectFilled; }, [rectFilled]);
  const shapeRef = useRef<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [shapeReadout, setShapeReadout] = useState<{ text: string; left: number; top: number } | null>(null);
  // The phone's More tools sheet and a tool's options sheet (A5).
  const [moreOpen, setMoreOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  // ED-06, Replace color (DESIGN 2026-12-01-056): open or not, its From
  // (null until picked), whether the next press on the picture picks From,
  // its To, and the scope it opens with. From 768 px it takes the Tool
  // group's place; below, it is a sheet with no backdrop, so the picture
  // can still be pressed. While it is open a press draws nothing.
  const [replaceUi, setReplaceUi] = useState<{ from: string | null; fromOther?: boolean; picking: boolean; to: string; everywhere: boolean } | null>(null);
  const replaceOpenRef = useRef(false);
  const replacePickingRef = useRef(false);
  const pendingPickRef = useRef<{ x: number; y: number } | null>(null);
  const replaceReturnRef = useRef<() => HTMLElement | null>(() => null);
  const replaceCanvasRef = useRef<HTMLCanvasElement>(null);
  // ED-16, Remap colors (DESIGN's ticket design/tickets/remap-colors.md):
  // open or not, and the remapped frames it previews, by id. It takes the
  // Tool group's place as Replace color does, and the two never open
  // together. While it is open a press draws nothing, and the canvas and
  // the strip show the frames remapped.
  const [remapOpen, setRemapOpen] = useState(false);
  const remapOpenRef = useRef(false);
  const remapReturnRef = useRef<() => HTMLElement | null>(() => null);
  const [remapPreview, setRemapPreview] = useState<ReadonlyMap<string, Uint8ClampedArray> | null>(null);
  const remapPreviewRef = useRef<ReadonlyMap<string, Uint8ClampedArray> | null>(null);
  // The color the last fill replaced (null when it filled see-through
  // pixels), for Fill's "Replace this color everywhere".
  const [lastFillFrom, setLastFillFrom] = useState<string | null>(null);
  const [wide, setWide] = useState(() => typeof window === 'undefined' || window.matchMedia('(min-width: 768px)').matches);
  // DESIGN -081: on a phone the canvas view ends above the sheet and refits
  // to the room above it when the sheet opens or changes height, unless the
  // person moved the view since; the view from before comes back when it
  // closes. The decisions are sheetInset, sheetFitted and sheetClosed
  // (replaceColor.ts); these refs carry them to the fit below.
  const replaceSheetRef = useRef<HTMLDivElement>(null);
  const [replaceInset, setReplaceInset] = useState(0);
  const sheetViewStateRef = useRef(SHEET_VIEW_START);
  const refitAboveSheetRef = useRef(false);
  const restoreViewRef = useRef<SheetView | null>(null);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const on = () => setWide(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  // The "Keyboard shortcuts" list (DESIGN 2026-11-30-049, 7), and what had
  // the focus when it opened.
  const [keysOpen, setKeysOpen] = useState(false);
  const keysReturnRef = useRef<HTMLElement | null>(null);
  const openKeys = useCallback(() => {
    keysReturnRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setKeysOpen(true);
  }, []);
  const closeKeys = useCallback(() => setKeysOpen(false), []);
  // The tool cards (DESIGN's spec design/tickets/editor-tool-cards.md): the
  // off switch, remembered on the device; a card only on a fine pointer; the
  // tip and card beside the rail and IMAGE buttons; the panel's demo, which
  // loads once a tool is picked, so nothing loads when the editor opens; and
  // the IMAGE lines, open the first time on a touch device.
  const coarse = useCoarsePointer();
  const [cardsOn, setCardsOn] = useState(() => typeof window === 'undefined' || readCardsOn(safeStorage()));
  const changeCardsOn = useCallback((on: boolean) => {
    setCardsOn(on);
    writeCardsOn(on, safeStorage());
  }, []);
  const cards = useToolCards(cardsOn && !coarse);
  const [imageLinesOpen, setImageLinesOpen] = useState(() => typeof window !== 'undefined' && imageLinesFirstOpen(window.matchMedia('(pointer: coarse)').matches, safeStorage()));
  useEffect(() => {
    if (imageLinesOpen && coarse) markImageLinesSeen(safeStorage());
  }, [imageLinesOpen, coarse]);
  const moreTriggerRef = useRef<HTMLButtonElement>(null);
  const optionsReturnRef = useRef<HTMLElement | null>(null);
  // Mirror drawing's first-time note (A4).
  const [mirrorNote, setMirrorNote] = useState<string | null>(null);
  // The toolbar and side panel show a fade and a chevron while anything is
  // below their fold; a toolbar too short for its buttons puts Undo and
  // Redo at its top (A5).
  const railRef = useRef<HTMLElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const [railBelow, setRailBelow] = useState(false);
  const [railShort, setRailShort] = useState(false);
  const [panelBelow, setPanelBelow] = useState(false);

  // The Select tool's press: where it began, whether it began on the
  // selection, the keys held, and what it became once it moved far enough
  // to be a drag ('move' the piece, draw a 'rect' or a 'free' shape, or
  // 'none'). A second finger or a cancel undoes a move it made.
  const selPressRef = useRef<{
    pointerId: number;
    client: { x: number; y: number };
    cell: { x: number; y: number };
    inside: boolean;
    shift: boolean;
    alt: boolean;
    touch: boolean;
    kind: null | 'move' | 'rect' | 'free' | 'none';
    combine: CombineMode;
    lifted: boolean;
    from: { x: number; y: number } | null;
    points: Array<[number, number]>;
  } | null>(null);
  // The shape being drawn, shown until the press ends.
  const [selDraft, setSelDraft] = useState<
    null | { kind: 'rect'; x0: number; y0: number; x1: number; y1: number } | { kind: 'free'; points: Array<[number, number]> }
  >(null);
  // The mouse is over the selection (the cursor shows it can be moved).
  const [selHover, setSelHover] = useState(false);
  // Magic fix (DESIGN ticket editor-magic-fix, Part 2): the loop being
  // drawn, in picture pixels (not rounded, so it follows the pointer), and
  // the preview a closed loop leaves: the loop, the pixels a fix would
  // change and the bar's counts. Nothing changes until Fix. The ref holds
  // the preview for the keys.
  const magicPressRef = useRef<{ pointerId: number; points: LoopPoint[] } | null>(null);
  const [magicDraft, setMagicDraft] = useState<LoopPoint[] | null>(null);
  const [magicPreview, setMagicPreview] = useState<MagicPreview | null>(null);
  const magicPreviewRef = useRef<MagicPreview | null>(null);
  // A loop with nothing inside fades (150 ms).
  const [magicFade, setMagicFade] = useState<LoopPoint[] | null>(null);
  const magicFadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Said politely when the bar appears (a screen reader).
  const [magicSay, setMagicSay] = useState('');
  const magicCanvasRef = useRef<HTMLCanvasElement>(null);
  const magicBarRef = useRef<HTMLDivElement>(null);
  // The bar's bottom and top, in px above the canvas area's bottom: above
  // the zoom pill and the frame strip.
  const [magicBarAt, setMagicBarAt] = useState({ bottom: 56, top: 112 });
  const selHoverRef = useRef(false);
  const selTintRef = useRef<HTMLCanvasElement>(null);
  // The Select tool's bars, and how far down the canvas view starts below
  // them (their bottom plus 8 px, from the top of the canvas area).
  const selBarsRef = useRef<HTMLDivElement>(null);
  // "Erase area"'s bar with Every frame on: the strip reaches over the
  // canvas, so the view starts below it as below the Select bars.
  const areaBarsRef = useRef<HTMLDivElement>(null);
  const [selInset, setSelInset] = useState(0);
  // Set when the bars push the canvas view down: a picture shown whole
  // before stays whole below them (the fit below follows it).
  const keepWholeRef = useRef(false);
  // XF-L1: the view before the bars first took room, the view the editor
  // left after making room, and, when the bars go, the view to put back
  // (only if the person left it as the editor set it).
  const barsSavedRef = useRef<ZoomView | null>(null);
  const barsAdjustedRef = useRef<ZoomView | null>(null);
  const barsRestoreRef = useRef<ZoomView | null>(null);
  // XF-L1: how far the frame strip reaches over the canvas area from its
  // bottom (plus 8 px). The view ends above it, so no row of the picture
  // sits under the strip; the zoom control is under the strip too, so the
  // fitted picture keeps only the top's padding below it.
  const [stripInset, setStripInset] = useState(0);
  // The strip's inset as last drawn, for Replace color's sheet (XF-R1).
  const stripInsetRef = useRef(0);
  const stripArrivedRef = useRef(false);
  const padBottomRef = useRef<number>(FIT_PAD_BOTTOM);
  const rootRef = useRef<HTMLDivElement>(null);
  // Mirrors for the window key handler.
  const sheetOpenRef = useRef(false);
  const leaveAskOpenRef = useRef(false);

  // Onion skin (W2): off until the person turns it on; available only when
  // the caller passed neighbours. The decoded neighbours belong to the
  // `onion` sources they were decoded from, so a stale set is never drawn.
  // ED-11: with frames open, onion skin reads the editor's own neighbours.
  const storeFrames = useEditorStore((s) => s.frames);
  const storeLayers = useEditorStore((s) => s.layers);
  // Layers L3: this frame's offset on the active equipment layer, as "x,y"
  // ('' when the active layer is not equipment or sits at 0, 0).
  const equipmentOffsetKey = useEditorStore((s) => {
    const l = s.layers[s.activeLayer], f = s.frames[s.activeFrame];
    if (l?.role !== 'equipment' || !l.equipment || !f) return '';
    const o = offsetOf(l.equipment, f.id);
    return o.x === 0 && o.y === 0 ? '' : `${o.x},${o.y}`;
  });
  const storeActive = useEditorStore((s) => s.activeFrame);
  const onionAvailable = framesMode ? storeFrames.length > 1 : !!onion && onion.back.length + onion.ahead.length > 0;
  const [onionOn, setOnionOn] = useState(false);
  // Neighbours are decoded only once the person first turns onion skin on,
  // so an editor that never uses it holds no extra images.
  const [onionRequested, setOnionRequested] = useState(false);
  const toggleOnion = useCallback(() => {
    setOnionRequested(true);
    setOnionOn((v) => !v);
  }, []);
  const [onionBack, setOnionBack] = useState(ONION_DEFAULT_BACK);
  const [onionAhead, setOnionAhead] = useState(ONION_DEFAULT_AHEAD);
  const [onionOpacity, setOnionOpacity] = useState(ONION_DEFAULT_OPACITY);
  const [onionDecoded, setOnionDecoded] = useState<{
    sources: OnionSources;
    frames: OnionNeighbours<OnionFrame | null>;
  } | null>(null);
  const onionCanvasRef = useRef<HTMLCanvasElement>(null);
  const editorWidth = useEditorStore((s) => s.width);
  const editorHeight = useEditorStore((s) => s.height);
  const onionShown = onionAvailable && onionOn;

  // The line after Clean (DESIGN's ticket leftover-on-open, sections 3, 8,
  // 8.2 and 8.3), from the store's last Clean: its own step showing, then
  // the second press's; Undo, by its button or the toolbar's, walks back.
  const cleanShown = cleanStage > 0 && lastClean && !(cleanLineHidden && cleanLineHidden.clean === lastClean && cleanLineHidden.stage === cleanStage) ? lastClean : null;
  // A note (the last press found nothing, or the picture changed while it
  // read) comes first while it shows; then the last Clean's line, which a
  // press that found nothing leaves standing (AUDIT S7-L2).
  const cleanRow = cleanNote ? { text: cleanNote, after: '', marked: null, undo: false } : cleanShown
    ? cleanLine({ ...cleanShown.done, took: cleanShown.took }, cleanStage === 2 ? cleanShown.more : null)
    : null;
  // While marks stand, a screen reader hears how many (section 8.4.1).
  const cleanCount = !cleanNote && cleanShown && cleanStage === 1 && cleanShown.done.marked > 0 ? markedCountLine(cleanShown.done.marked, cleanShown.done.markedFrames.length) : null;
  // A line with nothing marked to press goes after 10 s; one with marks
  // stays while they do.
  const lineWaits = cleanNote ? true : cleanShown ? cleanStage === 2 || cleanShown.done.marked === 0 : false;
  useEffect(() => {
    if (!lineWaits) return;
    const clean = cleanShown, stage = cleanStage, note = cleanNote;
    const t = setTimeout(() => {
      if (note) setCleanNote(null);
      else if (clean) setCleanLineHidden({ clean, stage });
    }, CLEAN_LINE_MS);
    return () => clearTimeout(t);
  }, [lineWaits, cleanShown, cleanStage, cleanNote]);
  // A note goes at the next edit.
  useEffect(() => useEditorStore.subscribe((st) => st.revision, () => setCleanNote(null)), []);
  // After a press on the line, the focus goes to the button that is there now.
  useEffect(() => {
    const want = cleanFocusRef.current;
    if (!want) return;
    cleanFocusRef.current = null;
    cleanLineRef.current?.querySelector<HTMLButtonElement>(want === 'undo' ? '[data-clean-undo]' : '[data-clean-marked]')?.focus();
  }, [cleanStage]);
  // The marks in the frame showing (section 8): the last Clean's, at once
  // and without Show marks, while its own step shows; else Show marks'
  // preview. Only pixels still holding the color they had are marked.
  const shownFrameId = storeFrames[storeActive]?.id ?? '';
  const cleanMarksNow = useMemo(() => {
    if (cleanStage !== 1 || !lastClean || marksHiddenFor === lastClean) return null;
    const m = lastClean.byFrame.get(shownFrameId);
    const px = useEditorStore.getState().pixels;
    return m && px ? marksStillHeld(px, m.idx, m.rgba) : null;
  }, [cleanStage, lastClean, marksHiddenFor, shownFrameId]);
  const previewNow = showResidue && previewMarks && previewMarks.pixels === useEditorStore.getState().pixels ? previewMarks : null;
  const dashedIdx = cleanMarksNow ?? previewNow?.idx ?? null;
  const dashed = useMemo(() => (dashedIdx && dashedIdx.length > 0 && editorWidth > 0 && editorHeight > 0 ? marksDrawing(dashedIdx, editorWidth, editorHeight, zoom) : null), [dashedIdx, editorWidth, editorHeight, zoom]);
  // The frame strip's amber dots: frames the last Clean marked, with how
  // many pixels, for each tile's name (section 8.4.1).
  const markedFrameIds = useMemo(() => (cleanStage === 1 && lastClean && marksHiddenFor !== lastClean ? new Map([...lastClean.byFrame].map(([id, m]) => [id, m.idx.length])) : null), [cleanStage, lastClean, marksHiddenFor]);
  // The badge's count for a screen reader: the last Clean's, else Show
  // marks' preview of the frame showing (section 8.4.1).
  const marksCount = cleanMarksNow && cleanMarksNow.length > 0 && lastClean ? [lastClean.done.marked, lastClean.done.markedFrames.length] : previewNow && previewNow.idx.length > 0 ? [previewNow.idx.length, 1] : null;

  // Fit (W2): the zoom at which the whole image fits the canvas area, kept
  // current as the area or the image size changes. It drives the "Fit"
  // button and the smallest zoom pinch, wheel and buttons may reach.
  const [fit, setFit] = useState(0);
  const fitRef = useRef(0);
  const minZoomRef = useRef(1);
  // Set when an image opened before the canvas area had a size (no fit
  // known); the first measurement then fits it if it does not fit.
  const openedUnfittedRef = useRef(false);
  // The fit an image opened at (0 when it opened at another zoom). The first
  // measurement with the image's size keeps it fitted if the area changed
  // while the image loaded (W2 audit r2, finding 4).
  const openedFitRef = useRef(0);
  // XF-L1: the zoom the image was offered at, and the view it opened at, so
  // the frame strip arriving just after can open it again in the room above.
  const openingPreferredRef = useRef(0);
  const openedViewRef = useRef<ZoomView | null>(null);
  // The device's pixels per CSS px: below one device pixel per image pixel
  // the layers draw smoothed, since nearest-neighbour would drop whole rows.
  const [dpr, setDpr] = useState(1);
  // Safari's trackpad pinch (gesturestart/gesturechange): the zoom it began
  // at and when its last event came, while one is under way. Null otherwise.
  const safariPinchRef = useRef<{ startZoom: number; at: number } | null>(null);
  // The zoom control (W2, George Nov 4: "more intuitive and just apple
  // product like"): its menu, and the stack's position before a zoom the
  // control asked for, which the layout effect below animates from.
  const [zoomMenuOpen, setZoomMenuOpen] = useState(false);
  // Mirrors zoomMenuOpen for the document listeners below, which outlive a
  // render.
  const zoomMenuOpenRef = useRef(false);
  const zoomMenuRef = useRef<HTMLDivElement>(null);
  const zoomTriggerRef = useRef<HTMLButtonElement>(null);
  // The control, and the canvas area that clips the menu (W2 audit r2,
  // finding 3: the menu's height is capped to the room between them).
  const zoomPillRef = useRef<HTMLDivElement>(null);
  const canvasAreaRef = useRef<HTMLElement>(null);
  const zoomAnimFromRef = useRef<DOMRect | null>(null);
  const zoomAnimRef = useRef<Animation | null>(null);
  const zoomAnimTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Cursor overlay (mirrors brush footprint at canvas-pixel coords).
  const [cursorX, setCursorX] = useState(0);
  const [cursorY, setCursorY] = useState(0);
  const [cursorVisible, setCursorVisible] = useState(false);
  const cursorRafRef = useRef<number | null>(null);

  // Fit-to-viewport zoom on dim changes. Wave 2a resets the committed pan +
  // writes a (0,0) translate transform directly so a fresh frame opens at
  // its natural (flex-centered) position rather than carrying over the prior
  // frame's pan/pinch state. We also clear pendingTransformRef so any stale
  // string staged by a concurrent gesture commit can't leak through the
  // next zoom change (defensive — handles a narrow race where a gesture
  // commits in the same render cycle as a frame change).
  useEffect(() => {
    const maxEditorPx = Math.min(window.innerWidth - 200, window.innerHeight - 200, 640);
    const idealZoom = Math.floor(maxEditorPx / Math.max(frameWidth, frameHeight));
    panRef.current = { x: 0, y: 0 };
    pendingTransformRef.current = null;
    zoomAnimRef.current?.cancel();
    zoomAnimRef.current = null;
    if (stackRef.current) {
      stackRef.current.style.transform = 'translate3d(0px, 0px, 0)';
    }
    // An image too big for that zoom (a whole sheet) opens fitted to the
    // canvas area instead (George, Nov 4: a 1024 sheet opened 4,096 px wide).
    const c = containerRef.current;
    const pad = padBottomRef.current;
    const fit = c ? fitZoom(c.clientWidth, c.clientHeight, frameWidth, frameHeight, pad) : 0;
    const preferred = Math.max(4, Math.min(16, idealZoom));
    const z0 = openingZoom(preferred, fit);
    openingPreferredRef.current = preferred;
    openedUnfittedRef.current = !(fit > 0);
    openedFitRef.current = fit > 0 && Math.abs(z0 - fit) < 1e-9 ? fit : 0;
    // An image that fits above the zoom control opens centred in that space,
    // so the control never covers its bottom edge.
    if (fit > 0 && z0 <= fit + 1e-9) {
      panRef.current = { x: 0, y: fitPanY(pad) };
      if (stackRef.current) {
        stackRef.current.style.transform = `translate3d(0px, ${fitPanY(pad)}px, 0)`;
      }
    }
    openedViewRef.current = { zoom: z0, pan: { ...panRef.current } };
    setZoom(z0);
  }, [frameWidth, frameHeight]);

  // Load frame pixels into the store + extract palette. Reset on unmount so
  // the next editor open gets a clean slate.
  //
  // Fix #5: defensive dimension guardrail. Callers (EditorLanding upload,
  // EditorPage handoff) also check, but this is the last line of defense
  // before any pixel buffer is allocated/copied.
  //
  // Fix #4: if the incoming URL is a blob URL (from UploadZone or the gallery
  // Send-to-Editor path), revoke it AFTER decode — the bytes are now in the
  // store and the browser can release the underlying File/Blob reference.
  useEffect(() => {
    setLoadError(null);

    // Stage 3 restore: a recovered draft carries the full envelope (name,
    // source, frameId, palette) plus raw bytes, so it must go through
    // loadProject, NOT the dataUrl -> loadFrame path, which rebuilds a fresh
    // project (new frameId, empty palette) and would drop the envelope.
    // loadProject re-validates the envelope and cross-checks the byte length,
    // so a corrupt restore fails closed into the loadError UI.
    if (restore) {
      const ok = loadProject(restore.envelope, restore.bytes, restore.frames);
      if (!ok) {
        // Layers L4: an opened .aseprite file goes through here too.
        setLoadError(openedNotice ? ASE_LAYERS_WORDS.readFailed : RECOVERY_FAILED);
      } else {
        // toProject() emits an empty palette, so the controller merged the
        // live palette into the envelope at save time; seed it back here.
        setPalette(restore.envelope.color.palette);
      }
      return () => { reset(); };
    }

    // Pre-flight check on the props' declared dimensions.
    if (!dimsWithinEditorLimits(frameWidth, frameHeight)) {
      setLoadError(editorDimsRejectionMessage(frameWidth, frameHeight, refusalPlace));
      return () => { reset(); };
    }

    // ED-11: an animation's frames. The session cap is checked before any
    // frame is decoded; each frame is drawn at the declared size, as one
    // image is below.
    if (frameSources && frameSources.length > 0) {
      if (!sessionFits(frameWidth, frameHeight, frameSources.length)) {
        setLoadError(sessionRefusal(frameWidth, frameHeight, frameSources.length));
        return () => { reset(); };
      }
      let stopped = false;
      void Promise.all(frameSources.map((f) => loadImage(f.dataUrl))).then((imgs) => {
        if (stopped) return;
        const tmp = document.createElement('canvas');
        tmp.width = frameWidth;
        tmp.height = frameHeight;
        const ctx = tmp.getContext('2d', { willReadFrequently: true })!;
        ctx.imageSmoothingEnabled = false;
        const list = imgs.map((img, i) => {
          ctx.clearRect(0, 0, frameWidth, frameHeight);
          ctx.drawImage(img, 0, 0, frameWidth, frameHeight);
          return { id: frameSources[i].id, durationMs: frameSources[i].durationMs, pixels: new Uint8ClampedArray(ctx.getImageData(0, 0, frameWidth, frameHeight).data) };
        });
        const active = Math.max(0, frameSources.findIndex((f) => f.id === activeFrameId));
        // Image colors from every frame, each color by its best frame
        // (HQ 2026-12-29-404 item 1; DESIGN -405, HQ -407).
        setPalette(paletteFromFrames(list.map((f) => f.pixels), 16));
        if (!useEditorStore.getState().loadFrames(list, frameWidth, frameHeight, { active, source })) {
          setLoadError(sessionRefusal(frameWidth, frameHeight, list.length));
        }
      }, () => {
        if (!stopped) setLoadError('The editor could not read these frames.');
      });
      return () => {
        stopped = true;
        reset();
      };
    }

    const img = new Image();
    let cancelled = false;
    img.onload = () => {
      if (cancelled) return;
      // Double-check against the decoded natural dims in case the props lied.
      if (!dimsWithinEditorLimits(img.naturalWidth, img.naturalHeight)) {
        setLoadError(editorDimsRejectionMessage(img.naturalWidth, img.naturalHeight, refusalPlace));
        return;
      }
      const tmp = document.createElement('canvas');
      tmp.width = frameWidth;
      tmp.height = frameHeight;
      const ctx = tmp.getContext('2d')!;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, 0, 0, frameWidth, frameHeight);
      const imageData = ctx.getImageData(0, 0, frameWidth, frameHeight);

      setPalette(paletteFromFrames([imageData.data], 16));
      loadFrame('current', new Uint8ClampedArray(imageData.data), frameWidth, frameHeight, source);

      if (frameDataUrl.startsWith('blob:')) {
        // We own the consumption side of this blob URL. UploadZone created
        // it; once the bytes are copied into the store, the underlying File
        // can be released.
        URL.revokeObjectURL(frameDataUrl);
      }
    };
    img.src = frameDataUrl;

    return () => {
      cancelled = true;
      reset();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frameDataUrl, frameWidth, frameHeight]);

  // Full image repaint — runs on mount, zoom change, frame load, undo/redo.
  // Wave 1c: visible canvas backing store is NATIVE WxH; the browser handles
  // the upscale via CSS + image-rendering: pixelated, so the work is now
  // zoom-independent (O(W*H) bytes, not O(W*H*zoom^2)). The transparency
  // checkerboard lives in CSS on the canvas element; the grid lives in the
  // overlay canvas — neither is touched here.
  const renderCanvasesFull = useCallback(() => {
    const { pixels, width, height, frames, activeFrame, layers, activeLayer } = useEditorStore.getState();
    if (!pixels || width === 0 || height === 0) return;

    const ec = editorCanvasRef.current;
    if (ec) {
      // Assigning width/height clears the canvas, so only re-size when the
      // native dims actually change (avoids the zoom-change wipe).
      if (ec.width !== width || ec.height !== height) {
        ec.width = width;
        ec.height = height;
      }
      // CSS size carries the visible scale. Backing store stays native.
      ec.style.width = `${width * zoom}px`;
      ec.style.height = `${height * zoom}px`;
      const ctx = ec.getContext('2d')!;
      // ED-16: while Remap colors previews this frame, it is drawn remapped.
      // Layers L1: the visible layers laid down, the layer drawn on live;
      // L2: reference layers at half opacity, on the canvas only.
      const live = remapPreviewRef.current?.get(frames[activeFrame]?.id ?? '') ?? pixels;
      const shown = livePicture(frames[activeFrame], layers, width, height, activeLayer, live, REFERENCE_ALPHA);
      ctx.putImageData(new ImageData(new Uint8ClampedArray(shown), width, height), 0, 0);
    }

    // The residue layer sits exactly over the image: same CSS size. Its
    // backing store is sized when it is drawn (drawResidueOverlay).
    const rc = residueCanvasRef.current;
    if (rc) {
      rc.style.width = `${width * zoom}px`;
      rc.style.height = `${height * zoom}px`;
    }
    // The "Erase area" preview, the selection's tint,
    // Replace color's marks and Magic fix's sit there too.
    for (const layer of [areaCanvasRef.current, selTintRef.current, replaceCanvasRef.current, magicCanvasRef.current, offPaletteCanvasRef.current]) {
      if (!layer) continue;
      layer.style.width = `${width * zoom}px`;
      layer.style.height = `${height * zoom}px`;
    }

    // The onion layer sits exactly under the image: same CSS size. Its
    // backing store is sized when it is drawn.
    const oc = onionCanvasRef.current;
    if (oc) {
      oc.style.width = `${width * zoom}px`;
      oc.style.height = `${height * zoom}px`;
    }

    const pc = previewCanvasRef.current;
    if (pc && ec) {
      pc.width = width;
      pc.height = height;
      const ctx = pc.getContext('2d')!;
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, width, height);
      // Source from the visible canvas (now native res) — the off-screen
      // stage canvas is gone in Wave 1c.
      ctx.drawImage(ec, 0, 0);
    }
  }, [zoom]);
  // The latest full repaint, for Remap colors' preview (a stable callback).
  const renderFullRef = useRef(renderCanvasesFull);
  useEffect(() => { renderFullRef.current = renderCanvasesFull; }, [renderCanvasesFull]);

  // Per-event patch — writes only the dirty sub-region at native resolution.
  // Wave 1c: ONE putImageData straight to the visible canvas (which is native
  // res now), no stage, no scaled drawImage. This is the real-time erase fix:
  // putImageData REPLACES bytes (no source-over composite), so alpha=0 pixels
  // become transparent immediately — the CSS-bg checkerboard shows through
  // during the drag, not just after stroke-end.
  const patchDirtyRect = useCallback((rect: DirtyRect) => {
    const { pixels, width, height, frames, activeFrame, layers, activeLayer } = useEditorStore.getState();
    if (!pixels || width === 0 || height === 0) return;
    const ec = editorCanvasRef.current;
    if (!ec) return;
    if (ec.width !== width || ec.height !== height) {
      // Visible canvas not yet sized for these dims (race with a fresh load);
      // bootstrap with a full render then bail — the patch is included in the
      // bytes the full render just wrote.
      renderCanvasesFull();
      return;
    }

    // Build a small ImageData containing only the dirty sub-region (row-by-row
    // copy because the source rows aren't contiguous in the full-frame buffer;
    // Layers L1: the visible layers laid down there, the layer drawn on live).
    const subData = liveRegion(frames[activeFrame], layers, width, rect, activeLayer, pixels, REFERENCE_ALPHA);
    const subImageData = new ImageData(subData, rect.w, rect.h);

    // Single native-res write.
    const ctx = ec.getContext('2d')!;
    ctx.putImageData(subImageData, rect.x, rect.y);

    // Preview canvas — source from the visible canvas (also native res).
    const pc = previewCanvasRef.current;
    if (pc) {
      const pctx = pc.getContext('2d')!;
      pctx.imageSmoothingEnabled = false;
      pctx.clearRect(0, 0, width, height);
      pctx.drawImage(ec, 0, 0);
    }
  }, [renderCanvasesFull]);

  // Grid overlay geometry. Called on mount, zoom change and dims/frame-load
  // change. Lines are 1 CSS px at every pixel boundary from x = 0 to
  // x = width - 1 (and the same for y), as the canvas drew them; below 4x
  // there is no grid, since it would only gray the image.
  const drawGridOverlay = useCallback(() => {
    const { width, height } = useEditorStore.getState();
    const ov = overlayRef.current;
    if (!ov || width === 0 || height === 0) return;
    ov.style.width = `${width * zoom}px`;
    ov.style.height = `${height * zoom}px`;
    if (zoom < 4) {
      ov.style.backgroundImage = 'none';
      return;
    }
    const line = 'rgba(255, 255, 255, 0.08)';
    ov.style.backgroundImage =
      `linear-gradient(to right, ${line} 1px, transparent 1px), ` +
      `linear-gradient(to bottom, ${line} 1px, transparent 1px)`;
    ov.style.backgroundSize = `${zoom}px ${zoom}px`;
  }, [zoom]);

  // "Show leftover background": scan the pixels as they are now and mark
  // what a clean would change (the store's scan, as Clean reads it), in
  // slices so a big sheet's first scan never holds the page (HQ
  // 2026-12-30-069). Reads the store at call time, and a newer scan, a
  // change to the pixels or Show turned off stops an older one, so the
  // marks are always the newest pixels', never an older copy's.
  const overlayRunRef = useRef(0);
  const drawResidueOverlay = useCallback(() => {
    if (!residueCanvasRef.current) return;
    const run = ++overlayRunRef.current;
    // What Clean would take, solid, and what it would mark, dashed: pink,
    // the key colors and white (DESIGN's ticket leftover-on-open, sections 7
    // and 8). In slices; a newer scan or Show turned off stops an older one.
    const at = useEditorStore.getState().pixels;
    void useEditorStore.getState().scanCleanInSlices(() => run !== overlayRunRef.current || !showResidueRef.current).then((v) => {
      const rc = residueCanvasRef.current;
      if (!rc || run !== overlayRunRef.current) return;
      if (!v) {
        // No picture: no marks. A picture changed meanwhile is scanned again.
        if (!useEditorStore.getState().pixels) {
          rc.getContext('2d')?.clearRect(0, 0, rc.width, rc.height);
          setPreviewMarks(null);
        }
        return;
      }
      const { width, height } = v;
      if (rc.width !== width || rc.height !== height) {
        rc.width = width;
        rc.height = height;
      }
      const solid = cleanOverlay(width, height, v.scan, v.white);
      let any = v.marked.length > 0;
      for (let i = 3; !any && i < solid.length; i += 4) if (solid[i] !== 0) any = true;
      rc.getContext('2d')!.putImageData(new ImageData(solid, width, height), 0, 0);
      setPreviewMarks(at ? { pixels: at, idx: v.marked, any } : null);
    });
  }, []);

  // After any pixel change while the layer is on, scan once the edits pause.
  const scheduleResidueOverlay = useCallback(() => {
    if (!showResidueRef.current) return;
    if (residueTimerRef.current !== null) clearTimeout(residueTimerRef.current);
    residueTimerRef.current = setTimeout(() => {
      residueTimerRef.current = null;
      if (showResidueRef.current) drawResidueOverlay();
    }, RESIDUE_RESCAN_MS);
  }, [drawResidueOverlay]);

  // A wholesale change: drop any pending scan and mark the new pixels now.
  const redrawResidueOverlayNow = useCallback(() => {
    if (!showResidueRef.current) return;
    if (residueTimerRef.current !== null) {
      clearTimeout(residueTimerRef.current);
      residueTimerRef.current = null;
    }
    drawResidueOverlay();
  }, [drawResidueOverlay]);

  const toggleShowResidue = useCallback(() => {
    const next = !showResidueRef.current;
    showResidueRef.current = next;
    if (residueTimerRef.current !== null) {
      clearTimeout(residueTimerRef.current);
      residueTimerRef.current = null;
    }
    if (next) drawResidueOverlay();
    else {
      // Show marks turned off puts the last Clean's marks away too (section 8).
      setPreviewMarks(null);
      setMarksHiddenFor(useEditorStore.getState().lastClean);
    }
    setShowResidue(next);
  }, [drawResidueOverlay]);
  // Opened from the result card's "See it in the editor": what its Clean
  // left becomes the editor's marks, with their line, once the frames are in
  // (HQ 2026-12-30-093). They go at the next edit, as the others do.
  const marksOpenedRef = useRef(false);
  useEffect(() => {
    if (!openMarks || marksOpenedRef.current || !hasPixels) return;
    marksOpenedRef.current = true;
    useEditorStore.getState().takeMarks(openMarks);
  }, [openMarks, hasPixels]);

  // The opening line (sections 1 and 2): for the AI's own pictures, not on
  // Attack or Destroy, the first time the draft opens until it is answered.
  // The one Clean's scan, on every frame as it opened, in slices; nothing
  // shows while it runs, and nothing is said when it would take nothing
  // (marks alone never bring the line).
  useEffect(() => {
    if (openingRanRef.current || !hasPixels || openMarks) return;
    openingRanRef.current = true;
    const st = useEditorStore.getState();
    if (!openingWanted(source?.kind, st.tags.map((t) => t.name)) || openingAnswered(draftKey, safeStorage())) return;
    const live = st.getFrames();
    const pics = live.length > 0 ? live.map((f) => f.pixels) : st.pixels ? [st.pixels] : [];
    const ids = live.length > 0 ? live.map((f) => f.id) : [''];
    if (pics.length === 0) return;
    void cleanSheetInSlices(pics, st.width, st.height, turnIfDue, () => !aliveRef.current).then((r) => {
      if (!r || !aliveRef.current) return;
      const frames = r.frames.flatMap((f, i) => (f.taken > 0 ? [i + 1] : []));
      if (frames.length > 0) setOpening({ rec: recordedClean(pics, r), ids, frames });
    });
  }, [hasPixels, openMarks, source, draftKey]);
  const openingShown = opening !== null && !openingDone;
  const openingShownRef = useRef(false);
  useEffect(() => {
    openingShownRef.current = openingShown;
  }, [openingShown]);
  // Answered, for good: cleaned, or "Not a problem" (section 1).
  const answerOpeningLine = useCallback(() => {
    setOpeningDone(true);
    answerOpening(draftKey, safeStorage());
  }, [draftKey]);

  // The off-palette flag counts the picture as Save writes it: the frame
  // drawn on, its visible layers laid down, reference layers never (BUILD-2
  // 2026-12-21-016). Read at call time, so a count after more edits is of
  // the newest pixels. "Show them" marks the same pixels.
  const refreshOffPalette = useCallback(() => {
    const st = useEditorStore.getState();
    const project = palettesRef.current.project?.colors ?? null;
    const shown = project ? useEditorStore.getState().getShownPixels() : null;
    const o = shown && project ? offPalette(shown, project) : null;
    const next = o && o.pixels > 0 ? { pixels: o.pixels, colors: o.colors } : null;
    const prevOff = offPalRef.current;
    offPalRef.current = next;
    setOffPal((prev) => (prev?.pixels === next?.pixels && prev?.colors === next?.colors ? prev : next));
    // Between none and some, the read-out says so; a count that changes
    // while the flag stays up is not said. Nothing outside: the flag goes,
    // and "Show them" with it.
    const step = flagStep(prevOff, next, showOffPaletteRef.current, !!project, st.frames.length > 1);
    if (step.say !== null) setOffPalSay(step.say);
    if (step.show !== showOffPaletteRef.current) {
      showOffPaletteRef.current = step.show;
      setShowOffPalette(step.show);
    }
    const c = offPaletteCanvasRef.current;
    if (!c) return;
    if (o && next && showOffPaletteRef.current) {
      const { width, height } = useEditorStore.getState();
      if (c.width !== width || c.height !== height) {
        c.width = width;
        c.height = height;
      }
      c.getContext('2d')?.putImageData(new ImageData(offPaletteOverlay(o.mask), width, height), 0, 0);
    } else {
      c.getContext('2d')?.clearRect(0, 0, c.width, c.height);
    }
  }, []);

  // What the offer counts: the colors Remap colors will list on the layer
  // it names, from the frames it starts on, that are outside the project
  // palette, so "Preview snap" covers all it names (AUDIT p4 r1 M1). That
  // layer is the one drawn on, or, when that one is clean, the first shown
  // art layer with colors outside (DESIGN 2026-12-24-028). With several art
  // layers it names it.
  const offerCount = useCallback((): { n: number; layer: string | null; layerIndex: number; many: boolean } | null => {
    const project = palettesRef.current.project;
    const st = useEditorStore.getState();
    if (!project || !st.pixels) return null;
    const scope = snapScope(st.selectedFrameIds.length, st.frames.length);
    const { layer: k, n } = snapOfferLayer(st.activeLayer, st.layers, (j) => countOutside(st.remapColorsInLayer(scope, j).map((c) => c.key), project.colors));
    const art = st.layers.filter((l) => l.role !== 'reference');
    return { n, layer: art.length > 1 ? st.layers[k]?.name ?? null : null, layerIndex: k, many: scopeFrames(scope, st.selectedFrameIds.length, st.frames.length) > 1 };
  }, []);

  // The snap offer, on opening art: once per art, only while "Snap new art
  // to the project palette" is on. Checked once, when the art's pixels are
  // first there.
  const offerSnapOnOpen = useCallback(() => {
    if (openCheckedRef.current || !useEditorStore.getState().pixels) return;
    openCheckedRef.current = true;
    const { project, projectSetting } = palettesRef.current;
    const o = offerCount();
    if (!o || !shouldOffer(o.n, true, projectSetting.snapNew, offeredArt.has(draftKey)) || !project) return;
    offeredArt.add(draftKey);
    offerUpRef.current = true;
    setSnapOffer(o);
  }, [draftKey, offerCount]);

  // While it is up, the offer recounts as the art, the layer or the frames
  // change, and goes when nothing is left.
  const recountOffer = useCallback(() => {
    const o = offerCount();
    if (!o || o.n === 0) {
      setSnapOffer(null);
      offerUpRef.current = false;
      return;
    }
    setSnapOffer((prev) => (prev && prev.n === o.n && prev.layer === o.layer && prev.layerIndex === o.layerIndex && prev.many === o.many ? prev : o));
  }, [offerCount]);

  const scheduleOffPalette = useCallback(() => {
    if (offPaletteTimerRef.current !== null) clearTimeout(offPaletteTimerRef.current);
    offPaletteTimerRef.current = setTimeout(() => {
      offPaletteTimerRef.current = null;
      refreshOffPalette();
      if (offerUpRef.current) recountOffer();
      offerSnapOnOpen();
    }, OFF_PALETTE_RESCAN_MS);
  }, [refreshOffPalette, offerSnapOnOpen, recountOffer]);

  // A pixel change, a layer shown or hidden, another frame: count again
  // once the edits pause. So does a change of project palette.
  useEffect(() => {
    const unsubs = [
      useEditorStore.subscribe((s) => s.pixels, scheduleOffPalette),
      useEditorStore.subscribe((s) => s.layers, scheduleOffPalette),
      useEditorStore.subscribe((s) => s.activeFrame, scheduleOffPalette),
      // The offer counts the layer drawn on, from the frames Remap starts on.
      useEditorStore.subscribe((s) => s.activeLayer, scheduleOffPalette),
      useEditorStore.subscribe((s) => s.selectedFrameIds, scheduleOffPalette),
    ];
    return () => {
      for (const u of unsubs) u();
      if (offPaletteTimerRef.current !== null) {
        clearTimeout(offPaletteTimerRef.current);
        offPaletteTimerRef.current = null;
      }
    };
  }, [scheduleOffPalette]);
  useEffect(() => {
    palettesRef.current = palettes;
    scheduleOffPalette();
  }, [palettes, scheduleOffPalette]);

  // A ramp shift is one act (HQ 2026-12-26-042): the editor's own Undo and
  // Redo of its recolor (Ctrl+Z, the toolbar) put the palette back and shift
  // it again with the art, but only while the palette is as the shift left
  // it; once the history moves on, or the palette changed some other way,
  // the watch ends (AUDIT p5 r4 M1).
  useEffect(() => useEditorStore.subscribe((st, prev) => {
    const ws = rampWatchesRef.current;
    if (ws.length === 0 || (st.historyIndex === prev.historyIndex && st.historyDocs === prev.historyDocs && st.historyStack === prev.historyStack)) return;
    const { flips, gone } = rampFollow(ws.map((w) => ({ at: markAt(st, w.token), side: w.side })), st.historyIndex);
    if (flips.length === 0 && gone.length === 0) return;
    const book = palettesRef.current;
    // Each palette as the flips leave it, since the book's own list shows a
    // replacement only after the next render.
    const now = new Map<string, SavedPalette>();
    const drop = new Set(gone);
    for (const f of flips) {
      const w = ws[f.i];
      const current = now.get(w.after.id) ?? book.palettes.find((p) => p.id === w.after.id) ?? null;
      if (f.to === 'before') {
        if (current && shiftUndoStands(current, w.after)) { const next = undoShift(current, w.before); book.replacePalette(next); now.set(w.after.id, next); w.side = 'before'; } else drop.add(f.i);
      } else if (current && shiftUndoStands(current, w.before)) { const next = undoShift(current, w.after); book.replacePalette(next); now.set(w.after.id, next); w.side = 'after'; } else drop.add(f.i);
    }
    if (drop.size > 0) rampWatchesRef.current = ws.filter((_, k) => !drop.has(k));
  }), []);

  const toggleShowOffPalette = useCallback(() => {
    const next = !showOffPaletteRef.current;
    showOffPaletteRef.current = next;
    setShowOffPalette(next);
    refreshOffPalette();
  }, [refreshOffPalette]);



  // "Erase area": mark the run a click on the hovered cell would erase.
  // Reads the store, the tool and the tolerance at draw time, so a redraw
  // after an erase, a stroke or a tolerance change marks the newest run.
  const drawAreaPreview = useCallback(() => {
    const ac = areaCanvasRef.current;
    if (!ac) return;
    const st = useEditorStore.getState();
    const { pixels, width, height } = st;
    const at = areaHoverRef.current;
    // Every frame: the plan for the strip and the count (null when nothing
    // is marked, so the strip shows the frames plain).
    const every = eraseEveryRef.current && st.frames.length > 1 && toolRef.current === 'erasearea';
    const plan = every && at && pixels ? st.eraseAreaPlan(at.x, at.y, eraseToleranceRef.current, [...everyLeftOutRef.current]) : null;
    setEveryPlan((old) => (samePlan(old, plan) ? old : plan));
    if (!pixels || width === 0 || height === 0 || !at || toolRef.current !== 'erasearea') {
      ac.getContext('2d')?.clearRect(0, 0, ac.width, ac.height);
      return;
    }
    if (ac.width !== width || ac.height !== height) {
      ac.width = width;
      ac.height = height;
    }
    const { mask } = floodRegion(pixels, width, height, at.x, at.y, eraseToleranceRef.current);
    ac.getContext('2d')!.putImageData(new ImageData(residueOverlay(mask, width, height), width, height), 0, 0);
  }, []);

  const scheduleAreaPreview = useCallback(() => {
    if (areaRafRef.current !== null) return;
    areaRafRef.current = requestAnimationFrame(() => {
      areaRafRef.current = null;
      drawAreaPreview();
    });
  }, [drawAreaPreview]);

  // The tool and the tolerance: kept for the handlers outside render, and
  // the preview follows them.
  useEffect(() => {
    toolRef.current = tool;
    if (tool !== 'erasearea') areaHoverRef.current = null;
    everyLeftOutRef.current = new Set();
    setEveryLeftOut(everyLeftOutRef.current);
    drawAreaPreview();
  }, [tool, drawAreaPreview]);
  const chooseEvery = useCallback((on: boolean) => {
    eraseEveryRef.current = on;
    setEraseEvery(on);
    everyLeftOutRef.current = new Set();
    setEveryLeftOut(everyLeftOutRef.current);
    drawAreaPreview();
  }, [drawAreaPreview]);
  const toggleLeftOut = useCallback((id: string) => {
    const next = new Set(everyLeftOutRef.current);
    if (next.has(id)) next.delete(id); else next.add(id);
    everyLeftOutRef.current = next;
    setEveryLeftOut(next);
    drawAreaPreview();
  }, [drawAreaPreview]);
  useEffect(() => {
    eraseToleranceRef.current = eraseTolerance;
    drawAreaPreview();
  }, [eraseTolerance, drawAreaPreview]);

  // Onion skin: decode the neighbours once per set of sources. A decode
  // that finishes after the sources changed or the editor closed is
  // dropped (decodeOnionSources asks isCurrent at the end).
  useEffect(() => {
    if (!onionRequested || !onion || onion.back.length + onion.ahead.length === 0) return;
    let current = true;
    void decodeOnionSources(onion, decodeImageToFrame, () => current).then((frames) => {
      if (frames && current) setOnionDecoded({ sources: onion, frames });
    });
    return () => {
      current = false;
    };
  }, [onion, onionRequested]);

  // Draw the onion layer whenever what it shows changes. Neighbours never
  // change while a frame is edited, so strokes do not redraw it, and zoom
  // does not either: renderCanvasesFull sets the layer's CSS size.
  useEffect(() => {
    const oc = onionCanvasRef.current;
    if (!oc) return;
    const own = (k: number) => {
      const f = storeFrames[storeActive + k];
      // Layers L1: a neighbour as shown, its visible layers laid down.
      return f ? { pixels: frameShown(f, storeLayers, editorWidth, editorHeight), width: editorWidth, height: editorHeight } : null;
    };
    const frames = framesMode
      ? { back: [own(-1), own(-2), own(-3)], ahead: [own(1), own(2), own(3)] }
      : onionDecoded && onionDecoded.sources === onion ? onionDecoded.frames : null;
    if (!onionShown || !frames || editorWidth <= 0 || editorHeight <= 0) {
      oc.getContext('2d')?.clearRect(0, 0, oc.width, oc.height);
      return;
    }
    if (oc.width !== editorWidth || oc.height !== editorHeight) {
      oc.width = editorWidth;
      oc.height = editorHeight;
    }
    const layer = onionLayer(frames, editorWidth, editorHeight, { back: onionBack, ahead: onionAhead, opacity: onionOpacity });
    oc.getContext('2d')!.putImageData(new ImageData(layer, editorWidth, editorHeight), 0, 0);
  }, [onion, onionDecoded, onionShown, onionBack, onionAhead, onionOpacity, editorWidth, editorHeight, framesMode, storeFrames, storeActive, storeLayers]);

  // Pixel subscription — fires outside React reconciliation, no re-render.
  // Subscribes to `pixels` (always changes reference on any pixel mutation),
  // then reads `lastDirtyRect` via getState to decide between full vs patch.
  // We subscribe to pixels (not lastDirtyRect) so wholesale replacements
  // — undo/redo, which set lastDirtyRect: null — still trigger the listener
  // even when prior lastDirtyRect was also null (Object.is would miss that).
  // Layers L1: hiding, showing or moving a layer changes the picture without
  // changing the buffer drawn on: repaint it whole.
  useEffect(() => useEditorStore.subscribe((s) => s.layers, () => renderFullRef.current()), []);
  // "Erase area": a layer locked, hidden or made a reference changes what a
  // click would do, so the marks and Every frame's strip follow it
  // (REV 2026-12-27-097 REV-EF-M2).
  useEffect(() => useEditorStore.subscribe((s) => s.layers, () => { if (areaHoverRef.current) scheduleAreaPreview(); }), [scheduleAreaPreview]);

  useEffect(() => {
    renderCanvasesFull();
    drawGridOverlay();
    const unsub = useEditorStore.subscribe(
      (s) => s.pixels,
      () => {
        const rect = useEditorStore.getState().lastDirtyRect;
        if (rect === null) {
          renderCanvasesFull();
          // Wholesale change may be a frame load with new dims — refresh grid.
          drawGridOverlay();
        } else {
          patchDirtyRect(rect);
        }
        if (rect === null) redrawResidueOverlayNow();
        else scheduleResidueOverlay();
        if (areaHoverRef.current) scheduleAreaPreview();
      }
    );
    return unsub;
  }, [renderCanvasesFull, patchDirtyRect, drawGridOverlay, scheduleResidueOverlay, redrawResidueOverlayNow, scheduleAreaPreview]);

  // Re-render on zoom change (image canvas's CSS size + overlay's full
  // geometry). Wave 2a: this MUST be a layout effect so the canvas CSS size
  // updates BEFORE paint and BEFORE the pendingTransformRef flush effect
  // (declared after this one) writes the post-commit transform. Together,
  // both updates land in the same pre-paint phase, eliminating the
  // intermediate "old size + new no-scale transform" frame.
  useLayoutEffect(() => {
    renderCanvasesFull();
    drawGridOverlay();
  }, [zoom, renderCanvasesFull, drawGridOverlay]);

  // Close the mobile Colors sheet if the viewport grows to md+ (e.g. rotate
  // to landscape), where the desktop sidepanel takes over and an open sheet
  // would be a stranded overlay.
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const handler = () => {
      if (!mq.matches) return;
      setSheetOpen(false);
      setMoreOpen(false);
      setOptionsOpen(false);
    };
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  // Opening the Colors sheet moves the focus into it; closing it (Done,
  // Escape, the backdrop) gives the focus back to the Colors button (SB-29).
  const sheetWasOpenRef = useRef(false);
  useEffect(() => {
    if (sheetOpen) {
      sheetWasOpenRef.current = true;
      colorsSheetRef.current?.focus();
    } else if (sheetWasOpenRef.current) {
      sheetWasOpenRef.current = false;
      colorsTriggerRef.current?.focus();
    }
  }, [sheetOpen]);

  // While the mobile Colors sheet is open it keeps the keyboard. Escape
  // closes the sheet alone: caught on the window before the frame editor's
  // Dialog hears it, which closed the editor too (AUDIT editor batch 2 r1,
  // L1). Tab and Shift+Tab go round the sheet's own controls instead of out
  // to the page behind its backdrop (L2). Keys aimed at a question opened
  // over it (the leave question) are left alone.
  useEffect(() => {
    if (!sheetOpen) return;
    const onKey = (e: KeyboardEvent) => {
      const sheet = colorsSheetRef.current;
      const target = e.target as Node | null;
      if (!sheet || !(target === document.body || (target && sheet.contains(target)))) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setSheetOpen(false);
        return;
      }
      if (e.key !== 'Tab') return;
      const items = tabbableIn(sheet);
      const next = nextTrapIndex(items.length, items.indexOf(document.activeElement as HTMLElement), e.shiftKey);
      e.preventDefault();
      if (next >= 0) items[next].focus();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [sheetOpen]);

  // Wave 2a commit contract: when a gesture/wheel committer wants to atomic-
  // ally swap the wrapper transform from `translate(p) scale(s)` to
  // `translate(p')`, it stages the new transform string in pendingTransformRef
  // and calls setZoom(newZoom). React commits the new zoom -> the zoom-change
  // effects run renderCanvasesFull (resizing the canvas CSS to native*newZoom)
  // -> THIS layout effect writes the staged transform. All in one frame
  // before paint, so the user never sees an intermediate-state flicker.
  useLayoutEffect(() => {
    if (pendingTransformRef.current !== null && stackRef.current) {
      stackRef.current.style.transform = pendingTransformRef.current;
      pendingTransformRef.current = null;
    }
  }, [zoom]);

  // The zoom control's changes animate (W2): after the new size and place are
  // committed above, the stack is shown back where it was and eased into
  // place (a FLIP, with the Web Animations API, so the inline transform always
  // holds the final place). Only the control animates; the wheel and pinches
  // cancel an animation in flight. A stack larger than ZOOM_ANIM_MAX_PX is
  // not animated (a layer thousands of px wide may fail to composite, which
  // left a CSS transition stuck at its start in Chromium), and whatever
  // happens to an animation, the final place holds within 250 ms.
  useLayoutEffect(() => {
    const from = zoomAnimFromRef.current;
    zoomAnimFromRef.current = null;
    const st = stackRef.current;
    if (!from || !st || typeof st.animate !== 'function') return;
    const to = st.getBoundingClientRect();
    if (from.width <= 0 || to.width <= 0) return;
    if (Math.max(from.width, from.height, to.width, to.height) > ZOOM_ANIM_MAX_PX) return;
    const { x, y } = panRef.current;
    zoomAnimRef.current?.cancel();
    const anim = st.animate(
      [
        { transform: `translate3d(${x + from.left - to.left}px, ${y + from.top - to.top}px, 0) scale(${from.width / to.width})` },
        { transform: `translate3d(${x}px, ${y}px, 0)` },
      ],
      { duration: 160, easing: 'ease-out' }
    );
    zoomAnimRef.current = anim;
    const done = () => {
      anim.cancel();
      if (zoomAnimRef.current === anim) zoomAnimRef.current = null;
    };
    anim.onfinish = done;
    if (zoomAnimTimerRef.current !== null) clearTimeout(zoomAnimTimerRef.current);
    zoomAnimTimerRef.current = setTimeout(() => {
      zoomAnimTimerRef.current = null;
      done();
    }, 250);
  }, [zoom]);

  const cancelZoomAnimation = useCallback(() => {
    if (zoomAnimTimerRef.current !== null) {
      clearTimeout(zoomAnimTimerRef.current);
      zoomAnimTimerRef.current = null;
    }
    zoomAnimFromRef.current = null;
    zoomAnimRef.current?.cancel();
    zoomAnimRef.current = null;
  }, []);

  // Bound the committed pan to the viewport.
  //   Canvas LARGER than viewport on an axis: bound so the canvas still covers
  //     the viewport (edge can't pass center) — can't shove it off-screen.
  //   Canvas SMALLER (fits): let it slide within the viewport (stay fully
  //     visible) so you can pan to a feature near an edge, instead of locking
  //     it dead-center. |W*zoom - vp| handles both with one expression.
  //   Behavior note: zoom-OUT no longer auto-recenters via gesture (it stays
  //     where you left it, bounded); the zoom BUTTONS still recenter (pan {0,0}).
  // Valid ONLY where the committed scale is 1 (post-commit zoom + wheel-pan);
  //   NOT during a live pinch (scale != 1, transform-origin 0,0 → pan=0 isn't
  //   "centered"). Never called from the live gesture-move branch.
  const clampPan = useCallback(
    (pan: { x: number; y: number }, zoomLevel: number) => {
      const vp = containerRef.current?.getBoundingClientRect();
      const { width, height } = useEditorStore.getState();
      if (!vp || width === 0 || height === 0) return pan;
      const maxX = Math.abs(width * zoomLevel - vp.width) / 2;
      const maxY = Math.abs(height * zoomLevel - vp.height) / 2;
      return { x: clamp(pan.x, -maxX, maxX), y: clamp(pan.y, -maxY, maxY) };
    },
    []
  );

  // The pan that keeps the image point under a screen point still while the
  // zoom goes from z to z2 (the wheel's and Safari's pinch anchor). local is
  // the screen point relative to the stack's top-left at zoom z. The stack
  // is flex-centred, so its layout origin also moves by dims*(z2 - z)/2, the
  // same correction the touch pinch's commit applies.
  const anchoredPan = useCallback((z: number, z2: number, local: { x: number; y: number }) => {
    const { width, height } = useEditorStore.getState();
    const s = z2 / z;
    return {
      x: panRef.current.x + (1 - s) * local.x + (width * (z2 - z)) / 2,
      y: panRef.current.y + (1 - s) * local.y + (height * (z2 - z)) / 2,
    };
  }, []);

  // Single commit point for the wrapper transform + zoom state. Every
  // committer (gesture-end, wheel zoom, zoom buttons) routes through here so
  // the commit contract is honored in one place:
  //   - If zoom changes, stage the new transform string and call setZoom;
  //     the [zoom]-keyed useLayoutEffect above flushes it AFTER the canvas
  //     CSS size update in the same pre-paint phase (no flicker).
  //   - If zoom is unchanged (idempotent setZoom skips re-render so the
  //     layout effect can't fire), write the transform directly and clear
  //     pendingTransformRef so no stale string carries into the next commit.
  // panRef is always updated to the (clamped) new pan so subsequent gestures
  // pick up the current committed position.
  const commitZoomPan = useCallback(
    (nextZoom: number, nextPan: { x: number; y: number }) => {
      const clampedZoom = clamp(nextZoom, minZoomRef.current, MAX_ZOOM);
      const clampedPan = clampPan(nextPan, clampedZoom);
      panRef.current = clampedPan;
      const transform = `translate3d(${clampedPan.x}px, ${clampedPan.y}px, 0)`;
      if (clampedZoom === zoom) {
        if (stackRef.current) stackRef.current.style.transform = transform;
        pendingTransformRef.current = null;
      } else {
        pendingTransformRef.current = transform;
        setZoom(clampedZoom);
      }
    },
    [zoom, clampPan]
  );

  // Mirrors of the current zoom and commit for callbacks that outlive a
  // render (the ResizeObserver below).
  const zoomRef = useRef(zoom);
  const commitRef = useRef(commitZoomPan);
  useLayoutEffect(() => {
    zoomRef.current = zoom;
    commitRef.current = commitZoomPan;
  });

  // A zoom asked for by the zoom control, its menu or a shortcut: about the
  // centre of the view (the point under the centre stays there) unless a pan
  // is given, and animated unless the person prefers reduced motion.
  const zoomFromControl = useCallback(
    (nextZoom: number, nextPan?: { x: number; y: number }) => {
      const target = clamp(nextZoom, minZoomRef.current, MAX_ZOOM);
      const s = target / zoom;
      const pan = nextPan ?? { x: panRef.current.x * s, y: panRef.current.y * s };
      const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      // Where the stack is on screen now, measured before a running zoom
      // animation is cancelled: a second press while one runs starts from
      // there, not from where the first was heading (W2 audit r2, finding 10).
      const from = target !== zoom && !reduce && stackRef.current ? stackRef.current.getBoundingClientRect() : null;
      cancelZoomAnimation();
      zoomAnimFromRef.current = from;
      commitZoomPan(target, pan);
    },
    [zoom, commitZoomPan, cancelZoomAnimation]
  );

  const zoomToFit = useCallback(() => {
    if (fit > 0) zoomFromControl(Math.min(fit, MAX_ZOOM), { x: 0, y: fitPanY(padBottomRef.current) });
  }, [fit, zoomFromControl]);

  const zoomStep = useCallback(
    (dir: 1 | -1) => zoomFromControl(nextZoomStep(zoom, dir, fit, minZoomRef.current, MAX_ZOOM)),
    [zoom, fit, zoomFromControl]
  );

  // Zoom shortcuts while the editor is open (W2): Cmd (Mac) or Ctrl with +,
  // - and 0 (fit), which replace the browser's page zoom only here; the
  // number keys 1 to 6 for 100% to 3200%, as in Aseprite; Shift+0 for 100%.
  // Outside the editor nothing listens. Not while typing in a field.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const kind = zoomShortcut(e);
      if (kind === null) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      e.preventDefault();
      if (kind === 'fit') zoomToFit();
      else if (kind === 'in' || kind === 'out') zoomStep(kind === 'in' ? 1 : -1);
      else zoomFromControl(kind);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoomToFit, zoomFromControl, zoomStep]);

  useLayoutEffect(() => {
    zoomMenuOpenRef.current = zoomMenuOpen;
  }, [zoomMenuOpen]);

  // Close the zoom menu and give the focus back to its button, as a menu
  // button does (W2 audit r2, finding 5: choosing an item left the focus on
  // the page). Tab closes the menu without this, so the focus moves on.
  const closeZoomMenu = useCallback(() => {
    zoomMenuOpenRef.current = false;
    setZoomMenuOpen(false);
    zoomTriggerRef.current?.focus({ preventScroll: true });
  }, []);

  // Focus a menu item, scrolling only the menu to show it: the canvas area
  // clips the menu and must never scroll itself.
  const focusZoomMenuItem = useCallback((item: HTMLElement) => {
    item.focus({ preventScroll: true });
    const menu = zoomMenuRef.current;
    if (!menu) return;
    const top = item.offsetTop;
    const bottom = top + item.offsetHeight;
    if (top < menu.scrollTop) menu.scrollTop = top;
    else if (bottom > menu.scrollTop + menu.clientHeight) menu.scrollTop = bottom - menu.clientHeight;
  }, []);

  // When the menu opens: its height is capped to the room above the control
  // inside the canvas area, which clips it, and kept so while it is open (a
  // phone turned on its side); then the focus goes to the checked level, or
  // the first item. Written to the element here, before paint, so the focus
  // scrolls the capped menu (W2 audit r2, finding 3).
  useLayoutEffect(() => {
    if (!zoomMenuOpen) return;
    const menu = zoomMenuRef.current;
    if (!menu) return;
    const capToArea = () => {
      const area = canvasAreaRef.current;
      const pill = zoomPillRef.current;
      if (!area || !pill) return;
      menu.style.maxHeight = `${zoomMenuMaxHeight(area.getBoundingClientRect().top, pill.getBoundingClientRect().top)}px`;
    };
    capToArea();
    const first =
      menu.querySelector<HTMLElement>('[aria-checked="true"]') ??
      menu.querySelector<HTMLElement>('[role^="menuitem"]');
    if (first) focusZoomMenuItem(first);
    window.addEventListener('resize', capToArea);
    return () => window.removeEventListener('resize', capToArea);
  }, [zoomMenuOpen, focusZoomMenuItem]);

  // The press that closes the zoom menu only closes it (W2 audit r2, finding
  // 2: it used to paint a pixel; Apple's menus never click through). Neither
  // the press, its click nor a finger that lands while it is down reaches any
  // other handler, so a two-finger touch that closes the menu cannot draw
  // either, and a press on the dialog's backdrop does not also close the
  // editor. A press on the menu or its button works as usual.
  useEffect(() => {
    const held = new Set<number>();
    let eatClickUntil = 0;
    let eatTouchEnd = false;
    const onDown = (e: PointerEvent) => {
      // A new first pointer means the held ones are gone, even if their
      // pointerup was never seen.
      if (held.size > 0 && e.isPrimary) held.clear();
      if (held.size === 0) {
        eatClickUntil = 0;
        eatTouchEnd = false;
        if (!zoomMenuOpenRef.current) return;
        const t = e.target as Node;
        if (zoomMenuRef.current?.contains(t) || zoomTriggerRef.current?.contains(t)) return;
        closeZoomMenu();
      }
      held.add(e.pointerId);
      // A pen (an Apple Pencil) sends touch events too (REV on #46, P3 b).
      if (e.pointerType !== 'mouse') eatTouchEnd = true;
      e.preventDefault();
      e.stopPropagation();
    };
    const onUpOrCancel = (e: PointerEvent) => {
      if (!held.delete(e.pointerId)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.type === 'pointerup') eatClickUntil = performance.now() + 500;
    };
    // On touch screens the click (and the dialog's outside-press check)
    // follow touchend, so it is cancelled too.
    const onTouchEnd = (e: TouchEvent) => {
      if (!eatTouchEnd) return;
      if (e.touches.length === 0) eatTouchEnd = false;
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
    };
    // Only a click from the swallowed press: a keyboard click (detail 0) or
    // one long after it is left alone.
    const onClick = (e: MouseEvent) => {
      if (e.detail === 0 || performance.now() > eatClickUntil) return;
      eatClickUntil = 0;
      e.preventDefault();
      e.stopPropagation();
    };
    // On window, in the capture phase: these run before any listener on the
    // document (the dialog's outside-press check among them), whatever order
    // things mounted in (REV on #46, P3 c). A touchcancel ends the eaten
    // touch like a touchend (P3 b).
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('pointerup', onUpOrCancel, true);
    window.addEventListener('pointercancel', onUpOrCancel, true);
    window.addEventListener('touchend', onTouchEnd, { capture: true, passive: false });
    window.addEventListener('touchcancel', onTouchEnd, { capture: true, passive: false });
    window.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointerup', onUpOrCancel, true);
      window.removeEventListener('pointercancel', onUpOrCancel, true);
      window.removeEventListener('touchend', onTouchEnd, { capture: true });
      window.removeEventListener('touchcancel', onTouchEnd, { capture: true });
      window.removeEventListener('click', onClick, true);
    };
  }, [closeZoomMenu]);

  const onZoomMenuKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeZoomMenu();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
      const items = Array.from(zoomMenuRef.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? []);
      if (items.length === 0) return;
      e.preventDefault();
      const i = items.indexOf(document.activeElement as HTMLElement);
      const next =
        e.key === 'Home' ? 0
        : e.key === 'End' ? items.length - 1
        : e.key === 'ArrowDown' ? (i + 1) % items.length
        : (i - 1 + items.length) % items.length;
      focusZoomMenuItem(items[next]);
    } else if (e.key === 'Tab') {
      setZoomMenuOpen(false);
    }
  }, [closeZoomMenu, focusZoomMenuItem]);

  // Wave 2a desktop wheel:
  //   - ctrl/cmd+wheel = ZOOM, anchored at the cursor (trackpad pinch on
  //     macOS surfaces as ctrlKey wheel).
  //   - plain wheel / two-finger swipe = PAN (replaces the prior scroll-pan
  //     since the viewport is now overflow-hidden). Bounded by clampPan.
  // Attached via addEventListener with { passive: false } because React's
  // synthetic onWheel is passive and preventDefault would no-op.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const handler = (e: WheelEvent) => {
      e.preventDefault();
      cancelZoomAnimation();
      if (e.ctrlKey || e.metaKey) {
        // Safari reports a trackpad pinch as gesture events (below); a ctrl
        // wheel arriving during one is not zoomed twice.
        const pinch = safariPinchRef.current;
        if (pinch && performance.now() - pinch.at < 500) return;
        const s = Math.exp(-e.deltaY * 0.0015);
        const newZoom = clamp(zoom * s, minZoomRef.current, MAX_ZOOM);
        if (newZoom === zoom) return;
        const stackRect = stackRef.current?.getBoundingClientRect();
        if (!stackRect) return;
        commitZoomPan(newZoom, anchoredPan(zoom, newZoom, { x: e.clientX - stackRect.left, y: e.clientY - stackRect.top }));
      } else {
        // Plain wheel / two-finger swipe = pan (clamped). No zoom change, so
        // write the transform directly; no setZoom / pendingTransform needed.
        const newPan = clampPan(
          { x: panRef.current.x - e.deltaX, y: panRef.current.y - e.deltaY },
          zoom
        );
        panRef.current = newPan;
        if (stackRef.current) {
          stackRef.current.style.transform = `translate3d(${newPan.x}px, ${newPan.y}px, 0)`;
        }
      }
    };
    container.addEventListener('wheel', handler, { passive: false });
    return () => container.removeEventListener('wheel', handler);
  }, [zoom, commitZoomPan, clampPan, cancelZoomAnimation, anchoredPan]);

  // Fit (W2): recompute the fitted zoom whenever the canvas area or the
  // image size changes (window resize, the side panel, a new image).
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const update = () => {
      const prev = fitRef.current;
      const pad = padBottomRef.current;
      const f = fitZoom(container.clientWidth, container.clientHeight, editorWidth, editorHeight, pad);
      fitRef.current = f;
      minZoomRef.current = minZoomFor(f);
      setFit(f);
      setDpr(window.devicePixelRatio || 1);
      if (!(f > 0)) return;
      // Not during a pinch: its own commit lands the zoom when the fingers
      // lift, against the new smallest zoom (W2 audit r2, finding 8: a commit
      // here replaced the live pinch under the fingers).
      const pinch = safariPinchRef.current;
      if (gestureRef.current || (pinch && performance.now() - pinch.at < 500)) return;
      // Replace color's sheet closed: the view from before it opened.
      const restore = restoreViewRef.current;
      if (restore) {
        restoreViewRef.current = null;
        refitAboveSheetRef.current = false;
        commitRef.current(restore.zoom, restore.pan);
        return;
      }
      // XF-L1: the bars went and the view is as the editor left it: the
      // view from before they came.
      const barsBack = barsRestoreRef.current;
      if (barsBack) {
        barsRestoreRef.current = null;
        keepWholeRef.current = false;
        commitRef.current(barsBack.zoom, barsBack.pan);
        return;
      }
      // XF-L1: the frame strip came just after the image opened, and the view
      // is still the opening one: open it again in the room above the strip.
      const arrived = stripArrivedRef.current;
      stripArrivedRef.current = false;
      const opened = openedViewRef.current;
      if (arrived && opened && sameZoomView({ zoom: zoomRef.current, pan: panRef.current }, opened)) {
        keepWholeRef.current = false;
        openedFitRef.current = 0;
        openedUnfittedRef.current = false;
        const z1 = openingZoom(openingPreferredRef.current || zoomRef.current, f);
        const pan1 = { x: 0, y: z1 <= f + 1e-9 ? fitPanY(pad) : 0 };
        openedViewRef.current = { zoom: z1, pan: pan1 };
        commitRef.current(z1, pan1);
        return;
      }
      // Replace color's sheet opened or changed height: fit above it.
      const forceFit = refitAboveSheetRef.current;
      refitAboveSheetRef.current = false;
      // Follow the fit: a fitted image stays fitted when the area changes
      // size (including while it loaded, if it opened fitted), a zoom left
      // below the new smallest zoom rises to it, and an image that opened
      // before the area had a size is fitted once it has.
      const z = zoomRef.current;
      const openedAt = openedFitRef.current;
      openedFitRef.current = 0;
      const atFit =
        (prev > 0 && Math.abs(z - Math.min(prev, MAX_ZOOM)) < 1e-6) ||
        (openedAt > 0 && Math.abs(z - openedAt) < 1e-6);
      // The Select tool's bars, or Every frame's strip, just pushed the view
      // down (or the frame strip grew): a picture that was shown whole stays
      // whole, fitted below them if it no longer fits (DESIGN -013), centred
      // again at its zoom if it does (XF-L1).
      const keepWhole = keepWholeRef.current;
      keepWholeRef.current = false;
      const step = keepWhole ? roomTakenStep(z, prev, f, MAX_ZOOM) : 'none';
      // The view each commit leaves, as commitZoomPan clamps it (the zoom
      // state itself only follows on the next render).
      let left: ZoomView | null = null;
      const put = (nz: number, np: { x: number; y: number }) => {
        commitRef.current(nz, np);
        left = { zoom: clamp(nz, minZoomRef.current, MAX_ZOOM), pan: { ...panRef.current } };
      };
      if (forceFit) {
        openedUnfittedRef.current = false;
        put(Math.min(f, MAX_ZOOM), { x: 0, y: fitPanY(pad) });
        sheetViewStateRef.current = sheetFitted(sheetViewStateRef.current, { zoom: clamp(Math.min(f, MAX_ZOOM), minZoomRef.current, MAX_ZOOM), pan: panRef.current });
      } else if (atFit || step === 'fit' || z < minZoomRef.current - 1e-9) {
        openedUnfittedRef.current = false;
        put(Math.min(f, MAX_ZOOM), { x: 0, y: fitPanY(pad) });
      } else if (step === 'centre') {
        put(z, { x: panRef.current.x, y: fitPanY(pad) });
      } else if (openedUnfittedRef.current) {
        openedUnfittedRef.current = false;
        const z1 = openingZoom(z, f);
        if (z1 !== z) put(z1, { x: 0, y: fitPanY(pad) });
      }
      // XF-L1: what the editor left while the bars take room, to tell later
      // whether the person moved the view.
      if (barsSavedRef.current) barsAdjustedRef.current = left ?? { zoom: zoomRef.current, pan: { ...panRef.current } };
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(container);
    return () => ro.disconnect();
  }, [editorWidth, editorHeight]);

  // Safari's trackpad pinch (W2): Safari sends gesturestart, gesturechange
  // and gestureend with a scale from the start of the pinch, not a ctrl
  // wheel as Chrome does, and would zoom the whole page. Zoom the canvas
  // instead, anchored at the pointer, through the same commit as the wheel.
  // The pinch's start zoom lives in a ref, so re-subscribing on every zoom
  // change does not lose it.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    type PinchEvent = Event & { scale?: number; clientX?: number; clientY?: number };
    // On iPhone and iPad, Safari sends these beside the touch events of a
    // two-finger pinch, which the pointer handlers already zoom; only a pinch
    // with no finger on the screen (a trackpad) is handled here.
    const touching = () => pointersRef.current.size > 0 || gestureSessionRef.current;
    const onStart = (e: Event) => {
      e.preventDefault();
      if (touching()) return;
      cancelZoomAnimation();
      safariPinchRef.current = { startZoom: zoom, at: performance.now() };
    };
    const onChange = (e: Event) => {
      e.preventDefault();
      if (touching()) return;
      const start = safariPinchRef.current;
      const ge = e as PinchEvent;
      if (!start || typeof ge.scale !== 'number' || !Number.isFinite(ge.scale) || ge.scale <= 0) return;
      const newZoom = clamp(start.startZoom * ge.scale, minZoomRef.current, MAX_ZOOM);
      if (newZoom === zoom) return;
      const stackRect = stackRef.current?.getBoundingClientRect();
      const box = container.getBoundingClientRect();
      if (!stackRect) return;
      const cx = Number.isFinite(ge.clientX) ? (ge.clientX as number) : box.left + box.width / 2;
      const cy = Number.isFinite(ge.clientY) ? (ge.clientY as number) : box.top + box.height / 2;
      start.at = performance.now();
      commitZoomPan(newZoom, anchoredPan(zoom, newZoom, { x: cx - stackRect.left, y: cy - stackRect.top }));
    };
    const onEnd = (e: Event) => {
      e.preventDefault();
      safariPinchRef.current = null;
    };
    const onBlur = () => {
      safariPinchRef.current = null;
    };
    container.addEventListener('gesturestart', onStart, { passive: false });
    container.addEventListener('gesturechange', onChange, { passive: false });
    container.addEventListener('gestureend', onEnd, { passive: false });
    window.addEventListener('blur', onBlur);
    return () => {
      container.removeEventListener('gesturestart', onStart);
      container.removeEventListener('gesturechange', onChange);
      container.removeEventListener('gestureend', onEnd);
      window.removeEventListener('blur', onBlur);
    };
  }, [zoom, commitZoomPan, cancelZoomAnimation, anchoredPan]);

  // Wave 2a getPixelCoords — accepts a {clientX, clientY} payload (so it
  // works with pointer / wheel / synthetic events) and derives the visual
  // scale FROM THE RECT, not from the React zoom state. This single change
  // makes every tool correct under any pan/zoom/pinch state (spec AD-2).
  // canvas.width is native pixels; rect.width is current CSS pixels under
  // whatever transform chain sits above the canvas.
  const getPixelCoords = useCallback(
    (e: { clientX: number; clientY: number }) => {
      const canvas = editorCanvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      const scale = rect.width / Math.max(1, canvas.width);
      if (scale <= 0) return null;
      const x = Math.floor((e.clientX - rect.left) / scale);
      const y = Math.floor((e.clientY - rect.top) / scale);
      return { x, y };
    },
    []
  );

  // The same point in picture pixels, not rounded down: a free shape's
  // corners snap to the nearest pixel corner.
  const getImagePoint = useCallback(
    (e: { clientX: number; clientY: number }) => {
      const canvas = editorCanvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      const scale = rect.width / Math.max(1, canvas.width);
      if (scale <= 0) return null;
      return { x: (e.clientX - rect.left) / scale, y: (e.clientY - rect.top) / scale };
    },
    []
  );

  // Whether a cell is on the selection: the lifted piece where it now sits,
  // or the selected cells. A cell off the picture can be on a lifted piece.
  const onSelectionAt = useCallback((x: number, y: number) => {
    const { floating: f, selection: sel, width, height } = useEditorStore.getState();
    if (f) {
      const px = x - f.x;
      const py = y - f.y;
      return px >= 0 && py >= 0 && px < f.w && py < f.h && f.mask[py * f.w + px] === 1;
    }
    if (!sel || x < 0 || y < 0 || x >= width || y >= height) return false;
    return sel[y * width + x] === 1;
  }, []);

  // A short line in the editor's status toast (role="status").
  const say = useCallback((text: string, ms = 2000) => {
    if (brushToastTimerRef.current) clearTimeout(brushToastTimerRef.current);
    setBrushToast(text);
    brushToastTimerRef.current = setTimeout(() => setBrushToast(null), ms);
  }, []);

  // "Show marks" (DESIGN design/editor-panel.md, pick 7): one set at a time.
  // Choosing another turns the one showing off first; choosing the one
  // showing hides it. With nothing outside the project palette, there is
  // nothing to mark, and the status line says so.
  const shownMark: MarkKind | null = showResidue ? 'leftover' : showOffPalette ? 'offpalette' : null;
  const pickMark = useCallback((kind: MarkKind) => {
    const now: MarkKind | null = showResidueRef.current ? 'leftover' : showOffPaletteRef.current ? 'offpalette' : null;
    if (kind === 'offpalette' && now !== 'offpalette' && !offPalRef.current) {
      say(ALL_IN_PALETTE_LINE, 3000);
      return;
    }
    const next = chooseMark(now, kind);
    if (showResidueRef.current && next !== 'leftover') toggleShowResidue();
    if (showOffPaletteRef.current && next !== 'offpalette') toggleShowOffPalette();
    if (next === 'leftover' && !showResidueRef.current) toggleShowResidue();
    if (next === 'offpalette' && !showOffPaletteRef.current) toggleShowOffPalette();
  }, [say, toggleShowResidue, toggleShowOffPalette]);
  // Revert to original: one step; with layers it is refused while a layer
  // is locked, and says why (Layers L1).
  const handleRevert = useCallback(() => {
    const why = revertToOriginal();
    if (why) say(why, 3000);
  }, [revertToOriginal, say]);

  // Layers L3: the first change to an equipment drawing in a session says
  // that it changed every frame (DESIGN 2026-12-22-047).
  useEffect(() => useEditorStore.subscribe((st) => st.equipmentNotices, (n) => {
    if (n > 0) say(EQUIPMENT_EVERY_FRAME_LINE, 5000);
  }), [say]);
  // Layers L3 (AUDIT layers-l3 r1 M1): pixels put where the equipment
  // drawing does not reach on this frame are not kept, and the editor says
  // why.
  useEffect(() => useEditorStore.subscribe((st) => st.equipmentLost, (n) => {
    if (n > 0) say(EQUIPMENT_OFF_DRAWING_LINE, 5000);
  }), [say]);

  // Layers L1: a press refused on a hidden or locked layer says why
  // (DESIGN -035).
  useEffect(() => useEditorStore.subscribe((st) => st.drawRefused, () => {
    const st = useEditorStore.getState();
    const why = blockedReason(st.layers[st.activeLayer]);
    if (why) say(why, 3000);
  }), [say]);

  // The palette's lines stay 5 s (PALETTE_LINE_MS). The Colors sheet shows
  // its own, under its menu: this toast sits behind the sheet on a phone
  // (AUDIT ED-09 r3 L1).
  const sayPalette = useCallback((text: string) => say(text, PALETTE_LINE_MS), [say]);

  // Magic fix. The preview is set and cleared here only, so the keys read
  // the one on screen.
  const setMagic = useCallback((p: MagicPreview | null) => {
    magicPreviewRef.current = p;
    setMagicPreview(p);
    // The spoken count goes with the bar.
    if (!p) setMagicSay('');
  }, []);
  // The same words twice in a row are said twice: the line empties first.
  const announceMagic = useCallback((text: string) => {
    setMagicSay('');
    requestAnimationFrame(() => {
      if (magicPreviewRef.current) setMagicSay(text);
    });
  }, []);
  // A closed loop: under LOOP_MIN pixels inside it is dropped with no word
  // (an earlier preview stays); with nothing to fix it fades and the toast
  // says so; otherwise it is the preview. A loop that holds only holes, or
  // spots that look like art, shows the bar too, "No specks here." with its
  // ticks off (HQ 2026-11-11-068 ruling 1; DESIGN 2026-12-02-069, -075).
  const closeMagicLoop = useCallback((points: LoopPoint[]) => {
    const st = useEditorStore.getState();
    const { mask, count } = loopMask(points, st.width, st.height);
    if (count < LOOP_MIN) return;
    const plan = st.magicPlan(mask);
    if (!plan) return;
    const n = plan.removed + plan.filled;
    if (n === 0 && plan.gaps.count === 0 && plan.art.count === 0) {
      setMagic(null);
      if (magicFadeTimerRef.current) clearTimeout(magicFadeTimerRef.current);
      setMagicFade(points);
      magicFadeTimerRef.current = setTimeout(() => setMagicFade(null), 150);
      say(NOTHING_TO_FIX);
      return;
    }
    setMagic(previewOf(points, mask, plan, false, false));
    announceMagic(n > 0 ? fixAnnouncement(n) : noSpecksAnnouncement(plan.gaps.count, plan.art.count));
  }, [say, setMagic, announceMagic]);
  // The bar's ticks: holes, and spots that look like art (DESIGN -075).
  const toggleMagic = useCallback((next: { fillGaps?: boolean; fixArt?: boolean }) => {
    const p = magicPreviewRef.current;
    if (!p) return;
    const fillGaps = next.fillGaps ?? p.fillGaps;
    const fixArt = next.fixArt ?? p.fixArt;
    const plan = useEditorStore.getState().magicPlan(p.mask, { fillGaps, fixArt });
    if (!plan) {
      setMagic(null);
      return;
    }
    setMagic(previewOf(p.points, p.mask, plan, fillGaps, fixArt));
    const n = plan.removed + plan.filled;
    announceMagic(n > 0 ? fixAnnouncement(n) : noSpecksAnnouncement(plan.gaps.count, plan.art.count));
  }, [setMagic, announceMagic]);
  // Fix and Cancel. The focus, if it was on the bar, goes back to the
  // picture so the next Enter or Escape still reaches the editor.
  const endMagic = useCallback(() => {
    const inBar = !!magicBarRef.current?.contains(document.activeElement);
    setMagic(null);
    if (inBar) containerRef.current?.focus({ preventScroll: true });
  }, [setMagic]);
  const fixMagic = useCallback(() => {
    const p = magicPreviewRef.current;
    if (!p || p.removed + p.filled === 0) return;
    const r = useEditorStore.getState().magicFix(p.mask, { fillGaps: p.fillGaps, fixArt: p.fixArt });
    endMagic();
    const n = r.removed + r.filled;
    if (n > 0) say(fixedLine(n));
  }, [endMagic, say]);

  // A tool's button (A5). On a phone, pressing the tool in use again opens
  // its sheet: its line and demo, then its options if it has any (DESIGN's
  // tool cards, section 4); the first time a tool with options is chosen
  // there, a hint says so. A tool chosen in the More tools sheet closes it.
  const narrowRef = useRef(false);
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 359px)');
    const on = () => { narrowRef.current = mq.matches; setNarrow(mq.matches); };
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  const pressTool = useCallback((id: ToolId, el: HTMLElement | null) => {
    const phone = window.matchMedia('(max-width: 767px)').matches;
    const def = toolDef(id);
    if (phone && useEditorStore.getState().activeTool === id && def && def.phone !== 'more' && !(def.phone === 'bar360' && narrowRef.current)) {
      optionsReturnRef.current = el;
      setOptionsOpen(true);
      return;
    }
    setTool(id as Tool);
    setMoreOpen(false);
    if (phone && def && toolHasOptions(id) && def.phone !== 'more') {
      let seen = true;
      try { seen = localStorage.getItem(OPTIONS_HINT_KEY + id) === '1'; localStorage.setItem(OPTIONS_HINT_KEY + id, '1'); } catch { /* storage off: no hint */ }
      if (!seen) say(OPTIONS_HINT(def.label), 3000);
    }
    // A phone has no tooltip: the first time Magic fix is chosen, once per
    // browser, the hint line says how to use it (DESIGN 2026-12-02-069).
    if (phone && id === 'magicfix') {
      let seen = true;
      try { seen = localStorage.getItem(OPTIONS_HINT_KEY + id) === '1'; localStorage.setItem(OPTIONS_HINT_KEY + id, '1'); } catch { /* storage off: no hint */ }
      if (!seen) say(MAGIC_FIX_PHONE_HINT, 3000);
    }
  }, [setTool, say]);
  const closeMore = useCallback(() => setMoreOpen(false), []);
  const [layersOpen, setLayersOpen] = useState(false);
  const layersTriggerRef = useRef<HTMLButtonElement>(null);
  const closeLayers = useCallback(() => setLayersOpen(false), []);
  // An image action or a view chosen in More tools closes the sheet, so the
  // picture shows what it did; Redo and Mirror keep it open (Mirror's own
  // option sits under it).
  const fromMore = (fn: () => unknown) => () => {
    fn();
    setMoreOpen(false);
  };
  const closeOptions = useCallback(() => setOptionsOpen(false), []);
  // The tool in use, when on a phone it lives in More tools (A5).
  const moreSelected = (() => {
    const def = toolDef(tool);
    if (!def) return null;
    return def.phone === 'more' || (def.phone === 'bar360' && narrow) ? def : null;
  })();

  // Mirror drawing on and off (A4), with a note the first time per browser,
  // worded by input.
  const mirrorNoteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toggleMirror = useCallback(() => {
    const on = !useEditorStore.getState().mirror;
    setMirror(on);
    if (!on) {
      setMirrorNote(null);
      return;
    }
    let seen = true;
    try { seen = localStorage.getItem(MIRROR_NOTE_KEY) === '1'; localStorage.setItem(MIRROR_NOTE_KEY, '1'); } catch { /* storage off: no note */ }
    if (seen) return;
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    const phone = window.matchMedia('(max-width: 767px)').matches;
    setMirrorNote(mirrorNoteText(!coarse ? 'keyboard' : phone ? 'phone' : 'tablet'));
    if (mirrorNoteTimerRef.current) clearTimeout(mirrorNoteTimerRef.current);
    mirrorNoteTimerRef.current = setTimeout(() => setMirrorNote(null), 5000);
  }, [setMirror]);

  // The tool column and the side panel: is anything below the fold, and is
  // the column too short for its buttons (A5)? Measured on scroll, resize
  // and when what they hold changes.
  const measureRails = useCallback(() => {
    const desktop = window.matchMedia('(min-width: 768px)').matches;
    const rail = railRef.current;
    if (rail) {
      const over = desktop && rail.scrollHeight > rail.clientHeight + 1;
      setRailShort(over);
      setRailBelow(over && rail.scrollTop + rail.clientHeight < rail.scrollHeight - 2);
    }
    const panel = panelRef.current;
    if (panel) {
      const over = desktop && panel.scrollHeight > panel.clientHeight + 1;
      setPanelBelow(over && panel.scrollTop + panel.clientHeight < panel.scrollHeight - 2);
    }
  }, []);
  useLayoutEffect(() => {
    measureRails();
    const ro = new ResizeObserver(measureRails);
    if (railRef.current) ro.observe(railRef.current);
    if (panelRef.current) ro.observe(panelRef.current);
    window.addEventListener('resize', measureRails);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measureRails);
    };
  }, [measureRails]);
  useEffect(() => {
    measureRails();
  }, [measureRails, tool, mirror, mirrorHorizontal, onionOn, onionAvailable, palette.length, seeThrough, hasPixels]);

  // Done: the piece goes down as one undo step, and the status says how
  // many pixels moved. A selection that was never lifted just ends.
  const doneSelection = useCallback(() => {
    const r = putDownSelection();
    // Layers L3 (DESIGN 2026-12-22-075): on an equipment layer, what fell
    // outside the drawing is said.
    if (r.offDrawing && !r.changed) say(EQUIPMENT_NOTHING_MOVED_LINE);
    else if (r.offDrawing && r.moved > 0) say(equipmentMovedLine(r.moved, r.offDrawing));
    else if (r.changed && r.moved > 0) say(movedLine(r.moved));
  }, [putDownSelection, say]);

  const deleteSelected = useCallback(() => {
    const n = deleteSelection();
    if (n > 0) say(erasedLine(n));
  }, [deleteSelection, say]);

  // ED-06, Replace color. Opening it puts a lifted piece down and closes
  // the phone's sheets; From starts picked (Fill's last color) or waits for
  // a press on the picture; To starts at the current color.
  const openReplace = useCallback((opts: { from?: string | null; everywhere?: boolean; returnTo: () => HTMLElement | null }) => {
    const st = useEditorStore.getState();
    if (!st.pixels) return;
    if (st.floating) doneSelection();
    // Remap colors closes (it changes nothing until applied).
    if (remapOpenRef.current) {
      remapOpenRef.current = false;
      remapReturnRef.current = () => null;
      setRemapOpen(false);
    }
    replaceReturnRef.current = opts.returnTo;
    setMoreOpen(false);
    setOptionsOpen(false);
    setSheetOpen(false);
    const from = opts.from ?? null;
    replaceOpenRef.current = true;
    replacePickingRef.current = from === null;
    pendingPickRef.current = null;
    setReplaceUi({ from, picking: from === null, to: opaqueHex(st.foregroundColor).toLowerCase(), everywhere: !!opts.everywhere });
  }, [doneSelection]);

  // Cancel, or Replace with its status line; the focus goes back where it
  // came from.
  const closeReplace = useCallback((line: string | null) => {
    replaceOpenRef.current = false;
    replacePickingRef.current = false;
    pendingPickRef.current = null;
    setReplaceUi(null);
    if (line) say(line);
    const back = replaceReturnRef.current;
    replaceReturnRef.current = () => null;
    requestAnimationFrame(() => {
      const el = back();
      if (el?.isConnected) el.focus();
    });
  }, [say]);

  const setReplacePicking = useCallback((on: boolean) => {
    replacePickingRef.current = on;
    if (!on) pendingPickRef.current = null;
    setReplaceUi((u) => (u ? { ...u, picking: on } : u));
  }, []);

  // A press on the picture while picking: its color is From, unless the
  // pixel is see-through (that press is ignored, and picking stays on).
  // Layers L1: the color as shown, every visible layer, as the eyedropper
  // picks; Replace then counts it on the layer drawn on (AUDIT layers-l1 r1
  // LOW-13).
  // Layers L2 (DESIGN 2026-12-22-012): as the eyedropper, reference layers
  // included; a color that is not on the layer drawn on at that point says
  // so when nothing matches.
  const pickReplaceFrom = useCallback((x: number, y: number) => {
    const st = useEditorStore.getState();
    const { width, height, pixels } = st;
    const f = st.frames[st.activeFrame];
    if (!pixels || !f || x < 0 || y < 0 || x >= width || y >= height) return;
    const i = (y * width + x) * 4;
    const shown = st.layers.length > 1 ? compositePixel(celsOf(f), st.layers, i, { layer: st.activeLayer, pixels }) : [pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3]];
    if (shown[3] === 0) return;
    replacePickingRef.current = false;
    const hex = hexFromRgb([shown[0], shown[1], shown[2]]);
    // Only when another shown layer holds that color there, and the layer
    // drawn on does not (AUDIT layers-l3 r1 L5: a see-through pixel blends
    // a color neither holds).
    const cels = celsOf(f);
    const holds = (px: Uint8ClampedArray | undefined) => !!px && px[i + 3] > 0 && px[i] === shown[0] && px[i + 1] === shown[1] && px[i + 2] === shown[2];
    const fromOther = !holds(pixels) && st.layers.some((l, k) => k !== st.activeLayer && l.visible && holds(cels[k]));
    setReplaceUi((u) => (u ? { ...u, from: hex, fromOther, picking: false } : u));
  }, []);

  // The preview's cyan marks on the frame showing; the picture itself is
  // not changed until Replace.
  const showReplacePreview = useCallback((mask: Uint8Array | null) => {
    const c = replaceCanvasRef.current;
    if (!c) return;
    const { width, height } = useEditorStore.getState();
    if (!mask || width === 0 || height === 0) {
      c.getContext('2d')?.clearRect(0, 0, c.width, c.height);
      return;
    }
    if (c.width !== width || c.height !== height) {
      c.width = width;
      c.height = height;
    }
    c.getContext('2d')!.putImageData(new ImageData(residueOverlay(mask, width, height), width, height), 0, 0);
  }, []);

  // ED-16, Remap colors. Opening it puts a lifted piece down, closes the
  // phone's sheets and Replace color (which changes nothing until applied).
  const openRemap = useCallback((opts: { returnTo: () => HTMLElement | null }) => {
    const st = useEditorStore.getState();
    if (!st.pixels) return;
    if (st.floating) doneSelection();
    if (replaceOpenRef.current) {
      replaceOpenRef.current = false;
      replacePickingRef.current = false;
      pendingPickRef.current = null;
      replaceReturnRef.current = () => null;
      setReplaceUi(null);
    }
    remapReturnRef.current = opts.returnTo;
    setSnapOffer(null);
    offerUpRef.current = false;
    setMoreOpen(false);
    setOptionsOpen(false);
    setSheetOpen(false);
    remapOpenRef.current = true;
    setRemapOpen(true);
  }, [doneSelection]);

  // Cancel, or Apply with its status line; the focus goes back where it
  // came from.
  const closeRemap = useCallback((line: string | null) => {
    remapOpenRef.current = false;
    setRemapOpen(false);
    setRemapMatch(undefined);
    if (line) say(line, PALETTE_LINE_MS);
    const back = remapReturnRef.current;
    remapReturnRef.current = () => null;
    requestAnimationFrame(() => {
      const el = back();
      if (el?.isConnected) el.focus();
    });
  }, [say]);

  // Cancel without giving the focus back: a question opening over the
  // editor takes it.
  const dropRemap = useCallback(() => {
    remapReturnRef.current = () => null;
    closeRemap(null);
  }, [closeRemap]);

  // The snap offer's "Preview snap" (DESIGN's spec, section 2): Remap colors
  // opens on the project palette with every color matched, so the picture
  // shows the snap and nothing is kept until Apply. The focus comes back to
  // the canvas.
  // When the offer named another layer than the one drawn on, that layer
  // becomes the one drawn on first, and one line says so (DESIGN -028).
  const previewSnap = useCallback(() => {
    const project = palettesRef.current.project;
    setSnapOffer(null);
    offerUpRef.current = false;
    if (!project) return;
    const o = offerCount();
    const st = useEditorStore.getState();
    if (o && o.n > 0 && o.layerIndex !== st.activeLayer) {
      st.setActiveLayer(o.layerIndex);
      const now = useEditorStore.getState();
      if (now.activeLayer === o.layerIndex) say(nowDrawingOnLine(now.layers[o.layerIndex]?.name ?? ''), PALETTE_LINE_MS);
    }
    setRemapMatch(project.id);
    openRemap({ returnTo: () => containerRef.current });
  }, [openRemap, offerCount, say]);
  // "Not now" closes the offer and changes nothing; a keyboard's focus,
  // which would fall to the page with the button, goes to the canvas.
  const notNowSnap = useCallback(() => {
    const had = !!snapOfferRef.current?.contains(document.activeElement);
    setSnapOffer(null);
    offerUpRef.current = false;
    if (had) containerRef.current?.focus();
  }, []);

  // While Remap colors shows the result, Save, Download PNG and Send to
  // Animator wait: they would write the frames as they are, not what shows
  // (AUDIT -179, M1). A press says so.
  const heldWhileRemap = useCallback((fn: () => unknown) => () => {
    if (remapOpenRef.current) { say(REMAP_HOLD_LINE, PALETTE_LINE_MS); return; }
    // Layers L1 (DESIGN 2026-12-21-084, AUDIT layers-l1 r1 LOW-10): with
    // every layer hidden there is nothing to save; with some hidden, the
    // picture leaves them out, and an editor that stays open says so.
    const layersNow = useEditorStore.getState().layers;
    // L2: reference layers are never saved, so they do not count as shown;
    // with one showing, the line says so (DESIGN 2026-12-21-118).
    const held = useEditorStore.getState().saveHeld();
    if (held) { say(held, PALETTE_LINE_MS); return; }
    fn();
    if (someHidden(layersNow)) say(SAVE_HIDDEN_LINE, PALETTE_LINE_MS);
  }, [say]);

  // The remapped frames on the canvas and the strip; null shows the frames
  // as they are.
  const showRemapPreview = useCallback((previews: ReadonlyMap<string, Uint8ClampedArray> | null) => {
    remapPreviewRef.current = previews;
    setRemapPreview(previews);
    renderFullRef.current();
  }, []);

  // "Go to palettes": the palette menu under Color. From 768 px it opens
  // beside the panel; on a phone the panel closes and the Colors sheet
  // opens with its palette menu.
  const goToPalettes = useCallback(() => {
    const menuButton = (root: HTMLElement | null) => root?.querySelector<HTMLButtonElement>(`button[aria-haspopup="menu"][aria-label^="${PALETTE_LABEL}: "]`) ?? null;
    if (wide) {
      const b = menuButton(panelRef.current);
      if (!b) return;
      b.scrollIntoView({ block: 'nearest' });
      b.focus();
      if (b.getAttribute('aria-expanded') !== 'true') b.click();
      return;
    }
    remapReturnRef.current = () => null;
    closeRemap(null);
    setSheetOpen(true);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const b = menuButton(colorsSheetRef.current);
      if (!b) return;
      b.focus();
      if (b.getAttribute('aria-expanded') !== 'true') b.click();
    }));
  }, [wide, closeRemap]);

  // A second finger, or the OS taking the pointer, ends a Select press
  // without changing anything: a move it made goes back.
  const abortSelPress = useCallback(() => {
    const press = selPressRef.current;
    selPressRef.current = null;
    setSelDraft(null);
    if (!press || press.kind !== 'move') return;
    if (press.lifted) cancelSelection();
    else if (press.from) moveFloatingTo(press.from.x, press.from.y);
  }, [cancelSelection, moveFloatingTo]);

  const applyAt = useCallback(
    (x: number, y: number) => {
      if (tool === 'pencil') {
        paintPixel(x, y, color);
      } else if (tool === 'eraser') {
        erasePixel(x, y);
      } else if (tool === 'eyedropper') {
        const hex = eyedrop(x, y);
        if (hex) pickColor(hex);
      }
    },
    [tool, color, paintPixel, erasePixel, eyedrop, pickColor]
  );

  // Interpolated line stamp for mid-stroke pointermove. Single store action
  // (one subscription fire) regardless of segment length. Eyedropper not
  // applicable (filtered out by the caller).
  const applyLine = useCallback(
    (x0: number, y0: number, x1: number, y1: number) => {
      if (tool === 'pencil') {
        paintLine(x0, y0, x1, y1, color, { pixelPerfect: pixelPerfectRef.current });
      } else if (tool === 'eraser') {
        eraseLine(x0, y0, x1, y1);
      }
    },
    [tool, color, paintLine, eraseLine]
  );

  // Mouse-cursor brush footprint overlay. RAF-coalesced so rapid mouse moves
  // produce at most one setState per frame. Hides when the mouse is outside
  // canvas bounds. Touch/pen pointers do NOT call this — fingers occlude the
  // footprint and there's nothing to show.
  //
  // canvas.getBoundingClientRect() includes ALL parent transforms (the
  // wrapper's pan/zoom via stackRef), so scale = rect.width / canvas.width
  // is the EFFECTIVE on-screen scale. cellX/cellY are correct canvas-pixel
  // indices, and the cursor offset (cellX - half) * scale lands at the right
  // CSS-pixel position within the (pre-transform) wrapper, where the cursor
  // div is a child — the wrapper's transform then carries it to the final
  // screen position. Same technique as getPixelCoords (Wave 2a spec AD-2).
  const updateCursorForMouse = useCallback((clientX: number, clientY: number) => {
    const canvas = editorCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const scale = rect.width / Math.max(1, canvas.width);
    if (scale <= 0) return;
    const cellX = Math.floor((clientX - rect.left) / scale);
    const cellY = Math.floor((clientY - rect.top) / scale);
    if (cellX < 0 || cellX >= canvas.width || cellY < 0 || cellY >= canvas.height) {
      setCursorVisible(false);
      return;
    }
    setCursorVisible(true);
    const half = Math.floor(brushSize / 2);
    const ox = (cellX - half) * scale;
    const oy = (cellY - half) * scale;
    if (cursorRafRef.current !== null) cancelAnimationFrame(cursorRafRef.current);
    cursorRafRef.current = requestAnimationFrame(() => {
      setCursorX(ox);
      setCursorY(oy);
    });
  }, [brushSize]);

  // Line and Rectangle's readout, by the pointer: the line's length in
  // pixels, or the rectangle's width by height (A3).
  const showShapeReadout = useCallback((clientX: number, clientY: number) => {
    const sh = shapeRef.current;
    const area = canvasAreaRef.current;
    if (!sh || !area) return;
    const kind = useEditorStore.getState().activeTool;
    const text = kind === 'line' ? lineReadout(sh.x0, sh.y0, sh.x1, sh.y1) : rectReadout(sh.x0, sh.y0, sh.x1, sh.y1);
    const b = area.getBoundingClientRect();
    const left = Math.max(4, Math.min(b.width - 96, clientX - b.left + 16));
    const top = Math.max(4, clientY - b.top - 40);
    setShapeReadout((old) => (old && old.text === text && old.left === left && old.top === top ? old : { text, left, top }));
  }, []);

  // Wave 2a pointer handlers — replace the prior mouse handlers entirely.
  // Bound on the CONTAINER (the flex div) so fingers on the padding still
  // count toward a pinch; setPointerCapture routes all subsequent moves to
  // us regardless of where the pointer ends up.

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      // Skip presses that land on an interactive control inside the container
      // (zoom buttons, etc.). Calling setPointerCapture on the container
      // would retarget the matching pointerup off the button and suppress
      // its synthetic click. The canvas and padding are not interactive
      // elements, so drawing + gesture-start on the canvas/padding still
      // route through this handler.
      const targetEl = e.target as HTMLElement | null;
      if (targetEl?.closest('button, input, a, select, textarea, [role="button"]')) {
        return;
      }
      const container = containerRef.current;
      if (!container) return;
      try {
        container.setPointerCapture(e.pointerId);
      } catch {
        // Some browsers throw if pointerId isn't currently captureable; ignore.
      }
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const size = pointersRef.current.size;

      if (size === 1 && !gestureSessionRef.current && replaceOpenRef.current) {
        // ED-06: while Replace color is open the picture is only marked. A
        // press draws nothing; while picking, its cell becomes From on
        // release, so a pinch picks nothing.
        const cell = getPixelCoords(e);
        if (replacePickingRef.current && cell) pendingPickRef.current = cell;
        return;
      }
      if (size === 1 && !gestureSessionRef.current && remapOpenRef.current) {
        // ED-16: while Remap colors is open the picture shows its result; a
        // press draws nothing (a pinch still zooms).
        return;
      }
      if (size === 1 && !gestureSessionRef.current && tool === 'select') {
        // Select: nothing changes on the press itself, so a pinch that
        // follows changes nothing either. A press off the picture counts (a
        // shape may start there, and a click there is a click outside).
        const cell = getPixelCoords(e);
        if (!cell) return;
        // The keys (arrows, Enter, Escape, Delete) then reach the editor.
        container.focus({ preventScroll: true });
        selPressRef.current = {
          pointerId: e.pointerId,
          client: { x: e.clientX, y: e.clientY },
          cell,
          inside: onSelectionAt(cell.x, cell.y),
          shift: e.shiftKey,
          alt: e.altKey,
          touch: e.pointerType !== 'mouse',
          kind: null,
          combine: e.shiftKey ? 'add' : e.altKey ? 'subtract' : 'replace',
          lifted: false,
          from: null,
          points: [],
        };
        return;
      }
      if (size === 1 && !gestureSessionRef.current && tool === 'magicfix') {
        // Magic fix: the press starts a loop, off the picture too (a loop
        // may begin outside it). Nothing changes until Fix, so a pinch that
        // follows changes nothing either.
        const pt = getImagePoint(e);
        if (!pt) return;
        container.focus({ preventScroll: true });
        magicPressRef.current = { pointerId: e.pointerId, points: [pt] };
        setMagicDraft([pt]);
        return;
      }
      if (size === 1 && !gestureSessionRef.current) {
        // Drawing branch — but only if the press landed on the canvas.
        const coords = getPixelCoords(e);
        if (!coords) return;
        const canvas = editorCanvasRef.current;
        if (!canvas) return;
        if (coords.x < 0 || coords.x >= canvas.width || coords.y < 0 || coords.y >= canvas.height) {
          // Inside container but outside canvas (padding/zoom-controls row).
          // Don't start a stroke; the pointer is still captured so a pinch
          // started here would still work.
          return;
        }
        if (tool === 'fill') {
          // One click is one undo step, taken on release (handlePointerUp).
          pendingFillRef.current = coords;
          return;
        }
        if (tool === 'line' || tool === 'rect') {
          // The shape shows while dragging and goes into history on release
          // (endStroke), as one step; a second finger drops it.
          beginStroke();
          setIsDrawing(true);
          prevCellRef.current = null;
          shapeRef.current = { x0: coords.x, y0: coords.y, x1: coords.x, y1: coords.y };
          previewShape(tool, coords.x, coords.y, coords.x, coords.y, color, { filled: rectFilledRef.current });
          showShapeReadout(e.clientX, e.clientY);
          return;
        }
        if (tool === 'erasearea') {
          // One click is one undo step, taken on release (handlePointerUp).
          pendingEraseRef.current = { ...coords, touch: e.pointerType !== 'mouse' };
          return;
        }
        if (tool !== 'eyedropper') beginStroke();
        setIsDrawing(true);
        prevCellRef.current = null;
        applyAt(coords.x, coords.y);
        if (tool !== 'eyedropper') {
          prevCellRef.current = coords;
        }
      } else if (size === 2) {
        // A second finger starts a pinch: a pending "Erase area" press or
        // Fill is dropped, and so is a shape being drawn (below).
        pendingEraseRef.current = null;
        pendingFillRef.current = null;
        pendingPickRef.current = null;
        shapeRef.current = null;
        setShapeReadout(null);
        // And a Select press changes nothing, nor a Magic fix loop.
        if (selPressRef.current) abortSelPress();
        if (magicPressRef.current) {
          magicPressRef.current = null;
          setMagicDraft(null);
        }
        // Second pointer landed — kill any drawing in progress, start gesture.
        // cancelStroke restores the pre-stroke snapshot from history so the
        // partial stroke is invisible (spec AD-4).
        if (isDrawing) {
          cancelStroke();
          setIsDrawing(false);
          prevCellRef.current = null;
        }
        gestureSessionRef.current = true;
        cancelZoomAnimation();
        const ids = Array.from(pointersRef.current.keys());
        const p0Id = ids[0];
        const p1Id = ids[1];
        const p0 = pointersRef.current.get(p0Id)!;
        const p1 = pointersRef.current.get(p1Id)!;
        const startMid = { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 };
        const startDist = Math.hypot(p1.x - p0.x, p1.y - p0.y);
        const stackRect = stackRef.current?.getBoundingClientRect();
        const localCss = stackRect
          ? { x: startMid.x - stackRect.left, y: startMid.y - stackRect.top }
          : { x: 0, y: 0 };
        gestureRef.current = {
          startDist: Math.max(1, startDist), // avoid div-by-zero on coincident touches
          startMid,
          startPan: { x: panRef.current.x, y: panRef.current.y },
          startZoom: zoom,
          localCss,
          lastScale: 1,
          pointerIds: [p0Id, p1Id],
        };
      }
      // size > 2: ignore extra pointers (still captured/tracked, but no behavior).
    },
    [tool, color, beginStroke, isDrawing, applyAt, cancelStroke, getPixelCoords, getImagePoint, zoom, cancelZoomAnimation, onSelectionAt, abortSelPress, previewShape, showShapeReadout]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      // Cursor footprint tracking — runs BEFORE the capture guard so plain
      // mouse hover (uncaptured pointermove on the container) still updates
      // the brush outline. Skipped during an active pinch (the wrapper is
      // mid-transform; an in-flight overlay position would be misleading).
      if (e.pointerType === 'mouse' && !gestureRef.current) {
        updateCursorForMouse(e.clientX, e.clientY);
        if (tool === 'erasearea') {
          const at = getPixelCoords(e);
          const { width, height } = useEditorStore.getState();
          const inside = at !== null && at.x >= 0 && at.y >= 0 && at.x < width && at.y < height;
          const was = areaHoverRef.current;
          if (!inside) {
            if (was) {
              areaHoverRef.current = null;
              scheduleAreaPreview();
            }
          } else if (!was || was.x !== at.x || was.y !== at.y) {
            areaHoverRef.current = at;
            scheduleAreaPreview();
          }
        }
        if (tool === 'select' && !selPressRef.current) {
          const at = getPixelCoords(e);
          const over = at !== null && onSelectionAt(at.x, at.y);
          if (over !== selHoverRef.current) {
            selHoverRef.current = over;
            setSelHover(over);
          }
        }
      }
      if (!pointersRef.current.has(e.pointerId)) return;
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const loop = magicPressRef.current;
      if (loop && loop.pointerId === e.pointerId && !gestureRef.current && pointersRef.current.size === 1) {
        // Every point the pointer passed through (a quick finger's moves
        // arrive coalesced), one per screen pixel at most.
        const canvas = editorCanvasRef.current;
        const shown = canvas ? canvas.getBoundingClientRect().width : 0;
        const step = canvas && shown > 0 ? canvas.width / shown : 1;
        const native = e.nativeEvent;
        const passed = typeof native.getCoalescedEvents === 'function' ? native.getCoalescedEvents() : [];
        let added = false;
        for (const ev of passed.length > 0 ? passed : [native]) {
          const pt = getImagePoint(ev);
          if (!pt) continue;
          const last = loop.points[loop.points.length - 1];
          if (Math.hypot(pt.x - last.x, pt.y - last.y) >= step) {
            loop.points.push(pt);
            added = true;
          }
        }
        if (added) setMagicDraft(loop.points.slice());
        return;
      }
      const press = selPressRef.current;
      if (press && press.pointerId === e.pointerId && !gestureRef.current && pointersRef.current.size === 1) {
        // A press becomes a drag once it has moved a little (more for a
        // finger), so a click stays a click.
        if (press.kind === null) {
          const far = Math.hypot(e.clientX - press.client.x, e.clientY - press.client.y);
          if (far < (press.touch ? 8 : 3)) return;
          const st = useEditorStore.getState();
          if (press.inside && !press.shift) {
            // Drag the selection: lift it (Alt leaves a copy) and move it.
            if (!st.floating) {
              if (!liftSelection(press.alt)) return;
              press.lifted = true;
            }
            const f = useEditorStore.getState().floating;
            press.from = f ? { x: f.x, y: f.y } : null;
            press.kind = 'move';
          } else {
            // A drag off a lifted piece puts it down first (a click outside).
            if (st.floating) doneSelection();
            if (st.selectMode === 'color') {
              press.kind = 'none';
            } else {
              press.kind = st.selectMode;
              const start = getImagePoint({ clientX: press.client.x, clientY: press.client.y });
              if (start) press.points = [snapPoint(start.x, start.y)];
            }
          }
        }
        const cell = getPixelCoords(e);
        if (!cell) return;
        if (press.kind === 'move' && press.from) {
          moveFloatingTo(press.from.x + cell.x - press.cell.x, press.from.y + cell.y - press.cell.y);
        } else if (press.kind === 'rect') {
          setSelDraft({ kind: 'rect', x0: press.cell.x, y0: press.cell.y, x1: cell.x, y1: cell.y });
        } else if (press.kind === 'free') {
          // Every point the pointer passed through: a quick finger's moves
          // arrive coalesced, one event a frame, and the shape would cut
          // its corners.
          const native = e.nativeEvent;
          const passed = typeof native.getCoalescedEvents === 'function' ? native.getCoalescedEvents() : [];
          let added = false;
          for (const ev of passed.length > 0 ? passed : [native]) {
            const pt = getImagePoint(ev);
            if (!pt) continue;
            const p = snapPoint(pt.x, pt.y);
            const last = press.points[press.points.length - 1];
            if (!last || last[0] !== p[0] || last[1] !== p[1]) {
              press.points.push(p);
              added = true;
            }
          }
          if (added) setSelDraft({ kind: 'free', points: press.points.slice() });
        }
        return;
      }
      const size = pointersRef.current.size;
      const g = gestureRef.current;

      if (g && size >= 2) {
        // Active pinch/pan — compute geometry from the SAME two pointer ids
        // that initiated the gesture, not the two oldest currently tracked.
        // If a 3rd finger joined and then one of the originals lifted, the
        // Map iteration order would otherwise hand us the wrong pair against
        // the baseline (startDist / startMid). If either original is gone,
        // bail; pointerup will commit the gesture cleanly.
        const p0 = pointersRef.current.get(g.pointerIds[0]);
        const p1 = pointersRef.current.get(g.pointerIds[1]);
        if (!p0 || !p1) return;
        const mid = { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 };
        const dist = Math.hypot(p1.x - p0.x, p1.y - p0.y);
        const rawS = dist / g.startDist;
        const minS = minZoomRef.current / g.startZoom;
        const maxS = MAX_ZOOM / g.startZoom;
        const s = clamp(rawS, minS, maxS);
        const newPan = {
          x: g.startPan.x + (mid.x - g.startMid.x) + (1 - s) * g.localCss.x,
          y: g.startPan.y + (mid.y - g.startMid.y) + (1 - s) * g.localCss.y,
        };
        if (stackRef.current) {
          stackRef.current.style.transform = `translate3d(${newPan.x}px, ${newPan.y}px, 0) scale(${s})`;
        }
        g.lastScale = s;
        panRef.current = newPan;
        return;
      }

      if (isDrawing && size === 1 && (tool === 'line' || tool === 'rect')) {
        // Line and Rectangle: redraw the shape from where the drag began.
        // Shift holds a line to clean steps and a rectangle square (A3).
        const sh = shapeRef.current;
        const coords = getPixelCoords(e);
        if (!sh || !coords) return;
        const [x1, y1] = e.shiftKey
          ? (tool === 'line' ? snapLine(sh.x0, sh.y0, coords.x, coords.y) : snapSquare(sh.x0, sh.y0, coords.x, coords.y))
          : [coords.x, coords.y];
        if (x1 !== sh.x1 || y1 !== sh.y1) {
          sh.x1 = x1;
          sh.y1 = y1;
          previewShape(tool, sh.x0, sh.y0, x1, y1, useEditorStore.getState().foregroundColor, { filled: rectFilledRef.current });
        }
        showShapeReadout(e.clientX, e.clientY);
        return;
      }
      if (isDrawing && size === 1 && tool !== 'eyedropper') {
        // Mid-stroke move — Bresenham interpolation. Cursor footprint was
        // already updated at the top of this function.
        const coords = getPixelCoords(e);
        if (!coords) return;
        const prev = prevCellRef.current;
        if (prev && (prev.x !== coords.x || prev.y !== coords.y)) {
          applyLine(prev.x, prev.y, coords.x, coords.y);
        } else if (!prev) {
          applyAt(coords.x, coords.y);
        }
        prevCellRef.current = coords;
      }
    },
    [isDrawing, tool, getPixelCoords, applyAt, applyLine, updateCursorForMouse, scheduleAreaPreview, onSelectionAt, liftSelection, doneSelection, getImagePoint, moveFloatingTo, previewShape, showShapeReadout]
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      // Double-fire guard: W3C says when releasePointerCapture is called
      // inside pointerup, the browser ALSO fires lostpointercapture — and
      // we've wired both to this same handler. The second call would
      // double-execute endStroke (pushing a duplicate history entry).
      // Bail if the pointer is already gone from our tracker.
      if (!pointersRef.current.has(e.pointerId)) return;
      pointersRef.current.delete(e.pointerId);
      const container = containerRef.current;
      try {
        container?.releasePointerCapture(e.pointerId);
      } catch {
        // Capture may already be implicitly released; ignore.
      }
      const size = pointersRef.current.size;
      const g = gestureRef.current;

      // Commit the gesture either when size drops below 2 OR when one of the
      // gesture's original pointer ids is gone (3rd finger arrived, then an
      // original lifted while size remains >= 2). The latter prevents
      // continuing with wrong-pair geometry against the original baseline.
      const gestureOriginalLost =
        g && (!pointersRef.current.has(g.pointerIds[0]) || !pointersRef.current.has(g.pointerIds[1]));

      if (g && (size < 2 || gestureOriginalLost)) {
        const newZoom = g.startZoom * g.lastScale;
        // Flex-shift correction. The canvas stack is flex-centered, so its
        // layout origin moves by dims*(newZoom - startZoom)/2 when the
        // committed zoom changes. panRef holds the live pan in the START
        // zoom's centered frame; re-express it in the NEW zoom's centered
        // frame so the commit lands exactly where the live pinch left it
        // (otherwise it snaps toward center on release — the "pinch
        // recenter" bug). Pure pan (newZoom === startZoom) => correction is
        // 0. commitZoomPan then clamps the result.
        const { width, height } = useEditorStore.getState();
        const correctedPan = {
          x: panRef.current.x + (width * (newZoom - g.startZoom)) / 2,
          y: panRef.current.y + (height * (newZoom - g.startZoom)) / 2,
        };
        commitZoomPan(newZoom, correctedPan);
        gestureRef.current = null;
        // gestureSessionRef stays true until size === 0 (spec rule 4).
      } else if (isDrawing && size === 0) {
        if (tool !== 'eyedropper') {
          const rev = useEditorStore.getState().revision;
          endStroke();
          // ED-09: a paint that changed the picture notes its color.
          if (tool === 'pencil' || tool === 'line' || tool === 'rect') {
            if (useEditorStore.getState().revision !== rev) palettes.noteRecent(color);
          }
          // Wave 1c correctness backstop — putImageData full buffer to the
          // visible canvas, in case per-event patches drifted from the store's
          // final state.
          const ec = editorCanvasRef.current;
          const { pixels, width, height, frames, activeFrame, layers, activeLayer } = useEditorStore.getState();
          if (
            ec && pixels && width > 0 && height > 0 &&
            ec.width === width && ec.height === height
          ) {
            const ctx = ec.getContext('2d')!;
            ctx.putImageData(
              new ImageData(new Uint8ClampedArray(livePicture(frames[activeFrame], layers, width, height, activeLayer, pixels, REFERENCE_ALPHA)), width, height),
              0, 0,
            );
          }
        }
        setIsDrawing(false);
        prevCellRef.current = null;
        shapeRef.current = null;
        setShapeReadout(null);
      }

      // Fill: the press is released with no pinch in between (A1).
      if (size === 0 && pendingFillRef.current) {
        const at = pendingFillRef.current;
        pendingFillRef.current = null;
        if (!gestureSessionRef.current) {
          // The color this fill replaces, for "Replace this color everywhere".
          const st0 = useEditorStore.getState();
          const k = (at.y * st0.width + at.x) * 4;
          const was = st0.pixels && st0.pixels[k + 3] > 0 ? hexFromRgb([st0.pixels[k], st0.pixels[k + 1], st0.pixels[k + 2]]) : null;
          const filled = fillAt(at.x, at.y, useEditorStore.getState().foregroundColor, fillOptsRef.current);
          if (filled > 0) palettes.noteRecent(useEditorStore.getState().foregroundColor);
          if (filled > 0) setLastFillFrom(was);
        }
      }

      // Replace color's pick: the press is released with no pinch between.
      if (size === 0 && pendingPickRef.current) {
        const at = pendingPickRef.current;
        pendingPickRef.current = null;
        if (!gestureSessionRef.current && replacePickingRef.current) pickReplaceFrom(at.x, at.y);
      }

      // Magic fix: the press ends with no pinch in between, and the loop
      // closes back to its start.
      const loop = magicPressRef.current;
      if (loop && loop.pointerId === e.pointerId) {
        magicPressRef.current = null;
        setMagicDraft(null);
        if (!gestureSessionRef.current) {
          const end = e.type === 'pointerup' ? getImagePoint(e) : null;
          const last = loop.points[loop.points.length - 1];
          if (end && (end.x !== last.x || end.y !== last.y)) loop.points.push(end);
          closeMagicLoop(loop.points);
        }
      }

      // Select: the press ends with no pinch in between.
      const press = selPressRef.current;
      if (press && press.pointerId === e.pointerId) {
        selPressRef.current = null;
        setSelDraft(null);
        const st = useEditorStore.getState();
        const { width, height } = st;
        if (gestureSessionRef.current) {
          // A pinch took over; abortSelPress already undid what it did.
        } else if (press.kind === null) {
          // A click. On a lifted piece: nothing. Off it: Done. With no
          // lifted piece, Same color picks the run under the click (Shift
          // adds, Alt takes away); the other modes end the selection,
          // unless the click is on it.
          if (st.floating) {
            if (!press.inside) doneSelection();
          } else if (st.selectMode === 'color') {
            const { cell } = press;
            const pick = st.pixels && cell.x >= 0 && cell.y >= 0 && cell.x < width && cell.y < height
              ? floodRegion(st.pixels, width, height, cell.x, cell.y, eraseToleranceRef.current)
              : null;
            if (pick && pick.count > 0) setSelection(combineMasks(st.selection, pick.mask, press.combine));
            else if (press.combine === 'replace') setSelection(null);
          } else if (!press.inside) {
            setSelection(null);
          }
        } else if (press.kind === 'rect') {
          const end = getPixelCoords(e) ?? press.cell;
          setSelection(combineMasks(st.selection, rectMask(width, height, press.cell.x, press.cell.y, end.x, end.y), press.combine));
        } else if (press.kind === 'free') {
          setSelection(combineMasks(st.selection, polygonMask(width, height, press.points), press.combine));
        }
      }

      // "Erase area": the press is released with no pinch in between.
      if (size === 0 && pendingEraseRef.current) {
        const at = pendingEraseRef.current;
        pendingEraseRef.current = null;
        if (!gestureSessionRef.current) {
          const tol = eraseToleranceRef.current;
          // A touch screen has no hover to show the run first (DESIGN
          // 2026-11-25-006): the first tap marks it and says how many
          // pixels; a second tap inside the mark erases it; a tap elsewhere
          // marks that run instead. Another tool clears the mark.
          let seed: { x: number; y: number } | null = at;
          if (at.touch) {
            const mark = areaHoverRef.current;
            const { pixels, width, height } = useEditorStore.getState();
            const inMark = !!mark && !!pixels && floodRegion(pixels, width, height, mark.x, mark.y, tol).mask[at.y * width + at.x] === 1;
            // A locked, hidden or reference layer: its own line at once, no
            // mark and no "Tap again", in both modes (DESIGN 2026-12-29-015,
            // AUDIT 2026-12-28-002; the rule is touchErasePress, EFL-L1).
            const why = blockedReason(useEditorStore.getState().layers[useEditorStore.getState().activeLayer]);
            const step = touchErasePress({ inMark: !!mark && inMark, blocked: why });
            if (step === 'erase' && mark) {
              seed = mark;
              areaHoverRef.current = null;
            } else if (step === 'blocked') {
              areaHoverRef.current = null;
              seed = null;
              if (why) say(why, 3000);
            } else {
              const run = pixels ? floodRegion(pixels, width, height, at.x, at.y, tol).count : 0;
              areaHoverRef.current = run > 0 ? { x: at.x, y: at.y } : null;
              seed = null;
              if (brushToastTimerRef.current) clearTimeout(brushToastTimerRef.current);
              // Every frame: the count line says where, so no number here
              // (DESIGN 2026-12-27-100); only while a plan shows there. A
              // layer with no plan (locked, hidden, reference, equipment)
              // keeps the number (REV 2026-12-27-102 REV-EF4-L1).
              const st0 = useEditorStore.getState();
              const plan0 = run > 0 && eraseEveryRef.current && st0.frames.length > 1 ? st0.eraseAreaPlan(at.x, at.y, tol, [...everyLeftOutRef.current]) : null;
              const everyOn = !!plan0 && plan0.picked.count > 0;
              setBrushToast(run > 0 ? (everyOn ? EVERY_FRAME_WORDS.tapAgain : tapAgainLine(run)) : null);
              if (run > 0) brushToastTimerRef.current = setTimeout(() => setBrushToast(null), 4000);
            }
            drawAreaPreview();
          }
          const every = eraseEveryRef.current && useEditorStore.getState().frames.length > 1;
          if (seed && every) {
            // Every frame: one step on every marked frame, then the line
            // (DESIGN -093). Left out frames come back in after an erase.
            const r = eraseAreaEveryFrame(seed.x, seed.y, tol, [...everyLeftOutRef.current]);
            const skipped = r.plan ? EVERY_FRAME_WORDS.tally(r.plan).skips : [];
            // A refusal keeps the editor's own line (REV-EF-M2). On an
            // equipment layer the erase is Erase area's own, and so is its
            // line: the drawing is on every frame (REV-EF-L2).
            if (r.refused) {
              // The layer's line is up already.
            } else if (r.equipment) {
              if (r.pixels > 0) {
                if (brushToastTimerRef.current) clearTimeout(brushToastTimerRef.current);
                setBrushToast(erasedLine(r.pixels));
                brushToastTimerRef.current = setTimeout(() => setBrushToast(null), 2000);
              }
            } else {
              if (brushToastTimerRef.current) clearTimeout(brushToastTimerRef.current);
              setBrushToast(r.pixels > 0 ? EVERY_FRAME_WORDS.after(r.pixels, r.frames, skipped) : EVERY_FRAME_WORDS.nothing);
              brushToastTimerRef.current = setTimeout(() => setBrushToast(null), 6000);
            }
            if (r.pixels > 0) {
              everyLeftOutRef.current = new Set();
              setEveryLeftOut(everyLeftOutRef.current);
            }
            drawAreaPreview();
          } else {
            const n = seed ? eraseArea(seed.x, seed.y, tol) : 0;
            if (n > 0) {
              if (brushToastTimerRef.current) clearTimeout(brushToastTimerRef.current);
              setBrushToast(erasedLine(n));
              brushToastTimerRef.current = setTimeout(() => setBrushToast(null), 2000);
            }
          }
        }
      }

      if (size === 0) {
        gestureSessionRef.current = false;
      }

      // Mouse: recompute visibility (we may have ended outside canvas bounds).
      if (e.pointerType === 'mouse') {
        updateCursorForMouse(e.clientX, e.clientY);
      }
    },
    [isDrawing, tool, color, palettes, endStroke, updateCursorForMouse, commitZoomPan, eraseArea, eraseAreaEveryFrame, drawAreaPreview, doneSelection, setSelection, getPixelCoords, getImagePoint, closeMagicLoop, fillAt, pickReplaceFrom, say]
  );

  const handlePointerCancel = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      // Match handlePointerUp's guard against double-fire — if we already
      // processed this id, bail.
      if (!pointersRef.current.has(e.pointerId)) return;
      pointersRef.current.delete(e.pointerId);
      try {
        containerRef.current?.releasePointerCapture(e.pointerId);
      } catch { /* ignore */ }
      // OS stole the gesture: don't commit a half-stroke, nor a pending erase,
      // nor a Select press.
      pendingEraseRef.current = null;
      pendingFillRef.current = null;
      pendingPickRef.current = null;
      if (selPressRef.current?.pointerId === e.pointerId) abortSelPress();
      if (magicPressRef.current?.pointerId === e.pointerId) {
        magicPressRef.current = null;
        setMagicDraft(null);
      }
      if (isDrawing) {
        cancelStroke();
        setIsDrawing(false);
        prevCellRef.current = null;
        shapeRef.current = null;
        setShapeReadout(null);
      }
      // Only abandon the gesture if the cancellation actually terminates it
      // — i.e., we've dropped below 2 pointers OR one of the gesture's
      // original pointer ids is now gone. Cancelling a 3rd-finger palm-touch
      // while a 2-finger pinch is ongoing must NOT kill the active pinch.
      const g = gestureRef.current;
      const size = pointersRef.current.size;
      const gestureOriginalLost =
        g && (!pointersRef.current.has(g.pointerIds[0]) || !pointersRef.current.has(g.pointerIds[1]));
      if (g && (size < 2 || gestureOriginalLost)) {
        // Abandon the in-progress gesture without committing zoom changes.
        // The wrapper transform stays at its last imperatively-written value
        // until the next gesture or zoom commit — acceptable for 2a.
        gestureRef.current = null;
      }
      if (size === 0) {
        gestureSessionRef.current = false;
      }
    },
    [isDrawing, cancelStroke, abortSelPress]
  );

  // The modal header's download button: its tooltip and description.
  const downloadHintId = useId();
  // While Remap colors is open, the line that says why Save and the rest
  // wait describes each of them (DESIGN 2026-12-01-201).
  const holdLineId = useId();
  const downloadHint = downloadPngHint(source);

  // Serialize current store pixels to a PNG dataURL (Layers L1: the
  // picture as shown, its visible layers laid down as one, through the one
  // function the Unsaved changes question's Save uses too).
  const renderToDataUrl = useCallback((): string | null => {
    const st = useEditorStore.getState();
    const shown = st.getShownPixels();
    if (!shown) return null;
    return pixelsToPngDataUrl(shown, st.width, st.height);
  }, []);

  // Modal-mode Save: callback + dismiss (parent handles flow).
  //
  // The dismiss path is deliberately the wrapper-supplied onSaveClose (NOT
  // onDismiss) so the explicit Save button bypasses attemptDismiss's
  // isDirty check. Without this, doSaveAndDismiss → onDismiss → attemptDismiss
  // re-reads historyIndex (still > 0 — save doesn't reset it) and re-pops
  // the "Unsaved changes?" confirm right after the user just clicked Save.
  // Fallback to onDismiss when the wrapper omits onSaveClose — page mode's
  // Save button doesn't exist today, but the fallback keeps the contract safe.
  const doSaveAndDismiss = useCallback(() => {
    // The session ends by the user's choice: its newest state goes into the
    // draft (read now, before the close resets the store), which is then
    // marked closed so Generate does not offer it.
    void closeEditorDraft(draftKey);
    // Write whenever the pixels differ from the loaded image, and only then:
    // a session that is dirty only via hasAttemptedEdit (a pinch-cancelled
    // stroke) has byte-identical pixels, and pushing them downstream falsely
    // flips "Edited" state. The test is the pixels, not the history index,
    // which can read 0 with edits on the canvas (selectHasPictureChanges).
    // Still close either way.
    // Layers L1: the picture to save, not the layers behind it (AUDIT
    // layers-l1 r1 LOW-11: an empty layer or a rename alone saves nothing).
    if (selectHasPictureChanges(useEditorStore.getState())) {
      if (framesMode && onSaveFrames) {
        // ED-11: every frame, in its order, with its duration.
        const st = useEditorStore.getState();
        onSaveFrames(st.getFramesForSave().map((f) => ({ id: f.id, durationMs: f.durationMs, changed: f.changed, dataUrl: pixelsToPngDataUrl(f.pixels, st.width, st.height) })));
      } else {
        const dataUrl = renderToDataUrl();
        if (dataUrl) onSave(dataUrl);
      }
    }
    (onSaveClose ?? onDismiss)();
  }, [renderToDataUrl, onSave, onSaveClose, onDismiss, draftKey, framesMode, onSaveFrames]);

  // Leaving the full-page editor with edits asks first (BUILD 2026-10-29):
  // its Back, any in-app link, and the browser's Back (an edge swipe on
  // iOS). The modal asks through its wrapper's confirm instead. The work is
  // already in the draft either way; this makes leaving a choice.
  const [leaveAsk, setLeaveAsk] = useState<null | { kind: 'back' } | { kind: 'dismiss' } | { kind: 'href'; href: string }>(null);
  // What the leave question may promise (SB-25): it says the edits are
  // saved only once the write of what is on screen has landed, so it asks
  // for that write at once as it opens.
  const leaveSaveState = useLeaveSaveState(draftKey);
  // An Undo or Redo with the question open asks for a new write too (AUDIT
  // data-loss r1, L7).
  const leaveAsking = leaveAsk !== null;
  useEffect(() => {
    if (!leaveAsking) return;
    flushEditorDraft(draftKey);
    return useEditorStore.subscribe((s) => s.revision, () => flushEditorDraft(draftKey));
  }, [leaveAsking, draftKey]);
  // The broken-draft screen's Discard draft asks first (SB-04).
  const [discardBrokenAsk, setDiscardBrokenAsk] = useState(false);
  const guardPage = layout === 'page' && isDirtyForGuard;
  const { rearm: rearmPageGuard, ownsTop: pageGuardOnTop } = useEditorHistoryGuard(guardPage, () => setLeaveAsk({ kind: 'back' }));
  // Going to another page: while the editor's own history entry is the
  // current one, replace it rather than push past it, so Back from there
  // comes straight back here instead of landing on that entry first.
  const goTo = useCallback((href: string) => {
    if (pageGuardOnTop()) router.replace(href);
    else router.push(href);
  }, [pageGuardOnTop, router]);

  // Send-to-Animator (page-mode only). Snapshot the canvas synchronously
  // BEFORE any state change or navigation. The dataUrl is a JS string copy
  // — once it's staged in spriteStore (which is decoupled from editorStore),
  // the natural unmount-driven editorStore.reset() can fire without harming
  // it. Do NOT call onDismiss here — onDismiss triggers reset() before the
  // snapshot completes and zeros out the canvas.
  const handleSendToAnimator = useCallback(() => {
    const dataUrl = renderToDataUrl();
    if (!dataUrl) return;

    setGeneratedImage(dataUrl, dataUrl, editorMarkNow('shown')); // the AI mark goes with it (specs/ai-mark.md)
    setCurrentSheetMetadata(null);                 // the edit is a new image: no sheet hints
    setGenerationStyle(null);
    setOriginalCharacter(null);                    // clear stale Animate-source if any
    setPendingAnimatorSkipBgRemoval(true);         // user just edited; respect what they made
    setPendingAnimatorHandoff(true);

    // The edit goes on to the Animator: the session ended by choice.
    void closeEditorDraft(draftKey);
    goTo('/generate');
  }, [renderToDataUrl, setGeneratedImage, setCurrentSheetMetadata, setGenerationStyle, setOriginalCharacter, setPendingAnimatorSkipBgRemoval, setPendingAnimatorHandoff, goTo, draftKey]);

  // PNG download via <a download>. Editor stays open. Backs page-mode Save
  // and the modal header's Download ("keep a copy") action.
  const doSaveAsDownload = useCallback(() => {
    const dataUrl = renderToDataUrl();
    if (!dataUrl) return;
    savePicture(dataUrl, `spritebrew-edit-${new Date().toISOString().replace(/[:.]/g, '-')}.png`, editorMarkNow('shown'));
  }, [renderToDataUrl]);
  // The Download menu's "Sheet (PNG)" (DESIGN pick 1, room 2026-12-29-104):
  // every frame as Save writes it, in rows, one row that wraps before 4,096
  // px.
  const doSheetDownload = useCallback(() => {
    const st = useEditorStore.getState();
    if (!st.pixels) return;
    const saved = st.getFramesForSave();
    const frames = saved.length > 0 ? saved.map((f) => f.pixels) : [st.getShownPixels() ?? st.pixels];
    const sheet = assembleSheet(frames, st.width, st.height, sheetAcross(frames.length, st.width));
    savePicture(pixelsToPngDataUrl(sheet.data, sheet.width, sheet.height), sheetFileName(st.projectName), editorMarkNow('sheet'));
  }, []);
  // The Download menu's "This frame (PNG)": {name}_frame-3.png (DESIGN
  // 2026-12-29-129). Modal mode's Download PNG keeps its own name.
  const doFrameDownload = useCallback(() => {
    const st = useEditorStore.getState();
    const dataUrl = renderToDataUrl();
    if (!dataUrl) return;
    savePicture(dataUrl, frameFileName(st.projectName, st.activeFrame + 1), editorMarkNow('shown'));
  }, [renderToDataUrl]);
  // Keys named for the machine (HQ 2026-12-29-086): Cmd on Apple devices.
  // Read after the first paint, so the server's page and the first render
  // agree.
  const [apple, setApple] = useState(false);
  useEffect(() => { setApple(typeof navigator !== 'undefined' && isAppleAgent(navigator.userAgent)); }, []);

  // Layers L4 (2.2): the Aseprite download, every layer with its tags and
  // frame timing; asked in a dialog that names what the save drops from
  // the file as opened (HQ 2026-12-23-098). The file's own palette, when
  // it had one, is written back (HQ 2026-12-24-009). Full color in L4.
  // The dialog's lines and short list, worked out as it opens; null while
  // it is closed.
  const [asepriteAsk, setAsepriteAsk] = useState<{ lines: string[]; notKept: string[] } | null>(null);
  const [noticeOpen, setNoticeOpen] = useState(true);
  const doAsepriteDownload = useCallback(async () => {
    setAsepriteAsk(null);
    const s = useEditorStore.getState();
    if (!s.pixels) return;
    const frames = s.getFrames().map((f) => ({ id: f.id, durationMs: f.durationMs, cels: f.cels ?? [f.pixels] }));
    const doc = asepriteLayersDocument({ width: s.width, height: s.height, layers: s.layers, frames, tags: s.tags, palette: s.asepriteFile?.palette });
    const bytes = await encodeAsepriteLayers(doc);
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/octet-stream' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${cutName((s.projectName || 'sprite').replace(/[\\/:*?"<>|]+/g, '-'), 80)}.aseprite`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }, []);
  // With nothing to say, the press downloads at once (DESIGN 2026-12-24-027
  // item 1); otherwise the dialog names what the save leaves out.
  const askAseprite = useCallback(() => {
    const s = useEditorStore.getState();
    const rec = s.asepriteFile;
    const ask = rec ? downloadLines(s.layers.map((l) => ({ name: l.name, ...(rec.layers[l.id] ?? {}) })), rec.fromFile) : null;
    if (!ask || (ask.lines.length === 0 && ask.notKept.length === 0)) { void doAsepriteDownload(); return; }
    setAsepriteAsk(ask);
  }, [doAsepriteDownload]);

  // beforeunload guard — fires in BOTH layouts. Wave 1 invariant: register
  // only while dirty so a clean editor session doesn't pollute navigation.
  // Keyed on the BROADER selectIsDirty so an iOS-cancelled-stroke session
  // (historyIndex unwound to 0 but hasAttemptedEdit still true) also prompts
  // on reload — same gap hasAttemptedEdit closed for the dismiss confirm.
  useEffect(() => {
    if (!isDirtyForGuard) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      return '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [isDirtyForGuard]);

  // No gesture inside the editor may act on the page or its controls (BUILD
  // 2026-10-29). While the editor is open:
  //   - Safari's own pinch-zoom of the page is cancelled (gesturestart);
  //     every editor surface also has touch-action set below.
  //   - A tap that ends a two-finger gesture is not a tap: a second finger
  //     landing on Save, Close or a zoom preset mid-pinch would otherwise
  //     press it. Clicks are ignored from the moment a second finger lands
  //     until 400 ms after the last finger lifts.
  useEffect(() => {
    const QUIET_MS = 400;
    let multiTouch = false;
    let quietUntil = 0;
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length >= 2) multiTouch = true;
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (multiTouch && e.touches.length === 0) {
        multiTouch = false;
        quietUntil = performance.now() + QUIET_MS;
      }
    };
    const onClick = (e: MouseEvent) => {
      if (!e.isTrusted) return;
      if (multiTouch || performance.now() < quietUntil) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    const onGesture = (e: Event) => e.preventDefault();
    const passive = { capture: true, passive: true } as const;
    window.addEventListener('touchstart', onTouchStart, passive);
    window.addEventListener('touchend', onTouchEnd, passive);
    window.addEventListener('touchcancel', onTouchEnd, passive);
    window.addEventListener('click', onClick, true);
    window.addEventListener('gesturestart', onGesture, { passive: false });
    window.addEventListener('gesturechange', onGesture, { passive: false });
    return () => {
      window.removeEventListener('touchstart', onTouchStart, passive);
      window.removeEventListener('touchend', onTouchEnd, passive);
      window.removeEventListener('touchcancel', onTouchEnd, passive);
      window.removeEventListener('click', onClick, true);
      window.removeEventListener('gesturestart', onGesture);
      window.removeEventListener('gesturechange', onGesture);
    };
  }, []);

  // In-app links from the full-page editor with edits ask first (see
  // leaveAsk above).
  useEffect(() => {
    if (!guardPage) return;
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.hasAttribute('download') || (a.target && a.target !== '_self')) return;
      const url = new URL(a.href, window.location.href);
      // Another site, or this page itself (the header's Back decides that
      // one through its own handler).
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;
      e.preventDefault();
      e.stopPropagation();
      setLeaveAsk({ kind: 'href', href: url.pathname + url.search + url.hash });
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [guardPage]);

  const leaveByBack = useLeaveByBack(onDismiss, draftKey);

  const stayInEditor = useCallback(() => {
    // A Back already took the editor's history entry; put it back.
    if (leaveAsk?.kind === 'back') rearmPageGuard();
    setLeaveAsk(null);
  }, [leaveAsk, rearmPageGuard]);

  const leaveEditor = useCallback(() => {
    const ask = leaveAsk;
    setLeaveAsk(null);
    if (!ask) return;
    void closeEditorDraft(draftKey);
    // The user's Back already took the editor's own entry; this one leaves
    // the page, or goes to the landing when there is nowhere to go back to
    // (useLeaveByBack).
    if (ask.kind === 'back') leaveByBack();
    else if (ask.kind === 'href') goTo(ask.href);
    else onDismiss();
  }, [leaveAsk, draftKey, goTo, onDismiss, leaveByBack]);

  // The page header's Back: straight to the landing when there is nothing
  // to lose, else ask.
  // Leaving while Remap colors shows the result (the dialog's question, or
  // /editor's: Back, the browser's Back, a link) cancels it first, so the
  // question is asked over what will be kept (AUDIT -184, M1).
  useEffect(() => {
    if ((leaving || leaveAsk !== null) && remapOpenRef.current) dropRemap();
  }, [leaving, leaveAsk, dropRemap]);

  const handlePageBack = useCallback((e: React.MouseEvent) => {
    if (selectIsDirty(useEditorStore.getState())) {
      e.preventDefault();
      setLeaveAsk({ kind: 'dismiss' });
      return;
    }
    void closeEditorDraft(draftKey);
    onDismiss();
  }, [draftKey, onDismiss]);

  // Hotkeys — same Wave 1 + Day-9 useKey/splitKey fixes.
  const cycleBrushSize = useCallback(
    (delta: number) => {
      const cur = useEditorStore.getState().brushSize;
      const idx = VALID_BRUSH_SIZES.indexOf(cur);
      const nextIdx = Math.max(0, Math.min(VALID_BRUSH_SIZES.length - 1, idx + delta));
      const next = VALID_BRUSH_SIZES[nextIdx];
      if (next !== cur) {
        setBrushSize(next);
        if (brushToastTimerRef.current) clearTimeout(brushToastTimerRef.current);
        setBrushToast(`Brush: ${next}px`);
        brushToastTimerRef.current = setTimeout(() => setBrushToast(null), 1200);
      }
    },
    [setBrushSize]
  );

  // "Clean leftover background": one undo step, then say how many pixels
  // changed (cleared or recolored) and in how many key colors, any green,
  // blue or cyan it left as art, any pink it left marked, or that none was
  // found. The
  // overlay, when on, rescans through the pixel subscription.
  const handleCleanResidue = useCallback(() => {
    // Layers L1: on a hidden or locked layer the store refuses, and the
    // layer's line is said; no result line (AUDIT layers-l1 r1 LOW-1).
    const now = useEditorStore.getState();
    if (blockedReason(now.layers[now.activeLayer])) { cleanResidue(); return; }
    if (cleaningRef.current) return;
    cleaningRef.current = true;
    // A new press puts the last line away, the opening line's too, answered.
    setCleanNote(null);
    if (openingShownRef.current) answerOpeningLine();
    // Read in slices (HQ 2026-12-30-069). After a blink the button says it
    // is working, and so does the status line, which a phone keeps once
    // its More sheet closes.
    let saidBusy = false;
    const slow = setTimeout(() => {
      setCleanBusy(true);
      if (brushToastTimerRef.current) clearTimeout(brushToastTimerRef.current);
      setBrushToast(CLEAN_LEFTOVER_BUSY);
      saidBusy = true;
    }, CLEAN_BUSY_MS);
    // Every frame in one go: pink, the key colors and white (DESIGN's
    // ticket leftover-on-open, sections 3, 7 and 8). What it did is said in
    // the line above the canvas, which follows the store's lastClean.
    void cleanResidueInSlices().then((r) => {
      clearTimeout(slow);
      cleaningRef.current = false;
      setCleanBusy(false);
      if (saidBusy) setBrushToast(null);
      setCleanLineHidden(null);
      setMarksHiddenFor(null);
      // The picture changed while it read: nothing was cleaned (section 8.2).
      if (!r) {
        setCleanNote(CHANGED_WHILE_LINE);
        return;
      }
      // Nothing taken and nothing marked: a line with no buttons.
      if (r.frames === 0 && r.marked === 0) setCleanNote(cleanLine({ ...r, took: false }).text);
    });
  }, [cleanResidue, cleanResidueInSlices, answerOpeningLine]);

  // The opening line's three buttons (section 2). Clean takes only what the
  // scan found as the sprite opened, on pixels that still hold what they held
  // then (section 4); on an equipment layer, the drawing's own Clean.
  const handleOpeningClean = useCallback(() => {
    const o = opening;
    if (!o) return;
    const now = useEditorStore.getState();
    if (blockedReason(now.layers[now.activeLayer])) { cleanResidue(); return; }
    const eq = now.layers[now.activeLayer]?.role === 'equipment';
    if (eq) { handleCleanResidue(); return; }
    answerOpeningLine();
    setCleanNote(null);
    setCleanLineHidden(null);
    setMarksHiddenFor(null);
    const r = now.cleanAsOpened(o.rec, o.ids);
    if (r && r.frames === 0 && r.marked === 0) setCleanNote(cleanLine({ ...r, took: false }).text);
  }, [opening, cleanResidue, handleCleanResidue, answerOpeningLine]);
  // "Show where": the leftover marks on, and Fix and check open where it is;
  // the line stays.
  const handleOpeningShow = useCallback(() => {
    if (!showResidueRef.current) toggleShowResidue();
    if (!sectionOpen('fix', sections, layerCount)) flipSection('fix');
  }, [toggleShowResidue, sections, layerCount, flipSection]);

  // "Clean the marked pixels too" (section 8): every marked pixel in every
  // frame, as a step of its own; focus goes to "Undo cleaning".
  const handleCleanMarked = useCallback(() => {
    const m = cleanMarked();
    if (m.pixels > 0) cleanFocusRef.current = 'undo';
  }, [cleanMarked]);
  // "Undo cleaning": the toolbar's Undo, one step (section 8.3: the second
  // press first, then the Clean).
  const handleUndoCleaning = useCallback(() => {
    const st = useEditorStore.getState().liveClean();
    if (!st) return;
    undo();
    if (st.second) cleanFocusRef.current = st.clean.done.marked > 0 ? 'marked' : 'undo';
  }, [undo]);

  // Fix #3: scope every editor hotkey to the 'editor' scope so they don't
  // fire while a text input (e.g., the future project-name prompt or a
  // gallery search) is focused. The matching <HotkeysProvider initiallyActive
  // Scopes={['editor']}> wraps both editor mount sites (modal + page).
  // The brush keys fire only when the press is not a zoom shortcut: useKey
  // matches a single key whatever the modifiers (W2 audit r2, finding 1;
  // REV on #46, P2 a and P3 a; editorZoom.isBrushKey).
  useHotkeys('[', (e) => { if (isBrushKey(e)) cycleBrushSize(-1); }, { useKey: true, scopes: [EDITOR_HOTKEY_SCOPE] });
  useHotkeys(']', (e) => { if (isBrushKey(e)) cycleBrushSize(+1); }, { useKey: true, scopes: [EDITOR_HOTKEY_SCOPE] });
  useHotkeys('-', (e) => { if (isBrushKey(e)) cycleBrushSize(-1); }, { useKey: true, scopes: [EDITOR_HOTKEY_SCOPE] });
  useHotkeys(['=', '+'], (e) => { if (isBrushKey(e)) cycleBrushSize(+1); }, { useKey: true, splitKey: '_', scopes: [EDITOR_HOTKEY_SCOPE] });
  // ED-11: comma and period step through the frames, as in Aseprite; Alt with
  // Left or Right moves the active frame. A step stops playback.
  const stepFrame = useCallback((by: number) => {
    const st = useEditorStore.getState();
    const next = st.activeFrame + by;
    if (next < 0 || next >= st.frames.length) return;
    setPlaying(false);
    st.selectFrame(next, 'only');
  }, []);
  // The sheet check (DESIGN 2026-12-26-034): "Go to frame {n}" selects the
  // frame, which the frame strip scrolls into view; off palette opens
  // Preview snap.
  const goToFrame = useCallback((index: number) => {
    setPlaying(false);
    useEditorStore.getState().selectFrame(index, 'only');
  }, []);
  const sheetCheck = useEditorSheetCheck({ onGoToFrame: goToFrame, onPreviewSnap: previewSnap, group: checkGroup });
  const moveActiveFrame = useCallback((by: number) => {
    const st = useEditorStore.getState();
    const to = st.activeFrame + by;
    if (to < 0 || to >= st.frames.length) return;
    setPlaying(false);
    st.moveFrame(st.activeFrame, to);
  }, []);
  // The comma is react-hotkeys-hook's list delimiter, so this binding names another.
  useHotkeys(',', (e) => { if (framesMode && isBrushKey(e)) stepFrame(-1); }, { useKey: true, delimiter: '|', scopes: [EDITOR_HOTKEY_SCOPE] });
  useHotkeys('.', (e) => { if (framesMode && isBrushKey(e)) stepFrame(+1); }, { useKey: true, scopes: [EDITOR_HOTKEY_SCOPE] });
  useHotkeys('alt+left', (e) => { if (framesMode) { e.preventDefault(); moveActiveFrame(-1); } }, { scopes: [EDITOR_HOTKEY_SCOPE] });
  useHotkeys('alt+right', (e) => { if (framesMode) { e.preventDefault(); moveActiveFrame(+1); } }, { scopes: [EDITOR_HOTKEY_SCOPE] });
  useHotkeys('mod+z', (e) => { e.preventDefault(); undo(); }, { scopes: [EDITOR_HOTKEY_SCOPE] });
  useHotkeys('mod+shift+z', (e) => { e.preventDefault(); redo(); }, { scopes: [EDITOR_HOTKEY_SCOPE] });
  // Onion skin: O (Aseprite uses F3, which is the browser's Find Next).
  // Plain O only: not with a modifier (Ctrl/Cmd+O is the browser's Open) and
  // not on a held key's repeats.
  useHotkeys('o', (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (onionAvailable) toggleOnion();
  }, { useKey: true, scopes: [EDITOR_HOTKEY_SCOPE] }, [onionAvailable, toggleOnion]);

  // The Select tool's keys, while there is a selection: the arrows move it
  // 1 px (4 with Shift), lifting it first; Enter is Done; Escape is Cancel;
  // Delete and Backspace delete it. In the capture phase, so Escape cancels
  // the selection rather than closing the modal editor. Only for keys aimed
  // at the editor (or at nothing), never while the zoom menu, the Colors
  // sheet or the leave dialog is open, and never with Ctrl, Cmd or Alt.
  useLayoutEffect(() => {
    sheetOpenRef.current = sheetOpen || moreOpen || optionsOpen || keysOpen || paletteUiOpen || framesUiOpen || downloadOpen || helpOpen || marksOpen || layerMenuOpen;
    leaveAskOpenRef.current = leaveAsk !== null;
  }, [sheetOpen, moreOpen, optionsOpen, keysOpen, paletteUiOpen, framesUiOpen, downloadOpen, helpOpen, marksOpen, layerMenuOpen, leaveAsk]);
  // A sheet that opens takes the one-line hint away, so it never sits
  // behind one (DESIGN 2026-11-30-049).
  useEffect(() => {
    if (sheetOpen || moreOpen || optionsOpen) setBrushToast(null);
  }, [sheetOpen, moreOpen, optionsOpen]);
  useEffect(() => {
    if (tool !== 'select') return;
    const onKey = (e: KeyboardEvent) => {
      // While Replace color is open the selection waits: its keys belong to
      // the panel, and Escape is the panel's Cancel (AUDIT ED-06 r2, M1, L1).
      if (replaceOpenRef.current) return;
      if (remapOpenRef.current) return;
      const st = useEditorStore.getState();
      if (!st.selection && !st.floating) return;
      if (sheetOpenRef.current || leaveAskOpenRef.current || zoomMenuOpenRef.current) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      const root = rootRef.current;
      if (t && t !== document.body && !(root && root.contains(t))) return;
      const typing = !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
      const stop = () => {
        e.preventDefault();
        e.stopPropagation();
      };
      // A key typed in a field is the field's, Escape included: it ends a
      // layer's rename and leaves the selection (AUDIT layers-l1 r1 LOW-3).
      if (typing) return;
      if (e.key === 'Escape') {
        stop();
        cancelSelection();
        return;
      }
      const step = e.shiftKey ? NUDGE_SHIFT : NUDGE;
      const d =
        e.key === 'ArrowLeft' ? [-step, 0]
        : e.key === 'ArrowRight' ? [step, 0]
        : e.key === 'ArrowUp' ? [0, -step]
        : e.key === 'ArrowDown' ? [0, step]
        : null;
      if (d) {
        stop();
        if (!st.floating && !liftSelection(false)) return;
        moveFloatingBy(d[0], d[1]);
      } else if (e.key === 'Enter') {
        // Enter on a focused button presses that button instead.
        if (t?.closest('button, a, [role="button"], [role^="menuitem"]')) return;
        stop();
        doneSelection();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        stop();
        deleteSelected();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [tool, cancelSelection, liftSelection, moveFloatingBy, doneSelection, deleteSelected]);

  // Magic fix's preview. Enter is Fix and Escape is Cancel while it shows
  // (Enter on a focused button presses that button), unless Select's keys
  // have a selection to work on, Replace color or Remap colors is open, or
  // a sheet, the zoom menu or the leave question is. Changing tool, zooming
  // and panning keep the preview; a change to the picture (an edit, Undo,
  // another frame) or Replace color or Remap colors opening drops it, since
  // its marks would be stale.
  const magicShown = magicPreview !== null && magicDraft === null;
  // The bar's room stays while a new loop is drawn over a preview, so the
  // picture never moves under the pointer.
  const magicRoom = magicPreview !== null;
  useEffect(() => {
    if (!magicPreview) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' && e.key !== 'Escape') return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat) return;
      if (remapOpenRef.current) return;
      if (replaceOpenRef.current || sheetOpenRef.current || leaveAskOpenRef.current || zoomMenuOpenRef.current) return;
      if (magicPressRef.current) return;
      const st = useEditorStore.getState();
      if (st.activeTool === 'select' && (st.selection || st.floating)) return;
      const t = e.target as HTMLElement | null;
      const root = rootRef.current;
      const host = root?.closest('[role="dialog"]') ?? root;
      if (t && t !== document.body && !(host && host.contains(t))) return;
      // The bar's own controls are the bar: on its tick too, Escape cancels
      // and Enter fixes; a text field elsewhere keeps its keys (AUDIT
      // magic-fix r1 L3).
      const inBar = !!t && !!magicBarRef.current?.contains(t);
      if (!inBar && t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (e.key === 'Enter' && t?.closest('button, a, [role="button"], [role^="menuitem"]')) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Enter') fixMagic();
      else endMagic();
    };
    window.addEventListener('keydown', onKey, true);
    const unsubscribe = useEditorStore.subscribe((now, was) => {
      if (now.revision !== was.revision || now.pixels !== was.pixels) setMagic(null);
    });
    return () => {
      window.removeEventListener('keydown', onKey, true);
      unsubscribe();
    };
  }, [magicPreview, fixMagic, endMagic, setMagic]);
  useEffect(() => {
    if (replaceUi) setMagic(null);
  }, [replaceUi, setMagic]);
  // ED-16: Remap colors shows its result on the picture.
  useEffect(() => {
    if (remapOpen) setMagic(null);
  }, [remapOpen, setMagic]);
  // The marks: cyan where a pixel goes, red on a cyan key, yellow where one
  // is filled (magicOverlay), drawn into the layer over the image.
  useEffect(() => {
    const c = magicCanvasRef.current;
    if (!c || !magicPreview) return;
    const { plan } = magicPreview;
    c.width = plan.width;
    c.height = plan.height;
    c.getContext('2d')!.putImageData(new ImageData(magicOverlay(plan), plan.width, plan.height), 0, 0);
  }, [magicPreview]);
  // The bar sits 8 px above the zoom pill, or the frame strip when it
  // shows, measured, since both change height by pointer and width. It
  // floats over the bottom of the canvas area: the canvas view keeps its
  // size, so the picture never moves while the bar shows (DESIGN
  // 2026-12-16-046, in place of -069's room above the bar).
  useLayoutEffect(() => {
    if (!magicShown) return;
    const measure = () => {
      const area = canvasAreaRef.current;
      const pill = zoomPillRef.current;
      if (!area || !pill) return;
      const strip = area.querySelector<HTMLElement>('[data-frame-strip]');
      const below = Math.min(pill.getBoundingClientRect().top, strip ? strip.getBoundingClientRect().top : Infinity);
      const bottom = Math.round(area.getBoundingClientRect().bottom - below + 8);
      const height = magicBarRef.current ? Math.ceil(magicBarRef.current.getBoundingClientRect().height) : 0;
      const top = bottom + height;
      setMagicBarAt((old) => (old.bottom === bottom && old.top === top ? old : { bottom, top }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    for (const el of [magicBarRef.current, canvasAreaRef.current, canvasAreaRef.current?.querySelector<HTMLElement>('[data-frame-strip]')]) {
      if (el) ro.observe(el);
    }
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [magicShown, framesMode]);

  // The tool keys (DESIGN's tools batch, A6): B, E, I, G, M, L and U choose
  // a tool and S turns Mirror drawing on or off, as plain letters only (never
  // with Ctrl, Cmd or Alt, never a held key's repeat, never typed into a
  // field); Shift+H flips the selection, or the image with none; with a
  // selection, Shift+V flips it, R and Shift+R turn it; Ctrl or Cmd A selects
  // all and D deselects. Only for keys aimed at the editor (or at nothing),
  // and never while a sheet, the zoom menu or the leave question is open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (sheetOpenRef.current || leaveAskOpenRef.current || zoomMenuOpenRef.current) return;
      const t = e.target as HTMLElement | null;
      // The editor, or in the modal editor the dialog that holds it (its
      // panel takes the focus when it opens).
      const root = rootRef.current;
      const host = root?.closest('[role="dialog"]') ?? root;
      if (t && t !== document.body && !(host && host.contains(t))) return;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      const st = useEditorStore.getState();
      if (!st.pixels) return;
      if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        openKeys();
        return;
      }
      // While Replace color is open the tools wait: its panel holds the Tool
      // group's place, and the picture is only marked (AUDIT ED-06 r2, M1).
      if (replaceOpenRef.current) return;
      if (remapOpenRef.current) return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && !e.repeat && (k === 'a' || k === 'd')) {
        e.preventDefault();
        if (k === 'a') {
          setTool('select');
          setSelection(new Uint8Array(st.width * st.height).fill(1));
        } else if (st.floating) {
          doneSelection();
        } else if (st.selection) {
          setSelection(null);
        }
        return;
      }
      if (!isPlainLetter(e)) return;
      const hasSel = !!st.selection || !!st.floating;
      if (e.shiftKey) {
        if (k === 'h') {
          e.preventDefault();
          if (hasSel) transformSelection('flipH');
          else flipHorizontal();
        } else if (k === 'v' && hasSel) {
          e.preventDefault();
          transformSelection('flipV');
        } else if (k === 'r' && hasSel) {
          e.preventDefault();
          transformSelection('left');
        }
        return;
      }
      if (k === 'r') {
        if (hasSel) {
          e.preventDefault();
          transformSelection('right');
        }
        return;
      }
      if (k === MIRROR_KEY.toLowerCase()) {
        e.preventDefault();
        toggleMirror();
        return;
      }
      const def = TOOL_DEFS.find((d) => d.key !== null && d.key.toLowerCase() === k);
      if (def) {
        e.preventDefault();
        setTool(def.id as Tool);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setTool, setSelection, doneSelection, transformSelection, flipHorizontal, toggleMirror, openKeys]);

  // The canvas view starts below the Select tool's bars (DESIGN -013): their
  // bottom plus 8 px. Measured, and measured again when they wrap (a phone,
  // or Same color's Tolerance) or the canvas area changes size. Fit and
  // centring then work below them.
  // "Erase area" with Every frame on and its strip shown, the same way.
  const everyStripShown = tool === 'erasearea' && eraseEvery && storeFrames.length > 1;
  useLayoutEffect(() => {
    if (tool !== 'select' && !everyStripShown) {
      // XF-L1: the bars go; the view from before them comes back if the
      // person left it as the editor set it.
      const saved = barsSavedRef.current;
      const left = barsAdjustedRef.current;
      barsSavedRef.current = null;
      barsAdjustedRef.current = null;
      barsRestoreRef.current = saved && left && sameZoomView({ zoom: zoomRef.current, pan: panRef.current }, left) ? saved : null;
      setSelInset(0);
      return;
    }
    const bars = tool === 'select' ? selBarsRef.current : areaBarsRef.current;
    const area = canvasAreaRef.current;
    if (!bars || !area) return;
    if (!barsSavedRef.current) {
      barsRestoreRef.current = null;
      barsSavedRef.current = { zoom: zoomRef.current, pan: { ...panRef.current } };
      barsAdjustedRef.current = barsSavedRef.current;
    }
    const measure = () => {
      const v = Math.ceil(bars.getBoundingClientRect().bottom - area.getBoundingClientRect().top + 8);
      setSelInset((old) => {
        if (v > old) keepWholeRef.current = true;
        return old === v ? old : v;
      });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(bars);
    ro.observe(area);
    return () => ro.disconnect();
  }, [tool, everyStripShown]);

  // XF-L1 (AUDIT features-r1; HQ 2026-12-29-404): the frame strip floats over
  // the bottom of the canvas area, so the view ends above it: fit, centring
  // and panning then keep every row of the picture clear of the strip, at
  // opening as with Every frame on. Measured, and measured again when the
  // strip or the area changes size.
  const stripShown = framesMode && editorWidth > 0;
  useLayoutEffect(() => {
    const area = canvasAreaRef.current;
    const strip = stripShown ? area?.querySelector<HTMLElement>('[data-frame-strip]') : null;
    if (!area || !strip) {
      setStripInset(0);
      return;
    }
    const measure = () => {
      const r = strip.getBoundingClientRect();
      const v = r.height > 0 ? Math.max(0, Math.ceil(area.getBoundingClientRect().bottom - r.top + 8)) : 0;
      setStripInset((old) => {
        if (old === 0 && v > 0) stripArrivedRef.current = true;
        else if (v > old) keepWholeRef.current = true;
        return old === v ? old : v;
      });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(strip);
    ro.observe(area);
    return () => ro.disconnect();
  }, [stripShown]);
  // The room kept below a fitted picture: the top's once the strip ends the
  // view (the zoom control sits under it), the zoom control's otherwise.
  const viewBottom = Math.max(replaceInset, stripInset);
  useLayoutEffect(() => {
    padBottomRef.current = stripInset > 0 && stripInset >= replaceInset ? FIT_PAD_TOP : FIT_PAD_BOTTOM;
    stripInsetRef.current = stripInset;
  }, [stripInset, replaceInset]);

  // DESIGN -081: how far Replace color's sheet reaches over the canvas area
  // on a phone. The canvas view ends above it and refits to the room left,
  // unless the person moved the view since the last fit; when the sheet
  // closes, the view from before it opened comes back.
  // ED-16's sheet (Remap colors) keeps the canvas view the same way.
  const sheetKind = wide ? null : replaceUi ? 'replace' : remapOpen ? 'remap' : null;
  const replaceSheetShown = sheetKind !== null;
  useLayoutEffect(() => {
    // XF-R1: only what reaches past the frame strip counts; a sheet no
    // higher than the strip leaves the view as it is, with nothing waiting.
    const setInset = (v: number) => {
      const reach = sheetReach(v, stripInsetRef.current);
      const r = sheetInset(sheetViewStateRef.current, reach, { zoom: zoomRef.current, pan: panRef.current });
      if (r.step === 'none') return;
      sheetViewStateRef.current = r.state;
      refitAboveSheetRef.current = r.step === 'fit';
      setReplaceInset(reach);
    };
    if (!replaceSheetShown) {
      const before = sheetViewStateRef.current;
      const { state, restore } = sheetClosed(before);
      sheetViewStateRef.current = state;
      if (!restore) return;
      if (before.inset === 0) {
        // Nothing to resize: put the view back here.
        commitRef.current(restore.zoom, restore.pan);
        return;
      }
      // The fit below puts it back once the canvas area has grown.
      restoreViewRef.current = restore;
      setReplaceInset(0);
      return;
    }
    const sheet = replaceSheetRef.current;
    const area = canvasAreaRef.current;
    if (!sheet || !area) return;
    const measure = () => setInset(Math.max(0, Math.ceil(area.getBoundingClientRect().bottom - sheet.getBoundingClientRect().top)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(sheet);
    ro.observe(area);
    return () => ro.disconnect();
  }, [replaceSheetShown, sheetKind]);

  // Leaving the Select tool ends a press and its shape (the store puts a
  // lifted piece down).
  useEffect(() => {
    if (tool === 'select') return;
    selPressRef.current = null;
    setSelDraft(null);
    selHoverRef.current = false;
    setSelHover(false);
  }, [tool]);

  // What the selection shows: the lifted piece where it sits, or the
  // selected cells. Its outline is drawn in CSS px, so it is redrawn at
  // each zoom; a lifted piece's outline is drawn once per flip or turn and
  // moved with it (and shows the part that would be cut off).
  const selOutline = useMemo(() => {
    if (floating) return outlinePath(floating.mask, floating.w, floating.h, zoom);
    if (selection) return outlinePath(selection, editorWidth, editorHeight, zoom);
    return '';
  }, [floating?.mask, floating?.w, floating?.h, selection, editorWidth, editorHeight, zoom]); // eslint-disable-line react-hooks/exhaustive-deps
  const selShift = floating ? { x: floating.x * zoom, y: floating.y * zoom } : { x: 0, y: 0 };
  // Layers L3 (AUDIT layers-l3 r1 M1): on an equipment layer, the cells
  // that land where the drawing does not reach on this frame are cut off
  // too, so the warning shows before Done.
  const stripCells = (() => {
    if (!floating || !equipmentOffsetKey) return 0;
    const [ox, oy] = equipmentOffsetKey.split(',').map(Number);
    let n = 0;
    for (let py = 0; py < floating.h; py++) {
      for (let qx = 0; qx < floating.w; qx++) {
        if (!floating.mask[py * floating.w + qx]) continue;
        const tx = floating.x + qx, ty = floating.y + py;
        if (tx >= 0 && ty >= 0 && tx < editorWidth && ty < editorHeight && offDrawing(editorWidth, editorHeight, { x: ox, y: oy }, tx, ty)) n++;
      }
    }
    return n;
  })();
  const cutOff = floating ? cellsOutside(editorWidth, editorHeight, floating, floating.x, floating.y) + stripCells : 0;
  const hasSelection = selection !== null || floating !== null;
  // Below 4x a thin piece's outline is hard to see: the selected cells are
  // tinted cyan as well.
  const showTint = tool === 'select' && hasSelection && zoom < 4;
  useEffect(() => {
    const c = selTintRef.current;
    if (!c) return;
    if (!showTint || editorWidth <= 0 || editorHeight <= 0) {
      c.getContext('2d')?.clearRect(0, 0, c.width, c.height);
      return;
    }
    if (c.width !== editorWidth || c.height !== editorHeight) {
      c.width = editorWidth;
      c.height = editorHeight;
    }
    const mask = floating ? placedMask(editorWidth, editorHeight, floating, floating.x, floating.y) : selection;
    if (!mask) return;
    c.getContext('2d')!.putImageData(new ImageData(residueOverlay(mask, editorWidth, editorHeight), editorWidth, editorHeight), 0, 0);
  }, [showTint, floating, selection, editorWidth, editorHeight]);

  // Fix #4: cancel pending RAF + brush-toast timer on unmount. They're
  // otherwise no-ops if the component is gone (React 19 swallows setState),
  // but explicit cleanup prevents any post-unmount callbacks from firing.
  useEffect(() => {
    return () => {
      if (cursorRafRef.current !== null) {
        cancelAnimationFrame(cursorRafRef.current);
        cursorRafRef.current = null;
      }
      if (brushToastTimerRef.current !== null) {
        clearTimeout(brushToastTimerRef.current);
        brushToastTimerRef.current = null;
      }
      // A residue rescan scheduled just before the editor closed never runs.
      if (residueTimerRef.current !== null) {
        clearTimeout(residueTimerRef.current);
        residueTimerRef.current = null;
      }
      // Nor does an "Erase area" preview.
      if (areaRafRef.current !== null) {
        cancelAnimationFrame(areaRafRef.current);
        areaRafRef.current = null;
      }
      // Nor does a zoom animation's backstop (W2 audit r2, finding 9).
      if (zoomAnimTimerRef.current !== null) {
        clearTimeout(zoomAnimTimerRef.current);
        zoomAnimTimerRef.current = null;
      }
      zoomAnimRef.current?.cancel();
      zoomAnimRef.current = null;
    };
  }, []);

  // Dev-only round-trip self-test for the recovery store. Hostname-gated
  // (NODE_ENV is 'production' on dev.spritebrew.pages.dev too — Cloudflare
  // Pages builds every deployment with `next build`). Module-scope flag
  // ensures we run once per page load even across Strict Mode remounts.
  useEffect(() => {
    if (!isDevHost() || recoverySelfTestRan) return;
    recoverySelfTestRan = true;
    void devRecoverySelfTest()
      .then((pass) => console.log(`[editorRecovery] self-test: ${pass ? 'PASS' : 'FAIL'}`))
      .catch((err) => console.warn('[editorRecovery] self-test threw', err));
  }, []);


  // The tool in use's options (A5): the brush size for the Pencil, Eraser,
  // Line and Rectangle; Fill's Diagonals too and Tolerance; Rectangle's
  // Filled. The side panel's Tool group shows them, and on a phone the
  // tool's options sheet (or the top of More tools, for a tool kept there).
  // Each row is 44 px tall by touch.
  const toolOptions = (where: 'panel' | 'sheet') => {
    const rows: React.ReactNode[] = [];
    if (tool === 'pencil' || tool === 'eraser' || tool === 'line' || tool === 'rect') {
      rows.push(
        <div key="brush" role="group" aria-label="Brush size" className="flex flex-col gap-1">
          <span className="text-[11px] font-mono text-text-secondary">Brush size</span>
          <div className="grid grid-cols-5 gap-1">
            {VALID_BRUSH_SIZES.map((size) => (
              <button
                key={size}
                type="button"
                onClick={() => setBrushSize(size)}
                aria-label={`Brush size ${size}px`}
                aria-pressed={brushSize === size}
                title={`Brush size ${size}px ( [ / ] )`}
                className={`h-7 pointer-coarse:h-11 rounded text-[10px] font-mono cursor-pointer transition-colors ${FOCUS_RING}
                  ${brushSize === size
                    ? 'bg-accent-amber text-bg-primary'
                    : 'bg-bg-elevated text-text-secondary hover:bg-bg-hover border border-border-subtle'
                  }`}
              >
                {size}
              </button>
            ))}
          </div>
        </div>,
      );
    }
    if (tool === 'pencil') {
      rows.push(
        <div key="pixelperfect" className="flex flex-col">
          <label
            title={PIXEL_PERFECT_TITLE}
            className={`flex items-center gap-2 min-h-8 pointer-coarse:min-h-11 text-[11px] font-mono text-text-secondary ${brushSize === 1 ? 'cursor-pointer' : 'opacity-50 cursor-not-allowed'}`}
          >
            <input
              type="checkbox"
              checked={pixelPerfect}
              onChange={(e) => { if (brushSize === 1) changePixelPerfect(e.target.checked); }}
              aria-disabled={brushSize !== 1 || undefined}
              aria-describedby={`${pixelPerfectId}-${where}`}
              className="accent-[var(--accent-amber)] w-4 h-4 cursor-pointer"
            />
            {PIXEL_PERFECT_LABEL}
          </label>
          {/* In the column the note is the Pencil's card's now (DESIGN
              2026-12-29-174, 4), and stays for screen readers; on a phone,
              with no cards, it shows. */}
          <p id={`${pixelPerfectId}-${where}`} className={where === 'panel' ? 'sr-only' : 'text-xs font-mono text-text-muted'}>
            {brushSize === 1 ? PIXEL_PERFECT_HELP : PIXEL_PERFECT_HELP_WIDE}
          </p>
        </div>,
      );
    }
    if (tool === 'fill') {
      rows.push(
        <label key="diag" className="flex items-center gap-2 min-h-8 pointer-coarse:min-h-11 text-[11px] font-mono text-text-secondary cursor-pointer">
          <input
            type="checkbox"
            checked={fillDiagonals}
            onChange={(e) => changeFillDiagonals(e.target.checked)}
            className="accent-[var(--accent-amber)] w-4 h-4 cursor-pointer"
          />
          {DIAGONALS_LABEL}
        </label>,
        <div key="tol" className="flex items-center gap-2 min-h-8 pointer-coarse:min-h-11">
          <label htmlFor={`${fillToleranceId}-${where}`} className="text-[11px] font-mono text-text-secondary">
            {TOLERANCE_LABEL}
          </label>
          <input
            id={`${fillToleranceId}-${where}`}
            type="range"
            min={0}
            max={FILL_TOLERANCE_MAX}
            value={fillTolerance}
            onChange={(e) => changeFillTolerance(Number(e.target.value))}
            aria-valuetext={fillTolerance === 0 ? EXACT_LABEL : String(fillTolerance)}
            className="flex-1 min-w-0 pointer-coarse:min-h-11 accent-[var(--accent-amber)] cursor-pointer"
          />
          <output htmlFor={`${fillToleranceId}-${where}`} className="w-10 text-right text-[11px] font-mono text-text-primary tabular-nums">
            {fillTolerance === 0 ? EXACT_LABEL : fillTolerance}
          </output>
        </div>,
        // ED-06: the last fill's replaced color, in every frame (DESIGN -056).
        <button
          key="everywhere"
          type="button"
          data-replace-everywhere={where}
          onClick={() => openReplace({
            from: lastFillFrom,
            everywhere: true,
            returnTo: where === 'panel'
              ? () => panelRef.current?.querySelector<HTMLElement>('[data-replace-everywhere="panel"]') ?? null
              : () => optionsReturnRef.current,
          })}
          disabled={!hasPixels}
          className={`self-start min-h-8 pointer-coarse:min-h-11 px-1 rounded text-[11px] font-mono text-accent-amber hover:text-accent-amber-strong underline underline-offset-2 cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed ${FOCUS_RING}`}
        >
          {REPLACE_EVERYWHERE_LABEL}
        </button>,
      );
    }
    if (tool === 'rect') {
      rows.push(
        <label key="filled" className="flex items-center gap-2 min-h-8 pointer-coarse:min-h-11 text-[11px] font-mono text-text-secondary cursor-pointer">
          <input
            type="checkbox"
            checked={rectFilled}
            onChange={(e) => setRectFilled(e.target.checked)}
            className="accent-[var(--accent-amber)] w-4 h-4 cursor-pointer"
          />
          {FILLED_LABEL}
        </label>,
      );
    }
    return rows;
  };
  // Mirror drawing's option and hint, while it is on (A4, A5).
  const mirrorOptions = mirror ? (
    <div className="flex flex-col gap-1">
      <label className="flex items-center gap-2 min-h-8 pointer-coarse:min-h-11 text-[11px] font-mono text-text-secondary cursor-pointer">
        <input
          type="checkbox"
          checked={mirrorHorizontal}
          onChange={(e) => setMirrorHorizontal(e.target.checked)}
          className="accent-[var(--accent-amber)] w-4 h-4 cursor-pointer"
        />
        {MIRROR_HORIZONTAL_LABEL}
      </label>
      <p className="text-[11px] font-mono text-text-muted">{MIRROR_HINT}</p>
    </div>
  ) : null;
  const activeDef = toolDef(tool);
  const EditorHeading = layout === 'page' ? 'h1' : 'h2';

  // What the tip and the card say for each rail and IMAGE button: the tip is
  // what the native title said; the card adds the line, and while a button
  // is greyed, when it becomes available.
  const floatFor = (id: string): FloatInfo | null => {
    const info = (cid: CardId, tip: string, name: string, keyName: string | null, greyed: boolean, side: 'left' | 'right'): FloatInfo =>
      ({ tip, name, keyName, ...cardParts(cid, greyed), demo: hasCard(cid), side });
    const def = toolDef(id);
    if (def) return info(def.id, toolTitle(def.label, def.key, def.hint), def.label, def.key, false, 'right');
    switch (id) {
      case 'mirror': return info('mirror', toolTitle(MIRROR_LABEL, MIRROR_KEY), MIRROR_LABEL, MIRROR_KEY, false, 'right');
      case 'showleftover': return info('showleftover', SHOW_LEFTOVER_LABEL, SHOW_LEFTOVER_LABEL, null, !hasPixels, 'right');
      case 'showmarks': return info('showmarks', SHOW_MARKS_LABEL, SHOW_MARKS_LABEL, null, !hasPixels, 'right');
      case 'onion': return info('onion', 'Onion skin (O)', 'Onion skin', 'O', false, 'right');
      case 'undo': return info('undo', undoTitle(apple), 'Undo', undoTitle(apple).slice(6, -1), !canUndo, 'right');
      case 'redo': return info('redo', redoTitle(apple), 'Redo', redoTitle(apple).slice(6, -1), !canRedo, 'right');
      case 'revert': return info('revert', 'Revert to original (undoable)', 'Revert to original', null, !isDirty || noOriginal, 'left');
      case 'flip': return info('flip', 'Flip image', 'Flip image', null, !hasPixels, 'left');
      case 'replace': return info('replace', REPLACE_COLOR_LABEL, REPLACE_COLOR_LABEL, null, !hasPixels, 'left');
      case 'remap': return info('remap', REMAP_COLORS_LABEL, REMAP_COLORS_LABEL, null, !hasPixels, 'left');
      case 'cleanleftover': return info('cleanleftover', CLEAN_LEFTOVER_LABEL, CLEAN_LEFTOVER_LABEL, null, !hasPixels, 'left');
      case 'showoffpalette': return info('showoffpalette', SHOW_OFF_PALETTE_LABEL, SHOW_OFF_PALETTE_LABEL, null, false, 'left');
      default: return null;
    }
  };
  // On a phone: a tool's line and demo, at the top of its options sheet, or
  // of More tools for a tool kept there (section 4).
  const toolLearn = (id: ToolId, load: boolean) => (
    <div className="flex flex-col gap-2">
      <p className="text-[11px] font-mono leading-snug text-text-secondary">{CARD_WORDS[id].line}</p>
      {id === 'magicfix' && fixLayerName && <p data-magic-layer="" className="text-[11px] font-mono leading-snug text-text-primary [overflow-wrap:anywhere]">{magicFixLayerLine(fixLayerName)}</p>}
      <EditorToolDemo key={id} id={id} name={toolDef(id)?.label ?? id} width={192} mode="twice" load={load} />
    </div>
  );
  // "What do these do?": one switch, shown at the top of Fix and check,
  // Recolor and Image, opens the lines under their actions.
  // DESIGN 2026-12-29-174, 3: a "?" on each section's heading that has the
  // lines, keeping the full words as its name and tooltip; pressed, the
  // lines show in all three.
  const linesSwitch = (
    <button
      type="button"
      onClick={() => setImageLinesOpen((v) => !v)}
      aria-pressed={imageLinesOpen}
      aria-label={IMAGE_LINES_LABEL}
      title={IMAGE_LINES_LABEL}
      data-lines-button=""
      className={`flex items-center justify-center h-8 w-8 pointer-coarse:h-11 pointer-coarse:w-11 rounded cursor-pointer ${imageLinesOpen ? 'text-accent-amber bg-accent-amber/15' : 'text-text-muted hover:text-text-primary hover:bg-bg-hover'} ${FOCUS_RING}`}
    >
      <CircleHelp size={14} aria-hidden="true" />
    </button>
  );
  // The lines, under "What do these do?".
  const imageLine = (id: CardId, greyed: boolean) =>
    imageLinesOpen ? <p className="px-2 pb-1 text-[11px] font-mono leading-snug text-text-muted">{cardLine(id, greyed)}</p> : null;

  // Project palette P4: the swatches put its colors first; the off-palette
  // flag and "Show them" sit above the palette, in the panel and the Colors
  // sheet (the card shows in the panel, where a pointer hovers).
  const swatchColors = useMemo(() => projectColorsFirst(palette, palettes.project?.colors ?? null), [palette, palettes.project]);
  const offPaletteFlag = (where: 'panel' | 'sheet') => offPal && (
    <div data-offpalette="" className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <p className={`${where === 'panel' ? 'text-[11px]' : 'text-xs'} font-mono leading-snug text-text-secondary`}>{offPaletteLine(offPal.pixels, offPal.colors, frameCount > 1)}</p>
      {where === 'panel' ? (
        <span {...cards.anchorProps('showoffpalette', true)} className="flex">
          <button
            type="button"
            onClick={() => pickMark('offpalette')}
            aria-pressed={showOffPalette}
            aria-describedby={cards.describedBy('showoffpalette')}
            className={`text-[11px] font-mono text-accent-amber hover:text-accent-amber-strong cursor-pointer px-1.5 py-0.5 pointer-coarse:min-h-11 rounded hover:bg-bg-hover ${showOffPalette ? 'bg-accent-amber/15' : ''} ${FOCUS_RING}`}
          >
            {SHOW_OFF_PALETTE_LABEL}
          </button>
        </span>
      ) : (
        <button
          type="button"
          onClick={() => pickMark('offpalette')}
          aria-pressed={showOffPalette}
          className={`min-h-11 px-3 rounded text-xs font-mono text-accent-amber hover:text-accent-amber-strong hover:bg-bg-hover border border-border-subtle cursor-pointer ${showOffPalette ? 'bg-accent-amber/15' : ''}`}
        >
          {SHOW_OFF_PALETTE_LABEL}
        </button>
      )}
    </div>
  );

  // The Tolerance control: "Erase area" and the Select tool's Same color
  // share one value.
  const toleranceControl = (
    <div className="flex items-center gap-2 px-3 py-1 rounded-xl bg-bg-primary/90 backdrop-blur-sm border border-border-subtle">
      <label htmlFor={toleranceId} className="text-xs font-mono text-text-secondary">
        Tolerance
      </label>
      <input
        id={toleranceId}
        type="range"
        min={0}
        max={ERASE_AREA_MAX}
        value={eraseTolerance}
        onChange={(e) => setEraseTolerance(Number(e.target.value))}
        className="w-28 pointer-coarse:min-h-11 accent-[var(--accent-amber)] cursor-pointer"
      />
      <output htmlFor={toleranceId} className="w-6 text-right text-xs font-mono text-text-primary tabular-nums">
        {eraseTolerance}
      </output>
    </div>
  );

  // Below one device pixel per image pixel, nearest-neighbour drops whole
  // rows and columns of 1 px art; the layers draw smoothed there (W2 audit).
  const layerRendering: 'auto' | 'pixelated' = zoom * dpr < 1 ? 'auto' : 'pixelated';

  return (
    <>
    <div
      ref={rootRef}
      // The whole editor takes every touch: no page scroll or pinch-zoom
      // from anywhere in it (BUILD 2026-10-29). The toolbar and the side
      // panel scroll, so they allow panning (and still no pinch-zoom).
      style={{ touchAction: 'none' }}
      className="h-full grid bg-bg-primary grid-rows-[auto_minmax(0,1fr)_auto] grid-cols-1 [grid-template-areas:'header''canvas''bottombar'] md:grid-rows-[auto_minmax(0,1fr)] md:grid-cols-[56px_1fr_280px] md:pointer-coarse:grid-cols-[60px_1fr_280px] md:[grid-template-areas:'header_header_header''toolbar_canvas_sidepanel']"
    >
      {/* Header, and under it an opened file's notice (Layers L4). */}
      <div className="[grid-area:header] flex flex-col min-w-0">
      <header className="flex items-center justify-between gap-2 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] md:pt-3 border-b border-border-default bg-bg-primary">
        {/* The page's own heading while editing: an h1 on /editor, which has
            no other (AUDIT 2026-12-14-046 L1); an h2 in the dialog, over a
            page with its own. */}
        <EditorHeading className="flex-1 min-w-0 truncate text-sm font-mono font-semibold text-text-primary">
          {/* A space, not a margin, between the name and the size, so the
              heading reads "Pixel Editor 32 × 32" (AUDIT r1 L2); the space is
              the gap the margin made. */}
          <span className="sr-only md:not-sr-only">Pixel Editor</span>{' '}
          <span className={`${layout === 'page' ? '' : 'sr-only md:not-sr-only '}text-text-muted font-normal`}>
            {frameWidth} × {frameHeight}
            {layout === 'page' && storeFrames.length > 1 && (
              <>
                <span className="hidden md:inline">{DOWNLOAD_WORDS.framesTitle(storeFrames.length)}</span>
                <span className="md:hidden">{DOWNLOAD_WORDS.framesShort(storeFrames.length)}</span>
              </>
            )}
          </span>
          {/* The work is kept in this browser's draft, and now it says so. */}
          {layout === 'page' && <span data-kept-line="" className="hidden md:inline ml-3 text-[11px] text-text-muted font-normal">{DOWNLOAD_WORDS.kept}</span>}
        </EditorHeading>

        {layout === 'modal' ? (
          <div className="flex items-center gap-2 shrink-0">
            {/* "Download PNG": a labelled ghost button, so it is not taken
                for Save (George, Nov 10; DESIGN 2026-11-11-007). It saves a
                file with the same doSaveAsDownload that page mode uses and
                leaves the caller's image alone; the sentence saying so is
                its tooltip and its description, and its name stays the
                visible label. The description's span is hidden, so it is
                read as the button's description only, not a second time as
                text beside it. */}
            <Button
              variant="ghost"
              size="sm"
              onClick={heldWhileRemap(doSaveAsDownload)}
              aria-disabled={remapOpen || undefined}
              aria-label={DOWNLOAD_PNG_LABEL}
              aria-describedby={remapOpen ? `${downloadHintId} ${holdLineId}` : downloadHintId}
              title={downloadHint}
              className={`shrink-0 whitespace-nowrap ${remapOpen ? HELD : ''}`}
            >
              <Download size={14} />
              <span className="md:hidden">{DOWNLOAD_PNG_SHORT}</span>
              <span className="hidden md:inline">{DOWNLOAD_PNG_LABEL}</span>
            </Button>
            <span id={downloadHintId} hidden>{downloadHint}</span>
            <EditorHelpMenu coarse={coarse} onKeys={openKeys} cardsOn={cardsOn} onCardsChange={changeCardsOn} onOpenChange={setHelpOpen} />
            {/* Primary Save in the always-visible header — replaces the
                sidepanel footer Save, which lived under `hidden md:flex`
                and was inaccessible on mobile. Routes through the same
                doSaveAndDismiss path (onSave + onSaveClose ?? onDismiss),
                so the post-Save close still bypasses attemptDismiss's
                dirty re-check. */}
            <Button variant="primary" size="sm" onClick={heldWhileRemap(doSaveAndDismiss)} aria-disabled={remapOpen || undefined} aria-describedby={remapOpen ? holdLineId : undefined} className={remapOpen ? HELD : ''}>
              <Save size={14} />
              Save
            </Button>
            <button
              onClick={onDismiss}
              className="p-1 rounded text-text-muted hover:text-text-primary hover:bg-bg-hover cursor-pointer shrink-0 min-h-11 min-w-11 flex items-center justify-center md:min-h-0 md:min-w-0 md:pointer-coarse:min-h-11 md:pointer-coarse:min-w-11"
              aria-label="Close editor"
            >
              <X size={16} />
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2 shrink-0">
            <Link href="/editor" onClick={handlePageBack}>
              <Button variant="ghost" size="sm">
                <ArrowLeft size={14} />
                <span className="sr-only md:not-sr-only">Back</span>
              </Button>
            </Link>
            {layout === 'page' && (
              <Button variant="secondary" size="sm" onClick={heldWhileRemap(handleSendToAnimator)} aria-disabled={remapOpen || undefined} aria-describedby={remapOpen ? holdLineId : undefined} className={remapOpen ? HELD : ''}>
                <Film size={14} />
                {/* On a phone the icon alone, so the heading's size and
                    frames fit beside "Download" (DESIGN editor-panel.md 2). */}
                <span className="sr-only md:not-sr-only">Send to Animator</span>
              </Button>
            )}
            {/* The "?" (DESIGN 2026-12-29-174, 1): the help page, the keys
                and the tool cards' switch, beside "Download". */}
            <EditorHelpMenu coarse={coarse} onKeys={openKeys} cardsOn={cardsOn} onCardsChange={changeCardsOn} onOpenChange={setHelpOpen} />
            {/* The Download menu (DESIGN pick 1; HQ 2026-12-29-083): the
                sheet first, then the frame showing and the Aseprite file.
                "Save" gave one frame of twelve. */}
            <EditorDownloadMenu
              onOpenChange={setDownloadOpen}
              frames={storeFrames.length}
              frame={storeActive + 1}
              across={sheetAcross(storeFrames.length, frameWidth)}
              width={frameWidth}
              height={frameHeight}
              onSheet={heldWhileRemap(doSheetDownload)}
              onFrame={heldWhileRemap(doFrameDownload)}
              onAseprite={heldWhileRemap(askAseprite)}
              held={remapOpen}
              heldClass={HELD}
              onHeld={heldWhileRemap(() => {})}
              describedBy={remapOpen ? holdLineId : undefined}
            />
          </div>
        )}
        <span id={holdLineId} hidden>{REMAP_HOLD_LINE}</span>
      </header>
      {/* Only once the file has opened (AUDIT p2 L1). */}
      {openedNotice && noticeOpen && !loadError && (
        <div role="status" data-opened-notice="" className="flex items-start gap-3 px-4 py-2 border-b border-accent-amber/40 bg-bg-surface max-h-40 overflow-auto">
          <div className="flex-1 min-w-0 text-xs font-mono">
            <p className="font-semibold text-text-primary">{openedNotice.title}</p>
            {openedNotice.lines.length > 0 && (
              <ul className="mt-1 flex flex-col gap-1 text-text-secondary leading-relaxed">
                {openedNotice.lines.map((l) => <li key={l}>{l}</li>)}
              </ul>
            )}
          </div>
          <button
            type="button"
            onClick={() => setNoticeOpen(false)}
            aria-label="Close notice"
            className="shrink-0 p-1 rounded text-text-muted hover:text-text-primary hover:bg-bg-hover cursor-pointer min-h-11 min-w-11 flex items-center justify-center md:min-h-0 md:min-w-0 md:pointer-coarse:min-h-11 md:pointer-coarse:min-w-11"
          >
            <X size={14} />
          </button>
        </div>
      )}
      {/* The line after Clean (DESIGN's ticket leftover-on-open, sections 3,
          8, 8.2 and 8.3): under the header, in the card's quiet style, a
          thin amber rule; it pushes the canvas down. At 390 the words wrap
          and the buttons drop below, 44 px tall, each across the row. */}
      {cleanRow && !loadError && (
        <div ref={cleanLineRef} data-clean-line="" className="flex flex-col items-stretch md:flex-row md:items-center flex-wrap gap-2 md:gap-3 mx-3 md:mx-4 mt-2.5 mb-1 px-3 py-2 border-l-2 border-accent-amber bg-bg-surface text-xs font-mono">
          <div role="status" aria-live="polite" className="flex-1 min-w-0 md:min-w-[260px] leading-relaxed">
            <p className="text-text-primary">{cleanRow.text}</p>
            {cleanRow.after && <p className="text-[11px] text-text-muted">{cleanRow.after}</p>}
            {cleanCount && <span className="sr-only"> {cleanCount}</span>}
          </div>
          {(cleanRow.marked || cleanRow.undo) && (
            <div className="flex flex-col md:flex-row md:flex-wrap gap-2">
              {cleanRow.marked && (
                <button type="button" data-clean-marked="" onClick={handleCleanMarked} className={cleanRow.marked === 'main' ? LINE_MAIN : LINE_BUTTON}>
                  {CLEAN_MARKED_TOO}
                </button>
              )}
              {cleanRow.undo && (
                <button type="button" data-clean-undo="" onClick={handleUndoCleaning} className={LINE_BUTTON}>
                  {UNDO_CLEAN}
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {/* The line when a sprite opens (sections 1 and 2), in the same place
          and look; Clean is the main button. At 390 it spans the row and the
          other two share the next, each 44 px. */}
      {!cleanRow && openingShown && !loadError && (
        <div data-opening-line="" className="flex flex-col items-stretch md:flex-row md:items-center flex-wrap gap-2 md:gap-3 mx-3 md:mx-4 mt-2.5 mb-1 px-3 py-2 border-l-2 border-accent-amber bg-bg-surface text-xs font-mono">
          <div role="status" aria-live="polite" className="flex-1 min-w-0 md:min-w-[260px] leading-relaxed">
            <p className="text-text-primary">{openingLineWords(opening.frames)}</p>
          </div>
          <div className="grid grid-cols-2 gap-2 md:flex md:flex-wrap md:items-center">
            <button type="button" data-opening-clean="" onClick={handleOpeningClean} className={`${LINE_MAIN} col-span-2`}>
              {CLEAN_LEFTOVER_LABEL}
            </button>
            <button type="button" data-opening-show="" onClick={handleOpeningShow} className={LINE_BUTTON}>
              {SHOW_WHERE}
            </button>
            <button type="button" data-opening-dismiss="" onClick={answerOpeningLine} className={LINE_TEXT}>
              {NOT_A_PROBLEM}
            </button>
          </div>
        </div>
      )}
      </div>

      {/* The tools (DESIGN's tools batch, A5). By mouse or touch from 768 px:
          a column on the left holding only what is used every few seconds,
          the tools, three view toggles, Undo and Redo; the rest moved into the
          side panel. Where the column is too short, Undo and Redo go to its
          top, and a fade and a chevron show more below. On a phone: a bar at
          the bottom (Pencil, Eraser, Fill, Select, the colour, Undo, More
          tools) and the rest in the More tools sheet. Each layout's buttons
          exist only in its own layout, so none takes the focus unseen. */}
      <aside
        ref={railRef}
        aria-label="Tools"
        {...cards.groupProps()}
        onScroll={measureRails}
        style={{ touchAction: 'pan-y' }}
        className="[grid-area:toolbar] hidden md:flex relative flex-col items-center gap-1 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden border-r border-border-default bg-bg-secondary py-2"
      >
        {(railShort ? ['history', 'tools', 'toggles'] : ['tools', 'toggles', 'history']).map((group, i) => (
          <div key={group} className="flex flex-col items-center gap-1">
            {i > 0 && <div className="w-8 h-px bg-border-subtle my-1" />}
            {/* Each button sits in a span that takes the hover for its tip
                and card (section 2 and 3 of DESIGN's tool cards spec): a
                disabled button gets no pointer events in some browsers. */}
            {group === 'tools' && TOOL_DEFS.map(({ id, label }) => {
              const Icon = TOOL_ICONS[id];
              return (
                <span key={id} {...cards.anchorProps(id, true)} className={RAIL_ANCHOR}>
                  <button
                    type="button"
                    onClick={(e) => pressTool(id, e.currentTarget)}
                    aria-label={label}
                    aria-pressed={tool === id}
                    aria-describedby={cards.describedBy(id)}
                    className={`${RAIL_BUTTON} ${tool === id ? RAIL_ON : RAIL_OFF}`}
                  >
                    <Icon size={16} />
                  </button>
                </span>
              );
            })}
            {group === 'toggles' && (
              <>
                <span {...cards.anchorProps('mirror', true)} className={RAIL_ANCHOR}>
                  <button
                    type="button"
                    onClick={toggleMirror}
                    aria-label={MIRROR_LABEL}
                    aria-pressed={mirror}
                    aria-describedby={cards.describedBy('mirror')}
                    className={`${RAIL_BUTTON} ${mirror ? RAIL_ON : RAIL_OFF}`}
                  >
                    <SquareSplitHorizontal size={16} />
                  </button>
                </span>
                {/* "Show marks" (DESIGN design/editor-panel.md, pick 7): one
                    button for leftover background (white included) and
                    colors outside the project palette, one set at a time. */}
                <span {...cards.anchorProps('showmarks', true)} className={RAIL_ANCHOR}>
                  <EditorMarksMenu
                    where="rail"
                    describedBy={cards.describedBy('showmarks')}
                    onOpenChange={setMarksOpen}
                    offered={marksOffered(!!palettes.project)}
                    showing={shownMark}
                    onChoose={pickMark}
                    disabled={!hasPixels}
                    buttonClass={`${RAIL_BUTTON} ${shownMark ? RAIL_ON : RAIL_OFF}`}
                    icon={<ScanEye size={16} />}
                  />
                </span>
                {onionAvailable && (
                  <span {...cards.anchorProps('onion', true)} className={RAIL_ANCHOR}>
                    <button
                      type="button"
                      onClick={toggleOnion}
                      aria-label="Onion skin"
                      aria-pressed={onionOn}
                      aria-describedby={cards.describedBy('onion')}
                      className={`${RAIL_BUTTON} ${onionOn ? RAIL_ON : RAIL_OFF}`}
                    >
                      <Layers size={16} />
                    </button>
                  </span>
                )}
              </>
            )}
            {group === 'history' && (
              <>
                <span {...cards.anchorProps('undo', false)} className={RAIL_ANCHOR}>
                  <button
                    type="button"
                    onClick={undo}
                    aria-label="Undo"
                    aria-describedby={cards.describedBy('undo')}
                    disabled={!canUndo}
                    className={`${RAIL_BUTTON} ${RAIL_OFF}`}
                  >
                    <Undo2 size={16} />
                  </button>
                </span>
                <span {...cards.anchorProps('redo', false)} className={RAIL_ANCHOR}>
                  <button
                    type="button"
                    onClick={redo}
                    aria-label="Redo"
                    aria-describedby={cards.describedBy('redo')}
                    disabled={!canRedo}
                    className={`${RAIL_BUTTON} ${RAIL_OFF}`}
                  >
                    <Redo2 size={16} />
                  </button>
                </span>
              </>
            )}
          </div>
        ))}
        {railBelow && (
          <div aria-hidden="true" data-more-below="" className="sticky bottom-[-0.5rem] -mb-2 w-full h-10 shrink-0 flex items-end justify-center pb-1 bg-gradient-to-t from-bg-secondary via-bg-secondary/80 to-transparent pointer-events-none">
            <ChevronsDown size={14} className="text-text-muted" />
          </div>
        )}
      </aside>

      <aside
        aria-label="Tools"
        style={{ touchAction: 'pan-x' }}
        className="[grid-area:bottombar] md:hidden flex flex-row items-center justify-center gap-1 border-t border-border-default bg-bg-secondary p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
      >
        {TOOL_DEFS.filter((t) => t.phone !== 'more').map(({ id, label, phone }) => {
          const Icon = TOOL_ICONS[id];
          return (
            <button
              key={id}
              type="button"
              onClick={(e) => pressTool(id, e.currentTarget)}
              title={label}
              aria-label={label}
              aria-pressed={tool === id}
              className={`${BAR_BUTTON} ${phone === 'bar360' ? 'max-[359px]:hidden' : ''} ${tool === id ? RAIL_ON : RAIL_OFF}`}
            >
              <Icon size={18} />
            </button>
          );
        })}
        {/* The Colors sheet's button (color and palette), showing the colour. */}
        <button
          ref={colorsTriggerRef}
          type="button"
          onClick={() => setSheetOpen(true)}
          aria-label={colorsButtonLabel(colorControlName('Colors', colorAlpha), !!offPal && !sheetOpen)}
          title="Colors"
          className="relative w-11 h-11 shrink-0 rounded border border-border-default cursor-pointer p-1"
        >
          <span className="block w-full h-full rounded-sm" style={seeThrough ? CHECKERBOARD_STYLE : undefined}>
            <span className="block w-full h-full rounded-sm" style={{ backgroundColor: color }} />
          </span>
          {/* Project palette P4 (DESIGN -075): the flag is out of sight
              while the sheet is closed, so a small cyan dot says it is up. */}
          {offPal && !sheetOpen && <span aria-hidden="true" data-offpalette-dot="" className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-cyan-400 border-2 border-bg-secondary" />}
        </button>
        <button
          type="button"
          onClick={undo}
          title={undoTitle(apple)}
          aria-label="Undo"
          disabled={!canUndo}
          className={`${BAR_BUTTON} ${RAIL_OFF}`}
        >
          <Undo2 size={18} />
        </button>
        {/* Pick 3: with more than one layer, "Layers (2)" opens them as their
            own sheet. */}
        {layersInBar(layerCount, narrow) && (
          <button
            ref={layersTriggerRef}
            type="button"
            onClick={() => setLayersOpen(true)}
            title={PANEL_WORDS.layersBar(layerCount)}
            aria-label={PANEL_WORDS.layersBar(layerCount)}
            aria-haspopup="dialog"
            data-layers-bar=""
            className={`${BAR_BUTTON} relative ${RAIL_OFF}`}
          >
            <Layers2 size={18} />
            <span aria-hidden="true" className="absolute right-0.5 bottom-0 text-[10px] font-mono text-accent-amber tabular-nums">{layerCount}</span>
          </button>
        )}
        <button
          ref={moreTriggerRef}
          type="button"
          onClick={() => setMoreOpen(true)}
          title={MORE_TOOLS_LABEL}
          aria-label={moreToolsName(moreSelected ? moreSelected.label : null)}
          aria-haspopup="dialog"
          className={`${BAR_BUTTON} relative ${moreSelected ? 'text-accent-amber' : RAIL_OFF}`}
        >
          {moreSelected ? (() => {
            const Icon = TOOL_ICONS[moreSelected.id];
            return (
              <>
                <Icon size={18} />
                <Ellipsis size={12} className="absolute right-0.5 bottom-0.5" />
              </>
            );
          })() : <Ellipsis size={18} />}
        </button>
      </aside>

      {/* Canvas (center) — a fixed clipping viewport. Pan is fully transform-
          based now (the wheel handler pans on plain wheel), so we drop the
          overflow-auto scroll plane. Controls float above as overlays.
          min-h-0/min-w-0 lets the grid track shrink to its assigned size —
          without these, the absolutely-positioned canvas region would create
          intrinsic min-size pressure and push the track past 1fr. */}
      <main ref={canvasAreaRef} className="[grid-area:canvas] overflow-hidden bg-bg-primary relative min-h-0 min-w-0">
        {loadError && (
          <div className="absolute inset-0 flex items-center justify-center p-8 z-20">
            <div className="max-w-md rounded-lg border border-red-500/30 bg-red-500/5 p-4 flex items-start gap-3">
              <AlertCircle size={18} className="text-red-400 flex-shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <p className="text-xs font-mono font-semibold text-red-400 mb-1">
                  Can&apos;t open this image
                </p>
                <p className="text-[11px] font-mono text-text-secondary leading-relaxed">
                  <EditorRefusalText message={loadError} />
                  {loadError === RECOVERY_FAILED && <>{' '}<WhatToDo to={HELP_LINKS.whereIsMyWork} /></>}
                </p>
                <div className="mt-3 flex items-center gap-3">
                  <button
                    onClick={onDismiss}
                    className="text-[10px] font-mono text-accent-amber hover:text-accent-amber-strong cursor-pointer underline"
                  >
                    Go back
                  </button>
                  {/* Stage 3 corrupt-restore escape: only shown when this
                      body is mounted from a restore AND a discard callback
                      was wired through. Without it, "Go back" leads to the
                      landing banner offering the same broken draft — an
                      infinite loop with only the banner's Discard as exit. */}
                  {restore && onDiscardDraft && (
                    <>
                      <button
                        onClick={() => setDiscardBrokenAsk(true)}
                        className="text-[10px] font-mono text-text-muted hover:text-text-primary cursor-pointer underline"
                      >
                        Discard draft
                      </button>
                      <DraftDiscardDialog
                        text={discardBrokenAsk ? discardBrokenDraftText(frameWidth, frameHeight) : null}
                        onKeep={() => setDiscardBrokenAsk(false)}
                        onDiscard={() => { setDiscardBrokenAsk(false); onDiscardDraft(); }}
                      />
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
        {/* Zoom control (W2; George, Nov 4: "more intuitive and just apple
            product like"): one pill at the bottom of the canvas area, minus,
            the zoom as a percentage opening a menu, plus. Outside the
            pointer-capturing container below, so presses never reach the
            gesture handlers. A fitted image sits above it (FIT_PAD_BOTTOM). */}
        {/* "Erase area"'s tolerance (DESIGN's outline ticket, 3), at the top
            of the canvas while the tool is on: the tool rail is too narrow
            for a slider, and the bottom bar scrolls on a phone. Outside the
            pointer-capturing container, as the zoom pill is. */}
        {tool === 'erasearea' && (
          <div ref={areaBarsRef} className="absolute top-2 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center gap-1 w-max max-w-[calc(100%-1rem)]" data-erase-area-bar="">
            <div className="flex flex-wrap items-center justify-center gap-1">
              {toleranceControl}
              {storeFrames.length > 1 && (
                <div role="group" aria-label="Erase area" className="flex items-center gap-0.5 p-0.5 rounded-xl bg-bg-primary/90 backdrop-blur-sm border border-border-subtle">
                  {([[false, EVERY_FRAME_WORDS.thisFrame], [true, EVERY_FRAME_WORDS.everyFrame]] as const).map(([on, label]) => (
                    <button
                      key={label}
                      type="button"
                      aria-pressed={eraseEvery === on}
                      onClick={() => chooseEvery(on)}
                      className={`h-7 pointer-coarse:h-11 px-2.5 rounded-lg text-xs font-mono whitespace-nowrap cursor-pointer transition-colors
                        ${eraseEvery === on ? 'bg-accent-amber text-bg-primary' : 'text-text-secondary hover:text-text-primary hover:bg-bg-hover'}`}
                      data-erase-every={on ? 'every' : 'this'}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {eraseEvery && storeFrames.length > 1 && (
              <>
                <p aria-live="polite" className="min-h-4 px-2 rounded bg-bg-primary/90 text-xs font-mono text-text-secondary" data-erase-every-count="">
                  {everyPlan && everyPlan.picked.count > 0 ? EVERY_FRAME_WORDS.count(EVERY_FRAME_WORDS.tally(everyPlan).erases, EVERY_FRAME_WORDS.tally(everyPlan).skips.length, everyPlan.whole) : ''}
                </p>
                <EveryFrameStrip frames={storeFrames} layers={storeLayers} width={editorWidth} height={editorHeight} plan={everyPlan} leftOut={everyLeftOut} onToggle={toggleLeftOut} />
              </>
            )}
          </div>
        )}
        {/* The Select tool's options (DESIGN's scope, 2), in the same place
            for the same reason: how to pick, with the Tolerance beside the
            modes for Same color (one value with "Erase area"), and the
            selection's bar. The bar sits here, not beside the piece, so it
            never moves under a finger or covers the piece's new place; the
            canvas view starts below the bars (DESIGN -013), and the bar's
            row is kept (unseen, untouchable) while nothing is selected, so
            the picture never jumps when a selection starts or ends. */}
        {tool === 'select' && (
          <div ref={selBarsRef} data-select-bars="" className="absolute top-2 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center gap-1 w-max max-w-[calc(100%-1rem)]">
            <div className="flex flex-wrap items-center justify-center gap-1">
              <div role="group" aria-label="Select by" className="flex items-center gap-0.5 p-0.5 rounded-xl bg-bg-primary/90 backdrop-blur-sm border border-border-subtle">
                {SELECT_MODES.map(({ id, label }) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={selectMode === id}
                    onClick={() => setSelectMode(id)}
                    className={`h-7 pointer-coarse:h-11 px-2.5 rounded-lg text-xs font-mono whitespace-nowrap cursor-pointer transition-colors
                      ${selectMode === id
                        ? 'bg-accent-amber text-bg-primary'
                        : 'text-text-secondary hover:text-text-primary hover:bg-bg-hover'
                      }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {selectMode === 'color' && toleranceControl}
            </div>
            <div
              role="toolbar"
              aria-label="Selection"
              aria-hidden={!hasSelection || undefined}
              className={`flex flex-wrap items-center justify-center gap-0.5 p-0.5 rounded-xl bg-bg-primary/90 backdrop-blur-sm border border-border-subtle ${hasSelection ? '' : 'invisible'}`}
            >
              {([
                { kind: 'flipH', label: FLIP_H_LABEL, Icon: FlipHorizontal },
                { kind: 'flipV', label: FLIP_V_LABEL, Icon: FlipVertical },
                { kind: 'left', label: TURN_LEFT_LABEL, Icon: RotateCcw },
                { kind: 'right', label: TURN_RIGHT_LABEL, Icon: RotateCw },
              ] as const).map(({ kind, label, Icon }) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => transformSelection(kind)}
                  title={label}
                  aria-label={label}
                  className="h-7 w-8 pointer-coarse:h-11 pointer-coarse:w-11 rounded-lg flex items-center justify-center text-text-primary hover:bg-bg-hover cursor-pointer"
                >
                  <Icon size={14} />
                </button>
              ))}
              <button
                type="button"
                onClick={deleteSelected}
                title={DELETE_LABEL}
                aria-label={DELETE_LABEL}
                className="h-7 w-8 pointer-coarse:h-11 pointer-coarse:w-11 rounded-lg flex items-center justify-center text-text-primary hover:bg-bg-hover cursor-pointer"
              >
                <Trash2 size={14} />
              </button>
              <button
                type="button"
                onClick={cancelSelection}
                className="h-7 pointer-coarse:h-11 px-2.5 rounded-lg text-xs font-mono text-text-secondary hover:text-text-primary hover:bg-bg-hover cursor-pointer"
              >
                {CANCEL_LABEL}
              </button>
              <button
                type="button"
                onClick={doneSelection}
                className="h-7 pointer-coarse:h-11 px-2.5 rounded-lg text-xs font-mono bg-accent-amber text-bg-primary hover:bg-accent-amber-strong cursor-pointer"
              >
                {DONE_LABEL}
              </button>
            </div>
          </div>
        )}
        {/* Line and Rectangle's readout, by the pointer (A3). */}
        {shapeReadout && (
          <div
            aria-hidden="true"
            data-shape-readout=""
            className="absolute z-20 px-1.5 py-0.5 rounded bg-black/80 text-amber-300 text-[11px] font-mono tabular-nums pointer-events-none whitespace-nowrap"
            style={{ left: shapeReadout.left, top: shapeReadout.top }}
          >
            {shapeReadout.text}
          </div>
        )}
        {/* Mirror drawing's first-time note, at the top of the canvas, under
            the Select tool's bars when they show (A4). */}
        {mirrorNote && (
          <p
            role="status"
            className="absolute left-1/2 -translate-x-1/2 z-10 max-w-[calc(100%-1rem)] px-3 py-1.5 rounded-lg bg-bg-primary/95 border border-teal-400/40 text-xs font-mono text-text-primary text-center pointer-events-none"
            style={{ top: (tool === 'select' || everyStripShown) && selInset > 0 ? selInset : 8 }}
          >
            {mirrorNote}
          </p>
        )}
        {/* Project palette P4 (DESIGN's spec, section 2): on opening art
            with colors outside the project palette, the offer to snap,
            once per art and never forced. At the top of the canvas, under
            the Select tool's bars when they show; outside the pointer-
            capturing container, as Magic fix's bar is, so its presses
            reach it. Its line is said politely as it appears. */}
        <span className="sr-only" aria-live="polite" aria-atomic="true" data-offpalette-status="">{offPalSay}</span>
        <span className="sr-only" aria-live="polite" aria-atomic="true" data-snap-offer-status="">
          {snapOffer !== null && !remapOpen ? snapOfferLine(snapOffer.n, snapOffer.layer, snapOffer.many) : ''}
        </span>
        {snapOffer !== null && !remapOpen && (
          <div
            ref={snapOfferRef}
            data-snap-offer=""
            role="group"
            aria-label="Project palette"
            className="absolute left-1/2 -translate-x-1/2 z-20 w-max max-w-[calc(100%-1rem)] flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-3 py-2 rounded-lg bg-bg-primary/95 border border-accent-amber/40 shadow-lg shadow-black/40"
            style={{ top: (tool === 'select' || everyStripShown) && selInset > 0 ? selInset : 8 }}
          >
            <p className="text-xs font-mono text-text-primary text-center">{snapOfferLine(snapOffer.n, snapOffer.layer, snapOffer.many)}</p>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={previewSnap}
                className={`min-h-8 pointer-coarse:min-h-11 px-2.5 rounded-lg text-xs font-mono bg-accent-amber text-bg-primary hover:bg-accent-amber-strong cursor-pointer ${FOCUS_RING}`}
              >
                {PREVIEW_SNAP_LABEL}
              </button>
              <button
                type="button"
                onClick={notNowSnap}
                className={`min-h-8 pointer-coarse:min-h-11 px-2.5 rounded-lg text-xs font-mono text-text-secondary hover:text-text-primary hover:bg-bg-hover cursor-pointer ${FOCUS_RING}`}
              >
                {NOT_NOW_LABEL}
              </button>
            </div>
          </div>
        )}
        {/* Magic fix's bar (DESIGN ticket editor-magic-fix, Part 2; DESIGN
            -069, -075): the count; the hole tick when the loop holds a hole,
            and the tick for spots that look like art (closed-in key color
            the frames call art), both starting off; Fix and Cancel. Above
            the zoom pill, and the frame strip when it shows; the canvas
            width less 16 px a side under 640. It floats over the bottom of
            the canvas area and the canvas keeps its size and place (DESIGN
            2026-12-16-046), with a shadow that shows on the dark theme so it
            lifts off the art it covers (-019, -029). Outside the
            pointer-capturing container, as the zoom pill is, so its presses
            reach it. Its count is said politely as it appears. */}
        <span className="sr-only" aria-live="polite" aria-atomic="true" data-magic-status="">{magicSay}</span>
        {magicShown && magicPreview && (
          <div
            ref={magicBarRef}
            role="group"
            aria-label={MAGIC_FIX_LABEL}
            data-magic-bar=""
            className="absolute z-20 left-4 right-4 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 sm:w-max sm:max-w-[calc(100%-2rem)] flex flex-wrap items-center gap-x-3 gap-y-2 p-2 rounded-xl bg-bg-elevated border border-border-strong shadow-lg shadow-black/50 text-[13px] leading-snug font-mono text-text-primary"
            style={{ bottom: magicBarAt.bottom }}
          >
            <p className="min-w-0">
              {magicPreview.removed + magicPreview.filled > 0 ? fixBarLine(magicPreview.removed, magicPreview.filled) : NO_SPECKS}
              {fixLayerName && <span data-magic-layer="" className="text-text-secondary [overflow-wrap:anywhere]"> {magicFixLayerLine(fixLayerName)}</span>}
            </p>
            {magicPreview.gaps.count > 0 && (
              <label className="flex items-center gap-2 min-h-11 md:min-h-8 md:pointer-coarse:min-h-11 cursor-pointer">
                <input
                  type="checkbox"
                  checked={magicPreview.fillGaps}
                  onChange={(e) => toggleMagic({ fillGaps: e.target.checked })}
                  className={`h-4 w-4 accent-accent-amber cursor-pointer ${FOCUS_RING}`}
                />
                <span>{holeTickLine(magicPreview.gaps.count, magicPreview.gaps.pixels, magicBase(magicPreview) > 0)}</span>
              </label>
            )}
            {magicPreview.art.count > 0 && (
              <label className="flex items-center gap-2 min-h-11 md:min-h-8 md:pointer-coarse:min-h-11 cursor-pointer">
                <input
                  type="checkbox"
                  checked={magicPreview.fixArt}
                  onChange={(e) => toggleMagic({ fixArt: e.target.checked })}
                  className={`h-4 w-4 accent-accent-amber cursor-pointer ${FOCUS_RING}`}
                />
                <span>{artTickLine(magicPreview.art.count, magicBase(magicPreview) > 0)}</span>
              </label>
            )}
            <div className="flex gap-2 max-sm:w-full">
              <button
                type="button"
                onClick={fixMagic}
                aria-disabled={magicPreview.removed + magicPreview.filled === 0 || undefined}
                className={`max-sm:flex-1 h-11 md:h-8 md:pointer-coarse:h-11 px-3 rounded font-semibold ${magicPreview.removed + magicPreview.filled > 0 ? 'bg-accent-amber text-bg-primary hover:brightness-110 cursor-pointer' : 'bg-accent-amber/30 text-bg-primary/70 cursor-not-allowed'} ${FOCUS_RING}`}
              >
                {FIX_LABEL}
              </button>
              <button
                type="button"
                onClick={endMagic}
                className={`max-sm:flex-1 h-11 md:h-8 md:pointer-coarse:h-11 px-3 rounded text-text-primary hover:bg-bg-hover cursor-pointer ${FOCUS_RING}`}
              >
                {CANCEL_LABEL}
              </button>
            </div>
          </div>
        )}
        <div ref={zoomPillRef} className="absolute bottom-2 left-1/2 -translate-x-1/2 z-10 flex items-center gap-0.5 p-0.5 rounded-xl bg-bg-primary/90 backdrop-blur-sm border border-border-subtle">
          {/* Zoom changes are announced, as the old readout's were (W2 audit
              r2, finding 6). */}
          <span className="sr-only" aria-live="polite" aria-atomic="true">
            {`Zoom ${formatZoomPercent(zoom)}`}
          </span>
          <button
            onClick={() => zoomStep(-1)}
            title="Zoom out"
            aria-label="Zoom out"
            className="h-11 w-11 md:h-7 md:w-8 md:pointer-coarse:h-11 md:pointer-coarse:w-11 rounded-lg flex items-center justify-center text-text-primary hover:bg-bg-hover cursor-pointer"
          >
            <Minus size={14} />
          </button>
          <button
            ref={zoomTriggerRef}
            onClick={() => setZoomMenuOpen((v) => !v)}
            aria-haspopup="menu"
            aria-expanded={zoomMenuOpen}
            aria-label={`Zoom options, ${formatZoomPercent(zoom)}`}
            title="Zoom options"
            className="h-11 md:h-7 md:pointer-coarse:h-11 min-w-[4.75rem] px-2 rounded-lg flex items-center justify-center gap-1 text-xs font-mono tabular-nums text-text-primary hover:bg-bg-hover cursor-pointer"
          >
            {formatZoomPercent(zoom)}
            <ChevronDown size={12} className="text-text-muted" />
          </button>
          <button
            onClick={() => zoomStep(1)}
            title="Zoom in"
            aria-label="Zoom in"
            className="h-11 w-11 md:h-7 md:w-8 md:pointer-coarse:h-11 md:pointer-coarse:w-11 rounded-lg flex items-center justify-center text-text-primary hover:bg-bg-hover cursor-pointer"
          >
            <Plus size={14} />
          </button>
          {zoomMenuOpen && (() => {
            const apple = /Mac|iPhone|iPad|iPod/.test(navigator.userAgent);
            const mod = apple ? '\u2318' : 'Ctrl+';
            const shift = apple ? '\u21e7' : 'Shift+';
            // Rows are 44 px on phones, like the control's buttons (W2 audit
            // r2, finding 12). A level the zoom cannot reach (below the fit)
            // is shown dimmed and does nothing (finding 11); it stays
            // focusable, as a disabled menu item does.
            const item = 'w-full flex items-center justify-between gap-6 px-2.5 min-h-11 py-2.5 md:min-h-0 md:py-1.5 rounded-md text-xs text-text-primary focus:bg-bg-hover focus:outline-none';
            const live = `${item} hover:bg-bg-hover cursor-pointer`;
            const dim = `${item} opacity-40 cursor-default`;
            const minZ = minZoomFor(fit);
            return (
              <div
                ref={zoomMenuRef}
                role="menu"
                aria-label="Zoom"
                onKeyDown={onZoomMenuKeyDown}
                className="absolute bottom-full mb-2 left-1/2 -translate-x-1/2 min-w-[13rem] p-1 rounded-xl bg-bg-secondary border border-border-default shadow-lg overflow-y-auto overscroll-contain"
              >
                <button
                  role="menuitem"
                  aria-disabled={fit > 0 ? undefined : true}
                  className={fit > 0 ? live : dim}
                  onClick={() => { if (!(fit > 0)) return; zoomToFit(); closeZoomMenu(); }}
                >
                  <span>Zoom to fit</span>
                  <span className="text-text-muted font-mono">{mod}0</span>
                </button>
                <button role="menuitem" className={live} onClick={() => { zoomFromControl(1); closeZoomMenu(); }}>
                  <span>Actual size</span>
                  <span className="text-text-muted font-mono">{shift}0</span>
                </button>
                <div role="separator" className="my-1 h-px bg-border-subtle" />
                {ZOOM_MENU_LEVELS.map((level) => {
                  const on = Math.abs(zoom - level) < 1e-6;
                  const ok = zoomAllowed(level, minZ, MAX_ZOOM);
                  const key = zoomNumberKey(level);
                  return (
                    <button
                      key={level}
                      role="menuitemradio"
                      aria-checked={on}
                      aria-disabled={ok ? undefined : true}
                      className={ok ? live : dim}
                      onClick={() => { if (!ok) return; zoomFromControl(level); closeZoomMenu(); }}
                    >
                      <span className="font-mono tabular-nums">{formatZoomPercent(level)}</span>
                      <span className="flex items-center gap-2">
                        {on ? <Check size={12} className="text-accent-amber" /> : null}
                        {key ? <span className="text-text-muted font-mono">{key}</span> : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            );
          })()}
        </div>

        {/* ED-11: the frame strip, above the zoom pill (and so above the
            bottom bar on a phone), once the frames are open. Outside the
            pointer-capturing container below, as the zoom pill is, so its
            presses reach it. */}
        {framesMode && editorWidth > 0 && (
          <EditorFrameStrip
            playing={playing}
            onPlayingChange={setPlaying}
            mode={playMode}
            onModeChange={setPlayMode}
            onSheetChange={setFramesUiOpen}
            previews={remapPreview}
            marked={markedFrameIds}
          />
        )}

        <div
          ref={containerRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          onLostPointerCapture={handlePointerUp}
          // Focusable by script only: a Select press focuses it, so the
          // selection's keys reach the editor.
          tabIndex={-1}
          className="absolute inset-0 flex items-center justify-center outline-none"
          style={{
            // Below the Select tool's bars (and Erase area's strip, with
            // Every frame on), so they never cover the picture.
            ...((tool === 'select' || everyStripShown) && selInset > 0 ? { top: selInset } : {}),
            // Above Replace color's sheet on a phone (DESIGN -081). Magic
            // fix's bar floats over the view and does not shorten it
            // (DESIGN 2026-12-16-046).
            // Above the frame strip (XF-L1), whichever reaches further.
            ...(viewBottom > 0 ? { bottom: viewBottom } : {}),
            // Wave 2a touch CSS: kill browser's default touch behaviors so
            // one-finger drags hit our pointer handlers instead of scrolling
            // the page, two-finger gestures don't trigger pinch-zoom of the
            // whole page, and iOS's long-press magnifier / text-selection
            // popup don't fight with drawing.
            touchAction: 'none',
            userSelect: 'none',
            WebkitUserSelect: 'none',
            WebkitTouchCallout: 'none',
          }}
        >
          {/* Canvas stack — image (bottom) → grid overlay (middle) → cursor
              footprint (top). DOM order = paint order. The image canvas has
              the transparency checkerboard as its CSS background, so any
              alpha-0 region (eraser strokes, transparent project canvases)
              reveals it through the canvas — no in-canvas tile fill needed.
              The wrapper carries the pan/pinch transform (transform-origin
              0 0 — see commit contract in the layout effect). */}
          <div ref={stackRef} className="relative" style={{ transformOrigin: '0 0' }}>
            {/* Onion skin layer: under the image (the image canvas is
                positioned, so DOM order sets the paint order), carrying the
                checkerboard while it shows. Never takes input. */}
            <canvas
              ref={onionCanvasRef}
              aria-hidden="true"
              data-onion-layer=""
              className="absolute top-0 left-0 pointer-events-none"
              style={{ imageRendering: layerRendering, display: onionShown ? 'block' : 'none', ...CHECKERBOARD_STYLE }}
            />
            <canvas
              ref={editorCanvasRef}
              className="block relative"
              style={{
                imageRendering: layerRendering,
                // Eyedropper tool gets its own cursor (lucide pipette SVG,
                // hotspot at the tip 2,22). Pencil/eraser keep cursor:none
                // so the brush-footprint overlay below is the only indicator.
                cursor: tool === 'eyedropper' ? "url('/cursors/eyedropper.svg') 2 22, crosshair"
                  : tool === 'magicfix' || tool === 'erasearea' || tool === 'fill' ? 'crosshair'
                  : tool === 'select' ? (selHover ? 'move' : 'crosshair')
                  : 'none',
                // Wave 1c CSS checkerboard. Fixed 16px screen tile (8px
                // squares) — intentional look change from the prior zoom-
                // scaled in-canvas fill.
                // With onion skin showing, the checkerboard is on the onion
                // layer underneath and the image is see-through.
                ...(onionShown ? { backgroundColor: 'transparent' } : CHECKERBOARD_STYLE),
              }}
            />
            {/* "Show leftover background" marks, over the image and under
                the grid. It never takes input (the gestures live on the
                container). */}
            <canvas
              ref={residueCanvasRef}
              aria-hidden="true"
              data-residue-overlay=""
              className="absolute top-0 left-0 pointer-events-none"
              style={{ imageRendering: layerRendering, display: showResidue ? 'block' : 'none' }}
            />
            {/* The project palette's "Show them" marks (P4), the same way. */}
            <canvas
              ref={offPaletteCanvasRef}
              aria-hidden="true"
              data-offpalette-overlay=""
              className="absolute top-0 left-0 pointer-events-none"
              style={{ imageRendering: layerRendering, display: showOffPalette ? 'block' : 'none' }}
            />
            {/* The "Erase area" preview, the same way. */}
            <canvas
              ref={areaCanvasRef}
              aria-hidden="true"
              data-area-preview=""
              className="absolute top-0 left-0 pointer-events-none"
              style={{ imageRendering: layerRendering, display: tool === 'erasearea' && !replaceUi && !remapOpen ? 'block' : 'none' }}
            />
            {/* ED-06: the pixels Replace color would change, marked cyan. */}
            <canvas
              ref={replaceCanvasRef}
              aria-hidden="true"
              data-replace-preview=""
              className="absolute top-0 left-0 pointer-events-none"
              style={{ imageRendering: layerRendering, display: replaceUi ? 'block' : 'none' }}
            />
            {/* The selection's cyan tint, below 4x. */}
            <canvas
              ref={selTintRef}
              aria-hidden="true"
              data-selection-tint=""
              className="absolute top-0 left-0 pointer-events-none"
              style={{ imageRendering: layerRendering, display: showTint ? 'block' : 'none', opacity: 0.45 }}
            />
            {/* Magic fix's marks: what Fix would change, inside the loop. */}
            <canvas
              ref={magicCanvasRef}
              aria-hidden="true"
              data-magic-overlay=""
              className="absolute top-0 left-0 pointer-events-none"
              style={{ imageRendering: layerRendering, display: magicShown ? 'block' : 'none' }}
            />
            <div
              ref={overlayRef}
              aria-hidden="true"
              className="absolute top-0 left-0 pointer-events-none"
            />
            {/* Mirror drawing's axes (A4): a thin teal line at the image's
                centre, through the middle column on an odd width and between
                the two middle ones on an even width; the second with
                Horizontal too. */}
            {mirror && editorWidth > 0 && editorHeight > 0 && (
              <svg
                aria-hidden="true"
                data-mirror-axis=""
                className="absolute top-0 left-0 pointer-events-none"
                width={editorWidth * zoom}
                height={editorHeight * zoom}
                shapeRendering="crispEdges"
              >
                <line x1={(editorWidth * zoom) / 2} y1={0} x2={(editorWidth * zoom) / 2} y2={editorHeight * zoom} stroke="#2dd4bf" strokeWidth={1} />
                {mirrorHorizontal && (
                  <line x1={0} y1={(editorHeight * zoom) / 2} x2={editorWidth * zoom} y2={(editorHeight * zoom) / 2} stroke="#2dd4bf" strokeWidth={1} />
                )}
              </svg>
            )}
            {/* What Clean left and marked (DESIGN's ticket leftover-on-open,
                section 8): a dashed amber outline round each run, 2 px on and
                2 off, over a 1 px dark edge, in screen px; a run too small on
                the screen gets a 6 px box. Visual only: the line above the
                canvas says it in words. */}
            {dashed && (
              <svg
                aria-hidden="true"
                data-clean-marks=""
                className="absolute top-0 left-0 pointer-events-none"
                width={editorWidth * zoom}
                height={editorHeight * zoom}
                style={{ overflow: 'visible' }}
                shapeRendering="crispEdges"
              >
                {dashed.path && <path d={dashed.path} fill="none" stroke={MARK_EDGE} strokeWidth={3} />}
                {dashed.boxes.map((b, i) => <rect key={`e${i}`} x={b.x} y={b.y} width={b.w} height={b.h} fill="none" stroke={MARK_EDGE} strokeWidth={3} />)}
                {dashed.path && <path d={dashed.path} fill="none" stroke={MARK_AMBER} strokeWidth={1} strokeDasharray={MARK_DASH} />}
                {dashed.boxes.map((b, i) => <rect key={`a${i}`} x={b.x} y={b.y} width={b.w} height={b.h} fill="none" stroke={MARK_AMBER} strokeWidth={1} strokeDasharray={MARK_DASH} />)}
              </svg>
            )}
            {/* The selection's dashed edge (and a shape being drawn), above
                the grid, in CSS px so its line stays 1 px at any zoom. */}
            {tool === 'select' && (hasSelection || selDraft) && (
              <svg
                aria-hidden="true"
                data-selection-outline=""
                className="absolute top-0 left-0 pointer-events-none"
                width={editorWidth * zoom}
                height={editorHeight * zoom}
                style={{ overflow: 'visible' }}
                shapeRendering="crispEdges"
              >
                <style>{'@keyframes sb-ants{to{stroke-dashoffset:-8}}.sb-ants{animation:sb-ants .6s linear infinite}@media (prefers-reduced-motion: reduce){.sb-ants{animation:none}}'}</style>
                {selOutline && (
                  <g transform={`translate(${selShift.x} ${selShift.y})`}>
                    <path d={selOutline} fill="none" stroke="#ffffff" strokeWidth={1} />
                    <path d={selOutline} fill="none" stroke="#000000" strokeWidth={1} strokeDasharray="4 4" className="sb-ants" />
                  </g>
                )}
                {selDraft?.kind === 'rect' && (() => {
                  const x = Math.min(selDraft.x0, selDraft.x1) * zoom;
                  const y = Math.min(selDraft.y0, selDraft.y1) * zoom;
                  const w = (Math.abs(selDraft.x1 - selDraft.x0) + 1) * zoom;
                  const h = (Math.abs(selDraft.y1 - selDraft.y0) + 1) * zoom;
                  return (
                    <>
                      <rect x={x} y={y} width={w} height={h} fill="none" stroke="#ffffff" strokeWidth={1} />
                      <rect x={x} y={y} width={w} height={h} fill="none" stroke="#000000" strokeWidth={1} strokeDasharray="4 4" />
                    </>
                  );
                })()}
                {selDraft?.kind === 'free' && (() => {
                  const pts = selDraft.points.map(([px, py]) => `${px * zoom},${py * zoom}`).join(' ');
                  return (
                    <>
                      <polyline points={pts} fill="none" stroke="#ffffff" strokeWidth={1} />
                      <polyline points={pts} fill="none" stroke="#000000" strokeWidth={1} strokeDasharray="4 4" />
                    </>
                  );
                })()}
              </svg>
            )}
            {/* Magic fix's loop: a 2 px amber line over a dark edge, in CSS px
                so it stays 2 px at any zoom; open while drawn, closed back to
                its start after. A loop with nothing inside fades. */}
            {(magicDraft || magicShown || magicFade) && editorWidth > 0 && editorHeight > 0 && (() => {
              const pts = (list: LoopPoint[]) => list.map((p) => `${(p.x * zoom).toFixed(1)},${(p.y * zoom).toFixed(1)}`).join(' ');
              const line = (list: LoopPoint[], closed: boolean) => {
                const Shape = closed ? 'polygon' : 'polyline';
                return (
                  <>
                    <Shape points={pts(list)} fill="none" stroke="rgba(0,0,0,.6)" strokeWidth={4} strokeLinejoin="round" strokeLinecap="round" />
                    <Shape points={pts(list)} fill="none" stroke="#d4871c" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                  </>
                );
              };
              return (
                <svg
                  aria-hidden="true"
                  data-magic-loop=""
                  className="absolute top-0 left-0 pointer-events-none"
                  width={editorWidth * zoom}
                  height={editorHeight * zoom}
                  style={{ overflow: 'visible' }}
                >
                  <style>{'@keyframes sb-fade{to{opacity:0}}.sb-fade{animation:sb-fade .15s linear forwards}@media (prefers-reduced-motion: reduce){.sb-fade{animation:none;opacity:0}}'}</style>
                  {magicDraft ? line(magicDraft, false) : magicPreview ? line(magicPreview.points, true) : null}
                  {!magicDraft && !magicPreview && magicFade && <g className="sb-fade">{line(magicFade, true)}</g>}
                </svg>
              );
            })()}
            <div
              aria-hidden="true"
              className="absolute pointer-events-none border border-white"
              style={{
                mixBlendMode: 'difference',
                top: 0,
                left: 0,
                width: brushSize * zoom,
                height: brushSize * zoom,
                transform: `translate(${cursorX}px, ${cursorY}px)`,
                display: cursorVisible && tool !== 'magicfix' && tool !== 'eyedropper' && tool !== 'erasearea' && tool !== 'select' && tool !== 'fill' ? 'block' : 'none',
              }}
            />
          </div>

          {/* "Showing: leftover background": the set of marks on the canvas, named
              (DESIGN design/editor-panel.md, pick 7). */}
          {shownMark && (
            <p data-marks-line="" className="absolute top-2 left-2 z-10 max-w-[calc(100%-1rem)] px-2 py-1 rounded bg-bg-primary/90 backdrop-blur-sm border border-border-subtle text-[11px] font-mono text-text-secondary pointer-events-none">
              {/* With nothing marked, the badge says what the canvas shows
                  and promises nothing (section 7). */}
              {shownMark === 'leftover' && marksCount ? <><span aria-hidden="true">{SHOWING_LEFTOVER}</span><span className="sr-only">{showingMarkedName(marksCount[0], marksCount[1])}</span></> : shownMark === 'leftover' && previewNow && !previewNow.any && !(cleanMarksNow && cleanMarksNow.length > 0) ? NOTHING_MARKED : showingLine(shownMark)}
            </p>
          )}
          {/* The crop warning, while part of a lifted piece is past the edge:
              at the bottom, with the status line, so the bars above never
              change height mid-drag. */}
          {cutOff > 0 && (
            <p role="status" className={`absolute ${framesMode ? 'bottom-[12.5rem]' : 'bottom-24'} left-1/2 -translate-x-1/2 z-10 px-2 py-1 rounded-lg bg-bg-primary/90 backdrop-blur-sm border border-border-subtle text-xs font-mono text-text-primary pointer-events-none whitespace-nowrap`}>
              {CROP_WARNING}
            </p>
          )}
          {/* Brush-size toast: above the frame strip when there is one. */}
          {brushToast && (
            <div
              className={`absolute ${framesMode ? 'bottom-[10.5rem]' : 'bottom-16'} left-1/2 -translate-x-1/2 z-10 w-max max-w-[calc(100%-1rem)] px-3 py-1.5 rounded bg-black/80 text-amber-300 text-xs font-mono pointer-events-none`}
              role="status"
              aria-live="polite"
              // 8 px above Magic fix's bar (and the frame strip under it)
              // while the bar shows.
              style={magicRoom && magicBarAt.top > 0 ? { bottom: magicBarAt.top + 8 } : undefined}
            >
              {brushToast}
            </div>
          )}
        </div>
      </main>

      {/* Sidepanel (right): color + palette + future preview. Hidden on
          mobile (palette returns as the Wave 2b-2 slide-up sheet; color is
          surfaced inline in the mobile bottom bar). */}
      <aside
        ref={panelRef}
        data-card-side=""
        onScroll={measureRails}
        style={{ touchAction: 'pan-x pan-y' }}
        className="[grid-area:sidepanel] hidden md:flex relative flex-col gap-4 border-l border-border-default bg-bg-secondary overflow-y-auto [scrollbar-gutter:stable] p-3"
      >
        {/* Draw (DESIGN design/editor-panel.md, pick 4): the tool in use and
            the color, always open. The tools themselves stay on the rail, as
            icons with their names (HQ 2026-12-29-100 item 3). */}
        {panelSection('draw', (<>
        {/* Tool: the tool in use, its key and its options; Mirror drawing's
            option while it is on (DESIGN's tools batch, A5). */}
        {replaceUi && wide ? (
          <EditorReplaceColor
            layout="panel"
            from={replaceUi.from}
            fromOther={replaceUi.fromOther ?? false}
            picking={replaceUi.picking}
            onPickingChange={setReplacePicking}
            to={replaceUi.to}
            onToChange={(hex) => setReplaceUi((u) => (u ? { ...u, to: hex } : u))}
            currentColor={opaqueHex(color)}
            tolerance={fillTolerance}
            onToleranceChange={changeFillTolerance}
            onPreview={showReplacePreview}
            onClose={closeReplace}
            initialScope={replaceUi.everywhere ? 'all' : undefined}
          />
        ) : remapOpen && wide ? (
          <EditorRemapColors
            layout="panel"
            palettes={palettes.palettes}
            imageColors={palette}
            currentColor={opaqueHex(color)}
            onApplyCopy={framesMode ? onSaveCopy : undefined}
            onPreview={showRemapPreview}
            onClose={closeRemap}
            onGoToPalettes={goToPalettes}
            matchOnOpen={remapMatch}
          />
        ) : (
        <div role="group" aria-label="Tool" className="flex flex-col gap-2">
          {/* No "Tool" label to the eye: "Draw" names the section; the group
              keeps its name for screen readers (DESIGN 2026-12-29-174, 2). */}
          {activeDef && (
            <div className="text-xs font-mono text-text-primary">{toolTitle(activeDef.label, activeDef.key)}</div>
          )}
          {/* The tool's line (DESIGN's tool cards, section 4). Its demo plays
              only in the rail's hover card now (DESIGN 2026-12-29-165, 1; HQ
              -168): a tool's little film should not cost the column 146 px. */}
          {activeDef && (
            <>
              <p className="text-[11px] font-mono leading-snug text-text-secondary">{CARD_WORDS[activeDef.id].line}</p>
              {activeDef.id === 'magicfix' && fixLayerName && <p data-magic-layer="" className="text-[11px] font-mono leading-snug text-text-primary [overflow-wrap:anywhere]">{magicFixLayerLine(fixLayerName)}</p>}
            </>
          )}
          {toolOptions('panel')}
          {mirrorOptions && (
            <div className="flex flex-col gap-1 pt-1 border-t border-border-subtle">
              <span className="text-[11px] font-mono text-text-primary">{MIRROR_LABEL}</span>
              {mirrorOptions}
            </div>
          )}
          {/* "Keyboard shortcuts" and "Show tool cards on hover" moved into
              the header's "?" (DESIGN 2026-12-29-174, 1). */}
        </div>
        )}

        {/* Color: the current colour and its hex, then the palette under it
            (one group). */}
        <div role="group" aria-label="Color" className="flex flex-col gap-2">
          {/* No "Color" label to the eye (DESIGN 2026-12-29-174, 2); the hex
              sits under "Click to pick". */}
          <div className="flex items-center gap-2">
            <span className="block w-10 h-10 pointer-coarse:w-11 pointer-coarse:h-11 rounded" style={seeThrough ? CHECKERBOARD_STYLE : undefined}>
              <input
                type="color"
                value={opaqueHex(color)}
                onChange={(e) => setColor(e.target.value)}
                style={seeThrough ? { opacity: colorAlpha / 255 } : undefined}
                className="block w-10 h-10 pointer-coarse:w-11 pointer-coarse:h-11 rounded border border-border-default cursor-pointer appearance-none [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:border-none [&::-webkit-color-swatch]:rounded-sm"
                aria-label={colorControlName('Foreground color', colorAlpha)}
                title="Click to pick a foreground color"
              />
            </span>
            <span className="flex flex-col">
              <span className="text-xs font-mono text-text-muted">Click to pick</span>
              <span data-color-hex="" className="text-[11px] font-mono text-text-secondary">{color}</span>
            </span>
          </div>
          {seeThrough && (
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-mono text-text-secondary">{opacityLine(colorAlpha)}</span>
              <button
                type="button"
                onClick={() => setColor(opaqueHex(color))}
                className="text-[11px] font-mono text-accent-amber hover:text-accent-amber-strong cursor-pointer px-1.5 py-0.5 pointer-coarse:min-h-11 rounded hover:bg-bg-hover"
              >
                {MAKE_OPAQUE_LABEL}
              </button>
            </div>
          )}

          {offPaletteFlag('panel')}
          <EditorPalettes
            where="panel"
            part="swatches"
            book={palettes}
            imageColors={swatchColors}
            color={color}
            onPick={(c) => pickColor(c)}
            onStatus={sayPalette}
            onOpenChange={paletteOpenFor.swatches}
            dialogHost={paletteDialogHost}
            emptyText="Use the color picker above. Colors from your source image will appear here when you upload one."
            art={rampArt}
          />
        </div>
        </>))}

        {/* ED-12: the frames' timing left the column for the frame strip's
            "Timing" (DESIGN 2026-12-29-165, 2; HQ -168), and the Frames sheet
            below 1024 px: timing sits where the frames are. */}

        {/* Layers L1: the sprite's layers, below Color and the palette, so
            Color keeps its place (DESIGN 2026-12-21-084, AUDIT layers-l1 r1
            LOW-8), and after the frames' timing, which DESIGN placed
            straight after Color. */}
        {/* Layers folds; with one layer it starts folded, never gone (HQ
            -100 item 2), so "Add layer" is a press away. */}
        {panelSection('layers', <EditorLayersPanel where="panel" bare menuHost={layerMenuHost} onMenuOpenChange={setLayerMenuOpen} />, { count: layerCount, action: <span ref={setLayerMenuHost} className="flex" /> })}

        {/* Fix and check, Recolor and Image (DESIGN design/editor-panel.md,
            picks 5 and 6): what was one "Image" group, in three sections.
            Each keeps "What do these do?" and its lines under the actions
            (DESIGN's tool cards, section 4: closed, and open the first time
            on a touch device); one switch opens the lines in all three. */}
        {panelSection('fix', (<>
          <span {...cards.anchorProps('cleanleftover', true)} className={IMAGE_ANCHOR}>
            <button type="button" onClick={handleCleanResidue} disabled={!hasPixels} aria-label={CLEAN_LEFTOVER_LABEL} aria-busy={cleanBusy || undefined} aria-describedby={cards.describedBy('cleanleftover')} className={PANEL_BUTTON}>
              <Sparkles size={14} /> {cleanBusy ? CLEAN_LEFTOVER_BUSY : CLEAN_LEFTOVER_LABEL}
            </button>
          </span>
          {imageLine('cleanleftover', !hasPixels)}
          {/* The sheet check (DESIGN 2026-12-26-034). */}
          <button
            type="button"
            onClick={(e) => { const el = e.currentTarget; sheetCheck.open(() => el); }}
            disabled={!hasPixels}
            className={PANEL_BUTTON}
            data-sheet-check-open=""
          >
            <ListChecks size={14} /> {SHEET_CHECK_WORDS.button}
          </button>
          <p data-fix-line="" className="px-2 text-[11px] font-mono leading-snug text-text-muted">{PANEL_WORDS.fixLine}</p>
        </>), { bodyProps: cards.groupProps(), action: linesSwitch })}

        {/* "Colors and palettes" (DESIGN design/editor-panel.md, pick 4):
            the project palette's line and setting, the palette menu and
            "Browse palettes", folded to start; the swatches stay in Draw. */}
        {panelSection('colors', (
          <EditorPalettes
            part="palettes"
            where="panel"
            book={palettes}
            imageColors={swatchColors}
            color={color}
            onPick={(c) => pickColor(c)}
            onStatus={sayPalette}
            dialogHost={paletteDialogHost}
            emptyText="Use the color picker above. Colors from your source image will appear here when you upload one."
            art={rampArt}
            onOpenChange={paletteOpenFor.palettes}
          />
        ))}

        {panelSection('recolor', (<>
          <span {...cards.anchorProps('replace', true)} className={IMAGE_ANCHOR}>
            <button
              type="button"
              data-replace-trigger=""
              onClick={(e) => { const el = e.currentTarget; openReplace({ returnTo: () => el }); }}
              disabled={!hasPixels}
              aria-expanded={!!replaceUi}
              aria-describedby={cards.describedBy('replace')}
              className={PANEL_BUTTON}
            >
              <Replace size={14} /> {REPLACE_COLOR_LABEL}
            </button>
          </span>
          {imageLine('replace', !hasPixels)}
          <span {...cards.anchorProps('remap', true)} className={IMAGE_ANCHOR}>
            <button
              type="button"
              data-remap-trigger=""
              onClick={(e) => { const el = e.currentTarget; openRemap({ returnTo: () => el }); }}
              disabled={!hasPixels}
              aria-expanded={remapOpen}
              aria-describedby={cards.describedBy('remap')}
              className={PANEL_BUTTON}
            >
              <Palette size={14} /> {REMAP_COLORS_LABEL}
            </button>
          </span>
          {imageLine('remap', !hasPixels)}
          {/* With a project palette: its ramps and "Shift ramp" (pick 5). */}
          <EditorPalettes
            part="ramps"
            where="panel"
            book={palettes}
            imageColors={swatchColors}
            color={color}
            onPick={(c) => pickColor(c)}
            onStatus={sayPalette}
            dialogHost={paletteDialogHost}
            emptyText="Use the color picker above. Colors from your source image will appear here when you upload one."
            art={rampArt}
            onOpenChange={paletteOpenFor.ramps}
            onPreviewSnap={previewSnap}
          />
        </>), { bodyProps: cards.groupProps(), action: linesSwitch })}

        {panelSection('image', (<>
          {/* "Flip image", as in More tools on a phone: the selection bar's
              "Flip horizontally" flips only the piece (DESIGN 2026-11-30-102). */}
          <span {...cards.anchorProps('flip', true)} className={IMAGE_ANCHOR}>
            <button type="button" aria-describedby={cards.describedBy('flip')} onClick={flipHorizontal} disabled={!hasPixels} aria-label="Flip image" className={PANEL_BUTTON}>
              <FlipHorizontal size={14} /> Flip image
            </button>
          </span>
          {imageLine('flip', !hasPixels)}
          <span {...cards.anchorProps('revert', true)} className={IMAGE_ANCHOR}>
            <button type="button" onClick={handleRevert} disabled={!isDirty || noOriginal} aria-label="Revert to original" aria-describedby={cards.describedBy('revert')} className={PANEL_BUTTON}>
              <History size={14} /> Revert to original
            </button>
          </span>
          {imageLine('revert', !isDirty)}
        </>), { bodyProps: cards.groupProps(), action: linesSwitch })}

        {/* Onion skin settings (desktop; phones use the defaults). */}
        {onionAvailable && (
          <div className="flex flex-col gap-2">
            <div className="text-[9px] font-mono text-text-muted uppercase tracking-wider">
              Onion skin
            </div>
            {([
              { label: 'Back', side: 'back', value: onionBack, set: setOnionBack },
              { label: 'Ahead', side: 'ahead', value: onionAhead, set: setOnionAhead },
            ] as const).map(({ label, side, value, set }) => (
              <div key={side} className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-mono text-text-secondary">{label}</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => set((v) => Math.max(0, v - 1))}
                    disabled={value <= 0}
                    aria-label={`Fewer frames ${side}`}
                    className="h-7 w-7 flex items-center justify-center rounded border border-border-subtle bg-bg-elevated text-text-secondary hover:bg-bg-hover cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                  >
                    <Minus size={12} />
                  </button>
                  <output aria-label={`Frames ${side}`} aria-live="off" className="w-5 text-center text-[11px] font-mono text-text-primary tabular-nums">
                    {value}
                  </output>
                  <button
                    type="button"
                    onClick={() => set((v) => Math.min(ONION_MAX, v + 1))}
                    disabled={value >= ONION_MAX}
                    aria-label={`More frames ${side}`}
                    className="h-7 w-7 flex items-center justify-center rounded border border-border-subtle bg-bg-elevated text-text-secondary hover:bg-bg-hover cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                  >
                    <Plus size={12} />
                  </button>
                </div>
              </div>
            ))}
            <label className="flex items-center justify-between gap-2 text-[11px] font-mono text-text-secondary">
              <span>Opacity</span>
              <input
                type="range"
                min={10}
                max={100}
                step={10}
                value={Math.round(onionOpacity * 100)}
                onChange={(e) => setOnionOpacity(Number(e.target.value) / 100)}
                aria-label="Onion skin opacity"
                className="w-28 accent-accent-amber"
              />
              <span className="w-9 text-right tabular-nums text-text-primary">{Math.round(onionOpacity * 100)}%</span>
            </label>
          </div>
        )}


        {/* 1× preview — sidepanel placement (Phase 1.5: was below the canvas
            grid, now lives alongside the palette so it's visible without
            scrolling past the canvas). */}
        <div className={framesMode ? 'hidden' : 'flex flex-col gap-2'}>
          <div className="text-[9px] font-mono text-text-muted uppercase tracking-wider">
            1× preview
          </div>
          <div
            className="border border-border-default rounded inline-block self-start"
            style={{
              backgroundImage:
                'linear-gradient(45deg, #2a2725 25%, transparent 25%), linear-gradient(-45deg, #2a2725 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #2a2725 75%), linear-gradient(-45deg, transparent 75%, #2a2725 75%)',
              backgroundSize: '4px 4px',
              backgroundPosition: '0 0, 0 2px, 2px -2px, -2px 0',
            }}
          >
            <canvas
              ref={previewCanvasRef}
              style={{ imageRendering: 'pixelated', display: 'block' }}
            />
          </div>
        </div>

        {/* Animation preview — Phase 4 */}

        {/* Save/Cancel formerly lived here; moved to the header on all widths
            so mobile (where this sidepanel is `hidden md:flex`) has a
            reachable Save. The header X serves as Cancel (routes through
            attemptDismiss → confirm). */}
        {panelBelow && (
          <div aria-hidden="true" data-more-below="" className="sticky bottom-[-0.75rem] -mb-3 -mx-3 h-10 shrink-0 flex items-end justify-center pb-1 bg-gradient-to-t from-bg-secondary via-bg-secondary/80 to-transparent pointer-events-none">
            <ChevronsDown size={14} className="text-text-muted" />
          </div>
        )}
      </aside>
    </div>

    {/* Mobile Colors sheet — plain inline overlay (NOT a HeadlessUI Dialog).
        In the sheet-frame flow the editor is itself a Dialog; a nested Dialog
        portals to <body>, outside the editor's panel, so the editor's outside-
        click guard fired on sheet taps (spurious unsaved-changes prompt + dead
        canvas). This overlay renders inline, stays inside the editor panel's
        DOM, and has no Dialog to collide with. Backdrop tap and Done close it;
        Escape closes it via the keydown effect. Always mounted so it can slide;
        pointer-events are gated off when closed so it never blocks the canvas,
        and md:hidden keeps it off desktop entirely. Closed, it is inert too,
        so Tab never lands on its hidden controls (SB-29); open, Tab goes
        round its own controls (the keydown effect). */}
    <div
      aria-hidden={!sheetOpen}
      onClick={() => setSheetOpen(false)}
      style={{ touchAction: 'none' }}
      className={`fixed inset-0 z-[105] bg-black/50 transition-opacity duration-200 md:hidden ${
        sheetOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'
      }`}
    />
    <div
      ref={colorsSheetRef}
      data-colors-sheet=""
      role="dialog"
      aria-label="Colors"
      aria-hidden={!sheetOpen}
      inert={!sheetOpen}
      tabIndex={-1}
      // It scrolls in itself, so a long palette never pushes Done off the
      // screen (HQ 2026-12-23-060).
      style={{ touchAction: 'pan-y' }}
      className={`fixed inset-x-0 bottom-0 z-[106] md:hidden outline-none flex flex-col gap-4 max-h-[90dvh] overflow-y-auto overscroll-contain bg-bg-secondary border-t border-border-default rounded-t-2xl shadow-2xl px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] transition-transform duration-200 ease-out ${
        sheetOpen ? 'translate-y-0' : 'translate-y-full pointer-events-none'
      }`}
    >
      {/* drag handle */}
      <div className="mx-auto h-1 w-10 shrink-0 rounded-full bg-border-default" />

      <div className="flex items-center justify-between">
        <span className="text-sm font-mono font-semibold text-text-primary">Colors</span>
        <button
          type="button"
          onClick={() => setSheetOpen(false)}
          className="min-h-11 text-xs font-mono text-accent-amber hover:text-accent-amber-strong cursor-pointer px-2 py-1"
        >
          Done
        </button>
      </div>

      {/* Custom color picker (native) */}
      <div className="flex items-center gap-3">
        <span className="block w-12 h-12 rounded" style={seeThrough ? CHECKERBOARD_STYLE : undefined}>
          <input
            type="color"
            value={opaqueHex(color)}
            onChange={(e) => setColor(e.target.value)}
            style={seeThrough ? { opacity: colorAlpha / 255 } : undefined}
            aria-label={colorControlName('Foreground color', colorAlpha)}
            className="block w-12 h-12 rounded border border-border-default cursor-pointer appearance-none [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:border-none [&::-webkit-color-swatch]:rounded-sm"
          />
        </span>
        <span className="text-xs font-mono text-text-muted">Tap to pick a custom color</span>
      </div>
      {seeThrough && (
        <div className="flex items-center gap-3">
          <span className="text-xs font-mono text-text-secondary">{opacityLine(colorAlpha)}</span>
          <button
            type="button"
            onClick={() => setColor(opaqueHex(color))}
            className="min-h-11 px-3 rounded text-xs font-mono text-accent-amber hover:text-accent-amber-strong hover:bg-bg-hover border border-border-subtle cursor-pointer"
          >
            {MAKE_OPAQUE_LABEL}
          </button>
        </div>
      )}

      {/* Palette (ED-09) */}
      <div className="flex flex-col gap-2">
        <div className="text-[9px] font-mono text-text-muted uppercase tracking-wider">Palette</div>
        {offPaletteFlag('sheet')}
        <EditorPalettes
          where="sheet"
          book={palettes}
          imageColors={swatchColors}
          color={color}
          onPick={(c) => { pickColor(c); setSheetOpen(false); }}
          onOpenChange={paletteOpenFor.sheet}
          dialogHost={paletteDialogHost}
          emptyText="Colors from your source image appear here when you upload one."
          art={rampArt}
          onPreviewSnap={() => { setSheetOpen(false); previewSnap(); }}
        />
      </div>
    </div>
    {/* The phone's More tools sheet (A5): the tool in use's options first
        when it lives here, then the tools and actions that are not in the
        bar. A tool chosen here closes the sheet. */}
    <EditorSheet open={moreOpen} onClose={closeMore} label={MORE_TOOLS_LABEL} returnFocusTo={moreTriggerRef}>
      {moreSelected && (
        <div role="group" aria-label={toolHasOptions(moreSelected.id) ? `${moreSelected.label} options` : moreSelected.label} className="flex flex-col gap-2 pb-3 border-b border-border-subtle">
          <span className="text-xs font-mono text-text-primary">{moreSelected.label}</span>
          {toolLearn(moreSelected.id, moreOpen)}
          {toolHasOptions(moreSelected.id) && toolOptions('sheet')}
        </div>
      )}
      {/* DESIGN design/editor-panel.md, section 2: Tools, Fix and check,
          Recolor and Image, each under its name. */}
      <div role="group" aria-label={PANEL_WORDS.moreTools} className="flex flex-col gap-1">
        <div className={SHEET_HEADING}>{PANEL_WORDS.moreTools}</div>
        <div className="grid grid-cols-4 gap-1">
          {TOOL_DEFS.filter((t) => t.phone !== 'bar').map(({ id, label, phone }) => {
            const Icon = TOOL_ICONS[id];
            return (
              <button
                key={id}
                type="button"
                onClick={(e) => pressTool(id, e.currentTarget)}
                aria-label={label}
                aria-pressed={tool === id}
                className={`${SHEET_BUTTON} ${phone === 'bar360' ? 'min-[360px]:hidden' : ''} ${tool === id ? 'bg-accent-amber/15 text-accent-amber' : ''}`}
              >
                <Icon size={18} /><span>{label}</span>
              </button>
            );
          })}
          <button type="button" onClick={toggleMirror} aria-label={MIRROR_LABEL} aria-pressed={mirror} className={`${SHEET_BUTTON} ${mirror ? 'bg-teal-400/15 text-teal-300' : ''}`}>
            <SquareSplitHorizontal size={18} /><span>{MIRROR_LABEL}</span>
          </button>
          <button type="button" onClick={redo} disabled={!canRedo} aria-label="Redo" className={SHEET_BUTTON}>
            <Redo2 size={18} /><span>Redo</span>
          </button>
          {onionAvailable && (
            <button type="button" onClick={fromMore(toggleOnion)} aria-label="Onion skin" aria-pressed={onionOn} className={`${SHEET_BUTTON} ${onionOn ? 'bg-accent-amber/15 text-accent-amber' : ''}`}>
              <Layers size={18} /><span>Onion skin</span>
            </button>
          )}
        </div>
      </div>
      {mirrorOptions}
      {/* Layers: here with one layer, or under 360 px; with more, the bar's
          own "Layers (2)" opens them (pick 3). */}
      {!layersInBar(layerCount, narrow) && <EditorLayersPanel where="sheet" />}
      <div role="group" aria-label={sectionTitle('fix')} className="flex flex-col gap-1 pt-2 border-t border-border-subtle">
        <div className={SHEET_HEADING}>{sectionTitle('fix')}</div>
        <div className="grid grid-cols-4 gap-1">
          <button type="button" onClick={fromMore(handleCleanResidue)} disabled={!hasPixels} aria-label={CLEAN_LEFTOVER_LABEL} aria-busy={cleanBusy || undefined} className={SHEET_BUTTON}>
            <Sparkles size={18} /><span>{cleanBusy ? CLEAN_LEFTOVER_BUSY : CLEAN_LEFTOVER_LABEL}</span>
          </button>
          <button type="button" onClick={fromMore(() => sheetCheck.open(() => moreTriggerRef.current))} disabled={!hasPixels} className={SHEET_BUTTON} data-sheet-check-sheet-button="">
            <ListChecks size={18} /><span>{SHEET_CHECK_WORDS.button}</span>
          </button>
          <EditorMarksMenu
            where="sheet"
            offered={marksOffered(!!palettes.project)}
            showing={shownMark}
            onChoose={(k) => { pickMark(k); closeMore(); }}
            disabled={!hasPixels}
            buttonClass={`${SHEET_BUTTON} ${shownMark ? 'bg-accent-amber/15 text-accent-amber' : ''}`}
            icon={<ScanEye size={18} />}
          />
        </div>
        <p className="text-xs font-mono leading-snug text-text-muted">{PANEL_WORDS.fixLine}</p>
      </div>
      <div role="group" aria-label={sectionTitle('recolor')} className="flex flex-col gap-1 pt-2 border-t border-border-subtle">
        <div className={SHEET_HEADING}>{sectionTitle('recolor')}</div>
        <div className="grid grid-cols-4 gap-1">
          <button
            type="button"
            onClick={() => openReplace({ returnTo: () => moreTriggerRef.current })}
            disabled={!hasPixels}
            className={SHEET_BUTTON}
          >
            <Replace size={18} /><span>{REPLACE_COLOR_LABEL}</span>
          </button>
          <button
            type="button"
            onClick={() => openRemap({ returnTo: () => moreTriggerRef.current })}
            disabled={!hasPixels}
            className={SHEET_BUTTON}
          >
            <Palette size={18} /><span>{REMAP_COLORS_LABEL}</span>
          </button>
        </div>
      </div>
      <div role="group" aria-label={sectionTitle('image')} className="flex flex-col gap-1 pt-2 border-t border-border-subtle">
        <div className={SHEET_HEADING}>{sectionTitle('image')}</div>
        <div className="grid grid-cols-4 gap-1">
          <button type="button" onClick={fromMore(flipHorizontal)} disabled={!hasPixels} aria-label="Flip image" className={SHEET_BUTTON}>
            <FlipHorizontal size={18} /><span>Flip image</span>
          </button>
          <button type="button" onClick={fromMore(handleRevert)} disabled={!isDirty || noOriginal} aria-label="Revert to original" className={SHEET_BUTTON}>
            <History size={18} /><span>Revert to original</span>
          </button>
          {/* The Aseprite download left More tools: it is in the header's
              Download menu, at every width (DESIGN design/editor-panel.md). */}
        </div>
      </div>
    </EditorSheet>
    {/* Pick 3: the layers as their own sheet, from the bar's "Layers (2)". */}
    <EditorSheet open={layersOpen && layersInBar(layerCount, narrow)} onClose={closeLayers} label={sectionTitle('layers')} returnFocusTo={layersTriggerRef}>
      {layersInBar(layerCount, narrow) && <EditorLayersPanel where="sheet" bare />}
    </EditorSheet>
    {/* A bar tool's options on a phone: press the tool in use again (A5). */}
    <EditorSheet
      open={optionsOpen}
      onClose={closeOptions}
      label={activeDef ? (toolHasOptions(activeDef.id) ? `${activeDef.label} options` : activeDef.label) : 'Tool options'}
      returnFocusTo={optionsReturnRef}
    >
      <div className="flex flex-col gap-2">
        {activeDef && toolLearn(activeDef.id, optionsOpen)}
        {toolOptions('sheet')}
      </div>
    </EditorSheet>
    {/* ED-06 on a phone: Replace color as a sheet with no backdrop, so the
        picture above it can still be pressed to pick From. */}
    {replaceUi && !wide && (
      <div
        ref={replaceSheetRef}
        data-replace-sheet=""
        style={{ touchAction: 'pan-y' }}
        className="fixed inset-x-0 bottom-0 z-[106] md:hidden flex flex-col gap-2 max-h-[60dvh] overflow-y-auto overscroll-contain bg-bg-secondary border-t border-border-default rounded-t-2xl shadow-2xl px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+1.25rem)]"
      >
        <div className="mx-auto h-1 w-10 shrink-0 rounded-full bg-border-default" />
        <EditorReplaceColor
          layout="sheet"
          from={replaceUi.from}
          fromOther={replaceUi.fromOther ?? false}
          picking={replaceUi.picking}
          onPickingChange={setReplacePicking}
          to={replaceUi.to}
          onToChange={(hex) => setReplaceUi((u) => (u ? { ...u, to: hex } : u))}
          currentColor={opaqueHex(color)}
          tolerance={fillTolerance}
          onToleranceChange={changeFillTolerance}
          onPreview={showReplacePreview}
          onClose={closeReplace}
          initialScope={replaceUi.everywhere ? 'all' : undefined}
        />
      </div>
    )}
    {/* ED-16 on a phone: Remap colors as a sheet with no backdrop, so the
        picture above it shows the result (a pinch still zooms it). */}
    {remapOpen && !wide && (
      <div
        ref={replaceSheetRef}
        data-remap-sheet=""
        style={{ touchAction: 'pan-y' }}
        className="fixed inset-x-0 bottom-0 z-[106] md:hidden flex flex-col gap-2 max-h-[60dvh] overflow-y-auto overscroll-contain bg-bg-secondary border-t border-border-default rounded-t-2xl shadow-2xl px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+1.25rem)]"
      >
        <div className="mx-auto h-1 w-10 shrink-0 rounded-full bg-border-default" />
        <EditorRemapColors
          layout="sheet"
          palettes={palettes.palettes}
          imageColors={palette}
          currentColor={opaqueHex(color)}
          onApplyCopy={framesMode ? onSaveCopy : undefined}
          onPreview={showRemapPreview}
          onClose={closeRemap}
          onGoToPalettes={goToPalettes}
          matchOnOpen={remapMatch}
        />
      </div>
    )}
    {keysOpen && <EditorKeysDialog onClose={closeKeys} returnFocusTo={keysReturnRef} frames={framesMode} />}
    <div ref={setPaletteDialogHost} />
    <ToolCardFloat state={cards.state} info={cards.state ? floatFor(cards.state.id) : null} anchorOf={cards.anchorOf} />
    {layout === 'page' && (
      <EditorLeaveDialog open={leaveAsk !== null} saveState={leaveSaveState} onStay={stayInEditor} onLeave={leaveEditor} onDownload={doSaveAsDownload} />
    )}
    {sheetCheck.element}
    {layout === 'page' && (
      <EditorAsepriteDialog open={asepriteAsk !== null} lines={asepriteAsk?.lines ?? []} notKept={asepriteAsk?.notKept ?? []} onCancel={() => setAsepriteAsk(null)} onDownload={() => void doAsepriteDownload()} />
    )}
    </>
  );
}
