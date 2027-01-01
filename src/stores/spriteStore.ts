import { create } from 'zustand';
import type { SpriteSheet, SpriteAnimation, SpriteFrame } from '@/lib/types';
import type { SlicerHints } from '@/lib/generationHistory';
import type { SheetSessionState } from '@/lib/sheetSession';
import { hintsWithoutLoop, type SlicerLoop } from '@/lib/slicerLoop';
import type { LoopSequence } from '@/lib/loopSequence';
import { EMPTY_CARD, handOff, newResult, saveEdit, showVersion, type CardImage, type CardVersion } from '@/lib/cardImage';
import type { AcceptedCharacter } from '@/lib/animateCharacter';
import { durationFromFps } from '@/lib/editorFrames';
import type { AiSource } from '@/lib/aiMark';

/**
 * Rescue metadata for the current generation. Set by AnimateForm's poll-
 * success handler when the consumer's fallback path delivered the sheet
 * (consumer commit 0d71a88). Non-rescued successes leave this null.
 * Consumed by GenerationResult (renders the "this came from our backup"
 * notice) and by generate/page.tsx (feeds slicerHints written into history).
 */
export interface RescueInfo {
  rescued: true;
  requestedWidth?: number;
  requestedHeight?: number;
  deliveredCellSize?: number;
  /** Client-derived when the consumer couldn't read the delivered PNG's
   *  header. Undefined if that derivation also didn't yield a clean
   *  cell/dimension division. */
  deliveredFrames?: number;
}

/** Reward types pushed onto the celebration queue. Discriminated union so the
 *  modal can render appropriate copy + icon for each. */
export type PendingReward =
  | { id: string; type: 'signup'; amount: number }
  | { id: string; type: 'early_adopter'; amount: number }
  | { id: string; type: 'email_list'; amount: number }
  | { id: string; type: 'daily_login'; amount: number; streakDay: number }
  | { id: string; type: 'streak_bonus'; amount: number; streakDay: number };

/** The way Create Sprite was asked to face a sprite, captured at Generate
 *  (design/tickets/builder-create.md section 8). Null when nothing was asked
 *  (the person wrote their own description). */
export type CreateFacing = 'right' | 'left' | 'front' | 'three-quarter' | 'top-down' | null;

/** The way a handed-over sprite faces as the card shows it: a mirrored right
 *  is left and a mirrored left is right; three-quarter counts as right (so
 *  a mirrored three-quarter is left); front stays front; top-down and null
 *  stay null (builder-create.md section 8). */
export type HandoffFacing = 'right' | 'left' | 'front' | null;

export function facingAsShown(made: CreateFacing, mirrored: boolean): HandoffFacing {
  const facing: HandoffFacing =
    made === 'right' || made === 'three-quarter' ? 'right' : made === 'left' ? 'left' : made === 'front' ? 'front' : null;
  if (!mirrored) return facing;
  return facing === 'right' ? 'left' : facing === 'left' ? 'right' : facing;
}

/** The accepted Animate character, kept for the visit for one account
 *  (design/generate-pass/generate-pass.md 4.5, G0). */
export interface KeptCharacter {
  account: string;
  character: AcceptedCharacter;
}

/** The kept character for this account, or null: another account's is never
 *  returned. Pure; readKeptCharacter also drops another account's. */
export function keptCharacterFor(kept: KeptCharacter | null, account: string | null | undefined): AcceptedCharacter | null {
  return account && kept && kept.account === account ? kept.character : null;
}

/** A page request: open Create Sprite with a "What's it for?" card chosen
 *  and the description filled (generate-pass.md 4.2, "Make a side view").
 *  A null subject leaves the description empty. */
export interface CreateRequest {
  card: 'side';
  subject: string | null;
}

/** A page request: open Animate from Text with this animation chosen and the
 *  description filled (generate-pass.md 4.2, "Open 4-Angle Walking"). */
export interface TextAnimationRequest {
  styleId: string;
  subject: string | null;
}

