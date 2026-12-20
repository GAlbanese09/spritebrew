/**
 * The support inbox's admin side in the store (specs/support-inbox.md
 * draft 9, 4.1, 4.3, 4.13): the log every view and action writes first,
 * the list, the thread view, holds, Remove, and blocks. The routes decide
 * who may call each; nothing here answers an account id, an email or a
 * name but the thread row the routes keep to themselves.
 */

import type { InboxRole } from './inboxAccess';
import { heldBackSinceLastSent, REMOVED_TEXT, type D1Db } from './store';
import { blockKey } from './blockHash';
import { pastRetention, unreadableFiles } from './sweeper';
import { newId, type InboxKind } from './text';

export type AdminAction =
  | 'list'
  | 'view_thread'
  | 'view_card'
  | 'view_email'
  | 'copy_id'
  | 'reply'
  | 'set_state'
  | 'hold'
  | 'lift_hold'
  | 'remove_message'
  | 'block'
  | 'unblock'
  | 'unblock_address'
  | 'view_image'
  | 'report_hold'
  | 'lift_report_hold'
  | 'export_report';

/** Who is acting: the account, its role, and the Clerk session it used. */
export interface Who {
  adminId: string;
  role: InboxRole;
  sid: string | null;
}

/** The thread a log row names, and its account. */
export interface Target {
  threadId: string;
  userId: string;
}

/**
 * Writes one row; throws when the write fails, so the caller shows nothing.
 * A row naming a thread is written only while that thread still exists, so
 * a call that raced the account's deletion leaves no row naming the account
 * (AUDIT inbox-2 r1 L9): that answers 'gone'.
 */
export async function logAdmin(
  db: D1Db,
  who: Who,
  action: AdminAction,
  target: Target | null,
  now: number
): Promise<'written' | 'gone'> {
  const r = await db
    .prepare(
      `INSERT INTO admin_log (id, admin_id, role, sid, action, thread_id, target_user_id, created_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8
       WHERE ?6 IS NULL OR EXISTS (SELECT 1 FROM threads WHERE id = ?6 AND user_id = ?7)`
    )
    .bind(newId(), who.adminId, who.role, who.sid, action, target?.threadId ?? null, target?.userId ?? null, now)
    .run();
  const changes = r.meta?.changes ?? 0;
  if (changes === 1) return 'written';
  if (changes === 0 && target) return 'gone';
  throw new Error('admin_log');
}

/** How long a logged open covers the page's 30-second refresh (4.3). */
export const REFRESH_COVER_MS = 10 * 60_000;

/** True when this session logged the same open in the last 10 minutes, so
 *  a refresh may skip its row. A call with no session is never covered. */
export async function coveredByOpen(
  db: D1Db,
  who: Who,
  action: 'list' | 'view_thread',
  threadId: string | null,
  now: number
): Promise<boolean> {
  if (!who.sid) return false;
  const row = await db
    .prepare(
      `SELECT 1 AS one FROM admin_log
       WHERE admin_id = ?1 AND sid = ?2 AND action = ?3 AND thread_id IS ?4 AND created_at > ?5 LIMIT 1`
    )
    .bind(who.adminId, who.sid, action, threadId, now - REFRESH_COVER_MS)
    .first();
  return row !== null;
}

// ---------------------------------------------------------------------------
// The list.

export const ADMIN_LIST_MAX = 200;

export interface AdminRow {
  shortId: string;
  kind: InboxKind | null;
  state: 'new' | 'open' | 'answered' | 'closed';
  /** Owner only. */
  held?: boolean;
  /** The oldest unanswered customer message, while the thread waits. */
  waitingSince: number | null;
  messages: number;
  updatedAt: number;
}

export interface AdminList {
  threads: AdminRow[];
  /** Setup problems the owner must see: `block_key_missing` while an
   *  address block is live and BLOCK_HASH_KEY is not set (AUDIT inbox-2 r1
   *  L6), since every person's write is then refused. */
  warnings: string[];
  waiting: { count: number; oldestSince: number | null };
  /** Reader only: the held threads it may not see, as a count and an age. */
  held?: { count: number; oldestSince: number | null };
  notices: { failed: number; heldBack: number };
  /** Owner only: the last completed sweep and what is past retention now
   *  (spec 4.9). A run that died has no end and is not taken for one. */
  sweep?: { last: { startedAt: number; deleted: number; failed: number } | null; pastRetention: number; since: number | null; stopped: number | null; unreadable: number };
  /** Owner only: the number of screenshots held for report, no names (4.12). */
  reportHolds?: number;
}

