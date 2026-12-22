/**
 * Reads an Aseprite file in a Worker with a time limit (S2; AUDIT
 * 2026-12-20-116, H3; HQ -126). The page never reads the file itself: with
 * no Worker the answer is a plain refusal, and at the limit the Worker is
 * stopped. The Worker also lays the frames out and encodes the sheet and
 * each frame, so the page's work after it answers stays small (AUDIT
 * 2026-12-21-010, M1). Every answer is checked before it is used (L1). The
 * Worker is made by makeWorker, which tests replace.
 */

import type { AseNote, AseReadTag } from './asepriteReader';
import { ASE_ERROR_WORDS, type AseErrorCode } from './asepriteWords';
import { ASE_IMPORT_SHEET_PIXELS, ASE_IMPORT_TIMEOUT_MS, ASE_IMPORT_WORDS } from './asepriteImport';

/** The reader's codes, and the page's own: the limit, no Worker, a Worker
 *  that never started, a read that failed unexpectedly, and a read the page
 *  stopped because something newer happened (never shown). */
export type AseImportError = AseErrorCode | 'timeout' | 'no-worker' | 'no-start' | 'read-failed' | 'aborted';

/** What the page gets: the plan's inputs, the sheet as a PNG, and a data
 *  URL per frame, in file order. */
export interface AseImportSprite {
  width: number;
  height: number;
  frames: { durationMs: number }[];
  tags: AseReadTag[];
  notes: AseNote[];
  /** The drawn layers' names, top first, when the file is flattened. */
  flattened: string[];
  /** The frames laid out by the plan, as a PNG. */
  sheet: Blob;
  /** Each frame as a PNG data URL. */
  frameUrls: string[];
  /** The file's own palette, '#rrggbb' in its order; empty when it has none
   *  (project palette, slice P3). */
  palette: string[];
}
export type AseImportRead = { ok: true; sprite: AseImportSprite } | { ok: false; error: AseImportError; message: string };

/** Caps on an answer, the reader's own (AUDIT -010, L1). */
const MAX_FRAMES = 256;
const MAX_SIDE = 1024;
const MAX_TAGS = 256;
const MAX_NAMES = 256;
const NOTE_CODES = new Set(['hidden-left-out', 'reference-left-out', 'blend-as-normal', 'tags-left-out']);
const TAG_DIRECTIONS = new Set(['forward', 'reverse', 'pingpong', 'pingpong_reverse']);
const PNG_URL = 'data:image/png;base64,';
const HEX_COLOR = /^#[0-9a-f]{6}$/;

/** The message for an error code: the reader's words, or the page's own. */
export function importErrorMessage(error: AseImportError): string {
  if (error === 'timeout') return ASE_IMPORT_WORDS.timeout;
  if (error === 'no-worker') return ASE_IMPORT_WORDS.noWorker;
  if (error === 'no-start') return ASE_IMPORT_WORDS.noStart;
  if (error === 'read-failed') return ASE_IMPORT_WORDS.readFailed;
  if (error === 'aborted') return '';
  return Object.hasOwn(ASE_ERROR_WORDS, error) ? ASE_ERROR_WORDS[error] : ASE_ERROR_WORDS['bad-chunk'];
}

const isNameList = (v: unknown): v is string[] =>
  Array.isArray(v) && v.length <= MAX_NAMES && Array.from({ length: v.length }, (_, i) => v[i]).every((x) => typeof x === 'string');

