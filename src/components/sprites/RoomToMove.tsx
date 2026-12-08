'use client';

// "Room to move" (design/tickets/animate-headroom.md, Part 1, placed by
// DESIGN 2026-12-03-026): step 2, under Action, since the size follows the
// action and G4 puts the action after Use This. A preview of the frame as it
// will be sent, the character size slider (50 to 100 in steps of 5, 100
// fills the frame) and the action's suggestion with Use. Before a character
// is ready, the preview marks the size as a dashed box, so it can be chosen
// first. Under it, "Where it stands" (headroom Part 2; DESIGN 2026-12-08-012):
// Centered, the default, or On the ground, in the Version switch's style;
// the preview, and the dashed box before a character, follow it.

import { useId, useRef } from 'react';
import { MAX_CHARACTER_SIZE_PCT, MIN_CHARACTER_SIZE_PCT } from '@/lib/animateConfig';
import {
  ROOM_TO_MOVE_HELP,
  ROOM_TO_MOVE_LABEL,
  WHERE_IT_STANDS_LABEL,
  WHERE_IT_STANDS_OPTIONS,
  sizeValueText,
  suggestedLine,
  suggestionButtonLabel,
  unmovedLine,
  usedLine,
} from '@/lib/roomToMove';
import { groundGap, type Anchor, type PixelFit } from '@/lib/pixelFit';

/** The preview's box, in CSS pixels: a whole-number zoom of a 32, 64 or 128
 *  frame, and a half of a 256 one. */
export const ROOM_PREVIEW_BOX = 128;

interface RoomToMoveProps {
  characterSizePct: number;
  onCharacterSizePctChange: (pct: number) => void;
  /** The action's display name and its suggested size. */
  suggestion: { action: string; pct: number };
  /** The image that will be sent (the accepted character), or null. */
  previewDataUrl: string | null;
  /** The frame size, selectedResolution. */
  frameSize: number;
  /** How the accepted character was fitted (whole pixels), or null: the
   *  Used line says any size other than the setting, and a shrink. */
  fit: PixelFit | null;
  /** Where it stands: Centered or On the ground. */
  anchor: Anchor;
  onAnchorChange: (anchor: Anchor) => void;
}

