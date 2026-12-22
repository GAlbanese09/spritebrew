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

import { blendNormal, drawImage, drawRegion } from './compositor';
import { blankCel, SESSION_MAX_PIXELS, type EditorFrame } from './editorFrames';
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
// DESIGN 2026-12-21-084 (AUDIT layers-l1 r1 LOW-9, LOW-10, the lock note).
export const LOCKED_DELETE_LINE = 'This layer is locked. Unlock it to delete it.';
export const FRAME_LIMIT_LINE = 'No room for another frame at this size and layer count. Delete a frame or a layer.';
export const SAVE_HIDDEN_LINE = 'Hidden layers are left out of the saved picture.';
export const SAVE_ALL_HIDDEN_LINE = 'Show a layer to save.';
// DESIGN 2026-12-21-092: Revert with a locked layer; Revert that would bring
// back deleted layers past the size cap (AUDIT layers-l1 r3 R3-M1); the leave
// question with every layer hidden (R3-L1).
export const REVERT_LOCKED_LINE = 'Some layers are locked. Unlock them to revert.';
export const REVERT_LIMIT_LINE = 'No room to bring back the deleted layers at this size and frame count. Delete some frames, then revert.';
// Layers L2, DESIGN 2026-12-21-118: a generation opens on two layers;
// reference layers; Magic fix names its layer.
export const GENERATED_LAYER_NAME = 'Generated';
export const ART_LAYER_NAME = 'Art';
export const REFERENCE_LAYER_LABEL = 'Reference layer';
export const ADD_REFERENCE_IMAGE_LABEL = 'Add reference image';
export const REFERENCE_MARK = 'ref';
export const GENERATED_MARK = 'gen';
export const SAVE_REFERENCE_ONLY_LINE = 'Show a layer to save. Reference layers are never saved.';
export const LEAVE_SAVED_HIDDEN_LINE = 'Every layer that saves is hidden. Keep editing and show a layer to save a copy.';
export const REFERENCE_UNREADABLE_LINE = 'That image could not be read.';
/** The largest reference image file taken, as Upload's. */
export const REFERENCE_IMAGE_MAX_MB = 10;
// DESIGN 2026-12-22-002 (AUDIT layers-l2 r1 H2): a reference layer refuses
// drawing, as a locked layer does.
export const REFERENCE_DRAW_LINE = 'This is a reference layer. Turn off Reference layer to draw on it.';
// DESIGN 2026-12-22-012 (AUDIT layers-l2 r2 R2-L1): Replace's picker reads
// the color as shown; a color picked from another layer says so.
export const OTHER_LAYER_LINE = 'That color is on another layer. Choose that layer in Layers to replace it.';
// Layers L3, DESIGN 2026-12-22-047 (specs/layers-l3-l4-words.md part 1):
// duplicate and merge down.
export const DUPLICATE_LAYER_LABEL = 'Duplicate layer';
export const MERGE_DOWN_LABEL = 'Merge down';
export const MERGE_BOTTOM_LINE = 'There is no layer below to merge into.';
export const MERGE_LOCKED_LINE = 'Unlock both layers to merge.';
export const MERGE_HIDDEN_LINE = 'Show both layers to merge.';
export const MERGE_REFERENCE_LINE = 'Reference layers do not merge.';
export const MERGE_EQUIPMENT_LINE = 'Nothing merges into an equipment layer. Merge it down instead, or move this layer under it.';
export function duplicatedLine(name: string): string {
  return `Duplicated ${name}.`;
}
export function mergedLine(name: string, below: string): string {
  return `Merged ${name} into ${below}.`;
}
/** A copy's name: "NAME copy", then "NAME copy 2", one past the highest
 *  number in use; the base is cut so the name fits 64 characters. */
