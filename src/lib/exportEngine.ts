import type { SpriteAnimation } from '@/lib/types';
import {
  assembleGridSheet,
  assembleStripSheet,
  canvasToBlob,
  downloadFile,
  downloadAsZip,
  resizeFrame,
} from '@/lib/downloadUtils';
import { loadImage } from '@/lib/spriteUtils';
import { exportNames, fileBase, sheetFileBase, snakeLabels } from '@/lib/exportNames';
import { godotStarterScene, type StarterSceneInput } from '@/lib/godotScene';
import { PALETTE_SWAP_SHADER, SWAP_WORDS, paletteSwap, rowNames, sheetColorCount, swapFileNames, type Pixels } from '@/lib/paletteSwap';
import type { RecolorVariant } from '@/lib/recolorVariants';
import type { SavedPalette } from '@/lib/palettes';
import { godotFloat, godotString, tagRanges, wholePx } from '@/lib/exportPresets';
import { asepriteDocumentFrom, encodeAseprite, zlibCompress, type AseAnimationInput } from '@/lib/asepriteWriter';
import { encodeIndexedPng, indexedScan, paletteGplFile, paletteHexFile, paletteStripPng, snapForIndexed, type IndexedScan } from '@/lib/indexedPng';
import { RPG_COLS, RPG_ROWS, rpgCutNote, rpgRows } from '@/lib/rpgDirections';
import { exportDurations } from '@/lib/groupEditing';
import { framesSource, markFiles } from '@/lib/aiMarkFile';
import type { AiSource } from '@/lib/aiMark';
import { NORMAL_FAILED } from '@/lib/normalMapWords';
import {
  GODOT_LIT_SWAP_SHADER_FILE,
  GODOT_NORMAL_SHADER,
  GODOT_NORMAL_SHADER_FILE,
  exportSlope,
  litSwapShader,
  gridCells,
  normalCanvas,
  normalFrameName,
  normalSheetName,
  normalStripName,
  stripCells,
  type NormalMapChoice,
} from '@/lib/normalExport';

export interface ExportOptions {
  animations: SpriteAnimation[];
  frameDataUrls: Map<string, string>;
  frameWidth: number;
  frameHeight: number;
  padding: number;
  powerOfTwo: boolean;
  resizeWidth?: number;
  resizeHeight?: number;
  includeMetadata: boolean;
  sheetName: string;
  /** Godot only: name animations in snake_case (export check G1). Off unless asked. */
  snakeCaseNames?: boolean;
  /** The project palette's options (slice P2). Absent: full color, as before. */
  palette?: ExportPalette;
  /** Godot only, with the starter scene: the variants as a palette swap
   *  (recolor variants slice 2), with the palette they belong to. */
  paletteSwap?: { palette: SavedPalette; variants: readonly RecolorVariant[] };
  /** Where the art came from, for the AI mark on each picture written
   *  (specs/ai-mark.md); null: no mark. Required, so every export call
   *  states its mark, even none, and the type check refuses one that forgets
   *  (HQ room 2026-12-29-375, AUDIT S4AIM-H1). */
  aiMark: AiSource | null;
  /** The frames a person saved from the editor: a picture holding any of
   *  them says edited (HQ room 2026-12-29-370, REV-AIM-L3); [] for none.
   *  Required with aiMark, for the same reason. */
  aiEdited: readonly string[];
  /** A normal map beside each color PNG (specs/normal-maps.md). Absent: none.
   *  RPG Maker has no 2D lighting and never gets one. */
  normalMap?: NormalMapChoice;
}

/** The project palette at export (spec specs/project-palette.md section 4). */
export interface ExportPalette {
  /** The palette's name, for the palette files. */
  name: string;
  /** '#rrggbb', in the palette's own order. */
  colors: string[];
  /** Each color's name from a .gpl, in step with colors. */
  names?: string[];
  /** Every PNG (and the .aseprite file) indexed in palette order. */
  indexed: boolean;
  /** "Snap and export": each frame snapped before it is written. Only with
   *  indexed; without it a pixel the PNG cannot hold stops the export. */
  snap: boolean;
  /** "Include the palette": .hex, .gpl and a PNG strip beside the art. */
  files: boolean;
}

// ─── Helpers ───

async function loadFrameCanvases(
  frames: readonly { id: string }[],
  frameDataUrls: Map<string, string>,
  resizeW?: number,
  resizeH?: number,
  snapTo?: readonly string[] | null
): Promise<HTMLCanvasElement[]> {
  const canvases: HTMLCanvasElement[] = [];
  for (const frame of frames) {
    const url = frameDataUrls.get(frame.id);
    if (!url) continue;
    const img = await loadImage(url);
    let canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0);
    if (resizeW && resizeH && (resizeW !== canvas.width || resizeH !== canvas.height)) {
      canvas = resizeFrame(canvas, resizeW, resizeH);
    }
    // "Snap and export" (P2): the frame as it will be written, snapped to
    // the project palette with hard alpha. Only this copy changes.
    if (snapTo && canvas.width > 0 && canvas.height > 0) {
      const c2 = canvas.getContext('2d')!;
      const data = c2.getImageData(0, 0, canvas.width, canvas.height);
      data.data.set(snapForIndexed(data.data, snapTo));
      c2.putImageData(data, 0, 0);
    }
    canvases.push(canvas);
  }
  return canvases;
}

