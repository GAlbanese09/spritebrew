'use client';

/**
 * The LPC sheet to Godot 4 tool: DESIGN's ticket, design/tickets/
 * lpc-to-godot.md (2458bf54, approved in HQ room 2026-12-29-410), on
 * src/lib/lpc.ts. A dropped or chosen LPC sheet, and a credits file with it,
 * are read in the browser; the actions found play in a 4x preview; the
 * download is the library's zip, built and saved here. Nothing is fetched
 * or uploaded, and the sheet goes into the zip as the bytes that were
 * chosen.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { FileUp, Paperclip } from 'lucide-react';
import {
  LPC_ACTIONS,
  LPC_CLASSIC_ROWS,
  LPC_COLUMNS,
  LPC_FACINGS,
  LPC_FPS,
  LPC_FRAME,
  defaultLoops,
  firstAnimation,
  lpcAnimations,
  lpcFileStem,
  lpcLayoutOf,
  lpcLeftOut,
  lpcWithSettings,
  lpcZipEntries,
  isPngBytes,
  type LpcAction,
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
  /** A classic sheet's facings whose Walk standing frame is clear: no Idle there. */
  idleClear: string[];
}

const PREVIEW_SCALE = 4;
/** The editor's transparency checker (PixelEditorBody's 1x preview), at the preview's scale. */
const CHECKER = {
  backgroundColor: '#1e1b19',
  backgroundImage:
    'linear-gradient(45deg, #2a2725 25%, transparent 25%), linear-gradient(-45deg, #2a2725 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #2a2725 75%), linear-gradient(-45deg, transparent 75%, #2a2725 75%)',
  backgroundSize: '16px 16px',
  backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0',
} as const;
const isPng = (f: File) => f.type === 'image/png' || /\.png$/i.test(f.name);
const isCredits = (f: File) => /\.(csv|txt)$/i.test(f.name);
const chip = (on: boolean) =>
  `min-h-11 px-3 rounded border text-sm font-mono ${on ? 'border-accent-amber text-accent-amber bg-accent-amber-glow' : 'border-border-default text-text-secondary hover:border-border-strong'}`;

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

/** One action's rows in the layout picture: a line of 13 cells per row,
 *  filled where the sheet has a frame. Plain cells; the labels are text. */