export function copyLayerName(name: string, layers: readonly Pick<EditorLayer, 'name'>[] = []): string {
  const names = new Set(layers.map((l) => l.name));
  const fit = (suffix: string) => `${name.slice(0, Math.max(1, 64 - suffix.length))}${suffix}`;
  const first = fit(' copy');
  if (!names.has(first)) return first;
  let max = 1;
  for (const l of layers) {
    for (let k = 2; k < 1000; k++) {
      if (l.name === fit(` copy ${k}`)) { max = Math.max(max, k); break; }
    }
  }
  return fit(` copy ${max + 1}`);
}
export const REFERENCE_TOO_LARGE_LINE = `That image is too large to add. Try one under ${REFERENCE_IMAGE_MAX_MB} MB.`;
/** Magic fix's card and bar name the layer it works on, with layers. */
export function magicFixLayerLine(name: string): string {
  return `On layer: ${name}`;
}
/** What a screen reader hears for a reference or generated row; null for
 *  art (its name alone). */
export function layerRowLabel(layer: Pick<EditorLayer, 'name' | 'role'>): string | null {
  if (layer.role === 'reference') return `${layer.name}, reference`;
  if (layer.role === 'generated') return `${layer.name}, generated`;
  return null;
}
/** Why Save refuses, or null: nothing that saves is shown. With a
 *  reference layer showing, the line says references never save. */
export function saveRefusal(layers: readonly EditorLayer[]): string | null {
  if (!noneSaved(layers)) return null;
  return layers.some((l) => l.visible && l.role === 'reference') ? SAVE_REFERENCE_ONLY_LINE : SAVE_ALL_HIDDEN_LINE;
}
/** The leave question's line when nothing that saves is shown, or null. */
export function leaveHeldLine(layers: readonly EditorLayer[]): string | null {
  if (!noneSaved(layers)) return null;
  return layers.some((l) => l.visible && l.role === 'reference') ? LEAVE_SAVED_HIDDEN_LINE : LEAVE_ALL_HIDDEN_LINE;
}
/** Where a reference image of iw by ih goes on a w by h canvas: centered,
 *  at its own size, or scaled down to fit, keeping its shape (DESIGN
 *  2026-12-21-118). */
export function fitReference(iw: number, ih: number, w: number, h: number): { x: number; y: number; w: number; h: number } {
  const k = Math.min(1, w / iw, h / ih);
  const dw = Math.max(1, Math.round(iw * k)), dh = Math.max(1, Math.round(ih * k));
  return { x: Math.floor((w - dw) / 2), y: Math.floor((h - dh) / 2), w: dw, h: dh };
}
export const LEAVE_ALL_HIDDEN_LINE = 'Every layer is hidden. Keep editing and show a layer to save a copy.';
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

/** Some layer is hidden, and some is not (Save leaves the hidden out). */
export function someHidden(layers: readonly EditorLayer[]): boolean {
  // Layers L2: a hidden reference layer is no news, references never save
  // (AUDIT layers-l2 r1 L3).
  return layers.some((l) => !l.visible && l.role !== 'reference') && layers.some((l) => l.visible);
}
/** Every layer is hidden: Save refuses, there being nothing to show. */
/** Layers L2: what Save writes leaves reference layers out, so with no
 *  shown layer but reference ones there is nothing to save. */
export function noneSaved(layers: readonly EditorLayer[]): boolean {
  return layers.length > 0 && !layers.some((l) => l.visible && l.role !== 'reference');
}
/** A reference layer: on the canvas at REFERENCE_ALPHA, out of every saved
 *  or exported picture (Layers L2). */
