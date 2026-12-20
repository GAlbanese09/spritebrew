// The support inbox's daily sweeper (specs/support-inbox.md draft 10, 4.7
// retention, 4.11, 4.12, 4.14). Run by the Worker spritebrew-support-sweeper
// (workers/support-sweeper), which binds only SUPPORT_DB and SUPPORT_FILES.
//
// Each run opens its `sweeps` row first and closes it at the end, so a run
// that died shows on the next page open. Then, in order:
//   1. expired threads (12 months after their last message): their objects
//      deleted and checked, then the rows (messages, attachments and mail log
//      rows go with the thread);
//   2. `uploads` rows older than an hour: the object deleted and checked,
//      then the row;
//   3. `admin_log` rows past 12 months, `mail_log` rows past 90 days, and
//      `blocked_emails` rows past `expires_at`, then each code whose address
//      row is gone cleared from the `blocks` rows (draft 11, 4.13);
//   4. objects still named by an `attachments` row marked removed, deleted
//      and checked; and the stored body of any message marked removed is
//      replaced. This catches a Remove or a lift that stopped after marking.
// An account named in `report_holds` is skipped entirely: every read that
// chooses what to delete, and every row delete, checks for a hold in its own
// statement, and one more statement checks again just before each bucket
// delete call. A hold placed during that call cannot save its files: two
// stores cannot be changed in one step. Pass 1 tests the thread's age the
// same way, so a thread written to while the run works on it is kept; if its
// row delete is refused after its files went, those screenshots are marked
// removed (AUDIT inbox-4 r1 H1, L5, L6). Only keys of the form a/<32 hex>
// are deleted (4.11). A statement that fails skips its item; the run goes on
// and counts it as a failed delete (L1).
//
// Every binding call counts toward the plan's limit of 10,000 calls per
// invocation (Cloudflare Workers Paid, read Dec 13, 2026), so a run spends
// at most SWEEP_CALL_BUDGET and leaves the rest for the next run.

import { isObjectKey, type R2Like } from './attachments';
import { logCode } from './log';
import { REMOVED_TEXT, type D1Db, type D1Stmt } from './store';
import { newId } from './text';

/** Of the plan's 10,000 calls per run, with room for the runtime's own. */
export const SWEEP_CALL_BUDGET = 9_000;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
export const RETENTION = {
  threadMs: 365 * DAY,
  adminLogMs: 365 * DAY,
  mailLogMs: 90 * DAY,
  uploadMs: HOUR,
} as const;

/** R2 deletes up to 1,000 keys in one call. */
const KEYS_PER_DELETE = 1_000;
/** Rows read per statement; each read costs one call. */
const PAGE = 100;

export interface SweepResult {
  deleted: number;
  failedDeletes: number;
  leftPastRetention: number;
}

/** No hold names the account. `userCol` is a qualified column or a
 *  parameter: a bare `user_id` would read report_holds' own column. */
const NOT_HELD = (userCol: string) => `NOT EXISTS (SELECT 1 FROM report_holds h WHERE h.user_id = ${userCol})`;

/** When the thread `t` last had a message, ours or the person's (its start
 *  if it has none). */
const LAST_OF = (t: string) => `coalesce((SELECT max(m.created_at) FROM messages m WHERE m.thread_id = ${t}.id), ${t}.created_at)`;

class OutOfCalls extends Error {}

/** Counts every binding call against the run's budget. */
class Meter {
  constructor(private left: number) {}
  spend(n = 1): void {
    if (this.left < n) throw new OutOfCalls();
    this.left -= n;
  }
}

