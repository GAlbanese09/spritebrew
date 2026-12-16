// The support inbox's screenshots in the store (specs/support-inbox.md
// draft 9, 4.5, 4.11, 4.12), run against Miniflare's D1 and R2 with
// migrations-support/ applied:
//
// 1. A send with an image writes the message, its attachments row and the
//    delete of its uploads row in one batch; at most 5 images per account
//    per UTC day, checked in the insert itself, and before any upload.
// 2. The person's read shows their own image's facts, or "removed" for one
//    removed or held; the person's image read checks the owner, the flag
//    and the holds in one statement.
// 3. The person's Remove: delete, check, mark; marks only while a hold
//    names the account, or the image itself is held.
// 4. The owner's Remove, Hold for report, Lift and Export for report.
//
// Every account id here is invented. Run from the repo root:
// `node scripts/inbox-attach-test.mjs`. Writes only its esbuild bundles, to
// local/.inbox-attach-test (gitignored).

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Miniflare } from 'miniflare';
import JSZip from 'jszip';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.inbox-attach-test');
async function bundle(entry, name) {
  const outfile = path.join(OUT, `${name}.mjs`);
  await build({ entryPoints: [path.join(ROOT, entry)], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'silent', alias: { '@': path.join(ROOT, 'src') } });
  return import(pathToFileURL(outfile).href);
}
const store = await bundle('src/lib/support/store.ts', 'store');
const att = await bundle('src/lib/support/attachments.ts', 'attachments');

let failed = 0;
const check = (name, ok, detail) => {
  if (ok) console.log(`pass  ${name}`);
  else { failed++; console.log(`FAIL  ${name}${detail === undefined ? '' : ' ' + JSON.stringify(detail)}`); }
};

const MIGRATION = fs.readFileSync(path.join(ROOT, 'migrations-support/0001_support.sql'), 'utf8');
async function fresh() {
  const mf = new Miniflare({ modules: true, script: 'export default { fetch() { return new Response("") } }', d1Databases: ['SUPPORT_DB'], r2Buckets: ['SUPPORT_FILES'] });
  const db = await mf.getD1Database('SUPPORT_DB');
  const statements = MIGRATION.split(/;\s*\n/).map((s) => s.replace(/--[^\n]*\n/g, '\n').trim()).filter(Boolean);
  for (const s of statements) await db.prepare(s).run();
  return { mf, db, bucket: await mf.getR2Bucket('SUPPORT_FILES') };
}
const A = 'user_attach_A0001';
const B = 'user_attach_B0002';
const DAY = 86_400_000;
const T0 = Date.UTC(2026, 11, 14, 9, 0, 0);
let keyN = 0;
const clientKey = () => `ck_${String(++keyN).padStart(20, '0')}`;
const image = (n = 1) => ({ kind: 'png', bytes: new Uint8Array([137, 80, 78, 71, n]), width: 10 + n, height: 20, orientation: 1, sha256: 'a'.repeat(63) + (n % 10) });
async function upload(db, bucket, user, now, n = 1) {
  const key = att.newObjectKey();
  const img = image(n);
  await att.beginUpload(db, user, key, now);
  await att.putImage(bucket, key, img);
  return att.storedImage(key, img);
}
const newThread = (db, user, now, img = null, ck = clientKey()) =>
  store.createThread(db, { userId: user, kind: 'bug', body: 'The export button does nothing', clientKey: ck, sourcePage: '/generate', sourceClient: 'web', appVersion: '1', now, image: img });
const append = (db, user, shortId, now, img = null, ck = clientKey()) =>
  store.appendMessage(db, { userId: user, shortId, body: 'Here is what I see', clientKey: ck, now, image: img });
const one = (db, sql, ...b) => db.prepare(sql).bind(...b).first();
const count = async (db, table) => (await db.prepare(`SELECT count(*) AS n FROM ${table}`).first()).n;

