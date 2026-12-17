/**
 * The support inbox store (specs/support-inbox.md draft 8, 4.1, 4.2, 4.4,
 * 4.5): every read and write the routes make on `spritebrew-support`.
 *
 * - Ownership: every person read and write by thread names the session's
 *   account in the same statement, so another account's thread is "not
 *   found", alike with no such thread.
 * - Limits: each is checked inside the statement that inserts the message,
 *   and D1 runs a batch as one transaction, one at a time, so parallel
 *   sends cannot pass a limit together.
 * - Notices: a notice's `mail_log` row is written in the same batch as its
 *   message, `pending`; the caller sends it and marks it `sent` or `failed`.
 * - No text, address or account id is ever logged from here.
 */

import type { StoredImage } from './attachments';
import { asksForDeletion } from './screen';
import { newId, newShortId, type InboxKind } from './text';

export interface D1Meta {
  changes?: number;
}
export interface D1RunResult {
  meta?: D1Meta;
}
export interface D1Stmt {
  bind(...values: unknown[]): D1Stmt;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<D1RunResult>;
}
export interface D1Db {
  prepare(sql: string): D1Stmt;
  batch(statements: D1Stmt[]): Promise<D1RunResult[]>;
}

/** Per account, per UTC day, and between sends (4.5). */
export const LIMITS = {
  threadsPerDay: 3,
  messagesPerDay: 20,
  gapMs: 10_000,
  /** Screenshots per account per UTC day (4.11). */
  imagesPerDay: 5,
} as const;

/** The notices' caps (4.4). */
export const NOTICE_CAPS = {
  perThreadMs: 30 * 60_000,
  perHour: 30,
  hourMs: 60 * 60_000,
} as const;

const DAY_MS = 86_400_000;

export function utcDayStart(now: number): number {
  return Math.floor(now / DAY_MS) * DAY_MS;
}

export type WriteRefusal = 'blocked' | 'threads_today' | 'messages_today' | 'images_today' | 'too_fast' | 'not_found';

export interface Refused {
  ok: false;
  reason: WriteRefusal;
  /** When the person can write again (ms), for the limits. */
  retryAt?: number;
}

/** The person's view of a thread (4.2): never an admin id, a log row or the card. */
export interface PersonThread {
  shortId: string;
  kind: InboxKind | null;
  state: 'new' | 'open' | 'answered' | 'closed';
  createdAt: number;
  updatedAt: number;
  lastCustomerAt: number | null;
  lastAdminAt: number | null;
  unread: boolean;
}

export interface PersonMessage {
  author: 'customer' | 'admin';
  body: string;
  createdAt: number;
  /** The message's screenshot: its facts, "removed" when removed or held
   *  for a report (4.11, 4.12), or null for none. */
  image: PersonImage | 'removed' | null;
}

export interface PersonImage {
  id: string;
  kind: 'png' | 'jpg';
  bytes: number;
  width: number;
  height: number;
  orientation: number;
}

/** A removed message shows this on every route, from the flag. */
export const REMOVED_TEXT = 'Removed';

// ---------------------------------------------------------------------------
// Shared SQL pieces. ?1 is always the account id.

/** The account's own messages today (the 20), each thread's first included. */
const MESSAGES_TODAY =
  "(SELECT count(*) FROM messages m JOIN threads t ON t.id = m.thread_id WHERE t.user_id = ?1 AND m.author = 'customer' AND m.created_at >= ?2)";
/** The account's newest message time, for the 10-second gap. */
const LAST_SENT =
  "(SELECT max(m.created_at) FROM messages m JOIN threads t ON t.id = m.thread_id WHERE t.user_id = ?1 AND m.author = 'customer')";
const NOT_BLOCKED = 'NOT EXISTS (SELECT 1 FROM blocks WHERE user_id = ?1)';
/** The account's screenshots today, removed ones included (4.11). */
const IMAGES_TODAY =
  '(SELECT count(*) FROM attachments a JOIN threads t ON t.id = a.thread_id WHERE t.user_id = ?1 AND a.created_at >= ?2)';

