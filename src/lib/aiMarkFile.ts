/**
 * The AI mark on the files people download (specs/ai-mark.md section 1; HQ
 * room 2026-12-29-346, -356). Where a picture came from travels with it as an
 * AiSource; at the last step before a download, after any canvas, its PNG or
 * GIF bytes get the mark (aiMark.ts). A null source means no mark: a blank
 * sprite, an upload without our mark, an Aseprite file.
 *
 * Version one goes by where the sprite came from: a result and a Gallery
 * item count as made by AI, every frame of them, until the frame record of
 * specs/ai-disclosure.md exists. Whatever is not known is left out of the
 * file, never guessed.
 */

import { RELEASES, type Release } from '@/lib/changelog';
import { markBytes, markFields, randomId, readMark, sourceOfReading, type AiMarkFields, type AiSource } from '@/lib/aiMark';
import type { CardImage } from '@/lib/cardImage';
import type { SpriteProjectSource } from '@/lib/spriteProject';

export type { AiSource } from '@/lib/aiMark';

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/** A release's day ("DEC 29, 2026") as UTC ms at its start; null for a
 *  release dated by month alone or "Earlier". */
function releaseDay(date: string): number | null {
  const m = /^([A-Za-z]{3}) (\d{1,2}), (\d{4})$/.exec(date.trim());
  const month = m ? MONTHS.indexOf(m[1].toUpperCase()) : -1;
  return m && month >= 0 ? Date.UTC(Number(m[3]), month, Number(m[2])) : null;
}

/** The New York day a moment fell on, as UTC ms at that day's start, the way
 *  RELEASES are dated (REV-AIM-L1); null where the browser cannot tell it. */
function newYorkDay(ms: number): number | null {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(new Date(ms));
    const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
    const [y, m, d] = [n('year'), n('month'), n('day')];
    return Number.isInteger(y) && Number.isInteger(m) && Number.isInteger(d) ? Date.UTC(y, m - 1, d) : null;
  } catch {
    return null;
  }
}

/**
 * The SpriteBrew version a picture was made with, by its day (HQ room
 * 2026-12-29-364 item 3): the release whose day came before the picture's,
 * with no other release since. Days are New York days, as RELEASES are dated
 * (REV-AIM-L1). Null where that cannot be told: no picture day, a picture
 * made on a release's own day (before or after it went out is not known), or
 * one older than the releases dated to the day (DESIGN -365).
 */
export function versionOn(createdAt: number | undefined, releases: ReadonlyArray<Pick<Release, 'version' | 'date'>> = RELEASES): string | null {
  if (typeof createdAt !== 'number' || !Number.isFinite(createdAt)) return null;
  const day = newYorkDay(createdAt);
  if (day === null) return null;
  for (const r of releases) {
    const rd = releaseDay(r.date);
    if (rd === null || rd === day) return null;
    if (rd < day) return r.version;
  }
  return null;
}

/** The fields for one file written now: a new id every time, and the
 *  version the picture was made with where that is known. */
export function fieldsNow(source: AiSource): AiMarkFields {
  return markFields(source, { version: versionOn(source.createdAt), now: Date.now(), id: randomId() });
}

// ─── Where a picture came from ───

/** A finished job: when it finished and what the AI did, by the job's own
 *  mode. Create (Animate from Text included) made a picture from words;
 *  Animate My Character changed a picture it was given. A mode it does not
 *  know leaves the action out. */
export function jobSource(mode: 'create' | 'animate' | null | undefined, completedAt: number | null | undefined): AiSource {
  const s: AiSource = { editedByPerson: false };
  if (typeof completedAt === 'number' && completedAt > 0) s.createdAt = completedAt;
  if (mode === 'create') s.action = 'created';
  else if (mode === 'animate') s.action = 'altered';
  return s;
}

/** A Gallery item: its own time (the job's completedAt), and its action by
 *  its job mode, as jobSource. */
export function gallerySource(entry: { mode: string; createdAt?: number }): AiSource {
  return jobSource(entry.mode === 'create' || entry.mode === 'animate' ? entry.mode : null, entry.createdAt);
}

/** What the result card hands out: the card's source, edited by a person
 *  while the card shows an editor save. Null when the card's picture is not
 *  one we know the AI made. */
export function cardSource(resultAi: AiSource | null | undefined, card: Pick<CardImage, 'version'>): AiSource | null {
  if (!resultAi) return null;
  return card.version === 'edited' ? { ...resultAi, editedByPerson: true } : resultAi;
}

/** The source once a person's edit reached the pixels. */
export function editedSource(source: AiSource | null | undefined): AiSource | null {
  return source ? { ...source, editedByPerson: true } : null;
}

/** The source of a picture made of some of a sheet's frames (HQ room
 *  2026-12-29-370, REV-AIM-L3): edited when a person saved any of those
 *  frames from the editor, else what the sheet itself says. */
export function framesSource(base: AiSource | null | undefined, edited: readonly string[] | undefined, frameIds: readonly string[] | undefined): AiSource | null {
  if (!base) return null;
  if (base.editedByPerson === true || !edited || edited.length === 0) return base;
  const saved = new Set(edited);
  return (frameIds ?? []).some((id) => saved.has(id)) ? { ...base, editedByPerson: true } : base;
}