/** The palette to snap each frame to: only for "Snap and export". */
function snapTo(opts: ExportOptions): readonly string[] | null {
  return opts.palette?.indexed && opts.palette.snap ? opts.palette.colors : null;
}

/** A sheet, strip or frame as PNG: indexed in palette order when asked
 *  (throws for a pixel it cannot hold, so none is written silently), else
 *  full color as before. */
async function pngOf(canvas: HTMLCanvasElement, opts: ExportOptions): Promise<Blob> {
  const p = opts.palette;
  if (!p?.indexed) return canvasToBlob(canvas);
  const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
  const bytes = await encodeIndexedPng(data, canvas.width, canvas.height, p.colors, zlibCompress);
  return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/png' });
}

/** A file of the download. `frameIds`: the frames its picture holds, for
 *  the AI mark; absent for a sheet of every frame exported. */
type ExportFile = { name: string; data: Blob | string; frameIds?: readonly string[] };

/** Every frame the export draws from, for a sheet's AI mark. */
function framesOf(animations: readonly SpriteAnimation[]): string[] {
  return animations.flatMap((a) => a.frames.map((f) => f.id));
}

/** "Include the palette": <name>_palette.hex, .gpl and .png (the strip), none
 *  of them taking a name already in the download. */
async function paletteFiles(opts: ExportOptions, taken: readonly ExportFile[]): Promise<ExportFile[]> {
  const p = opts.palette;
  if (!p?.files) return [];
  const used = new Set(taken.map((f) => f.name));
  const free = (stem: string, ext: string) => {
    let name = `${stem}${ext}`;
    for (let n = 2; used.has(name); n++) name = `${stem}_${n}${ext}`;
    used.add(name);
    return name;
  };
  const stem = `${fileBase(p.name, 'project')}_palette`;
  const strip = await paletteStripPng(p.colors, zlibCompress);
  return [
    { name: free(stem, '.hex'), data: paletteHexFile(p.colors) },
    { name: free(stem, '.gpl'), data: paletteGplFile(p.name, p.colors, p.names) },
    { name: free(stem, '.png'), data: new Blob([strip as Uint8Array<ArrayBuffer>], { type: 'image/png' }) },
  ];
}

/** Downloads the files, with the palette files when asked: one file alone,
 *  else a zip (raw frames always zip). Every PNG and GIF of the art carries
 *  the AI mark when the art does, edited when a person saved a frame it
 *  holds; the palette files are the person's own colors and data files hold
 *  no picture, so neither is marked. `plain` names files of the person's
 *  own colors among `files` (Godot's palette swap texture), left as they
 *  are too, in their place. */
async function deliver(files: ExportFile[], zipName: string, opts: ExportOptions, alwaysZip = false, plain: ReadonlySet<string> = new Set()): Promise<void> {
  const art = await markFiles(files, (f) => (plain.has(f.name) ? null : framesSource(opts.aiMark, opts.aiEdited, f.frameIds ?? framesOf(opts.animations))));
  const all = [...art, ...(await paletteFiles(opts, files))];
  if (all.length === 1 && !alwaysZip) downloadFile(all[0].data, all[0].name);
  else await downloadAsZip(all, zipName);
}

/** A normal map that cannot be made (a canvas past the browser's limit,
 *  say) never costs the color files: they go as they would without one,
 *  with one line (REV 2026-12-29-233). Null when it failed. */
async function normalOrNone<T>(warnings: string[], make: () => Promise<T>): Promise<T | null> {
  try {
    return await make();
  } catch (err) {
    console.warn('[export] normal map skipped:', err);
    // An exporter stops making normal maps at the first failure, so the
    // line is pushed once.
    warnings.push(NORMAL_FAILED);
    return null;
  }
}

/** A grid sheet's normal map file, from the sheet as written, at one slope
 *  for the export: none unless asked, and none if it cannot be made. */
async function normalSheetFile(
  opts: ExportOptions,
  warnings: string[],
  sheet: HTMLCanvasElement,
  frames: readonly HTMLCanvasElement[],
  columns: number,
  fw: number,
  fh: number,
  fileStem: string
): Promise<ExportFile[]> {
  const choice = opts.normalMap;
  if (!choice) return [];
  const made = await normalOrNone(warnings, async () => {
    const normal = await normalCanvas(sheet, gridCells(frames.length, columns, fw, fh, opts.padding), await exportSlope(frames), choice);
    return [{ name: normalSheetName(fileStem), data: await canvasToBlob(normal) }];
  });
  return made ?? [];
}

// ─── The scan before an indexed export (P2) ───

