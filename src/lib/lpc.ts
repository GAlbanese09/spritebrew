/**
 * LPC sheets to Godot 4 (HQ room 2026-12-29-404 item 3, -407). An LPC sheet
 * is read by the layout of the Universal LPC generator
 * (github.com/LiberatedPixelCup/Universal-LPC-Spritesheet-Character-Generator,
 * sources/state/constants.ts, Dec 23, 2026): 64 px frames, 13 to a row, each
 * action's rows facing up, left, down, right, each action played in the
 * generator's order at 8 frames a second. The classic sheet has the first
 * 21 rows; the full sheet 54. Any other size is refused, never guessed.
 *
 * The download is the sheet itself, byte for byte, so nothing in it is
 * changed or removed; a SpriteFrames whose frames are cut from it where they
 * are; a starter scene; a README; and a credits file dropped with it,
 * unchanged. LPC art is not our AI's, so nothing here touches the AI mark.
 * Pure, so it is tested offline (scripts/lpc-test.mjs).
 */
import { godotFloat, godotString } from '@/lib/exportPresets';
import { godotStarterScene } from '@/lib/godotScene';
import { LPC_WORDS as W } from '@/lib/lpcWords';

export const LPC_FRAME = 64;
export const LPC_COLUMNS = 13;
export const LPC_FPS = 8;
export const LPC_FACINGS = ['up', 'left', 'down', 'right'] as const;
export const LPC_CLASSIC_ROWS = 21;
export const LPC_FULL_ROWS = 54;
export const LPC_WIDTH = LPC_FRAME * LPC_COLUMNS;

export interface LpcAction {
  name: string;
  /** Its first row; an action with four facings has four rows from here. */
  row: number;
  facings: 1 | 4;
  /** The columns it plays, in order, as the generator plays them. */
  frames: readonly number[];
  loop: boolean;
}

const span = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

/** The generator's exported actions (watering and 1h_slash are not
 *  exported; the backslash rows play as 1h_backslash). Walk, run, idle,
 *  combat idle and climb loop; the rest play once (HQ -407, call 4). */
export const LPC_ACTIONS: readonly LpcAction[] = [
  { name: 'spellcast', row: 0, facings: 4, frames: span(0, 6), loop: false },
  { name: 'thrust', row: 4, facings: 4, frames: span(0, 7), loop: false },
  { name: 'walk', row: 8, facings: 4, frames: span(1, 8), loop: true },
  { name: 'slash', row: 12, facings: 4, frames: span(0, 5), loop: false },
  { name: 'shoot', row: 16, facings: 4, frames: span(0, 12), loop: false },
  { name: 'hurt', row: 20, facings: 1, frames: span(0, 5), loop: false },
  { name: 'climb', row: 21, facings: 1, frames: span(0, 5), loop: true },
  { name: 'idle', row: 22, facings: 4, frames: [0, 0, 1], loop: true },
  { name: 'jump', row: 26, facings: 4, frames: [0, 1, 2, 3, 4, 1], loop: false },
  { name: 'sit', row: 30, facings: 4, frames: [0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2], loop: false },
  { name: 'emote', row: 34, facings: 4, frames: [0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2], loop: false },
  { name: 'run', row: 38, facings: 4, frames: span(0, 7), loop: true },
  { name: 'combat_idle', row: 42, facings: 4, frames: [0, 0, 1], loop: true },
  { name: 'backslash', row: 46, facings: 4, frames: [0, 1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12], loop: false },
  { name: 'halfslash', row: 50, facings: 4, frames: span(0, 5), loop: false },
];

export type LpcLayout =
  | { ok: true; kind: 'classic' | 'full'; rows: 21 | 54; rowsBelow: boolean }
  | { ok: false; reason: string };

/** The layout a picture of this size has, or why it has none. A full sheet
 *  with rows below it (the generator's larger weapon frames) is read to row
 *  54, and says the rest is not read. */
export function lpcLayoutOf(width: number, height: number): LpcLayout {
  if (width === LPC_WIDTH && height === LPC_CLASSIC_ROWS * LPC_FRAME) return { ok: true, kind: 'classic', rows: 21, rowsBelow: false };
  if (width === LPC_WIDTH && height >= LPC_FULL_ROWS * LPC_FRAME && height % LPC_FRAME === 0) {
    return { ok: true, kind: 'full', rows: 54, rowsBelow: height > LPC_FULL_ROWS * LPC_FRAME };
  }
  return { ok: false, reason: W.wrongSize(width, height) };
}