/**
 * The notices for one message, written in its batch (4.4). For the email to
 * us and the ping: `pending` when the thread may be told (nothing on that
 * channel for the thread in the last 30 minutes) and the channel is under
 * 30 in the hour; `failed` with code `capped` when only the hour's cap stops
 * it, so the next send can say how many waited; nothing within 30 minutes.
 * The email to the person has neither limit: one each time a reply waits
 * unread (Q4). `threadSql` selects the one thread row as `t`, read before
 * the batch's own update; `startsWhen` is the SQL test that this message
 * makes the notice due.
 */
function noticeStatements(
  db: D1Db,
  channel: 'to_support' | 'discord' | 'to_customer',
  messageId: string,
  now: number,
  threadSql: string,
  threadBinds: unknown[],
  startsWhen: string
): D1Stmt[] {
  const n = threadBinds.length;
  const limited = channel !== 'to_customer';
  const quiet = `NOT EXISTS (SELECT 1 FROM mail_log q WHERE q.thread_id = t.id AND q.channel = '${channel}' AND q.created_at > ?${n + 4})`;
  const hourCount = `(SELECT count(*) FROM mail_log h WHERE h.channel = '${channel}' AND coalesce(h.code, '') NOT IN ('capped', 'capped_told') AND substr(coalesce(h.code, ''), 1, 6) <> 'claim_' AND h.created_at > ?${n + 5})`;
  const insert = (state: string, code: string | null, tests: string) => {
    const binds = [...threadBinds, newId(), messageId, now];
    if (limited) binds.push(now - NOTICE_CAPS.perThreadMs, now - NOTICE_CAPS.hourMs);
    return db
      .prepare(
        `INSERT INTO mail_log (id, thread_id, message_id, channel, state, code, created_at)
         SELECT ?${n + 1}, t.id, ?${n + 2}, '${channel}', '${state}', ${code === null ? 'NULL' : `'${code}'`}, ?${n + 3}
         FROM (${threadSql}) t
         WHERE EXISTS (SELECT 1 FROM messages WHERE id = ?${n + 2}) AND (${startsWhen})${tests}`
      )
      .bind(...binds);
  };
  if (!limited) return [insert('pending', null, '')];
  return [
    insert('pending', null, ` AND ${quiet} AND ${hourCount} < ${NOTICE_CAPS.perHour}`),
    insert('failed', 'capped', ` AND ${quiet} AND ${hourCount} >= ${NOTICE_CAPS.perHour}`),
  ];
}

/** A thread waits when it is not closed and its last customer message is
 *  newer than its last admin reply. `t` is the thread row before the write. */
const WAITING = "(t.state <> 'closed' AND t.last_customer_at IS NOT NULL AND t.last_customer_at > coalesce(t.last_admin_at, 0))";

// ---------------------------------------------------------------------------
// The person's side.

export interface NewThreadInput {
  userId: string;
  kind: InboxKind | null;
  body: string;
  clientKey: string;
  sourcePage: string | null;
  sourceClient: string;
  appVersion: string;
  now: number;
  /** A screenshot already written under its own key (4.11), or none. */
  image?: StoredImage | null;
}

export interface Written {
  ok: true;
  shortId: string;
  /** True when this send was a retry of one already stored. */
  replayed: boolean;
  /** The notice rows written pending, for the caller to send. */
  notices: PendingNotice[];
}

export interface PendingNotice {
  id: string;
  channel: 'to_support' | 'discord' | 'to_customer';
  threadId: string;
  shortId: string;
  kind: InboxKind | null;
  userId: string;
}

/**
 * What would refuse a write by this account now, or null: the cheap
 * pre-check before a screenshot is stored (4.11 step 1), and the reason
 * read after an insert changed nothing. The insert stays the authority.
 */
