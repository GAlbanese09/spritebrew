// scripts/wait-until-test.mjs
//
// Offline tests for wait-until 001 (Second 011, 014): each release 1 money
// route's whole pipeline is registered with the request's waitUntil and still
// awaited, so the answer is the same promise's result. The five handlers:
// POST /api/generate, POST /api/stripe/webhook, POST /api/account/daily-reward,
// POST /api/account/email-list and GET /api/token-balance (an opening). Run from
// the repo root: `node scripts/wait-until-test.mjs`.
//
// Memory tests cannot show Cloudflare's cancellation (Second 011). Nothing here
// disconnects a client or ends an invocation: these cases show the
// registration, its promise and the unchanged answers and writes. The dev test
// (wait-until 003) is where the grace after a disconnect is measured.
//
// Built the way replay-first-test.mjs builds a route: LEDGER_DB and EVENTS_DB
// are real SQLite databases (node:sqlite, in memory) from the consumer repo's
// migrations; KV, R2 and the queue are in-memory stubs. The request context is
// installed as next-on-pages 1.13.16 installs it: an AsyncLocalStorage store
// { env, ctx, cf } behind a Proxy on Symbol.for('__cloudflare-request-context__')
// whose get throws when there is no store. Each case runs once with a context
// and once without, and the two must answer and write the same.
//
// Mutations: WAIT_UNTIL_MUTATION=after_await, run_twice or separate_promise
// rewrites src/lib/continuation.ts inside the bundle only (never on disk); each
// must make this run fail. The harness writes only its bundle, to
// local/.wait-until-test (gitignored), and prints only case names and pass or
// fail.

import { build } from 'esbuild';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHmac, webcrypto } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

process.removeAllListeners('warning');
const { DatabaseSync } = await import('node:sqlite');

const subtle = webcrypto.subtle;
process.env.STRIPE_SECRET_KEY = 'sk_test_placeholder_not_a_secret';
const ROOT = process.cwd();
const MUTATION = process.env.WAIT_UNTIL_MUTATION ?? '';
const OUT = path.join(ROOT, 'local', '.wait-until-test', MUTATION || 'real');
const CONSUMER = process.env.S0_CONSUMER_DIR ?? path.join(ROOT, '..', 'spritebrew-rd-consumer');
const WHSEC = 'whsec_placeholder_not_a_secret';
const MIGRATIONS = [
  path.join(CONSUMER, 'migrations-ledger', '0001_control.sql'),
  path.join(CONSUMER, 'migrations-ledger', '0002_stripe_refusals.sql'),
];
const EVENTS_MIGRATION = path.join(CONSUMER, 'migrations', '0001_events.sql');
for (const f of [...MIGRATIONS, EVENTS_MIGRATION]) {
  if (!existsSync(f)) { console.log(`[wait-until-test] missing ${f}: check out the consumer's n1-s0 branch`); process.exit(1); }
}

// Each mutation: the exact text it replaces in src/lib/continuation.ts, and its replacement.
const REGISTER = '      ctx.waitUntil(pipeline.then(noop, noop));\n';
const MUTATIONS = {
  // Registered only after the pipeline settles (caught by 1).
  after_await: [REGISTER, '      void pipeline.then(noop, noop).then(() => ctx.waitUntil(Promise.resolve()));\n'],
  // A second execution registered beside the answered one (caught by 6).
  run_twice: [REGISTER, '      ctx.waitUntil(run().then(noop, noop));\n'],
  // A separate promise registered in place of the pipeline (caught by 2).
  separate_promise: [REGISTER, '      ctx.waitUntil(Promise.resolve());\n'],
};
if (MUTATION && !MUTATIONS[MUTATION]) { console.log(`[wait-until-test] unknown mutation ${MUTATION}`); process.exit(2); }

// ── Session token (in memory only) ──

