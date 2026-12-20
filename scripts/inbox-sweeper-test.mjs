// The support inbox's daily sweeper (specs/support-inbox.md draft 10,
// 4.7 retention, 4.11, 4.12, 4.14; section 8's sweeper line), run against
// Miniflare's D1 and R2 with migrations-support/ applied:
//
// 1. Each run opens its `sweeps` row first and closes it at the end.
// 2. Passes in order: expired threads (objects deleted and checked, then the
//    rows); `uploads` rows older than an hour; old `admin_log` and
//    `mail_log` rows and expired `blocked_emails` rows; objects still named
//    by a removed `attachments` row, and removed messages' bodies.
// 3. An account named in `report_holds` is skipped entirely.
// 4. Only keys of the form a/<32 hex> are deleted; a failing delete is
//    counted; R2 keys are deleted many to a call; a run stops at its call
//    budget, and what is left goes on the next run.
// 5. The Worker: its own wrangler.toml (the daily Cron at 03:17 UTC, two
//    bindings, no route, workers_dev off, no secret) and an entry whose
//    scheduled handler runs the sweep.
// 6. AUDIT inbox-4 r1: a thread written to during the run stays (H1, L6);
//    each retention line, just inside and just past (M3); the owner's count
//    as of the last run (M1); a run that stopped (L1); the re-checks and the
//    key checks of every pass (L5, L7); nothing at the Worker file's top
//    level, production and preview named (M4), its logs kept (L2).
// 7. Spec draft 11 (AUDIT inbox-4 r1 M2): an expired code leaves the blocks
//    row; the row stays; a live or renewed code stays; a Block again during
//    the run is kept. The app and the sweeper bind the same stores by real
//    ids, per environment (draft 11 section 9; M5).
//
// Every account id here is invented. Run from the repo root:
// `node scripts/inbox-sweeper-test.mjs`. Writes only its esbuild bundles, to
// local/.inbox-sweeper-test (gitignored).

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Miniflare } from 'miniflare';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.inbox-sweeper-test');
async function bundle(entry, name) {
  const outfile = path.join(OUT, `${name}.mjs`);
  await build({ entryPoints: [path.join(ROOT, entry)], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'silent', alias: { '@': path.join(ROOT, 'src') } });
  return import(pathToFileURL(outfile).href);
}
const store = await bundle('src/lib/support/store.ts', 'store');
const att = await bundle('src/lib/support/attachments.ts', 'attachments');
const sw = await bundle('src/lib/support/sweeper.ts', 'sweeper');
const adm = await bundle('src/lib/support/adminStore.ts', 'adminStore');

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
const A = 'user_sweep_A0001';
const B = 'user_sweep_B0002';
const H = 'user_sweep_H0003';
const DAY = 86_400_000;
const NOW = Date.UTC(2027, 11, 20, 3, 17, 0);
const OLD = NOW - 400 * DAY;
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
const newThread = (db, user, now, img = null) =>
  store.createThread(db, { userId: user, kind: 'bug', body: 'The export button does nothing', clientKey: clientKey(), sourcePage: '/generate', sourceClient: 'web', appVersion: '1', now, image: img });
const append = (db, user, shortId, now, img = null) => store.appendMessage(db, { userId: user, shortId, body: 'Here is what I see', clientKey: clientKey(), now, image: img });
const one = (db, sql, ...b) => db.prepare(sql).bind(...b).first();
const count = async (db, table, where = '1 = 1', ...b) => (await db.prepare(`SELECT count(*) AS n FROM ${table} WHERE ${where}`).bind(...b).first()).n;
const keysOf = async (db, threadId) => (await db.prepare('SELECT id, message_id, object_key FROM attachments WHERE thread_id = ?1 ORDER BY rowid').bind(threadId).all()).results;
const tidOf = async (db, shortId) => (await one(db, 'SELECT id FROM threads WHERE short_id = ?1', shortId)).id;

/** A bucket that counts its calls and the keys each delete call carried. */
function counting(bucket) {
  const c = { calls: 0, deleteCalls: [], bucket: null };
  c.bucket = {
    put: (...a) => { c.calls++; return bucket.put(...a); },
    get: (...a) => { c.calls++; return bucket.get(...a); },
    head: (...a) => { c.calls++; return bucket.head(...a); },
    delete: (k) => { c.calls++; c.deleteCalls.push(Array.isArray(k) ? k.length : 1); return bucket.delete(k); },
  };
  return c;
}

/** The world the first run meets. */
async function world() {
  const env = await fresh();
  const { db, bucket } = env;
  // A: an expired thread with two screenshots; a recent thread with one,
  // whose message is then removed while its object stays (a stopped Remove).
  const a1 = await newThread(db, A, OLD, await upload(db, bucket, A, OLD, 1));
  await append(db, A, a1.shortId, OLD + 20_000, await upload(db, bucket, A, OLD + 20_000, 2));
  const a2 = await newThread(db, A, NOW - 10 * DAY, await upload(db, bucket, A, NOW - 10 * DAY, 3));
  const [a1i, a2i] = [await keysOf(db, await tidOf(db, a1.shortId)), await keysOf(db, await tidOf(db, a2.shortId))];
  await db.prepare("UPDATE attachments SET removed = 1, removed_by = 'customer' WHERE id = ?1").bind(a2i[0].id).run();
  await db.prepare('UPDATE messages SET removed = 1 WHERE id = ?1').bind(a2i[0].message_id).run();
  // H: an expired thread with a held screenshot and a removed one kept back.
  const h1 = await newThread(db, H, OLD, await upload(db, bucket, H, OLD, 4));
  await append(db, H, h1.shortId, OLD + 20_000, await upload(db, bucket, H, OLD + 20_000, 5));
  const h1t = await tidOf(db, h1.shortId);
  const h1i = await keysOf(db, h1t);
  await att.holdForReport(db, bucket, h1t, h1i[0].id, NOW - DAY);
  await att.ownerRemoveMessage(db, bucket, h1t, h1i[1].message_id);
  // B: an expired thread whose screenshot row carries a key not of the form.
  const b1 = await newThread(db, B, OLD, await upload(db, bucket, B, OLD, 6));
  const b1i = await keysOf(db, await tidOf(db, b1.shortId));
  await bucket.put('s/legacy0001', new Uint8Array([1]));
  await db.prepare("UPDATE attachments SET object_key = 's/legacy0001' WHERE id = ?1").bind(b1i[0].id).run();
  // uploads: A's stale and fresh leftovers, H's stale one.
  const stale = att.newObjectKey(), freshKey = att.newObjectKey(), heldStale = att.newObjectKey();
  for (const [k, u, t] of [[stale, A, NOW - 2 * 3_600_000], [freshKey, A, NOW - 600_000], [heldStale, H, NOW - 2 * 3_600_000]]) {
    await att.beginUpload(db, u, k, t);
    await bucket.put(k, new Uint8Array([9]));
  }
  // Logs and hashes.
  const ins = (sql, ...b) => db.prepare(sql).bind(...b).run();
  await ins("INSERT INTO admin_log (id, admin_id, role, action, target_user_id, created_at) VALUES ('al1', 'owner_1', 'owner', 'view_thread', ?1, ?2)", A, NOW - 400 * DAY);
  await ins("INSERT INTO admin_log (id, admin_id, role, action, target_user_id, created_at) VALUES ('al2', 'owner_1', 'owner', 'view_thread', ?1, ?2)", A, NOW - 10 * DAY);
  await ins("INSERT INTO admin_log (id, admin_id, role, action, target_user_id, created_at) VALUES ('al3', 'owner_1', 'owner', 'report_hold', ?1, ?2)", H, NOW - 400 * DAY);
  await ins("INSERT INTO admin_log (id, admin_id, role, action, created_at) VALUES ('al4', 'owner_1', 'owner', 'list', ?1)", NOW - 400 * DAY);
  const a2t = await tidOf(db, a2.shortId);
  await ins("INSERT INTO mail_log (id, thread_id, channel, state, created_at) VALUES ('ml1', ?1, 'to_support', 'sent', ?2)", a2t, NOW - 100 * DAY);
  await ins("INSERT INTO mail_log (id, thread_id, channel, state, created_at) VALUES ('ml2', ?1, 'to_support', 'sent', ?2)", a2t, NOW - 10 * DAY);
  await ins("INSERT INTO mail_log (id, thread_id, channel, state, created_at) VALUES ('ml3', ?1, 'to_support', 'sent', ?2)", h1t, NOW - 100 * DAY);
  await ins("INSERT INTO blocked_emails (email_hash, created_at, expires_at) VALUES ('h_expired', ?1, ?2)", NOW - 400 * DAY, NOW - DAY);
  await ins("INSERT INTO blocked_emails (email_hash, created_at, expires_at) VALUES ('h_live', ?1, ?2)", NOW - 10 * DAY, NOW + 300 * DAY);
  return { ...env, a1, a2, h1, b1, a1i, a2i, h1i, b1i, h1t, a2t, stale, freshKey, heldStale };
}

