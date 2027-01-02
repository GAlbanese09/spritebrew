'use client';

import { useState, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { editorNameOf, editorTagOf, sendGalleryToEditor } from '@/lib/galleryEditorHandoff';
import { Download, Scissors, RefreshCw, Archive, Trash2, ArrowRight, Eraser, Pencil, Film, Loader2, Play, FlipHorizontal2, Palette } from 'lucide-react';
import { useAuth } from '@clerk/react';
import { facingAsShown, useSpriteStore } from '@/stores/spriteStore';
import Button from '@/components/ui/Button';
import BrewingLoader from './BrewingLoader';
import PixelEditor from './PixelEditor';
import SheetLoop from './SheetLoop';
import LoopFrameStrip from './LoopFrameStrip';
import ResultCheckBlock from './ResultCheckBlock';
import { useResultCheck, type LeftoverCleanedPicture } from './useResultCheck';
import EngineDownloadMenu from './EngineDownloadMenu';
import { sheetGeometry } from '@/lib/animationGeometry';
import { createSequence, playback, type LoopSequence } from '@/lib/loopSequence';
import { loadImage, removeBackgroundColor } from '@/lib/spriteUtils';
import { encodeGif, framesFromSheet, GIF_SCALES, GIF_SCALE_DEFAULT, type GifScale } from '@/lib/gifExport';
import { canvasToBlob, downloadFile } from '@/lib/downloadUtils';
import { assemblePlayedSheet, playedIsIdentity } from '@/lib/playedSheet';
import { cardHintsOf, ENGINE_ERROR, loopExportOptions, loopSlicerHints, SLICER_ERROR, type EngineDownload } from '@/lib/loopExport';
import { pixelsToPngDataUrl } from '@/lib/editorImage';
import { borderMostlyTransparent } from '@/lib/sheetAlpha';
import { OUTLINE_RESTORED, outlineCleanedLine, outlineFoundLine } from '@/lib/outlineClean';
import { outlineOfPicture } from '@/lib/outlinePicture';
import { ORIGINAL_LINE, SNAP_BUTTON, TOGGLE_LABEL, paletteKey, snapOffer, snappedLine } from '@/lib/snapNewArt';
import { snapPicture, useNewArtSetting } from '@/lib/snapPicture';
import { deliveredOf, resultKeyOf, shownOf, type CardImage, type CardVersion } from '@/lib/cardImage';
import { leftoverCheckOn, lookChecksFor } from '@/lib/resultCheckCard';
import { tipsFor, type GenerateTab } from '@/lib/generateTabs';
import { mirrorX } from '@/lib/mirrorImage';
import {
  animateSheetBoxes,
  boxesOfGeometry,
  framesMirrorOffered,
  lockedFrameBoxes,
  mirrorFramesX,
  type FrameBox,
} from '@/lib/mirrorFrames';
import {
  ACTION_LABELS,
  canMirror,
  lowerRow,
  MIRROR_LABEL,
  MIRROR_UNDO_LABEL,
  MIRRORED_LEFT_LINE,
  NEXT_HEADING,
  nextRow,
  opensMirrored,
  resultKind,
  type CardAction,
} from '@/lib/resultKind';
import {
  loadHistory,
  clearHistory,
  onHistoryChange,
  failedSaveAfter,
  type FailedSave,
  type GenerationHistoryEntry,
} from '@/lib/generationHistory';
import WhatToDo, { HELP_LINKS } from '@/components/help/WhatToDo';
import { cardSource, markBlob, saveMarkedUrl, type AiSource } from '@/lib/aiMarkFile';

const ZOOM_OPTIONS = [1, 2, 4, 8] as const;

/** Target display width in px for the looping preview; the frame is scaled
 *  by the largest whole number that fits, then capped to the box width. */
const LOOP_TARGET_PX = 320;

/** The card's two toggles (Sheet and Playing; Edited and Before edit) are
 *  one kind of control, so they share one look: the track, and a button of
 *  12 px text, 32 px tall, 44 px on touch (DESIGN 2026-11-11-009). From lg
 *  the page has two columns and the card is narrow, so the side padding
 *  drops 2 px there: at 1280 px both groups fit one row. Where they do not
 *  fit (a phone, and windows from 1024 to about 1270 px wide), the second
 *  group wraps whole under the first, never mid-group. */
const TOGGLE_TRACK = 'flex gap-1 rounded-lg bg-bg-secondary p-1 w-fit';
const TOGGLE_BUTTON =
  'px-3 lg:px-2.5 min-h-8 pointer-coarse:min-h-11 rounded-md text-xs font-mono whitespace-nowrap cursor-pointer transition-colors ' +
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-amber';
const TOGGLE_ON = 'bg-accent-amber text-bg-primary';
const TOGGLE_OFF = 'text-text-secondary hover:text-text-primary hover:bg-bg-hover';

/** Fit-to-container default zoom — picks the largest value from ZOOM_OPTIONS
 *  such that naturalWidth × zoom fits within the measured container width.
 *  Display-only; the data URL passed to download/export/handoffs is always
 *  native resolution regardless of the displayed zoom. */
function computeFitZoom(naturalWidth: number, containerWidth: number): number {
  const usable = Math.max(64, containerWidth - 8); // small buffer for border / sub-pixel rounding
  for (const z of [...ZOOM_OPTIONS].reverse()) {
    if (naturalWidth * z <= usable) return z;
  }
  return 1; // even 1x overflows — let it scroll
}

/** "Sheet ready." on the first save, "Sheet ready again (2)." after, so the
 *  polite status changes on every press. */
function pressStatus(what: string, n: number): string {
  return n <= 1 ? `${what}.` : `${what} again (${n}).`;
}

/** The next count of saves for `src`: 1 for a new source. */
function nextPress(prev: { src: string; n: number } | null, src: string): { src: string; n: number } {
  return { src, n: prev && prev.src === src ? prev.n + 1 : 1 };
}

/** Saves the card's picture: with the AI mark for a source (specs/ai-mark.md),
 *  else byte for byte. A file the mark cannot reach goes out as it was.
 *  Resolves once the file is handed to the browser. */
async function saveCardPicture(url: string, filename: string, source: AiSource | null): Promise<void> {
  if (!source) {
    saveDataUrl(url, filename);
    return;
  }
  try {
    await saveMarkedUrl(url, filename, source);
  } catch {
    saveDataUrl(url, filename);
  }
}

/** Saves a data URL as a file, byte for byte. */
function saveDataUrl(url: string, filename: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

/** The picture turned to face the other way (G3's "Face the other way,
 *  free"), made on this device: no tokens, no network call, no Gallery
 *  write. A still turns whole (mirrorX); an animation sheet turns frame by
 *  frame inside the given boxes (mirrorFramesX, g3-strip-mirror.md), so its
 *  frame order and layout stay. Held with the picture and the boxes it was
 *  made from, so another picture never shows the last one's mirror. While
 *  on: undefined until it is made, then the mirrored picture, or null if the
 *  picture could not be read. */
function useMirrored(src: string | null, on: boolean, boxes: readonly FrameBox[] | null = null): string | null | undefined {
  const [made, setMade] = useState<{ src: string; boxes: readonly FrameBox[] | null; url: string | null } | null>(null);
  useEffect(() => {
    if (!on || !src) return;
    let cancelled = false;
    (boxes ? mirrorFramesX(src, () => boxes) : mirrorX(src)).then(
      (url) => { if (!cancelled) setMade({ src, boxes, url }); },
      () => { if (!cancelled) setMade({ src, boxes, url: null }); }
    );
    return () => { cancelled = true; };
  }, [src, on, boxes]);
  if (!on || !src) return null;
  return made !== null && made.src === src && made.boxes === boxes ? made.url : undefined;
}

interface GenerationResultProps {
  onReset: () => void;
  /** The page's tab, for the empty card's lead and tips (generate-pass.md
   *  2.6, 3 and 4.6; G1), and Animate from Text's chosen card. */
  tab?: GenerateTab;
  textStyleId?: string | null;
}

/** The project palette's switch, its press and a handoff's record, kept with
 *  the result outside the card, so they come back after Send to Slicer and
 *  Back (AUDIT 2026-12-22-257, M1). Module scope, as the upload page keeps
 *  its import notice; only the latest result is kept. */
interface SnapMemory { key: string; on: boolean | null; pressed: boolean; handed: { url: string; origin: string } | null }
let snapMemory: SnapMemory | null = null;
function rememberSnap(key: string, patch: Partial<Omit<SnapMemory, 'key'>>): void {
  const base: SnapMemory = snapMemory !== null && snapMemory.key === key ? snapMemory : { key, on: null, pressed: false, handed: null };
  snapMemory = { ...base, ...patch };
}

export default function GenerationResult({ onReset, tab = 'create', textStyleId = null }: GenerationResultProps) {
  const router = useRouter();
  const { userId } = useAuth();
  // The store's working image (what the Slicer, the Animator and the forms
  // read) and the versions kept beside it. Below, generatedImageDataUrl is
  // the image THIS CARD SHOWS and every button on it acts on: the edit, the
  // sheet from before it, or, with no editor save, the working image itself
  // (src/lib/cardImage.ts). A switch between versions changes cardVersion
  // only, so nothing outside the card takes it for a new image.
  const workingImageDataUrl = useSpriteStore((s) => s.generatedImageDataUrl);
  const originalGeneratedImageDataUrl = useSpriteStore((s) => s.originalGeneratedImageDataUrl);
  const editedImageDataUrl = useSpriteStore((s) => s.editedImageDataUrl);
  const beforeEditImageDataUrl = useSpriteStore((s) => s.beforeEditImageDataUrl);
  const cardVersion = useSpriteStore((s) => s.cardVersion);
  const card = useMemo<CardImage>(
    () => ({
      working: workingImageDataUrl,
      original: originalGeneratedImageDataUrl,
      edited: editedImageDataUrl,
      beforeEdit: beforeEditImageDataUrl,
      version: cardVersion,
    }),
    [workingImageDataUrl, originalGeneratedImageDataUrl, editedImageDataUrl, beforeEditImageDataUrl, cardVersion]
  );
  const generatedImageDataUrl = shownOf(card);
  // Where the card's picture came from, for the AI mark on every file it
  // hands out (specs/ai-mark.md): edited by a person while it shows an
  // editor save. Null for a picture we do not know the AI made.
  const resultAi = useSpriteStore((s) => s.resultAi);
  const cardAi = useMemo(() => cardSource(resultAi, card), [resultAi, card]);
  const isGenerating = useSpriteStore((s) => s.isGenerating);
  const generatingAction = useSpriteStore((s) => s.generatingAction);
  const generationStartedAt = useSpriteStore((s) => s.generationStartedAt);
  const generationStage = useSpriteStore((s) => s.generationStage);
  const generationMode = useSpriteStore((s) => s.generationMode);
  const generationPausedMessage = useSpriteStore((s) => s.generationPausedMessage);
  const clearGeneratedImage = useSpriteStore((s) => s.clearGeneratedImage);
  const saveEditedImage = useSpriteStore((s) => s.saveEditedImage);
  const showCardVersion = useSpriteStore((s) => s.showCardVersion);
  const setWorkingImage = useSpriteStore((s) => s.setWorkingImage);
  // The same for every image of one result (the delivered sheet): what the
  // user set on the card for a result (the view, the loop, the zoom) is held
  // with it, so an editor save and a switch between "Edited" and "Before
  // edit" keep it. A new result has a new key.
  const resultKey = resultKeyOf(card);
  const originalCharacterDataUrl = useSpriteStore((s) => s.originalCharacterDataUrl);
  const cardStartDataUrl = useSpriteStore((s) => s.cardStartDataUrl);
  const rescueInfo = useSpriteStore((s) => s.rescueInfo);
  // The card's own hints, also while the Slicer works on a loop sent from
  // this card (the store then holds the loop's; src/lib/loopExport.ts).
  const currentSheetMetadata = useSpriteStore((s) => cardHintsOf(s.currentSheetMetadata, s.slicerLoop, s.generatedImageDataUrl));
  const setSlicerLoop = useSpriteStore((s) => s.setSlicerLoop);
  const setPendingAnimatorHandoff = useSpriteStore((s) => s.setPendingAnimatorHandoff);
  const setPendingAnimatorSkipBgRemoval = useSpriteStore((s) => s.setPendingAnimatorSkipBgRemoval);
  // G3: the result's style and mode, kept beside the card when its job
  // finished (null on a card no job made), and what Create Sprite asked for
  // when this result arrived (the store keeps them with the result: REV-L1
  // of #123), for "Animate this" and the mirror.
  const resultStyle = useSpriteStore((s) => s.resultStyle);
  const resultMode = useSpriteStore((s) => s.resultMode);
  const resultFacing = useSpriteStore((s) => s.resultFacing);
  const resultSubject = useSpriteStore((s) => s.resultSubject);
  const setHandoff = useSpriteStore((s) => s.setHandoff);

  const [zoom, setZoom] = useState(4);
  // Natural dimensions of the loaded image. Drives the actual-size CSS width /
  // height in place of transform: scale (which left the layout box unscaled
  // and broke overflow-auto scroll/centering when zoom > 1). Reset to {0,0}
  // on each new generation so a stale dim × current zoom can't briefly render
  // mis-sized before the new onLoad fires.
  const [naturalDims, setNaturalDims] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  // Track the result (resultKey) the size-aware default was last computed
  // for. Tracks the result (not displayImageDataUrl) so toggling background
  // removal, an editor save or a version switch, which swap the image for one
  // with the same natural dimensions, don't re-fire the default and clobber a
  // user-picked zoom. Only a genuinely new generation triggers a recompute.
  const lastDefaultZoomSrcRef = useRef<string | null>(null);
  // Ref to the overflow-auto preview container. Read at onLoad time so the
  // fit-zoom calc uses the real available width (adapts to viewport / sidebar)
  // rather than a hardcoded magic number.
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [history, setHistory] = useState<GenerationHistoryEntry[]>([]);
  // Sheet / Playing toggle for animate results. Holds the result (resultKey)
  // the user switched to Sheet for, so a new generation lands Playing again
  // without resetting state in an effect.
  const [sheetViewSrc, setSheetViewSrc] = useState<string | null>(null);
  // The user's edit of the playing loop (order, speed, ping-pong), held with
  // the result (resultKey) and frame count it was made for. A new generation
  // or a new frame count falls back to the default without resetting state in
  // an effect; a background-removal toggle, an editor save and a version
  // switch keep both, so the loop survives them. It is kept in the store, so
  // leaving the card (Send to Slicer, then Back) keeps it too (AUDIT
  // engine-downloads-1 r1 L9).
  const loopEdit = useSpriteStore((s) => s.cardLoopEdit);
  const setLoopEdit = useSpriteStore((s) => s.setCardLoopEdit);
  // The loop's Play, Stop and frame steps (LoopFrameStrip): stopped holds
  // one position of the order, and a press of Play counts as the tap that
  // starts the loop under reduced motion. Both are held with the result, so
  // a new generation plays again. The step the loop shows goes to the strip
  // through an event, so this card does not render at the loop's frame rate.
  const [loopHold, setLoopHold] = useState<{ src: string; pos: number } | null>(null);
  const [loopStartedSrc, setLoopStartedSrc] = useState<string | null>(null);
  const [loopSteps] = useState(() => new EventTarget());
  const handleLoopStep = useCallback(
    (step: number) => {
      loopSteps.dispatchEvent(new CustomEvent('step', { detail: step }));
    },
    [loopSteps]
  );
  // Download GIF: output scale, an in-flight flag, and the last encode error
  // held with the source it was for, so a new generation drops it without
  // resetting state in an effect.
  const [gifScale, setGifScale] = useState<GifScale>(GIF_SCALE_DEFAULT);
  const [gifEncoding, setGifEncoding] = useState(false);
  const [gifError, setGifError] = useState<{ src: string; message: string } | null>(null);
  // The GIFs saved for a source, counted, so each save is announced.
  const [gifReady, setGifReady] = useState<{ src: string; n: number } | null>(null);
  // Download on an Animate result: an in-flight flag, and the sources a sheet
  // failed for and was last saved for, so a new generation drops the note and
  // the status the same way.
  const [sheetPreparing, setSheetPreparing] = useState(false);
  const [sheetFailedSrc, setSheetFailedSrc] = useState<string | null>(null);
  // The sheets saved for a source, counted, so a second press on an unedited
  // loop (saved with no Preparing step) still changes the status text.
  const [sheetReady, setSheetReady] = useState<{ src: string; n: number } | null>(null);
  // Send to Slicer while it makes the loop's sheet (an edited loop only), and
  // the source it last failed for (its own line, AUDIT engine-downloads-1 r1
  // L6).
  const [slicerPreparing, setSlicerPreparing] = useState(false);
  const [slicerFailedSrc, setSlicerFailedSrc] = useState<string | null>(null);
  // "Download for" (HQ 2026-12-10-031): the item being written, the source
  // the files last failed for, and the files saved for a source, counted, so
  // each save is announced.
  const [engineBusy, setEngineBusy] = useState<EngineDownload | null>(null);
  const [engineFailedSrc, setEngineFailedSrc] = useState<string | null>(null);
  const [engineReady, setEngineReady] = useState<{ src: string; n: number } | null>(null);
  const sheetStatus = sheetPreparing
    ? 'Preparing the sheet.'
    : sheetReady !== null && sheetReady.src === generatedImageDataUrl
      ? pressStatus('Sheet ready', sheetReady.n)
      : '';
  const engineStatus = engineBusy !== null
    ? 'Making the files.'
    : engineReady !== null && engineReady.src === generatedImageDataUrl
      ? pressStatus('Files ready', engineReady.n)
      : '';
  const gifStatus = gifEncoding
    ? 'Making the GIF.'
    : gifReady !== null && gifReady.src === generatedImageDataUrl
      ? pressStatus('GIF ready', gifReady.n)
      : '';

  // Whether the sheet's border is already transparent, held with the source
  // it was read for, so a new generation reads as unknown (null) without
  // resetting state in an effect.
  // An editor save and a version switch show another image of the same
  // result: while its own border is read (a few frames), the last answer for
  // this result stands, so the note, the toggle and the buttons under them
  // do not blink out and back (audit r1, finding 3).
  const [sheetAlpha, setSheetAlpha] = useState<{ src: string; key: string | null; transparent: boolean } | null>(null);
  const sheetIsTransparent =
    sheetAlpha && (sheetAlpha.src === generatedImageDataUrl || sheetAlpha.key === resultKey) ? sheetAlpha.transparent : null;

  // Background removal state. removeBackgroundColor averages the corners' RGB
  // and ignores alpha, so a transparent sheet's corners read as black and only
  // near-black art would go. Active is derived, so a press made before the
  // answer arrived simply stops applying, the same render the answer lands.
  const [bgRemovalWanted, setBgRemovalWanted] = useState(false);
  const bgRemovalActive = bgRemovalWanted && sheetIsTransparent !== true;
  const bgNoteId = useId();
  const bgTitleId = useId();
  const bgToggleId = useId();
  const snapTitleId = useId();
  const uneditedHintId = useId();
  const nextHeadingId = useId();
  // The processed image, held with the source it was made from, so a new
  // result never shows the previous result's processed image, not even for
  // the one render before the reset effect below runs.
  const [bgRemoved, setBgRemoved] = useState<{ src: string; url: string } | null>(null);
  const bgRemovedDataUrl = bgRemoved !== null && bgRemoved.src === generatedImageDataUrl ? bgRemoved.url : null;
  const [bgTolerance, setBgTolerance] = useState(10);
  const [detectedBgColor, setDetectedBgColor] = useState<{ r: number; g: number; b: number } | null>(null);
  const [bgRemovalError, setBgRemovalError] = useState<string | null>(null);

  // Editor modal state. Held as a snapshot of {url, w, h} captured at click
  // time rather than reactive state, because the [generatedImageDataUrl]
  // reset effect at line 85-91 zeros naturalDims whenever the store URL
  // changes — and pre-emptively staging the bg-removed variant in the store
  // would zero our dims mid-modal, crashing the editor into a 0×0 error.
  // Snapshot-on-open is also the right shape for any other event that could
  // change the working image while the editor is open. Null = closed.
  const [editorSnapshot, setEditorSnapshot] = useState<{ url: string; w: number; h: number } | null>(null);
  // Brief "preparing" flag during the click-time decode. Disables the button
  // so a fast double-tap can't fire two decodes/snapshots in flight.
  const [openingEditor, setOpeningEditor] = useState(false);

  // Load history on mount and whenever a new generation arrives or user changes
  useEffect(() => {
    setHistory(loadHistory(userId));
  }, [generatedImageDataUrl, userId]);

  // A new generation's entry is saved after its thumbnail is drawn, after the
  // load above, so Recent reads the history again when the save is done (it
  // used to miss the newest sheet). Every outcome names its user and image;
  // failedSaveAfter keeps the failed save this card notes under the result.
  const [historySaveFailed, setHistorySaveFailed] = useState<FailedSave | null>(null);
  useEffect(() => onHistoryChange((change) => {
    setHistory(loadHistory(userId));
    setHistorySaveFailed((noted) => failedSaveAfter(noted, change, userId));
  }), [userId]);
  const historyNote = historySaveFailed !== null && historySaveFailed.userId === (userId ?? null) && historySaveFailed.image === resultKey;

  // Reset background removal when the card's image changes. For a new
  // generation also reset naturalDims so the new image isn't briefly rendered
  // at the previous generation's dimensions × current zoom: the
  // undefined-width fallback in the <img> style lets the browser layout-size
  // from the source's natural dims for the one frame before onLoad fires the
  // fit-zoom recompute. An editor save and a version switch show another
  // image of the same result, the same size, so the dims stay and the loop,
  // the toggles and the buttons under them do not blink out and back.
  const dimsResultKeyRef = useRef(resultKey);
  useEffect(() => {
    setBgRemovalWanted(false);
    setBgRemoved(null);
    setDetectedBgColor(null);
    setBgRemovalError(null);
    setOutlineCleanedFor(null);
    setOutlineShowFor(null);
    setOutlineSaid('');
    if (dimsResultKeyRef.current !== resultKey) setNaturalDims({ w: 0, h: 0 });
    dimsResultKeyRef.current = resultKey;
  }, [generatedImageDataUrl, resultKey]);

  // Read the sheet's border. On any error the answer stays unknown, and the
  // card behaves as it did before this check.
  useEffect(() => {
    if (!generatedImageDataUrl) return;
    const src = generatedImageDataUrl;
    const key = resultKey;
    let cancelled = false;
    (async () => {
      try {
        const img = await loadImage(src);
        if (cancelled) return;
        const W = img.naturalWidth;
        const H = img.naturalHeight;
        const canvas = document.createElement('canvas');
        canvas.width = W;
        canvas.height = H;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        ctx.drawImage(img, 0, 0);
        // Only the outer ring is read back: four one-pixel strips (top,
        // bottom, then left and right without the corners), laid end to end
        // as one row, which borderMostlyTransparent counts pixel by pixel.
        const strips = [ctx.getImageData(0, 0, W, 1).data];
        if (H > 1) strips.push(ctx.getImageData(0, H - 1, W, 1).data);
        if (H > 2) {
          strips.push(ctx.getImageData(0, 1, 1, H - 2).data);
          if (W > 1) strips.push(ctx.getImageData(W - 1, 1, 1, H - 2).data);
        }
        const ring = new Uint8ClampedArray(strips.reduce((n, strip) => n + strip.length, 0));
        let at = 0;
        for (const strip of strips) {
          ring.set(strip, at);
          at += strip.length;
        }
        if (!cancelled) setSheetAlpha({ src, key, transparent: borderMostlyTransparent(ring, ring.length / 4, 1) });
      } catch {
        // Unknown: keep today's behaviour.
      }
    })();
    return () => { cancelled = true; };
  }, [generatedImageDataUrl, resultKey]);

  // Recompute background removal when tolerance changes
  useEffect(() => {
    if (!bgRemovalActive || !generatedImageDataUrl) return;
    const src = generatedImageDataUrl;
    let cancelled = false;
    (async () => {
      try {
        const img = await loadImage(generatedImageDataUrl);
        if (cancelled) return;
        const result = removeBackgroundColor(img, bgTolerance);
        if (!cancelled) {
          setBgRemoved({ src, url: result.dataUrl });
          setDetectedBgColor(result.detectedColor);
          setBgRemovalError(null);
        }
      } catch {
        if (!cancelled) setBgRemovalError('Failed to process image.');
      }
    })();
    return () => { cancelled = true; };
  }, [bgRemovalActive, bgTolerance, generatedImageDataUrl]);

  /** The image with background removal applied when it is active. */
  const bgShownUrl = bgRemovalActive && bgRemovedDataUrl ? bgRemovedDataUrl : generatedImageDataUrl;

  // The white outline clean (George, Nov 24; DESIGN's ticket
  // design/tickets/outline-clean.md). The scan runs on the picture the card
  // shows once its background is transparent: after Remove background, or at
  // once when the background was already removed. Each answer is held with
  // the picture it was made from, so a new picture (another tolerance,
  // Remove background off, another version or result) never shows the last
  // one's line, marks or cleaned picture.
  const outlineBaseUrl = bgRemovalActive && bgRemovedDataUrl ? bgRemovedDataUrl : sheetIsTransparent === true ? generatedImageDataUrl : null;
  const [outlineScanned, setOutlineScanned] = useState<{ src: string; n: number; markedUrl: string; cleanedUrl: string } | null>(null);
  const outlineFound = outlineScanned !== null && outlineScanned.src === outlineBaseUrl && outlineScanned.n > 0 ? outlineScanned : null;
  const [outlineCleanedFor, setOutlineCleanedFor] = useState<string | null>(null);
  const outlineCleanedUrl = outlineFound !== null && outlineCleanedFor === outlineBaseUrl ? outlineFound.cleanedUrl : null;
  const [outlineShowFor, setOutlineShowFor] = useState<string | null>(null);
  const outlineShowing = outlineFound !== null && outlineCleanedUrl === null && outlineShowFor === outlineBaseUrl;
  // What the card's status says after Clean outline or Undo (a polite live
  // region; the line itself is not one, so a new scan is not read out).
  const [outlineSaid, setOutlineSaid] = useState('');
  const outlineUndoRef = useRef<HTMLButtonElement>(null);
  const outlineCleanRef = useRef<HTMLButtonElement>(null);
  const outlineFocusRef = useRef<'undo' | 'clean' | null>(null);

  useEffect(() => {
    if (!outlineBaseUrl) return;
    const src = outlineBaseUrl;
    let cancelled = false;
    (async () => {
      try {
        const found = await outlineOfPicture(src);
        if (!cancelled) setOutlineScanned({ src, ...found });
      } catch {
        // Unknown: no line, as before this clean.
      }
    })();
    return () => { cancelled = true; };
  }, [outlineBaseUrl]);

  // Clean outline hands focus to Undo, and Undo hands it back, once the
  // button it moves to is on the page.
  useEffect(() => {
    const to = outlineFocusRef.current;
    if (!to) return;
    outlineFocusRef.current = null;
    (to === 'undo' ? outlineUndoRef.current : outlineCleanRef.current)?.focus();
  }, [outlineCleanedUrl]);

  const handleShowOutline = useCallback(() => {
    setOutlineShowFor((v) => (v === outlineBaseUrl ? null : outlineBaseUrl));
  }, [outlineBaseUrl]);
  const handleCleanOutline = useCallback(() => {
    if (!outlineFound) return;
    outlineFocusRef.current = 'undo';
    setOutlineCleanedFor(outlineBaseUrl);
    setOutlineShowFor(null);
    setOutlineSaid(outlineCleanedLine(outlineFound.n));
  }, [outlineFound, outlineBaseUrl]);
  const handleUndoOutline = useCallback(() => {
    outlineFocusRef.current = 'clean';
    setOutlineCleanedFor(null);
    setOutlineSaid(OUTLINE_RESTORED);
  }, []);

  // The project palette, slice P3 (DESIGN's spec specs/project-palette.md
  // section 2; build/project-palette-3-plan.md). With a project palette set
  // and "Snap new art" on, the card shows the result snapped to it, with a
  // switch to see the original, and every button takes the snapped picture
  // while it is on. With the setting off, only "Snap to project palette"
  // shows until it is pressed. Nothing shows without a project palette
  // (DESIGN 2026-12-21-015). The switch and the press are kept with the
  // result (resultKey), which outlives an editor save and a handoff, so the
  // person's Off stays Off (AUDIT 2026-12-22-257, M1); each snap is held with
  // the picture and palette it was made from.
  const newArt = useNewArtSetting(editorSnapshot === null);
  // A picture this card handed on (Send to Slicer, Send to Animator) while
  // its switch was on comes back as the working picture. Its snap starts again
  // from the picture it was made from, so Off shows the original colors (M1).
  const [snapHanded, setSnapHanded] = useState<{ key: string; url: string; origin: string } | null>(
    () => (snapMemory?.handed ? { key: snapMemory.key, ...snapMemory.handed } : null),
  );
  const handedOrigin = snapHanded !== null && snapHanded.key === resultKey && snapHanded.url === generatedImageDataUrl ? snapHanded.origin : null;
  // The result check's Clean (HQ 2026-12-27-023): the cleaned picture, held
  // with the picture it was made from and the result, as the outline clean's
  // is, so a new picture or result never shows the last one's clean. Undo is
  // dropping it. After a hand-on comes back it starts from the handed
  // picture's origin, as the snap does, and is the picture the snap starts
  // from (AUDIT 2026-12-27-028, a lead).
  const leftoverSource = handedOrigin ?? outlineCleanedUrl ?? bgShownUrl;
  const [leftoverCleaned, setLeftoverCleaned] = useState<LeftoverCleanedPicture | null>(null);
  const leftoverHeld = leftoverCleaned !== null && leftoverCleaned.src === leftoverSource && leftoverCleaned.key === resultKey ? leftoverCleaned : null;
  // Clean outline after Clean (REV 2026-12-27-042 L1): while the picture
  // before Clean outline stays, a clean made on the other side of it is
  // made again here, and shown meanwhile. An edit or a hand-on changes that
  // picture, and the clean goes (REV H1).
  const leftoverRoot = handedOrigin ?? bgShownUrl;
  const leftoverCarry = leftoverCleaned !== null && leftoverHeld === null && leftoverCleaned.key === resultKey && leftoverCleaned.root === leftoverRoot ? leftoverCleaned : null;
  const leftoverShown = leftoverHeld ?? leftoverCarry;
  const leftoverCleanedUrl = leftoverShown ? leftoverShown.url : null;
  const snapRawUrl = leftoverCleanedUrl ?? outlineCleanedUrl ?? bgShownUrl;
  const snapBaseUrl = leftoverCleanedUrl ?? handedOrigin ?? snapRawUrl;
  const [snapPressedFor, setSnapPressedFor] = useState<string | null>(() => (snapMemory?.pressed ? snapMemory.key : null));
  const snapOffered = snapOffer(newArt, snapPressedFor !== null && snapPressedFor === resultKey);
  const snapKey = paletteKey(newArt.palette);
  const [snapMade, setSnapMade] = useState<{ src: string; key: string; url: string; colorsChanged: number; failed: boolean } | null>(null);
  const snapFor = snapOffered === 'snap' && snapMade !== null && snapMade.src === snapBaseUrl && snapMade.key === snapKey ? snapMade : null;
  // A picture that cannot be read is left as it is, and nothing is offered.
  const snapFailed = snapFor !== null && snapFor.failed;
  const snapReady = snapFor !== null && !snapFor.failed ? snapFor : null;
  const [snapPick, setSnapPick] = useState<{ key: string; on: boolean } | null>(
    () => (snapMemory !== null && snapMemory.on !== null ? { key: snapMemory.key, on: snapMemory.on } : null),
  );
  const snapWanted = snapOffered === 'snap' && !snapFailed && !(snapPick !== null && snapPick.key === resultKey && !snapPick.on);
  const snapShowing = snapWanted && snapReady !== null;
  const snapPending = snapWanted && snapFor === null && !!snapBaseUrl;
  useEffect(() => {
    if (snapOffered !== 'snap' || !snapBaseUrl || !newArt.palette) return;
    const src = snapBaseUrl;
    const key = snapKey;
    const colors = newArt.palette.colors;
    let cancelled = false;
    (async () => {
      try {
        const r = await snapPicture(src, colors);
        if (!cancelled) setSnapMade({ src, key, url: r.url, colorsChanged: r.colorsChanged, failed: false });
      } catch {
        if (!cancelled) setSnapMade({ src, key, url: src, colorsChanged: 0, failed: true });
      }
    })();
    return () => { cancelled = true; };
  }, [snapOffered, snapBaseUrl, snapKey, newArt.palette]);
  const handleSnapSwitch = useCallback(() => {
    if (!resultKey) return;
    setSnapPick({ key: resultKey, on: !snapWanted });
    rememberSnap(resultKey, { on: !snapWanted });
  }, [resultKey, snapWanted]);
  const handlePressSnap = useCallback(() => {
    if (!resultKey) return;
    setSnapPressedFor(resultKey);
    setSnapPick(null);
    rememberSnap(resultKey, { pressed: true, on: null });
  }, [resultKey]);
  const snapLine = snapReady && newArt.palette
    ? (snapWanted ? snappedLine(newArt.palette.name, snapReady.colorsChanged) : ORIGINAL_LINE)
    : '';

  /** The image currently displayed and used for download / Send to Slicer:
   *  the outline-cleaned picture once the outline is cleaned, then snapped
   *  to the project palette while its switch is on. */
  const displayImageDataUrl = snapShowing && snapReady ? snapReady.url : snapBaseUrl;
  /** What the card draws: the marked picture while Show where is on. */
  const drawnImageUrl = outlineShowing && outlineFound ? outlineFound.markedUrl : displayImageDataUrl;

  // Animate results loop in place. Geometry comes from the sheet hints the
  // generation set (frame size and count) and the loaded image's natural
  // size; null (not animate, hints missing, or a size mismatch) shows the
  // sheet only.
  const isAnimateResult =
    generationMode === 'animate' || currentSheetMetadata?.source === 'animate';
  const loopGeometry = useMemo(
    () =>
      isAnimateResult
        ? sheetGeometry({
            imageW: naturalDims.w,
            imageH: naturalDims.h,
            frameSize: currentSheetMetadata?.frameSize,
            frameCount: currentSheetMetadata?.frameCount,
          })
        : null,
    [isAnimateResult, naturalDims.w, naturalDims.h, currentSheetMetadata]
  );
  const showLoop = !!loopGeometry && sheetViewSrc !== resultKey;
  const loopFrames = loopGeometry?.frames ?? 0;
  const loopSeq = useMemo(
    () =>
      loopEdit && loopEdit.src === resultKey && loopEdit.frames === loopFrames
        ? loopEdit.seq
        : createSequence(loopFrames),
    [loopEdit, resultKey, loopFrames]
  );
  const loopPlayback = useMemo(() => playback(loopSeq), [loopSeq]);
  const loopHeld =
    loopHold && loopHold.src === resultKey && loopSeq.order.length > 0
      ? Math.min(loopHold.pos, loopSeq.order.length - 1)
      : null;
  const handleLoopHold = useCallback(
    (pos: number | null) => {
      if (!resultKey) return;
      setLoopHold(pos === null ? null : { src: resultKey, pos });
      if (pos === null) setLoopStartedSrc(resultKey);
    },
    [resultKey]
  );
  const handleLoopChange = useCallback(
    (seq: LoopSequence) => {
      if (resultKey) setLoopEdit({ src: resultKey, frames: loopFrames, seq });
    },
    [resultKey, loopFrames, setLoopEdit]
  );

  // An Animate result's Download saves the frames as they play, so the file
  // matches the loop on the card; every other result saves the image as shown.
  const playedSheetReady = !!loopGeometry && loopPlayback.length > 0;

  // The card's kind (G3, g3-ticket.md 1.1; src/lib/resultKind.ts): what the
  // Next row offers and what sits under it. F is today's card.
  const kind = resultKind(resultStyle, resultMode, playedSheetReady);
  // The result check (design/tickets/result-check.md, draft 2; HQ
  // 2026-12-27-018): on an Animate My Character result with a loop, leftover
  // background in the sheet as delivered, against the character it was made
  // from, as kept with the result (nothing is said without one); off on
  // Attack and Destroy. Its marks go on the strip, its block under it, and Take out and
  // Put them back change the loop the way the strip does, so Download, the
  // GIF, Download for and Send to Slicer follow.
  // The look checks the result's action allows (HQ 2026-12-29-407): drift on
  // loops in place only, the extra color off on Attack and Destroy.
  const lookGates = useMemo(() => lookChecksFor(resultStyle), [resultStyle]);
  const resultCheck = useResultCheck({
    enabled: kind === 'D',
    resultKey,
    pictureUrl: leftoverSource,
    deliveredUrl: deliveredOf(card),
    rootUrl: leftoverRoot,
    startUrl: cardStartDataUrl,
    geometry: loopGeometry,
    checkLeftover: leftoverCheckOn(resultStyle),
    looks: lookGates,
    sequence: loopSeq,
    onChange: handleLoopChange,
    cleaned: leftoverShown ? { words: leftoverShown.words, left: leftoverShown.left, heldBack: leftoverShown.heldBack, asDelivered: playedSheetReady, pixels: leftoverShown.pixels, asked: leftoverShown.asked, askedFrames: leftoverShown.askedFrames } : null,
    onCleaned: setLeftoverCleaned,
    carry: leftoverCarry,
  });
  // An Animate card loads the writers for Download for when it shows, so a
  // press later needs nothing more from the server (AUDIT engine-downloads-1
  // r1 L1). A failure here is left to the press, which shows its line.
  useEffect(() => {
    if (kind !== 'D') return;
    import('@/lib/exportEngine').catch(() => {});
  }, [kind]);

  // "Face the other way, free" (g3-ticket.md 1.4; builder-create.md 7): a
  // still turns whole; a text animation or an Animate result turns frame by
  // frame (g3-strip-mirror.md), except where its rows are directions. The
  // frames are the boxes the card and the slicer already use: the frame
  // walk's geometry; an Animate sheet without a loop by the slicer's rule;
  // a text animation by the frame size its style locks. The
  // person's pick is held with the picture shown, so an editor save, a
  // version switch or a handoff (each a new picture, the mirror already in
  // it where it was on) starts as made. A sprite asked to face left opens
  // mirrored, while the card still shows it as delivered. The mirror is
  // drawn last, over background removal and the outline clean, and every
  // button acts on the picture shown.
  const framesMirror = framesMirrorOffered(kind, resultStyle);
  const frameBoxes = useMemo<readonly FrameBox[] | null>(() => {
    if (!framesMirror) return null;
    if (kind === 'C') return lockedFrameBoxes(resultStyle, naturalDims.w, naturalDims.h);
    if (loopGeometry) return boxesOfGeometry(loopGeometry);
    return animateSheetBoxes(naturalDims.w, naturalDims.h, currentSheetMetadata);
  }, [framesMirror, kind, resultStyle, loopGeometry, naturalDims.w, naturalDims.h, currentSheetMetadata]);
  const canTurn = canMirror(kind) || (frameBoxes !== null && frameBoxes.length > 0);
  const mirrorBoxes = framesMirror ? frameBoxes : null;
  const [mirrorPick, setMirrorPick] = useState<{ src: string; on: boolean } | null>(null);
  const mirrorByDefault = cardVersion === null && originalGeneratedImageDataUrl === null && opensMirrored(kind, resultFacing);
  const mirrorWanted =
    canTurn && !!generatedImageDataUrl
    && (mirrorPick !== null && mirrorPick.src === generatedImageDataUrl ? mirrorPick.on : mirrorByDefault);
  const mirroredShown = useMirrored(displayImageDataUrl, mirrorWanted, mirrorBoxes);
  const mirroredDrawn = useMirrored(drawnImageUrl !== displayImageDataUrl ? drawnImageUrl : null, mirrorWanted, mirrorBoxes);
  // The Original and Animated pair turns with the sheet, so the input and
  // the result agree.
  const mirroredOriginal = useMirrored(cardStartDataUrl, framesMirror && mirrorWanted);
  const mirrored = mirrorWanted && mirroredShown !== null;
  // The unsnapped picture, mirrored as the snapped one is, for a handoff's
  // record (M1).
  const mirroredBase = useMirrored(snapShowing ? snapBaseUrl : null, mirrorWanted, mirrorBoxes);
  /** After a handoff of the snapped picture: remember what it was made from. */
  const noteHanded = useCallback((handed: string) => {
    if (!snapShowing || !resultKey) return;
    const origin = mirrored ? mirroredBase : snapBaseUrl;
    if (!origin || origin === handed) return;
    setSnapHanded({ key: resultKey, url: handed, origin });
    rememberSnap(resultKey, { handed: { url: handed, origin } });
  }, [snapShowing, resultKey, mirrored, mirroredBase, snapBaseUrl]);
  /** The picture every button uses: the mirrored one while the mirror is on
   *  (null for the moment it is being made, so no button acts on the
   *  picture as made by mistake). */
  const actionUrl = snapPending ? null : mirrored ? (mirroredShown ?? null) : displayImageDataUrl;
  // What Send to Slicer checks after its wait: the card still on screen, with
  // the picture and the loop it was pressed for (AUDIT engine-downloads-1 r1
  // L4). Brought up to date after every render.
  const sendNowRef = useRef({ mounted: true, handed: actionUrl, playback: loopPlayback, fps: loopSeq.fps });
  useLayoutEffect(() => {
    sendNowRef.current = { ...sendNowRef.current, handed: actionUrl, playback: loopPlayback, fps: loopSeq.fps };
  });
  useEffect(() => {
    const now = sendNowRef;
    now.current.mounted = true;
    return () => {
      now.current.mounted = false;
    };
  }, []);
  /** What the card draws: as made until the mirrored picture is ready. */
  const shownDrawnUrl = mirrored
    ? ((drawnImageUrl === displayImageDataUrl ? mirroredShown : mirroredDrawn) ?? drawnImageUrl)
    : drawnImageUrl;
  const handleMirror = useCallback(() => {
    if (!generatedImageDataUrl) return;
    setMirrorPick({ src: generatedImageDataUrl, on: !mirrorWanted });
  }, [generatedImageDataUrl, mirrorWanted]);

  const handleDownload = useCallback(() => {
    if (!actionUrl || sheetPreparing) return;
    void saveCardPicture(actionUrl, `spritebrew_generated_${Date.now()}.png`, cardAi);
  }, [actionUrl, sheetPreparing, cardAi]);

  // The loop as it plays (order after Remove and Duplicate, ping-pong
  // expanded) from the displayed image, so background removal applies, in the
  // source sheet's columns. Reads the card and changes none of it.
  const handleDownloadPlayed = useCallback(async () => {
    const src = actionUrl;
    if (!src || !generatedImageDataUrl || !loopGeometry || sheetPreparing) return;
    setSheetFailedSrc(null);
    // An unedited loop is the displayed image, so it saves with no canvas.
    if (playedIsIdentity(loopPlayback, loopFrames)) {
      await saveCardPicture(src, `spritebrew_animation_${Date.now()}.png`, cardAi);
      setSheetReady((prev) => nextPress(prev, generatedImageDataUrl));
      return;
    }
    setSheetPreparing(true);
    try {
      // Cutting is synchronous; yield once so the spinner paints first.
      await new Promise((resolve) => setTimeout(resolve, 0));
      const img = await loadImage(src);
      const frames = framesFromSheet(img, loopGeometry, loopPlayback);
      const sheet = assemblePlayedSheet(frames, loopGeometry.frameW, loopGeometry.frameH, loopGeometry.cols, (width, height) => {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        return canvas;
      });
      downloadFile(await markBlob(await canvasToBlob(sheet), cardAi), `spritebrew_animation_${Date.now()}.png`);
      setSheetReady((prev) => nextPress(prev, generatedImageDataUrl));
    } catch {
      setSheetFailedSrc(generatedImageDataUrl);
      setSheetReady(null);
    } finally {
      setSheetPreparing(false);
    }
  }, [actionUrl, generatedImageDataUrl, loopGeometry, loopFrames, loopPlayback, sheetPreparing, cardAi]);

  // The sheet as delivered, with no canvas in the way, so this one always
  // works. After an editor save the card's image is the edit or the sheet
  // from before it, and the store keeps the delivered sheet beside them.
  const handleDownloadOriginal = useCallback(() => {
    const delivered = deliveredOf(card);
    if (!delivered) return;
    // The sheet as delivered: as the AI made it, whatever the card shows now.
    void saveCardPicture(delivered, `spritebrew_animation_${Date.now()}_original.png`, resultAi);
  }, [card, resultAi]);

  // Encodes the loop as it plays (A1's order, ping-pong and speed) from the
  // displayed image, so background removal applies. Errors show inline.
  const handleDownloadGif = useCallback(async () => {
    const src = actionUrl;
    if (!src || !generatedImageDataUrl || !loopGeometry || gifEncoding) return;
    setGifEncoding(true);
    setGifError(null);
    try {
      // Encoding is synchronous; yield once so the spinner paints first.
      await new Promise((resolve) => setTimeout(resolve, 0));
      const img = await loadImage(src);
      const frames = framesFromSheet(img, loopGeometry, loopPlayback);
      const blob = encodeGif(frames, { scale: gifScale, fps: loopSeq.fps });
      downloadFile(await markBlob(blob, cardAi), `spritebrew_animation_${Date.now()}.gif`);
      setGifReady((prev) => nextPress(prev, generatedImageDataUrl));
    } catch {
      setGifReady(null);
      setGifError({ src: generatedImageDataUrl, message: 'Could not make the GIF. Try a smaller scale.' });
    } finally {
      setGifEncoding(false);
    }
  }, [actionUrl, generatedImageDataUrl, loopGeometry, loopPlayback, loopSeq.fps, gifScale, gifEncoding, cardAi]);

  // "See it in the editor" (DESIGN's ticket leftover-on-open, section 8.1;
  // HQ 2026-12-30-093): the picture the card shows, opened the way Gallery's
  // Edit opens a sheet, on the card's grid, with what its Clean left by
  // frame, which the editor shows as its marks (turned with the frames when
  // the card shows them mirrored).
  const handleSeeInEditor = useCallback(() => {
    const url = actionUrl;
    const asked = leftoverShown?.askedAt ?? resultCheck.cleanNoteAsked;
    if (!url || !loopGeometry || !asked) return;
    const fw = loopGeometry.frameW;
    const marks = mirrored
      ? asked.map((m) => ({ frame: m.frame, idx: Int32Array.from(m.idx, (p) => p - (p % fw) + (fw - 1 - (p % fw))) }))
      : asked;
    sendGalleryToEditor({
      url,
      grid: { frameW: loopGeometry.frameW, frameH: loopGeometry.frameH, offsetX: 0, offsetY: 0, padding: 0, count: loopGeometry.frames },
      tag: editorTagOf(currentSheetMetadata?.animationType),
      fps: loopSeq.fps,
      name: editorNameOf(resultSubject ?? ''),
      jobId: null,
      aiMark: cardAi,
      marks,
    });
    router.push('/editor');
  }, [actionUrl, leftoverShown, resultCheck.cleanNoteAsked, mirrored, loopGeometry, currentSheetMetadata, loopSeq.fps, resultSubject, cardAi, router]);

  const handleSendToSlicer = useCallback(async () => {
    // The version shown, or its transparent variant when background removal
    // is active, becomes the working image, so the slicer receives what the
    // card shows. Nothing changes when that is the working image already.
    // Nothing while the mirrored picture is being made (AUDIT g3-result-r1
    // L1): the button would hand over the picture as made.
    const handed = actionUrl;
    if (!handed || slicerPreparing) return;
    // An Animate result's loop goes as it plays (HQ 2026-12-10-031): the
    // frames after Remove and Duplicate, ping-pong written out, as Download
    // PNG saves them, with the loop's speed in the Slicer's hints. The card
    // keeps its own picture and hints (src/lib/loopExport.ts).
    if (loopGeometry && currentSheetMetadata && loopPlayback.length > 0) {
      let image = handed;
      if (!playedIsIdentity(loopPlayback, loopFrames)) {
        setSlicerFailedSrc(null);
        setSlicerPreparing(true);
        try {
          // Cutting is synchronous; yield once so the spinner paints first.
          await new Promise((resolve) => setTimeout(resolve, 0));
          const img = await loadImage(handed);
          const frames = framesFromSheet(img, loopGeometry, loopPlayback);
          const sheet = assemblePlayedSheet(frames, loopGeometry.frameW, loopGeometry.frameH, loopGeometry.cols, (width, height) => {
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            return canvas;
          });
          image = sheet.toDataURL('image/png');
        } catch {
          setSlicerFailedSrc(generatedImageDataUrl);
          return;
        } finally {
          setSlicerPreparing(false);
        }
        // Leaving the card, or a change of its picture or loop, while the
        // sheet was made drops this press.
        const now = sendNowRef.current;
        if (!now.mounted || now.handed !== handed || now.playback !== loopPlayback || now.fps !== loopSeq.fps) return;
      }
      setWorkingImage(handed);
      noteHanded(handed);
      setSlicerLoop({
        from: handed,
        image,
        hints: loopSlicerHints(currentSheetMetadata, loopPlayback.length, loopGeometry.cols, loopSeq.fps),
        cardHints: currentSheetMetadata,
      });
    } else {
      setWorkingImage(handed);
      noteHanded(handed);
      setSlicerLoop(null);
    }
    router.push('/upload');
  }, [router, actionUrl, slicerPreparing, loopGeometry, currentSheetMetadata, loopPlayback, loopFrames, loopSeq.fps, generatedImageDataUrl, setWorkingImage, setSlicerLoop, noteHanded]);

  // "Download for" (HQ 2026-12-10-031; DESIGN 2026-12-10-035): the loop as
  // it plays, from the displayed image so background removal applies, as one
  // animation named after the action at the loop's speed, written by the
  // export page's own writers. Unity is the .aseprite route, as its preset.
  const handleDownloadFor = useCallback(async (target: EngineDownload) => {
    const src = actionUrl;
    if (!src || !generatedImageDataUrl || !loopGeometry || engineBusy) return;
    setEngineBusy(target);
    setEngineFailedSrc(null);
    try {
      // Cutting is synchronous; yield once so the spinner paints first.
      await new Promise((resolve) => setTimeout(resolve, 0));
      const img = await loadImage(src);
      const frames = framesFromSheet(img, loopGeometry, loopPlayback);
      const urls = frames.map((f) => pixelsToPngDataUrl(f.data, f.width, f.height));
      const opts = { ...loopExportOptions(urls, loopGeometry.frameW, loopGeometry.frameH, loopSeq.fps, currentSheetMetadata), aiMark: cardAi, aiEdited: [] };
      const { exportAseprite, exportGodot } = await import('@/lib/exportEngine');
      // Godot gets snake_case names and the starter scene, as the Export page's default (G1 to G3).
      if (target === 'godot') await exportGodot({ ...opts, snakeCaseNames: true });
      else await exportAseprite(opts);
      setEngineReady((prev) => nextPress(prev, generatedImageDataUrl));
    } catch {
      setEngineReady(null);
      setEngineFailedSrc(generatedImageDataUrl);
    } finally {
      setEngineBusy(null);
    }
  }, [actionUrl, generatedImageDataUrl, loopGeometry, loopPlayback, loopSeq.fps, currentSheetMetadata, engineBusy, cardAi]);

  const handleSendToEditor = useCallback(async () => {
    // Snapshot bytes + dims at click time. We deliberately do NOT pre-stage
    // the bg-removed variant in the store: a new store image used to zero
    // naturalDims in the [generatedImageDataUrl] reset effect and crash the
    // modal mid-mount with a 0×0 error. The snapshot is what
    // the editor reads from now, so the store can wait until Save commits
    // the EDITED bytes (which is what we actually want downstream anyway).
    //
    // Mobile-race fix: naturalDims is repopulated asynchronously by the
    // visible result <img>'s onLoad. It's also reset to {0,0} on every new
    // generatedImageDataUrl (incl. our own handleEditorSave round-trip).
    // On mobile the decode window between "new src committed" and "onLoad
    // fired" is wide enough that a tap can land while dims are still zero.
    // Decode on demand here so the click is never blocked by the async
    // population path. Fast path: if dims are already populated, no decode.
    const url = actionUrl;
    if (!url || openingEditor) return;
    setOpeningEditor(true);
    try {
      let { w, h } = naturalDims;
      if (!w || !h) {
        const img = new Image();
        img.src = url;
        try { await img.decode(); } catch { return; }
        w = img.naturalWidth;
        h = img.naturalHeight;
        if (!w || !h) return;
      }
      setEditorSnapshot({ url, w, h });
    } finally {
      setOpeningEditor(false);
    }
  }, [naturalDims, actionUrl, openingEditor]);

  // Editor Save: the edit becomes the card's image and the working image,
  // and every downstream action (Animate, Send to Slicer, Download PNG,
  // Download GIF) uses it. The store keeps the sheet from before the edit and
  // the delivered sheet, so the card's "Before edit" and "Download as delivered"
  // still give them (src/lib/cardImage.ts).
  //
  // Each save is announced once, for the edit it made: the note is cleared
  // and set again one frame later, so a second save is read out too and the
  // text arrives after the editor's dialog has gone (audit r1, finding 4).
  const [announcedEdit, setAnnouncedEdit] = useState<string | null>(null);
  const announceFrameRef = useRef<number | null>(null);
  useEffect(() => () => {
    if (announceFrameRef.current !== null) cancelAnimationFrame(announceFrameRef.current);
  }, []);
  const handleEditorSave = useCallback((editedDataUrl: string) => {
    saveEditedImage(editedDataUrl);
    setEditorSnapshot(null);
    setAnnouncedEdit(null);
    if (announceFrameRef.current !== null) cancelAnimationFrame(announceFrameRef.current);
    announceFrameRef.current = requestAnimationFrame(() => {
      announceFrameRef.current = null;
      setAnnouncedEdit(editedDataUrl);
    });
  }, [saveEditedImage]);
  const editNote =
    cardVersion === 'edited' && announcedEdit !== null && announcedEdit === generatedImageDataUrl
      ? 'Your edit is on the card. Before edit is one tap away.'
      : '';

  // The card's switch: a view change only. Notes made for the version being
  // left (the save note, "Sheet ready.", "GIF ready.", "Files ready.", a GIF,
  // sheet, files or Slicer failure)
  // are dropped with it, so nothing stale is shown or read out again on the
  // way back.
  const handleShowVersion = useCallback((version: CardVersion) => {
    if (version === cardVersion) return;
    showCardVersion(version);
    setAnnouncedEdit(null);
    setSheetReady(null);
    setGifReady(null);
    setSheetFailedSrc(null);
    setGifError(null);
    // Download for's and Send to Slicer's notes too (AUDIT
    // engine-downloads-1 r1 L2).
    setEngineReady(null);
    setEngineFailedSrc(null);
    setSlicerFailedSrc(null);
  }, [cardVersion, showCardVersion]);

  const handleSendToAnimator = useCallback(() => {
    // Honor bg-removal toggle the same way Send to Editor / Send to Slicer do.
    // Same route as the user's already on (/generate) — receiving effects must
    // be reactive subscriptions, not mount-only. Two-stage state machine:
    // GeneratePage flips the tab; AnimateForm consumes the flag on mount.
    // The animator reads the working image: hand it the version shown (its
    // transparent variant when background removal is active).
    // Nothing while the mirrored picture is being made (L1, as above).
    const handed = actionUrl;
    if (!handed) return;
    setWorkingImage(handed);
    noteHanded(handed);
    // Communicate the user's bg-removal CHOICE to AutoPrep. If the result-side
    // toggle was OFF, the user wants to keep the bg — tell AutoPrep to skip
    // removal too. (When toggle is ON, the transparent variant lands in the
    // store via setWorkingImage above and AutoPrep auto-detects alpha and
    // skips removal regardless — so the skip flag is essentially a no-op on
    // that branch, but setting it consistently keeps the intent explicit.)
    setPendingAnimatorSkipBgRemoval(!bgRemovalActive);
    setPendingAnimatorHandoff(true);
    router.push('/generate');
  }, [router, bgRemovalActive, actionUrl, setWorkingImage, setPendingAnimatorHandoff, setPendingAnimatorSkipBgRemoval, noteHanded]);

  // "Animate this" (g3-ticket.md 1.2): the facing as the card shows it (a
  // mirrored right is left; three-quarter counts as right; front, top-down
  // and none as builder-create.md 8 says) and Create Sprite's subject go
  // beside the handoff, then today's Send to Animator runs once.
  // While the mirrored picture is being made it does nothing, so the facing
  // written is always the facing of the picture handed (L1).
  const handleAnimateThis = useCallback(() => {
    if (!actionUrl) return;
    setHandoff(facingAsShown(resultFacing, mirrored), resultSubject);
    handleSendToAnimator();
  }, [actionUrl, setHandoff, resultFacing, resultSubject, mirrored, handleSendToAnimator]);

  const handleToggleBgRemoval = useCallback(() => {
    if (sheetIsTransparent === true) return;
    // Turning Remove background off drops the outline clean with the picture
    // it was made from; turning it on scans again (DESIGN's ticket, 2).
    setOutlineCleanedFor(null);
    setOutlineShowFor(null);
    setOutlineSaid('');
    setBgRemovalWanted((v) => !v);
  }, [sheetIsTransparent]);

  const handleGenerateAnother = useCallback(() => {
    clearGeneratedImage();
    onReset();
  }, [clearGeneratedImage, onReset]);

  const handleClearHistory = useCallback(() => {
    clearHistory(userId);
    setHistory([]);
  }, [userId]);

  // Loading overlay — shown over a previous result (dimmed) or standalone
  const loadingIndicator = isGenerating ? (
    <BrewingLoader
      action={generatingAction}
      startedAt={generationStartedAt}
      serverStatus={generationStage}
      mode={generationMode}
      pausedMessage={generationPausedMessage}
    />
  ) : null;

  // If generating AND there's a previous result, show it dimmed with the
  // loading overlay on top instead of fully replacing it
  if (isGenerating && generatedImageDataUrl) {
    return (
      // Both in one grid cell (grid-area 1 / 1): the box is as tall as the
      // taller of the two, so the loader never spills past the card.
      <div className="grid">
        {/* Dimmed previous result */}
        <div className="[grid-area:1/1] opacity-20 pointer-events-none">
          <div className="rounded-lg border border-border-default bg-bg-elevated p-4 overflow-auto">
            <div className="inline-block mx-auto">
              <img
                src={displayImageDataUrl ?? generatedImageDataUrl}
                alt="Previous result"
                style={{ imageRendering: 'pixelated' }}
                className="block max-h-48 pixel-art-render"
              />
            </div>
          </div>
        </div>
        {/* Overlay loading indicator */}
        <div className="[grid-area:1/1] flex items-center justify-center">
          {loadingIndicator}
        </div>
      </div>
    );
  }

  // Generating with no previous result — show standalone loading
  if (isGenerating) {
    return <>{loadingIndicator}</>;
  }

  if (!generatedImageDataUrl) {
    // Tips / empty state, by the page's tab (generateTabs.ts tipsFor).
    const tips = tipsFor(tab, textStyleId);
    return (
      <div className="space-y-6">
        <div className="rounded-lg border border-dashed border-border-default bg-bg-surface p-8 text-center">
          <p className="text-sm font-mono text-text-secondary mb-4">
            {tips.lead}
          </p>
          <div className="text-left max-w-xs mx-auto space-y-2">
            <p className="text-xs font-mono text-text-secondary uppercase tracking-wider mb-2">
              {tips.heading}
            </p>
            {tips.tips.map((tip) => (
              <div key={tip} className="flex items-start gap-2">
                <span className="w-1 h-1 rounded-full bg-accent-amber/40 mt-1.5 flex-shrink-0" aria-hidden="true" />
                <p className="text-xs font-mono text-text-secondary">{tip}</p>
              </div>
            ))}
          </div>
        </div>

        {/* History */}
        {history.length > 0 && (
          <div>
            <div className="flex items-center justify-between mb-2">
              <Link
                href="/gallery"
                className="group flex items-center gap-1.5 justify-center min-h-6 min-w-6 pointer-coarse:min-h-11 pointer-coarse:min-w-11 text-xs font-mono text-text-muted
                  hover:text-accent-amber uppercase tracking-wider cursor-pointer transition-colors"
              >
                Recent Generations
                <ArrowRight size={10} className="group-hover:translate-x-0.5 transition-transform" />
              </Link>
              <div className="flex items-center gap-2">
                <Link
                  href="/gallery"
                  className="inline-flex items-center justify-center min-h-6 min-w-6 pointer-coarse:min-h-11 pointer-coarse:min-w-11 text-xs font-mono text-accent-amber hover:text-accent-amber-strong cursor-pointer"
                >
                  View all &rarr;
                </Link>
                <button
                  onClick={handleClearHistory}
                  className="inline-flex items-center justify-center min-h-6 min-w-6 pointer-coarse:min-h-11 pointer-coarse:min-w-11 text-xs font-mono text-text-muted hover:text-text-primary cursor-pointer"
                >
                  <Trash2 size={10} className="inline mr-1" />
                  Clear
                </button>
              </div>
            </div>
            <div className="flex gap-2 overflow-x-auto pb-2">
              {history.slice(0, 5).map((entry) => (
                <Link
                  key={entry.id}
                  href="/gallery"
                  className="flex-shrink-0 rounded border border-border-subtle bg-bg-surface p-2 w-28
                    hover:border-accent-amber/40 transition-colors"
                >
                  <div
                    className="w-full aspect-square rounded overflow-hidden mb-1.5"
                    style={{
                      backgroundImage:
                        'linear-gradient(45deg, #2a2725 25%, transparent 25%), linear-gradient(-45deg, #2a2725 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #2a2725 75%), linear-gradient(-45deg, transparent 75%, #2a2725 75%)',
                      backgroundSize: '6px 6px',
                      backgroundPosition: '0 0, 0 3px, 3px -3px, -3px 0',
                    }}
                  >
                    <img
                      src={entry.thumbnailDataUrl}
                      alt={entry.prompt}
                      className="w-full h-full object-contain pixel-art-render"
                      style={{ imageRendering: 'pixelated' }}
                    />
                  </div>
                  <p className="text-xs font-mono text-text-muted truncate" title={entry.prompt}>
                    {entry.prompt}
                  </p>
                  <p className="text-xs font-mono text-text-muted">
                    {entry.style}
                  </p>
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  // G3's rows (g3-ticket.md 1.1 and 1.2; resultKind.ts). Each button is
  // today's, with today's handler; the Next row's first is the primary.
  const actionButton = (action: CardAction, variant: 'primary' | 'secondary' | 'ghost') => {
    const label = ACTION_LABELS[action];
    switch (action) {
      case 'animate':
        return (
          <Button key={action} variant={variant} size="md" onClick={handleAnimateThis}>
            <Play size={14} aria-hidden="true" />
            {label}
          </Button>
        );
      case 'edit':
      case 'edit-frames':
        // aria-disabled, as on Download PNG: focus stays while the editor
        // opens, and the handler ignores a press.
        return (
          <Button
            key={action}
            variant={variant}
            size="md"
            onClick={handleSendToEditor}
            aria-disabled={openingEditor || undefined}
            aria-busy={openingEditor || undefined}
            className="aria-disabled:opacity-40 aria-disabled:cursor-not-allowed"
          >
            <Pencil size={14} aria-hidden="true" />
            {label}
          </Button>
        );
      case 'download-png':
        return (
          <Button
            key={action}
            variant={variant}
            size="md"
            className="aria-disabled:opacity-40 aria-disabled:cursor-not-allowed"
            onClick={playedSheetReady ? handleDownloadPlayed : handleDownload}
            aria-disabled={sheetPreparing || undefined}
            aria-busy={sheetPreparing || undefined}
          >
            {sheetPreparing ? <Loader2 size={14} className="animate-spin motion-reduce:animate-none" /> : <Download size={14} aria-hidden="true" />}
            {sheetPreparing ? 'Preparing...' : label}
          </Button>
        );
      case 'download-gif':
        return (
          <Button
            key={action}
            variant={variant}
            size="md"
            onClick={handleDownloadGif}
            aria-disabled={gifEncoding || undefined}
            aria-busy={gifEncoding || undefined}
            className="aria-disabled:opacity-40 aria-disabled:cursor-not-allowed"
          >
            {gifEncoding ? <Loader2 size={14} className="animate-spin motion-reduce:animate-none" /> : <Download size={14} aria-hidden="true" />}
            {label}
          </Button>
        );
      case 'download-for':
        return <EngineDownloadMenu key={action} variant={variant} busy={engineBusy} onPick={handleDownloadFor} />;
      case 'slicer':
        return (
          <Button
            key={action}
            variant={variant}
            size="md"
            onClick={handleSendToSlicer}
            aria-disabled={slicerPreparing || undefined}
            aria-busy={slicerPreparing || undefined}
            className="aria-disabled:opacity-40 aria-disabled:cursor-not-allowed"
          >
            {slicerPreparing ? <Loader2 size={14} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Scissors size={14} aria-hidden="true" />}
            {label}
          </Button>
        );
      case 'delivered':
        return (
          <Button key={action} variant={variant} size="md" onClick={handleDownloadOriginal} aria-describedby={uneditedHintId}>
            <Download size={14} aria-hidden="true" />
            {label}
          </Button>
        );
      case 'gallery':
        return (
          <Link key={action} href="/gallery" className="contents">
            <Button variant={variant} size="md">
              <Archive size={14} aria-hidden="true" />
              {label}
            </Button>
          </Link>
        );
      case 'another':
        return (
          <Button key={action} variant={variant} size="md" onClick={handleGenerateAnother}>
            <RefreshCw size={14} aria-hidden="true" />
            {label}
          </Button>
        );
    }
  };
  const next = nextRow(kind);
  const nextRowEl = next.length > 0 ? (
    <section aria-labelledby={nextHeadingId} className="rounded-lg border border-accent-amber/45 bg-accent-amber/[0.06] p-3">
      <h2 id={nextHeadingId} className="text-xs font-mono uppercase tracking-wider text-accent-amber mb-2.5">
        {NEXT_HEADING}
      </h2>
      <div className="flex flex-wrap gap-2">
        {next.map((action, i) => actionButton(action, i === 0 ? 'primary' : 'secondary'))}
      </div>
      {/* Under the buttons, in view of Download for (AUDIT engine-downloads-1
          r1 M1). */}
      {engineFailedSrc !== null && engineFailedSrc === generatedImageDataUrl && (
        <p className="mt-2 text-xs font-mono text-red-400" role="alert">{ENGINE_ERROR}</p>
      )}
    </section>
  ) : null;
  const animateKind = kind === 'D' || kind === 'E';
  // "Face the other way, free" (g3-ticket.md 1.4, g3-strip-mirror.md 2):
  // first after the Next row on every kind that can turn.
  const mirrorEl = canTurn ? (
    <div className="space-y-2">
      <Button variant="secondary" size="md" onClick={handleMirror}>
        <FlipHorizontal2 size={14} aria-hidden="true" />
        {mirrorWanted ? MIRROR_UNDO_LABEL : MIRROR_LABEL}
      </Button>
      {mirrorByDefault && mirrorWanted && (
        <p className="text-xs font-mono text-accent-teal">{MIRRORED_LEFT_LINE}</p>
      )}
    </div>
  ) : null;
  const stillKind = kind === 'A' || kind === 'B' || kind === 'C';

  return (
    <div className="space-y-4">
      {/* Original → Animated comparison: the start kept with this result (HQ 2026-12-23-060) */}
      {cardStartDataUrl && (
        <div className={`flex items-center gap-3 justify-center${animateKind ? ' mb-3' : ''}`}>
          <div className="text-center">
            <p className="text-xs font-mono text-text-muted mb-1">Original</p>
            <div
              className="inline-block rounded border border-border-subtle overflow-hidden"
              style={{
                backgroundImage:
                  'linear-gradient(45deg, #2a2725 25%, transparent 25%), linear-gradient(-45deg, #2a2725 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #2a2725 75%), linear-gradient(-45deg, transparent 75%, #2a2725 75%)',
                backgroundSize: '6px 6px',
                backgroundPosition: '0 0, 0 3px, 3px -3px, -3px 0',
              }}
            >
              <img
                src={(framesMirror && mirrorWanted ? mirroredOriginal : null) ?? cardStartDataUrl}
                alt="Original character"
                className="block w-16 h-16 object-contain pixel-art-render"
                style={{ imageRendering: 'pixelated' }}
              />
            </div>
          </div>
          <span className="text-text-muted text-xs font-mono">&rarr;</span>
          <div className="text-center">
            <p className="text-xs font-mono text-accent-amber mb-1">Animated</p>
          </div>
        </div>
      )}

      {/* On an Animate My Character result the Next row sits under the
          Original and Animated pair (generate-pass.md 5.2). */}
      {animateKind && nextRowEl}
      {animateKind && mirrorEl}

      {/* Rescue notice — surfaces the consumer's fallback delivery so
          users know their requested-size animation timed out and we
          auto-downgraded to a 64px version at no extra cost. Template
          builds only from fields that are actually present (spec: "never
          render undefined"): the requested-size clause drops when
          requestedWidth is absent, and the frame-count clause drops when
          deliveredFrames is absent (unreadable IHDR + client-derivation
          also failed). */}
      {rescueInfo && (
        <div className="rounded-lg border border-accent-amber/40 bg-accent-amber/5 px-4 py-3 text-xs font-mono text-text-secondary leading-relaxed">
          This one came from our backup process.
          {' '}
          {typeof rescueInfo.requestedWidth === 'number'
            ? `Your ${rescueInfo.requestedWidth}px animation failed on the provider's side, so we made a `
            : `Your animation failed on the provider's side, so we made a `}
          {typeof rescueInfo.deliveredCellSize === 'number'
            ? `${rescueInfo.deliveredCellSize}px`
            : 'smaller'}
          {typeof rescueInfo.deliveredFrames === 'number'
            ? `, ${rescueInfo.deliveredFrames}-frame`
            : ''}
          {' '}version instead. No extra tokens were used.
        </div>
      )}

      {/* Result image. Outer container is overflow-auto + scrollable. The
          inline-block mx-auto inner wrapper centers small images and
          left-aligns + scrolls large ones (margin: auto resolves to 0 when
          content > container). Image uses explicit width/height (not
          transform: scale) so the layout box matches the visual size — that's
          what makes overflow-auto compute scroll correctly. */}
      {(loopGeometry || cardVersion) && (
        <div className="flex flex-wrap items-center gap-2">
          {loopGeometry && (
            <div className={TOGGLE_TRACK} role="group" aria-label="Result view">
              {([['sheet', 'Sheet'], ['loop', 'Playing']] as const).map(([view, label]) => {
                const selected = view === 'loop' ? showLoop : !showLoop;
                return (
                  <button
                    key={view}
                    type="button"
                    onClick={() => setSheetViewSrc(view === 'sheet' ? resultKey : null)}
                    aria-pressed={selected}
                    className={`${TOGGLE_BUTTON} ${selected ? TOGGLE_ON : TOGGLE_OFF}`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}
          {/* After an editor save: the edit, or the card's sheet from before
              it. Both are kept until a new result, so there is nothing to
              undo; every button below acts on the version shown. The group
              never splits across rows (it wraps whole). */}
          {cardVersion && (
            <div className={TOGGLE_TRACK} role="group" aria-label="Version">
              {([['edited', 'Edited'], ['before', 'Before edit']] as const).map(([version, label]) => {
                const selected = cardVersion === version;
                return (
                  <button
                    key={version}
                    type="button"
                    onClick={() => handleShowVersion(version)}
                    aria-pressed={selected}
                    className={`${TOGGLE_BUTTON} ${selected ? TOGGLE_ON : TOGGLE_OFF}`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div
        ref={containerRef}
        className={`rounded-lg border border-border-default bg-bg-elevated p-4 overflow-auto${stillKind ? ' mb-3' : ''}`}
      >
        {/* An animate result keeps the loop and the sheet in one grid cell.
            The one not shown is invisible and takes no height, so the box is
            as tall as the view shown. */}
        <div className={loopGeometry ? 'grid grid-cols-[minmax(0,1fr)]' : undefined}>
          {loopGeometry && (
            <div
              className={`[grid-area:1/1] self-center mx-auto ${showLoop ? '' : 'invisible h-0 overflow-hidden'}`}
              inert={!showLoop}
              aria-hidden={!showLoop || undefined}
              style={{
                width: `min(100%, ${Math.max(1, Math.floor(LOOP_TARGET_PX / loopGeometry.frameW)) * loopGeometry.frameW}px)`,
                aspectRatio: `${loopGeometry.frameW} / ${loopGeometry.frameH}`,
                backgroundImage:
                  'linear-gradient(45deg, #2a2725 25%, transparent 25%), linear-gradient(-45deg, #2a2725 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #2a2725 75%), linear-gradient(-45deg, transparent 75%, #2a2725 75%)',
                backgroundSize: '8px 8px',
                backgroundPosition: '0 0, 0 4px, 4px -4px, -4px 0',
              }}
            >
              <SheetLoop
                src={shownDrawnUrl ?? generatedImageDataUrl}
                geometry={loopGeometry}
                sequence={loopPlayback}
                fps={loopSeq.fps}
                playing={showLoop}
                paused={loopHeld !== null}
                holdStep={loopHeld ?? 0}
                started={loopStartedSrc === resultKey}
                onStep={handleLoopStep}
                className="w-full h-full"
              />
            </div>
          )}
          {/* The sheet image stays mounted while the loop shows (invisible,
              no size) so its onLoad keeps feeding naturalDims and the fit
              zoom, and its zoom holds for Sheet view. */}
          <div
            className={loopGeometry
              ? `[grid-area:1/1] self-center [justify-self:safe_center] inline-block ${showLoop ? 'invisible w-0 h-0 overflow-hidden' : ''}`
              : 'inline-block mx-auto'}
            inert={showLoop}
            style={{
              backgroundImage:
                'linear-gradient(45deg, #2a2725 25%, transparent 25%), linear-gradient(-45deg, #2a2725 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #2a2725 75%), linear-gradient(-45deg, transparent 75%, #2a2725 75%)',
              backgroundSize: '8px 8px',
              backgroundPosition: '0 0, 0 4px, 4px -4px, -4px 0',
            }}
          >
            <img
              src={shownDrawnUrl ?? generatedImageDataUrl}
              alt="Generated sprite sheet"
              className="pixel-art-render block max-w-none"
              style={{
                imageRendering: 'pixelated',
                width: naturalDims.w ? naturalDims.w * zoom : undefined,
                height: naturalDims.h ? naturalDims.h * zoom : undefined,
              }}
              onLoad={(e) => {
                // Always record natural dims (used by the explicit width/height
                // style on every render, including bg-removal toggle loads).
                const nw = e.currentTarget.naturalWidth;
                const nh = e.currentTarget.naturalHeight;
                setNaturalDims({ w: nw, h: nh });

                // Fit-to-container default zoom: fires once per new generation.
                // Skip if this load is just a bg-removal toggle, an editor save
                // or a version switch on the same result (ref still matches).
                // Once a user manually picks a zoom, no further loads happen
                // until a genuinely new source URL arrives, so manual zoom
                // sticks.
                if (lastDefaultZoomSrcRef.current === resultKey) return;
                lastDefaultZoomSrcRef.current = resultKey;

                // clientWidth includes the container's p-4 padding (16px each
                // side = 32px total). Subtract it to get usable content width.
                // Fallback to 480 if the ref isn't ready (defensive: onLoad
                // runs after the first commit so the ref is normally populated).
                const el = containerRef.current;
                const containerWidth = el ? Math.max(64, el.clientWidth - 32) : 480;
                setZoom(computeFitZoom(nw, containerWidth));
              }}
            />
          </div>
        </div>
      </div>

      {/* On a still or a text animation the Next row sits directly under
          the picture, 12 px from it (generate-pass.md 5.2). */}
      {stillKind && nextRowEl}

      {stillKind && mirrorEl}

      {/* In Sheet view the frame strip and its edit controls keep their
          space (invisible, inert), so nothing below moves. */}
      {loopGeometry && (
        <div className={showLoop ? undefined : 'invisible'} inert={!showLoop} aria-hidden={!showLoop || undefined}>
          <LoopFrameStrip
            src={shownDrawnUrl ?? generatedImageDataUrl}
            geometry={loopGeometry}
            sequence={loopSeq}
            onChange={handleLoopChange}
            heldPos={loopHeld}
            onHold={handleLoopHold}
            steps={loopSteps}
            flags={resultCheck.flags}
          />
          <ResultCheckBlock
            block={resultCheck.view.block}
            onDismiss={resultCheck.dismiss}
            onTakeOut={resultCheck.takeOutNow}
            onPutBack={resultCheck.putBackNow}
            onClean={resultCheck.cleanNow}
            cleaning={resultCheck.cleanBusy}
            onUndoClean={resultCheck.undoCleanNow}
            note={resultCheck.cleanNote}
            noteSee={resultCheck.cleanNoteSee}
            onSeeInEditor={handleSeeInEditor}
            lookLines={resultCheck.looks}
            onDismissLook={resultCheck.dismissLook}
          />
        </div>
      )}

      {/* Zoom controls */}
      <div className="flex items-center gap-2" role="group" aria-label="Zoom">
        <span className="text-xs font-mono text-text-muted uppercase tracking-wider">
          Zoom
        </span>
        {ZOOM_OPTIONS.map((z) => (
          <button
            key={z}
            type="button"
            onClick={() => setZoom(z)}
            aria-pressed={zoom === z}
            className={`inline-flex items-center justify-center min-h-6 min-w-6 pointer-coarse:min-h-11 pointer-coarse:min-w-11 px-2 py-1 rounded text-xs font-mono cursor-pointer transition-colors
              ${zoom === z
                ? 'bg-accent-amber text-bg-primary'
                : 'bg-bg-elevated text-text-secondary hover:bg-bg-hover border border-border-subtle'
              }`}
          >
            {z}x
          </button>
        ))}
      </div>

      {/* Background removal */}
      <div className="rounded border border-border-default bg-bg-elevated/50 p-3 space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Eraser size={12} className="text-text-muted" />
            <span id={bgTitleId} className="text-xs font-mono text-text-primary">
              Remove background
            </span>
            {bgRemovalActive && detectedBgColor && (
              <span className="flex items-center gap-1.5 text-xs font-mono text-text-muted">
                <span
                  className="w-3 h-3 rounded border border-border-default"
                  style={{
                    backgroundColor: `rgb(${detectedBgColor.r}, ${detectedBgColor.g}, ${detectedBgColor.b})`,
                  }}
                />
                rgb({detectedBgColor.r}, {detectedBgColor.g}, {detectedBgColor.b})
              </span>
            )}
          </div>
          {/* aria-disabled, not the disabled attribute: a disabled button
              takes no focus, so Tab would skip it and neither its focus style
              nor its reason would ever reach a keyboard or screen reader. The
              handler ignores the press. */}
          <button
            type="button"
            id={bgToggleId}
            onClick={handleToggleBgRemoval}
            aria-labelledby={`${bgTitleId} ${bgToggleId}`}
            aria-disabled={sheetIsTransparent === true || undefined}
            aria-describedby={sheetIsTransparent === true ? bgNoteId : undefined}
            className={`inline-flex items-center justify-center px-2.5 py-1 pointer-coarse:min-h-11 pointer-coarse:min-w-11
              rounded text-xs font-mono transition-colors
              focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-amber
              ${sheetIsTransparent === true
                ? 'bg-bg-elevated text-text-disabled border border-border-subtle cursor-not-allowed'
                : bgRemovalActive
                  ? 'bg-accent-amber text-bg-primary cursor-pointer'
                  : 'bg-bg-elevated text-text-secondary hover:bg-bg-hover border border-border-subtle cursor-pointer'
              }`}
          >
            {bgRemovalActive ? 'Active' : 'Off'}
          </button>
        </div>
        {sheetIsTransparent === true && (
          <p id={bgNoteId} className="text-xs font-mono text-text-muted">
            Background already removed.
          </p>
        )}
        {bgRemovalActive && (
          <>
            <div className="flex items-center gap-2">
              <label className="text-xs font-mono text-text-muted w-16">
                Tolerance
              </label>
              <input
                type="range"
                min={0}
                max={60}
                value={bgTolerance}
                onChange={(e) => setBgTolerance(Number(e.target.value))}
                className="flex-1 accent-[var(--accent-amber)]"
              />
              <span className="text-xs font-mono text-text-primary w-6 text-right">
                {bgTolerance}
              </span>
            </div>
            <p className="text-xs font-mono text-text-muted">
              Samples the corners for the dominant color. Increase tolerance if
              the background isn&apos;t fully removed.
            </p>
            {bgRemovalError && (
              <p className="text-xs font-mono text-red-400">{bgRemovalError}</p>
            )}
          </>
        )}
        {/* The white outline (DESIGN's ticket, 2): Show where, Clean outline,
            then Undo. Nothing shows when none is found. */}
        {outlineFound && (
          <div className="space-y-2 border-t border-border-subtle pt-2">
            <p className="text-xs font-mono text-text-secondary">
              {outlineCleanedUrl ? outlineCleanedLine(outlineFound.n) : outlineFoundLine(outlineFound.n)}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {outlineCleanedUrl === null ? (
                <>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={handleShowOutline}
                    aria-pressed={outlineShowing}
                    // Pressed: amber border and text, as #86's Show where
                    // (the ghost variant's grey text would win over a
                    // plain text class; the pressed variant is applied
                    // after it).
                    className="md:h-8 pointer-coarse:min-h-11 border border-transparent
                      aria-pressed:border-accent-amber aria-pressed:text-accent-amber aria-pressed:hover:text-accent-amber
                      focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-amber"
                  >
                    Show where
                  </Button>
                  <Button
                    ref={outlineCleanRef}
                    variant="secondary"
                    size="sm"
                    onClick={handleCleanOutline}
                    className="md:h-8 pointer-coarse:min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-amber"
                  >
                    Clean outline
                  </Button>
                </>
              ) : (
                <Button
                  ref={outlineUndoRef}
                  variant="ghost"
                  size="sm"
                  onClick={handleUndoOutline}
                  className="md:h-8 pointer-coarse:min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-amber"
                >
                  Undo
                </Button>
              )}
            </div>
          </div>
        )}
        <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
          {outlineSaid}
        </span>
      </div>

      {/* The project palette (slice P3): a switch, or only the button while
          "Snap new art" is off. Nothing without a project palette. */}
      {snapOffered !== 'none' && !snapFailed && (
        <div className="rounded border border-border-default bg-bg-elevated/50 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span id={snapTitleId} className="flex items-center gap-2 text-xs font-mono text-text-primary">
              <Palette size={12} className="text-text-muted" aria-hidden="true" />
              {TOGGLE_LABEL}
            </span>
            {snapOffered === 'snap' ? (
              <button
                type="button"
                role="switch"
                aria-checked={snapWanted}
                aria-labelledby={snapTitleId}
                onClick={handleSnapSwitch}
                className={`inline-flex items-center justify-center px-2.5 py-1 pointer-coarse:min-h-11 pointer-coarse:min-w-11
                  rounded text-xs font-mono transition-colors cursor-pointer
                  focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-amber
                  ${snapWanted
                    ? 'bg-accent-amber text-bg-primary'
                    : 'bg-bg-elevated text-text-secondary hover:bg-bg-hover border border-border-subtle'
                  }`}
              >
                {snapWanted ? 'On' : 'Off'}
              </button>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                onClick={handlePressSnap}
                className="md:h-8 pointer-coarse:min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-amber"
              >
                {SNAP_BUTTON}
              </Button>
            )}
          </div>
          <p className="text-xs font-mono text-text-muted break-words" role="status" aria-live="polite" aria-atomic="true">
            {snapLine}
          </p>
        </div>
      )}

      {/* GIF scale, for Download GIF */}
      {playedSheetReady && (
        <div className="flex items-center gap-2" role="group" aria-label="GIF scale">
          <span className="text-xs font-mono text-text-muted uppercase tracking-wider">
            GIF scale
          </span>
          {GIF_SCALES.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setGifScale(s)}
              aria-pressed={gifScale === s}
              className={`inline-flex items-center justify-center min-h-6 min-w-6 pointer-coarse:min-h-11 pointer-coarse:min-w-11 px-2 py-1 rounded text-xs font-mono cursor-pointer transition-colors
                ${gifScale === s
                  ? 'bg-accent-amber text-bg-primary'
                  : 'bg-bg-elevated text-text-secondary hover:bg-bg-hover border border-border-subtle'
                }`}
            >
              {s}x
            </button>
          ))}
        </div>
      )}

      {/* Action buttons. Today's card (F) keeps today's; every other kind
          has its Next row above and these at its foot (g3-ticket.md 1.1). */}
      {kind === 'F' ? (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="primary"
              size="md"
              onClick={handleSendToSlicer}
              aria-disabled={slicerPreparing || undefined}
              aria-busy={slicerPreparing || undefined}
              className="aria-disabled:opacity-40 aria-disabled:cursor-not-allowed"
            >
              {slicerPreparing ? <Loader2 size={14} className="animate-spin motion-reduce:animate-none" /> : <Scissors size={14} />}
              Send to Slicer
            </Button>
            {/* aria-disabled, as on Download PNG below: focus stays while busy,
                and the handler ignores a press. */}
            <Button
              variant="secondary"
              size="md"
              onClick={handleSendToEditor}
              aria-disabled={openingEditor || undefined}
              aria-busy={openingEditor || undefined}
              className="aria-disabled:opacity-40 aria-disabled:cursor-not-allowed"
            >
              <Pencil size={14} />
              Send to Editor
            </Button>
            {!originalCharacterDataUrl && (
              <Button variant="secondary" size="md" onClick={handleSendToAnimator}>
                <Film size={14} />
                Send to Animator
              </Button>
            )}
            {/* aria-disabled, as on the toggle above: the disabled attribute would
                drop keyboard focus while the sheet is made. The handlers ignore a
                press while busy. */}
            <Button
              variant="secondary"
              size="md"
              className="aria-disabled:opacity-40 aria-disabled:cursor-not-allowed"
              onClick={playedSheetReady ? handleDownloadPlayed : handleDownload}
              aria-disabled={sheetPreparing || undefined}
              aria-busy={sheetPreparing || undefined}
            >
              {sheetPreparing ? <Loader2 size={14} className="animate-spin motion-reduce:animate-none" /> : <Download size={14} />}
              {sheetPreparing ? 'Preparing...' : 'Download PNG'}
            </Button>
            {playedSheetReady && (
              <Button variant="secondary" size="md" onClick={handleDownloadGif}
                aria-disabled={gifEncoding || undefined}
                aria-busy={gifEncoding || undefined}
                className="aria-disabled:opacity-40 aria-disabled:cursor-not-allowed"
              >
                {gifEncoding ? <Loader2 size={14} className="animate-spin motion-reduce:animate-none" /> : <Download size={14} />}
                Download GIF
              </Button>
            )}
            <Button variant="ghost" size="md" onClick={handleGenerateAnother}>
              <RefreshCw size={14} />
              Generate Another
            </Button>
            <Link href="/gallery" className="contents">
              <Button variant="ghost" size="md">
                <Archive size={14} />
                View Gallery
              </Button>
            </Link>
          </div>
          {playedSheetReady && (
            <div>
              <Button variant="ghost" size="sm" onClick={handleDownloadOriginal} aria-describedby={uneditedHintId}>
                <Download size={12} />
                Download as delivered
              </Button>
              <p id={uneditedHintId} className="text-xs font-mono text-text-secondary mt-1">
                The whole sheet as SpriteBrew delivered it, background removed, before any frame or pixel edits.
              </p>
            </div>
          )}
        </>
      ) : (
        <div>
          <div className="flex flex-wrap gap-2">
            {lowerRow(kind).map((action) => actionButton(action, action === 'another' ? 'ghost' : 'secondary'))}
          </div>
          {kind === 'D' && (
            <p id={uneditedHintId} className="text-xs font-mono text-text-secondary mt-1">
              The whole sheet as SpriteBrew delivered it, background removed, before any frame or pixel edits.
            </p>
          )}
        </div>
      )}
      {gifError && gifError.src === generatedImageDataUrl && (
        <p className="text-xs font-mono text-red-400" role="alert">{gifError.message}{' '}<WhatToDo to={HELP_LINKS.export} /></p>
      )}
      {slicerFailedSrc !== null && slicerFailedSrc === generatedImageDataUrl && (
        <p className="text-xs font-mono text-red-400" role="alert">{SLICER_ERROR}</p>
      )}
      {sheetFailedSrc !== null && sheetFailedSrc === generatedImageDataUrl && (
        <p className="text-xs font-mono text-red-400" role="alert">Could not make the sheet. Try Download as delivered.</p>
      )}
      {/* Always rendered, so a screen reader announces each change: the
          sheet, the GIF, the editor while it opens and an editor save. */}
      <p className="sr-only" role="status">{sheetStatus}</p>
      <p className="sr-only" role="status">{gifStatus}</p>
      <p className="sr-only" role="status">{engineStatus}</p>
      <p className="sr-only" role="status">{openingEditor ? 'Opening the editor.' : ''}</p>
      <p className="sr-only" role="status">{editNote}</p>

      {/* A Recent entry that could not be saved (localStorage full); the
          Gallery has the sheet either way, since the server writes it.
          Always rendered, so a screen reader announces the note when its
          text arrives. */}
      <p className={historyNote ? 'text-xs font-mono text-text-muted' : 'sr-only'} role="status">
        {historyNote ? "Couldn't add this to Recent on this browser. It's saved in your Gallery." : null}
      </p>

      {/* History */}
      {history.length > 0 && (
        <div>
          <div className="flex items-center justify-between mb-2">
            <Link
              href="/gallery"
              className="inline-flex items-center justify-center min-h-6 min-w-6 pointer-coarse:min-h-11 pointer-coarse:min-w-11 text-xs font-mono text-text-muted hover:text-accent-amber uppercase tracking-wider cursor-pointer"
            >
              Recent &rarr;
            </Link>
            <button
              onClick={handleClearHistory}
              className="inline-flex items-center justify-center min-h-6 min-w-6 pointer-coarse:min-h-11 pointer-coarse:min-w-11 text-xs font-mono text-text-muted hover:text-text-primary cursor-pointer"
            >
              Clear
            </button>
          </div>
          <div className="flex gap-1.5 overflow-x-auto pb-2">
            {history.slice(0, 5).map((entry) => (
              <Link
                key={entry.id}
                href="/gallery"
                className="flex-shrink-0 w-12 h-12 rounded border border-border-subtle overflow-hidden hover:border-accent-amber/40"
                title={entry.prompt}
                style={{
                  backgroundImage:
                    'linear-gradient(45deg, #2a2725 25%, transparent 25%), linear-gradient(-45deg, #2a2725 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #2a2725 75%), linear-gradient(-45deg, transparent 75%, #2a2725 75%)',
                  backgroundSize: '4px 4px',
                  backgroundPosition: '0 0, 0 2px, 2px -2px, -2px 0',
                }}
              >
                <img
                  src={entry.thumbnailDataUrl}
                  alt={entry.prompt}
                  className="w-full h-full object-contain pixel-art-render"
                  style={{ imageRendering: 'pixelated' }}
                />
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Pixel Editor modal — opens in-place over the result card. Reads
          from editorSnapshot (a click-time capture of {url, w, h}) rather
          than reactive state, so the [generatedImageDataUrl] reset effect
          can't zero the dims mid-mount and crash the editor into a 0×0
          error. Save writes the cleaned image back to generatedImageDataUrl
          via handleEditorSave, so every downstream action (Animate, Slicer,
          Download) picks it up automatically. */}
      {editorSnapshot && (
        <PixelEditor
          frameDataUrl={editorSnapshot.url}
          frameWidth={editorSnapshot.w}
          frameHeight={editorSnapshot.h}
          onSave={handleEditorSave}
          onClose={() => setEditorSnapshot(null)}
          source={{ kind: 'generation', aiMark: cardAi }}
          refusalPlace="card"
        />
      )}
    </div>
  );
}

