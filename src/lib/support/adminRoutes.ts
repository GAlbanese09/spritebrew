/**
 * What every admin route under /api/admin/inbox shares (specs/support-inbox.md
 * draft 9, 4.3): the gate (origin, sign-in, a fresh token for a write, the
 * inbox role, and for the owner the person-only step), the log row written
 * before anything is shown or changed, and the thread lookup with the
 * reader's held rule. Never the `x-admin-token` path. Routes log codes only.
 */

import { getAuthedUserId } from '@/lib/edgeAuth';
import { adminThread, logAdmin, type AdminAction, type AdminThreadRow, type Who } from './adminStore';
import { json, originAllowed, supportDb } from './env';
import { inBothLists, inboxRoleOf, personStepPassed, reverificationBody } from './inboxAccess';
import { logCode, TOKEN_MAX_AGE_MS } from './routes';
import type { D1Db } from './store';
import { isShortId } from './text';

export type AdminGate = { ok: true; who: Who; issuedAt: number; db: D1Db } | { ok: false; response: Response };

/** Only the inbox's owner or reader, the owner only after the step. Every
 *  refusal comes before the store is touched, so it writes no row. */
export async function adminGate(request: Request, write: boolean): Promise<AdminGate> {
  if (!originAllowed(request, write)) return { ok: false, response: json({ error: 'origin' }, 403) };
  const auth = await getAuthedUserId(request);
  if ('error' in auth) return { ok: false, response: json({ error: 'signin' }, auth.status) };
  if (write && (auth.issuedAt === undefined || Date.now() - auth.issuedAt > TOKEN_MAX_AGE_MS)) {
    logCode('admin_gate', 'token_age');
    return { ok: false, response: json({ error: 'signin' }, 401) };
  }
  const role = inboxRoleOf(auth.userId);
  if (!role) {
    logCode('admin_gate', inBothLists(auth.userId) ? 'role_conflict' : 'not_staff');
    return { ok: false, response: json({ error: 'forbidden' }, 403) };
  }
  if (role === 'owner' && !personStepPassed(auth.factorAge)) {
    return { ok: false, response: json(reverificationBody(), 403) };
  }
  const db = supportDb();
  if (!db) return { ok: false, response: json({ error: 'unavailable' }, 503) };
  return { ok: true, who: { adminId: auth.userId, role, sid: auth.sessionId ?? null }, issuedAt: auth.issuedAt ?? 0, db };
}

/** The log row first (4.3). Null when it is written; otherwise the answer
 *  that shows nothing: 404 when the thread was deleted since its lookup
 *  (AUDIT inbox-2 r1 L9), 503 when the row cannot be written. */
export async function logFirst(
  db: D1Db,
  who: Who,
  action: AdminAction,
  thread: AdminThreadRow | null,
  now: number
): Promise<Response | null> {
  try {
    const r = await logAdmin(db, who, action, thread ? { threadId: thread.id, userId: thread.userId } : null, now);
    return r === 'written' ? null : json({ error: 'not_found' }, 404);
  } catch {
    logCode('admin_log', 'write_failed');
    return json({ error: 'unavailable' }, 503);
  }
}

export function ownerOnly(): Response {
  return json({ error: 'owner_only' }, 403);
}

/** The thread an admin route names, or the 404 a reader gets for a held
 *  one, whether or not it read it before. */
export async function threadFor(
  db: D1Db,
  who: Who,
  context: { params: Promise<{ shortId: string }> | { shortId: string } }
): Promise<{ ok: true; thread: AdminThreadRow } | { ok: false; response: Response }> {
  const { shortId } = await Promise.resolve(context.params);
  const thread = isShortId(shortId) ? await adminThread(db, shortId) : null;
  if (!thread || (thread.held && who.role !== 'owner')) return { ok: false, response: json({ error: 'not_found' }, 404) };
  return { ok: true, thread };
}
