import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { NOINDEX } from '@/lib/seo';

// The support inbox's admin side (specs/support-inbox.md draft 9, 4.3): for
// the inbox's owner and, once it is turned on, its reader. Kept out of
// search, with no canonical address.
export const metadata: Metadata = { title: 'Support inbox | SpriteBrew', robots: NOINDEX };

export default function AdminInboxLayout({ children }: { children: ReactNode }) {
  return children;
}
