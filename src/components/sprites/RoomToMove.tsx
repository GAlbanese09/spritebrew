'use client';

// "Room to move" (design/tickets/animate-headroom.md, Part 1, placed by
// DESIGN 2026-12-03-026): step 2, under Action, since the size follows the
// action and G4 puts the action after Use This. A preview of the frame as it
// will be sent, the character size slider (50 to 100 in steps of 5, 100
// fills the frame) and the action's suggestion with Use. Before a character
// is ready, the preview marks the size as a dashed box, so it can be chosen
// first.

import { useId, useRef } from 'react';
import { MAX_CHARACTER_SIZE_PCT, MIN_CHARACTER_SIZE_PCT } from '@/lib/animateConfig';
import { ROOM_TO_MOVE_HELP, ROOM_TO_MOVE_LABEL, sizeValueText, suggestedLine, suggestionButtonLabel, usedLine } from '@/lib/roomToMove';
import type { PixelFit } from '@/lib/pixelFit';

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
}

export default function RoomToMove({
  characterSizePct,
  onCharacterSizePctChange,
  suggestion,
  previewDataUrl,
  frameSize,
  fit,
}: RoomToMoveProps) {
  const id = useId();
  const sliderId = `${id}-size`;
  const helpId = `${id}-help`;
  const suggestedId = `${id}-suggested`;
  const sliderRef = useRef<HTMLInputElement>(null);
  const atSuggestion = characterSizePct === suggestion.pct;
  const used = usedLine(fit, characterSizePct, frameSize);
  const inner = Math.max(1, Math.round(ROOM_PREVIEW_BOX * (characterSizePct / 100)));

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
                left: Math.round((ROOM_PREVIEW_BOX - inner) / 2),
                top: Math.round((ROOM_PREVIEW_BOX - inner) / 2),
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
    </div>
  );
}
