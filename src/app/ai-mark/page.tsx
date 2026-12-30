import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/seo';
import { AI_MARK_WORDS as W } from '@/lib/aiMarkWords';
import AiMarkReader from '@/components/aiMark/AiMarkReader';

export const runtime = 'edge';

export const metadata: Metadata = pageMetadata(`${W.title} | SpriteBrew`, W.intro);

/**
 * /ai-mark (specs/ai-mark.md section 3; HQ room 2026-12-29-340, -346):
 * public, no sign-in. A PNG or GIF dropped here is read in the browser and
 * what it says about itself is shown; the file stays on the device.
 */
export default function AiMarkPage() {
  return (
    <div className="max-w-2xl mx-auto px-6 py-12">
      <h1 className="text-lg font-display text-accent-amber mb-1">{W.title}</h1>
      <p className="text-sm font-mono text-text-secondary mb-8">{W.intro}</p>
      <AiMarkReader />
      <p className="mt-10 text-xs font-mono text-text-muted leading-relaxed">{W.foot}</p>
    </div>
  );
}