/** Each thread with its waiting time (4.1's one definition) and count. */
const WITH_WAITING = `WITH w AS (
  SELECT t.id, t.short_id, t.kind, t.state, t.held, t.updated_at,
    CASE WHEN t.state <> 'closed' AND t.last_customer_at IS NOT NULL AND t.last_customer_at > coalesce(t.last_admin_at, 0)
      THEN (SELECT min(m.created_at) FROM messages m
            WHERE m.thread_id = t.id AND m.author = 'customer' AND m.created_at > coalesce(t.last_admin_at, 0))
    END AS waiting_since,
    (SELECT count(*) FROM messages m WHERE m.thread_id = t.id) AS message_count
  FROM threads t)`;

/** A notice that failed, or has sat pending this long, counts as failed. */
const STUCK_MS = 5 * 60_000;
const NOTICE_WINDOW_MS = 24 * 60 * 60_000;
/** An open sweep older than this has stopped: a scheduled run is cut off at
 *  15 minutes (Cloudflare Workers, Cron Triggers). */
const SWEEP_STOPPED_MS = 30 * 60_000;

/** Waiting first, the longest-waiting first; the rest newest first. A
 *  reader's list leaves held threads out and carries their count. */
export async function adminList(db: D1Db, role: InboxRole, now: number): Promise<AdminList> {
  const seesHeld = role === 'owner' ? 1 : 0;
  const { results } = await db
    .prepare(
      `${WITH_WAITING}
       SELECT short_id, kind, state, held, updated_at, waiting_since, message_count FROM w
       WHERE ?1 = 1 OR held = 0
       ORDER BY waiting_since IS NULL, waiting_since, updated_at DESC
       LIMIT ${ADMIN_LIST_MAX}`
    )
    .bind(seesHeld)
    .all<{
      short_id: string;
      kind: InboxKind | null;
      state: AdminRow['state'];
      held: number;
      updated_at: number;
      waiting_since: number | null;
      message_count: number;
    }>();
  const sums = await db
    .prepare(
      `${WITH_WAITING}
       SELECT (SELECT count(*) FROM w WHERE waiting_since IS NOT NULL AND (?1 = 1 OR held = 0)) AS waiting,
              (SELECT min(waiting_since) FROM w WHERE ?1 = 1 OR held = 0) AS oldest,
              (SELECT count(*) FROM threads WHERE held = 1) AS held_count,
              (SELECT min(created_at) FROM threads WHERE held = 1) AS held_oldest,
              (SELECT count(*) FROM mail_log
                WHERE created_at > ?2
                  AND ((state = 'failed' AND coalesce(code, '') NOT IN ('capped', 'capped_told') AND substr(coalesce(code, ''), 1, 6) <> 'claim_')
                       OR (state = 'pending' AND created_at < ?3))) AS failed`
    )
    .bind(seesHeld, now - NOTICE_WINDOW_MS, now - STUCK_MS)
    .first<{ waiting: number; oldest: number | null; held_count: number; held_oldest: number | null; failed: number }>();
  const list: AdminList = {
    threads: results.map((r) => ({
      shortId: r.short_id,
      kind: r.kind,
      state: r.state,
      ...(role === 'owner' ? { held: r.held === 1 } : {}),
      waitingSince: r.waiting_since,
      messages: r.message_count,
      updatedAt: r.updated_at,
    })),
    waiting: { count: sums?.waiting ?? 0, oldestSince: sums?.oldest ?? null },
    notices: { failed: sums?.failed ?? 0, heldBack: await heldBackSinceLastSent(db, 'to_support') },
    // The owner's only: the reader cannot act on it (AUDIT inbox-2 r2 L10).
    warnings: role === 'owner' && !blockKey() && (await liveAddressBlock(db, now)) ? ['block_key_missing'] : [],
  };
  if (role === 'reader') list.held = { count: sums?.held_count ?? 0, oldestSince: sums?.held_oldest ?? null };
  if (role === 'owner') {
    const last = await db
      .prepare('SELECT started_at, deleted, failed_deletes FROM sweeps WHERE ended_at IS NOT NULL ORDER BY started_at DESC LIMIT 1')
      .first<{ started_at: number; deleted: number; failed_deletes: number }>();
    // A newer run opened long enough ago that it cannot still be running (a
    // scheduled run is cut off well before) and never closed (AUDIT inbox-4 r1 L1).
    const stopped = await db
      .prepare('SELECT max(started_at) AS t FROM sweeps WHERE ended_at IS NULL AND started_at > ?1 AND started_at < ?2')
      .bind(last?.started_at ?? -1, now - SWEEP_STOPPED_MS)
      .first<{ t: number | null }>();
    list.sweep = {
      last: last ? { startedAt: last.started_at, deleted: last.deleted, failed: last.failed_deletes } : null,
      // What the last completed run should have cleared and did not: counted
      // at its start, so items that crossed their line since, which the next
      // run is due to clear, do not warn (AUDIT inbox-4 r1 M1).
      pastRetention: last ? await pastRetention(db, last.started_at) : 0,
      since: (await db.prepare('SELECT MIN(created_at) AS t FROM threads').first<{ t: number | null }>())?.t ?? null,
      stopped: stopped?.t ?? null,
      // Stored files the sweep can never delete, as of the same start
      // (DESIGN 2026-12-16-027, AUDIT inbox-4 r1 L2).
      unreadable: last ? await unreadableFiles(db, last.started_at) : 0,
    };
    list.reportHolds = (await db.prepare('SELECT count(*) AS n FROM report_holds').first<{ n: number }>())?.n ?? 0;
  }
  return list;
}