// --- 1. Sends with an image -------------------------------------------------
{
  const { mf, db, bucket } = await fresh();
  const img1 = await upload(db, bucket, A, T0);
  const t = await newThread(db, A, T0, img1);
  const row = await one(db, 'SELECT a.*, m.body FROM attachments a JOIN messages m ON m.id = a.message_id');
  check('a1 a new thread with an image stores its attachments row and drops its uploads row in the same batch',
    t.ok && !t.replayed && row && row.object_key === img1.objectKey && row.type === 'png' && row.width === 11 && row.height === 20 && row.bytes === 5
    && row.sha256 === img1.sha256 && row.removed === 0 && (await count(db, 'uploads')) === 0);
  const img2 = await upload(db, bucket, A, T0 + 20_000, 2);
  const r2 = await append(db, A, t.shortId, T0 + 20_000, img2);
  check('a2 an append with an image does the same', r2.ok && (await count(db, 'attachments')) === 2 && (await count(db, 'uploads')) === 0);

  // Five a day, in the insert itself; a send with no image still goes.
  let now = T0 + 40_000;
  for (let n = 3; n <= 5; n++) {
    now += 20_000;
    const r = await append(db, A, t.shortId, now, await upload(db, bucket, A, now, n));
    if (!r.ok) check(`a3 setup ${n}`, false, r);
  }
  now += 20_000;
  const pre = await store.limitsRefusal(db, A, now, false, true);
  const sixth = await upload(db, bucket, A, now, 6);
  const before = await count(db, 'messages');
  const r6 = await append(db, A, t.shortId, now, sixth);
  check('a3 the sixth image of the UTC day is refused in the insert, and nothing is stored',
    !r6.ok && r6.reason === 'images_today' && r6.retryAt === Math.floor(now / DAY) * DAY + DAY && (await count(db, 'messages')) === before && (await count(db, 'attachments')) === 5);
  check('a3b the cheap pre-check says so before any upload; a text-only send is not refused', pre && pre.reason === 'images_today' && (await store.limitsRefusal(db, A, now, false, false)) === null);
  const plain = await append(db, A, t.shortId, now);
  check('a3c a send with no image still goes that day', plain.ok);
  const ntImage = await newThread(db, A, now + 20_000, await upload(db, bucket, A, now + 20_000, 9));
  check('a3e a new thread with a sixth image that day is refused the same way', !ntImage.ok && ntImage.reason === 'images_today' && (await count(db, 'threads')) === 1);
  const nextDay = Math.floor(now / DAY) * DAY + DAY + 1000;
  const r7 = await append(db, A, t.shortId, nextDay, await upload(db, bucket, A, nextDay, 7));
  check('a3d the next UTC day an image goes again', r7.ok);

  // A retry with the same key adds nothing.
  const ck = clientKey();
  const later = nextDay + 60_000;
  const first = await append(db, A, t.shortId, later, await upload(db, bucket, A, later, 8), ck);
  const again = await append(db, A, t.shortId, later + 1, await upload(db, bucket, A, later + 1, 9), ck);
  check('a4 a retry with the same key returns the stored message and adds no second image', first.ok && again.ok && again.replayed && (await count(db, 'attachments')) === 7);
  // The two refused sends' uploads (a3, a3e) and the retry's stay named.
  check('a4b the retry\'s own upload is still named in uploads, for the route to drop', (await count(db, 'uploads')) === 3);

  // The pre-check for a blocked account and the gap.
  await db.prepare('INSERT INTO blocks (user_id, email_hash, created_at) VALUES (?1, NULL, ?2)').bind(B, T0).run();
  const blocked = await store.limitsRefusal(db, B, T0, true, true);
  const fast = await store.limitsRefusal(db, A, later + 2, false, true);
  check('a5 the pre-check refuses a blocked account and a send inside the 10-second gap', blocked?.reason === 'blocked' && fast?.reason === 'too_fast');
  await mf.dispose();
}