/** A frame the export draws: its id, the size it is drawn at, and how many
 *  times it is drawn. */
export interface ScanTarget {
  frameId: string;
  width: number;
  height: number;
  times: number;
}

/** What an export draws, for the count in the indexed export's prompt: each
 *  frame with an image as often as it is drawn, at the export size; for RPG
 *  Maker, the cells of the mapped rows at its frame size. */
export function indexedScanTargets(
  opts: ExportOptions,
  rpg?: Pick<RPGMakerOptions, 'rpgFrameWidth' | 'rpgFrameHeight' | 'directionMap'>
): ScanTarget[] {
  const tally = new Map<string, ScanTarget>();
  const add = (frameId: string, width: number, height: number) => {
    const k = `${frameId}\u0000${width}x${height}`;
    const t = tally.get(k);
    if (t) t.times++;
    else tally.set(k, { frameId, width, height, times: 1 });
  };
  if (rpg) {
    for (const r of rpgRows(rpg.directionMap, opts.animations, (id) => opts.frameDataUrls.has(id))) {
      if (r) for (const id of r.frameIds) add(id, rpg.rpgFrameWidth, rpg.rpgFrameHeight);
    }
  } else {
    const fw = wholePx(opts.resizeWidth ?? opts.frameWidth);
    const fh = wholePx(opts.resizeHeight ?? opts.frameHeight);
    for (const a of opts.animations) for (const f of a.frames) if (opts.frameDataUrls.has(f.id)) add(f.id, fw, fh);
  }
  return [...tally.values()];
}

/** The off-palette and half see-through pixels the export would write, each
 *  frame read as the export reads it. */
export async function scanForIndexed(
  targets: readonly ScanTarget[],
  frameDataUrls: Map<string, string>,
  colors: readonly string[]
): Promise<IndexedScan> {
  let offPalette = 0;
  let halfSeeThrough = 0;
  for (const t of targets) {
    const [c] = await loadFrameCanvases([{ id: t.frameId }], frameDataUrls, t.width, t.height);
    if (!c || c.width === 0 || c.height === 0) continue;
    const s = indexedScan(c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data, colors);
    offPalette += s.offPalette * t.times;
    halfSeeThrough += s.halfSeeThrough * t.times;
  }
  return { offPalette, halfSeeThrough };
}

function optimalColumns(totalFrames: number): number {
  // Try to make roughly square sheets
  const sqrt = Math.ceil(Math.sqrt(totalFrames));
  return Math.min(sqrt, totalFrames);
}

// ─── TexturePacker JSON Hash ───

export async function exportTexturePacker(opts: ExportOptions): Promise<{ warnings: string[] }> {
  const { animations, frameDataUrls, padding, powerOfTwo, includeMetadata, sheetName } = opts;
  const fw = wholePx(opts.resizeWidth ?? opts.frameWidth);
  const fh = wholePx(opts.resizeHeight ?? opts.frameHeight);

  // Collect all frames across animations. Group names are made unique per
  // export (exportNames) so same-named groups keep separate frame keys.
  const names = exportNames(animations.map((a) => a.name), (i) => animations[i].frames.length === 0);
  const allFrames: { anim: SpriteAnimation; frameIdx: number; canvas: HTMLCanvasElement; name: string }[] = [];

  for (const [animIdx, anim] of animations.entries()) {
    const canvases = await loadFrameCanvases(anim.frames, frameDataUrls, fw, fh, snapTo(opts));
    for (let i = 0; i < canvases.length; i++) {
      const name = `${names[animIdx].file}_${i}`;
      allFrames.push({ anim, frameIdx: i, canvas: canvases[i], name });
    }
  }

  if (allFrames.length === 0) return { warnings: [] };

  const columns = optimalColumns(allFrames.length);
  const sheet = assembleGridSheet(
    allFrames.map((f) => f.canvas),
    columns,
    padding,
    powerOfTwo
  );

  // One base for the sheet's own files, "spritesheet" when its name has no
  // Latin letters or digits (AUDIT sweep 647c9324, M2).
  const fileStem = sheetFileBase(sheetName);
  const pngFilename = `${fileStem}.png`;
  const jsonFilename = `${fileStem}.json`;

  // Build JSON Hash
  const framesObj: Record<string, unknown> = {};
  for (let i = 0; i < allFrames.length; i++) {
    const col = i % columns;
    const row = Math.floor(i / columns);
    const x = col * (fw + padding);
    const y = row * (fh + padding);

    framesObj[`${allFrames[i].name}.png`] = {
      frame: { x, y, w: fw, h: fh },
      rotated: false,
      trimmed: false,
      spriteSourceSize: { x: 0, y: 0, w: fw, h: fh },
      sourceSize: { w: fw, h: fh },
    };
  }

  // Build frameTags from the frames actually on the sheet: a frame with no
  // image is skipped by loadFrameCanvases, so counting anim.frames would
  // shift every later tag (BUILD-2's audit, HQ 2026-11-04-004).
  const written = animations.map((anim) => allFrames.filter((f) => f.anim === anim).length);
  const frameTags: unknown[] = tagRanges(written).map((t) => ({
    name: names[t.index].label,
    from: t.from,
    to: t.to,
    direction: 'forward',
  }));

  const meta = {
    app: 'SpriteBrew',
    version: '1.0',
    image: pngFilename,
    format: 'RGBA8888',
    size: { w: sheet.width, h: sheet.height },
    scale: '1',
    frameTags,
  };

  const jsonData = JSON.stringify({ frames: framesObj, meta }, null, 2);
  const pngBlob = await pngOf(sheet, opts);

  const files: ExportFile[] = [{ name: pngFilename, data: pngBlob }];
  const warnings: string[] = [];
  files.push(...(await normalSheetFile(opts, warnings, sheet, allFrames.map((f) => f.canvas), columns, fw, fh, fileStem)));
  if (includeMetadata) files.push({ name: jsonFilename, data: jsonData });
  await deliver(files, 'spritebrew_export_texturepacker.zip', opts);
  return { warnings };
}

