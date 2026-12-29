/**
 * The Export page's lit preview, the arithmetic (specs/normal-maps.md
 * "Preview under a moving light"; DESIGN room 2026-12-29-014 part 5). A
 * frame's colors times (ambient + diffuse) under a point light a little in
 * front of the sprite; the normals are read green-up, as Godot and Unity
 * read them. Pure, so it is tested offline; the component only draws.
 */
import { decodeNormal, type RgbaPicture } from '@/lib/normalMap';

/** The light, in the frame's pixels: x right, y down, as the picture. */
export interface LightAt {
  x: number;
  y: number;
}

export const AMBIENT = 0.35;
export const DIFFUSE = 0.85;
/** How far in front of the sprite the light sits, as a share of its larger side. */
const LIGHT_HEIGHT = 0.6;
/** One arrow key press moves the light this share of the frame. */
const KEY_STEP = 1 / 16;
/** The light may go half a frame past each edge. */
const REACH = 0.5;
/** The circling light takes this long for one turn. */
export const CIRCLE_MS = 6000;
/** It moves in this many steps a turn (16 a second), so the preview draws
 *  only when a step lands, not on every screen refresh (REV 2026-12-29-264). */
export const CIRCLE_STEPS = 96;

/** The frame lit by a light at `light`. Transparent pixels stay as they are. */
export function litFrame(color: RgbaPicture, normals: RgbaPicture, light: LightAt): RgbaPicture {
  const { width: w, height: h } = color;
  const out = new Uint8ClampedArray(color.data.length);
  const lz = Math.max(w, h) * LIGHT_HEIGHT;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const a = color.data[i + 3];
    out[i + 3] = a;
    if (a === 0) continue;
    const [nx, ny, nz] = decodeNormal(normals.data[i], normals.data[i + 1], normals.data[i + 2]);
    // Toward the light, with y turned up as the normals are.
    const dx = light.x - (x + 0.5), dy = -(light.y - (y + 0.5)), len = Math.hypot(dx, dy, lz);
    const k = AMBIENT + DIFFUSE * Math.max(0, (nx * dx + ny * dy + nz * lz) / len);
    out[i] = color.data[i] * k;
    out[i + 1] = color.data[i + 1] * k;
    out[i + 2] = color.data[i + 2] * k;
  }
  return { width: w, height: h, data: out };
}

/** Where the circling light is at `ms` after it started, for a w by h
 *  frame: the same place all through each of the turn's steps. */
export function circleAt(ms: number, w: number, h: number): LightAt {
  const step = Math.floor(((ms % CIRCLE_MS) / CIRCLE_MS) * CIRCLE_STEPS);
  const t = (step / CIRCLE_STEPS) * 2 * Math.PI, r = Math.max(w, h) * 0.6;
  return { x: w / 2 + r * Math.cos(t), y: h / 2 + r * Math.sin(t) };
}

/** Whether two lights are at the same place: if so, nothing needs drawing. */
export function sameLight(a: LightAt, b: LightAt): boolean {
  return a.x === b.x && a.y === b.y;
}

const clampTo = (v: number, size: number) => Math.min(size * (1 + REACH), Math.max(-size * REACH, v));

/** The light after an arrow key, or null for any other key. */
export function lightAfterKey(light: LightAt, key: string, w: number, h: number): LightAt | null {
  const sx = Math.max(1, w * KEY_STEP), sy = Math.max(1, h * KEY_STEP);
  const move: Record<string, [number, number]> = { ArrowLeft: [-sx, 0], ArrowRight: [sx, 0], ArrowUp: [0, -sy], ArrowDown: [0, sy] };
  const m = move[key];
  if (!m) return null;
  return { x: clampTo(light.x + m[0], w), y: clampTo(light.y + m[1], h) };
}

/** The light where the person points, from a point on the drawn preview. */
export function lightFromPoint(px: number, py: number, drawnW: number, drawnH: number, w: number, h: number): LightAt {
  return { x: clampTo((px / Math.max(1, drawnW)) * w, w), y: clampTo((py / Math.max(1, drawnH)) * h, h) };
}

/** The picture the preview draws: the frame lit, or the normal map, only
 *  when both pictures are the preview's current size; else null, while they
 *  are still being made at a new size (AUDIT 2026-12-29-337, S4NM-H1). */
export function previewPicture(color: RgbaPicture | undefined, normal: RgbaPicture | undefined, view: 'lit' | 'normal', light: LightAt, w: number, h: number): RgbaPicture | null {
  if (!color || !normal) return null;
  for (const p of [color, normal]) if (p.width !== w || p.height !== h || p.data.length !== w * h * 4) return null;
  return view === 'lit' ? litFrame(color, normal, light) : normal;
}

/** What the preview needs of its canvas. */
export interface PreviewCanvas {
  width: number;
  height: number;
  getContext(kind: '2d'): { createImageData(w: number, h: number): { data: Uint8ClampedArray }; putImageData(img: never, x: number, y: number): void } | null;
}

/** Draws the preview's picture on its canvas, sized from the picture itself;
 *  nothing when the pictures are not the current size. True when it drew. */
export function paintPreview(canvas: PreviewCanvas, color: RgbaPicture | undefined, normal: RgbaPicture | undefined, view: 'lit' | 'normal', light: LightAt, w: number, h: number): boolean {
  const pic = previewPicture(color, normal, view, light, w, h);
  const ctx = pic ? canvas.getContext('2d') : null;
  if (!pic || !ctx) return false;
  if (canvas.width !== pic.width) canvas.width = pic.width;
  if (canvas.height !== pic.height) canvas.height = pic.height;
  const img = ctx.createImageData(pic.width, pic.height);
  img.data.set(pic.data);
  ctx.putImageData(img as never, 0, 0);
  return true;
}

/** The longest side the preview is drawn at, in CSS pixels. */
export const PREVIEW_MAX_DRAWN = 360;
/** The preview is at least this tall where it fits. */
export const PREVIEW_MIN_DRAWN_H = 200;

/** The size the preview is drawn at in a box `boxW` wide: whole-pixel steps
 *  that fit, at least 200 px tall where that fits; frames wider than the box
 *  are drawn down to fit it, keeping their shape (S4NM-L4). */
export function drawnSize(boxW: number, w: number, h: number): { w: number; h: number } {
  const avail = Math.max(1, Math.min(boxW || PREVIEW_MAX_DRAWN, PREVIEW_MAX_DRAWN));
  if (w > avail) return { w: avail, h: (h * avail) / w };
  let scale = Math.max(1, Math.floor(avail / w));
  if (h * scale < PREVIEW_MIN_DRAWN_H) scale = Math.max(scale, Math.min(Math.floor(avail / w), Math.ceil(PREVIEW_MIN_DRAWN_H / h)));
  return { w: w * scale, h: h * scale };
}

/** Whether the preview plays and circles: on screen, without reduced
 *  motion, with frames to show (S4NM-L5). */
export function previewPlays(reduced: boolean, onScreen: boolean, frames: number): boolean {
  return !reduced && onScreen && frames > 0;
}
