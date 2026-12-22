'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { CURRENT_VERSION, entryPieces, releaseLabel, releasesSince, type Release } from '@/lib/changelog';
import { TEXT_LINK } from '@/lib/textLink';
import { edgeTrapTarget } from '@/lib/edgeTrap';

/**
 * "What's New" modal.
 *
 * Shows when a visitor returns after a new release, with only the releases
 * newer than the version stored at their last visit, and a link to the full
 * list on /updates. First-ever visitors don't see it (they are already on the
 * latest version, so there is nothing to announce to them).
 */

const STORAGE_KEY = 'spritebrew_seen_version';

export default function WhatsNew() {
  const [releases, setReleases] = useState<Release[]>([]);
  const open = releases.length > 0;
  // A dialog (PILOT 2026-11-25-135; DESIGN 2026-11-30-027): focus starts on
  // "Got it!", stays inside while open, and goes back where it was.
  const dialogRef = useRef<HTMLDivElement>(null);
  const gotItRef = useRef<HTMLButtonElement>(null);
  const returnFocusRef = useRef<Element | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      // First-ever visitors (no stored value) get silently marked as up to date.
      if (stored === null) {
        localStorage.setItem(STORAGE_KEY, CURRENT_VERSION);
        return;
      }
      if (stored === CURRENT_VERSION) return;
      // A stored version past this one (after a rollback) is left as it is,
      // so rolling forward again does not show the same notes twice.
      const unseen = releasesSince(stored);
      if (unseen.length > 0) setReleases(unseen);
    } catch {
      // localStorage unavailable: don't show the modal
    }
  }, []);

  const handleDismiss = useCallback(() => {
    try {
      localStorage.setItem(STORAGE_KEY, CURRENT_VERSION);
    } catch {
      // ignore
    }
    setReleases([]);
    const back = returnFocusRef.current;
    returnFocusRef.current = null;
    if (back instanceof HTMLElement) back.focus();
  }, []);

  // On open: remember where focus was, and start on "Got it!". Escape closes
  // it, as "Got it!" does.
  useEffect(() => {
    if (!open) return;
    returnFocusRef.current = document.activeElement;
    gotItRef.current?.focus();
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); handleDismiss(); return; }
      // Tab and Shift+Tab stay inside, on the window, so focus that left the
      // dialog (a click on its backdrop or its text) comes back in too
      // (AUDIT 2026-11-30-043 L1).
      if (e.key === 'Tab' && dialogRef.current) {
        const dialog = dialogRef.current;
        const stops = [...dialog.querySelectorAll<HTMLElement>('button, a[href]')];
        const active = document.activeElement as HTMLElement | null;
        const to = edgeTrapTarget(stops, active, dialog.contains(active), e.shiftKey);
        if (to) { e.preventDefault(); to.focus(); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, handleDismiss]);


  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/70 animate-[whatsNewFadeIn_0.2s_ease-out]"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="whats-new-title"
        className="relative w-full max-w-lg max-h-[70vh] flex flex-col rounded-xl border shadow-2xl animate-[whatsNewSlideUp_0.3s_ease-out]"
        style={{ backgroundColor: '#1e1a16', borderColor: '#3a3430' }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-5 py-4 border-b flex-shrink-0"
          style={{ borderColor: '#3a3430' }}
        >
          <div>
            <h2 id="whats-new-title" className="text-sm font-mono font-semibold text-accent-amber">
              <span aria-hidden="true">🧪</span> What&apos;s New in SpriteBrew
            </h2>
            <p className="text-xs font-mono text-text-muted mt-0.5 uppercase tracking-wider">
              Version {CURRENT_VERSION}
            </p>
          </div>
          <button
            onClick={handleDismiss}
            aria-label="Close"
            className="p-1.5 rounded pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:inline-flex pointer-coarse:items-center pointer-coarse:justify-center text-text-muted hover:text-text-primary hover:bg-bg-hover cursor-pointer transition-colors"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        {/* What changed since the last visit, scrollable */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
          {releases.map((release, index) => (
            <section key={release.version} className="space-y-3">
              <div className={`flex items-center gap-2 pb-1 ${index === 0 ? 'pt-0' : 'pt-3'}`}>
                {/* A long label wraps, centered (0.7.0's ran past the dialog at 390 px). */}
                <div className="h-px min-w-4 flex-1" style={{ backgroundColor: '#3a3430' }} />
                <span className="text-xs font-mono text-text-muted uppercase tracking-wider text-center text-balance">
                  {releaseLabel(release)}
                </span>
                <div className="h-px min-w-4 flex-1" style={{ backgroundColor: '#3a3430' }} />
              </div>
              {release.entries.map((entry, i) => (
                <div key={`${release.version}-${i}`} className="flex items-start gap-3">
                  <div className="flex-shrink-0 text-xl leading-none pt-0.5">
                    {entry.emoji}
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="text-xs font-mono font-semibold text-text-primary">
                      {entry.title}
                    </h3>
                    <p className="text-xs font-mono text-text-muted leading-relaxed mt-0.5">
                      {entryPieces(entry).map((s, k) =>
                        s.href ? (
                          <a key={k} href={s.href} onClick={handleDismiss} className={TEXT_LINK}>
                            {s.text}
                          </a>
                        ) : (
                          <span key={k}>{s.text}</span>
                        )
                      )}
                    </p>
                  </div>
                </div>
              ))}
            </section>
          ))}
        </div>

        {/* Footer action */}
        <div
          className="px-5 py-4 border-t flex-shrink-0"
          style={{ borderColor: '#3a3430' }}
        >
          <button
            ref={gotItRef}
            onClick={handleDismiss}
            className="w-full px-4 py-2.5 rounded-md bg-accent-amber text-bg-primary text-sm font-mono font-semibold pointer-coarse:min-h-11
              hover:bg-accent-amber-strong cursor-pointer transition-colors"
          >
            Got it!
          </button>
          <a
            href="/updates"
            onClick={handleDismiss}
            className="block mt-3 text-center text-xs font-mono text-text-muted underline underline-offset-2 hover:text-accent-amber transition-colors pointer-coarse:flex pointer-coarse:items-center pointer-coarse:justify-center pointer-coarse:min-h-11"
          >
            See all updates
          </a>
        </div>
      </div>
    </div>
  );
}
