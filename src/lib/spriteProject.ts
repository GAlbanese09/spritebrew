/**
 * SpriteProjectV1 — the Pixel Editor's document model.
 *
 * Wave 1b foundation (Confluence 100466699, §3 AD #29 + §4). Introduces the
 * frame-aware DOCUMENT format that Wave 3 will persist and Wave 4's sheet-
 * import will write, WITHOUT introducing the multi-frame RUNTIME (Wave 5):
 *
 *   - Document: frames[] (frame-aware, layer-aware seam, no layers array)
 *   - Runtime:  one active buffer in editorStore (single-frame editor today)
 *
 * The document materializes via editorStore.loadProject; the runtime
 * serializes back via editorStore.toProject. Every editor open runs this
 * code path, so the model is exercised continuously rather than dead code.
 *
 * Pure module — no React, no Zustand. Safe to call from any context.
 */

import { tagsError, type SpriteTag } from './spriteTags';
import { EDITOR_MAX_DIMENSION, EDITOR_MAX_PIXELS, editorSizeRefusal } from '@/lib/editorConstants';
import { hexToRgb } from '@/lib/colorUtils';
import type { AiSource } from '@/lib/aiMark';

// ── Constants ────────────────────────────────────────────────────────────────

/** Stable identifier for the project envelope's `schema` field. */
export const SPRITE_PROJECT_SCHEMA = 'spritebrew.project' as const;

/** Current schema version. A bump here is a coordinated change with the
 *  validator + any persisted import paths. A sprite with one default layer
 *  is still written as v1, so every older reader keeps working. */
export const SPRITE_PROJECT_SCHEMA_VERSION = 1 as const;
/** Layers L1 (build/layers-plan.md; HQ 2026-12-21-031): a sprite with more
 *  than one layer, or one layer that is not the default, is written as v2.
 *  Code before v2 refuses it, so a layered draft never opens flattened. */
export const SPRITE_PROJECT_SCHEMA_VERSION_LAYERS = 2 as const;

/** Default playback rate for newly created projects. Matches the existing
 *  `frameCount` semantics in the Animate flow — 12 fps is roughly the
 *  retro-game baseline. */
const DEFAULT_FPS = 12;

// ── PixelRef — how a frame's bytes are addressed ────────────────────────────

/**
 * Reference to a frame's pixel data. Wave 1b produces only `memory` (live in
 * editorStore). Wave 3 storage persistence will use `indexeddb` or `r2`. The
 * runtime resolves via editorStore.getFramePixels(frameId) → Uint8ClampedArray.
 */
export type PixelRef =
  | { kind: 'memory'; key: string }
  | { kind: 'indexeddb'; key: string }
  | { kind: 'r2'; key: string; contentType: string };

// ── Source lineage — where the project originated ───────────────────────────

/** Identifies where this project came from. Carried for analytics + future
 *  "back to source" UX (e.g., "edited from gallery item #abc → reopen in
 *  gallery"). All fields besides `kind` are optional and informational. */
export type SpriteProjectSource =
  | { kind: 'blank' }
  /** aiMark: the file opened carried our AI mark (src/lib/aiMark.ts). */
  | { kind: 'upload'; aiMark?: AiSource }
  /** aiMark, here and below: what is known of how the AI made the picture
   *  (specs/ai-mark.md). A generation or Gallery project without one still
   *  counts as made by AI, its date and action unknown; null says the card
   *  held a picture we do not know the AI made (no mark). */
  | { kind: 'generation'; generationId?: string; promptPreview?: string; aiMark?: AiSource | null }
  | { kind: 'gallery'; galleryImageId?: string; aiMark?: AiSource | null }
  /** aiMark: the Slicer's sheet came from our site or carried our mark.
   *  editedFrames: the editor frames a person saved in the Slicer before
   *  (REV-AIM-L3). */
  | { kind: 'sheet-import'; aiMark?: AiSource; editedFrames?: string[] }
  /** Layers L4: an .aseprite file opened in the editor (DESIGN
   *  2026-12-24-027 item 5). An older site reads it as "from the editor". */
  | { kind: 'aseprite' };

