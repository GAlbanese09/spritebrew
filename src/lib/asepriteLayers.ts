/**
 * Layers L4, the file part (HQ 2026-12-23-061; build/layers-plan.md;
 * specs/layers-l3-l4-words.md part 2, draft 2): an Aseprite file's layers
 * in the editor's shape, and the editor's layers as an Aseprite document.
 * Pure: the reader (src/lib/asepriteReader.ts, with `layers`) gives the
 * sprite, the writer (src/lib/asepriteWriter.ts, encodeAsepriteLayers)
 * takes the document. Tested in node by scripts/aseprite-layers-test.mjs.
 *
 * Opening (2.1):
 * - Every normal layer comes in, bottom to top, hidden and reference layers
 *   included, with its visibility and lock. Groups are not kept: a layer
 *   inside one is named "Group / Layer", nested groups give
 *   "Outer / Inner / Layer", cut to 64 characters, and a group's eye, lock
 *   and reference flag pass to the layers in it.
 * - SpriteBrew's marks, the text of the layer's User Data chunk, bring a
 *   role back: `spritebrew:generated` (the first such layer only) and
 *   `spritebrew:equipment`. An equipment layer comes back as one drawing and
 *   an offset per frame when every frame has a cel holding the same image,
 *   no larger than the canvas; frame 1's place is the starting place. Any
 *   other equipment layer opens as art, with a line; one that Aseprite
 *   flags as reference opens as a reference layer, with a line.
 * - Cels are copied onto canvas-sized cels at full opacity, by layer order:
 *   blend modes, layer and cel opacity and cel z-index are not drawn, and
 *   the pixels are not changed; the notice names the layers each touches
 *   (z-index: AUDIT 2026-12-23-095, M1). Linked cels, and cels of one image at one
 *   place, share one buffer (the editor never changes a cel in place).
 * - Before any cel is made, the layers must fit the editor's memory
 *   (editorLayers.layersFit), or the file is refused with DESIGN's line.
 *
 * Saving (2.2): every layer, bottom to top, with its name, visibility, lock
 * and reference flag; Generated and equipment layers carry their mark; an
 * equipment layer is its drawing placed at each frame's offset. The
 * document is always full color (RGBA): the layered download writes no
 * indexed file in L4 (HQ 2026-12-23-098, AUDIT L2). What a file had that
 * the save does not keep (blend and opacity, cels' own order, groups, the
 * Background flag, Indexed color mode, slices) is named before saving by
 * downloadLines (HQ -098: AUDIT 2026-12-23-095, M1 and L1).
 */

import type { AseReadCel, AseReadTag, AseSprite } from './asepriteReader';
import { NOTE_KINDS, type AseNoteKind } from './asepriteWords';
import type { AseLayeredDocument, AseTag, AseWriteLayer } from './asepriteWriter';
import { listNames } from './asepriteImport';
import { ASE_LAYERS_WORDS } from './asepriteWords';
import { cleanLayerName, cutName, layersFit, offsetOf, type EditorLayer } from './editorLayers';
import type { SpriteLayerRole } from './spriteProject';

/** SpriteBrew's marks, in a layer's User Data text (DESIGN 2.2). */
export const EQUIPMENT_USER_DATA = 'spritebrew:equipment';
export const GENERATED_USER_DATA = 'spritebrew:generated';

/** One layer as the file opens it. */
export interface OpenedLayer {
  name: string;
  visible: boolean;
  locked: boolean;
  role: SpriteLayerRole;
  /** Equipment: the drawing (canvas-sized, never changed) and its offset on
   *  each frame, by frame index. */
  equipment?: { drawing: Uint8ClampedArray; offsets: { x: number; y: number }[] };
  /** The file had it at another blend mode or below full opacity, which the
   *  editor draws, and the download saves, as Normal at full opacity. */
  asNormal: boolean;
  /** It sat in a group, which the download saves as a plain layer. */
  inGroup: boolean;
  /** Some of its cels had their own z-index, which the editor draws, and the
   *  download saves, in layer order (AUDIT M1). */
  reordered: boolean;
  /** It was Aseprite's Background layer; the download saves a normal one. */
  background: boolean;
}

