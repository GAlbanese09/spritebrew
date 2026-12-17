/**
 * The account card (specs/support-inbox.md draft 9, 4.3). Reads only: it
 * opens no balance, moves no money, writes no KV key, admission row or
 * ledger row, and never reads the money pause, so it loads during one.
 *
 * - account: the id's last 8 characters, owner only;
 * - signedUp: the date only, from Clerk; null when Clerk cannot be read;
 * - plan: paid, free, or "unknown" when the read fails or the store is not
 *   bound;
 * - balance: the tokens, "none" for no balance yet, or "unknown" likewise;
 * - status: the strict read in `accountLock.ts`, "locked" for a refund lock
 *   or a dispute, "unknown" on a failed read (never `getAccountStatus`,
 *   which answers "active" on failure);
 * - sentFrom: the page and browser family the thread came from.
 *
 * Plan and balance are read here, not through `hasUserPaid` and
 * `readBalanceStrict`, which answer free and "no balance" on a failed read
 * (AUDIT inbox-2 r1 M1; HQ 2026-12-09-090 call 3: no edit to the frozen
 * `tokenBalance.ts`). They read the same two keys; `inbox-admin-test` 4f3
 * fails first if `tokenBalance.ts` stops reading them.
 *
 * No email and no name: "Show email" is its own logged call.
 */

import { readAccountStatusStrict } from '@/lib/accountLock';
import type { AdminThreadRow } from './adminStore';
import { readClerkUser } from './clerkEmail';
import type { InboxRole } from './inboxAccess';

interface MoneyKv {
  get(key: string): Promise<string | null>;
}

/** The money store, as `tokenBalance.ts` finds it. */
function moneyKv(): MoneyKv | null {
  const kv = (process.env as Record<string, unknown>).SPRITEBREW_KV as { get?: unknown; put?: unknown } | undefined;
  return kv && typeof kv.get === 'function' && typeof kv.put === 'function' ? (kv as unknown as MoneyKv) : null;
}

async function planOf(userId: string): Promise<Card['plan']> {
  const kv = moneyKv();
  if (!kv) return 'unknown';
  try {
    return (await kv.get(`purchase:${userId}:has_paid`)) === 'true' ? 'paid' : 'free';
  } catch {
    return 'unknown';
  }
}

async function balanceOf(userId: string): Promise<Card['balance']> {
  const kv = moneyKv();
  if (!kv) return 'unknown';
  try {
    const raw = await kv.get(`token_balance:${userId}`);
    if (raw === null || raw === '') return 'none';
    const balance = (JSON.parse(raw) as { balance?: unknown } | null)?.balance;
    return typeof balance === 'number' && Number.isFinite(balance) ? balance : 'unknown';
  } catch {
    return 'unknown';
  }
}

export const CLERK_READ_MS = 3000;

export interface Card {
  account?: string;
  signedUp: string | null;
  plan: 'paid' | 'free' | 'unknown';
  balance: number | 'none' | 'unknown';
  status: 'active' | 'locked' | 'unknown';
  sentFrom: { page: string | null; client: string | null };
}

export async function cardFor(thread: AdminThreadRow, role: InboxRole): Promise<Card> {
  const id = thread.userId;
  const [user, paid, balance, status] = await Promise.all([
    readClerkUser(id, AbortSignal.timeout(CLERK_READ_MS)),
    planOf(id),
    balanceOf(id),
    readAccountStatusStrict(id),
  ]);
  const signedUp = user.ok && user.createdAt !== null ? new Date(user.createdAt).toISOString().slice(0, 10) : null;
  return {
    ...(role === 'owner' ? { account: id.slice(-8) } : {}),
    signedUp,
    plan: paid,
    balance,
    status: status === 'unknown' ? 'unknown' : status === 'active' ? 'active' : 'locked',
    sentFrom: { page: thread.sourcePage, client: thread.sourceClient },
  };
}
