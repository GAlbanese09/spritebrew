'use client';

import { useState, useCallback, useRef, useEffect, useId, useMemo, type ReactNode } from 'react';
import {
  UploadCloud,
  X,
  Check,
  Loader2,
  AlertCircle,
  Play,
  Lock,
  Save,
  ChevronDown,
  Gamepad2,
  Film,
} from 'lucide-react';
import { useAuth } from '@clerk/react';
import { useSpriteStore, type RescueInfo } from '@/stores/spriteStore';
import Button from '@/components/ui/Button';
import CharacterAutoPrep from './CharacterAutoPrep';
import RoomToMove from './RoomToMove';
import { refitPending, useCharacterRefit } from './useCharacterRefit';
import { cardSizeLine, prepareAtLabel, JUMP_FILLED_LINE } from '@/lib/roomToMove';
import StepBadge, { StepWord } from './StepBadge';
import { despillIfTransparent, decodedSize, imageCharacterColours } from '@/lib/spriteUtils';
import {
  getTokenCost,
  getStyleById,
  ADVANCED_ANIM_RESOLUTION_PRESETS,
  ADVANCED_ANIM_DEFAULT_RESOLUTION,
} from '@/lib/styleRegistry';
import {
  motionCatch,
  motionLabel,
  motionPlaceholder,
  motionLine,
  MOTION_HELP,
  MOTION_CATCH_DELAY_MS,
  MOTION_SPEAK_AGAIN_MS,
  MOTION_SPOKEN_CLEAR_MS,
  SIDE_VIEW_STYLE_ID,
  FOUR_ANGLE_STYLE_ID,
} from '@/lib/motionWords';
import {
  EMPTY_CHARACTER_STATE,
  startReprep,
  acceptPrep,
  cancelPrep,
  createIntentClock,
  beginHandoff,
  beginUpload,
  removeAll,
  generateGate,
  sizePlan,
  type CharacterState,
  type AcceptedPrep,
  type DecodeImage,
} from '@/lib/animateCharacter';
import { fetchGeneration, consumeSSEStream, type Payload } from '@/lib/sseClient';
import { GENERATION_PAUSED, GENERATION_PAUSED_MESSAGE, isUpstreamFailure, providerFailureMessage } from '@/lib/generationPause';
import { badgeStates, DIMMED_GENERATE, GUIDE_HINT, PAUSED_HINT, SIDE_VIEW_REQUEST_TAKEN, type BadgeState } from '@/lib/generateTabs';
import { useGenerationPoll } from '@/hooks/useGenerationPoll';
import { ANIMATE_FILL, finishJob, type JobResultIO } from '@/lib/jobResult';
import { ANIMATE_INPUT_B64_CLIENT_MAX } from '@/lib/constants';
import {
  loadLatestConfig,
  saveLatestConfig,
  loadTemplates,
  saveTemplate,
  deleteTemplate,
  MAX_TEMPLATES,
  MAX_TEMPLATE_NAME_LEN,
  ACTION_STYLE_MAP,
  DEFAULT_ACTION,
  resolutionModeForAction,
  snapSkips,
  suggestedSizePct,
  paddingFromSize,
  DEFAULT_ANCHOR,
  nextMotionText,
  startWordsFor,
  type AnimateTemplate,
} from '@/lib/animateConfig';

const ACTIONS = [
  { id: 'walking', name: 'Walk', desc: 'Walking cycle animation' },
  { id: 'idle', name: 'Idle', desc: 'Breathing/subtle idle loop' },
  { id: 'attack', name: 'Attack', desc: 'Melee attack swing' },
  { id: 'jump', name: 'Jump', desc: 'Jump arc animation' },
  { id: 'crouch', name: 'Crouch', desc: 'Crouch/duck animation' },
  { id: 'destroy', name: 'Destroy', desc: 'Death/destruction animation' },
  { id: 'subtle_motion', name: 'Subtle Motion', desc: 'Wind, cape flutter, ambient' },
  { id: 'custom_action', name: 'Custom Action', desc: 'Describe any action' },
] as const;

const FRAME_COUNTS = [4, 6, 8, 10, 12, 16] as const;

/**
 * Fixed fill color for the RGB-encode step. RD requires opaque input; the
 * choice of fill is invisible in the output now that we always request
 * remove_bg (RD strips its baked matte server-side) and unconditionally
 * despill the returned sheet (magenta is what despillChromaEdges is
 * calibrated against per the July-8 dev-smoke pixel analysis).
 * Formerly user-configurable via a swatch row; removed July 15 — the
 * transparency toggle went with it since RD now default-strips.
 */
const DEFAULT_BG_COLOR = ANIMATE_FILL;

/** DecodeImage for the browser: the image's natural size once it loads. */
const decodeImage: DecodeImage = (dataUrl, onLoad, onError) => {
  const img = new Image();
  img.onload = () => onLoad(img.naturalWidth, img.naturalHeight);
  img.onerror = onError;
  img.src = dataUrl;
};

/** The browser steps for finishing a job's result (see jobResult.ts). */
const JOB_RESULT_IO: JobResultIO = { despill: despillIfTransparent, decodedSize };

// Generate page pass, G4 (design/generate-pass/generate-pass.md 4.1, 5.3).
/** More settings' open state, per browser. */
const MORE_OPEN_KEY = 'spritebrew_animate_more_open_v1';
/** The failure text's advice names More settings; when it shows, the section
 *  opens (4.1). generationPause.ts writes these words. */
const MORE_SETTINGS_ADVICE = 'under More settings';
/** Said by touch on arrival from "Animate this" (5.3, item 4). */
const ARRIVAL_SPOKEN = 'Your sprite is in step 1. Check it, then press Use This.';

const tokensWord = (n: number) => (n === 1 ? 'token' : 'tokens');

/** A form step's label with G1's number badge (StepBadge, generate-pass.md
 *  section 1). The badge is hidden from screen readers; the label carries
 *  "Step n:". A note in brackets keeps its own case. */
function StepLabel({ n, state, htmlFor, className = 'mb-2', children }: { n: number; state: BadgeState; htmlFor?: string; className?: string; children: string }) {
  const at = children.indexOf(' (');
  const main = at < 0 ? children : children.slice(0, at);
  const note = at < 0 ? '' : children.slice(at);
  const Tag = htmlFor ? 'label' : 'div';
  return (
    <Tag htmlFor={htmlFor} className={`flex items-center gap-2 text-xs font-mono text-text-secondary ${className}`}>
      <StepBadge n={n} state={state} />
      <span>
        <StepWord n={n} />
        <span className="uppercase tracking-wider">{main}</span>
        {note}
      </span>
    </Tag>
  );
}

/**
 * Animate-specific context for the onGenerated handoff. Passed as an
 * optional 4th arg so the shared callback in generate/page.tsx can build
 * accurate slicerHints without falling back to a hardcoded frameCount.
 *   - frameCount: what the user asked for (may not equal what was
 *     delivered on a rescue).
 *   - rescueInfo: full descriptor when the consumer's fallback path
 *     delivered the sheet; undefined otherwise. When present, its
 *     deliveredFrames wins over frameCount for slicer hints.
 *   - frameSize: cell size in px of the delivered sheet: the size the
 *     request was sent at, or on a rescue the delivered cell size (64 when
 *     the consumer did not report one). The slicer slices at this size.
 */
export interface AnimateGeneratedContext {
  frameCount: number;
  frameSize: number;
  rescueInfo?: RescueInfo;
}

interface AnimateFormProps {
  onGenerated: (
    dataUrl: string,
    prompt: string,
    style: string,
    animateContext?: AnimateGeneratedContext,
    jobId?: string
  ) => void;
  /** G1's first-visit guide is open: every badge plain, the bar says so. */
  guideShowing?: boolean;
}