export interface OpenedSprite {
  width: number;
  height: number;
  layers: OpenedLayer[];
  /** Each frame's duration and its cels, one per layer, bottom to top. */
  frames: { durationMs: number; cels: Uint8ClampedArray[] }[];
  tags: AseReadTag[];
  /** What the file had that the download does not keep (AUDIT L1, R2-L1). */
  fromFile: FromFile;
  /** The file's own palette's colors ('#rrggbb', each once), for the
   *  editor's palette panel; absent when the file had none. */
  palette?: string[];
  /** The file's palette entry by entry as read, which the download writes
   *  back (HQ 2026-12-24-009; AUDIT p2 L2). */
  paletteEntries?: [number, number, number, number][];
  /** The open notice: its title and the lines that apply. */
  notice: { title: string; lines: string[] };
}

/** What a file had that the layered download does not keep. */
export interface FromFile {
  indexed: boolean;
  grayscale: boolean;
  slices: boolean;
  /** The pixel ratio, when not 1:1. */
  pixelRatio: [number, number] | null;
  /** Where the file holds User Data other than SpriteBrew's marks and tag
   *  colors; empty when nowhere. */
  notes: AseNoteKind[];
}

export type OpenLayersResult = { ok: true; sprite: OpenedSprite } | { ok: false; reason: 'too-many-layers' | 'no-cels'; message: string };

/** Up to `max` names, then "and N more" (DESIGN draft 3, for the tags). */
function firstNames(names: string[], max: number): string {
  const shown = names.slice(0, max).map((n) => n.trim() || 'Untitled');
  const more = names.length - shown.length;
  return more > 0 ? `${shown.join(', ')} and ${more} more` : shown.join(', ');
}

const sameImage = (a: AseReadCel, b: AseReadCel) => {
  if (a.source === b.source) return true;
  if (a.w !== b.w || a.h !== b.h || a.image.length !== b.image.length) return false;
  for (let i = 0; i < a.image.length; i++) if (a.image[i] !== b.image[i]) return false;
  return true;
};

/** A cel image laid on a clear W x H cel at (x, y), clipped to the canvas,
 *  at full opacity; a clear pixel stays all zero. */
function placeOnCanvas(cel: { x: number; y: number; w: number; h: number; image: Uint8ClampedArray }, W: number, H: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(W * H * 4);
  const x0 = Math.max(0, cel.x), y0 = Math.max(0, cel.y);
  const x1 = Math.min(W, cel.x + cel.w), y1 = Math.min(H, cel.y + cel.h);
  for (let y = y0; y < y1; y++) {
    let si = ((y - cel.y) * cel.w + (x0 - cel.x)) * 4;
    let di = (y * W + x0) * 4;
    for (let x = x0; x < x1; x++, si += 4, di += 4) {
      const a = cel.image[si + 3];
      if (a === 0) continue;
      out[di] = cel.image[si]; out[di + 1] = cel.image[si + 1]; out[di + 2] = cel.image[si + 2]; out[di + 3] = a;
    }
  }
  return out;
}

/**
 * The editor's shape of a sprite read with `layers`. `fileName` names the
 * file in the notice's title. Refused when the sprite was read without
 * `layers`, or when its layers do not fit the editor's memory.
 */
