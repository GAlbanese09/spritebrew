/**
 * editorRecovery — types and contracts.
 *
 * Stage 1 of editor crash-recovery auto-save. The interface here is the seam
 * a future remote (R2-backed) adapter plugs into without code changes in the
 * editor; the IndexedDB-backed IndexedDbDraftStore is the only concrete
 * implementation today.
 *
 * Pure types — no DOM, no IndexedDB. Safe to import from anywhere.
 */

import type { SpriteProject } from '@/lib/spriteProject';

/**
 * Why a save was triggered. Stage 2 wiring uses this to differentiate
 * debounced edit saves from idle/lifecycle/explicit ones. 'restore' is
 * reserved for when a successful restore re-arms the controller.
 */
export type SaveReason = 'edit' | 'idle' | 'lifecycle' | 'explicit' | 'restore';

/**
 * Manifest envelope persisted in the `manifests` object store. Carries the
 * project document (envelope only — frame pixels live in the payload Blob)
 * plus integrity metadata for the current payload AND a one-deep previous
 * payload kept as the corruption fallback (two-phase safety net).
 *
 * Stable on-disk shape — bump manifestVersion if a breaking change ever lands.
 */
export interface RecoveryManifestV1 {
  manifestSchema: 'spritebrew.recovery.manifest';
  manifestVersion: 1;
  draftId: string;
  projectKey: string;
  createdAt: number;
  updatedAt: number;
  appVersion: string;
  // Project envelope only — pixel bytes live in the payload, never here.
  project: SpriteProject;
  // Current payload.
  payloadKey: string;
  payloadBytes: number;
  payloadSha256: string;
  compression: 'gzip' | 'none';
  // Previous payload, kept as a corruption fallback (the two-phase safety net).
  previousPayloadKey?: string;
  previousPayloadSha256?: string;
  previousCompression?: 'gzip' | 'none';
  // Lets the restore banner render without unpacking the payload.
  summary: { width: number; height: number; frameCount: number };
  /** The account that made the draft (its Clerk user id), or null when no one
   *  was signed in. Drafts are offered only to their owner, so a shared
   *  browser never shows one account's work to another. Absent on drafts
   *  saved before owners were recorded; those are offered on the Editor only,
   *  as before (BUILD 2026-10-29). */
  owner?: string | null;
  /** The editor surface that saved it: the modal over another page, or the
   *  full-page editor. */
  surface?: 'modal' | 'page';
  /** Set when the session ended the way the user chose (Save, Back, or a
   *  confirmed Leave). Absent while the session is open, and after a reload
   *  or a crash, which is when Generate offers it. A later save clears it. */
  closedAt?: number;
  /** ED-11 (spec section 2, "Drafts"): a draft of several frames keeps one
   *  record per frame, in the project's frame order (Layers L1: one per
   *  cel, in celIds(project) order, `frameId` holding the cel's id); the first is also the
   *  payload above, so a reader that knows only the payload still gets frame
   *  0. A frame that did not change since the last save keeps its record.
   *  Absent on a one-frame draft, which is saved exactly as before. */
  frameRecords?: FrameRecord[];
  /** The save before's frame records: a damaged frame record falls back to
   *  the same frame's record here, as the payload falls back to the
   *  previous payload. */
  previousFrameRecords?: FrameRecord[];
}

/** One frame's record in the `payloads` store. */
export interface FrameRecord {
  frameId: string;
  key: string;
  sha256: string;
  compression: 'gzip' | 'none';
  /** The record's stored size. */
  bytes: number;
}

export interface SaveDraftInput {
  projectKey: string;
  project: SpriteProject;   // from editorStore.toProject()
  bytes: Uint8ClampedArray;   // from editorStore.getFramePixels(frameId)
  /** Every frame's bytes in the project's frame order, when it has more than
   *  one (frames[0].bytes is `bytes`). A buffer handed over here must never
   *  change afterwards (the editor copies its active frame): the store keeps
   *  the record it wrote for a buffer and reuses it while that record is
   *  stored, so an unchanged frame is not packed and written again. */
  frames?: readonly { id: string; bytes: Uint8ClampedArray }[];
  reason: SaveReason;
  /** See RecoveryManifestV1.owner. Omitted: the draft keeps the owner it has. */
  owner?: string | null;
  surface?: 'modal' | 'page';
}

export interface RecoveryCandidate { manifest: RecoveryManifestV1; }
/** `frames`: every frame's bytes in the project's frame order, for a draft
 *  of several frames (frames[0] is `bytes`). */
export interface LoadedDraft { project: SpriteProject; bytes: Uint8ClampedArray; frames?: Uint8ClampedArray[]; }

/**
 * The persistence seam. Stage 2 (the controller) depends on this interface,
 * not on IndexedDbDraftStore — so the remote (R2) adapter in Wave 3 is a
 * pure additive: implement EditorDraftStore, swap the controller's instance.
 */
export interface EditorDraftStore {
  saveDraft(input: SaveDraftInput): Promise<RecoveryCandidate>;
  loadDraft(draftId: string): Promise<LoadedDraft>;
  getLatest(projectKey: string): Promise<RecoveryCandidate | null>;
  listDrafts(): Promise<RecoveryCandidate[]>;
  deleteDraft(draftId: string): Promise<void>;
  /** Marks a draft's session as ended by the user's choice (closedAt). */
  markClosed(draftId: string): Promise<void>;
  /** Keeps at most `keep` drafts (counting `protectDraftId`, which is always
   *  kept) and deletes the rest with their payloads, in the order of
   *  drafts.ts draftsToPrune: closed and older-format drafts first, the
   *  work a crash left behind last. */
  prune(keep: number, protectDraftId?: string): Promise<void>;
  cleanup(): Promise<void>;
}

// ── Typed errors ────────────────────────────────────────────────────────────
//
// Each carries a distinct `name` so callers can `switch (err.name)` rather
// than parsing messages. instanceof checks also work — these extend Error.

/** Thrown when a save fails because the browser refuses to allocate more
 *  storage even after a cleanup pass. The controller should surface this to
 *  the user (the recovery banner becomes "storage full, please save"). */
export class RecoveryQuotaError extends Error {
  constructor(message = 'IndexedDB quota exceeded; recovery save failed.') {
    super(message);
    this.name = 'RecoveryQuotaError';
  }
}

/** Thrown when a load can't be served from either the current OR the previous
 *  payload (missing keys or SHA-256 mismatches). Restoration must fail loud
 *  rather than silently load garbage. */
export class RecoveryCorruptError extends Error {
  constructor(message = 'Recovery draft is corrupt; payload integrity check failed.') {
    super(message);
    this.name = 'RecoveryCorruptError';
  }
}

/** Thrown from isRecoveryAvailable / probe paths when IndexedDB itself can't
 *  be opened or written to — private browsing, locked-down webviews, or a
 *  storage-disabled iframe. Recovery is silently disabled in these contexts. */
export class RecoveryUnavailableError extends Error {
  constructor(message = 'IndexedDB recovery storage is unavailable in this context.') {
    super(message);
    this.name = 'RecoveryUnavailableError';
  }
}