// --- 1 to 4: one full run -----------------------------------------------------
{
  const w = await world();
  const { db, bucket } = w;
  const warned = [];
  const realWarn = console.warn;
  console.warn = (line) => warned.push(String(line));
  // The store writes its own mail log rows; those past 90 days on accounts
  // with no hold go too, so count them before the run.
  const oldMail = await count(db, 'mail_log', "created_at < ?1 AND thread_id NOT IN (SELECT t.id FROM threads t JOIN report_holds h ON h.user_id = t.user_id) AND thread_id NOT IN (SELECT t.id FROM threads t WHERE t.short_id = ?2)", NOW - 90 * DAY, w.a1.shortId);
  const c = counting(bucket);
  const r = await sw.runSweep(db, c.bucket, NOW);
  console.warn = realWarn;

  const row = await one(db, 'SELECT * FROM sweeps');
  check('s1 the run left one sweeps row, opened at the run\'s start and closed, with its counts',
    row && row.started_at === NOW && row.ended_at !== null && row.ended_at >= NOW && row.deleted === r.deleted && row.failed_deletes === r.failedDeletes && row.left_past_retention === r.leftPastRetention, row);
  check('s2 pass 1: the expired thread is gone with its messages, screenshots, objects and mail log rows',
    (await count(db, 'threads', 'short_id = ?1', w.a1.shortId)) === 0 && (await count(db, 'messages', 'thread_id NOT IN (SELECT id FROM threads)')) === 0
    && (await count(db, 'attachments', 'thread_id NOT IN (SELECT id FROM threads)')) === 0
    && (await bucket.head(w.a1i[0].object_key)) === null && (await bucket.head(w.a1i[1].object_key)) === null);
  check('s2b a thread with a message inside 12 months stays', (await count(db, 'threads', 'short_id = ?1', w.a2.shortId)) === 1);
  check('s3 pass 2: an uploads row older than an hour goes with its object; a newer one stays',
    (await count(db, 'uploads', 'object_key = ?1', w.stale)) === 0 && (await bucket.head(w.stale)) === null
    && (await count(db, 'uploads', 'object_key = ?1', w.freshKey)) === 1 && (await bucket.head(w.freshKey)) !== null);
  check('s4 pass 3: admin_log past 12 months, mail_log past 90 days and expired hashes go; newer rows stay',
    (await count(db, 'admin_log', "id IN ('al1', 'al4')")) === 0 && (await count(db, 'admin_log', "id = 'al2'")) === 1
    && (await count(db, 'mail_log', "id = 'ml1'")) === 0 && (await count(db, 'mail_log', "id = 'ml2'")) === 1
    && (await count(db, 'blocked_emails', "email_hash = 'h_expired'")) === 0 && (await count(db, 'blocked_emails', "email_hash = 'h_live'")) === 1);
  const a2m = await one(db, 'SELECT body FROM messages WHERE id = ?1', w.a2i[0].message_id);
  check('s5 pass 4: an object still named by a removed row, on an account with no hold, is deleted; the removed message\'s body is replaced; the row stays',
    (await bucket.head(w.a2i[0].object_key)) === null && a2m.body === store.REMOVED_TEXT && (await count(db, 'attachments', 'id = ?1', w.a2i[0].id)) === 1, a2m);
  check('s6 a held account is skipped entirely: its expired thread, both objects, its uploads row, its old log rows and mail log row stay; its removed message keeps its body',
    (await count(db, 'threads', 'short_id = ?1', w.h1.shortId)) === 1 && (await bucket.head(w.h1i[0].object_key)) !== null && (await bucket.head(w.h1i[1].object_key)) !== null
    && (await count(db, 'uploads', 'object_key = ?1', w.heldStale)) === 1 && (await bucket.head(w.heldStale)) !== null
    && (await count(db, 'admin_log', "id = 'al3'")) === 1 && (await count(db, 'mail_log', "id = 'ml3'")) === 1
    && (await one(db, 'SELECT body FROM messages WHERE id = ?1', w.h1i[1].message_id)).body !== store.REMOVED_TEXT);
  const reports = warned.filter((l) => { try { const j = JSON.parse(l); return j.source === 'inbox' && j.route === 'delete' && j.code === 'bad_key'; } catch { return false; } });
  // DESIGN 2026-12-16-027 (L2): such a file is not a failed delete, which
  // promises a retry; the owner's page counts it on a line of its own.
  check('s7 a key not of the form a/<32 hex> stops that thread: nothing of it is deleted, it is reported without the key, and it is not counted as a failed delete',
    (await count(db, 'threads', 'short_id = ?1', w.b1.shortId)) === 1 && (await bucket.head('s/legacy0001')) !== null && r.failedDeletes === 0 && reports.length >= 1 && warned.every((l) => !l.includes('legacy')), { failedDeletes: r.failedDeletes, reports: reports.length });
  check('s8 counts: everything deleted is counted (1 thread, 1 upload, the old log rows and hash, 1 removed object); what is still past retention (the bad key\'s thread) is counted at the end',
    oldMail >= 1 && r.deleted === 1 + 1 + 2 + oldMail + 1 + 1 && r.failedDeletes === 0 && r.leftPastRetention === 1, { r, oldMail });
  check('s9 R2 keys are deleted many to a call: the expired thread\'s two objects went in one delete call', c.deleteCalls.some((n) => n >= 2), c.deleteCalls);
  const r2 = await sw.runSweep(db, bucket, NOW + DAY);
  check('s10 a second run the next day deletes only the upload that has since passed its hour; the bad key\'s thread is still past retention',
    r2.deleted === 1 && (await count(db, 'uploads', 'object_key = ?1', w.freshKey)) === 0 && r2.failedDeletes === 0 && r2.leftPastRetention === 1 && (await count(db, 'sweeps')) === 2, r2);
  await w.mf.dispose();
}