export function openAsepriteLayers(s: AseSprite, fileName: string): OpenLayersResult {
  const { width: W, height: H } = s;
  const all = s.layers;
  const frameCels = s.cels;
  if (!frameCels || frameCels.length !== s.frames.length) return { ok: false, reason: 'no-cels', message: ASE_LAYERS_WORDS.readFailed };

  // Each layer's groups, top first; flags pass down from them.
  const chain = (i: number): number[] => {
    const up: number[] = [];
    for (let p = all[i].parent; p >= 0 && up.length <= all.length; p = all[p].parent) up.unshift(p);
    return up;
  };
  const picked = all.map((l, i) => ({ l, i })).filter(({ l }) => l.kind === 'normal');
  if (!layersFit(W, H, s.frames.length, Math.max(1, picked.length))) {
    return { ok: false, reason: 'too-many-layers', message: ASE_LAYERS_WORDS.tooManyLayers };
  }

  const groupsSeen: string[] = [];
  const groupName = (g: number) => chain(g).concat(g).map((k) => all[k].name.trim() || 'Group').join(' / ');
  all.forEach((l, i) => { if (l.kind === 'group') groupsSeen.push(cutName(groupName(i), 64)); });

  const blendNames: string[] = [];
  const opacityNames: string[] = [];
  const orderNames: string[] = [];
  const perLayerLines: string[] = [];
  let generatedTaken = false;
  const layers: OpenedLayer[] = [];
  const layerCels: Uint8ClampedArray[][] = s.frames.map(() => []);

  picked.forEach(({ l, i }, k) => {
    const ups = chain(i);
    const own = l.name.trim() || `Layer ${k + 1}`;
    const name = cleanLayerName(ups.map((g) => all[g].name.trim() || 'Group').concat(own).join(' / ')) ?? `Layer ${k + 1}`;
    const reference = l.reference || ups.some((g) => all[g].reference);
    const cels = frameCels.map((row) => row[i] ?? null);
    const blended = l.blend !== 0 || ups.some((g) => all[g].blend !== 0);
    const faded = l.opacity < 255 || ups.some((g) => all[g].opacity < 255) || cels.some((c) => c !== null && c.opacity < 255);
    const reordered = cels.some((c) => c !== null && c.z !== 0);
    if (blended) blendNames.push(name);
    if (faded) opacityNames.push(name);
    if (reordered) orderNames.push(name);

    let role: SpriteLayerRole = reference ? 'reference' : 'art';
    let equipment: OpenedLayer['equipment'];
    if (l.userData === EQUIPMENT_USER_DATA) {
      if (reference) {
        perLayerLines.push(ASE_LAYERS_WORDS.equipmentAsReference(name));
      } else {
        equipment = rebuildEquipment(cels, W, H) ?? undefined;
        if (equipment) role = 'equipment';
        else perLayerLines.push(ASE_LAYERS_WORDS.equipmentChanged(name));
      }
    } else if (l.userData === GENERATED_USER_DATA && !reference && !generatedTaken) {
      role = 'generated';
      generatedTaken = true;
    }

    // The cels: one buffer per image and place.
    const made = new Map<string, Uint8ClampedArray>();
    let blank: Uint8ClampedArray | null = null;
    cels.forEach((c, fi) => {
      if (!c) { blank ??= new Uint8ClampedArray(W * H * 4); layerCels[fi].push(blank); return; }
      const key = `${c.source}:${c.x},${c.y}`;
      let px = made.get(key);
      if (!px) { px = placeOnCanvas(c, W, H); made.set(key, px); }
      layerCels[fi].push(px);
    });

    layers.push({ name, visible: l.visible, locked: !l.editable, role, ...(equipment ? { equipment } : {}), asNormal: blended || faded, inGroup: ups.length > 0, reordered, background: l.background });
  });

  // A file of groups only still opens, on one clear layer.
  if (layers.length === 0) {
    layers.push({ name: 'Layer 1', visible: true, locked: false, role: 'art', asNormal: false, inGroup: false, reordered: false, background: false });
    const blank = new Uint8ClampedArray(W * H * 4);
    layerCels.forEach((row) => row.push(blank));
  }

  const badTags = s.notes.find((n) => n.code === 'tags-left-out')?.names ?? [];
  // A tag name past the document's 256 is cut, as layer names are, so the
  // file still opens (AUDIT p2 L1).
  const tags = s.tags.map((t) => ({ ...t, name: cutName(t.name, 256) }));
  const lines: string[] = [];
  if (blendNames.length) lines.push(ASE_LAYERS_WORDS.blend(listNames(blendNames)));
  if (opacityNames.length) lines.push(ASE_LAYERS_WORDS.opacity(listNames(opacityNames)));
  if (orderNames.length) lines.push(ASE_LAYERS_WORDS.reordered(listNames(orderNames)));
  if (groupsSeen.length) lines.push(ASE_LAYERS_WORDS.groups(listNames(groupsSeen)));
  if (badTags.length) lines.push(ASE_LAYERS_WORDS.tags(listNames(badTags)));
  // The tags ride along, unseen (HQ 2026-12-23-069): up to three named.
  if (tags.length) lines.push(ASE_LAYERS_WORDS.tagsKept(firstNames(tags.map((t) => t.name), 3)));
  lines.push(...perLayerLines);

  return {
    ok: true,
    sprite: {
      width: W,
      height: H,
      layers,
      frames: s.frames.map((f, fi) => ({ durationMs: f.durationMs, cels: layerCels[fi] })),
      tags,
      fromFile: { indexed: s.colorDepth === 8, grayscale: s.colorDepth === 16, slices: (s.slices ?? 0) > 0, pixelRatio: s.pixelRatio ?? null, notes: s.userDataNotes ? [...s.userDataNotes] : [] },
      ...(s.palette && s.palette.length > 0 ? { palette: [...s.palette] } : {}),
      ...(s.paletteEntries && s.paletteEntries.length > 0 ? { paletteEntries: s.paletteEntries.map((e) => [...e] as [number, number, number, number]) } : {}),
      notice: { title: ASE_LAYERS_WORDS.opened(fileName, layers.length), lines },
    },
  };
}

