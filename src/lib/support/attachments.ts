/**
 * Screenshots in the store (specs/support-inbox.md draft 9, 4.11, 4.12):
 * the private bucket `spritebrew-support-files` (`SUPPORT_FILES`), its
 * `uploads`, `attachments` and `report_holds` rows, and every read and
 * delete of an object.
 *
 * - An object is named in `uploads` before it is written, so a send that
 *   dies part-way leaves a row the sweeper finds.
 * - Every read of an object key for showing or deleting checks, in the same
 *   statement, the owner or thread, the removed flag and the holds.
 * - A delete is checked: the object must answer "not found" afterwards,
 *   and only then is anything marked.
 * - While any hold names the account, a Remove marks for display and
 *   deletes nothing; the last lift completes those deletes (4.12).
 *
 * No text, address or account id is logged from here, and none goes into an
 * object's key or metadata.
 */

import type { CleanImage, ImageKind } from './image';
import { REMOVED_TEXT, type D1Db } from './store';
import { logCode } from './log';
import { newId } from './text';

/** What the routes need of an R2 bucket. */
export interface R2Like {
  put(key: string, value: Uint8Array, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null>;
  head(key: string): Promise<unknown | null>;
  delete(keys: string | string[]): Promise<unknown>;
}

/** A screenshot already written under its key, as the send stores it. */
export interface StoredImage {
  objectKey: string;
  kind: ImageKind;
  bytes: number;
  width: number;
  height: number;
  orientation: number;
  sha256: string;
}

export const CONTENT_TYPE: Record<ImageKind, string> = { png: 'image/png', jpg: 'image/jpeg' };

/** A fresh key that says nothing about the account, under `a/` (4.1). */
export function newObjectKey(): string {
  return `a/${newId()}`;
}

/** The only form of key a delete path deletes (spec draft 10, 4.11; ENG
 *  2026-12-11-048 item 2): `a/` and 32 lower-case hex. */
const OBJECT_KEY = /^a\/[0-9a-f]{32}$/;

export function isObjectKey(key: string): boolean {
  return OBJECT_KEY.test(key);
}

/** Any other key stops the delete: nothing is deleted, and it is reported
 *  (the code only, never the key). */
function keysOk(keys: string[]): boolean {
  if (keys.every(isObjectKey)) return true;
  logCode('delete', 'bad_key');
  return false;
}

export function storedImage(objectKey: string, image: Pick<CleanImage, 'kind' | 'bytes' | 'width' | 'height' | 'orientation' | 'sha256'>): StoredImage {
  return {
    objectKey,
    kind: image.kind,
    bytes: image.bytes.byteLength,
    width: image.width,
    height: image.height,
    orientation: image.orientation,
    sha256: image.sha256,
  };
}

// ---------------------------------------------------------------------------
// Uploads (4.11, order of writes).

/** Step 3: name the object before it exists. */
export async function beginUpload(db: D1Db, userId: string, objectKey: string, now: number): Promise<void> {
  await db.prepare('INSERT INTO uploads (object_key, user_id, created_at) VALUES (?1, ?2, ?3)').bind(objectKey, userId, now).run();
}

/** The cleaned bytes under their key, with their type and nothing else. */
export async function putImage(bucket: R2Like, objectKey: string, image: Pick<CleanImage, 'kind' | 'bytes'>): Promise<void> {
  await bucket.put(objectKey, image.bytes, { httpMetadata: { contentType: CONTENT_TYPE[image.kind] } });
}

/** Deletes an object and checks that it answers "not found"; a key not of
 *  the form `a/<32 hex>` deletes nothing and answers false. */
export async function deleteChecked(bucket: R2Like, objectKey: string): Promise<boolean> {
  if (!keysOk([objectKey])) return false;
  try {
    await bucket.delete(objectKey);
    return (await bucket.head(objectKey)) === null;
  } catch {
    return false;
  }
}

/** Step 5 and 6: a send that failed, or a retry that found its message
 *  stored, deletes its own object (checked) and then its uploads row. */
export async function dropUpload(db: D1Db, bucket: R2Like, objectKey: string): Promise<boolean> {
  if (!(await deleteChecked(bucket, objectKey))) return false;
  await db.prepare('DELETE FROM uploads WHERE object_key = ?1').bind(objectKey).run();
  return true;
}

// ---------------------------------------------------------------------------
// The person (4.11).

const HELD = 'EXISTS (SELECT 1 FROM report_holds h WHERE h.object_key = a.object_key)';
const FROZEN = 'EXISTS (SELECT 1 FROM report_holds h2 WHERE h2.user_id = t.user_id)';

/** Just before a delete, the same question again: is the file or its
 *  account held now? A hold placed meanwhile stops the delete (AUDIT
 *  inbox-3 r1 L3). */
async function stillFree(db: D1Db, objectKey: string): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT NOT EXISTS (SELECT 1 FROM report_holds h WHERE h.object_key = ?1
                          OR h.user_id = (SELECT t.user_id FROM attachments a JOIN threads t ON t.id = a.thread_id WHERE a.object_key = ?1)) AS free`
    )
    .bind(objectKey)
    .first<{ free: number }>();
  return row?.free === 1;
}

/** The person's own image, with the owner, the flag and the holds checked
 *  in one statement; null alike for none, not theirs, removed and held. */
export async function personImage(db: D1Db, userId: string, shortId: string, imageId: string): Promise<{ objectKey: string; kind: ImageKind; orientation: number } | null> {
  const row = await db
    .prepare(
      `SELECT a.object_key, a.type, a.orientation FROM attachments a JOIN threads t ON t.id = a.thread_id
       WHERE a.id = ?1 AND t.short_id = ?2 AND t.user_id = ?3 AND a.removed = 0 AND NOT ${HELD}`
    )
    .bind(imageId, shortId, userId)
    .first<{ object_key: string; type: ImageKind; orientation: number }>();
  return row ? { objectKey: row.object_key, kind: row.type, orientation: row.orientation } : null;
}

/** removed: deleted and marked; marked: marked for display only, under a
 *  hold; not_found; failed: the delete did not take, nothing marked. */
export type RemoveImageResult = 'removed' | 'marked' | 'not_found' | 'failed';

/** The person's Remove on their own image (4.11, AUDIT r6 L2). */
export async function personRemoveImage(db: D1Db, bucket: R2Like, userId: string, shortId: string, imageId: string): Promise<RemoveImageResult> {
  const row = await db
    .prepare(
      `SELECT a.object_key, ${HELD} AS held, ${FROZEN} AS frozen FROM attachments a JOIN threads t ON t.id = a.thread_id
       WHERE a.id = ?1 AND t.short_id = ?2 AND t.user_id = ?3 AND a.removed = 0`
    )
    .bind(imageId, shortId, userId)
    .first<{ object_key: string; held: number; frozen: number }>();
  if (!row) return 'not_found';
  const mark = db.prepare("UPDATE attachments SET removed = 1, removed_by = 'customer' WHERE id = ?1 AND removed = 0").bind(imageId);
  if (row.held === 1 || row.frozen === 1 || !(await stillFree(db, row.object_key))) {
    await mark.run();
    return 'marked';
  }
  if (!(await deleteChecked(bucket, row.object_key))) return 'failed';
  await mark.run();
  return 'removed';
}

// ---------------------------------------------------------------------------
// The owner (4.11, 4.12). The routes check the owner and the person-only
// step, and write the admin log first.

export interface OwnerImage {
  id: string;
  messageId: string;
  kind: ImageKind;
  bytes: number;
  width: number;
  height: number;
  orientation: number;
  removed: boolean;
  held: boolean;
  /** "Hold for report" is offered: a shown image not held, or a removed one
   *  a freeze still keeps (spec draft 10, 4.12). */
  holdable: boolean;
}

/** The thread's images as placeholders: never a key or a byte of the file. */
export async function ownerImages(db: D1Db, threadId: string, bucket: R2Like | null = null): Promise<OwnerImage[]> {
  const { results } = await db
    .prepare(
      `SELECT a.id, a.message_id, a.object_key, a.type, a.bytes, a.width, a.height, a.orientation, a.removed, ${HELD} AS held, ${FROZEN} AS frozen
       FROM attachments a JOIN threads t ON t.id = a.thread_id WHERE a.thread_id = ?1 ORDER BY a.created_at, a.rowid`
    )
    .bind(threadId)
    .all<{ id: string; message_id: string; object_key: string; type: ImageKind; bytes: number; width: number; height: number; orientation: number; removed: number; held: number; frozen: number }>();
  const out: OwnerImage[] = [];
  for (const r of results) {
    const removedHoldable = r.removed === 1 && r.held !== 1 && r.frozen === 1 && (await stored(bucket, r.object_key));
    out.push({
      id: r.id,
      messageId: r.message_id,
      kind: r.type,
      bytes: r.bytes,
      width: r.width,
      height: r.height,
      orientation: r.orientation,
      removed: r.removed === 1,
      held: r.held === 1,
      holdable: r.held !== 1 && (r.removed === 0 || removedHoldable),
    });
  }
  return out;
}

/** Is the object still stored? A removed image under a freeze is kept; one
 *  removed before the freeze is already deleted. No bucket, or a failed
 *  check, reads as no. */
async function stored(bucket: R2Like | null, objectKey: string): Promise<boolean> {
  if (!bucket) return false;
  try {
    return (await bucket.head(objectKey)) !== null;
  } catch {
    return false;
  }
}

/** An image of this thread to show the owner on a click: not removed, not held. */
export async function ownerImage(db: D1Db, threadId: string, imageId: string): Promise<{ objectKey: string; kind: ImageKind; orientation: number } | null> {
  const row = await db
    .prepare(`SELECT a.object_key, a.type, a.orientation FROM attachments a WHERE a.id = ?1 AND a.thread_id = ?2 AND a.removed = 0 AND NOT ${HELD}`)
    .bind(imageId, threadId)
    .first<{ object_key: string; type: ImageKind; orientation: number }>();
  return row ? { objectKey: row.object_key, kind: row.type, orientation: row.orientation } : null;
}

/** removed: deleted and marked, the body replaced; marked: for display
 *  only, under a hold, the body kept; held: the file is held, refused;
 *  not_found; failed: the delete did not take, nothing marked. */
export type OwnerRemoveResult = 'removed' | 'marked' | 'held' | 'not_found' | 'failed';

/** The owner's Remove on a message and its image (4.11, AUDIT r5 L2, r7 M1, r8 L2). */
export async function ownerRemoveMessage(db: D1Db, bucket: R2Like | null, threadId: string, messageId: string): Promise<OwnerRemoveResult> {
  const row = await db
    .prepare(
      `SELECT a.object_key, a.removed AS a_removed,
              CASE WHEN a.id IS NULL THEN 0 WHEN ${HELD} THEN 1 ELSE 0 END AS held, ${FROZEN} AS frozen
       FROM messages m JOIN threads t ON t.id = m.thread_id LEFT JOIN attachments a ON a.message_id = m.id
       WHERE m.id = ?1 AND m.thread_id = ?2`
    )
    .bind(messageId, threadId)
    .first<{ object_key: string | null; a_removed: number | null; held: number; frozen: number }>();
  if (!row) return 'not_found';
  if (row.held === 1) return 'held';
  const markImage = db.prepare("UPDATE attachments SET removed = 1, removed_by = coalesce(removed_by, 'owner') WHERE message_id = ?1").bind(messageId);
  if (row.frozen === 1 || (row.object_key !== null && !(await stillFree(db, row.object_key)))) {
    await db.batch([db.prepare('UPDATE messages SET removed = 1 WHERE id = ?1 AND thread_id = ?2').bind(messageId, threadId), markImage]);
    return 'marked';
  }
  if (row.object_key !== null && row.a_removed === 0) {
    if (!bucket || !(await deleteChecked(bucket, row.object_key))) return 'failed';
  }
  await db.batch([
    db.prepare('UPDATE messages SET body = ?3, removed = 1 WHERE id = ?1 AND thread_id = ?2').bind(messageId, threadId, REMOVED_TEXT),
    markImage,
  ]);
  return 'removed';
}

/** ok with present: true, the file is there; false, it was already gone;
 *  null, the check itself failed (AUDIT inbox-3 r1 L5). */
export type HoldResult = { ok: true; present: boolean | null } | { ok: false };

/** "Hold for report" (4.12): writes the hold row, then checks the object.
 *  A removed image can be held only while a hold names its account and its
 *  file is still stored (spec draft 10, 4.12); it gets its own row. */
export async function holdForReport(db: D1Db, bucket: R2Like, threadId: string, imageId: string, now: number): Promise<HoldResult> {
  const target = await db
    .prepare(
      `SELECT a.object_key, a.removed, ${FROZEN} AS frozen FROM attachments a JOIN threads t ON t.id = a.thread_id
       WHERE a.id = ?1 AND a.thread_id = ?2`
    )
    .bind(imageId, threadId)
    .first<{ object_key: string; removed: number; frozen: number }>();
  if (!target) return { ok: false };
  if (target.removed === 1 && (target.frozen !== 1 || !(await stored(bucket, target.object_key)))) return { ok: false };
  // The freeze is checked again in the insert itself: a removed image is
  // held only while a hold still names the account.
  await db
    .prepare(
      `INSERT INTO report_holds (object_key, user_id, thread_short_id, message_created_at, sha256, held_at, note)
       SELECT a.object_key, t.user_id, t.short_id, m.created_at, a.sha256, ?3, NULL
       FROM attachments a JOIN threads t ON t.id = a.thread_id JOIN messages m ON m.id = a.message_id
       WHERE a.id = ?1 AND a.thread_id = ?2 AND (a.removed = 0 OR ${FROZEN}) AND NOT ${HELD}`
    )
    .bind(imageId, threadId, now)
    .run();
  const held = await db
    .prepare('SELECT h.object_key FROM report_holds h JOIN attachments a ON a.object_key = h.object_key WHERE a.id = ?1 AND a.thread_id = ?2')
    .bind(imageId, threadId)
    .first<{ object_key: string }>();
  if (!held) return { ok: false };
  let present: boolean | null = null;
  try {
    present = (await bucket.head(held.object_key)) !== null;
  } catch {
    present = null;
  }
  return { ok: true, present };
}

/** lifted; not_found: not held; failed: a delete did not take, and the
 *  hold row stays to press again. */
export type LiftResult = 'lifted' | 'not_found' | 'failed';

/**
 * Lift a hold (4.12, AUDIT r8 L2): mark the held image removed, delete it
 * (checked); if this is the account's last hold, complete the deletes and
 * body replacements the freeze kept back; delete the hold row last.
 */
export async function liftReportHold(db: D1Db, bucket: R2Like, threadId: string, imageId: string): Promise<LiftResult> {
  const row = await db
    .prepare('SELECT h.object_key, h.user_id FROM report_holds h JOIN attachments a ON a.object_key = h.object_key WHERE a.id = ?1 AND a.thread_id = ?2')
    .bind(imageId, threadId)
    .first<{ object_key: string; user_id: string }>();
  if (!row) return 'not_found';
  // The last lift checks every key it will delete before deleting any.
  const holds = await db.prepare('SELECT count(*) AS n FROM report_holds WHERE user_id = ?1').bind(row.user_id).first<{ n: number }>();
  const last = (holds?.n ?? 0) === 1;
  if (!keysOk(last ? [row.object_key, ...(await keptBackKeys(db, row.user_id, row.object_key))] : [row.object_key])) return 'failed';
  await db.prepare("UPDATE attachments SET removed = 1, removed_by = coalesce(removed_by, 'owner') WHERE object_key = ?1").bind(row.object_key).run();
  if (!(await deleteChecked(bucket, row.object_key))) return 'failed';
  if (last && !(await completeKeptBack(db, bucket, row.user_id, row.object_key))) return 'failed';
  await db.prepare('DELETE FROM report_holds WHERE object_key = ?1').bind(row.object_key).run();
  return 'lifted';
}

/** No hold names this account but the one being lifted (4.11, AUDIT r8 L1). */
const NO_OTHER_HOLD = 'NOT EXISTS (SELECT 1 FROM report_holds h WHERE h.user_id = ?1 AND h.object_key <> ?2)';

/** The files a freeze kept back for an account, read only while no other
 *  hold names it, in the same statement (AUDIT inbox-3 r1 L3). */
export async function keptBackKeys(db: D1Db, userId: string, liftedKey: string): Promise<string[]> {
  const { results } = await db
    .prepare(
      `SELECT a.object_key FROM attachments a JOIN threads t ON t.id = a.thread_id
       WHERE t.user_id = ?1 AND a.removed = 1 AND a.object_key <> ?2 AND ${NO_OTHER_HOLD}`
    )
    .bind(userId, liftedKey)
    .all<{ object_key: string }>();
  return results.map((r) => r.object_key);
}

/** The deletes and body replacements a freeze kept back for an account;
 *  a hold placed meanwhile stops them. */
async function completeKeptBack(db: D1Db, bucket: R2Like, userId: string, liftedKey: string): Promise<boolean> {
  const keys = await keptBackKeys(db, userId, liftedKey);
  if (!keysOk(keys)) return false;
  for (const key of keys) {
    const still = await db.prepare(`SELECT ${NO_OTHER_HOLD} AS free`).bind(userId, liftedKey).first<{ free: number }>();
    if (still?.free !== 1) return false;
    if (!(await deleteChecked(bucket, key))) return false;
  }
  await db
    .prepare(
      `UPDATE messages SET body = ?3 WHERE removed = 1 AND body <> ?3
         AND thread_id IN (SELECT id FROM threads WHERE user_id = ?1) AND ${NO_OTHER_HOLD}`
    )
    .bind(userId, liftedKey, REMOVED_TEXT)
    .run();
  return true;
}

/** "Export for report" (4.12, AUDIT r7 L1, r8 L3): only a key a hold names,
 *  inside a .zip, because a bare image shows as a thumbnail on a Mac. */
export async function exportReport(db: D1Db, bucket: R2Like, threadId: string, imageId: string): Promise<{ zip: Uint8Array; fileName: string } | null> {
  const row = await db
    .prepare(
      `SELECT h.object_key, h.thread_short_id, a.type FROM report_holds h JOIN attachments a ON a.object_key = h.object_key
       WHERE a.id = ?1 AND a.thread_id = ?2`
    )
    .bind(imageId, threadId)
    .first<{ object_key: string; thread_short_id: string; type: ImageKind }>();
  if (!row) return null;
  const object = await bucket.get(row.object_key);
  if (!object) return null;
  const bytes = new Uint8Array(await object.arrayBuffer());
  const base = `report-${row.thread_short_id}`;
  return { zip: storedZip(`${base}.${row.type === 'png' ? 'png' : 'jpg'}`, bytes), fileName: `${base}.zip` };
}

// ---------------------------------------------------------------------------
// A .zip with one stored (uncompressed) entry.

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function storedZip(name: string, data: Uint8Array): Uint8Array {
  const nameBytes = new TextEncoder().encode(name);
  const crc = crc32(data);
  const local = new DataView(new ArrayBuffer(30));
  local.setUint32(0, 0x04034b50, true);
  local.setUint16(4, 20, true);
  local.setUint32(14, crc, true);
  local.setUint32(18, data.length, true);
  local.setUint32(22, data.length, true);
  local.setUint16(26, nameBytes.length, true);
  const central = new DataView(new ArrayBuffer(46));
  central.setUint32(0, 0x02014b50, true);
  central.setUint16(4, 20, true);
  central.setUint16(6, 20, true);
  central.setUint32(16, crc, true);
  central.setUint32(20, data.length, true);
  central.setUint32(24, data.length, true);
  central.setUint16(28, nameBytes.length, true);
  const centralAt = 30 + nameBytes.length + data.length;
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, 1, true);
  end.setUint16(10, 1, true);
  end.setUint32(12, 46 + nameBytes.length, true);
  end.setUint32(16, centralAt, true);
  const parts = [new Uint8Array(local.buffer), nameBytes, data, new Uint8Array(central.buffer), nameBytes, new Uint8Array(end.buffer)];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