// ─── Aseprite JSON ───

export async function exportAseprite(opts: ExportOptions): Promise<{ warnings: string[] }> {
  const { animations, frameDataUrls, padding, powerOfTwo, includeMetadata, sheetName } = opts;
  const fw = wholePx(opts.resizeWidth ?? opts.frameWidth);
  const fh = wholePx(opts.resizeHeight ?? opts.frameHeight);

  const names = exportNames(animations.map((a) => a.name), (i) => animations[i].frames.length === 0);
  const allFrames: { anim: SpriteAnimation; frameIdx: number; canvas: HTMLCanvasElement; name: string }[] = [];

  for (const [animIdx, anim] of animations.entries()) {
    const canvases = await loadFrameCanvases(anim.frames, frameDataUrls, fw, fh, snapTo(opts));
    for (let i = 0; i < canvases.length; i++) {
      const name = `${names[animIdx].file}_${i}`;
      allFrames.push({ anim, frameIdx: i, canvas: canvases[i], name });
    }
  }

  if (allFrames.length === 0) return { warnings: [] };

  const columns = optimalColumns(allFrames.length);
  const sheet = assembleGridSheet(
    allFrames.map((f) => f.canvas),
    columns,
    padding,
    powerOfTwo
  );

  // One base for the sheet's own files, "spritesheet" when its name has no
  // Latin letters or digits (AUDIT sweep 647c9324, M2).
  const fileStem = sheetFileBase(sheetName);
  const pngFilename = `${fileStem}.png`;
  const jsonFilename = `${fileStem}.json`;
  // ED-12: a group whose frames have their own timing writes each frame's
  // duration (one per frame drawn); any other group writes 1000 / fps, as
  // it always has.
  const ownMs = new Map(animations.map((a) => [a, exportDurations(a, frameDataUrls)] as const));

  // Build Aseprite frames array
  const framesArr = allFrames.map((f, i) => {
    const col = i % columns;
    const row = Math.floor(i / columns);
    const x = col * (fw + padding);
    const y = row * (fh + padding);
    const own = ownMs.get(f.anim);
    const duration = own ? own[f.frameIdx] : Math.round(1000 / f.anim.fps);

    return {
      filename: `${f.name}.png`,
      frame: { x, y, w: fw, h: fh },
      rotated: false,
      trimmed: false,
      spriteSourceSize: { x: 0, y: 0, w: fw, h: fh },
      sourceSize: { w: fw, h: fh },
      duration,
    };
  });

  // Build frameTags
  const frameTags: unknown[] = [];
  const tagColors = ['#ff0000', '#00ff00', '#0000ff', '#ffff00', '#ff00ff', '#00ffff', '#ff8800', '#88ff00'];
  let frameOffset = 0;
  animations.forEach((anim, idx) => {
    // The frames actually on the sheet: a frame with no image is skipped by
    // loadFrameCanvases, so counting anim.frames would run past the sheet
    // (and disagree with the .aseprite file's tags).
    const count = allFrames.filter((f) => f.anim === anim).length;
    if (count === 0) return;
    frameTags.push({
      name: names[idx].label,
      from: frameOffset,
      to: frameOffset + count - 1,
      direction: 'forward',
      color: tagColors[idx % tagColors.length],
    });
    frameOffset += count;
  });

  const meta = {
    app: 'SpriteBrew',
    version: '1.0',
    image: pngFilename,
    format: 'RGBA8888',
    size: { w: sheet.width, h: sheet.height },
    scale: '1',
    frameTags,
    layers: [{ name: 'Layer 1', opacity: 255, blendMode: 'normal' }],
  };

  const jsonData = JSON.stringify({ frames: framesArr, meta }, null, 2);
  const pngBlob = await pngOf(sheet, opts);

  // The .aseprite file itself (W2; HQ 2026-11-03-021): one layer, each frame
  // with the duration playback shows, one tag per animation, from the same
  // frames the sheet uses. A failure here never costs the PNG and JSON.
  const files: ExportFile[] = [{ name: pngFilename, data: pngBlob }];
  // The .aseprite file re-packs frames and cannot carry the normal map; the
  // PNG sheet's _normal file can (DESIGN room 2026-12-29-014 part 2).
  const warnings: string[] = [];
  files.push(...(await normalSheetFile(opts, warnings, sheet, allFrames.map((f) => f.canvas), columns, fw, fh, fileStem)));
  if (includeMetadata) files.push({ name: jsonFilename, data: jsonData });
  try {
    // Whole pixels, as a canvas holds them: a typed 32.5 makes 32 px frames.
    const aw = Math.max(1, Math.floor(fw));
    const ah = Math.max(1, Math.floor(fh));
    const aseDoc = asepriteDocumentFrom(asepriteInputs(allFrames, animations, names, aw, ah, ownMs), aw, ah);
    // P2: indexed against the project palette when asked, like the sheet.
    if (opts.palette?.indexed) aseDoc.indexed = opts.palette.colors;
    const aseBytes = await encodeAseprite(aseDoc);
    files.push({ name: `${fileStem}.aseprite`, data: new Blob([aseBytes as Uint8Array<ArrayBuffer>], { type: 'application/octet-stream' }) });
  } catch (err) {
    console.warn('[exportAseprite] .aseprite file skipped:', err);
  }

  await deliver(files, 'spritebrew_export_aseprite.zip', opts);
  return { warnings };
}

