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
 * DESIGN's ticket (design/tickets/lpc-to-godot.md 2458bf54, approved in HQ
 * -410): a classic sheet has no Idle rows, so Idle is made from Walk's
 * standing frame and Walk plays the other eight; a full sheet's Walk leaves
 * that frame out too, as the generator does (HQ 2026-12-30-004). The page
 * chooses one speed and a loop per action.
 *
 * Pure, so it is tested offline (scripts/lpc-test.mjs).
 */
import { godotFloat, godotString } from '@/lib/exportPresets';
import { godotStarterScene } from '@/lib/godotScene';
import { fileBase } from '@/lib/exportNames';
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
  label: string;
  /** Its first row; an action with four facings has four rows from here. */
  row: number;
  facings: 1 | 4;
  /** The columns it plays, in order, as the generator plays them. */
  frames: readonly number[];
  /** A frame the sheet holds that the action does not play: Walk's standing
   *  frame, column 0. A classic sheet's Idle is made from it. */
  standingFrame?: number;
  loop: boolean;
}

const span = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

/** The generator's exported actions (watering and 1h_slash are not
 *  exported; the backslash rows play as 1h_backslash). Walk, run, idle,
 *  combat idle and climb loop; the rest play once (HQ -407, call 4). */
export const LPC_ACTIONS: readonly LpcAction[] = [
  { name: 'spellcast', label: 'Spellcast', row: 0, facings: 4, frames: span(0, 6), loop: false },
  { name: 'thrust', label: 'Thrust', row: 4, facings: 4, frames: span(0, 7), loop: false },
  { name: 'walk', label: 'Walk', row: 8, facings: 4, frames: span(1, 8), standingFrame: 0, loop: true },
  { name: 'slash', label: 'Slash', row: 12, facings: 4, frames: span(0, 5), loop: false },
  { name: 'shoot', label: 'Shoot', row: 16, facings: 4, frames: span(0, 12), loop: false },
  { name: 'hurt', label: 'Hurt', row: 20, facings: 1, frames: span(0, 5), loop: false },
  { name: 'climb', label: 'Climb', row: 21, facings: 1, frames: span(0, 5), loop: true },
  { name: 'idle', label: 'Idle', row: 22, facings: 4, frames: [0, 0, 1], loop: true },
  { name: 'jump', label: 'Jump', row: 26, facings: 4, frames: [0, 1, 2, 3, 4, 1], loop: false },
  { name: 'sit', label: 'Sit', row: 30, facings: 4, frames: [0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2], loop: false },
  { name: 'emote', label: 'Emote', row: 34, facings: 4, frames: [0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2], loop: false },
  { name: 'run', label: 'Run', row: 38, facings: 4, frames: span(0, 7), loop: true },
  { name: 'combat_idle', label: 'Combat idle', row: 42, facings: 4, frames: [0, 0, 1], loop: true },
  { name: 'backslash', label: 'Backslash', row: 46, facings: 4, frames: [0, 1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12], loop: false },
  { name: 'halfslash', label: 'Halfslash', row: 50, facings: 4, frames: span(0, 5), loop: false },
];

export type LpcLayout =
  | { ok: true; kind: 'classic' | 'full'; rows: 21 | 54; rowsBelow: boolean }
  | { ok: false; reason: string };

/** The layout a picture of this size has, or why it has none. A sheet 832
 *  wide and taller than the full one (the generator's larger weapon frames)
 *  is read to row 54, and says the rest was left out. */
export function lpcLayoutOf(width: number, height: number): LpcLayout {
  if (width === LPC_WIDTH && height === LPC_CLASSIC_ROWS * LPC_FRAME) return { ok: true, kind: 'classic', rows: 21, rowsBelow: false };
  if (width === LPC_WIDTH && height >= LPC_FULL_ROWS * LPC_FRAME) return { ok: true, kind: 'full', rows: 54, rowsBelow: height > LPC_FULL_ROWS * LPC_FRAME };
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

/** The eight bytes every PNG starts with. */
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10] as const;

/** Whether these bytes are a PNG by their signature, whatever the file is
 *  called: a JPEG named .png is not (AUDIT LPC-L1). */