/** The kinds of editor project whose pixels the AI made. */
function editorBase(source: SpriteProjectSource | null | undefined): AiSource | null {
  if (!source) return null;
  if (source.kind === 'generation' || source.kind === 'gallery') return source.aiMark === null ? null : source.aiMark ?? {};
  if (source.kind === 'sheet-import' || source.kind === 'upload') return source.aiMark ?? null;
  return null;
}

/**
 * What an editor download carries. `changed`: anything was changed since the
 * editor opened the sprite. Unchanged, the source decides: as made when it
 * says so, and left out when it does not know (a draft reopened after a
 * reload, an older project): saying a person worked on a picture when we do
 * not know is a claim, and silence is not (HQ -356 item 2).
 */
export function editorSource(source: SpriteProjectSource | null | undefined, changed: boolean): AiSource | null {
  const base = editorBase(source);
  if (!base) return null;
  if (base.editedByPerson === true || changed) return { ...base, editedByPerson: true };
  return base;
}

/** A draft reopened after a reload: the editor starts it clean, so "nothing
 *  changed" would no longer be known. Its source forgets "as made" (a
 *  person's hand, once known, stays). */
export function reopenedSource<T extends SpriteProjectSource | undefined>(source: T): T {
  if (!source || !('aiMark' in source) || !source.aiMark || source.aiMark.editedByPerson !== false) return source;
  const { editedByPerson: _forgotten, ...aiMark } = source.aiMark;
  void _forgotten;
  return { ...source, aiMark } as T;
}

// ─── Bytes ───

/** The bytes of a data URL, or null for anything else. */
export function bytesOfDataUrl(url: string): Uint8Array | null {
  const m = /^data:[^,]*?(;base64)?,/.exec(url);
  if (!m) return null;
  const body = url.slice(m[0].length);
  if (!m[1]) return new TextEncoder().encode(decodeURIComponent(body));
  const bin = atob(body);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** The bytes marked for this source, or as they were for none. A file the
 *  mark cannot be written into goes out as it was, never held back. */
export function markedBytes(bytes: Uint8Array, source: AiSource | null | undefined): Uint8Array {
  if (!source) return bytes;
  try {
    return markBytes(bytes, fieldsNow(source));
  } catch (err) {
    console.warn('AI mark not written:', err instanceof Error ? err.message : err);
    return bytes;
  }
}

/** A Blob with the mark, for a PNG or GIF and a source; any other Blob comes
 *  back as it was. */
export async function markBlob(blob: Blob, source: AiSource | null | undefined): Promise<Blob> {
  if (!source) return blob;
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const out = markedBytes(bytes, source);
  return out === bytes ? blob : new Blob([out as BlobPart], { type: blob.type || 'application/octet-stream' });
}

/** A picture at a data: or blob: URL as a marked Blob. */
export async function markUrl(url: string, source: AiSource | null | undefined): Promise<Blob> {
  const bytes = bytesOfDataUrl(url);
  if (bytes) {
    const type = /^data:([^;,]+)/.exec(url)?.[1] ?? 'application/octet-stream';
    return new Blob([markedBytes(bytes, source) as BlobPart], { type });
  }
  return markBlob(await (await fetch(url)).blob(), source);
}

/** Each PNG and GIF among the files marked, for one source or for each
 *  file's own (REV-AIM-L3); other files, and a file whose source is none, as
 *  they were. */
export async function markFiles<T extends { name: string; data: Blob | string }>(
  files: T[],
  source: AiSource | null | undefined | ((file: T) => AiSource | null | undefined),
): Promise<T[]> {
  if (!source) return files;
  return Promise.all(files.map(async (f) => {
    const s = typeof source === 'function' ? source(f) : source;
    return typeof f.data === 'string' || !s ? f : { ...f, data: await markBlob(f.data, s) };
  }));
}

/** Saves a Blob as a file, as downloadFile does. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Saves the picture at a data: or blob: URL: with the AI mark for a source,
 *  else byte for byte, as a plain link does. A picture the mark cannot reach
 *  goes out as it was, never held back. */
export function savePicture(url: string, filename: string, source: AiSource | null | undefined): void {
  const plain = () => {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };
  if (!source) {
    plain();
    return;
  }
  void saveMarkedUrl(url, filename, source).catch(plain);
}

/** Saves the picture at a URL, marked for its source. */
export async function saveMarkedUrl(url: string, filename: string, source: AiSource | null | undefined): Promise<void> {
  saveBlob(source ? await markUrl(url, source) : await urlBlob(url), filename);
}

async function urlBlob(url: string): Promise<Blob> {
  const bytes = bytesOfDataUrl(url);
  if (bytes) return new Blob([bytes as BlobPart], { type: /^data:([^;,]+)/.exec(url)?.[1] ?? 'application/octet-stream' });
  return (await fetch(url)).blob();
}

/** What a file brought into our tools keeps of our mark (our tools never
 *  strip our own mark): null for a file without it, or one that cannot be
 *  read. */
export async function sourceOfFile(file: Blob & { name?: string }): Promise<AiSource | null> {
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    return sourceOfReading(await readMark(bytes, { type: file.type, name: file.name }));
  } catch {
    return null;
  }
}