export async function limitsRefusal(db: D1Db, userId: string, now: number, newThread: boolean, withImage: boolean): Promise<Refused | null> {
  const day = utcDayStart(now);
  const row = await db
    .prepare(
      `SELECT (SELECT count(*) FROM blocks WHERE user_id = ?1) AS blocked,
              (SELECT count(*) FROM threads WHERE user_id = ?1 AND created_at >= ?2) AS threads_today,
              ${MESSAGES_TODAY} AS messages_today,
              ${IMAGES_TODAY} AS images_today,
              ${LAST_SENT} AS last_sent`
    )
    .bind(userId, day)
    .first<{ blocked: number; threads_today: number; messages_today: number; images_today: number; last_sent: number | null }>();
  if (!row) return { ok: false, reason: 'not_found' };
  if (row.blocked > 0) return { ok: false, reason: 'blocked' };
  if (newThread && row.threads_today >= LIMITS.threadsPerDay) {
    return { ok: false, reason: 'threads_today', retryAt: day + DAY_MS };
  }
  if (row.messages_today >= LIMITS.messagesPerDay) {
    return { ok: false, reason: 'messages_today', retryAt: day + DAY_MS };
  }
  if (withImage && row.images_today >= LIMITS.imagesPerDay) {
    return { ok: false, reason: 'images_today', retryAt: day + DAY_MS };
  }
  if (row.last_sent !== null && row.last_sent > now - LIMITS.gapMs) {
    return { ok: false, reason: 'too_fast', retryAt: row.last_sent + LIMITS.gapMs };
  }
  return null;
}

/** Why a write by this account was refused, read after the insert changed
 *  nothing. A retry of a stored send comes first. */
async function refusalFor(db: D1Db, userId: string, now: number, newThread: boolean, withImage: boolean): Promise<Refused> {
  return (await limitsRefusal(db, userId, now, newThread, withImage)) ?? { ok: false, reason: 'not_found' };
}

/** The screenshot's row, written in its message's batch, and the delete of
 *  its uploads row once that row exists (4.11 step 4). */
function imageStatements(db: D1Db, messageId: string, image: StoredImage | null | undefined, now: number): D1Stmt[] {
  if (!image) return [];
  return [
    db
      .prepare(
        `INSERT INTO attachments (id, thread_id, message_id, object_key, type, bytes, width, height, orientation, sha256, removed, removed_by, created_at)
         SELECT ?1, m.thread_id, m.id, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 0, NULL, ?9 FROM messages m WHERE m.id = ?10`
      )
      .bind(newId(), image.objectKey, image.kind, image.bytes, image.width, image.height, image.orientation, image.sha256, now, messageId),
    db.prepare('DELETE FROM uploads WHERE object_key = ?1 AND EXISTS (SELECT 1 FROM attachments WHERE object_key = ?1)').bind(image.objectKey),
  ];
}

async function pendingNotices(db: D1Db, messageId: string): Promise<PendingNotice[]> {
  const { results } = await db
    .prepare(
      `SELECT l.id, l.channel, l.thread_id, t.short_id, t.kind, t.user_id
       FROM mail_log l JOIN threads t ON t.id = l.thread_id
       WHERE l.message_id = ?1 AND l.state = 'pending'`
    )
    .bind(messageId)
    .all<{ id: string; channel: PendingNotice['channel']; thread_id: string; short_id: string; kind: InboxKind | null; user_id: string }>();
  return results.map((r) => ({ id: r.id, channel: r.channel, threadId: r.thread_id, shortId: r.short_id, kind: r.kind, userId: r.user_id }));
}

/** The first message of one of the account's threads with this key. */
const FIRST_WITH_KEY = `SELECT t.short_id FROM messages m JOIN threads t ON t.id = m.thread_id
       WHERE t.user_id = ?1 AND m.author = 'customer' AND m.client_key = ?2 AND m.created_at = t.created_at`;

/** A retried new thread returns the thread its key made, never a second
 *  one. Only a thread's first message counts: a reply's key is not a new
 *  thread's (AUDIT r1 L4). */
async function replayOf(db: D1Db, userId: string, clientKey: string): Promise<string | null> {
  const row = await db
    .prepare(`${FIRST_WITH_KEY} LIMIT 1`)
    .bind(userId, clientKey)
    .first<{ short_id: string }>();
  return row?.short_id ?? null;
}