function LayoutGroup({ action }: { action: LpcAction }) {
  const frames = new Set([...action.frames, ...(action.standingFrame === undefined ? [] : [action.standingFrame])]);
  return (
    <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] sm:grid-cols-[10rem_minmax(0,1fr)] gap-x-3 items-start text-xs font-mono">
      <div className="leading-tight">
        <span className="block text-text-secondary">{action.label}</span>
        {action.facings === 4 && <span className="block text-[10px] text-text-muted">{W.directions}</span>}
      </div>
      <div className="space-y-px max-w-[13.5rem]" aria-hidden="true">
        {Array.from({ length: action.facings }, (_, r) => (
          <div key={r} data-lpc-cells="" className="grid gap-px" style={{ gridTemplateColumns: `repeat(${LPC_COLUMNS}, minmax(0, 1fr))` }}>
            {Array.from({ length: LPC_COLUMNS }, (_, c) => (
              <span key={c} className={`h-2.5 rounded-[1px] ${frames.has(c) ? 'bg-accent-amber' : 'bg-bg-elevated'}`} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export default function LpcToGodot() {
  const inputId = useId();
  const creditsId = useId();
  const [dragOver, setDragOver] = useState(false);
  const [reading, setReading] = useState(false);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [credits, setCredits] = useState<{ name: string; data: Uint8Array } | null>(null);
  const [creditsNote, setCreditsNote] = useState<string | null>(null);
  const [lines, setLines] = useState<string[]>([]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [playing, setPlaying] = useState(true);
  const [fps, setFps] = useState(LPC_FPS);
  const [loops, setLoops] = useState<Record<string, boolean>>(defaultLoops);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const sheetTurn = useRef(0);
  const creditsTurn = useRef(0);
  // A credits file goes with one sheet (REV-LPC-L1): the one shown or being
  // read when it is given, or, given before any sheet, the next one (0).
  // activeTurn is the turn of the sheet shown or being read, 0 for none.
  const activeTurn = useRef(0);
  const creditsFor = useRef(0);
  const creditsName = useRef<string | null>(null);
  // The line asking for this sheet's own credits file, while it shows (LPC-L6).
  const askedFor = useRef<string | null>(null);
  const keepCredits = useCallback((c: { name: string; data: Uint8Array } | null, forTurn: number) => {
    creditsFor.current = forTurn;
    creditsName.current = c?.name ?? null;
    setCredits(c);
    setCreditsNote(null);
    // Once a credits file is in, the line asking for one goes (LPC-L6).
    if (c && askedFor.current) {
      const asked = askedFor.current;
      askedFor.current = null;
      setLines((ls) => ls.filter((l) => l !== asked));
    }
  }, []);
  const creditsNoteView = useRef<HTMLParagraphElement>(null);
  const noteFocus = useRef(false);
  const removeCredits = () => {
    const gone = creditsName.current;
    ++creditsTurn.current;
    keepCredits(null, 0);
    if (gone) {
      setCreditsNote(W.creditsRemoved(gone));
      noteFocus.current = true;
    }
  };

  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) setPlaying(false);
  }, []);

  // Remove takes its own button away; the focus goes to the line that says
  // what happened, where the person was working, not to the top (LPC-L7).
  useEffect(() => {
    if (creditsNote && noteFocus.current) {
      noteFocus.current = false;
      creditsNoteView.current?.focus();
    }
  }, [creditsNote]);

  const takeFiles = useCallback(async (files: File[]) => {
    const pngs = files.filter(isPng);
    const creditFile = files.find(isCredits) ?? null;
    // A credits file has its own turn, so one given while a sheet is read
    // never drops the sheet (AUDIT LPC-L3); the latest credits file wins.
    const myCredits = creditFile ? ++creditsTurn.current : 0;
    // The sheet it goes with: the one given with it, else the one shown or
    // being read; a sheet replaced meanwhile takes it with it.
    let creditsGoWith = activeTurn.current;
    const takeCredits = async () => {
      if (!creditFile) return;
      const c = { name: creditFile.name, data: new Uint8Array(await creditFile.arrayBuffer()) };
      if (myCredits === creditsTurn.current && (creditsGoWith === 0 || creditsGoWith === activeTurn.current)) keepCredits(c, creditsGoWith);
    };
    if (pngs.length === 0) {
      if (creditFile) await takeCredits();
      else if (files.length > 0) setLines([W.notPng]);
      return;
    }
    const mine = ++sheetTurn.current;
    activeTurn.current = mine;
    let cleared: string | null = null;
    if (creditFile) creditsGoWith = mine;
    else if (creditsName.current !== null && creditsFor.current !== 0) {
      cleared = creditsName.current;
      ++creditsTurn.current;
      keepCredits(null, 0);
    } else if (creditsName.current !== null) creditsFor.current = mine;
    // A sheet that fails shows nothing, and its credits file goes with the next.
    const dropSheet = () => {
      setSheet(null);
      activeTurn.current = 0;
      if (creditsFor.current === mine) creditsFor.current = 0;
    };
    setReading(true);
    try {
      const file = pngs[0];
      const bytes = new Uint8Array(await file.arrayBuffer());
      // A PNG by its signature, whatever it is called (AUDIT LPC-L1).
      const canvas = isPngBytes(bytes) ? await decode(bytes) : null;
      await takeCredits();
      if (mine !== sheetTurn.current) return;
      // A credits file given while this sheet was read answers the ask (LPC-L6).
      const ask = cleared && creditsName.current === null ? W.creditsCleared(cleared) : null;
      askedFor.current = ask;
      const notes = [...(pngs.length > 1 ? [W.oneSheet] : []), ...(ask ? [ask] : [])];
      if (!isPngBytes(bytes)) {
        dropSheet();
        setLines([...notes, W.notPng]);
        return;
      }
      if (!canvas) {
        dropSheet();
        setLines([...notes, W.unreadable]);
        return;
      }
      const layout = lpcLayoutOf(canvas.width, canvas.height);
      if (!layout.ok) {
        dropSheet();
        setLines([...notes, layout.reason]);
        return;
      }
      const picture = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
      const found = lpcAnimations({ width: picture.width, height: picture.height, data: picture.data }, layout);
      setSheet({ name: file.name, bytes, canvas, kind: layout.kind, rowsBelow: layout.rowsBelow, animations: found.animations, empty: found.empty, idleClear: found.idleClear });
      setName(lpcFileStem(file.name));
      setChosen(firstAnimation(found.animations));
      setLines(notes);
    } finally {
      if (mine === sheetTurn.current) setReading(false);
    }
  }, [keepCredits]);

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    void takeFiles(Array.from(e.dataTransfer.files ?? []));
  };

  const animation = useMemo(() => sheet?.animations.find((a) => a.name === chosen) ?? null, [sheet, chosen]);
  /** The actions found, in the order of their first animation: on a classic sheet, Idle first. */
  const actionsFound = useMemo(() => {
    if (!sheet) return [];
    const seen: string[] = [];
    for (const a of sheet.animations) if (!seen.includes(a.action)) seen.push(a.action);
    return seen.map((n) => LPC_ACTIONS.find((a) => a.name === n)!);
  }, [sheet]);
  const idleFromWalk = sheet?.kind === 'classic' && actionsFound.some((a) => a.name === 'idle');
  const walkNoStanding = sheet?.kind === 'full' && actionsFound.some((a) => a.name === 'walk');
  const facings = animation && sheet ? sheet.animations.filter((a) => a.action === animation.action && a.facing) : [];

  // The whole sheet, drawn once, scaled by CSS with nearest neighbor.
  const sheetView = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const out = sheetView.current;
    if (!out || !sheet) return;
    out.width = sheet.canvas.width;
    out.height = sheet.canvas.height;
    out.getContext('2d')!.drawImage(sheet.canvas, 0, 0);
  }, [sheet]);

  // The preview: the chosen animation's frames, each held for its duration
  // at the page's speed; stilled on its first frame when paused.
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
    }, 1000 / Math.min(30, Math.max(1, fps)));
    return () => window.clearInterval(timer);
  }, [sheet, animation, playing, fps]);

  const download = async () => {
    if (!sheet || sheet.animations.length === 0 || busy) return;
    setBusy(true);
    try {
      const animations = lpcWithSettings(sheet.animations, { fps, loops });
      const entries = lpcZipEntries({ png: sheet.bytes, fileName: sheet.name, stem: name || sheet.name, animations, credits: credits ?? undefined });
      const zipName = `${lpcFileStem(name || sheet.name)}_godot.zip`;
      await downloadAsZip(entries.map((e) => ({ name: e.name, data: e.data instanceof Uint8Array ? new Blob([e.data as BlobPart]) : e.data })), zipName);
      setLines([W.downloaded(zipName)]);
    } finally {
      setBusy(false);
    }
  };

  const stem = lpcFileStem(name || sheet?.name || '');

  return (
    <div className="space-y-6">
      <div className={`grid gap-6 ${sheet ? '' : 'lg:grid-cols-2'}`}>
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
          <span className="mt-2 text-xs font-mono text-text-muted leading-relaxed">{W.dropUnder}</span>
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

        {!sheet && (
          <section data-lpc-layout="" aria-label={W.layoutUnder} className="rounded-lg border border-border-default p-4 space-y-3">
            {LPC_ACTIONS.filter((a) => a.row < LPC_CLASSIC_ROWS).map((a) => <LayoutGroup key={a.name} action={a} />)}
            <details>
              <summary className="cursor-pointer min-h-11 flex items-center text-xs font-mono text-accent-amber">{W.fullRows}</summary>
              <div className="space-y-3 pt-2">
                {LPC_ACTIONS.filter((a) => a.row >= LPC_CLASSIC_ROWS).map((a) => <LayoutGroup key={a.name} action={a} />)}
              </div>
            </details>
            <p className="text-xs font-mono text-text-muted leading-relaxed">{W.layoutUnder}</p>
          </section>
        )}
      </div>

      <div aria-live="polite" data-lpc-status={reading ? 'reading' : sheet ? sheet.kind : lines.length ? 'note' : ''} className="text-sm font-mono text-text-secondary leading-relaxed space-y-2 [overflow-wrap:anywhere]">
        {reading ? <p>{W.reading}</p> : null}
        {!reading && lines.map((l) => <p key={l}>{l}</p>)}
        {!reading && sheet && (
          <>
            {sheet.rowsBelow && <p>{W.rowsBelow}</p>}
            {sheet.animations.length === 0 && <p>{W.nothingDrawn}</p>}
            {sheet.animations.length > 0 && lpcLeftOut(sheet.empty, sheet.idleClear).map((l) => <p key={l} className="text-text-muted">{l}</p>)}
          </>
        )}
        {!reading && credits && (
          <p className="text-text-muted" data-lpc-credits={credits.name}>
            {W.creditsKept(credits.name)}{' '}
            <button type="button" data-lpc-credits-remove="" aria-label={W.creditsRemoveLabel(credits.name)} onClick={removeCredits} className="underline underline-offset-2 text-text-secondary hover:text-text-primary rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-amber pointer-coarse:inline-flex pointer-coarse:items-center pointer-coarse:min-h-11 pointer-coarse:px-2">{W.creditsRemove}</button>
          </p>
        )}
        {!reading && creditsNote && <p ref={creditsNoteView} tabIndex={-1} data-lpc-credits-note="" className="w-fit max-w-full -mx-1 px-1 text-text-muted rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-amber">{creditsNote}</p>}
      </div>

      {sheet && (
        <div className="grid gap-6 lg:grid-cols-2 items-start">
          <figure className="space-y-2 min-w-0">
            <canvas
              ref={sheetView}
              role="img"
              aria-label={W.sheetLabel}
              data-lpc-sheet=""
              className="block max-w-full max-h-[32rem] w-auto h-auto rounded border border-border-default [image-rendering:pixelated]"
              style={CHECKER}
            />
            <figcaption className="text-xs font-mono text-text-muted [overflow-wrap:anywhere]">{W.sheetLine(sheet.name, sheet.canvas.width, sheet.canvas.height, actionsFound.length)}</figcaption>
          </figure>

          {animation && (
            <div className="space-y-4 min-w-0">
              <div role="group" aria-label={W.actionsLabel} className="flex flex-wrap gap-2">
                {actionsFound.map((a) => (
                  <button
                    key={a.name}
                    type="button"
                    data-lpc-chip={a.name}
                    aria-pressed={animation.action === a.name}
                    onClick={() => {
                      const same = sheet.animations.find((x) => x.action === a.name && x.facing === animation.facing);
                      setChosen((same ?? sheet.animations.find((x) => x.action === a.name))?.name ?? null);
                    }}
                    className={chip(animation.action === a.name)}
                  >
                    {a.label}
                  </button>
                ))}
              </div>
              {idleFromWalk && <p className="text-xs font-mono text-text-muted">{W.idleFromWalk}</p>}
              {walkNoStanding && <p className="text-xs font-mono text-text-muted">{W.walkNoStanding}</p>}
              {facings.length > 0 && (
                <div role="group" aria-label={W.facingLabel} className="flex flex-wrap gap-2">
                  {LPC_FACINGS.filter((f) => facings.some((a) => a.facing === f)).map((f) => (
                    <button key={f} type="button" data-lpc-facing={f} aria-pressed={animation.facing === f} onClick={() => setChosen(`${animation.action}_${f}`)} className={chip(animation.facing === f)}>
                      {W.facings[f]}
                    </button>
                  ))}
                </div>
              )}
              <canvas
                ref={preview}
                width={LPC_FRAME * PREVIEW_SCALE}
                height={LPC_FRAME * PREVIEW_SCALE}
                role="img"
                aria-label={W.previewLabel(animation.name)}
                data-lpc-preview={animation.name}
                className="block rounded border border-border-default [image-rendering:pixelated] max-w-full"
                style={{ ...CHECKER, width: LPC_FRAME * PREVIEW_SCALE, height: LPC_FRAME * PREVIEW_SCALE }}
              />
              <div className="flex flex-wrap items-center gap-3 text-sm font-mono text-text-secondary">
                <button type="button" data-lpc-play="" aria-pressed={playing} onClick={() => setPlaying((p) => !p)} className={chip(false)}>
                  {playing ? W.pause : W.play}
                </button>
                <label className="flex items-center gap-2">
                  <span>{W.speed(fps)}</span>
                  <input
                    type="number"
                    data-lpc-speed=""
                    aria-label={W.speedLabel}
                    min={1}
                    max={30}
                    step={1}
                    value={fps}
                    onChange={(e) => {
                      const v = Math.round(Number(e.target.value));
                      if (Number.isFinite(v)) setFps(Math.min(30, Math.max(1, v)));
                    }}
                    className="min-h-11 w-16 rounded border border-border-default bg-bg-elevated px-2 text-text-primary"
                  />
                </label>
                <label className="flex items-center gap-2 min-h-11">
                  <input
                    type="checkbox"
                    data-lpc-loop={animation.action}
                    checked={loops[animation.action] ?? animation.loop}
                    onChange={(e) => setLoops((l) => ({ ...l, [animation.action]: e.target.checked }))}
                    className="h-5 w-5"
                  />
                  <span>{W.loop}</span>
                </label>
              </div>
            </div>
          )}
        </div>
      )}

      {sheet && sheet.animations.length > 0 && (
        <label className="block max-w-sm text-sm font-mono">
          <span className="block text-text-muted mb-1">{W.name}</span>
          <input
            type="text"
            data-lpc-name=""
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="min-h-11 w-full rounded border border-border-default bg-bg-elevated px-2 text-text-primary"
          />
        </label>
      )}

      <div className="space-y-3">
        <p className="text-xs font-mono text-text-secondary leading-relaxed">
          {W.credit} <span className="text-text-muted">{W.notLegalAdvice}</span>
        </p>
        <label
          htmlFor={creditsId}
          data-lpc-credits-drop=""
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); void takeFiles(Array.from(e.dataTransfer.files ?? [])); }}
          className="inline-flex items-center gap-2 min-h-11 px-3 rounded border border-dashed border-border-default text-xs font-mono text-text-secondary cursor-pointer hover:border-border-strong has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent-amber"
        >
          <Paperclip size={14} aria-hidden="true" />
          {W.creditsDrop}
          <input
            id={creditsId}
            type="file"
            accept=".txt,.csv"
            className="sr-only"
            onChange={(e) => {
              void takeFiles(Array.from(e.target.files ?? []));
              e.target.value = '';
            }}
          />
        </label>
      </div>

      {sheet && sheet.animations.length > 0 && (
        <div className="space-y-3">
          <button
            type="button"
            data-lpc-download=""
            onClick={() => void download()}
            disabled={busy}
            className="min-h-11 w-full sm:w-auto px-5 rounded-lg bg-accent-amber text-bg-base font-mono text-sm font-bold disabled:opacity-50"
          >
            {W.download}
          </button>
          <ul className="text-xs font-mono text-text-muted leading-relaxed space-y-1 [overflow-wrap:anywhere]">
            {W.files(stem).map((f) => <li key={f}>{f}</li>)}
            <li>{credits ? W.creditsFileAdded(credits.name) : W.creditsFileLine}</li>
          </ul>
        </div>
      )}
    </div>
  );
}
