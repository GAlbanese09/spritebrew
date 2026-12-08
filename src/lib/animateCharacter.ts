// The Animate tab's character: the image Auto-Prep is working on, and the
// character the user accepted with Use This. Pure, no React, so the offline
// test (scripts/animate-character-test.mjs) can drive every transition.
//
// The rule (Second 049, Oct 16, 2026): an accepted character is never
// discarded by a resolution change, whatever caused it (a preset button, a
// template load, the restored config, the action's mode snap). A mismatch
// between the character and the selected resolution is derived from the two
// values and shown on the card; it changes no state. Only the user's own
// explicit act replaces the character: Use This on a new prep, Remove, a new
// upload, or a Send-to-Animator handoff. Cancelling a prep never touches the
// accepted character. An upload's or a handoff's late image decode can act
// only for the latest choice (IntentClock, below; Second 055).

import type { Anchor, PixelFit } from './pixelFit';

/** Auto-Prep's background-removal settings. */
export interface PrepSettings {
  skipBgRemoval: boolean;
  tolerance: number;
}

/** What Auto-Prep starts from: the upload or the handed-off sheet, with the
 *  settings Auto-Prep opens with. */
export interface PrepSource extends PrepSettings {
  dataUrl: string;
  width: number;
  height: number;
}

/** What Use This reported about the accepted image. */
export interface AcceptedPrep extends PrepSettings {
  /** The user saved pixel edits in Auto-Prep's editor. */
  edited: boolean;
  /** The character size (Room to move) the image was fitted at, 50 to 100. */
  pct?: number;
  /** Auto-Prep's base before the fit (background removed, cropped), as a
   *  data URL, so a new size can re-fit the character without a new prep. */
  base?: string;
  /** How the fit drew the figure (whole pixels): its scale and the size
   *  used, which Room to move puts into words. */
  fit?: PixelFit;
}

export interface AcceptedCharacter {
  /** The image Use This accepted, pixel edits included. */
  dataUrl: string;
  width: number;
  height: number;
  edited: boolean;
  /** What it was prepared from, with the settings in force at Use This, so
   *  "Prepare at N" reopens Auto-Prep the same way at the new size. */
  source: PrepSource;
  /** The character size it is fitted at (Room to move). Absent on a
   *  character kept from before Room to move. */
  pct?: number;
  /** The base it was fitted from (AcceptedPrep.base). Absent when it has
   *  pixel edits (edits were made at their own size) or was kept from
   *  before Room to move: then a new size needs a fresh prep. */
  base?: string;
  /** How its image was fitted (AcceptedPrep.fit, or the re-fit's). A move
   *  (below) changes where it stands, not how it was fitted. */
  fit?: PixelFit;
  /** Where it stands ("Where it stands", headroom Part 2): taken from the
   *  fit at Use This, then from each re-fit or move. Absent reads Centered
   *  (anchorOf). */
  anchor?: Anchor;
  /** A character with no base (pixel edits, or kept from before): its
   *  picture as accepted and where it stood then. A change of where it
   *  stands moves this picture as it stands (placeFigure), so moves never
   *  add up and going back gives it byte for byte. Set at Use This, or by
   *  the first move of a character that had none. */
  original?: { dataUrl: string; anchor: Anchor };
}

/** Where the character stands; Centered when nothing says otherwise. */
export function anchorOf(character: AcceptedCharacter): Anchor {
  return character.anchor ?? 'center';
}

export interface CharacterState {
  character: AcceptedCharacter | null;
  /** Auto-Prep is open on this source. With a character present, this is a
   *  re-prep: the card stays until Use This replaces it. */
  pending: PrepSource | null;
}

export const DEFAULT_BG_TOLERANCE = 30;

export const EMPTY_CHARACTER_STATE: CharacterState = { character: null, pending: null };

/** A new upload or a Send-to-Animator handoff. The user chose a new image,
 *  so it replaces the accepted character and anything Auto-Prep had open. */
export function startPrep(source: PrepSource): CharacterState {
  return { character: null, pending: source };
}

