/**
 * Layers L1 (build/layers-plan.md, build/layers-l1-design.md; HQ
 * 2026-12-21-031): the editor's layers as plain data. A frame keeps one cel
 * per layer (`cels`, bottom to top), and `pixels` is always the cel of the
 * layer being drawn on, so every tool keeps working on one buffer. A frame
 * without `cels` is a one-layer frame whose only cel is `pixels`. Pure, no
 * DOM; tested in node by scripts/editor-layers-test.mjs.
 *
 * Every operation returns new arrays, or the same one when nothing changes,
 * and never changes a cel in place.
 */

import { blendNormal, drawImage } from './compositor';
import { SESSION_MAX_PIXELS, type EditorFrame } from './editorFrames';
import { DEFAULT_LAYER_NAME, isDefaultLayer, type SpriteLayerRole } from './spriteProject';

// ---- Words (DESIGN 2026-12-21-035) ----
export const LAYERS_LABEL = 'Layers';
export const ADD_LAYER_LABEL = 'Add layer';
export const DELETE_LAYER_LABEL = 'Delete layer';
export const MOVE_LAYER_UP_LABEL = 'Move layer up';
export const MOVE_LAYER_DOWN_LABEL = 'Move layer down';
export const RENAME_LAYER_LABEL = 'Rename layer';
export const LAST_LAYER_REASON = 'A sprite needs at least one layer.';
export const LOCKED_LAYER_LINE = 'This layer is locked. Unlock it to draw.';
export const HIDDEN_LAYER_LINE = 'This layer is hidden. Show it to draw on it.';
export const LAYER_LIMIT_LINE = 'No room for another layer at this size and frame count. Delete a layer, or work with fewer frames.';
export function visibilityLabel(name: string, visible: boolean): string {
  return `${visible ? 'Hide' : 'Show'} layer ${name}`;
}
export function lockLabel(name: string, locked: boolean): string {
  return `${locked ? 'Unlock' : 'Lock'} layer ${name}`;
}

export interface EditorLayer {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  role: SpriteLayerRole;
}