export async function runSweep(db: D1Db, bucket: R2Like, now: number, budget: number = SWEEP_CALL_BUDGET): Promise<SweepResult> {
  const id = newId();
  // The row first: a run that dies after this shows as one with no end.
  await db.prepare('INSERT INTO sweeps (id, started_at) VALUES (?1, ?2)').bind(id, now).run();
  const meter = new Meter(Math.max(0, budget - 2));
  const result: SweepResult = { deleted: 0, failedDeletes: 0, leftPastRetention: 0 };
  const run = async (stmt: D1Stmt) => {
    meter.spend();
    return stmt.run();
  };
  const all = async <T>(stmt: D1Stmt) => {
    meter.spend();
    return (await stmt.all<T>()).results;
  };
  const first = async <T>(stmt: D1Stmt) => {
    meter.spend();
    return stmt.first<T>();
  };

  /** Deletes keys many to a call, then checks each; answers the keys gone. */
  const deleteKeys = async (keys: string[]): Promise<Set<string>> => {
    const gone = new Set<string>();
    for (let i = 0; i < keys.length; i += KEYS_PER_DELETE) {
      const part = keys.slice(i, i + KEYS_PER_DELETE);
      meter.spend(1 + part.length);
      try {
        await bucket.delete(part);
      } catch {
        // Counted below by the checks.
      }
      for (const k of part) {
        let still = true;
        try {
          still = (await bucket.head(k)) !== null;
        } catch {
          still = true;
        }
        if (still) result.failedDeletes++;
        else gone.add(k);
      }
    }
    return gone;
  };
  /** A key not of the form: nothing of its item is deleted, and it is
   *  logged. It is not a failed delete, whose line promises a retry; the
   *  owner's page counts such files on a line of their own (DESIGN
   *  2026-12-16-027, AUDIT inbox-4 r1 L2; `unreadableFiles`). */
  const badKeys = (keys: string[]): boolean => {
    if (keys.every(isObjectKey)) return false;
    logCode('delete', 'bad_key');
    return true;
  };
  /** The accounts among `userIds` that no hold names: one statement, run
   *  just before a bucket delete call. */
  const freeOf = async (userIds: string[]): Promise<Set<string>> => {
    const ids = [...new Set(userIds)];
    if (ids.length === 0) return new Set();
    const rows = await all<{ value: string }>(
      db.prepare(`SELECT j.value FROM json_each(?1) AS j WHERE ${NOT_HELD('j.value')}`).bind(JSON.stringify(ids))
    );
    return new Set(rows.map((r) => r.value));
  };
  /** A statement for one item failed: skip the item, count it, go on. */
  const itemFailed = (e: unknown): void => {
    if (e instanceof OutOfCalls) throw e;
    logCode('sweep', 'item_failed');
    result.failedDeletes++;
  };

  try {
    // 1. Expired threads, oldest first, skipping held accounts. The age and
    //    the hold are tested in every statement that chooses what to delete.
    const expiredBefore = now - RETENTION.threadMs;
    const DUE = (t: string, ageParam: string) => `${LAST_OF(t)} < ${ageParam} AND ${NOT_HELD(`${t}.user_id`)}`;
    const skipped = new Set<string>();
    for (;;) {
      const threads = await all<{ id: string; user_id: string }>(
        db.prepare(`SELECT t.id, t.user_id FROM threads t WHERE ${DUE('t', '?1')} ORDER BY ${LAST_OF('t')} LIMIT ?2`).bind(expiredBefore, PAGE + skipped.size)
      );
      const todo = threads.filter((t) => !skipped.has(t.id));
      if (todo.length === 0) break;
      for (const t of todo) {
        let gone = new Set<string>();
        try {
          // The keys, read with the age and the hold tested in the same statement.
          const keys = (
            await all<{ object_key: string }>(
              db.prepare(`SELECT a.object_key FROM attachments a JOIN threads t ON t.id = a.thread_id WHERE a.thread_id = ?1 AND ${DUE('t', '?2')}`).bind(t.id, expiredBefore)
            )
          ).map((r) => r.object_key);
          if (badKeys(keys)) {
            skipped.add(t.id);
            continue;
          }
          // Once more, just before the bucket call: still due, still free.
          const due = await first<{ due: number }>(db.prepare(`SELECT 1 AS due FROM threads t WHERE t.id = ?1 AND ${DUE('t', '?2')}`).bind(t.id, expiredBefore));
          if (due?.due !== 1) {
            skipped.add(t.id);
            continue;
          }
          gone = await deleteKeys(keys);
          if (gone.size === keys.length) {
            const r = await run(db.prepare(`DELETE FROM threads WHERE id = ?1 AND ${DUE('threads', '?2')}`).bind(t.id, expiredBefore));
            if ((r.meta?.changes ?? 0) > 0) {
              result.deleted++;
              continue;
            }
          }
          skipped.add(t.id);
        } catch (e) {
          itemFailed(e);
          skipped.add(t.id);
        }
        if (gone.size > 0) {
          // The thread stays (written to, held, or a delete failed) but these
          // files went: its rows must not offer them (L6).
          try {
            await run(
              db
                .prepare('UPDATE attachments SET removed = 1 WHERE thread_id = ?1 AND removed = 0 AND object_key IN (SELECT value FROM json_each(?2))')
                .bind(t.id, JSON.stringify([...gone]))
            );
          } catch (e) {
            itemFailed(e);
          }
        }
      }
    }

    // 2. uploads rows older than an hour, skipping held accounts.
    const staleBefore = now - RETENTION.uploadMs;
    const keptUploads = new Set<string>();
    for (;;) {
      const rows = (
        await all<{ object_key: string; user_id: string }>(
          db.prepare(`SELECT u.object_key, u.user_id FROM uploads u WHERE u.created_at < ?1 AND ${NOT_HELD('u.user_id')} ORDER BY u.created_at LIMIT ?2`).bind(staleBefore, PAGE + keptUploads.size)
        )
      ).filter((u) => !keptUploads.has(u.object_key));
      if (rows.length === 0) break;
      const good = rows.filter((u) => {
        if (isObjectKey(u.object_key)) return true;
        badKeys([u.object_key]);
        keptUploads.add(u.object_key);
        return false;
      });
      // Once more, just before the bucket call (L5).
      const free = await freeOf(good.map((u) => u.user_id));
      const ready = good.filter((u) => {
        if (free.has(u.user_id)) return true;
        keptUploads.add(u.object_key);
        return false;
      });
      const gone = await deleteKeys(ready.map((u) => u.object_key));
      for (const u of ready) {
        if (!gone.has(u.object_key)) {
          keptUploads.add(u.object_key);
          continue;
        }
        try {
          const r = await run(db.prepare(`DELETE FROM uploads WHERE object_key = ?1 AND ${NOT_HELD('uploads.user_id')}`).bind(u.object_key));
          if ((r.meta?.changes ?? 0) > 0) result.deleted++;
          else keptUploads.add(u.object_key);
        } catch (e) {
          itemFailed(e);
          keptUploads.add(u.object_key);
        }
      }
    }

    // 3. Old log rows and expired hashes, each statement on its own (L1).
    const changed = async (stmt: D1Stmt) => {
      try {
        return (await run(stmt)).meta?.changes ?? 0;
      } catch (e) {
        itemFailed(e);
        return 0;
      }
    };
    result.deleted += await changed(
      db
        .prepare(`DELETE FROM admin_log WHERE created_at < ?1 AND (target_user_id IS NULL OR ${NOT_HELD('admin_log.target_user_id')})`)
        .bind(now - RETENTION.adminLogMs)
    );
    result.deleted += await changed(
      db
        .prepare(
          `DELETE FROM mail_log WHERE created_at < ?1
             AND NOT EXISTS (SELECT 1 FROM threads t JOIN report_holds h ON h.user_id = t.user_id WHERE t.id = mail_log.thread_id)`
        )
        .bind(now - RETENTION.mailLogMs)
    );
    result.deleted += await changed(db.prepare('DELETE FROM blocked_emails WHERE expires_at < ?1').bind(now));
    // Then a code whose address row is gone leaves every blocks row; the rows
    // stay, so their accounts stay blocked (spec draft 11, 4.13; AUDIT
    // inbox-4 r1 M2). One conditional write per row, against what was read,
    // so a Block again written meanwhile is kept and the rest clears on the
    // next run. The write also tests each code in its own statement, so a
    // code whose address row a Block again renewed stays.
    const LIVE = (code: string) => `EXISTS (SELECT 1 FROM blocked_emails e WHERE e.email_hash = ${code})`;
    let afterUser = '';
    for (;;) {
      const rows = await all<{ user_id: string; email_hash: string | null; earlier_hashes: string }>(
        db
          .prepare(
            `SELECT b.user_id, b.email_hash, b.earlier_hashes FROM blocks b
             WHERE b.user_id > ?1
               AND ((b.email_hash IS NOT NULL AND NOT ${LIVE('b.email_hash')})
                 OR EXISTS (SELECT 1 FROM json_each(b.earlier_hashes) j WHERE j.value IS NULL OR NOT ${LIVE('j.value')}))
             ORDER BY b.user_id LIMIT ?2`
          )
          .bind(afterUser, PAGE)
      );
      if (rows.length === 0) break;
      afterUser = rows[rows.length - 1].user_id;
      for (const b of rows) {
        await changed(
          db
            .prepare(
              `UPDATE blocks SET
                 email_hash = CASE WHEN email_hash IS NOT NULL AND NOT ${LIVE('blocks.email_hash')} THEN NULL ELSE email_hash END,
                 earlier_hashes = (SELECT json_group_array(j.value) FROM json_each(blocks.earlier_hashes) j WHERE ${LIVE('j.value')})
               WHERE user_id = ?1 AND email_hash IS ?2 AND earlier_hashes = ?3`
            )
            .bind(b.user_id, b.email_hash, b.earlier_hashes)
        );
      }
    }

    // 4. Objects still named by removed rows, on accounts with no hold.
    let after = '';
    for (;;) {
      const rows = await all<{ id: string; object_key: string; user_id: string }>(
        db
          .prepare(
            `SELECT a.id, a.object_key, t.user_id FROM attachments a JOIN threads t ON t.id = a.thread_id
             WHERE a.removed = 1 AND a.id > ?1 AND ${NOT_HELD('t.user_id')} ORDER BY a.id LIMIT ?2`
          )
          .bind(after, PAGE)
      );
      if (rows.length === 0) break;
      after = rows[rows.length - 1].id;
      const good = rows.filter((r) => !badKeys([r.object_key]));
      // Only objects still stored are deleted (and counted).
      const present: typeof good = [];
      for (const r of good) {
        meter.spend();
        let there = false;
        try {
          there = (await bucket.head(r.object_key)) !== null;
        } catch {
          there = true;
        }
        if (there) present.push(r);
      }
      // Once more, just before the bucket call (L5).
      const free = await freeOf(present.map((r) => r.user_id));
      const ready = present.filter((r) => free.has(r.user_id));
      const gone = await deleteKeys(ready.map((r) => r.object_key));
      result.deleted += gone.size;
    }
    await changed(
      db
        .prepare(
          `UPDATE messages SET body = ?1 WHERE removed = 1 AND body <> ?1
             AND thread_id IN (SELECT t.id FROM threads t WHERE ${NOT_HELD('t.user_id')})`
        )
        .bind(REMOVED_TEXT)
    );
  } catch (e) {
    if (!(e instanceof OutOfCalls)) throw e;
  }
  // What is still past retention: left by the budget, or by a failed delete.
  result.leftPastRetention = await pastRetention(db, now);

  await db
    .prepare('UPDATE sweeps SET ended_at = ?2, deleted = ?3, left_past_retention = ?4, failed_deletes = ?5 WHERE id = ?1')
    .bind(id, Math.max(Date.now(), now), result.deleted, result.leftPastRetention, result.failedDeletes)
    .run();
  return result;
}