// ---------------------------------------------------------------------------
// One thread.

/** The thread as the routes keep it: `userId` never leaves the server but
 *  through the owner's card and Copy id. */
export interface AdminThreadRow {
  id: string;
  shortId: string;
  userId: string;
  kind: InboxKind | null;
  state: AdminRow['state'];
  held: boolean;
  heldReason: 'kind' | 'screen' | 'marked' | null;
  blocked: boolean;
  sourcePage: string | null;
  sourceClient: string | null;
  createdAt: number;
  waitingSince: number | null;
}

export async function adminThread(db: D1Db, shortId: string): Promise<AdminThreadRow | null> {
  const r = await db
    .prepare(
      `${WITH_WAITING}
       SELECT t.id, t.short_id, t.user_id, t.kind, t.state, t.held, t.held_reason, t.source_page, t.source_client, t.created_at,
              w.waiting_since, EXISTS (SELECT 1 FROM blocks b WHERE b.user_id = t.user_id) AS blocked
       FROM threads t JOIN w ON w.id = t.id WHERE t.short_id = ?1`
    )
    .bind(shortId)
    .first<{
      id: string;
      short_id: string;
      user_id: string;
      kind: InboxKind | null;
      state: AdminRow['state'];
      held: number;
      held_reason: AdminThreadRow['heldReason'];
      source_page: string | null;
      source_client: string | null;
      created_at: number;
      waiting_since: number | null;
      blocked: number;
    }>();
  if (!r) return null;
  return {
    id: r.id,
    shortId: r.short_id,
    userId: r.user_id,
    kind: r.kind,
    state: r.state,
    held: r.held === 1,
    heldReason: r.held_reason,
    blocked: r.blocked === 1,
    sourcePage: r.source_page,
    sourceClient: r.source_client,
    createdAt: r.created_at,
    waitingSince: r.waiting_since,
  };
}

export interface AdminMessage {
  id: string;
  author: 'customer' | 'admin';
  body: string;
  removed: boolean;
  createdAt: number;
}

/** The messages, in one statement with the hold: for a reader, a thread
 *  held since its lookup gives none (AUDIT inbox-2 r1 L8). */
export async function adminMessages(db: D1Db, threadId: string, seesHeld: boolean): Promise<AdminMessage[]> {
  const { results } = await db
    .prepare(
      `SELECT m.id, m.author, m.body, m.removed, m.created_at FROM messages m JOIN threads t ON t.id = m.thread_id
       WHERE m.thread_id = ?1 AND (?2 = 1 OR t.held = 0) ORDER BY m.created_at, m.rowid`
    )
    .bind(threadId, seesHeld ? 1 : 0)
    .all<{ id: string; author: AdminMessage['author']; body: string; removed: number; created_at: number }>();
  return results.map((m) => ({
    id: m.id,
    author: m.author,
    body: m.removed === 1 ? REMOVED_TEXT : m.body,
    removed: m.removed === 1,
    createdAt: m.created_at,
  }));
}

/** When a message of this thread was written, or null for none. */
export async function messageTimeIn(db: D1Db, threadId: string, messageId: string): Promise<number | null> {
  const r = await db
    .prepare('SELECT created_at FROM messages WHERE id = ?1 AND thread_id = ?2')
    .bind(messageId, threadId)
    .first<{ created_at: number }>();
  return r?.created_at ?? null;
}