/** The thread a send with this key already went to, or null: a new
 *  thread's first message, or a message in the named thread. */
export async function sentBefore(db: D1Db, userId: string, clientKey: string, shortId: string | null): Promise<string | null> {
  if (shortId === null) return replayOf(db, userId, clientKey);
  const row = await db
    .prepare(
      `SELECT t.short_id FROM messages m JOIN threads t ON t.id = m.thread_id
       WHERE t.short_id = ?1 AND t.user_id = ?2 AND m.author = 'customer' AND m.client_key = ?3`
    )
    .bind(shortId, userId, clientKey)
    .first<{ short_id: string }>();
  return row?.short_id ?? null;
}

const MAX_SHORT_ID_TRIES = 3;

/** Why a new thread is held as it is made (4.3): its kind asks for a
 *  refund or a deletion, or its first message asks for a deletion. */
export function holdAtCreation(kind: InboxKind | null, body: string): 'kind' | 'screen' | null {
  if (kind === 'refund' || kind === 'delete') return 'kind';
  return asksForDeletion(body) ? 'screen' : null;
}

/** A new thread with its first message (4.1, 4.5). */
export async function createThread(db: D1Db, input: NewThreadInput): Promise<Written | Refused> {
  const replay = await replayOf(db, input.userId, input.clientKey);
  if (replay) return { ok: true, shortId: replay, replayed: true, notices: [] };

  const day = utcDayStart(input.now);
  for (let attempt = 0; ; attempt++) {
    const threadId = newId();
    const shortId = newShortId();
    const messageId = newId();
    const insertThread = db
      .prepare(
        `INSERT INTO threads (id, short_id, user_id, kind, state, created_at, updated_at, last_customer_at,
                              customer_unread, admin_unread, source_page, source_client, app_version,
                              held, held_reason, held_at)
         SELECT ?3, ?4, ?1, ?5, 'new', ?6, ?6, ?6, 0, 1, ?7, ?8, ?9,
                CASE WHEN ?11 IS NULL THEN 0 ELSE 1 END, ?11, CASE WHEN ?11 IS NULL THEN NULL ELSE ?6 END
         WHERE ${NOT_BLOCKED}
           AND NOT EXISTS (SELECT 1 FROM messages m JOIN threads t ON t.id = m.thread_id
                           WHERE t.user_id = ?1 AND m.author = 'customer' AND m.client_key = ?10 AND m.created_at = t.created_at)
           AND (SELECT count(*) FROM threads WHERE user_id = ?1 AND created_at >= ?2) < ${LIMITS.threadsPerDay}
           AND ${MESSAGES_TODAY} < ${LIMITS.messagesPerDay}
           AND (?12 IS NULL OR ${IMAGES_TODAY} < ${LIMITS.imagesPerDay})
           AND coalesce(${LAST_SENT}, 0) <= ?6 - ${LIMITS.gapMs}`
      )
      .bind(
        input.userId,
        day,
        threadId,
        shortId,
        input.kind,
        input.now,
        input.sourcePage,
        input.sourceClient,
        input.appVersion,
        input.clientKey,
        holdAtCreation(input.kind, input.body),
        input.image ? 1 : null
      );
    const insertMessage = db
      .prepare(
        `INSERT INTO messages (id, thread_id, author, admin_id, client_key, body, removed, created_at)
         SELECT ?1, id, 'customer', NULL, ?2, ?3, 0, ?4 FROM threads WHERE id = ?5`
      )
      .bind(messageId, input.clientKey, input.body, input.now, threadId);
    // The thread starts waiting as it is made.
    const threadSql = 'SELECT * FROM threads WHERE id = ?1';
    const notices = [
      ...noticeStatements(db, 'to_support', messageId, input.now, threadSql, [threadId], '1'),
      ...noticeStatements(db, 'discord', messageId, input.now, threadSql, [threadId], '1'),
    ];
    let results: D1RunResult[];
    try {
      results = await db.batch([insertThread, insertMessage, ...imageStatements(db, messageId, input.image, input.now), ...notices]);
    } catch (err) {
      // A short id already taken fails the whole batch; draw again.
      if (attempt + 1 < MAX_SHORT_ID_TRIES && /UNIQUE/i.test(String((err as Error)?.message ?? ''))) {
        const again = await replayOf(db, input.userId, input.clientKey);
        if (again) return { ok: true, shortId: again, replayed: true, notices: [] };
        continue;
      }
      throw err;
    }
    if ((results[0]?.meta?.changes ?? 0) === 0) {
      const again = await replayOf(db, input.userId, input.clientKey);
      if (again) return { ok: true, shortId: again, replayed: true, notices: [] };
      return refusalFor(db, input.userId, input.now, true, Boolean(input.image));
    }
    return { ok: true, shortId, replayed: false, notices: await pendingNotices(db, messageId) };
  }
}

