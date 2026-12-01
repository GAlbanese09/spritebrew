/**
 * ED-11 on Upload & Slice: opening an animation group in the editor and
 * writing the editor's frames back (DESIGN's ticket section 1). Pure; tested
 * by scripts/editor-timeline-test.mjs.
 *
 * A group lists frames by id, and may list one frame more than once (a
 * ping-pong walk). The editor needs one id per frame, so the second and later
 * uses of a frame open as `{id}~{n}`. On Save:
 * - a frame's first use writes its image back under its id when it changed
 *   (the Frames grid shows the change too, as the pencil's edit always has);
 * - a later use stays a use of the same frame while neither it nor the first
 *   use changed; otherwise it becomes a frame of its own, so what the editor
 *   showed is what the group plays;
 * - frames added in the editor become frames of their own;
 * - every frame keeps the duration the editor gave it.
 */

import type { SpriteAnimation, SpriteFrame } from './types';
import { MIXED_LABEL, durationFromFps, hasMixedTiming, msEachLabel, ownTiming, wholeFpsFor, type SavedEditorFrame } from './editorFrames';

export interface OpenedEntry {
  editorId: string;
  sourceId: string;
}
export interface OpenedGroup {
  animId: string;
  width: number;
  height: number;
  entries: OpenedEntry[];
}
/** What the editor hands back: every frame, in order, and whether its pixels
 *  differ from what it opened with. */
export type SavedFrame = SavedEditorFrame;

/** The duration slicing gave every frame before durations were real
 *  (1000 / 8 ms): a group whose frames all have it while its fps is not 8
 *  plays at its fps, so its frames open at that fps's duration. */
const SLICED_DEFAULT_MS = 1000 / 8;

/** The durations a group plays: its frames' own, or, for a group saved before
 *  durations were real, its fps's. */
export function groupDurations(group: Pick<SpriteAnimation, 'frames' | 'fps'>): number[] {
  const own = group.frames.map((f) => f.duration);
  const valid = own.every((d) => Number.isFinite(d) && d > 0);
  const legacy = own.length > 0 && own.every((d) => d === SLICED_DEFAULT_MS) && group.fps !== 8;
  if (!valid || legacy) return own.map(() => durationFromFps(group.fps));
  return own.map((d) => Math.round(d));
}

/** Whether the group's frames have timing of their own (ownTiming). */
export function groupHasOwnTiming(group: Pick<SpriteAnimation, 'frames' | 'fps'>): boolean {
  return ownTiming(groupDurations(group), group.fps);
}

/** What a group's FPS shows in place of its fps: "Mixed" when its frames'
 *  durations differ, "{300} ms each" when they are alike at a rate its fps
 *  does not give; null when it plays its fps (DESIGN 2026-12-01-044). */
export function groupSpeedLabel(group: Pick<SpriteAnimation, 'frames' | 'fps'>): string | null {
  const d = groupDurations(group);
  if (!ownTiming(d, group.fps)) return null;
  return hasMixedTiming(d) ? MIXED_LABEL : msEachLabel(d[0]);
}

/** The index of the first frame with no image, or -1. */
export function missingImageAt(group: Pick<SpriteAnimation, 'frames'>, urls: ReadonlyMap<string, string>): number {
  return group.frames.findIndex((f) => !urls.get(f.id));
}

/** The durations an export writes, one per frame that has an image (the
 *  frames an export draws), in order; null when the group plays its fps, so
 *  the export writes exactly what it always has. */
export function exportDurations(group: Pick<SpriteAnimation, 'frames' | 'fps'>, urls: ReadonlyMap<string, string>): number[] | null {
  const all = groupDurations(group);
  const drawn = all.filter((_, i) => !!urls.get(group.frames[i].id));
  return ownTiming(drawn, group.fps) ? drawn : null;
}

/** The editor's frames for a group, with the frame at `startIndex` active;
 *  null when a frame has no image. */