// ── Ownership across image decodes (Second 055, Oct 18, 2026) ──
//
// An upload and a Send-to-Animator handoff start their prep only after the
// image has decoded, which happens later, in a callback. Meanwhile the user
// may have made a newer choice (another upload or handoff, Remove) and even
// accepted a character from it. So each of those choices takes a ticket
// from the form's IntentClock before it changes anything, and a decode that
// finishes later starts its prep only while its ticket is still the latest.
// An older decode can then never replace a newer choice, or a character
// accepted after it. The form's callbacks are the functions below, with the
// browser's Image, FileReader and setState passed in, so the offline test
// drives the same path with decodes it releases in any order.

/** Which user choice owns the character state. One per form mount. */
export interface IntentClock {
  /** A ticket for a choice that is starting now; older tickets go stale. */
  take(): number;
  /** True while no newer choice has taken a ticket. */
  isCurrent(ticket: number): boolean;
}

export function createIntentClock(): IntentClock {
  let latest = 0;
  return {
    take: () => ++latest,
    isCurrent: (ticket) => ticket === latest,
  };
}

/** A decode has finished: start its prep, unless a newer choice has taken a
 *  ticket since; then the state is returned unchanged. */
export function finishPrepStart(
  state: CharacterState,
  clock: IntentClock,
  ticket: number,
  source: PrepSource
): CharacterState {
  return clock.isCurrent(ticket) ? startPrep(source) : state;
}

/** Calls onLoad with the image's natural size once it has decoded. The form
 *  passes one built on `new Image()`. */
export type DecodeImage = (
  dataUrl: string,
  onLoad: (width: number, height: number) => void,
  onError: () => void
) => void;

/** React's functional setState for the character state. */
export type UpdateCharacterState = (fn: (state: CharacterState) => CharacterState) => void;

export interface PrepStarter {
  clock: IntentClock;
  update: UpdateCharacterState;
  decode: DecodeImage;
}

/** Send to Animator. The user chose this sheet on the result card, so it
 *  replaces any accepted character at once; its prep starts when the image
 *  has decoded, unless a newer choice came first. */
export function beginHandoff(
  p: PrepStarter,
  dataUrl: string,
  skipBgRemoval: boolean,
  onError: () => void
): void {
  const ticket = p.clock.take();
  p.update(removeCharacter);
  p.decode(
    dataUrl,
    (width, height) =>
      p.update((s) =>
        finishPrepStart(s, p.clock, ticket, {
          dataUrl,
          width,
          height,
          skipBgRemoval,
          tolerance: DEFAULT_BG_TOLERANCE,
        })
      ),
    // A stale decode's failure is as stale as its success (audit r1).
    () => {
      if (p.clock.isCurrent(ticket)) onError();
    }
  );
}

/** A file chosen in the drop zone. `read` hands back its data URL, or
 *  reports that the file could not be read (the form uses a FileReader).
 *  Its prep, with Auto-Prep's defaults, replaces the character once the
 *  image has decoded, unless a newer choice came first. A read or decode
 *  failure reaches onError only while this upload is still the latest
 *  choice. */
export function beginUpload(
  p: PrepStarter,
  read: (onRead: (dataUrl: string) => void, onReadError: () => void) => void,
  onError: () => void
): void {
  const ticket = p.clock.take();
  const fail = () => {
    if (p.clock.isCurrent(ticket)) onError();
  };
  read(
    (dataUrl) =>
      p.decode(
        dataUrl,
        (width, height) =>
          p.update((s) =>
            finishPrepStart(s, p.clock, ticket, {
              dataUrl,
              width,
              height,
              skipBgRemoval: false,
              tolerance: DEFAULT_BG_TOLERANCE,
            })
          ),
        fail
      ),
    fail
  );
}

/** Remove on the character card: clears the character and any open prep,
 *  and makes every decode still in flight stale. */
export function removeAll(p: Pick<PrepStarter, 'clock' | 'update'>): void {
  p.clock.take();
  p.update(removeCharacter);
}

