'use client';

import { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import { useRouter } from 'next/navigation';
import { ArrowRight, Download, Grid3X3, Loader2, Scan, Sparkles } from 'lucide-react';
import UploadZone from '@/components/sprites/UploadZone';
import SlicerConfig, { type SliceConfig } from '@/components/sprites/SlicerConfig';
import FrameGrid from '@/components/sprites/FrameGrid';
import AnimationPanel from '@/components/sprites/AnimationPanel';
import AlignFramesPanel, { type AlignedSheet } from '@/components/sprites/AlignFramesPanel';
import FrameSizeResizer from '@/components/sprites/FrameSizeResizer';
import SpriteDetector, { type SpriteDetectorExtractResult } from '@/components/sprites/SpriteDetector';
import BgRemovalBanner from '@/components/sprites/BgRemovalBanner';
import ConfirmDiscardDialog from '@/components/sprites/ConfirmDiscardDialog';
import SheetRestoreBanner from '@/components/sprites/SheetRestoreBanner';
import TrySample from '@/components/sprites/TrySample';
import { useTrySample } from '@/hooks/useTrySample';
import { isSampleSheet, SAMPLE_WORDS } from '@/lib/sampleSheet';
import { readAsepriteInWorker } from '@/lib/asepriteImportClient';
import { runAsepriteImport } from '@/lib/asepriteImportFlow';
import { buildImportSession, importSheetName } from '@/lib/asepriteImportSession';
import Button from '@/components/ui/Button';
import ProjectPaletteSnap from '@/components/sprites/ProjectPaletteSnap';
import SheetCheckPanel from '@/components/sprites/SheetCheckPanel';
import { adoptAsProjectPalette, projectHeading } from '@/lib/projectPalette';
import { FILE_PALETTE_NOT_KEPT, USE_FILE_PALETTE_LABEL } from '@/lib/snapNewArt';
import { useSpriteStore } from '@/stores/spriteStore';
import { useSheetLeaveGuard } from '@/hooks/useSheetLeaveGuard';
import { forgetSheetSession, useSheetSession } from '@/hooks/useSheetSession';
import {
  generateFrameId,
  loadImage,
  imageToCanvas,
  extractFrame,
  frameToDataURL,
  removeBackgroundColor,
} from '@/lib/spriteUtils';
import type { SpriteFrame, SpriteSheet } from '@/lib/types';
import { exportRawFrames } from '@/lib/exportEngine';
import { allFramesGroup } from '@/lib/allFramesGroup';
import { KEY_NAMES, keyIndexOf, type KeyName } from '@/lib/keyResidue';
import { createSheetOwnership, noteStale, type SheetToken } from '@/lib/sheetOwnership';
import { handOverOf, sameHandOver, slicerImageOf, type HandOver } from '@/lib/slicerLoop';
import { cardSource, sourceOfFile } from '@/lib/aiMarkFile';

type SliceMode = 'grid' | 'auto';

const LARGE_IMAGE_THRESHOLD = 128;

interface UploadedImage {
  file: File;
  blobUrl: string;
  width: number;
  height: number;
  isGif?: boolean;
}

/** The hand-over this page last loaded from the store: the generated image,
 *  with the loop's speed when the result card sent its loop. Module scope so
 *  it lives as long as the in-memory store does (client navigation keeps
 *  both; a reload resets both). Lets the mount effect tell "back from
 *  /preview with the same image" (keep the sheet) from "a new image was sent
 *  to the slicer" (replace the sheet, asking first if groups exist). The same
 *  picture sent again at another speed is a new hand-over (AUDIT
 *  engine-downloads-1 r1 L5). */
let consumedHandOver: HandOver | null = null;

/** The Aseprite import's notice, for the sheet it came with, and that
 *  sheet's image URL, which the page gives back once another sheet replaces
 *  it. Module scope for the same reason as consumedHandOver: back from
 *  /preview the notice still shows (AUDIT 2026-12-21-010, L5 and L7). */
let importNotice: { sheetId: string; lines: string[] } | null = null;
/** The imported file's own palette, with the sheet's name, for "Use this
 *  file's palette as the project palette" (project palette, slice P3); kept
 *  as the notice is. */
let importPalette: { sheetId: string; name: string; colors: string[] } | null = null;
/** Once it is used: its line, kept beside it, so it is not offered again after
 *  leaving the page and coming back (AUDIT 2026-12-22-257, L2). */
let importPaletteUsed: { sheetId: string; line: string } | null = null;
let importedSheet: { sheetId: string; url: string } | null = null;

/** Re-cut every existing frame rect from a new source image. Frame ids and
 *  rects are unchanged, so groups that reference them stay valid. A frame
 *  the sheet has no cell for (one the frame editor added, or a use of a
 *  frame that became its own) keeps its own image from `current` (AUDIT
 *  2026-12-01-045, H1), with the same removal run on it when there is one
 *  (AUDIT -049, L1). */
async function reextractFrames(
  sourceUrl: string,
  sheet: SpriteSheet,
  current: ReadonlyMap<string, string>,
  removal?: { color: { r: number; g: number; b: number }; tolerance: number },
): Promise<Map<string, string>> {
  const img = await loadImage(sourceUrl);
  const sourceCanvas = imageToCanvas(img);
  const urls = new Map(current);
  const cut = new Set<string>();
  for (const frame of sheet.animations.flatMap((a) => a.frames)) {
    if (cut.has(frame.id)) continue;
    cut.add(frame.id);
    const frameCanvas = extractFrame(sourceCanvas, frame.x, frame.y, frame.width, frame.height);
    urls.set(frame.id, frameToDataURL(frameCanvas));
  }
  if (removal) {
    for (const [id, url] of current) {
      if (cut.has(id) || !url) continue;
      urls.set(id, removeBackgroundColor(await loadImage(url), removal.tolerance, removal.color).dataUrl);
    }
  }
  return urls;
}

export default function UploadPage() {
  const router = useRouter();
  const spriteSheet = useSpriteStore((s) => s.spriteSheet);
  const animations = useSpriteStore((s) => s.animations);
  const frameDataUrls = useSpriteStore((s) => s.frameDataUrls);
  // The sheet's AI mark source, for "Download all frames" (AUDIT S4AIM-H1).
  const sheetAi = useSpriteStore((s) => s.sheetAi);
  const sheetEdited = useSpriteStore((s) => s.sheetEdited);
  const setSpriteSheet = useSpriteStore((s) => s.setSpriteSheet);
  const clearSpriteSheet = useSpriteStore((s) => s.clearSpriteSheet);
  const restoreSheetSession = useSpriteStore((s) => s.restoreSheetSession);
  const setFrameDataUrls = useSpriteStore((s) => s.setFrameDataUrls);
  const replaceSheetSource = useSpriteStore((s) => s.replaceSheetSource);
  // The picture the result card handed over: the card's loop as it plays
  // when the card sent its loop (src/lib/slicerLoop.ts), else its picture.
  const generatedImageDataUrl = useSpriteStore((s) => slicerImageOf(s.slicerLoop, s.generatedImageDataUrl));
  // The sheet check reads the sheet's hints for its typed rule.
  const currentSheetMetadata = useSpriteStore((s) => s.currentSheetMetadata);
  const generationStyle = useSpriteStore((s) => s.generationStyle);

  const [uploaded, setUploaded] = useState<UploadedImage | null>(null);
  const [slicing, setSlicing] = useState(false);
  const [fromGenerated, setFromGenerated] = useState(false);
  // True only while the image is the one Send to Slicer brought here; a file
  // the user picks or drops clears it. (fromGenerated above also
  // marks images held as data URLs, such as a resize or a background removal.)
  const [fromSlicerHandoff, setFromSlicerHandoff] = useState(false);
  // The color Remove background took, and the image it made: known as the
  // background while that image is the one loaded.
  const [bgRemoved, setBgRemoved] = useState<{ url: string; color: { r: number; g: number; b: number } } | null>(null);
  // True once the user has either resized or chosen to keep the original size
  const [sizeAcknowledged, setSizeAcknowledged] = useState(false);
  // Pre-populated frame size after a FrameSizeResizer accept
  const [preferredFrameW, setPreferredFrameW] = useState<number | undefined>();
  const [preferredFrameH, setPreferredFrameH] = useState<number | undefined>();
  // Slicing mode: grid (uniform rows/columns) or auto (contour/blob detection)
  const [sliceMode, setSliceMode] = useState<SliceMode>('grid');
  // Background removal banner: true = dismissed (user clicked Keep or Apply)
  const [bgBannerDismissed, setBgBannerDismissed] = useState(false);
  // The Aseprite import's notice (DESIGN 2026-12-20-128), for the sheet it
  // came with: it shows while that sheet is the one loaded. The several-files
  // note (SB-13) goes first when the file came in a drop of several.
  const [aseNotice, setAseNoticeState] = useState<{ sheetId: string; lines: string[] } | null>(() => importNotice);
  const setAseNotice = useCallback((n: { sheetId: string; lines: string[] } | null) => {
    importNotice = n;
    setAseNoticeState(n);
  }, []);
  const [filePalette, setFilePaletteState] = useState<{ sheetId: string; name: string; colors: string[] } | null>(() => importPalette);
  const setFilePalette = useCallback((f: { sheetId: string; name: string; colors: string[] } | null) => {
    importPalette = f;
    setFilePaletteState(f);
  }, []);
  // The file's palette, once used as the project palette: its heading (or
  // that this browser did not keep it), for the sheet it came with.
  const [filePaletteUsed, setFilePaletteUsedState] = useState<{ sheetId: string; line: string } | null>(() => importPaletteUsed);
  const setFilePaletteUsed = useCallback((used: { sheetId: string; line: string } | null) => {
    importPaletteUsed = used;
    setFilePaletteUsedState(used);
  }, []);
  const importPaletteRef = useRef<string[]>([]);
  const handleUseFilePalette = useCallback(() => {
    if (!filePalette) return;
    let storage: Storage | null = null;
    try {
      storage = window.localStorage;
    } catch {
      storage = null;
    }
    const p = adoptAsProjectPalette(storage, filePalette.name, filePalette.colors);
    setFilePaletteUsed({ sheetId: filePalette.sheetId, line: p ? projectHeading(p) : FILE_PALETTE_NOT_KEPT });
  }, [filePalette, setFilePaletteUsed]);
  const bgBannerRef = useRef<HTMLDivElement>(null);
  // True while a bulk-PNG ZIP is being assembled — disables the button + shows
  // a spinner. ZIP can take a few seconds on larger sheets.
  const [downloadingZip, setDownloadingZip] = useState(false);
  // An action that would clear the user's groups, held until they answer
  // the confirm dialog. Null while no confirm is open.
  const [pendingDiscard, setPendingDiscard] = useState<{
    run: () => void;
    cancel?: () => void;
  } | null>(null);

  // How the current sheet was cut. Background removal can re-cut grid
  // frames in place; auto-detect frames may be padded or scaled, so their
  // rects alone cannot rebuild them.
  const sheetModeRef = useRef<SliceMode | null>(null);

  // Completion-time ownership for this page's async work (sheetOwnership).
  // Every user action that replaces the uploaded image or the sheet bumps
  // the epoch when the user takes it, before any confirm, so work still
  // running for the old image or sheet is dropped when it lands.
  const [ownership] = useState(() =>
    createSheetOwnership(() => useSpriteStore.getState().sheetVersion)
  );
  useEffect(() => () => ownership.bump(), [ownership]);
  /** The file UploadZone is reading for the user's latest pick or drop. */
  const fileLoadRef = useRef<{ file: File; token: SheetToken } | null>(null);

  useSheetLeaveGuard();
  const sheetSession = useSheetSession();
  const restoreSavedSheet = sheetSession.restore;

  /** Runs `run` now when there are no groups to lose; otherwise opens the
   *  confirm dialog. `cancel` undoes any side work the caller already did
   *  (e.g. revoking a new file's blob URL); everything else stays as is.
   *  Going ahead also deletes the copy of the sheet saved on this device. */
  const offerRestoreRef = useRef(false);
  offerRestoreRef.current = sheetSession.offerRestore;
  const askBeforeDiscard = useCallback((run: () => void, cancel?: () => void, opts?: { alsoSaved?: boolean }) => {
    const forgetAndRun = () => {
      forgetSheetSession();
      run();
    };
    // alsoSaved: the sheet saved on this device counts too, while its
    // Restore is still offered (the Aseprite import; AUDIT -010, L3).
    if (useSpriteStore.getState().animations.length > 0 || (opts?.alsoSaved && offerRestoreRef.current)) {
      setPendingDiscard({ run: forgetAndRun, cancel });
    } else {
      forgetAndRun();
    }
  }, []);

  // Auto-load generated image from store on mount. We copy the data URL
  // into local state but do NOT clear it from the Zustand store — this lets
  // the user navigate back to /generate and still see their last result with
  // all controls (zoom, background removal, download, Send to Slicer).
  // The result is only cleared explicitly via "Generate Another".
  // The generation's style and slicer hints survive the clearSpriteSheet()
  // below so SlicerConfig and AnimationPanel can read them; a user upload
  // (handleImageLoaded) and handleRemove still clear them.
  //
  // Coming back from /preview or /export with the same generated image keeps
  // the sliced sheet (B4): the page shows it with "Replace sheet" instead.
  useEffect(() => {
    const handOver = handOverOf(useSpriteStore.getState().slicerLoop, useSpriteStore.getState().generatedImageDataUrl);
    if (generatedImageDataUrl && handOver && !uploaded) {
      if (useSpriteStore.getState().spriteSheet && sameHandOver(consumedHandOver, handOver)) {
        return;
      }
      // Set while the image loads; see the cleanup below.
      let loading: { prevConsumed: HandOver | null } | null = null;
      const load = () => {
        loading = { prevConsumed: consumedHandOver };
        consumedHandOver = handOver;
        // Whether this image may still replace the sheet is decided when it
        // lands: a Restore, a new file or leaving the page meanwhile wins.
        const token = ownership.capture();
        const img = new Image();
        img.onload = () => {
          loading = null;
          if (!ownership.isCurrent(token)) {
            noteStale('generated image load');
            return;
          }
          const blobUrl = generatedImageDataUrl;
          setUploaded({
            file: new File([], 'generated_sprite.png', { type: 'image/png' }),
            blobUrl,
            width: img.naturalWidth,
            height: img.naturalHeight,
          });
          setFromGenerated(true);
          setFromSlicerHandoff(true);
          setSizeAcknowledged(true);
          const { generationStyle, currentSheetMetadata, setGenerationStyle, setCurrentSheetMetadata, resultAi, cardVersion } =
            useSpriteStore.getState();
          clearSpriteSheet();
          setGenerationStyle(generationStyle);
          setCurrentSheetMetadata(currentSheetMetadata);
          // A result sent to the Slicer from our own site counts as made by AI
          // all the way through (specs/ai-mark.md section 1).
          const { sheetOrigin, setSheetAiFor } = useSpriteStore.getState();
          setSheetAiFor(sheetOrigin, cardSource(resultAi, { version: cardVersion }));
          // NOTE: intentionally NOT calling clearGeneratedImage() here
        };
        img.src = generatedImageDataUrl;
      };
      // Cancel keeps the current sheet; mark the image seen so the next
      // visit does not ask again for the same image.
      askBeforeDiscard(load, () => {
        consumedHandOver = handOver;
      });
      // Leaving before the image lands drops it, so it was never used: unmark
      // it so the next visit offers it again. This also lets React's dev-only
      // second run of this effect start the load again.
      return () => {
        if (loading) consumedHandOver = loading.prevConsumed;
      };
    }
    // Only run on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** UploadZone started reading a file the user picked or dropped. */
  const handleLoadStart = useCallback(
    (file: File) => {
      ownership.bump();
      fileLoadRef.current = { file, token: ownership.capture() };
    },
    [ownership]
  );

  const handleImageLoaded = useCallback(
    (file: File, blobUrl: string, width: number, height: number) => {
      // A later pick or drop, or anything else newer, wins over this file.
      const started = fileLoadRef.current;
      if (!started || started.file !== file || !ownership.isCurrent(started.token)) {
        URL.revokeObjectURL(blobUrl);
        noteStale('file load');
        return;
      }
      fileLoadRef.current = null;
      const apply = () => {
        // The user's own file replaces any generated image still in the
        // store; mark that image seen so coming back from /preview keeps
        // this sheet instead of reloading the old generation.
        const st = useSpriteStore.getState();
        consumedHandOver = handOverOf(st.slicerLoop, st.generatedImageDataUrl);
        const isGif = file.type === 'image/gif';
        setUploaded({ file, blobUrl, width, height, isGif });
        setFromGenerated(false);
        setFromSlicerHandoff(false);
        setPreferredFrameW(undefined);
        setPreferredFrameH(undefined);
        setBgBannerDismissed(false);
        // If the image is larger than the threshold on any side, require acknowledgement
        const needsAlert = width > LARGE_IMAGE_THRESHOLD || height > LARGE_IMAGE_THRESHOLD;
        setSizeAcknowledged(!needsAlert);
        clearSpriteSheet();
        // A file that already carries our AI mark keeps it through the Slicer
        // (specs/ai-mark.md section 1); read once the sheet is this file's.
        const { sheetOrigin, setSheetAiFor } = useSpriteStore.getState();
        void sourceOfFile(file).then((ai) => { if (ai) setSheetAiFor(sheetOrigin, ai); });
      };
      // Cancel drops the new file and keeps the current sheet.
      askBeforeDiscard(apply, () => URL.revokeObjectURL(blobUrl));
    },
    [clearSpriteSheet, askBeforeDiscard, ownership]
  );

  const handleRemove = useCallback(() => {
    ownership.bump();
    askBeforeDiscard(() => {
      if (uploaded && !fromGenerated) {
        URL.revokeObjectURL(uploaded.blobUrl);
      }
      setUploaded(null);
      setFromGenerated(false);
      setFromSlicerHandoff(false);
      setSizeAcknowledged(false);
      setPreferredFrameW(undefined);
      setPreferredFrameH(undefined);
      setSliceMode('grid');
      setBgBannerDismissed(false);
      clearSpriteSheet();
    });
  }, [uploaded, fromGenerated, clearSpriteSheet, askBeforeDiscard, ownership]);

  /** An Aseprite file (S2; HQ 2026-12-20-126): read, laid out and encoded
   *  in a Worker with a limit, then loaded whole as a restore is, asking
   *  first where groups or a saved sheet would be lost. The steps are
   *  runAsepriteImport's; a later file or action wins, and stops the read.
   *  Resolves with a message for the zone to show, or null. */
  const handleAsepriteFile = useCallback(
    (file: File, dropNote: string | null): Promise<string | null> =>
      runAsepriteImport(file, dropNote, {
        begin: () => {
          ownership.bump();
          return ownership.capture();
        },
        isCurrent: (token) => ownership.isCurrent(token),
        onStale: () => noteStale('aseprite read'),
        bytesOf: (f) => f.arrayBuffer(),
        read: (bytes, signal) => readAsepriteInWorker(bytes, { signal }),
        build: (sprite, plan, fileName) => {
          importPaletteRef.current = sprite.palette;
          return buildImportSession(sprite, plan, importSheetName(fileName));
        },
        confirm: (run, cancel) => askBeforeDiscard(run, cancel, { alsoSaved: true }),
        revoke: (url) => URL.revokeObjectURL(url),
        apply: (session, notice) => {
          const st = useSpriteStore.getState();
          consumedHandOver = handOverOf(st.slicerLoop, st.generatedImageDataUrl);
          if (uploaded && !fromGenerated) URL.revokeObjectURL(uploaded.blobUrl);
          // An earlier import's image is no longer needed once this one replaces it.
          if (importedSheet) URL.revokeObjectURL(importedSheet.url);
          importedSheet = { sheetId: session.spriteSheet.id, url: session.spriteSheet.sourceImage };
          restoreSheetSession(session);
          setUploaded(null);
          setFromGenerated(false);
          setFromSlicerHandoff(false);
          setSizeAcknowledged(false);
          setPreferredFrameW(undefined);
          setPreferredFrameH(undefined);
          setSliceMode('grid');
          setBgBannerDismissed(false);
          setAseNotice(notice.length ? { sheetId: session.spriteSheet.id, lines: notice } : null);
          const colors = importPaletteRef.current;
          setFilePalette(colors.length ? { sheetId: session.spriteSheet.id, name: session.spriteSheet.name, colors } : null);
        },
      }),
    [uploaded, fromGenerated, restoreSheetSession, askBeforeDiscard, ownership, setAseNotice, setFilePalette]
  );

  // Once another sheet replaces an imported one, its image URL is given back.
  const loadedSheetId = spriteSheet?.id ?? null;
  useEffect(() => {
    if (importedSheet && importedSheet.sheetId !== loadedSheetId) {
      URL.revokeObjectURL(importedSheet.url);
      importedSheet = null;
    }
  }, [loadedSheetId]);

  /** B4 view's "Replace sheet": clears the kept sheet so the dropzone shows. */
  const handleReplaceSheet = useCallback(() => {
    ownership.bump();
    askBeforeDiscard(() => {
      const source = useSpriteStore.getState().spriteSheet?.sourceImage;
      if (source?.startsWith('blob:')) URL.revokeObjectURL(source);
      clearSpriteSheet();
    });
  }, [clearSpriteSheet, askBeforeDiscard, ownership]);

  /** Restore the saved session into the "Sprite sheet loaded" view. An
   *  image the user dropped but never sliced gives way to it. */
  const handleRestoreSheet = useCallback(async () => {
    ownership.bump();
    const token = ownership.capture();
    const local = uploaded;
    const localIsBlob = !fromGenerated;
    if (!(await restoreSavedSheet(() => ownership.isCurrent(token)))) return;
    if (local && localIsBlob) URL.revokeObjectURL(local.blobUrl);
    setUploaded(null);
    setFromGenerated(false);
    setFromSlicerHandoff(false);
    setSizeAcknowledged(false);
    setPreferredFrameW(undefined);
    setPreferredFrameH(undefined);
    setSliceMode('grid');
    setBgBannerDismissed(false);
  }, [uploaded, fromGenerated, restoreSavedSheet, ownership]);

  /** "Try with a sample" (SB-12): the sample replaces what is loaded, as a
   *  restore does. Where a sheet or an image is loaded it asks first, but
   *  never deletes the saved copy: the sample is never saved, so the
   *  person's own saved sheet stays restorable. */
  const { loadSample: loadSampleSheet, loading: sampleLoading } = useTrySample();
  const runSample = useCallback(async () => {
    ownership.bump();
    const local = uploaded;
    const localIsBlob = !fromGenerated;
    if (!(await loadSampleSheet())) return;
    if (local && localIsBlob) URL.revokeObjectURL(local.blobUrl);
    setUploaded(null);
    setFromGenerated(false);
    setFromSlicerHandoff(false);
    setSizeAcknowledged(false);
    setPreferredFrameW(undefined);
    setPreferredFrameH(undefined);
    setSliceMode('grid');
    setBgBannerDismissed(false);
  }, [uploaded, fromGenerated, loadSampleSheet, ownership]);
  const handleTrySample = useCallback(() => {
    const loadSample = () => { void runSample(); };
    if (useSpriteStore.getState().spriteSheet || uploaded) setPendingDiscard({ run: loadSample });
    else loadSample();
  }, [runSample, uploaded]);

  /** User accepted a resized sheet from FrameSizeResizer. Includes the chosen
   *  frame dimensions so the slicer can pre-populate its grid. Replaces the
   *  sheet, so it bumps ownership and asks before discarding groups like the
   *  other wholesale actions. Cancel keeps the sheet, the groups and the
   *  resizer; as with those actions, the bump still drops any work in flight
   *  for the old image. */
  const handleResizeAccept = useCallback(
    (resizedDataUrl: string, sheetW: number, sheetH: number, frameW: number, frameH: number) => {
      if (!uploaded) return;
      ownership.bump();
      askBeforeDiscard(() => {
        if (!fromGenerated) URL.revokeObjectURL(uploaded.blobUrl);
        setUploaded({
          ...uploaded,
          blobUrl: resizedDataUrl,
          width: sheetW,
          height: sheetH,
        });
        setFromGenerated(true); // treat as data URL so we don't revoke it
        setPreferredFrameW(frameW);
        setPreferredFrameH(frameH);
        setSizeAcknowledged(true);
        clearSpriteSheet();
      });
    },
    [uploaded, fromGenerated, clearSpriteSheet, askBeforeDiscard, ownership]
  );

  /** User chose to proceed with the original large image. The resizer passes
   *  the grid-derived current frame dimensions so the slicer pre-populates. */
  const handleKeepOriginal = useCallback((frameW: number, frameH: number) => {
    setPreferredFrameW(frameW);
    setPreferredFrameH(frameH);
    setSizeAcknowledged(true);
  }, []);

  /** User confirmed background removal. Replace the in-memory image with the
   *  cleaned version; original file on disk is untouched. An existing sliced
   *  sheet keeps its frame grid: every frame is re-cut from the cleaned image
   *  at the same rect and id, so groups survive. */
  const handleBgRemoved = useCallback(
    (cleanedDataUrl: string, color: { r: number; g: number; b: number }, tolerance: number) => {
      if (!uploaded) return;
      ownership.bump();
      const token = ownership.capture();
      // Load the cleaned image to get its dimensions
      const img = new Image();
      img.onload = () => {
        if (!ownership.isCurrent(token)) {
          noteStale('background removal');
          return;
        }
        const width = img.naturalWidth;
        const height = img.naturalHeight;
        const swapImage = () => {
          if (!fromGenerated) URL.revokeObjectURL(uploaded.blobUrl);
          setUploaded({ ...uploaded, blobUrl: cleanedDataUrl, width, height });
          setBgRemoved({ url: cleanedDataUrl, color });
          setFromGenerated(true); // data URL, don't revoke
          setBgBannerDismissed(true);
        };
        const swapAndClear = () => {
          swapImage();
          clearSpriteSheet();
        };
        const sheet = useSpriteStore.getState().spriteSheet;
        if (!sheet) {
          swapImage();
          return;
        }
        if (
          width !== uploaded.width ||
          height !== uploaded.height ||
          sheetModeRef.current !== 'grid'
        ) {
          // The grid no longer fits the image, or the frames came from
          // auto-detect and cannot be re-cut from rects; the sheet has to go.
          askBeforeDiscard(swapAndClear);
          return;
        }
        reextractFrames(cleanedDataUrl, sheet, useSpriteStore.getState().frameDataUrls, { color, tolerance })
          .then((urls) => {
            // The frames go only onto the sheet they were cut from
            // (replaceSheetSource's version guard), and the image is
            // swapped only if they did.
            if (!ownership.isCurrent(token) || !replaceSheetSource(cleanedDataUrl, urls, token.sheetVersion)) {
              noteStale('background removal');
              return;
            }
            swapImage();
          })
          .catch(() => {
            if (!ownership.isCurrent(token)) {
              noteStale('background removal');
              return;
            }
            askBeforeDiscard(swapAndClear);
          });
      };
      img.src = cleanedDataUrl;
    },
    [uploaded, fromGenerated, clearSpriteSheet, replaceSheetSource, askBeforeDiscard, ownership]
  );

  /** Align frames and its Undo. As in handleBgRemoved, the new pixels go only
   *  onto the sheet they were made from (replaceSheetSource's version guard).
   *  The uploaded image stays as it was: slicing again starts from it. */
  // The keys the page knows were the background, for the leftover strip: a
  // sheet Send to Slicer brought (SpriteBrew's #FF00FF fill), and the color
  // Remove background took from the image now loaded (HQ 2026-11-24-109).
  const knownBackground = useMemo(() => {
    const keys = new Set<KeyName>();
    if (fromSlicerHandoff) keys.add('magenta');
    if (bgRemoved && uploaded && bgRemoved.url === uploaded.blobUrl) {
      const k = keyIndexOf(bgRemoved.color.r, bgRemoved.color.g, bgRemoved.color.b);
      if (k >= 0) keys.add(KEY_NAMES[k]);
    }
    return keys;
  }, [fromSlicerHandoff, bgRemoved, uploaded]);

  // The sheet check's fixes take the person to the tool that exists today:
  // Align frames with the animation in scope, or the leftover strip's Clean,
  // or Snap to project palette. The person still presses it.
  const [alignScopeRequest, setAlignScopeRequest] = useState<{ id: string | null; n: number } | null>(null);
  const frameGridCardRef = useRef<HTMLDivElement>(null);
  const handleCheckAlign = useCallback((scope: string | null) => {
    setAlignScopeRequest((r) => ({ id: scope, n: (r?.n ?? 0) + 1 }));
  }, []);
  const handleCheckTool = useCallback((tool: 'clean' | 'snap') => {
    const button = document.querySelector<HTMLElement>(`[data-fix="${tool}"]`);
    if (button) {
      button.focus();
      button.scrollIntoView({ block: 'center' });
    } else if (tool === 'clean') {
      // The strip was dismissed or is closed: the frame grid it sits on.
      frameGridCardRef.current?.scrollIntoView({ block: 'start' });
    }
  }, []);

  const handleAlignCommit = useCallback(
    async (prepare: () => Promise<AlignedSheet | null>) => {
      ownership.bump();
      const token = ownership.capture();
      const next = await prepare();
      if (!next || !ownership.isCurrent(token) || !replaceSheetSource(next.sourceImage, next.urls, token.sheetVersion)) {
        noteStale('align');
        return false;
      }
      return true;
    },
    [replaceSheetSource, ownership]
  );

  /** Align's opaque refusal: bring the background banner back and show it.
   *  flushSync mounts the banner's wrapper before the scroll. */
  const handleShowBgBanner = useCallback(() => {
    flushSync(() => setBgBannerDismissed(false));
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    bgBannerRef.current?.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'center' });
  }, []);

  const sliceGrid = useCallback(
    async (config: SliceConfig) => {
      if (!uploaded) return;
      const token = ownership.capture();
      setSlicing(true);

      try {
        const img = await loadImage(uploaded.blobUrl);
        if (!ownership.isCurrent(token)) {
          noteStale('slice');
          return;
        }
        const sourceCanvas = imageToCanvas(img);

        const frames: SpriteFrame[] = [];
        const urls = new Map<string, string>();
        // Generated sheets may end in empty cells; maxFrames keeps the first
        // N cells, read row-major.
        const maxFrames = config.maxFrames ?? config.rows * config.columns;

        for (let r = 0; r < config.rows; r++) {
          for (let c = 0; c < config.columns; c++) {
            if (frames.length >= maxFrames) break;
            const x = config.offsetX + c * (config.frameWidth + config.padding);
            const y = config.offsetY + r * (config.frameHeight + config.padding);

            const id = generateFrameId();
            const frameCanvas = extractFrame(
              sourceCanvas,
              x,
              y,
              config.frameWidth,
              config.frameHeight
            );
            const dataUrl = frameToDataURL(frameCanvas);
            urls.set(id, dataUrl);

            frames.push({
              id,
              imageData: null,
              x,
              y,
              width: config.frameWidth,
              height: config.frameHeight,
              duration: 1000 / 8,
            });
          }
        }

        const sheet: SpriteSheet = {
          id: `sheet-${Date.now()}`,
          name: uploaded.file.name.replace(/\.[^.]+$/, '') || 'generated_sprite',
          sourceImage: uploaded.blobUrl,
          frameWidth: config.frameWidth,
          frameHeight: config.frameHeight,
          columns: config.columns,
          rows: config.rows,
          totalFrames: frames.length,
          animations: [
            {
              id: 'all-frames',
              name: 'All Frames',
              type: 'all',
              frames,
              fps: 8,
              loop: true,
            },
          ],
          padding: config.padding,
        };

        setSpriteSheet(sheet);
        setFrameDataUrls(urls);
        sheetModeRef.current = 'grid';
      } finally {
        setSlicing(false);
      }
    },
    [uploaded, setSpriteSheet, setFrameDataUrls, ownership]
  );

  /** Slicing again replaces the frames and resets groups (setSpriteSheet),
   *  so ask first when groups exist. Cancel leaves everything as it was. */
  const handleSlice = useCallback(
    (config: SliceConfig) => {
      ownership.bump();
      askBeforeDiscard(() => {
        void sliceGrid(config);
      });
    },
    [sliceGrid, askBeforeDiscard, ownership]
  );

  /** Handler for the Auto-detect Sprites mode's Extract button. Produces the
   *  same SpriteSheet + frameDataUrls format as the grid slicer, so the rest
   *  of the pipeline (FrameGrid, AnimationPanel, Preview, Export) works
   *  identically regardless of which mode was used. */
  const autoExtract = useCallback(
    (result: SpriteDetectorExtractResult) => {
      if (!uploaded) return;
      setSlicing(true);
      try {
        const { frames: extracted, frameWidth, frameHeight } = result;
        const frames: SpriteFrame[] = [];
        const urls = new Map<string, string>();

        for (const ef of extracted) {
          frames.push({
            id: ef.id,
            imageData: null,
            x: ef.x,
            y: ef.y,
            width: ef.width,
            height: ef.height,
            duration: 1000 / 8,
          });
          urls.set(ef.id, ef.dataUrl);
        }

        const sheet: SpriteSheet = {
          id: `sheet-${Date.now()}`,
          name: uploaded.file.name.replace(/\.[^.]+$/, '') || 'auto_detected',
          sourceImage: uploaded.blobUrl,
          frameWidth,
          frameHeight,
          columns: frames.length, // non-grid layout; store as single row
          rows: 1,
          totalFrames: frames.length,
          animations: [
            {
              id: 'all-frames',
              name: 'All Frames',
              type: 'all',
              frames,
              fps: 8,
              loop: true,
            },
          ],
          padding: 0,
        };

        setSpriteSheet(sheet);
        setFrameDataUrls(urls);
        sheetModeRef.current = 'auto';
      } finally {
        setSlicing(false);
      }
    },
    [uploaded, setSpriteSheet, setFrameDataUrls]
  );

  /** Same guard as handleSlice for the Auto-detect Extract button. */
  const handleAutoExtract = useCallback(
    (result: SpriteDetectorExtractResult) => {
      ownership.bump();
      askBeforeDiscard(() => autoExtract(result));
    },
    [autoExtract, askBeforeDiscard, ownership]
  );

  const canContinue = useMemo(
    () => animations.some((a) => a.frames.length > 0),
    [animations]
  );

  /** Shortcut export: invokes the same exportRawFrames path the /preview
   *  Export page uses, with no manifest and no resize. Transparency from
   *  the bg-removal banner carries through end-to-end (PNG preserves alpha).
   *  Works right after slicing: with no group yet, it exports every sliced
   *  frame through a synthetic all-frames group that is never stored. */
  const handleDownloadAllFrames = useCallback(async () => {
    if (!spriteSheet || downloadingZip) return;
    setDownloadingZip(true);
    try {
      await exportRawFrames({
        animations: canContinue ? animations : [allFramesGroup(spriteSheet)],
        frameDataUrls,
        frameWidth: spriteSheet.frameWidth,
        frameHeight: spriteSheet.frameHeight,
        padding: 0,
        powerOfTwo: false,
        includeMetadata: false,
        sheetName: spriteSheet.name,
        includeManifest: false,
        aiMark: sheetAi,
        aiEdited: sheetEdited,
      });
    } finally {
      setDownloadingZip(false);
    }
  }, [animations, frameDataUrls, spriteSheet, canContinue, downloadingZip, sheetAi, sheetEdited]);

  return (
    <div className="max-w-5xl mx-auto space-y-8">
      {/* Header */}
      <div>
        <h1 className="font-display text-sm text-accent-amber mb-2">Upload & Slice</h1>
        <p className="text-sm font-mono text-text-secondary">
          Drop a sprite sheet image, define frame dimensions, and slice it into
          individual frames for preview and export.
        </p>
      </div>

      {/* A reload emptied the store: offer the session saved on this device. */}
      {sheetSession.offerRestore && (
        <SheetRestoreBanner
          restoring={sheetSession.restoring}
          onRestore={() => void handleRestoreSheet()}
          onDiscard={sheetSession.discard}
        />
      )}

      {/* Generated image banner */}
      {fromSlicerHandoff && uploaded && (
        <div className="flex items-center gap-2 rounded-lg bg-accent-amber-glow border border-accent-amber/20 px-4 py-3">
          <Sparkles size={14} className="text-accent-amber flex-shrink-0" />
          <p className="text-xs font-mono text-accent-amber">
            Generated image loaded. Set the frame size, then slice.
          </p>
        </div>
      )}

      {/* Upload zone. B4: back from /preview or /export the page has no
          local image but the store still holds the sliced sheet, so show
          that sheet instead of an empty dropzone. */}
      {!uploaded && spriteSheet ? (
        <div className="rounded-lg border border-border-default bg-bg-surface p-4">
          <div className="flex flex-wrap items-start gap-4">
            <div
              className="relative flex-shrink-0 rounded border border-border-subtle overflow-hidden"
              style={{
                backgroundImage:
                  'linear-gradient(45deg, #2a2725 25%, transparent 25%), linear-gradient(-45deg, #2a2725 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #2a2725 75%), linear-gradient(-45deg, transparent 75%, #2a2725 75%)',
                backgroundSize: '8px 8px',
                backgroundPosition: '0 0, 0 4px, 4px -4px, -4px 0',
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={spriteSheet.sourceImage}
                alt="Uploaded sprite sheet"
                className="block max-w-[200px] max-h-[200px]"
                style={{ imageRendering: 'pixelated' }}
              />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-mono text-text-secondary">Sprite sheet loaded</p>
              {isSampleSheet(spriteSheet) && (
                <p className="mt-1 text-xs font-mono text-text-muted">{SAMPLE_WORDS.marker}</p>
              )}
            </div>
            <Button variant="secondary" size="md" onClick={handleReplaceSheet}>
              Replace sheet
            </Button>
          </div>
          {/* The import's notice takes the panel's full width, so it reads on
              phones and long names wrap (AUDIT 2026-12-21-010, L7). */}
          {aseNotice?.sheetId === spriteSheet.id && (
            <div className="mt-3 [overflow-wrap:anywhere]">
              {aseNotice.lines.map((line) => (
                <p key={line} className="mt-1 text-xs font-mono text-accent-amber">{line}</p>
              ))}
            </div>
          )}
          {/* The file's own palette (project palette, slice P3). */}
          {filePalette?.sheetId === spriteSheet.id && (
            <div className="mt-3 [overflow-wrap:anywhere]">
              {filePaletteUsed?.sheetId === spriteSheet.id ? (
                <p className="text-xs font-mono text-text-secondary" role="status">{filePaletteUsed.line}</p>
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={handleUseFilePalette}
                  className="md:h-8 pointer-coarse:min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-amber"
                >
                  {USE_FILE_PALETTE_LABEL}
                </Button>
              )}
            </div>
          )}
        </div>
      ) : (
        <UploadZone
          onImageLoaded={handleImageLoaded}
          onLoadStart={handleLoadStart}
          currentImage={uploaded?.blobUrl ?? null}
          onRemove={handleRemove}
          onAsepriteFile={handleAsepriteFile}
        />
      )}

      {/* The project palette (slice P3): under the sheet once it is sliced
          or read. Nothing without a project palette. */}
      {spriteSheet && (
        <ProjectPaletteSnap sheet={spriteSheet} frameDataUrls={frameDataUrls} onCommit={handleAlignCommit} readAgain={filePaletteUsed} />
      )}

      {/* "Try with a sample" (SB-12), under the drop zone, until a sample is
          what is loaded. */}
      {!isSampleSheet(spriteSheet) && <TrySample onTry={handleTrySample} loading={sampleLoading} hint />}

      <ConfirmDiscardDialog
        open={pendingDiscard !== null}
        onCancel={() => {
          pendingDiscard?.cancel?.();
          setPendingDiscard(null);
        }}
        onContinue={() => {
          pendingDiscard?.run();
          setPendingDiscard(null);
        }}
      />

      {/* Background removal banner — shown after upload if a solid background
          is detected. Non-blocking: user can Keep or Remove before proceeding. */}
      {/* The wrapper is Align's scroll target; empty:mb-0 keeps it from
          adding a gap while the banner shows nothing. */}
      {uploaded && !bgBannerDismissed && (
        <div ref={bgBannerRef} className="empty:mb-0">
          <BgRemovalBanner
            imageUrl={uploaded.blobUrl}
            imageWidth={uploaded.width}
            imageHeight={uploaded.height}
            onRemoved={handleBgRemoved}
            onDismiss={() => setBgBannerDismissed(true)}
          />
        </div>
      )}

      {/* Mode tabs — always visible as soon as an image is uploaded, so the
          user can switch to Auto-detect Sprites without being blocked by the
          grid-mode resize panel. */}
      {uploaded && (
        <div className="flex gap-1 rounded-lg bg-bg-secondary p-1 w-fit">
          <button
            onClick={() => setSliceMode('grid')}
            className={`flex items-center gap-2 px-4 py-2 rounded-md text-xs font-mono cursor-pointer transition-colors pointer-coarse:min-h-11
              ${sliceMode === 'grid'
                ? 'bg-accent-amber text-bg-primary'
                : 'text-text-secondary hover:text-text-primary hover:bg-bg-hover'
              }`}
          >
            <Grid3X3 size={14} />
            Grid Slicer
          </button>
          <button
            onClick={() => setSliceMode('auto')}
            className={`flex items-center gap-2 px-4 py-2 rounded-md text-xs font-mono cursor-pointer transition-colors pointer-coarse:min-h-11
              ${sliceMode === 'auto'
                ? 'bg-accent-amber text-bg-primary'
                : 'text-text-secondary hover:text-text-primary hover:bg-bg-hover'
              }`}
          >
            <Scan size={14} />
            Auto-detect Sprites
          </button>
        </div>
      )}

      {/* Size alert — ONLY for Grid Slicer mode. Auto-detect works on the
          original image regardless of size, so the resize step is skipped
          when the user is in auto-detect mode. */}
      {uploaded && sliceMode === 'grid' && !sizeAcknowledged && (
        <FrameSizeResizer
          sourceDataUrl={uploaded.blobUrl}
          sourceWidth={uploaded.width}
          sourceHeight={uploaded.height}
          onAccept={handleResizeAccept}
          onKeepOriginal={handleKeepOriginal}
        />
      )}

      {/* Grid Slicer — shown after upload and size acknowledged */}
      {uploaded && sliceMode === 'grid' && sizeAcknowledged && (
        <div className="rounded-lg border border-border-default bg-bg-surface p-6 space-y-4">
          <SlicerConfig
            imageUrl={uploaded.blobUrl}
            imageWidth={uploaded.width}
            imageHeight={uploaded.height}
            initialFrameWidth={preferredFrameW}
            initialFrameHeight={preferredFrameH}
            onSlice={handleSlice}
          />
          {slicing && (
            <p className="mt-4 text-xs font-mono text-accent-amber animate-pulse">
              Slicing frames...
            </p>
          )}
        </div>
      )}

      {/* Auto-detect Sprites — shown directly, no resize required */}
      {uploaded && sliceMode === 'auto' && (
        <div className="rounded-lg border border-border-default bg-bg-surface p-6 space-y-4">
          <SpriteDetector
            imageUrl={uploaded.blobUrl}
            imageWidth={uploaded.width}
            imageHeight={uploaded.height}
            onExtract={handleAutoExtract}
          />
          {slicing && (
            <p className="mt-4 text-xs font-mono text-accent-amber animate-pulse">
              Extracting sprites...
            </p>
          )}
        </div>
      )}

      {/* Frame grid — shown after slicing */}
      {spriteSheet && (
        <div ref={frameGridCardRef} className="rounded-lg border border-border-default bg-bg-surface p-6">
          <FrameGrid frameDataUrls={frameDataUrls} onCommit={handleAlignCommit} knownBackground={knownBackground} />
        </div>
      )}

      {/* Align frames, shown after slicing */}
      {spriteSheet && (
        <div className="rounded-lg border border-border-default bg-bg-surface p-6">
          <AlignFramesPanel
            key={spriteSheet.id}
            sheet={spriteSheet}
            animations={animations}
            frameDataUrls={frameDataUrls}
            onCommit={handleAlignCommit}
            onRemoveBackground={handleShowBgBanner}
            scopeRequest={alignScopeRequest}
          />
        </div>
      )}

      {/* Animation panel — shown after slicing */}
      {spriteSheet && (
        <div className="rounded-lg border border-border-default bg-bg-surface p-6">
          <AnimationPanel frameDataUrls={frameDataUrls} />
        </div>
      )}

      {/* The sheet check, under the animation groups (build/sheet-check-plan.md). */}
      {spriteSheet && canContinue && (
        <div className="rounded-lg border border-border-default bg-bg-surface p-6">
          <SheetCheckPanel
            sheetId={spriteSheet.id}
            animations={animations}
            frameDataUrls={frameDataUrls}
            knownBackground={knownBackground}
            hints={currentSheetMetadata}
            generationStyle={generationStyle}
            onAlign={handleCheckAlign}
            onTool={handleCheckTool}
          />
        </div>
      )}

      {/* Continue / shortcut export buttons */}
      {spriteSheet && (
        <div className="flex flex-wrap justify-end items-center gap-3">
          <Button
            variant="secondary"
            size="lg"
            disabled={downloadingZip}
            onClick={handleDownloadAllFrames}
            aria-label="Download all sliced frames as a ZIP of transparent PNG files"
          >
            {downloadingZip ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                Preparing download...
              </>
            ) : (
              <>
                <Download size={16} />
                Download all frames (PNG ZIP)
              </>
            )}
          </Button>
          {!canContinue && (
            <p id="continue-reason" className="text-xs font-mono text-text-secondary">
              Add frames to an animation to preview it.
            </p>
          )}
          <Button
            size="lg"
            disabled={!canContinue}
            onClick={() => router.push('/preview')}
            aria-describedby={canContinue ? undefined : 'continue-reason'}
          >
            Continue to Preview
            <ArrowRight size={16} />
          </Button>
        </div>
      )}
    </div>
  );
}
