import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { pageMetadata } from '@/lib/seo';

// /editor's search words (DESIGN 2026-12-14-026, approved by HQ 2026-12-14-029):
// a free tool, kept in search (HQ 2026-12-14-016 ruling 3).
export const metadata: Metadata = pageMetadata(
  'Free Pixel Art Editor: Draw and Fix Sprites | SpriteBrew',
  'Edit pixel art sprites in your browser: pencil, fill, select, line, color tools and Magic fix for specks. Start blank or open a PNG. Free, no account.',
);

export default function EditorLayout({ children }: { children: ReactNode }) {
  return children;
}