interface SpriteStore {
  spriteSheet: SpriteSheet | null;
  selectedFrames: string[];
  animations: SpriteAnimation[];
  frameDataUrls: Map<string, string>;
  currentSheetMetadata: SlicerHints | null;
  /** The loop the result card last sent to the Slicer, with the card's own
   *  hints beside the loop's (src/lib/loopExport.ts; HQ 2026-12-10-031).
   *  Null when the card sent a whole picture, or nothing yet. */
  slicerLoop: SlicerLoop | null;
  /** The result card's loop edit (removals, duplicates, order, speed), kept
   *  with the result so leaving the card and coming back keeps it (AUDIT
   *  engine-downloads-1 r1 L9). `src` is the result it belongs to. */
  cardLoopEdit: { src: string; frames: number; seq: LoopSequence } | null;
  /** Moves on every action that installs, replaces, restores or clears the
   *  sheet or its frame map wholesale. Async work on /upload compares it when
   *  it completes, to tell whether the sheet it started for is still the
   *  current one (src/lib/sheetOwnership.ts). */
  sheetVersion: number;
  /** Where the Slicer's sheet came from, for the AI mark on what it exports
   *  (specs/ai-mark.md section 1): the result's or the Gallery's source when
   *  one of them sent it, a file's own mark when it carried ours, else null
   *  (no mark). Cleared with the sheet; kept in its saved session. */
  sheetAi: AiSource | null;
  /** Moves only when the Slicer's picture itself is replaced (cleared or a
   *  session put back), so a mark read from a file lands only on that file's
   *  sheet (setSheetAiFor). Slicing does not move it. */
  sheetOrigin: number;
  /** The ids of the Slicer's frames a person saved from the editor, for the
   *  AI mark: a file holding any of them says edited (HQ room 2026-12-29-370,
   *  REV-AIM-L3; aiMarkFile framesSource). Forgotten with a new picture or a
   *  new slice; kept in the saved session. */
  sheetEdited: string[];

  // Generation state
  generatedImageUrl: string | null;
  generatedImageDataUrl: string | null;
  /** The versions kept beside the working image above (src/lib/cardImage.ts):
   *  the sheet as delivered, kept from the first change to the image, for
   *  "Download original"; the latest editor save and the sheet from before
   *  the first one, for the card's "Edited" and "Before edit"; and which of
   *  those two the card shows. The card's switch changes cardVersion only:
   *  generatedImageDataUrl, which the Slicer, the Animator and the forms
   *  read, changes with a new result, an editor save and a handoff, never
   *  with a switch. All null for a result shown as delivered; cleared by a
   *  new result (setGeneratedImage) and by clearGeneratedImage. */
  originalGeneratedImageDataUrl: string | null;
  editedImageDataUrl: string | null;
  beforeEditImageDataUrl: string | null;
  cardVersion: CardVersion | null;
  /** Where the card's result came from, for the AI mark (specs/ai-mark.md):
   *  a finished job's or a Gallery item's time and action. Null for a picture
   *  we do not know the AI made. Set with every new result; the card's own
   *  editor save is read from cardVersion when a file is written. */
  resultAi: AiSource | null;
  isGenerating: boolean;
  generationError: string | null;
  generationStyle: string | null;
  animateMode: 'create' | 'animate';
  /** The action label being generated (e.g., "attack", "walk"). Set before the
   *  API call so the loading indicator can show "Brewing your attack animation..." */
  generatingAction: string | null;
  /** In-flight progress for the loader, mirrored from useGenerationPoll by
   *  whichever form owns the active poll. startedAt is the client start
   *  persisted with the job (survives reload); stage is the last status the
   *  poll saw; mode is the job's own mode, which a resumed job keeps even
   *  when generatingAction is null. All null when no poll is active. */
  generationStartedAt: number | null;
  generationStage: 'pending' | 'running' | null;
  generationMode: 'create' | 'animate' | null;
  /** The status route's paused copy for the active job, shown in place of
   *  the loader's expectation line while set (S0). Null otherwise. */
  generationPausedMessage: string | null;
  originalCharacterDataUrl: string | null;
  /** The character the result on the card was made from: the start as it
   *  stood when the result arrived, so a later Generate with another
   *  character, whose job fails, leaves the result on screen with its own
   *  start (the result check, AUDIT 2026-12-23-051 M1). Null when no start
   *  was set (a job resumed after a reload) and after clearGeneratedImage. */
  cardStartDataUrl: string | null;
  /** Set by AnimateForm on rescued animate deliveries; cleared by any new
   *  generation or by clearGeneratedImage. Non-rescue and create-mode
   *  successes leave this null. */
  rescueInfo: RescueInfo | null;
  generationCount: number;
  generationCountDate: string;
  tokenBalance: number;
  /** The last balance published from the server (setTokenBalance,
   *  setTokenBalanceIfUnchanged); null until one is. restoreTokenBalance,
   *  this device's cached copy, never sets it, so the low-balance banner,
   *  which acts on this one, is never shown or hidden by a cached copy. */
  serverTokenBalance: number | null;
  /** Moves on every balance published from the server (setTokenBalance,
   *  setTokenBalanceIfUnchanged), not on restoreTokenBalance. A balance read
   *  records it as it begins and publishes through
   *  setTokenBalanceIfUnchanged, so an answer that arrives after a newer
   *  balance was published never replaces it. */
  tokenBalanceVersion: number;