/** Groups the exported frames by animation for the .aseprite file, each
 *  frame as fw x fh RGBA (a frame of another size is drawn at the top left
 *  of an fw x fh canvas, as the sheet would hold it), with each frame's own
 *  duration when the group has its own timing. */
function asepriteInputs(
  allFrames: { anim: SpriteAnimation; canvas: HTMLCanvasElement }[],
  animations: SpriteAnimation[],
  names: { label: string }[],
  fw: number,
  fh: number,
  ownMs: ReadonlyMap<SpriteAnimation, number[] | null>
): AseAnimationInput[] {
  const colors: [number, number, number][] = [
    [255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0], [255, 0, 255], [0, 255, 255], [255, 136, 0], [136, 255, 0],
  ];
  return animations.map((anim, idx) => ({
    name: names[idx].label,
    fps: anim.fps,
    loop: anim.loop,
    color: colors[idx % colors.length],
    durations: ownMs.get(anim) ?? undefined,
    frames: allFrames
      .filter((f) => f.anim === anim)
      .map(({ canvas }) => {
        let c = canvas;
        if (c.width !== fw || c.height !== fh) {
          c = document.createElement('canvas');
          c.width = fw;
          c.height = fh;
          const ctx = c.getContext('2d')!;
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(canvas, 0, 0);
        }
        return c.getContext('2d')!.getImageData(0, 0, fw, fh).data;
      }),
  }));
}

// ─── GameMaker Strip ───

export async function exportGameMaker(opts: ExportOptions): Promise<{ warnings: string[] }> {
  const { animations, frameDataUrls } = opts;
  const fw = wholePx(opts.resizeWidth ?? opts.frameWidth);
  const fh = wholePx(opts.resizeHeight ?? opts.frameHeight);

  const files: ExportFile[] = [];
  const names = exportNames(animations.map((a) => a.name), (i) => animations[i].frames.length === 0);

  // With a normal map, every strip's frames first, for one slope across the
  // export. Without one, one strip at a time as before, so no more frames
  // are held at once than before (REV-NM2-L1).
  const load = (anim: SpriteAnimation) => loadFrameCanvases(anim.frames, frameDataUrls, fw, fh, snapTo(opts));
  const warnings: string[] = [];
  const choice = opts.normalMap;
  const loaded = new Map<number, HTMLCanvasElement[]>();
  let slope: number | null = null;
  if (choice) {
    for (const [animIdx, anim] of animations.entries()) if (anim.frames.length > 0) loaded.set(animIdx, await load(anim));
    const all = [...loaded.values()].flat();
    slope = await normalOrNone(warnings, async () => exportSlope(all));
  }
  // All the normal maps or none, so the line is true.
  let normals: ExportFile[] | null = choice && slope !== null ? [] : null;

  for (const [animIdx, anim] of animations.entries()) {
    if (anim.frames.length === 0) continue;
    const canvases = loaded.get(animIdx) ?? (await load(anim));
    loaded.delete(animIdx);
    const strip = assembleStripSheet(canvases);
    const blob = await pngOf(strip, opts);
    const name = `${names[animIdx].file}_strip${canvases.length}.png`;
    files.push({ name, data: blob, frameIds: anim.frames.map((f) => f.id) });
    if (choice && slope !== null && normals && canvases.length > 0) {
      const s = slope;
      const made = await normalOrNone(warnings, async () => {
        const normal = await normalCanvas(strip, stripCells(canvases.length, canvases[0].width, canvases[0].height), s, choice);
        return { name: normalStripName(names[animIdx].file, canvases.length), data: await canvasToBlob(normal), frameIds: anim.frames.map((f) => f.id) };
      });
      if (made) normals.push(made);
      else normals = null;
    }
  }
  // A normal strip never takes a color strip's name: "walk"'s normal strip
  // and "walk normal"'s color strip would both be walk_normal_strip4.png. A
  // taken name gets a number before _strip, which GameMaker reads (AUDIT
  // 2026-12-29-337, S4NM-L1).
  if (normals) {
    const used = new Set(files.map((f) => f.name));
    for (const n of normals) {
      let name = n.name;
      for (let k = 2; used.has(name); k++) name = n.name.replace(/_normal_strip(\d+)\.png$/, `_normal${k}_strip$1.png`);
      used.add(name);
      files.push({ ...n, name });
    }
  }

  if (files.length === 0) return { warnings };

  await deliver(files, 'spritebrew_export_gamemaker.zip', opts);
  return { warnings };
}