// --- George's page: the last sweep and the holds (spec 4.9, 4.12) ------------
{
  const w = await world();
  const { db, bucket } = w;
  const before = await adm.adminList(db, 'owner', NOW);
  const r = await sw.runSweep(db, bucket, NOW);
  // A later run that died: opened, never closed.
  await db.prepare('INSERT INTO sweeps (id, started_at) VALUES (?1, ?2)').bind('died', NOW + DAY).run();
  const owner = await adm.adminList(db, 'owner', NOW + DAY + 3_600_000);
  const reader = await adm.adminList(db, 'reader', NOW + DAY + 3_600_000);
  check('p1 before any sweep, the owner\'s list says so (no last run)', before.sweep && before.sweep.last === null, before.sweep);
  check('p2 the owner\'s list carries the last completed run (its start and counts) and what is past retention now; a run that died is not taken for one',
    owner.sweep && owner.sweep.last && owner.sweep.last.startedAt === NOW && owner.sweep.last.deleted === r.deleted && owner.sweep.last.failed === r.failedDeletes
    && owner.sweep.pastRetention >= 1, owner.sweep);
  check('p3 the owner\'s list counts the screenshots held for report', owner.reportHolds === 1, owner.reportHolds);
  check('p4 the reader\'s list carries neither', reader.sweep === undefined && reader.reportHolds === undefined);
  const first = (await db.prepare('SELECT MIN(created_at) AS t FROM threads').first()).t;
  check('p5 the owner\'s list says when the first message came (the 36 hours before the first sweep count from it)', first !== null && before.sweep.since === first && owner.sweep.since === first, [first, before.sweep.since]);
  // M1: by the page's time a fresh upload and a notice row have crossed their
  // lines, which the next run is due to clear; only what the last completed
  // run left counts (the bad key's thread).
  check('p6 (M1) "past retention" counts only what was past its line when the last completed run started', owner.sweep.pastRetention === 1, owner.sweep.pastRetention);
  check('p6b (M1) before any run there is nothing a run left: 0 (the "not run yet" line speaks for it)', before.sweep.pastRetention === 0, before.sweep.pastRetention);
  // DESIGN 2026-12-16-027 (L2): files the sweep can never delete, counted as
  // of the last completed run, apart from the failed deletes.
  check('p8 (L2) the owner\'s list counts the stored files the sweep cannot delete (the bad key\'s screenshot), and none before any run',
    owner.sweep.unreadable === 1 && before.sweep.unreadable === 0 && owner.sweep.last.failed === 0, owner.sweep);
  // L1: the run opened at NOW + DAY and never closed, an hour before the page.
  check('p7 (L1) a newer run that was opened over 30 minutes ago and never closed is named as stopped', owner.sweep.stopped === NOW + DAY, owner.sweep);
  await db.prepare('INSERT INTO sweeps (id, started_at) VALUES (?1, ?2)').bind('running', NOW + 2 * DAY).run();
  const during = await adm.adminList(db, 'owner', NOW + 2 * DAY + 5 * 60_000);
  check('p7b (L1) a run opened 5 minutes ago is still running, not stopped: the one named is still the run that stopped', during.sweep.stopped === NOW + DAY, during.sweep);
  await w.mf.dispose();
}

// --- A failing delete is counted; the rows stay -------------------------------
{
  const w = await world();
  const { db, bucket } = w;
  const stuck = { put: bucket.put.bind(bucket), get: bucket.get.bind(bucket), head: (k) => bucket.head(k), delete: async () => {} };
  const r = await sw.runSweep(db, stuck, NOW);
  check('s11 objects that answer "still there" after the delete are counted as failed, and their rows stay',
    r.failedDeletes >= 3 && (await count(db, 'threads', 'short_id = ?1', w.a1.shortId)) === 1 && (await count(db, 'uploads', 'object_key = ?1', w.stale)) === 1, r);
  await w.mf.dispose();
}

// --- The call budget: what is left goes on the next run -----------------------
{
  const w = await world();
  const { db, bucket } = w;
  const r = await sw.runSweep(db, bucket, NOW, 16);
  const row = await one(db, 'SELECT * FROM sweeps');
  check('s12 a run that reaches its call budget stops, closes its row and counts what is left past retention',
    r.leftPastRetention > 1 && row.ended_at !== null && row.left_past_retention === r.leftPastRetention, r);
  let runs = 1, last = r;
  while (last.leftPastRetention > 1 && runs < 20) { last = await sw.runSweep(db, bucket, NOW + runs * 60_000, 16); runs++; }
  check('s13 later runs finish the rest: only the bad key\'s thread is left past retention',
    runs > 1 && last.leftPastRetention === 1 && (await count(db, 'threads', 'short_id = ?1', w.a1.shortId)) === 0 && (await count(db, 'uploads', 'object_key = ?1', w.stale)) === 0, { runs, last });
  check('s14 the default budget stays under the plan\'s 10,000 calls per run (binding calls count)', sw.SWEEP_CALL_BUDGET > 0 && sw.SWEEP_CALL_BUDGET <= 9_000);
  await w.mf.dispose();
}

// --- A run that dies leaves its row open --------------------------------------
{
  const w = await world();
  const { db, bucket } = w;
  let n = 0;
  const dying = {
    prepare: (sql) => { if (++n > 2) throw new Error('stand-in: the database went away'); return db.prepare(sql); },
    batch: (s) => db.batch(s),
  };
  let threw = false;
  try { await sw.runSweep(dying, bucket, NOW); } catch { threw = true; }
  const row = await one(db, 'SELECT * FROM sweeps');
  check('s15 a run that dies after opening its row leaves it open (ended_at empty), so the next page open shows it', threw && row && row.started_at === NOW && row.ended_at === null, row);
  await w.mf.dispose();
}

// --- A hold placed mid-run stops the deletes that follow ---------------------
/** The database, with a hook that runs once just after the first read whose
 *  SQL starts with `startsWith`; every other statement is the real one. */
