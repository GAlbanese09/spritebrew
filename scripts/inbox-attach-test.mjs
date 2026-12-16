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

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
