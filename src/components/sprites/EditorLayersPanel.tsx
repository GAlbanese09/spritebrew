'use client';

/**
 * Layers L1 (build/layers-l1-design.md, UI; DESIGN's words 2026-12-21-035):
 * the editor's "Layers" group. On wide screens it sits in the right panel
 * above Color; on phones it is a section of More tools. Rows run top layer
 * first, as in Aseprite; each has its eye and lock. Add, Delete, Move up,
 * Move down and Rename sit at the group's foot. Every change is one undo
 * step in the store, with no confirm. A refused change (the last layer, no
 * room) says why in the group's own status line, which a phone's sheet does
 * not cover.
 *
 * Layers L2 (DESIGN 2026-12-21-118): a reference or generated row carries a
 * muted mark; under the foot, Reference layer (pressed when the active layer
 * is one) and Add reference image (a picture file, centered, scaled down to
 * fit, as a new reference layer above the active one).
 */

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowDownToLine, ArrowLeft, ArrowRight, ArrowUp, Check, Copy, Ellipsis, Eye, EyeOff, ImagePlus, Lock, LockOpen, PenLine, Plus, RotateCcw, ScanEye, Shirt, Trash2 } from 'lucide-react';
import { useEditorStore } from './editorStore';
import {
  ADD_EQUIPMENT_LABEL,
  EQUIPMENT_HINT,
  EQUIPMENT_MARK,
  EQUIPMENT_NOT_REFERENCE_TITLE,
  EQUIPMENT_OFF_CANVAS_TITLE,
  NUDGES,
  RESET_OFFSET_LABEL,
  RESET_OFFSET_WORD,
  nudgeStopped,
  offsetOf,
  offsetReadout,
  ADD_LAYER_LABEL,
  DUPLICATE_LAYER_LABEL,
  MERGE_DOWN_LABEL,
  duplicatedLine,
  mergeDownRefusal,
  mergedLine,
  ADD_REFERENCE_IMAGE_LABEL,
  GENERATED_MARK,
  REFERENCE_IMAGE_MAX_MB,
  REFERENCE_LAYER_LABEL,
  REFERENCE_MARK,
  REFERENCE_TOO_LARGE_LINE,
  REFERENCE_UNREADABLE_LINE,
  fitReference,
  layerRowLabel,
  DELETE_LAYER_LABEL,
  LAST_LAYER_REASON,
  LAYER_LIMIT_LINE,
  LAYERS_LABEL,
  LAYER_MENU_LABEL,
  LAYER_MENU_LINE,
  LOCKED_DELETE_LINE,
  MOVE_LAYER_DOWN_LABEL,
  MOVE_LAYER_UP_LABEL,
  RENAME_LAYER_LABEL,
  SAVE_HIDDEN_LINE,
  layersFit,
  someHidden,
  lockLabel,
  visibilityLabel,
} from '@/lib/editorLayers';

const FOCUS_RING = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-amber';
/** How long a refusal's line stays. */
const LINE_MS = 5000;

/** `bare`: inside the side column's "Layers" section, whose heading names
 *  it, so the group's own heading is left out (DESIGN design/editor-panel.md).
 *  `menuHost`: where the "Layer menu" button goes, the section's heading;
 *  without one it sits at the right of the group's own heading row.
 *
 *  The foot (DESIGN 2026-12-29-165, 3; HQ -168): "+ Add layer" stays under
 *  the list; the rest are in one "Layer menu", in today's order and words.
 *  An item that cannot run stays pressable and says why in the status line,
 *  as the buttons did. */
