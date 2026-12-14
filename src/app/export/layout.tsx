import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { pageMetadata } from '@/lib/seo';

// /export's search words (DESIGN 2026-12-14-026, approved by HQ 2026-12-14-029):
// a free tool, kept in search (HQ 2026-12-14-016 ruling 3).
export const metadata: Metadata = pageMetadata(
  'Export Sprite Sheets for Unity, Godot and More | SpriteBrew',
  'Export sprite sheets for Unity, Godot, GameMaker, RPG Maker or Aseprite, or as PNG frames. Aseprite files keep frames, tags and timing. Free, no account.',
);

export default function ExportLayout({ children }: { children: ReactNode }) {
  return children;
}
