// scripts/inbox-routes-test.mjs
//
// Offline tests for the support inbox's person routes and notices
// (specs/support-inbox.md draft 8, 4.2, 4.4, 4.5; section 8's "Inputs and
// limits", "Sends" and ownership tests), run against Miniflare's D1 with
// migrations-support/ applied:
//
// 1. Sign-in and origin: signed out is 401; a write must carry one of our
//    origins; a read is refused only with a foreign one; every answer is
//    Cache-Control: no-store.
// 2. Bounds: a bad kind, page, key, an empty or invisible-only body, a body
//    over 4,000 code points, or a request over 32 KB is refused; a body that
//    names another account changes nothing.
// 3. Ownership: account B on account A's thread gets 404 on read, append and
//    mark read, as for no such thread.
// 4. Limits and blocks: 429 with the reason and when, 403 for a block.
// 5. Notices: the email to us and the ping carry the short id and a link,
//    and no text, name, email or account id, however hostile the message;
//    `[dev]` outside production, dev's person email to the test address; a
//    failed or slow send leaves the message stored and a failed row with a
//    short code and no provider text; the person's email only to a verified
//    primary address.
// 6. Logs: codes only.
//
// The sign-in check is replaced by one that reads a made-up account id from a
// test header; fetch is a stand-in that records what would be sent. Run from
// the repo root: `node scripts/inbox-routes-test.mjs`. Writes only its esbuild
// bundles, to local/.inbox-routes-test (gitignored); prints only case names
// and pass or fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { inspect } from 'node:util';
import { Miniflare } from 'miniflare';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.inbox-routes-test');
const authStub = {
  name: 'auth-stub',
  setup(b) {
    b.onResolve({ filter: /^@\/lib\/edgeAuth$/ }, () => ({ path: 'edgeAuth', namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
      contents: `export async function getAuthedUserId(request) {
        const u = request.headers.get('x-test-user');
        const iat = request.headers.get('x-test-iat');
        return u ? { userId: u, sessionId: 'sess_test', issuedAt: iat === null ? Date.now() : iat === 'none' ? undefined : Number(iat) }
          : { error: 'Please sign in to continue.', status: 401, reason: 'missing' };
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
const threads = await bundle('src/app/api/inbox/threads/route.ts', 'threads');
const one = await bundle('src/app/api/inbox/threads/[shortId]/route.ts', 'one');
const messages = await bundle('src/app/api/inbox/threads/[shortId]/messages/route.ts', 'messages');
const readRoute = await bundle('src/app/api/inbox/threads/[shortId]/read/route.ts', 'read');
const unread = await bundle('src/app/api/inbox/unread/route.ts', 'unread');
const lib = await bundle('scripts/inbox-routes-lib.ts', 'lib');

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

// The stand-in network: Resend, Discord and Clerk.
const sent = [];
let resendStatus = 200;
let hang = false;
let clerkUser = null;
let clerkFails = false;
let clerkHang = false;
globalThis.fetch = async (input, init = {}) => {
  const url = String(input);
  if (url.startsWith('https://api.clerk.com/')) {
    if (clerkFails) throw new Error('down');
    if (clerkHang) return new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
    return Response.json(clerkUser ?? {}, { status: clerkUser ? 200 : 404 });
  }
  sent.push({ url, init, body: init.body ? JSON.parse(init.body) : null });
  if (hang) {
    return new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
  }
  if (!url.includes('resend')) return new Response(null, { status: 204 });
  return new Response(JSON.stringify({ message: 'provider text that must never be stored' }), { status: resendStatus });
};

// A plain object, so bindings stay objects (Node's own env turns values into strings).
process.env = { ...process.env };
const env = process.env;
env.APP_ENV = 'production';
env.SUPPORT_RESEND_KEY = 'test-send-key';
env.SUPPORT_DISCORD_WEBHOOK = 'https://discord.test/api/webhooks/1/test';
env.SUPPORT_NOTIFY_TO = 'support@spritebrew.com';
env.CLERK_SECRET_KEY = 'test-clerk-secret';
const OURS = 'https://spritebrew.com';
const A = 'user_TESTONLYaaaa';
const B = 'user_TESTONLYbbbb';
let keyN = 0;
const key = () => `k_route_${String(++keyN).padStart(6, '0')}`;

function req(url, { method = 'GET', user = A, origin = method === 'GET' ? null : OURS, body, raw, headers = {} } = {}) {
  const h = { ...headers };
  if (user) h['x-test-user'] = user;
  if (origin) h.Origin = origin;
  if (body !== undefined) h['Content-Type'] = 'application/json';
  return new Request(`${OURS}${url}`, { method, headers: h, body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined) });
}
const ctx = (shortId) => ({ params: Promise.resolve({ shortId }) });
const post = (body, opts = {}) => threads.POST(req('/api/inbox/threads', { method: 'POST', body, ...opts }));
const newBody = (extra = {}) => ({ kind: 'question', body: 'Hello there', clientKey: key(), sourcePage: '/generate', ...extra });
const noStore = (r) => r.headers.get('Cache-Control') === 'no-store';

let now = Date.UTC(2026, 11, 14, 9);
const realNow = Date.now;
Date.now = () => now;
const tick = (ms = 11_000) => { now += ms; };

// 1. Sign-in and origin.
{
  env.SUPPORT_DB = await freshDb();
  const answers = [];
  const signedOut = await threads.GET(req('/api/inbox/threads', { user: null }));
  answers.push(signedOut);
  check('1a signed out is 401', signedOut.status === 401);
  const noOrigin = await threads.GET(req('/api/inbox/threads'));
  const ours = await threads.GET(req('/api/inbox/threads', { origin: OURS }));
  const foreignRead = await threads.GET(req('/api/inbox/threads', { origin: 'https://evil.example' }));
  answers.push(noOrigin, ours, foreignRead);
  check('1b a read with no origin or ours is answered; a foreign origin is refused', noOrigin.status === 200 && ours.status === 200 && foreignRead.status === 403);
  const noOriginWrite = await post(newBody(), { origin: null });
  const foreignWrite = await post(newBody(), { origin: 'https://spritebrew.com.evil.example' });
  const devOriginWrite = await post(newBody(), { origin: 'https://dev.spritebrew.pages.dev' });
  answers.push(noOriginWrite, foreignWrite, devOriginWrite);
  check('1c a write must carry one of this environment\'s origins', noOriginWrite.status === 403 && foreignWrite.status === 403 && devOriginWrite.status === 403
    && (await env.SUPPORT_DB.prepare('SELECT count(*) AS n FROM threads').first()).n === 0);
  const made = await post(newBody());
  answers.push(made);
  const mj = await made.json();
  check('1d a write from our origin starts a thread', made.status === 201 && /^[2-9A-HJKMNP-Z]{8}$/.test(mj.shortId));
  const saved = env.SUPPORT_DB;
  delete env.SUPPORT_DB;
  const unbound = await threads.GET(req('/api/inbox/threads'));
  env.SUPPORT_DB = saved;
  answers.push(unbound);
  check('1e with the store unbound: 503', unbound.status === 503);
  const unknownEnv = (env.APP_ENV = 'preview', await post(newBody()));
  env.APP_ENV = 'production';
  answers.push(unknownEnv);
  check('1f with no known environment every write is refused', unknownEnv.status === 403);
  check('1g every answer is no-store', answers.every(noStore));
}

// 2. Bounds.
{
  env.SUPPORT_DB = await freshDb();
  tick();
  const bad = [
    await post(newBody({ kind: 'Bug' })),
    await post(newBody({ kind: 'other' })),
    await post(newBody({ sourcePage: '/nope' })),
    await post(newBody({ sourcePage: 'https://evil.example/' })),
    await post(newBody({ clientKey: 'x' })),
    await post(newBody({ clientKey: undefined })),
  ];
  check('2a a bad kind, page or key is refused (400)', bad.every((r) => r.status === 400 && noStore(r)));
  const empty = await post(newBody({ body: '​‮ \n' }));
  const long = await post(newBody({ body: 'x'.repeat(4001) }));
  check('2b an invisible-only body and one over 4,000 code points are refused, by name', empty.status === 400 && (await empty.json()).error === 'empty'
    && long.status === 400 && (await long.json()).error === 'too_long');
  const big = await threads.POST(req('/api/inbox/threads', { method: 'POST', raw: JSON.stringify(newBody({ body: 'y'.repeat(40_000) })), headers: { 'Content-Type': 'application/json' } }));
  const stream = new ReadableStream({ start(c) { for (let i = 0; i < 40; i++) c.enqueue(new TextEncoder().encode('z'.repeat(1024))); c.close(); } });
  const bigNoLength = await threads.POST(new Request(`${OURS}/api/inbox/threads`, { method: 'POST', headers: { 'x-test-user': A, Origin: OURS }, body: stream, duplex: 'half' }));
  const notJson = await threads.POST(req('/api/inbox/threads', { method: 'POST', raw: 'not json' }));
  check('2c a request over 32 KB, declared or streamed, or not JSON, is refused', big.status === 400 && bigNoLength.status === 400 && notJson.status === 400);
  check('2d nothing refused was stored', (await env.SUPPORT_DB.prepare('SELECT count(*) AS n FROM threads').first()).n === 0);
  const sneaky = await post(newBody({ userId: B, user_id: B, kind: null, sourcePage: null }));
  const sj = await sneaky.json();
  const row = await env.SUPPORT_DB.prepare('SELECT user_id, kind, source_page, source_client, app_version FROM threads WHERE short_id = ?1').bind(sj.shortId).first();
  check('2e a body naming another account changes nothing: the session\'s account owns it', sneaky.status === 201 && row.user_id === A && row.kind === null && row.source_page === null);
  tick();
  const ua = await post(newBody(), { headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1' } });
  tick();
  const urow = await env.SUPPORT_DB.prepare('SELECT source_client, app_version FROM threads WHERE short_id = ?1').bind((await ua.json()).shortId).first();
  check('2f the browser family is read from the request, the version from the app', urow.source_client === 'Safari, phone' && /^\d+(\.\d+)+$/.test(urow.app_version));
  tick();
  const html = await post(newBody({ body: '<b>bold</b><script>x()</script>' }));
  const hj = await html.json();
  const got = await (await one.GET(req(`/api/inbox/threads/${hj.shortId}`), ctx(hj.shortId))).json();
  check('2g HTML in a message comes back as the same text', got.messages[0].body === '<b>bold</b><script>x()</script>');
}

// 3. Ownership.
{
  env.SUPPORT_DB = await freshDb();
  tick();
  const a = await (await post(newBody())).json();
  tick();
  const tid = (await env.SUPPORT_DB.prepare('SELECT id FROM threads').first()).id;
  await lib.reply(env.SUPPORT_DB, tid, now);
  const before = JSON.stringify((await env.SUPPORT_DB.prepare('SELECT * FROM threads').all()).results) + JSON.stringify((await env.SUPPORT_DB.prepare('SELECT * FROM messages').all()).results);
  tick();
  const r = await one.GET(req(`/api/inbox/threads/${a.shortId}`, { user: B }), ctx(a.shortId));
  const p = await messages.POST(req(`/api/inbox/threads/${a.shortId}/messages`, { method: 'POST', user: B, body: { body: 'Mine now', clientKey: key() } }), ctx(a.shortId));
  const m = await readRoute.POST(req(`/api/inbox/threads/${a.shortId}/read`, { method: 'POST', user: B, body: { seenUpTo: now } }), ctx(a.shortId));
  const after = JSON.stringify((await env.SUPPORT_DB.prepare('SELECT * FROM threads').all()).results) + JSON.stringify((await env.SUPPORT_DB.prepare('SELECT * FROM messages').all()).results);
  const bl = await (await threads.GET(req('/api/inbox/threads', { user: B }))).json();
  const bu = await (await unread.GET(req('/api/inbox/unread', { user: B }))).json();
  check('3a account B on account A\'s thread: 404 on read, append and mark read; nothing changes; B sees none of it',
    r.status === 404 && p.status === 404 && m.status === 404 && before === after && bl.threads.length === 0 && bu.unread === 0);
  const none = await one.GET(req('/api/inbox/threads/ZZZZZZZZ'), ctx('ZZZZZZZZ'));
  const badId = await one.GET(req('/api/inbox/threads/../x'), ctx('../x'));
  check('3b no such thread, or a malformed id, is the same 404', none.status === 404 && badId.status === 404 && (await none.json()).error === (await r.json()).error);
  const mine = await (await one.GET(req(`/api/inbox/threads/${a.shortId}`), ctx(a.shortId))).json();
  check('3c the person\'s thread answer: their thread and its messages, no ids, no admin', JSON.stringify(Object.keys(mine).sort()) === '["messages","thread"]'
    && !JSON.stringify(mine).includes(tid) && !JSON.stringify(mine).includes('admin_TEST') && mine.messages.length === 2);
  const u1 = await (await unread.GET(req('/api/inbox/unread'))).json();
  const mr = await readRoute.POST(req(`/api/inbox/threads/${a.shortId}/read`, { method: 'POST', body: { seenUpTo: mine.messages[1].createdAt } }), ctx(a.shortId));
  const u2 = await (await unread.GET(req('/api/inbox/unread'))).json();
  const badSeen = await readRoute.POST(req(`/api/inbox/threads/${a.shortId}/read`, { method: 'POST', body: { seenUpTo: 'soon' } }), ctx(a.shortId));
  check('3d the badge counts the reply, and opening the thread up to it clears it', u1.unread === 1 && mr.status === 200 && u2.unread === 0 && badSeen.status === 400);
}

// 4. Limits and blocks.
{
  env.SUPPORT_DB = await freshDb();
  tick();
  const first = await (await post(newBody())).json();
  const fast = await post(newBody());
  const fj = await fast.json();
  check('4a too fast: 429, the reason and when', fast.status === 429 && fj.error === 'too_fast' && fj.retryAt === now + 10_000 && noStore(fast));
  tick(); await post(newBody()); tick(); await post(newBody()); tick();
  const fourth = await post(newBody());
  const f4 = await fourth.json();
  check('4b the fourth new thread in a UTC day: 429 until midnight UTC', fourth.status === 429 && f4.error === 'threads_today' && f4.retryAt === Date.UTC(2026, 11, 15));
  await env.SUPPORT_DB.prepare('INSERT INTO blocks (user_id, created_at) VALUES (?1, ?2)').bind(A, now).run();
  tick();
  const blocked = await messages.POST(req(`/api/inbox/threads/${first.shortId}/messages`, { method: 'POST', body: { body: 'Hi', clientKey: key() } }), ctx(first.shortId));
  const stillRead = await one.GET(req(`/api/inbox/threads/${first.shortId}`), ctx(first.shortId));
  check('4c a blocked account: 403 on a write, its threads still readable', blocked.status === 403 && (await blocked.json()).error === 'blocked' && stillRead.status === 200);
}

// 5. Notices.
{
  env.SUPPORT_DB = await freshDb();
  sent.length = 0;
  tick();
  const hostile = 'Call me at jane.doe@example.com <img src=x onerror=alert(1)> {{token}} ‮evil';
  const made = await (await post(newBody({ body: hostile, kind: 'bug' }))).json();
  const email = sent.find((s) => s.url === 'https://api.resend.com/emails');
  const ping = sent.find((s) => s.url.startsWith('https://discord.test/'));
  const everything = JSON.stringify(sent.map((s) => s.body));
  check('5a a new thread sends the email to us and the ping', sent.length === 2 && email && ping);
  check('5b the email: our inbox sender, support@ as "to", a fixed subject with the short id and kind, a link',
    email.body.from === 'SpriteBrew Inbox <inbox@mail.spritebrew.com>' && email.body.to === 'support@spritebrew.com'
    && email.body.subject === `New message waiting: IN ${made.shortId} (Bug)` && email.body.text.includes(`https://spritebrew.com/admin/inbox?t=${made.shortId}`)
    && email.init.headers.Authorization === 'Bearer test-send-key');
  check('5c the ping: the short id only, no mentions', ping.body.content === `New SpriteBrew support message: IN ${made.shortId}` && JSON.stringify(ping.body.allowed_mentions) === '{"parse":[]}');
  check('5d no customer text, address or account id in any notice', !everything.includes('jane') && !everything.includes('img') && !everything.includes('token')
    && !everything.includes('evil') && !everything.includes(A) && !everything.includes('Hello'));
  const rows = (await env.SUPPORT_DB.prepare('SELECT state, code FROM mail_log').all()).results;
  check('5e both rows sent, code ok', rows.length === 2 && rows.every((r) => r.state === 'sent' && r.code === 'ok'));

  // A failed send and a slow one.
  env.SUPPORT_DB = await freshDb();
  resendStatus = 500;
  tick();
  const f = await post(newBody());
  resendStatus = 200;
  const fr = (await env.SUPPORT_DB.prepare("SELECT state, code FROM mail_log WHERE channel = 'to_support'").first());
  const allText = JSON.stringify((await env.SUPPORT_DB.prepare('SELECT * FROM mail_log').all()).results);
  check('5f a failed email leaves the message stored and visible, a failed row with a short code and no provider text',
    f.status === 201 && fr.state === 'failed' && fr.code === 'http_500' && !allText.includes('provider') && (await env.SUPPORT_DB.prepare('SELECT count(*) AS n FROM messages').first()).n === 1);
  env.SUPPORT_DB = await freshDb();
  hang = true;
  tick();
  const t0 = realNow();
  const slow = await post(newBody());
  const took = realNow() - t0;
  hang = false;
  const sr = (await env.SUPPORT_DB.prepare('SELECT state, code FROM mail_log').all()).results;
  check('5g a send that hangs is cut at 3 seconds; the message answers 201 and the rows say timeout',
    slow.status === 201 && took >= 2900 && took < 6000 && sr.length === 2 && sr.every((r) => r.state === 'failed' && r.code === 'timeout'));
  delete env.SUPPORT_DISCORD_WEBHOOK;
  env.SUPPORT_DB = await freshDb();
  tick();
  await post(newBody());
  const nr = await env.SUPPORT_DB.prepare("SELECT state, code FROM mail_log WHERE channel = 'discord'").first();
  env.SUPPORT_DISCORD_WEBHOOK = 'https://discord.test/api/webhooks/1/test';
  check('5h with no webhook set, the ping fails with code no_config and the message still stands', nr.state === 'failed' && nr.code === 'no_config');

  // The person's email (sent on an admin reply; its route is 4.3's).
  env.SUPPORT_DB = await freshDb();
  sent.length = 0;
  tick();
  const p = await (await post(newBody())).json();
  sent.length = 0;
  const tid = (await env.SUPPORT_DB.prepare('SELECT id FROM threads').first()).id;
  clerkUser = { primary_email_address_id: 'e1', email_addresses: [{ id: 'e0', email_address: 'old@example.com', verification: { status: 'verified' } }, { id: 'e1', email_address: 'person@example.com', verification: { status: 'verified' } }] };
  tick();
  await lib.replyAndNotify(env.SUPPORT_DB, tid, now);
  const pe = sent.find((s) => s.url === 'https://api.resend.com/emails');
  check('5i the person\'s email: to their verified primary address, our support sender, reply-to support@, a fixed subject and a link',
    pe && pe.body.to === 'person@example.com' && pe.body.from === 'SpriteBrew Support <support@mail.spritebrew.com>' && pe.body.reply_to === 'support@spritebrew.com'
    && pe.body.subject === `You have a reply from SpriteBrew support (IN ${p.shortId})` && pe.body.text.includes(`https://spritebrew.com/messages?t=${p.shortId}`)
    && pe.body.text.includes('Please answer in SpriteBrew.') && !JSON.stringify(pe.body).includes('Our reply'));
  await readRoute.POST(req(`/api/inbox/threads/${p.shortId}/read`, { method: 'POST', body: { seenUpTo: now } }), ctx(p.shortId));
  clerkUser = { primary_email_address_id: 'e1', email_addresses: [{ id: 'e1', email_address: 'person@example.com', verification: { status: 'unverified' } }] };
  sent.length = 0;
  tick();
  await lib.replyAndNotify(env.SUPPORT_DB, tid, now);
  const nv = await env.SUPPORT_DB.prepare("SELECT state, code FROM mail_log WHERE channel = 'to_customer' ORDER BY created_at DESC").first();
  check('5j an unverified primary address gets nothing: code no_address', sent.length === 0 && nv.state === 'failed' && nv.code === 'no_address');
  await readRoute.POST(req(`/api/inbox/threads/${p.shortId}/read`, { method: 'POST', body: { seenUpTo: now } }), ctx(p.shortId));
  clerkFails = true;
  tick();
  await lib.replyAndNotify(env.SUPPORT_DB, tid, now);
  clerkFails = false;
  const lf = await env.SUPPORT_DB.prepare("SELECT code FROM mail_log WHERE channel = 'to_customer' ORDER BY created_at DESC").first();
  check('5k a failed Clerk read sends nothing: code lookup_failed', lf.code === 'lookup_failed');

  // Dev.
  env.APP_ENV = 'dev';
  env.SUPPORT_NOTIFY_TO = 'inbox-test@example.com';
  env.SUPPORT_DB = await freshDb();
  sent.length = 0;
  tick();
  const d = await (await post(newBody(), { origin: 'https://dev.spritebrew.pages.dev' })).json();
  const dtid = (await env.SUPPORT_DB.prepare('SELECT id FROM threads').first()).id;
  clerkUser = { primary_email_address_id: 'e1', email_addresses: [{ id: 'e1', email_address: 'person@example.com', verification: { status: 'verified' } }] };
  tick();
  await lib.replyAndNotify(env.SUPPORT_DB, dtid, now);
  const emails = sent.filter((s) => s.url === 'https://api.resend.com/emails').map((s) => s.body);
  const dping = sent.find((s) => s.url.startsWith('https://discord.test/')).body;
  check('5l dev: [dev] in front, links to the dev site, and every email to the test address, never a real one',
    emails.length === 2 && emails.every((e) => e.to === 'inbox-test@example.com' && e.subject.startsWith('[dev] ') && e.text.includes('https://dev.spritebrew.pages.dev/'))
    && dping.content.startsWith('[dev] ') && !JSON.stringify(sent).includes('person@example.com') && d.shortId);
  env.APP_ENV = 'production';
  env.SUPPORT_NOTIFY_TO = 'support@spritebrew.com';
}

// 7. Round 1's findings (AUDIT audit/inbox-1-r1.md).
{
  env.SUPPORT_DB = await freshDb();
  tick();
  const p = await (await post(newBody())).json();
  const tid = (await env.SUPPORT_DB.prepare('SELECT id FROM threads').first()).id;
  clerkHang = true;
  tick();
  const t0 = realNow();
  // Bounded here so a wrong build fails this case instead of hanging the test.
  await Promise.race([lib.replyAndNotify(env.SUPPORT_DB, tid, now), new Promise((r) => setTimeout(r, 8000))]);
  const took = realNow() - t0;
  clerkHang = false;
  const row = await env.SUPPORT_DB.prepare("SELECT state, code FROM mail_log WHERE channel = 'to_customer'").first();
  check('7a r1 M1: a silent Clerk is inside the one 3-second limit: the row is failed, lookup_timeout', took >= 2900 && took < 4500 && row.state === 'failed' && row.code === 'lookup_timeout');
  void p;

  // L3: in dev, never the production mailbox, whatever the setting says.
  env.APP_ENV = 'dev';
  env.SUPPORT_NOTIFY_TO = 'support@spritebrew.com';
  env.SUPPORT_DB = await freshDb();
  sent.length = 0;
  tick();
  await post(newBody(), { origin: 'https://dev.spritebrew.pages.dev' });
  const dv = await env.SUPPORT_DB.prepare("SELECT state, code FROM mail_log WHERE channel = 'to_support'").first();
  check('7b r1 L3: dev with the production mailbox set sends no email: no_config', !sent.some((x) => x.url.includes('resend')) && dv.state === 'failed' && dv.code === 'no_config');
  const forms = [];
  for (const to of ['SpriteBrew <support@spritebrew.com>', 'inbox-test@example.com, Support@SpriteBrew.com']) {
    env.SUPPORT_NOTIFY_TO = to;
    env.SUPPORT_DB = await freshDb();
    sent.length = 0;
    tick();
    await post(newBody(), { origin: 'https://dev.spritebrew.pages.dev' });
    const r = await env.SUPPORT_DB.prepare("SELECT code FROM mail_log WHERE channel = 'to_support'").first();
    forms.push(!sent.some((x) => x.url.includes('resend')) && r.code === 'no_config');
  }
  check('7b2 r2 L3: dev refuses the production mailbox inside a name or a list too', forms.every(Boolean));
  env.APP_ENV = 'production';

  // L11: mark read is a write: no Origin, no answer.
  env.SUPPORT_DB = await freshDb();
  tick();
  const q = await (await post(newBody())).json();
  const noOrigin = await readRoute.POST(req(`/api/inbox/threads/${q.shortId}/read`, { method: 'POST', origin: null, body: { seenUpTo: now } }), ctx(q.shortId));
  check('7c r1 L11: mark read with no Origin is refused like any write', noOrigin.status === 403);

  // L11 and L2: after the hour's cap, the summary line, told by one send only.
  env.SUPPORT_DB = await freshDb();
  const db = env.SUPPORT_DB;
  const H = now + 2 * 3600_000;
  for (let i = 0; i < 32; i++) {
    const r = await lib.createThread(db, { userId: `user_TESTONLYsum${String(i).padStart(3, '0')}`, kind: null, body: 'Cap', clientKey: `k_sum_${i}_xxxx`, sourcePage: null, sourceClient: 'x', appVersion: 'v', now: H + i * 1000 });
    for (const n of r.notices) await lib.markNotice(db, n.id, true, 'ok');
  }
  const later = await Promise.all([0, 1, 2].map((i) => lib.createThread(db, { userId: `user_TESTONLYlate${i}`, kind: null, body: 'Late', clientKey: `k_late_${i}_xxxx`, sourcePage: null, sourceClient: 'x', appVersion: 'v', now: H + 3700_000 })));
  sent.length = 0;
  const settings = { env: 'production', origin: OURS, resendKey: 'test-send-key', discordWebhook: 'https://discord.test/api/webhooks/1/test', notifyTo: 'support@spritebrew.com' };
  await Promise.all(later.map((r) => lib.sendNotices(db, r.notices, settings, { fetch: globalThis.fetch, lookupEmail: async () => ({ ok: true, email: null }) })));
  const emailsWithLine = sent.filter((x) => x.url.includes('resend') && x.body.text.includes('2 more threads waited.')).length;
  const pingsWithLine = sent.filter((x) => x.url.includes('discord') && x.body.content.includes('2 more threads waited.')).length;
  check('7d r1 L11, L2: after the cap the next email and ping say "2 more threads waited.", once each', emailsWithLine === 1 && pingsWithLine === 1);

  // r2 N1: the send that carries the summary fails: the next one still tells it.
  {
    const dbn = await freshDb();
    const Hn = now + 9 * 3600_000;
    for (let i = 0; i < 32; i++) {
      const r = await lib.createThread(dbn, { userId: `user_TESTONLYn1${String(i).padStart(3, '0')}`, kind: null, body: 'Cap', clientKey: `k_n1_${i}_xxxx`, sourcePage: null, sourceClient: 'x', appVersion: 'v', now: Hn + i * 1000 });
      for (const n of r.notices) await lib.markNotice(dbn, n.id, true, 'ok');
    }
    const first = await lib.createThread(dbn, { userId: 'user_TESTONLYn1a', kind: null, body: 'Late', clientKey: 'k_n1_first_x', sourcePage: null, sourceClient: 'x', appVersion: 'v', now: Hn + 3700_000 });
    resendStatus = 500;
    sent.length = 0;
    await lib.sendNotices(dbn, first.notices.filter((n) => n.channel === 'to_support'), settings, { fetch: globalThis.fetch, lookupEmail: async () => ({ ok: true, email: null }) });
    resendStatus = 200;
    const failedHadLine = sent.some((x) => x.url.includes('resend') && x.body.text.includes('2 more threads waited.'));
    const next = await lib.createThread(dbn, { userId: 'user_TESTONLYn1b', kind: null, body: 'Late', clientKey: 'k_n1_next_xx', sourcePage: null, sourceClient: 'x', appVersion: 'v', now: Hn + 3710_000 });
    sent.length = 0;
    await lib.sendNotices(dbn, next.notices.filter((n) => n.channel === 'to_support'), settings, { fetch: globalThis.fetch, lookupEmail: async () => ({ ok: true, email: null }) });
    const nextHasLine = sent.some((x) => x.url.includes('resend') && x.body.text.includes('2 more threads waited.'));
    check('7h r2 N1: when the send carrying the summary fails, the next send still tells it', failedHadLine && nextHasLine);
  }

  // L11: a short id that is not one never reaches a notice.
  sent.length = 0;
  await lib.sendNotices(db, [{ id: 'nope', channel: 'to_support', threadId: 'x', shortId: 'BAD<ID>', kind: null, userId: A }], settings, { fetch: globalThis.fetch, lookupEmail: async () => ({ ok: false }) });
  check('7e r1 L11: a malformed short id sends nothing', sent.length === 0);

  // L10: the email's HTML body is escaped.
  const b = lib.emailBody(['a & <b> "c" \'d\'']);
  check('7f r1 L10: the email body is escaped', b.html === '<p>a &amp; &lt;b&gt; &quot;c&quot; &#39;d&#39;</p>' && b.text === 'a & <b> "c" \'d\'\n');

  // L11: a store error is logged by code, never its text.
  const before = logs.length;
  env.SUPPORT_DB = { prepare() { throw new Error('SECRET_STORE_TEXT user_TESTONLYleak'); }, batch() { throw new Error('SECRET_STORE_TEXT'); } };
  tick();
  const answers = [
    await threads.GET(req('/api/inbox/threads')),
    await post(newBody()),
    await one.GET(req('/api/inbox/threads/7K2Q9XMA'), ctx('7K2Q9XMA')),
    await messages.POST(req('/api/inbox/threads/7K2Q9XMA/messages', { method: 'POST', body: { body: 'Hi', clientKey: key() } }), ctx('7K2Q9XMA')),
    await readRoute.POST(req('/api/inbox/threads/7K2Q9XMA/read', { method: 'POST', body: { seenUpTo: now } }), ctx('7K2Q9XMA')),
    await unread.GET(req('/api/inbox/unread')),
  ];
  const newLogs = logs.slice(before).join('\n');
  check('7g r1 L11: a store error on every route answers 503 and logs its code only', answers.every((r) => r.status === 503)
    && (newLogs.match(/"code":"store_error"/g) ?? []).length === 6 && !newLogs.includes('SECRET') && !newLogs.includes('leak'));
}

// 8. PR 2: the 5-minute token rule on every write (spec 4.5, 4.11).
{
  env.SUPPORT_DB = await freshDb();
  tick();
  const fresh = await (await post(newBody(), { headers: { 'x-test-iat': String(now - 5 * 60_000) } })).json();
  tick();
  const old = await post(newBody(), { headers: { 'x-test-iat': String(now - 5 * 60_000 - 1) } });
  const none = await post(newBody(), { headers: { 'x-test-iat': 'none' } });
  const oldReply = await messages.POST(req(`/api/inbox/threads/${fresh.shortId}/messages`, { method: 'POST', body: { body: 'Hi', clientKey: key() }, headers: { 'x-test-iat': String(now - 6 * 60_000) } }), ctx(fresh.shortId));
  const oldMark = await readRoute.POST(req(`/api/inbox/threads/${fresh.shortId}/read`, { method: 'POST', body: { seenUpTo: now }, headers: { 'x-test-iat': String(now - 6 * 60_000) } }), ctx(fresh.shortId));
  const oldRead = await one.GET(req(`/api/inbox/threads/${fresh.shortId}`, { headers: { 'x-test-iat': String(now - 60 * 60_000) } }), ctx(fresh.shortId));
  check('8a PR 2: a write whose token is over 5 minutes old, or has no issue time, is 401 and stores nothing; exactly 5 minutes passes; a read is not touched',
    fresh.shortId && old.status === 401 && none.status === 401 && oldReply.status === 401 && oldMark.status === 401 && oldRead.status === 200
    && (await env.SUPPORT_DB.prepare('SELECT count(*) AS n FROM threads').first()).n === 1 && (await env.SUPPORT_DB.prepare('SELECT count(*) AS n FROM messages').first()).n === 1);
}

// 8b. PR 2 (spec 4.11 step 2, section 8): a send whose body is held open
// past 5 minutes stores nothing; the age is checked again once it is read.
{
  env.SUPPORT_DB = await freshDb();
  tick();
  const issued = now;
  const slow = (minutes) => {
    const text = JSON.stringify(newBody());
    const stream = new ReadableStream({
      start(c) { c.enqueue(new TextEncoder().encode(text.slice(0, 5))); },
      pull(c) { now += minutes * 60_000; c.enqueue(new TextEncoder().encode(text.slice(5))); c.close(); },
    });
    return new Request(`${OURS}/api/inbox/threads`, { method: 'POST', body: stream, duplex: 'half',
      headers: { 'x-test-user': A, 'x-test-iat': String(issued), Origin: OURS, 'Content-Type': 'application/json' } });
  };
  const held = await threads.POST(slow(6));
  now = issued + 60_000;
  const quick = await threads.POST(slow(1));
  check('8b a send whose body is held open past 5 minutes is 401 and stores nothing; one read in time is stored',
    held.status === 401 && quick.status === 201 && (await env.SUPPORT_DB.prepare('SELECT count(*) AS n FROM threads').first()).n === 1);
}

// 8c. AUDIT inbox-2 r1 L1: mark-read checks the token's age again once its
// body is read, like every other write.
{
  env.SUPPORT_DB = await freshDb();
  tick();
  const made = await (await post(newBody())).json();
  tick();
  await lib.reply(env.SUPPORT_DB, (await env.SUPPORT_DB.prepare('SELECT id FROM threads WHERE short_id = ?1').bind(made.shortId).first()).id, now);
  const seenUpTo = (await env.SUPPORT_DB.prepare("SELECT max(created_at) AS t FROM messages").first()).t;
  const issued = now;
  const text = JSON.stringify({ seenUpTo });
  const stream = new ReadableStream({
    start(c) { c.enqueue(new TextEncoder().encode(text.slice(0, 1))); },
    pull(c) { now += 6 * 60_000; c.enqueue(new TextEncoder().encode(text.slice(1))); c.close(); },
  });
  const r = await readRoute.POST(new Request(`${OURS}/api/inbox/threads/${made.shortId}/read`, { method: 'POST', body: stream, duplex: 'half',
    headers: { 'x-test-user': A, 'x-test-iat': String(issued), Origin: OURS, 'Content-Type': 'application/json' } }), ctx(made.shortId));
  const row = await env.SUPPORT_DB.prepare('SELECT customer_unread FROM threads WHERE short_id = ?1').bind(made.shortId).first();
  check('8c a mark-read whose body arrives past 5 minutes is 401 and clears nothing', r.status === 401 && row.customer_unread === 1);
}

// 6. Logs.
{
  const joined = logs.join('\n');
  check('6a the routes log codes only: no account id, text, address or key', logs.length > 0 && !joined.includes('TESTONLY') && !joined.includes('Hello')
    && !joined.includes('@example.com') && !joined.includes('test-send-key') && logs.filter((l) => l.includes('"source":"inbox"')).every((l) => /"code":"[a-z_]+"/.test(l)));
}

for (const mf of instances) await mf.dispose();
Date.now = realNow;
out(failed === 0 ? 'all passed' : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