// ─── RPG Maker MV/MZ ───

export interface RPGMakerOptions extends ExportOptions {
  rpgFrameWidth: number;
  rpgFrameHeight: number;
  /** Maps row index (0-3) to animation ID. Rows: 0=Down,1=Left,2=Right,3=Up */
  directionMap: (string | null)[];
}

export async function exportRPGMaker(opts: RPGMakerOptions): Promise<{ warnings: string[] }> {
  const { animations, frameDataUrls, rpgFrameWidth, rpgFrameHeight, directionMap, sheetName } = opts;
  const warnings: string[] = [];

  const COLS = RPG_COLS;
  const ROWS = RPG_ROWS;

  // The same rows the page previews (external audit SB-07).
  const rows = rpgRows(directionMap, animations, (id) => frameDataUrls.has(id));

  // A sheet with no direction drawn would be a blank PNG: say so and
  // download nothing (external audit SB-02). The page keeps Download off in
  // that case too.
  if (!rows.some((r) => r !== null)) {
    warnings.push('No direction is set to a checked animation, so no sheet was downloaded.');
    return { warnings };
  }

  const canvas = document.createElement('canvas');
  canvas.width = rpgFrameWidth * COLS;
  canvas.height = rpgFrameHeight * ROWS;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;

  for (let row = 0; row < ROWS; row++) {
    const r = rows[row];
    if (!r) continue; // an empty row, on purpose
    const anim = animations.find((a) => a.id === r.animId)!;
    const withImage = anim.frames.filter((f) => frameDataUrls.has(f.id)).length;
    const cut = rpgCutNote(anim.name, withImage);
    if (cut) warnings.push(cut);
    const frames = r.frameIds.map((id) => anim.frames.find((f) => f.id === id)!);
    const canvases = await loadFrameCanvases(frames, frameDataUrls, rpgFrameWidth, rpgFrameHeight, snapTo(opts));
    for (let col = 0; col < COLS; col++) {
      ctx.drawImage(canvases[col], col * rpgFrameWidth, row * rpgFrameHeight);
    }
  }

  const filename = `$${sheetFileBase(sheetName)}.png`;
  const blob = await pngOf(canvas, opts);
  await deliver([{ name: filename, data: blob, frameIds: rows.flatMap((r) => (r ? r.frameIds : [])) }], 'spritebrew_export_rpgmaker.zip', opts);

  return { warnings };
}

// ─── Godot SpriteFrames (.tres) ───

/** A frame's SpriteFrames duration, a multiple of the animation's speed
 *  (its fps): 300 ms at 10 fps is 3.0. A group that plays its fps has no
 *  own durations and keeps 1.0, as it always has (ED-12). */
function godotDuration(ms: number | undefined, fps: number): string {
  if (ms === undefined) return '1.0';
  const rel = Math.round(((ms * fps) / 1000) * 1e6) / 1e6;
  return Number.isFinite(rel) && rel > 0 ? godotFloat(rel) : '1.0';
}

/** A canvas holding `px` exactly (it is opaque, so nothing is premultiplied). */
function canvasOfPixels(px: Pixels): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = px.width;
  c.height = px.height;
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(px.data), px.width, px.height), 0, 0);
  return c;
}

/** Godot 4: the sheet, its SpriteFrames and the starter scene; with the
 *  variants as a palette swap, the swap's three files too. Its warnings are
 *  for the page to show. */