/** "Prepare at N" on the character card: reopen Auto-Prep on the source the
 *  character came from. The accepted character stays until Use This. */
export function startReprep(state: CharacterState): CharacterState {
  if (!state.character) return state;
  return { character: state.character, pending: state.character.source };
}

/** Use This. The prepared image becomes the character; the source is kept
 *  with the settings Auto-Prep ended on. */
export function acceptPrep(
  state: CharacterState,
  prepared: { dataUrl: string; width: number; height: number } & AcceptedPrep
): CharacterState {
  if (!state.pending) return state;
  return {
    character: {
      dataUrl: prepared.dataUrl,
      width: prepared.width,
      height: prepared.height,
      edited: prepared.edited,
      source: {
        ...state.pending,
        skipBgRemoval: prepared.skipBgRemoval,
        tolerance: prepared.tolerance,
      },
      ...(prepared.pct === undefined ? {} : { pct: prepared.pct }),
      ...(prepared.edited || prepared.base === undefined ? {} : { base: prepared.base }),
      ...(prepared.fit === undefined ? {} : { fit: prepared.fit }),
      ...(prepared.fit?.anchor === undefined ? {} : { anchor: prepared.fit.anchor }),
      ...(prepared.edited || prepared.base === undefined
        ? { original: { dataUrl: prepared.dataUrl, anchor: prepared.fit?.anchor ?? 'center' } }
        : {}),
    },
    pending: null,
  };
}

/** Upload Different on a fresh prep, or Keep NxN on a re-prep: Auto-Prep
 *  closes and the accepted character, if any, is untouched. */
export function cancelPrep(state: CharacterState): CharacterState {
  if (!state.pending) return state;
  return { character: state.character, pending: null };
}

/** Remove on the character card. */
export function removeCharacter(): CharacterState {
  return EMPTY_CHARACTER_STATE;
}

/** What a change of Room to move's size asks of the accepted character
 *  (DESIGN 2026-12-03-026): nothing; a re-fit from its base; or a fresh
 *  prep ("Prepare at {pct}%"), for a character with pixel edits or one kept
 *  from before Room to move, whose size is not known (it is left alone at
 *  100, today's default). */
export type SizePlan = 'none' | 'same' | 'refit' | 'reprep';

export function sizePlan(character: AcceptedCharacter | null, pct: number): SizePlan {
  if (!character) return 'none';
  if (character.pct === undefined) return pct < 100 ? 'reprep' : 'same';
  if (character.pct === pct) return 'same';
  return character.base ? 'refit' : 'reprep';
}

/** A re-fit made from `base` at `pct`. It lands only on the character it was
 *  made for (the same base), so a late one for a character since replaced
 *  or removed changes nothing. Only the image, its size and its plan change. */
export function applyRefit(
  state: CharacterState,
  refit: { base: string; pct: number; dataUrl: string; fit?: PixelFit; anchor?: Anchor }
): CharacterState {
  const c = state.character;
  if (!c || c.base !== refit.base) return state;
  const next: AcceptedCharacter = { ...c, dataUrl: refit.dataUrl, pct: refit.pct };
  if (refit.fit) next.fit = refit.fit;
  else delete next.fit;
  if (refit.anchor) next.anchor = refit.anchor;
  return { ...state, character: next };
}

/** What a change of "Where it stands" asks of the accepted character
 *  (build/headroom-part2-spec.md 2): nothing; a re-fit from its base; or,
 *  with no base (pixel edits, or kept from before), a move of its picture
 *  as it stands, which keeps every pixel and asks for no fresh prep. */
export type PlacePlan = 'none' | 'same' | 'refit' | 'move';

export function placePlan(character: AcceptedCharacter | null, anchor: Anchor): PlacePlan {
  if (!character) return 'none';
  if (anchorOf(character) === anchor) return 'same';
  return character.base ? 'refit' : 'move';
}

