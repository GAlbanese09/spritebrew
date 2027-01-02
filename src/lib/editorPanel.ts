/**
 * The editor's side column in sections (DESIGN design/editor-panel.md,
 * picks 4 to 7; HQ 2026-12-29-100): Draw, Layers, Fix and check, Colors and
 * palettes, Recolor, Image. Each section but Draw folds, and remembers in
 * this browser whether it was open. Layers starts open with more than one
 * layer and folded with one, never gone (HQ -100 item 2), and remembers the
 * two cases apart, so folding it on a one-layer sketch does not hide the
 * layers of the next layered file.
 *
 * "Show marks" (pick 7): one set of marks at a time, named under the canvas.
 *
 * Pure, so it is tested offline (scripts/editor-panel-test.mjs).
 */

export type PanelSectionId = 'draw' | 'layers' | 'fix' | 'colors' | 'recolor' | 'image';
export type FoldableSectionId = Exclude<PanelSectionId, 'draw'>;

export const PANEL_SECTIONS: { id: PanelSectionId; title: string }[] = [
  { id: 'draw', title: 'Draw' },
  { id: 'layers', title: 'Layers' },
  { id: 'fix', title: 'Fix and check' },
  { id: 'colors', title: 'Colors and palettes' },
  { id: 'recolor', title: 'Recolor' },
  { id: 'image', title: 'Image' },
];

export function sectionTitle(id: PanelSectionId): string {
  return PANEL_SECTIONS.find((s) => s.id === id)?.title ?? id;
}

/** Where the choices are kept, in this browser only. */
export const PANEL_STORE_KEY = 'spritebrew-editor-sections';

/** What is remembered: one flag per section, and Layers twice ("layers"
 *  with more than one layer, "layers1" with one). */
type StoreKey = Exclude<FoldableSectionId, 'layers'> | 'layers' | 'layers1';
export type SectionState = Partial<Record<StoreKey, boolean>>;
const STORE_KEYS: StoreKey[] = ['layers', 'layers1', 'fix', 'colors', 'recolor', 'image'];

/** Open to start, before any choice is remembered. */
const OPEN_TO_START: Record<Exclude<StoreKey, 'layers' | 'layers1'>, boolean> = {
  fix: true,
  colors: false,
  recolor: false,
  image: false,
};

function storeKey(id: FoldableSectionId, layerCount: number): StoreKey {
  if (id === 'layers') return layerCount > 1 ? 'layers' : 'layers1';
  return id;
}

/** Reads what was kept; anything not understood is left out. */
export function parseSections(raw: string | null | undefined): SectionState {
  if (!raw) return {};
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  const out: SectionState = {};
  for (const k of STORE_KEYS) {
    const b = (v as Record<string, unknown>)[k];
    if (typeof b === 'boolean') out[k] = b;
  }
  return out;
}

export function serializeSections(state: SectionState): string {
  const out: SectionState = {};
  for (const k of STORE_KEYS) if (typeof state[k] === 'boolean') out[k] = state[k];
  return JSON.stringify(out);
}

export function sectionOpen(id: PanelSectionId, state: SectionState, layerCount: number): boolean {
  if (id === 'draw') return true;
  const k = storeKey(id, layerCount);
  const kept = state[k];
  if (typeof kept === 'boolean') return kept;
  if (k === 'layers') return true;
  if (k === 'layers1') return false;
  return OPEN_TO_START[k];
}

/** The state after the section's heading is pressed. Draw does not fold. */
export function toggleSection(state: SectionState, id: PanelSectionId, layerCount: number): SectionState {
  if (id === 'draw') return state;
  return { ...state, [storeKey(id, layerCount)]: !sectionOpen(id, state, layerCount) };
}

/** The words the sections add (DESIGN design/editor-panel.md). */
export const PANEL_WORDS = {
  /** Under "Fix and check", after its buttons: one Clean now, so "it"
   *  (DESIGN's ticket leftover-on-open, draft 6, section 7). */
  fixLine: 'For a patch it misses, use Erase area or Magic fix.',
  /** The phone's More sheet headings. */
  moreTools: 'Tools',
  /** The phone's bottom bar, with more than one layer (pick 3). */
  layersBar: (n: number) => `Layers (${n})`,
};

/** Pick 3: with more than one layer the phone's bar gains "Layers (2)",
 *  from 360 px, where it fits beside the other eight; narrower, and with one
 *  layer, Layers stays in More. */
export function layersInBar(layerCount: number, narrow: boolean): boolean {
  return layerCount > 1 && !narrow;
}

// ── The header's "?" (DESIGN 2026-12-29-174, 1; HQ -177): a short menu named
// "Help" on a fine pointer; on a touch screen it goes straight to the page.

export const HELP_MENU = {
  label: 'Help',
  /** On a touch screen, the button's own name. */
  pageButton: 'Help (opens in a new tab)',
  page: 'Help page (opens in a new tab)',
  href: '/help#fixing-and-editing',
};

// ── Show marks (pick 7).

// White edge is one with Leftover background now (DESIGN's ticket
// leftover-on-open, draft 6, section 7).
export type MarkKind = 'leftover' | 'offpalette';

export const SHOW_MARKS_LABEL = 'Show marks';

export const MARKS: { id: MarkKind; label: string }[] = [
  { id: 'leftover', label: 'Leftover background' },
  { id: 'offpalette', label: 'Colors outside the project palette' },
];

/** The menu's items: the last only with a project palette. */
export function marksOffered(hasProjectPalette: boolean): MarkKind[] {
  return MARKS.filter((m) => m.id !== 'offpalette' || hasProjectPalette).map((m) => m.id);
}

export function markLabel(kind: MarkKind): string {
  return MARKS.find((m) => m.id === kind)?.label ?? kind;
}

/** The line under the canvas: "Showing: leftover background". */
export function showingLine(kind: MarkKind): string {
  const label = markLabel(kind);
  return `Showing: ${label.charAt(0).toLowerCase()}${label.slice(1)}`;
}

/** One set at a time: choosing another replaces the one showing; choosing
 *  the one showing hides it. */
export function chooseMark(showing: MarkKind | null, chosen: MarkKind): MarkKind | null {
  return showing === chosen ? null : chosen;
}

/** A mark that can no longer show (the project palette stopped) goes. */
export function markStillOffered(showing: MarkKind | null, hasProjectPalette: boolean): MarkKind | null {
  return showing && marksOffered(hasProjectPalette).includes(showing) ? showing : null;
}