function hookAfterRead(db, startsWith, hook, when = () => true) {
  let fired = false;
  return {
    prepare(sql) {
      const st = db.prepare(sql);
      if (fired || !sql.trimStart().startsWith(startsWith)) return st;
      return { bind: (...b) => { const bound = st.bind(...b); return { all: async () => { const r = await bound.all(); if (!fired && when(b)) { fired = true; await hook(); } return r; }, first: () => bound.first(), run: () => bound.run() }; } };
    },
    batch: (x) => db.batch(x),
  };
}
const holdAccount = (db, user, key) =>
  db.prepare("INSERT INTO report_holds (object_key, user_id, thread_short_id, message_created_at, sha256, held_at) VALUES (?1, ?2, 'X0000000', 0, 'x', 0)").bind(key, user).run();
{
  const w = await world();
  const { db, bucket } = w;
  // Just after pass 1 has read A's expired thread's keys, a hold lands on A.
  const a1t = await tidOf(db, w.a1.shortId);
  const raced = hookAfterRead(db, 'SELECT a.object_key FROM attachments a JOIN threads t ON t.id = a.thread_id WHERE a.thread_id', () => holdAccount(db, A, 'a/' + 'f'.repeat(32)), (b) => b[0] === a1t);
  await sw.runSweep(raced, bucket, NOW);
  check('s16 a hold placed just after pass 1 read a thread\'s keys keeps its objects and its rows',
    (await bucket.head(w.a1i[0].object_key)) !== null && (await bucket.head(w.a1i[1].object_key)) !== null && (await count(db, 'threads', 'short_id = ?1', w.a1.shortId)) === 1);
  await w.mf.dispose();
}
{
  const w = await world();
  const { db, bucket } = w;
  // Just after pass 4 has read the removed rows, a hold lands on A.
  const raced = hookAfterRead(db, 'SELECT a.id, a.object_key, t.user_id FROM attachments a', () => holdAccount(db, A, 'a/' + 'e'.repeat(32)));
  await sw.runSweep(raced, bucket, NOW);
  check('s17 a hold placed just after pass 4 read the removed rows keeps their objects', (await bucket.head(w.a2i[0].object_key)) !== null);
  await w.mf.dispose();
}

// --- 6. AUDIT inbox-4 r1 -------------------------------------------------------
/** The bucket, with a hook run once just before the first call of `method`
 *  (on `key`, if given); every call then goes to the real bucket. */
function hookBucket(bucket, method, hook, key = null) {
  let fired = false;
  const wrap = (name) => async (k, ...rest) => {
    const hit = name === method && (key === null || (Array.isArray(k) ? k.includes(key) : k === key));
    if (!fired && hit) { fired = true; await hook(); }
    return bucket[name](k, ...rest);
  };
  return { put: wrap('put'), get: wrap('get'), head: wrap('head'), delete: wrap('delete') };
}
/** One expired thread of `user` with `n` screenshots, and nothing else. */
async function lone(user, n = 1) {
  const env = await fresh();
  const { db, bucket } = env;
  const t = await newThread(db, user, OLD, await upload(db, bucket, user, OLD, 1));
  for (let i = 2; i <= n; i++) await append(db, user, t.shortId, OLD + i * 20_000, await upload(db, bucket, user, OLD + i * 20_000, i));
  const tid = await tidOf(db, t.shortId);
  return { ...env, t, tid, keys: await keysOf(db, tid) };
}
const adminSays = (db, tid, at) =>
  db.prepare("INSERT INTO messages (id, thread_id, author, admin_id, client_key, body, created_at) VALUES (?1, ?2, 'admin', 'owner_1', ?3, 'Thanks, we are on it', ?4)").bind('rep_' + at, tid, clientKey(), at).run();

// H1: a message written after pass 1 checked the thread, as its objects are deleted.
{
  const w = await lone(A, 2);
  const { db, bucket } = w;
  let sent = null;
  const b = hookBucket(bucket, 'delete', async () => { sent = await append(db, A, w.t.shortId, NOW + 1); });
  const r = await sw.runSweep(db, b, NOW);
  const rows = await keysOf(db, w.tid);
  const marks = (await db.prepare('SELECT removed FROM attachments WHERE thread_id = ?1 ORDER BY rowid').bind(w.tid).all()).results.map((x) => x.removed);
  check('h1 (H1) a message the person sends while the run deletes a year-old thread\'s screenshots is kept, with its thread',
    sent?.ok === true && (await count(db, 'threads', 'id = ?1', w.tid)) === 1 && (await count(db, 'messages', 'thread_id = ?1', w.tid)) === 3, { sent, r });
  check('h1b (H1, L6) the screenshots whose files went are marked removed, so neither side is offered a file that is gone',
    rows.length === 2 && JSON.stringify(marks) === '[1,1]' && (await bucket.head(w.keys[0].object_key)) === null, marks);
  const view = await store.readThread(db, A, w.t.shortId);
  check('h1c (L6) the person sees them as removed', view && view.messages.filter((m) => m.image === 'removed').length === 2, view?.messages.map((m) => m.image));
  await w.mf.dispose();
}
// H1: a message with a screenshot stored after the objects were deleted.
{
  const w = await lone(A, 1);
  const { db, bucket } = w;
  let sent = null;
  const b = hookBucket(bucket, 'head', async () => { sent = await append(db, A, w.t.shortId, NOW + 1, await upload(db, bucket, A, NOW + 1, 7)); });
  await sw.runSweep(db, b, NOW);
  const rows = await keysOf(db, w.tid);
  const fresh7 = rows.find((x) => x.object_key !== w.keys[0].object_key);
  check('h2 (H1) a message with a screenshot sent then is kept, its row names its file and the file is stored',
    sent?.ok === true && (await count(db, 'threads', 'id = ?1', w.tid)) === 1 && fresh7 && (await bucket.head(fresh7.object_key)) !== null
    && (await count(db, 'attachments', 'id = ?1 AND removed = 0', fresh7.id)) === 1, rows);
  const later = await sw.runSweep(db, bucket, NOW + 400 * DAY);
  check('h2b (H1) a year on, the thread goes whole: no row and no file is left behind', later.failedDeletes === 0 && (await count(db, 'threads', 'id = ?1', w.tid)) === 0
    && fresh7 !== undefined && (await bucket.head(fresh7.object_key)) === null && (await count(db, 'attachments')) === 0, later);
  await w.mf.dispose();
}
// H1: our reply in the same window.
{
  const w = await lone(A, 1);
  const { db, bucket } = w;
  const b = hookBucket(bucket, 'delete', () => adminSays(db, w.tid, NOW + 1));
  await sw.runSweep(db, b, NOW);
  check('h3 (H1) a reply we send while the run deletes the thread\'s screenshots is kept, with its thread',
    (await count(db, 'threads', 'id = ?1', w.tid)) === 1 && (await count(db, 'messages', "thread_id = ?1 AND author = 'admin'", w.tid)) === 1);
  await w.mf.dispose();
}
// H1: a message just after the keys were read: the age is checked again before any delete.
{
  const w = await lone(A, 2);
  const { db, bucket } = w;
  const raced = hookAfterRead(db, 'SELECT a.object_key FROM attachments a JOIN threads t ON t.id = a.thread_id WHERE a.thread_id', () => append(db, A, w.t.shortId, NOW + 1));
  await sw.runSweep(raced, bucket, NOW);
  check('h4 (H1) a message sent just after the run read the thread\'s keys: nothing of the thread is deleted',
    (await bucket.head(w.keys[0].object_key)) !== null && (await bucket.head(w.keys[1].object_key)) !== null && (await count(db, 'attachments', 'thread_id = ?1 AND removed = 0', w.tid)) === 2);
  await w.mf.dispose();
}
// L6: one of two deletes fails; the thread stays for the retry.
{
  const w = await lone(A, 2);
  const { db, bucket } = w;
  const stuckKey = w.keys[1].object_key;
  const half = { put: bucket.put.bind(bucket), get: bucket.get.bind(bucket), head: (k) => bucket.head(k), delete: async (k) => bucket.delete((Array.isArray(k) ? k : [k]).filter((x) => x !== stuckKey)) };
  const r = await sw.runSweep(db, half, NOW);
  const marks = (await db.prepare('SELECT object_key, removed FROM attachments WHERE thread_id = ?1').bind(w.tid).all()).results;
  check('h5 (L6) when one delete fails, the thread stays, the screenshot whose file went is marked removed and the other is not',
    r.failedDeletes === 1 && (await count(db, 'threads', 'id = ?1', w.tid)) === 1
    && marks.find((x) => x.object_key === w.keys[0].object_key)?.removed === 1 && marks.find((x) => x.object_key === stuckKey)?.removed === 0, { r, marks });
  await w.mf.dispose();
}
// H4 (L7): a hold placed as the objects are deleted keeps the thread's rows.
{
  const w = await lone(A, 1);
  const { db, bucket } = w;
  const b = hookBucket(bucket, 'delete', () => holdAccount(db, A, 'a/' + 'd'.repeat(32)));
  await sw.runSweep(db, b, NOW);
  check('h6 (L7) a hold placed as the run deletes a thread\'s objects keeps the thread\'s rows', (await count(db, 'threads', 'id = ?1', w.tid)) === 1);
  await w.mf.dispose();
}