export function isPngBytes(bytes: Uint8Array): boolean {
  return bytes.length >= PNG_SIGNATURE.length && PNG_SIGNATURE.every((b, i) => bytes[i] === b);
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
 *  of the rows left out as empty. On a classic sheet, Idle comes first,
 *  from each Walk row's standing frame where it is drawn; the facings where
 *  it is clear are named (DESIGN's note, HQ 2026-12-30-014). */
export function lpcAnimations(picture: RgbaPicture, layout: Extract<LpcLayout, { ok: true }>): { animations: LpcAnimation[]; empty: string[]; idleClear: string[] } {
  const animations: LpcAnimation[] = [];
  const empty: string[] = [];
  const idleClear: string[] = [];
  const walk = LPC_ACTIONS.find((a) => a.name === 'walk')!;
  if (layout.kind === 'classic') {
    for (let f = 0; f < walk.facings; f++) {
      const row = walk.row + f;
      if (cellDrawn(picture, row, 0)) animations.push({ name: `idle_${LPC_FACINGS[f]}`, action: 'idle', facing: LPC_FACINGS[f], row, frames: [{ column: 0, duration: 1 }], loop: true, fps: LPC_FPS });
      else idleClear.push(LPC_FACINGS[f]);
    }
  }
  for (const action of LPC_ACTIONS) {
    const plays = action.frames;
    for (let f = 0; f < action.facings; f++) {
      const row = action.row + f;
      if (row >= layout.rows) continue;
      const facing = action.facings === 1 ? null : LPC_FACINGS[f];
      const name = facing ? `${action.name}_${facing}` : action.name;
      const columns = [...new Set(plays)];
      if (!columns.some((c) => cellDrawn(picture, row, c))) {
        empty.push(name);
        continue;
      }
      animations.push({ name, action: action.name, facing, row, frames: framesOf(plays), loop: action.loop, fps: LPC_FPS });
    }
  }
  return { animations, empty, idleClear };
}

/** The loop each action starts with: walk, run, idle, combat idle and
 *  climb loop; the rest play once. */
export function defaultLoops(): Record<string, boolean> {
  return Object.fromEntries(LPC_ACTIONS.map((a) => [a.name, a.loop]));
}

/** The animations with the page's speed (a whole number from 1 to 30) and
 *  each action's loop as chosen; an action not chosen keeps its own. */
export function lpcWithSettings(animations: readonly LpcAnimation[], settings: { fps: number; loops: Record<string, boolean> }): LpcAnimation[] {
  const fps = Number.isFinite(settings.fps) ? Math.min(30, Math.max(1, Math.round(settings.fps))) : LPC_FPS;
  return animations.map((a) => ({ ...a, fps, loop: settings.loops[a.action] ?? a.loop }));
}

/** What was left out, by action: a whole action, or each facing alone. A
 *  classic sheet's Idle, made from Walk's standing frames, comes first. */
export function lpcLeftOut(empty: readonly string[], idleClear: readonly string[] = []): string[] {
  const out: string[] = [];
  if (idleClear.length === LPC_FACINGS.length) out.push(W.idleClearAll);
  else for (const f of LPC_FACINGS.filter((x) => idleClear.includes(x))) out.push(W.idleClear(f));
  const gone = new Set(empty);
  for (const a of LPC_ACTIONS) {
    if (a.facings === 1) {
      if (gone.has(a.name)) out.push(W.leftOutRow(a.label));
      continue;
    }
    const facings = LPC_FACINGS.filter((f) => gone.has(`${a.name}_${f}`));
    if (facings.length === 4) out.push(W.leftOutRows(a.label));
    else for (const f of facings) out.push(W.leftOutRow(`${a.label} ${f}`));
  }
  return out;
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

/** The animation the starter scene shows and plays: walk down, else the
 *  first there is (DESIGN's check 2). */
export function firstAnimation(animations: readonly LpcAnimation[]): string | null {
  if (animations.some((a) => a.name === 'walk_down')) return 'walk_down';
  return animations[0]?.name ?? null;
}

/** The download's file stem, from a file's name without its extension,
 *  made safe as Export's names are; lpc_character when nothing is left. */
export function lpcFileStem(fileName: string): string {
  return fileBase(fileName.replace(/\.png$/i, ''), 'lpc_character');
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
  /** The Name field; the file's name when absent. */
  stem?: string;
  animations: readonly LpcAnimation[];
  credits?: { name: string; data: Uint8Array | Blob | string };
}): LpcZipEntry[] {
  const stem = lpcFileStem(input.stem ?? input.fileName);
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
    ...W.files(stem),
    input.credits ? W.creditsFileAdded(input.credits.name) : W.readmeNoCredits,
    '',
    W.readmeCredit,
    W.notLegalAdvice,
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
