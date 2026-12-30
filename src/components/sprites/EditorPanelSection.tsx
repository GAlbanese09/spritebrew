'use client';

/**
 * One section of the editor's side column (DESIGN design/editor-panel.md,
 * pick 4): a heading that folds the section, with an optional count (the
 * layers), and the section's body. A folded body stays mounted and hidden,
 * so a half-typed name or an open menu inside it is still there when the
 * section opens again. Draw does not fold: its heading is plain text.
 */

import { useId, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';

const FOCUS_RING = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-amber';
const HEADING = 'text-[10px] font-mono uppercase tracking-wider';

export default function EditorPanelSection({
  id,
  title,
  open,
  onToggle,
  count,
  children,
  bodyProps,
  action,
}: {
  id: string;
  title: string;
  open: boolean;
  /** Left out for a section that does not fold. */
  onToggle?: () => void;
  /** Shown beside the title, as "Layers 2". */
  count?: number;
  children: ReactNode;
  /** Spread on the body, as the tool cards' hover handling needs. */
  bodyProps?: Record<string, unknown>;
  /** Beside the heading, while the section is open: the Layers section's
   *  "Layer menu" (DESIGN 2026-12-29-165, 3). Outside the heading, so the
   *  heading stays one button. */
  action?: ReactNode;
}) {
  const uid = useId();
  const headId = `${uid}-head`;
  const bodyId = `${uid}-body`;
  const countText = count !== undefined ? <span className="normal-case tracking-normal text-[11px] text-text-muted tabular-nums">{count}</span> : null;
  return (
    <section
      data-panel-section={id}
      data-open={open ? '' : undefined}
      aria-labelledby={headId}
      className="flex flex-col rounded border border-border-subtle"
    >
      {onToggle ? (
        <div className="relative flex items-center">
        <h2 className="m-0 flex-1 min-w-0">
          <button
            id={headId}
            type="button"
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={onToggle}
            className={`flex w-full items-center justify-between gap-2 px-2.5 py-2 min-h-8 pointer-coarse:min-h-11 rounded ${HEADING} text-text-secondary hover:text-text-primary hover:bg-bg-hover cursor-pointer ${FOCUS_RING}`}
          >
            <span>{title}</span>
            <span className="flex items-center gap-2">
              {countText}
              <ChevronRight size={12} aria-hidden="true" className={`transition-transform ${open ? 'rotate-90' : ''}`} />
            </span>
          </button>
        </h2>
        {open && action && <div className="flex shrink-0 pr-1">{action}</div>}
        </div>
      ) : (
        <h2 id={headId} className={`m-0 flex items-center justify-between gap-2 px-2.5 pt-2 pb-1 ${HEADING} text-text-secondary`}>
          <span>{title}</span>
          {countText}
        </h2>
      )}
      <div id={bodyId} hidden={!open} {...bodyProps} className="flex flex-col gap-2 px-2.5 pb-2.5">
        {children}
      </div>
    </section>
  );
}
