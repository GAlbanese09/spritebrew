'use client';

import { useSyncExternalStore } from 'react';

/** Under 1024 px, Tailwind's lg breakpoint: the Generate page's phone order
 *  (G3, g3-ticket.md 1.6). Read from the window on the client; on the
 *  server it reads as false, today's order. */
const QUERY = '(max-width: 1023.98px)';

function subscribe(onChange: () => void): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const list = window.matchMedia(QUERY);
  list.addEventListener('change', onChange);
  return () => list.removeEventListener('change', onChange);
}

function read(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(QUERY).matches;
}

export function useBelowLg(): boolean {
  return useSyncExternalStore(subscribe, read, () => false);
}