export interface AppendInput {
  userId: string;
  shortId: string;
  body: string;
  clientKey: string;
  now: number;
  /** A screenshot already written under its own key (4.11), or none. */
  image?: StoredImage | null;
}

/** The person writes again in one of their own threads (4.1's states). */
export async function appendMessage(db: D1Db, input: AppendInput): Promise<Written | Refused> {
  const existing = await db
    .prepare(
      `SELECT m.id FROM messages m JOIN threads t ON t.id = m.thread_id
       WHERE t.short_id = ?1 AND t.user_id = ?2 AND m.author = 'customer' AND m.client_key = ?3`
    )
    .bind(input.shortId, input.userId, input.clientKey)
    .first<{ id: string }>();
  if (existing) return { ok: true, shortId: input.shortId, replayed: true, notices: [] };

  const day = utcDayStart(input.now);
  const messageId = newId();
  const insertMessage = db
    .prepare(
      `INSERT INTO messages (id, thread_id, author, admin_id, client_key, body, removed, created_at)
       SELECT ?3, t.id, 'customer', NULL, ?4, ?5, 0, ?6 FROM threads t
       WHERE t.short_id = ?7 AND t.user_id = ?1
         AND ${NOT_BLOCKED}
         AND ${MESSAGES_TODAY} < ${LIMITS.messagesPerDay}
         AND (?8 IS NULL OR ${IMAGES_TODAY} < ${LIMITS.imagesPerDay})
         AND coalesce(${LAST_SENT}, 0) <= ?6 - ${LIMITS.gapMs}`
    )
    .bind(input.userId, day, messageId, input.clientKey, input.body, input.now, input.shortId, input.image ? 1 : null);
  // The notices read the thread as it was before this message: it starts
  // waiting unless it was already waiting.
  const threadSql = 'SELECT * FROM threads WHERE short_id = ?1 AND user_id = ?2';
  const notices = [
    ...noticeStatements(db, 'to_support', messageId, input.now, threadSql, [input.shortId, input.userId], `NOT ${WAITING}`),
    ...noticeStatements(db, 'discord', messageId, input.now, threadSql, [input.shortId, input.userId], `NOT ${WAITING}`),
  ];
  // A message that asks for a deletion holds its thread, earlier messages
  // included; a hold already there keeps its first reason (4.3).
  const updateThread = db
    .prepare(
      `UPDATE threads SET state = 'open', updated_at = ?2, last_customer_at = ?2, admin_unread = 1,
              held_reason = CASE WHEN held = 1 OR ?3 = 0 THEN held_reason ELSE 'screen' END,
              held_at = CASE WHEN held = 1 OR ?3 = 0 THEN held_at ELSE ?2 END,
              held = CASE WHEN ?3 = 1 THEN 1 ELSE held END
       WHERE id = (SELECT thread_id FROM messages WHERE id = ?1)`
    )
    .bind(messageId, input.now, asksForDeletion(input.body) ? 1 : 0);
  let results: D1RunResult[];
  try {
    results = await db.batch([insertMessage, ...imageStatements(db, messageId, input.image, input.now), ...notices, updateThread]);
  } catch (err) {
    // Two sends with one key at once: the second meets the unique key, which
    // only the person's own messages in this thread share.
    if (/UNIQUE/i.test(String((err as Error)?.message ?? ''))) {
      const stored = await db
        .prepare(
          `SELECT 1 AS one FROM messages m JOIN threads t ON t.id = m.thread_id
           WHERE t.short_id = ?1 AND t.user_id = ?2 AND m.author = 'customer' AND m.client_key = ?3`
        )
        .bind(input.shortId, input.userId, input.clientKey)
        .first();
      if (stored) return { ok: true, shortId: input.shortId, replayed: true, notices: [] };
    }
    throw err;
  }
  if ((results[0]?.meta?.changes ?? 0) === 0) {
    // A send with the same key that landed first, alone or in parallel.
    const stored = await db
      .prepare(
        `SELECT 1 AS one FROM messages m JOIN threads t ON t.id = m.thread_id
         WHERE t.short_id = ?1 AND t.user_id = ?2 AND m.author = 'customer' AND m.client_key = ?3`
      )
      .bind(input.shortId, input.userId, input.clientKey)
      .first();
    if (stored) return { ok: true, shortId: input.shortId, replayed: true, notices: [] };
    const owned = await db
      .prepare('SELECT 1 AS one FROM threads WHERE short_id = ?1 AND user_id = ?2')
      .bind(input.shortId, input.userId)
      .first();
    if (!owned) return { ok: false, reason: 'not_found' };
    return refusalFor(db, input.userId, input.now, false, Boolean(input.image));
  }
  return { ok: true, shortId: input.shortId, replayed: false, notices: await pendingNotices(db, messageId) };
}

