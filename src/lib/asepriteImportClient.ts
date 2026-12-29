/**
 * Reads an Aseprite file in a Worker with a time limit (S2; AUDIT
 * 2026-12-20-116, H3; HQ -126). The page never reads the file itself: with
 * no Worker the answer is a plain refusal, and at the limit the Worker is
 * stopped. The Worker also lays the frames out and encodes the sheet and
 * each frame, so the page's work after it answers stays small (AUDIT
 * 2026-12-21-010, M1). Every answer is checked before it is used (L1). The
 * Worker is made by makeWorker, which tests replace.
 *
 * Layers L4: readAsepriteLayersInWorker is the editor's open, the same
 * Worker with the same limit, answering with every layer's cels; its answer
 * is checked as closely (checkLayersReply), sizes before anything else.
 */

import type { AseNote, AseReadTag } from './asepriteReader';
import { ASE_ERROR_WORDS, ASE_LAYERS_WORDS, NOTE_KINDS, type AseErrorCode, type AseNoteKind } from './asepriteWords';
import { ASE_IMPORT_SHEET_PIXELS, ASE_IMPORT_TIMEOUT_MS, ASE_IMPORT_WORDS } from './asepriteImport';
import type { OpenedSprite } from './asepriteLayers';
import { cleanLayerName, layersFit } from './editorLayers';
import { SPRITE_LAYER_ROLES, type SpriteLayerRole } from './spriteProject';

/** The reader's codes, and the page's own: the limit, no Worker, a Worker
 *  that never started, a read that failed unexpectedly, and a read the page
 *  stopped because something newer happened (never shown). */
export type AseImportError = AseErrorCode | 'timeout' | 'no-worker' | 'no-start' | 'read-failed' | 'aborted' | 'layers-dont-fit';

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
  if (error === 'layers-dont-fit') return ASE_LAYERS_WORDS.tooManyLayers;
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
  return runReader(bytes, {}, checkReply, opts);
}

/** Layers L4: what the editor gets, the file opened with its layers. */
export type AseLayersRead = { ok: true; sprite: OpenedSprite } | { ok: false; error: AseImportError; message: string };

/** The editor's open, in the same Worker with the same limit and the same
 *  answers on failure as readAsepriteInWorker (Layers L4). `fileName`
 *  names the file in the notice's title. */
export function readAsepriteLayersInWorker(
  bytes: ArrayBuffer,
  fileName: string,
  opts: { timeoutMs?: number; makeWorker?: () => Worker | null; signal?: AbortSignal } = {},
): Promise<AseLayersRead> {
  return runReader(bytes, { layers: true }, (data) => checkLayersReply(data, fileName), opts);
}

function runReader<T>(
  bytes: ArrayBuffer,
  ask: Record<string, unknown>,
  check: (data: unknown) => T,
  opts: { timeoutMs?: number; makeWorker?: () => Worker | null; signal?: AbortSignal },
): Promise<T | { ok: false; error: AseImportError; message: string }> {
  type Failed = { ok: false; error: AseImportError; message: string };
  const failed = (error: AseImportError): Failed => ({ ok: false, error, message: importErrorMessage(error) });
  if (opts.signal?.aborted) return Promise.resolve(failed('aborted'));
  const worker = (opts.makeWorker ?? makeReaderWorker)();
  if (!worker) return Promise.resolve(failed('no-worker'));
  return new Promise((resolve) => {
    let done = false;
    let ready = false;
    const finish = (r: T | Failed) => {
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
      finish(check(event.data));
    };
    worker.onerror = () => finish(failed(ready ? 'too-complex' : 'no-start'));
    worker.onmessageerror = () => finish(failed('bad-chunk'));
    try {
      worker.postMessage({ id: 1, bytes, ...ask }, [bytes]);
    } catch {
      finish(failed('no-worker'));
    }
  });
}