export interface RgbaPicture {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface LpcAnimation {
  /** action_facing, or the action alone when it has one facing. */
  name: string;
  action: string;
  facing: (typeof LPC_FACINGS)[number] | null;
  row: number;
  /** Each frame's column and how long it lasts, in frames at `fps`: a
   *  column the generator shows twice in a row is one frame of 2. */
  frames: { column: number; duration: number }[];
  loop: boolean;
  fps: number;
}

/** Whether any pixel of this cell is drawn (not fully transparent). */
function cellDrawn(p: RgbaPicture, row: number, column: number): boolean {
  const x0 = column * LPC_FRAME, y0 = row * LPC_FRAME;
  for (let y = y0; y < y0 + LPC_FRAME; y++) {
    let o = (y * p.width + x0) * 4 + 3;
    for (let x = 0; x < LPC_FRAME; x++, o += 4) if (p.data[o] !== 0) return true;
  }
  return false;
}

/** The generator's order as frames with durations: repeats in a row merge. */
function framesOf(columns: readonly number[]): { column: number; duration: number }[] {
  const out: { column: number; duration: number }[] = [];
  for (const column of columns) {
    const last = out[out.length - 1];
    if (last && last.column === column) last.duration++;
    else out.push({ column, duration: 1 });
  }
  return out;
}

/** The animations of a sheet: each action and facing whose row has a drawn
 *  frame among those the action plays, in the sheet's order, and the names
 *  of the rows left out as empty. */
export function lpcAnimations(picture: RgbaPicture, layout: Extract<LpcLayout, { ok: true }>): { animations: LpcAnimation[]; empty: string[] } {
  const animations: LpcAnimation[] = [];
  const empty: string[] = [];
  for (const action of LPC_ACTIONS) {
    for (let f = 0; f < action.facings; f++) {
      const row = action.row + f;
      if (row >= layout.rows) continue;
      const facing = action.facings === 1 ? null : LPC_FACINGS[f];
      const name = facing ? `${action.name}_${facing}` : action.name;
      const columns = [...new Set(action.frames)];
      if (!columns.some((c) => cellDrawn(picture, row, c))) {
        empty.push(name);
        continue;
      }
      animations.push({ name, action: action.name, facing, row, frames: framesOf(action.frames), loop: action.loop, fps: LPC_FPS });
    }
  }
  return { animations, empty };
}

/** A Godot 4 SpriteFrames on the sheet as it is: one AtlasTexture per cell
 *  played, cut where the cell is, and each animation's frames by cell. */
export function lpcSpriteFrames(animations: readonly LpcAnimation[], pngFile: string): string {
  const cells: string[] = [];
  const seen = new Set<string>();
  const id = (row: number, column: number) => `f_${row}_${column}`;
  for (const a of animations) {
    for (const f of a.frames) {
      const key = id(a.row, f.column);
      if (seen.has(key)) continue;
      seen.add(key);
      cells.push(`[sub_resource type="AtlasTexture" id="${key}"]
atlas = ExtResource("1")
region = Rect2(${f.column * LPC_FRAME}, ${a.row * LPC_FRAME}, ${LPC_FRAME}, ${LPC_FRAME})`);
    }
  }
  const entries = animations.map((a) => {
    const frames = a.frames.map((f) => `{
      "duration": ${godotFloat(f.duration)},
      "texture": SubResource("${id(a.row, f.column)}")
    }`);
    return `{
    "frames": [${frames.join(', ')}],
    "loop": ${a.loop},
    "name": "${godotString(a.name)}",
    "speed": ${godotFloat(a.fps)}
  }`;
  });
  return `[gd_resource type="SpriteFrames" load_steps=${cells.length + 2} format=3]

[ext_resource type="Texture2D" path="res://${godotString(pngFile)}" id="1"]

${cells.join('\n\n')}

[resource]
animations = [${entries.join(', ')}]
`;
}

/** The animation the starter scene shows first: idle down, else walk down,
 *  else the first there is. */
export function firstAnimation(animations: readonly LpcAnimation[]): string | null {
  for (const name of ['idle_down', 'walk_down']) if (animations.some((a) => a.name === name)) return name;
  return animations[0]?.name ?? null;
}

/** The download's file stem, from the dropped file's name, made safe. */
export function lpcFileStem(fileName: string): string {
  const stem = fileName
    .replace(/\.[^.]*$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return stem || 'lpc_character';
}

export interface LpcZipEntry {
  name: string;
  data: Uint8Array | Blob | string;
}

/** The download's files: the sheet and a credits file exactly as they came,
 *  the SpriteFrames, the starter scene and the README. */
export function lpcZipEntries(input: {
  png: Uint8Array | Blob;
  fileName: string;
  animations: readonly LpcAnimation[];
  credits?: { name: string; data: Uint8Array | Blob | string };
}): LpcZipEntry[] {
  const stem = lpcFileStem(input.fileName);
  const png = `${stem}.png`, tres = `${stem}.tres`, scene = `${stem}.tscn`;
  const entries: LpcZipEntry[] = [
    { name: png, data: input.png },
    { name: tres, data: lpcSpriteFrames(input.animations, png) },
    {
      name: scene,
      data: godotStarterScene({ tresFile: tres, nodeName: stem, animation: firstAnimation(input.animations), animations: input.animations.map((a) => a.name), frameWidth: LPC_FRAME, frameHeight: LPC_FRAME }),
    },
  ];
  const readme = [
    W.readmeFiles,
    `- ${png}: your LPC sheet. ${W.keptAsIs}`,
    `- ${tres}: a SpriteFrames with ${input.animations.length} ${input.animations.length === 1 ? 'animation' : 'animations'} at ${LPC_FPS} frames a second, cut from ${png}.`,
    `- ${scene}: an AnimatedSprite2D that uses it, crisp, standing on the bottom edge of its frame.`,
    '',
    W.readmeUse,
    '',
    W.licenses,
    W.keepCredits,
    ...(input.credits ? [W.creditsKept(input.credits.name)] : []),
    '',
    W.notTheProject,
    '',
  ].join('\n');
  entries.push({ name: 'README.txt', data: readme });
  if (input.credits) {
    const taken = new Set(entries.map((e) => e.name.toLowerCase()));
    let name = input.credits.name;
    if (taken.has(name.toLowerCase())) name = `${stem}_${name}`;
    entries.push({ name, data: input.credits.data });
  }
  return entries;
}