const PERSON_THREAD_COLUMNS =
  'short_id, kind, state, created_at, updated_at, last_customer_at, last_admin_at, customer_unread';

interface ThreadRow {
  short_id: string;
  kind: InboxKind | null;
  state: PersonThread['state'];
  created_at: number;
  updated_at: number;
  last_customer_at: number | null;
  last_admin_at: number | null;
  customer_unread: number;
}

function personThread(r: ThreadRow): PersonThread {
  return {
    shortId: r.short_id,
    kind: r.kind,
    state: r.state,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    lastCustomerAt: r.last_customer_at,
    lastAdminAt: r.last_admin_at,
    unread: r.customer_unread === 1,
  };
}

export const LIST_MAX = 100;

/** The person's own threads, newest first (4.2). */
export async function listThreads(db: D1Db, userId: string): Promise<PersonThread[]> {
  const { results } = await db
    .prepare(`SELECT ${PERSON_THREAD_COLUMNS} FROM threads WHERE user_id = ?1 ORDER BY updated_at DESC, created_at DESC LIMIT ${LIST_MAX}`)
    .bind(userId)
    .all<ThreadRow>();
  return results.map(personThread);
}

/** One of the person's own threads with its messages in order, or null
 *  alike for "no such thread" and "not yours". */
export async function readThread(
  db: D1Db,
  userId: string,
  shortId: string
): Promise<{ thread: PersonThread; messages: PersonMessage[] } | null> {
  const row = await db
    .prepare(`SELECT ${PERSON_THREAD_COLUMNS} FROM threads WHERE short_id = ?1 AND user_id = ?2`)
    .bind(shortId, userId)
    .first<ThreadRow>();
  if (!row) return null;
  const { results } = await db
    .prepare(
      `SELECT m.author, m.body, m.removed, m.created_at,
              a.id AS a_id, a.type AS a_type, a.bytes AS a_bytes, a.width AS a_width, a.height AS a_height,
              a.orientation AS a_orientation, a.removed AS a_removed,
              CASE WHEN a.id IS NOT NULL AND EXISTS (SELECT 1 FROM report_holds h WHERE h.object_key = a.object_key) THEN 1 ELSE 0 END AS a_held
       FROM messages m JOIN threads t ON t.id = m.thread_id LEFT JOIN attachments a ON a.message_id = m.id
       WHERE t.short_id = ?1 AND t.user_id = ?2 ORDER BY m.created_at, m.rowid`
    )
    .bind(shortId, userId)
    .all<MessageRow>();
  return {
    thread: personThread(row),
    messages: results.map((m) => ({
      author: m.author,
      body: m.removed === 1 ? REMOVED_TEXT : m.body,
      createdAt: m.created_at,
      image: personImageOf(m),
    })),
  };
}

