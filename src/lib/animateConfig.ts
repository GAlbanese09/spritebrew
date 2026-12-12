/**
 * Animate form config — auto-save / auto-restore (v0.5.11 Piece A) +
 * named templates (v0.5.12 Piece B).
 *
 * Piece A — persists the user's last-used Animate config to localStorage so
 * a refresh, navigation away, or tab switch doesn't reset their frame count /
 * action / background color / etc. back to defaults (the bug Ryvandal
 * documented Day-13). Backed by KEY = 'spritebrew:animate:latest'.
 *
 * Piece B — adds a named-template layer on top: the user can save the
 * current 7 config fields under a name, list saved templates, click to
 * load, and delete. Backed by TEMPLATES_KEY = 'spritebrew:animate:templates',
 * capped at MAX_TEMPLATES.
 *
 * NOT persisted (either store): the character image itself (per-use input,
 * not config), the pending-dataUrl pipeline state, or any handoff one-shots
 * from spriteStore. Templates are character-agnostic by design.
 *
 * Persistence shape is the readActiveJob() idiom from useGenerationPoll.ts:
 * typed object, JSON.stringify on save, JSON.parse + per-field validation on
 * load, returns null only when the record is unrecoverable. Per-field
 * validation falls back to defaults for individual stale values (rather than
 * rejecting the whole record) so one removed action ID doesn't nuke the
 * user's frame count too. Both loaders share the same validateConfig() path.
 */

import {
  ADVANCED_ANIM_RESOLUTION_PRESETS,
  ADVANCED_ANIM_DEFAULT_RESOLUTION,
  getResolutionMode,
  type ResolutionMode,
} from '@/lib/styleRegistry';
import type { Anchor } from '@/lib/pixelFit';

// ── Validation lists ─────────────────────────────────────────────────────────
// Keep in sync with AnimateForm.tsx (ACTIONS, FRAME_COUNTS). Intentional
// duplication: importing them from AnimateForm.tsx would create a circular
// import (AnimateForm also imports from here). These primitive lists are
// stable across releases; drift is low-risk and easy to spot in PR diffs.

const VALID_ACTION_IDS: readonly string[] = [
  'walking',
  'idle',
  'attack',
  'jump',
  'crouch',
  'destroy',
  'subtle_motion',
  'custom_action',
];

const VALID_FRAME_COUNTS: readonly number[] = [4, 6, 8, 10, 12, 16];

// Defaults — used as the fallback when a stale field can't be validated.
// Must match AnimateForm.tsx's useState defaults (DEFAULT_ACTION is the
// form's initial action, so it is exported and used there directly).
export const DEFAULT_ACTION = 'walking';
const DEFAULT_FRAME_COUNT = 4;
const DEFAULT_BG_COLOR = '#ff00ff';
const DEFAULT_CHARACTER_SIZE_PCT = 75;
/** The character size slider's range, in steps of 5. 100 fills the frame
 *  (what "Animation Padding" off meant before Room to move). */
export const MIN_CHARACTER_SIZE_PCT = 50;
export const MAX_CHARACTER_SIZE_PCT = 100;
/** "Where it stands" (headroom Part 2) starts Centered, today's placement,
 *  for every action. */
export const DEFAULT_ANCHOR: Anchor = 'center';
const MAX_MOTION_PROMPT_LEN = 500;

const KEY = 'spritebrew:animate:latest';

// ── Action to prompt style, and the snap-skip decision ──────────────────────

/** Map action id to the RD prompt_style for token cost and resolution lookup. */
export const ACTION_STYLE_MAP: Record<string, string> = {
  walking: 'rd_advanced_animation__walking',
  idle: 'rd_advanced_animation__idle',
  attack: 'rd_advanced_animation__attack',
  jump: 'rd_advanced_animation__jump',
  crouch: 'rd_advanced_animation__crouch',
  destroy: 'rd_advanced_animation__destroy',
  subtle_motion: 'rd_advanced_animation__subtle_motion',
  custom_action: 'rd_advanced_animation__custom_action',
};

const DEFAULT_ACTION_STYLE = 'rd_advanced_animation__walking';

/** The prompt style for an action; unknown actions use the walking style. */
export function actionPromptStyle(action: string): string {
  return ACTION_STYLE_MAP[action] ?? DEFAULT_ACTION_STYLE;
}

/**
 * Resolution mode when the registry has none for the action's style. One
 * module object, so that two actions with no registered mode share it and
 * compare equal by identity (the form's resolution snap effect depends on
 * the mode object, not on the action).
 */
