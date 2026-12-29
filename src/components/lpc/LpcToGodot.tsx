'use client';

/**
 * The LPC sheet to Godot 4 tool (HQ room 2026-12-29-404 item 3, -407). A
 * dropped or chosen LPC sheet, and a credits file with it, are read in the
 * browser; the actions found play in a small preview; the download is
 * src/lib/lpc.ts's zip, built here and saved here. Nothing is fetched or
 * uploaded, and the sheet goes into the zip as the bytes that were chosen.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { FileUp } from 'lucide-react';
import {
  LPC_ACTIONS,
  LPC_COLUMNS,
  LPC_FACINGS,
  LPC_FPS,
  LPC_FRAME,
  firstAnimation,
  lpcAnimations,
  lpcFileStem,
  lpcLayoutOf,
  lpcZipEntries,
  type LpcAnimation,
} from '@/lib/lpc';
import { LPC_WORDS as W } from '@/lib/lpcWords';
import { downloadAsZip } from '@/lib/downloadUtils';

interface Sheet {
  name: string;
  bytes: Uint8Array;
  canvas: HTMLCanvasElement;
  kind: 'classic' | 'full';
  rowsBelow: boolean;
  animations: LpcAnimation[];
  empty: string[];
}

const SCALE = 3;
const isPng = (f: File) => f.type === 'image/png' || /\.png$/i.test(f.name);
const isCredits = (f: File) => /\.(csv|txt)$/i.test(f.name);

/** The picture in a PNG's bytes, drawn on a canvas, or null. */
async function decode(bytes: Uint8Array): Promise<HTMLCanvasElement | null> {
  try {
    const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type: 'image/png' }));
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
    bitmap.close();
    return canvas;
  } catch {
    return null;
  }
}

