// The result check on the Animate card (design/tickets/result-check.md,
// draft 2, sections 2 and 3; HQ 2026-12-23-018, -041; since HQ 2026-12-27-018
// one check only, leftover background; the words DESIGN's, 2026-12-27-024): the library's flags
// on sheet frames turned into places in the strip as it stands, the words,
// the marks on the tiles, and Take out with its way back; since HQ
// 2026-12-29-407 the three look checks too (a color gone or new, drift, an
// odd frame: DESIGN 2026-12-29-405's lines, each with "Not a problem" and no
// fix button). Pure: no React, no DOM, no store. The card holds the state (what was answered, what was taken
// out) and calls checkView on every render, so the numbers follow every
// Remove, move and Duplicate.

import type { LoopSequence } from '@/lib/loopSequence';
import type { DriftCause, LookFlags } from '@/lib/resultCheck';

/** The Attack style: a slash arc sits on the outside like leftover background. */
export const ATTACK_STYLE = 'rd_advanced_animation__attack';
/** The Destroy style: its pieces sit on the outside like leftover background. */
export const DESTROY_STYLE = 'rd_advanced_animation__destroy';

/** Whether the card looks for leftover background on a result of this style:
 *  every style but Attack and Destroy (HQ 2026-12-27-018 item 3). */
export function leftoverCheckOn(style: string | null | undefined): boolean {
  return style !== ATTACK_STYLE && style !== DESTROY_STYLE;
}

/** The card's one check (HQ 2026-12-27-018): the library's "the character
 *  changed" is not shown. */
export type FlagReason = 'leftover';

/** The look checks (HQ 2026-12-29-404 item 2, -407; DESIGN 2026-12-29-405),
 *  in DESIGN's order: their lines show in it. */
export type LookReason = 'vanish' | 'appear' | 'drift' | 'odd';
export const LOOK_ORDER: readonly LookReason[] = ['vanish', 'appear', 'drift', 'odd'];
/** What a look line says: its check, or for drift the cause found. */
export type LookMark = 'vanish' | 'appear' | DriftCause | 'odd';
/** Why a tile is marked. */
export type MarkReason = FlagReason | LookMark;

/** Loops that stay in place: the drift lines are on for these only (HQ -407),
 *  and their frames wrap around. */
const IN_PLACE_STYLES = new Set([
  'rd_advanced_animation__walking',
  'rd_advanced_animation__idle',
  'rd_advanced_animation__subtle_motion',
]);

/** Which look checks run, by the result's action (BUILD-2's tuning on 288
 *  good animations, Dec 29): drift and sideways on loops in place only (HQ
 *  -407); the extra color off on Attack and Destroy, whose slashes, flashes
 *  and sparks are colors the other frames lack on purpose (HQ -407; our own
 *  sword swing names its slash); the vanishing color off on Destroy, whose
 *  colors go as it breaks (5 of 25 good ones named); the odd frame off on
 *  Attack, whose swings are far apart (6 of 102 named). */
export interface LookGates {
  vanish: boolean;
  appear: boolean;
  drift: boolean;
  sideways: boolean;
  odd: boolean;
  /** The frames loop: the last one's neighbor is the first. */
  loops: boolean;
}

export function lookChecksFor(style: string | null | undefined): LookGates {
  const inPlace = !!style && IN_PLACE_STYLES.has(style);
  return {
    vanish: style !== DESTROY_STYLE,
    appear: style !== ATTACK_STYLE && style !== DESTROY_STYLE,
    drift: inPlace,
    sideways: inPlace,
    odd: style !== ATTACK_STYLE,
    loops: inPlace,
  };
}

/** The library's flags, as sheet frames (0-based). */
export interface CheckFlags {
  leftover: readonly number[];
}

/** The lines answered with "Not a problem", for this result. */
export interface CheckDismissed {
  leftover: boolean;
}

/** One press of Take out, and what it needs to put the frames back. */
export interface TakenOut {
  /** The loop just before the press. */
  before: LoopSequence;
  /** The loop the press made. */
  after: LoopSequence;
  /** The sheet frames taken out, one entry per place (copies included). */
  removed: number[];
  /** The places taken out, in words, as they were at the press. */
  words: string;
}

/** A button and the sheet frames it acts on. */
export interface CheckButton {
  label: string;
  frames: number[];
}