/** A move made from `from`, the picture as accepted. It lands only on the
 *  character it was made for (no base, the same picture as accepted), so a
 *  late one for a character since replaced or removed changes nothing. Only
 *  the picture and where it stands change; the picture as accepted is kept,
 *  so every later move starts from it. A move not made (`unmoved`) keeps the
 *  picture and marks the fit, so Room to move says so; a move made clears
 *  the mark (DESIGN 2026-12-08-030 2). */
export function applyMove(
  state: CharacterState,
  from: { dataUrl: string; anchor: Anchor },
  to: { anchor: Anchor; dataUrl: string; unmoved?: boolean }
): CharacterState {
  const c = state.character;
  if (!c || c.base || (c.original?.dataUrl ?? c.dataUrl) !== from.dataUrl) return state;
  const next: AcceptedCharacter = { ...c, dataUrl: to.dataUrl, anchor: to.anchor, original: c.original ?? from };
  if (c.fit && to.unmoved) next.fit = { ...c.fit, unmoved: to.anchor };
  else if (c.fit?.unmoved !== undefined) {
    const fit = { ...c.fit };
    delete fit.unmoved;
    next.fit = fit;
  }
  return { ...state, character: next };
}

/** A re-fit from `base` failed: the character keeps its image and size but
 *  loses the base, so sizePlan says 'reprep' and the card offers "Prepare at
 *  {pct}%", as for an edited character, and Generate is on again (AUDIT
 *  headroom r1 L1). Like applyRefit, it lands only on that character. */
export function dropRefitBase(state: CharacterState, base: string): CharacterState {
  const c = state.character;
  if (!c || c.base !== base) return state;
  const next: AcceptedCharacter = { ...c };
  delete next.base;
  return { ...state, character: next };
}

/** Generate waits while a re-fit or a move is due, so the image sent is the
 *  one the preview shows. Centered unless told otherwise, as before "Where
 *  it stands". */
export function refitPending(character: AcceptedCharacter | null, pct: number, anchor: Anchor = 'center'): boolean {
  if (sizePlan(character, pct) === 'refit') return true;
  const place = placePlan(character, anchor);
  return place === 'refit' || place === 'move';
}

/** The decode, the fit and the move, passed in so the offline test can run
 *  them (the app passes loadImage, fitToTransparentSquareWhole and
 *  placeWhole). */
export interface RefitDeps<I> {
  load: (src: string) => Promise<I>;
  fit: (img: I, size: number, pct: number, anchor: Anchor) => { dataUrl: string; fit: PixelFit };
  place: (img: I, size: number, anchor: Anchor) => { dataUrl: string; grounded: boolean };
}

/** The re-fit useCharacterRefit runs on every change of size or of where
 *  it stands. With a base, when either asks for it: decode the base, fit it
 *  at the character's width, `pct` and `anchor` (Auto-Prep's own fit) and
 *  apply it; if the decode or the fit fails, drop the base. With no base,
 *  when where it stands changes: move the picture as accepted (placeWhole),
 *  or take it back as it was when it returns to where it stood. A picture
 *  that cannot be decoded is left where it stands, the setting is taken, so
 *  Generate is not held for good, and the fit is marked so Room to move
 *  says so (DESIGN 2026-12-08-030 2). Anything cancelled meanwhile changes
 *  nothing. */
export async function runRefit<I>(
  character: AcceptedCharacter,
  pct: number,
  deps: RefitDeps<I>,
  update: UpdateCharacterState,
  isCancelled: () => boolean,
  anchor: Anchor = 'center'
): Promise<void> {
  const base = character.base;
  if (base && (sizePlan(character, pct) === 'refit' || placePlan(character, anchor) === 'refit')) {
    let made: { dataUrl: string; fit: PixelFit };
    try {
      const img = await deps.load(base);
      if (isCancelled()) return;
      made = deps.fit(img, character.width, pct, anchor);
    } catch {
      if (!isCancelled()) update((state) => dropRefitBase(state, base));
      return;
    }
    update((state) => applyRefit(state, { base, pct, dataUrl: made.dataUrl, fit: made.fit, anchor }));
    return;
  }
  if (placePlan(character, anchor) !== 'move') return;
  const from = character.original ?? { dataUrl: character.dataUrl, anchor: anchorOf(character) };
  if (from.anchor === anchor) {
    update((state) => applyMove(state, from, { anchor, dataUrl: from.dataUrl }));
    return;
  }
  let dataUrl = character.dataUrl;
  let unmoved = false;
  try {
    const img = await deps.load(from.dataUrl);
    if (isCancelled()) return;
    dataUrl = deps.place(img, character.width, anchor).dataUrl;
  } catch {
    if (isCancelled()) return;
    unmoved = true;
  }
  update((state) => applyMove(state, from, { anchor, dataUrl, unmoved }));
}

