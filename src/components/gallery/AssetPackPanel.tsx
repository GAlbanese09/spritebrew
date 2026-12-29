'use client';

/**
 * The asset pack page (DESIGN design/tickets/asset-pack.md, section 3, step
 * 2; HQ 2026-12-29-071 item 6, -083, -205): opened over the Gallery from the
 * choosing bar's "Make pack", a panel at 1280 and a full sheet at 390. Pack
 * name, your name or studio (kept in this browser), the sprites with their
 * file names, the license (none picked to start), the AI note, the cover
 * with Shuffle, the page text, the rights box and the not-advice line, then
 * "Download pack (.zip)".
 *
 * The zip is built here, in the browser, from the Gallery's own images;
 * nothing is sent anywhere. The words and texts are drafts in
 * src/lib/assetPack.ts; the license texts go to George before this ships.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import JSZip from 'jszip';
import Button from '@/components/ui/Button';
import { entryKind, type GalleryEntryV1 } from '@/lib/galleryTypes';
import { animateSheetFrameSize, type KnownFrames } from '@/lib/sheetFrameSize';
import { encodeGif, framesFromSheet } from '@/lib/gifExport';
import { GALLERY_FPS } from '@/lib/galleryEditorHandoff';
import {
  COVER_H,
  COVER_W,
  CREDIT_NEEDS_NAME,
  PACK_WORDS,
  aiNoteText,
  canDownload,
  coverLayout,
  coverPixels,
  coverSource,
  packEntries,
  packSlug,
  pageText,
  uniqueNames,
  type LicenseChoice,
  type PackSprite,
} from '@/lib/assetPack';
import { gallerySource, markedBytes } from '@/lib/aiMarkFile';
import { AI_MARK_PATH, EXPORT_MARK_LINE, EXPORT_MARK_LINK } from '@/lib/aiMarkWords';
import { TEXT_LINK } from '@/lib/textLink';

const FOCUS_RING = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-amber';
const FIELD = `w-full min-h-11 md:min-h-9 px-2 rounded border border-border-default bg-bg-elevated text-sm font-mono text-text-primary ${FOCUS_RING}`;
const AUTHOR_KEY = 'spritebrew_pack_author';
const LICENSES: LicenseChoice[] = ['any', 'credit', 'own'];

export interface PackItem {
  entry: GalleryEntryV1;
  /** The sheet, cleaned as the Gallery cleans it for download. */
  url: string;
  known?: KnownFrames | undefined;
  /** Its file name, from one list with every chosen sprite's, so an unread
   *  one is never named as one still listed (AUDIT S4AP-L1). */
  name: string;
}

interface Read {
  img: HTMLImageElement;
  columns: number;
  rows: number;
  /** An animation whose frames could not be found: no layout, no size and
   *  no GIF, never a guess (REV-AP-M1). */
  unknown: boolean;
  frameW: number;
  frameH: number;
  frames: number;
  animated: boolean;
  first: { w: number; h: number; data: Uint8ClampedArray };
  /** The frame size is known from the sheet's geometry, not a guess. */
  sure: boolean;
}

async function readItem(item: PackItem): Promise<Read | null> {
  const img = new Image();
  img.decoding = 'async';
  img.src = item.url;
  try { await img.decode(); } catch { return null; }
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, w, h).data;
  // The Gallery's own kind, so an Animate from Text sheet (mode create, an
  // animation style) is read as the animation it is (REV-AP-M1).
  const kind = entryKind(item.entry);
  const size = kind === 'animate' ? animateSheetFrameSize({ width: w, height: h, data }, item.known ?? null) : null;
  const fw = size ? size.frameSize : w;
  const fh = size ? size.frameSize : h;
  const first = ctx.getImageData(0, 0, fw, fh);
  return {
    img,
    columns: size ? w / fw : 1,
    rows: size ? h / fh : 1,
    frameW: fw,
    frameH: fh,
    frames: size ? size.frames : 1,
    animated: kind === 'animate',
    unknown: kind === 'animate' && !size,
    first: { w: fw, h: fh, data: first.data },
    sure: !!size || kind !== 'animate',
  };
}

/** A sprite's first frame (a sheet shows only its first), the picture
 *  itself until the sheet is read. */
function Thumb({ url, first }: { url: string; first?: Read['first'] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (ctx && first) ctx.putImageData(new ImageData(new Uint8ClampedArray(first.data), first.w, first.h), 0, 0);
  }, [first]);
  const box = 'w-11 h-11 object-contain bg-bg-primary rounded flex-shrink-0';
  if (!first) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt="" className={box} style={{ imageRendering: 'pixelated' }} />;
  }
  return <canvas ref={ref} width={first.w} height={first.h} className={box} style={{ imageRendering: 'pixelated' }} aria-hidden="true" />;
}