const FALLBACK_RESOLUTION_MODE: ResolutionMode = {
  kind: 'variable',
  min: 32,
  max: 256,
  default: ADVANCED_ANIM_DEFAULT_RESOLUTION,
};

/**
 * The resolution mode for an action. Returns the registry's own mode object
 * (getResolutionMode returns the same object for every rd_advanced_animation
 * style), so identity changes only when the mode really changes.
 */
export function resolutionModeForAction(action: string): ResolutionMode {
  return getResolutionMode(actionPromptStyle(action)) ?? FALLBACK_RESOLUTION_MODE;
}

// ── Room to move (design/tickets/animate-headroom.md, Part 1) ───────────────

/**
 * The size each action starts at, from PILOT's character pack tests 2 and 3
 * (build/character-pack/test-2.md, test-3.md): room made Attack's swing
 * happen at 60 to 70; at 60 Idle grew a grey disc behind the figure, and at
 * 85 it was clean; room did not lift Jump, so Jump and Custom Action keep
 * today's 75; the other actions fill the frame, as today.
 */
const SUGGESTED_SIZE_PCT: Record<string, number> = {
  attack: 65,
  destroy: 65,
  idle: 85,
  jump: 75,
  custom_action: 75,
};

/** The size an action starts at when it is picked. */
export function suggestedSizePct(action: string): number {
  return SUGGESTED_SIZE_PCT[action] ?? MAX_CHARACTER_SIZE_PCT;
}

/** The saved `paddingEnabled` field, kept for older readers of a save: on
 *  whenever the character is smaller than the frame. */
export function paddingFromSize(pct: number): boolean {
  return pct < MAX_CHARACTER_SIZE_PCT;
}

/** Words that ask for one jump that lands. DESIGN 2026-12-11-038 found that
 *  "one jump in place: crouch, spring up, land on the same spot and stand
 *  still" gave one clean jump at 16, 8 and 6 frames on the Jump test's
 *  knight, where "jumping high into the air" gave a run or a hang. These
 *  are DESIGN's 55 characters of them (-058): "in place" says "on the same
 *  spot", and 55 is the most the motion box shows on every phone (AUDIT
 *  jump-words-1 r1 F1). */
const JUMP_START_WORDS = 'one jump in place: crouch, spring up, land, stand still';

/** The motion text an action starts with ('' for every action but Jump). */
export function startWordsFor(action: string): string {
  return action === 'jump' ? JUMP_START_WORDS : '';
}

/** An action's starting words from before, which a saved form may still
 *  hold untouched: Jump's before DESIGN 2026-12-11-038. Only loading reads
 *  them (validateConfig). */
const FORMER_START_WORDS: Readonly<Record<string, readonly string[]>> = {
  jump: ['jumping high into the air'],
};

/** Whether `text` is one of `action`'s starting words from before. */
function isFormerStartWords(action: string, text: string): boolean {
  return (FORMER_START_WORDS[action] ?? []).includes(text);
}

/**
 * The motion box's text after the action changes from `prevAction` to
 * `nextAction`. An empty box, or one still holding the previous action's
 * starting words unchanged, takes the next action's starting words (so
 * picking Jump fills it, and leaving Jump clears them); anything the person
 * typed or edited is kept. A saved copy of the starting words from before
 * loads as today's (validateConfig), so those words in the box are the
 * person's own and stay (AUDIT jump-words-1 r1 F2).
 */
export function nextMotionText(prevAction: string, nextAction: string, text: string): string {
  if (prevAction === nextAction) return text;
  const prevWords = startWordsFor(prevAction);
  const untouched = text.trim() === '' || (prevWords !== '' && text === prevWords);
  return untouched ? startWordsFor(nextAction) : text;
}

export interface SnapSkips {
  /** Arm the padding snap skip: the [selectedAction] effect will fire. */
  padding: boolean;
  /** Arm the resolution snap skip: the [currentMode] effect will fire. */
  resolution: boolean;
}

/**
 * Which snap-effect skips to arm when the form's action is set to
 * `nextAction` while `currentAction` is selected (auto-restore on mount and
 * template load). A skip must be armed only when its effect will actually
 * fire, or it stays armed and swallows the user's next real action change:
 *
 * - the padding snap runs on every selectedAction change, so it fires only
 *   when the action really changes (React drops an identical set);
 * - the resolution snap runs on every currentMode change, so it fires only
 *   when the two actions map to different mode objects. Today every Animate
 *   action maps to the same object, so this is always false.
 *
 * `modeFor` exists so a test can stub a differing mode without changing the
 * registry; the form uses the default.
 */
