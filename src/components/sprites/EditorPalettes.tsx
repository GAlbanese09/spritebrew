'use client';

// ED-09, reusable and imported palettes (HQ 2026-11-30-130; DESIGN's words
// 2026-11-30-132). The Color group's swatches gain a small "Palette" menu
// above them: "Image colors" (the 16 taken from the picture, the default),
// "Recent colors" when there are some, each saved palette by name, then Save
// as palette, Import HEX, Export HEX, and for a saved palette Rename and
// Delete. A saved palette's swatches end with an "Add current color" swatch;
// a right-click or a long press on one offers "Remove from palette". The
// side panel and the phone's Colors sheet each show one of these over the
// same state (useEditorPalettes). The menu opens in the flow of the panel,
// so nothing is cut by the panel's edge; the dialogs are inline, as the keys
// list is, so they stay inside the frame editor.
//
// The project palette, P1 (HQ 2026-12-21-009, -012; DESIGN's spec
// specs/project-palette.md, section 1): one saved palette is the project
// palette, chosen from its menu ("Use as project palette"; on Image colors,
// saved as a palette first), named in a line above the menu, and kept in
// this browser (src/lib/projectPalette.ts). The import takes .gpl files too.
// Snapping new art to it comes with P3.

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown } from 'lucide-react';
import { nextTrapIndex, tabbableIn } from '@/lib/focusTrap';
import {
  ADD_CURRENT_LABEL,
  CHOOSE_FILE,
  DELETE_LABEL,
  EXPORT_LABEL,
  IMAGE_COLORS,
  IMPORT_LABEL,
  FILE_TOO_BIG,
  LOSPEC_FILE_LINE,
  HEX_FILE_MAX_BYTES,
  NAME_FIELD,
  NOT_KEPT_LINE,
  NOT_SAVING_NOTE,
  PALETTE_LABEL,
  PALETTE_LINE_MS,
  PALETTE_MAX,
  PALETTES_KEY,
  PASTE_FIELD,
  RECENT_COLORS,
  RECENT_KEY,
  REMOVE_LABEL,
  RENAME_LABEL,
  SAVED_NOTE,
  SAVE_AS_LABEL,
  addColor as addColorTo,
  addPalette,
  defaultPaletteName,
  deletePalette,
  deleteQuestion,
  hexFileName,
  importedLine,
  newPaletteId,
  parseGpl,
  parsePaletteText,
  pushRecent,
  readPalettes,
  readRecent,
  removeColorAt as removeColorFrom,
  renamePalette,
  startView,
  swatchName,
  toHexFile,
  writePalettes,
  writeRecent,
  type SavedPalette,
} from '@/lib/palettes';
import {
  PROJECT_PALETTE_KEY,
  SNAP_SETTING_LABEL,
  STOP_PROJECT_LABEL,
  USE_AS_PROJECT_LABEL,
  projectHeading,
  readProjectPalette,
  resolveProjectPalette,
  stopProjectPalette,
  writeProjectPalette,
  type ProjectPaletteSetting,
} from '@/lib/projectPalette';
import {
  BROWSE_LABEL,
  CREDITS_FILE,
  CREDITS_LINE,
  CREDITS_URL,
  LOSPEC_MORE,
  SHELF,
  SHELF_INTRO,
  VIEW_ON_LOSPEC,
  YOUR_PROJECT_PALETTE,
  adoptedLine,
  sameColors,
  savedMatch,
  shelfByline,
  termsParts,
  projectButtonLabel,
  viewLabel,
  type ShelfPalette,
} from '@/lib/paletteShelf';

import {
  BRIGHTNESS_LABEL,
  BRIGHTNESS_RANGE,
  HUE_LABEL,
  HUE_RANGE,
  MOVE_TO_NEW_RAMP_LABEL,
  NEW_RAMP_LABEL,
  NOT_IN_RAMP_LABEL,
  SHIFT_RAMP_LABEL,
  SHOW_RAMPS_LABEL,
  applyShift,
  brightnessReadout,
  hueReadout,
  moveToRampLabel,
  moveToRow,
  rampName,
  rampNothingRecoloredLine,
  rampRecolorMapping,
  rampShiftedEditorLine,
  rampShiftedLine,
  rowsOf,
  shiftRow,
  shiftUndoStands,
  takeOut,
  takeOutLabel,
  undoShift,
  refusedShiftLine,
  rowsKey,
  type RampArt,
  type RampArtStep,
} from '@/lib/paletteRamps';
import MakeVariants from './RecolorVariants';
import { SUGGEST_WORDS, canSuggest, suggestRamps, suggestUndoStands, undoSuggest } from '@/lib/suggestRamps';

const FOCUS_RING = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-amber';
const LONG_PRESS_MS = 500;
/** In the Colors sheet: room kept above the sheet's top, and the shortest
 *  the shelf's box gets. */
const SHEET_AIR_PX = 8;
const SHELF_MIN_PX = 96;

/** 'image', 'recent', or a saved palette's id. */
export type PaletteView = string;

export interface PaletteBook {
  palettes: SavedPalette[];
  recent: string[];
  view: PaletteView;
  setView: (view: PaletteView) => void;
  /** The browser kept the last change (AUDIT ED-09 r1 L1). */
  kept: boolean;
  /** Saves a new palette and shows it: its id and whether the browser kept
   *  it, or null for a blank name. `names`: each color's name, from a .gpl. */
  save: (name: string, colors: string[], names?: string[]) => { id: string; kept: boolean } | null;
  rename: (id: string, name: string) => void;
  remove: (id: string) => void;
  addColor: (id: string, hex: string) => void;
  removeColorAt: (id: string, index: number) => void;
  /** A paint that changed the picture used this color. */
  noteRecent: (hex: string) => void;
  /** The project palette, or null when none is set (or it was deleted). */
  project: SavedPalette | null;
  /** The project palette setting as this browser keeps it. */
  projectSetting: ProjectPaletteSetting;
  useAsProject: (id: string) => void;
  stopProject: () => void;
  /** "Snap new art to the project palette" on or off (slice P3). */
  setSnapNew: (on: boolean) => void;
  /** "Show as ramps" (P5): for this visit only, shared by the panel and the
   *  Colors sheet (DESIGN 2026-12-23-087). */
  ramps: boolean;
  setRamps: (on: boolean) => void;
  /** A saved palette changed as a whole: its rows, or a ramp's colors. */
  replacePalette: (p: SavedPalette) => void;
}

function browserStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** The palettes and recent colors of this browser, shared by the side panel
 *  and the Colors sheet. Each change is written straight away. A new picture
 *  (new image colors) opens on its own colors, or on blank art on the recent
 *  ones. */
