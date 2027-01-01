'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSpriteStore } from '@/stores/spriteStore';
import {
  clearSheetSession,
  hasSheetSession,
  isSheetSessionSaving,
  loadSheetSession,
  saveSheetSession,
  sameSheetSession,
  sheetLeaveLosesWork,
  type SheetSessionState,
} from '@/lib/sheetSession';
import { onSheetSessionChangedElsewhere, signalSheetSessionChanged } from '@/lib/sheetSessionSignal';
import type { SpriteSheet } from '@/lib/types';
import { isSampleSheet } from '@/lib/sampleSheet';

/** Same cadence as the editor's recovery controller (useEditorRecovery). */
const DEBOUNCE_MS = 1000;
const MAX_WAIT_MS = 10000;

// One autosave for the whole app, shared by every Sheet Tools page that is
// mounted. Module scope because the sprite store it watches is module scope
// too, and moving between /upload, /preview and /export must not drop a
// pending save.
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let maxWaitTimer: ReturnType<typeof setTimeout> | null = null;
let saving = false;
let resaveQueued = false;
let mounts = 0;
let stopAutosave: (() => void) | null = null;
/** What the device holds now, by reference, so an unchanged store is not
 *  saved again (including right after a restore). */
let lastSaved: SheetSessionState | null = null;
/** A sheet the user threw away; never saved again, even by a save that was
 *  already scheduled when they did. */
let forgottenSheet: SpriteSheet | null = null;
let listeningElsewhere = false;
/** Another tab saved or cleared the session since this tab's own save, or
 *  the page came back from the back-forward cache: the record this tab saved
 *  may be gone. Only the leave guard reads it; the autosave still compares
 *  with lastSaved, so hearing never makes this tab save. */
let changedElsewhere = false;

/**
 * From the first Sheet Tools mount to the end of the page: when another tab
 * saves or clears the session, or the page is restored by Back or Forward
 * (it missed any message sent meanwhile), the leave guard asks while a sheet
 * is held. Hearing it never saves, loads or clears anything.
 */
function listenElsewhere() {
  if (listeningElsewhere) return;
  listeningElsewhere = true;
  onSheetSessionChangedElsewhere(() => {
    changedElsewhere = true;
  });
  if (typeof window !== 'undefined') {
    window.addEventListener('pageshow', (e: PageTransitionEvent) => {
      if (e.persisted) changedElsewhere = true;
    });
  }
}

function snapshot(): SheetSessionState | null {
  const s = useSpriteStore.getState();
  if (!s.spriteSheet || s.spriteSheet === forgottenSheet) return null;
  // "Try with a sample" is never saved: the person's own saved sheet stays
  // (SB-12).
  if (isSampleSheet(s.spriteSheet)) return null;
  return {
    spriteSheet: s.spriteSheet,
    animations: s.animations,
    frameDataUrls: s.frameDataUrls,
    currentSheetMetadata: s.currentSheetMetadata,
    generationStyle: s.generationStyle,
    sheetAi: s.sheetAi,
    sheetEdited: s.sheetEdited,
  };
}

/**
 * For the leave guard: true while the latest change is not yet saved on this
 * device, or saving has turned itself off. lastSaved moves only once a save
 * has landed (doSave) or a Restore put the saved session back (restore), so
 * a Restore with nothing changed, or a reload after the save, is not at risk.
 * After another tab's save or clear (listenElsewhere) it is true while a
 * sheet is held, until this tab's own save lands.
 */
export function sheetLeaveLosesWorkNow(): boolean {
  const current = snapshot();
  if (changedElsewhere && current) return true;
  return sheetLeaveLosesWork({ current, lastSaved, savingOn: isSheetSessionSaving() });
}

function clearTimers() {
  if (debounceTimer) { clearTimeout(debounceTimer); debounceTimer = null; }
  if (maxWaitTimer) { clearTimeout(maxWaitTimer); maxWaitTimer = null; }
}

async function doSave() {
  if (saving) { resaveQueued = true; return; }
  const snap = snapshot();
  if (!snap || sameSheetSession(snap, lastSaved)) return;
  saving = true;
  try {
    // Never throws; a failure turns saving off for the page session.
    await saveSheetSession(snap);
    lastSaved = snap;
    if (isSheetSessionSaving()) {
      changedElsewhere = false;
      signalSheetSessionChanged();
    }
  } finally {
    saving = false;
    if (resaveQueued) { resaveQueued = false; scheduleSave(); }
  }
}

function scheduleSave() {
  if (!isSheetSessionSaving()) return;
  const snap = snapshot();
  if (!snap || sameSheetSession(snap, lastSaved)) return;
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => { clearTimers(); void doSave(); }, DEBOUNCE_MS);
  if (!maxWaitTimer) {
    maxWaitTimer = setTimeout(() => { clearTimers(); void doSave(); }, MAX_WAIT_MS);
  }
}

