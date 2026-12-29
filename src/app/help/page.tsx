import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/seo';
import { HELP_MARKDOWN } from '@/content/helpPage';
import { faqStructuredData, parseHelp } from '@/lib/helpContent';
import HelpAnswers from '@/components/help/HelpAnswers';

export const runtime = 'edge';

// DESIGN design/tickets/help-page.md section 1 (approved HQ 2026-12-29-150).
const LEAD = 'Answers to what people ask most. Each one has its own link.';

export const metadata: Metadata = pageMetadata('Help · SpriteBrew', LEAD);

const content = parseHelp(HELP_MARKDOWN);

/** /help: signed out or in, every answer in the HTML at load, with FAQPage
 *  structured data in the same words (section 2). */
export default function HelpPage() {
  // "<" escaped, so no answer's text can close the script.
  const structured = JSON.stringify(faqStructuredData(content)).replace(/</g, '\\u003c');
  return (
    <div className="max-w-2xl mx-auto px-6 py-12">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: structured }} />
      <h1 className="text-lg font-display text-accent-amber mb-1">Help</h1>
      <p className="text-sm font-mono text-text-secondary mb-8">{LEAD}</p>
      <HelpAnswers content={content} />
    </div>
  );
}
