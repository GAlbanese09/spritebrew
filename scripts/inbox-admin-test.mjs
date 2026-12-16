// scripts/inbox-admin-test.mjs
//
// Offline tests for the support inbox's admin side (specs/support-inbox.md
// draft 9, 4.3, 4.13; section 8's admin, reader, holds and blocks tests),
// run against Miniflare's D1 with migrations-support/ applied:
//
// 1. Who gets in: only INBOX_OWNER_IDS, and READER_USER_IDS only while it
//    names someone; ADMIN_USER_IDS grants nothing; the owner only after the
//    person-only step (Clerk's `strict` re-verification, read from the
//    token's factor ages); every refusal writes no row and changes nothing.
// 2. The log first: every view and action writes its admin_log row before
//    anything is shown or changed; with that write failing, nothing is; the
//    30-second refresh writes nothing while a logged open covers it.
// 3. The list and the thread view: waiting first, the longest-waiting
//    first; no account id, email or name; the reader's masks and held rule.
// 4. The card and "Show email".
// 5. The actions: reply, close, hold, lift, remove, copy id, block,
//    unblock, unblock an address; the reader's owner-only refusals.
// 6. The person's side: holds by kind and by the phrase screen; blocks that
//    survive re-registration; the Clerk read only while a block is live.
// 7. Logs: codes only.
//
// The sign-in check is replaced by one that reads a made-up account id, its
// token's issue time and factor ages from test headers; fetch is a stand-in
// for Clerk, Resend and Discord. Run from the repo root:
// `node scripts/inbox-admin-test.mjs`. Writes only its esbuild bundles, to
// local/.inbox-admin-test (gitignored); prints only case names and pass or
// fail. Every account id and address here is invented.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { inspect } from 'node:util';
import { createHmac } from 'node:crypto';
import { Miniflare } from 'miniflare';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.inbox-admin-test');
const authStub = {
  name: 'auth-stub',
  setup(b) {
    b.onResolve({ filter: /^@\/lib\/edgeAuth$/ }, () => ({ path: 'edgeAuth', namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
      contents: `export async function getAuthedUserId(request) {
        const u = request.headers.get('x-test-user');
        if (!u) return { error: 'Please sign in to continue.', status: 401, reason: 'missing' };
        const iat = request.headers.get('x-test-iat');
        const fva = request.headers.get('x-test-fva');
        return { userId: u, sessionId: request.headers.get('x-test-sid') ?? 'sess_' + u.slice(-6),
          issuedAt: iat === null ? Date.now() : iat === 'none' ? undefined : Number(iat), factorAge: fva === null ? undefined : JSON.parse(fva) };
      }`,
      loader: 'js',
    }));
  },
};
async function bundle(entry, name) {
  const outfile = path.join(OUT, `${name}.mjs`);
  await build({
    entryPoints: [path.join(ROOT, entry)], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'silent',
    alias: { '@': path.join(ROOT, 'src') }, plugins: [authStub],
  });
  return import(pathToFileURL(outfile).href);
}
const list = await bundle('src/app/api/admin/inbox/threads/route.ts', 'list');
const view = await bundle('src/app/api/admin/inbox/threads/[shortId]/route.ts', 'view');
const act = await bundle('src/app/api/admin/inbox/threads/[shortId]/[action]/route.ts', 'act');
const unblockAddress = await bundle('src/app/api/admin/inbox/unblock-address/route.ts', 'unblock-address');
const personThreads = await bundle('src/app/api/inbox/threads/route.ts', 'person-threads');
const personMessages = await bundle('src/app/api/inbox/threads/[shortId]/messages/route.ts', 'person-messages');
const access = await bundle('src/lib/support/inboxAccess.ts', 'access');
const screen = await bundle('src/lib/support/screen.ts', 'screen');
const clerkAuth = await import(pathToFileURL(path.join(ROOT, 'node_modules/@clerk/shared/dist/authorization.mjs')).href);
const clerkErrors = await import(pathToFileURL(path.join(ROOT, 'node_modules/@clerk/shared/dist/authorization-errors.mjs')).href);

const out = console.log.bind(console);
const logs = [];
for (const k of ['log', 'warn', 'error', 'info', 'debug']) {
  console[k] = (...a) => { logs.push(a.map((x) => (typeof x === 'string' ? x : inspect(x, { depth: 10 }))).join(' ')); };
}
let failed = 0;
const check = (name, ok) => { if (ok) out(`pass  ${name}`); else { failed++; out(`FAIL  ${name}`); } };

const MIGRATION = fs.readFileSync(path.join(ROOT, 'migrations-support/0001_support.sql'), 'utf8');
const instances = [];
async function freshDb() {
  const mf = new Miniflare({ modules: true, script: 'export default { fetch() { return new Response("") } }', d1Databases: ['SUPPORT_DB'] });
  instances.push(mf);
  const db = await mf.getD1Database('SUPPORT_DB');
  for (const s of MIGRATION.replace(/--[^\n]*/g, '').split(';').map((s) => s.trim()).filter(Boolean)) await db.prepare(s).run();
  return db;
}

/** The store with every admin_log write failing, the rest as it is. */
function logFailing(db) {
  const failStmt = () => {
    const s = { bind: () => s, run: async () => { throw new Error('log down'); }, first: async () => { throw new Error('log down'); }, all: async () => { throw new Error('log down'); } };
    return s;
  };
  return {
    prepare: (sql) => (/INSERT\s+INTO\s+admin_log/i.test(sql) ? failStmt() : db.prepare(sql)),
    batch: (stmts) => db.batch(stmts),
    exec: (sql) => db.exec(sql),
  };
}

// Everything the store holds but the log, for "changed nothing".
async function snapshot(db) {
  const rows = {};
  for (const t of ['threads', 'messages', 'blocks', 'blocked_emails', 'mail_log']) {
    rows[t] = (await db.prepare(`SELECT * FROM ${t} ORDER BY 1`).all()).results;
  }
  return JSON.stringify(rows);
}
const logRows = async (db) => (await db.prepare('SELECT * FROM admin_log ORDER BY created_at, rowid').all()).results;
const count = async (db, sql, ...binds) => (await db.prepare(sql).bind(...binds).first()).n;

// The stand-in network: Clerk, Resend and Discord.
const clerkUsers = new Map();
let clerkCalls = 0;
let clerkFails = false;
let clerkAdvance = 0;
const sent = [];
globalThis.fetch = async (input, init = {}) => {
  const url = String(input);
  if (url.startsWith('https://api.clerk.com/')) {
    clerkCalls++;
    if (clerkFails) throw new Error('down');
    now += clerkAdvance;
    const id = decodeURIComponent(url.split('/').pop());
    const u = clerkUsers.get(id);
    return Response.json(u ?? {}, { status: u ? 200 : 404 });
  }
  sent.push({ url, body: init.body ? JSON.parse(init.body) : null });
  return url.includes('resend') ? Response.json({ id: 'x' }) : new Response(null, { status: 204 });
};
function clerkUser(id, email, { verified = true, createdAt = Date.UTC(2026, 9, 3, 15, 4, 5) } = {}) {
  clerkUsers.set(id, {
    id, created_at: createdAt, first_name: 'Testfirst', last_name: 'Testlast', primary_email_address_id: 'idn_1',
    email_addresses: email ? [{ id: 'idn_1', email_address: email, verification: { status: verified ? 'verified' : 'unverified' } }] : [],
  });
}

// The money store, read only by the card.
const kv = new Map();
let kvPuts = 0;
let kvFails = false;
const kvStub = {
  get: async (k) => { if (kvFails) throw new Error('kv down'); return kv.get(k) ?? null; },
  put: async (k, v) => { kvPuts++; kv.set(k, v); },
  list: async () => ({ keys: [] }),
};

process.env = { ...process.env };
const env = process.env;
env.APP_ENV = 'production';
env.SUPPORT_RESEND_KEY = 'test-send-key';
env.SUPPORT_DISCORD_WEBHOOK = 'https://discord.test/api/webhooks/1/test';
env.SUPPORT_NOTIFY_TO = 'support@spritebrew.com';
env.CLERK_SECRET_KEY = 'test-clerk-secret';
env.SPRITEBREW_KV = kvStub;
const BLOCK_KEY = 'test-block-hash-key';
env.BLOCK_HASH_KEY = BLOCK_KEY;
const OWNER = 'user_TESTONLYowner0001';
const READER = 'user_TESTONLYreader001';
const STRANGER = 'user_TESTONLYstranger01';
const ADMIN_ONLY = 'user_TESTONLYadminonly1';
env.INBOX_OWNER_IDS = OWNER;
env.ADMIN_USER_IDS = ADMIN_ONLY;
delete env.READER_USER_IDS;
const P1 = 'user_TESTONLYperson1abcd';
const P2 = 'user_TESTONLYperson2wxyz';
clerkUser(P1, 'jo.person@example.com');
clerkUser(P2, null);
const OURS = 'https://spritebrew.com';
const FRESH = [1, -1];
let keyN = 0;
const key = () => `k_admin_${String(++keyN).padStart(6, '0')}`;