// M3: each line, just inside and just past. One account each, so no limit meets them.
{
  const env = await fresh();
  const { db, bucket } = env;
  const M = 60_000;
  const users = Array.from({ length: 8 }, (_, i) => `user_line_${String(i).padStart(4, '0')}`);
  const tIn = await newThread(db, users[0], NOW - 365 * DAY + M);
  const tOut = await newThread(db, users[1], NOW - 365 * DAY - M);
  const tCust = await newThread(db, users[2], NOW - 400 * DAY);
  await append(db, users[2], tCust.shortId, NOW - 10 * DAY);
  const tOurs = await newThread(db, users[3], NOW - 400 * DAY);
  await adminSays(db, await tidOf(db, tOurs.shortId), NOW - 10 * DAY);
  const ins = (sql, ...b) => db.prepare(sql).bind(...b).run();
  await ins("INSERT INTO admin_log (id, admin_id, role, action, target_user_id, created_at) VALUES ('lin', 'owner_1', 'owner', 'view_thread', ?1, ?2)", users[4], NOW - 365 * DAY + M);
  await ins("INSERT INTO admin_log (id, admin_id, role, action, target_user_id, created_at) VALUES ('lout', 'owner_1', 'owner', 'view_thread', ?1, ?2)", users[4], NOW - 365 * DAY - M);
  const tm = await tidOf(db, tIn.shortId);
  await ins("INSERT INTO mail_log (id, thread_id, channel, state, created_at) VALUES ('min', ?1, 'to_support', 'sent', ?2)", tm, NOW - 90 * DAY + M);
  await ins("INSERT INTO mail_log (id, thread_id, channel, state, created_at) VALUES ('mout', ?1, 'to_support', 'sent', ?2)", tm, NOW - 90 * DAY - M);
  const [uIn, uOut] = [att.newObjectKey(), att.newObjectKey()];
  await att.beginUpload(db, users[5], uIn, NOW - 3_600_000 + M);
  await att.beginUpload(db, users[5], uOut, NOW - 3_600_000 - M);
  await bucket.put(uIn, new Uint8Array([1]));
  await bucket.put(uOut, new Uint8Array([1]));
  await ins("INSERT INTO blocked_emails (email_hash, created_at, expires_at) VALUES ('h_in', ?1, ?2)", NOW - 300 * DAY, NOW + M);
  await ins("INSERT INTO blocked_emails (email_hash, created_at, expires_at) VALUES ('h_out', ?1, ?2)", NOW - 300 * DAY, NOW - M);
  await sw.runSweep(db, bucket, NOW);
  check('l1 (M3) a thread whose last message is a minute inside 12 months (365 days) stays; one a minute past goes',
    (await count(db, 'threads', 'short_id = ?1', tIn.shortId)) === 1 && (await count(db, 'threads', 'short_id = ?1', tOut.shortId)) === 0);
  check('l2 (M3) a thread started 400 days ago stays while its newest message, the person\'s, is 10 days old', (await count(db, 'threads', 'short_id = ?1', tCust.shortId)) === 1);
  check('l3 (M3) a thread whose newest message is our reply 10 days ago stays, though the person last wrote 400 days ago', (await count(db, 'threads', 'short_id = ?1', tOurs.shortId)) === 1);
  check('l4 (M3) a view log row a minute inside 12 months stays; one a minute past goes', (await count(db, 'admin_log', "id = 'lin'")) === 1 && (await count(db, 'admin_log', "id = 'lout'")) === 0);
  check('l5 (M3) a notice row a minute inside 90 days stays; one a minute past goes', (await count(db, 'mail_log', "id = 'min'")) === 1 && (await count(db, 'mail_log', "id = 'mout'")) === 0);
  check('l6 (M3) an upload a minute inside its hour stays with its file; one a minute past goes with its file',
    (await count(db, 'uploads', 'object_key = ?1', uIn)) === 1 && (await bucket.head(uIn)) !== null && (await count(db, 'uploads', 'object_key = ?1', uOut)) === 0 && (await bucket.head(uOut)) === null);
  check('l7 (M3) an address code a minute before its end stays; one a minute after goes', (await count(db, 'blocked_emails', "email_hash = 'h_in'")) === 1 && (await count(db, 'blocked_emails', "email_hash = 'h_out'")) === 0);
  await env.mf.dispose();
}