// --- 2 and 3. The person's read, image and Remove ----------------------------
{
  const { mf, db, bucket } = await fresh();
  const t = await newThread(db, A, T0, await upload(db, bucket, A, T0, 1));
  const r2 = await append(db, A, t.shortId, T0 + 20_000, await upload(db, bucket, A, T0 + 20_000, 2));
  await append(db, A, t.shortId, T0 + 40_000);
  const read = await store.readThread(db, A, t.shortId);
  const imgs = read.messages.map((m) => m.image);
  check('a6 the person\'s read carries each own image\'s id, type, size and orientation, and null for a message with none',
    imgs.length === 3 && imgs[0]?.kind === 'png' && imgs[0].width === 11 && imgs[0].bytes === 5 && typeof imgs[0].id === 'string' && imgs[1]?.width === 12 && imgs[2] === null && r2.ok);
  const [id1, id2] = [imgs[0].id, imgs[1].id];
  const mine = await att.personImage(db, A, t.shortId, id1);
  check('a7 the person reads their own image by thread and id', mine?.objectKey && mine.kind === 'png' && mine.orientation === 1);
  check('a7b another account, a wrong thread, or an unknown id reads nothing, alike',
    (await att.personImage(db, B, t.shortId, id1)) === null && (await att.personImage(db, A, 'zzzzzzzz', id1)) === null && (await att.personImage(db, A, t.shortId, 'nope')) === null);

  const r = await att.personRemoveImage(db, bucket, A, t.shortId, id1);
  const row = await one(db, 'SELECT removed, removed_by, object_key FROM attachments WHERE id = ?1', id1);
  check('a8 the person\'s Remove deletes the object, checks it is gone, then marks the row removed by the customer',
    r === 'removed' && row.removed === 1 && row.removed_by === 'customer' && (await bucket.head(row.object_key)) === null);
  check('a8b a removed image reads as removed and is not served', (await store.readThread(db, A, t.shortId)).messages[0].image === 'removed' && (await att.personImage(db, A, t.shortId, id1)) === null);
  check('a8c another account\'s Remove finds nothing', (await att.personRemoveImage(db, bucket, B, t.shortId, id2)) === 'not_found');

  // A failed delete marks nothing.
  const broken = { delete: async () => { throw new Error('r2 down'); }, head: (k) => bucket.head(k), put: bucket.put.bind(bucket), get: bucket.get.bind(bucket) };
  check('a8d a failed delete marks nothing', (await att.personRemoveImage(db, broken, A, t.shortId, id2)) === 'failed'
    && (await one(db, 'SELECT removed FROM attachments WHERE id = ?1', id2)).removed === 0);

  // A hold on the account: the person's Remove marks only.
  const t2 = await newThread(db, A, T0 + 60_000, await upload(db, bucket, A, T0 + 60_000, 3));
  const tid2 = (await one(db, 'SELECT id FROM threads WHERE short_id = ?1', t2.shortId)).id;
  const idHeld = (await store.readThread(db, A, t2.shortId)).messages[0].image.id;
  const hold = await att.holdForReport(db, bucket, tid2, idHeld, T0 + 70_000);
  check('a9 Hold for report writes its row and reports the object present', hold.ok && hold.present
    && (await one(db, 'SELECT user_id, thread_short_id FROM report_holds')).user_id === A);
  check('a9b a held image reads as removed for the person and is served to no one',
    (await store.readThread(db, A, t2.shortId)).messages[0].image === 'removed' && (await att.personImage(db, A, t2.shortId, idHeld)) === null
    && (await att.ownerImage(db, tid2, idHeld)) === null);
  const keyHeld = (await one(db, 'SELECT object_key FROM attachments WHERE id = ?1', idHeld)).object_key;
  const rHeld = await att.personRemoveImage(db, bucket, A, t2.shortId, idHeld);
  const r2nd = await att.personRemoveImage(db, bucket, A, t.shortId, id2);
  check('a9c while a hold names the account, the person\'s Remove marks the image and deletes nothing, held or not',
    rHeld === 'marked' && r2nd === 'marked' && (await bucket.head(keyHeld)) !== null
    && (await bucket.head((await one(db, 'SELECT object_key FROM attachments WHERE id = ?1', id2)).object_key)) !== null
    && (await one(db, 'SELECT removed FROM attachments WHERE id = ?1', id2)).removed === 1);
  await mf.dispose();
}

