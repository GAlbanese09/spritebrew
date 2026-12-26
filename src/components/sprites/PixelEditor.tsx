'use client';

import { useState, useCallback } from 'react';
import { Dialog } from '@headlessui/react';
import { HotkeysProvider } from 'react-hotkeys-hook';
import PixelEditorBody, { type OnionSources } from './PixelEditorBody';

export type { OnionSources };
import { useEditorStore, selectIsDirty, selectHasPictureChanges } from './editorStore';
import { closeEditorDraft, discardEditorDraft } from './useEditorRecovery';
import { useEditorHistoryGuard } from './useEditorHistoryGuard';
import type { SpriteProjectSource } from '@/lib/spriteProject';
import type { EditorRefusalPlace } from '@/lib/editorConstants';
import type { EditorFrameSource, SavedEditorFrame } from '@/lib/editorFrames';
import { pixelsToPngDataUrl } from '@/lib/editorImage';
import { newDraftKey } from '@/lib/editorRecovery';
import { unsavedEditsText } from '@/lib/editorCopy';
import { SAVE_HIDDEN_LINE, someHidden } from '@/lib/editorLayers';
import type { EditorGroup } from '@/lib/sheetCheckView';

/**
 * Modal-mode wrapper around <PixelEditorBody>. Preserves the existing
 * 5-prop interface used by FrameGrid and CharacterAutoPrep. v2 Phase 1
 * splits the chrome (Dialog + nested confirm-discard) from the editor
 * body itself so the body can also mount inside the /editor route.
 */

interface PixelEditorProps {
  frameDataUrl: string;
  frameWidth: number;
  frameHeight: number;
  onSave: (newDataUrl: string) => void;
  onClose: () => void;
  /** Origin lineage forwarded to the SpriteProjectV1 document model
   *  (Wave 1b). Optional — omit when origin is unknown. */
  source?: SpriteProjectSource;
  /** Onion skin (W2): data URLs of the frames before and after this one in
   *  its animation, nearest first (null where a frame has no image). Only
   *  FrameGrid on /upload knows them today. */
  onion?: OnionSources;
  /** Picks the last sentence of a too-large refusal: 'card' from a result
   *  card, 'plain' where no way out exists (see PixelEditorBody). */
  refusalPlace: EditorRefusalPlace;
  /** ED-11: an animation's frames, opened together with `activeFrameId`
   *  showing; Save then hands every frame back through onSaveFrames. */
  frames?: EditorFrameSource[];
  activeFrameId?: string;
  onSaveFrames?: (frames: SavedEditorFrame[]) => void;
  /** ED-16: with `frames`, "Apply to a copy" writes a new animation with
   *  these images and durations and gives its name (null when it cannot). */
  onSaveCopy?: (copies: { dataUrl: string; durationMs: number }[]) => string | null;
  /** The sheet check: the group these frames are, from Upload & Slice. */
  checkGroup?: EditorGroup | null;
}