// L5: a hold placed just after pass 2 listed the stale uploads.
{
  const w = await world();
  const { db, bucket } = w;
  const raced = hookAfterRead(db, 'SELECT u.object_key, u.user_id FROM uploads u', () => holdAccount(db, A, 'a/' + 'c'.repeat(32)));
  await sw.runSweep(raced, bucket, NOW);
  check('s18 (L5) a hold placed just after pass 2 listed the uploads keeps their files and rows', (await bucket.head(w.stale)) !== null && (await count(db, 'uploads', 'object_key = ?1', w.stale)) === 1);
  await w.mf.dispose();
}
// H11 (L7): a hold placed after pass 2 deleted a file keeps its row (the row delete checks for a hold).
{
  const w = await world();
  const { db, bucket } = w;
  const b = hookBucket(bucket, 'head', () => holdAccount(db, A, 'a/' + 'b'.repeat(32)), w.stale);
  await sw.runSweep(db, b, NOW);
  check('s19 (L7) a hold placed as pass 2 checks a deleted file keeps the uploads row', (await count(db, 'uploads', 'object_key = ?1', w.stale)) === 1);
  await w.mf.dispose();
}
// K2, K4, K5 (L7): the key form in passes 2 and 4.
{
  const w = await world();
  const { db, bucket } = w;
  check('s20 (L7) a key with a newline after its 32 hex digits is not of the form', att.isObjectKey('a/' + '0'.repeat(32) + '\n') === false && att.isObjectKey('a/' + '0'.repeat(32)) === true);
  await db.prepare('INSERT INTO uploads (object_key, user_id, created_at) VALUES (?1, ?2, ?3)').bind('s/legacy0002', B, NOW - 2 * 3_600_000).run();
  await bucket.put('s/legacy0002', new Uint8Array([1]));
  const b2 = await newThread(db, B, NOW - 5 * DAY, await upload(db, bucket, B, NOW - 5 * DAY, 8));
  const b2i = await keysOf(db, await tidOf(db, b2.shortId));
  await bucket.put('s/legacy0003', new Uint8Array([1]));
  // Of the right length and prefix, but not hex: not of the form either.
  const notHex = 'a/' + 'g'.repeat(32);
  await db.prepare('INSERT INTO uploads (object_key, user_id, created_at) VALUES (?1, ?2, ?3)').bind(notHex, B, NOW - 2 * 3_600_000).run();
  await bucket.put(notHex, new Uint8Array([1]));
  await db.prepare("UPDATE attachments SET object_key = 's/legacy0003', removed = 1, removed_by = 'customer' WHERE id = ?1").bind(b2i[0].id).run();
  await sw.runSweep(db, bucket, NOW);
  check('s21 (L7) pass 2 deletes no file whose key is not of the form; its row stays', (await bucket.head('s/legacy0002')) !== null && (await count(db, 'uploads', "object_key = 's/legacy0002'")) === 1);
  check('s22 (L7) pass 4 deletes no file whose key is not of the form', (await bucket.head('s/legacy0003')) !== null);
  const listed = await adm.adminList(db, 'owner', NOW + 3_600_000);
  check('s29 (L2) the owner\'s count of files the sweep cannot delete takes each pass\'s: a thread\'s, two uploads\' (one of the right length but not hex) and a removed screenshot\'s', listed.sweep.unreadable === 4 && listed.sweep.last.failed === 0 && (await bucket.head(notHex)) !== null, listed.sweep);
  await w.mf.dispose();
}
// Y1, Y2 (L7): the work behind 100 items that fail is still reached.
{
  const env = await fresh();
  const { db, bucket } = env;
  for (let i = 0; i < 101; i++) {
    const tid = `starve_t_${i}`;
    await db.prepare("INSERT INTO threads (id, short_id, user_id, state, created_at, updated_at) VALUES (?1, ?2, ?3, 'answered', ?4, ?4)").bind(tid, `Y${String(i).padStart(7, '0')}`, `user_starve_${i}`, OLD - DAY).run();
    await db.prepare("INSERT INTO messages (id, thread_id, author, body, created_at) VALUES (?1, ?2, 'customer', 'An old note', ?3)").bind(`starve_m_${i}`, tid, OLD - DAY).run();
    await db.prepare("INSERT INTO attachments (id, thread_id, message_id, object_key, type, bytes, width, height, sha256, created_at) VALUES (?1, ?2, ?3, ?4, 'png', 5, 4, 4, ?5, ?6)").bind(`starve_a_${i}`, tid, `starve_m_${i}`, `s/starve${i}`, 'ab'.repeat(32), OLD - DAY).run();
    await db.prepare('INSERT INTO uploads (object_key, user_id, created_at) VALUES (?1, ?2, ?3)').bind(`s/up${i}`, `user_starve_${i}`, NOW - 3 * 3_600_000).run();
  }
  const good = await newThread(db, A, OLD, await upload(db, bucket, A, OLD, 1));
  const goodUp = att.newObjectKey();
  await att.beginUpload(db, A, goodUp, NOW - 2 * 3_600_000);
  await bucket.put(goodUp, new Uint8Array([1]));
  await sw.runSweep(db, bucket, NOW);
  check('s23 (L7) pass 1 reaches an expired thread behind 101 that cannot be deleted', (await count(db, 'threads', 'short_id = ?1', good.shortId)) === 0);
  check('s24 (L7) pass 2 reaches a stale upload behind 101 that cannot be deleted', (await count(db, 'uploads', 'object_key = ?1', goodUp)) === 0 && (await bucket.head(goodUp)) === null);
  await env.mf.dispose();
}
// H1, H2, H8 (L7): every read that chooses what to delete checks for a hold
// in its own statement, and pass 1 checks the age in each of its statements.
{
  const w = await world();
  const { db, bucket } = w;
  const seen = [];
  const rec = { prepare: (sql) => { seen.push(sql.replace(/\s+/g, ' ').trim()); return db.prepare(sql); }, batch: (x) => db.batch(x) };
  await sw.runSweep(rec, bucket, NOW);
  const pick = (start) => seen.filter((q) => q.startsWith(start));
  const held = (qs) => qs.length > 0 && qs.every((q) => q.includes('report_holds'));
  const aged = (qs) => qs.length > 0 && qs.every((q) => /max\(m\.created_at\)/.test(q));
  const p1list = pick('SELECT t.id, t.user_id FROM threads t');
  const p1keys = pick('SELECT a.object_key FROM attachments a JOIN threads t');
  const p1del = pick('DELETE FROM threads');
  check('s25 (L7) pass 1\'s listing, key read and row delete each check for a hold in the same statement', held(p1list) && held(p1keys) && held(p1del), { p1list: p1list.length, p1keys: p1keys.length, p1del: p1del.length });
  check('s26 (H1) pass 1\'s listing, key read and row delete each test the thread\'s age in the same statement', aged(p1list) && aged(p1keys) && aged(p1del));
  check('s27 (L7) pass 2\'s and pass 4\'s listings, and every row delete, check for a hold in the same statement',
    held(pick('SELECT u.object_key, u.user_id FROM uploads u')) && held(pick('SELECT a.id, a.object_key, t.user_id FROM attachments a')) && held(pick('DELETE FROM uploads')));
  await w.mf.dispose();
}
// L1: one failing statement skips its item; the run goes on and closes.
{
  const w = await world();
  const { db, bucket } = w;
  let thrown = false;
  const flaky = {
    prepare(sql) {
      const st = db.prepare(sql);
      if (thrown || !sql.trimStart().startsWith('DELETE FROM threads')) return st;
      return { bind: () => ({ run: async () => { thrown = true; throw new Error('stand-in: one statement failed'); } }) };
    },
    batch: (x) => db.batch(x),
  };
  let r = null;
  try { r = await sw.runSweep(flaky, bucket, NOW); } catch { r = null; }
  const row = await one(db, 'SELECT * FROM sweeps');
  check('s28 (L1) a statement that fails skips its thread; the later passes still run and the run closes its row, counting the failure',
    thrown && r !== null && row.ended_at !== null && r.failedDeletes >= 1 && (await count(db, 'uploads', 'object_key = ?1', w.stale)) === 0 && (await count(db, 'admin_log', "id = 'al1'")) === 0, { r, row });
  await w.mf.dispose();
}
// L11: a null among another block's earlier hashes does not stop Unblock.
{
  const env = await fresh();
  const { db } = env;
  await db.prepare("INSERT INTO blocks (user_id, email_hash, earlier_hashes, created_at) VALUES ('user_odd_0001', 'h_x', '[null]', ?1)").bind(NOW).run();
  await adm.blockAccount(db, 'user_blk_0002', 'h_y', NOW, NOW + 300 * DAY);
  await adm.unblockAccount(db, 'user_blk_0002');
  check('u1 (L11) Unblock clears its address rows though another block holds a null among its earlier hashes', (await count(db, 'blocked_emails', "email_hash = 'h_y'")) === 0 && (await count(db, 'blocks', "user_id = 'user_blk_0002'")) === 0);
  await env.mf.dispose();
}