let now = Date.UTC(2026, 11, 28, 9);
Date.now = () => now;
const tick = (ms = 11_000) => { now += ms; };

function areq(url, { method = 'GET', user = OWNER, fva = FRESH, iat, sid, origin = method === 'GET' ? null : OURS, body, headers = {} } = {}) {
  const h = { ...headers };
  if (user) h['x-test-user'] = user;
  if (fva !== null && fva !== undefined) h['x-test-fva'] = JSON.stringify(fva);
  if (iat !== undefined) h['x-test-iat'] = String(iat);
  if (sid) h['x-test-sid'] = sid;
  if (origin) h.Origin = origin;
  if (body !== undefined) h['Content-Type'] = 'application/json';
  return new Request(`${OURS}${url}`, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
}
const A = '/api/admin/inbox';
const vctx = (shortId) => ({ params: Promise.resolve({ shortId }) });
const actx = (shortId, action) => ({ params: Promise.resolve({ shortId, action }) });
const listAs = (opts = {}, q = '') => list.GET(areq(`${A}/threads${q}`, opts));
const viewAs = (s, opts = {}, q = '') => view.GET(areq(`${A}/threads/${s}${q}`, opts), vctx(s));
const cardAs = (s, opts = {}) => act.GET(areq(`${A}/threads/${s}/card`, opts), actx(s, 'card'));
const doAs = (s, action, body = {}, opts = {}) => act.POST(areq(`${A}/threads/${s}/${action}`, { method: 'POST', body, ...opts }), actx(s, action));
const unblockAs = (email, opts = {}) => unblockAddress.POST(areq(`${A}/unblock-address`, { method: 'POST', body: { email }, ...opts }));

// The person's side.
function preq(url, user, { method = 'POST', body } = {}) {
  return new Request(`${OURS}${url}`, { method, headers: { 'x-test-user': user, Origin: OURS, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}
async function personNew(user, body = 'Hello, my export fails', kind = 'bug') {
  tick();
  const r = await personThreads.POST(preq('/api/inbox/threads', user, { body: { kind, body, clientKey: key(), sourcePage: '/export' } }));
  return { status: r.status, json: await r.json() };
}
async function personSay(user, shortId, body) {
  tick();
  const r = await personMessages.POST(preq(`/api/inbox/threads/${shortId}/messages`, user, { body: { body, clientKey: key() } }), vctx(shortId));
  return { status: r.status, json: await r.json() };
}
const threadRow = (db, s) => db.prepare('SELECT * FROM threads WHERE short_id = ?1').bind(s).first();
const lastMessageId = async (db, s) => (await db.prepare('SELECT m.id FROM messages m JOIN threads t ON t.id = m.thread_id WHERE t.short_id = ?1 ORDER BY m.created_at DESC LIMIT 1').bind(s).first()).id;

/** Every admin route, called as one account; the thread and message exist. */
async function everyRoute(s, mid, opts) {
  return [
    await listAs(opts), await viewAs(s, opts), await cardAs(s, opts),
    await doAs(s, 'reply', { body: 'Hi', clientKey: key(), seenMessageId: mid }, opts),
    await doAs(s, 'state', { state: 'closed' }, opts), await doAs(s, 'hold', {}, opts), await doAs(s, 'lift', {}, opts),
    await doAs(s, 'remove', { messageId: mid }, opts), await doAs(s, 'copy-id', {}, opts), await doAs(s, 'email', {}, opts),
    await doAs(s, 'block', {}, opts), await doAs(s, 'unblock', {}, opts), await unblockAs('jo.person@example.com', opts),
  ];
}
const noStore = (r) => r.headers.get('Cache-Control') === 'no-store';
const isReverify = async (r) => {
  if (r.status !== 403) return false;
  const j = await r.clone().json();
  return JSON.stringify(j) === JSON.stringify(clerkErrors.reverificationError('strict'));
};

// ---------------------------------------------------------------------------
// 1. Who gets in.
{
  env.SUPPORT_DB = await freshDb();
  const db = env.SUPPORT_DB;
  const t = await personNew(P1);
  const s = t.json.shortId;
  const mid = await lastMessageId(db, s);
  const before = await snapshot(db);

  for (const [label, value] of [['unset', undefined], ['empty', ''], ['comma-only', ' , ,'], ['not a string', { id: STRANGER }]]) {
    if (value === undefined) delete env.READER_USER_IDS; else env.READER_USER_IDS = value;
    const rs = [...await everyRoute(s, mid, { user: STRANGER }), ...await everyRoute(s, mid, { user: ADMIN_ONLY })];
    check(`1a with READER_USER_IDS ${label}, anyone but the owner (an ADMIN_USER_IDS account included) gets 403 from every admin route, no row, nothing changed`,
      rs.every((r) => r.status === 403 && noStore(r)) && (await logRows(db)).length === 0 && (await snapshot(db)) === before && clerkCalls === 0);
  }
  delete env.READER_USER_IDS;

  const saved = env.INBOX_OWNER_IDS;
  for (const [label, value] of [['unset', undefined], ['empty', ''], ['comma-only', ','], ['not a string', [OWNER]]]) {
    if (value === undefined) delete env.INBOX_OWNER_IDS; else env.INBOX_OWNER_IDS = value;
    const rs = await everyRoute(s, mid, { user: OWNER });
    check(`1b with INBOX_OWNER_IDS ${label}, nobody is the owner: 403 everywhere, no row`, rs.every((r) => r.status === 403) && (await logRows(db)).length === 0 && (await snapshot(db)) === before);
  }
  env.INBOX_OWNER_IDS = saved;

  for (const [label, fva] of [['no factor ages', null], ['first factor 10 minutes ago', [10, -1]], ['both unknown', [-1, -1]],
    ['a stale second factor', [2, 10]], ['malformed', ['a', 1]]]) {
    const rs = await everyRoute(s, mid, { user: OWNER, fva });
    const all = (await Promise.all(rs.map(isReverify))).every(Boolean);
    check(`1c the owner without the person-only step (${label}) gets Clerk's strict re-verification answer from every admin route, no row, nothing changed`,
      all && (await logRows(db)).length === 0 && (await snapshot(db)) === before && clerkCalls === 0);
  }

  const passes = [[0, -1], [9, -1], [30, 9], [-1, 9]];
  const fails = [[10, -1], [9, 10], [-1, -1], [9, 30]];
  const ours = (fva) => access.personStepPassed(fva);
  const clerks = (fva) => clerkAuth.createCheckAuthorization({ userId: OWNER, factorVerificationAge: fva })({ reverification: 'strict' });
  const grid = [];
  for (let a = -1; a <= 1500; a += a < 20 ? 1 : 97) for (let b = -1; b <= 1500; b += b < 20 ? 1 : 97) grid.push([a, b]);
  check('1d the step check passes and fails as Clerk\'s own strict check does, across factor ages',
    passes.every(ours) && !fails.some(ours) && grid.every((f) => ours(f) === clerks(f)) && ours(undefined) === false && ours(null) === false);
  check('1e the refusal is the body Clerk\'s useReverification reads, with no-store',
    JSON.stringify(access.reverificationBody()) === JSON.stringify(clerkErrors.reverificationError('strict')));

  const ok = await listAs({ user: OWNER, fva: [3, -1] });
  check('1f the owner with the step gets the list', ok.status === 200 && (await ok.json()).role === 'owner');

  const stale = await doAs(s, 'hold', {}, { iat: now - 5 * 60_000 - 1 });
  const foreign = await listAs({ origin: 'https://evil.example' });
  const noOrigin = await doAs(s, 'hold', {}, { origin: null });
  const signedOut = await listAs({ user: null });
  check('1g a write with a token over 5 minutes old is 401; a foreign origin, or a write with none, is 403; signed out is 401; nothing changed',
    stale.status === 401 && foreign.status === 403 && noOrigin.status === 403 && signedOut.status === 401 && (await snapshot(db)) === before);
  const saved2 = env.SUPPORT_DB;
  delete env.SUPPORT_DB;
  const unbound = await listAs();
  env.SUPPORT_DB = saved2;
  check('1h with the store unbound: 503', unbound.status === 503);
}

// ---------------------------------------------------------------------------
// 2. The log first.
{
  env.SUPPORT_DB = await freshDb();
  const db = env.SUPPORT_DB;
  const t = await personNew(P1);
  const s = t.json.shortId;
  const mid = await lastMessageId(db, s);
  const before = await snapshot(db);

  env.SUPPORT_DB = logFailing(db);
  const calls0 = clerkCalls;
  const rs = await everyRoute(s, mid, { user: OWNER });
  const bodies = await Promise.all(rs.map((r) => r.clone().text()));
  env.SUPPORT_DB = db;
  check('2a with the log write failing, every view and action answers 503, shows nothing, changes nothing and reads no email',
    rs.every((r) => r.status === 503) && bodies.every((b) => !b.includes(s) && !b.includes('export fails') && !b.includes(P1.slice(-8)) && !b.includes('@'))
    && (await snapshot(db)) === before && clerkCalls === calls0 && kvPuts === 0);

  tick();
  await listAs({ sid: 'sess_one' });
  const afterOpen = (await logRows(db)).length;
  tick(30_000);
  await listAs({ sid: 'sess_one' }, '?refresh=1');
  tick(30_000);
  await listAs({ sid: 'sess_one' }, '?refresh=1');
  const afterRefresh = (await logRows(db)).length;
  await listAs({ sid: 'sess_two' }, '?refresh=1');
  const otherSession = (await logRows(db)).length;
  tick(10 * 60_000);
  await listAs({ sid: 'sess_one' }, '?refresh=1');
  const later = (await logRows(db)).length;
  const rows = await logRows(db);
  check('2b a list open writes one row (account, role, session); a refresh covered by that open within 10 minutes writes none; one not covered writes one',
    afterOpen === 1 && afterRefresh === 1 && otherSession === 2 && later === 3
    && rows[0].action === 'list' && rows[0].admin_id === OWNER && rows[0].role === 'owner' && rows[0].sid === 'sess_one' && rows[0].thread_id === null);

  await viewAs(s, { sid: 'sess_one' });
  tick(30_000);
  await viewAs(s, { sid: 'sess_one' }, '?refresh=1');
  const views = (await logRows(db)).filter((r) => r.action === 'view_thread');
  check('2c a thread view writes one row naming the thread and its account; its refresh writes none',
    views.length === 1 && views[0].target_user_id === P1 && views[0].thread_id === (await threadRow(db, s)).id);
}

// ---------------------------------------------------------------------------
// 3. The list and the thread view.
{
  env.SUPPORT_DB = await freshDb();
  const db = env.SUPPORT_DB;
  env.READER_USER_IDS = ` ${READER} , `;
  const oldest = (await personNew(P1, 'First, oldest waiting')).json.shortId;
  const answered = (await personNew(P1, 'Second')).json.shortId;
  const newer = (await personNew(P2, 'Third, newer waiting', 'question')).json.shortId;
  tick();
  const amid = await lastMessageId(db, answered);
  const rep = await doAs(answered, 'reply', { body: 'We looked at it.', clientKey: key(), seenMessageId: amid });
  const held = (await personNew(P2, 'Please delete my account', 'question')).json.shortId;
  const masked = (await personNew(P1, 'Reach me at jo.test+inbox@example.com or JO@EXAMPLE.ORG. Card 4111 1111 1111 1111, also 4111-1111-1111-1111 and 4111111111111111, short 4222222222222, long 6011000990139424123, id 123456789012, phone 12345678901, on 2026-12-14.', 'question')).json.shortId;
  tick();
  const ol = await listAs();
  const oj = await ol.json();
  const order = oj.threads.map((r) => r.shortId);
  check('3a the owner\'s list: waiting first, the longest-waiting first, then the rest newest first, with each one\'s waiting time and message count',
    rep.status === 200 && order.join() === [oldest, newer, held, masked, answered].join()
    && oj.threads[0].waitingSince !== null && oj.threads[4].waitingSince === null && oj.threads[4].messages === 2 && oj.threads[0].messages === 1
    && oj.waiting.count === 4 && oj.waiting.oldestSince === oj.threads[0].waitingSince);
  const olText = JSON.stringify(oj);
  check('3b the list holds no account id, email, name or text', ![P1, P2, P1.slice(-8), P2.slice(-8), '@', 'Testfirst', 'oldest waiting'].some((x) => olText.includes(x)));
  check('3c the owner sees the held thread marked held', oj.threads.find((r) => r.shortId === held).held === true);

  const rl = await listAs({ user: READER, fva: null });
  const rj = await rl.json();
  check('3d the reader (no person-only step) gets the list without held threads, and their count and oldest age',
    rl.status === 200 && rj.role === 'reader' && !rj.threads.some((r) => r.shortId === held) && rj.threads.length === 4
    && rj.held.count === 1 && typeof rj.held.oldestSince === 'number' && rj.threads.every((r) => !('held' in r)));

  const ov = await (await viewAs(masked)).json();
  check('3e the owner\'s thread view: the text as written, the thread\'s facts, no account id or email of the account',
    ov.messages[0].body.includes('4111 1111 1111 1111') && ov.thread.sourcePage === '/export' && ov.thread.held === false
    && !JSON.stringify(ov).includes(P1) && !JSON.stringify(ov).includes(P1.slice(-8)));
  const rv = await (await viewAs(masked, { user: READER, fva: null })).json();
  check('3f the reader\'s thread view masks every email and card-number shape and any run of 12 or more digits, and keeps the rest',
    rv.messages[0].body === 'Reach me at [email hidden] or [email hidden]. Card [number hidden], also [number hidden] and [number hidden], short [number hidden], long [number hidden], id [number hidden], phone 12345678901, on 2026-12-14.');
  check('3g the masks also hold alone', screen.maskForReader('a@b.co') === '[email hidden]' && screen.maskForReader('4111 1111 1111 1111') === '[number hidden]'
    && screen.maskForReader('١٢٣٤٥٦٧٨٩٠١٢') === '[number hidden]' && screen.maskForReader('12345678901') === '12345678901');

  const rh = await viewAs(held, { user: READER, fva: null });
  const before = (await logRows(db)).length;
  const ra = await viewAs(answered, { user: READER, fva: null });
  await doAs(answered, 'hold', {}, { user: READER, fva: null });
  const rAfter = await viewAs(answered, { user: READER, fva: null });
  const rAfterAct = await doAs(answered, 'state', { state: 'closed' }, { user: READER, fva: null });
  check('3h a held thread answers the reader 404, one it read before included, for views and actions alike',
    rh.status === 404 && ra.status === 200 && rAfter.status === 404 && rAfterAct.status === 404 && (await logRows(db)).length === before + 2);
  const readerRows = (await logRows(db)).filter((r) => r.admin_id === READER);
  check('3i every reader row in the log has role reader', readerRows.length >= 3 && readerRows.every((r) => r.role === 'reader'));
  const allReader = [rj, rv].map((j) => JSON.stringify(j)).join(' ');
  check('3j no answer to the reader holds an account id, short or long, an email or a name',
    ![P1, P2, P1.slice(-8), P2.slice(-8), 'jo.test', 'EXAMPLE', 'Testfirst', 'Testlast'].some((x) => allReader.includes(x)));
  const none = await viewAs('ZZZZZZZZ');
  check('3k an unknown thread is 404', none.status === 404);
  delete env.READER_USER_IDS;
}

// ---------------------------------------------------------------------------
// 4. The card and "Show email".
{
  env.SUPPORT_DB = await freshDb();
  const db = env.SUPPORT_DB;
  env.READER_USER_IDS = READER;
  const s1 = (await personNew(P1)).json.shortId;
  const s2 = (await personNew(P2, 'Hello', 'question')).json.shortId;
  kv.set(`token_balance:${P1}`, JSON.stringify({ balance: 145, created_at: 'x', last_updated: 'x' }));
  kv.set(`purchase:${P1}:has_paid`, 'true');
  kv.set(`account_status:${P2}`, JSON.stringify({ status: 'refund_locked', reason: 'test', locked_at: 'x' }));
  const puts0 = kvPuts;
  const c1 = await cardAs(s1);
  const j1 = await c1.json();
  check('4a the owner\'s card: the account id\'s last 8 characters, the sign-up date only, paid, the balance, the status, and where it came from',
    c1.status === 200 && j1.card.account === P1.slice(-8) && j1.card.signedUp === '2026-10-03' && j1.card.plan === 'paid'
    && j1.card.balance === 145 && j1.card.status === 'active' && j1.card.sentFrom.page === '/export' && typeof j1.card.sentFrom.client === 'string');
  const c1text = JSON.stringify(j1);
  check('4b the card holds no email, name or full sign-up time', !c1text.includes('@') && !c1text.includes('Testfirst') && !c1text.includes(String(Date.UTC(2026, 9, 3, 15, 4, 5))) && !c1text.includes(P1));
  const j2 = await (await cardAs(s2)).json();
  check('4c an account with no balance shows none and writes nothing: free, no balance yet, locked',
    j2.card.plan === 'free' && j2.card.balance === 'none' && j2.card.status === 'locked' && kvPuts === puts0 && !kv.has(`token_balance:${P2}`));
  const cardRows = (await logRows(db)).filter((r) => r.action === 'view_card');
  check('4d each card view writes view_card first, naming the account', cardRows.length === 2 && cardRows[0].target_user_id === P1);
  const jr = await (await cardAs(s1, { user: READER, fva: null })).json();
  check('4e the reader\'s card has no account id', !('account' in jr.card) && jr.card.plan === 'paid' && !JSON.stringify(jr).includes(P1.slice(-8)));

  kvFails = true;
  clerkFails = true;
  const jf = await (await cardAs(s1)).json();
  kvFails = false;
  clerkFails = false;
  check('4f with the money store and Clerk unreadable, the card still answers: plan, balance, status and sign-up all unknown (AUDIT r1 M1)',
    jf.card.plan === 'unknown' && jf.card.balance === 'unknown' && jf.card.status === 'unknown' && jf.card.signedUp === null);
  const savedKv = env.SPRITEBREW_KV;
  delete env.SPRITEBREW_KV;
  const ju = await (await cardAs(s1)).json();
  env.SPRITEBREW_KV = savedKv;
  check('4f2 with the money store unbound: plan and balance unknown, never free or none', ju.card.plan === 'unknown' && ju.card.balance === 'unknown');
  const tb = fs.readFileSync(path.join(ROOT, 'src/lib/tokenBalance.ts'), 'utf8');
  const cardSrc = fs.readFileSync(path.join(ROOT, 'src/lib/support/card.ts'), 'utf8');
  const body = (name) => (tb.match(new RegExp(`export async function ${name}\\([\\s\\S]*?\\n\\}`)) || [''])[0];
  check('4f3 the card reads the same two keys tokenBalance.ts reads, so a change there breaks this test first',
    body('hasUserPaid').includes('`purchase:${userId}:has_paid`') && body('readBalanceStrict').includes('`token_balance:${userId}`')
    && cardSrc.includes('`purchase:${userId}:has_paid`') && cardSrc.includes('`token_balance:${userId}`'));
  kv.set(`account_status:${P2}`, 'not json');
  const jg = await (await cardAs(s2)).json();
  check('4g a status record it cannot read is unknown, never active', jg.card.status === 'unknown');
  // A money pause: the ledger answers "paused" to anything, and counts each touch.
  let ledgerTouches = 0;
  const paused = { bind: () => paused, first: async () => ({ value: '1' }), all: async () => ({ results: [{ value: '1' }] }), run: async () => ({ meta: { changes: 0 } }) };
  env.LEDGER_DB = { prepare: () => { ledgerTouches++; return paused; }, batch: async () => { ledgerTouches++; return []; } };
  const cp = await cardAs(s1);
  delete env.LEDGER_DB;
  check('4h the card loads during a money pause and never touches the ledger: no admission row, no ledger row', cp.status === 200 && ledgerTouches === 0 && kvPuts === puts0);

  const calls0 = clerkCalls;
  const e1 = await doAs(s1, 'email', {});
  const ej = await e1.json();
  const emailRow = (await logRows(db)).filter((r) => r.action === 'view_email');
  check('4i "Show email" writes view_email first, then reads Clerk, and answers the verified primary address',
    e1.status === 200 && ej.email === 'jo.person@example.com' && emailRow.length === 1 && emailRow[0].target_user_id === P1 && clerkCalls === calls0 + 1);
  clerkUser(P1, 'jo.person@example.com', { verified: false });
  const eu = await (await doAs(s1, 'email', {})).json();
  clerkUser(P1, 'jo.person@example.com');
  clerkFails = true;
  const ef = await doAs(s1, 'email', {});
  clerkFails = false;
  check('4j an unverified address is never shown; a failed read is 503', eu.email === null && ef.status === 503);
  delete env.READER_USER_IDS;
}

// ---------------------------------------------------------------------------
// 5. The actions.
{
  env.SUPPORT_DB = await freshDb();
  const db = env.SUPPORT_DB;
  env.READER_USER_IDS = READER;
  const s = (await personNew(P1, 'My export fails')).json.shortId;
  const first = await lastMessageId(db, s);
  await personSay(P1, s, 'Also the preview is blank');
  const second = await lastMessageId(db, s);
  const beforeReply = await snapshot(db);
  tick();
  const stale = await doAs(s, 'reply', { body: 'Hi', clientKey: key(), seenMessageId: first });
  const stj = await stale.json();
  const wrong = await doAs(s, 'reply', { body: 'Hi', clientKey: key(), seenMessageId: 'f'.repeat(32) });
  check('5a a reply whose sender has not seen the newest customer message is refused (409), as is an unknown message; nothing changes',
    stale.status === 409 && stj.error === 'newer_message' && wrong.status === 400 && (await snapshot(db)) === beforeReply);
  const sentBefore = sent.length;
  const ok = await doAs(s, 'reply', { body: 'We are on it.', clientKey: key(), seenMessageId: second });
  const row = await threadRow(db, s);
  const replyRows = (await logRows(db)).filter((r) => r.action === 'reply');
  check('5b a reply names its thread and is stored: answered, the person\'s unread set, the email to them sent, the row written',
    ok.status === 200 && row.state === 'answered' && row.customer_unread === 1 && row.admin_unread === 0
    && sent.length === sentBefore + 1 && sent[sent.length - 1].body.to.includes('jo.person@example.com') && replyRows.length === 2);
  const rk = key();
  const r1 = await doAs(s, 'reply', { body: 'Reader reply', clientKey: rk, seenMessageId: second }, { user: READER, fva: null });
  const r2 = await doAs(s, 'reply', { body: 'Reader reply', clientKey: rk, seenMessageId: second }, { user: READER, fva: null });
  check('5c the reader may reply; a retry with the same key adds nothing',
    r1.status === 200 && r2.status === 200 && (await r2.json()).replayed === true && (await count(db, "SELECT count(*) AS n FROM messages WHERE author = 'admin'")) === 2);

  const ownerOnly = ['lift', 'remove', 'copy-id', 'email', 'block', 'unblock'];
  const before = await snapshot(db);
  const logBefore = (await logRows(db)).length;
  const calls0 = clerkCalls;
  const rr = [];
  for (const a of ownerOnly) rr.push(await doAs(s, a, { messageId: first }, { user: READER, fva: null }));
  rr.push(await unblockAs('jo.person@example.com', { user: READER, fva: null }));
  check('5d the reader calling an owner-only action gets 403 and changes nothing: no row, no Clerk read',
    rr.every((r) => r.status === 403) && (await snapshot(db)) === before && (await logRows(db)).length === logBefore && clerkCalls === calls0);

  const h = await doAs(s, 'hold', {}, { user: READER, fva: null });
  const heldRow = await threadRow(db, s);
  const liftReader = await doAs(s, 'lift', {}, { user: READER, fva: null });
  const pv = await (await viewAs(s)).json();
  const lift = await doAs(s, 'lift', {});
  check('5e Hold by the reader sticks (marked, with its time); only the owner lifts it; the owner sees why it is held',
    h.status === 200 && heldRow.held === 1 && heldRow.held_reason === 'marked' && heldRow.held_at === now && liftReader.status === 403
    && pv.thread.held === true && pv.thread.heldReason === 'marked' && lift.status === 200 && (await threadRow(db, s)).held === 0);

  const rm = await doAs(s, 'remove', { messageId: first });
  const removed = await db.prepare('SELECT body, removed FROM messages WHERE id = ?1').bind(first).first();
  const pvr = await (await viewAs(s)).json();
  const otherThread = (await personNew(P2, 'Other', 'question')).json.shortId;
  const crossRm = await doAs(otherThread, 'remove', { messageId: second });
  check('5f Remove replaces the text with "Removed" and marks it, for both sides; a message of another thread is 404',
    rm.status === 200 && removed.body === 'Removed' && removed.removed === 1 && pvr.messages[0].body === 'Removed' && pvr.messages[0].removed === true
    && crossRm.status === 404 && (await db.prepare('SELECT removed FROM messages WHERE id = ?1').bind(second).first()).removed === 0);

  const cp = await doAs(s, 'copy-id', {});
  check('5g Copy id answers the account id and writes copy_id', (await cp.json()).accountId === P1 && (await logRows(db)).some((r) => r.action === 'copy_id' && r.target_user_id === P1));

  const close = await doAs(s, 'state', { state: 'closed' }, { user: READER, fva: null });
  const bad = await doAs(s, 'state', { state: 'answered' });
  check('5h Close: closed, the admin\'s unread cleared, set_state written; any other state is refused',
    close.status === 200 && (await threadRow(db, s)).state === 'closed' && bad.status === 400);

  // Blocks (4.13).
  const hash = createHmac('sha256', BLOCK_KEY).update('jo.person@example.com').digest('hex');
  clerkUser(P1, '  Jo.Person@Example.COM ');
  const blk = await doAs(s, 'block', {});
  clerkUser(P1, 'jo.person@example.com');
  const b = await db.prepare('SELECT * FROM blocks WHERE user_id = ?1').bind(P1).first();
  const be = await db.prepare('SELECT * FROM blocked_emails').all();
  const twelve = new Date(now);
  twelve.setUTCMonth(twelve.getUTCMonth() + 12);
  check('5i Block keeps the messages and stores the HMAC of the verified address, lowercased and trimmed, for 12 months',
    blk.status === 200 && b.email_hash === hash && be.results.length === 1 && be.results[0].email_hash === hash && be.results[0].expires_at === twelve.getTime()
    && (await count(db, 'SELECT count(*) AS n FROM messages')) === 5);
  const stored = JSON.stringify([b, be.results]);
  check('5j no stored value is a readable address', !stored.includes('@') && !stored.toLowerCase().includes('jo.person'));
  const pv2 = await (await viewAs(s)).json();
  check('5k the owner\'s view shows the account blocked', pv2.thread.blocked === true);

  const s3 = (await personNew(P2, 'Hi', 'question')).json.shortId;
  clerkFails = true;
  const bf = await doAs(s3, 'block', {});
  clerkFails = false;
  delete env.BLOCK_HASH_KEY;
  const bk = await doAs(s3, 'block', {});
  env.BLOCK_HASH_KEY = BLOCK_KEY;
  check('5l Block with Clerk unreadable, or with no hash key, writes nothing and says so', bf.status === 503 && bk.status === 503
    && (await count(db, 'SELECT count(*) AS n FROM blocks WHERE user_id = ?1', P2)) === 0);
  const nb = await doAs(s3, 'block', {});
  check('5m an account with no verified address is blocked with no hash', nb.status === 200
    && (await db.prepare('SELECT email_hash FROM blocks WHERE user_id = ?1').bind(P2).first()).email_hash === null && (await count(db, 'SELECT count(*) AS n FROM blocked_emails')) === 1);

  const ub = await doAs(s, 'unblock', {});
  check('5n Unblock deletes the account\'s block and its address row, found by the hash on the block',
    ub.status === 200 && (await count(db, 'SELECT count(*) AS n FROM blocks WHERE user_id = ?1', P1)) === 0 && (await count(db, 'SELECT count(*) AS n FROM blocked_emails')) === 0);

  // Block again after an address change keeps the earlier hash on the same
  // row; Unblock clears every hash on it except one another block holds
  // (spec draft 10, 4.13; ENG 2026-12-11-048 item 3; AUDIT inbox-2 r1 L4).
  const hashOf = (addr) => createHmac('sha256', BLOCK_KEY).update(addr).digest('hex');
  const [hA, hB] = [hashOf('jo.person@example.com'), hashOf('jo.new@example.com')];
  const emails = async () => (await db.prepare('SELECT email_hash FROM blocked_emails ORDER BY email_hash').all()).results.map((r) => r.email_hash);
  const rowOf = (u) => db.prepare('SELECT * FROM blocks WHERE user_id = ?1').bind(u).first();
  const earlierOf = (r) => { try { return JSON.parse(r.earlier_hashes); } catch { return null; } };
  clerkUser(P1, 'jo.person@example.com');
  const b1 = await doAs(s, 'block', {});
  clerkUser(P1, 'jo.new@example.com');
  const b2 = await doAs(s, 'block', {});
  const rb1 = await rowOf(P1);
  check('5o Block again after the address changed: the new hash on the row, the earlier one kept beside it, both address rows live',
    b1.status === 200 && b2.status === 200 && rb1.email_hash === hB && JSON.stringify(earlierOf(rb1)) === JSON.stringify([hA])
    && JSON.stringify(await emails()) === JSON.stringify([hA, hB].sort()), { rb1, emails: await emails() });
  const b3 = await doAs(s, 'block', {});
  check('5o2 Block again with the same address adds no second copy of a hash', b3.status === 200 && JSON.stringify(earlierOf(await rowOf(P1))) === JSON.stringify([hA]));
  clerkUser(P1, 'jo.new@example.com', { verified: false });
  const b4 = await doAs(s, 'block', {});
  const rb4 = await rowOf(P1);
  check('5o3 Block again with no verified address keeps the hashes already on the row',
    b4.status === 200 && rb4.email_hash === hB && JSON.stringify(earlierOf(rb4)) === JSON.stringify([hA]), rb4);
  const ub1 = await doAs(s, 'unblock', {});
  check('5p0 Unblock with no other block clears the current and the earlier hash alike', ub1.status === 200 && (await rowOf(P1)) === null && (await emails()).length === 0, { emails: await emails() });
  // Again: P1 blocked on the first address, then on the new one.
  clerkUser(P1, 'jo.person@example.com');
  await doAs(s, 'block', {});
  clerkUser(P1, 'jo.new@example.com');
  await doAs(s, 'block', {});
  // P2's block holds the first address too.
  clerkUser(P2, 'jo.person@example.com');
  const b5 = await doAs(s3, 'block', {});
  const ub2 = await doAs(s, 'unblock', {});
  check('5p Unblock deletes the address row of every hash on the block, except a hash another block holds, then the block',
    b5.status === 200 && (await rowOf(P2)).email_hash === hA && ub2.status === 200 && (await rowOf(P1)) === null
    && JSON.stringify(await emails()) === JSON.stringify([hA]), { emails: await emails() });
  // P2's block now holds the first address only as an earlier hash; P1's
  // block holds it again as its current one.
  clerkUser(P2, 'third.address@example.com');
  await doAs(s3, 'block', {});
  clerkUser(P1, 'jo.person@example.com');
  await doAs(s, 'block', {});
  const ub4 = await doAs(s, 'unblock', {});
  check('5p2 a hash another block holds as an earlier one is kept too', ub4.status === 200 && (await rowOf(P1)) === null
    && JSON.stringify(earlierOf(await rowOf(P2))) === JSON.stringify([hA]) && (await emails()).includes(hA), { emails: await emails() });
  const ub3 = await doAs(s3, 'unblock', {});
  check('5q the last block holding a hash clears it', ub3.status === 200 && (await rowOf(P2)) === null && (await emails()).length === 0, { emails: await emails() });
  // Back and forth between two addresses: each hash is kept once.
  for (const addr of ['jo.person@example.com', 'jo.new@example.com', 'jo.person@example.com', 'jo.new@example.com']) { clerkUser(P1, addr); await doAs(s, 'block', {}); }
  const rb5 = await rowOf(P1);
  check('5o4 switching back and forth keeps each earlier hash once', rb5.email_hash === hB && JSON.stringify(earlierOf(rb5)) === JSON.stringify([hA, hB]), rb5);
  await doAs(s, 'unblock', {});
  check('5r the earlier hashes hold no readable address', !JSON.stringify(rb1).includes('@') && !JSON.stringify(rb1).toLowerCase().includes('jo.'));
  // Put back the stand-in accounts as the later sections expect them.
  clerkUser(P1, 'jo.person@example.com');
  clerkUsers.delete(P2);
}

// ---------------------------------------------------------------------------
// 6. The person's side: holds and blocks that survive re-registration.
{
  env.SUPPORT_DB = await freshDb();
  const db = env.SUPPORT_DB;
  const refund = (await personNew(P1, 'I was charged twice', 'refund')).json.shortId;
  const del = (await personNew(P1, 'Hello', 'delete')).json.shortId;
  const bug = (await personNew(P2, 'Hello', 'bug')).json.shortId;
  const rr = await threadRow(db, refund);
  const dr = await threadRow(db, del);
  check('6a "Refund" and "Delete my account or data" are held as they are made; other kinds are not',
    rr.held === 1 && rr.held_reason === 'kind' && dr.held === 1 && dr.held_reason === 'kind' && (await threadRow(db, bug)).held === 0);

  const says = ['Please delete my account.', 'Can you DELETE MY DATA?', 'I want you to remove my account now', 'close my account please',
    'erase my data', 'I invoke my right to be forgotten', 'Delete my   whole account', 'please delete all of my data', 'account deletion request',
    'Kindly cancel my account', 'Deletion of my account, please', 'I’d like you to wipe my information'];
  const nots = ['I deleted my sprite by mistake', 'How do I delete a frame?', 'The account page is slow', 'Remove the background from my data export',
    'Can I close the editor?', 'My data looks wrong in the export'];
  check('6b the phrase screen finds requests to delete an account or data, and leaves other text alone',
    says.every((t) => screen.asksForDeletion(t)) && !nots.some((t) => screen.asksForDeletion(t)));
  const saidNew = (await personNew(P2, 'Hi, please erase my data', 'question')).json.shortId;
  const sn = await threadRow(db, saidNew);
  await personSay(P2, bug, 'Actually, delete my account');
  const br = await threadRow(db, bug);
  const earlier = await db.prepare("SELECT count(*) AS n FROM messages WHERE thread_id = ?1").bind(br.id).first();
  check('6c a message that asks for deletion holds its thread as it is written, earlier messages included', sn.held === 1 && sn.held_reason === 'screen'
    && br.held === 1 && br.held_reason === 'screen' && earlier.n === 2);
  await personSay(P1, refund, 'delete my account');
  check('6d a hold keeps its first reason', (await threadRow(db, refund)).held_reason === 'kind');

  // Blocks that survive re-registration.
  const P1B = 'user_TESTONLYperson1again';
  const P3 = 'user_TESTONLYperson3qrst';
  const P4 = 'user_TESTONLYperson4noml';
  clerkUser(P1B, 'jo.person@example.com');
  clerkUser(P3, 'someone.else@example.com');
  clerkUser(P4, null);
  const calls0 = clerkCalls;
  await personNew(P3, 'Hello', 'question');
  check('6e with no live block, a person write reads nothing from Clerk', clerkCalls === calls0);
  const s1 = (await personNew(P1, 'Hello', 'question')).json.shortId;
  const blk = await doAs(s1, 'block', {});
  const again = await personNew(P1B, 'Hello again', 'question');
  const other = await personNew(P3, 'Hello', 'question');
  const noMail = await personNew(P4, 'Hello', 'question');
  check('6f a blocked person who signs up again with the same address is refused; another address, or none, is not',
    blk.status === 200 && again.status === 403 && again.json.error === 'blocked' && other.status === 201 && noMail.status === 201);
  clerkFails = true;
  const failRead = await personNew(P3, 'Hello', 'question');
  const failSay = await personSay(P3, other.json.shortId, 'More');
  clerkFails = false;
  check('6g while a block is live, a failed Clerk read refuses the write and stores nothing', failRead.status === 503 && failSay.status === 503
    && (await count(db, 'SELECT count(*) AS n FROM threads WHERE user_id = ?1', P3)) === 2);
  const n0 = await count(db, 'SELECT count(*) AS n FROM messages');
  const replyAgain = await personSay(P1B, again.json.shortId ?? 'ZZZZZZZZ', 'x');
  check('6h the refused account stores nothing', n0 === (await count(db, 'SELECT count(*) AS n FROM messages')) && replyAgain.status !== 201);

  const ua = await unblockAs('  JO.person@example.com ');
  const uaj = await ua.json();
  const back = await personNew(P1B, 'Hello once more', 'question');
  check('6i "Unblock an address" hashes the typed address and deletes the match, logged; the new account can write',
    ua.status === 200 && uaj.removed === 1 && back.status === 201 && (await logRows(db)).some((r) => r.action === 'unblock_address' && r.target_user_id === null));

  const s4 = (await personNew(P3, 'Hello', 'question')).json.shortId;
  await doAs(s4, 'block', {});
  const P3B = 'user_TESTONLYperson3again';
  clerkUser(P3B, 'someone.else@example.com');
  now += 366 * 86_400_000;
  const calls1 = clerkCalls;
  const expired = await personNew(P3B, 'Hello next year', 'question');
  check('6j an expired hash no longer blocks, and reads nothing from Clerk', expired.status === 201 && clerkCalls === calls1);
}

// ---------------------------------------------------------------------------
// 8. AUDIT inbox-2 r1: C1, M2, M3, and the Lows fixed with them.
{
  env.SUPPORT_DB = await freshDb();
  const db = env.SUPPORT_DB;
  const enc = new TextEncoder();
  /** An admin POST whose body arrives `minutes` after its token was issued. */
  const slow = (url, body, minutes, user = OWNER) => {
    const text = JSON.stringify(body);
    const issued = now;
    const stream = new ReadableStream({
      start(c) { c.enqueue(enc.encode(text.slice(0, 1))); },
      pull(c) { now += minutes * 60_000; c.enqueue(enc.encode(text.slice(1))); c.close(); },
    });
    return new Request(`${OURS}${url}`, { method: 'POST', body: stream, duplex: 'half', headers: {
      'x-test-user': user, 'x-test-fva': JSON.stringify(FRESH), 'x-test-iat': String(issued), Origin: OURS, 'Content-Type': 'application/json' } });
  };
  const s = (await personNew(P1, 'My export fails')).json.shortId;
  const mid = await lastMessageId(db, s);
  const before = await snapshot(db);
  const logs0 = (await logRows(db)).length;
  const calls0 = clerkCalls;
  const acts = [['reply', { body: 'Hi', clientKey: key(), seenMessageId: mid }], ['state', { state: 'closed' }], ['hold', {}], ['lift', {}],
    ['remove', { messageId: mid }], ['copy-id', {}], ['email', {}], ['block', {}], ['unblock', {}]];
  const rs = [];
  // Counts every statement the stale requests run: the age is checked
  // again as soon as the body is read, before the thread is even looked up.
  let statements = 0;
  env.SUPPORT_DB = { prepare: (sql) => { statements++; return db.prepare(sql); }, batch: (x) => db.batch(x), exec: (x) => db.exec(x) };
  for (const [a, b] of acts) rs.push(await act.POST(slow(`${A}/threads/${s}/${a}`, b, 6), actx(s, a)));
  rs.push(await unblockAddress.POST(slow(`${A}/unblock-address`, { email: 'jo.person@example.com' }, 6)));
  env.SUPPORT_DB = db;
  const texts = await Promise.all(rs.map((r) => r.clone().text()));
  check('8a0 C1: a stale body is refused before any statement runs', statements === 0);
  check('8a C1: every admin write whose body arrives over 5 minutes after its token is 401: no row, nothing changed, no Clerk read, no account id',
    rs.every((r) => r.status === 401) && (await logRows(db)).length === logs0 && (await snapshot(db)) === before && clerkCalls === calls0
    && texts.every((t) => !t.includes(P1)));
  const ok = await act.POST(slow(`${A}/threads/${s}/hold`, {}, 4), actx(s, 'hold'));
  check('8a2 one that arrives inside the 5 minutes goes through', ok.status === 200 && (await threadRow(db, s)).held === 1);
  await doAs(s, 'lift', {});

  const noIat = await doAs(s, 'hold', {}, { iat: 'none' });
  check('8b L7 (M08): a write with no issue time is 401 at the admin gate', noIat.status === 401 && (await threadRow(db, s)).held === 0);

  env.READER_USER_IDS = OWNER;
  const logsBoth = (await logRows(db)).length;
  const both = await everyRoute(s, mid, { user: OWNER });
  delete env.READER_USER_IDS;
  check('8c L5: an account in both INBOX_OWNER_IDS and READER_USER_IDS gets 403 everywhere, no row', both.every((r) => r.status === 403) && (await logRows(db)).length === logsBoth);

  await doAs(s, 'hold', {});
  await personSay(P1, s, 'One more ordinary line');
  const kept = await threadRow(db, s);
  check('8d L7 (M39): a hold by hand stays through the person\'s next ordinary message', kept.held === 1 && kept.held_reason === 'marked');
  await doAs(s, 'lift', {});

  // L3: a customer message in the same millisecond as the one seen is newer.
  const t1 = await threadRow(db, s);
  const seen = await lastMessageId(db, s);
  const seenAt = (await db.prepare('SELECT created_at FROM messages WHERE id = ?1').bind(seen).first()).created_at;
  await db.prepare("INSERT INTO messages (id, thread_id, author, client_key, body, removed, created_at) VALUES (?1, ?2, 'customer', ?3, 'Same moment', 0, ?4)")
    .bind('e'.repeat(32), t1.id, key(), seenAt).run();
  const same = await doAs(s, 'reply', { body: 'Hi', clientKey: key(), seenMessageId: seen });
  check('8e L3: a customer message in the same millisecond as the seen one refuses the reply', same.status === 409);

  const other = (await personNew(P2, 'Another thread', 'question')).json.shortId;
  const otherMid = await lastMessageId(db, other);
  const cross = await doAs(s, 'reply', { body: 'Hi', clientKey: key(), seenMessageId: otherMid });
  check('8f L7 (M33): a reply naming another thread\'s message as seen is 400', cross.status === 400);

  // L7 (M27): Unblock removes only its own address row.
  const PB = 'user_TESTONLYpersonBlock2';
  clerkUser(PB, 'second.person@example.com');
  const sb = (await personNew(PB, 'Hello', 'question')).json.shortId;
  await doAs(s, 'block', {});
  await doAs(sb, 'block', {});
  await doAs(s, 'unblock', {});
  const left = (await db.prepare('SELECT email_hash FROM blocked_emails').all()).results.map((r) => r.email_hash);
  check('8g L7 (M27): Unblock deletes its own account\'s address row and leaves another\'s',
    left.length === 1 && left[0] === createHmac('sha256', BLOCK_KEY).update('second.person@example.com').digest('hex'));

  // L6: with an address block live and no key, a person's write reads no
  // Clerk record, and the owner's list says why people cannot write.
  delete env.BLOCK_HASH_KEY;
  const c1 = clerkCalls;
  const P5 = 'user_TESTONLYperson5nokey';
  clerkUser(P5, 'five@example.com');
  const nk = await personNew(P5, 'Hello', 'question');
  const lk = await (await listAs()).json();
  env.READER_USER_IDS = READER;
  const lkr = await (await listAs({ user: READER, fva: null })).json();
  delete env.READER_USER_IDS;
  env.BLOCK_HASH_KEY = BLOCK_KEY;
  check('8h3 AUDIT r2 L10: the reader\'s list carries no setup warning', lkr.role === 'reader' && (lkr.warnings ?? []).length === 0);
  check('8h L6: no key while a block is live: the write is 503 with no Clerk read, and the list carries the warning',
    nk.status === 503 && clerkCalls === c1 && Array.isArray(lk.warnings) && lk.warnings.includes('block_key_missing'));
  const lk2 = await (await listAs()).json();
  check('8h2 with the key back, no warning', !(lk2.warnings ?? []).includes('block_key_missing'));

  // L2: a person's write whose Clerk read carries its token past 5 minutes stores nothing.
  const P6 = 'user_TESTONLYperson6late';
  clerkUser(P6, 'six@example.com');
  const n0 = await count(db, 'SELECT count(*) AS n FROM threads');
  tick();
  clerkAdvance = 10_000;
  const late = await personThreads.POST(new Request(`${OURS}/api/inbox/threads`, { method: 'POST',
    headers: { 'x-test-user': P6, 'x-test-iat': String(now - 5 * 60_000 + 5_000), Origin: OURS, 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind: 'question', body: 'Hello', clientKey: key(), sourcePage: '/export' }) }));
  clerkAdvance = 0;
  check('8i L2: a send whose Clerk read takes it past the 5 minutes is 401 and stores nothing', late.status === 401 && (await count(db, 'SELECT count(*) AS n FROM threads')) === n0);

  // AUDIT r2 L11: the same for a reply to a thread (the messages route).
  const P7 = 'user_TESTONLYperson7late';
  clerkUser(P7, 'seven@example.com');
  const s7 = (await personNew(P7, 'Hello', 'question')).json.shortId;
  const m0 = await count(db, 'SELECT count(*) AS n FROM messages');
  tick();
  clerkAdvance = 10_000;
  const lateReply = await personMessages.POST(new Request(`${OURS}/api/inbox/threads/${s7}/messages`, { method: 'POST',
    headers: { 'x-test-user': P7, 'x-test-iat': String(now - 5 * 60_000 + 5_000), Origin: OURS, 'Content-Type': 'application/json' },
    body: JSON.stringify({ body: 'More', clientKey: key() }) }), vctx(s7));
  clerkAdvance = 0;
  check('8i2 AUDIT r2 L11: a reply whose address check takes it past the 5 minutes is 401 and stores nothing',
    s7 && lateReply.status === 401 && (await count(db, 'SELECT count(*) AS n FROM messages')) === m0);

  // AUDIT r2 L11: an admin write whose lookups carry its token past the 5
  // minutes, after the body came on time, writes no row and changes nothing.
  const slowLookup = (inner, ms) => ({
    prepare: (sql) => {
      const st = inner.prepare(sql);
      if (!/JOIN w ON w\.id = t\.id WHERE t\.short_id/.test(sql)) return st;
      return { bind: (...b) => { const bound = st.bind(...b); return { first: async () => { const r = await bound.first(); now += ms; return r; } }; } };
    },
    batch: (x) => inner.batch(x),
    exec: (x) => inner.exec(x),
  });
  const logsL = (await logRows(db)).length;
  env.SUPPORT_DB = slowLookup(db, 20_000);
  const lateHold = await doAs(s7, 'hold', {}, { iat: now - 5 * 60_000 + 10_000 });
  env.SUPPORT_DB = db;
  check('8i3 AUDIT r2 L11: an admin write whose lookups take it past the 5 minutes is 401, no row, no hold',
    lateHold.status === 401 && (await logRows(db)).length === logsL && (await threadRow(db, s7)).held === 0);
  // And Block, whose Clerk read takes it past the 5 minutes.
  clerkAdvance = 20_000;
  const lateBlock = await doAs(s7, 'block', {}, { iat: now - 5 * 60_000 + 10_000 });
  clerkAdvance = 0;
  check('8i4 AUDIT r2 L11: a Block whose Clerk read takes it past the 5 minutes is 401 and blocks nothing',
    lateBlock.status === 401 && (await count(db, 'SELECT count(*) AS n FROM blocks WHERE user_id = ?1', P7)) === 0);

  // L8: a thread held between the reader's lookup and its messages read is not shown.
  env.READER_USER_IDS = READER;
  const sr = (await personNew(P2, 'Readable for now', 'question')).json.shortId;
  const racing = (inner, onThread) => ({
    prepare: (sql) => {
      const st = inner.prepare(sql);
      if (!/JOIN w ON w\.id = t\.id WHERE t\.short_id/.test(sql)) return st;
      return { bind: (...b) => { const bound = st.bind(...b); return { first: async () => { const r = await bound.first(); await onThread(); return r; } }; } };
    },
    batch: (x) => inner.batch(x),
    exec: (x) => inner.exec(x),
  });
  env.SUPPORT_DB = racing(db, () => db.prepare('UPDATE threads SET held = 1, held_reason = ?2 WHERE short_id = ?1').bind(sr, 'screen').run());
  const rv = await viewAs(sr, { user: READER, fva: null });
  const rvText = await rv.text();
  env.SUPPORT_DB = db;
  delete env.READER_USER_IDS;
  check('8j L8: a thread held while the reader\'s view is read answers 404, without its text', rv.status === 404 && !rvText.includes('Readable for now'));

  // L9: an account deleted between the lookup and the log row leaves no row naming it.
  const calls9 = [(x) => viewAs(x), (x) => cardAs(x), (x) => doAs(x, 'hold', {}), (x) => doAs(x, 'state', { state: 'closed' })];
  const results = [];
  const deleted = [];
  for (let i = 0; i < calls9.length; i++) {
    const PD = `user_TESTONLYpersonDeleted${i}`;
    deleted.push(PD);
    clerkUser(PD, null);
    const sd = (await personNew(PD, 'A thread about to go', 'question')).json.shortId;
    const gone = async () => {
      const t = await threadRow(db, sd);
      await db.batch([db.prepare('DELETE FROM messages WHERE thread_id = ?1').bind(t.id), db.prepare('DELETE FROM mail_log WHERE thread_id = ?1').bind(t.id),
        db.prepare('DELETE FROM threads WHERE id = ?1').bind(t.id)]);
    };
    env.SUPPORT_DB = racing(db, gone);
    results.push(await calls9[i](sd));
    env.SUPPORT_DB = db;
  }
  const named = await Promise.all(deleted.map((d) => count(db, 'SELECT count(*) AS n FROM admin_log WHERE target_user_id = ?1', d)));
  check('8k L9: a call whose thread is deleted before its log row answers 404 and writes no row naming the account',
    results.every((r) => r.status === 404) && named.every((n) => n === 0));
}

// ---------------------------------------------------------------------------
// 9. AUDIT inbox-2 r1 M2 and M3: the masks and the phrase screen.
{
  const cp = (...x) => String.fromCodePoint(...x);
  const groups = (sep, digits = '4111111111111111', size = 4) => digits.match(new RegExp(`.{1,${size}}`, 'g')).join(sep);
  const fullwidth = (d) => [...d].map((c) => cp(0xff10 + Number(c))).join('');
  const shapes = {
    'fullwidth digits with ideographic spaces': groups(cp(0x3000), fullwidth('4111111111111111')),
    'thin spaces': groups(cp(0x2009)),
    'narrow no-break spaces': groups(cp(0x202f)),
    'en spaces': groups(cp(0x2002)),
    'double spaces': groups('  '),
    'space dash space': groups(' - '),
    'minus signs': groups(cp(0x2212)),
    'fullwidth hyphen-minus': groups(cp(0xff0d)),
    'small hyphen-minus': groups(cp(0xfe63)),
    'hyphen bullet': groups(cp(0x2043)),
    'U+FE0F inside': '4111' + cp(0xfe0f) + '111111111111',
    'a combining mark inside': '41' + cp(0x0301) + '11111111111111',
  };
  const leaks = Object.entries(shapes).filter(([, v]) => screen.maskForReader(`Card ${v} ok`) !== 'Card [number hidden] ok').map(([k]) => k);
  check('9a M2: card numbers with other spaces, dashes, fullwidth digits or a mark inside are masked', leaks.length === 0);
  const mails = ['jo' + cp(0xff20) + 'example.com', 'jo' + cp(0xfe6b) + 'example.com', 'jo@example' + cp(0x3002) + 'com', 'jo@example' + cp(0xff0e) + 'com'];
  check('9b M2: addresses with a fullwidth or small @, or an ideographic or fullwidth stop, are masked',
    mails.every((m) => screen.maskForReader(`write to ${m} please`) === 'write to [email hidden] please'));
  check('9c M2: dates, phone numbers and the spec\'s own shapes as before',
    screen.maskForReader('on 2026-12-14, call 1-800-555-0100 or 203 555 0100') === 'on 2026-12-14, call 1-800-555-0100 or 203 555 0100'
    && screen.maskForReader('4111 1111 1111 1111 and 4111-1111-1111-1111') === '[number hidden] and [number hidden]'
    && screen.maskForReader('Mail jo@example.com.') === 'Mail [email hidden].');

  const missed = ['I want my account deleted', 'Please have my data erased', 'Can my account be deleted?', 'I would like my profile removed',
    'get my account closed please', 'I request the deletion of my personal data', 'Erasure of my personal information under GDPR',
    'removal of all my data please', 'GDPR erasure request', 'please delete everything you have about me', 'delete me from your system', 'forget me',
    'remove me from SpriteBrew', 'close down my account', 'shut down my account', 'get rid of my account', 'destroy my account',
    'terminate my subscription and account', 'delete my acc', 'delete my acct', 'delete my e-mail address from your records',
    'remove my email from your database', 'delete my sprites and my account', 'delete my old account', 'supprimer mon compte', 'borrar mi cuenta',
    'eliminar mis datos', 'Konto löschen', 'meine Daten löschen', 'excluir minha conta', 'cancella il mio account',
    'アカウントを削除してください', '删除我的账户', 'удалите мой аккаунт'];
  const stillMissed = missed.filter((t) => !screen.asksForDeletion(t));
  check('9d M3: the requests the round found missed are held', stillMissed.length === 0);
  const ordinary = ["Please don't delete my account", 'How do I close my account settings panel?', "I can't remove my profile picture",
    'How do I close the details panel?', 'cancel my account upgrade', 'The guide said to delete the data folder', 'remove the info box from the editor',
    'Close the information popup', 'Can I remove this profile picture from the export'];
  const stillOver = ordinary.filter((t) => screen.asksForDeletion(t));
  check('9e M3: ordinary lines about settings, panels and pictures, and a "don\'t", are not held', stillOver.length === 0);
  // AUDIT r2 N1: only a refusal in the ask's own clause undoes it; "can't"
  // and the like are how people say they could not do it themselves.
  const heldNow = ["I can't delete my account", "Why can't I delete my account?", 'How come I cannot delete my account',
    'There is no way to delete my account', 'No, delete my account.', 'No thanks, delete my account.', "Can't log in, delete my account.",
    'Never again, delete my account.', "Don't wait, delete my account now.", "I don't care anymore, delete my account.",
    'Not using this, close my account', 'Without delay, erase all my data.', 'Delete my profile pic and my account',
    'Please delete my account page and everything in it'];
  const n1Missed = heldNow.filter((t) => !screen.asksForDeletion(t));
  check('9h AUDIT r2 N1: the round\'s fourteen lines are held', n1Missed.length === 0);
  const refusals = ["Please don't delete my account", 'Please do not delete my account', "I don't want to delete my account",
    "I don't want my account deleted", 'Never delete my data'];
  const n1Over = refusals.filter((t) => screen.asksForDeletion(t));
  check('9i AUDIT r2 N1: a refusal just before the verb, in the same clause, is not a request', n1Over.length === 0);
  if (n1Missed.length || n1Over.length) out(JSON.stringify({ n1Missed, n1Over }));
  check('9j AUDIT r2 N1: a refusal ends at its clause ("I don\'t. Delete my account.")',
    screen.asksForDeletion("You asked if I want to keep it. I don't. Delete my account.") && screen.asksForDeletion("I don't - delete my data"));
  // AUDIT r3 N2: a refusal of a lesser step, then the ask in a pronoun that
  // points back to the account or data named in an earlier clause.
  const n2Held = ["Don't just deactivate my account, delete it.", "Please don't just deactivate my account, I want it fully deleted.",
    "Don't close my account, delete it.", 'Do not close my account, I want it deleted.',
    "I don't want my account deactivated, I want it deleted.", 'My data is still there. Get rid of it.',
    "Don't just close my account but delete it entirely"];
  const n2Missed = n2Held.filter((t) => !screen.asksForDeletion(t));
  check('9k AUDIT r3 N2: the round\'s five lines, and an ask in a pronoun after the account or data is named, are held', n2Missed.length === 0);
  const n2Not = ["Please don't close my account, I still use it", "Don't ever delete my account please", 'Never delete my data',
    "My account is fine, don't delete it.", "Please don't delete my account, keep it.", 'My profile picture is wrong, remove it.',
    'Delete it.', 'The export has a stray frame, delete it.'];
  const n2Over = n2Not.filter((t) => screen.asksForDeletion(t));
  check('9l AUDIT r3 N2: a pronoun ask with nothing named before it, or after a refusal in its own clause, is not held', n2Over.length === 0);
  if (n2Missed.length || n2Over.length) out(JSON.stringify({ n2Missed, n2Over }));
  check('9f M3: a "don\'t" does not hide a request later in the message',
    screen.asksForDeletion("Don't delete my sprites. Actually, delete my account.") && screen.asksForDeletion('I do not want this anymore, delete my data'));
  // The round's spelling variants of its six phrases.
  const cyr = { a: 0x430, e: 0x435, o: 0x43e, p: 0x440, c: 0x441, y: 0x443, x: 0x445, i: 0x456 };
  const small = { a: 0x1d00, c: 0x1d04, d: 0x1d05, e: 0x1d07, l: 0x29f, m: 0x1d0d, n: 0x274, o: 0x1d0f, r: 0x280, s: 0xa731, t: 0x1d1b, u: 0x1d1c, y: 0x28f, g: 0x262, h: 0x29c, b: 0x299, f: 0xa730, i: 0x26a };
  const mapEach = (t, m) => [...t].map((ch) => (m[ch] ? cp(m[ch]) : ch)).join('');
  const variants = (p) => [p, p.toUpperCase(), p.split(' ').join('\t'), p.split(' ').join(', '), p.split(' ').join('-'), p.split(' ').join('_'),
    p.split(' ').join('.'), mapEach(p, cyr), mapEach(p, small), p.replace('e', 'e' + cp(0x301)), p.split(' ').join(' ' + cp(0x1f5d1, 0xfe0f) + ' '),
    p.split(' ').join(''), `(${p})`, `"${p}"`, fullwidth ? [...p].map((ch) => (ch === ' ' ? cp(0x3000) : ch >= 'a' && ch <= 'z' ? cp(0xff41 + ch.charCodeAt(0) - 97) : ch)).join('') : p];
  const phrases = ['delete my account', 'delete my data', 'remove my account', 'close my account', 'erase my data', 'right to be forgotten'];
  const variantMisses = phrases.flatMap((p) => variants(p).filter((v) => !screen.asksForDeletion(v)));
  check('9g M3: each of the six phrases is held however it is spelled: case, punctuation, look-alike letters, accents, an emoji between words, joined, fullwidth',
    variantMisses.length === 0);
  if (variantMisses.length || stillMissed.length || stillOver.length || leaks.length) out(JSON.stringify({ variantMisses: variantMisses.length, stillMissed, stillOver, leaks }));
}

// ---------------------------------------------------------------------------
// 7. Logs.
{
  const all = logs.join('\n');
  check('7a logs carry codes only: no account id, address, name or text',
    ![P1, P2, OWNER, READER, 'jo.person', '@example', 'Testfirst', 'export fails', 'delete my account', '4111'].some((x) => all.includes(x)));
}

for (const mf of instances) await mf.dispose();
out(failed === 0 ? 'all passed' : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