/** True when a character is present and is not the selected size. */
export function sizeMismatch(character: AcceptedCharacter | null, selectedResolution: number): boolean {
  return (
    !!character &&
    (character.width !== selectedResolution || character.height !== selectedResolution)
  );
}

// ── Auto-Prep's fitted image (CharacterAutoPrep) ──

/** The image Auto-Prep shows and Use This would accept, with what it was
 *  fitted for: the target size, the padding percentage and the base it was
 *  made from (a counter the component bumps whenever the detected, cropped
 *  and background-removed base changes). */
export interface PreparedFit {
  dataUrl: string;
  size: number;
  pct: number;
  baseVersion: number;
  /** Where it was fitted to stand (absent: Centered). */
  anchor?: Anchor;
  /** How the figure was drawn (whole pixels); kept through a pixel edit,
   *  which changes no scale. */
  fit?: PixelFit;
}

/** True when the fitted image matches the current size, padding, base and
 *  placement (absent on either side: Centered).
 *  While it does not (a fit is pending), Use This and Edit are disabled, so
 *  a size change during processing can never ship an image fitted at the
 *  old size under the new one (audit r1, Oct 18, 2026). */
export function preparedIsCurrent(
  prepared: PreparedFit | null,
  want: { size: number; pct: number; baseVersion: number; anchor?: Anchor }
): prepared is PreparedFit {
  return (
    prepared !== null &&
    prepared.size === want.size &&
    prepared.pct === want.pct &&
    prepared.baseVersion === want.baseVersion &&
    (prepared.anchor ?? 'center') === (want.anchor ?? 'center')
  );
}

export interface GenerateGateInput {
  character: AcceptedCharacter | null;
  selectedResolution: number;
  isCustomAction: boolean;
  motionPrompt: string;
  tokenBalance: number;
  tokenCost: number;
  isGenerating: boolean;
}

export interface GenerateGate {
  canGenerate: boolean;
  /** The character is present and not the selected size. */
  sizeWarning: boolean;
  /** The first reason Generate is disabled, in canGenerate's order; null
   *  while generating or when Generate is enabled. */
  blockedReason: string | null;
}

/** Whether Generate is enabled, and why not. Copy approved by George, Oct 15,
 *  2026 (ship list items 12 to 14). */
export function generateGate(input: GenerateGateInput): GenerateGate {
  const { character, isCustomAction, motionPrompt, tokenBalance, tokenCost, isGenerating } = input;
  const sizeWarning = sizeMismatch(character, input.selectedResolution);
  const needsPrompt = isCustomAction && !motionPrompt.trim();
  // Written as the base's `tokenBalance < tokenCost`, so a balance that is
  // not a number (a bad cache read, replaced by the server fetch moments
  // later) blocks nothing, as before (audit r1).
  const insufficientTokens = tokenBalance < tokenCost;
  const tokensNeeded = tokenCost - tokenBalance;
  const canGenerate = !!character && !sizeWarning && !needsPrompt && !insufficientTokens;
  const blockedReason =
    isGenerating || canGenerate
      ? null
      : !character
        ? 'Add a character first'
        : sizeWarning
          ? `This character is ${character.width}x${character.height}. Choose ${character.width} or prepare it again.`
          : needsPrompt
            ? 'Describe the motion first'
            : `Need ${tokensNeeded} more tokens`;
  return { canGenerate, sizeWarning, blockedReason };
}
