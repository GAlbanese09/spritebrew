/**
 * Where the editor's tools sit and what they are called (DESIGN's tools
 * batch, design/tickets/editor-tools-batch.md, A5 and A6). Words are drafts
 * for HQ (C23). Pure: tested in node by scripts/editor-tools-batch-test.mjs.
 */

import { FILL_LABEL, LINE_LABEL, RECT_LABEL } from './editorTools';
import { NUDGE, NUDGE_SHIFT, SELECT_LABEL } from './editorSelection';
import { MAGIC_FIX_HINT, MAGIC_FIX_KEY, MAGIC_FIX_LABEL } from './magicFix';

export type ToolId = 'pencil' | 'eraser' | 'eyedropper' | 'fill' | 'select' | 'line' | 'rect' | 'erasearea' | 'magicfix';

export interface ToolDef {
  id: ToolId;
  label: string;
  /** Its key (a plain letter), or null. */
  key: string | null;
  /** On a phone: in the bottom bar, in More tools, or in the bar from 360 px wide and in More below it. */
  phone: 'bar' | 'more' | 'bar360';
  /** What the tooltip adds after the name and key, if anything. */
  hint?: string;
}

/** The tools, in the toolbar's order (A5); "Erase area" (the outline clean,
 *  after the spec), then Magic fix (DESIGN 2026-12-02-066): the two fixers
 *  together, last. */
export const TOOL_DEFS: readonly ToolDef[] = [
  { id: 'pencil', label: 'Pencil', key: 'B', phone: 'bar' },
  { id: 'eraser', label: 'Eraser', key: 'E', phone: 'bar' },
  { id: 'eyedropper', label: 'Eyedropper', key: 'I', phone: 'more' },
  { id: 'fill', label: FILL_LABEL, key: 'G', phone: 'bar' },
  { id: 'select', label: SELECT_LABEL, key: 'M', phone: 'bar360' },
  { id: 'line', label: LINE_LABEL, key: 'L', phone: 'more' },
  { id: 'rect', label: RECT_LABEL, key: 'U', phone: 'more' },
  { id: 'erasearea', label: 'Erase area', key: null, phone: 'more' },
  { id: 'magicfix', label: MAGIC_FIX_LABEL, key: MAGIC_FIX_KEY, phone: 'more', hint: MAGIC_FIX_HINT },
];

export const MIRROR_KEY = 'S';
export const MORE_TOOLS_LABEL = 'More tools';
export const TOOL_OPTIONS_LABEL = 'Tool options';

export function toolDef(id: string): ToolDef | undefined {
  return TOOL_DEFS.find((t) => t.id === id);
}

/** A tool button's tooltip: "Fill (G)"; with a hint, "Magic fix (W): draw a
 *  loop around specks to fix them". */
export function toolTitle(label: string, key: string | null, hint?: string): string {
  const name = key ? `${label} (${key})` : label;
  return hint ? `${name}: ${hint}` : name;
}

/** The phone's More button: "More tools", or "More tools, Line selected" while the tool in use lives there. */
export function moreToolsName(selected: string | null): string {
  return selected ? `${MORE_TOOLS_LABEL}, ${selected} selected` : MORE_TOOLS_LABEL;
}

/** Tools with options to show: the brush size, or Fill's and Rectangle's own. */
export function toolHasOptions(id: string): boolean {
  return id === 'pencil' || id === 'eraser' || id === 'fill' || id === 'line' || id === 'rect';
}

/** The one-line hint the first time a tool with options is chosen on a phone. */
export function OPTIONS_HINT(label: string): string {
  return `Tap ${label} again for its options.`;
}

/** The note the first time Mirror drawing turns on, worded by input (A4). */
export function mirrorNoteText(input: 'keyboard' | 'phone' | 'tablet'): string {
  if (input === 'phone') return 'Mirror drawing on. Turn it off in More tools.';
  if (input === 'tablet') return 'Mirror drawing on. Tap Mirror to turn it off.';
  return 'Mirror drawing on. Press S to turn it off.';
}

