'use client';

/**
 * The sidebar's "Help & messages" entry with the unread badge
 * (specs/support-inbox.md draft 8, 4.2; DESIGN screens.md section 1). It
 * replaces the old Feedback link. The count is fetched when the signed-in
 * account is known and when the window regains focus, and is dropped when
 * the account changes; a late answer for another account is thrown away.
 */

import { useCallback, useEffect } from 'react';
import Link from 'next/link';
import { MessageCircle } from 'lucide-react';
import { useAuth } from '@clerk/react';
import { useInboxStore } from '@/stores/inboxStore';
import { badgeText, fetchUnread, HEADING } from '@/lib/support/client';

export function useInboxUnread(): void {
  const { userId, getToken } = useAuth();
  const resetFor = useInboxStore((s) => s.resetFor);
  const setUnread = useInboxStore((s) => s.setUnread);

  const refresh = useCallback(async () => {
    if (!userId) return;
    const r = await fetchUnread(() => getToken());
    if (r.ok && typeof r.data.unread === 'number') setUnread(userId, r.data.unread);
  }, [userId, getToken, setUnread]);

  useEffect(() => {
    resetFor(userId ?? null);
    if (!userId) return;
    void refresh();
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [userId, resetFor, refresh]);
}

interface InboxNavLinkProps {
  active: boolean;
  /** The page the person is on now, kept as where their message comes from. */
  fromPath: string;
  onNavigate: () => void;
}

export default function InboxNavLink({ active, fromPath, onNavigate }: InboxNavLinkProps) {
  useInboxUnread();
  const unread = useInboxStore((s) => s.unread);
  const setSourcePage = useInboxStore((s) => s.setSourcePage);
  return (
    <Link
      href="/messages"
      onClick={() => {
        if (fromPath !== '/messages') setSourcePage(fromPath);
        onNavigate();
      }}
      aria-current={active ? 'page' : undefined}
      className={`flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-mono transition-all duration-150 group ${
        active ? 'bg-accent-amber-glow text-accent-amber text-glow-amber' : 'text-text-secondary hover:text-text-primary hover:bg-bg-hover'
      }`}
    >
      <MessageCircle size={18} aria-hidden="true" className={active ? 'text-accent-amber' : 'text-text-muted group-hover:text-text-primary'} />
      {/* One line, so the badge never sets the entry's height (AUDIT r1 L5). */}
      <span className="min-w-0 flex-1 truncate whitespace-nowrap">{HEADING}</span>
      {unread > 0 && (
        <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-accent-amber px-1.5 text-xs font-semibold leading-5 text-bg-primary">
          <span aria-hidden="true">{badgeText(unread)}</span>
          <span className="sr-only">{`, ${badgeText(unread)} new ${unread === 1 ? 'reply' : 'replies'}`}</span>
        </span>
      )}
    </Link>
  );
}