// ── Frame — one cell in the animation strip ─────────────────────────────────

export interface SpriteFrameV1 {
  /** Stable opaque id. Used by getFramePixels and as React keys. */
  id: string;
  /** 0-based position in frames[]. Must match the array index (validator
   *  enforces this — it's redundant on disk but reading-friendly). */
  index: number;
  /** Optional human label. Future Wave 5 frame UI surfaces this. */
  name?: string;
  /** Per-frame duration in milliseconds. Wave 5 animation timeline uses
   *  this; today we just default 1000/fps and round-trip it. */
  durationMs: number;
  /** How to fetch this frame's bytes at materialization time. */
  pixelRef: PixelRef;
}

// ── Color state — palette + active swatches ─────────────────────────────────

export interface SpriteProjectColorV1 {
  /** Color space. Locked to 'rgba' for now; future indexed-color projects
   *  would extend this. */
  mode: 'rgba';
  /** Reusable palette swatches (user-saved + auto-extracted). Hex strings. */
  palette: string[];
  /** Most-recently-used colors (capped, FIFO). Distinct from palette so the
   *  user's saved palette isn't churned by every brush click. */
  recentColors: string[];
  /** Active foreground (paint) color. Hex. */
  foreground: string;
  /** Background fill sentinel. `'none'` means transparent (no fill); a hex
   *  string means that color fills the bg layer (not yet surfaced in UI). */
  background: string;
}

// ── Canvas + animation envelope ─────────────────────────────────────────────

export interface SpriteProjectCanvasV1 {
  width: number;
  height: number;
  /** When true, frames are RGBA with alpha respected. We always create
   *  transparent today; surfaced in the envelope for future opaque-canvas
   *  projects. */
  transparent: boolean;
}

export interface SpriteProjectAnimationV1 {
  fps: number;
  playback: 'loop' | 'once' | 'ping-pong';
}

/** Reserved for Wave 4 — sheet-import metadata (origin sheet dims, slice
 *  config, etc.). Defined so the envelope shape is stable; left undefined
 *  by Wave 1b producers. */
export interface SpriteProjectSheetImportV1 {
  /** Source sheet dimensions, pre-slice. */
  sheetWidth: number;
  sheetHeight: number;
  /** Per-frame slice rect in the original sheet. */
  frameWidth: number;
  frameHeight: number;
  columns: number;
  rows: number;
}

/** Reserved for Wave 3 — persistence metadata (last save time, server
 *  revision id, dirty-since-save flag, etc.). Defined for envelope
 *  stability; left undefined by Wave 1b producers. */
export interface SpriteProjectSaveStateV1 {
  lastSavedAt?: number;
  remoteRevisionId?: string;
  dirtySinceSave?: boolean;
}

// ── Layers (schema v2) ──────────────────────────────────────────────────────

/** What a layer is for (Layers L2): art; generated, a generation as it
 *  opened; reference, shown in the editor but never saved or exported.
 *  Equipment layers come in L3. */
export type SpriteLayerRole = 'art' | 'generated' | 'reference' | 'equipment';
export const SPRITE_LAYER_ROLES: readonly SpriteLayerRole[] = ['art', 'generated', 'reference', 'equipment'];

export interface SpriteLayerV2 {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  role: SpriteLayerRole;
  /** Layers L3: an equipment layer's one drawing (canvas-sized, its own
   *  coordinates), shown on every frame at that frame's cel offset. Only on
   *  equipment layers, and always there. */
  drawing?: PixelRef;
}

/** One layer's image in one frame. */
export interface SpriteCelV2 {
  layerId: string;
  pixelRef: PixelRef;
  /** Layers L3: where an equipment layer's drawing sits on this frame, in
   *  whole pixels (y grows downward). Only on equipment cels; 0, 0 when
   *  absent. Keyed by the frame, so the shape stays open to one drawing
   *  shared across a set's directions later (HQ 2026-12-22-033). */
  offset?: { x: number; y: number };
}