export async function exportGodot(opts: ExportOptions): Promise<{ warnings: string[] }> {
  const { animations, frameDataUrls, padding, powerOfTwo, includeMetadata, sheetName, snakeCaseNames } = opts;
  const fw = wholePx(opts.resizeWidth ?? opts.frameWidth);
  const fh = wholePx(opts.resizeHeight ?? opts.frameHeight);

  // Build combined sheet
  const allCanvases: HTMLCanvasElement[] = [];
  const animMeta: { name: string; startIdx: number; count: number; fps: number; loop: boolean; durations: number[] | null }[] = [];
  // SpriteFrames animation names must be unique; snake_case where asked (G1).
  const isEmpty = (i: number) => animations[i].frames.length === 0;
  const names = snakeCaseNames ? snakeLabels(animations.map((a) => a.name), isEmpty) : exportNames(animations.map((a) => a.name), isEmpty).map((n) => n.label);

  for (const [animIdx, anim] of animations.entries()) {
    if (anim.frames.length === 0) continue;
    const canvases = await loadFrameCanvases(anim.frames, frameDataUrls, fw, fh, snapTo(opts));
    animMeta.push({ name: names[animIdx], startIdx: allCanvases.length, count: canvases.length, fps: anim.fps, loop: anim.loop !== false, durations: exportDurations(anim, frameDataUrls) });
    allCanvases.push(...canvases);
  }

  if (allCanvases.length === 0) return { warnings: [] };

  const columns = optimalColumns(allCanvases.length);
  const sheet = assembleGridSheet(allCanvases, columns, padding, powerOfTwo);

  // The scene loads res://<this>.tres, so it must never be empty (M2).
  const fileStem = sheetFileBase(sheetName);
  const pngFilename = `${fileStem}.png`;
  const tresFilename = `${fileStem}.tres`;
  const sceneFilename = `${fileStem}.tscn`;

  // The variants as a palette swap, only with the starter scene that uses
  // it: the index sheet from this sheet as drawn, so its layout is the same.
  const warnings: string[] = [];
  const swapFiles: ExportFile[] = [];
  let swapScene: StarterSceneInput['swap'];
  // The palettes texture is the variants' colors, the person's own: no AI
  // mark, as the palette files. The index sheet is the art in another form.
  let swapPalettes: string | null = null;
  if (includeMetadata && opts.paletteSwap && opts.paletteSwap.variants.length > 0) {
    const sheetPx = sheet.getContext('2d')!.getImageData(0, 0, sheet.width, sheet.height).data;
    const swap = paletteSwap({ width: sheet.width, height: sheet.height, data: sheetPx }, opts.paletteSwap.palette, opts.paletteSwap.variants);
    if (swap) {
      const names = swapFileNames(fileStem);
      swapFiles.push(
        { name: names.indexed, data: await canvasToBlob(canvasOfPixels(swap.indexed)) },
        { name: names.palettes, data: await canvasToBlob(canvasOfPixels(swap.palettes)) },
        { name: names.shader, data: PALETTE_SWAP_SHADER },
      );
      swapScene = { shaderFile: names.shader, indexedFile: names.indexed, palettesFile: names.palettes, bands: swap.bands, rowNames: rowNames(opts.paletteSwap.variants) };
      swapPalettes = names.palettes;
    } else {
      warnings.push(SWAP_WORDS.tooMany(sheetColorCount({ width: sheet.width, height: sheet.height, data: sheetPx })));
    }
  }

  // Build .tres
  const animEntries = animMeta.map((am) => {
    const frameEntries: string[] = [];
    for (let i = 0; i < am.count; i++) {
      const globalIdx = am.startIdx + i;
      const col = globalIdx % columns;
      const row = Math.floor(globalIdx / columns);
      const x = col * (fw + padding);
      const y = row * (fh + padding);
      frameEntries.push(
        `{
      "duration": ${godotDuration(am.durations?.[i], am.fps)},
      "texture": SubResource("atlas_${globalIdx}")
    }`
      );
      // We'll need to define atlas sub-resources
      void x; void y;
    }

    return `{
    "frames": [${frameEntries.join(', ')}],
    "loop": ${am.loop},
    "name": "${godotString(am.name)}",
    "speed": ${godotFloat(am.fps)}
  }`;
  });

  // Build atlas sub-resources
  const subResources: string[] = [];
  for (let i = 0; i < allCanvases.length; i++) {
    const col = i % columns;
    const row = Math.floor(i / columns);
    const x = col * (fw + padding);
    const y = row * (fh + padding);
    subResources.push(
      `[sub_resource type="AtlasTexture" id="atlas_${i}"]
atlas = ExtResource("1")
region = Rect2(${x}, ${y}, ${fw}, ${fh})`
    );
  }

  const tres = `[gd_resource type="SpriteFrames" load_steps=${allCanvases.length + 2} format=3]

[ext_resource type="Texture2D" path="res://${pngFilename}" id="1"]

${subResources.join('\n\n')}

[resource]
animations = [${animEntries.join(', ')}]
`;

  const pngBlob = await pngOf(sheet, opts);

  const files: ExportFile[] = [{ name: pngFilename, data: pngBlob }];
  const normalFiles = await normalSheetFile(opts, warnings, sheet, allCanvases, columns, fw, fh, fileStem);
  files.push(...normalFiles);
  if (includeMetadata) {
    // With a normal map, one scene, not two: the starter scene itself gets
    // the shader and the normal sheet (DESIGN room 2026-12-29-014 part 1).
    const normal = normalFiles.length > 0 ? { shaderFile: GODOT_NORMAL_SHADER_FILE, sheetFile: normalFiles[0].name } : undefined;
    // With the palette swap too, one shader does both (HQ 2026-12-29-252):
    // the swap's colors, and NORMAL_MAP from the normal sheet at the same UV.
    if (normal && swapScene) {
      const at = swapFiles.findIndex((f) => f.data === PALETTE_SWAP_SHADER);
      swapFiles[at] = { name: GODOT_LIT_SWAP_SHADER_FILE, data: litSwapShader(PALETTE_SWAP_SHADER) };
      swapScene = { ...swapScene, shaderFile: GODOT_LIT_SWAP_SHADER_FILE };
    }
    files.push(
      { name: tresFilename, data: tres },
      // The starter scene: nearest filtering and a bottom pivot (G2, G3).
      { name: sceneFilename, data: godotStarterScene({ tresFile: tresFilename, nodeName: fileStem, animation: animMeta[0]?.name ?? null, animations: animMeta.map((am) => am.name), frameWidth: fw, frameHeight: fh, swap: swapScene, normal }) },
      ...swapFiles,
    );
    if (normal && !swapScene) files.push({ name: GODOT_NORMAL_SHADER_FILE, data: GODOT_NORMAL_SHADER });
  }
  await deliver(files, 'spritebrew_export_godot.zip', opts, false, new Set(swapPalettes ? [swapPalettes] : []));
  return { warnings };
}

