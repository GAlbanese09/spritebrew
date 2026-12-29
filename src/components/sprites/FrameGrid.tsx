'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import { Pencil } from 'lucide-react';
import { useSpriteStore } from '@/stores/spriteStore';
import PixelEditor, { type OnionSources } from './PixelEditor';
import LeftoverBackground, { type CleanedSheet } from './LeftoverBackground';
import type { KeyName } from '@/lib/keyResidue';
import { DRAG_TILE_STYLE, startFrameDrag, useFrameDrag, useLastFrameDrop, useLastMissedFrameDrop } from './frameDrag';
import { onionFrameList, onionNeighbours } from '@/lib/onionSkin';
import { useGroupEditor } from './useGroupEditor';
import { framesSource } from '@/lib/aiMarkFile';

interface FrameGridProps {
  /** Map from frame ID → data URL for display */
  frameDataUrls: Map<string, string>;
  /** The page's guarded commit (the one Align frames uses). With it, the
   *  card shows the leftover background strip, whose Clean and Undo write
   *  the frames through it. */
  onCommit?: (prepare: () => Promise<CleanedSheet | null>) => Promise<boolean>;
  /** The keys the page knows were the background, for the strip. */
  knownBackground?: ReadonlySet<KeyName>;
}

const NOTHING_KNOWN: ReadonlySet<KeyName> = new Set();