  // Reward celebration queue + streak snapshot
  pendingRewards: PendingReward[];
  streakCount: number;
  streakLifetimeMax: number;
  /** True once the user has subscribed to the newsletter. Hides the email-list
   *  CTA in the sidebar and the panel on /buy-tokens. Hydrated from server
   *  on rewards check. Optimistically set after a successful subscribe. */
  emailListClaimed: boolean;
  /** True once the daily reward's answer has said whether the newsletter is
   *  claimed (dailyRewardClient.ts); false again on sign-out. Until then the
   *  Create form's note does not offer the newsletter. */
  emailListClaimKnown: boolean;

  /** One-shot intent flag: user clicked "Send to Editor" on the Generation
   *  Result. Consumed-and-cleared by /editor's mount effect. Does NOT replace
   *  generatedImageDataUrl (which stays as-is for back-navigation). */
  pendingEditorHandoff: boolean;
  /** One-shot intent: the user chose "Restore in Editor" for a saved editor
   *  draft on Generate (BUILD 2026-10-29). The draft's key and the account
   *  that chose it (null when signed out); /editor's mount effect consumes
   *  it and opens the draft only for that same account (Second 121). */
  pendingEditorRestore: { draftId: string; account: string | null } | null;

  /** One-shot intent flag: user clicked "Send to Animator" on a Create-mode
   *  Generation Result. Detected by GeneratePage (which flips the tab to
   *  'animate') and consumed-and-cleared by AnimateForm's reactive effect
   *  once it mounts. Two-stage state machine because /generate is the
   *  current route — no remount, so the consume effect must be reactive. */
  pendingAnimatorHandoff: boolean;

  /** Companion to pendingAnimatorHandoff: communicates the user's result-side
   *  bg-removal choice through to CharacterAutoPrep. True = user had bg-removal
   *  OFF on the result and wants AutoPrep to skip removal too. Captured-then-
   *  cleared by AnimateForm alongside pendingAnimatorHandoff. */
  pendingAnimatorSkipBgRemoval: boolean;

  // Generate page pass, ticket G0 (generate-pass.md section 7). Nothing on
  // screen reads these yet: G1, G2, G3 and G4 do. All live for the page load
  // only; a reload starts over.
  /** The facing Create Sprite asked for at the last Generate, and its
   *  subject; null when the person wrote their own description. The result
   *  card reads them (builder-create.md section 8). */
  lastCreateFacing: CreateFacing;
  lastCreateSubject: string | null;
  /** Written by "Animate this" next to pendingAnimatorHandoff: the facing as
   *  the card shows it, and the subject. Animate My Character reads them for
   *  its direction lines and its "Make a side view" and "Open 4-Angle
   *  Walking" (generate-pass.md 4.2). A new upload, Remove or a new handoff
   *  sets them again (setHandoff). */
  handoffFacing: HandoffFacing;
  handoffSubject: string | null;
  /** The accepted character, kept for the visit, keyed by account (4.5). */
  keptCharacter: KeptCharacter | null;
  /** Auto-Prep is open in Animate My Character's step 1, waiting for Use
   *  This (5.3). The result card reads it ("Check it in step 1"). */
  animatePrepPending: boolean;
  /** One-shot page requests, consumed and cleared by the page. One at a
   *  time: a newer request of either kind replaces the other. */
  createRequest: CreateRequest | null;
  textAnimationRequest: TextAnimationRequest | null;
  /** The shown result's style id and job mode, kept beside the card when a
   *  job finishes, so the card can tell its kind (G3, g3-ticket.md 1.1). A
   *  new card image clears them (a card no job made is kind F) and so does
   *  clearing the card; an editor save, a version switch and a handoff keep
   *  them. Display only: nothing that sends a request reads them. */
  resultStyle: string | null;
  resultMode: 'create' | 'animate' | null;
  /** What Create Sprite asked for (the facing and the subject) when this
   *  result arrived: a new card image takes them from lastCreateFacing and
   *  lastCreateSubject, which its job wrote when it was accepted. A later
   *  job that is accepted and then fails cannot change them, and a card
   *  mounted again reads them here (REV-L1 of #123; AUDIT sm-mirror-r1 L1).
   *  Kept through an editor save, a version switch and a handoff; cleared
   *  with the card. Display only. */
  resultFacing: CreateFacing;
  resultSubject: string | null;