export function openGroup(
  group: SpriteAnimation,
  urls: ReadonlyMap<string, string>,
  startIndex: number,
): { frames: { id: string; dataUrl: string; durationMs: number }[]; activeFrameId: string; opened: OpenedGroup } | null {
  if (group.frames.length === 0) return null;
  const durations = groupDurations(group);
  const uses = new Map<string, number>();
  const entries: OpenedEntry[] = [];
  const frames: { id: string; dataUrl: string; durationMs: number }[] = [];
  for (let i = 0; i < group.frames.length; i++) {
    const f = group.frames[i];
    const url = urls.get(f.id);
    if (!url) return null;
    const n = uses.get(f.id) ?? 0;
    uses.set(f.id, n + 1);
    const editorId = n === 0 ? f.id : `${f.id}~${n}`;
    entries.push({ editorId, sourceId: f.id });
    frames.push({ id: editorId, dataUrl: url, durationMs: durations[i] });
  }
  const at = Math.min(group.frames.length - 1, Math.max(0, startIndex));
  const first = group.frames[0];
  return {
    frames,
    activeFrameId: entries[at].editorId,
    opened: { animId: group.id, width: first.width, height: first.height, entries },
  };
}

/** The group's new frame list and the images to write, from the editor's
 *  frames. `newId` names a frame of its own. `fps` is set when every frame
 *  ends up at one whole rate's duration other than the group's (all 100 ms
 *  makes it 10 fps), so the FPS, playback and the one-speed exports agree. */
export function saveGroup(
  group: SpriteAnimation,
  opened: OpenedGroup,
  saved: readonly SavedFrame[],
  newId: () => string,
): { frames: SpriteFrame[]; images: [string, string][]; fps?: number } {
  const byEditorId = new Map(opened.entries.map((e) => [e.editorId, e]));
  const original = new Map<string, SpriteFrame>();
  for (const f of group.frames) if (!original.has(f.id)) original.set(f.id, f);
  // Whether each frame's first use changed (a deleted first use did not).
  const firstChanged = new Map<string, boolean>();
  for (const f of saved) {
    const e = byEditorId.get(f.id);
    if (e && e.editorId === e.sourceId) firstChanged.set(e.sourceId, f.changed);
  }
  const frames: SpriteFrame[] = [];
  const images: [string, string][] = [];
  const own = (f: SavedFrame): SpriteFrame => {
    const id = newId();
    images.push([id, f.dataUrl]);
    return { id, imageData: null, x: 0, y: 0, width: opened.width, height: opened.height, duration: f.durationMs };
  };
  for (const f of saved) {
    const e = byEditorId.get(f.id);
    const src = e ? original.get(e.sourceId) : undefined;
    if (!e || !src) { frames.push(own(f)); continue; }
    if (e.editorId === e.sourceId) {
      if (f.changed) images.push([src.id, f.dataUrl]);
      frames.push({ ...src, duration: f.durationMs });
      continue;
    }
    if (!f.changed && !firstChanged.get(e.sourceId)) frames.push({ ...src, duration: f.durationMs });
    else frames.push(own(f));
  }
  const fps = wholeFpsFor(frames.map((f) => f.duration));
  return fps !== null && durationFromFps(group.fps) !== frames[0].duration ? { frames, images, fps } : { frames, images };
}

// ---- ED-16, "Apply to a copy" (DESIGN's remap ticket, section 6) ----

/** The copy's name: "{name} recolor", or "{name} recolor 2" and on while a
 *  name is taken. */
export function recolorName(name: string, taken: ReadonlySet<string>): string {
  const first = `${name} recolor`;
  if (!taken.has(first)) return first;
  for (let n = 2; ; n++) {
    const next = `${first} ${n}`;
    if (!taken.has(next)) return next;
  }
}

/** A new animation beside `group`: its own id (`newAnimId`) and frames
 *  (`newFrameId`), the group's type, fps and loop, and each copy's image and
 *  duration. The group itself is not changed. */
export function copyGroup(
  group: SpriteAnimation,
  copies: readonly { dataUrl: string; durationMs: number }[],
  name: string,
  newAnimId: () => string,
  newFrameId: () => string,
): { animation: SpriteAnimation; images: [string, string][] } {
  const first = group.frames[0];
  const id = newAnimId();
  const images: [string, string][] = [];
  const frames: SpriteFrame[] = copies.map((c) => {
    const fid = newFrameId();
    images.push([fid, c.dataUrl]);
    return { id: fid, imageData: null, x: 0, y: 0, width: first.width, height: first.height, duration: c.durationMs };
  });
  return { animation: { id, name, type: group.type, frames, fps: group.fps, loop: group.loop }, images };
}
