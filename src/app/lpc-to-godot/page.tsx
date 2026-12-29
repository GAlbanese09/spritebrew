import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/seo';
import { LPC_WORDS as W } from '@/lib/lpcWords';
import LpcToGodot from '@/components/lpc/LpcToGodot';

export const runtime = 'edge';

export const metadata: Metadata = pageMetadata(W.metaTitle, W.metaDescription);

/**
 * /lpc-to-godot (HQ room 2026-12-29-404 item 3, -407): public, no sign-in.
 * An LPC sheet dropped here becomes Godot 4 files in the browser; the sheet
 * and any credits file stay on the device and go into the zip as they came.
 */
export default function LpcToGodotPage() {
  return (
    <div className="max-w-2xl mx-auto px-6 py-12">
      <h1 className="text-lg font-display text-accent-amber mb-1">{W.title}</h1>
      <p className="text-sm font-mono text-text-secondary mb-8">{W.intro}</p>
      <LpcToGodot />
      <div className="mt-10 space-y-2 text-xs font-mono text-text-muted leading-relaxed">
        <p>{W.licenses}</p>
        <p>{W.notTheProject}</p>
      </div>
    </div>
  );
}