  setSpriteSheet: (sheet: SpriteSheet) => void;
  clearSpriteSheet: () => void;
  /** Swap the sheet's source image and every frame's pixels while keeping
   *  frame ids, rects and the user's groups (animations) untouched. Used by
   *  background removal on /upload, which changes pixels but not the grid.
   *  Applies only if sheetVersion still equals `expectedVersion`, the version
   *  the caller started from; returns whether it applied. */
  replaceSheetSource: (sourceImage: string, urls: Map<string, string>, expectedVersion: number) => boolean;
  /** Put back a Sheet Tools session saved on this device (sheetSession),
   *  exactly as it was saved. Nothing is selected afterwards. */
  restoreSheetSession: (session: SheetSessionState) => void;
  setFrameDataUrls: (urls: Map<string, string>) => void;
  updateFrameOrder: (animationId: string, frames: SpriteFrame[]) => void;
  addAnimation: (animation: SpriteAnimation) => void;
  removeAnimation: (animationId: string) => void;
  assignFramesToAnimation: (animationId: string, frameIds: string[]) => void;
  updateAnimationFps: (animationId: string, fps: number) => void;
  /** Rename an animation or change its type; frames and speed stay. */
  updateAnimationMeta: (animationId: string, meta: { name?: string; type?: string }) => void;
  setSelectedFrames: (frameIds: string[]) => void;
  toggleFrameSelection: (frameId: string) => void;
  updateFrameData: (frameId: string, newDataUrl: string) => void;
  /** The Slicer's sheet source from a file's own mark, if the picture is
   *  still the one it was read for (sheetOrigin). */
  setSheetAiFor: (origin: number, ai: AiSource | null) => void;

  // Generation actions
  /** A new result on the card (a finished job, a Gallery sheet, an image the
   *  editor page sends on): nothing of the previous result is kept. `ai` is
   *  where it came from for the AI mark; left out, it is a result the AI made
   *  as delivered, its time and action unknown; null, no mark. */
  setGeneratedImage: (url: string, dataUrl: string, ai?: AiSource | null) => void;
  /** An editor save from the card: the edit is shown and becomes the working
   *  image; the sheet from before it and the delivered sheet are kept. */
  saveEditedImage: (dataUrl: string) => void;
  /** Show the card's "Edited" or "Before edit" version: a view change only
   *  (the working image and any error notice stay as they are). */
  showCardVersion: (version: CardVersion) => void;
  /** A handoff from the card to the Slicer or the Animator: the image shown,
   *  or one made from it (the card's background removal), becomes the
   *  working image; the delivered sheet is kept. */
  setWorkingImage: (dataUrl: string) => void;
  clearGeneratedImage: () => void;
  setGenerating: (loading: boolean) => void;
  setGenerationError: (error: string | null) => void;
  setGenerationStyle: (style: string | null) => void;
  setAnimateMode: (mode: 'create' | 'animate') => void;
  setOriginalCharacter: (dataUrl: string | null) => void;
  setGenerationCount: (count: number, date: string) => void;
  setGeneratingAction: (action: string | null) => void;
  setGenerationProgress: (
    startedAt: number | null,
    stage: 'pending' | 'running' | null,
    mode: 'create' | 'animate' | null,
    pausedMessage: string | null
  ) => void;
  setTokenBalance: (balance: number) => void;
  /** Show this device's cached balance for the account while its reads are
   *  out. It leaves tokenBalanceVersion alone: the cache is older than any
   *  read in flight, so such a read still publishes over it. */
  restoreTokenBalance: (balance: number) => void;
  /** Publish a balance read that began when tokenBalanceVersion was
   *  `expectedVersion`, only if no balance was published since; returns
   *  whether it applied. */
  setTokenBalanceIfUnchanged: (balance: number, expectedVersion: number) => boolean;
  setCurrentSheetMetadata: (metadata: SlicerHints | null) => void;
  /** Send to Slicer: the loop the Slicer loads, its hints becoming the
   *  store's in the same step (the card reads its own from the loop); null
   *  forgets a loop sent before, giving the card its hints back. */
  setSlicerLoop: (loop: SlicerLoop | null) => void;
  setCardLoopEdit: (edit: { src: string; frames: number; seq: LoopSequence } | null) => void;
  setRescueInfo: (info: RescueInfo | null) => void;