// --- 4. The owner's side ----------------------------------------------------
{
  const { mf, db, bucket } = await fresh();
  const t = await newThread(db, A, T0, await upload(db, bucket, A, T0, 1));
  const tid = (await one(db, 'SELECT id FROM threads WHERE short_id = ?1', t.shortId)).id;
  await append(db, A, t.shortId, T0 + 20_000, await upload(db, bucket, A, T0 + 20_000, 2));
  await append(db, A, t.shortId, T0 + 40_000, await upload(db, bucket, A, T0 + 40_000, 3));
  const rows = (await db.prepare('SELECT a.id, a.object_key, a.message_id FROM attachments a ORDER BY a.created_at').all()).results;
  const [x1, x2, x3] = rows;
  const owner = await att.ownerImage(db, tid, x1.id);
  check('a10 the owner reads an image by its thread', owner?.objectKey === x1.object_key && owner.kind === 'png' && (await att.ownerImage(db, 'other', x1.id)) === null);
  const list = await att.ownerImages(db, tid);
  check('a10b the owner\'s list gives each image\'s placeholder facts, and never its key', list.length === 3 && list[0].messageId === x1.message_id
    && list[0].kind === 'png' && list[0].bytes === 5 && list[0].width === 11 && list[0].removed === false && list[0].held === false && !('objectKey' in list[0]));

  // Remove, no hold: the object first, then the marks; the body replaced.
  const rm = await att.ownerRemoveMessage(db, bucket, tid, x1.message_id);
  const m1 = await one(db, 'SELECT body, removed FROM messages WHERE id = ?1', x1.message_id);
  const a1 = await one(db, 'SELECT removed, removed_by FROM attachments WHERE id = ?1', x1.id);
  check('a11 the owner\'s Remove deletes the object, checks it, then marks the message and its image; the body is replaced',
    rm === 'removed' && (await bucket.head(x1.object_key)) === null && m1.removed === 1 && m1.body === store.REMOVED_TEXT && a1.removed === 1 && a1.removed_by === 'owner');
  const broken = { put: bucket.put.bind(bucket), get: bucket.get.bind(bucket), head: (k) => bucket.head(k), delete: async () => {} };
  check('a11b a delete that leaves the object marks nothing', (await att.ownerRemoveMessage(db, broken, tid, x2.message_id)) === 'failed'
    && (await one(db, 'SELECT removed FROM messages WHERE id = ?1', x2.message_id)).removed === 0);

  // Hold x2: the held file refuses Remove; the account is frozen.
  const h = await att.holdForReport(db, bucket, tid, x2.id, T0 + 60_000);
  check('a12 Remove refuses a held file', h.ok && (await att.ownerRemoveMessage(db, bucket, tid, x2.message_id)) === 'held');
  const fz = await att.ownerRemoveMessage(db, bucket, tid, x3.message_id);
  const m3 = await one(db, 'SELECT body, removed FROM messages WHERE id = ?1', x3.message_id);
  check('a12b while frozen, Remove marks the message and its image for display, keeps the body and deletes nothing',
    fz === 'marked' && m3.removed === 1 && m3.body !== store.REMOVED_TEXT && (await bucket.head(x3.object_key)) !== null
    && (await one(db, 'SELECT removed FROM attachments WHERE id = ?1', x3.id)).removed === 1);
  check('a12c a removed message shows "Removed" on the person\'s read from the flag, during the freeze too',
    (await store.readThread(db, A, t.shortId)).messages[2].body === store.REMOVED_TEXT);
  check('a12d holding the same image twice adds no second row', (await att.holdForReport(db, bucket, tid, x2.id, T0 + 61_000)).ok && (await count(db, 'report_holds')) === 1);

  // Export: only a held key, as a zip with the file inside.
  const ex = await att.exportReport(db, bucket, tid, x2.id);
  const zip = ex ? await JSZip.loadAsync(ex.zip) : null;
  const names = zip ? Object.keys(zip.files) : [];
  const inner = zip ? await zip.file(names[0]).async('uint8array') : null;
  check('a13 Export for report serves a held file inside a zip with one entry, its bytes unchanged',
    ex && names.length === 1 && /\.png$/.test(names[0]) && inner && Buffer.from(inner).equals(Buffer.from(image(2).bytes)) && /\.zip$/.test(ex.fileName));
  check('a13b Export for report finds nothing for an image that is not held', (await att.exportReport(db, bucket, tid, x3.id)) === null);

  // A second hold: lifting one keeps the freeze.
  const t2 = await newThread(db, A, T0 + 80_000, await upload(db, bucket, A, T0 + 80_000, 4));
  const tid2 = (await one(db, 'SELECT id FROM threads WHERE short_id = ?1', t2.shortId)).id;
  const y = await one(db, 'SELECT id, object_key FROM attachments WHERE thread_id = ?1', tid2);
  await att.holdForReport(db, bucket, tid2, y.id, T0 + 90_000);
  const l1 = await att.liftReportHold(db, bucket, tid2, y.id);
  check('a14 a lift marks the held image removed, deletes it (checked) and its hold row last; another hold keeps the freeze',
    l1 === 'lifted' && (await bucket.head(y.object_key)) === null && (await count(db, 'report_holds')) === 1
    && (await one(db, 'SELECT removed FROM attachments WHERE id = ?1', y.id)).removed === 1
    && (await bucket.head(x3.object_key)) !== null && (await one(db, 'SELECT body FROM messages WHERE id = ?1', x3.message_id)).body !== store.REMOVED_TEXT);
  const failLift = await att.liftReportHold(db, broken, tid, x2.id);
  check('a14b a lift whose delete fails leaves the hold in place to press again', failLift === 'failed' && (await count(db, 'report_holds')) === 1);
  const l2 = await att.liftReportHold(db, bucket, tid, x2.id);
  check('a14c the last lift completes the pending deletes and replaces the bodies removed during the freeze',
    l2 === 'lifted' && (await count(db, 'report_holds')) === 0 && (await bucket.head(x2.object_key)) === null && (await bucket.head(x3.object_key)) === null
    && (await one(db, 'SELECT body FROM messages WHERE id = ?1', x3.message_id)).body === store.REMOVED_TEXT);
  check('a14d lifting what is not held finds nothing', (await att.liftReportHold(db, bucket, tid, x2.id)) === 'not_found');

  // An object gone before the hold: the hold says so.
  const t3 = await newThread(db, A, T0 + 120_000, await upload(db, bucket, A, T0 + 120_000, 5));
  const tid3 = (await one(db, 'SELECT id FROM threads WHERE short_id = ?1', t3.shortId)).id;
  const z = await one(db, 'SELECT id, object_key FROM attachments WHERE thread_id = ?1', tid3);
  await bucket.delete(z.object_key);
  const hz = await att.holdForReport(db, bucket, tid3, z.id, T0 + 130_000);
  check('a15 Hold for report checks the object afterwards and says plainly when it is already gone', hz.ok && hz.present === false);
  // AUDIT inbox-3 r1 L5: a check that fails is not "gone".
  const t4 = await newThread(db, A, T0 + DAY + 140_000, await upload(db, bucket, A, T0 + DAY + 140_000, 6));
  const tid4 = (await one(db, 'SELECT id FROM threads WHERE short_id = ?1', t4.shortId)).id;
  const z4 = await one(db, 'SELECT id FROM attachments WHERE thread_id = ?1', tid4);
  const blind = { put: bucket.put.bind(bucket), get: bucket.get.bind(bucket), delete: (k) => bucket.delete(k), head: async () => { throw new Error('r2 down'); } };
  const hu = await att.holdForReport(db, blind, tid4, z4.id, T0 + 150_000);
  check('a15b when the check after a hold itself fails, the hold says it could not check, not that the file is gone', hu.ok && hu.present === null);
  // AUDIT inbox-3 r1 L3: the last lift's deletes are read with "no other
  // hold on this account" in the same statement.
  const kept = await att.keptBackKeys(db, A, 'a/none');
  check('a15c while another hold names the account, the kept-back keys read as none', Array.isArray(kept) && kept.length === 0);
  await mf.dispose();
}