export type CheckBlock =
  | { kind: 'none' }
  | {
      kind: 'lines';
      lines: { reason: FlagReason; text: string }[];
      /** Clean the marked frames in place, first (HQ 2026-12-27-023). */
      clean: CheckButton;
      /** Take them out of the loop, second. */
      button: CheckButton;
    }
  | { kind: 'most'; text: string; clean: CheckButton }
  | { kind: 'tookOut'; text: string }
  | {
      kind: 'cleaned';
      text: string;
      /** Frames the check still marks after the clean: Take out for them
       *  (null when it would leave too little), Not a problem and Undo
       *  cleaning, and no second Clean. Null when none is left. */
      left: { button: CheckButton | null } | null;
      /** It left pink that may be art: "See it in the editor" under the line. */
      see?: boolean;
    };

export interface CheckView {
  block: CheckBlock;
  /** One entry per place in the strip: the reason its tile is marked, or null. */
  marks: (FlagReason | null)[];
}

export const LEFTOVER_TILE = 'may show leftover background';
/** DESIGN 2026-12-29-405's lines, after the frames named. */
const LOOK_TAIL: Record<LookMark, string> = {
  vanish: 'may be missing a color the other frames have, such as a glove or a trim.',
  appear: "may have a color the other frames don't.",
  feet: 'may stand higher or lower than the others, so the character can bob in place.',
  size: 'may be taller or shorter than the others.',
  sideways: 'may sit off to one side of the others, so the character can slide in place.',
  odd: 'may not match the frames on either side of it.',
};
/** The tiles' short forms (DESIGN -405). */
const LOOK_TILE: Record<LookMark, string> = {
  vanish: 'may be missing a color',
  appear: 'may have an extra color',
  feet: 'may stand higher or lower',
  size: 'may be a different size',
  sideways: 'may sit to one side',
  odd: 'may not match its neighbors',
};
export const NOT_A_PROBLEM = 'Not a problem';
export const PUT_BACK = 'Put them back';
export const TAKE_OUT_FALLBACK = 'Take out these frames';
/** The clean button: the sheet check's fix name, so the same act has the
 *  same name on both pages (DESIGN 2026-12-27-024). */
export const CLEAN = 'Clean leftover background';
/** The way back after Clean. */
export const UNDO_CLEAN = 'Undo cleaning';
/** Under the card's line when its Clean left pink that may be art: the
 *  result, opened in the editor with the marks showing (DESIGN's ticket
 *  leftover-on-open, section 8.1; HQ 2026-12-30-089). */
export const SEE_IN_EDITOR = 'See it in the editor';
/** Said where the after-Clean line would go when the picture changed while
 *  Clean read it, on the card and in the editor (section 8.2). */
export const CHANGED_WHILE_LINE = 'The picture changed while Clean was working, so nothing was cleaned. Press it again.';
/** The Clean button's words while a clean takes longer than a blink
 *  (HQ 2026-12-30-069); DESIGN sets the final words. */
export const CLEANING_LABEL = 'Cleaning…';
/** How long a clean may run before its button says it is working. */
export const CLEAN_BUSY_MS = 200;
/** Under the "Most frames" line when a Clean changed nothing (DESIGN
 *  2026-12-27-046). */
export const CLEAN_MISSED_MOST = 'Cleaning changed nothing in most frames.';
/** A longer button label reads TAKE_OUT_FALLBACK. */
export const TAKE_OUT_MAX = 40;
/** What the leftover looks like: the card finds the fill's pink only. */
const LEFTOVER_TAIL = 'may still have bits of the old background, such as a pink fringe or pink specks near your character.';
/** The line when taking the marked frames out would leave too little to
 *  play: Clean keeps every frame, so it is offered with this line. */
export const MOST_LINE = `Most frames ${LEFTOVER_TAIL}`;
/** After the cleaned line, when the card has Download as delivered. */
const AS_DELIVERED = 'Download as delivered keeps them as they came.';
/** After the cleaned line, when the clean held back pink close to the
 *  character's own colors (DESIGN 2026-12-27-036). */
const HELD_BACK = "Pink close to your character's own colors was left alone.";

const LINE_TAIL: Record<FlagReason, string> = {
  leftover: LEFTOVER_TAIL,
};

/**
 * Frame numbers (from 1) in words: "frame 2", "frames 1 to 3",
 * "frames 1, 2 and 5", "frames 1 to 3 and 7 to 12". A run of three or more
 * reads "a to b"; one or two next to each other are named one by one.
 */
