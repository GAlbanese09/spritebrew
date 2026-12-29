/**
 * Layers L4, part 2 (HQ 2026-12-23-061, -069; DESIGN specs/layers-l3-l4-
 * words.md 2.1): an .aseprite file, opened with its layers by the Worker
 * (asepriteImportClient.readAsepriteLayersInWorker), as the editor's
 * document: a v2 project plus its cels, for editorStore.loadProject, the
 * same way a layered draft opens. Pure, so node tests can check it.
 *
 * - Each layer gets a fresh id; its role, visibility and lock come in; an
 *   equipment layer carries its drawing and each frame's offset.
 * - The layer drawn on first is the topmost shown, unlocked layer that is
 *   not a reference layer, else the top one.
 * - The file's tags and what it had for the download (its own palette,
 *   what a save drops, each layer's marks) ride on the document.
 * - The editor's palette panel starts with the file's own palette, else
 *   the first 16 colors of the frame showing, as other images open.
 */

import type { OpenedSprite } from './asepriteLayers';
import { compositeCels, cutName, newLayerId } from './editorLayers';
import { newFrameId } from './editorFrames';
import {
  ACTIVE_FRAME_MEMORY_KEY,
  SPRITE_PROJECT_SCHEMA,
  SPRITE_PROJECT_SCHEMA_VERSION_LAYERS,
  type SpriteAsepriteFileV2,
  type SpriteProjectV2,
} from './spriteProject';

export interface OpenedProject {
  envelope: SpriteProjectV2;
  /** The cel drawn on first. */
  bytes: Uint8ClampedArray;
  /** Every cel, frame by frame, layer by layer, then each equipment
   *  layer's drawing: loadProject's `allFrames`. */
  frames: Uint8ClampedArray[];
}

const hex = (r: number, g: number, b: number) => `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;

/** The first `max` opaque colors of a picture, in reading order. */
function firstColors(px: Uint8ClampedArray, max: number): string[] {
  const seen = new Set<string>();
  for (let i = 0; i < px.length && seen.size < max; i += 4) {
    if (px[i + 3] === 0) continue;
    seen.add(hex(px[i], px[i + 1], px[i + 2]));
  }
  return [...seen];
}

/** The name for the project: the file's, without ".aseprite" or ".ase". */
export function projectNameFor(fileName: string): string {
  const base = fileName.replace(/\.(aseprite|ase)$/i, '').trim();
  // Cut by whole characters, never through an emoji (AUDIT p2 L4).
  return cutName(base || 'Aseprite file', 100);
}

/**
 * The document and cels for `opened`. `ids` makes the layer and frame ids
 * (tests pass their own); `now` stamps the document.
 */
export function openedProject(
  opened: OpenedSprite,
  fileName: string,
  ids: { layer: () => string; frame: () => string } = { layer: newLayerId, frame: newFrameId },
  now: number = Date.now(),
): OpenedProject {
  const { width: W, height: H } = opened;
  const layerIds = opened.layers.map(() => ids.layer());
  const frameIds = opened.frames.map(() => ids.frame());
  // The layer drawn on first: the topmost shown, unlocked, non-reference.
  let active = -1;
  for (let k = opened.layers.length - 1; k >= 0; k--) {
    const l = opened.layers[k];
    if (l.visible && !l.locked && l.role !== 'reference') { active = k; break; }
  }
  if (active < 0) active = opened.layers.length - 1;

  const layers = opened.layers.map((l, k) => ({
    id: layerIds[k], name: l.name, visible: l.visible, locked: l.locked, role: l.role,
    ...(l.role === 'equipment' && l.equipment ? { drawing: { kind: 'memory' as const, key: `drawing:${layerIds[k]}` } } : {}),
  }));
  const frames = opened.frames.map((f, i) => {
    const cels = opened.layers.map((l, k) => {
      const o = l.role === 'equipment' && l.equipment ? l.equipment.offsets[i] : null;
      return {
        layerId: layerIds[k],
        pixelRef: { kind: 'memory' as const, key: i === 0 && k === active ? ACTIVE_FRAME_MEMORY_KEY : `cel:${frameIds[i]}@${layerIds[k]}` },
        ...(o && (o.x !== 0 || o.y !== 0) ? { offset: { x: o.x, y: o.y } } : {}),
      };
    });
    return { id: frameIds[i], index: i, durationMs: f.durationMs, pixelRef: cels[0].pixelRef, cels };
  });

  const marks: SpriteAsepriteFileV2['layers'] = {};
  opened.layers.forEach((l, k) => {
    const m = { ...(l.asNormal ? { asNormal: true } : {}), ...(l.inGroup ? { inGroup: true } : {}), ...(l.reordered ? { reordered: true } : {}), ...(l.background ? { background: true } : {}) };
    if (Object.keys(m).length > 0) marks[layerIds[k]] = m;
  });
  const shown = compositeCels(opened.frames[0].cels, opened.layers.map((l, k) => ({ id: layerIds[k], name: l.name, visible: l.visible, locked: l.locked, role: l.role })), W, H);
  const palette = opened.palette && opened.palette.length > 0 ? opened.palette.slice(0, 256) : firstColors(shown, 16);

  const envelope: SpriteProjectV2 = {
    schema: SPRITE_PROJECT_SCHEMA,
    schemaVersion: SPRITE_PROJECT_SCHEMA_VERSION_LAYERS,
    name: projectNameFor(fileName),
    createdAt: now,
    updatedAt: now,
    canvas: { width: W, height: H, transparent: true },
    color: { mode: 'rgba', foreground: palette[0] ?? '#000000', background: 'none', palette, recentColors: [] },
    frames,
    animation: { fps: 12, playback: 'loop' },
    source: { kind: 'aseprite' },
    layers,
    ...(opened.tags.length > 0 ? { tags: opened.tags.map((t) => ({ ...t })) } : {}),
    asepriteFile: {
      ...(opened.paletteEntries && opened.paletteEntries.length > 0 ? { palette: opened.paletteEntries.slice(0, 256).map((e) => [...e] as [number, number, number, number]) } : {}),
      fromFile: { ...opened.fromFile },
      layers: marks,
    },
  };
  const all = [
    ...opened.frames.flatMap((f) => f.cels),
    ...opened.layers.flatMap((l) => (l.role === 'equipment' && l.equipment ? [l.equipment.drawing] : [])),
  ];
  return { envelope, bytes: opened.frames[0].cels[active], frames: all };
}
