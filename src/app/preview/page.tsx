'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Film, Gamepad2, UploadCloud } from 'lucide-react';
import { useSpriteStore } from '@/stores/spriteStore';
import { useSheetLeaveGuard } from '@/hooks/useSheetLeaveGuard';
import { useSheetSession } from '@/hooks/useSheetSession';
import { useTrySample } from '@/hooks/useTrySample';
import TrySample from '@/components/sprites/TrySample';
import SheetRestoreBanner from '@/components/sprites/SheetRestoreBanner';
import AnimationPlayer from '@/components/sprites/AnimationPlayer';
import DemoArea from '@/components/sprites/DemoArea';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';

type Tab = 'demo' | 'player';

export default function PreviewPage() {
  useSheetLeaveGuard();
  const sheetSession = useSheetSession();
  const animations = useSpriteStore((s) => s.animations);
  const hasSheet = useSpriteStore((s) => s.spriteSheet !== null);
  const { loadSample, loading: sampleLoading } = useTrySample();
  const frameDataUrls = useSpriteStore((s) => s.frameDataUrls);

  const hasData = animations.length > 0 && animations.some((a) => a.frames.length > 0);
  const [tab, setTab] = useState<Tab>('demo');

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Header */}
      <div>
        <h1 className="font-display text-sm text-accent-amber mb-2">Preview & Play</h1>
        <p className="text-sm font-mono text-text-secondary">
          Test your sprite animations in a live sandbox, or step through frames
          in the animation player.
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

      {/* Tabs + content */}
      {hasData && (
        <>
          {/* Tab bar */}
          <div className="flex gap-1 rounded-lg bg-bg-secondary p-1 w-fit">
            <button
              onClick={() => setTab('demo')}
              className={`flex items-center gap-2 px-4 py-2 rounded-md text-xs font-mono cursor-pointer transition-colors
                pointer-coarse:min-h-11 pointer-coarse:min-w-11
                ${tab === 'demo'
                  ? 'bg-accent-amber text-bg-primary'
                  : 'text-text-secondary hover:text-text-primary hover:bg-bg-hover'
                }`}
            >
              <Gamepad2 size={14} />
              Demo Area
            </button>
            <button
              onClick={() => setTab('player')}
              className={`flex items-center gap-2 px-4 py-2 rounded-md text-xs font-mono cursor-pointer transition-colors
                pointer-coarse:min-h-11 pointer-coarse:min-w-11
                ${tab === 'player'
                  ? 'bg-accent-amber text-bg-primary'
                  : 'text-text-secondary hover:text-text-primary hover:bg-bg-hover'
                }`}
            >
              <Film size={14} />
              Animation Player
            </button>
          </div>

          {/* Tab content */}
          <div className="rounded-lg border border-border-default bg-bg-surface p-6">
            {tab === 'demo' && <DemoArea frameDataUrls={frameDataUrls} />}
            {tab === 'player' && <AnimationPlayer frameDataUrls={frameDataUrls} />}
          </div>

          {/* Continue to Export — the flow's final step. Mirrors the
              "Continue to Preview" row on /upload so the user always has a
              forward path instead of relying on the sidebar. */}
          <div className="flex flex-wrap justify-end items-center gap-3">
            <Link href="/export">
              <Button size="lg">
                Continue to Export
                <ArrowRight size={16} />
              </Button>
            </Link>
          </div>
        </>
      )}
    </div>
  );
}
