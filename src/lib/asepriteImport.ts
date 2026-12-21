/**
 * The Aseprite import's plan (editor parity part 2, item 1, slice S2; HQ
 * 2026-12-20-121 and -126; specs/editor-parity-2.md section 1). Pure: it
 * turns what the reader gives (src/lib/asepriteReader.ts) into Upload &
 * Slice's sheet, frames and groups, and the notice's lines. The page draws
 * the frames into the sheet (src/lib/asepriteImportSession.ts); the reader
 * runs in a Worker (src/lib/asepriteImportClient.ts). Tested in node by
 * scripts/aseprite-import-test.mjs.
 *
 * - Every frame becomes a sheet frame at the sprite's size, with its own
 *   duration (per-frame durations are real since #100).
 * - Every tag becomes a group, named by DESIGN's rule (2026-12-20-128): its
 *   tag's name; "Tag {n}" in file order when it has none; "{name} 2" for the
 *   second with a name already taken. A reverse tag gives its frames in
 *   reverse, a ping-pong tag its frames as played (DESIGN 2026-12-10-035),
 *   and a tag with a repeat count a group that does not loop. A group's fps
 *   comes from its frames' median duration, within the panel's 1 to 30.
 * - Frames outside every tag stay in "All Frames", which holds every frame.
 */

import type { AseNote, AseReadTag } from './asepriteReader';
import { ANIMATION_TYPES } from './constants';

/** DESIGN's words (2026-12-20-128); George approves them at S2's go report. */
export const ASE_IMPORT_WORDS = {
  dropLine: 'PNG, WEBP, GIF or Aseprite · Max 10 MB (Aseprite 50 MB)',
  editorCard: 'Open a PNG, WEBP, GIF or Aseprite file and start editing pixel by pixel.',
  reading: 'Reading the Aseprite file...',
  timeout: 'This file took too long to open, so we stopped. Try one with fewer frames or layers.',
  noWorker: 'This browser cannot open Aseprite files here. Try a current version of Chrome, Edge, Firefox or Safari.',
  // HQ 2026-12-21-004: visible layers are flattened, with a clear notice.
  // Proposed wording, waiting on DESIGN's words.
  flattened: (names: string) => `Layers were flattened into one image: ${names}.`,
  hidden: (names: string) => `Hidden layers were left out: ${names}. Show them in Aseprite to bring them in.`,
  reference: (names: string) => `Reference layers were left out: ${names}.`,
  blend: (names: string) => `These layers use a blend mode SpriteBrew draws as Normal: ${names}.`,
  tags: (names: string) => `These tags point past the last frame and were left out: ${names}.`,
} as const;

/** The largest file Upload & Slice takes as an Aseprite file: the reader's cap. */
export const ASE_IMPORT_MAX_FILE_BYTES = 50 * 1024 * 1024;
/** The page's limit on the reader's Worker. */
export const ASE_IMPORT_TIMEOUT_MS = 20000;
/** The laid-out sheet's sides and area: what every browser's canvas draws (Safari's area cap is 4096 by 4096). */
export const ASE_IMPORT_SHEET_SIDE = 4096;
export const ASE_IMPORT_SHEET_PIXELS = 4096 * 4096;
/** The panel's fps range. */
export const ASE_IMPORT_FPS = { min: 1, max: 30 } as const;

/** Whether a file is meant for the Aseprite import, by its name. */
export function isAsepriteName(name: string): boolean {
  return /\.(aseprite|ase)$/i.test(name);
}

/** A tag's frames, in the order they play once. */
export function tagFrames(tag: Pick<AseReadTag, 'from' | 'to' | 'direction'>): number[] {
  const up: number[] = [];
  for (let i = tag.from; i <= tag.to; i++) up.push(i);
  const down = [...up].reverse();
  switch (tag.direction) {
    case 'reverse':
      return down;
    case 'pingpong':
      return up.length > 2 ? [...up, ...down.slice(1, -1)] : up;
    case 'pingpong_reverse':
      return down.length > 2 ? [...down, ...up.slice(1, -1)] : down;
    default:
      return up;
  }
}

/** A group's fps: from its frames' median duration, within 1 to 30. */
export function groupFps(durations: number[]): number {
  if (durations.length === 0) return 8;
  const sorted = [...durations].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  const fps = Math.round(1000 / Math.max(1, median));
  return Math.min(ASE_IMPORT_FPS.max, Math.max(ASE_IMPORT_FPS.min, fps));
}

/** DESIGN's names for the groups made from tags, in tag order. */
export function groupNames(tags: Pick<AseReadTag, 'name'>[]): string[] {
  const taken = new Set<string>();
  return tags.map((t, i) => {
    const base = t.name.trim() || `Tag ${i + 1}`;
    let name = base;
    for (let k = 2; taken.has(name.toLowerCase()); k++) name = `${base} ${k}`;
    taken.add(name.toLowerCase());
    return name;
  });
}