export default function FrameGrid({ frameDataUrls, onCommit, knownBackground = NOTHING_KNOWN }: FrameGridProps) {
  const spriteSheet = useSpriteStore((s) => s.spriteSheet);
  // The sheet's AI mark source goes with a frame into the editor (specs/ai-mark.md),
  // edited when a person saved that frame before (REV-AIM-L3).
  const sheetAi = useSpriteStore((s) => s.sheetAi);
  const sheetEdited = useSpriteStore((s) => s.sheetEdited);
  const selectedFrames = useSpriteStore((s) => s.selectedFrames);
  const setSelectedFrames = useSpriteStore((s) => s.setSelectedFrames);
  const toggleFrameSelection = useSpriteStore((s) => s.toggleFrameSelection);
  const updateFrameData = useSpriteStore((s) => s.updateFrameData);

  const [editingFrameId, setEditingFrameId] = useState<string | null>(null);
  // ED-11: a frame in an animation group opens with its whole group, that
  // frame active; a frame in no group opens alone, as before.
  const groupEditor = useGroupEditor();
  const editFrame = useCallback((frameId: string) => {
    const groups = useSpriteStore.getState().animations;
    const g = groups.find((a) => a.frames.some((f) => f.id === frameId));
    if (g && groupEditor.open(g.id, g.frames.findIndex((f) => f.id === frameId))) return;
    setEditingFrameId(frameId);
  }, [groupEditor]);
  // Each frame's pencil, so closing the editor gives the focus back to the
  // one that opened it (SB-03, the outside audit of Nov 24, 2026).
  const pencilRefs = useRef(new Map<string, HTMLButtonElement>());
  const closeEditor = useCallback((frameId: string | null) => {
    setEditingFrameId(null);
    if (frameId) requestAnimationFrame(() => pencilRefs.current.get(frameId)?.focus());
  }, []);
  // The strip's "Show where" marks, one image per frame id, drawn over the
  // thumbnails; null when they are off.
  const [leftoverMarks, setLeftoverMarks] = useState<Map<string, string> | null>(null);
  const drag = useFrameDrag();
  const draggingFrameId = drag?.source.kind === 'grid' ? drag.source.frameId : null;
  // After the first drag that ends over nothing, say where to drop, until a
  // drop lands.
  const lastMissAt = useLastMissedFrameDrop();
  const lastDrop = useLastFrameDrop();
  const showDropHint = lastMissAt > 0 && (!lastDrop || lastDrop.at < lastMissAt);

  const allFrames = useMemo(() => spriteSheet?.animations.flatMap((a) => a.frames) ?? [], [spriteSheet]);

  const handleFrameClick = useCallback(
    (frameId: string, index: number, e: React.MouseEvent) => {
      if (e.shiftKey && selectedFrames.length > 0) {
        const lastSelected = selectedFrames[selectedFrames.length - 1];
        const lastIdx = allFrames.findIndex((f) => f.id === lastSelected);
        const start = Math.min(lastIdx, index);
        const end = Math.max(lastIdx, index);
        const rangeIds = allFrames.slice(start, end + 1).map((f) => f.id);
        const merged = new Set([...selectedFrames, ...rangeIds]);
        setSelectedFrames(Array.from(merged));
      } else if (e.ctrlKey || e.metaKey) {
        toggleFrameSelection(frameId);
      } else {
        setSelectedFrames([frameId]);
      }
    },
    [allFrames, selectedFrames, setSelectedFrames, toggleFrameSelection]
  );

  const handleEditSave = useCallback(
    (newDataUrl: string) => {
      if (editingFrameId) {
        updateFrameData(editingFrameId, newDataUrl);
        closeEditor(editingFrameId);
      }
    },
    [editingFrameId, updateFrameData, closeEditor]
  );

  const editingFrame = editingFrameId ? allFrames.find((f) => f.id === editingFrameId) : null;
  const editingAi = editingFrameId ? framesSource(sheetAi, sheetEdited, [editingFrameId]) : null;
  const editingDataUrl = editingFrameId ? frameDataUrls.get(editingFrameId) : null;

  // Onion skin (W2): the frames before and after the edited one, nearest
  // first, no wrap. Its own animation group when it sits exactly once in
  // exactly one group (a direction row of a 4-direction sheet, say);
  // otherwise the sheet's order. A frame with no image yet keeps its place
  // as null, so distances stay right. Undefined when it has none.
  const groups = useSpriteStore((s) => s.animations);
  const editingOnion = useMemo<OnionSources | undefined>(() => {
    if (!editingFrameId || !spriteSheet) return undefined;
    const list = onionFrameList(groups, spriteSheet.animations, editingFrameId);
    if (!list) return undefined;
    const { back, ahead } = onionNeighbours(list, editingFrameId);
    if (back.length + ahead.length === 0) return undefined;
    const url = (f: { id: string }) => frameDataUrls.get(f.id) ?? null;
    return { back: back.map(url), ahead: ahead.map(url) };
  }, [editingFrameId, spriteSheet, groups, frameDataUrls]);

  if (allFrames.length === 0) return null;

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <label className="text-xs font-mono text-text-secondary uppercase tracking-wider">
          Frames
        </label>
        <div className="flex items-center gap-3">
          {selectedFrames.length > 0 && (
            <span className="text-xs font-mono text-accent-amber">
              {selectedFrames.length} selected
            </span>
          )}
          <button
            onClick={() => setSelectedFrames(allFrames.map((f) => f.id))}
            className="text-[10px] font-mono text-text-muted hover:text-text-primary cursor-pointer pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:inline-flex pointer-coarse:items-center pointer-coarse:justify-center"
          >
            Select all
          </button>
          {selectedFrames.length > 0 && (
            <button
              onClick={() => setSelectedFrames([])}
              className="text-[10px] font-mono text-text-muted hover:text-text-primary cursor-pointer pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:inline-flex pointer-coarse:items-center pointer-coarse:justify-center"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      <p className="text-[10px] font-mono text-text-muted mb-3">
        Tip: drag a frame into Animations, or select several and press Assign. A frame can be used more than once.
      </p>
      {showDropHint && (
        <p className="text-[10px] font-mono text-accent-amber mb-3" role="status">
          Drop frames on the Animations panel below.
        </p>
      )}

      {onCommit && spriteSheet && (
        <LeftoverBackground
          key={spriteSheet.id}
          sheet={spriteSheet}
          frameDataUrls={frameDataUrls}
          selectedFrames={selectedFrames}
          onCommit={onCommit}
          onMarks={setLeftoverMarks}
          knownBackground={knownBackground}
        />
      )}

      <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(72px, 1fr))' }}>
        {allFrames.map((frame, idx) => {
          const selected = selectedFrames.includes(frame.id);
          const dataUrl = frameDataUrls.get(frame.id);

          return (
            // Dragging a tile into an animation group inserts a copy there;
            // the frame stays here so it can be used again.
            <div
              key={frame.id}
              className={`group relative pointer-fine:cursor-grab ${draggingFrameId === frame.id ? 'opacity-50' : ''}`}
              style={DRAG_TILE_STYLE}
              onPointerDown={(e) => startFrameDrag(e, { kind: 'grid', frameId: frame.id })}
            >
              <button
                onClick={(e) => handleFrameClick(frame.id, idx, e)}
                className={`
                  flex flex-col items-center rounded p-1 transition-all duration-100 cursor-pointer w-full
                  ${
                    selected
                      ? 'ring-2 ring-accent-amber bg-accent-amber-glow'
                      : 'hover:bg-bg-hover'
                  }
                `}
              >
                {/* Checkerboard + frame */}
                <div
                  className="relative w-16 h-16 rounded border overflow-hidden"
                  style={{
                    borderColor: selected
                      ? 'var(--accent-amber)'
                      : 'rgba(255,255,255,0.1)',
                    backgroundImage:
                      'linear-gradient(45deg, #e0e0e0 25%, transparent 25%), linear-gradient(-45deg, #e0e0e0 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e0e0e0 75%), linear-gradient(-45deg, transparent 75%, #e0e0e0 75%)',
                    backgroundSize: '8px 8px',
                    backgroundPosition: '0 0, 0 4px, 4px -4px, -4px 0',
                    backgroundColor: '#fff',
                  }}
                >
                  {dataUrl && (
                    <img
                      src={dataUrl}
                      alt={`Frame ${idx + 1}`}
                      draggable={false}
                      className="absolute inset-0 w-full h-full object-contain pixel-art-render"
                      style={{ imageRendering: 'pixelated' }}
                    />
                  )}
                  {leftoverMarks?.get(frame.id) && (
                    <span
                      aria-hidden
                      data-leftover-marks
                      className="absolute inset-0 pointer-events-none bg-contain bg-center bg-no-repeat"
                      style={{ backgroundImage: `url(${leftoverMarks.get(frame.id)})`, imageRendering: 'pixelated' }}
                    />
                  )}
                </div>
                <span
                  className={`mt-1 text-[10px] font-mono ${
                    selected ? 'text-accent-amber' : 'text-text-muted group-hover:text-text-primary'
                  }`}
                >
                  {idx + 1}
                </span>
              </button>

              {/* Edit-pixel: sibling to selector button (avoids nested
                  <button> hydration error). Positioned to land in the same
                  pixel spot as the original overlay: button p-1 = 4px +
                  checkerboard's original top-0.5/right-0.5 = 2px, so 6px = 1.5.
                  With a mouse it shows on hover, and when its frame has the
                  keyboard focus; it is see-through, never display:none, so
                  Tab reaches it (SB-03). Its name says which frame. */}
              <button
                ref={(el) => {
                  if (el) pencilRefs.current.set(frame.id, el);
                  else pencilRefs.current.delete(frame.id);
                }}
                data-frame-drag-ignore
                onClick={(e) => {
                  e.stopPropagation();
                  editFrame(frame.id);
                }}
                aria-label={`Edit frame ${idx + 1}`}
                title={`Edit frame ${idx + 1}`}
                className="group/pencil absolute top-1.5 right-1.5 w-5 h-5 pointer-coarse:-top-1.5 pointer-coarse:-right-1.5 pointer-coarse:w-11 pointer-coarse:h-11 flex pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:group-focus-within:opacity-100 items-center justify-center cursor-pointer"
              >
                {/* By touch the button is 44 px, centred on the box, so the
                    box stays where it was and 6 px of the button sits in the
                    grid's gap (AUDIT 2026-11-30-043 M1). */}
                <span aria-hidden className="w-5 h-5 flex items-center justify-center rounded bg-bg-primary/80 border border-border-default text-text-muted group-hover/pencil:text-accent-amber group-hover/pencil:bg-bg-primary">
                  <Pencil size={10} />
                </span>
              </button>
            </div>
          );
        })}
      </div>

      <p className="mt-3 text-[10px] font-mono text-text-muted">
        Click to select &middot; Shift+click for range &middot; Ctrl+click to toggle &middot; Pencil icon to edit
      </p>

      {/* Pixel Editor Modal */}
      {editingFrameId && editingFrame && editingDataUrl && (
        <PixelEditor
          frameDataUrl={editingDataUrl}
          frameWidth={editingFrame.width}
          frameHeight={editingFrame.height}
          onSave={handleEditSave}
          onClose={() => closeEditor(editingFrameId)}
          source={editingAi ? { kind: 'sheet-import', aiMark: editingAi } : { kind: 'sheet-import' }}
          onion={editingOnion}
          refusalPlace="plain"
        />
      )}
      {groupEditor.element}
    </div>
  );
}