export function newLayerId(): string {
  return `l${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/** The one default layer a sprite opens with. */
export function defaultLayer(id: string = newLayerId()): EditorLayer {
  return { id, name: DEFAULT_LAYER_NAME, visible: true, locked: false, role: 'art' };
}

/** One layer as a v1 document stands for it: the session is written as v1. */
export function layersAreDefault(layers: readonly EditorLayer[]): boolean {
  return layers.length === 1 && isDefaultLayer(layers[0]);
}

/** A new layer's name: "Layer N", one past the highest N in use (or the
 *  count), so names never repeat after a delete. */
export function nextLayerName(layers: readonly EditorLayer[]): string {
  let top = layers.length;
  for (const l of layers) {
    const m = /^Layer (\d+)$/.exec(l.name);
    if (m) top = Math.max(top, Number(m[1]));
  }
  return `Layer ${top + 1}`;
}

/** A name as typed, trimmed, at most 64 characters; null when nothing is left. */
export function cleanLayerName(name: string): string | null {
  const t = name.replace(/\s+/g, ' ').trim().slice(0, 64);
  return t.length > 0 ? t : null;
}

/** Why drawing is refused on a layer, or null when it is allowed: a locked
 *  layer first, then a hidden one (DESIGN -035 call 1: both block). */
export function blockedReason(layer: EditorLayer | undefined): string | null {
  if (!layer) return null;
  if (layer.locked) return LOCKED_LAYER_LINE;
  if (!layer.visible) return HIDDEN_LAYER_LINE;
  return null;
}

// ---- Cels ----
/** A frame's cels, bottom to top; a one-layer frame's is its pixels. */
export function celsOf(f: EditorFrame): Uint8ClampedArray[] {
  return f.cels ?? [f.pixels];
}

/** The frame with `px` as layer `layer`'s cel, and as its pixels (the layer
 *  being drawn on). */
export function withActiveCel(f: EditorFrame, layer: number, px: Uint8ClampedArray): EditorFrame {
  if (!f.cels) return layer === 0 ? { ...f, pixels: px } : f;
  const cels = f.cels.slice();
  cels[layer] = px;
  return { ...f, pixels: px, cels };
}

/** Every frame with `pixels` pointing at layer `layer`'s cel. */
export function projectFrames(frames: readonly EditorFrame[], layer: number): EditorFrame[] {
  let changed = false;
  const next = frames.map((f) => {
    if (!f.cels) return f;
    const px = f.cels[Math.min(layer, f.cels.length - 1)];
    if (px === f.pixels) return f;
    changed = true;
    return { ...f, pixels: px };
  });
  return changed ? next : (frames as EditorFrame[]);
}

/** One cel per layer for a frame: its own when it has them, else its
 *  pixels as the only cel. */
function framesWithCels(frames: readonly EditorFrame[]): EditorFrame[] {
  return frames.map((f) => (f.cels ? f : { ...f, cels: [f.pixels] }));
}

/** A blank layer's cel inserted at `at` in every frame; `pixels` then
 *  points at layer `active`'s cel. */
export function insertLayerCels(frames: readonly EditorFrame[], at: number, size: number, active: number): EditorFrame[] {
  return framesWithCels(frames).map((f) => {
    const cels = [...(f.cels as Uint8ClampedArray[])];
    cels.splice(at, 0, new Uint8ClampedArray(size));
    return { ...f, cels, pixels: cels[active] };
  });
}

/** Layer `at`'s cel removed from every frame; a frame never loses its last. */
export function deleteLayerCels(frames: readonly EditorFrame[], at: number, active: number): EditorFrame[] {
  return framesWithCels(frames).map((f) => {
    const cels = f.cels as Uint8ClampedArray[];
    if (cels.length <= 1) return f;
    const next = [...cels.slice(0, at), ...cels.slice(at + 1)];
    return { ...f, cels: next, pixels: next[Math.min(active, next.length - 1)] };
  });
}

/** Layer `from`'s cel moved to `to` in every frame. */
export function moveLayerCels(frames: readonly EditorFrame[], from: number, to: number, active: number): EditorFrame[] {
  return framesWithCels(frames).map((f) => {
    const cels = f.cels as Uint8ClampedArray[];
    const rest = [...cels.slice(0, from), ...cels.slice(from + 1)];
    const next = [...rest.slice(0, to), cels[from], ...rest.slice(to)];
    return { ...f, cels: next, pixels: next[active] };
  });
}

/** Blank cels for a new frame, one per layer. */
export function blankCels(count: number, size: number): Uint8ClampedArray[] {
  return Array.from({ length: count }, () => new Uint8ClampedArray(size));
}

// ---- The list ----
/** The layer at `from` moved to `to` (its index afterwards). */
export function moveLayer<T>(list: readonly T[], from: number, to: number): T[] {
  const n = list.length;
  if (from === to || from < 0 || from >= n || to < 0 || to >= n) return list as T[];
  const rest = [...list.slice(0, from), ...list.slice(from + 1)];
  return [...rest.slice(0, to), list[from], ...rest.slice(to)];
}

// ---- The limit ----
/** Pixels across every cel: frames times layers times the size, within the
 *  session cap (editorFrames.SESSION_MAX_PIXELS). */
export function layersFit(width: number, height: number, frames: number, layers: number): boolean {
  return width * height * frames * layers <= SESSION_MAX_PIXELS;
}

// ---- The composite ----
/** What a frame shows: its visible layers, bottom to top, laid down with
 *  Aseprite's Normal blend in whole numbers (compositor.ts), at full
 *  opacity. `live` stands in for one layer's cel (the buffer being drawn
 *  on). One visible layer is shown as is; none shows clear. */
export function compositeCels(
  cels: readonly Uint8ClampedArray[],
  layers: readonly EditorLayer[],
  width: number,
  height: number,
  live?: { layer: number; pixels: Uint8ClampedArray },
): Uint8ClampedArray {
  const shown: Uint8ClampedArray[] = [];
  for (let i = 0; i < cels.length; i++) {
    if (layers[i] && !layers[i].visible) continue;
    shown.push(live && live.layer === i ? live.pixels : cels[i]);
  }
  if (shown.length === 1) return shown[0];
  const out = new Uint8ClampedArray(width * height * 4);
  for (const src of shown) drawImage(out, width, height, src, width, height, 0, 0, 255);
  return out;
}

/** One pixel of that composite (`i` is its byte offset), as [r, g, b, a]:
 *  for the eyedropper, without laying down the whole frame. */
export function compositePixel(
  cels: readonly Uint8ClampedArray[],
  layers: readonly EditorLayer[],
  i: number,
  live?: { layer: number; pixels: Uint8ClampedArray },
): [number, number, number, number] {
  const out = new Uint8ClampedArray(4);
  for (let j = 0; j < cels.length; j++) {
    if (layers[j] && !layers[j].visible) continue;
    const src = live && live.layer === j ? live.pixels : cels[j];
    blendNormal(out, 0, src[i], src[i + 1], src[i + 2], src[i + 3], 255);
  }
  return [out[0], out[1], out[2], out[3]];
}

/** The composite of a frame (its cels, or its pixels for one layer). */
export function frameImage(f: EditorFrame, layers: readonly EditorLayer[], width: number, height: number, live?: { layer: number; pixels: Uint8ClampedArray }): Uint8ClampedArray {
  return compositeCels(celsOf(f), layers, width, height, live);
}

/** The same layers: ids, names, visibility, locks and roles, in order. */
export function layersMatch(a: readonly EditorLayer[], b: readonly EditorLayer[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((l, i) => l.id === b[i].id && l.name === b[i].name && l.visible === b[i].visible && l.locked === b[i].locked && l.role === b[i].role);
}
