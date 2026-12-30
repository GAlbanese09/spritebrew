/**
 * ED-11 and ED-12, the editor's timeline and per-frame timing (HQ
 * 2026-12-01-023; DESIGN's ticket design/tickets/timeline.md v2; the spec
 * specs/editor-parity-2.md section 2). The frame list as plain data: the
 * operations the strip offers, durations, playback order and timing, the
 * session cap and the words. Pure, no DOM; tested in node by
 * scripts/editor-timeline-test.mjs.
 *
 * Every operation returns a new list, or the same list when it changes
 * nothing, and never changes a frame's pixels in place.
 */

// ---- Words (DESIGN's ticket; drafts for HQ, C23) ----
export const PLAY_LABEL = 'Play';
export const PAUSE_LABEL = 'Pause';
export const LOOP_LABEL = 'Loop';
export const PING_PONG_LABEL = 'Ping-pong';
export const ADD_FRAME_LABEL = 'Add frame';
export const DUPLICATE_FRAME_LABEL = 'Duplicate frame';
export const DELETE_FRAME_LABEL = 'Delete frame';
export const LAST_FRAME_REASON = 'An animation needs at least one frame.';
export const FRAMES_SHEET_LABEL = 'Frames';
/** The strip's button for the frames' timing, from 1024 px (DESIGN 2026-12-29-165, 2). */
export const TIMING_LABEL = 'Timing';
export const DURATION_LABEL = 'Duration';
export const MIXED_LABEL = 'Mixed';
export const DURATION_HELP = 'Use 20 to 5,000 ms, in steps of 10.';
export const FRAME_RATE_LABEL = 'Frame rate';
export const APPLY_TO_ALL_LABEL = 'Apply to all';
export const EDIT_ALL_FRAMES_LABEL = 'Edit all frames';
export const SET_ALL_LABEL = 'Set all';
export const CANCEL_LABEL = 'Cancel';

export function durationText(ms: number): string {
  return `${ms} ms`;
}
export function setForLabel(n: number): string {
  return `Set for ${n} ${n === 1 ? 'frame' : 'frames'}`;
}
export function setAllQuestion(ms: number): string {
  return `Set every frame to ${ms} ms? Frames with their own timing will lose it.`;
}
export function oneSpeedWarning(format: string, fps: number): string {
  return `${format} plays every frame at one speed, so this animation uses ${fps} fps there.`;
}
export function frameLabel(n: number): string {
  return `Frame ${n}`;
}
/** The FPS of a group whose frames are all alike at a rate no whole fps
 *  gives (DESIGN 2026-12-01-044, item 1). */
export function msEachLabel(ms: number): string {
  return `${ms} ms each`;
}
/** The Editor page's Save with several frames: it downloads the frame
 *  showing (DESIGN -044, item 4). */
export function saveFrameLabel(n: number): string {
  return `Save frame ${n} (download PNG)`;
}
/** Edit all frames on a group with a frame that has no image (AUDIT r1 H1;
 *  DESIGN 2026-12-01-048, item 2). */
export function noImageLine(n: number): string {
  return `Frame ${n} has no image, so this animation cannot open in the editor. Remove that frame from the animation, then try again.`;
}
/** Export's lines for a one-speed format (DESIGN -044, items 2 and 3; the
 *  summary's words -048, item 1): one
 *  per group with its own timing, led by its name when there are two or
 *  three; past three, one line for them all. */
export function oneSpeedText(format: string, groups: readonly { name: string; fps: number }[]): string[] {
  if (groups.length > 3) {
    return [`${groups.length} animations have their own timing. ${format} plays every frame at one speed, so each uses its Preview frame rate there.`];
  }
  return groups.map((g) => `${groups.length > 1 ? `${g.name}: ` : ''}${oneSpeedWarning(format, g.fps)}`);
}

export interface EditorFrame {
  /** Stable id: a sliced frame keeps its own, so Save writes it back. */
  id: string;
  /** How long the frame shows, in ms. */
  durationMs: number;
  /** RGBA, width * height * 4. Never changed in place. With layers, the
   *  cel of the layer being drawn on (editorLayers.ts). */
  pixels: Uint8ClampedArray;
  /** Layers L1: one cel per layer, bottom to top; absent for a frame of one
   *  layer, whose only cel is `pixels`. */
  cels?: Uint8ClampedArray[];
}

/** A frame as the pages hold it: an image, its id and its duration. The
 *  editor opens these and hands them back on Save. */
export interface EditorFrameSource {
  id: string;
  dataUrl: string;
  durationMs: number;
}

/** A frame the editor hands back on Save: whether its pixels differ from
 *  what it opened with (true for a frame it did not open). */
export interface SavedEditorFrame extends EditorFrameSource {
  changed: boolean;
}

// ---- Durations ----
export const DURATION_MIN = 20;
export const DURATION_MAX = 5000;
export const DURATION_STEP = 10;
/** The rate slicing has always used when a group has none. */
const DEFAULT_FPS = 8;