export default function AnimateForm({ onGenerated, guideShowing = false }: AnimateFormProps) {
  const { userId, getToken } = useAuth();
  const setGenerating = useSpriteStore((s) => s.setGenerating);
  const setGeneratingAction = useSpriteStore((s) => s.setGeneratingAction);
  const setGenerationProgress = useSpriteStore((s) => s.setGenerationProgress);
  const setGenerationError = useSpriteStore((s) => s.setGenerationError);
  const setGeneratedImage = useSpriteStore((s) => s.setGeneratedImage);
  const setRescueInfo = useSpriteStore((s) => s.setRescueInfo);
  const setGenerationStyle = useSpriteStore((s) => s.setGenerationStyle);
  const setCurrentSheetMetadata = useSpriteStore((s) => s.setCurrentSheetMetadata);
  const setOriginalCharacter = useSpriteStore((s) => s.setOriginalCharacter);
  const setTokenBalance = useSpriteStore((s) => s.setTokenBalance);
  const restoreTokenBalance = useSpriteStore((s) => s.restoreTokenBalance);
  const tokenBalance = useSpriteStore((s) => s.tokenBalance);
  const isGenerating = useSpriteStore((s) => s.isGenerating);
  const generationError = useSpriteStore((s) => s.generationError);

  // Fetch token balance from server
  const fetchBalance = useCallback(async () => {
    if (!userId) return;
    try {
      const token = await getToken();
      const res = await fetch('/api/token-balance', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.success) {
        setTokenBalance(data.balance);
        try {
          localStorage.setItem(`spritebrew_tokens_${userId}`, String(data.balance));
        } catch { /* localStorage unavailable */ }
      }
    } catch { /* network error — keep cached value */ }
  }, [userId, getToken, setTokenBalance]);

  // On mount: show cached balance immediately, then fetch server truth
  useEffect(() => {
    if (userId) {
      try {
        const cached = localStorage.getItem(`spritebrew_tokens_${userId}`);
        if (cached) restoreTokenBalance(parseInt(cached, 10));
      } catch { /* ignore */ }
      fetchBalance();
    }
  }, [userId, restoreTokenBalance, fetchBalance]);

  // Queue-and-poll integration. Auto-resumes from localStorage on mount
  // when a fresh-enough activeJob entry exists. A saved job it drops
  // instead (another account's, or one too old) ends the Brewing state the
  // form that sent it left on.
  const poll = useGenerationPoll({
    onDrop: () => {
      setGenerating(false);
      setGeneratingAction(null);
    },
  });

  // Send-to-Animator handoff consumers. Reactive subscriptions (not getState()
  // on mount) because GenerationResult lives on the same /generate route —
  // GeneratePage flips the tab, AnimateForm mounts, AND THEN this effect
  // fires to consume the flag. The decode-and-preload path mirrors
  // handleFileUpload exactly so the flow downstream (AutoPrep modal →
  // accept → "Character ready") is identical to a manual upload.
  const pendingAnimatorHandoff = useSpriteStore((s) => s.pendingAnimatorHandoff);
  const pendingAnimatorSkipBgRemoval = useSpriteStore((s) => s.pendingAnimatorSkipBgRemoval);
  const generatedImageDataUrl = useSpriteStore((s) => s.generatedImageDataUrl);
  const clearPendingAnimatorHandoff = useSpriteStore((s) => s.clearPendingAnimatorHandoff);
  const clearPendingAnimatorSkipBgRemoval = useSpriteStore((s) => s.clearPendingAnimatorSkipBgRemoval);

  // 1s click-debounce (one-render race window beyond isGenerating).
  const lastGenerateAtRef = useRef<number>(0);

  // Snap-effect guards for the auto-restore flow. Two existing useEffects
  // (the action's size and starting words, and the resolution snap) watch
  // action / currentMode changes and overwrite characterSizePct, motionPrompt
  // and selectedResolution with the action's defaults. Without these guards,
  // auto-restore would set selectedAction to the saved value, then the snap
  // effects would fire in the next commit and clobber the size / resolution
  // back to the action's defaults — half-fixed bug.
  //
  // Strategy: TWO refs, one per snap effect, each consumed by its own
  // effect (so neither steals the other's skip). Refs are set to true
  // INSIDE the auto-restore effect AFTER all setters fire, so the snap
  // effects in the post-restore commit see them as true and skip exactly
  // once. The auto-restore effect is placed AFTER the snap effects in
  // source order so commit-1 (initial-mount, default deps) snap effects
  // fire BEFORE the refs get set — those no-op default snaps don't
  // consume the refs.
  //
  // A ref is armed only when its effect will actually fire (snapSkips in
  // src/lib/animateConfig.ts decides). When the restored or loaded action
  // equals the current one, React drops the identical setSelectedAction and
  // the padding effect never runs; an armed ref would then survive and
  // swallow the snap of the user's next real action change. The resolution
  // ref likewise is armed only when the mode object will change.
  const restoringPaddingRef = useRef(false);
  const restoringResolutionRef = useRef(false);

  // Character state: the accepted character, and the source Auto-Prep is
  // open on, if any. The transitions are the pure functions in
  // src/lib/animateCharacter.ts, which the offline test drives. A resolution
  // change never touches this state: a size mismatch is derived from the
  // character and selectedResolution (generateGate, below) and shown on the
  // card with a "Prepare at N" button. Only Use This, Remove, a new upload or
  // a Send-to-Animator handoff replaces an accepted character, and cancelling
  // a prep never touches it (Second 049, Oct 16).
  const [charState, setCharState] = useState<CharacterState>(EMPTY_CHARACTER_STATE);
  // Ownership of the character state across image decodes (Second 055): a
  // new upload, a new handoff and Remove each take a ticket first, and a
  // decode that finishes later starts its prep only while its ticket is
  // still the latest. So an older decode cannot replace a newer choice or a
  // character accepted after it. beginHandoff, beginUpload and removeAll in
  // src/lib/animateCharacter.ts do this; the offline test drives them with
  // decodes released out of order. A mount gets its own clock.
  const intentClockRef = useRef(createIntentClock());
  const character = charState.character;
  const pendingPrep = charState.pending;
  const characterDataUrl = character?.dataUrl ?? null;
  const charWidth = character?.width ?? 0;
  const charHeight = character?.height ?? 0;
  // bgColor + transparentBg state, refs, effects, and UI removed July 15.
  // Fill is now the DEFAULT_BG_COLOR module constant; remove_bg is
  // unconditional on every animate request. SavedAnimateConfig still
  // carries a bgColor field for schema stability (see saveLatestConfig
  // calls below, which now always pass DEFAULT_BG_COLOR).
  // Room to move (design/tickets/animate-headroom.md, Part 1): one size, 50
  // to 100, where 100 fills the frame; the saved padding field follows it.
  const [characterSizePct, setCharacterSizePct] = useState(() => suggestedSizePct(DEFAULT_ACTION));
  const paddingEnabled = paddingFromSize(characterSizePct);
  const [characterAnchor, setCharacterAnchor] = useState(DEFAULT_ANCHOR);
  // Room to move re-fits the accepted character when its size changes.
  useCharacterRefit(character, characterSizePct, characterAnchor, setCharState);
  const [selectedAction, setSelectedAction] = useState(DEFAULT_ACTION);
  const [frameCount, setFrameCount] = useState<number>(4);
  const [motionPrompt, setMotionPrompt] = useState('');
  const [selectedResolution, setSelectedResolution] = useState<number>(ADVANCED_ANIM_DEFAULT_RESOLUTION);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Named templates (v0.5.12 Piece B). Backed by spritebrew:animate:templates.
  // Templates are character-agnostic — only the 7 config fields are persisted.
  const [templates, setTemplates] = useState<AnimateTemplate[]>([]);
  const [showSaveInput, setShowSaveInput] = useState(false);
  const [saveInputValue, setSaveInputValue] = useState('');
  const [templateError, setTemplateError] = useState<string | null>(null);

  // Token cost depends on selected action
  const actionPromptStyle = ACTION_STYLE_MAP[selectedAction] ?? 'rd_advanced_animation__walking';
  const tokenCost = getTokenCost(actionPromptStyle);
  const insufficientTokens = tokenBalance < tokenCost;
  const tokensNeeded = tokenCost - tokenBalance;

  // Resolution mode for the currently selected action's prompt style.
  // Family B (rd_advanced_animation__*) always returns a 'variable' mode 32–256.
  // If a future action ever maps to a Family A style, the mode adapts.
  // resolutionModeForAction returns the registry's own mode object (or one
  // module fallback), so this identity changes only when the mode really
  // changes, and the resolution snap effect below fires only then.
  const currentMode = useMemo(() => resolutionModeForAction(selectedAction), [selectedAction]);

  // Picking an action moves the size to its suggestion and gives the motion
  // box that action's starting words (Jump's), unless the person typed
  // there (nextMotionText). Skip exactly once when auto-restore or a
  // template load changed selectedAction: the saved size and motion text
  // win over the action's defaults. The ref is armed only when the action
  // really changed (see snapSkips), so this effect always consumes it in
  // the next commit.
  const shownActionRef = useRef(selectedAction);
  useEffect(() => {
    const prevAction = shownActionRef.current;
    shownActionRef.current = selectedAction;
    if (restoringPaddingRef.current) {
      restoringPaddingRef.current = false;
      return;
    }
    setCharacterSizePct(suggestedSizePct(selectedAction));
    setMotionPrompt((text) => nextMotionText(prevAction, selectedAction, text));
  }, [selectedAction]);

  // When the selected action's mode changes, snap selectedResolution to its default/locked size.
  // Same one-shot skip pattern as the padding snap above; the ref is armed
  // only when the mode object really changes.
  useEffect(() => {
    if (restoringResolutionRef.current) {
      restoringResolutionRef.current = false;
      return;
    }
    const newSize = currentMode.kind === 'locked' ? currentMode.size : currentMode.default;
    setSelectedResolution((prev) => (prev === newSize ? prev : newSize));
  }, [currentMode]);

  // Auto-restore last-used config on mount. Placed AFTER the snap effects
  // in source order so the initial-mount snap effects fire FIRST with
  // default deps (those default snaps are no-ops and don't consume the
  // skip refs). When this effect runs, it arms the refs AFTER calling the
  // setters; the post-restore commit's snap effects then consume the refs
  // and skip, preserving the restored paddingEnabled / selectedResolution.
  // A ref is armed only when its effect will fire: this effect is
  // mount-only, so the saved action is compared against the initial
  // action (DEFAULT_ACTION, the useState default) rather than against
  // selectedAction, which would add a dependency and re-run the restore.
  //
  // Read inside useEffect (never during render) — no SSR hydration risk
  // and no first-paint flash because the effect fires after first commit.
  useEffect(() => {
    const saved = loadLatestConfig();
    if (!saved) return;
    setSelectedAction(saved.selectedAction);
    setFrameCount(saved.frameCount);
    setMotionPrompt(saved.motionPrompt);
    setSelectedResolution(saved.selectedResolution);
    // saved.bgColor intentionally ignored — bgColor state was removed
    // July 15 (fill is now DEFAULT_BG_COLOR). Field still lives on
    // SavedAnimateConfig for schema stability with older writes.
    setCharacterSizePct(saved.characterSizePct);
    setCharacterAnchor(saved.anchor);
    // Tell the snap effects that will fire to skip their next run (the
    // post-restore commit). Set AFTER the setters so the refs aren't
    // consumed by commit-1's no-op default snaps.
    const skips = snapSkips(saved.selectedAction, DEFAULT_ACTION);
    restoringPaddingRef.current = skips.padding;
    restoringResolutionRef.current = skips.resolution;
  }, []);

  // Mount-only: hydrate templates list from localStorage. Read inside
  // useEffect (never during render) — no SSR hydration mismatch.
  useEffect(() => {
    setTemplates(loadTemplates());
  }, []);

  // transparentBg hydration / persistence / ref-sync effects and the
  // matching bgColor ref-sync — all removed July 15 along with the toggle
  // UI. Fill is now DEFAULT_BG_COLOR (module constant); remove_bg is
  // unconditional on every animate request; despill runs unconditionally
  // on every animate result (alpha-gated internally). Legacy
  // TRANSPARENT_BG_STORAGE_KEY entries in users' localStorage are simply
  // ignored — no cleanup needed (the toggle can't be surfaced anyway).

  // Auto-save (debounced 200ms) — writes the seven form-config fields on
  // every change. NOT included: character image, pendingDataUrl, handoff
  // one-shots, or any AutoPrep companion state. Persists the user's
  // last-used config indefinitely (no clear-on-generation-success — least
  // surprising behavior).
  useEffect(() => {
    const t = setTimeout(() => {
      saveLatestConfig({
        v: 1,
        selectedAction,
        frameCount,
        motionPrompt,
        selectedResolution,
        bgColor: DEFAULT_BG_COLOR,
        paddingEnabled,
        characterSizePct,
        anchor: characterAnchor,
      });
    }, 200);
    return () => clearTimeout(t);
  }, [
    selectedAction,
    frameCount,
    motionPrompt,
    selectedResolution,
    paddingEnabled,
    characterSizePct,
    characterAnchor,
  ]);

  // Consume the Send-to-Animator handoff. When the flag is set AND a
  // generated image is available, clear any existing character state
  // (mirrors handleRemoveChar) so the AutoPrep modal doesn't race a
  // stale "Character ready" card, then decode the data URL to extract
  // dimensions and feed pendingDataUrl exactly the way handleFileUpload
  // does. The flag is consumed here (not in GeneratePage's tab-flip
  // effect) — single-consumer to avoid double-fire.
  useEffect(() => {
    if (!pendingAnimatorHandoff || !generatedImageDataUrl) return;

    // Capture the skip-bg preference BEFORE clearing the flag — otherwise
    // the AutoPrep modal would mount with the default (false) and ignore
    // the user's result-side choice.
    const skipBgRemoval = pendingAnimatorSkipBgRemoval;

    // Consume both flags immediately, before the async image decode, so a
    // re-render mid-load can't trigger this effect a second time.
    clearPendingAnimatorHandoff();
    clearPendingAnimatorSkipBgRemoval();

    // Clear stale character state (mirrors handleRemoveChar's character
    // half, but keep selected action / frame count / resolution so the
    // user's form selections survive the handoff). The user chose this
    // sheet on the result card, so it replaces any accepted character; its
    // prep starts when the image has decoded, unless a newer upload,
    // handoff or Remove came first.
    beginHandoff(
      { clock: intentClockRef.current, update: setCharState, decode: decodeImage },
      generatedImageDataUrl,
      skipBgRemoval,
      () => console.error('[animator handoff] Failed to decode preloaded character')
    );
  }, [pendingAnimatorHandoff, pendingAnimatorSkipBgRemoval, generatedImageDataUrl, clearPendingAnimatorHandoff, clearPendingAnimatorSkipBgRemoval]);

  // A resolution change leaves the character in place, whichever path made
  // it (this picker, a template load, the restored config, the mode snap).
  // When the character is another size, generateGate blocks Generate and
  // names the size, and the card shows it with a "Prepare at N" button
  // (handleReprep). Choosing the character's own size again enables
  // Generate at once; nothing was discarded. Before Use This, Auto-Prep is
  // open and re-fits to the new size itself. Pre-July-16 this callback
  // cleared the character and never repopulated the pending source, which
  // forced the user to re-upload just to inspect a different size option.
  const handleResolutionChange = useCallback((newRes: number) => {
    if (newRes === selectedResolution) return;
    setSelectedResolution(newRes);
  }, [selectedResolution]);

  // "Prepare at N" on the character card: reopen Auto-Prep on the source the
  // character was prepared from, with the settings in force at Use This.
  // The card stays until Use This replaces the character; "Keep WxH" in
  // Auto-Prep closes it with the character untouched. Pixel edits were made
  // at the old size and cannot carry over, so Auto-Prep says so when the
  // character has them.
  const handleReprep = useCallback(() => {
    setCharState(startReprep);
  }, []);

  const handleFileUpload = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    // Widened format allowlist (build #2025-06). Downstream canvas re-encode
    // normalizes everything to PNG, so JPG/WebP/GIF flow through unchanged.
    // For GIFs only the first frame is used (native Image decode). Empty
    // file.type means the Files app didn't supply a MIME — let decode decide.
    const ACCEPTED_TYPES = new Set([
      'image/png',
      'image/jpeg',
      'image/webp',
      'image/gif',
    ]);
    if (file.type && !ACCEPTED_TYPES.has(file.type)) {
      // HEIC/HEIF: iOS-photo-library special case (the user almost certainly
      // got here by picking from the Files app rather than the Photos app).
      const lowerName = file.name.toLowerCase();
      const isHeic =
        file.type === 'image/heic' ||
        file.type === 'image/heif' ||
        lowerName.endsWith('.heic') ||
        lowerName.endsWith('.heif');
      const msg = isHeic
        ? "iPhone HEIC photos aren't supported directly. Pick the photo from your Photos library instead (iOS converts it automatically) or export it as JPG or PNG first."
        : "Couldn't read that image file. Please try a PNG or JPG.";
      useSpriteStore.getState().setGenerationError(msg);
      return;
    }

    // Manual upload: Auto-Prep opens with its defaults (no lingering handoff
    // preference). The new image replaces any accepted character once it has
    // decoded, unless a newer upload, handoff or Remove came first. It is not
    // a handed-over sprite, so its facing and subject are unknown (G0).
    useSpriteStore.getState().setHandoff(null, null);
    beginUpload(
      { clock: intentClockRef.current, update: setCharState, decode: decodeImage },
      (onRead, onReadError) => {
        const reader = new FileReader();
        reader.onload = () => onRead(reader.result as string);
        reader.onerror = onReadError;
        reader.readAsDataURL(file);
      },
      () => {
        const lowerName = file.name.toLowerCase();
        const isHeic =
          file.type === 'image/heic' ||
          file.type === 'image/heif' ||
          lowerName.endsWith('.heic') ||
          lowerName.endsWith('.heif');
        const msg = isHeic
          ? "iPhone HEIC photos aren't supported directly. Pick the photo from your Photos library instead (iOS converts it automatically) or export it as JPG or PNG first."
          : "Couldn't read that image file. Please try a PNG or JPG.";
        useSpriteStore.getState().setGenerationError(msg);
      }
    );
  }, []);

  // Remove also closes a re-prep that is open on this character, and makes
  // any upload or handoff decode still in flight stale.
  const handleRemoveChar = useCallback(() => {
    removeAll({ clock: intentClockRef.current, update: setCharState });
    useSpriteStore.getState().setHandoff(null, null);
  }, []);

  // Unmount: a decode that finishes afterwards is stale too.
  useEffect(() => {
    const clock = intentClockRef.current;
    return () => {
      clock.take();
    };
  }, []);

  // Use This. On a re-prep, this is the moment the previous character (and
  // any pixel edits it carried) is replaced.
  const handleAutoPrepAccept = useCallback(
    (preparedDataUrl: string, w: number, h: number, prep: AcceptedPrep) => {
      setCharState((s) => acceptPrep(s, { dataUrl: preparedDataUrl, width: w, height: h, ...prep }));
    },
    []
  );

  // Upload Different on a fresh prep, Keep WxH on a re-prep: Auto-Prep
  // closes; an accepted character is untouched.
  const handleAutoPrepCancel = useCallback(() => {
    setCharState(cancelPrep);
  }, []);

  // ---- Generate page pass, G4 (design/generate-pass/generate-pass.md) ----

  // The accepted character is kept for the visit, keyed by account (4.5,
  // G0's store field): restored once on mount when nothing else is coming
  // (no handoff waiting, nothing chosen yet), then every change of the
  // accepted character is written back: Use This keeps it, Remove and a new
  // upload or handoff (which clear it first) drop it. When another account
  // becomes the signed-in one under a mounted form, the form's character is
  // removed, as by Remove, and nothing is written for the new account in
  // that commit (AUDIT g4-animate-r1 M4): it is never kept or sent as theirs.
  const readKeptCharacter = useSpriteStore((s) => s.readKeptCharacter);
  const keepCharacter = useSpriteStore((s) => s.keepCharacter);
  const keptRestoredRef = useRef(false);
  useEffect(() => {
    if (keptRestoredRef.current || !userId) return;
    keptRestoredRef.current = true;
    if (pendingAnimatorHandoff || charState.character || charState.pending) return;
    const kept = readKeptCharacter(userId);
    if (kept) setCharState((s) => (s.character || s.pending ? s : { ...s, character: kept }));
  }, [userId, pendingAnimatorHandoff, charState.character, charState.pending, readKeptCharacter]);
  const formAccountRef = useRef(userId);
  const accountChangedRef = useRef(false);
  useEffect(() => {
    const before = formAccountRef.current;
    formAccountRef.current = userId;
    if (!before || before === userId) return;
    accountChangedRef.current = true;
    handleRemoveChar();
  }, [userId, handleRemoveChar]);
  useEffect(() => {
    if (!keptRestoredRef.current) return;
    if (accountChangedRef.current) {
      accountChangedRef.current = false;
      return;
    }
    keepCharacter(userId, character);
  }, [userId, character, keepCharacter]);

  // Auto-Prep open in step 1, waiting for Use This (5.3): the result card
  // reads it. Never left set by a form that has gone.
  const setAnimatePrepPending = useSpriteStore((s) => s.setAnimatePrepPending);
  useEffect(() => {
    setAnimatePrepPending(pendingPrep !== null);
  }, [pendingPrep, setAnimatePrepPending]);
  useEffect(() => () => setAnimatePrepPending(false), [setAnimatePrepPending]);

  // More settings (4.1): closed by default, its state kept per browser.
  // "Change size" and the failure text's advice open it without writing.
  const moreId = useId();
  const resolutionGroupId = `${moreId}-resolution`;
  const [moreOpen, setMoreOpen] = useState(false);
  useEffect(() => {
    try {
      if (localStorage.getItem(MORE_OPEN_KEY) === '1') setMoreOpen(true);
    } catch {
      // Storage unreadable: closed, as by default.
    }
  }, []);
  const setMore = useCallback((open: boolean) => {
    setMoreOpen(open);
    try {
      if (open) localStorage.setItem(MORE_OPEN_KEY, '1');
      else localStorage.removeItem(MORE_OPEN_KEY);
    } catch {
      // Storage unwritable: the choice holds for this visit only.
    }
  }, []);
  // "Change size" moves the focus to the chosen size on every press: at
  // once when More settings is open, after it opens when it is closed
  // (AUDIT g4-animate-r1 M1). The flag never outlives that one opening.
  const focusResolutionRef = useRef(false);
  const focusResolution = useCallback(() => {
    const group = document.getElementById(resolutionGroupId);
    // The chosen size first; a locked size has no button, so the group itself.
    const target = group?.querySelector<HTMLElement>('[aria-pressed="true"]') ?? group;
    target?.focus();
  }, [resolutionGroupId]);
  const handleChangeSize = useCallback(() => {
    if (moreOpen) {
      focusResolutionRef.current = false;
      focusResolution();
      return;
    }
    focusResolutionRef.current = true;
    setMoreOpen(true);
  }, [moreOpen, focusResolution]);
  useEffect(() => {
    if (!moreOpen) {
      focusResolutionRef.current = false;
      return;
    }
    if (!focusResolutionRef.current) return;
    focusResolutionRef.current = false;
    focusResolution();
  }, [moreOpen, focusResolution]);
  useEffect(() => {
    if (generationError && generationError.includes(MORE_SETTINGS_ADVICE)) setMoreOpen(true);
  }, [generationError]);

  // Arrival from "Animate this" (5.3, items 3 and 4): when a handoff opens
  // Auto-Prep, <main> scrolls so step 1's label sits 12 px under the header,
  // and focus moves to the panel's heading by mouse or keyboard. By touch
  // focus stays, and a polite live region says where the sprite went.
  const prepHeadingId = useId();
  const step1Ref = useRef<HTMLDivElement>(null);
  const arrivalRef = useRef(false);
  const [arrivalSpoken, setArrivalSpoken] = useState('');
  useEffect(() => {
    if (pendingAnimatorHandoff) arrivalRef.current = true;
  }, [pendingAnimatorHandoff]);
  useEffect(() => {
    if (!pendingPrep || !arrivalRef.current) return;
    arrivalRef.current = false;
    const label = step1Ref.current;
    const main = label?.closest('main');
    if (label && main) {
      const header = document.querySelector('header');
      const headerBottom = header ? header.getBoundingClientRect().bottom : main.getBoundingClientRect().top;
      main.scrollTop += label.getBoundingClientRect().top - headerBottom - 12;
    }
    const touch = typeof window !== 'undefined' && window.matchMedia('(hover: none) and (pointer: coarse)').matches;
    if (touch) setArrivalSpoken(ARRIVAL_SPOKEN);
    else document.getElementById(prepHeadingId)?.focus({ preventScroll: true });
  }, [pendingPrep, prepHeadingId]);
  // Once Auto-Prep closes (Use This, Upload Different, Remove), the words
  // leave the live region, so the next arrival is said again (L5).
  useEffect(() => {
    if (!pendingPrep) setArrivalSpoken('');
  }, [pendingPrep]);

  // Template handlers (v0.5.12 Piece B).
  //
  // Load: writes all 7 config fields from the template, then arms the
  // snap-effect-guard refs whose effects will fire, the same pattern as the
  // Piece A auto-restore effect, compared against the current
  // selectedAction. Without this, the post-load commit's padding /
  // resolution snap effects would clobber the just-loaded paddingEnabled
  // and selectedResolution back to the action's defaults; arming a ref
  // whose effect will not fire would skip the user's next real change.
  //
  // The auto-save cascade is automatic: the seven setters change the
  // Piece A auto-save effect's deps, which then writes the loaded values
  // to spritebrew:animate:latest after the 200ms debounce. No special
  // wiring needed.
  const handleLoadTemplate = useCallback((tpl: AnimateTemplate) => {
    const c = tpl.config;
    setSelectedAction(c.selectedAction);
    setFrameCount(c.frameCount);
    setMotionPrompt(c.motionPrompt);
    setSelectedResolution(c.selectedResolution);
    // c.bgColor intentionally ignored — bgColor state was removed
    // July 15. Field is still on AnimateTemplate for schema stability.
    setCharacterSizePct(c.characterSizePct);
    setCharacterAnchor(c.anchor);
    const skips = snapSkips(c.selectedAction, selectedAction);
    restoringPaddingRef.current = skips.padding;
    restoringResolutionRef.current = skips.resolution;
    setTemplateError(null);
  }, [selectedAction]);

  // Save: pre-flight validates name and cap so we can surface specific
  // errors. saveTemplate returns null on cap/empty-name/persistence
  // failure; UI already gated the first two so a null here means
  // localStorage rejected the write (quota, disabled).
  const handleSaveTemplate = useCallback(() => {
    const name = saveInputValue.trim();
    if (!name) {
      setTemplateError('Name required.');
      return;
    }
    if (templates.length >= MAX_TEMPLATES) {
      setTemplateError(`Template limit reached (${MAX_TEMPLATES}). Delete some to save more.`);
      return;
    }
    const updated = saveTemplate(name, {
      v: 1,
      selectedAction,
      frameCount,
      motionPrompt,
      selectedResolution,
      bgColor: DEFAULT_BG_COLOR,
      paddingEnabled,
      characterSizePct,
      anchor: characterAnchor,
    });
    if (!updated) {
      setTemplateError("Couldn't save template. Storage may be full.");
      return;
    }
    setTemplates(updated);
    setShowSaveInput(false);
    setSaveInputValue('');
    setTemplateError(null);
  }, [
    saveInputValue,
    templates.length,
    selectedAction,
    frameCount,
    motionPrompt,
    selectedResolution,
    paddingEnabled,
    characterSizePct,
    characterAnchor,
  ]);

  const handleDeleteTemplate = useCallback((id: string) => {
    const updated = deleteTemplate(id);
    if (!updated) {
      setTemplateError("Couldn't delete template.");
      return;
    }
    setTemplates(updated);
    setTemplateError(null);
  }, []);

  const handleCancelSaveInput = useCallback(() => {
    setShowSaveInput(false);
    setSaveInputValue('');
    setTemplateError(null);
  }, []);

  /**
   * Convert the uploaded RGBA image to a base64-encoded RGB PNG, compositing
   * onto DEFAULT_BG_COLOR and budget-aware-encoded so the result fits the
   * Cloudflare Queues 128 KB message cap (queue-kickoff path).
   *
   * Returns `{ primary, fallback64 }`:
   *   - primary: the size-adaptive encoding (rungs 1-4 below) used as the
   *     RD prompt-style input at the user's selected resolution.
   *   - fallback64: an ALWAYS-64×64 nearest-neighbor render of the SAME
   *     flattened source, used consumer-side as the input to the
   *     `animation__any_animation` fallback style (which is 64-locked and
   *     400s on any non-64 primary). Rendered off the ORIGINAL flatten
   *     (before any posterize / collapse rung is applied) so quality is
   *     stable regardless of which primary rung wins. Typically 1-2KB
   *     base64.
   *
   * Budget ladder for primary — each rung re-encodes and returns if the
   * base64 length is <= ANIMATE_INPUT_B64_CLIENT_MAX:
   *   1. straight PNG of the composited canvas
   *   2. posterize to 32 levels per channel (drop low 3 bits)
   *   3. half-res nearest-neighbor round-trip + posterize
   *   4. quarter-res nearest-neighbor round-trip + posterize
   *   5. give up (caller surfaces a friendly error and aborts pre-debit)
   *
   * Also awaits img.decode() to kill the silent drawImage-on-undecoded-image
   * race that could composite a flat bg-color square.
   */
  const convertToRgbBase64 = useCallback(async (): Promise<
    { primary: string; fallback64: string } | null
  > => {
    if (!characterDataUrl) return null;

    const img = new Image();
    img.src = characterDataUrl;
    try {
      await img.decode();
    } catch {
      useSpriteStore.getState().setGenerationError(
        "Couldn't read your character image. Please re-upload it."
      );
      return null;
    }

    const canvas = document.createElement('canvas');
    canvas.width = charWidth;
    canvas.height = charHeight;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;

    ctx.fillStyle = DEFAULT_BG_COLOR;
    ctx.fillRect(0, 0, charWidth, charHeight);
    ctx.drawImage(img, 0, 0);

    // Snapshot the fresh full-res flatten BEFORE any rung mutates the
    // primary canvas — the fallback must always be a nearest-neighbor of
    // the true source, not of a posterized / collapsed intermediate.
    const fallbackCanvas = document.createElement('canvas');
    fallbackCanvas.width = 64;
    fallbackCanvas.height = 64;
    const fctx = fallbackCanvas.getContext('2d')!;
    fctx.imageSmoothingEnabled = false;
    fctx.fillStyle = DEFAULT_BG_COLOR;
    fctx.fillRect(0, 0, 64, 64);
    fctx.drawImage(canvas, 0, 0, charWidth, charHeight, 0, 0, 64, 64);
    const fallback64 = fallbackCanvas
      .toDataURL('image/png')
      .replace(/^data:image\/png;base64,/, '');

    const encode = (): string =>
      canvas.toDataURL('image/png').replace(/^data:image\/png;base64,/, '');

    // Posterize the canvas in place: r/g/b &= 0xF8 → 32 levels per channel.
    // Alpha untouched. Cuts PNG entropy substantially for detailed photos.
    const posterize = () => {
      const data = ctx.getImageData(0, 0, charWidth, charHeight);
      const px = data.data;
      for (let i = 0; i < px.length; i += 4) {
        px[i] = px[i] & 0xF8;
        px[i + 1] = px[i + 1] & 0xF8;
        px[i + 2] = px[i + 2] & 0xF8;
      }
      ctx.putImageData(data, 0, 0);
    };

    // Half/quarter-res nearest-neighbor round-trip: shrink to (w/divisor)
    // with high-quality smoothing, then upscale back to native with nearest
    // neighbor. Net effect: pixel-art-style detail collapse → much smaller
    // PNG. Then posterize for an additional entropy win.
    const collapse = (divisor: number) => {
      const sw = Math.max(1, Math.floor(charWidth / divisor));
      const sh = Math.max(1, Math.floor(charHeight / divisor));
      const tmp = document.createElement('canvas');
      tmp.width = sw;
      tmp.height = sh;
      const tctx = tmp.getContext('2d')!;
      tctx.imageSmoothingEnabled = true;
      tctx.imageSmoothingQuality = 'high';
      tctx.drawImage(canvas, 0, 0, sw, sh);
      ctx.clearRect(0, 0, charWidth, charHeight);
      ctx.imageSmoothingEnabled = false;
      ctx.fillStyle = DEFAULT_BG_COLOR;
      ctx.fillRect(0, 0, charWidth, charHeight);
      ctx.drawImage(tmp, 0, 0, sw, sh, 0, 0, charWidth, charHeight);
      posterize();
    };

    // Rung 1: straight PNG.
    let out = encode();
    if (out.length <= ANIMATE_INPUT_B64_CLIENT_MAX) {
      console.debug('[animate encode]', { rung: 1, chars: out.length });
      return { primary: out, fallback64 };
    }

    // Rung 2: posterize.
    posterize();
    out = encode();
    if (out.length <= ANIMATE_INPUT_B64_CLIENT_MAX) {
      console.debug('[animate encode]', { rung: 2, chars: out.length });
      return { primary: out, fallback64 };
    }

    // Rung 3: half-res collapse + posterize.
    collapse(2);
    out = encode();
    if (out.length <= ANIMATE_INPUT_B64_CLIENT_MAX) {
      console.debug('[animate encode]', { rung: 3, chars: out.length });
      return { primary: out, fallback64 };
    }

    // Rung 4: quarter-res collapse + posterize.
    collapse(4);
    out = encode();
    if (out.length <= ANIMATE_INPUT_B64_CLIENT_MAX) {
      console.debug('[animate encode]', { rung: 4, chars: out.length });
      return { primary: out, fallback64 };
    }

    // Rung 5: give up — caller surfaces the friendly error and aborts before
    // any network call (no debit ever happens).
    console.debug('[animate encode]', { rung: 5, chars: out.length });
    return null;
  }, [characterDataUrl, charWidth, charHeight]);

  const handleGenerate = useCallback(async () => {
    if (GENERATION_PAUSED || !characterDataUrl || isGenerating) return;

    // 1s click-debounce.
    const clickedAt = Date.now();
    if (clickedAt - lastGenerateAtRef.current < 1_000) return;
    lastGenerateAtRef.current = clickedAt;

    const encoded = await convertToRgbBase64();
    if (!encoded) {
      // convertToRgbBase64 already set a specific error for the decode-failure
      // path. The other null case is rung-5 "couldn't fit under the queue
      // budget" — only surface that message if no error was set above.
      if (!useSpriteStore.getState().generationError) {
        setGenerationError(
          `This image is too detailed to send at ${selectedResolution}x${selectedResolution}. Try the 128 resolution or a simpler image.`
        );
      }
      return;
    }
    const { primary: rgbBase64, fallback64 } = encoded;
    // What the character has of its own: fill-coloured pixels, so the
    // sheet's fill pockets are not keyed and a character drawn in that pink
    // keeps it (HQ 2026-10-28-004), and mostly-magenta ones, so the bright
    // rim rule stays off and its violets and deep pinks keep their colour.
    const own = await imageCharacterColours(characterDataUrl);
    const inputHasFill = own.fill;
    const inputHasMagenta = own.magenta;

    setGenerating(true);
    setGeneratingAction(selectedAction);
    setGenerationError(null);
    setOriginalCharacter(characterDataUrl);
    poll.reset();

    // Click-time context for both branches (SSE and poll). bgColor is
    // now the fixed DEFAULT_BG_COLOR module constant (the toggle went
    // away July 15) but still travels through reqCtx so the despill
    // step in both SSE-success and poll-success paths sees a stable
    // fill regardless of any future changes to the flatten default.
    // frameCount is the requested count, for the slicer hints (a rescue
    // prefers deliveredFrames). On the poll path it is saved with the job,
    // so whichever form finishes the job writes its Recent entry and hints.
    const reqCtx = {
      action: selectedAction,
      motionPrompt: motionPrompt.trim(),
      bgColor: DEFAULT_BG_COLOR,
      frameCount,
      frameSize: selectedResolution,
      inputHasFill,
      inputHasMagenta,
    };

    let tookPollPath = false;

    try {
      const body: Payload = {
        mode: 'animate',
        inputImage: rgbBase64,
        action: reqCtx.action,
        width: selectedResolution,
        height: selectedResolution,
        framesDuration: frameCount,
      };

      if (reqCtx.motionPrompt) {
        body.motionPrompt = reqCtx.motionPrompt;
      }

      // Always request remove_bg. RD default-strips animation backgrounds
      // as of July 14, but sending remove_bg: true explicitly is
      // belt-and-suspenders against a future default flip — observed
      // billing is flat $0.14 either way. Companion despill call in the
      // success paths handles the chroma rim regardless. `if
      // (reqCtx.transparentBg)` gate removed July 15 with the toggle.
      body.removeBg = true;

      // Consumer-side envelope-only field: 64×64 opaque PNG the RD
      // consumer feeds into the animation__any_animation fallback when
      // the primary times out or errors. Never forwarded to RD in the
      // primary submit; the producer route.ts budgets against the
      // Cloudflare Queues 128KB cap and omits this on the rare oversized
      // envelope (consumer degrades gracefully — the fallback simply
      // becomes unavailable for those requests).
      body.fallbackInputImage = fallback64;

      // Per-attempt UUID — required by the queue-kickoff path; legacy SSE ignores it.
      const idempotencyKey = crypto.randomUUID();
      body.idempotencyKey = idempotencyKey;

      const sessionToken = await getToken();
      const result = await fetchGeneration(body, sessionToken);

      if (result.mode === 'poll') {
        tookPollPath = true;
        poll.startPolling(result.jobId, idempotencyKey, 'animate', reqCtx);
        return;
      }

      // Legacy SSE path — byte-identical to pre-refactor behavior.
      const data = await consumeSSEStream(result.response);

      if (!data.success) {
        setGenerationError(String(data.error ?? 'Animation failed. Try again.'));
        return;
      }

      // Despill chroma-fill residue on silhouette edges. Called
      // UNCONDITIONALLY on animate results — RD default-strips animation
      // backgrounds server-side and we always request remove_bg on top of
      // that, so sheets consistently come back transparent with a chroma
      // rim from the DEFAULT_BG_COLOR flatten. Two internal safety gates
      // keep this safe on the exceptional inputs: (1) 4-corner alpha check
      // no-ops on opaque sheets (defensive if RD reverts default-strip),
      // (2) despillChromaEdges no-ops on neutral fills (only magenta /
      // green fills trigger the dilation + subtract pass).
      const dataUrl = await despillIfTransparent(data.imageUrl!, reqCtx.bgColor, {
        key: !reqCtx.inputHasFill,
        bright: reqCtx.inputHasMagenta === false,
      });

      setGeneratedImage(dataUrl, dataUrl);
      // SSE path is local-only and never traverses the consumer's fallback
      // pipeline, so it is never rescued — clear any stale rescueInfo from
      // a prior generation this session.
      setRescueInfo(null);
      setGenerationStyle(`any_animation_${reqCtx.action}`);
      await fetchBalance();
      onGenerated(
        dataUrl,
        reqCtx.motionPrompt || reqCtx.action,
        `any_animation_${reqCtx.action}`,
        { frameCount, frameSize: reqCtx.frameSize }
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      const errObj = err as Error & {
        balance?: number;
        required?: number;
        code?: string;
        tier?: 'pro' | 'fast';
        error?: string;
      };
      if (errObj.code === 'free_tier_cap_reached') {
        const tierLabel = errObj.tier === 'fast' ? 'Fast' : 'Pro';
        setGenerationError(
          `You've used all free ${tierLabel} generations on this account. Token packs start at $4.99. Top up to keep brewing.`
        );
        return;
      }
      if (errObj.balance !== undefined && errObj.required !== undefined) {
        setGenerationError(
          `You need ${errObj.required} tokens for this animation, but you have ${errObj.balance}. Try a cheaper action or buy more tokens!`
        );
        setTokenBalance(errObj.balance);
        return;
      }
      if (errObj.error === 'submission_failed' || errObj.error === 'money_paused') {
        // The server's message states what happened to the tokens (refunded,
        // to be returned by hand, or never charged): surface it verbatim, do
        // NOT append the generic "(your tokens are safe)" copy.
        setGenerationError(msg);
        // Refresh balance so the user sees the refund landed.
        void fetchBalance();
        return;
      }
      setGenerationError(`Generation failed: ${msg} (your tokens are safe)`);
    } finally {
      // Poll path keeps generating state alive until the poll-effect terminates.
      if (!tookPollPath) {
        setGenerating(false);
        setGeneratingAction(null);
      }
    }
  }, [
    characterDataUrl, isGenerating, selectedAction, selectedResolution, charWidth, charHeight,
    frameCount, motionPrompt, convertToRgbBase64, tokenCost, getToken,
    setGenerating, setGeneratingAction, setGenerationError, setGeneratedImage,
    setGenerationStyle, setOriginalCharacter, setTokenBalance, fetchBalance, onGenerated, poll,
  ]);

  // Poll-effect: react to terminal states from the queue path.
  useEffect(() => {
    if (poll.status === 'polling') {
      // Resume — mirror to global isGenerating so the UI shows "Brewing…".
      setGenerating(true);
      return;
    }
    if (poll.status === 'success' && poll.result) {
      // The job's result by its own mode, the same in both forms (jobResult.ts):
      // an animation is despilled with its request's fill and gets its rescue
      // notice; a Create job finished here (the user picked this tab mid-job)
      // is shown as delivered and clears the previous animation's notice. Then
      // its Recent entry, hints and style from the context saved with it.
      const job = { result: poll.result, mode: poll.mode, context: poll.context, jobId: poll.jobId };
      void finishJob(job, JOB_RESULT_IO, {
        setRescueInfo, setOriginalCharacter, setGeneratedImage, setGenerationStyle, setCurrentSheetMetadata,
        fetchBalance: () => { void fetchBalance(); },
        onGenerated,
      }).finally(() => {
        setGenerating(false);
        setGeneratingAction(null);
        poll.reset();
      });
      return;
    }
    if (poll.status === 'error' || poll.status === 'abandoned') {
      const rawMessage = poll.error?.message ?? 'Animation failed.';
      const refundedNote = poll.error?.refunded ? ' Your tokens have been refunded.' : '';

      // Friendly error wrapping: convert technical upstream errors to
      // customer-facing copy. Keep raw error in console for diagnostics.
      const isUpstreamError = isUpstreamFailure(rawMessage, poll.error?.errorCode);

      const customerMessage = isUpstreamError
        ? providerFailureMessage('animation', refundedNote, poll.error?.errorCode)
        : `${rawMessage}${refundedNote}`;

      console.error('[generation error]', { rawMessage, errorCode: poll.error?.errorCode });
      setGenerationError(customerMessage);

      // Refresh token balance to reflect any refund that fired server-side
      void fetchBalance();

      setGenerating(false);
      setGeneratingAction(null);
      poll.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [poll.status, poll.result, poll.error]);

  // Mirror in-flight progress to the store so BrewingLoader can show the
  // elapsed time, the job stage and the per-mode expectation, or the paused
  // copy in its place.
  useEffect(() => {
    setGenerationProgress(poll.startedAt, poll.serverStatus, poll.mode, poll.pausedMessage);
  }, [poll.startedAt, poll.serverStatus, poll.mode, poll.pausedMessage, setGenerationProgress]);
  // Cleared when the form goes (a sign-out, a tab switch), so no message
  // outlives the form whose poll set it; the other tab's form resumes the job.
  useEffect(() => () => setGenerationProgress(null, null, null, null), [setGenerationProgress]);

  const isCustomAction = selectedAction === 'custom_action';

  // Prompt help under the motion box (display only: the request is built
  // from motionPrompt as before, and nothing here is read by it or by
  // Generate). It says what the motion text asks for that an animation
  // cannot do. Typing is taken a moment after the last key, so the line
  // neither flickers nor is read out on every key. Only typing waits: a
  // text set by anything else (a template, a restore) and a change of
  // action are taken as they stand, at once, so the line never speaks for
  // a text that is no longer in the box. motionKeys counts the changes a
  // key made in the box; a change of the text that comes with no new key (a
  // template, a restore, a paste, a drop, a cut) is taken at once, even when
  // its text equals one typed before. The names and costs in the line come
  // from the style registry, never typed here.
  const motionBoxId = useId();
  const motionHelpId = useId();
  const [motionKeys, setMotionKeys] = useState(0);
  const [motionSeen, setMotionSeen] = useState({ text: motionPrompt, keys: 0, typed: false });
  if (motionSeen.text !== motionPrompt || motionSeen.keys !== motionKeys) {
    setMotionSeen({ text: motionPrompt, keys: motionKeys, typed: motionSeen.keys !== motionKeys });
  }
  const [motionSettled, setMotionSettled] = useState({ text: '', action: selectedAction });
  const motionWaits = motionSeen.typed && motionSeen.text === motionPrompt && motionSettled.action === selectedAction;
  useEffect(() => {
    const settle = () =>
      setMotionSettled((was) =>
        was.text === motionPrompt && was.action === selectedAction ? was : { text: motionPrompt, action: selectedAction },
      );
    if (!motionWaits) {
      settle();
      return;
    }
    const timer = setTimeout(settle, MOTION_CATCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [motionPrompt, selectedAction, motionWaits]);
  const motionText = motionWaits ? motionSettled.text : motionPrompt;
  const motionCaught = motionCatch(motionText, selectedAction);
  const sideViewStyle = getStyleById(SIDE_VIEW_STYLE_ID);
  const fourAngleStyle = getStyleById(FOUR_ANGLE_STYLE_ID);
  // The line and its button (generate-pass.md 4.2). A handed-over sprite's
  // facing, when known, quiets the line for that same facing.
  const handoffFacing = useSpriteStore((s) => s.handoffFacing);
  const handoffSubject = useSpriteStore((s) => s.handoffSubject);
  const motionLineNow = sideViewStyle
    ? motionLine(motionCaught, motionText, handoffFacing, fourAngleStyle?.label ?? null)
    : null;
  // The line as words, for the read-out: the cost with its unit.
  const motionCaughtLine =
    motionLineNow === null
      ? null
      : motionLineNow.kind === 'directions' && fourAngleStyle
        ? `${motionLineNow.text} (${fourAngleStyle.tokenCost} tokens).`
        : motionLineNow.text;
  // "Make a side view" and "Open 4-Angle Walking" leave this tab; the page
  // takes the request (G0, G1). The accepted character stays kept (4.5).
  // Each button asks the page for another tab (G0's store requests). Create
  // Sprite takes "Make a side view" only once G2's "What's it for?" card is
  // in, so until then that button is not shown (SIDE_VIEW_REQUEST_TAKEN,
  // generateTabs.ts; AUDIT g4-animate-r1 M3). The page opens Animate from
  // Text for "Open 4-Angle Walking", and its form takes the request.
  const handleMakeSideView = useCallback(() => {
    useSpriteStore.getState().requestCreate({ card: 'side', subject: handoffSubject });
  }, [handoffSubject]);
  const handleOpenFourAngle = useCallback(() => {
    useSpriteStore.getState().requestTextAnimation({ styleId: FOUR_ANGLE_STYLE_ID, subject: handoffSubject });
  }, [handoffSubject]);
  // Once a line has shown, the room it took stays (a min-height that only
  // grows). A page that gets shorter while it is scrolled to its end pulls
  // everything down, and the person's next click lands on another control.
  const motionLineRef = useRef<HTMLDivElement>(null);
  const [motionLineRoom, setMotionLineRoom] = useState(0);
  useEffect(() => {
    const line = motionLineRef.current;
    if (!line || motionCaughtLine === null) return;
    const keepRoom = () => setMotionLineRoom((room) => Math.max(room, Math.ceil(line.getBoundingClientRect().height)));
    keepRoom();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(keepRoom);
    observer.observe(line);
    return () => observer.disconnect();
  }, [motionCaughtLine]);
  // What a screen reader hears: a line once, when it appears or changes.
  // A line that comes back soon for a text that only grew from the text
  // that last showed it ("turn" to "turning") is not said again; for
  // another text, or after a longer gap, it is. The words stay in the
  // read-out element for a moment, long enough to be picked up, then leave
  // it, so the line is not on the page twice.
  const [motionSpoken, setMotionSpoken] = useState('');
  const motionLineShownRef = useRef<string | null>(null);
  const motionLineGoneAtRef = useRef(0);
  const motionLineLastRef = useRef<{ line: string; text: string } | null>(null);
  useEffect(() => {
    if (motionCaughtLine === null) {
      if (motionLineShownRef.current !== null) {
        motionLineShownRef.current = null;
        motionLineGoneAtRef.current = Date.now();
      }
      return;
    }
    const shown = motionLineShownRef.current;
    const last = motionLineLastRef.current;
    motionLineShownRef.current = motionCaughtLine;
    motionLineLastRef.current = { line: motionCaughtLine, text: motionText };
    if (shown === motionCaughtLine) return;
    const backSoon = Date.now() - motionLineGoneAtRef.current < MOTION_SPEAK_AGAIN_MS;
    if (last !== null && last.line === motionCaughtLine && backSoon && motionText.startsWith(last.text)) return;
    setMotionSpoken(motionCaughtLine);
  }, [motionCaughtLine, motionText]);
  useEffect(() => {
    if (motionSpoken === '') return;
    const clear = setTimeout(() => setMotionSpoken(''), MOTION_SPOKEN_CLEAR_MS);
    return () => clearTimeout(clear);
  }, [motionSpoken]);
  // sizeWarning: the character is present and not the selected size.
  // The reason Generate is disabled is the bar's hint, below; a generation
  // pause (src/lib/generationPause.ts) comes before all of them.
  const gate = generateGate({
    character,
    selectedResolution,
    isCustomAction,
    motionPrompt,
    tokenBalance,
    tokenCost,
    isGenerating,
  });
  const { sizeWarning } = gate;
  // A character with pixel edits, or kept from before Room to move, is not
  // re-fitted: the card offers a fresh prep at the new size instead.
  const roomReprep = sizePlan(character, characterSizePct) === 'reprep';
  // Generate is off while Auto-Prep is open, as the bar's hint says: the
  // card's character is not the one being checked (AUDIT g4-animate-r1 L1).
  const canGenerate = !GENERATION_PAUSED && gate.canGenerate && !pendingPrep && !refitPending(character, characterSizePct, characterAnchor);

  // The steps and the bar (generate-pass.md section 1, Animate rows), with
  // G1's rules (badgeStates): step 1 is done once a character is accepted
  // and Auto-Prep is closed (a size mismatch is the bar's own row 6, not a
  // step); step 2 has a default, so it is done; step 3 is required only for
  // Custom Action, and otherwise counts as done (5.3 item 5). The next step
  // is the first required one not done, the same step the hint names.
  const step1Done = !!character && !pendingPrep;
  const step3Needed = isCustomAction && !motionPrompt.trim();
  const [badge1, badge2, badge3] = badgeStates(
    [{ required: true, done: step1Done }, { required: true, done: true }, { required: isCustomAction, done: !step3Needed }],
    guideShowing,
  );
  const stepState = (n: 1 | 2 | 3): BadgeState => (n === 1 ? badge1 : n === 2 ? badge2 : badge3);
  const actionName = ACTIONS.find((a) => a.id === selectedAction)?.name ?? '';
  const barSummary = `${actionName} · ${selectedResolution} px · ${frameCount} frames · ${
    insufficientTokens ? `${tokenCost} tokens · you have ${tokenBalance.toLocaleString('en-US')}` : `${tokenCost} of ${tokenBalance.toLocaleString('en-US')} tokens`
  }`;
  // The bar's hint: the first row that applies (row 1 is the button's own).
  // Paused, screen readers get the whole message, as on Create Sprite.
  const barShort = !isGenerating && !GENERATION_PAUSED && !guideShowing && !pendingPrep && !!character && !step3Needed && !sizeWarning && insufficientTokens;
  const barHint: ReactNode = isGenerating
    ? null
    : GENERATION_PAUSED
      ? (
        <>
          <span aria-hidden="true">{PAUSED_HINT}</span>
          <span className="sr-only">{GENERATION_PAUSED_MESSAGE}</span>
        </>
      )
      : guideShowing
        ? GUIDE_HINT
        : pendingPrep
          ? 'Step 1: check your character, then press Use This.'
          : !character
            ? 'Step 1: add your character.'
            : step3Needed
              ? 'Step 3: describe the action.'
              : sizeWarning
                ? `This character is ${charWidth}x${charHeight}. Choose ${charWidth} or prepare it again.`
                : barShort
                  ? (
                    <>
                      You need {tokensNeeded} more {tokensWord(tokensNeeded)} for this action.{' '}
                      <a
                        href="/buy-tokens"
                        className="inline-flex items-center pointer-coarse:min-h-11 lg:pointer-coarse:-my-3 text-accent-amber underline hover:text-accent-amber-strong"
                      >
                        Get tokens
                      </a>
                    </>
                  )
                  : 'Step 4: Generate.';

  return (
    <>
    <div className="space-y-6">
      {/* Step 1: the character */}
      <div ref={step1Ref}>
        <StepLabel n={1} state={stepState(1)}>Your character</StepLabel>
        {/* Always in the page, so a screen reader hears the arrival once. */}
        <p role="status" aria-live="polite" className="sr-only">
          {arrivalSpoken}
        </p>

        {characterDataUrl ? (
          <div className="rounded-lg border border-border-default bg-bg-surface p-4">
            {/* Under 480 px the text takes a row of its own under the
                picture, so its 12 px lines are never squeezed. */}
            <div className="flex flex-wrap items-start gap-4">
              <div
                className="flex-shrink-0 rounded border border-border-subtle overflow-hidden"
                style={{
                  backgroundImage:
                    'linear-gradient(45deg, #2a2725 25%, transparent 25%), linear-gradient(-45deg, #2a2725 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #2a2725 75%), linear-gradient(-45deg, transparent 75%, #2a2725 75%)',
                  backgroundSize: '8px 8px',
                  backgroundPosition: '0 0, 0 4px, 4px -4px, -4px 0',
                }}
              >
                <img
                  src={characterDataUrl}
                  alt="Character"
                  className="block max-w-[128px] max-h-[128px]"
                  style={{ imageRendering: 'pixelated' }}
                />
              </div>
              <div className="flex-1 min-w-0 max-[480px]:order-last max-[480px]:basis-full">
                <p className="text-xs font-mono text-text-primary">Character ready</p>
                <p className="text-xs font-mono text-text-secondary mt-1">
                  {charWidth}x{charHeight} · transparent background
                </p>
                {sizeWarning ? (
                  <p className="text-xs font-mono text-red-400 mt-1">
                    Prepared at {charWidth}x{charHeight}. Choose {charWidth} or prepare it again.
                  </p>
                ) : (
                  <p className="text-xs font-mono text-green-400 mt-1">
                    Ready for animation
                  </p>
                )}
                {!sizeWarning && roomReprep && (
                  <p data-room-card-line className="text-xs font-mono text-text-secondary mt-1">
                    {cardSizeLine(character?.pct, characterSizePct)}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={handleRemoveChar}
                aria-label="Remove character"
                className="ml-auto flex-shrink-0 p-1.5 rounded text-text-secondary hover:text-text-primary hover:bg-bg-hover cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            {/* Under the row, so it has the card's full width on a phone.
                Hidden while the re-prep is open below; Remove still works. */}
            {sizeWarning && !pendingPrep && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="mt-3 whitespace-nowrap"
                onClick={handleReprep}
              >
                Prepare at {selectedResolution}x{selectedResolution}
              </Button>
            )}
            {!sizeWarning && roomReprep && !pendingPrep && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="mt-3 whitespace-nowrap pointer-coarse:min-h-11"
                onClick={handleReprep}
              >
                {prepareAtLabel(characterSizePct)}
              </Button>
            )}
          </div>
        ) : pendingPrep ? null : (
          <div
            onClick={() => fileInputRef.current?.click()}
            className="flex flex-col items-center justify-center rounded-lg border-2 border-dashed
              border-border-default bg-bg-surface py-12 px-8 cursor-pointer transition-all duration-200
              hover:border-border-strong hover:bg-bg-elevated"
          >
            <div className="flex items-center justify-center w-14 h-14 rounded-lg bg-bg-elevated mb-4">
              <UploadCloud size={28} className="text-text-secondary" />
            </div>
            <p className="text-sm font-mono text-text-secondary text-center mb-1">
              Drop your pixel art character here
            </p>
            <p className="text-xs font-mono text-text-secondary text-center text-balance mb-1">
              Works best on a plain background in a color your character doesn&apos;t use.
            </p>
            <p className="text-xs font-mono text-text-secondary text-center mb-3">
              PNG, JPG, or WebP &middot; any size, we&apos;ll auto-crop and resize
            </p>
            <Button
              variant="secondary"
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                fileInputRef.current?.click();
              }}
            >
              Browse files
            </Button>
          </div>
        )}

        {/* Auto-Prep inside step 1 (generate-pass.md 5.3): in place of the drop
            zone, or under the card on a re-prep from its "Prepare at N" (the
            card stays until Use This replaces it). Resizes to
            selectedResolution x selectedResolution. */}
        <div className={character && pendingPrep ? 'mt-3' : undefined}>
        {pendingPrep && (
          <CharacterAutoPrep
            // A new source always gets a fresh Auto-Prep, so a fit made for
            // the previous source can never count as current (audit r2).
            key={pendingPrep.dataUrl}
            sourceDataUrl={pendingPrep.dataUrl}
            sourceWidth={pendingPrep.width}
            sourceHeight={pendingPrep.height}
            targetSize={selectedResolution}
            onAccept={handleAutoPrepAccept}
            onCancel={handleAutoPrepCancel}
            characterSizePct={characterSizePct}
            anchor={characterAnchor}
            initialSkipBgRemoval={pendingPrep.skipBgRemoval}
            initialTolerance={pendingPrep.tolerance}
            replacing={character ? { width: charWidth, height: charHeight, edited: character.edited } : null}
            onChangeSize={handleChangeSize}
            headingId={prepHeadingId}
          />
        )}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif,.png,.jpg,.jpeg,.webp,.gif"
          onChange={handleFileUpload}
          className="hidden"
        />
      </div>

      {/* Action selector */}
      <div>
        <StepLabel n={2} state={stepState(2)} className="mb-3">Action</StepLabel>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {ACTIONS.map((action) => {
            const active = selectedAction === action.id;
            const actionCost = getTokenCost(ACTION_STYLE_MAP[action.id] ?? '');
            return (
              <button
                key={action.id}
                onClick={() => setSelectedAction(action.id)}
                className={`
                  text-left rounded-lg border p-3 transition-all duration-150 cursor-pointer
                  ${active
                    ? 'border-accent-amber bg-accent-amber-glow'
                    : 'border-border-default bg-bg-surface hover:border-border-strong hover:bg-bg-elevated'
                  }
                `}
              >
                <div className="flex items-center gap-2 mb-0.5">
                  <h3 className={`text-xs font-mono font-semibold ${active ? 'text-accent-amber' : 'text-text-primary'}`}>
                    {action.name}
                  </h3>
                  {active && <Check size={12} className="text-accent-amber" />}
                  <span className={`ml-auto text-xs font-mono ${active ? 'text-text-primary' : 'text-text-secondary'}`}>{actionCost} 🪙</span>
                </div>
                <p className={`text-xs font-mono ${active ? 'text-text-primary' : 'text-text-secondary'}`}>{action.desc}</p>
              </button>
            );
          })}
        </div>
        {/* Room to move (DESIGN 2026-12-03-026): under Action, since the
            size follows the action. */}
        <RoomToMove
          characterSizePct={characterSizePct}
          onCharacterSizePctChange={setCharacterSizePct}
          anchor={characterAnchor}
          onAnchorChange={setCharacterAnchor}
          suggestion={{ action: ACTIONS.find((a) => a.id === selectedAction)?.name ?? selectedAction, pct: suggestedSizePct(selectedAction) }}
          previewDataUrl={characterDataUrl}
          frameSize={selectedResolution}
          fit={character?.fit ?? null}
        />
      </div>

      {/* Motion prompt. "relative" keeps the hidden read-out paragraph inside
          this block; without it that paragraph is laid out against the
          document and the whole window scrolls. */}
      <div className="relative">
        <StepLabel n={3} state={stepState(3)} htmlFor={motionBoxId} className="mb-1">
          {motionLabel(isCustomAction)}
        </StepLabel>
        <textarea
          id={motionBoxId}
          value={motionPrompt}
          onChange={(e) => {
            setMotionPrompt(e.target.value);
            // A key waits; a paste, a drop or a cut is taken at once.
            const how = (e.nativeEvent as InputEvent).inputType ?? '';
            if (!/^(?:insertFrom|deleteBy)/.test(how)) setMotionKeys((n) => n + 1);
          }}
          placeholder={motionPlaceholder(selectedAction)}
          aria-describedby={motionHelpId}
          aria-required={isCustomAction}
          rows={2}
          className="w-full rounded-lg bg-bg-elevated border border-border-default px-3 py-2
            text-xs font-mono text-text-primary placeholder:text-text-secondary resize-none
            focus:outline-none focus:border-accent-amber
            [@media(hover:none)_and_(pointer:coarse)]:min-h-[calc(3lh+1rem+2px)]
            max-[340px]:min-h-[calc(3lh+1rem+2px)]"
        />
        <p id={motionHelpId} className="text-xs font-mono text-text-secondary mt-1">
          {MOTION_HELP}
        </p>
        {startWordsFor(selectedAction) !== '' && motionPrompt === startWordsFor(selectedAction) && (
          <p data-jump-filled className="text-xs font-mono text-text-secondary mt-1">{JUMP_FILLED_LINE}</p>
        )}
        {/* The line and its button (4.2). Empty when the text asks for
            nothing an animation cannot do; its room stays once a line has
            shown (motionLineRoom). It holds a button, so it is not a status
            box: its words are read once by the region below. */}
        <div
          ref={motionLineRef}
          style={motionLineRoom > 0 ? { minHeight: motionLineRoom } : undefined}
        >
          {motionLineNow !== null && (
            <div className="mt-2 rounded-lg border border-accent-amber/50 bg-accent-amber/10 p-3 space-y-3">
              <p className="text-xs font-mono text-text-primary">
                {motionLineNow.text}
                {motionLineNow.kind === 'directions' && fourAngleStyle && (
                  <>
                    {' ('}
                    {fourAngleStyle.tokenCost}
                    <span aria-hidden="true">{'\u00A0'}🪙</span>
                    <span className="sr-only"> tokens</span>
                    {').'}
                  </>
                )}
              </p>
              {motionLineNow.button === 'side-view' && SIDE_VIEW_REQUEST_TAKEN && (
                <Button type="button" variant="secondary" size="sm" onClick={handleMakeSideView} className="pointer-coarse:min-h-11">
                  <Gamepad2 size={14} aria-hidden="true" />
                  Make a side view
                </Button>
              )}
              {motionLineNow.button === 'four-angle' && (
                <Button type="button" variant="secondary" size="sm" onClick={handleOpenFourAngle} className="pointer-coarse:min-h-11">
                  <Film size={14} aria-hidden="true" />
                  Open 4-Angle Walking
                </Button>
              )}
            </div>
          )}
        </div>
        {/* Always in the page, so a screen reader hears a new line once. */}
        <p role="status" aria-live="polite" className="sr-only">
          {motionSpoken}
        </p>
      </div>

      {/* More settings: resolution, frame count and saved templates, closed
          by default and kept per browser (generate-pass.md 4.1). "Change size"
          in step 1 and the failure text's advice open it. */}
      <div className="border-t border-border-subtle pt-2">
        <button
          type="button"
          aria-expanded={moreOpen}
          aria-controls={moreId}
          onClick={() => setMore(!moreOpen)}
          className="flex items-center gap-2 pointer-coarse:min-h-11 py-2 text-xs font-mono text-text-secondary hover:text-text-primary cursor-pointer"
        >
          <ChevronDown size={16} className={`transition-transform ${moreOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
          More settings: resolution, frame count, templates
        </button>
        {moreOpen && (
          <div id={moreId} className="space-y-6 pt-3">
          {/* Resolution picker, in More settings (G4). Its rendering depends on
              the selected style's resolutionMode:
              - locked  → non-editable label
              - variable / variable_special → preset buttons */}
          <div id={resolutionGroupId} tabIndex={-1} className="focus:outline-none">
            <label className="block text-xs font-mono text-text-secondary uppercase tracking-wider mb-2">
              Resolution
            </label>
            {currentMode.kind === 'locked' ? (
              <div className="inline-flex items-center gap-2 px-3 py-2 rounded bg-bg-elevated border border-border-default text-xs font-mono text-text-secondary">
                <Lock size={12} className="text-text-secondary" />
                {currentMode.size}&times;{currentMode.size}
                <span className="text-xs text-text-secondary">(locked for this style by Retro Diffusion)</span>
              </div>
            ) : (
              <div className="flex gap-1.5">
                {(currentMode.kind === 'variable_special'
                  ? currentMode.presets
                  : (ADVANCED_ANIM_RESOLUTION_PRESETS as readonly number[])
                ).map((res) => (
                  <button
                    key={res}
                    type="button"
                    aria-pressed={selectedResolution === res}
                    onClick={() => handleResolutionChange(res)}
                    className={`px-3 py-1.5 rounded text-xs font-mono cursor-pointer transition-colors
                      ${selectedResolution === res
                        ? 'bg-accent-amber text-bg-primary'
                        : 'bg-bg-elevated text-text-secondary hover:bg-bg-hover border border-border-subtle'
                      }`}
                  >
                    {res}
                  </button>
                ))}
              </div>
            )}
            <p className="text-xs font-mono text-text-secondary mt-1">
              {currentMode.kind === 'locked'
                ? 'Retro Diffusion locks this style at this resolution. For higher resolutions, choose a Walking/Idle/Attack style instead.'
                : 'Larger = more detail. Cost is flat per generation. No resolution surcharge.'}
            </p>
            {/* Fallback promise, static copy. Only the true part stays: a large
                animation that fails is redone at 64px (see the RescueInfo notice
                in GenerationResult). */}
            {currentMode.kind !== 'locked' && (selectedResolution === 128 || selectedResolution === 256) && (
              <p className="text-xs font-mono text-text-secondary mt-1">
                If a large animation doesn&apos;t finish, we&apos;ll automatically make a 64px version so you still get one.
              </p>
            )}
          </div>

          {/* Frame count */}
          <div>
            <label className="block text-xs font-mono text-text-secondary mb-2">
              Frame count
            </label>
            <div className="flex gap-1.5">
              {FRAME_COUNTS.map((fc) => (
                <button
                  key={fc}
                  onClick={() => setFrameCount(fc)}
                  className={`px-3 py-1.5 rounded text-xs font-mono cursor-pointer transition-colors
                    ${frameCount === fc
                      ? 'bg-accent-amber text-bg-primary'
                      : 'bg-bg-elevated text-text-secondary hover:bg-bg-hover border border-border-subtle'
                    }`}
                >
                  {fc}
                </button>
              ))}
            </div>
            <p className="text-xs font-mono text-text-secondary mt-1">
              More frames = smoother animation, longer generation time
            </p>
          </div>

          {/* Saved templates (v0.5.12): character-agnostic, persisted to
              spritebrew:animate:templates. Click a pill to load all 7 form
              fields; X to delete. Save current as a new template via the
              inline input below.
              NB: two orphan JSX-only comment blocks lived here through
              d1feb76 (a July-15 "transparency toggle removed" note + this
              one). On the Turbopack production build they correlated with
              symptom A of the July-16 regression report: every JSX sibling
              after these two adjacent comment-only expressions failed to
              render. Merged into a single comment as a defensive fix; there
              is nothing runtime-load-bearing in either block. */}
          <div>
            <label className="block text-xs font-mono text-text-secondary uppercase tracking-wider mb-2">
              Saved Templates
            </label>

            {templates.length === 0 ? (
              <p className="text-xs font-mono text-text-secondary mb-2">
                No saved templates yet. Save the current config below to start a library.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5 mb-2">
                {templates.map((tpl) => (
                  <div
                    key={tpl.id}
                    className="inline-flex items-center rounded border border-border-default bg-bg-surface hover:border-border-strong overflow-hidden transition-colors"
                  >
                    <button
                      onClick={() => handleLoadTemplate(tpl)}
                      className="px-2.5 py-1 text-xs font-mono text-text-primary hover:text-accent-amber cursor-pointer max-w-[180px] truncate"
                      title={`Load "${tpl.name}"`}
                    >
                      {tpl.name}
                    </button>
                    <button
                      onClick={() => handleDeleteTemplate(tpl.id)}
                      className="px-1.5 py-1 text-text-secondary hover:text-red-400 cursor-pointer border-l border-border-subtle"
                      title={`Delete "${tpl.name}"`}
                      aria-label={`Delete template ${tpl.name}`}
                    >
                      <X size={11} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {showSaveInput ? (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={saveInputValue}
                  onChange={(e) => {
                    setSaveInputValue(e.target.value);
                    if (templateError) setTemplateError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleSaveTemplate();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      handleCancelSaveInput();
                    }
                  }}
                  autoFocus
                  maxLength={MAX_TEMPLATE_NAME_LEN}
                  placeholder="Template name…"
                  className="flex-1 min-w-0 rounded bg-bg-elevated border border-border-default px-2.5 py-1
                    text-xs font-mono text-text-primary placeholder:text-text-secondary
                    focus:outline-none focus:border-accent-amber"
                />
                <button
                  onClick={handleSaveTemplate}
                  disabled={!saveInputValue.trim()}
                  className="px-2.5 py-1 rounded text-xs font-mono bg-accent-amber text-bg-primary
                    hover:bg-accent-amber/90 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-colors"
                >
                  Save
                </button>
                <button
                  onClick={handleCancelSaveInput}
                  className="p-1 text-text-secondary hover:text-text-primary cursor-pointer"
                  aria-label="Cancel"
                >
                  <X size={14} />
                </button>
              </div>
            ) : (
              <button
                onClick={() => setShowSaveInput(true)}
                disabled={templates.length >= MAX_TEMPLATES}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-mono
                  bg-bg-elevated text-text-secondary hover:bg-bg-hover border border-border-subtle
                  disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-colors"
                title={templates.length >= MAX_TEMPLATES ? `Template limit reached (${MAX_TEMPLATES})` : 'Save current config as a named template'}
              >
                <Save size={11} />
                Save current as template…
              </button>
            )}

            {templateError && (
              <p className="text-xs font-mono text-red-400 mt-1.5">
                {templateError}
              </p>
            )}
          </div>

          </div>
        )}
      </div>

      {/* Error */}
      {generationError && (
        <div className="rounded-lg bg-red-500/10 border border-red-500/20 px-4 py-3">
          <div className="flex items-start gap-2">
            <AlertCircle size={14} className="text-red-400 flex-shrink-0 mt-0.5" />
            <p className="text-xs font-mono text-red-400">
              {generationError.includes('buy more tokens') ? (
                <>
                  {generationError.replace('buy more tokens!', '')}
                  <a href="/buy-tokens" className="underline hover:text-red-300">buy more tokens</a>!
                </>
              ) : generationError}
            </p>
            <button
              onClick={() => setGenerationError(null)}
              className="ml-auto text-red-400 hover:text-red-300 cursor-pointer flex-shrink-0"
            >
              <X size={12} />
            </button>
          </div>
          {/* Case-blind, as on Create: the free-tier cap's message reads "Top up" (REV 2026-11-17-006, H1; REV-M1, 2026-11-17-012). */}
          {/top up/i.test(generationError) && (
            <a
              href="/buy-tokens"
              className="inline-block mt-2 ml-6 px-3 py-1.5 rounded text-xs font-mono
                bg-accent-amber text-bg-primary hover:bg-accent-amber/90 transition-colors"
            >
              Buy Tokens
            </a>
          )}
        </div>
      )}

      {/* Sticky-button bottom spacer — keeps the last form element clear of the fixed bar below */}
      <div className="h-20" aria-hidden="true" />
    </div>

    {/* Sticky generate bar: viewport-fixed at bottom, sidebar-offset on desktop.
        Marked for G1's AppShell, which keeps room and scroll padding as tall
        as the bar (AUDIT g4-animate-r1 M2; DESIGN 2026-11-18-072 items 1 and 4). */}
    <div
      data-generate-bar=""
      className="fixed bottom-0 left-0 right-0 lg:left-[var(--sidebar-width)] z-40 px-4 py-3 backdrop-blur-md border-t isolate transform-gpu overscroll-none"
      style={{
        backgroundColor: 'rgba(20, 18, 16, 0.92)',
        borderColor: '#3a3430',
        paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))',
      }}
    >
      <div className="max-w-5xl mx-auto">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-3">
          <p className="text-xs font-mono text-text-secondary">
            {barSummary}
          </p>
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
            {barHint && (
              <p id="animate-generate-hint" className="text-xs font-mono text-text-primary">
                {barHint}
              </p>
            )}
            <Button
              size="lg"
              onClick={handleGenerate}
              disabled={!canGenerate || isGenerating}
              className={`w-full sm:w-auto whitespace-nowrap pointer-coarse:min-h-11 ${!isGenerating && canGenerate ? 'animate-pulse motion-reduce:animate-none' : ''}`}
              // Dimmed: the fill dims, the label stays at full strength (G1's DIMMED_GENERATE; AUDIT g4-animate-r1 M5).
              style={!isGenerating && canGenerate ? undefined : DIMMED_GENERATE}
              aria-describedby={barHint ? 'animate-generate-hint' : undefined}
            >
              {isGenerating ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  Brewing...
                </>
              ) : (
                <>
                  <Play size={16} />
                  Generate animation · {tokenCost}
                  <span aria-hidden="true">{' '}🪙</span>
                  <span className="sr-only"> tokens</span>
                </>
              )}
            </Button>
          </div>
        </div>
      </div>
    </div>
    </>
  );
}