export function frameListWords(nums: readonly number[]): string {
  const sorted = [...new Set(nums)].sort((a, b) => a - b);
  if (sorted.length === 0) return '';
  if (sorted.length === 1) return `frame ${sorted[0]}`;
  const items: string[] = [];
  let i = 0;
  while (i < sorted.length) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    if (j - i >= 2) items.push(`${sorted[i]} to ${sorted[j]}`);
    else for (let k = i; k <= j; k++) items.push(String(sorted[k]));
    i = j + 1;
  }
  const list = items.length === 1 ? items[0] : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
  return `frames ${list}`;
}

const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** A check's line, for its places (from 1): "Frames 1 to 3 may show ...". */
export function lineFor(reason: FlagReason, nums: readonly number[]): string {
  return `${capital(frameListWords(nums))} ${LINE_TAIL[reason]}`;
}

/** The button: "Take out frames 1 to 3", or TAKE_OUT_FALLBACK when longer than TAKE_OUT_MAX. */
export function takeOutLabel(nums: readonly number[]): string {
  const label = `Take out ${frameListWords(nums)}`;
  return label.length > TAKE_OUT_MAX ? TAKE_OUT_FALLBACK : label;
}

/** The line after Clean, for the places cleaned (from 1). */
export function cleanedLine(nums: readonly number[]): string {
  return cleanedText(frameListWords(nums));
}

/** Says what was done, not that the frames are clear (AUDIT 2026-12-27-028
 *  L2; DESIGN 2026-12-27-036): pink close to the character's own colors is
 *  left alone, and said when the clean held some back. */
function cleanedText(words: string, heldBack = false, asDelivered = false): string {
  const more = [heldBack ? HELD_BACK : '', asDelivered ? AS_DELIVERED : ''].filter(Boolean);
  return [`Cleaned the pink the check found in ${words}. Download saves the cleaned frames.`, ...more].join(' ');
}

/** The card's line when its Clean left pink that may be part of the
 *  animation (DESIGN's ticket leftover-on-open, sections 8.1 and 8.3), for
 *  the places it left it in (from 1): what it cleaned first, or, when it left
 *  more than it took, what it left first. */
export function askedCleanedLine(pixels: number, asked: number, nums: readonly number[]): string {
  const left = `Some pink in ${frameListWords(nums)} was left, because it may be part of the animation.`;
  if (asked > pixels) return `${left} ${capital(pixelsWords(pixels))} ${pixels === 1 ? 'was' : 'were'} cleaned.`;
  return `Cleaned ${pixelsWords(pixels)}. ${left}`;
}

/** When Clean took nothing and left pink that may be art (section 8.1, in
 *  place of "Cleaning changed nothing" on these sheets only). */
export function askedNothingLine(nums: readonly number[]): string {
  return `Nothing cleaned: the pink in ${frameListWords(nums)} may be part of the animation, so it was left.`;
}

function pixelsWords(n: number): string {
  return `${n.toLocaleString('en-US')} ${n === 1 ? 'pixel' : 'pixels'}`;
}

/** Under the line when a Clean changed nothing, for the places it named
 *  (from 1): REV 2026-12-27-042 H1, DESIGN 2026-12-27-046. */
export function cleanMissedLine(nums: readonly number[]): string {
  return `Cleaning changed nothing in ${frameListWords(nums)}.`;
}

/** The line for frames the check still marks after a clean (from 1). */
export function notReachedLine(nums: readonly number[]): string {
  return `Cleaning did not reach ${frameListWords(nums)}.`;
}

/** A clean the card holds: the words of the places it named, the sheet
 *  frames the check still marks after it, whether it held back pink close
 *  to the character's own colors, and whether the card has Download as
 *  delivered. */
export interface CleanedView {
  words: string;
  left: readonly number[];
  heldBack?: boolean;
  asDelivered?: boolean;
  /** What it cleaned and left, for section 8.1's line: pixels changed,
   *  pixels left, and the sheet frames it left pink in. */
  pixels?: number;
  asked?: number;
  askedFrames?: readonly number[];
}

/** The line after a press, from the words of the places taken out. */
export function tookOutLine(nums: readonly number[]): string {
  return tookOutText(frameListWords(nums));
}

function tookOutText(words: string): string {
  return `Took out ${words}. Download saves the frames that are left.`;
}

/** A tile's label: "Frame 3", or with its reason after its place. */
export function tileLabel(pos: number, reason: MarkReason | null): string {
  const place = `Frame ${pos + 1}`;
  if (reason === null) return place;
  return `${place}, ${reason === 'leftover' ? LEFTOVER_TILE : LOOK_TILE[reason]}`;
}