export function useEditorPalettes(imageColors: string[]): PaletteBook {
  // The editor runs in the browser only (it opens on a picture the page
  // already holds), so this browser's lists are read as the state starts.
  const [palettes, setPalettes] = useState<SavedPalette[]>(() => readPalettes(browserStorage()));
  const [recent, setRecent] = useState<string[]>(() => readRecent(browserStorage()));
  const [kept, setKept] = useState(true);
  const [view, setView] = useState<PaletteView>(() => startView(imageColors, recent));
  const [viewFor, setViewFor] = useState(imageColors);
  const recentRef = useRef<string[]>(recent);
  const palettesRef = useRef<SavedPalette[]>(palettes);
  // Whether the last write was kept. While this browser refuses to write,
  // changes are made to the lists held here, which hold what it did not keep
  // (REV 2026-12-01-018, REV-L1): read again, they would drop it.
  const keptRef = useRef(true);
  const recentKeptRef = useRef(true);
  // The project palette setting: which saved palette, and the snap setting.
  const [projectSetting, setProjectState] = useState<ProjectPaletteSetting>(() => readProjectPalette(browserStorage()));
  const projectRef = useRef<ProjectPaletteSetting>(projectSetting);
  const setProjectSetting = useCallback((next: ProjectPaletteSetting) => {
    projectRef.current = next;
    setProjectState(next);
    const ok = writeProjectPalette(browserStorage(), next);
    keptRef.current = keptRef.current && ok;
    if (!ok) setKept(false);
  }, []);
  // A new picture opens on its own colors, or on blank art on the recent
  // ones (set while rendering, as React suggests for state that follows a prop).
  if (viewFor !== imageColors) {
    setViewFor(imageColors);
    setView(startView(imageColors, recent));
  }

  // Another tab of this browser changed the lists: show what it saved
  // (AUDIT ED-09 r1 M1).
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== null && e.key !== PALETTES_KEY && e.key !== RECENT_KEY && e.key !== PROJECT_PALETTE_KEY) return;
      const s = browserStorage();
      if (e.key === null || e.key === PROJECT_PALETTE_KEY) {
        projectRef.current = readProjectPalette(s);
        setProjectState(projectRef.current);
      }
      if (e.key === null || e.key === PALETTES_KEY) {
        palettesRef.current = readPalettes(s, palettesRef.current);
        setPalettes(palettesRef.current);
      }
      if (e.key === null || e.key === RECENT_KEY) {
        recentRef.current = readRecent(s, recentRef.current);
        setRecent(recentRef.current);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // Each change is made to the list as this browser holds it now, read
  // again just before, so a change in another tab is never written over
  // (AUDIT ED-09 r1 M1). Returns whether the browser kept it (L1).
  const change = useCallback((edit: (list: SavedPalette[]) => SavedPalette[]): boolean => {
    const s = browserStorage();
    const now = keptRef.current ? readPalettes(s, palettesRef.current) : palettesRef.current;
    const next = edit(now);
    if (next === now) {
      palettesRef.current = now;
      setPalettes(now);
      return true;
    }
    const ok = writePalettes(s, next);
    keptRef.current = ok;
    palettesRef.current = next;
    setPalettes(next);
    setKept(ok);
    return ok;
  }, []);

  const save = useCallback((name: string, colors: string[], names?: string[]) => {
    const id = newPaletteId();
    let added = false;
    const ok = change((list) => {
      const next = addPalette(list, name, colors, id, names);
      added = next !== list;
      return next;
    });
    if (!added) return null;
    setView(id);
    return { id, kept: ok };
  }, [change]);
  const rename = useCallback((id: string, name: string) => { change((list) => renamePalette(list, id, name)); }, [change]);
  const remove = useCallback((id: string) => {
    change((list) => deletePalette(list, id));
    if (projectRef.current.id === id) setProjectSetting(stopProjectPalette(projectRef.current));
    setView('image');
  }, [change, setProjectSetting]);
  const useAsProject = useCallback((id: string) => { setProjectSetting({ ...projectRef.current, id }); }, [setProjectSetting]);
  const stopProject = useCallback(() => { setProjectSetting(stopProjectPalette(projectRef.current)); }, [setProjectSetting]);
  const setSnapNew = useCallback((on: boolean) => { setProjectSetting({ ...projectRef.current, snapNew: on }); }, [setProjectSetting]);
  const project = useMemo(() => resolveProjectPalette(projectSetting, palettes), [projectSetting, palettes]);
  const addColor = useCallback((id: string, hex: string) => { change((list) => addColorTo(list, id, hex)); }, [change]);
  const removeColorAt = useCallback((id: string, index: number) => { change((list) => removeColorFrom(list, id, index)); }, [change]);
  const [ramps, setRamps] = useState(false);
  const replacePalette = useCallback((p: SavedPalette) => { change((list) => list.map((q) => (q.id === p.id ? p : q))); }, [change]);
  const noteRecent = useCallback((hex: string) => {
    const s = browserStorage();
    const now = recentKeptRef.current ? readRecent(s, recentRef.current) : recentRef.current;
    const next = pushRecent(now, hex);
    recentRef.current = next;
    setRecent(next);
    if (next !== now) recentKeptRef.current = writeRecent(s, next);
  }, []);

  return useMemo(
    () => ({ palettes, recent, kept, view, setView, save, rename, remove, addColor, removeColorAt, noteRecent, project, projectSetting, useAsProject, stopProject, setSnapNew, ramps, setRamps, replacePalette }),
    [palettes, recent, kept, view, save, rename, remove, addColor, removeColorAt, noteRecent, project, projectSetting, useAsProject, stopProject, setSnapNew, ramps, replacePalette],
  );
}

/** `thenProject`: "Use as project palette" on Image colors saves them first. */
type Dialog = { kind: 'save'; thenProject?: boolean } | { kind: 'import' } | { kind: 'rename' } | { kind: 'delete' };