const pair = await subtle.generateKey(
  { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
  true, ['sign', 'verify']
);
const spki = Buffer.from(await subtle.exportKey('spki', pair.publicKey)).toString('base64');
const PEM = `-----BEGIN PUBLIC KEY-----\n${spki.match(/.{1,64}/g).join('\n')}\n-----END PUBLIC KEY-----`;
const b64u = (buf) => Buffer.from(buf).toString('base64url');
const enc = (obj) => b64u(Buffer.from(JSON.stringify(obj)));
async function tokenFor(sub) {
  const now = Math.floor(Date.now() / 1000);
  const input = `${enc({ alg: 'RS256', typ: 'JWT', kid: 'test_kid' })}.${enc({
    iss: 'https://needed-blowfish-74.clerk.accounts.dev', sub, sid: 'sess_test',
    azp: 'https://dev.spritebrew.pages.dev', iat: now - 10, nbf: now - 10, exp: now + 300,
  })}`;
  return `${input}.${b64u(await subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, Buffer.from(input)))}`;
}

// ── D1 over node:sqlite, KV, R2 and queue stubs, all on one timeline ──

// Every KV get and put, every D1 statement, every send, in order. Request ids
// and tx key timestamps are normalized so two runs of one case compare.
let timeline = [];
const norm = (s) => s
  .replace(/gen:user_[A-Za-z0-9]+:\d+:[a-z0-9]+/g, 'gen:<request>')
  .replace(/(token_tx:[^:\s]+):\d+:[a-z0-9]+/g, '$1:<ts>');
const sqlText = (sql) => sql.replace(/\s+/g, ' ').trim();
function d1(db, label) {
  return {
    prepare(sql) {
      const kind = sqlText(sql);
      const make = (args) => ({
        run: async () => { timeline.push(`${label} run ${kind}`); const r = db.prepare(sql).run(...args); return { meta: { changes: Number(r.changes) } }; },
        first: async () => { timeline.push(`${label} first ${kind}`); const row = db.prepare(sql).get(...args); return row ? { ...row } : null; },
        all: async () => { timeline.push(`${label} all ${kind}`); return { results: db.prepare(sql).all(...args).map((r) => ({ ...r })) }; },
      });
      const stmt = make([]);
      stmt.bind = (...a) => make(a);
      return stmt;
    },
  };
}
let ledger, events, kvMap, logs, warns;
function kvStub() {
  return {
    get: async (k) => { timeline.push(norm(`kv.get ${k}`)); return kvMap.has(k) ? kvMap.get(k) : null; },
    getWithMetadata: async (k) => ({ value: kvMap.get(k) ?? null, metadata: null }),
    put: async (k, v) => { timeline.push(norm(`kv.put ${k}`)); kvMap.set(k, v); },
    delete: async (k) => { timeline.push(norm(`kv.delete ${k}`)); kvMap.delete(k); },
    list: async ({ prefix } = {}) => ({ keys: [...kvMap.keys()].filter((k) => k.startsWith(prefix ?? '')).map((name) => ({ name })), list_complete: true }),
  };
}
// A failing store: every property read of the binding throws, as a broken binding would.
const brokenKv = () => new Proxy({}, { get() { throw new Error('stub: KV binding failed'); } });
function reset({ kv = 'ok' } = {}) {
  ledger = new DatabaseSync(':memory:');
  for (const f of MIGRATIONS) ledger.exec(readFileSync(f, 'utf8'));
  events = new DatabaseSync(':memory:');
  events.exec(readFileSync(EVENTS_MIGRATION, 'utf8'));
  kvMap = new Map(); timeline = []; logs = []; warns = [];
  process.env = { ...process.env };
  delete process.env.ADMIN_USER_IDS;
  Object.assign(process.env, {
    APP_ENV: 'dev', CLERK_JWT_KEY: PEM, CLERK_JWT_KID: 'test_kid', QUEUE_KICKOFF_ENABLED: 'true',
    STRIPE_SECRET_KEY: 'sk_test_placeholder_not_a_secret', STRIPE_WEBHOOK_SECRET: WHSEC,
    RESEND_API_KEY: 'placeholder', RESEND_AUDIENCE_ID: 'placeholder', CLERK_SECRET_KEY: 'placeholder',
    LEDGER_DB: d1(ledger, 'ledger'), EVENTS_DB: d1(events, 'events'),
    SPRITEBREW_KV: kv === 'broken' ? brokenKv() : kvStub(),
    GALLERY_BUCKET: { get: async () => null, head: async () => null, put: async (k) => { timeline.push(`r2.put ${k}`); return {}; }, delete: async () => {} },
    RD_QUEUE: { send: async () => { timeline.push('queue.send'); } },
  });
}
const setPause = (value) => ledger.prepare(
  "UPDATE control SET value = ?, updated_at_ms = ?, updated_by = 'test' WHERE key = 'money_pause'").run(value, Date.now());

// Clerk answers a test address; Resend accepts the contact. No real service is called.
globalThis.fetch = async (url) => {
  const u = String(url);
  if (u.startsWith('https://api.clerk.com/v1/users/')) {
    return Response.json({ primary_email_address_id: 'idn_test', email_addresses: [{ id: 'idn_test', email_address: 'wait-until-test@example.invalid' }] });
  }
  if (u.startsWith('https://api.resend.com/')) return Response.json({ object: 'contact', id: 'contact_test' });
  return new Response('{}', { status: 503 });
};

const unhandled = [];
process.on('unhandledRejection', (err) => { unhandled.push(err); });
console.warn = (...a) => { warns.push(a.map(String).join(' ')); };
console.error = (...a) => { logs.push(a.map(String).join(' ')); };
console.log = ((orig) => (...a) => {
  if (typeof a[0] === 'string' && a[0].startsWith('[wait-until-test]')) orig(...a.map((x) => typeof x === 'string' ? x.replace('[wait-until-test] ', '') : x));
  else logs.push(a.map(String).join(' '));
})(console.log);
const say = (...a) => console.log('[wait-until-test]', ...a);
const jsonLines = (arr) => arr.filter((l) => l.startsWith('{')).map((l) => JSON.parse(l));
const admissionLines = () => jsonLines(logs).filter((l) => l.source === 'money-admission' && l.event === 'admission');
const unavailableLines = () => jsonLines(warns).filter((l) => l.source === 'continuation');

// ── The request context, as next-on-pages 1.13.16 installs it ──
//
// templates/_worker.js/index.ts runs each request in
// requestContextAsyncLocalStorage.run({ env, ctx, cf }, ...); dist/index.js
// generateGlobalJs puts this Proxy on the symbol. Its get is
// Reflect.get(store, property), which throws when there is no store.

const als = new AsyncLocalStorage();
const CONTEXT = Symbol.for('__cloudflare-request-context__');
function installContext() {
  globalThis[CONTEXT] = new Proxy({}, {
    ownKeys: () => Reflect.ownKeys(als.getStore()),
    getOwnPropertyDescriptor: (_, ...args) => Reflect.getOwnPropertyDescriptor(als.getStore(), ...args),
    get: (_, property) => Reflect.get(als.getStore(), property),
    set: (_, property, value) => Reflect.set(als.getStore(), property, value),
  });
}

// A fresh ctx per request. Each registration records when its promise settled:
// `settledFirst` is true when it settled before the answer's own promise, and
// the admissions and the timeline are captured at that moment.
function fakeCtx(state) {
  const calls = [];
  const ctx = {
    waitUntil(p) {
      const call = { p, settledFirst: false, outcome: null, admissions: null, timelineAt: null };
      calls.push(call);
      p.then((v) => { call.outcome = 'fulfilled'; call.value = v; }, (e) => { call.outcome = 'rejected'; call.error = e; })
        .then(() => { call.settledFirst = !state.answered; call.admissions = admissionRows(); call.timelineAt = timeline.length; });
    },
    passThroughOnException() {},
  };
  return { ctx, calls };
}

// ── Bundle ──

const ROUTES = ['generate', 'stripe/webhook', 'account/daily-reward', 'account/email-list', 'token-balance'];
const slug = (r) => r.replace(/[/[\]]/g, '_');
const entryPoints = { continuation: path.join(ROOT, 'src/lib/continuation.ts') };
for (const r of ROUTES) entryPoints[slug(r)] = path.join(ROOT, 'src/app/api', r, 'route.ts');
const plugins = [{ name: 'next-external', setup(b) {
  b.onResolve({ filter: /^next(\/.*)?$/ }, (a) => ({ path: a.path === 'next' ? 'next' : `${a.path}.js`, external: true }));
} }];
if (MUTATION) {
  plugins.push({ name: 'mutation', setup(b) {
    b.onLoad({ filter: /src[\\/]lib[\\/]continuation\.ts$/ }, (a) => {
      const src = readFileSync(a.path, 'utf8');
      const [from, to] = MUTATIONS[MUTATION];
      if (!src.includes(from)) throw new Error(`mutation ${MUTATION} does not apply to continuation.ts`);
      return { contents: src.replace(from, to), loader: 'ts' };
    });
  } });
}
await build({
  entryPoints, bundle: true, platform: 'node', format: 'esm', outdir: OUT, logLevel: 'error',
  tsconfig: path.join(ROOT, 'tsconfig.json'), outExtension: { '.js': '.mjs' }, plugins,
});
const load = async (name) => import(pathToFileURL(path.join(OUT, `${name}.mjs`)).href);
const C = await load('continuation');
const R = {};
for (const r of ROUTES) R[r] = await load(slug(r));

// ── Helpers ──

let pass = 0, fail = 0;
const check = (name, ok) => { if (ok) pass++; else { fail++; say('FAIL', name); } };
const noop = () => {};
const tick = () => new Promise((r) => setTimeout(r, 5));
const USER = 'user_WAITUNTILTESTWAITUNTILTE1';
const NEWUSER = 'user_WAITUNTILTESTNEWUSERNOB2';
const tok = await tokenFor(USER);
const tokNew = await tokenFor(NEWUSER);
const seedBalance = (u, n) => kvMap.set(`token_balance:${u}`, JSON.stringify({ balance: n, created_at: 'x', last_updated: 'x' }));
function admissionRows() {
  return ledger.prepare('SELECT * FROM money_admissions ORDER BY admitted_at_ms, admission_id').all().map((r) => ({ ...r }));
}
// Every read of the request (its headers, URL or body) is counted: a second
// execution reads it again even where its writes dedupe or it fails early.
let requestReads = 0;
class CountedRequest extends Request {
  get headers() { requestReads++; return super.headers; }
  get url() { requestReads++; return super.url; }
  text() { requestReads++; return super.text(); }
  json() { requestReads++; return super.json(); }
}
const genReq = (t) => new CountedRequest('https://dev.spritebrew.pages.dev/api/generate', {
  method: 'POST', headers: { Authorization: `Bearer ${t}`, 'content-type': 'application/json' },
  body: JSON.stringify({ prompt: 'a knight', style: 'rd_fast__no_style', width: 64, height: 64, idempotencyKey: 'idem-wait-until-0001' }),
});
const authReq = (url, t, method) => new CountedRequest(`https://dev.spritebrew.pages.dev${url}`, {
  method, headers: { Authorization: `Bearer ${t}`, 'content-type': 'application/json' },
  body: method === 'GET' ? undefined : JSON.stringify({ subscribe: true }),
});
const checkoutReq = (id, userId) => {
  const payload = JSON.stringify({
    id, object: 'event', type: 'checkout.session.completed', api_version: '2026-03-25.dahlia', created: 1790000000,
    data: { object: { id: `cs_${id}`, object: 'checkout.session', payment_status: 'paid', payment_intent: null, amount_total: 499,
      metadata: { userId, packId: 'starter', tokens: '100' } } },
  });
  const t = Math.floor(Date.now() / 1000);
  const v1 = createHmac('sha256', WHSEC).update(`${t}.${payload}`).digest('hex');
  return new CountedRequest('https://dev.spritebrew.pages.dev/api/stripe/webhook', {
    method: 'POST', headers: { 'stripe-signature': `t=${t},v1=${v1}`, 'content-type': 'application/json' }, body: payload,
  });
};

// The five handlers, each with the request it is called with.
const H = {
  generate: { route: 'generate', call: (t) => R.generate.POST(genReq(t)) },
  stripe: { route: 'stripe_webhook', call: (t, u) => R['stripe/webhook'].POST(checkoutReq('evt_wait_until', u)) },
  daily: { route: 'daily_reward', call: (t) => R['account/daily-reward'].POST(authReq('/api/account/daily-reward', t, 'POST')) },
  email: { route: 'email_list', call: (t) => R['account/email-list'].POST(authReq('/api/account/email-list', t, 'POST')) },
  balance: { route: 'token_balance', call: (t) => R['token-balance'].GET(authReq('/api/token-balance', t, 'GET')) },
};

// One request. mode 'ctx': inside a store with a fresh ctx; 'none': no symbol
// at all; 'cleared': the symbol installed, no store (its get throws).
async function call(h, mode, user) {
  const state = { answered: false };
  const { ctx, calls } = fakeCtx(state);
  const t = user === NEWUSER ? tokNew : tok;
  requestReads = 0;
  let promise;
  if (mode === 'ctx') { installContext(); promise = als.run({ env: {}, ctx, cf: {} }, () => h.call(t, user)); }
  else if (mode === 'cleared') { installContext(); promise = h.call(t, user); }
  else { delete globalThis[CONTEXT]; promise = h.call(t, user); }
  const syncCalls = calls.length;
  // The store calls made by the time the answer settled (AUDIT g5 r1 L2).
  let answerAt = null;
  const answered = () => { state.answered = true; answerAt = timeline.length; };
  const settled = promise.then(answered, answered);
  let res = null, error = null;
  try { res = await promise; } catch (err) { error = err; }
  await settled;
  // Wait for each registered promise; a broken one is bounded so the run ends.
  await Promise.race([Promise.all(calls.map((c) => c.p.then(noop, noop))), new Promise((r) => setTimeout(r, 3_000))]);
  await tick();
  const body = res ? await res.clone().text() : null;
  return { mode, res, status: res?.status ?? null, body, error, syncCalls, calls, timeline: [...timeline], answerAt, reads: requestReads,
    admissions: admissionRows(), lines: admissionLines(), warns: unavailableLines(), state: finalState() };
}

// What the request left behind, normalized: KV keys, balances, tx rows,
// alarm rows and admissions (without their fresh ids and times).
function finalState() {
  const keys = [...kvMap.keys()].map(norm).sort();
  const balances = [...kvMap.entries()].filter(([k]) => k.startsWith('token_balance:')).map(([k, v]) => `${k}=${JSON.parse(v).balance}`).sort();
  const tx = [...kvMap.entries()].filter(([k]) => k.startsWith('token_tx:')).map(([, v]) => { const t = JSON.parse(v); return `${t.type}:${t.amount}:${t.reason}`; }).sort();
  const alarms = events.prepare('SELECT event_name, error_code, level FROM events ORDER BY event_name, error_code').all().map((r) => `${r.event_name}:${r.error_code}:${r.level}`);
  const held = ledger.prepare('SELECT event_id, r1_keys FROM stripe_held').all().map((r) => `${r.event_id}:${r.r1_keys}`);
  // Sorted: two admissions in one millisecond order by their fresh ids.
  const adm = admissionRows().map((a) => `${a.route}:${a.subject_kind}:${a.subject_id}:${a.user_id}:${norm(a.meta_json ?? '')}:${a.completed_at_ms !== null}`).sort();
  return JSON.stringify({ keys, balances, tx, alarms, held, adm });
}

// A write: a KV put or delete, a send, an R2 put, or a D1 INSERT, UPDATE or DELETE.
const isWrite = (e) => /^(kv\.put|kv\.delete|queue\.send|r2\.put) /.test(e) || e === 'queue.send'
  || /^(ledger|events) (run|first|all) (INSERT|UPDATE|DELETE|REPLACE) /i.test(e);
// moneyAdmission.ts's COMPLETION_SQL and COMPLETION_READ_SQL, as the timeline records them.
const COMPLETION = `ledger run ${sqlText('UPDATE money_admissions SET completed_at_ms = ?2 WHERE admission_id = ?1 AND completed_at_ms IS NULL')}`;
const COMPLETION_READ = `ledger first ${sqlText('SELECT completed_at_ms, closed_at_ms FROM money_admissions WHERE admission_id = ?1')}`;
// The last write is a completion UPDATE. A route with its own admission
// completes in its finally, so only the read-back follows; a route whose only
// record is an opening may still read after it (token-balance's two flags).
function completionLast(tl, readBackOnly) {
  const lastWrite = tl.reduce((at, e, i) => (isWrite(e) ? i : at), -1);
  const after = tl.slice(lastWrite + 1);
  return lastWrite >= 0 && tl[lastWrite] === COMPLETION && after[0] === COMPLETION_READ
    && (readBackOnly ? after.length === 1 : after.every((e) => !isWrite(e)));
}

// Runs one case with a context and without, and checks 1, 2, 6, 8 and 9.
async function both(label, h, { user = USER, setup = () => {}, admissions, routes, rejects = false, kv = 'ok', expectStatus } = {}) {
  reset({ kv }); setup();
  const withCtx = await call(h, 'ctx', user);
  reset({ kv }); setup();
  const without = await call(h, 'none', user);
  const reg = withCtx.calls[0];
  check(`${label}: registered once, synchronously, before the answer is awaited`,
    withCtx.syncCalls === 1 && withCtx.calls.length === 1);
  if (!rejects) {
    check(`${label}: the answer (status and body) equals the same request with no context${expectStatus ? ` (${expectStatus})` : ''}`,
      withCtx.error === null && without.error === null && withCtx.status === without.status && withCtx.body === without.body
      && (expectStatus === undefined || withCtx.status === expectStatus));
  }
  check(`${label}: the registered promise settles after the answer's promise, and never rejects`,
    reg?.outcome === 'fulfilled' && reg?.settledFirst === false && reg?.value === undefined);
  check(`${label}: ${admissions} admission${admissions === 1 ? '' : 's'}${routes ? ` (${routes.join(', ')})` : ''}, each completed before the registered promise settled`,
    reg?.admissions?.length === admissions && reg.admissions.every((a) => a.completed_at_ms !== null)
    && (!routes || JSON.stringify(reg.admissions.map((a) => a.route).sort()) === JSON.stringify([...routes].sort())));
  check(`${label}: the registered promise settled after the last store call (nothing ran after it)`,
    reg?.timelineAt === withCtx.timeline.length);
  // AUDIT g5 r1 L2: an answer given early, with work left for waitUntil,
  // would lose Stripe's retry on a cut. Nothing may run after the answer.
  check(`${label}: the answer settled after the last store call, with the context and without`,
    withCtx.answerAt !== null && withCtx.answerAt === withCtx.timeline.length
    && without.answerAt !== null && without.answerAt === without.timeline.length);
  check(`${label}: no second execution: the request read as often, and the same admissions, KV writes, tx rows and alarm rows, as with no context`,
    withCtx.reads === without.reads && withCtx.reads > 0 && withCtx.state === without.state && withCtx.admissions.length === admissions);
  check(`${label}: the same store calls in the same order as with no context`,
    JSON.stringify(withCtx.timeline) === JSON.stringify(without.timeline));
  if (admissions > 0 && !rejects) {
    const readBackOnly = !routes || routes.some((r) => r !== 'opening');
    check(`${label}: the last write is the completion UPDATE${readBackOnly ? ', then only its read-back' : ''}, as with no context`,
      completionLast(withCtx.timeline, readBackOnly) && completionLast(without.timeline, readBackOnly));
  }
  check(`${label}: every admission line says continuation 'registered' with the context and 'none' without`,
    withCtx.lines.length === without.lines.length && withCtx.lines.length >= admissions
    && withCtx.lines.every((l) => l.continuation === 'registered') && without.lines.every((l) => l.continuation === 'none'));
  check(`${label}: no unavailable line with the context; exactly one, naming the route, without`,
    withCtx.warns.length === 0 && without.warns.length === 1
    && JSON.stringify(without.warns[0]) === JSON.stringify({ source: 'continuation', event: 'unavailable', route: h.route }));
  return { withCtx, without };
}

// ── 1, 2, 6, 8, 9. Each handler's admitted path ──

await both('generate, admitted', H.generate, { setup: () => seedBalance(USER, 100), admissions: 1, routes: ['generate'], expectStatus: 202 });
await both('stripe webhook, a paid checkout', H.stripe, { setup: () => seedBalance(USER, 10), admissions: 1, routes: ['stripe_webhook'], expectStatus: 200 });
await both('daily reward, rewarded', H.daily, { setup: () => seedBalance(USER, 42), admissions: 1, routes: ['daily_reward'], expectStatus: 200 });
await both('email list, credited', H.email, { setup: () => seedBalance(USER, 42), admissions: 1, routes: ['email_list'], expectStatus: 200 });
await both('token balance, an opening', H.balance, { user: NEWUSER, admissions: 1, routes: ['opening'], expectStatus: 200 });
await both('token balance, an existing balance (no admission)', H.balance, { setup: () => seedBalance(USER, 7), admissions: 0, expectStatus: 200 });

// The credit really happened in each admitted case (the answers above are the real ones).
{
  reset(); seedBalance(USER, 42);
  installContext();
  const { ctx } = fakeCtx({ answered: false });
  const res = await als.run({ env: {}, ctx, cf: {} }, () => H.email.call(tok));
  const body = await res.json();
  check('email list with the context: credited (the bonus granted, the balance up by it, the flag set)',
    res.status === 200 && body.granted > 0 && JSON.parse(kvMap.get(`token_balance:${USER}`)).balance === 42 + body.granted
    && kvMap.get(`bonus_email_list:${USER}`) === '1');
}

// ── 3. The paused path: the admission refused ──

await both('generate, paused', H.generate, { setup: () => { setPause('1'); seedBalance(USER, 100); }, admissions: 0, expectStatus: 503 });
await both('stripe webhook, paused (the refusal row written)', H.stripe, { setup: () => { setPause('1'); seedBalance(USER, 10); }, admissions: 0, expectStatus: 503 });
await both('daily reward, paused', H.daily, { setup: () => { setPause('1'); seedBalance(USER, 42); }, admissions: 0, expectStatus: 200 });
await both('email list, paused', H.email, { setup: () => { setPause('1'); seedBalance(USER, 42); }, admissions: 0, expectStatus: 503 });
await both('token balance, an opening while paused', H.balance, { user: NEWUSER, setup: () => setPause('1'), admissions: 0, expectStatus: 503 });

// ── 4. A nested opening: one registration, the route's admission and the opening's ──

await both('daily reward for a new user', H.daily, { user: NEWUSER, admissions: 2, routes: ['daily_reward', 'opening'], expectStatus: 200 });
await both('generate for a new user', H.generate, { user: NEWUSER, admissions: 2, routes: ['generate', 'opening'] });
await both('stripe webhook for a new user', H.stripe, { user: NEWUSER, admissions: 2, routes: ['stripe_webhook', 'opening'], expectStatus: 200 });
await both('email list for a new user', H.email, { user: NEWUSER, admissions: 2, routes: ['email_list', 'opening'], expectStatus: 200 });
// The already-claimed answer reads the balance before any route admission, so
// the opening is the request's only record.
await both('email list already claimed, no balance yet (the opening before any route admission)', H.email,
  { user: NEWUSER, setup: () => kvMap.set(`bonus_email_list:${NEWUSER}`, '1'), admissions: 1, routes: ['opening'], expectStatus: 200 });

// ── 5. A pipeline that throws (a failing store) ──

for (const [key, h] of Object.entries(H)) {
  const user = key === 'balance' ? NEWUSER : USER;
  const before = unhandled.length;
  const { withCtx, without } = await both(`${key}, a failing KV binding`, h, { user, kv: 'broken', admissions: key === 'daily' ? 1 : 0, rejects: true });
  check(`${key}, a failing KV binding: the handler's own promise rejects exactly as with no context`,
    withCtx.error instanceof Error && without.error instanceof Error && withCtx.error.message === without.error.message
    && withCtx.error.message === 'stub: KV binding failed' && withCtx.res === null && without.res === null);
  await tick();
  check(`${key}, a failing KV binding: no unhandled rejection`, unhandled.length === before);
}

// ── 7. The getter throwing (no store) ──

for (const [key, h] of Object.entries(H)) {
  const user = key === 'balance' ? NEWUSER : USER;
  const seed = () => { if (key !== 'balance') seedBalance(USER, 100); };
  reset(); seed();
  const cleared = await call(h, 'cleared', user);
  reset(); seed();
  const none = await call(h, 'none', user);
  check(`${key}, the context's getter throwing: treated as no context (no registration), the answer, writes and store calls as with no symbol`,
    cleared.calls.length === 0 && cleared.error === null && cleared.status === none.status && cleared.body === none.body
    && cleared.state === none.state && JSON.stringify(cleared.timeline) === JSON.stringify(none.timeline));
  check(`${key}, the context's getter throwing: one unavailable line naming the route, and 'none' on every admission line`,
    cleared.warns.length === 1 && JSON.stringify(cleared.warns[0]) === JSON.stringify({ source: 'continuation', event: 'unavailable', route: h.route })
    && cleared.lines.length >= 1 && cleared.lines.every((l) => l.continuation === 'none'));
}

// ── Two requests at once: each its own registration ──

{
  reset(); seedBalance(USER, 100); seedBalance(NEWUSER, 100);
  installContext();
  const a = fakeCtx({ answered: false });
  const b = fakeCtx({ answered: false });
  const [ra, rb] = await Promise.all([
    als.run({ env: {}, ctx: a.ctx, cf: {} }, () => H.daily.call(tok)),
    als.run({ env: {}, ctx: b.ctx, cf: {} }, () => H.daily.call(tokNew)),
  ]);
  await tick();
  check('two requests at once: one registration each, both answered 200, both admission lines registered',
    a.calls.length === 1 && b.calls.length === 1 && ra.status === 200 && rb.status === 200
    && admissionLines().length === 2 && admissionLines().every((l) => l.continuation === 'registered'));
}

// ── registerPipeline itself (design 2 to 4) ──

{
  installContext();
  logs = []; warns = [];
  const q = Promise.resolve('answer');
  const outside = C.registerPipeline('unit', () => q);
  check('outside a request: returns the very promise run() returned, with one unavailable line', outside === q && unavailableLines().length === 1);
  check('outside a request: pipelineRegistered() is false (the getter throws, caught)', C.pipelineRegistered() === false);

  warns = [];
  const one = fakeCtx({ answered: false });
  let inner, innerSeen, outerSeen, returned, runPromise;
  await als.run({ env: {}, ctx: one.ctx, cf: {} }, async () => {
    returned = C.registerPipeline('outer', () => {
      // A nested call during run's first synchronous steps, then one after an await.
      inner = C.registerPipeline('inner-sync', async () => 'inner');
      runPromise = (async () => {
        await tick();
        innerSeen = await C.registerPipeline('inner-late', async () => C.pipelineRegistered());
        outerSeen = C.pipelineRegistered();
        return 'outer';
      })();
      return runPromise;
    });
    await returned;
  });
  await tick();
  check('nested calls in one request: one registration in all (the outer one), no unavailable line',
    one.calls.length === 1 && unavailableLines().length === 0);
  check('the outer call returns the very promise its run() returned', returned === runPromise);
  check('nested calls answer their own results; pipelineRegistered() is true inside', (await inner) === 'inner' && innerSeen === true && outerSeen === true);

  const two = fakeCtx({ answered: false });
  let before, insideOther;
  await als.run({ env: {}, ctx: two.ctx, cf: {} }, async () => {
    before = C.pipelineRegistered();
    await C.registerPipeline('second', async () => { insideOther = C.pipelineRegistered(); });
  });
  check('a second request: not registered before its own call, registered inside it, once', before === false && insideOther === true && two.calls.length === 1);

  warns = [];
  const refusing = { waitUntil() { throw new Error('stub: waitUntil refused'); } };
  let seenRefused;
  const refusedAnswer = await als.run({ env: {}, ctx: refusing, cf: {} }, () =>
    C.registerPipeline('refused', async () => { await tick(); seenRefused = C.pipelineRegistered(); return 'kept'; }));
  check('a ctx whose waitUntil throws: the answer kept, one unavailable line, pipelineRegistered() false',
    refusedAnswer === 'kept' && unavailableLines().length === 1 && unavailableLines()[0].route === 'refused' && seenRefused === false);

  warns = [];
  await als.run({ env: {}, ctx: {}, cf: {} }, () => C.registerPipeline('no-waituntil', async () => 1));
  check('a ctx with no waitUntil: one unavailable line', unavailableLines().length === 1);

  const three = fakeCtx({ answered: false });
  const before5 = unhandled.length;
  let caught;
  try {
    await als.run({ env: {}, ctx: three.ctx, cf: {} }, () => C.registerPipeline('throws', async () => { throw new Error('the route failed'); }));
  } catch (err) { caught = err; }
  await tick();
  check('a run that rejects: the answer rejects with its error, the registered promise fulfils, no unhandled rejection',
    caught?.message === 'the route failed' && three.calls[0]?.outcome === 'fulfilled' && unhandled.length === before5);
}

// ── The abort test's two dev holds (G5's dev test): after the send, inside the error path ──
//
// Each is read only when APP_ENV is 'dev', like the four hold faults (10.3).
// Here they hold a few milliseconds; the dev test holds seconds and aborts the
// client meanwhile.

{
  const setFault = (value) => ledger.prepare(
    "INSERT INTO control (key, value, updated_at_ms, updated_by) VALUES ('dev_fault', ?, ?, 'test') "
    + 'ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(value, Date.now());
  const holdLine = (name) => jsonLines(logs).some((l) => l.source === 'dev-fault' && l.event === 'delay' && l.fault === name);
  const balanceOf = (u) => JSON.parse(kvMap.get(`token_balance:${u}`)).balance;

  reset(); seedBalance(USER, 100); setFault('delay_after_send:0.002');
  let t0 = Date.now();
  let res = await R.generate.POST(genReq(tok));
  let sendAt = timeline.indexOf('queue.send');
  check('delay_after_send:<minutes>: sent first, then held about that long, then 202 and the admission completed',
    res.status === 202 && Date.now() - t0 >= 100 && sendAt >= 0 && holdLine('delay_after_send')
    && admissionRows().length === 1 && admissionRows()[0].completed_at_ms !== null);

  reset(); seedBalance(USER, 100); setFault('enqueue_throw,delay_in_refund:0.002');
  t0 = Date.now();
  res = await R.generate.POST(genReq(tok));
  check('enqueue_throw with delay_in_refund:<minutes>: held, then refunded (503), nothing sent, the admission completed',
    res.status === 503 && Date.now() - t0 >= 100 && holdLine('delay_in_refund') && timeline.indexOf('queue.send') === -1
    && balanceOf(USER) === 100 && admissionRows()[0].completed_at_ms !== null);

  // A send that really rejects (AUDIT g5 r1 M2): the catch's own path, not
  // enqueue_throw's. In dev the hold engages, then the refund.
  const rejectingQueue = () => { process.env.RD_QUEUE = { send: async () => { timeline.push('queue.send'); throw new Error('stub: send rejected'); } }; };
  const refundedRecord = () => {
    const rec = [...kvMap.entries()].find(([k]) => k.startsWith('job:'));
    const v = rec ? JSON.parse(rec[1]) : null;
    return v?.status === 'error' && v?.refunded === true;
  };
  reset(); seedBalance(USER, 100); rejectingQueue(); setFault('delay_in_refund:0.002');
  t0 = Date.now();
  res = await R.generate.POST(genReq(tok));
  check('a send that rejects, with delay_in_refund:<minutes>: held, then refunded (503), the balance restored, the job record refunded, the admission completed',
    res.status === 503 && Date.now() - t0 >= 100 && holdLine('delay_in_refund') && timeline.includes('queue.send')
    && balanceOf(USER) === 100 && refundedRecord() && admissionRows()[0].completed_at_ms !== null);

  // Production: a token shaped for production's pins (edgeAuth's PINS), and
  // the holds set for 3 s in the row. Neither may read it or hold.
  const now = Math.floor(Date.now() / 1000);
  const prodInput = `${enc({ alg: 'RS256', typ: 'JWT', kid: 'test_kid' })}.${enc({
    iss: 'https://clerk.spritebrew.com', sub: USER, sid: 'sess_test',
    azp: 'https://spritebrew.com', iat: now - 10, nbf: now - 10, exp: now + 300,
  })}`;
  const prodTok = `${prodInput}.${b64u(await subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, Buffer.from(prodInput)))}`;
  for (const faults of ['delay_after_send:0.05', 'enqueue_throw,delay_in_refund:0.05']) {
    reset(); seedBalance(USER, 100); setFault(faults); process.env.APP_ENV = 'production';
    t0 = Date.now();
    res = await R.generate.POST(genReq(prodTok));
    check(`outside dev, ${faults}: no hold, no read of the fault row, a normal 202`, res.status === 202 && Date.now() - t0 < 1_000
      && !jsonLines(logs).some((l) => l.source === 'dev-fault') && !timeline.some((l) => l.includes("key = 'dev_fault'"))
      && timeline.includes('queue.send'));
  }
  // M2: in production enqueue_throw is itself dev-only, so the case above never
  // reaches the refund. Here the send really rejects, so the refund path runs
  // with delay_in_refund set: no read, no hold, the refund as on main.
  reset(); seedBalance(USER, 100); rejectingQueue(); setFault('delay_in_refund:0.05'); process.env.APP_ENV = 'production';
  t0 = Date.now();
  res = await R.generate.POST(genReq(prodTok));
  check('outside dev, a send that rejects with delay_in_refund:0.05: refunded (503) within 1 s, the balance restored, no read of the fault row, no hold',
    res.status === 503 && Date.now() - t0 < 1_000 && balanceOf(USER) === 100 && refundedRecord()
    && !jsonLines(logs).some((l) => l.source === 'dev-fault') && !timeline.some((l) => l.includes("key = 'dev_fault'"))
    && admissionRows()[0].completed_at_ms !== null);
}

check('no unhandled rejection in the whole run', unhandled.length === 0);

say(`${pass} passed, ${fail} failed${MUTATION ? ` (mutation ${MUTATION})` : ''}`);
process.exit(fail ? 1 : 0);
