'use client';

import Link from 'next/link';
import { UploadCloud } from 'lucide-react';
import { useSpriteStore } from '@/stores/spriteStore';
import { useSheetLeaveGuard } from '@/hooks/useSheetLeaveGuard';
import { useSheetSession } from '@/hooks/useSheetSession';
import { useTrySample } from '@/hooks/useTrySample';
import TrySample from '@/components/sprites/TrySample';
import SheetRestoreBanner from '@/components/sprites/SheetRestoreBanner';
import ExportConfig from '@/components/sprites/ExportConfig';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';

export default function ExportPage() {
  useSheetLeaveGuard();
  const sheetSession = useSheetSession();
  const animations = useSpriteStore((s) => s.animations);
  const hasSheet = useSpriteStore((s) => s.spriteSheet !== null);
  const { loadSample, loading: sampleLoading } = useTrySample();

  const hasData = animations.length > 0 && animations.some((a) => a.frames.length > 0);

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Header */}
      <div>
        <h1 className="font-display text-sm text-accent-amber mb-2">Export</h1>
        <p className="text-sm font-mono text-text-secondary">
          Generate here, polish anywhere. Export your sprite sheets in the format
          your game engine expects: Unity, Godot, GameMaker, RPG Maker, Aseprite or
          raw PNG frames. The .aseprite file keeps your frames, tags and timing, so
          you can carry on in Aseprite.
        </p>
      </div>

      {/* A reload emptied the store: offer the session saved on this device. */}
      {sheetSession.offerRestore && (
        <SheetRestoreBanner
          restoring={sheetSession.restoring}
          onRestore={() => void sheetSession.restore()}
          onDiscard={sheetSession.discard}
        />
      )}

      {/* Empty state */}
      {!hasData && (
        <Card className="flex flex-col items-center justify-center py-16 border-dashed">
          <div className="flex items-center justify-center w-14 h-14 rounded-lg bg-bg-elevated mb-4">
            <UploadCloud size={28} className="text-text-muted" />
          </div>
          {/* A sheet with no animation with frames (what a restore of such a
              sheet leaves) says what to do next. */}
          <p className="text-sm font-mono text-text-secondary mb-3 max-w-md text-center px-4">
            {hasSheet
              ? 'Your sheet is loaded, but it has no animations yet. Group frames into an animation on Upload, then come back.'
              : 'No sprite data loaded.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Link href="/upload">
              <Button variant="secondary" size="md" className="pointer-coarse:min-h-11 pointer-coarse:min-w-11">
                Go to Upload
              </Button>
            </Link>
            {/* With nothing loaded, the sample is a second way in (SB-12). */}
            {!hasSheet && <TrySample onTry={() => void loadSample()} loading={sampleLoading} />}
          </div>
        </Card>
      )}

      {/* Export configuration */}
      {hasData && (
        <div className="rounded-lg border border-border-default bg-bg-surface p-6">
          <ExportConfig />
        </div>
      )}
    </div>
  );
}
