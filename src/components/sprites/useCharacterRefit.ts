'use client';

// The accepted character follows Room to move's size (DESIGN 2026-12-03-026):
// G4 puts the action after Use This, so a size set by an action, the slider
// or Use re-fits the accepted character from Auto-Prep's base, the same fit
// Auto-Prep makes (fitToTransparentSquareWhole), and the card, the preview
// and the image sent all follow. A character with pixel edits, or one kept
// from before Room to move, has no base: sizePlan says 'reprep' and the card
// offers "Prepare at {pct}%" instead, as it does after a re-fit that fails
// (AUDIT headroom r1 L1). It follows "Where it stands" too (headroom Part 2):
// re-fitted from the base, or, with no base, moved as it stands (placeWhole),
// edits and all. The decisions and the re-fit itself are animateCharacter.ts's
// (sizePlan, placePlan, runRefit, refitPending), which the offline tests
// drive; this hook only runs it and cancels it on any change.

import { useEffect } from 'react';
import { runRefit, type AcceptedCharacter, type UpdateCharacterState } from '@/lib/animateCharacter';
import type { Anchor } from '@/lib/pixelFit';
import { fitToTransparentSquareWhole, loadImage, placeWhole } from '@/lib/spriteUtils';

export { refitPending } from '@/lib/animateCharacter';

export function useCharacterRefit(
  character: AcceptedCharacter | null,
  characterSizePct: number,
  anchor: Anchor,
  update: UpdateCharacterState
): void {
  useEffect(() => {
    if (!character) return;
    let cancelled = false;
    void runRefit(character, characterSizePct, { load: loadImage, fit: fitToTransparentSquareWhole, place: placeWhole }, update, () => cancelled, anchor);
    return () => {
      cancelled = true;
    };
  }, [character, characterSizePct, anchor, update]);
}
