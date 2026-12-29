'use client';

// "Erase area" with "Every frame" (DESIGN design/point-to-clean.md,
// 2026-12-27-093): a strip of the frames over the canvas, marking on each
// frame what the run under the pointer would do there. A frame can be
// pressed to leave it out (and back in); a frame the rule skips cannot.

import { FrameThumb } from '@/components/sprites/EditorFrameStrip';
import type { EveryFramePlan } from '@/lib/eraseEveryFrame';
import { EVERY_FRAME_WORDS as W, type EveryTileState } from '@/lib/eraseEveryFrameWords';
import type { EditorFrame } from '@/lib/editorFrames';
import { frameShown, type EditorLayer } from '@/lib/editorLayers';

const LOOK: Record<EveryTileState, string> = {
  marked: 'border-2 border-accent-amber',
  skipped: 'border border-border-subtle opacity-40 cursor-not-allowed',
  empty: 'border border-border-subtle',
  'left-out': 'border-2 border-dashed border-text-muted',
  plain: 'border border-border-subtle',
};

export default function EveryFrameStrip({
  frames,
  layers,
  width,
  height,
  plan,
  leftOut,
  onToggle,
}: {
  frames: readonly EditorFrame[];
  layers: readonly EditorLayer[];
  width: number;
  height: number;
  plan: EveryFramePlan | null;
  leftOut: ReadonlySet<string>;
  onToggle: (frameId: string) => void;
}) {
  return (
    <div role="group" aria-label={W.strip} className="flex gap-1 overflow-x-auto max-w-[calc(100vw-2rem)] p-1 rounded-xl bg-bg-primary/90 backdrop-blur-sm border border-border-subtle" data-every-strip="">
      {frames.map((f, i) => {
        const fromPlan = W.tileState(plan, i);
        // A frame left out shows so before anything is marked too.
        const state: EveryTileState = leftOut.has(f.id) ? 'left-out' : fromPlan === 'left-out' ? 'plain' : fromPlan;
        const n = i + 1;
        const label = state === 'marked' ? W.tile.marked(n) : state === 'skipped' ? W.tile.skipped(n) : state === 'empty' ? W.tile.empty(n) : state === 'left-out' ? W.tile.leftOut(n) : W.tile.plain(n);
        return (
          <button
            key={f.id}
            type="button"
            aria-label={label}
            title={label}
            aria-pressed={state === 'left-out'}
            aria-disabled={state === 'skipped' || undefined}
            onClick={() => {
              if (state !== 'skipped') onToggle(f.id);
            }}
            className={`shrink-0 flex items-center justify-center w-10 h-10 pointer-coarse:w-11 pointer-coarse:h-11 rounded ${LOOK[state]}`}
            data-every-tile={i}
            data-state={state}
          >
            <FrameThumb pixels={frameShown(f, layers, width, height)} width={width} height={height} box={32} />
          </button>
        );
      })}
    </div>
  );
}