// --- 5. Uploads -------------------------------------------------------------
{
  const { mf, db, bucket } = await fresh();
  const img = await upload(db, bucket, A, T0);
  check('a16 an upload names its object in uploads before the object is written, under a key with no account id',
    (await count(db, 'uploads')) === 1 && (await bucket.head(img.objectKey)) !== null && !img.objectKey.includes(A) && /^a\/[0-9a-f]{32}$/.test(img.objectKey));
  const stuck = { put: bucket.put.bind(bucket), get: bucket.get.bind(bucket), head: (k) => bucket.head(k), delete: async () => {} };
  check('a16b dropping an upload whose object will not go keeps its row', (await att.dropUpload(db, stuck, img.objectKey)) === false && (await count(db, 'uploads')) === 1);
  check('a16c dropping it deletes the object, checks it, then the row', (await att.dropUpload(db, bucket, img.objectKey)) === true
    && (await count(db, 'uploads')) === 0 && (await bucket.head(img.objectKey)) === null);
  const obj = await bucket.head((await upload(db, bucket, A, T0, 2)).objectKey);
  check('a16d the object is stored with its type and nothing else about the account', obj.httpMetadata?.contentType === 'image/png' && Object.keys(obj.customMetadata ?? {}).length === 0);
  await mf.dispose();
}

// --- 6. A hold placed mid-step (AUDIT inbox-3 r2 N1) ------------------------
// Each test places a hold at the moment named, through the real database,
// and checks that the re-check just before a delete keeps the file.

/** The database, with a hook that runs once just after the first read whose
 *  SQL starts with `startsWith` has answered. Every other statement is the
 *  real one, so batches still work. */
function hookAfterRead(db, startsWith, hook) {
  let fired = false;
  return {
    prepare(sql) {
      const st = db.prepare(sql);
      if (fired || !sql.trimStart().startsWith(startsWith)) return st;
      return {
        bind: (...b) => {
          const bound = st.bind(...b);
          return { first: async (...a) => { const r = await bound.first(...a); if (!fired) { fired = true; await hook(); } return r; } };
        },
      };
    },
    batch: (stmts) => db.batch(stmts),
  };
}
{
  const { mf, db, bucket } = await fresh();
  // A thread with three images: X to remove, W to hold mid-step, V for the owner.
  const t = await newThread(db, A, T0, await upload(db, bucket, A, T0, 1));
  await append(db, A, t.shortId, T0 + 10_000, await upload(db, bucket, A, T0 + 10_000, 2));
  await append(db, A, t.shortId, T0 + 20_000, await upload(db, bucket, A, T0 + 20_000, 3));
  const tid = (await one(db, 'SELECT id FROM threads WHERE short_id = ?1', t.shortId)).id;
  const [x, w, v] = (await db.prepare('SELECT id, message_id, object_key FROM attachments WHERE thread_id = ?1 ORDER BY rowid').bind(tid).all()).results;

  // The person's Remove has read "not held"; a hold on W lands before its delete.
  const raced = hookAfterRead(db, 'SELECT a.object_key, EXISTS', () => att.holdForReport(db, bucket, tid, w.id, T0 + 30_000));
  const pr = await att.personRemoveImage(raced, bucket, A, t.shortId, x.id);
  check('a17 a hold placed just after the person\'s Remove read "not held" keeps the file: the image is only marked',
    pr === 'marked' && (await bucket.head(x.object_key)) !== null && (await one(db, 'SELECT removed FROM attachments WHERE id = ?1', x.id)).removed === 1, pr);
  await att.liftReportHold(db, bucket, tid, w.id);

  // The owner's Remove has read its row; a hold on another image of the account lands before its delete.
  const t2 = await newThread(db, A, T0 + DAY, await upload(db, bucket, A, T0 + DAY, 4));
  const tid2 = (await one(db, 'SELECT id FROM threads WHERE short_id = ?1', t2.shortId)).id;
  const u = await one(db, 'SELECT id FROM attachments WHERE thread_id = ?1', tid2);
  const raced2 = hookAfterRead(db, 'SELECT a.object_key, a.removed AS a_removed', () => att.holdForReport(db, bucket, tid2, u.id, T0 + DAY + 1_000));
  const or = await att.ownerRemoveMessage(raced2, bucket, tid, v.message_id);
  check('a17b a hold placed just after the owner\'s Remove read its row keeps the file: the message is only marked',
    or === 'marked' && (await bucket.head(v.object_key)) !== null && (await one(db, 'SELECT removed FROM messages WHERE id = ?1', v.message_id)).removed === 1, or);

  await mf.dispose();
}
{
  // The last lift, part-way through the kept-back deletes: a hold placed
  // after the first of them stops the rest. Account B: H held, K1 and K2
  // removed under the freeze (files kept back), Q to hold mid-step.
  const { mf, db, bucket } = await fresh();
  const t = await newThread(db, B, T0, await upload(db, bucket, B, T0, 1));
  for (const [i, n] of [[1, 2], [2, 3], [3, 4]]) await append(db, B, t.shortId, T0 + i * 10_000, await upload(db, bucket, B, T0 + i * 10_000, n));
  const tid = (await one(db, 'SELECT id FROM threads WHERE short_id = ?1', t.shortId)).id;
  const [h, k1, k2, q] = (await db.prepare('SELECT id, message_id, object_key FROM attachments WHERE thread_id = ?1 ORDER BY rowid').bind(tid).all()).results;
  await att.holdForReport(db, bucket, tid, h.id, T0 + 60_000);
  const marked = [await att.ownerRemoveMessage(db, bucket, tid, k1.message_id), await att.ownerRemoveMessage(db, bucket, tid, k2.message_id)];
  const keptBack = [k1.object_key, k2.object_key];
  let placedAfter = null;
  const midway = {
    put: bucket.put.bind(bucket), get: bucket.get.bind(bucket), head: (k) => bucket.head(k),
    delete: async (k) => {
      await bucket.delete(k);
      if (placedAfter === null && keptBack.includes(k)) { placedAfter = k; await att.holdForReport(db, bucket, tid, q.id, T0 + 70_000); }
    },
  };
  const lift = await att.liftReportHold(db, midway, tid, h.id);
  const left = [];
  for (const k of keptBack) if ((await bucket.head(k)) !== null) left.push(k);
  check('a17c a hold placed after the last lift\'s first kept-back delete stops the next one; the lift asks to be pressed again',
    JSON.stringify(marked) === '["marked","marked"]' && placedAfter !== null && lift === 'failed' && left.length === 1 && !left.includes(placedAfter)
    && (await one(db, 'SELECT count(*) AS n FROM report_holds WHERE object_key = ?1', h.object_key)).n === 1, { marked, placedAfter, lift, left: left.length });
  await mf.dispose();
}