export interface SpriteFrameV2 extends SpriteFrameV1 {
  /** One cel per layer, in the layers' order. `pixelRef` above names the cel
   *  of layer 0. */
  cels: SpriteCelV2[];
}

/** The name a sprite's first layer has, and old documents open with. */
export const DEFAULT_LAYER_NAME = 'Layer 1';

// ── Top-level envelope ──────────────────────────────────────────────────────

/**
 * The full SpriteProjectV1 envelope. Every persisted/imported project on
 * disk takes this exact shape. The runtime materializes one frame's worth
 * of pixels at a time (editor is still single-frame in Wave 1b).
 *
 * Keep this stable — every additive change is forward-compatible with prior
 * v1 documents; any breaking change requires bumping schemaVersion + a
 * coordinated validator + migration story.
 */
export interface SpriteProjectV1 {
  readonly schema: typeof SPRITE_PROJECT_SCHEMA;
  readonly schemaVersion: typeof SPRITE_PROJECT_SCHEMA_VERSION;

  /** Stable server-side identifier (KV / R2). Unset for in-memory documents
   *  that haven't been saved yet. */
  projectId?: string;
  /** Optimistic-concurrency token used by Wave 3 server saves. Unset until
   *  the project has been persisted at least once. */
  revisionId?: string;

  name: string;
  createdAt: number;
  updatedAt: number;

  canvas: SpriteProjectCanvasV1;
  color: SpriteProjectColorV1;
  frames: SpriteFrameV1[];
  animation: SpriteProjectAnimationV1;

  source?: SpriteProjectSource;
  sheetImport?: SpriteProjectSheetImportV1;
  saveState?: SpriteProjectSaveStateV1;
}

/** SpriteProjectV1 with layers (schema v2): bottom to top, a cel per layer
 *  in every frame. */
export interface SpriteProjectV2 extends Omit<SpriteProjectV1, 'schemaVersion' | 'frames'> {
  readonly schemaVersion: typeof SPRITE_PROJECT_SCHEMA_VERSION_LAYERS;
  layers: SpriteLayerV2[];
  frames: SpriteFrameV2[];
  /** Layers L4 (HQ 2026-12-23-069): an opened file's tags, by frame index,
   *  kept and written back but not shown. Optional, so an older version
   *  still opens the document (it saves it without them). */
  tags?: SpriteTag[];
  /** Layers L4: what an opened .aseprite file had that its download names
   *  or writes back: its own palette, what a save drops, and each layer's
   *  marks from the open, by layer id. Optional, as tags. */
  asepriteFile?: SpriteAsepriteFileV2;
}

/** See SpriteProjectV2.asepriteFile. */
export interface SpriteAsepriteFileV2 {
  /** The file's palette entry by entry (r, g, b, a), as read. */
  palette?: [number, number, number, number][];
  fromFile: { indexed: boolean; grayscale: boolean; slices: boolean; pixelRatio: [number, number] | null; notes: ('layers' | 'cels' | 'tags' | 'sprite')[] };
  layers: Record<string, { asNormal?: boolean; inGroup?: boolean; reordered?: boolean; background?: boolean }>;
}

/** Either schema; readers take both. */
export type SpriteProject = SpriteProjectV1 | SpriteProjectV2;

/** The sprite's layers: v1 documents have one default art layer, whose id is
 *  the given fallback. */
export function projectLayers(project: SpriteProject, fallbackId = 'layer-1'): SpriteLayerV2[] {
  if (project.schemaVersion === SPRITE_PROJECT_SCHEMA_VERSION_LAYERS) return project.layers;
  return [{ id: fallbackId, name: DEFAULT_LAYER_NAME, visible: true, locked: false, role: 'art' }];
}