/**
 * An equipment layer's drawing and offsets from its cels, or null: every
 * frame must have a cel, all holding the same image, no wider or taller
 * than the canvas. The drawing holds the image at frame 1's place, moved
 * inside the canvas when that place reaches past it, and each frame's
 * offset is its cel's place from there.
 */
export function rebuildEquipment(cels: readonly (AseReadCel | null)[], W: number, H: number): { drawing: Uint8ClampedArray; offsets: { x: number; y: number }[] } | null {
  if (cels.length === 0) return null;
  // A layer with no cel at all is a clear drawing.
  if (cels.every((c) => c === null)) return { drawing: new Uint8ClampedArray(W * H * 4), offsets: cels.map(() => ({ x: 0, y: 0 })) };
  const first = cels[0];
  if (!first || cels.some((c) => c === null || !sameImage(first, c))) return null;
  if (first.w > W || first.h > H) return null;
  const px = Math.min(Math.max(first.x, 0), W - first.w);
  const py = Math.min(Math.max(first.y, 0), H - first.h);
  return {
    drawing: placeOnCanvas({ ...first, x: px, y: py }, W, H),
    offsets: cels.map((c) => ({ x: (c as AseReadCel).x - px, y: (c as AseReadCel).y - py })),
  };
}

/** The Worker's answer for the editor's open (asepriteImport.worker.ts):
 *  plain data, the notice's lines without the title (the page names the
 *  file), and each buffer once in the transfer list. */
export function layersAnswer(o: OpenedSprite): { message: Record<string, unknown>; transfer: ArrayBuffer[] } {
  const buffers = new Set<ArrayBuffer>();
  const own = (a: Uint8ClampedArray) => { buffers.add(a.buffer as ArrayBuffer); return a; };
  return {
    message: {
      ok: true,
      kind: 'layers',
      width: o.width,
      height: o.height,
      layers: o.layers.map((l) => ({
        name: l.name, visible: l.visible, locked: l.locked, role: l.role, asNormal: l.asNormal, inGroup: l.inGroup, reordered: l.reordered, background: l.background,
        ...(l.equipment ? { drawing: own(l.equipment.drawing), offsets: l.equipment.offsets } : {}),
      })),
      durations: o.frames.map((f) => f.durationMs),
      cels: o.frames.map((f) => f.cels.map(own)),
      tags: o.tags,
      fromFile: o.fromFile,
      ...(o.palette ? { palette: o.palette } : {}),
      ...(o.paletteEntries ? { paletteEntries: o.paletteEntries } : {}),
      lines: o.notice.lines,
    },
    transfer: [...buffers],
  };
}

/** What the editor hands the download: its layers and frames, as the store
 *  holds them, and the tags it carries. */
