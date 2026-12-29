'use client';

import { useCallback, useId, useRef, useState } from 'react';
import { FileSearch } from 'lucide-react';
import { readFileMark, type MarkReading } from '@/lib/aiMark';
import { AI_MARK_WORDS as W, fullId, markRows, otherToolLine, shortId } from '@/lib/aiMarkWords';

/**
 * The reader on /ai-mark (specs/ai-mark.md section 3): a PNG or GIF dropped
 * or chosen is read here, in the browser, and what it says about itself is
 * shown. Nothing is uploaded and no request is made.
 */
export default function AiMarkReader() {
  const [dragOver, setDragOver] = useState(false);
  const [reading, setReading] = useState(false);
  const [result, setResult] = useState<MarkReading | null>(null);
  const [many, setMany] = useState(false);
  const [copied, setCopied] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const turn = useRef(0);
  const inputId = useId();

  const read = useCallback(async (file: File, many: boolean) => {
    const mine = ++turn.current;
    setReading(true);
    setCopied(false);
    let out: MarkReading;
    try {
      out = await readFileMark(file);
    } catch {
      out = { kind: 'unreadable' };
    }
    if (mine !== turn.current) return;
    setMany(many);
    setResult(out);
    setReading(false);
  }, []);

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    const many = (e.dataTransfer.files?.length ?? 0) > 1;
    if (file) void read(file, many);
  }, [read]);

  const id = result && (result.kind === 'ours' || result.kind === 'other') ? fullId(result.fields.instanceId) : null;
  const copy = useCallback(async () => {
    if (!id) return;
    try {
      await navigator.clipboard.writeText(id);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }, [id]);

  return (
    <div className="space-y-6">
      <label
        htmlFor={inputId}
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
        className={`flex flex-col items-center justify-center rounded-lg border-2 border-dashed py-12 px-6 text-center cursor-pointer transition-colors
          has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent-amber
          ${dragOver ? 'border-accent-amber bg-accent-amber-glow' : 'border-border-default bg-bg-surface hover:border-border-strong hover:bg-bg-elevated'}`}
      >
        <FileSearch size={28} aria-hidden="true" className={`mb-3 ${dragOver ? 'text-accent-amber' : 'text-text-muted'}`} />
        <span className="text-sm font-mono text-text-secondary">{W.drop}</span>
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept="image/png,image/gif,.png,.gif"
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void read(file, false);
            e.target.value = '';
          }}
        />
      </label>

      <div aria-live="polite" data-ai-mark-result={reading ? 'reading' : result?.kind ?? ''} className="text-sm font-mono text-text-secondary leading-relaxed [overflow-wrap:anywhere]">
        {!reading && many && result && <p className="mb-3" data-ai-mark-many="">{W.oneAtATime}</p>}
        {reading ? (
          <p>{W.reading}</p>
        ) : result?.kind === 'ours' || result?.kind === 'other' ? (
          <div className="rounded-lg border border-border-default bg-bg-surface p-4 space-y-3">
            <p className="text-text-primary">{result.kind === 'ours' ? W.ours : otherToolLine(result.fields.creatorTool)}</p>
            <dl className="grid grid-cols-1 sm:grid-cols-[max-content_1fr] gap-x-4 gap-y-1">
              {markRows(result.fields)
                .filter((r) => result.kind === 'ours' || r.label !== W.madeWith)
                .map((r) => (
                  <div key={r.label} className="contents">
                    <dt className="text-text-muted">{r.label}:</dt>
                    <dd className="break-words mb-1 sm:mb-0">{r.value}</dd>
                  </div>
                ))}
            </dl>
            {id && (
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span><span className="text-text-muted">{W.fileId}:</span> <span title={id}>{shortId(id)}</span></span>
                <button
                  type="button"
                  onClick={() => void copy()}
                  className="min-h-6 min-w-6 pointer-coarse:min-h-11 px-2 rounded border border-border-default text-xs text-accent-amber hover:border-accent-amber"
                >
                  {copied ? W.copied : W.copy}
                </button>
              </p>
            )}
          </div>
        ) : result?.kind === 'none' ? (
          <p>{W.none}</p>
        ) : result?.kind === 'not-png-gif' ? (
          <p>{W.notPngGif}</p>
        ) : result?.kind === 'unreadable' ? (
          <p>{W.unreadable}</p>
        ) : null}
      </div>
    </div>
  );
}