export default function EditorLayersPanel({ where, bare = false, menuHost = null, onMenuOpenChange }: { where: 'panel' | 'sheet'; bare?: boolean; menuHost?: HTMLElement | null; onMenuOpenChange?: (open: boolean) => void }) {
  const layers = useEditorStore((s) => s.layers);
  const active = useEditorStore((s) => s.activeLayer);
  const frames = useEditorStore((s) => s.frames.length);
  const width = useEditorStore((s) => s.width);
  const height = useEditorStore((s) => s.height);
  const hasPixels = useEditorStore((s) => s.pixels !== null);
  const [line, setLine] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ index: number; text: string } | null>(null);
  const lineTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const renameInput = useRef<HTMLInputElement>(null);
  const renameButton = useRef<HTMLButtonElement>(null);
  // Set once Enter or Escape has ended a rename, so the blur that follows
  // (the field going away) does not end it again.
  const renameDone = useRef(false);
  const st = () => useEditorStore.getState();
  const listRef = useRef<HTMLUListElement>(null);
  // The layer drawn on stays in sight in the capped list; only the list
  // scrolls, so Color keeps its place in the panel. A move changes the
  // active index, not the id or the count (AUDIT layers-l1 r3 R3-L2).
  const activeId = layers[active]?.id;
  useEffect(() => {
    const ul = listRef.current;
    if (!activeId || !ul) return;
    const row = ul.querySelector<HTMLElement>(`[data-layer-row="${CSS.escape(activeId)}"]`);
    if (!row) return;
    const top = row.offsetTop; // the list is the rows' offset parent (relative)
    if (top < ul.scrollTop) ul.scrollTop = top;
    else if (top + row.offsetHeight > ul.scrollTop + ul.clientHeight) ul.scrollTop = top + row.offsetHeight - ul.clientHeight;
  }, [activeId, active, layers.length]);

  const lineRef = useRef<HTMLParagraphElement>(null);
  const say = useCallback((text: string) => {
    if (lineTimer.current) clearTimeout(lineTimer.current);
    // Cleared first, so a repeated refusal is said again (AUDIT layers-l1 r1
    // LOW-6), then brought into sight (LOW-7).
    setLine(null);
    requestAnimationFrame(() => {
      setLine(text);
      requestAnimationFrame(() => lineRef.current?.scrollIntoView({ block: 'nearest' }));
    });
    lineTimer.current = setTimeout(() => setLine(null), LINE_MS);
  }, []);
  useEffect(() => () => { if (lineTimer.current) clearTimeout(lineTimer.current); }, []);
  // The name is selected once, as the rename opens; typing then replaces it
  // and goes on (AUDIT layers-l1 r1 MED-1: selecting on every key kept only
  // the last letter).
  const renamingIndex = renaming ? renaming.index : null;
  useEffect(() => { if (renamingIndex !== null) renameInput.current?.select(); }, [renamingIndex]);

  const sheet = where === 'sheet';
  const last = layers.length <= 1;
  const room = layersFit(width, height, Math.max(1, frames), layers.length + 1);

  const add = () => {
    if (!room) { say(LAYER_LIMIT_LINE); return; }
    if (st().addLayer()) setLine(null);
  };
  // A locked layer refuses Delete (DESIGN 2026-12-21-084).
  const lockedHere = layers[active]?.locked ?? false;
  const remove = () => {
    if (last) { say(LAST_LAYER_REASON); return; }
    if (lockedHere) { say(LOCKED_DELETE_LINE); return; }
    if (st().deleteLayer()) setLine(null);
  };
  // Layers L3: Duplicate layer and Merge down; a refusal says why in the
  // group's own line.
  // Success says so in the same line (DESIGN 2026-12-22-047).
  const duplicate = () => {
    if (!room) { say(LAYER_LIMIT_LINE); return; }
    const name = layers[active]?.name ?? '';
    if (st().duplicateLayer()) say(duplicatedLine(name));
  };
  const mergeHeld = mergeDownRefusal(layers, active);
  const mergeDown = () => {
    const name = layers[active]?.name ?? '', below = layers[active - 1]?.name ?? '';
    const why = st().mergeDown();
    // '' is nothing done and nothing to say (a stroke is open).
    if (why === '') return;
    say(why ?? mergedLine(name, below));
  };
  // Layers L3: equipment layers. With one active, the block under the foot
  // nudges it on this frame and resets that (DESIGN 2026-12-22-047).
  const addEquipment = () => {
    if (!room) { say(LAYER_LIMIT_LINE); return; }
    if (st().addEquipmentLayer()) setLine(null);
  };
  const frameId = useEditorStore((s) => s.frames[s.activeFrame]?.id ?? '');
  const eq = layers[active]?.role === 'equipment' ? layers[active]?.equipment ?? null : null;
  const off = eq ? offsetOf(eq, frameId) : { x: 0, y: 0 };
  const isEquipment = layers[active]?.role === 'equipment';
  // Layers L2: the active layer as a reference layer, and back to art.
  const isRef = layers[active]?.role === 'reference';
  const toggleReference = () => { if (isEquipment) { say(EQUIPMENT_NOT_REFERENCE_TITLE); return; } if (st().setLayerReference(active, !isRef)) setLine(null); };
  const fileInput = useRef<HTMLInputElement>(null);
  const addReference = () => {
    if (!room) { say(LAYER_LIMIT_LINE); return; }
    fileInput.current?.click();
  };
  // The decode is tied to the session it began in (AUDIT layers-l2 r1 M2):
  // a picture that arrives after the editor closed or opened something else
  // is dropped, and its bitmap closed.
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const takeReference = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > REFERENCE_IMAGE_MAX_MB * 1024 * 1024) { say(REFERENCE_TOO_LARGE_LINE); return; }
    const session = st().loadedFrames;
    let bitmap: ImageBitmap;
    try { bitmap = await createImageBitmap(file); } catch { if (alive.current && st().loadedFrames === session) say(REFERENCE_UNREADABLE_LINE); return; }
    const s = st();
    if (!alive.current || s.loadedFrames !== session || s.width <= 0 || s.height <= 0) { bitmap.close(); return; }
    const at = fitReference(bitmap.width, bitmap.height, s.width, s.height);
    const c = document.createElement('canvas');
    c.width = s.width; c.height = s.height;
    const ctx = c.getContext('2d');
    if (!ctx) { bitmap.close(); say(REFERENCE_UNREADABLE_LINE); return; }
    ctx.imageSmoothingEnabled = at.w < bitmap.width || at.h < bitmap.height;
    ctx.drawImage(bitmap, at.x, at.y, at.w, at.h);
    bitmap.close();
    const name = file.name.replace(/\.[^.]+$/, '');
    const pic = new Uint8ClampedArray(ctx.getImageData(0, 0, s.width, s.height).data);
    // A stroke in flight holds the add back (AUDIT layers-l2 r1 L1): it is
    // tried again until the stroke ends, within the same session (r2
    // R2-L2: up to ten minutes, so a long stroke never drops it).
    for (let tries = 0; tries < 6000; tries++) {
      const now = st();
      if (!alive.current || now.loadedFrames !== session) return;
      if (!layersFit(now.width, now.height, Math.max(1, now.frames.length), now.layers.length + 1)) { say(LAYER_LIMIT_LINE); return; }
      if (now.addReferenceLayer(pic, name)) { setLine(null); return; }
      await new Promise((r) => setTimeout(r, 100));
    }
  };
  const startRename = () => {
    if (!layers[active]) return;
    renameDone.current = false;
    setRenaming({ index: active, text: layers[active].name });
  };
  const endRename = (keep: boolean, refocus: boolean) => {
    if (renameDone.current) return;
    renameDone.current = true;
    const r = renaming;
    setRenaming(null);
    if (keep && r) st().renameLayer(r.index, r.text);
    // Back to Rename layer after Enter or Escape; a click or Tab elsewhere
    // keeps the focus where it went (AUDIT layers-l1 r1 LOW-5).
    if (refocus) requestAnimationFrame(() => (renameButton.current ?? menuButtonRef.current)?.focus());
  };

  // The layer menu: Arrow keys, Home and End move; Escape closes and gives
  // the focus back; Tab or a press outside closes.
  const [menuOpen, setMenuOpen] = useState(false);
  // While it is open the editor's one-key tools wait (REV 2026-12-29-199, 3).
  useEffect(() => { onMenuOpenChange?.(menuOpen); }, [menuOpen, onMenuOpenChange]);
  useEffect(() => () => onMenuOpenChange?.(false), [onMenuOpenChange]);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  useEffect(() => {
    if (!menuOpen) return;
    menuRef.current?.querySelector<HTMLElement>('[role^="menuitem"]')?.focus();
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (menuRef.current?.contains(t) || menuButtonRef.current?.contains(t)) return;
      setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [menuOpen]);
  const onMenuKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? []);
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      items[e.key === 'Home' ? 0 : items.length - 1]?.focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setMenuOpen(false);
      menuButtonRef.current?.focus();
    } else if (e.key === 'Tab') {
      setMenuOpen(false);
    }
  };

  if (!hasPixels || layers.length === 0) return null;

  const rowHeight = sheet ? 'min-h-11' : 'min-h-8 pointer-coarse:min-h-11';
  const iconButton = `shrink-0 flex items-center justify-center ${sheet ? 'w-11 h-11' : 'w-8 h-8 pointer-coarse:w-11 pointer-coarse:h-11'} rounded text-text-secondary hover:text-text-primary hover:bg-bg-hover cursor-pointer ${FOCUS_RING}`;
  // `focusBack`: false where the action takes the focus itself (Rename,
  // the file picker).
  type MenuKey = 'duplicate' | 'merge' | 'equipment' | 'addref' | 'reference' | 'delete' | 'up' | 'down' | 'rename';
  const runMenu = (key: MenuKey) => {
    setMenuOpen(false);
    if (key !== 'rename' && key !== 'addref') menuButtonRef.current?.focus();
    if (key === 'duplicate') duplicate();
    else if (key === 'merge') mergeDown();
    else if (key === 'equipment') addEquipment();
    else if (key === 'addref') addReference();
    else if (key === 'reference') toggleReference();
    else if (key === 'delete') remove();
    else if (key === 'up') { if (active < layers.length - 1) st().moveLayer(active, active + 1); }
    else if (key === 'down') { if (active > 0) st().moveLayer(active, active - 1); }
    else startRename();
  };
  const menuItem = (label: string, Icon: typeof Plus, key: MenuKey, o: { held?: boolean; title?: string; checked?: boolean } = {}) => (
    <button
      key={label}
      type="button"
      role={o.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
      aria-checked={o.checked}
      aria-disabled={o.held || undefined}
      title={o.title}
      data-layer-menu-item={label}
      onClick={() => runMenu(key)}
      className={`flex items-center gap-2 w-full text-left px-2 py-1.5 min-h-8 pointer-coarse:min-h-11 rounded text-xs font-mono text-text-secondary hover:bg-bg-hover hover:text-text-primary focus:bg-bg-hover cursor-pointer aria-disabled:opacity-50 ${FOCUS_RING}`}
    >
      <Icon size={14} aria-hidden="true" className="shrink-0" />
      <span className="flex-1">{label}</span>
      {o.checked && <Check size={14} aria-hidden="true" className="text-accent-amber" />}
    </button>
  );

  const footButton = `flex flex-col items-center justify-center gap-0.5 ${sheet ? 'min-h-14' : 'min-h-11'} px-1 py-1 rounded text-[10px] leading-tight font-mono text-center text-text-secondary hover:text-text-primary hover:bg-bg-hover cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed aria-disabled:opacity-40 ${FOCUS_RING}`;
  // Top layer first.
  const order = layers.map((_, i) => layers.length - 1 - i);

  // The menu, in DESIGN's order with today's words; Reference layer after
  // Add reference image, as the two sat together.
  const layerMenu = (
    <div className="relative flex">
      <button
        ref={menuButtonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        aria-controls={menuOpen ? menuId : undefined}
        aria-label={LAYER_MENU_LABEL}
        title={LAYER_MENU_LABEL}
        data-layer-menu-button={where}
        onClick={() => setMenuOpen((o) => !o)}
        className={`flex items-center justify-center ${sheet ? 'h-11 w-11' : 'h-8 w-8 pointer-coarse:h-11 pointer-coarse:w-11'} rounded text-text-secondary hover:text-text-primary hover:bg-bg-hover cursor-pointer ${menuOpen ? 'bg-bg-hover text-text-primary' : ''} ${FOCUS_RING}`}
      >
        <Ellipsis size={16} aria-hidden="true" />
      </button>
      {menuOpen && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={LAYER_MENU_LABEL}
          data-layer-menu={where}
          onKeyDown={onMenuKey}
          className="absolute right-0 top-full mt-1 z-30 flex flex-col w-60 rounded border border-border-default bg-bg-secondary p-1 shadow-lg"
        >
          {menuItem(DUPLICATE_LAYER_LABEL, Copy, 'duplicate', { held: !room, title: room ? undefined : LAYER_LIMIT_LINE })}
          {menuItem(MERGE_DOWN_LABEL, ArrowDownToLine, 'merge', { held: mergeHeld !== null, title: mergeHeld ?? undefined })}
          {menuItem(ADD_EQUIPMENT_LABEL, Shirt, 'equipment', { held: !room, title: room ? undefined : LAYER_LIMIT_LINE })}
          {menuItem(ADD_REFERENCE_IMAGE_LABEL, ImagePlus, 'addref', { held: !room })}
          {menuItem(REFERENCE_LAYER_LABEL, ScanEye, 'reference', { checked: isRef, held: isEquipment, title: isEquipment ? EQUIPMENT_NOT_REFERENCE_TITLE : undefined })}
          {menuItem(DELETE_LAYER_LABEL, Trash2, 'delete', { held: last || lockedHere, title: last ? LAST_LAYER_REASON : lockedHere ? LOCKED_DELETE_LINE : undefined })}
          {menuItem(MOVE_LAYER_UP_LABEL, ArrowUp, 'up', { held: active >= layers.length - 1 })}
          {menuItem(MOVE_LAYER_DOWN_LABEL, ArrowDown, 'down', { held: active <= 0 })}
          {menuItem(RENAME_LAYER_LABEL, PenLine, 'rename')}
        </div>
      )}
    </div>
  );

  return (
    <div role="group" aria-label={LAYERS_LABEL} data-layers-panel={where} className={`flex flex-col gap-1 ${sheet && !bare ? 'pt-2 border-t border-border-subtle' : ''}`}>
      {(!bare || !menuHost) && (
        <div className={`flex items-center ${bare ? 'justify-end' : 'justify-between'}`}>
          {!bare && <div className="text-[9px] font-mono text-text-muted uppercase tracking-wider">{LAYERS_LABEL}</div>}
          {!menuHost && layerMenu}
        </div>
      )}
      {menuHost && createPortal(layerMenu, menuHost)}
      {/* At most about 4 rows show; more scroll inside the list (DESIGN
          2026-12-21-084, AUDIT layers-l1 r1 LOW-8). */}
      <ul ref={listRef} className={`relative flex flex-col gap-0.5 overflow-y-auto overscroll-contain ${sheet ? 'max-h-[11.75rem]' : 'max-h-[8.75rem] pointer-coarse:max-h-[11.75rem]'}`}>
        {order.map((i) => {
          const l = layers[i];
          const on = i === active;
          return (
            <li key={l.id} className={`flex items-center gap-1 rounded ${on ? 'bg-accent-amber/15' : ''}`} data-layer-row={l.id}>
              <button
                type="button"
                onClick={() => st().setLayerVisible(i, !l.visible)}
                aria-label={visibilityLabel(l.name, l.visible)}
                className={iconButton}
              >
                {l.visible ? <Eye size={16} aria-hidden="true" /> : <EyeOff size={16} aria-hidden="true" className="text-text-muted" />}
              </button>
              <button
                type="button"
                onClick={() => st().setLayerLocked(i, !l.locked)}
                aria-label={lockLabel(l.name, l.locked)}
                className={iconButton}
              >
                {l.locked ? <Lock size={16} aria-hidden="true" className="text-accent-amber" /> : <LockOpen size={16} aria-hidden="true" className="text-text-muted" />}
              </button>
              {renaming && renaming.index === i ? (
                <input
                  ref={renameInput}
                  type="text"
                  value={renaming.text}
                  maxLength={64}
                  aria-label={RENAME_LAYER_LABEL}
                  onChange={(e) => setRenaming({ index: i, text: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') { e.preventDefault(); endRename(true, true); }
                    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endRename(false, true); }
                  }}
                  onBlur={() => endRename(true, false)}
                  className={`flex-1 min-w-0 ${rowHeight} px-2 rounded bg-bg-primary border border-border-default text-xs font-mono text-text-primary ${FOCUS_RING}`}
                />
              ) : (
                <button
                  type="button"
                  onClick={() => st().setActiveLayer(i)}
                  onDoubleClick={() => { st().setActiveLayer(i); renameDone.current = false; setRenaming({ index: i, text: l.name }); }}
                  aria-pressed={on}
                  aria-label={layerRowLabel(l) ?? undefined}
                  className={`flex-1 min-w-0 ${rowHeight} px-2 rounded text-left text-xs font-mono truncate cursor-pointer ${on ? 'text-accent-amber' : 'text-text-secondary hover:text-text-primary hover:bg-bg-hover'} ${l.visible ? '' : 'opacity-60'} ${FOCUS_RING}`}
                >
                  {l.name}
                  {l.role !== 'art' && <span data-layer-mark="" aria-hidden="true" className="ml-1.5 text-[10px] text-text-muted">{l.role === 'reference' ? REFERENCE_MARK : l.role === 'equipment' ? EQUIPMENT_MARK : GENERATED_MARK}</span>}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {/* "+ Add layer" stays in view; the rest are in the layer menu. */}
      <p className="flex flex-wrap items-center gap-x-1 text-[10px] font-mono leading-tight text-text-muted">
        <button type="button" onClick={add} aria-disabled={!room} aria-label={ADD_LAYER_LABEL} title={room ? undefined : LAYER_LIMIT_LINE} data-add-layer="" className={`inline-flex items-center gap-0.5 ${sheet ? 'min-h-11' : 'min-h-8 pointer-coarse:min-h-11'} pr-0.5 rounded text-text-secondary hover:text-text-primary hover:bg-bg-hover cursor-pointer aria-disabled:opacity-40 ${FOCUS_RING}`}>
          <Plus size={12} aria-hidden="true" />{ADD_LAYER_LABEL}
        </button>
        <span aria-hidden="true">·</span>
        <span>{LAYER_MENU_LINE}</span>
      </p>
      <input ref={fileInput} type="file" accept="image/png,image/webp,image/gif,image/jpeg" className="hidden" tabIndex={-1} aria-hidden="true"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void takeReference(f); }} />
      {eq && (
        <div data-equipment-block="" className="flex flex-col gap-1">
          <p className="text-[11px] font-mono leading-snug text-text-secondary">{EQUIPMENT_HINT}</p>
          <p role="status" aria-live="polite" className="text-[11px] font-mono leading-snug text-text-primary">{offsetReadout(off)}</p>
          <div className="grid grid-cols-5 gap-1">
            {NUDGES.map((n) => {
              const stopped = nudgeStopped(eq, frameId, width, height, n.dx, n.dy);
              const Icon = n.dy < 0 ? ArrowUp : n.dy > 0 ? ArrowDown : n.dx < 0 ? ArrowLeft : ArrowRight;
              // A dimmed nudge says its title when pressed (DESIGN 1.1; AUDIT
              // layers-l3 r1 L6).
              const press = () => { if (stopped) { say(EQUIPMENT_OFF_CANVAS_TITLE); return; } if (st().nudgeEquipment(n.dx, n.dy)) setLine(null); };
              return (
                <button key={n.label} type="button" onClick={press} aria-disabled={stopped || undefined} aria-label={n.heard} title={stopped ? EQUIPMENT_OFF_CANVAS_TITLE : n.label} className={footButton}>
                  <Icon size={16} aria-hidden="true" /><span aria-hidden="true">{n.word}</span>
                </button>
              );
            })}
            <button type="button" onClick={() => { if (st().resetEquipmentOffset()) setLine(null); }} aria-disabled={(off.x === 0 && off.y === 0) || undefined} aria-label={RESET_OFFSET_LABEL} title={RESET_OFFSET_LABEL} className={footButton}>
              <RotateCcw size={16} aria-hidden="true" /><span aria-hidden="true">{RESET_OFFSET_WORD}</span>
            </button>
          </div>
        </div>
      )}
      {/* With a layer hidden, Save leaves it out (DESIGN 2026-12-21-084). */}
      {someHidden(layers) && <p className="text-[11px] font-mono leading-snug text-text-muted">{SAVE_HIDDEN_LINE}</p>}
      {/* In the page while empty, so a screen reader hears it when set
          (AUDIT layers-l1 r1 LOW-6). Its scroll margin brings it into
          sight above the panel's bottom fade (r3 R3-L3). */}
      <p ref={lineRef} role="status" aria-live="polite" className="text-[11px] font-mono leading-snug text-amber-300 min-h-[1px] scroll-mb-10">{line ?? ''}</p>
    </div>
  );
}