/** Caps on a layered answer: the reader's own layer cap. */
const MAX_LAYERS = 256;
const MAX_LINES = 64;
const ROLES = new Set<string>(SPRITE_LAYER_ROLES);
const isCel = (v: unknown, size: number): v is Uint8ClampedArray => v instanceof Uint8ClampedArray && v.length === size;
const isPlace = (v: unknown) => Number.isInteger(v) && Math.abs(v as number) <= 0x10000;

/**
 * The Worker's layered answer, checked (Layers L4): the sizes first, then
 * every layer, every cel, the tags and the lines, by index, so a hole
 * fails too. Anything malformed is bad-chunk; layers that do not fit the
 * editor's memory are layers-dont-fit, as the Worker would have said.
 */
export function checkLayersReply(data: unknown, fileName: string): AseLayersRead {
  const fail = (error: AseImportError): AseLayersRead => ({ ok: false, error, message: importErrorMessage(error) });
  if (!data || typeof data !== 'object') return fail('bad-chunk');
  const m = data as Record<string, unknown>;
  if (m.ok !== true) {
    const e = m.error;
    if (e === 'no-worker' || e === 'read-failed' || e === 'layers-dont-fit') return fail(e);
    return fail(typeof e === 'string' && Object.hasOwn(ASE_ERROR_WORDS, e) ? (e as AseErrorCode) : 'bad-chunk');
  }
  if (m.kind !== 'layers') return fail('bad-chunk');
  const w = m.width, h = m.height;
  if (!Number.isInteger(w) || !Number.isInteger(h) || (w as number) < 1 || (h as number) < 1 || (w as number) > MAX_SIDE || (h as number) > MAX_SIDE) return fail('bad-chunk');
  const W = w as number, H = h as number, size = W * H * 4;
  const d = m.durations, rawLayers = m.layers, rawCels = m.cels;
  if (!Array.isArray(d) || !Array.isArray(rawLayers) || !Array.isArray(rawCels)) return fail('bad-chunk');
  const n = d.length, count = rawLayers.length;
  if (n < 1 || n > MAX_FRAMES || rawCels.length !== n || count < 1 || count > MAX_LAYERS) return fail('bad-chunk');
  if (!layersFit(W, H, n, count)) return fail('layers-dont-fit');

  const layers: OpenedSprite['layers'] = [];
  for (let i = 0; i < count; i++) {
    const l = rawLayers[i] as Record<string, unknown> | undefined;
    if (!l || typeof l.name !== 'string' || cleanLayerName(l.name) !== l.name) return fail('bad-chunk');
    if (typeof l.visible !== 'boolean' || typeof l.locked !== 'boolean' || typeof l.asNormal !== 'boolean' || typeof l.inGroup !== 'boolean') return fail('bad-chunk');
    if (typeof l.reordered !== 'boolean' || typeof l.background !== 'boolean') return fail('bad-chunk');
    if (typeof l.role !== 'string' || !ROLES.has(l.role)) return fail('bad-chunk');
    const role = l.role as SpriteLayerRole;
    let equipment: OpenedSprite['layers'][number]['equipment'];
    if (role === 'equipment') {
      const off = l.offsets;
      if (!isCel(l.drawing, size) || !Array.isArray(off) || off.length !== n) return fail('bad-chunk');
      const offsets: { x: number; y: number }[] = [];
      for (let k = 0; k < n; k++) {
        const o = off[k] as { x?: unknown; y?: unknown } | undefined;
        if (!o || !isPlace(o.x) || !isPlace(o.y)) return fail('bad-chunk');
        offsets.push({ x: o.x as number, y: o.y as number });
      }
      equipment = { drawing: l.drawing as Uint8ClampedArray, offsets };
    } else if (l.drawing !== undefined || l.offsets !== undefined) {
      return fail('bad-chunk');
    }
    layers.push({ name: l.name, visible: l.visible, locked: l.locked, role, ...(equipment ? { equipment } : {}), asNormal: l.asNormal, inGroup: l.inGroup, reordered: l.reordered, background: l.background });
  }

  const frames: OpenedSprite['frames'] = [];
  for (let k = 0; k < n; k++) {
    const ms = d[k], row = rawCels[k];
    if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return fail('bad-chunk');
    if (!Array.isArray(row) || row.length !== count) return fail('bad-chunk');
    const cels: Uint8ClampedArray[] = [];
    for (let i = 0; i < count; i++) {
      if (!isCel(row[i], size)) return fail('bad-chunk');
      cels.push(row[i] as Uint8ClampedArray);
    }
    frames.push({ durationMs: ms, cels });
  }

  const ff = m.fromFile as { indexed?: unknown; grayscale?: unknown; slices?: unknown; pixelRatio?: unknown; notes?: unknown } | undefined;
  if (!ff || typeof ff !== 'object' || typeof ff.indexed !== 'boolean' || typeof ff.grayscale !== 'boolean' || typeof ff.slices !== 'boolean' || !Array.isArray(ff.notes) || ff.notes.length > NOTE_KINDS.length || !ff.notes.every((k, i, a) => NOTE_KINDS.includes(k as AseNoteKind) && a.indexOf(k) === i)) return fail('bad-chunk');
  const pr = ff.pixelRatio;
  if (pr !== null && !(Array.isArray(pr) && pr.length === 2 && pr.every((v) => Number.isInteger(v) && v >= 1 && v <= 255))) return fail('bad-chunk');
  const pal = m.palette;
  if (pal !== undefined && !(Array.isArray(pal) && pal.length >= 1 && pal.length <= 256 && pal.every((c) => typeof c === 'string' && /^#[0-9a-f]{6}$/.test(c)))) return fail('bad-chunk');
  const ents = m.paletteEntries;
  if (ents !== undefined && !(Array.isArray(ents) && ents.length >= 1 && ents.length <= 256 && ents.every((e) => Array.isArray(e) && e.length === 4 && e.every((v) => Number.isInteger(v) && v >= 0 && v <= 255)))) return fail('bad-chunk');
  const rawTags = m.tags ?? [], rawLines = m.lines ?? [];
  if (!Array.isArray(rawTags) || rawTags.length > MAX_TAGS || !Array.isArray(rawLines) || rawLines.length > MAX_LINES) return fail('bad-chunk');
  const tags: AseReadTag[] = [];
  for (let i = 0; i < rawTags.length; i++) {
    const t = rawTags[i] as Partial<AseReadTag> | undefined;
    if (!t || typeof t.name !== 'string' || !Number.isInteger(t.from) || !Number.isInteger(t.to) || !TAG_DIRECTIONS.has(t.direction as string) || !Number.isInteger(t.repeat)) return fail('bad-chunk');
    if ((t.from as number) < 0 || (t.from as number) > (t.to as number) || (t.to as number) >= n) continue;
    const col = t.color;
    if (col !== undefined && !(Array.isArray(col) && col.length === 3 && col.every((v) => Number.isInteger(v) && v >= 0 && v <= 255))) return fail('bad-chunk');
    tags.push({ name: t.name, from: t.from as number, to: t.to as number, direction: t.direction as AseReadTag['direction'], repeat: t.repeat as number, ...(col ? { color: [col[0], col[1], col[2]] as [number, number, number] } : {}) });
  }
  const lines: string[] = [];
  for (let i = 0; i < rawLines.length; i++) {
    const x = rawLines[i];
    if (typeof x !== 'string') return fail('bad-chunk');
    lines.push(x);
  }
  const fromFile = { indexed: ff.indexed, grayscale: ff.grayscale, slices: ff.slices, pixelRatio: pr ? [pr[0], pr[1]] as [number, number] : null, notes: NOTE_KINDS.filter((k) => (ff.notes as unknown[]).includes(k)) };
  return { ok: true, sprite: { width: W, height: H, layers, frames, tags, fromFile, ...(pal ? { palette: [...pal] } : {}), ...(ents ? { paletteEntries: (ents as number[][]).map((e) => [e[0], e[1], e[2], e[3]] as [number, number, number, number]) } : {}), notice: { title: ASE_LAYERS_WORDS.opened(fileName, count), lines } } };
}