export default function PixelEditor({
  frameDataUrl,
  frameWidth,
  frameHeight,
  onSave,
  onClose,
  source,
  onion,
  refusalPlace,
  frames,
  activeFrameId,
  onSaveFrames,
  onSaveCopy,
  checkGroup,
}: PixelEditorProps) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  // Layers L1: the question's refusal line, and whether a layer is hidden.
  const [confirmLine, setConfirmLine] = useState<string | null>(null);
  const hiddenNote = useEditorStore((s) => someHidden(s.layers));
  // This session's own draft: its edits are saved under it as the user
  // works, so a reload or a crash loses nothing (BUILD 2026-10-29).
  const [draftKey] = useState(() => newDraftKey('modal'));
  // True while the confirm is open because of a Back.
  const [confirmFromBack, setConfirmFromBack] = useState(false);

  // A close the user chose: the draft is marked closed (Generate no longer
  // offers it; the Editor still lists it).
  const closeChosen = useCallback(() => {
    void closeEditorDraft(draftKey);
    onClose();
  }, [draftKey, onClose]);

  // Central close gating — every close path the body emits routes through
  // attemptDismiss so isDirty can short-circuit to the confirm dialog.
  const attemptDismiss = useCallback(() => {
    if (selectIsDirty(useEditorStore.getState())) {
      setConfirmLine(null);
      setConfirmOpen(true);
    } else {
      closeChosen();
    }
  }, [closeChosen]);

  // The browser's Back (an edge swipe on iOS) closes the modal instead of
  // leaving the page, and asks first when there are edits, as Close does.
  const { rearm } = useEditorHistoryGuard(true, () => {
    if (selectIsDirty(useEditorStore.getState())) {
      setConfirmFromBack(true);
      setConfirmLine(null);
      setConfirmOpen(true);
    } else {
      closeChosen();
    }
  });

  const keepEditing = useCallback(() => {
    setConfirmOpen(false);
    // The Back took the modal's history entry; put it back.
    if (confirmFromBack) rearm();
    setConfirmFromBack(false);
  }, [confirmFromBack, rearm]);

  // Save-and-close from the confirm dialog: serialize current store pixels
  // to a PNG dataURL, fire onSave, then onClose. Shares the pixelsToPngDataUrl
  // helper with PixelEditorBody so the recipe lives in one place.
  // Write only when the picture differs from the loaded image
  // (selectHasPictureChanges): a dirty-via-hasAttemptedEdit session (e.g. an
  // iOS-cancelled stroke) has byte-identical pixels, and pushing them
  // downstream falsely trips "Edited" state. Still close in that case.
  // Layers L1: one picture is written as the header's Save writes it, its
  // visible layers laid down (getShownPixels), never the layer drawn on
  // alone (AUDIT layers-l1 r1 HIGH-1).
  const saveAndCloseFromConfirm = useCallback(() => {
    // Layers L1: with every layer hidden there is nothing to save; the
    // question stays open and says so (DESIGN 2026-12-21-084).
    const held = useEditorStore.getState().saveHeld();
    if (held) { setConfirmLine(held); return; }
    setConfirmOpen(false);
    void closeEditorDraft(draftKey);
    const state = useEditorStore.getState();
    const shown = state.getShownPixels();
    if (shown && selectHasPictureChanges(state)) {
      if (frames && frames.length > 0 && onSaveFrames) {
        // ED-11: every frame, in its order, with its duration.
        onSaveFrames(state.getFramesForSave().map((f) => ({ id: f.id, durationMs: f.durationMs, changed: f.changed, dataUrl: pixelsToPngDataUrl(f.pixels, state.width, state.height) })));
      } else {
        onSave(pixelsToPngDataUrl(shown, state.width, state.height));
      }
    }
    onClose();
  }, [onSave, onClose, draftKey, frames, onSaveFrames]);

  return (
    // HotkeysProvider scopes the editor's brush-size / undo / redo hotkeys
    // to the 'editor' scope (Fix #3). Wrapping from outside guarantees the
    // provider's context is established BEFORE PixelEditorBody's useHotkeys
    // calls run on first render.
    <HotkeysProvider initiallyActiveScopes={['editor']}>
      <Dialog open onClose={attemptDismiss} className="relative z-[100]">
        <div className="fixed inset-0 bg-black/70" aria-hidden="true" />
        {/* Size the centering wrapper to the VISIBLE viewport, not the layout
            viewport. `fixed inset-0` is the layout viewport, which under
            viewport-fit: cover extends behind the iOS URL bar / chrome — so
            items-start pinned the panel to a top that sits behind the URL bar
            (landscape: header Save clipped; portrait: scroll to reach Save).
            top:var(--app-top) + height:var(--app-vh) (published by ViewportVars
            from visualViewport.offsetTop/height) anchor items-start to the
            visible top and land the bottombar at the visible bottom. On desktop
            --app-top is 0 and --app-vh is the full height, so md:items-center
            md:p-4 keeps the 90vh dialog centered exactly as before. */}
        <div
          className="fixed inset-x-0 flex items-start justify-center p-0 md:items-center md:p-4"
          style={{ top: 'var(--app-top, 0px)', height: 'var(--app-vh, 100dvh)' }}
        >
          <Dialog.Panel className="bg-bg-primary overflow-hidden overscroll-none shadow-2xl h-app-vh w-screen rounded-none border-0 md:h-[90vh] md:w-[min(1200px,95vw)] md:rounded-xl md:border md:border-border-default">
            <PixelEditorBody
              frameDataUrl={frameDataUrl}
              frameWidth={frameWidth}
              frameHeight={frameHeight}
              onSave={onSave}
              onDismiss={attemptDismiss}
              onSaveClose={onClose}
              layout="modal"
              refusalPlace={refusalPlace}
              source={source}
              draftKey={draftKey}
              onion={onion}
              frames={frames}
              activeFrameId={activeFrameId}
              onSaveFrames={onSaveFrames}
              onSaveCopy={onSaveCopy}
              checkGroup={checkGroup}
              leaving={confirmOpen}
            />
          </Dialog.Panel>
        </div>
      </Dialog>

      {/* Nested confirm-discard dialog. HeadlessUI handles nested dialogs:
          its Esc handler will close THIS dialog first (return to editor),
          not the outer one. */}
      <Dialog
        open={confirmOpen}
        onClose={keepEditing}
        className="relative z-[110]"
      >
        <div className="fixed inset-0 bg-black/60" aria-hidden="true" />
        <div className="fixed inset-0 flex items-center justify-center p-4">
          <Dialog.Panel className="bg-bg-primary border border-border-default rounded-xl shadow-2xl w-full max-w-md p-5 flex flex-col gap-4">
            <div>
              <Dialog.Title className="text-sm font-mono font-semibold text-text-primary">
                Unsaved changes
              </Dialog.Title>
              <p className="text-[13px] font-mono text-text-muted mt-1.5">
                {unsavedEditsText(source)}
              </p>
              {/* Layers L1 (DESIGN 2026-12-21-084): what Save leaves out, or
                  why it refused. In the page while empty, for screen readers. */}
              {hiddenNote && !confirmLine && <p className="text-[12px] font-mono text-text-muted mt-1.5">{SAVE_HIDDEN_LINE}</p>}
              <p role="status" aria-live="polite" className="text-[12px] font-mono text-amber-300 mt-1.5 empty:mt-0">{confirmLine ?? ''}</p>
            </div>
            {/* Tab order: Discard changes, Keep editing, Save and close. From
                640 px they sit in one row, right-aligned, the primary last;
                under 640 px they are full width and stacked the other way
                up, Save and close first. The panel is wide enough (max-w-md)
                for the row, and no label wraps. Each is 44 px tall on touch at
                every width. Discard is the quiet one. Escape and the backdrop
                mean Keep editing (onClose above). Focus starts on Save and
                close with a mouse or keyboard; on touch Headless UI gives the
                dialog itself the focus, so no control is focused. */}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
              <button
                onClick={() => {
                  setConfirmOpen(false);
                  void discardEditorDraft(draftKey);
                  onClose();
                }}
                className="px-3 py-1.5 min-h-11 sm:min-h-0 sm:pointer-coarse:min-h-11 rounded text-xs font-mono whitespace-nowrap cursor-pointer
                  border border-transparent text-red-400 hover:text-red-300 hover:bg-red-500/10"
              >
                Discard changes
              </button>
              <button
                onClick={keepEditing}
                className="px-3 py-1.5 min-h-11 sm:min-h-0 sm:pointer-coarse:min-h-11 rounded text-xs font-mono whitespace-nowrap cursor-pointer
                  bg-bg-elevated text-text-secondary hover:bg-bg-hover border border-border-subtle"
              >
                Keep editing
              </button>
              <button
                autoFocus
                onClick={saveAndCloseFromConfirm}
                className="px-3 py-1.5 min-h-11 sm:min-h-0 sm:pointer-coarse:min-h-11 rounded text-xs font-mono whitespace-nowrap cursor-pointer
                  border border-transparent bg-accent-amber text-bg-primary hover:bg-accent-amber-strong"
              >
                Save and close
              </button>
            </div>
          </Dialog.Panel>
        </div>
      </Dialog>
    </HotkeysProvider>
  );
}