/** A typed duration: a whole number of ms, 20 to 5,000, in steps of 10, so
 *  a GIF (hundredths of a second, 20 ms at least) keeps it exactly. A
 *  trailing "ms" and thousands commas are allowed; anything else is null. */
export function parseDuration(text: string): number | null {
  const m = /^\s*(\d{1,3}(?:,\d{3})+|\d+)\s*(?:ms)?\s*$/i.exec(text);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ''));
  return isValidDuration(n) ? n : null;
}
export function isValidDuration(n: number): boolean {
  return Number.isInteger(n) && n >= DURATION_MIN && n <= DURATION_MAX && n % DURATION_STEP === 0;
}
/** A frame rate's duration, as slicing sets it: 1000 / fps rounded, kept
 *  within 20 to 5,000 ms. A rate that is not a positive number reads as 8. */
export function durationFromFps(fps: number): number {
  const f = Number.isFinite(fps) && fps > 0 ? fps : DEFAULT_FPS;
  return Math.min(DURATION_MAX, Math.max(DURATION_MIN, Math.round(1000 / f)));
}
/** The duration the chosen frames share, 'mixed' when they differ, null
 *  when none of them is in the list. */
export function sharedDuration(frames: readonly EditorFrame[], ids: readonly string[]): number | 'mixed' | null {
  const want = new Set(ids);
  let found: number | null = null;
  for (const f of frames) {
    if (!want.has(f.id)) continue;
    if (found === null) found = f.durationMs;
    else if (found !== f.durationMs) return 'mixed';
  }
  return found;
}
/** Every frame at the duration the group's fps gives: the timing exports
 *  have always written, kept byte for byte. */
export function isUniformAt(durations: readonly number[], fps: number): boolean {
  const d = durationFromFps(fps);
  return durations.length > 0 && durations.every((x) => x === d);
}
/** The frame rate the Frame rate field shows: the rate of the duration every
 *  frame shares, or null when they differ. */
export function frameRateFor(durations: readonly number[]): number | null {
  if (durations.length === 0 || durations.some((x) => x !== durations[0])) return null;
  const d = durations[0];
  return Number.isFinite(d) && d > 0 ? Math.max(1, Math.round(1000 / d)) : null;
}
export function hasMixedTiming(durations: readonly number[]): boolean {
  return durations.some((x) => x !== durations[0]);
}
/** Timing other than the group's fps gives: frames that differ, or frames
 *  all alike at another rate. Exports write such timing frame by frame;
 *  the FPS shows "Mixed" for it. */
export function ownTiming(durations: readonly number[], fps: number): boolean {
  return durations.length > 0 && !isUniformAt(durations, fps);
}
/** The whole frame rate whose duration every frame has (100 ms each is 10
 *  fps), or null when they differ or no whole rate gives theirs. */
export function wholeFpsFor(durations: readonly number[]): number | null {
  if (durations.length === 0 || hasMixedTiming(durations)) return null;
  const d = durations[0];
  if (!(Number.isFinite(d) && d > 0)) return null;
  const fps = Math.round(1000 / d);
  return fps >= 1 && durationFromFps(fps) === d ? fps : null;
}

/** The export formats that play every frame at one speed (from the
 *  exporter: none of them writes a duration per frame), by format id, with
 *  the name the Export line uses. */
export const ONE_SPEED_FORMATS = {
  texturepacker: 'TexturePacker JSON',
  gamemaker: 'GameMaker',
  rpgmaker: 'RPG Maker',
} as const;

