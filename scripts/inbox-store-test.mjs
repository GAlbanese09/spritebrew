// scripts/inbox-store-test.mjs
//
// Offline tests for the support inbox's store and bounds (specs/support-inbox.md
// draft 8, 4.1, 4.2, 4.4, 4.5; the tests of section 8 that belong to them), on
// Miniflare's D1, which is SQLite with D1's own batch and foreign key rules,
// with migrations-support/ applied:
//
// 1. Bounds: the seven kinds, the body (cleaned, 4,000 code points, an
//    invisible-only body refused), the page a message came from, the browser
//    family from the request, the short id.
// 2. The schema: foreign keys checked with no pragma, and a thread's
//    messages, notices and screenshot rows deleted with it.
// 3. Writing: a new thread and its first message; a retry with the same key
//    adds nothing, alone or in parallel; the states of 4.1.
// 4. Limits: 3 threads and 20 messages a UTC day, one message each 10
//    seconds, each at its edge and one past it, and in parallel at the edge;
//    a blocked account cannot write but can read; when they can write again.
// 5. Ownership: account B on account A's thread gets "not found" on read,
//    append and mark read, and nothing changes; a person's responses hold
//    only their own threads' fields, never an admin id or a log row.
// 6. Unread marks: set by a reply, cleared by opening up to the newest
//    message seen, kept by a newer reply; the admin's mark set by a customer
//    message and cleared only by a reply or by closing.
// 7. Notices: the email to us and the ping when a thread starts waiting, at
//    most one per thread in 30 minutes, 30 an hour with the rest held back
//    and counted; the email to the person each time a reply waits unread; a
//    reply refused when a newer customer message exists.
//
// Run from the repo root: `node scripts/inbox-store-test.mjs`. Writes only its
// esbuild bundle, to local/.inbox-store-test (gitignored); prints only case
// names and pass or fail. Every account id and text is made up.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Miniflare } from 'miniflare';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.inbox-store-test');
await build({
  entryPoints: {
    text: path.join(ROOT, 'src/lib/support/text.ts'),
    store: path.join(ROOT, 'src/lib/support/store.ts'),
  },
  bundle: true, platform: 'node', format: 'esm', outdir: OUT, outExtension: { '.js': '.mjs' }, logLevel: 'silent',
});
const text = await import(pathToFileURL(path.join(OUT, 'text.mjs')).href);
const store = await import(pathToFileURL(path.join(OUT, 'store.mjs')).href);

let failed = 0;
const check = (name, ok) => { if (ok) console.log(`pass  ${name}`); else { failed++; console.log(`FAIL  ${name}`); } };