/** Items past retention on accounts with no hold: expired threads, stale
 *  uploads, old log rows and expired hashes. Also read by George's page. */
/** `k` is a stored-file name of the form a/<32 hex>, in SQL (the same test
 *  as `isObjectKey`; D1 refuses a GLOB pattern as long as the plain one). */
const KEY_OK = (k: string) => `(length(${k}) = 34 AND substr(${k}, 1, 2) = 'a/' AND substr(${k}, 3) NOT GLOB '*[^0-9a-f]*')`;

/** How many stored files the sweep cannot delete because their names are
 *  not of the form, among what it would delete at `now`: an expired
 *  thread's screenshots, a stale upload, a removed screenshot; held
 *  accounts left out (DESIGN 2026-12-16-027, AUDIT inbox-4 r1 L2). */
export async function unreadableFiles(db: D1Db, now: number): Promise<number> {
  const row = await db
    .prepare(
      `SELECT count(DISTINCT k) AS n FROM (
         SELECT a.object_key AS k FROM attachments a JOIN threads t ON t.id = a.thread_id
           WHERE ${LAST_OF('t')} < ?1 AND ${NOT_HELD('t.user_id')}
         UNION ALL SELECT u.object_key FROM uploads u WHERE u.created_at < ?2 AND ${NOT_HELD('u.user_id')}
         UNION ALL SELECT a.object_key FROM attachments a JOIN threads t ON t.id = a.thread_id
           WHERE a.removed = 1 AND ${NOT_HELD('t.user_id')}
       ) WHERE NOT ${KEY_OK('k')}`
    )
    .bind(now - RETENTION.threadMs, now - RETENTION.uploadMs)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

export async function pastRetention(db: D1Db, now: number): Promise<number> {
  const LAST = LAST_OF('t');
  const row = await db
    .prepare(
      `SELECT
         (SELECT count(*) FROM threads t WHERE ${LAST} < ?1 AND ${NOT_HELD('t.user_id')})
       + (SELECT count(*) FROM uploads u WHERE u.created_at < ?2 AND ${NOT_HELD('u.user_id')})
       + (SELECT count(*) FROM admin_log l WHERE l.created_at < ?3 AND (l.target_user_id IS NULL OR ${NOT_HELD('l.target_user_id')}))
       + (SELECT count(*) FROM mail_log m WHERE m.created_at < ?4
            AND NOT EXISTS (SELECT 1 FROM threads t JOIN report_holds h ON h.user_id = t.user_id WHERE t.id = m.thread_id))
       + (SELECT count(*) FROM blocked_emails b WHERE b.expires_at < ?5) AS n`
    )
    .bind(now - RETENTION.threadMs, now - RETENTION.uploadMs, now - RETENTION.adminLogMs, now - RETENTION.mailLogMs, now)
    .first<{ n: number }>();
  return row?.n ?? 0;
}