/** A look line, for its places (from 1). A frame copied by hand is named at
 *  each place, and the odd line then says "them". */
export function lookLineFor(mark: LookMark, nums: readonly number[]): string {
  const tail = mark === 'odd' && new Set(nums).size > 1 ? LOOK_TAIL.odd.replace('of it.', 'of them.') : LOOK_TAIL[mark];
  return `${capital(frameListWords(nums))} ${tail}`;
}

/** A look line on the card. */
export interface LookLine {
  reason: LookReason;
  mark: LookMark;
  text: string;
  /** The color, for the square after the line ('#RRGGBB'); null for drift
   *  and the odd frame. */
  color: string | null;
  /** The sheet frame the check named. */
  frame: number;
}

/** "Not a problem" on a look line: by check, the sheet frame it named then.
 *  The line comes back when the check names another frame (after an edit). */
export type LookDismissed = Partial<Record<LookReason, number>>;

/**
 * The look lines and their marks, for the loop as it stands: each check's
 * frame named at its places (none when it is out of the loop), in DESIGN's
 * order, unless answered for that frame. One mark a tile, the first line's.
 */
export function lookView(looks: LookFlags, seq: LoopSequence, dismissed: LookDismissed): { lines: LookLine[]; marks: (LookMark | null)[] } {
  const lines: LookLine[] = [];
  const markOf = new Map<number, LookMark>();
  for (const reason of LOOK_ORDER) {
    const found = looks[reason];
    if (!found || dismissed[reason] === found.frame) continue;
    const at = placesOf(seq.order, [found.frame]);
    if (at.length === 0) continue;
    const mark: LookMark = reason === 'drift' && looks.drift ? looks.drift.cause : (reason as Exclude<LookReason, 'drift'>);
    const color = reason === 'vanish' || reason === 'appear' ? (looks[reason]?.color ?? null) : null;
    lines.push({ reason, mark, text: lookLineFor(mark, at.map((p) => p + 1)), color, frame: found.frame });
    if (!markOf.has(found.frame)) markOf.set(found.frame, mark);
  }
  return { lines, marks: seq.order.map((f) => markOf.get(f) ?? null) };
}

/** The places (0-based) in `order` that hold any of `frames`. */
export function placesOf(order: readonly number[], frames: readonly number[]): number[] {
  const set = new Set(frames);
  const out: number[] = [];
  order.forEach((f, pos) => {
    if (set.has(f)) out.push(pos);
  });
  return out;
}

/** True when taking `flagged` places out of `total` would leave fewer than
 *  3 frames, or fewer than a third of them: then there is no button. */
export function mostFlagged(total: number, flagged: number): boolean {
  const left = total - flagged;
  return left < 3 || left * 3 < total;
}

/**
 * Takes every place holding one of `frames` out of the loop's order, as one
 * change; speed and ping-pong stay. Frames not in the order (removed by
 * hand) are skipped. Never leaves the order empty: then nothing changes.
 */
export function takeOut(seq: LoopSequence, frames: readonly number[]): TakenOut {
  const set = new Set(frames);
  const places = placesOf(seq.order, frames);
  const kept = seq.order.filter((f) => !set.has(f));
  const removed = seq.order.filter((f) => set.has(f));
  const after = kept.length === 0 ? { ...seq, order: [...seq.order] } : { ...seq, order: kept };
  return {
    before: seq,
    after,
    removed: kept.length === 0 ? [] : removed,
    words: frameListWords(places.map((p) => p + 1)),
  };
}

const sameSequence = (a: LoopSequence, b: LoopSequence) =>
  a.fps === b.fps && a.pingPong === b.pingPong && a.order.length === b.order.length && a.order.every((f, i) => f === b.order[i]);

/**
 * Puts the frames of a press back. With the loop as the press left it, the
 * order before the press comes back exactly (a hand reorder before it
 * included). If the loop changed since, only those frames go back, each
 * next to its sheet neighbors (before the first entry with a later sheet
 * frame, else at the end), and every other change stays.
 */
export function putBack(taken: TakenOut, current: LoopSequence): LoopSequence {
  if (sameSequence(current, taken.after)) return { ...taken.before, order: [...taken.before.order] };
  const order = [...current.order];
  for (const f of [...taken.removed].sort((a, b) => a - b)) {
    const at = order.findIndex((e) => e > f);
    if (at < 0) order.push(f);
    else order.splice(at, 0, f);
  }
  return { ...current, order };
}

