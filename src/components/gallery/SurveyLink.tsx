import { ExternalLink } from 'lucide-react';

/** The one-question survey: what sprites people want next (HQ 2026-12-03-005,
 *  -040; SUP -039). No name or email field. */
export const SURVEY_URL = 'https://tally.so/r/X5W2vO';

/** "Tell us what to make next", with its helper line (DESIGN 2026-12-03-006,
 *  in George's words). It opens the form in a new tab; the target is 24 px
 *  with a mouse and 44 px by touch, as the rest of the site. */
export default function SurveyLink({ className = '' }: { className?: string }) {
  return (
    // Two whole items that wrap: on a phone the helper goes under the link
    // as one line, not split around the link's 44 px row.
    <p className={`mt-1 flex flex-wrap items-center gap-x-1.5 text-sm text-text-muted ${className}`}>
      <a
        href={SURVEY_URL}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Tell us what to make next (opens a Tally form in a new tab)"
        className="inline-flex items-center gap-1 min-h-6 pointer-coarse:min-h-11 rounded-sm text-accent-amber underline underline-offset-2 hover:text-accent-amber-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-amber"
      >
        Tell us what to make next
        <ExternalLink size={14} aria-hidden="true" />
      </a>{' '}
      <span>One question. No name or email needed.</span>
    </p>
  );
}