const TYPE_WORDS: Record<string, string> = { hit: 'hurt', damage: 'hurt', dead: 'death', die: 'death', dies: 'death', magic: 'cast', spell: 'cast', duck: 'crouch' };

/** A group's animation type from its tag's name: the first word that names
 *  one of the app's types (or a plain alias), else "custom". */
export function groupType(name: string): string {
  const ids = new Set<string>(ANIMATION_TYPES.map((t) => t.id));
  for (const word of name.toLowerCase().split(/[^a-z]+/)) {
    if (ids.has(word) && word !== 'custom') return word;
    if (TYPE_WORDS[word]) return TYPE_WORDS[word];
  }
  return 'custom';
}

/** Up to five names, then "and N more". */
export function listNames(names: string[]): string {
  const shown = names.slice(0, 5).map((n) => n.trim() || 'Untitled');
  const more = names.length - shown.length;
  return more > 0 ? `${shown.join(', ')} and ${more} more` : shown.join(', ');
}

/** The notice's lines, one per kind of note, in DESIGN's order. */
export function noticeLines(notes: AseNote[], flattened: string[] = []): string[] {
  const of = (code: AseNote['code']) => notes.find((n) => n.code === code)?.names ?? [];
  const lines: string[] = [];
  // Two or more drawn layers became one image (HQ -004); one layer loses nothing.
  if (flattened.length > 1) lines.push(ASE_IMPORT_WORDS.flattened(listNames(flattened)));
  if (of('hidden-left-out').length) lines.push(ASE_IMPORT_WORDS.hidden(listNames(of('hidden-left-out'))));
  if (of('reference-left-out').length) lines.push(ASE_IMPORT_WORDS.reference(listNames(of('reference-left-out'))));
  if (of('blend-as-normal').length) lines.push(ASE_IMPORT_WORDS.blend(listNames(of('blend-as-normal'))));
  if (of('tags-left-out').length) lines.push(ASE_IMPORT_WORDS.tags(listNames(of('tags-left-out'))));
  return lines;
}

/** The sheet's grid: near square, no side past 4096. Null when the frames cannot fit. */
export function sheetGrid(count: number, w: number, h: number): { columns: number; rows: number } | null {
  if (count < 1 || w < 1 || h < 1 || count * w * h > ASE_IMPORT_SHEET_PIXELS) return null;
  const maxCols = Math.floor(ASE_IMPORT_SHEET_SIDE / w);
  const maxRows = Math.floor(ASE_IMPORT_SHEET_SIDE / h);
  if (maxCols < 1 || maxRows < 1) return null;
  let columns = Math.min(count, maxCols, Math.max(1, Math.ceil(Math.sqrt((count * h) / w))));
  let rows = Math.ceil(count / columns);
  if (rows > maxRows) {
    rows = maxRows;
    columns = Math.ceil(count / rows);
    if (columns > maxCols) return null;
  }
  return { columns, rows };
}

export interface ImportPlan {
  frameWidth: number;
  frameHeight: number;
  columns: number;
  rows: number;
  /** Each frame's place on the sheet and its duration, in file order. */
  frames: { x: number; y: number; durationMs: number }[];
  /** The groups from tags: frame indexes as played, type, fps and loop. */
  groups: { name: string; type: string; frames: number[]; fps: number; loop: boolean }[];
  /** "All Frames": every frame, at the median duration's fps. */
  allFps: number;
  notice: string[];
}

/** The import's plan, or null when the frames are too large to lay out as one sheet. */
/** The drawn normal layers' names, top first, as Aseprite's layer panel lists them. */
export function flattenedNames(layers: { name: string; kind: string; drawn: boolean }[]): string[] {
  return layers.filter((l) => l.kind === 'normal' && l.drawn).map((l) => l.name).reverse();
}

export function planImport(sprite: { width: number; height: number; frames: { durationMs: number }[]; tags: AseReadTag[]; notes: AseNote[]; flattened?: string[] }): ImportPlan | null {
  const { width: w, height: h } = sprite;
  const grid = sheetGrid(sprite.frames.length, w, h);
  if (!grid) return null;
  const frames = sprite.frames.map((f, i) => ({ x: (i % grid.columns) * w, y: Math.floor(i / grid.columns) * h, durationMs: f.durationMs }));
  const names = groupNames(sprite.tags);
  const groups = sprite.tags.map((t, i) => {
    const order = tagFrames(t);
    return { name: names[i], type: groupType(names[i]), frames: order, fps: groupFps(order.map((k) => frames[k].durationMs)), loop: t.repeat === 0 };
  });
  return {
    frameWidth: w,
    frameHeight: h,
    columns: grid.columns,
    rows: grid.rows,
    frames,
    groups,
    allFps: groupFps(frames.map((f) => f.durationMs)),
    notice: noticeLines(sprite.notes, sprite.flattened),
  };
}