// --- 7. Only keys of the form a/<32 hex> are deleted (spec draft 10, 4.11;
// ENG 2026-12-11-048 item 2; AUDIT inbox-3 r1 L6) ------------------------
{
  const { mf, db, bucket } = await fresh();
  const warned = [];
  const realWarn = console.warn;
  console.warn = (line) => warned.push(String(line));
  let deletes = 0;
  const counting = { put: bucket.put.bind(bucket), get: bucket.get.bind(bucket), head: (k) => bucket.head(k), delete: async (k) => { deletes++; return bucket.delete(k); } };
  const bad = ['s/legacy0001', 'a/' + 'g'.repeat(32), 'a/' + 'a'.repeat(31), 'a/' + 'a'.repeat(32) + '/x', 'A/' + 'a'.repeat(32), 'a/' + 'A'.repeat(32), '../a/' + 'a'.repeat(32), ''];
  let allRefused = true;
  for (const k of bad) if ((await att.deleteChecked(counting, k)) !== false) allRefused = false;
  const reports = warned.filter((l) => { try { const j = JSON.parse(l); return j.source === 'inbox' && j.route === 'delete' && j.code === 'bad_key'; } catch { return false; } });
  check('k1 a delete given a key not of the form a/<32 hex> deletes nothing, answers failed, and reports it without the key',
    allRefused && deletes === 0 && reports.length === bad.length && reports.every((l) => !l.includes('legacy')), { deletes, reports: reports.length });
  check('k1b the key form is exactly a/ and 32 lower-case hex', typeof att.isObjectKey === 'function' && att.isObjectKey('a/' + '0123456789abcdef'.repeat(2)) && bad.every((k) => !att.isObjectKey(k)));

  // The person's Remove on a row whose key is not of the form.
  const t = await newThread(db, A, T0, await upload(db, bucket, A, T0, 1));
  const x = await one(db, 'SELECT id, object_key FROM attachments');
  await bucket.put('s/legacy0001', new Uint8Array([1, 2, 3]));
  await db.prepare("UPDATE attachments SET object_key = 's/legacy0001' WHERE id = ?1").bind(x.id).run();
  deletes = 0;
  const pr = await att.personRemoveImage(db, counting, A, t.shortId, x.id);
  check('k2 the person\'s Remove on a row whose key is not of the form deletes nothing and marks nothing',
    pr === 'failed' && deletes === 0 && (await bucket.head('s/legacy0001')) !== null && (await one(db, 'SELECT removed FROM attachments WHERE id = ?1', x.id)).removed === 0, pr);

  // dropUpload on a key not of the form keeps the object and the row.
  await db.prepare("INSERT INTO uploads (object_key, user_id, created_at) VALUES ('s/legacy0002', ?1, ?2)").bind(A, T0).run();
  deletes = 0;
  check('k3 dropping an upload whose key is not of the form deletes nothing and keeps its row',
    (await att.dropUpload(db, counting, 's/legacy0002')) === false && deletes === 0 && (await one(db, "SELECT count(*) AS n FROM uploads WHERE object_key = 's/legacy0002'")).n === 1);

  // The last lift with a kept-back key not of the form: nothing is deleted.
  const t2 = await newThread(db, B, T0, await upload(db, bucket, B, T0, 2));
  for (const [i, n] of [[1, 3], [2, 4]]) await append(db, B, t2.shortId, T0 + i * 10_000, await upload(db, bucket, B, T0 + i * 10_000, n));
  const tid2 = (await one(db, 'SELECT id FROM threads WHERE short_id = ?1', t2.shortId)).id;
  const [h, k1, k2] = (await db.prepare('SELECT id, message_id, object_key FROM attachments WHERE thread_id = ?1 ORDER BY rowid').bind(tid2).all()).results;
  await att.holdForReport(db, bucket, tid2, h.id, T0 + 60_000);
  await att.ownerRemoveMessage(db, bucket, tid2, k1.message_id);
  await att.ownerRemoveMessage(db, bucket, tid2, k2.message_id);
  await bucket.put('s/legacy0003', new Uint8Array([4]));
  await db.prepare("UPDATE attachments SET object_key = 's/legacy0003' WHERE id = ?1").bind(k2.id).run();
  deletes = 0;
  const lift = await att.liftReportHold(db, counting, tid2, h.id);
  check('k4 the last lift with a kept-back key not of the form deletes nothing, not even the held file, and keeps its hold to press again',
    lift === 'failed' && deletes === 0 && (await bucket.head(h.object_key)) !== null && (await bucket.head(k1.object_key)) !== null && (await bucket.head('s/legacy0003')) !== null
    && (await count(db, 'report_holds')) === 1, { lift, deletes });
  // A kept-back key that turns bad after the lift's up-front check, before
  // its kept-back deletes: completeKeptBack checks its own list again.
  await db.prepare('UPDATE attachments SET object_key = ?2 WHERE id = ?1').bind(k2.id, k2.object_key).run();
  await bucket.put(k2.object_key, new Uint8Array([5]));
  let turned = false;
  const turning = {
    put: bucket.put.bind(bucket), get: bucket.get.bind(bucket), head: (k) => bucket.head(k),
    delete: async (k) => {
      deletes++;
      await bucket.delete(k);
      if (!turned && k === h.object_key) { turned = true; await db.prepare("UPDATE attachments SET object_key = 's/legacy0004' WHERE id = ?1").bind(k2.id).run(); }
    },
  };
  deletes = 0;
  const lift2 = await att.liftReportHold(db, turning, tid2, h.id);
  check('k4b a kept-back key that turns bad after the lift\'s first check stops the kept-back deletes before any of them',
    turned && lift2 === 'failed' && deletes === 1 && (await bucket.head(k1.object_key)) !== null && (await count(db, 'report_holds')) === 1, { turned, lift2, deletes });
  console.warn = realWarn;
  await mf.dispose();
}

