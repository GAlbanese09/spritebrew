/**
 * The Aseprite import's steps on Upload & Slice, apart from the page so they
 * can be tested (S2; AUDIT 2026-12-21-010, L3, L5 and L8). A later file or
 * action wins: the read is stopped as soon as something newer happens, and
 * a result that lands late is dropped. Nothing replaces what is loaded or
 * saved before the page's confirm says so; a cancel gives the sheet's URL
 * back.
 */

import { ASE_IMPORT_WORDS, planImport } from './asepriteImport';
import type { AseImportRead, AseImportSprite } from './asepriteImportClient';
import type { ImportPlan } from './asepriteImport';
import type { SheetSessionState } from './sheetSession';
import { ASE_ERROR_WORDS } from './asepriteWords';

export interface ImportFlowDeps<T> {
  /** Takes ownership for this import (the page bumps, then captures). */
  begin: () => T;
  isCurrent: (token: T) => boolean;
  /** A late result was dropped. */
  onStale: () => void;
  bytesOf: (file: File) => Promise<ArrayBuffer>;
  read: (bytes: ArrayBuffer, signal: AbortSignal) => Promise<AseImportRead>;
  build: (sprite: AseImportSprite, plan: ImportPlan, fileName: string) => Promise<SheetSessionState>;
  /** The page's confirm: run now, or ask first where groups or a saved sheet would be lost. */
  confirm: (run: () => void, cancel: () => void) => void;
  apply: (session: SheetSessionState, notice: string[]) => void;
  revoke: (url: string) => void;
  /** How often to look for something newer while the Worker reads. */
  watchMs?: number;
}

/** Runs one import; resolves with words for the zone to show, or null. */
export async function runAsepriteImport<T>(file: File, dropNote: string | null, deps: ImportFlowDeps<T>): Promise<string | null> {
  const token = deps.begin();
  const stop = new AbortController();
  const watch = setInterval(() => {
    if (!deps.isCurrent(token)) stop.abort();
  }, deps.watchMs ?? 200);
  try {
    let bytes: ArrayBuffer;
    try {
      bytes = await deps.bytesOf(file);
    } catch {
      return deps.isCurrent(token) ? ASE_IMPORT_WORDS.readFailed : null;
    }
    const read = await deps.read(bytes, stop.signal);
    if (!deps.isCurrent(token)) {
      deps.onStale();
      return null;
    }
    if (!read.ok) return read.error === 'aborted' ? null : read.message;
    const plan = planImport(read.sprite);
    if (!plan) return ASE_ERROR_WORDS['too-much-data'];
    let session: SheetSessionState;
    try {
      session = await deps.build(read.sprite, plan, file.name);
    } catch {
      return ASE_IMPORT_WORDS.readFailed;
    }
    const url = session.spriteSheet?.sourceImage ?? '';
    if (!deps.isCurrent(token)) {
      deps.revoke(url);
      deps.onStale();
      return null;
    }
    const notice = dropNote ? [dropNote, ...plan.notice] : plan.notice;
    deps.confirm(
      () => deps.apply(session, notice),
      () => deps.revoke(url),
    );
    return null;
  } finally {
    clearInterval(watch);
  }
}