export default function LpcToGodot() {
  const inputId = useId();
  const [dragOver, setDragOver] = useState(false);
  const [reading, setReading] = useState(false);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [credits, setCredits] = useState<{ name: string; data: Uint8Array } | null>(null);
  const [lines, setLines] = useState<string[]>([]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [playing, setPlaying] = useState(true);
  const [busy, setBusy] = useState(false);
  const turn = useRef(0);

  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) setPlaying(false);
  }, []);

  const takeFiles = useCallback(async (files: File[]) => {
    const mine = ++turn.current;
    const pngs = files.filter(isPng);
    const creditFile = files.find(isCredits) ?? null;
    const readCredits = async () => (creditFile ? { name: creditFile.name, data: new Uint8Array(await creditFile.arrayBuffer()) } : null);
    if (pngs.length === 0) {
      if (creditFile && sheet) {
        const c = await readCredits();
        if (mine !== turn.current) return;
        setCredits(c);
        return;
      }
      setLines([files.length > 0 && !creditFile ? W.notPng : W.noSheet]);
      return;
    }
    setReading(true);
    const file = pngs[0];
    const bytes = new Uint8Array(await file.arrayBuffer());
    const canvas = await decode(bytes);
    const c = await readCredits();
    if (mine !== turn.current) return;
    setReading(false);
    const notes = pngs.length > 1 ? [W.oneSheet] : [];
    if (!canvas) {
      setSheet(null);
      setLines([...notes, W.unreadable]);
      return;
    }
    const layout = lpcLayoutOf(canvas.width, canvas.height);
    if (!layout.ok) {
      setSheet(null);
      setLines([...notes, layout.reason]);
      return;
    }
    const picture = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    const found = lpcAnimations({ width: picture.width, height: picture.height, data: picture.data }, layout);
    setSheet({ name: file.name, bytes, canvas, kind: layout.kind, rowsBelow: layout.rowsBelow, animations: found.animations, empty: found.empty });
    setCredits(c);
    setChosen(firstAnimation(found.animations));
    setLines(notes);
  }, [sheet]);

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    void takeFiles(Array.from(e.dataTransfer.files ?? []));
  };

  const animation = useMemo(() => sheet?.animations.find((a) => a.name === chosen) ?? null, [sheet, chosen]);
  const actionsFound = useMemo(() => (sheet ? LPC_ACTIONS.filter((a) => sheet.animations.some((x) => x.action === a.name)) : []), [sheet]);

  // The preview: the chosen animation's frames, each held for its duration
  // at the sheet's speed; stilled on its first frame when paused.
  const preview = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const out = preview.current;
    if (!out || !sheet || !animation) return;
    const ctx = out.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    const ticks = animation.frames.flatMap((f) => Array<number>(f.duration).fill(f.column));
    let tick = 0;
    const draw = () => {
      const column = ticks[tick % ticks.length];
      ctx.clearRect(0, 0, out.width, out.height);
      ctx.drawImage(sheet.canvas, column * LPC_FRAME, animation.row * LPC_FRAME, LPC_FRAME, LPC_FRAME, 0, 0, out.width, out.height);
    };
    draw();
    if (!playing) return;
    const timer = window.setInterval(() => {
      tick += 1;
      draw();
    }, 1000 / LPC_FPS);
    return () => window.clearInterval(timer);
  }, [sheet, animation, playing]);

  const download = async () => {
    if (!sheet || sheet.animations.length === 0 || busy) return;
    setBusy(true);
    try {
      const entries = lpcZipEntries({ png: sheet.bytes, fileName: sheet.name, animations: sheet.animations, credits: credits ?? undefined });
      const zipName = `${lpcFileStem(sheet.name)}_godot.zip`;
      await downloadAsZip(entries.map((e) => ({ name: e.name, data: e.data instanceof Uint8Array ? new Blob([e.data as BlobPart]) : e.data })), zipName);
      setLines([W.downloaded(zipName)]);
    } finally {
      setBusy(false);
    }
  };

  const facings = animation ? sheet!.animations.filter((a) => a.action === animation.action) : [];

  return (
    <div className="space-y-6">
      <label
        htmlFor={inputId}
        data-lpc-drop=""
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
        className={`flex flex-col items-center justify-center rounded-lg border-2 border-dashed py-10 px-6 text-center cursor-pointer transition-colors
          has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent-amber
          ${dragOver ? 'border-accent-amber bg-accent-amber-glow' : 'border-border-default bg-bg-surface hover:border-border-strong hover:bg-bg-elevated'}`}
      >
        <FileUp size={28} aria-hidden="true" className={`mb-3 ${dragOver ? 'text-accent-amber' : 'text-text-muted'}`} />
        <span className="text-sm font-mono text-text-secondary">{W.drop}</span>
        <span className="mt-1 text-xs font-mono text-accent-amber">{W.choose}</span>
        <input
          id={inputId}
          type="file"
          multiple
          accept="image/png,.png,.csv,.txt"
          className="sr-only"
          onChange={(e) => {
            void takeFiles(Array.from(e.target.files ?? []));
            e.target.value = '';
          }}
        />
      </label>

      <div aria-live="polite" data-lpc-status={reading ? 'reading' : sheet ? sheet.kind : lines.length ? 'note' : ''} className="text-sm font-mono text-text-secondary leading-relaxed space-y-2 [overflow-wrap:anywhere]">
        {reading ? <p>{W.reading}</p> : null}
        {!reading && lines.map((l) => <p key={l}>{l}</p>)}
        {!reading && sheet && (
          <>
            <p className="text-text-primary">{sheet.kind === 'classic' ? W.classic(sheet.animations.length) : W.full(sheet.animations.length)}</p>
            {sheet.rowsBelow && <p>{W.rowsBelow}</p>}
            {sheet.animations.length === 0 && <p>{W.nothingDrawn}</p>}
            {sheet.empty.length > 0 && sheet.animations.length > 0 && <p className="text-text-muted">{W.empty(sheet.empty)}</p>}
            <p className="text-text-muted">{W.keptAsIs}</p>
            {credits && <p className="text-text-muted" data-lpc-credits={credits.name}>{W.creditsKept(credits.name)}</p>}
          </>
        )}
      </div>

      {sheet && animation && (
        <div className="rounded-lg border border-border-default bg-bg-surface p-4 flex flex-col sm:flex-row gap-4 items-start">
          <canvas
            ref={preview}
            width={LPC_FRAME * SCALE}
            height={LPC_FRAME * SCALE}
            role="img"
            aria-label={W.previewLabel(animation.name)}
            data-lpc-preview={animation.name}
            className="shrink-0 rounded bg-bg-elevated [image-rendering:pixelated]"
            style={{ width: LPC_FRAME * SCALE, height: LPC_FRAME * SCALE }}
          />
          <div className="space-y-3 text-sm font-mono min-w-0">
            <label className="block">
              <span className="block text-text-muted mb-1">{W.action}</span>
              <select
                value={animation.action}
                onChange={(e) => {
                  const same = sheet.animations.find((a) => a.action === e.target.value && a.facing === animation.facing);
                  setChosen((same ?? sheet.animations.find((a) => a.action === e.target.value))?.name ?? null);
                }}
                className="min-h-11 rounded border border-border-default bg-bg-elevated px-2 text-text-primary"
              >
                {actionsFound.map((a) => <option key={a.name} value={a.name}>{a.name}</option>)}
              </select>
            </label>
            {facings.length > 1 || animation.facing ? (
              <fieldset>
                <legend className="text-text-muted mb-1">{W.facing}</legend>
                <div className="flex flex-wrap gap-2">
                  {LPC_FACINGS.filter((f) => facings.some((a) => a.facing === f)).map((f) => (
                    <button
                      key={f}
                      type="button"
                      aria-pressed={animation.facing === f}
                      onClick={() => setChosen(`${animation.action}_${f}`)}
                      className={`min-h-11 px-3 rounded border ${animation.facing === f ? 'border-accent-amber text-accent-amber' : 'border-border-default text-text-secondary hover:border-border-strong'}`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              </fieldset>
            ) : null}
            <button
              type="button"
              data-lpc-play=""
              aria-pressed={playing}
              onClick={() => setPlaying((p) => !p)}
              className="min-h-11 px-3 rounded border border-border-default text-text-secondary hover:border-border-strong"
            >
              {playing ? W.pause : W.play}
            </button>
          </div>
        </div>
      )}

      {sheet && sheet.animations.length > 0 && (
        <button
          type="button"
          data-lpc-download=""
          onClick={() => void download()}
          disabled={busy}
          className="min-h-11 w-full sm:w-auto px-5 rounded-lg bg-accent-amber text-bg-base font-mono text-sm font-bold disabled:opacity-50"
        >
          {W.download}
        </button>
      )}

      <section data-lpc-layout="" aria-labelledby={`${inputId}-layout`} className="rounded-lg border border-border-default p-4 space-y-3">
        <h2 id={`${inputId}-layout`} className="text-sm font-display text-accent-amber">{W.layoutHeading}</h2>
        <p className="text-xs font-mono text-text-muted leading-relaxed">{W.layoutIntro}</p>
        <ul className="space-y-1.5">
          {LPC_ACTIONS.map((a) => {
            const played = new Set(a.frames);
            return (
              <li key={a.name} className="grid grid-cols-[6.5rem_minmax(0,1fr)] sm:grid-cols-[9rem_8rem_minmax(0,1fr)] gap-x-3 items-center text-xs font-mono">
                <span className="text-text-secondary">{a.name}</span>
                <span className="hidden sm:inline text-text-muted">{W.layoutRows(a.row + 1, a.row + a.facings)}</span>
                <span
                  data-lpc-cells=""
                  className="grid gap-px max-w-[13.5rem]"
                  style={{ gridTemplateColumns: `repeat(${LPC_COLUMNS}, minmax(0, 1fr))` }}
                  aria-label={`${W.layoutRows(a.row + 1, a.row + a.facings)}, ${W.layoutFrames(played.size)}`}
                >
                  {Array.from({ length: LPC_COLUMNS }, (_, c) => (
                    <span key={c} aria-hidden="true" className={`h-3 rounded-[1px] ${played.has(c) ? 'bg-accent-amber' : 'bg-bg-elevated'}`} />
                  ))}
                </span>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
