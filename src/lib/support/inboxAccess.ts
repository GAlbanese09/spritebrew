/**
 * Who may open the support inbox's admin side (specs/support-inbox.md
 * draft 9, 4.3), decided on the server on every call:
 *
 * - the owner: an account in `INBOX_OWNER_IDS`, and only after the
 *   person-only step, Clerk's `strict` re-verification (Q8): a factor
 *   verified in the last 10 minutes, the second factor when the account has
 *   one, read from the session token's factor ages (`fva`);
 * - the reader: an account in `READER_USER_IDS`, only while that names
 *   someone. It is empty at ship (draft 6).
 *
 * Both lists are read the way `adminIdsFrom` reads `ADMIN_USER_IDS`: unset,
 * empty, a non-string or a comma-only value names nobody, so neither check
 * falls open. `ADMIN_USER_IDS` grants nothing here (AUDIT r5 L5).
 */

import { adminIdsFrom } from '@/lib/adminIds';

export type InboxRole = 'owner' | 'reader';

function idsIn(name: string): readonly string[] {
  try {
    return adminIdsFrom((process.env as Record<string, unknown>)[name]);
  } catch {
    return [];
  }
}

/** True when an account is named as both owner and reader: a setup error,
 *  which gets no role at all (AUDIT inbox-2 r1 L5). */
export function inBothLists(userId: string): boolean {
  return idsIn('INBOX_OWNER_IDS').includes(userId) && idsIn('READER_USER_IDS').includes(userId);
}

/** The account's role in the inbox, or null for none. */
export function inboxRoleOf(userId: string): InboxRole | null {
  if (inBothLists(userId)) return null;
  if (idsIn('INBOX_OWNER_IDS').includes(userId)) return 'owner';
  if (idsIn('READER_USER_IDS').includes(userId)) return 'reader';
  return null;
}

/** Clerk's `strict` level: a factor verified within this many minutes. */
const STEP_MINUTES = 10;

function factorAge(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= -1;
}

/**
 * Has the person passed the step recently enough? The same answer as
 * Clerk's own check for `reverification: 'strict'` (its second-factor
 * level): when the account has a second factor, that factor must be fresh;
 * with only a first factor, the first. -1 means never in this session.
 */
export function personStepPassed(fva: unknown): boolean {
  if (!Array.isArray(fva) || fva.length !== 2 || !factorAge(fva[0]) || !factorAge(fva[1])) return false;
  const [first, second] = fva as [number, number];
  if (first === -1 && second === -1) return false;
  const fresh = (age: number) => age !== -1 && age < STEP_MINUTES;
  return second === -1 ? fresh(first) : fresh(second);
}

/** Clerk's re-verification answer, which `useReverification` on the page
 *  reads to ask for the step and then retry the call. */
export function reverificationBody() {
  return {
    clerk_error: {
      type: 'forbidden',
      reason: 'reverification-error',
      metadata: { reverification: 'strict' },
    },
  };
}