interface MessageRow {
  author: PersonMessage['author'];
  body: string;
  removed: number;
  created_at: number;
  a_id: string | null;
  a_type: 'png' | 'jpg' | null;
  a_bytes: number | null;
  a_width: number | null;
  a_height: number | null;
  a_orientation: number | null;
  a_removed: number | null;
  a_held: number;
}

function personImageOf(m: MessageRow): PersonMessage['image'] {
  if (m.a_id === null || m.a_type === null) return null;
  if (m.a_removed === 1 || m.a_held === 1 || m.removed === 1) return 'removed';
  return { id: m.a_id, kind: m.a_type, bytes: m.a_bytes ?? 0, width: m.a_width ?? 0, height: m.a_height ?? 0, orientation: m.a_orientation ?? 1 };
}

/** The person opened the thread and saw everything up to `seenUpTo`: the
 *  time of the newest message on screen, which must be the time of a
 *  message in that thread and not later than now (AUDIT r1 L1). A newer
 *  reply keeps the mark. */
export async function markRead(db: D1Db, userId: string, shortId: string, seenUpTo: number, now: number): Promise<boolean> {
  const owned = await db
    .prepare('SELECT 1 AS one FROM threads WHERE short_id = ?1 AND user_id = ?2')
    .bind(shortId, userId)
    .first();
  if (!owned) return false;
  await db
    .prepare(
      `UPDATE threads SET customer_unread = 0
       WHERE short_id = ?1 AND user_id = ?2 AND customer_unread = 1 AND coalesce(last_admin_at, 0) <= ?3 AND ?3 <= ?4
         AND EXISTS (SELECT 1 FROM messages m WHERE m.thread_id = threads.id AND m.created_at = ?3)`
    )
    .bind(shortId, userId, seenUpTo, now)
    .run();
  return true;
}

