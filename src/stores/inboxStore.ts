/**
 * The inbox badge's count and the page a person came from
 * (specs/support-inbox.md draft 8, 4.2). In memory only: nothing from the
 * inbox is stored on the device. The count belongs to one account and is
 * dropped when the account changes.
 */

import { create } from 'zustand';

interface InboxState {
  /** The account the count belongs to. */
  accountId: string | null;
  unread: number;
  /** The app page the person was on before Help & messages. */
  sourcePage: string | null;
  /** A count, kept only if it is for the account signed in now. */
  setUnread: (accountId: string, unread: number) => void;
  /** A new account, or none: the old count is gone. */
  resetFor: (accountId: string | null) => void;
  setSourcePage: (path: string | null) => void;
}

export const useInboxStore = create<InboxState>((set) => ({
  accountId: null,
  unread: 0,
  sourcePage: null,
  setUnread: (accountId, unread) => set((s) => (s.accountId === accountId ? { unread } : {})),
  // The page the last account came from goes with it (AUDIT r1 L7).
  resetFor: (accountId) => set((s) => (s.accountId === accountId ? {} : { accountId, unread: 0, sourcePage: null })),
  setSourcePage: (sourcePage) => set({ sourcePage }),
}));
