'use client';

// The accepted character follows Room to move's size (DESIGN 2026-12-03-026):
// G4 puts the action after Use This, so a size set by an action, the slider
// or Use re-fits the accepted character from Auto-Prep's base, the same fit
// Auto-Prep makes (fitToTransparentSquarePadded), and the card, the preview
// and the image sent all follow. A character with pixel edits, or one kept
// from before Room to move, has no base: sizePlan says 'reprep' and the card
// offers "Prepare at {pct}%" instead, as it does after a re-fit that fails
// (AUDIT headroom r1 L1). The decisions and the re-fit itself are
// animateCharacter.ts's (sizePlan, runRefit, refitPending), which the offline
// test drives; this hook only runs it and cancels it on any change.

import { useEffect } from 'react';
import { runRefit, type AcceptedCharacter, type UpdateCharacterState } from '@/lib/animateCharacter';
import { fitToTransparentSquarePadded, loadImage } from '@/lib/spriteUtils';

export { refitPending } from '@/lib/animateCharacter';

export function useCharacterRefit(
  character: AcceptedCharacter | null,
  characterSizePct: number,
  update: UpdateCharacterState
): void {
  useEffect(() => {
    if (!character) return;
    let cancelled = false;
    void runRefit(character, characterSizePct, { load: loadImage, fit: fitToTransparentSquarePadded }, update, () => cancelled);
    return () => {
      cancelled = true;
    };
  }, [character, characterSizePct, update]);
}