function flush() {
  if (!debounceTimer && !maxWaitTimer) return;
  clearTimers();
  void doSave();
}

function startAutosave(): () => void {
  const unsub = useSpriteStore.subscribe((s, prev) => {
    if (
      s.spriteSheet !== prev.spriteSheet ||
      s.animations !== prev.animations ||
      s.frameDataUrls !== prev.frameDataUrls ||
      s.currentSheetMetadata !== prev.currentSheetMetadata ||
      s.generationStyle !== prev.generationStyle ||
      s.sheetAi !== prev.sheetAi ||
      s.sheetEdited !== prev.sheetEdited
    ) {
      scheduleSave();
    }
  });
  const onVisibility = () => { if (document.visibilityState === 'hidden') flush(); };
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', flush);
  scheduleSave();
  return () => {
    unsub();
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pagehide', flush);
    flush();
  };
}

/** Writes any pending save now, before the sheet in the store is replaced
 *  by one that is not saved (the sample). */
export async function flushSheetSessionNow(): Promise<void> {
  clearTimers();
  await doSave();
}

/**
 * The user threw away the sheet in the store (Replace sheet, or Continue on
 * PR 6's "This clears your frames and groups" confirm): delete the saved
 * session too. No-op when the store holds no sheet, so a saved session the
 * user has not been offered yet is never deleted behind their back. No-op
 * for the sample too: it is never saved, so the saved session is still the
 * person's own sheet (SB-12; AUDIT 2026-12-01-115 H1).
 */
export function forgetSheetSession(): void {
  const sheet = useSpriteStore.getState().spriteSheet;
  if (!sheet || isSampleSheet(sheet)) return;
  forgottenSheet = sheet;
  lastSaved = null;
  changedElsewhere = false;
  clearTimers();
  void clearSheetSession().then(signalSheetSessionChanged);
}

/**
 * Sheet Tools session on this device, for /upload, /preview and /export.
 * Autosaves the sheet, frames and groups while the page is mounted, and
 * offers the saved session back when the page opens with an empty store.
 */
export function useSheetSession() {
  const hasSheet = useSpriteStore((s) => s.spriteSheet !== null);
  const [saved, setSaved] = useState(false);
  const [restoring, setRestoring] = useState(false);

  useEffect(() => {
    listenElsewhere();
    if (mounts++ === 0) stopAutosave = startAutosave();
    return () => {
      if (--mounts === 0 && stopAutosave) {
        stopAutosave();
        stopAutosave = null;
      }
    };
  }, []);

  // Offer only when the page opens with nothing in the store. Once the store
  // holds a sheet again, the saved one is either restored or about to be
  // overwritten, so the offer goes for the rest of this visit. The sample
  // only hides it: it is never saved, so once it is gone the person's own
  // sheet is offered again (SB-12).
  useEffect(() => {
    if (useSpriteStore.getState().spriteSheet) return;
    let cancelled = false;
    void hasSheetSession().then((yes) => {
      if (!cancelled && yes && !useSpriteStore.getState().spriteSheet) setSaved(true);
    });
    const unsub = useSpriteStore.subscribe((s) => {
      if (s.spriteSheet && !isSampleSheet(s.spriteSheet)) setSaved(false);
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, []);

  /** Puts the saved session back in the store. False when there was nothing
   *  usable to restore, the store got a sheet in the meantime, or
   *  `stillCurrent` (checked once the session has loaded) says the page did
   *  something newer while it loaded. */
  const restore = useCallback(async (stillCurrent?: () => boolean): Promise<boolean> => {
    setRestoring(true);
    // The store holds no sheet here, and the record about to be read is the
    // saved one: a message heard while it loads sets the flag again.
    changedElsewhere = false;
    try {
      const session = await loadSheetSession();
      // loadSheetSession deletes a record it cannot read: tell the other tabs.
      if (!session) signalSheetSessionChanged();
      if (!session || useSpriteStore.getState().spriteSheet) {
        if (session) URL.revokeObjectURL(session.spriteSheet.sourceImage);
        setSaved(false);
        return false;
      }
      if (stillCurrent && !stillCurrent()) {
        // Stale: drop it. The offer stays while the store has no sheet.
        URL.revokeObjectURL(session.spriteSheet.sourceImage);
        return false;
      }
      lastSaved = session;
      useSpriteStore.getState().restoreSheetSession(session);
      setSaved(false);
      return true;
    } finally {
      setRestoring(false);
    }
  }, []);

  const discard = useCallback(() => {
    setSaved(false);
    changedElsewhere = false;
    void clearSheetSession().then(signalSheetSessionChanged);
  }, []);

  return { offerRestore: saved && !hasSheet, restoring, restore, discard };
}