/** A press's "Took out" line holds while none of its frames is back in the
 *  loop (a Reset brings them back, and the lines with them). */
export function takenOutHolds(taken: TakenOut, current: LoopSequence): boolean {
  const removed = new Set(taken.removed);
  return removed.size > 0 && !current.order.some((f) => removed.has(f));
}

/**
 * What the card shows for its check: the block under the strip and the marks
 * on its tiles, for the loop as it stands. A line shows while it has places
 * and is not answered; Clean and the button act on the frames of the lines
 * showing; with too few frames left there is one line and Clean only, since
 * cleaning keeps every frame. `cleaned` is the clean the card holds, while
 * its picture is the one shown: then the block says so, with Undo cleaning;
 * frames the check still marks after it keep their marks and get their own
 * line, Take out and Not a problem, and no second Clean. A Take out made
 * after the clean shows its line until its frames are back.
 */
export function checkView(
  flags: CheckFlags,
  seq: LoopSequence,
  dismissed: CheckDismissed,
  taken: TakenOut | null,
  cleaned: CleanedView | null = null
): CheckView {
  if (cleaned !== null) {
    const still = new Set(dismissed.leftover ? [] : cleaned.left);
    const marks = seq.order.map((f) => (still.has(f) ? ('leftover' as const) : null));
    if (taken && takenOutHolds(taken, seq)) {
      return { block: { kind: 'tookOut', text: tookOutText(taken.words) }, marks };
    }
    // Pink left because it may be art (DESIGN's ticket leftover-on-open,
    // sections 8.1 and 8.3): said in place of the cleaned line, with the way
    // into the editor; frames it leaves keep their marks, and no Take out.
    const askedAt = placesOf(seq.order, cleaned.askedFrames ?? []);
    if (askedAt.length > 0 && (cleaned.asked ?? 0) > 0) {
      const more = [cleaned.heldBack === true ? HELD_BACK : '', cleaned.asDelivered === true ? AS_DELIVERED : ''].filter(Boolean);
      const text = [askedCleanedLine(cleaned.pixels ?? 0, cleaned.asked ?? 0, askedAt.map((p) => p + 1)), ...more].join(' ');
      return { block: { kind: 'cleaned', text, left: null, see: true }, marks };
    }
    const at = placesOf(seq.order, [...still]);
    if (at.length === 0) {
      const text = cleanedText(cleaned.words, cleaned.heldBack === true, cleaned.asDelivered === true);
      return { block: { kind: 'cleaned', text, left: null }, marks };
    }
    const frames = [...still].filter((f) => seq.order.includes(f)).sort((a, b) => a - b);
    const nums = at.map((p) => p + 1);
    const button = mostFlagged(seq.order.length, at.length) ? null : { label: takeOutLabel(nums), frames };
    return { block: { kind: 'cleaned', text: notReachedLine(nums), left: { button } }, marks };
  }
  const reasonOf = new Map<number, FlagReason>();
  if (!dismissed.leftover) for (const f of flags.leftover) reasonOf.set(f, 'leftover');
  const marks = seq.order.map((f) => reasonOf.get(f) ?? null);

  if (taken && takenOutHolds(taken, seq)) {
    return { block: { kind: 'tookOut', text: tookOutText(taken.words) }, marks };
  }

  const lines: { reason: FlagReason; text: string }[] = [];
  const places: number[] = [];
  const frames: number[] = [];
  for (const reason of ['leftover'] as const) {
    if (dismissed[reason]) continue;
    const own = flags[reason].filter((f) => reasonOf.get(f) === reason);
    const at = placesOf(seq.order, own);
    if (at.length === 0) continue;
    lines.push({ reason, text: lineFor(reason, at.map((p) => p + 1)) });
    places.push(...at);
    frames.push(...own.filter((f) => seq.order.includes(f)));
  }
  if (lines.length === 0) return { block: { kind: 'none' }, marks };
  const sortedFrames = [...new Set(frames)].sort((a, b) => a - b);
  const clean = { label: CLEAN, frames: sortedFrames };
  if (mostFlagged(seq.order.length, places.length)) {
    return { block: { kind: 'most', text: MOST_LINE, clean }, marks };
  }
  return {
    block: { kind: 'lines', lines, clean, button: { label: takeOutLabel(places.map((p) => p + 1)), frames: sortedFrames } },
    marks,
  };
}