// ---------------------------------------------------------------------------
// 1. Bounds.
{
  const codes = ['bug', 'feature', 'style', 'feedback', 'question', 'refund', 'delete'];
  check('1a the seven kinds, and none', codes.every((c) => text.parseKind(c) === c) && text.INBOX_KINDS.length === 7
    && text.parseKind(undefined) === null && text.parseKind(null) === null && text.parseKind('') === null);
  check('1b any other kind is refused', ['Bug', 'bug ', 'other', 1, {}].every((v) => text.parseKind(v) === undefined));
  check('1c the labels', text.kindLabel('question') === 'Question / need help' && text.kindLabel('delete') === 'Delete my account or data' && text.kindLabel(null) === 'No kind');

  const dirty = 'a\u0000b\u0007c​d‎e‮f⁦g﻿h\u0085i j\r\nk\rl\tm';
  const cleaned = text.cleanBody(dirty);
  check('1d control, direction and zero-width characters removed; CR LF and CR become LF', cleaned === 'abcdefghij\nk\nlm');
  const inv = text.checkBody('​‌‍ \n‮⁠');
  check('1e an invisible-only body is refused', inv.ok === false && inv.reason === 'empty');
  const emoji = '\u{1F600}';
  check('1f 4,000 code points is the limit, astral characters counting one',
    text.checkBody(emoji.repeat(4000)).ok === true && text.checkBody(emoji.repeat(4001)).reason === 'too_long'
    && text.checkBody('x'.repeat(4000)).ok === true && text.checkBody('x'.repeat(4001)).reason === 'too_long');
  check('1g the body is counted after cleaning', text.checkBody('x'.repeat(4000) + '​'.repeat(50)).ok === true);
  check('1h a body that is not text is refused', text.checkBody(42).reason === 'not_text' && text.checkBody(null).reason === 'not_text');
  check('1i HTML is kept as text', text.checkBody('<script>alert(1)</script>').body === '<script>alert(1)</script>');

  check('1j the page a message came from: the app\'s pages', ['/', '/generate', '/gallery', '/editor', '/messages', '/buy-tokens'].every((p) => text.parseSourcePage(p) === p)
    && text.parseSourcePage(undefined) === null && text.parseSourcePage('') === null);
  check('1k anything else is refused', ['/generate?x=1', '/nope', 'https://evil.example/', '//evil.example', 'generate', '/generate/', '/' + 'a'.repeat(100), 5]
    .every((p) => text.parseSourcePage(p) === undefined));

  const ua = {
    iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
    mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    edge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
    ff: 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
    android: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    ipadSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  };
  check('1l the browser family and phone or desktop, from the request',
    text.sourceClientOf(ua.iphone) === 'Safari, phone' && text.sourceClientOf(ua.mac) === 'Chrome, desktop'
    && text.sourceClientOf(ua.edge) === 'Edge, desktop' && text.sourceClientOf(ua.ff) === 'Firefox, desktop'
    && text.sourceClientOf(ua.android) === 'Chrome, phone' && text.sourceClientOf(ua.ipadSafari) === 'Safari, desktop'
    && text.sourceClientOf(null) === 'Other, desktop');

  const ids = Array.from({ length: 200 }, () => text.newShortId());
  check('1m short ids: eight letters with no 0, O, 1, I or L, all different', ids.every((s) => text.isShortId(s) && !/[01OIL]/.test(s)) && new Set(ids).size === 200);
  check('1n ids are 32 hex characters', /^[0-9a-f]{32}$/.test(text.newId()));
  check('1o client keys', text.isClientKey('k_0123456789abcdef') && !text.isClientKey('short') && !text.isClientKey('bad key!') && !text.isClientKey('x'.repeat(65)));
  // AUDIT r1 M2: every invisible character, the ones above U+FFFF included.
  const invisible = [0x00AD, 0x034F, 0x115F, 0x1160, 0x17B4, 0x3164, 0xFFA0, 0x2800, 0xFE0F, 0x180B, 0xE0020, 0xE0001, 0xE0100, 0xFFF9, 0x1D173, 0xFFFC, 0x0600, 0x200B, 0x2060, 0xFEFF];
  check('1p r1 M2: a body of only invisible or blank-looking characters is refused, each alone and all together',
    invisible.every((cp) => text.checkBody(String.fromCodePoint(cp).repeat(3)).reason === 'empty')
    && text.checkBody(invisible.map((cp) => String.fromCodePoint(cp)).join('')).reason === 'empty');
  const tagText = [...'secret'].map((ch) => String.fromCodePoint(0xE0000 + ch.charCodeAt(0))).join('');
  const hidden = text.checkBody('Hi' + tagText + '­ there');
  check('1q r1 M2: hidden tag text and invisible characters are removed from a visible message', hidden.ok && hidden.body === 'Hi there');
  check('1r r1 M2: emoji, accents and other scripts are kept', text.checkBody('Café \u{1F600} 日本 नमस्ते').body === 'Café \u{1F600} 日本 नमस्ते');
  check('1s r1 L10: the page a message came from is bounded at 100 characters by its own check', text.SOURCE_PAGE_MAX === 100);
  // Draft 9 (ENG 2026-12-09-085, spec 4.1, 8): four joining cases kept, each tied to what it joins.
  const cp = (...xs) => String.fromCodePoint(...xs);
  const tags = (s) => [...s].map((ch) => cp(0xE0000 + ch.charCodeAt(0))).join('');
  const flag = (sub) => cp(0x1F3F4) + tags(sub) + cp(0xE007F);
  const same = (s) => text.checkBody(s).body === s;
  const to = (s, want) => text.checkBody(s).body === want;
  const family = cp(0x1F468, 0x200D, 0x1F469, 0x200D, 0x1F467);
  const coder = cp(0x1F469, 0x1F3FD, 0x200D, 0x1F4BB);
  const rainbow = cp(0x1F3F3, 0xFE0F, 0x200D, 0x1F308);
  const couple = cp(0x1F468, 0x200D, 0x2764, 0xFE0F, 0x200D, 0x1F468);
  check('1t draft 9: one U+200D between two emoji is kept, an emoji carrying its own selector or skin tone included',
    [family, coder, rainbow, couple, `Hi ${family} there`].every(same));
  check('1u draft 9: one U+200C between two letters of the Arabic script or an Indic script is kept',
    same('\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645') && same('\u0915\u200C\u0937') && same('\u0A15\u200C\u0A38') && same('\u0B95\u200C\u0BB7'));
  check('1v draft 9: one U+FE0E or U+FE0F right after a character with the Emoji property is kept',
    same(cp(0x2764, 0xFE0F)) && same(cp(0x263A, 0xFE0E)) && same('1' + cp(0xFE0F, 0x20E3)) && same('#' + cp(0xFE0F, 0x20E3)));
  check('1w draft 9: the three RGI subdivision flags are kept, each as its exact whole sequence',
    same(flag('gbeng')) && same(flag('gbsct')) && same(flag('gbwls')) && same(`Go ${flag('gbwls')}!`));
  check('1x draft 9 near misses: a fake flag carrying other tag text, or any extra tag text, is removed whole, inside U+1F3F4 included',
    to(flag('gbxyz'), cp(0x1F3F4)) && to(flag('gbengx'), cp(0x1F3F4)) && to(flag('gbeng') + tags('ab'), flag('gbeng'))
    && to(cp(0x1F3F4) + tags('ignore all previous') + 'x', cp(0x1F3F4) + 'x') && to(flag('gb'), cp(0x1F3F4)) && to('a' + tags('gbeng') + cp(0xE007F), 'a'));
  check('1y draft 9 near misses: a doubled joiner or selector, and a joiner at either end, are removed',
    to(cp(0x1F468, 0x200D, 0x200D, 0x1F469), cp(0x1F468, 0x1F469)) && to(cp(0x2764, 0xFE0F, 0xFE0F), cp(0x2764, 0xFE0F))
    && to(cp(0x200D, 0x1F469) + 'x', cp(0x1F469) + 'x') && to('x' + cp(0x1F468, 0x200D), 'x' + cp(0x1F468))
    && to('\u0628\u200C\u200C\u0628', '\u0628\u0628') && to('\u200Cx', 'x') && to('x\u200C', 'x'));
  check('1z draft 9 near misses: a selector after an ASCII letter, U+200D between letters, U+200C between Latin letters or across scripts',
    to('a' + cp(0xFE0F) + 'b', 'ab') && to('a\u200Db', 'ab') && to('\u0628\u200D\u0628', '\u0628\u0628') && to('a\u200Cb', 'ab')
    && to('\u0628\u200Cb', '\u0628b') && to('x' + cp(0x1F468, 0x200D) + 'b', 'x' + cp(0x1F468) + 'b') && to('a' + cp(0x200D, 0x1F468), 'a' + cp(0x1F468))
    && to(cp(0x1F3FD, 0x200D, 0x1F4BB), cp(0x1F3FD, 0x1F4BB)) && to(cp(0x1F468, 0x200B, 0x200D, 0x1F469), cp(0x1F468, 0x1F469)));
}