export default function EditorPalettes({
  book,
  imageColors,
  color,
  onPick,
  onStatus,
  onOpenChange,
  emptyText,
  where,
  dialogHost,
  art,
  part = 'all',
  onPreviewSnap,
}: {
  book: PaletteBook;
  imageColors: string[];
  color: string;
  onPick: (hex: string) => void;
  /** Where the palette's lines go: the editor's status toast. Without it,
   *  as in the Colors sheet, which covers that toast on a phone, they show
   *  under the menu (AUDIT ED-09 r3 L1). */
  onStatus?: (text: string) => void;
  /** The menu, a dialog or the remove menu is open: the editor's keys wait. */
  onOpenChange: (open: boolean) => void;
  emptyText: string;
  where: 'panel' | 'sheet';
  /** Where the dialogs open: outside the Colors sheet, whose slide would
   *  otherwise hold them (AUDIT ED-09 r1 M2). */
  dialogHost: HTMLElement | null;
  /** The editor's art (P5's editor half, HQ 2026-12-26-042): "Shift ramp"
   *  recolors it with the palette, one act with one Undo. */
  art?: RampArt;
  /** Which part this one shows (DESIGN design/editor-panel.md, the side
   *  column's sections): "swatches", the colors to draw with, in Draw;
   *  "palettes", the project line, the palette menu and the shelf, in
   *  "Colors and palettes"; "ramps", the project palette's ramps and "Shift
   *  ramp", in Recolor, only with a project palette. "all" is everything,
   *  as the phone's Colors sheet shows it. */
  part?: 'all' | 'swatches' | 'palettes' | 'ramps';
  /** "Preview snap" under "Make variants", when too little of the art is in
   *  a ramp (recolor variants, DESIGN's ticket). */
  onPreviewSnap?: () => void;
}) {
  const { palettes, recent, view } = book;
  // The ramps part works on the project palette, whichever palette Draw
  // shows.
  const saved = part === 'ramps' ? book.project : palettes.find((p) => p.id === view) ?? null;
  const shownView = saved ? view : view === 'recent' && recent.length > 0 ? 'recent' : 'image';
  const colors = saved ? saved.colors : shownView === 'recent' ? recent : imageColors;
  const name = saved ? saved.name : shownView === 'recent' ? RECENT_COLORS : IMAGE_COLORS;

  const [menuOpen, setMenuOpen] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  // The swatch whose remove menu is open, for the palette it was opened on.
  const [removeOn, setRemoveOn] = useState<{ view: PaletteView; index: number } | null>(null);
  const removeAt = removeOn && removeOn.view === view ? removeOn.index : null;
  const setRemoveAt = useCallback((index: number | null) => setRemoveOn(index === null ? null : { view, index }), [view]);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const removeRef = useRef<HTMLDivElement>(null);
  const swatchRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const pressRef = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  const menuId = useId();
  // The palette shelf (bet 6; DESIGN 2026-12-23-048): closed on each visit.
  const [shelfOpen, setShelfOpen] = useState(false);
  const shelfId = useId();
  // After a click on the shelf, the focus goes to "Your project palette",
  // which takes the button's place.
  const shelfFocusRef = useRef<string | null>(null);
  // The Colors sheet does not scroll and grows up from the bottom: there the
  // open shelf scrolls in its own box, made shorter whenever the sheet's top
  // would leave the screen (after each render, and on a resize).
  const shelfBoxRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!shelfOpen || where !== 'sheet') return;
    const box = shelfBoxRef.current;
    const sheet = box?.closest<HTMLElement>('[role="dialog"]');
    if (!box || !sheet) return;
    const fit = () => {
      box.style.maxHeight = '';
      const top = sheet.getBoundingClientRect().top;
      if (top < SHEET_AIR_PX) box.style.maxHeight = `${Math.max(SHELF_MIN_PX, box.clientHeight - (SHEET_AIR_PX - top))}px`;
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  });

  // Ramps (P5; DESIGN 2026-12-23-087): the project palette shown as rows,
  // dark to light, with "Shift ramp" on each. The preview shows on the row's
  // swatches; after Apply, the line has Undo.
  const isProject = !!saved && saved.id === book.project?.id;
  // In the side column the ramps show in Recolor only; Draw keeps the plain
  // swatches.
  const rampsOn = part !== 'swatches' && isProject && book.ramps;
  const showSwatches = part === 'all' || part === 'swatches' || (part === 'ramps' && rampsOn);
  const showPalettes = part === 'all' || part === 'palettes';
  const [shiftState, setShift] = useState<{ row: number; hue: number; bright: number; key: string } | null>(null);
  // An open "Shift ramp" holds the rows it was opened on: once they change,
  // it is closed, not handed to the row that takes its number (REV p5 REV-L1).
  const shift = shiftState && saved && shiftState.key === rowsKey(saved) ? shiftState : null;
  // "Suggest ramps" (DESIGN design/tickets/suggest-ramps.md; HQ -205): the
  // palette before and after the press, and its line, while Undo stands.
  // The line and its Undo stand where the press came from: under "Not in a
  // ramp" or under "Make variants", which on a phone shows the project
  // palette while the Draw view may not (AUDIT SR-M2). A press that makes
  // nothing says why and leaves the last press's Undo as it was (AUDIT
  // SR-L2; DESIGN 2026-12-29-313).
  const [suggested, setSuggested] = useState<{ before: SavedPalette; after: SavedPalette; line: string; from: 'ramps' | 'variants' } | null>(null);
  const runSuggest = (p: SavedPalette, from: 'ramps' | 'variants') => {
    const s = suggestRamps(p);
    if (s.made === 0) { sayLine(SUGGEST_WORDS.noneLine(s.why ?? null)); return; }
    const line = SUGGEST_WORDS.made(s);
    book.replacePalette(s.palette);
    setSuggested({ before: p, after: s.palette, line, from });
    sayLine(line);
  };
  const suggestLine = (p: SavedPalette, s: { before: SavedPalette; line: string }) => (
    <div className="flex items-center justify-between gap-2" data-suggest-line="">
      <p className="text-[11px] font-mono leading-snug text-text-secondary break-words">{s.line}</p>
      <button type="button" onClick={() => { book.replacePalette(undoSuggest(p, s.before)); setSuggested(null); }} className={smallButton}>{SUGGEST_WORDS.undo}</button>
    </div>
  );
  const [shifted, setShifted] = useState<{ row: number; before: SavedPalette; after: SavedPalette; art: RampArtStep | null; nothing: { layer: string | null } | null } | null>(null);
  const dragRef = useRef<number | null>(null);

  useEffect(() => {
    onOpenChange(menuOpen || dialog !== null || removeAt !== null);
  }, [menuOpen, dialog, removeAt, onOpenChange]);
  useEffect(() => () => onOpenChange(false), [onOpenChange]);

  // The palette's own line, shown under the menu when there is no toast.
  const [line, setLine] = useState<string | null>(null);
  const lineTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (lineTimerRef.current) clearTimeout(lineTimerRef.current); }, []);
  const sayLine = (text: string) => {
    if (onStatus) { onStatus(text); return; }
    if (lineTimerRef.current) clearTimeout(lineTimerRef.current);
    setLine(text);
    lineTimerRef.current = setTimeout(() => setLine(null), PALETTE_LINE_MS);
  };

  const closeMenu = useCallback((focusButton: boolean) => {
    setMenuOpen(false);
    if (focusButton) buttonRef.current?.focus();
  }, []);

  // The menu: the checked item takes the focus; the arrows, Home and End
  // move; Escape and Tab close it; a press outside closes it.
  useEffect(() => {
    if (!menuOpen) return;
    const items = () => Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])') ?? []);
    const first = menuRef.current?.querySelector<HTMLElement>('[aria-checked="true"]') ?? items()[0];
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (!menuRef.current?.contains(document.activeElement)) return;
      const list = items();
      const i = list.indexOf(document.activeElement as HTMLElement);
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(true); return; }
      if (e.key === 'Tab') { closeMenu(false); return; }
      let to = -1;
      if (e.key === 'ArrowDown') to = (i + 1) % list.length;
      else if (e.key === 'ArrowUp') to = (i - 1 + list.length) % list.length;
      else if (e.key === 'Home') to = 0;
      else if (e.key === 'End') to = list.length - 1;
      else return;
      e.preventDefault();
      e.stopPropagation();
      list[to]?.focus();
    };
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (menuRef.current?.contains(t) || buttonRef.current?.contains(t)) return;
      closeMenu(false);
    };
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onDown, true);
    };
  }, [menuOpen, closeMenu]);

  // The swatch's menu: its first item takes the focus; the arrows, Home and
  // End move (with ramps it has several items); Escape or a press elsewhere
  // closes it and gives the focus back to the swatch.
  useEffect(() => {
    if (removeAt === null) return;
    // On a phone the menu can open at the screen's bottom edge: it comes
    // into view (BUILD-2 2026-12-29-115).
    removeRef.current?.scrollIntoView?.({ block: 'nearest' });
    removeRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
    const back = () => { swatchRefs.current[removeAt]?.focus(); setRemoveAt(null); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); back(); return; }
      if (e.key === 'Tab') { setRemoveAt(null); return; }
      const list = Array.from(removeRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
      const i = list.indexOf(document.activeElement as HTMLElement);
      if (i < 0) return;
      let to = -1;
      if (e.key === 'ArrowDown') to = (i + 1) % list.length;
      else if (e.key === 'ArrowUp') to = (i - 1 + list.length) % list.length;
      else if (e.key === 'Home') to = 0;
      else if (e.key === 'End') to = list.length - 1;
      else return;
      e.preventDefault();
      e.stopPropagation();
      list[to]?.focus();
    };
    const onDown = (e: PointerEvent) => {
      if (!removeRef.current?.contains(e.target as Node)) setRemoveAt(null);
    };
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onDown, true);
    };
  }, [removeAt, setRemoveAt]);

  const choose = (v: PaletteView) => { book.setView(v); closeMenu(true); };
  const open = (d: Dialog) => { setMenuOpen(false); setDialog(d); };
  const exportHex = () => {
    closeMenu(true);
    if (colors.length === 0) return;
    const url = URL.createObjectURL(new Blob([toHexFile(colors)], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = hexFileName(name);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const startPress = (e: ReactPointerEvent, i: number) => {
    if (!saved || e.pointerType === 'mouse') return;
    const timer = setTimeout(() => {
      // The click that ends the long press picks nothing, wherever it lands.
      const swallow = (ev: MouseEvent) => { ev.preventDefault(); ev.stopPropagation(); };
      document.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => document.removeEventListener('click', swallow, { capture: true }), 1000);
      setRemoveAt(i);
    }, LONG_PRESS_MS);
    pressRef.current = { timer, x: e.clientX, y: e.clientY };
  };
  const movePress = (e: ReactPointerEvent) => {
    const p = pressRef.current;
    if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 8) { clearTimeout(p.timer); pressRef.current = null; }
  };
  const endPress = () => {
    const p = pressRef.current;
    if (p) clearTimeout(p.timer);
    pressRef.current = null;
  };

  // A shelf palette becomes the project palette: a saved palette with the
  // same colors is used as it is, so a second click saves no copy.
  const adoptShelf = (p: ShelfPalette) => {
    const have = savedMatch(book.palettes, p);
    shelfFocusRef.current = p.id;
    if (have) {
      book.useAsProject(have.id);
      book.setView(have.id);
      sayLine(adoptedLine(p));
      return;
    }
    const r = book.save(p.name, p.colors);
    if (!r) { shelfFocusRef.current = null; return; }
    book.useAsProject(r.id);
    sayLine(r.kept ? adoptedLine(p) : NOT_KEPT_LINE);
  };

  const dialogs = (
    <>
        {dialog?.kind === 'save' && (
          <NameDialog
            title={SAVE_AS_LABEL.replace('…', '')}
            initial={defaultPaletteName(palettes)}
            action="Save"
            onDone={(n) => {
              const r = book.save(n, colors);
              if (r && dialog.thenProject) book.useAsProject(r.id);
              setDialog(null);
              if (r && !r.kept) sayLine(NOT_KEPT_LINE);
            }}
            onClose={() => setDialog(null)}
            returnFocusTo={buttonRef}
          />
        )}
        {dialog?.kind === 'rename' && saved && (
          <NameDialog
            title={RENAME_LABEL.replace('…', '')}
            initial={saved.name}
            action="Save"
            onDone={(n) => { book.rename(saved.id, n); setDialog(null); }}
            onClose={() => setDialog(null)}
            returnFocusTo={buttonRef}
          />
        )}
        {dialog?.kind === 'import' && (
          <ImportDialog
            initialName={defaultPaletteName(palettes)}
            onImported={(n, colorsIn, namesIn) => {
              const r = book.save(n, colorsIn, namesIn);
              setDialog(null);
              if (r) sayLine(r.kept ? importedLine(colorsIn.length, n.trim()) : NOT_KEPT_LINE);
            }}
            onClose={() => setDialog(null)}
            returnFocusTo={buttonRef}
          />
        )}
        {dialog?.kind === 'delete' && saved && (
          <PaletteDialog label={deleteQuestion(saved.name)} onClose={() => setDialog(null)} returnFocusTo={buttonRef} alert>
            <p className="text-sm font-mono text-text-primary mb-4">{deleteQuestion(saved.name)}</p>
            <div className="flex justify-end gap-2">
              <DialogButton onClick={() => setDialog(null)}>Cancel</DialogButton>
              <DialogButton primary onClick={() => { book.remove(saved.id); setDialog(null); }}>Delete</DialogButton>
            </div>
          </PaletteDialog>
        )}
    </>
  );

  const swatchClass = where === 'sheet'
    ? 'aspect-square w-full rounded-sm border cursor-pointer'
    : 'w-3 h-3 pointer-coarse:w-11 pointer-coarse:h-11 rounded-sm border cursor-pointer';
  // In the side column the swatches sit together in rows, as many to a row
  // as fit (HQ 2026-12-29-205: they stood in two columns a hand apart).
  const gridClass = where === 'sheet'
    ? 'grid grid-cols-6 gap-2'
    : 'flex flex-wrap gap-1 pointer-coarse:gap-1.5';

  // One swatch, as before; with ramps it can be dragged onto a row.
  // `pick` is the palette's own color at that place: during a shift's preview
  // the swatch shows the previewed color but picks the palette's (AUDIT p5 r1 L2).
  const swatch = (c: string, i: number, pick?: string) => (
    <button
      key={`${i}-${c}`}
      ref={(el) => { swatchRefs.current[i] = el; }}
      type="button"
      onClick={() => onPick(pick ?? c)}
      onContextMenu={(e) => { if (!saved) return; e.preventDefault(); setRemoveAt(i); }}
      onKeyDown={(e) => { if (saved && (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey))) { e.preventDefault(); setRemoveAt(i); } }}
      onPointerDown={(e) => startPress(e, i)}
      onPointerMove={movePress}
      onPointerUp={endPress}
      onPointerCancel={endPress}
      draggable={rampsOn}
      onDragStart={(e) => { dragRef.current = i; e.dataTransfer.setData('text/plain', String(i)); e.dataTransfer.effectAllowed = 'move'; }}
      onDragEnd={() => { dragRef.current = null; }}
      aria-label={swatchName(c, color === c)}
      aria-haspopup={saved ? 'menu' : undefined}
      className={`${swatchClass} ${FOCUS_RING} ${color === c ? 'border-accent-amber ring-1 ring-accent-amber' : 'border-border-subtle'} ${removeAt === i ? 'outline outline-2 outline-accent-amber' : ''}`}
      style={{ backgroundColor: c, WebkitTouchCallout: 'none' }}
      title={c}
    />
  );
  const addSwatch = (p: SavedPalette) => (
    <button
      type="button"
      onClick={() => book.addColor(p.id, color)}
      aria-label={ADD_CURRENT_LABEL}
      aria-disabled={p.colors.length >= PALETTE_MAX || undefined}
      title={ADD_CURRENT_LABEL}
      className={`${swatchClass} ${FOCUS_RING} flex items-center justify-center border-dashed border-border-default text-text-muted text-[10px] pointer-coarse:text-sm leading-none`}
    >
      +
    </button>
  );

  // A drop on a row, on "New ramp", or back among the colors in no row.
  const allowDrop = (e: React.DragEvent) => { if (dragRef.current !== null) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; } };
  const dropOnRow = (e: React.DragEvent, r: number) => {
    const from = dragRef.current;
    if (from === null || !saved) return;
    e.preventDefault();
    dragRef.current = null;
    book.replacePalette(moveToRow(saved, from, r));
  };
  const dropOnNew = (e: React.DragEvent) => {
    const from = dragRef.current;
    if (from === null || !saved) return;
    e.preventDefault();
    dragRef.current = null;
    book.replacePalette(moveToRow(saved, from, 'new'));
  };
  const dropOut = (e: React.DragEvent) => {
    const from = dragRef.current;
    if (from === null || !saved) return;
    e.preventDefault();
    dragRef.current = null;
    book.replacePalette(takeOut(saved, from));
  };
  // After a move from the menu, the focus stays with the swatch, now in its
  // new place.
  const afterMove = (i: number) => { setRemoveAt(null); requestAnimationFrame(() => swatchRefs.current[i]?.focus()); };
  const menuItemClass = `w-full text-left px-2 py-1 pointer-coarse:min-h-11 rounded text-[11px] font-mono text-text-secondary hover:bg-bg-hover focus:bg-bg-hover cursor-pointer ${FOCUS_RING}`;
  const rampMenuItems = (p: SavedPalette, i: number) => {
    const { rows } = rowsOf(p);
    const inRow = rows.findIndex((row) => row.includes(i));
    return (
      <>
        {rows.map((_, k) => (k === inRow ? null : (
          <button key={k} type="button" role="menuitem" onClick={() => { book.replacePalette(moveToRow(p, i, k)); afterMove(i); }} className={menuItemClass}>
            {moveToRampLabel(k + 1)}
          </button>
        )))}
        <button type="button" role="menuitem" onClick={() => { book.replacePalette(moveToRow(p, i, 'new')); afterMove(i); }} className={menuItemClass}>
          {MOVE_TO_NEW_RAMP_LABEL}
        </button>
        {inRow >= 0 && (
          <button type="button" role="menuitem" onClick={() => { book.replacePalette(takeOut(p, i)); afterMove(i); }} className={menuItemClass}>
            {takeOutLabel(inRow + 1)}
          </button>
        )}
      </>
    );
  };

  const applyRampShift = () => {
    if (!shift || !saved) return;
    const before = saved;
    const after = applyShift(saved, shift.row, shift.hue, shift.bright);
    // In the editor the art is recolored first: on a layer that refuses
    // drawing, nothing changes, palette included, so the two never part.
    const done = art ? art.recolor(rampRecolorMapping(before, after, shift.row), { before, after }) : null;
    if (done && done.refused) { sayLine(refusedShiftLine(done.refused)); return; }
    book.replacePalette(after);
    setShifted({ row: shift.row, before, after, art: done?.step ?? null, nothing: done?.nothing ?? null });
    setShift(null);
  };
  const smallButton = `min-h-7 pointer-coarse:min-h-11 px-2 rounded border border-border-subtle text-[11px] font-mono text-text-secondary hover:bg-bg-hover cursor-pointer ${FOCUS_RING}`;
  // A ramp reads as one row, dark to light: in the panel the small swatches
  // sit side by side (the flat grid there is two columns).
  const rowClass = where === 'sheet' ? gridClass : 'flex flex-wrap gap-1 pointer-coarse:gap-1.5';
  const rampsView = (p: SavedPalette) => {
    const { rows, loose } = rowsOf(p);
    const shown = shift && saved ? shiftRow(saved, shift.row, shift.hue, shift.bright) : p.colors;
    return (
      <div className="flex flex-col gap-2" data-ramps="">
        {rows.map((row, r) => (
          <div key={r} role="group" aria-label={rampName(r + 1)} data-ramp={r} onDragOver={allowDrop} onDrop={(e) => dropOnRow(e, r)} className="flex flex-col gap-1 rounded border border-border-subtle p-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-mono text-text-secondary">{rampName(r + 1)}</span>
              <button type="button" aria-expanded={shift?.row === r} onClick={() => { if (!saved) return; setShifted(null); setShift(shift?.row === r ? null : { row: r, hue: 0, bright: 0, key: rowsKey(saved) }); }} className={smallButton}>
                {SHIFT_RAMP_LABEL}
              </button>
            </div>
            <div className={rowClass}>{row.map((i) => swatch(shown[i], i, p.colors[i]))}</div>
            {shift && shift.row === r && (
              <div className="flex flex-col gap-2 pt-1" data-ramp-shift="">
                <label className="flex flex-col gap-1 text-[11px] font-mono text-text-secondary">
                  <span aria-hidden="true">{hueReadout(shift.hue)}</span>
                  <input
                    type="range"
                    min={HUE_RANGE[0]}
                    max={HUE_RANGE[1]}
                    step={1}
                    value={shift.hue}
                    aria-label={HUE_LABEL}
                    aria-valuetext={hueReadout(shift.hue)}
                    onChange={(e) => setShift({ ...shift, hue: Number(e.target.value) })}
                    className={`w-full h-5 pointer-coarse:h-11 accent-[var(--accent-amber)] cursor-pointer ${FOCUS_RING}`}
                  />
                </label>
                <label className="flex flex-col gap-1 text-[11px] font-mono text-text-secondary">
                  <span aria-hidden="true">{brightnessReadout(shift.bright)}</span>
                  <input
                    type="range"
                    min={BRIGHTNESS_RANGE[0]}
                    max={BRIGHTNESS_RANGE[1]}
                    step={1}
                    value={shift.bright}
                    aria-label={BRIGHTNESS_LABEL}
                    aria-valuetext={brightnessReadout(shift.bright)}
                    onChange={(e) => setShift({ ...shift, bright: Number(e.target.value) })}
                    className={`w-full h-5 pointer-coarse:h-11 accent-[var(--accent-amber)] cursor-pointer ${FOCUS_RING}`}
                  />
                </label>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setShift(null)} className={smallButton}>Cancel</button>
                  <button type="button" onClick={applyRampShift} className={`min-h-7 pointer-coarse:min-h-11 px-2 rounded text-[11px] font-mono bg-accent-amber text-bg-primary hover:bg-accent-amber-strong cursor-pointer ${FOCUS_RING}`}>Apply</button>
                </div>
              </div>
            )}
            {shifted && shifted.row === r && !shift && shiftUndoStands(saved, shifted.after) && (!shifted.art || !!art?.stands(shifted.art)) && (
              <div className="flex items-center gap-2">
                <p role="status" className="text-[11px] font-mono text-accent-amber">{shifted.art ? rampShiftedEditorLine(shifted.row + 1, shifted.art.pixels, shifted.art.frames, shifted.art.layer) : shifted.nothing ? rampNothingRecoloredLine(shifted.row + 1, shifted.nothing.layer) : rampShiftedLine(shifted.row + 1)}</p>
                <button
                  type="button"
                  onClick={() => {
                    // With the art: undo its step, and the editor's history puts
                    // the palette back with it (AUDIT p5 r4 M1). Without: the palette.
                    if (shifted.art) { art?.undo(shifted.art); setShifted(null); return; }
                    book.replacePalette(undoShift(saved ?? shifted.after, shifted.before));
                    setShifted(null);
                  }}
                  className={smallButton}
                >
                  Undo
                </button>
              </div>
            )}
          </div>
        ))}
        <div role="group" aria-label={NOT_IN_RAMP_LABEL} onDragOver={allowDrop} onDrop={dropOut} className="flex flex-col gap-1">
          <span className="text-[11px] font-mono text-text-muted">{NOT_IN_RAMP_LABEL}</span>
          <div className={gridClass}>
            {loose.map((i) => swatch(shown[i], i, p.colors[i]))}
            {addSwatch(p)}
          </div>
          {/* "Suggest ramps", while three colors or more are in no ramp. */}
          {canSuggest(p) && (
            <div className="flex flex-col gap-1 pt-1" data-suggest-ramps="">
              <button type="button" onClick={() => runSuggest(p, 'ramps')} className={`w-full ${smallButton}`}>{SUGGEST_WORDS.button}</button>
              <p className="text-[11px] font-mono leading-snug text-text-muted break-words">{SUGGEST_WORDS.hint}</p>
            </div>
          )}
        </div>
        {/* The line after, with one Undo while the palette is as the press
            left it (as "Shift ramp"'s Undo). */}
        {suggested && suggested.from === 'ramps' && suggestUndoStands(p, suggested.after) && suggestLine(p, suggested)}
        <div data-new-ramp="" onDragOver={allowDrop} onDrop={dropOnNew} className="flex items-center justify-center min-h-7 pointer-coarse:min-h-11 rounded border border-dashed border-border-default text-[11px] font-mono text-text-muted">
          {NEW_RAMP_LABEL}
        </div>
      </div>
    );
  };

  // "Show ramps": with the shown palette the project palette (all), or in
  // Recolor whenever there is a project palette (ramps).
  const rampsToggle = part === 'all' ? isProject : part === 'ramps' ? !!book.project : false;
  if (part === 'ramps' && !book.project) return null;

  return (
    <div className="flex flex-col gap-2" data-palette-part={part}>
      {showPalettes && <p className="text-[11px] font-mono text-text-muted leading-snug break-words">{projectHeading(book.project)}</p>}
      {showPalettes && book.project && (
        <label className="flex items-start gap-2 text-[11px] font-mono text-text-secondary leading-snug cursor-pointer pointer-coarse:min-h-11 pointer-coarse:items-center">
          <input
            type="checkbox"
            checked={book.projectSetting.snapNew}
            onChange={(e) => book.setSnapNew(e.target.checked)}
            className={`mt-0.5 pointer-coarse:mt-0 shrink-0 accent-[var(--accent-amber)] cursor-pointer ${FOCUS_RING}`}
          />
          <span className="break-words">{SNAP_SETTING_LABEL}</span>
        </label>
      )}
      {rampsToggle && (
        <button
          type="button"
          aria-pressed={book.ramps}
          onClick={() => { book.setRamps(!book.ramps); setShift(null); setShifted(null); }}
          className={`self-start min-h-7 pointer-coarse:min-h-11 px-2 rounded border text-[11px] font-mono cursor-pointer ${FOCUS_RING} ${book.ramps ? 'border-accent-amber bg-accent-amber/15 text-accent-amber' : 'border-border-subtle text-text-secondary hover:bg-bg-hover'}`}
        >
          {SHOW_RAMPS_LABEL}
        </button>
      )}
      {showPalettes && (
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        aria-controls={menuOpen ? menuId : undefined}
        aria-label={`${PALETTE_LABEL}: ${name}`}
        onClick={() => setMenuOpen((o) => !o)}
        className={`flex items-center justify-between gap-1 w-full min-h-7 pointer-coarse:min-h-11 px-2 rounded border border-border-subtle bg-bg-elevated hover:bg-bg-hover text-[11px] font-mono text-text-secondary cursor-pointer ${FOCUS_RING}`}
      >
        <span className="truncate">{name}</span>
        <ChevronDown size={12} aria-hidden="true" className={menuOpen ? 'rotate-180' : ''} />
      </button>
      )}

      {showPalettes && menuOpen && (
        <div className="flex flex-col gap-1 rounded border border-border-default bg-bg-secondary p-1">
          <div ref={menuRef} id={menuId} role="menu" aria-label={PALETTE_LABEL} className="flex flex-col">
            <MenuRadio checked={shownView === 'image'} label={IMAGE_COLORS} onClick={() => choose('image')} />
            {recent.length > 0 && <MenuRadio checked={shownView === 'recent'} label={RECENT_COLORS} onClick={() => choose('recent')} />}
            {palettes.map((p) => <MenuRadio key={p.id} checked={shownView === p.id} label={p.name} onClick={() => choose(p.id)} />)}
            <div role="separator" className="my-1 border-t border-border-subtle" />
            <MenuItem label={SAVE_AS_LABEL} onClick={() => open({ kind: 'save' })} disabled={colors.length === 0} />
            <MenuItem label={IMPORT_LABEL} onClick={() => open({ kind: 'import' })} />
            <MenuItem label={EXPORT_LABEL} onClick={exportHex} disabled={colors.length === 0} />
            {saved && saved.id !== book.project?.id && <MenuItem label={USE_AS_PROJECT_LABEL} onClick={() => { book.useAsProject(saved.id); closeMenu(true); }} />}
            {saved && saved.id === book.project?.id && <MenuItem label={STOP_PROJECT_LABEL} onClick={() => { book.stopProject(); closeMenu(true); }} />}
            {shownView === 'image' && colors.length > 0 && <MenuItem label={USE_AS_PROJECT_LABEL} onClick={() => open({ kind: 'save', thenProject: true })} />}
            {saved && (
              <>
                <MenuItem label={RENAME_LABEL} onClick={() => open({ kind: 'rename' })} />
                <MenuItem label={DELETE_LABEL} onClick={() => open({ kind: 'delete' })} />
              </>
            )}
          </div>
          <p className="px-2 pt-1 text-xs font-mono text-text-muted">{book.kept ? SAVED_NOTE : NOT_SAVING_NOTE}</p>
        </div>
      )}

      {!onStatus && showPalettes && (
        <p role="status" aria-live="polite" className="text-xs font-mono text-accent-amber leading-relaxed empty:sr-only">{line}</p>
      )}

      {!showSwatches ? null : colors.length === 0 && !saved ? (
        <p className="text-[11px] font-mono text-text-muted italic leading-relaxed">{emptyText}</p>
      ) : rampsOn && saved ? (
        rampsView(saved)
      ) : (
        <div className={gridClass}>
          {colors.map((c, i) => swatch(c, i))}
          {saved && addSwatch(saved)}
        </div>
      )}

      {showSwatches && saved && removeAt !== null && saved.colors[removeAt] !== undefined && (
        <div ref={removeRef} role="menu" aria-label={saved.colors[removeAt]} className="rounded border border-border-default bg-bg-secondary p-1">
          {rampsOn && rampMenuItems(saved, removeAt)}
          <button
            type="button"
            role="menuitem"
            onClick={() => { book.removeColorAt(saved.id, removeAt); setRemoveAt(null); buttonRef.current?.focus(); }}
            className={`w-full text-left px-2 py-1 pointer-coarse:min-h-11 rounded text-[11px] font-mono text-text-secondary hover:bg-bg-hover focus:bg-bg-hover cursor-pointer ${FOCUS_RING}`}
          >
            {REMOVE_LABEL}
          </button>
        </div>
      )}

      {/* Recolor variants (HQ 2026-12-29-006): with the project palette's
          ramps, in Recolor in the side column (DESIGN design/editor-panel.md)
          and in the phone's Colors sheet; what it would do is said before
          the press. */}
      {(part === 'all' || part === 'ramps') && (
        <MakeVariants
          palette={book.project}
          onPreviewSnap={onPreviewSnap}
          onSuggest={book.project ? () => { const pr = book.project; if (!pr) return; if (!book.ramps) book.setRamps(true); runSuggest(pr, 'variants'); } : undefined}
        />
      )}
      {(part === 'all' || part === 'ramps') && suggested && suggested.from === 'variants' && book.project && suggestUndoStands(book.project, suggested.after) && suggestLine(book.project, suggested)}

      {showPalettes && (
      <div className="flex flex-col gap-2">
        <button
          type="button"
          aria-expanded={shelfOpen}
          aria-controls={shelfOpen ? shelfId : undefined}
          onClick={() => setShelfOpen((o) => !o)}
          className={`flex items-center justify-between gap-1 w-full min-h-7 pointer-coarse:min-h-11 text-[11px] font-mono text-text-secondary hover:text-text-primary cursor-pointer ${FOCUS_RING}`}
        >
          <span>{BROWSE_LABEL}</span>
          <ChevronDown size={12} aria-hidden="true" className={shelfOpen ? 'rotate-180' : ''} />
        </button>
        {shelfOpen && (
          // The Colors sheet does not scroll and grows from the bottom, so
          // there the shelf scrolls in its own box and the sheet's top stays
          // on screen.
          <div
            ref={shelfBoxRef}
            id={shelfId}
            className={`flex flex-col gap-3${where === 'sheet' ? ' max-h-[min(40dvh,24rem)] overflow-y-auto overscroll-contain pr-1' : ''}`}
            data-shelf-scroll={where === 'sheet' || undefined}
          >
            <p className="text-[10px] font-mono text-text-muted leading-snug break-words">{SHELF_INTRO}</p>
            <ul className="flex flex-col gap-3">
              {SHELF.map((p) => {
                const inUse = book.project !== null && sameColors(book.project.colors, p.colors);
                const terms = termsParts(p);
                return (
                  <li key={p.id} className="flex flex-col gap-1" data-shelf-palette={p.id}>
                    <p className="text-[11px] font-mono text-text-secondary leading-snug break-words">{shelfByline(p)}</p>
                    <a
                      href={p.lospec}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={viewLabel(p)}
                      className={`self-start inline-flex items-center pointer-coarse:min-h-11 text-[10px] font-mono text-text-muted underline underline-offset-2 hover:text-text-primary ${FOCUS_RING}`}
                    >
                      {VIEW_ON_LOSPEC}
                    </a>
                    <div className="flex flex-wrap gap-px" aria-hidden="true">
                      {p.colors.map((c, i) => (
                        <span key={`${i}-${c}`} className="block w-2 h-2 rounded-[1px]" style={{ backgroundColor: c }} />
                      ))}
                    </div>
                    <p className="text-[10px] font-mono text-text-muted leading-snug break-words">
                      {terms.before}
                      {terms.link && (
                        <a href={terms.link.href} target="_blank" rel="noopener noreferrer" className={`underline underline-offset-2 hover:text-text-primary ${FOCUS_RING}`}>
                          {terms.link.text}
                        </a>
                      )}
                      {terms.after}
                    </p>
                    {inUse ? (
                      <p
                        tabIndex={-1}
                        ref={(el) => { if (el && shelfFocusRef.current === p.id) { shelfFocusRef.current = null; el.focus(); } }}
                        className="text-[10px] font-mono text-accent-amber leading-snug outline-none"
                      >
                        {YOUR_PROJECT_PALETTE}
                      </p>
                    ) : (
                      <button
                        type="button"
                        onClick={() => adoptShelf(p)}
                        aria-label={projectButtonLabel(p)}
                        className={`self-start min-h-7 pointer-coarse:min-h-11 px-2 rounded border border-border-subtle bg-bg-elevated hover:bg-bg-hover text-[11px] font-mono text-text-secondary cursor-pointer ${FOCUS_RING}`}
                      >
                        {USE_AS_PROJECT_LABEL}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
            <p className="text-[10px] font-mono text-text-muted leading-snug break-words">
              {LOSPEC_MORE.before}
              <a href={LOSPEC_MORE.href} target="_blank" rel="noopener noreferrer" aria-label={LOSPEC_MORE.label} className={`underline underline-offset-2 hover:text-text-primary ${FOCUS_RING}`}>
                {LOSPEC_MORE.link}
              </a>
              {LOSPEC_MORE.after}
            </p>
            <p className="text-[10px] font-mono text-text-muted leading-snug break-words">
              {CREDITS_LINE}
              <a href={CREDITS_URL} target="_blank" rel="noopener noreferrer" className={`underline underline-offset-2 hover:text-text-primary ${FOCUS_RING}`}>
                {CREDITS_FILE}
              </a>
            </p>
          </div>
        )}
      </div>
      )}

      {dialog && (dialogHost ? createPortal(dialogs, dialogHost) : dialogs)}
    </div>
  );
}

function MenuItem({ label, onClick, disabled = false }: { label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      aria-disabled={disabled || undefined}
      onClick={() => { if (!disabled) onClick(); }}
      className={`w-full text-left px-2 py-1 pointer-coarse:min-h-11 rounded text-[11px] font-mono ${FOCUS_RING} ${disabled ? 'text-text-muted opacity-50 cursor-not-allowed' : 'text-text-secondary hover:bg-bg-hover focus:bg-bg-hover cursor-pointer'}`}
    >
      {label}
    </button>
  );
}

function MenuRadio({ label, checked, onClick }: { label: string; checked: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      role="menuitemradio"
      tabIndex={-1}
      aria-checked={checked}
      onClick={onClick}
      className={`w-full text-left px-2 py-1 pointer-coarse:min-h-11 rounded text-[11px] font-mono truncate cursor-pointer hover:bg-bg-hover focus:bg-bg-hover ${FOCUS_RING} ${checked ? 'text-accent-amber' : 'text-text-secondary'}`}
    >
      {label}
    </button>
  );
}

function DialogButton({ children, onClick, primary, type = 'button', disabled }: { children: ReactNode; onClick?: () => void; primary?: boolean; type?: 'button' | 'submit'; disabled?: boolean }) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`px-3 py-1.5 pointer-coarse:min-h-11 rounded text-xs font-mono cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${FOCUS_RING} ${primary ? 'bg-accent-amber text-bg-primary hover:bg-accent-amber-strong' : 'text-text-secondary hover:bg-bg-hover border border-border-subtle'}`}
    >
      {children}
    </button>
  );
}

// An inline modal, as the keys list is: it takes the focus and gives it
// back, Tab goes round it, and Escape closes it alone (caught on the window
// before the frame editor's Dialog hears it).
function PaletteDialog({ label, onClose, returnFocusTo, children, alert }: { label: string; onClose: () => void; returnFocusTo: RefObject<HTMLElement | null>; children: ReactNode; alert?: boolean }) {
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const first = panelRef.current?.querySelector<HTMLElement>('input, textarea');
    (first ?? panelRef.current)?.focus();
    const back = returnFocusTo;
    return () => { back.current?.focus(); };
  }, [returnFocusTo]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const panel = panelRef.current;
      if (!panel) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); return; }
      if (e.key !== 'Tab') return;
      const items = tabbableIn(panel);
      const next = nextTrapIndex(items.length, items.indexOf(document.activeElement as HTMLElement), e.shiftKey);
      e.preventDefault();
      if (next >= 0) items[next].focus();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center p-4" style={{ touchAction: 'none' }}>
      <div aria-hidden="true" onClick={onClose} className="absolute inset-0 bg-black/50" />
      <div
        ref={panelRef}
        role={alert ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        className="relative w-full max-w-md max-h-[85vh] overflow-y-auto outline-none rounded-xl bg-bg-secondary border border-border-default shadow-2xl p-4"
      >
        {children}
      </div>
    </div>
  );
}

