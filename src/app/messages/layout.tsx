import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { NOINDEX, pageMetadata } from '@/lib/seo';

// Help & messages (specs/support-inbox.md draft 8, 4.2): a person's own
// conversations with us, kept out of search.
export const metadata: Metadata = { ...pageMetadata('Help & messages | SpriteBrew'), robots: NOINDEX };

export default function MessagesLayout({ children }: { children: ReactNode }) {
  return children;
}