// --- 8. A removed image a freeze still keeps can be held (spec draft 10,
// 4.12; ENG 2026-12-11-048 item 1; AUDIT inbox-3 r1 L12) ------------------
{
  const { mf, db, bucket } = await fresh();
  // Account A, one thread: G removed before any hold (its file deleted), W to
  // hold (the freeze), R removed under the freeze (its file kept), S shown.
  const t = await newThread(db, A, T0, await upload(db, bucket, A, T0, 1));
  for (const [i, n] of [[1, 2], [2, 3], [3, 4]]) await append(db, A, t.shortId, T0 + i * 10_000, await upload(db, bucket, A, T0 + i * 10_000, n));
  const tid = (await one(db, 'SELECT id FROM threads WHERE short_id = ?1', t.shortId)).id;
  const [g, w, r, sh] = (await db.prepare('SELECT id, message_id, object_key FROM attachments WHERE thread_id = ?1 ORDER BY rowid').bind(tid).all()).results;
  const byId = async () => new Map((await att.ownerImages(db, tid, bucket)).map((i) => [i.id, i]));

  check('h0 outside a freeze, a removed image cannot be held: no button, and the hold is refused with no row',
    (await att.ownerRemoveMessage(db, bucket, tid, g.message_id)) === 'removed' && (await byId()).get(g.id).holdable === false
    && (await att.holdForReport(db, bucket, tid, g.id, T0 + 40_000)).ok === false && (await count(db, 'report_holds')) === 0);
  await att.holdForReport(db, bucket, tid, w.id, T0 + 50_000);
  const rm = await att.ownerRemoveMessage(db, bucket, tid, r.message_id);
  const v1 = await byId();
  check('h1 during a freeze, a removed image whose file is kept is holdable; one already deleted, a held one and a shown one read as they should',
    rm === 'marked' && v1.get(r.id).removed === true && v1.get(r.id).holdable === true && v1.get(g.id).holdable === false
    && v1.get(w.id).holdable === false && v1.get(sh.id).holdable === true && !('objectKey' in v1.get(r.id)), [...v1.values()].map((i) => [i.removed, i.held, i.holdable]));
  check('h1b with no file bucket, a removed image reads as not holdable', (await att.ownerImages(db, tid, null)).find((i) => i.id === r.id).holdable === false);
  const hr = await att.holdForReport(db, bucket, tid, r.id, T0 + 60_000);
  const own = await one(db, 'SELECT count(*) AS n FROM report_holds WHERE object_key = ?1', r.object_key);
  check('h2 holding it works as for any other image: its own report_holds row, the file there', hr.ok && hr.present === true && own.n === 1 && (await count(db, 'report_holds')) === 2);
  check('h2b during a freeze, a removed image whose file is already gone is refused, with no row',
    (await att.holdForReport(db, bucket, tid, g.id, T0 + 61_000)).ok === false && (await count(db, 'report_holds')) === 2);
  check('h3 it stays unviewable: the owner\'s and the person\'s image reads find nothing, and the person sees removed',
    (await att.ownerImage(db, tid, r.id)) === null && (await att.personImage(db, A, t.shortId, r.id)) === null
    && (await store.readThread(db, A, t.shortId)).messages[2].image === 'removed');
  const ex = await att.exportReport(db, bucket, tid, r.id);
  check('h3b only Export serves it, inside a zip', ex !== null && /\.zip$/.test(ex.fileName));
  const liftW = await att.liftReportHold(db, bucket, tid, w.id);
  check('h4 lifting the other hold never deletes it: its file and its hold stay',
    liftW === 'lifted' && (await bucket.head(r.object_key)) !== null && (await one(db, 'SELECT count(*) AS n FROM report_holds WHERE object_key = ?1', r.object_key)).n === 1);
  const liftR = await att.liftReportHold(db, bucket, tid, r.id);
  check('h5 lifting its own hold, the last, deletes it and ends the freeze', liftR === 'lifted' && (await bucket.head(r.object_key)) === null && (await count(db, 'report_holds')) === 0);
  check('h5b after the freeze, the removed images read as not holdable', [...(await byId()).values()].filter((i) => i.removed).every((i) => i.holdable === false));
  await mf.dispose();
}
{
  // The freeze ends just after the hold's own checks: the insert checks the
  // freeze again, so no hold is written on a file the last lift deletes.
  const { mf, db, bucket } = await fresh();
  const t = await newThread(db, B, T0, await upload(db, bucket, B, T0, 1));
  await append(db, B, t.shortId, T0 + 10_000, await upload(db, bucket, B, T0 + 10_000, 2));
  const tid = (await one(db, 'SELECT id FROM threads WHERE short_id = ?1', t.shortId)).id;
  const [w, r] = (await db.prepare('SELECT id, message_id, object_key FROM attachments WHERE thread_id = ?1 ORDER BY rowid').bind(tid).all()).results;
  await att.holdForReport(db, bucket, tid, w.id, T0 + 20_000);
  await att.ownerRemoveMessage(db, bucket, tid, r.message_id);
  // The moment: just after the hold has found the removed image's file
  // stored, before its insert.
  let lifted = false;
  const atHead = {
    put: bucket.put.bind(bucket), get: bucket.get.bind(bucket), delete: (k) => bucket.delete(k),
    head: async (k) => { const h = await bucket.head(k); if (!lifted && k === r.object_key) { lifted = true; await att.liftReportHold(db, bucket, tid, w.id); } return h; },
  };
  const hr = await att.holdForReport(db, atHead, tid, r.id, T0 + 30_000);
  check('h2c a freeze that ends just after the hold found the removed image stored writes no hold on it',
    lifted &&
    hr.ok === false && (await count(db, 'report_holds')) === 0 && (await bucket.head(r.object_key)) === null, hr);
  // A removed image whose file is somehow still stored, with no hold on the
  // account: not holdable, and the hold is refused.
  const t5 = await newThread(db, B, T0 + DAY, await upload(db, bucket, B, T0 + DAY, 3));
  const tid5 = (await one(db, 'SELECT id FROM threads WHERE short_id = ?1', t5.shortId)).id;
  const z = await one(db, 'SELECT id, object_key FROM attachments WHERE thread_id = ?1', tid5);
  await db.prepare("UPDATE attachments SET removed = 1, removed_by = 'owner' WHERE id = ?1").bind(z.id).run();
  check('h5c outside a freeze, a removed image still stored reads as not holdable, and its hold is refused',
    (await bucket.head(z.object_key)) !== null && (await att.ownerImages(db, tid5, bucket))[0].holdable === false
    && (await att.holdForReport(db, bucket, tid5, z.id, T0 + DAY + 1_000)).ok === false && (await count(db, 'report_holds')) === 0);
  await mf.dispose();
}

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