function NameField({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-col gap-1 mb-4">
      <label htmlFor={id} className="text-[11px] font-mono text-text-secondary">{NAME_FIELD}</label>
      <input
        id={id}
        type="text"
        value={value}
        maxLength={60}
        onChange={(e) => onChange(e.target.value)}
        className={`min-h-9 pointer-coarse:min-h-11 px-2 rounded bg-bg-elevated border border-border-default text-sm font-mono text-text-primary ${FOCUS_RING}`}
      />
    </div>
  );
}

function NameDialog({ title, initial, action, onDone, onClose, returnFocusTo }: { title: string; initial: string; action: string; onDone: (name: string) => void; onClose: () => void; returnFocusTo: RefObject<HTMLElement | null> }) {
  const [value, setValue] = useState(initial);
  const id = useId();
  return (
    <PaletteDialog label={title} onClose={onClose} returnFocusTo={returnFocusTo}>
      <form onSubmit={(e) => { e.preventDefault(); if (value.trim()) onDone(value); }}>
        <h3 className="text-sm font-mono font-semibold text-text-primary mb-3">{title}</h3>
        <NameField id={id} value={value} onChange={setValue} />
        <div className="flex justify-end gap-2">
          <DialogButton onClick={onClose}>Cancel</DialogButton>
          <DialogButton primary type="submit" disabled={!value.trim()}>{action}</DialogButton>
        </div>
      </form>
    </PaletteDialog>
  );
}