/**
 * Whether a key press is a plain tool letter (A6): a single letter with no
 * Ctrl, Cmd or Alt, not a held key's repeat, and not typed into a field.
 */
export function isPlainLetter(e: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; repeat?: boolean; target?: unknown }): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return false;
  const t = e.target as { tagName?: string; isContentEditable?: boolean } | null | undefined;
  if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName ?? ''))) return false;
  return /^[a-z]$/i.test(e.key);
}

// ---- The keys list (DESIGN 2026-11-30-049, 7) ----
export const KEYS_TITLE = 'Keyboard shortcuts';
export const KEYS_LINK_LABEL = 'Keyboard shortcuts';

export interface KeyRow { name: string; keys: string }
export interface KeyGroup { title: 'Tools' | 'Selection' | 'View' | 'Frames' | 'History'; rows: KeyRow[] }

/**
 * The editor's keys as bound today, grouped Tools, Selection, View and
 * History, each tool named as in its tooltip. `apple`: Cmd for Ctrl.
 * Copy, Cut and Paste are not listed: they wait for a clipboard (DESIGN -026).
 */
export function keyGroups(apple: boolean, frames = false): KeyGroup[] {
  const mod = apple ? 'Cmd' : 'Ctrl';
  const alt = apple ? 'Option' : 'Alt';
  // ED-11: with an animation's frames open, their keys (DESIGN's ticket).
  const framesGroup: KeyGroup[] = frames
    ? [{
        title: 'Frames',
        rows: [
          { name: 'Previous frame', keys: ',' },
          { name: 'Next frame', keys: '.' },
          { name: 'Move frame left', keys: `${alt}+Left` },
          { name: 'Move frame right', keys: `${alt}+Right` },
          { name: 'Play or pause', keys: 'Enter, on the frames' },
        ],
      }]
    : [];
  return [
    {
      title: 'Tools',
      rows: [
        ...TOOL_DEFS.filter((t) => t.key !== null).map((t) => ({ name: t.label, keys: t.key as string })),
        { name: 'Mirror', keys: MIRROR_KEY },
        { name: 'Smaller brush', keys: '[ or -' },
        { name: 'Larger brush', keys: '] or =' },
      ],
    },
    {
      title: 'Selection',
      rows: [
        { name: `Move ${NUDGE} px`, keys: 'Arrows' },
        { name: `Move ${NUDGE_SHIFT} px`, keys: 'Shift+Arrows' },
        { name: 'Done', keys: 'Enter' },
        { name: 'Cancel', keys: 'Esc' },
        { name: 'Delete', keys: 'Delete or Backspace' },
        { name: 'Turn right', keys: 'R' },
        { name: 'Turn left', keys: 'Shift+R' },
        { name: 'Flip horizontally (with none, the image)', keys: 'Shift+H' },
        { name: 'Flip vertically', keys: 'Shift+V' },
        { name: 'Select all', keys: `${mod}+A` },
        { name: 'Deselect', keys: `${mod}+D` },
      ],
    },
    {
      title: 'View',
      rows: [
        { name: 'Onion skin', keys: 'O' },
        { name: 'Zoom in', keys: `${mod}+=` },
        { name: 'Zoom out', keys: `${mod}+-` },
        { name: 'Zoom to fit', keys: `${mod}+0` },
        { name: 'Actual size', keys: 'Shift+0' },
        { name: 'Zoom levels, 100% to 3200%', keys: '1 to 6' },
        { name: KEYS_TITLE, keys: '?' },
      ],
    },
    ...framesGroup,
    {
      title: 'History',
      rows: [
        { name: 'Undo', keys: `${mod}+Z` },
        { name: 'Redo', keys: `${mod}+Shift+Z` },
      ],
    },
  ];
}
