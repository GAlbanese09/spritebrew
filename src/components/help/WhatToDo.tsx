import { TEXT_LINK } from '@/lib/textLink';

/**
 * "What to do": the small link after a dead-end line, to the help answer
 * that says what to do next (DESIGN design/tickets/help-page.md section 4,
 * approved HQ 2026-12-29-150). Each link names an answer from
 * HELP_LINKS, and scripts/help-page-test.mjs fails if one points to an
 * answer the page does not have.
 */
export const HELP_LINKS = {
  whereIsMyWork: 'where-is-my-work',
  leftoverBackground: 'leftover-background',
  generationFailed: 'generation-failed',
  checkSheet: 'check-sheet',
  export: 'export',
  uploadFormats: 'upload-formats',
} as const;

export type HelpLink = (typeof HELP_LINKS)[keyof typeof HELP_LINKS];

export default function WhatToDo({ to, className = '' }: { to: HelpLink; className?: string }) {
  return (
    <a href={`/help#${to}`} className={`${TEXT_LINK} whitespace-nowrap ${className}`}>
      What to do
    </a>
  );
}
