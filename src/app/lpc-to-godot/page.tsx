import type { Metadata } from 'next';
import Link from 'next/link';
import { pageMetadata } from '@/lib/seo';
import { LPC_WORDS as W } from '@/lib/lpcWords';
import LpcToGodot from '@/components/lpc/LpcToGodot';

export const runtime = 'edge';

export const metadata: Metadata = pageMetadata(W.metaTitle, W.metaDescription);

/**
 * /lpc-to-godot (DESIGN design/tickets/lpc-to-godot.md, approved in HQ room
 * 2026-12-29-410): public, no sign-in. An LPC sheet dropped here becomes
 * Godot 4 files in the browser; the sheet and any credits file stay on the
 * device and go into the zip as they came. Four short answers under the
 * tool, in the Help page's details.
 */
export default function LpcToGodotPage() {
  return (
    <div className="max-w-5xl mx-auto px-6 py-12">
      <h1 className="text-lg font-display text-accent-amber mb-1">{W.title}</h1>
      <p className="text-sm font-mono text-text-secondary mb-8 max-w-2xl">{W.intro}</p>
      <LpcToGodot />
      <div className="mt-12 max-w-2xl space-y-2">
        {W.answers.map((item) => (
          <details key={item.q} className="rounded-lg border border-border-default bg-bg-surface">
            <summary className="cursor-pointer min-h-11 flex items-center px-4 text-sm font-mono text-text-primary">{item.q}</summary>
            <p className="px-4 pb-4 text-xs font-mono text-text-secondary leading-relaxed">
              {item.href ? <Link href={item.href} className="text-accent-amber underline underline-offset-2">{item.a}</Link> : item.a}
            </p>
          </details>
        ))}
      </div>
    </div>
  );
}