export function isReference(layer: EditorLayer | undefined): boolean {
  return layer?.role === 'reference';
}
/** How a reference layer shows on the canvas: half opacity. */
export const REFERENCE_ALPHA = 128;
export function allHidden(layers: readonly EditorLayer[]): boolean {
  return layers.length > 0 && layers.every((l) => !l.visible);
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
  if (layer.role === 'reference') return REFERENCE_DRAW_LINE;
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
    cels.splice(at, 0, blankCel(size));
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

/** Layers L3: layer `at`'s cels copied to a new layer above it in every
 *  frame (the same buffers: cels are never changed in place); `active` is
 *  the layer drawn on after. */
export function duplicateLayerCels(frames: readonly EditorFrame[], at: number, active: number): EditorFrame[] {
  return framesWithCels(frames).map((f) => {
    const cels = [...(f.cels as Uint8ClampedArray[])];
    cels.splice(at + 1, 0, cels[at]);
    return { ...f, cels, pixels: cels[active] };
  });
}

/** Layers L3: layer `at` laid onto the layer below with the Normal blend in
 *  every frame; the two become one at `at - 1`, which is drawn on after. */
export function mergeDownCels(frames: readonly EditorFrame[], at: number, width: number, height: number): EditorFrame[] {
  return framesWithCels(frames).map((f) => {
    const cels = f.cels as Uint8ClampedArray[];
    const out = new Uint8ClampedArray(cels[at - 1]);
    drawImage(out, width, height, cels[at], width, height, 0, 0, 255);
    const next = [...cels.slice(0, at - 1), out, ...cels.slice(at + 1)];
    return { ...f, cels: next, pixels: out };
  });
}

/** Why Merge down refuses for the layer at `at`, or null (Layers L3; the
 *  words are BUILD-2's, for DESIGN's look). */
export function mergeDownRefusal(layers: readonly EditorLayer[], at: number): string | null {
  if (at <= 0 || at >= layers.length) return MERGE_BOTTOM_LINE;
  const up = layers[at], down = layers[at - 1];
  // DESIGN's order: bottom, locked, hidden, reference (equipment with L3's
  // equipment layers).
  if (up.locked || down.locked) return MERGE_LOCKED_LINE;
  if (!up.visible || !down.visible) return MERGE_HIDDEN_LINE;
  if (up.role === 'reference' || down.role === 'reference') return MERGE_REFERENCE_LINE;
  return null;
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
  return Array.from({ length: count }, () => blankCel(size));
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
 *  on). Reference layers are left out (refAlpha 0, every saved or exported
 *  picture), or laid down at refAlpha (the canvas: REFERENCE_ALPHA). One
 *  layer at full opacity is shown as is; none shows clear. */
export function compositeCels(
  cels: readonly Uint8ClampedArray[],
  layers: readonly EditorLayer[],
  width: number,
  height: number,
  live?: { layer: number; pixels: Uint8ClampedArray },
  refAlpha = 0,
): Uint8ClampedArray {
  const shown: { src: Uint8ClampedArray; alpha: number }[] = [];
  for (let i = 0; i < cels.length; i++) {
    if (layers[i] && !layers[i].visible) continue;
    const alpha = isReference(layers[i]) ? refAlpha : 255;
    if (alpha === 0) continue;
    shown.push({ src: live && live.layer === i ? live.pixels : cels[i], alpha });
  }
  if (shown.length === 1 && shown[0].alpha === 255) return shown[0].src;
  const out = new Uint8ClampedArray(width * height * 4);
  for (const { src, alpha } of shown) drawImage(out, width, height, src, width, height, 0, 0, alpha);
  return out;
}

/** One pixel of that composite (`i` is its byte offset), as [r, g, b, a]:
 *  for the eyedropper, without laying down the whole frame. Reference
 *  layers count, at full strength (DESIGN 2026-12-21-118: picking colors
 *  off a reference is half its use; at the canvas's half opacity a pick
 *  would come out see-through). */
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

/** The composite of a frame (its cels, or its pixels for one layer);
 *  refAlpha as compositeCels (0: as saved). */
export function frameImage(f: EditorFrame, layers: readonly EditorLayer[], width: number, height: number, live?: { layer: number; pixels: Uint8ClampedArray }, refAlpha = 0): Uint8ClampedArray {
  return compositeCels(celsOf(f), layers, width, height, live, refAlpha);
}

/** One layer, shown at full opacity: the canvas can draw the live buffer as
 *  it is. */
function plain(layers: readonly EditorLayer[]): boolean {
  return layers.length === 0 || (layers.length === 1 && layers[0].visible && !isReference(layers[0]));
}

/** The frame being drawn on, with `live` as the active layer's cel: the
 *  live buffer itself for one shown layer. refAlpha REFERENCE_ALPHA for the
 *  canvas; 0 (the default) for what Save writes. */
export function livePicture(
  f: EditorFrame | undefined,
  layers: readonly EditorLayer[],
  width: number,
  height: number,
  layer: number,
  live: Uint8ClampedArray,
  refAlpha = 0,
): Uint8ClampedArray {
  if (!f || plain(layers)) return live;
  return frameImage(f, layers, width, height, { layer, pixels: live }, refAlpha);
}

/** The same, for one rectangle only (rect.w * rect.h * 4 bytes): what a
 *  stroke repaints, without laying down the whole frame. */
export function liveRegion(
  f: EditorFrame | undefined,
  layers: readonly EditorLayer[],
  width: number,
  rect: { x: number; y: number; w: number; h: number },
  layer: number,
  live: Uint8ClampedArray,
  refAlpha = 0,
): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(rect.w * rect.h * 4);
  if (!f || plain(layers)) {
    for (let row = 0; row < rect.h; row++) {
      const from = ((rect.y + row) * width + rect.x) * 4;
      out.set(live.subarray(from, from + rect.w * 4), row * rect.w * 4);
    }
    return out;
  }
  const cels = celsOf(f);
  for (let j = 0; j < cels.length; j++) {
    if (layers[j] && !layers[j].visible) continue;
    const alpha = isReference(layers[j]) ? refAlpha : 255;
    if (alpha === 0) continue;
    drawRegion(out, rect.w, j === layer ? live : cels[j], width, rect.x, rect.y, rect.w, rect.h, 0, 0, alpha);
  }
  return out;
}