// ---- The list ----
export function newFrameId(): string {
  return `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}
/** A blank frame after `index`, showing as long as that frame. */
export function insertBlankAfter(frames: readonly EditorFrame[], index: number, width: number, height: number, id: string = newFrameId()): EditorFrame[] {
  if (index < 0 || index >= frames.length) return frames as EditorFrame[];
  const src = frames[index];
  const size = width * height * 4;
  // Layers L1: a blank cel on every layer, `pixels` on the same layer as the
  // frame it follows.
  const cels = src.cels ? src.cels.map(() => blankCel(size)) : undefined;
  const blank: EditorFrame = cels
    ? { id, durationMs: src.durationMs, pixels: cels[activeCelIndex(src)], cels }
    : { id, durationMs: src.durationMs, pixels: new Uint8ClampedArray(size) };
  return [...frames.slice(0, index + 1), blank, ...frames.slice(index + 1)];
}
/** A copy of the frame at `index`, right after it (every layer's cel). */
export function duplicateAt(frames: readonly EditorFrame[], index: number, id: string = newFrameId()): EditorFrame[] {
  if (index < 0 || index >= frames.length) return frames as EditorFrame[];
  const f = frames[index];
  const cels = f.cels ? f.cels.map((c) => new Uint8ClampedArray(c)) : undefined;
  const copy: EditorFrame = cels
    ? { id, durationMs: f.durationMs, pixels: cels[activeCelIndex(f)], cels }
    : { id, durationMs: f.durationMs, pixels: new Uint8ClampedArray(f.pixels) };
  return [...frames.slice(0, index + 1), copy, ...frames.slice(index + 1)];
}
/** Layers L1: one zeroed buffer of a size, shared by every blank cel of
 *  that size. Cels are never changed in place (every change makes a new
 *  buffer), so an empty layer costs nothing until it is drawn on (AUDIT
 *  layers-l1 r1 MED-5). Only the latest size is kept. */
let blank: Uint8ClampedArray | null = null;
export function blankCel(size: number): Uint8ClampedArray {
  if (!blank || blank.length !== size) blank = new Uint8ClampedArray(size);
  return blank;
}
/** Layers L1: which of a frame's cels `pixels` is (0 without cels). */
export function activeCelIndex(f: EditorFrame): number {
  return f.cels ? Math.max(0, f.cels.indexOf(f.pixels)) : 0;
}
/** Without the frame at `index`; the last frame is never removed. */
export function deleteAt(frames: readonly EditorFrame[], index: number): EditorFrame[] {
  if (frames.length <= 1 || index < 0 || index >= frames.length) return frames as EditorFrame[];
  return [...frames.slice(0, index), ...frames.slice(index + 1)];
}
/** The frame at `from` moved to `to` (its index afterwards). */
export function moveFrame(frames: readonly EditorFrame[], from: number, to: number): EditorFrame[] {
  const n = frames.length;
  if (from === to || from < 0 || from >= n || to < 0 || to >= n) return frames as EditorFrame[];
  const rest = [...frames.slice(0, from), ...frames.slice(from + 1)];
  return [...rest.slice(0, to), frames[from], ...rest.slice(to)];
}
/** The chosen frames at `ms`; refused (the same list) off the range or step,
 *  or when nothing would change. */
export function setDurations(frames: readonly EditorFrame[], ids: readonly string[], ms: number): EditorFrame[] {
  if (!isValidDuration(ms)) return frames as EditorFrame[];
  return setDurationsRaw(frames, ids, ms);
}
/** As setDurations, for a frame rate's duration, which keeps its rounding. */
export function setDurationsRaw(frames: readonly EditorFrame[], ids: readonly string[], ms: number): EditorFrame[] {
  if (!(Number.isInteger(ms) && ms >= DURATION_MIN && ms <= DURATION_MAX)) return frames as EditorFrame[];
  const want = new Set(ids);
  let changed = false;
  const next = frames.map((f) => {
    if (!want.has(f.id) || f.durationMs === ms) return f;
    changed = true;
    return { ...f, durationMs: ms };
  });
  return changed ? next : (frames as EditorFrame[]);
}
/** The ids from frame `a` to frame `b`, either way round. */
export function rangeIds(frames: readonly EditorFrame[], a: number, b: number): string[] {
  const lo = Math.max(0, Math.min(a, b));
  const hi = Math.min(frames.length - 1, Math.max(a, b));
  return frames.slice(lo, hi + 1).map((f) => f.id);
}

// ---- Playback ----
export type PlayMode = 'loop' | 'ping-pong';
/** The frames one pass shows: a loop in order; ping-pong there and back,
 *  without showing either end twice. */
export function playOrder(n: number, mode: PlayMode): number[] {
  const fwd = Array.from({ length: Math.max(0, n) }, (_, i) => i);
  if (mode === 'loop' || n <= 2) return fwd;
  return [...fwd, ...fwd.slice(1, -1).reverse()];
}
/** The frame showing `t` ms into playback, each frame for its own duration. */
export function frameAtTime(durations: readonly number[], mode: PlayMode, t: number): number {
  const order = playOrder(durations.length, mode);
  if (order.length === 0) return 0;
  const total = order.reduce((sum, i) => sum + Math.max(1, durations[i]), 0);
  let left = ((Math.floor(t) % total) + total) % total;
  for (const i of order) {
    const d = Math.max(1, durations[i]);
    if (left < d) return i;
    left -= d;
  }
  return order[order.length - 1];
}

// ---- The session cap (spec section 2, "Memory") ----
/** Pixels across all of a session's frames: 64 frames of 512 by 512, or
 *  256 of 256 by 256. The single image cap stays as it is. */
export const SESSION_MAX_PIXELS = 16 * 1024 * 1024;
export function sessionFits(width: number, height: number, count: number): boolean {
  return width * height * count <= SESSION_MAX_PIXELS;
}
const n2 = (v: number) => v.toLocaleString('en-US');
/** The refusal, in the editor's pattern (editorSizeRefusal). */
export function sessionRefusal(width: number, height: number, count: number): string {
  return `This animation is ${count} frames of ${width} by ${height} pixels, ${n2(width * height * count)} in all. The editor opens animations up to ${n2(SESSION_MAX_PIXELS)} pixels, such as 64 frames of 512 by 512.`;
}