/** The Worker's answer, checked: anything malformed is bad-chunk. */
export function checkReply(data: unknown): AseImportRead {
  const fail = (error: AseImportError): AseImportRead => ({ ok: false, error, message: importErrorMessage(error) });
  if (!data || typeof data !== 'object') return fail('bad-chunk');
  const m = data as Record<string, unknown>;
  if (m.ok !== true) {
    const e = m.error;
    if (e === 'no-worker' || e === 'read-failed') return fail(e);
    return fail(typeof e === 'string' && Object.hasOwn(ASE_ERROR_WORDS, e) ? (e as AseErrorCode) : 'bad-chunk');
  }
  const w = m.width, h = m.height;
  if (!Number.isInteger(w) || !Number.isInteger(h) || (w as number) < 1 || (h as number) < 1 || (w as number) > MAX_SIDE || (h as number) > MAX_SIDE) return fail('bad-chunk');
  const d = m.durations, u = m.frames;
  if (!Array.isArray(d) || !Array.isArray(u) || d.length < 1 || d.length > MAX_FRAMES || u.length !== d.length) return fail('bad-chunk');
  const n = d.length;
  if (n * (w as number) * (h as number) > ASE_IMPORT_SHEET_PIXELS) return fail('too-much-data');
  const frames: { durationMs: number }[] = [];
  const frameUrls: string[] = [];
  // By index, so a hole in either array fails too.
  for (let i = 0; i < n; i++) {
    const ms = d[i], url = u[i];
    if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return fail('bad-chunk');
    if (typeof url !== 'string' || !url.startsWith(PNG_URL)) return fail('bad-chunk');
    frames.push({ durationMs: ms });
    frameUrls.push(url);
  }
  if (!(m.sheet instanceof Blob) || m.sheet.size < 1) return fail('bad-chunk');
  const rawTags = m.tags ?? [], rawNotes = m.notes ?? [], rawFlat = m.flattened ?? [];
  if (!Array.isArray(rawTags) || rawTags.length > MAX_TAGS || !Array.isArray(rawNotes) || rawNotes.length > NOTE_CODES.size || !isNameList(rawFlat)) return fail('bad-chunk');
  const tags: AseReadTag[] = [];
  for (let i = 0; i < rawTags.length; i++) {
    const t = rawTags[i] as Partial<AseReadTag> | undefined;
    if (!t || typeof t.name !== 'string' || !Number.isInteger(t.from) || !Number.isInteger(t.to) || !TAG_DIRECTIONS.has(t.direction as string) || !Number.isInteger(t.repeat)) return fail('bad-chunk');
    // Tags past the frames are dropped, as the reader drops them.
    if ((t.from as number) < 0 || (t.from as number) > (t.to as number) || (t.to as number) >= n) continue;
    tags.push({ name: t.name, from: t.from as number, to: t.to as number, direction: t.direction as AseReadTag['direction'], repeat: t.repeat as number });
  }
  const notes: AseNote[] = [];
  for (let i = 0; i < rawNotes.length; i++) {
    const x = rawNotes[i] as Partial<AseNote> | undefined;
    if (!x || typeof x.code !== 'string' || !NOTE_CODES.has(x.code) || !isNameList(x.names)) return fail('bad-chunk');
    notes.push({ code: x.code, names: [...x.names] });
  }
  const rawPalette = m.palette ?? [];
  if (!Array.isArray(rawPalette) || rawPalette.length > 256) return fail('bad-chunk');
  const palette: string[] = [];
  for (let i = 0; i < rawPalette.length; i++) {
    const c = rawPalette[i];
    if (typeof c !== 'string' || !HEX_COLOR.test(c)) return fail('bad-chunk');
    palette.push(c);
  }
  return { ok: true, sprite: { width: w as number, height: h as number, frames, tags, notes, flattened: [...rawFlat], sheet: m.sheet, frameUrls, palette } };
}

/** The app's Worker for the reader, or null where the browser has none. */
export function makeReaderWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  try {
    return new Worker(new URL('./asepriteImport.worker.ts', import.meta.url));
  } catch {
    return null;
  }
}

/**
 * Reads the file's bytes in a Worker. Resolves once: with the checked
 * answer; with no-worker when none can be made; with no-start when the
 * Worker fails before it says it is ready (a script that did not load);
 * with timeout at the limit; with too-complex when it fails after that,
 * which likely means it ran out of memory; or with aborted when the
 * signal fires. The Worker is stopped every time.
 */
export function readAsepriteInWorker(
  bytes: ArrayBuffer,
  opts: { timeoutMs?: number; makeWorker?: () => Worker | null; signal?: AbortSignal } = {},
): Promise<AseImportRead> {
  const failed = (error: AseImportError): AseImportRead => ({ ok: false, error, message: importErrorMessage(error) });
  if (opts.signal?.aborted) return Promise.resolve(failed('aborted'));
  const worker = (opts.makeWorker ?? makeReaderWorker)();
  if (!worker) return Promise.resolve(failed('no-worker'));
  return new Promise((resolve) => {
    let done = false;
    let ready = false;
    const finish = (r: AseImportRead) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onAbort);
      worker.terminate();
      resolve(r);
    };
    const onAbort = () => finish(failed('aborted'));
    const timer = setTimeout(() => finish(failed('timeout')), opts.timeoutMs ?? ASE_IMPORT_TIMEOUT_MS);
    opts.signal?.addEventListener('abort', onAbort);
    worker.onmessage = (event: MessageEvent) => {
      const data = event.data as { ready?: unknown; id?: unknown } | null;
      if (data && typeof data === 'object' && data.ready === true && data.id === undefined) {
        ready = true;
        return;
      }
      finish(checkReply(event.data));
    };
    worker.onerror = () => finish(failed(ready ? 'too-complex' : 'no-start'));
    worker.onmessageerror = () => finish(failed('bad-chunk'));
    try {
      worker.postMessage({ id: 1, bytes }, [bytes]);
    } catch {
      finish(failed('no-worker'));
    }
  });
}