/** The badge: how many of the person's threads have a reply unread. */
export async function unreadCount(db: D1Db, userId: string): Promise<number> {
  const row = await db
    .prepare('SELECT count(*) AS n FROM threads WHERE user_id = ?1 AND customer_unread = 1')
    .bind(userId)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

// ---------------------------------------------------------------------------
// The admin side's writes (their routes, checks and log rows are 4.3's).

export interface ReplyInput {
  adminId: string;
  threadId: string;
  body: string;
  /** The newest customer message the sender saw (its time); a newer one
   *  refuses the send. */
  seenCustomerAt: number;
  /** That message's id, so a customer message in the same millisecond but
   *  written after it still counts as newer (AUDIT inbox-2 r1 L3). */
  seenMessageId?: string;
  clientKey: string;
  now: number;
}

export type ReplyResult =
  | { ok: true; replayed: boolean; notices: PendingNotice[] }
  | { ok: false; reason: 'not_found' | 'newer_message' };

/** An admin reply (4.1, 4.3, 4.4): `new` and `open` become `answered`; the
 *  person's unread mark is set, and the email to them is due when it goes
 *  from 0 to 1. Refused when a newer customer message exists. */
export async function adminReply(db: D1Db, input: ReplyInput): Promise<ReplyResult> {
  const existing = await db
    .prepare("SELECT 1 AS one FROM messages WHERE thread_id = ?1 AND author = 'admin' AND client_key = ?2")
    .bind(input.threadId, input.clientKey)
    .first();
  if (existing) return { ok: true, replayed: true, notices: [] };

  const messageId = newId();
  const insert = db
    .prepare(
      `INSERT INTO messages (id, thread_id, author, admin_id, client_key, body, removed, created_at)
       SELECT ?1, t.id, 'admin', ?2, ?3, ?4, 0, ?5 FROM threads t
       WHERE t.id = ?6
         AND NOT EXISTS (SELECT 1 FROM messages c WHERE c.thread_id = t.id AND c.author = 'customer'
                           AND (c.created_at > ?7
                                OR (?8 IS NOT NULL AND c.created_at = ?7 AND c.id <> ?8
                                    AND c.rowid > (SELECT s.rowid FROM messages s WHERE s.id = ?8))))`
    )
    .bind(messageId, input.adminId, input.clientKey, input.body, input.now, input.threadId, input.seenCustomerAt, input.seenMessageId ?? null);
  const threadSql = 'SELECT * FROM threads WHERE id = ?1';
  const notices = noticeStatements(
    db,
    'to_customer',
    messageId,
    input.now,
    threadSql,
    [input.threadId],
    't.customer_unread = 0'
  );
  const update = db
    .prepare(
      `UPDATE threads SET state = CASE WHEN state IN ('new', 'open') THEN 'answered' ELSE state END,
              updated_at = ?2, last_admin_at = ?2, customer_unread = 1, admin_unread = 0
       WHERE id = (SELECT thread_id FROM messages WHERE id = ?1)`
    )
    .bind(messageId, input.now);
  const results = await db.batch([insert, ...notices, update]);
  if ((results[0]?.meta?.changes ?? 0) === 0) {
    const found = await db.prepare('SELECT 1 AS one FROM threads WHERE id = ?1').bind(input.threadId).first();
    return { ok: false, reason: found ? 'newer_message' : 'not_found' };
  }
  return { ok: true, replayed: false, notices: await pendingNotices(db, messageId) };
}

/** An admin closes a thread; closing clears the admin's unread mark. */
export async function closeThread(db: D1Db, threadId: string, now: number): Promise<boolean> {
  const r = await db
    .prepare("UPDATE threads SET state = 'closed', updated_at = ?2, admin_unread = 0 WHERE id = ?1")
    .bind(threadId, now)
    .run();
  return (r.meta?.changes ?? 0) > 0;
}

// ---------------------------------------------------------------------------
// The notices' rows after a send (4.4).

/** A short state code, never the provider's text. */
export async function markNotice(db: D1Db, id: string, sent: boolean, code: string | null): Promise<void> {
  await db
    .prepare("UPDATE mail_log SET state = ?2, code = ?3 WHERE id = ?1 AND state = 'pending'")
    .bind(id, sent ? 'sent' : 'failed', code)
    .run();
}

/** Claims the notices the hour's cap held back on a channel for one send,
 *  so only that send says "N more threads waited" (AUDIT r1 L2). The rows
 *  are told only if that send succeeds; otherwise they go back (AUDIT r2
 *  N1). `claim` is a short id for the send. */
export async function claimHeldBack(db: D1Db, channel: PendingNotice['channel'], claim: string): Promise<number> {
  const { results } = await db
    .prepare("UPDATE mail_log SET code = ?2 WHERE channel = ?1 AND code = 'capped' RETURNING id")
    .bind(channel, claimCode(claim))
    .all<{ id: string }>();
  return results.length;
}

/** After the send: told when it went, back to `capped` when it did not. */
export async function settleHeldBack(db: D1Db, claim: string, told: boolean): Promise<void> {
  await db
    .prepare('UPDATE mail_log SET code = ?2 WHERE code = ?1')
    .bind(claimCode(claim), told ? 'capped_told' : 'capped')
    .run();
}

function claimCode(claim: string): string {
  return `claim_${claim.replace(/[^A-Za-z0-9]/g, '').slice(0, 12)}`;
}

/** How many notices on a channel the hour's cap holds back, not yet told:
 *  the admin list's "N notices held back". */
export async function heldBackSinceLastSent(db: D1Db, channel: PendingNotice['channel']): Promise<number> {
  const row = await db
    .prepare(
      `SELECT count(*) AS n FROM mail_log WHERE channel = ?1 AND (code = 'capped' OR substr(code, 1, 6) = 'claim_')`
    )
    .bind(channel)
    .first<{ n: number }>();
  return row?.n ?? 0;
}