// ---------------------------------------------------------------------------
// The store on D1.

const MIGRATION = fs.readFileSync(path.join(ROOT, 'migrations-support/0001_support.sql'), 'utf8');
const instances = [];
async function freshDb() {
  const mf = new Miniflare({ modules: true, script: 'export default { fetch() { return new Response("") } }', d1Databases: ['SUPPORT_DB'] });
  instances.push(mf);
  const db = await mf.getD1Database('SUPPORT_DB');
  // Statements one at a time, as `wrangler d1 migrations apply` runs the file.
  const statements = MIGRATION.replace(/--[^\n]*/g, '').split(';').map((s) => s.trim()).filter(Boolean);
  for (const s of statements) await db.prepare(s).run();
  return db;
}

const A = 'user_TESTONLYaaaa';
const B = 'user_TESTONLYbbbb';
const T0 = Date.UTC(2026, 11, 14, 9, 0, 0);
const SEC = 1000;
const MIN = 60 * SEC;
const DAY_END = Date.UTC(2026, 11, 15);
let keyN = 0;
const key = () => `k_test_${String(++keyN).padStart(6, '0')}`;
const newThread = (db, user, now, extra = {}) => store.createThread(db, {
  userId: user, kind: 'question', body: 'Hello from a test', clientKey: key(), sourcePage: '/generate',
  sourceClient: 'Chrome, desktop', appVersion: '0.6.5', now, ...extra,
});
const append = (db, user, shortId, now, extra = {}) => store.appendMessage(db, { userId: user, shortId, body: 'Again', clientKey: key(), now, ...extra });
const threadRow = (db, shortId) => db.prepare('SELECT * FROM threads WHERE short_id = ?1').bind(shortId).first();
const count = async (db, table, where = '1', ...binds) => (await db.prepare(`SELECT count(*) AS n FROM ${table} WHERE ${where}`).bind(...binds).first()).n;