  // Reward queue
  enqueueRewards: (rewards: Omit<PendingReward, 'id'>[]) => void;
  dequeueReward: () => PendingReward | null;
  setStreak: (count: number, lifetimeMax: number) => void;
  setEmailListClaimed: (claimed: boolean) => void;
  setEmailListClaimKnown: (known: boolean) => void;

  // Send-to-editor handoff
  setPendingEditorHandoff: (pending: boolean) => void;
  clearPendingEditorHandoff: () => void;
  setPendingEditorRestore: (intent: { draftId: string; account: string | null } | null) => void;

  // Send-to-animator handoff
  setPendingAnimatorHandoff: (pending: boolean) => void;
  clearPendingAnimatorHandoff: () => void;
  setPendingAnimatorSkipBgRemoval: (skip: boolean) => void;
  clearPendingAnimatorSkipBgRemoval: () => void;

  // Generate page pass, G0
  setLastCreate: (facing: CreateFacing, subject: string | null) => void;
  setHandoff: (facing: HandoffFacing, subject: string | null) => void;
  /** Keep this account's accepted character, or with null, drop it. Without
   *  an account nothing is written. */
  keepCharacter: (account: string | null | undefined, character: AcceptedCharacter | null) => void;
  /** This account's kept character, or null. A read for another account
   *  drops the one held; without an account nothing is read or dropped. */
  readKeptCharacter: (account: string | null | undefined) => AcceptedCharacter | null;
  setAnimatePrepPending: (pending: boolean) => void;
  requestCreate: (request: CreateRequest) => void;
  /** G3: the finished job's style and mode, beside the card's image. */
  setResultKind: (style: string, mode: 'create' | 'animate') => void;
  requestTextAnimation: (request: TextAnimationRequest) => void;
  clearCreateRequest: () => void;
  clearTextAnimationRequest: () => void;
}

/** The card's image fields as a CardImage, and back. */
function cardOf(state: SpriteStore): CardImage {
  return {
    working: state.generatedImageDataUrl,
    original: state.originalGeneratedImageDataUrl,
    edited: state.editedImageDataUrl,
    beforeEdit: state.beforeEditImageDataUrl,
    version: state.cardVersion,
  };
}
function cardFields(card: CardImage) {
  return {
    generatedImageUrl: card.working,
    generatedImageDataUrl: card.working,
    originalGeneratedImageDataUrl: card.original,
    editedImageDataUrl: card.edited,
    beforeEditImageDataUrl: card.beforeEdit,
    cardVersion: card.version,
  };
}
/** Applies a change to the card's image; the state object is kept when the
 *  change did nothing, so no subscriber runs. A change that puts a new
 *  working image on the card (a save, a handoff) clears the error notice,
 *  as a new result does; a switch between versions leaves it. */
function changeCard(
  state: SpriteStore,
  change: (card: CardImage) => CardImage,
  clearsError: boolean
): SpriteStore | Partial<SpriteStore> {
  const card = cardOf(state);
  const next = change(card);
  if (next === card) return state;
  const fields = { ...cardFields(next), ...loopAfter(state, next.working) };
  return clearsError ? { ...fields, generationError: null } : fields;
}
/** A loop sent to the Slicer lasts only while the card's picture is the one
 *  it was cut from. Any other picture (an editor save, a hand-off of another
 *  picture, a new result, Generate Another) drops it and gives the card its
 *  hints back in the same step (AUDIT engine-downloads-1 r1 H1). */
function loopAfter(state: SpriteStore, working: string | null): Partial<SpriteStore> {
  const loop = state.slicerLoop;
  if (!loop || working === loop.from) return {};
  return { slicerLoop: null, currentSheetMetadata: hintsWithoutLoop(state.currentSheetMetadata, loop) };
}

