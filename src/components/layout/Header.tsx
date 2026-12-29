'use client';

import type { RefObject } from 'react';
import { usePathname } from 'next/navigation';
import { Menu } from 'lucide-react';

const PAGE_TITLES: Record<string, string> = {
  '/': 'Dashboard',
  '/upload': 'Upload & Slice',
  '/preview': 'Preview & Play',
  '/export': 'Export',
  '/gallery': 'Gallery',
  '/resize': 'Resize',
  '/generate': 'AI Generate',
  '/buy-tokens': 'Buy Tokens',
  '/refund-policy': 'Refund Policy',
  '/updates': 'Updates',
  '/help': 'Help',
};

interface HeaderProps {
  onMenuClick: () => void;
  /** Whether the navigation drawer is open (phones and tablets). */
  menuOpen: boolean;
  /** Focus comes back here when the drawer closes (external audit SB-18). */
  menuButtonRef: RefObject<HTMLButtonElement | null>;
}

export default function Header({ onMenuClick, menuOpen, menuButtonRef }: HeaderProps) {
  const pathname = usePathname();
  const title = PAGE_TITLES[pathname] ?? 'SpriteBrew';

  return (
    // `relative z-10`: the header has its own level above the page, so
    // <main> (positioned, see AppShell) and its scrolled content stay under
    // it (AUDIT window-scroll r1, finding 1). The fixed overlays inside
    // <main> have their own z-index and stay above it.
    <header className="relative z-10 flex h-[var(--header-height)] items-center gap-4 border-b border-border-default bg-bg-secondary/50 px-6 backdrop-blur-sm">
      <button
        ref={menuButtonRef}
        type="button"
        onClick={onMenuClick}
        aria-label="Menu"
        aria-expanded={menuOpen}
        aria-controls="app-sidebar"
        className="lg:hidden p-1.5 rounded text-text-muted hover:text-text-primary hover:bg-bg-hover cursor-pointer pointer-coarse:min-h-11 pointer-coarse:min-w-11 inline-flex items-center justify-center"
      >
        <Menu size={20} aria-hidden="true" />
      </button>
      {/* The page's name, not a heading: each page has its own h1 (AUDIT
          home-words-r1: two "Export" h1s on /export, and the same on every
          page). */}
      <p className="text-sm font-mono font-medium text-text-primary tracking-wide">
        {title}
      </p>
      {/* A page's own control for this bar, put here by a portal: the
          Gallery's "Show 2 new" (DESIGN 2026-11-14-278). */}
      <div id="header-actions" className="flex min-w-0 items-center" />
      <div className="ml-auto flex items-center gap-3">
        <span className="hidden sm:inline-flex items-center gap-1.5 text-[10px] font-mono text-text-muted uppercase tracking-widest">
          <span className="w-1.5 h-1.5 rounded-full bg-accent-teal animate-pulse" />
          Ready
        </span>
      </div>
    </header>
  );
}