/** True for the one layer a v1 document stands for. */
export function isDefaultLayer(layer: Pick<SpriteLayerV2, 'name' | 'visible' | 'locked' | 'role'>): boolean {
  return layer.name === DEFAULT_LAYER_NAME && layer.visible && !layer.locked && layer.role === 'art';
}

/** The frame and layer that were showing: the cel (v2) or frame (v1) whose
 *  pixelRef is the active-memory key, else frame 0, layer 0. */
export function activeSite(project: SpriteProject): { frame: number; layer: number } {
  if (project.schemaVersion === SPRITE_PROJECT_SCHEMA_VERSION_LAYERS) {
    for (let i = 0; i < project.frames.length; i++) {
      const j = project.frames[i].cels.findIndex((c) => c.pixelRef.kind === 'memory' && c.pixelRef.key === ACTIVE_FRAME_MEMORY_KEY);
      if (j >= 0) return { frame: i, layer: j };
    }
    return { frame: 0, layer: 0 };
  }
  const i = project.frames.findIndex((f) => f.pixelRef.kind === 'memory' && f.pixelRef.key === ACTIVE_FRAME_MEMORY_KEY);
  return { frame: Math.max(0, i), layer: 0 };
}

/** Every cel's record id, frame by frame, layer by layer: a v1 document's
 *  are its frame ids (drafts keep one record per frame, as before); a v2
 *  document's are "frameId@layerId". Draft stores check records against it. */
export function celIds(project: SpriteProject): string[] {
  if (project.schemaVersion !== SPRITE_PROJECT_SCHEMA_VERSION_LAYERS) return project.frames.map((f) => f.id);
  // Layers L3: each equipment layer's drawing follows the cels, as
  // `LAYERID@drawing` (a frame id never contains '@').
  return [
    ...project.frames.flatMap((f) => f.cels.map((c) => `${f.id}@${c.layerId}`)),
    ...project.layers.filter((l) => l.role === 'equipment').map((l) => `${l.id}@drawing`),
  ];
}

// ── Helpers ─────────────────────────────────────────────────────────────────