function ImportDialog({ initialName, onImported, onClose, returnFocusTo }: { initialName: string; onImported: (name: string, colors: string[], names?: string[]) => void; onClose: () => void; returnFocusTo: RefObject<HTMLElement | null> }) {
  const [text, setText] = useState('');
  // The text came from a file named .gpl and has not been typed over: read
  // it as a .gpl, so a missing "GIMP Palette" line is named as such.
  const [fromGpl, setFromGpl] = useState(false);
  const [nameIn, setNameIn] = useState(initialName);
  const [nameTyped, setNameTyped] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  const title = IMPORT_LABEL.replace('…', '');
  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > HEX_FILE_MAX_BYTES) {
      setError(FILE_TOO_BIG);
      return;
    }
    const body = await file.text();
    const isGpl = /\.gpl$/i.test(file.name);
    setText(body);
    setFromGpl(isGpl);
    setError(null);
    const g = parseGpl(body);
    const gplName = g.ok ? g.name : null;
    if (!nameTyped) setNameIn((gplName ?? file.name.replace(/\.(hex|gpl)$/i, '')).slice(0, 60) || initialName);
  };
  const submit = () => {
    const r = fromGpl ? parseGpl(text) : parsePaletteText(text);
    if (!r.ok) {
      setError(r.message);
      return;
    }
    if (!nameIn.trim()) return;
    onImported(nameIn, r.colors, r.names);
  };
  return (
    <PaletteDialog label={title} onClose={onClose} returnFocusTo={returnFocusTo}>
      <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <h3 className="text-sm font-mono font-semibold text-text-primary mb-3">{title}</h3>
        <div className="flex flex-col gap-1 mb-3">
          <label htmlFor={`${id}-text`} className="text-[11px] font-mono text-text-secondary">{PASTE_FIELD}</label>
          <textarea
            id={`${id}-text`}
            value={text}
            rows={6}
            spellCheck={false}
            onChange={(e) => { setText(e.target.value); setFromGpl(false); setError(null); }}
            aria-describedby={error ? `${id}-error` : undefined}
            aria-invalid={error ? true : undefined}
            className={`px-2 py-1 rounded bg-bg-elevated border border-border-default text-sm font-mono text-text-primary ${FOCUS_RING}`}
          />
        </div>
        <div className="flex flex-col gap-1 mb-3">
          <label htmlFor={`${id}-file`} className="text-[11px] font-mono text-text-secondary">{CHOOSE_FILE}</label>
          <input
            id={`${id}-file`}
            type="file"
            accept=".hex,.gpl,text/plain"
            onChange={(e) => { void onFile(e.target.files?.[0]); }}
            aria-describedby={`${id}-lospec`}
            className={`text-[11px] font-mono text-text-secondary pointer-coarse:min-h-11 ${FOCUS_RING}`}
          />
          <p id={`${id}-lospec`} className="text-[11px] font-mono text-text-muted leading-snug">{LOSPEC_FILE_LINE}</p>
        </div>
        <NameField id={`${id}-name`} value={nameIn} onChange={(v) => { setNameIn(v); setNameTyped(true); }} />
        {error && (
          <p id={`${id}-error`} role="alert" className="text-xs font-mono text-red-400 mb-3">{error}</p>
        )}
        <div className="flex justify-end gap-2">
          <DialogButton onClick={onClose}>Cancel</DialogButton>
          <DialogButton primary type="submit" disabled={!nameIn.trim()}>Import</DialogButton>
        </div>
      </form>
    </PaletteDialog>
  );
}