// ---------------------------------------------------------------------------
// Holds and Remove.

/** Hold by hand: sticky, keeping the first reason and time. */
export async function holdThread(db: D1Db, threadId: string, now: number): Promise<boolean> {
  const r = await db
    .prepare(
      `UPDATE threads SET held_reason = CASE WHEN held = 1 THEN held_reason ELSE 'marked' END,
              held_at = CASE WHEN held = 1 THEN held_at ELSE ?2 END, held = 1
       WHERE id = ?1`
    )
    .bind(threadId, now)
    .run();
  return (r.meta?.changes ?? 0) > 0;
}

/** Only the owner lifts a hold; the routes see to that. */
export async function liftHold(db: D1Db, threadId: string): Promise<boolean> {
  const r = await db
    .prepare('UPDATE threads SET held = 0, held_reason = NULL, held_at = NULL WHERE id = ?1')
    .bind(threadId)
    .run();
  return (r.meta?.changes ?? 0) > 0;
}

// ---------------------------------------------------------------------------
// Blocks (4.13).

/** Stops the account writing, and keeps its address's hash for 12 months
 *  so a new account on the same address is stopped too. Block again after
 *  the address changed keeps the earlier hash on the same row, and with no
 *  verified address keeps what the row holds (spec draft 10, 4.13). */
export async function blockAccount(
  db: D1Db,
  userId: string,
  emailHash: string | null,
  now: number,
  expiresAt: number
): Promise<void> {
  const block = db
    .prepare(
      `INSERT INTO blocks (user_id, email_hash, created_at) VALUES (?1, ?2, ?3)
       ON CONFLICT (user_id) DO UPDATE SET
         earlier_hashes = CASE
           WHEN blocks.email_hash IS NULL OR excluded.email_hash IS NULL OR blocks.email_hash = excluded.email_hash
             OR EXISTS (SELECT 1 FROM json_each(blocks.earlier_hashes) WHERE value = blocks.email_hash)
           THEN blocks.earlier_hashes
           ELSE json_insert(blocks.earlier_hashes, '$[#]', blocks.email_hash)
         END,
         email_hash = coalesce(excluded.email_hash, blocks.email_hash)`
    )
    .bind(userId, emailHash, now);
  if (emailHash === null) {
    await block.run();
    return;
  }
  const address = db
    .prepare(
      `INSERT INTO blocked_emails (email_hash, created_at, expires_at) VALUES (?1, ?2, ?3)
       ON CONFLICT (email_hash) DO UPDATE SET expires_at = max(expires_at, excluded.expires_at)`
    )
    .bind(emailHash, now, expiresAt);
  await db.batch([block, address]);
}

/** Every hash a block holds: the current one and the earlier ones. */
const HASHES_OF = (who: string) => `SELECT email_hash AS h FROM blocks WHERE ${who} AND email_hash IS NOT NULL
  UNION SELECT j.value FROM blocks, json_each(blocks.earlier_hashes) AS j WHERE ${who} AND j.value IS NOT NULL`;

/** Deletes the address row of every hash on the account's block, except a
 *  hash another block also holds, then the block (spec draft 10, 4.13). */
export async function unblockAccount(db: D1Db, userId: string): Promise<void> {
  await db.batch([
    db
      .prepare(
        `DELETE FROM blocked_emails WHERE email_hash IN (${HASHES_OF('user_id = ?1')})
           AND email_hash NOT IN (${HASHES_OF('user_id <> ?1')})`
      )
      .bind(userId),
    db.prepare('DELETE FROM blocks WHERE user_id = ?1').bind(userId),
  ]);
}

/** "Unblock an address": deletes a matching address row. */
export async function unblockHash(db: D1Db, emailHash: string): Promise<number> {
  const r = await db.prepare('DELETE FROM blocked_emails WHERE email_hash = ?1').bind(emailHash).run();
  return r.meta?.changes ?? 0;
}

/** Is any address block still live? Clerk is read only when one is. */
export async function liveAddressBlock(db: D1Db, now: number): Promise<boolean> {
  const r = await db.prepare('SELECT 1 AS one FROM blocked_emails WHERE expires_at > ?1 LIMIT 1').bind(now).first();
  return r !== null;
}

export async function addressBlocked(db: D1Db, emailHash: string, now: number): Promise<boolean> {
  const r = await db
    .prepare('SELECT 1 AS one FROM blocked_emails WHERE email_hash = ?1 AND expires_at > ?2')
    .bind(emailHash, now)
    .first();
  return r !== null;
}