// --- 7. Expired hashes leave the blocks row (spec draft 11, 4.13 and 8; AUDIT inbox-4 r1 M2) ---
{
  const env = await fresh();
  const { db, bucket } = env;
  const Y = 365 * DAY;
  const row = (u) => one(db, 'SELECT email_hash, earlier_hashes FROM blocks WHERE user_id = ?1', u);
  // E1: blocked once, the address code now past its 12 months.
  await adm.blockAccount(db, 'user_exp_E1', 'h_e1', NOW - 400 * DAY, NOW - 400 * DAY + Y);
  // E2: a live code.
  await adm.blockAccount(db, 'user_exp_E2', 'h_e2', NOW - 10 * DAY, NOW - 10 * DAY + Y);
  // E3: an expired earlier code and a live current one on the same row.
  await adm.blockAccount(db, 'user_exp_E3', 'h_e3old', NOW - 500 * DAY, NOW - 500 * DAY + Y);
  await adm.blockAccount(db, 'user_exp_E3', 'h_e3new', NOW - 20 * DAY, NOW - 20 * DAY + Y);
  // E4: two accounts share a code; a later Block renewed it.
  await adm.blockAccount(db, 'user_exp_E4a', 'h_e4', NOW - 400 * DAY, NOW - 400 * DAY + Y);
  await adm.blockAccount(db, 'user_exp_E4b', 'h_e4', NOW - 30 * DAY, NOW - 30 * DAY + Y);
  await sw.runSweep(db, bucket, NOW);
  const [e1, e2, e3, e4a, e4b] = [await row('user_exp_E1'), await row('user_exp_E2'), await row('user_exp_E3'), await row('user_exp_E4a'), await row('user_exp_E4b')];
  check('e1 (M2) an expired code leaves its blocks row with its address row; the row stays, so the account stays blocked',
    e1 !== null && e1.email_hash === null && e1.earlier_hashes === '[]' && (await count(db, 'blocked_emails', "email_hash = 'h_e1'")) === 0, e1);
  check('e2 (M2) a live code stays on its row and in the address rows', e2?.email_hash === 'h_e2' && (await count(db, 'blocked_emails', "email_hash = 'h_e2'")) === 1, e2);
  check('e3 (M2) an expired earlier code goes from the row; the live current one stays', e3?.email_hash === 'h_e3new' && e3?.earlier_hashes === '[]', e3);
  check('e4 (M2) a code a later Block renewed is live and stays on both rows', e4a?.email_hash === 'h_e4' && e4b?.email_hash === 'h_e4' && (await count(db, 'blocked_emails', "email_hash = 'h_e4'")) === 1, [e4a, e4b]);
  await env.mf.dispose();
}
{
  // E8 (AUDIT inbox-4 r2 N2): an earlier code that another account's later
  // Block renewed is live, so it stays among the earlier codes.
  const env = await fresh();
  const { db, bucket } = env;
  const Y = 365 * DAY;
  // Its row also holds a dead code, so the run writes it.
  await adm.blockAccount(db, 'user_exp_E8', 'h_e8dead', NOW - 500 * DAY, NOW - 500 * DAY + Y);
  await adm.blockAccount(db, 'user_exp_E8', 'h_e8shared', NOW - 400 * DAY, NOW - 400 * DAY + Y);
  await adm.blockAccount(db, 'user_exp_E8', 'h_e8own', NOW - 10 * DAY, NOW - 10 * DAY + Y);
  await adm.blockAccount(db, 'user_exp_E9', 'h_e8shared', NOW - 5 * DAY, NOW - 5 * DAY + Y);
  await sw.runSweep(db, bucket, NOW);
  const e8 = await one(db, 'SELECT email_hash, earlier_hashes FROM blocks WHERE user_id = ?1', 'user_exp_E8');
  check('e8 (N2) on a row the run writes, an earlier code another account\'s later Block renewed stays; the dead one goes',
    e8?.email_hash === 'h_e8own' && e8?.earlier_hashes === '["h_e8shared"]' && (await count(db, 'blocked_emails', "email_hash = 'h_e8shared'")) === 1, e8);
  await env.mf.dispose();
}
{
  // E5: a Block again between the sweeper's read of the blocks rows and its write.
  const env = await fresh();
  const { db, bucket } = env;
  const Y = 365 * DAY;
  const row = (u) => one(db, 'SELECT email_hash, earlier_hashes FROM blocks WHERE user_id = ?1', u);
  await adm.blockAccount(db, 'user_exp_E5', 'h_e5old', NOW - 400 * DAY, NOW - 400 * DAY + Y);
  await adm.blockAccount(db, 'user_exp_E6', 'h_e6', NOW - 400 * DAY, NOW - 400 * DAY + Y);
  const raced = hookAfterRead(db, 'SELECT b.user_id', async () => {
    // E5 is blocked again under a new address; E6 again under the same one.
    await adm.blockAccount(db, 'user_exp_E5', 'h_e5new', NOW, NOW + Y);
    await adm.blockAccount(db, 'user_exp_E6', 'h_e6', NOW, NOW + Y);
  });
  await sw.runSweep(raced, bucket, NOW);
  const [e5, e6] = [await row('user_exp_E5'), await row('user_exp_E6')];
  check('e5 (M2) a Block again written while the run works keeps its new code on the row', e5?.email_hash === 'h_e5new' && (await count(db, 'blocked_emails', "email_hash = 'h_e5new'")) === 1, e5);
  check('e6 (M2) a Block again that renews the same code keeps it on the row', e6?.email_hash === 'h_e6' && (await count(db, 'blocked_emails', "email_hash = 'h_e6'")) === 1, e6);
  await sw.runSweep(db, bucket, NOW + DAY);
  const e5b = await row('user_exp_E5');
  check('e7 (M2) the next run clears the expired earlier code it left', e5b?.email_hash === 'h_e5new' && e5b?.earlier_hashes === '[]', e5b);
  await env.mf.dispose();
}

