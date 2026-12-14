import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { NOINDEX, pageMetadata } from '@/lib/seo';

// /preview's title (HQ 2026-11-17-101); kept out of search (HQ 2026-12-14-016 ruling 3).
export const metadata: Metadata = { ...pageMetadata('Preview | SpriteBrew'), robots: NOINDEX };

export default function PreviewLayout({ children }: { children: ReactNode }) {
  return children;
}
