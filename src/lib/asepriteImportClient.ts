/**
 * Reads an Aseprite file in a Worker with a time limit (S2; AUDIT
 * 2026-12-20-116, H3; HQ -126). The page never reads the file itself: with
 * no Worker the answer is a plain refusal, and at the limit the Worker is
 * stopped. Every answer is checked before it is used. The Worker is made by
 * makeWorker, which tests replace.
 */

import { ASE_ERROR_WORDS, type AseErrorCode, type AseNote, type AseReadTag } from './asepriteReader';
import { ASE_IMPORT_TIMEOUT_MS, ASE_IMPORT_WORDS } from './asepriteImport';

export type AseImportError = AseErrorCode | 'timeout' | 'no-worker';
export interface AseImportSprite {
  width: number;
  height: number;
  frames: { durationMs: number; pixels: Uint8ClampedArray }[];
  tags: AseReadTag[];
  notes: AseNote[];
  /** The drawn layers' names, top first, when the file is flattened. */
  flattened: string[];
}
export type AseImportRead = { ok: true; sprite: AseImportSprite } | { ok: false; error: AseImportError; message: string };

/** The message for an error code: the reader's words, or the two the page adds. */
export function importErrorMessage(error: AseImportError): string {
  if (error === 'timeout') return ASE_IMPORT_WORDS.timeout;
  if (error === 'no-worker') return ASE_IMPORT_WORDS.noWorker;
  return ASE_ERROR_WORDS[error] ?? ASE_ERROR_WORDS['bad-chunk'];
}

/** What a Worker may hand back, checked: sizes, frames and their bytes. */
export function checkReply(data: unknown): AseImportRead {
  const fail = (error: AseImportError): AseImportRead => ({ ok: false, error, message: importErrorMessage(error) });
  if (!data || typeof data !== 'object') return fail('bad-chunk');
  const m = data as Record<string, unknown>;
  if (m.ok !== true) {
    const code = typeof m.error === 'string' && m.error in ASE_ERROR_WORDS ? (m.error as AseErrorCode) : 'bad-chunk';
    return fail(code);
  }
  const w = m.width, h = m.height;
  if (!Number.isInteger(w) || !Number.isInteger(h) || (w as number) < 1 || (h as number) < 1 || !Array.isArray(m.frames) || m.frames.length < 1) return fail('bad-chunk');
  const size = (w as number) * (h as number) * 4;
  const frames = (m.frames as { durationMs?: unknown; pixels?: unknown }[]).map((f) => f && f.pixels instanceof Uint8ClampedArray && f.pixels.length === size && typeof f.durationMs === 'number' && f.durationMs > 0 ? { durationMs: f.durationMs, pixels: f.pixels } : null);
  if (frames.some((f) => f === null)) return fail('bad-chunk');
  const n = frames.length;
  const tags = (Array.isArray(m.tags) ? m.tags : []).filter((t: AseReadTag) => t && typeof t.name === 'string' && Number.isInteger(t.from) && Number.isInteger(t.to) && t.from >= 0 && t.from <= t.to && t.to < n) as AseReadTag[];
  const notes = (Array.isArray(m.notes) ? m.notes : []).filter((x: AseNote) => x && typeof x.code === 'string' && Array.isArray(x.names)) as AseNote[];
  const flattened = (Array.isArray(m.flattened) ? m.flattened : []).filter((x: unknown) => typeof x === 'string') as string[];
  return { ok: true, sprite: { width: w as number, height: h as number, frames: frames as AseImportSprite['frames'], tags, notes, flattened } };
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
 * answer, with no-worker when none can start, with timeout at the limit
 * (the Worker is stopped), or with too-complex when the Worker fails, which
 * likely means it ran out of memory.
 */
export function readAsepriteInWorker(bytes: ArrayBuffer, opts: { timeoutMs?: number; makeWorker?: () => Worker | null } = {}): Promise<AseImportRead> {
  const worker = (opts.makeWorker ?? makeReaderWorker)();
  if (!worker) return Promise.resolve({ ok: false, error: 'no-worker', message: importErrorMessage('no-worker') });
  return new Promise((resolve) => {
    let done = false;
    const finish = (r: AseImportRead) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      worker.terminate();
      resolve(r);
    };
    const timer = setTimeout(() => finish({ ok: false, error: 'timeout', message: importErrorMessage('timeout') }), opts.timeoutMs ?? ASE_IMPORT_TIMEOUT_MS);
    worker.onmessage = (event: MessageEvent) => finish(checkReply(event.data));
    worker.onerror = () => finish({ ok: false, error: 'too-complex', message: importErrorMessage('too-complex') });
    worker.onmessageerror = () => finish({ ok: false, error: 'bad-chunk', message: importErrorMessage('bad-chunk') });
    try {
      worker.postMessage({ id: 1, bytes }, [bytes]);
    } catch {
      finish({ ok: false, error: 'no-worker', message: importErrorMessage('no-worker') });
    }
  });
}