/** crypto.randomUUID with a same-shape fallback for older runtimes. */
function newId(prefix: string): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `${prefix}-${crypto.randomUUID()}`;
    }
  } catch {
    // fall through
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Stable in-memory key for the "active runtime frame" PixelRef. Wave 1b's
 *  editorStore exposes exactly one frame; this is the key getFramePixels
 *  recognizes. */
export const ACTIVE_FRAME_MEMORY_KEY = 'active' as const;

/** Default project name — humans can rename via the (future) Save dialog. */
function defaultProjectName(): string {
  return 'Untitled project';
}

function defaultColorState(foreground = '#d4871c'): SpriteProjectColorV1 {
  return {
    mode: 'rgba',
    palette: [],
    recentColors: [],
    foreground,
    background: 'none',
  };
}

function defaultAnimationState(): SpriteProjectAnimationV1 {
  return { fps: DEFAULT_FPS, playback: 'loop' };
}

// ── Factories ───────────────────────────────────────────────────────────────

/**
 * Create a blank project with one transparent frame at the given size.
 * Used by the EditorLanding "blank canvas" entry point.
 */
export function createBlankProject(input: {
  width: number;
  height: number;
  name?: string;
  source?: SpriteProjectSource;
}): SpriteProjectV1 {
  const now = Date.now();
  return {
    schema: SPRITE_PROJECT_SCHEMA,
    schemaVersion: SPRITE_PROJECT_SCHEMA_VERSION,
    name: input.name ?? defaultProjectName(),
    createdAt: now,
    updatedAt: now,
    canvas: { width: input.width, height: input.height, transparent: true },
    color: defaultColorState(),
    frames: [
      {
        id: newId('frame'),
        index: 0,
        durationMs: Math.round(1000 / DEFAULT_FPS),
        pixelRef: { kind: 'memory', key: ACTIVE_FRAME_MEMORY_KEY },
      },
    ],
    animation: defaultAnimationState(),
    source: input.source ?? { kind: 'blank' },
  };
}

/**
 * Create a single-frame project from a decoded ImageData. The pixels are
 * NOT embedded in the project — the runtime (editorStore.loadProject)
 * resolves frames[0].pixelRef = {kind:'memory', key:'active'} to the active
 * buffer it just materialized. The ImageData here is the validator's hint
 * about what those bytes will look like.
 *
 * The caller is responsible for making sure editorStore.loadProject is
 * given access to the same ImageData (i.e., loadFrame's existing pipeline).
 */
export function createProjectFromImageData(
  imageData: ImageData,
  input: {
    name?: string;
    source?: SpriteProjectSource;
    palette?: string[];
    foreground?: string;
  } = {},
): SpriteProjectV1 {
  const now = Date.now();
  return {
    schema: SPRITE_PROJECT_SCHEMA,
    schemaVersion: SPRITE_PROJECT_SCHEMA_VERSION,
    name: input.name ?? defaultProjectName(),
    createdAt: now,
    updatedAt: now,
    canvas: {
      width: imageData.width,
      height: imageData.height,
      transparent: true,
    },
    color: {
      ...defaultColorState(input.foreground ?? '#d4871c'),
      palette: input.palette ?? [],
    },
    frames: [
      {
        id: newId('frame'),
        index: 0,
        durationMs: Math.round(1000 / DEFAULT_FPS),
        pixelRef: { kind: 'memory', key: ACTIVE_FRAME_MEMORY_KEY },
      },
    ],
    animation: defaultAnimationState(),
    source: input.source,
  };
}

// ── Validator ───────────────────────────────────────────────────────────────

export type ValidateProjectResult =
  | { ok: true; project: SpriteProject }
  | { ok: false; error: string };

const LAYER_FIELDS = ['id', 'name', 'visible', 'locked', 'role'];
const CEL_FIELDS = ['layerId', 'pixelRef'];
/** Layers L3: an equipment offset's reach either way, in pixels. */
export const EQUIPMENT_OFFSET_MAX = 8192;
const isOffset = (o: unknown): boolean => {
  if (!o || typeof o !== 'object') return false;
  const v = o as Record<string, unknown>;
  return Object.keys(v).every((k) => k === 'x' || k === 'y')
    && Number.isInteger(v.x) && Number.isInteger(v.y)
    && Math.abs(v.x as number) <= EQUIPMENT_OFFSET_MAX && Math.abs(v.y as number) <= EQUIPMENT_OFFSET_MAX;
};

/** Layers and cels in a v2 document: at least one layer with unique ids, a
 *  name, booleans and a known role; every frame's cels in the layers' order,
 *  each with a valid pixelRef. Null when they hold, else the error. */
/** Layers L4: SpriteProjectV2.asepriteFile checked; null when it holds. */
function asepriteFileError(input: unknown): string | null {
  if (!input || typeof input !== 'object') return 'asepriteFile must be an object.';
  const a = input as Record<string, unknown>;
  if (a.palette !== undefined && !(Array.isArray(a.palette) && a.palette.length >= 1 && a.palette.length <= 256 && a.palette.every((e) => Array.isArray(e) && e.length === 4 && e.every((v) => Number.isInteger(v) && v >= 0 && v <= 255)))) return 'asepriteFile palette must be 1 to 256 entries of red, green, blue and alpha.';
  const f = a.fromFile as Record<string, unknown> | undefined;
  if (!f || typeof f !== 'object' || !['indexed', 'grayscale', 'slices'].every((k) => typeof f[k] === 'boolean')) return 'asepriteFile fromFile is invalid.';
  const kinds = ['layers', 'cels', 'tags', 'sprite'];
  if (!Array.isArray(f.notes) || !f.notes.every((k, i, all) => typeof k === 'string' && kinds.includes(k) && all.indexOf(k) === i)) return 'asepriteFile fromFile is invalid.';
  const pr = f.pixelRatio;
  if (pr !== null && !(Array.isArray(pr) && pr.length === 2 && pr.every((v) => Number.isInteger(v) && v >= 1 && v <= 255))) return 'asepriteFile pixelRatio is invalid.';
  const ls = a.layers;
  if (!ls || typeof ls !== 'object' || Array.isArray(ls)) return 'asepriteFile layers must be an object.';
  for (const v of Object.values(ls as Record<string, unknown>)) {
    if (!v || typeof v !== 'object' || Object.entries(v as Record<string, unknown>).some(([k, b]) => !['asNormal', 'inGroup', 'reordered', 'background'].includes(k) || typeof b !== 'boolean')) return 'asepriteFile layer marks are invalid.';
  }
  return null;
}

function layersError(p: Record<string, unknown>): string | null {
  if (!Array.isArray(p.layers) || p.layers.length === 0) return 'Project must have at least one layer.';
  const ids: string[] = [];
  for (let i = 0; i < p.layers.length; i++) {
    const l = p.layers[i] as Record<string, unknown> | undefined;
    if (!l || typeof l !== 'object') return `Layer ${i} is not an object.`;
    if (typeof l.id !== 'string' || l.id.length === 0 || l.id.includes('@')) return `Layer ${i} has an invalid id.`;
    if (ids.includes(l.id)) return `Layer ${i} duplicates id "${l.id}".`;
    ids.push(l.id);
    if (typeof l.name !== 'string' || l.name.trim().length === 0) return `Layer ${i} needs a name.`;
    if (typeof l.visible !== 'boolean' || typeof l.locked !== 'boolean') return `Layer ${i} visible and locked must be booleans.`;
    if (!SPRITE_LAYER_ROLES.includes(l.role as SpriteLayerRole)) return `Layer ${i} has an unknown role "${String(l.role)}".`;
    // A field L1 does not know (opacity, blend, bounds...) is refused, so a
    // later slice's document is never opened and written back without it
    // (AUDIT layers-l1 r1 LOW-16); that slice raises the schema version.
    // Layers L3: an equipment layer has its drawing, and only it does. An
    // L1 or L2 build refuses the role, so it never writes one back without.
    const equipment = l.role === 'equipment';
    const extra = Object.keys(l).find((k) => !LAYER_FIELDS.includes(k) && !(equipment && k === 'drawing'));
    if (extra !== undefined) return `Layer ${i} has a field this version does not know: "${extra}".`;
    if (equipment && !isValidPixelRef(l.drawing)) return `Layer ${i} is equipment and needs a drawing.`;
  }
  const roles = (p.layers as Record<string, unknown>[]).map((l) => l.role);
  const frames = p.frames as Record<string, unknown>[];
  for (let i = 0; i < frames.length; i++) {
    const cels = frames[i].cels;
    if (!Array.isArray(cels) || cels.length !== ids.length) return `Frame ${i} must have one cel per layer.`;
    for (let j = 0; j < cels.length; j++) {
      const c = cels[j] as Record<string, unknown> | undefined;
      if (!c || typeof c !== 'object' || c.layerId !== ids[j]) return `Frame ${i} cel ${j} is not layer "${ids[j]}".`;
      if (!isValidPixelRef(c.pixelRef)) return `Frame ${i} cel ${j} has invalid pixelRef.`;
      const extra = Object.keys(c).find((k) => !CEL_FIELDS.includes(k) && !(roles[j] === 'equipment' && k === 'offset'));
      if (extra !== undefined) return `Frame ${i} cel ${j} has a field this version does not know: "${extra}".`;
      if (c.offset !== undefined && !isOffset(c.offset)) return `Frame ${i} cel ${j} has an invalid offset.`;
    }
  }
  return null;
}

/** Type guard for the PixelRef discriminator without trusting unknown input. */
function isValidPixelRef(value: unknown): value is PixelRef {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  if (v.kind === 'memory' || v.kind === 'indexeddb') {
    return typeof v.key === 'string' && v.key.length > 0;
  }
  if (v.kind === 'r2') {
    return (
      typeof v.key === 'string' &&
      v.key.length > 0 &&
      typeof v.contentType === 'string'
    );
  }
  return false;
}

function isFinitePositiveInt(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n > 0 && Number.isInteger(n);
}

function isValidHexColor(s: unknown): s is string {
  return typeof s === 'string' && hexToRgb(s) !== null;
}

function isValidPlayback(s: unknown): s is SpriteProjectAnimationV1['playback'] {
  return s === 'loop' || s === 'once' || s === 'ping-pong';
}

/**
 * Validate an unknown value as a SpriteProjectV1. This is the boundary
 * validator from the Plan ("validate every project load at the boundary").
 * Wave 3 will call this on untrusted persisted documents; Wave 1b calls it
 * on the in-memory documents loadFrame produces, which exercises the path
 * on every editor open and catches regressions immediately.
 *
 * Checks:
 *   - schema string + schemaVersion === 1
 *   - canvas dims finite/positive/integer AND within EDITOR_MAX_DIMENSION /
 *     EDITOR_MAX_PIXELS (the Wave 1a constants are imported, never hardcoded)
 *   - frames non-empty, unique ids, indices match array position
 *   - each frame has a valid pixelRef + finite positive durationMs
 *   - colors valid (hexToRgb-parseable) — empty palette is fine
 *
 * On failure: returns a `{ok:false, error}` with a single concise sentence.
 */
export function validateProject(input: unknown): ValidateProjectResult {
  if (!input || typeof input !== 'object') {
    return { ok: false, error: 'Project must be an object.' };
  }
  const p = input as Record<string, unknown>;

  if (p.schema !== SPRITE_PROJECT_SCHEMA) {
    return { ok: false, error: `Unknown schema (expected "${SPRITE_PROJECT_SCHEMA}").` };
  }
  if (p.schemaVersion !== SPRITE_PROJECT_SCHEMA_VERSION && p.schemaVersion !== SPRITE_PROJECT_SCHEMA_VERSION_LAYERS) {
    return {
      ok: false,
      error: `Unsupported schema version ${String(p.schemaVersion)} (expected ${SPRITE_PROJECT_SCHEMA_VERSION} or ${SPRITE_PROJECT_SCHEMA_VERSION_LAYERS}).`,
    };
  }

  if (typeof p.name !== 'string' || p.name.length === 0) {
    return { ok: false, error: 'Project name must be a non-empty string.' };
  }
  if (typeof p.createdAt !== 'number' || typeof p.updatedAt !== 'number') {
    return { ok: false, error: 'Project timestamps must be numbers.' };
  }

  // Canvas
  const canvas = p.canvas as Record<string, unknown> | undefined;
  if (!canvas || typeof canvas !== 'object') {
    return { ok: false, error: 'Project canvas is missing.' };
  }
  if (!isFinitePositiveInt(canvas.width) || !isFinitePositiveInt(canvas.height)) {
    return { ok: false, error: editorSizeRefusal(typeof canvas.width === 'number' ? canvas.width : Number.NaN, typeof canvas.height === 'number' ? canvas.height : Number.NaN, 'project') };
  }
  const cw = canvas.width as number;
  const ch = canvas.height as number;
  if (cw > EDITOR_MAX_DIMENSION || ch > EDITOR_MAX_DIMENSION || cw * ch > EDITOR_MAX_PIXELS) {
    return { ok: false, error: editorSizeRefusal(cw, ch, 'project') };
  }
  if (typeof canvas.transparent !== 'boolean') {
    return { ok: false, error: 'Canvas transparent flag must be a boolean.' };
  }

  // Color
  const color = p.color as Record<string, unknown> | undefined;
  if (!color || typeof color !== 'object') {
    return { ok: false, error: 'Project color state is missing.' };
  }
  if (color.mode !== 'rgba') {
    return { ok: false, error: `Unsupported color mode "${String(color.mode)}" (expected "rgba").` };
  }
  if (!isValidHexColor(color.foreground)) {
    return { ok: false, error: 'Foreground color must be a valid hex string.' };
  }
  // background may be 'none' OR a valid hex
  if (color.background !== 'none' && !isValidHexColor(color.background)) {
    return { ok: false, error: 'Background color must be "none" or a valid hex string.' };
  }
  if (!Array.isArray(color.palette) || !color.palette.every(isValidHexColor)) {
    return { ok: false, error: 'Palette must be an array of valid hex strings.' };
  }
  if (!Array.isArray(color.recentColors) || !color.recentColors.every(isValidHexColor)) {
    return { ok: false, error: 'Recent colors must be an array of valid hex strings.' };
  }

  // Animation
  const animation = p.animation as Record<string, unknown> | undefined;
  if (!animation || typeof animation !== 'object') {
    return { ok: false, error: 'Project animation state is missing.' };
  }
  if (typeof animation.fps !== 'number' || animation.fps <= 0 || !Number.isFinite(animation.fps)) {
    return { ok: false, error: 'Animation fps must be a positive number.' };
  }
  if (!isValidPlayback(animation.playback)) {
    return { ok: false, error: 'Animation playback must be one of "loop" / "once" / "ping-pong".' };
  }

  // Frames
  if (!Array.isArray(p.frames) || p.frames.length === 0) {
    return { ok: false, error: 'Project must have at least one frame.' };
  }
  const seenIds = new Set<string>();
  for (let i = 0; i < p.frames.length; i++) {
    const f = p.frames[i] as Record<string, unknown> | undefined;
    if (!f || typeof f !== 'object') {
      return { ok: false, error: `Frame ${i} is not an object.` };
    }
    if (typeof f.id !== 'string' || f.id.length === 0) {
      return { ok: false, error: `Frame ${i} has an invalid id.` };
    }
    if (seenIds.has(f.id)) {
      return { ok: false, error: `Frame ${i} duplicates id "${f.id}".` };
    }
    seenIds.add(f.id);
    if (f.index !== i) {
      return { ok: false, error: `Frame at position ${i} has index ${String(f.index)} (must match position).` };
    }
    if (typeof f.durationMs !== 'number' || f.durationMs <= 0 || !Number.isFinite(f.durationMs)) {
      return { ok: false, error: `Frame ${i} has invalid durationMs.` };
    }
    if (!isValidPixelRef(f.pixelRef)) {
      return { ok: false, error: `Frame ${i} has invalid pixelRef.` };
    }
    if (f.name !== undefined && typeof f.name !== 'string') {
      return { ok: false, error: `Frame ${i} name must be a string when present.` };
    }
  }

  if (p.schemaVersion === SPRITE_PROJECT_SCHEMA_VERSION_LAYERS) {
    const e = layersError(p);
    if (e) return { ok: false, error: e };
    // Layers L4: the optional tags and the opened file's record.
    if (p.tags !== undefined) {
      const te = tagsError(p.tags, p.frames.length);
      if (te) return { ok: false, error: te };
    }
    if (p.asepriteFile !== undefined) {
      const ae = asepriteFileError(p.asepriteFile);
      if (ae) return { ok: false, error: ae };
    }
  }

  // Optional fields — type-check only when present.
  if (p.projectId !== undefined && typeof p.projectId !== 'string') {
    return { ok: false, error: 'projectId must be a string when present.' };
  }
  if (p.revisionId !== undefined && typeof p.revisionId !== 'string') {
    return { ok: false, error: 'revisionId must be a string when present.' };
  }

  // Made it through: the unknown is structurally a SpriteProjectV1 or V2.
  return { ok: true, project: input as SpriteProject };
}