export const useSpriteStore = create<SpriteStore>((set, get) => ({
  spriteSheet: null,
  selectedFrames: [],
  animations: [],
  frameDataUrls: new Map(),
  currentSheetMetadata: null,
  slicerLoop: null,
  cardLoopEdit: null,
  sheetVersion: 0,
  sheetAi: null,
  sheetOrigin: 0,
  sheetEdited: [],

  generatedImageUrl: null,
  generatedImageDataUrl: null,
  originalGeneratedImageDataUrl: null,
  editedImageDataUrl: null,
  beforeEditImageDataUrl: null,
  cardVersion: null,
  resultAi: null,
  isGenerating: false,
  generationError: null,
  generationStyle: null,
  animateMode: 'create',
  generatingAction: null,
  generationStartedAt: null,
  generationStage: null,
  generationMode: null,
  generationPausedMessage: null,
  originalCharacterDataUrl: null,
  cardStartDataUrl: null,
  rescueInfo: null,
  generationCount: 0,
  generationCountDate: '',
  tokenBalance: 0,
  serverTokenBalance: null,
  tokenBalanceVersion: 0,

  pendingRewards: [],
  streakCount: 0,
  streakLifetimeMax: 0,
  emailListClaimed: false,
  emailListClaimKnown: false,
  pendingEditorHandoff: false,
  pendingEditorRestore: null,
  pendingAnimatorHandoff: false,
  pendingAnimatorSkipBgRemoval: false,
  lastCreateFacing: null,
  lastCreateSubject: null,
  handoffFacing: null,
  handoffSubject: null,
  keptCharacter: null,
  animatePrepPending: false,
  createRequest: null,
  textAnimationRequest: null,
  resultStyle: null,
  resultMode: null,
  resultFacing: null,
  resultSubject: null,

  setSpriteSheet: (sheet) =>
    set((state) => ({ spriteSheet: sheet, selectedFrames: [], animations: [], sheetEdited: [], sheetVersion: state.sheetVersion + 1 })),

  clearSpriteSheet: () =>
    set((state) => ({ spriteSheet: null, selectedFrames: [], animations: [], frameDataUrls: new Map(), generationStyle: null, currentSheetMetadata: null, sheetAi: null, sheetEdited: [], sheetOrigin: state.sheetOrigin + 1, sheetVersion: state.sheetVersion + 1 })),

  replaceSheetSource: (sourceImage, urls, expectedVersion) => {
    const state = get();
    if (state.sheetVersion !== expectedVersion) return false;
    set({
      spriteSheet: state.spriteSheet ? { ...state.spriteSheet, sourceImage } : null,
      frameDataUrls: urls,
      sheetVersion: state.sheetVersion + 1,
    });
    return true;
  },

  restoreSheetSession: (session) =>
    set((state) => ({
      spriteSheet: session.spriteSheet,
      animations: session.animations,
      frameDataUrls: session.frameDataUrls,
      currentSheetMetadata: session.currentSheetMetadata,
      generationStyle: session.generationStyle,
      sheetAi: session.sheetAi ?? null,
      sheetEdited: session.sheetEdited ?? [],
      sheetOrigin: state.sheetOrigin + 1,
      selectedFrames: [],
      sheetVersion: state.sheetVersion + 1,
    })),

  setFrameDataUrls: (urls) => set((state) => ({ frameDataUrls: urls, sheetVersion: state.sheetVersion + 1 })),

  // Accepts the full frame array directly — supports duplicate frames in the
  // sequence since ID-based resolution is ambiguous when duplicates exist.
  updateFrameOrder: (animationId, frames) =>
    set((state) => ({
      animations: state.animations.map((a) =>
        a.id === animationId ? { ...a, frames } : a
      ),
    })),

  addAnimation: (animation) =>
    set((state) => ({ animations: [...state.animations, animation] })),

  removeAnimation: (animationId) =>
    set((state) => ({
      animations: state.animations.filter((a) => a.id !== animationId),
    })),

  // Duplicates allowed: the same frame can appear multiple times in a group
  // to create balanced animations (e.g., ping-pong walk cycles like [0,1,2,3,2,1]).
  assignFramesToAnimation: (animationId, frameIds) =>
    set((state) => {
      if (!state.spriteSheet) return state;
      const allFrames = state.spriteSheet.animations.flatMap((a) => a.frames);
      const framesToAssign = frameIds
        .map((id) => allFrames.find((f) => f.id === id))
        .filter(Boolean) as typeof allFrames;

      return {
        animations: state.animations.map((a) => {
          if (a.id !== animationId) return a;
          // ED-12: a frame joins at its group's frame rate.
          const ms = durationFromFps(a.fps);
          return { ...a, frames: [...a.frames, ...framesToAssign.map((f) => ({ ...f, duration: ms }))] };
        }),
        selectedFrames: [],
      };
    }),

  // ED-12: a group's fps sets every frame's duration (the page asks first
  // when its frames have their own timing).
  updateAnimationFps: (animationId, fps) =>
    set((state) => ({
      animations: state.animations.map((a) =>
        a.id === animationId ? { ...a, fps, frames: a.frames.map((f) => ({ ...f, duration: durationFromFps(fps) })) } : a
      ),
    })),

  updateAnimationMeta: (animationId, meta) =>
    set((state) => ({
      animations: state.animations.map((a) =>
        a.id === animationId
          ? {
              ...a,
              ...(typeof meta.name === 'string' ? { name: meta.name } : {}),
              ...(typeof meta.type === 'string' ? { type: meta.type } : {}),
            }
          : a
      ),
    })),

  setSelectedFrames: (frameIds) => set({ selectedFrames: frameIds }),

  toggleFrameSelection: (frameId) =>
    set((state) => {
      const exists = state.selectedFrames.includes(frameId);
      return {
        selectedFrames: exists
          ? state.selectedFrames.filter((id) => id !== frameId)
          : [...state.selectedFrames, frameId],
      };
    }),

  // An editor save into a frame: a person's hand is now in that frame's
  // pixels, so the AI mark of a file holding it says so (specs/ai-mark.md,
  // EditedByPerson; per file, HQ room 2026-12-29-370). The frame's own
  // picture saved back unchanged is no hand.
  updateFrameData: (frameId, newDataUrl) =>
    set((state) => {
      const same = state.frameDataUrls.get(frameId) === newDataUrl;
      const urls = new Map(state.frameDataUrls);
      urls.set(frameId, newDataUrl);
      return { frameDataUrls: urls, ...(same || state.sheetEdited.includes(frameId) ? {} : { sheetEdited: [...state.sheetEdited, frameId] }) };
    }),

  setSheetAiFor: (origin, ai) => set((state) => (state.sheetOrigin === origin ? { sheetAi: ai } : {})),

  setGeneratedImage: (url, dataUrl, ai) =>
    set((s) => ({
      ...cardFields(newResult(dataUrl)),
      resultAi: ai === undefined ? { editedByPerson: false } : ai,
      ...loopAfter(s, dataUrl),
      generatedImageUrl: url,
      generationError: null,
      cardStartDataUrl: s.originalCharacterDataUrl,
      resultStyle: null,
      resultMode: null,
      resultFacing: s.lastCreateFacing,
      resultSubject: s.lastCreateSubject,
    })),

  saveEditedImage: (dataUrl) => set((state) => changeCard(state, (card) => saveEdit(card, dataUrl), true)),

  showCardVersion: (version) => set((state) => changeCard(state, (card) => showVersion(card, version), false)),

  setWorkingImage: (dataUrl) => set((state) => changeCard(state, (card) => handOff(card, dataUrl), true)),

  clearGeneratedImage: () =>
    set((state) => ({
      ...cardFields(EMPTY_CARD),
      ...loopAfter(state, null),
      cardLoopEdit: null,
      resultAi: null,
      originalCharacterDataUrl: null,
      cardStartDataUrl: null,
      rescueInfo: null,
      resultStyle: null,
      resultMode: null,
      resultFacing: null,
      resultSubject: null,
      // Clear any pending handoffs alongside the image — they have nothing
      // left to consume once the image is gone.
      pendingEditorHandoff: false,
      pendingAnimatorHandoff: false,
      pendingAnimatorSkipBgRemoval: false,
    })),

  setGenerating: (loading) => set({ isGenerating: loading }),

  // Only force isGenerating=false when setting an ACTUAL error. Calling
  // setGenerationError(null) to clear the field should NOT touch isGenerating —
  // otherwise clearing the error right after setGenerating(true) would
  // immediately reset the loading state (the old bug).
  setGenerationError: (error) => {
    if (error) {
      set({ generationError: error, isGenerating: false });
    } else {
      set({ generationError: null });
    }
  },

  setGenerationStyle: (style) => set({ generationStyle: style }),

  setAnimateMode: (mode) => set({ animateMode: mode }),

  // Clearing the start (the editor's own art, a job that is not Animate)
  // clears the card's kept start too; a new start for the next job leaves it.
  setOriginalCharacter: (dataUrl) =>
    set(dataUrl === null ? { originalCharacterDataUrl: null, cardStartDataUrl: null } : { originalCharacterDataUrl: dataUrl }),

  setGenerationCount: (count, date) => set({ generationCount: count, generationCountDate: date }),

  setGeneratingAction: (action) => set({ generatingAction: action }),

  setGenerationProgress: (startedAt, stage, mode, pausedMessage) =>
    set({
      generationStartedAt: startedAt,
      generationStage: stage,
      generationMode: mode,
      generationPausedMessage: pausedMessage,
    }),

  setTokenBalance: (balance) =>
    set((state) => ({ tokenBalance: balance, serverTokenBalance: balance, tokenBalanceVersion: state.tokenBalanceVersion + 1 })),

  restoreTokenBalance: (balance) => set({ tokenBalance: balance }),

  setTokenBalanceIfUnchanged: (balance, expectedVersion) => {
    const state = get();
    if (state.tokenBalanceVersion !== expectedVersion) return false;
    set({ tokenBalance: balance, serverTokenBalance: balance, tokenBalanceVersion: state.tokenBalanceVersion + 1 });
    return true;
  },

  setCurrentSheetMetadata: (metadata) => set({ currentSheetMetadata: metadata }),

  setSlicerLoop: (loop) =>
    set((state) => {
      if (loop) return { slicerLoop: loop, currentSheetMetadata: loop.hints };
      // Forgetting a loop gives the card its hints back if the store still
      // holds the loop's (or a saved slicer session's copy of them).
      const sent = state.slicerLoop;
      return sent
        ? { slicerLoop: null, currentSheetMetadata: hintsWithoutLoop(state.currentSheetMetadata, sent) }
        : { slicerLoop: null };
    }),

  setCardLoopEdit: (edit) => set({ cardLoopEdit: edit }),

  setRescueInfo: (info) => set({ rescueInfo: info }),

  // Reward queue actions. enqueue assigns each reward a unique id so React
  // keys and the modal's "currentReward" selection stay stable.
  enqueueRewards: (rewards) =>
    set((state) => {
      if (rewards.length === 0) return state;
      const stamped = rewards.map((r, i) => ({
        ...r,
        id: `${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
      })) as PendingReward[];
      return { pendingRewards: [...state.pendingRewards, ...stamped] };
    }),

  dequeueReward: () => {
    const queue = get().pendingRewards;
    if (queue.length === 0) return null;
    const [head, ...rest] = queue;
    set({ pendingRewards: rest });
    return head;
  },

  setStreak: (count, lifetimeMax) => set({ streakCount: count, streakLifetimeMax: lifetimeMax }),

  setEmailListClaimed: (claimed) => set({ emailListClaimed: claimed }),
  setEmailListClaimKnown: (known) => set({ emailListClaimKnown: known }),

  setPendingEditorHandoff: (pending) => set({ pendingEditorHandoff: pending }),
  clearPendingEditorHandoff: () => set({ pendingEditorHandoff: false }),
  setPendingEditorRestore: (intent) => set({ pendingEditorRestore: intent }),

  setPendingAnimatorHandoff: (pending) => set({ pendingAnimatorHandoff: pending }),
  clearPendingAnimatorHandoff: () => set({ pendingAnimatorHandoff: false }),

  setPendingAnimatorSkipBgRemoval: (skip) => set({ pendingAnimatorSkipBgRemoval: skip }),
  clearPendingAnimatorSkipBgRemoval: () => set({ pendingAnimatorSkipBgRemoval: false }),

  setLastCreate: (facing, subject) => set({ lastCreateFacing: facing, lastCreateSubject: subject }),
  setHandoff: (facing, subject) => set({ handoffFacing: facing, handoffSubject: subject }),

  keepCharacter: (account, character) => {
    if (!account) return;
    set({ keptCharacter: character ? { account, character } : null });
  },

  // As createFormVisit.ts keys the style: without an account nothing is
  // read or dropped; a read for another account drops the one held.
  readKeptCharacter: (account) => {
    if (!account) return null;
    const kept = get().keptCharacter;
    if (kept && kept.account !== account) {
      set({ keptCharacter: null });
      return null;
    }
    return keptCharacterFor(kept, account);
  },

  setAnimatePrepPending: (pending) => set({ animatePrepPending: pending }),

  requestCreate: (request) => set({ createRequest: request, textAnimationRequest: null }),
  setResultKind: (style, mode) => set({ resultStyle: style, resultMode: mode }),
  requestTextAnimation: (request) => set({ textAnimationRequest: request, createRequest: null }),
  clearCreateRequest: () => set({ createRequest: null }),
  clearTextAnimationRequest: () => set({ textAnimationRequest: null }),
}));
