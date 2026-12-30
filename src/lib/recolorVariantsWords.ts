/**
 * Recolor variants: DESIGN's words (design/tickets/recolor-variants.md,
 * 1b3be681), drafts until HQ approves them. Pure, tested in
 * scripts/recolor-variants-test.mjs.
 */
import { brightnessReadout, hueReadout } from './paletteRamps';
import type { MakeState } from './recolorVariants';

const colorsLine = (n: number) => (n === 1 ? '1 color is not in a ramp and stays as it is.' : `${n} colors are not in a ramp and stay as they are.`);

export const RV_WORDS = {
  button: 'Make variants',
  /** Under the button, by its state; the percent is this art's own. */
  hint: (state: MakeState, percent: number): string | null => {
    switch (state) {
      case 'no-palette': return 'Set a project palette with a ramp to make variants.';
      case 'no-ramps': return 'Your project palette has no ramps yet. Use Show as ramps to make one.';
      case 'none': return "None of this art's colors are in a ramp. Snap it to the project palette first.";
      case 'low': return `Only ${percent}% of this art's pixels are in a ramp, so most of it will not change. Snap it to the project palette first.`;
      case 'ready': return `Recolors your ramps on copies of this sheet. ${percent}% of this art's pixels are in a ramp.`;
    }
  },
  /** HQ's honest limit, said before the press when the button is ready. */
  limit: 'Art with many near colors maps badly until it is snapped to the project palette.',
  heading: (sheet: string) => `Variants of ${sheet}`,
  under: 'Each is a recolored copy. Your sheet does not change.',
  original: 'Original',
  tileName: (name: string) => `${name}, variant`,
  add: '+ Add a variant',
  name: 'Name',
  ramp: (n: number) => `Ramp ${n}`,
  to: 'to',
  /** "Shift ramp"'s own readouts and words. */
  hueReadout,
  brightnessReadout,
  unchanged: 'Unchanged.',
  shiftIt: 'Shift it',
  loose: colorsLine,
  remove: 'Remove variant',
  download: 'Download',
  /** Under each variant's file name: its layout (DESIGN ticket draft 2). */
  layout: (file: string, frames: number) => `${file} · ${frames} ${frames === 1 ? 'frame' : 'frames'} in a row`,
  downloadAll: 'Download all (.zip)',
  done: 'Done',
  downloaded: (file: string) => `Downloaded ${file}.`,
  /** The reduced-motion stepper: the player's own labels (AnimationPlayer),
   *  and the readout (DESIGN 2026-12-29-058). */
  stepBack: 'Step back',
  stepForward: 'Step forward',
  frameOf: (n: number, of: number) => `Frame ${n} of ${of}`,
} as const;