export function snapSkips(
  nextAction: string,
  currentAction: string,
  modeFor: (action: string) => ResolutionMode = resolutionModeForAction
): SnapSkips {
  return {
    padding: nextAction !== currentAction,
    resolution: modeFor(nextAction) !== modeFor(currentAction),
  };
}

// ── Transparent-background toggle (fix a) ────────────────────────────────────
// Separate top-level key from `KEY` above (which stores form config as one
// blob). This is a single boolean the user rarely changes; keeping it in its
// own key means we don't have to schema-bump SavedAnimateConfig or migrate
// existing users. Absent key reads as DEFAULT_TRANSPARENT_BG so returning
// users default to transparent output — that's the RD-honored path added
// once RD confirmed remove_bg: true works on rd_advanced_animation__* styles.
export const TRANSPARENT_BG_STORAGE_KEY = 'spritebrew:animate:transparentBg';
export const DEFAULT_TRANSPARENT_BG = true;

// ── Template layer (Piece B) ─────────────────────────────────────────────────

const TEMPLATES_KEY = 'spritebrew:animate:templates';

/** Hard cap on saved templates. UI is responsible for the user-facing "limit
 *  reached" message — saveTemplate just returns null when the cap is hit. */
export const MAX_TEMPLATES = 20;

/** Max template-name length after trim. Names longer than this are truncated
 *  on save (defensive — UI also caps via maxLength). */
export const MAX_TEMPLATE_NAME_LEN = 60;

// ── Public shape ─────────────────────────────────────────────────────────────

export interface SavedAnimateConfig {
  v: 1;
  selectedAction: string;
  frameCount: number;
  motionPrompt: string;
  selectedResolution: number;
  bgColor: string;
  paddingEnabled: boolean;
  characterSizePct: number;
  /** Where it stands. A save from before has none and reads Centered. */
  anchor: Anchor;
}