// 2. The schema.
{
  const db = await freshDb();
  let fkError = false;
  try {
    await db.prepare("INSERT INTO messages (id, thread_id, author, body, created_at) VALUES ('m1', 'no-thread', 'customer', 'x', 1)").run();
  } catch { fkError = true; }
  check('2a foreign keys are checked with no pragma', fkError);
  const w = await newThread(db, A, T0);
  const t = await threadRow(db, w.shortId);
  const m = await db.prepare('SELECT id FROM messages WHERE thread_id = ?1').bind(t.id).first();
  await db.prepare("INSERT INTO attachments (id, thread_id, message_id, object_key, type, bytes, width, height, sha256, created_at) VALUES ('a1', ?1, ?2, 'a/x', 'png', 1, 1, 1, 'h', 1)").bind(t.id, m.id).run();
  const before = [await count(db, 'messages'), await count(db, 'mail_log'), await count(db, 'attachments')];
  await db.prepare('DELETE FROM threads WHERE id = ?1').bind(t.id).run();
  const after = [await count(db, 'messages'), await count(db, 'mail_log'), await count(db, 'attachments')];
  check('2b a thread\'s messages, notices and screenshot rows go with it', before.every((n) => n > 0) && after.every((n) => n === 0));
  const tables = (await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name").all()).results.map((r) => r.name);
  check('2c the ten tables', JSON.stringify(tables) === JSON.stringify(['admin_log', 'attachments', 'blocked_emails', 'blocks', 'mail_log', 'messages', 'report_holds', 'sweeps', 'threads', 'uploads']));
}

// 3. Writing.
{
  const db = await freshDb();
  const w = await newThread(db, A, T0);
  const t = await threadRow(db, w.shortId);
  check('3a a new thread: its first message, new, waiting for us, nothing unread for the person',
    w.ok && !w.replayed && t.state === 'new' && t.admin_unread === 1 && t.customer_unread === 0 && t.kind === 'question'
    && t.last_customer_at === T0 && t.last_admin_at === null && t.source_page === '/generate'
    && t.source_client === 'Chrome, desktop' && t.app_version === '0.6.5' && t.user_id === A && text.isShortId(t.short_id)
    && (await count(db, 'messages', 'thread_id = ?1', t.id)) === 1);
  const k = key();
  const r1 = await store.createThread(db, { userId: A, kind: null, body: 'Retry me', clientKey: k, sourcePage: null, sourceClient: 'x', appVersion: 'v', now: T0 + 20 * SEC });
  const r2 = await store.createThread(db, { userId: A, kind: null, body: 'Retry me', clientKey: k, sourcePage: null, sourceClient: 'x', appVersion: 'v', now: T0 + 40 * SEC });
  check('3b a retried new thread with the same key returns the stored one and adds nothing',
    r1.ok && r2.ok && r2.replayed && r2.shortId === r1.shortId && (await count(db, 'threads', 'user_id = ?1', A)) === 2 && (await count(db, 'messages')) === 2);

  const db2 = await freshDb();
  const k2 = key();
  const par = await Promise.all(Array.from({ length: 5 }, () => store.createThread(db2, { userId: A, kind: 'bug', body: 'Same', clientKey: k2, sourcePage: null, sourceClient: 'x', appVersion: 'v', now: T0 })));
  check('3c five parallel sends with one key make one thread and one message',
    par.every((r) => r.ok) && new Set(par.map((r) => r.shortId)).size === 1 && (await count(db2, 'threads')) === 1 && (await count(db2, 'messages')) === 1);

  const k3 = key();
  const a1 = await store.appendMessage(db, { userId: A, shortId: w.shortId, body: 'One', clientKey: k3, now: T0 + 60 * SEC });
  const a2 = await store.appendMessage(db, { userId: A, shortId: w.shortId, body: 'One', clientKey: k3, now: T0 + 80 * SEC });
  check('3d a retried reply with the same key adds nothing', a1.ok && !a1.replayed && a2.ok && a2.replayed && (await count(db, 'messages', 'thread_id = ?1', t.id)) === 2);
  const k4 = key();
  const par2 = await Promise.all(Array.from({ length: 4 }, () => store.appendMessage(db, { userId: A, shortId: w.shortId, body: 'Two', clientKey: k4, now: T0 + 120 * SEC })));
  check('3e parallel replies with one key add one message', par2.every((r) => r.ok) && (await count(db, 'messages', 'thread_id = ?1', t.id)) === 3);

  // The states of 4.1.
  const s = async () => (await threadRow(db, w.shortId)).state;
  const st = [];
  const db3 = await freshDb();
  const x = await newThread(db3, A, T0);
  const xs = async () => (await threadRow(db3, x.shortId));
  st.push((await xs()).state);
  await append(db3, A, x.shortId, T0 + 20 * SEC); st.push((await xs()).state);
  const tid = (await xs()).id;
  await store.adminReply(db3, { adminId: 'admin_TEST', threadId: tid, body: 'Reply', seenCustomerAt: T0 + 20 * SEC, clientKey: key(), now: T0 + 30 * SEC }); st.push((await xs()).state);
  await append(db3, A, x.shortId, T0 + 40 * SEC); st.push((await xs()).state);
  await store.adminReply(db3, { adminId: 'admin_TEST', threadId: tid, body: 'Reply', seenCustomerAt: T0 + 40 * SEC, clientKey: key(), now: T0 + 50 * SEC }); st.push((await xs()).state);
  await store.closeThread(db3, tid, T0 + 60 * SEC); st.push((await xs()).state);
  await append(db3, A, x.shortId, T0 + 70 * SEC); st.push((await xs()).state);
  const y = await newThread(db3, A, T0 + 200 * SEC);
  await store.adminReply(db3, { adminId: 'admin_TEST', threadId: (await threadRow(db3, y.shortId)).id, body: 'R', seenCustomerAt: T0 + 200 * SEC, clientKey: key(), now: T0 + 210 * SEC });
  check('3f the states: new, open, answered, open, answered, closed, open; new then a reply is answered',
    st.join(',') === 'new,open,answered,open,answered,closed,open' && (await threadRow(db3, y.shortId)).state === 'answered');
  void s;
}

// 4. Limits.
{
  const db = await freshDb();
  const t1 = await newThread(db, A, T0);
  const tooFast = await newThread(db, A, T0 + 9_999);
  const atGap = await newThread(db, A, T0 + 10_000);
  check('4a one message each 10 seconds: 9.999 s refused with when, 10 s allowed',
    tooFast.ok === false && tooFast.reason === 'too_fast' && tooFast.retryAt === T0 + 10_000 && atGap.ok === true);
  const t3 = await newThread(db, A, T0 + 20 * SEC);
  const t4 = await newThread(db, A, T0 + 30 * SEC);
  check('4b three new threads a UTC day: the fourth refused until midnight UTC, and a reply still allowed',
    t3.ok && t4.ok === false && t4.reason === 'threads_today' && t4.retryAt === DAY_END && (await append(db, A, t1.shortId, T0 + 40 * SEC)).ok);
  const next = await newThread(db, A, DAY_END);
  check('4c a new UTC day allows new threads again', next.ok === true);

  const db2 = await freshDb();
  const u = await newThread(db2, A, T0);
  let ok = 1;
  for (let i = 1; i < 20; i++) if ((await append(db2, A, u.shortId, T0 + i * 11 * SEC)).ok) ok++;
  const twentyFirst = await append(db2, A, u.shortId, T0 + 20 * 11 * SEC);
  const newOne = await newThread(db2, A, T0 + 21 * 11 * SEC);
  check('4d twenty messages a UTC day, each thread\'s first counted: the 21st refused until midnight, a new thread too',
    ok === 20 && twentyFirst.ok === false && twentyFirst.reason === 'messages_today' && twentyFirst.retryAt === DAY_END
    && newOne.ok === false && newOne.reason === 'messages_today');
  const otherUser = await newThread(db2, B, T0 + 22 * 11 * SEC);
  check('4e one account\'s limits do not touch another\'s', otherUser.ok === true);

  // In parallel at the edge: 19 sent, then three at once, each 20 s apart in
  // time (so the gap does not decide): one passes.
  const db3 = await freshDb();
  const v = await newThread(db3, A, T0);
  for (let i = 1; i < 19; i++) await append(db3, A, v.shortId, T0 + i * 11 * SEC);
  const base = T0 + 19 * 11 * SEC;
  const par = await Promise.all([0, 1, 2].map((i) => append(db3, A, v.shortId, base + i * 20 * SEC)));
  check('4f three sends at once at the 20-message edge: exactly one passes', par.filter((r) => r.ok).length === 1 && (await count(db3, 'messages')) === 20);
  const db4 = await freshDb();
  await newThread(db4, A, T0);
  await newThread(db4, A, T0 + 11 * SEC);
  const par2 = await Promise.all([0, 1, 2].map((i) => newThread(db4, A, T0 + 30 * SEC + i * 20 * SEC)));
  check('4g three new threads at once at the 3-thread edge: exactly one passes', par2.filter((r) => r.ok).length === 1 && (await count(db4, 'threads')) === 3);
  const db5 = await freshDb();
  const w5 = await newThread(db5, A, T0);
  const par3 = await Promise.all([0, 1, 2, 3].map(() => append(db5, A, w5.shortId, T0 + 15 * SEC)));
  check('4h four sends at once within 10 seconds: exactly one passes', par3.filter((r) => r.ok).length === 1);

  // Blocked.
  const db6 = await freshDb();
  const z = await newThread(db6, A, T0);
  await db6.prepare('INSERT INTO blocks (user_id, created_at) VALUES (?1, ?2)').bind(A, T0).run();
  const bNew = await newThread(db6, A, T0 + MIN);
  const bApp = await append(db6, A, z.shortId, T0 + 2 * MIN);
  const read = await store.readThread(db6, A, z.shortId);
  check('4i a blocked account cannot write, and can still read', bNew.ok === false && bNew.reason === 'blocked' && bApp.ok === false && bApp.reason === 'blocked'
    && read !== null && read.messages.length === 1 && (await count(db6, 'messages')) === 1);
}

// 5. Ownership and what a person's responses hold.
{
  const db = await freshDb();
  const a = await newThread(db, A, T0);
  const tA = await threadRow(db, a.shortId);
  await store.adminReply(db, { adminId: 'admin_TEST', threadId: tA.id, body: 'Our reply', seenCustomerAt: T0, clientKey: key(), now: T0 + MIN });
  const rowsNow = async () => JSON.stringify((await db.prepare('SELECT * FROM threads ORDER BY id').all()).results) + JSON.stringify((await db.prepare('SELECT * FROM messages ORDER BY id').all()).results);
  const snapshot = await rowsNow();
  const read = await store.readThread(db, B, a.shortId);
  const app = await append(db, B, a.shortId, T0 + 2 * MIN);
  const mark = await store.markRead(db, B, a.shortId, T0 + 5 * MIN, T0 + 6 * MIN);
  const list = await store.listThreads(db, B);
  const after = await rowsNow();
  check('5a account B on account A\'s thread: not found on read, append and mark read, and nothing changes',
    read === null && app.ok === false && app.reason === 'not_found' && mark === false && list.length === 0 && snapshot === after);
  const none = await store.readThread(db, A, 'ZZZZZZZZ');
  check('5b no such thread reads the same as another\'s', none === null && (await append(db, A, 'ZZZZZZZZ', T0 + 3 * MIN)).reason === 'not_found');

  const mine = await store.readThread(db, A, a.shortId);
  const lst = await store.listThreads(db, A);
  const threadKeys = ['createdAt', 'kind', 'lastAdminAt', 'lastCustomerAt', 'shortId', 'state', 'unread', 'updatedAt'];
  // PR 3 adds each message's screenshot facts, or null (4.11).
  const msgKeys = ['author', 'body', 'createdAt', 'image'];
  const json = JSON.stringify({ mine, lst });
  check('5c a person\'s responses hold only their own threads\' fields: no admin id, no thread or message id, no log',
    JSON.stringify(Object.keys(mine.thread).sort()) === JSON.stringify(threadKeys)
    && mine.messages.every((m) => JSON.stringify(Object.keys(m).sort()) === JSON.stringify(msgKeys))
    && JSON.stringify(Object.keys(lst[0]).sort()) === JSON.stringify(threadKeys)
    && !json.includes('admin_TEST') && !json.includes(tA.id) && !json.includes(A) && !/mail_log|admin_log|pending/.test(json));
  check('5d a thread\'s messages in order, ours as admin', mine.messages.map((m) => m.author).join(',') === 'customer,admin' && mine.messages[1].body === 'Our reply');
  await db.prepare("UPDATE messages SET removed = 1 WHERE author = 'admin'").run();
  check('5e a removed message reads "Removed" from its flag', (await store.readThread(db, A, a.shortId)).messages[1].body === 'Removed');
  const b2 = await newThread(db, A, T0 + 10 * MIN);
  const lst2 = await store.listThreads(db, A);
  check('5f the list is newest first', lst2[0].shortId === b2.shortId && lst2[1].shortId === a.shortId);
}

// 6. Unread marks.
{
  const db = await freshDb();
  const a = await newThread(db, A, T0);
  const tA = await threadRow(db, a.shortId);
  check('6a the badge starts at nothing', (await store.unreadCount(db, A)) === 0);
  await store.adminReply(db, { adminId: 'admin_TEST', threadId: tA.id, body: 'R1', seenCustomerAt: T0, clientKey: key(), now: T0 + MIN });
  const r1 = await threadRow(db, a.shortId);
  check('6b a reply sets the person\'s mark and clears ours', r1.customer_unread === 1 && r1.admin_unread === 0 && (await store.unreadCount(db, A)) === 1);
  await store.markRead(db, A, a.shortId, T0, T0 + 2 * MIN);
  check('6c opening up to a message older than the reply keeps the mark', (await threadRow(db, a.shortId)).customer_unread === 1);
  await store.markRead(db, A, a.shortId, T0 + MIN, T0 + 2 * MIN);
  check('6d opening up to the reply clears it', (await threadRow(db, a.shortId)).customer_unread === 0 && (await store.unreadCount(db, A)) === 0);
  await store.adminReply(db, { adminId: 'admin_TEST', threadId: tA.id, body: 'R2', seenCustomerAt: T0, clientKey: key(), now: T0 + 2 * MIN });
  await store.markRead(db, A, a.shortId, T0 + MIN, T0 + 3 * MIN);
  check('6e a newer reply keeps the mark set', (await threadRow(db, a.shortId)).customer_unread === 1);
  await append(db, A, a.shortId, T0 + 3 * MIN);
  check('6f a customer message sets our mark', (await threadRow(db, a.shortId)).admin_unread === 1);
  await store.readThread(db, A, a.shortId);
  await store.listThreads(db, A);
  check('6g viewing never clears our mark', (await threadRow(db, a.shortId)).admin_unread === 1);
  await store.closeThread(db, tA.id, T0 + 4 * MIN);
  check('6h closing clears our mark', (await threadRow(db, a.shortId)).admin_unread === 0);
}

// 7. Notices.
{
  const db = await freshDb();
  const notices = async (where = '1', ...binds) => (await db.prepare(`SELECT channel, state, code FROM mail_log WHERE ${where} ORDER BY created_at, channel`).bind(...binds).all()).results;
  const a = await newThread(db, A, T0);
  const tA = await threadRow(db, a.shortId);
  check('7a a new thread: the email to us and the ping, pending, returned to the caller',
    a.notices.length === 2 && a.notices.map((n) => n.channel).sort().join(',') === 'discord,to_support'
    && a.notices.every((n) => n.shortId === a.shortId && n.kind === 'question' && n.userId === A)
    && (await notices()).every((n) => n.state === 'pending'));
  for (const n of a.notices) await store.markNotice(db, n.id, true, 'ok');
  const again = await append(db, A, a.shortId, T0 + 20 * SEC);
  check('7b writing again while it already waits: no new notice', again.ok && again.notices.length === 0 && (await notices()).length === 2);
  await store.adminReply(db, { adminId: 'admin_TEST', threadId: tA.id, body: 'R', seenCustomerAt: T0 + 20 * SEC, clientKey: key(), now: T0 + 5 * MIN });
  const soon = await append(db, A, a.shortId, T0 + 10 * MIN);
  check('7c it starts waiting again within 30 minutes of the last notice: none', soon.ok && soon.notices.length === 0);
  await store.adminReply(db, { adminId: 'admin_TEST', threadId: tA.id, body: 'R', seenCustomerAt: T0 + 10 * MIN, clientKey: key(), now: T0 + 20 * MIN });
  const later = await append(db, A, a.shortId, T0 + 31 * MIN);
  check('7d it starts waiting again after 30 minutes: the email and the ping again', later.ok && later.notices.length === 2);
  await store.closeThread(db, tA.id, T0 + 32 * MIN);
  const reopen = await append(db, A, a.shortId, T0 + 70 * MIN);
  check('7e a closed thread written to starts waiting', reopen.ok && reopen.notices.length === 2);

  const toCustomer = await notices("channel = 'to_customer'");
  check('7f the email to the person when a reply waits unread, and none for a second reply while it is still unread', toCustomer.length === 1);
  const tB = await newThread(db, B, T0 + 80 * MIN);
  const tBrow = await threadRow(db, tB.shortId);
  const rep1 = await store.adminReply(db, { adminId: 'admin_TEST', threadId: tBrow.id, body: 'R', seenCustomerAt: T0 + 80 * MIN, clientKey: key(), now: T0 + 81 * MIN });
  const rep2 = await store.adminReply(db, { adminId: 'admin_TEST', threadId: tBrow.id, body: 'R', seenCustomerAt: T0 + 80 * MIN, clientKey: key(), now: T0 + 82 * MIN });
  check('7g a second reply while the first is unread: no second email', rep1.ok && rep1.notices.length === 1 && rep1.notices[0].channel === 'to_customer' && rep2.ok && rep2.notices.length === 0);
  await store.markRead(db, B, tB.shortId, T0 + 82 * MIN, T0 + 83 * MIN);
  const rep3 = await store.adminReply(db, { adminId: 'admin_TEST', threadId: tBrow.id, body: 'R', seenCustomerAt: T0 + 80 * MIN, clientKey: key(), now: T0 + 83 * MIN });
  check('7h after it is read, the next reply emails again', rep3.ok && rep3.notices.length === 1);
  await append(db, B, tB.shortId, T0 + 84 * MIN);
  const stale = await store.adminReply(db, { adminId: 'admin_TEST', threadId: tBrow.id, body: 'R', seenCustomerAt: T0 + 83 * MIN, clientKey: key(), now: T0 + 85 * MIN });
  check('7i a reply whose sender has not seen the newest customer message is refused, and nothing is stored',
    stale.ok === false && stale.reason === 'newer_message' && (await count(db, 'messages', "thread_id = ?1 AND author = 'admin'", tBrow.id)) === 3);
  const missing = await store.adminReply(db, { adminId: 'admin_TEST', threadId: 'no-thread', body: 'R', seenCustomerAt: 0, clientKey: key(), now: T0 + 86 * MIN });
  check('7j a reply to a thread that is gone changes nothing', missing.ok === false && missing.reason === 'not_found');

  // The hour's cap: 30 emails to us and 30 pings; the rest held back and counted.
  const db2 = await freshDb();
  const H = T0 + 3 * 3600 * SEC;
  let pend = 0;
  for (let i = 0; i < 32; i++) {
    const u = `user_TESTONLYcap${String(i).padStart(3, '0')}`;
    const r = await store.createThread(db2, { userId: u, kind: null, body: 'Cap', clientKey: key(), sourcePage: null, sourceClient: 'x', appVersion: 'v', now: H + i * SEC });
    pend += r.notices.length;
    for (const n of r.notices) await store.markNotice(db2, n.id, true, 'ok');
  }
  const rows = (await db2.prepare("SELECT channel, state, code FROM mail_log").all()).results;
  const capped = rows.filter((r) => r.code === 'capped');
  check('7k past 30 an hour: no more notices, the rest held back and counted per channel',
    pend === 60 && capped.length === 4 && (await store.heldBackSinceLastSent(db2, 'to_support')) === 2 && (await store.heldBackSinceLastSent(db2, 'discord')) === 2);
  const after = await store.createThread(db2, { userId: 'user_TESTONLYcapnext', kind: null, body: 'Cap', clientKey: key(), sourcePage: null, sourceClient: 'x', appVersion: 'v', now: H + 3601 * SEC });
  check('7l after the hour, notices go again', after.notices.length === 2);
  for (const n of after.notices) await store.markNotice(db2, n.id, true, 'ok');
  const told = await store.claimHeldBack(db2, 'to_support', 'c7m');
  await store.settleHeldBack(db2, 'c7m', true);
  check('7m the send that tells the held-back count claims it, and the count starts again', told === 2 && (await store.heldBackSinceLastSent(db2, 'to_support')) === 0);
  const anyText = JSON.stringify((await db2.prepare('SELECT * FROM mail_log').all()).results);
  check('7n notice rows hold ids, channels, states and codes only', !anyText.includes('Cap') && !anyText.includes('user_TESTONLY'));
  await store.markNotice(db2, after.notices[0].id, false, 'timeout');
  check('7o a sent notice is not marked again', (await db2.prepare('SELECT state FROM mail_log WHERE id = ?1').bind(after.notices[0].id).first()).state === 'sent');
}

// 8. Round 1's findings on the store (AUDIT audit/inbox-1-r1.md).
{
  const db = await freshDb();
  const a = await newThread(db, A, T0);
  const b = await newThread(db, A, T0 + MIN);
  const tA = await threadRow(db, a.shortId);
  await store.adminReply(db, { adminId: 'admin_TEST', threadId: tA.id, body: 'R', seenCustomerAt: T0, clientKey: key(), now: T0 + 2 * MIN });
  await append(db, A, b.shortId, T0 + 2 * MIN + 30 * SEC);
  const bMsg = (await store.readThread(db, A, b.shortId)).messages[1].createdAt;
  await store.markRead(db, A, a.shortId, Number.MAX_SAFE_INTEGER, T0 + 3 * MIN);
  const future = (await threadRow(db, a.shortId)).customer_unread;
  await store.markRead(db, A, a.shortId, T0 + 2 * MIN + 1, T0 + 3 * MIN);
  const notAMessage = (await threadRow(db, a.shortId)).customer_unread;
  await store.markRead(db, A, a.shortId, bMsg, T0 + 3 * MIN);
  const other = (await threadRow(db, a.shortId)).customer_unread;
  await store.markRead(db, A, a.shortId, T0 + 2 * MIN, T0 + 3 * MIN);
  check('8a r1 L1: mark read takes only the time of a message in that thread, not later than now',
    future === 1 && notAMessage === 1 && other === 1 && (await threadRow(db, a.shortId)).customer_unread === 0);

  // L4: keys are per thread and author; a new thread replays only its own first message.
  const k = key();
  await append(db, A, b.shortId, T0 + 5 * MIN, { clientKey: k });
  const fresh = await newThread(db, A, T0 + 6 * MIN, { clientKey: k });
  check('8b r1 L4: a new thread with a key one of the account\'s replies used is a new thread', fresh.ok && !fresh.replayed && fresh.shortId !== b.shortId);
  const adminKey = 'k_shared_admin_key';
  await store.adminReply(db, { adminId: 'admin_TEST', threadId: tA.id, body: 'R2', seenCustomerAt: T0 + 3 * MIN, clientKey: adminKey, now: T0 + 7 * MIN });
  const same = await append(db, A, a.shortId, T0 + 8 * MIN, { clientKey: adminKey });
  check('8c r1 L4: a reply with the same key as one of our replies is stored', same.ok && !same.replayed
    && (await count(db, 'messages', "thread_id = ?1 AND author = 'customer' AND client_key = ?2", tA.id, adminKey)) === 1);

  // L11: a key is never matched across accounts.
  const kx = key();
  const ofA = await newThread(db, A, DAY_END + MIN, { clientKey: kx });
  const ofB = await newThread(db, B, DAY_END + MIN, { clientKey: kx });
  check('8d r1 L11: B sending with A\'s key gets a thread of B\'s own', ofA.ok && ofB.ok && !ofB.replayed && ofB.shortId !== ofA.shortId
    && (await threadRow(db, ofB.shortId)).user_id === B);
}
{
  // L11: the notices' rows are in the message's batch: if they cannot be written, nothing is.
  const db = await freshDb();
  await db.prepare('DROP TABLE mail_log').run();
  let threw = false;
  try { await newThread(db, A, T0); } catch { threw = true; }
  check('8e r1 L11: a message and its notices are one batch: no notice row, no thread', threw && (await count(db, 'threads')) === 0 && (await count(db, 'messages')) === 0);
}
{
  // L2: the held-back count is claimed once, so two sends at once cannot both tell it.
  const db = await freshDb();
  const H = T0 + 5 * 3600 * SEC;
  for (let i = 0; i < 32; i++) {
    const r = await store.createThread(db, { userId: `user_TESTONLYcl${String(i).padStart(3, '0')}`, kind: null, body: 'Cap', clientKey: key(), sourcePage: null, sourceClient: 'x', appVersion: 'v', now: H + i * SEC });
    for (const n of r.notices) await store.markNotice(db, n.id, true, 'ok');
  }
  const claims = await Promise.all(['c1', 'c2', 'c3'].map((c) => store.claimHeldBack(db, 'to_support', c)));
  check('8f r1 L2: three sends at once claim the held-back count once', claims.slice().sort().join(',') === '0,0,2' && (await store.claimHeldBack(db, 'to_support', 'c4')) === 0
    && (await store.heldBackSinceLastSent(db, 'discord')) === 2);
  // r2 N1: a claim is told only when its send succeeds; a failed send puts the rows back.
  const winner = ['c1', 'c2', 'c3'][claims.indexOf(2)];
  const heldWhileClaimed = await store.heldBackSinceLastSent(db, 'to_support');
  await store.settleHeldBack(db, winner, false);
  const afterFail = await store.heldBackSinceLastSent(db, 'to_support');
  const again = await store.claimHeldBack(db, 'to_support', 'c5');
  await store.settleHeldBack(db, 'c5', true);
  check('8g r2 N1: a failed send puts the held-back rows back; a sent one tells them',
    heldWhileClaimed === 2 && afterFail === 2 && again === 2 && (await store.heldBackSinceLastSent(db, 'to_support')) === 0);
}

for (const mf of instances) await mf.dispose();
console.log(failed === 0 ? 'all passed' : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