/** One picture per frame on screen, by frame id. AUDIT layers-l1 r1 MED-4:
 *  keyed by the cel list, history entries kept a picture each; now a
 *  frame's picture is replaced when its cels or the layers change, and the
 *  strip forgets frames that are gone (forgetShown). */
const shownByFrame = new Map<string, { cels: object; layers: readonly EditorLayer[]; size: number; img: Uint8ClampedArray }>();
/** A committed frame as shown (thumbnails, the preview, onion skin): laid
 *  down once until its cels or the layers change. Switching the layer drawn
 *  on keeps a frame's cel list, so it keeps the picture too. */
export function frameShown(f: EditorFrame, layers: readonly EditorLayer[], width: number, height: number): Uint8ClampedArray {
  if (plain(layers)) return f.pixels;
  const cels: object = f.cels ?? f.pixels;
  const size = width * height * 4;
  const hit = shownByFrame.get(f.id);
  if (hit && hit.cels === cels && hit.layers === layers && hit.size === size) return hit.img;
  const img = frameImage(f, layers, width, height);
  shownByFrame.set(f.id, { cels, layers, size, img });
  return img;
}
/** Drop every frame's picture but those named (none: all). */
export function forgetShown(keep: Iterable<string> = []): void {
  const k = new Set(keep);
  for (const id of [...shownByFrame.keys()]) if (!k.has(id)) shownByFrame.delete(id);
}
/** How many frame pictures are held (for tests). */
export function shownCount(): number {
  return shownByFrame.size;
}

/** The rectangle that holds every pixel where `a` and `b` differ, or null
 *  when they are the same (AUDIT layers-l1 r1 LOW-14: a shape's preview
 *  repaints only what moved). */
export function diffRect(a: Uint8ClampedArray, b: Uint8ClampedArray, width: number, height: number): { x: number; y: number; w: number; h: number } | null {
  if (a.length !== b.length || a.length !== width * height * 4) return { x: 0, y: 0, w: width, h: height };
  const aligned = a.byteOffset % 4 === 0 && b.byteOffset % 4 === 0;
  const wa = aligned ? new Uint32Array(a.buffer, a.byteOffset, a.length / 4) : null;
  const wb = aligned ? new Uint32Array(b.buffer, b.byteOffset, b.length / 4) : null;
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const i = row + x;
      const differs = wa && wb ? wa[i] !== wb[i]
        : a[i * 4] !== b[i * 4] || a[i * 4 + 1] !== b[i * 4 + 1] || a[i * 4 + 2] !== b[i * 4 + 2] || a[i * 4 + 3] !== b[i * 4 + 3];
      if (differs) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; }
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** The same layers: ids, names, visibility, locks and roles, in order. */
export function layersMatch(a: readonly EditorLayer[], b: readonly EditorLayer[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((l, i) => l.id === b[i].id && l.name === b[i].name && l.visible === b[i].visible && l.locked === b[i].locked && l.role === b[i].role);
}