function safeGet(key: string): string {
  try { return window.localStorage.getItem(key) ?? ''; } catch { return ''; }
}

export default function AssetPackPanel({ items: chosen, missing, onClose, onDone }: { items: PackItem[]; missing: readonly string[]; onClose: () => void; onDone: (line: string) => void }) {
  // One pack page at a time, so fixed ids.
  const titleId = 'asset-pack-title';
  // Sprites by id: those the person removed, and their file names.
  const [removed, setRemoved] = useState<ReadonlySet<string>>(() => new Set());
  const [packName, setPackName] = useState('My pixel pack');
  const [author, setAuthor] = useState(() => (typeof window === 'undefined' ? '' : safeGet(AUTHOR_KEY)));
  const [names, setNames] = useState<Record<string, string>>(() => Object.fromEntries(chosen.map((it) => [it.entry.jobId, it.name])));
  const [choice, setChoice] = useState<LicenseChoice | null>(null);
  const [aiNote, setAiNote] = useState(true);
  const [rights, setRights] = useState(false);
  const [order, setOrder] = useState<string[]>(() => chosen.map((it) => it.entry.jobId));
  const [reads, setReads] = useState<Map<string, Read | null>>(new Map());
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  const coverRef = useRef<HTMLCanvasElement>(null);
  const firstRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // Everything else on the page steps back while the pack page is open, so
  // Tab and a screen reader stay in it (REV-AP-L1).
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const others = [...document.body.children].filter((el) => el !== root && !el.hasAttribute('inert'));
    for (const el of others) el.setAttribute('inert', '');
    return () => { for (const el of others) el.removeAttribute('inert'); };
  }, []);

  useEffect(() => { firstRef.current?.focus(); }, []);
  useEffect(() => { try { window.localStorage.setItem(AUTHOR_KEY, author); } catch { /* kept for this visit */ } }, [author]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) { e.preventDefault(); onClose(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, busy]);
  // Each sheet read once: its frames, its first frame for the cover.
  useEffect(() => {
    let alive = true;
    for (const it of chosen) {
      void readItem(it).then((r) => { if (alive) setReads((m) => new Map(m).set(it.entry.jobId, r)); });
    }
    return () => { alive = false; };
  }, [chosen]);

  // A picture that did not decode is not read: it is left out and named
  // with the others that could not be read, never zipped (AUDIT S4AP-M1).
  const failed = useMemo(() => chosen.filter((it) => reads.get(it.entry.jobId) === null), [chosen, reads]);
  const unread = useMemo(() => [...missing, ...failed.map((it) => it.name)], [missing, failed]);
  const noneRead = failed.length === chosen.length;
  const items = useMemo(() => chosen.filter((it) => !removed.has(it.entry.jobId) && reads.get(it.entry.jobId) !== null), [chosen, removed, reads]);
  const sprites: PackSprite[] = useMemo(() => items.map((it) => {
    const r = reads.get(it.entry.jobId);
    const known = !!r && !r.unknown;
    return { name: names[it.entry.jobId] ?? 'sprite', columns: known ? r.columns : undefined, rows: known ? r.rows : undefined, frameWidth: r?.sure ? r.frameW : undefined, frameHeight: r?.sure ? r.frameH : undefined, animated: r ? r.animated : entryKind(it.entry) === 'animate', framesKnown: r ? !r.unknown : undefined, fromPicture: it.entry.mode === 'animate' };
  }), [items, names, reads]);
  const finalNames = useMemo(() => uniqueNames(items.map((it) => names[it.entry.jobId] ?? 'sprite')), [items, names]);
  const ready = items.every((it) => reads.has(it.entry.jobId));

  // The cover: the first frames in the shown order, 12 at most. One list
  // for the canvas and for the cover's AI mark, so the mark speaks for the
  // sprites the cover draws.
  const coverIds = useMemo(() => {
    const listed = new Set(items.map((it) => it.entry.jobId));
    return order.filter((id) => listed.has(id) && !!reads.get(id)?.first);
  }, [order, items, reads]);
  useEffect(() => {
    const c = coverRef.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(coverPixels(coverIds.map((id) => reads.get(id)!.first))), COVER_W, COVER_H), 0, 0);
  }, [coverIds, reads]);

  // Remove: the focus goes to the next sprite's Remove, or the one before,
  // or the pack name when none is left (AUDIT S4AP-L2).
  const listRef = useRef<HTMLUListElement>(null);
  const remove = (id: string) => {
    const at = items.findIndex((it) => it.entry.jobId === id);
    const next = items[at + 1] ?? items[at - 1];
    setRemoved((r) => new Set(r).add(id));
    requestAnimationFrame(() => {
      const b = next ? listRef.current?.querySelector<HTMLButtonElement>(`[data-pack-sprite="${CSS.escape(next.entry.jobId)}"] button`) : null;
      (b ?? firstRef.current)?.focus();
    });
  };
  const shuffle = () => setOrder((o) => {
    const next = [...o];
    for (let i = next.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [next[i], next[j]] = [next[j], next[i]]; }
    return next;
  });
  const copy = (text: string, line: string) => {
    void navigator.clipboard?.writeText(text).then(() => setSaid(line), () => setSaid(''));
  };

  // No text and no note for a pack with nothing in it (AUDIT S4AP nit).
  const text = items.length > 0 ? pageText({ packName, sprites, choice, name: author }) : '';
  const allowed = canDownload(choice, rights, items.length, author) && ready && !busy;

  const download = async () => {
    if (!allowed || !choice) return;
    setBusy(true);
    setSaid('');
    try {
      const withBytes: (PackSprite & { png: Uint8Array; gif?: Uint8Array })[] = [];
      for (let k = 0; k < items.length; k++) {
        const it = items[k];
        const r = reads.get(it.entry.jobId);
        // Each picture carries its own Gallery item's AI mark (specs/ai-mark.md).
        const ai = gallerySource(it.entry);
        const png = markedBytes(new Uint8Array(await (await fetch(it.url)).arrayBuffer()), ai);
        let gif: Uint8Array | undefined;
        if (r && r.animated && !r.unknown) {
          const frames = framesFromSheet(r.img, { frameW: r.frameW, frameH: r.frameH, cols: r.columns, frames: r.frames }, Array.from({ length: r.frames }, (_, i) => i));
          gif = markedBytes(new Uint8Array(await encodeGif(frames, { scale: 1, fps: GALLERY_FPS }).arrayBuffer()), ai);
        }
        withBytes.push({ ...sprites[k], name: finalNames[k], png, gif });
      }
      const cover = await new Promise<Blob | null>((res) => {
        const c = coverRef.current;
        if (c) c.toBlob(res, 'image/png');
        else res(null);
      });
      if (!cover) throw new Error('cover');
      // The cover's mark: what the sprites it draws agree on.
      const shown = coverLayout(coverIds.map((id) => reads.get(id)!.first)).cells.map((cell) => coverIds[cell.i]);
      const zip = new JSZip();
      for (const e of packEntries({ packName, name: author, choice, aiNote, sprites: withBytes, cover: markedBytes(new Uint8Array(await cover.arrayBuffer()), coverSource(shown.map((id) => gallerySource(items.find((it) => it.entry.jobId === id)!.entry)))) })) zip.file(e.path, e.data);
      const blob = await zip.generateAsync({ type: 'blob' });
      const file = `${packSlug(packName)}.zip`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = file;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      onDone(PACK_WORDS.done(file, items.length, aiNote));
    } catch {
      setSaid('Could not build the pack. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div ref={rootRef} className="fixed inset-0 z-[120] flex justify-end bg-black/50" data-pack-page="">
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="h-full w-full md:w-[640px] overflow-y-auto overscroll-contain bg-bg-secondary border-l border-border-default p-4 md:p-6 flex flex-col gap-5">
        <h2 id={titleId} className="text-lg font-bold text-text-primary">{PACK_WORDS.title}</h2>
        {unread.length > 0 && <p className="text-xs font-mono text-accent-amber" data-pack-missing="">{noneRead ? PACK_WORDS.noneRead : PACK_WORDS.missing(unread)}</p>}

        <label className="flex flex-col gap-1 text-xs font-mono text-text-secondary">Pack name
          <input ref={firstRef} value={packName} onChange={(e) => setPackName(e.target.value)} className={FIELD} data-pack-name="" />
        </label>
        <label className="flex flex-col gap-1 text-xs font-mono text-text-secondary">Your name or studio (optional)
          <input value={author} onChange={(e) => setAuthor(e.target.value)} className={FIELD} data-pack-author="" />
        </label>

        <section className="flex flex-col gap-2" aria-label="Sprites">
          <ul ref={listRef} className="flex flex-col gap-2">
            {items.map((it) => {
              const id = it.entry.jobId;
              // Each row's controls are named for their sprite (AUDIT S4AP-L3).
              return (
                <li key={id} className="flex items-center gap-2" data-pack-sprite={id}>
                  <Thumb url={it.url} first={reads.get(id)?.first} />
                  <label className="flex-1 flex flex-col gap-0.5 text-[11px] font-mono text-text-muted">File name
                    <input value={names[id] ?? ''} onChange={(e) => setNames((n) => ({ ...n, [id]: e.target.value }))} aria-label={`File name for ${it.name}`} className={FIELD} />
                  </label>
                  <Button variant="ghost" size="sm" onClick={() => remove(id)} aria-label={`Remove ${names[id] || it.entry.prompt}`} className="min-h-11">Remove</Button>
                </li>
              );
            })}
          </ul>
          <p className="text-[11px] font-mono text-text-muted">{PACK_WORDS.fileHint}</p>
        </section>

        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-mono text-text-primary">License</legend>
          <p className="text-[11px] font-mono text-text-muted">{PACK_WORDS.licenseHint}</p>
          {LICENSES.map((c) => (
            <label key={c} className="flex items-start gap-2 min-h-11 cursor-pointer">
              <input type="radio" name="asset-pack-license" checked={choice === c} onChange={() => setChoice(c)} className="mt-1 w-4 h-4 accent-[var(--accent-amber)]" data-pack-license={c} />
              <span className="flex flex-col">
                <span className="text-sm font-mono text-text-primary">{PACK_WORDS.licenses[c].label}</span>
                <span className="text-[11px] font-mono text-text-muted">{PACK_WORDS.licenses[c].line}</span>
              </span>
            </label>
          ))}
          {choice === 'credit' && !author.trim() && <p className="text-[11px] font-mono text-accent-amber" data-pack-credit-line="">{CREDIT_NEEDS_NAME}</p>}
        </fieldset>

        <div className="flex flex-col gap-1">
          <label className="flex items-center gap-2 min-h-11 text-sm font-mono text-text-primary cursor-pointer">
            <input type="checkbox" checked={aiNote} onChange={(e) => setAiNote(e.target.checked)} className="w-4 h-4 accent-[var(--accent-amber)]" data-pack-ai-note="" />
            {PACK_WORDS.aiNote}
          </label>
          <p className="text-[11px] font-mono text-text-muted">{PACK_WORDS.aiNoteHint}</p>
          <Button variant="ghost" size="sm" className="self-start min-h-11" onClick={() => copy(aiNoteText(sprites), 'Note copied')}>Copy note</Button>
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-sm font-mono text-text-primary">Cover</span>
          <canvas ref={coverRef} width={COVER_W} height={COVER_H} className="w-full h-auto rounded border border-border-subtle" style={{ imageRendering: 'pixelated' }} role="img" aria-label="Cover" data-pack-cover="" />
          <Button variant="ghost" size="sm" className="self-start min-h-11" onClick={shuffle}>Shuffle</Button>
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-sm font-mono text-text-primary">Page text</span>
          <textarea readOnly value={text} rows={9} className={`${FIELD} py-2 text-xs`} data-pack-text="" />
          <Button variant="ghost" size="sm" className="self-start min-h-11" onClick={() => copy(text, 'Text copied')}>Copy text</Button>
        </div>

        <div className="flex flex-col gap-1">
          <label className="flex items-start gap-2 min-h-11 text-sm font-mono text-text-primary cursor-pointer">
            <input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} className="mt-1 w-4 h-4 accent-[var(--accent-amber)]" data-pack-rights="" />
            {PACK_WORDS.rights}
          </label>
          <p className="text-[11px] font-mono text-text-muted">{PACK_WORDS.notAdvice}</p>
        </div>

        <p role="status" aria-live="polite" className="text-xs font-mono text-accent-amber min-h-4">{said}</p>
        <div className="flex flex-wrap gap-2 pb-4">
          <Button variant="primary" disabled={!allowed} onClick={() => void download()} className="min-h-11" data-pack-download="">{PACK_WORDS.download}</Button>
          <Button variant="ghost" disabled={busy} onClick={onClose} className="min-h-11">{PACK_WORDS.back}</Button>
        </div>
        {/* Export's line, the same words (HQ 2026-12-29-375): every picture
            in the pack carries the mark. A new tab, since leaving this page
            would drop the pack being made. */}
        {items.length > 0 && (
          <p data-ai-mark-line="" className="-mt-2 pb-4 text-xs font-mono text-text-muted">
            {EXPORT_MARK_LINE}{' '}<a href={AI_MARK_PATH} target="_blank" rel="noopener noreferrer" aria-label={`${EXPORT_MARK_LINK} (opens in a new tab)`} className={`${TEXT_LINK} whitespace-nowrap`}>{EXPORT_MARK_LINK}</a>
          </p>
        )}
      </div>
    </div>,
    document.body,
  );
}