export default function RoomToMove({
  characterSizePct,
  onCharacterSizePctChange,
  suggestion,
  previewDataUrl,
  frameSize,
  fit,
  anchor,
  onAnchorChange,
}: RoomToMoveProps) {
  const id = useId();
  const sliderId = `${id}-size`;
  const helpId = `${id}-help`;
  const suggestedId = `${id}-suggested`;
  const standsId = `${id}-stands`;
  const sliderRef = useRef<HTMLInputElement>(null);
  const atSuggestion = characterSizePct === suggestion.pct;
  const used = usedLine(fit, characterSizePct, frameSize);
  const inner = Math.max(1, Math.round(ROOM_PREVIEW_BOX * (characterSizePct / 100)));
  // The dashed box stands as the figure will: on the ground, the frame's gap
  // scaled to the preview, but never higher than centred (DESIGN -030 1).
  const markGap = Math.round((ROOM_PREVIEW_BOX * groundGap(frameSize)) / frameSize);
  const markCentre = Math.round((ROOM_PREVIEW_BOX - inner) / 2);
  const markOnGround = anchor === 'ground';
  // A move of the character that could not be made (DESIGN -030 2).
  const unmoved = fit && fit.frame === frameSize && fit.unmoved === anchor ? unmovedLine(anchor) : null;

  return (
    <div data-room-to-move className="mt-4 space-y-2">
      <label htmlFor={sliderId} className="block text-xs font-mono text-text-secondary">
        {ROOM_TO_MOVE_LABEL}
      </label>
      <p id={helpId} className="text-xs font-mono text-text-secondary">
        {ROOM_TO_MOVE_HELP}
      </p>
      <div className="flex items-center gap-4 max-[480px]:flex-col max-[480px]:items-start">
        <div
          data-room-preview
          className="relative flex-shrink-0 border border-border-strong"
          style={{
            width: ROOM_PREVIEW_BOX + 2,
            height: ROOM_PREVIEW_BOX + 2,
            backgroundImage: 'repeating-conic-gradient(#2a2a33 0% 25%, #1c1c22 0% 50%)',
            backgroundSize: '16px 16px',
          }}
        >
          {previewDataUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={previewDataUrl}
              alt={`The frame as it will be sent, ${frameSize} by ${frameSize}`}
              width={ROOM_PREVIEW_BOX}
              height={ROOM_PREVIEW_BOX}
              className="block"
              style={{ imageRendering: 'pixelated', width: ROOM_PREVIEW_BOX, height: ROOM_PREVIEW_BOX }}
            />
          ) : (
            <div
              data-room-mark
              aria-hidden="true"
              className="absolute border border-dashed border-accent-amber"
              style={{
                width: inner,
                height: inner,
                left: markOnGround ? Math.floor((ROOM_PREVIEW_BOX - inner) / 2) : markCentre,
                top: markOnGround ? Math.max(markCentre, ROOM_PREVIEW_BOX - markGap - inner) : markCentre,
              }}
            />
          )}
        </div>
        <div className="flex-1 min-w-0 w-full space-y-1">
          <span className="block text-xs font-mono text-text-secondary">Character size</span>
          <div className="flex items-center gap-3">
            <input
              ref={sliderRef}
              id={sliderId}
              type="range"
              min={MIN_CHARACTER_SIZE_PCT}
              max={MAX_CHARACTER_SIZE_PCT}
              step={5}
              value={characterSizePct}
              onChange={(e) => onCharacterSizePctChange(Number(e.target.value))}
              aria-valuetext={sizeValueText(characterSizePct)}
              aria-describedby={`${helpId} ${suggestedId}`}
              className="flex-1 min-w-0 accent-[var(--accent-amber)] max-md:min-h-11 pointer-coarse:min-h-11"
            />
            <span data-room-value className="text-xs font-mono text-text-primary whitespace-nowrap">{sizeValueText(characterSizePct)}</span>
          </div>
          <p id={suggestedId} data-room-suggested className="text-xs font-mono text-text-secondary whitespace-nowrap">
            {suggestedLine(suggestion.action, suggestion.pct)}
            {!atSuggestion && (
              <>
                {' '}
                <button
                  type="button"
                  aria-label={suggestionButtonLabel(suggestion.pct)}
                  onClick={() => {
                    onCharacterSizePctChange(suggestion.pct);
                    sliderRef.current?.focus();
                  }}
                  className="relative inline-flex items-center min-h-6 max-md:min-h-11 pointer-coarse:min-h-11 px-1 underline text-accent-amber hover:text-text-primary cursor-pointer"
                >
                  Use
                </button>
              </>
            )}
          </p>
          {used && (
            <p data-room-used className={`text-xs font-mono ${used.amber ? 'text-accent-amber' : 'text-text-secondary'}`}>
              {used.text}
            </p>
          )}
        </div>
      </div>
      <div data-room-stands className="space-y-1">
        <span id={standsId} className="block text-xs font-mono text-text-secondary">
          {WHERE_IT_STANDS_LABEL}
        </span>
        <div
          role="group"
          aria-labelledby={standsId}
          className="flex gap-1 rounded-lg bg-bg-secondary p-1 w-fit max-[480px]:w-full"
        >
          {WHERE_IT_STANDS_OPTIONS.map(([value, label]) => {
            const selected = anchor === value;
            return (
              <button
                key={value}
                type="button"
                onClick={() => onAnchorChange(value)}
                aria-pressed={selected}
                className={`px-3 min-h-8 pointer-coarse:min-h-11 max-[480px]:flex-1 rounded-md text-xs font-mono whitespace-nowrap cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-amber ${selected ? 'bg-accent-amber text-bg-primary' : 'text-text-secondary hover:text-text-primary hover:bg-bg-hover'}`}
              >
                {label}
              </button>
            );
          })}
        </div>
        <p data-room-unmoved aria-live="polite" className="text-xs font-mono text-accent-amber">
          {unmoved}
        </p>
      </div>
    </div>
  );
}