export interface AnimateTemplate {
  id: string;
  name: string;
  /** Unix ms timestamp. Plain number is simpler than ISO string for sorting. */
  createdAt: number;
  config: SavedAnimateConfig;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Strict 6-digit hex (matches what <input type="color"> emits). */
function isValidHexColor(s: unknown): s is string {
  return typeof s === 'string' && /^#[0-9a-fA-F]{6}$/.test(s);
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

/**
 * Per-field validation for a parsed config record. Shared between
 * loadLatestConfig (Piece A) and loadTemplates (Piece B) so both loaders
 * accept/reject the same shapes.
 *
 * Returns null only when the record is fundamentally unrecoverable:
 * non-object, or v !== 1 (schema version mismatch). Individual stale
 * fields fall back to defaults — graceful degradation.
 */
function validateConfig(obj: unknown): SavedAnimateConfig | null {
  if (!obj || typeof obj !== 'object' || (obj as { v?: unknown }).v !== 1) {
    return null;
  }

  const o = obj as Record<string, unknown>;

  const selectedAction =
    typeof o.selectedAction === 'string' && VALID_ACTION_IDS.includes(o.selectedAction)
      ? o.selectedAction
      : DEFAULT_ACTION;

  const frameCount =
    typeof o.frameCount === 'number' && VALID_FRAME_COUNTS.includes(o.frameCount)
      ? o.frameCount
      : DEFAULT_FRAME_COUNT;

  // A form saved with an action's starting words from before, untouched,
  // loads with today's, so a returning person sends the words that work
  // (Jump: HQ 2026-12-11-041, DESIGN -038). Words the person changed stay.
  const savedMotion =
    typeof o.motionPrompt === 'string'
      ? o.motionPrompt.slice(0, MAX_MOTION_PROMPT_LEN)
      : '';
  const motionPrompt = isFormerStartWords(selectedAction, savedMotion)
    ? startWordsFor(selectedAction)
    : savedMotion;

  const selectedResolution =
    typeof o.selectedResolution === 'number' &&
    (ADVANCED_ANIM_RESOLUTION_PRESETS as readonly number[]).includes(o.selectedResolution)
      ? o.selectedResolution
      : ADVANCED_ANIM_DEFAULT_RESOLUTION;

  const bgColor = isValidHexColor(o.bgColor) ? o.bgColor : DEFAULT_BG_COLOR;

  // A save from before Room to move with padding off (or no padding field,
  // which meant off) filled the frame: it restores as 100.
  const characterSizePct =
    o.paddingEnabled !== true
      ? MAX_CHARACTER_SIZE_PCT
      : typeof o.characterSizePct === 'number' && Number.isFinite(o.characterSizePct)
        ? clamp(Math.round(o.characterSizePct), MIN_CHARACTER_SIZE_PCT, MAX_CHARACTER_SIZE_PCT)
        : DEFAULT_CHARACTER_SIZE_PCT;
  const paddingEnabled = paddingFromSize(characterSizePct);

  // A save from before "Where it stands", or a value it does not know,
  // reads Centered, today's placement.
  const anchor: Anchor = o.anchor === 'ground' ? 'ground' : DEFAULT_ANCHOR;

  return {
    v: 1,
    selectedAction,
    frameCount,
    motionPrompt,
    selectedResolution,
    bgColor,
    paddingEnabled,
    characterSizePct,
    anchor,
  };
}

/** crypto.randomUUID() with a same-shape fallback for older runtimes. */
function newTemplateId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    // fall through
  }
  return `tpl-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

// ── Save / Load (Piece A) ────────────────────────────────────────────────────

export function saveLatestConfig(config: SavedAnimateConfig): void {
  if (typeof window === 'undefined') return;
  try {
    // Truncate motionPrompt on save as well (defensive — same cap as on load).
    const safe: SavedAnimateConfig = {
      ...config,
      motionPrompt: config.motionPrompt.slice(0, MAX_MOTION_PROMPT_LEN),
    };
    window.localStorage.setItem(KEY, JSON.stringify(safe));
  } catch {
    // Quota exceeded or localStorage disabled — silently drop. The form
    // continues to work; the user just won't get auto-restore next visit.
  }
}

export function loadLatestConfig(): SavedAnimateConfig | null {
  if (typeof window === 'undefined') return null;
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
  if (!raw) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  return validateConfig(parsed);
}

// ── Templates (Piece B) ──────────────────────────────────────────────────────

/**
 * Load all saved templates, newest first (by createdAt desc).
 *
 * Per-template: if the outer wrapper is malformed (missing id/name/createdAt
 * or wrong types) OR the nested config fails validateConfig, the template is
 * silently dropped from the returned list. The persisted list is NOT
 * rewritten — a stale entry that's invalid today might become valid again
 * after a schema bump, and the user can manually delete bad entries.
 */
export function loadTemplates(): AnimateTemplate[] {
  if (typeof window === 'undefined') return [];

  let raw: string | null;
  try {
    raw = window.localStorage.getItem(TEMPLATES_KEY);
  } catch {
    return [];
  }
  if (!raw) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }

  if (!Array.isArray(parsed)) return [];

  const out: AnimateTemplate[] = [];
  for (const entry of parsed) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    if (typeof e.id !== 'string' || !e.id) continue;
    if (typeof e.name !== 'string' || !e.name) continue;
    if (typeof e.createdAt !== 'number' || !Number.isFinite(e.createdAt)) continue;
    const cfg = validateConfig(e.config);
    if (!cfg) continue;
    out.push({
      id: e.id,
      name: e.name.slice(0, MAX_TEMPLATE_NAME_LEN),
      createdAt: e.createdAt,
      config: cfg,
    });
  }

  // Newest first — most recently saved templates rise to the top of the list.
  out.sort((a, b) => b.createdAt - a.createdAt);
  return out;
}

/**
 * Persist a new template. Returns the updated list on success, null on
 * failure (cap reached, empty name after trim, or localStorage error).
 *
 * The component is responsible for the user-facing distinction between
 * "cap reached" and "name required" — it can pre-flight check both before
 * calling. A null return here signals an unexpected failure (or a race) and
 * should surface a generic "couldn't save" message.
 */
export function saveTemplate(
  name: string,
  config: SavedAnimateConfig
): AnimateTemplate[] | null {
  if (typeof window === 'undefined') return null;

  const trimmed = name.trim().slice(0, MAX_TEMPLATE_NAME_LEN);
  if (!trimmed) return null;

  const existing = loadTemplates();
  if (existing.length >= MAX_TEMPLATES) return null;

  const next: AnimateTemplate = {
    id: newTemplateId(),
    name: trimmed,
    createdAt: Date.now(),
    config,
  };

  // newest-first ordering, mirrors loadTemplates' sort.
  const updated = [next, ...existing];

  try {
    window.localStorage.setItem(TEMPLATES_KEY, JSON.stringify(updated));
  } catch {
    return null;
  }

  return updated;
}

/**
 * Delete a template by id. Returns the updated list on success, null on
 * persistence failure. Deleting a non-existent id is a no-op (returns the
 * unchanged list).
 */
export function deleteTemplate(id: string): AnimateTemplate[] | null {
  if (typeof window === 'undefined') return null;

  const existing = loadTemplates();
  const updated = existing.filter((t) => t.id !== id);

  try {
    window.localStorage.setItem(TEMPLATES_KEY, JSON.stringify(updated));
  } catch {
    return null;
  }

  return updated;
}