// ─── Raw Individual Frames ───

export async function exportRawFrames(opts: ExportOptions & { includeManifest: boolean }): Promise<{ warnings: string[] }> {
  const { animations, frameDataUrls, includeManifest } = opts;
  const fw = wholePx(opts.resizeWidth ?? opts.frameWidth);
  const fh = wholePx(opts.resizeHeight ?? opts.frameHeight);

  const files: ExportFile[] = [];
  const manifestAnimations: unknown[] = [];
  const names = exportNames(animations.map((a) => a.name), (i) => animations[i].frames.length === 0);

  // With a normal map, every frame first, for one slope across the export.
  // Without one, one animation at a time as before (REV-NM2-L1).
  const load = (anim: SpriteAnimation) => loadFrameCanvases(anim.frames, frameDataUrls, fw, fh, snapTo(opts));
  const warnings: string[] = [];
  const choice = opts.normalMap;
  const loaded = new Map<number, HTMLCanvasElement[]>();
  let slope: number | null = null;
  if (choice) {
    for (const [animIdx, anim] of animations.entries()) if (anim.frames.length > 0) loaded.set(animIdx, await load(anim));
    const all = [...loaded.values()].flat();
    slope = await normalOrNone(warnings, async () => exportSlope(all));
  }
  // All the normal maps or none, so the line is true.
  let normals: ExportFile[] | null = choice && slope !== null ? [] : null;

  for (const [animIdx, anim] of animations.entries()) {
    if (anim.frames.length === 0) continue;
    const canvases = loaded.get(animIdx) ?? (await load(anim));
    loaded.delete(animIdx);
    // loadFrameCanvases skips a frame with no image, so the canvases follow
    // the frames that have one.
    const drawn = anim.frames.filter((f) => frameDataUrls.has(f.id));
    const animName = names[animIdx].file;
    const frameFiles: string[] = [];

    for (let i = 0; i < canvases.length; i++) {
      const filename = `${animName}_${String(i).padStart(2, '0')}.png`;
      const blob = await pngOf(canvases[i], opts);
      files.push({ name: filename, data: blob, frameIds: [drawn[i].id] });
      frameFiles.push(filename);
      if (choice && slope !== null && normals) {
        const c = canvases[i], s = slope;
        const made = await normalOrNone(warnings, async () => {
          const normal = await normalCanvas(c, [{ x: 0, y: 0, w: c.width, h: c.height }], s, choice);
          return { name: normalFrameName(animName, i), data: await canvasToBlob(normal), frameIds: [drawn[i].id] };
        });
        if (made) normals.push(made);
        else normals = null;
      }
    }

    // ED-12: a group with its own timing lists each frame's duration in
    // ms; any other group's entry stays as it always was.
    const own = exportDurations(anim, frameDataUrls);
    manifestAnimations.push({
      name: names[animIdx].label,
      type: anim.type,
      fps: anim.fps,
      loop: anim.loop,
      frameCount: canvases.length,
      files: frameFiles,
      ...(own ? { durationsMs: own } : {}),
    });
  }

  if (normals) files.push(...normals);
  if (files.length === 0) return { warnings };

  if (includeManifest) {
    const manifest = JSON.stringify(
      {
        generator: 'SpriteBrew',
        version: '1.0',
        frameSize: { width: fw, height: fh },
        animations: manifestAnimations,
      },
      null,
      2
    );
    files.push({ name: 'manifest.json', data: manifest });
  }

  await deliver(files, 'spritebrew_export_raw_frames.zip', opts, true);
  return { warnings };
}
