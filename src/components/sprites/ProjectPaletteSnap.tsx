'use client';

/**
 * The project palette on Upload & Slice, slice P3 (DESIGN's spec
 * specs/project-palette.md section 2; build/project-palette-3-plan.md):
 * after slicing or reading, one notice under the sheet with the button
 * "Snap to project palette". It snaps every frame, and the sheet itself, to
 * the project palette, through the page's one commit (as Align frames and
 * the leftover clean do), then reads "Snapped to {name}: {n} colors
 * changed." with Undo. Undo is offered only while the frames are the ones it
 * committed. Nothing shows without a project palette (DESIGN 2026-12-21-015).
 */

import { useCallback, useState } from 'react';
import Button from '@/components/ui/Button';
import type { AlignedSheet } from '@/components/sprites/AlignFramesPanel';
import type { SpriteSheet } from '@/lib/types';
import { SNAP_BUTTON, UNDO_LABEL, colorsChangedAcross, snappedLine } from '@/lib/snapNewArt';
import { snapPicture, useNewArtSetting } from '@/lib/snapPicture';
import { useSpriteStore } from '@/stores/spriteStore';

interface ProjectPaletteSnapProps {
  sheet: SpriteSheet;
  frameDataUrls: Map<string, string>;
  /** The page's commit: runs `prepare`, then puts its sheet and frames in
   *  the store unless something else changed them first. */
  onCommit: (prepare: () => Promise<AlignedSheet | null>) => Promise<boolean>;
  /** Read the setting again when this changes (a palette adopted here). */
  readAgain?: unknown;
}

interface Snapped {
  sheetId: string;
  /** The frames this snap committed. */
  urls: Map<string, string>;
  before: AlignedSheet;
  line: string;
}

const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-amber';

export default function ProjectPaletteSnap({ sheet, frameDataUrls, onCommit, readAgain = null }: ProjectPaletteSnapProps) {
  const newArt = useNewArtSetting(readAgain);
  const [snapped, setSnapped] = useState<Snapped | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  const open = snapped !== null && snapped.sheetId === sheet.id && snapped.urls === frameDataUrls;

  const handleSnap = useCallback(async () => {
    const palette = newArt.palette;
    if (!palette || busy) return;
    setBusy(true);
    try {
      const colors = palette.colors;
      const before: AlignedSheet = { sourceImage: sheet.sourceImage, urls: frameDataUrls };
      let made: { urls: Map<string, string>; n: number } | null = null;
      const applied = await onCommit(async () => {
        const urls = new Map(frameDataUrls);
        const changed: ReadonlySet<number>[] = [];
        for (const [id, url] of frameDataUrls) {
          const r = await snapPicture(url, colors);
          urls.set(id, r.url);
          changed.push(r.changedColors);
        }
        const whole = await snapPicture(sheet.sourceImage, colors);
        made = { urls, n: colorsChangedAcross(changed) };
        return { sourceImage: whole.url, urls };
      });
      const done = made as { urls: Map<string, string>; n: number } | null;
      if (applied && done && useSpriteStore.getState().frameDataUrls === done.urls) {
        const line = snappedLine(palette.name, done.n);
        setSnapped({ sheetId: sheet.id, urls: done.urls, before, line });
        setSaid(line);
      }
    } catch {
      // A frame that cannot be read leaves the sheet as it was.
    } finally {
      setBusy(false);
    }
  }, [newArt.palette, busy, sheet, frameDataUrls, onCommit]);

  const handleUndo = useCallback(async () => {
    const last = snapped;
    if (!last || busy) return;
    setBusy(true);
    try {
      const applied = await onCommit(async () => (useSpriteStore.getState().frameDataUrls === last.urls ? last.before : null));
      if (applied) {
        setSnapped(null);
        setSaid('');
      }
    } finally {
      setBusy(false);
    }
  }, [snapped, busy, onCommit]);

  if (!newArt.palette || newArt.palette.colors.length === 0) return null;
  return (
    <div className="rounded-lg border border-border-default bg-bg-surface px-4 py-3 [overflow-wrap:anywhere]">
      {open && snapped ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="text-xs font-mono text-text-secondary">{snapped.line}</p>
          <Button variant="ghost" size="sm" onClick={handleUndo} disabled={busy} className={`md:h-8 pointer-coarse:min-h-11 ${FOCUS}`}>
            {UNDO_LABEL}
          </Button>
        </div>
      ) : (
        <Button variant="secondary" size="sm" onClick={handleSnap} disabled={busy} data-fix="snap" className={`md:h-8 pointer-coarse:min-h-11 ${FOCUS}`}>
          {SNAP_BUTTON}
        </Button>
      )}
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">{said}</span>
    </div>
  );
}