export interface LayeredSave {
  width: number;
  height: number;
  layers: readonly Pick<EditorLayer, 'name' | 'visible' | 'locked' | 'role' | 'equipment'>[];
  frames: readonly { id: string; durationMs: number; cels: readonly Uint8ClampedArray[] }[];
  tags?: readonly AseTag[];
  /** The opened file's own palette, entry by entry, written back (HQ
   *  2026-12-24-009). */
  palette?: readonly (readonly [number, number, number, number])[];
}

/** The writer's document for the editor's layers (2.2), in full color. */
export function asepriteLayersDocument(save: LayeredSave): AseLayeredDocument {
  const layers: AseWriteLayer[] = save.layers.map((l, li) => {
    const base = { name: l.name, visible: l.visible, editable: !l.locked, reference: l.role === 'reference' };
    if (l.role === 'equipment' && l.equipment) {
      const eq = l.equipment;
      return { ...base, userData: EQUIPMENT_USER_DATA, placed: { drawing: eq.drawing, offsets: save.frames.map((f) => offsetOf(eq, f.id)) } };
    }
    return { ...base, ...(l.role === 'generated' ? { userData: GENERATED_USER_DATA } : {}), cels: save.frames.map((f) => f.cels[li] ?? null) };
  });
  return {
    width: save.width,
    height: save.height,
    durations: save.frames.map((f) => f.durationMs),
    layers,
    tags: (save.tags ?? []).map((t) => ({ ...t })),
    ...(save.palette && save.palette.length > 0 ? { palette: save.palette } : {}),
  };
}

/** The download's lines under "Keeps your layers, tags and frame timing."
 *  (DESIGN draft 3; HQ 2026-12-23-098; AUDIT 2026-12-23-095 M1 and L1):
 *  for layers opened at another blend mode or opacity, with cels in their
 *  own order, or from a group, while they are still there; then one line
 *  for what the save leaves out, naming only what this file had. */
export function downloadLines(
  layers: readonly { name: string; asNormal?: boolean; inGroup?: boolean; reordered?: boolean; background?: boolean }[],
  fromFile: Partial<FromFile> = {},
): { lines: string[]; notKept: string[] } {
  const lines: string[] = [];
  const named = (pick: (l: (typeof layers)[number]) => boolean | undefined) => layers.filter(pick).map((l) => l.name);
  const normal = named((l) => l.asNormal), order = named((l) => l.reordered), grouped = named((l) => l.inGroup), bg = named((l) => l.background);
  if (normal.length) lines.push(ASE_LAYERS_WORDS.savedAsNormal(listNames(normal)));
  if (order.length) lines.push(ASE_LAYERS_WORDS.savedInLayerOrder(listNames(order)));
  if (grouped.length) lines.push(ASE_LAYERS_WORDS.savedFlat(listNames(grouped)));
  // The short list, in DESIGN's order (2026-12-24-027 item 2). The file's
  // own palette is written back, so it is never named (HQ 2026-12-24-032).
  const notKept: string[] = [];
  if (bg.length) notKept.push(ASE_LAYERS_WORDS.notKeptBackground(listNames(bg.map((n) => `"${n}"`))));
  if (fromFile.indexed) notKept.push(ASE_LAYERS_WORDS.notKeptIndexed);
  if (fromFile.grayscale) notKept.push(ASE_LAYERS_WORDS.notKeptGrayscale);
  if (fromFile.pixelRatio) notKept.push(ASE_LAYERS_WORDS.notKeptPixelRatio(fromFile.pixelRatio[0], fromFile.pixelRatio[1]));
  if (fromFile.slices) notKept.push(ASE_LAYERS_WORDS.notKeptSlices);
  const kinds = NOTE_KINDS.filter((k): k is Exclude<AseNoteKind, 'tags'> => k !== 'tags' && !!fromFile.notes?.includes(k));
  if (kinds.length) notKept.push(ASE_LAYERS_WORDS.notKeptNotes(kinds));
  if (fromFile.notes?.includes('tags')) notKept.push(ASE_LAYERS_WORDS.notKeptTagNotes);
  return { lines, notKept };
}