// --- 5. The Worker ------------------------------------------------------------
{
  const dir = path.join(ROOT, 'workers/support-sweeper');
  const toml = fs.existsSync(path.join(dir, 'wrangler.toml')) ? fs.readFileSync(path.join(dir, 'wrangler.toml'), 'utf8') : '';
  const code = toml.replace(/#[^\n]*/g, '');
  // M4: nothing at the top level acts; production and preview are named,
  // with the app's names, so a command with no --env has nothing to run.
  const top = code.split(/^\[/m)[0];
  const envBlock = (env) => code.split(/^(?=\[)/m).filter((b) => new RegExp(`^\\[\\[?env\\.${env}[.\\]]`).test(b)).join('');
  const prod = envBlock('production');
  const prev = envBlock('preview');
  check('w1 (M4) the top level holds no entry, no schedule and no binding; production and preview each name their Worker',
    !/^main\s*=/m.test(top) && !/crons|binding/.test(top) && !/^\[(triggers|\[d1_databases\]|\[r2_buckets\])/m.test(code)
    && /^\[env\.production\]\s*\nname\s*=\s*"spritebrew-support-sweeper"\s*\n/m.test(prod) && /^\[env\.preview\]\s*\nname\s*=\s*"spritebrew-support-sweeper-dev"\s*\n/m.test(prev)
    && !/\[env\.(?!production|preview)\w+/.test(code), { top });
  // AUDIT inbox-4 r2 N1: name-only commands (delete, secret, tail, versions)
  // with no --env take the top-level name, so it names no Worker that exists.
  const topName = (top.match(/^name\s*=\s*"([^"]+)"/m) ?? [])[1];
  check('w1b (N1) the top level\'s name is neither production\'s nor preview\'s Worker', !!topName && topName !== 'spritebrew-support-sweeper' && topName !== 'spritebrew-support-sweeper-dev' && /^spritebrew-support-sweeper-/.test(topName), topName);
  check('w2 the daily Cron at 03:17 UTC, in production and preview', /crons\s*=\s*\[\s*"17 3 \* \* \*"\s*\]/.test(prod) && /crons\s*=\s*\[\s*"17 3 \* \* \*"\s*\]/.test(prev));
  check('w3 workers_dev off and no route, in both, and each names its entry', /workers_dev\s*=\s*false/.test(prod) && /workers_dev\s*=\s*false/.test(prev) && !/\broutes?\s*=/.test(code)
    && /main\s*=\s*"src\/index\.ts"/.test(prod) && /main\s*=\s*"src\/index\.ts"/.test(prev));
  const bindings = [...code.matchAll(/binding\s*=\s*"([A-Z_]+)"/g)].map((m) => m[1]);
  check('w4 it binds only SUPPORT_DB and SUPPORT_FILES (in each environment), and holds no vars or secrets',
    bindings.length === 4 && bindings.every((b) => b === 'SUPPORT_DB' || b === 'SUPPORT_FILES') && !/\[(env\.\w+\.)?vars\]/.test(code) && !/kv_namespaces|queues|services|durable_objects/.test(code), bindings);
  check('w5 production holds spritebrew-support and spritebrew-support-files; preview their -dev twins',
    /database_name\s*=\s*"spritebrew-support"/.test(prod) && /bucket_name\s*=\s*"spritebrew-support-files"/.test(prod)
    && /database_name\s*=\s*"spritebrew-support-dev"/.test(prev) && /bucket_name\s*=\s*"spritebrew-support-files-dev"/.test(prev));
  check('w5b (L2) its logs are kept in both, as the consumer\'s are, so a bad_key line is not lost',
    [prod, prev].every((b) => /\[env\.\w+\.observability\.logs\]\s*\nenabled\s*=\s*true\s*\ninvocation_logs\s*=\s*true\s*\npersist\s*=\s*true/m.test(b)));
  // Spec draft 11 section 9 (AUDIT inbox-4 r1 M5; ENG 2026-12-16-003): the
  // app and the sweeper bind the same stores, per environment, by real ids.
  const tables = (text) => {
    const out = [];
    let cur = { head: '', kv: {} };
    for (const line of text.split('\n')) {
      const h = line.match(/^\s*\[\[?([^\]]+)\]\]?\s*$/);
      if (h) { out.push(cur); cur = { head: h[1].trim(), kv: {} }; continue; }
      const kv = line.match(/^\s*([A-Za-z_]+)\s*=\s*"([^"]*)"/);
      if (kv) cur.kv[kv[1]] = kv[2];
    }
    out.push(cur);
    return out;
  };
  const stores = (text, env) => {
    const t = tables(text);
    const d1 = t.filter((x) => x.head === `env.${env}.d1_databases` && x.kv.binding === 'SUPPORT_DB');
    const r2 = t.filter((x) => x.head === `env.${env}.r2_buckets` && x.kv.binding === 'SUPPORT_FILES');
    return { d1: d1.map((x) => [x.kv.database_name, x.kv.database_id]), r2: r2.map((x) => x.kv.bucket_name) };
  };
  const appToml = fs.readFileSync('wrangler.toml', 'utf8');
  const want = {
    production: { d1: [['spritebrew-support', '094ab445-33c8-4b91-a468-8721c43dc3b0']], r2: ['spritebrew-support-files'] },
    preview: { d1: [['spritebrew-support-dev', '4f12da85-1004-4313-8835-39da5e5c27b9']], r2: ['spritebrew-support-files-dev'] },
  };
  for (const env of ['production', 'preview']) {
    const app = stores(appToml, env);
    const swp = stores(code, env);
    check(`w9 (M5) ${env}: the app binds SUPPORT_DB and SUPPORT_FILES once each, to the stores ENG made (real ids)`, JSON.stringify(app) === JSON.stringify(want[env]), app);
    check(`w10 (M5) ${env}: the sweeper binds the same database, id and bucket as the app`, JSON.stringify(swp) === JSON.stringify(app), { app, swp });
  }
  check('w11 (M5) no placeholder id is left in either file, and the support code reads those two bindings',
    !/SET_AT_SHIP/.test(appToml + code) && /\.SUPPORT_DB\b/.test(fs.readFileSync('src/lib/support/env.ts', 'utf8')) && /\.SUPPORT_FILES\b/.test(fs.readFileSync('src/lib/support/env.ts', 'utf8')));
  let entry = null;
  try { entry = await bundle('workers/support-sweeper/src/index.ts', 'worker'); } catch { entry = null; }
  let ran = null;
  if (entry?.default?.scheduled) {
    const w = await world();
    const waits = [];
    await entry.default.scheduled({ scheduledTime: NOW, cron: '17 3 * * *' }, { SUPPORT_DB: w.db, SUPPORT_FILES: w.bucket }, { waitUntil: (p) => waits.push(p) });
    await Promise.all(waits);
    ran = await one(w.db, 'SELECT * FROM sweeps');
    await w.mf.dispose();
  }
  check('w6 the entry\'s scheduled handler runs the sweep on the two bindings, at the scheduled time', ran !== null && ran.started_at === NOW && ran.ended_at !== null, ran);
  check('w7 the entry has no fetch handler (no route answers)', entry !== null && entry.default.fetch === undefined);
}

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
