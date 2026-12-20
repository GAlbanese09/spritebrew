// The support inbox's screenshot routes (specs/support-inbox.md draft 9,
// 4.3, 4.11, 4.12), run against Miniflare's D1 and R2 with
// migrations-support/ applied:
//
// 1. A send with a screenshot: one framed body, its size checked before and
//    while it is read, the file rebuilt before it is stored, the order of
//    writes, the token's age before the upload and before the batch, and a
//    failed upload or batch leaving nothing behind.
// 2. The person's image route: only their own, with the five headers; their
//    Remove.
// 3. The owner: placeholders only in the thread view, the image only on a
//    click with view_image written first, Hold for report, Export for report
//    as a .zip, Lift, and Remove; the reader has no image and no image route.
//
// The sign-in check is replaced by one that reads a made-up account id from a
// test header; fetch is a stand-in. Every account id here is invented. Run
// from the repo root: `node scripts/inbox-image-routes-test.mjs`. Writes only
// its esbuild bundles, to local/.inbox-image-routes-test (gitignored).

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { inspect } from 'node:util';
import zlib from 'node:zlib';
import { Miniflare } from 'miniflare';
import JSZip from 'jszip';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.inbox-image-routes-test');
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
        return { userId: u, sessionId: 'sess_' + u.slice(-6), issuedAt: iat === null ? Date.now() : Number(iat), factorAge: fva === null ? undefined : JSON.parse(fva) };
      }`,
      loader: 'js',
    }));
  },
};
async function bundle(entry, name) {
  const outfile = path.join(OUT, `${name}.mjs`);
  await build({ entryPoints: [path.join(ROOT, entry)], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'silent', alias: { '@': path.join(ROOT, 'src') }, plugins: [authStub] });
  return import(pathToFileURL(outfile).href);
}
const threads = await bundle('src/app/api/inbox/threads/route.ts', 'threads');
const messages = await bundle('src/app/api/inbox/threads/[shortId]/messages/route.ts', 'messages');
const images = await bundle('src/app/api/inbox/threads/[shortId]/images/[imageId]/route.ts', 'images');
const view = await bundle('src/app/api/admin/inbox/threads/[shortId]/route.ts', 'view');
const act = await bundle('src/app/api/admin/inbox/threads/[shortId]/[action]/route.ts', 'act');
const client = await bundle('src/lib/support/client.ts', 'client');

const out = console.log.bind(console);
for (const k of ['log', 'warn', 'error', 'info', 'debug']) console[k] = () => {};
let failed = 0;
const check = (name, ok, detail) => {
  if (ok) out(`pass  ${name}`);
  else { failed++; out(`FAIL  ${name}${detail === undefined ? '' : ' ' + inspect(detail, { depth: 4 })}`); }
};

globalThis.fetch = async () => new Response('{}', { status: 200 });
process.env = { ...process.env };
const env = process.env;
env.APP_ENV = 'production';
const OWNER = 'user_TESTONLYimgowner01';
const READER = 'user_TESTONLYimgreader1';
const P1 = 'user_TESTONLYimgperson1';
const P2 = 'user_TESTONLYimgperson2';
env.INBOX_OWNER_IDS = OWNER;
env.READER_USER_IDS = READER;
const OURS = 'https://spritebrew.com';
const FRESH = [1, -1];
let now = Date.UTC(2026, 11, 28, 9);
Date.now = () => now;
const tick = (ms = 11_000) => { now += ms; };
let keyN = 0;
const ck = () => `k_image_${String(++keyN).padStart(6, '0')}`;

const MIGRATION = fs.readFileSync(path.join(ROOT, 'migrations-support/0001_support.sql'), 'utf8');
async function fresh() {
  // Miniflare starts its runtime with this process's environment: no stub of an earlier one may be in it.
  delete env.SUPPORT_DB;
  delete env.SUPPORT_FILES;
  const mf = new Miniflare({ modules: true, script: 'export default { fetch() { return new Response("") } }', d1Databases: ['SUPPORT_DB'], r2Buckets: ['SUPPORT_FILES'] });
  const db = await mf.getD1Database('SUPPORT_DB');
  for (const s of MIGRATION.split(/;\s*\n/).map((x) => x.replace(/--[^\n]*\n/g, '\n').trim()).filter(Boolean)) await db.prepare(s).run();
  const bucket = await mf.getR2Bucket('SUPPORT_FILES');
  env.SUPPORT_DB = db;
  env.SUPPORT_FILES = bucket;
  return { mf, db, bucket };
}
const count = async (db, t) => (await db.prepare(`SELECT count(*) AS n FROM ${t}`).first()).n;
const objects = async (bucket) => (await bucket.list()).objects.map((o) => o.key);

// A small PNG with a text chunk naming a place.
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
const chunk = (type, data = Buffer.alloc(0)) => { const td = Buffer.concat([Buffer.from(type, 'latin1'), data]); return Buffer.concat([u32(data.length), td, u32(zlib.crc32(td))]); };
const pngOf = (w, h, extra = []) => {
  const d = Buffer.alloc(13); d.writeUInt32BE(w, 0); d.writeUInt32BE(h, 4); d[8] = 8; d[9] = 2;
  const rows = Buffer.alloc((1 + w * 3) * h, 7);
  for (let y = 0; y < h; y++) rows[y * (1 + w * 3)] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', d), ...extra, chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND')]);
};
const PNG = pngOf(30, 20, [chunk('tEXt', Buffer.from('Location\0Somewhere Street 12', 'latin1'))]);

function sendReq(url, user, fields, image, { iat, contentLength, origin = OURS } = {}) {
  const body = image ? client.frameSend(fields, image) : Buffer.from(JSON.stringify(fields));
  const h = { 'x-test-user': user, 'Content-Type': image ? client.IMAGE_SEND_TYPE : 'application/json' };
  if (origin) h.Origin = origin;
  if (iat !== undefined) h['x-test-iat'] = String(iat);
  if (contentLength !== undefined) h['Content-Length'] = String(contentLength);
  return new Request(`${OURS}${url}`, { method: 'POST', headers: h, body });
}
const vctx = (shortId) => ({ params: Promise.resolve({ shortId }) });
const ictx = (shortId, imageId) => ({ params: Promise.resolve({ shortId, imageId }) });
const actx = (shortId, action) => ({ params: Promise.resolve({ shortId, action }) });
async function newWith(user, image, opts = {}) {
  tick();
  const r = await threads.POST(sendReq('/api/inbox/threads', user, { kind: 'bug', body: 'See the picture', clientKey: opts.key ?? ck(), sourcePage: '/export' }, image, opts));
  return { status: r.status, json: await r.json() };
}
async function sayWith(user, shortId, image, opts = {}) {
  tick();
  const r = await messages.POST(sendReq(`/api/inbox/threads/${shortId}/messages`, user, { body: 'Another one', clientKey: opts.key ?? ck() }, image, opts), vctx(shortId));
  return { status: r.status, json: await r.json() };
}
const personGet = (user, s, id) => images.GET(new Request(`${OURS}/api/inbox/threads/${s}/images/${id}`, { headers: { 'x-test-user': user } }), ictx(s, id));
const personRemove = (user, s, id) => images.POST(new Request(`${OURS}/api/inbox/threads/${s}/images/${id}`, { method: 'POST', headers: { 'x-test-user': user, Origin: OURS, 'Content-Type': 'application/json' }, body: '{}' }), ictx(s, id));
const areq = (url, { method = 'GET', user = OWNER, fva = FRESH, body } = {}) => {
  const h = { 'x-test-user': user };
  if (fva) h['x-test-fva'] = JSON.stringify(fva);
  if (method !== 'GET') { h.Origin = OURS; h['Content-Type'] = 'application/json'; }
  return new Request(`${OURS}${url}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
};
const A = '/api/admin/inbox';
const viewAs = (s, opts) => view.GET(areq(`${A}/threads/${s}`, opts), vctx(s));
const getAct = (s, action, id, opts) => act.GET(areq(`${A}/threads/${s}/${action}?id=${id}`, opts), actx(s, action));
const doAct = (s, action, body, opts = {}) => act.POST(areq(`${A}/threads/${s}/${action}`, { method: 'POST', body, ...opts }), actx(s, action));
const threadRoute = await bundle('src/app/api/inbox/threads/[shortId]/route.ts', 'thread');
const personRead = async (user, s) => (await threadRoute.GET(new Request(`${OURS}/api/inbox/threads/${s}`, { headers: { 'x-test-user': user } }), vctx(s))).json();
const HEADERS = { 'content-type': 'image/png', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-disposition': 'attachment', 'content-security-policy': "default-src 'none'; sandbox" };
const headersOk = (r, want = HEADERS) => Object.entries(want).every(([k, v]) => (r.headers.get(k) ?? '').toLowerCase().startsWith(v.toLowerCase()));

// --- 1. Sends ------------------------------------------------------------------
{
  const { mf, db, bucket } = await fresh();
  const t = await newWith(P1, PNG);
  const keys = await objects(bucket);
  const stored = keys.length ? Buffer.from(await (await bucket.get(keys[0])).arrayBuffer()) : Buffer.alloc(0);
  check('r1 a new thread with a screenshot answers 201 and stores the rebuilt file, without its text chunk, typed as PNG',
    t.status === 201 && keys.length === 1 && stored.length > 0 && !stored.includes('Somewhere') && (await bucket.head(keys[0])).httpMetadata.contentType === 'image/png'
    && (await count(db, 'attachments')) === 1 && (await count(db, 'uploads')) === 0, t);
  const s = t.json.shortId;
  const m = await sayWith(P1, s, PNG);
  check('r1b an append with a screenshot does the same', m.status === 201 && (await objects(bucket)).length === 2 && (await count(db, 'uploads')) === 0);

  const before = { o: (await objects(bucket)).length, m: await count(db, 'messages') };
  const gif = await sayWith(P1, s, Buffer.from('GIF89a........', 'latin1'));
  const wide = await sayWith(P1, s, pngOf(4097, 1));
  const broken = await sayWith(P1, s, PNG.subarray(0, PNG.length - 20));
  check('r2 a GIF, a picture over 4,096 wide and a broken PNG are refused (400) with nothing stored or uploaded',
    gif.status === 400 && gif.json.error === 'not_image' && wide.status === 400 && wide.json.error === 'bad_size' && broken.status === 400 && broken.json.error === 'unreadable'
    && (await objects(bucket)).length === before.o && (await count(db, 'messages')) === before.m && (await count(db, 'uploads')) === 0);

  // Over the size by its declared length: refused before the body is read.
  let pulled = 0;
  const big = new ReadableStream({ pull(c) { pulled++; c.enqueue(new Uint8Array(1 << 20)); if (pulled > 8) c.close(); } });
  tick();
  const declared = await messages.POST(new Request(`${OURS}/api/inbox/threads/${s}/messages`, { method: 'POST', duplex: 'half', headers: { 'x-test-user': P1, Origin: OURS, 'Content-Type': client.IMAGE_SEND_TYPE, 'Content-Length': String(6 * 1024 * 1024) }, body: big }), vctx(s));
  check('r2b a send whose declared length is over 5 MB is refused (413) before its body is read', declared.status === 413 && pulled <= 1, { status: declared.status, pulled });
  let pulled2 = 0;
  const big2 = new ReadableStream({ pull(c) { pulled2++; c.enqueue(new Uint8Array(1 << 20)); if (pulled2 > 9) c.close(); } });
  tick();
  const streamed = await messages.POST(new Request(`${OURS}/api/inbox/threads/${s}/messages`, { method: 'POST', duplex: 'half', headers: { 'x-test-user': P1, Origin: OURS, 'Content-Type': client.IMAGE_SEND_TYPE }, body: big2 }), vctx(s));
  check('r2c a send with no length that runs past the limit is cut off while it streams (413)', streamed.status === 413 && pulled2 <= 8 && (await count(db, 'uploads')) === 0, { status: streamed.status, pulled2 });

  // A retry with the same key.
  const key = ck();
  const first = await sayWith(P1, s, PNG, { key });
  const o1 = (await objects(bucket)).length;
  const again = await sayWith(P1, s, PNG, { key });
  check('r3 a retry with the same key answers the stored message (200) and leaves no second object or upload row',
    first.status === 201 && again.status === 200 && again.json.replayed === true && (await objects(bucket)).length === o1 && (await count(db, 'uploads')) === 0);

  // The day's five: three are stored; two more, then the next is refused
  // by the pre-check, before anything is uploaded.
  const fourth = await sayWith(P1, s, PNG);
  const fifth = await sayWith(P1, s, PNG);
  const o5 = (await objects(bucket)).length;
  let puts = 0;
  env.SUPPORT_FILES = { put: async (...a) => { puts++; return bucket.put(...a); }, get: (k) => bucket.get(k), head: (k) => bucket.head(k), delete: (k) => bucket.delete(k) };
  const over = await sayWith(P1, s, PNG);
  env.SUPPORT_FILES = bucket;
  check('r4 once five are stored today, the next is 429 images_today with no object and no upload row',
    fourth.status === 201 && fifth.status === 201 && (await count(db, 'attachments')) === 5 && over.status === 429 && over.json.error === 'images_today'
    && (await objects(bucket)).length === o5 && (await count(db, 'uploads')) === 0 && puts === 0, { over, puts });

  // AUDIT inbox-3 r1 L1: a retry of a stored send after the day's five is
  // the stored message, not a refusal.
  const lateRetry = await sayWith(P1, s, PNG, { key });
  check('r3c a retry of a stored screenshot send after the limit is reached answers the stored message (200)', lateRetry.status === 200 && lateRetry.json.replayed === true, lateRetry);
  // AUDIT inbox-3 r2 N1: the day's limit is checked before the file is
  // read, so a broken file over the limit gets the limit's answer.
  const overBroken = await sayWith(P1, s, Buffer.from('GIF89a........', 'latin1'));
  check('r4b over the day\'s five, even a file that is not an image is refused 429 images_today, before it is read',
    overBroken.status === 429 && overBroken.json.error === 'images_today' && (await count(db, 'uploads')) === 0, overBroken);
  // AUDIT inbox-3 r1 L9: the uploads row is written before the object.
  let rowAtPut = null;
  env.SUPPORT_FILES = { put: async (...a) => { rowAtPut = await count(db, 'uploads'); return bucket.put(...a); }, get: (k) => bucket.get(k), head: (k) => bucket.head(k), delete: (k) => bucket.delete(k) };
  await db.prepare('DELETE FROM attachments').run();
  const ordered = await sayWith(P1, s, PNG);
  env.SUPPORT_FILES = bucket;
  check('r1c the upload row is there before the object is put', ordered.status === 201 && rowAtPut === 1, { rowAtPut, status: ordered.status });
  // A send with the same key that lands while this one uploads: the store
  // answers it as stored, and this send's own object and row go.
  const lib = await bundle('src/lib/support/routes.ts', 'routes-lib');
  const o6 = (await objects(bucket)).length;
  const raced = await lib.writeWithImage({ userId: P2, issuedAt: now, db }, PNG, true, async () => null, async () => ({ ok: true, shortId: 'ABCDEFGH', replayed: true, notices: [] }));
  check('r3b a send whose key another send stored meanwhile deletes its own object and upload row',
    raced.ok === true && raced.replayed === true && (await objects(bucket)).length === o6 && (await count(db, 'uploads')) === 0);
  await mf.dispose();
}

// --- 1, failures ---------------------------------------------------------------
{
  const { mf, db, bucket } = await fresh();
  const t = await newWith(P1, null);
  const s = t.json.shortId;
  // A token already over 5 minutes old stores nothing.
  const old = await sayWith(P1, s, PNG, { iat: now - 6 * 60_000 });
  check('r5 a token over 5 minutes old is 401 with nothing stored', old.status === 401 && (await objects(bucket)).length === 0 && (await count(db, 'uploads')) === 0);
  // The token goes stale during the upload: checked again before the batch.
  const realPut = bucket.put.bind(bucket);
  const iat = now + 11_000;
  env.SUPPORT_FILES = { put: async (k, v, o) => { const r = await realPut(k, v, o); now += 6 * 60_000; return r; }, get: (k) => bucket.get(k), head: (k) => bucket.head(k), delete: (k) => bucket.delete(k) };
  const slow = await sayWith(P1, s, PNG, { iat });
  check('r5b a token that runs past 5 minutes during the upload is 401, and the object and its upload row are deleted',
    slow.status === 401 && (await objects(bucket)).length === 0 && (await count(db, 'uploads')) === 0 && (await count(db, 'messages')) === 1, slow);
  // R2 refuses the upload.
  env.SUPPORT_FILES = { put: async () => { throw new Error('r2 down'); }, get: (k) => bucket.get(k), head: (k) => bucket.head(k), delete: (k) => bucket.delete(k) };
  const down = await sayWith(P1, s, PNG);
  check('r5c a failed upload is 503, and its upload row is dropped', down.status === 503 && (await count(db, 'uploads')) === 0 && (await count(db, 'messages')) === 1);
  // The batch fails after the upload: the object and its row are deleted.
  env.SUPPORT_FILES = bucket;
  const realBatch = db.batch.bind(db);
  env.SUPPORT_DB = new Proxy(db, { get(target, p) { if (p === 'batch') return async () => { throw new Error('d1 down'); }; const v = target[p]; return typeof v === 'function' ? v.bind(target) : v; } });
  const nobatch = await sayWith(P1, s, PNG);
  env.SUPPORT_DB = db;
  check('r5d a batch that fails, with no message stored by its key, deletes the object and its upload row (503)',
    nobatch.status === 503 && (await objects(bucket)).length === 0 && (await count(db, 'uploads')) === 0 && (await count(db, 'messages')) === 1 && typeof realBatch === 'function');
  // No bucket bound: a send with an image is 503; a text send still goes.
  delete env.SUPPORT_FILES;
  const nob = await sayWith(P1, s, PNG);
  const txt = await sayWith(P1, s, null);
  env.SUPPORT_FILES = bucket;
  check('r5e with no file bucket bound, a screenshot send is 503 and a text send still goes', nob.status === 503 && txt.status === 201);
  // AUDIT inbox-3 r1 M1: the batch lands but answers with an error, and the
  // lookup by key fails too: the stored file stays, with its upload row for
  // the sweeper's pass.
  tick(11_000);
  let landed = false;
  env.SUPPORT_DB = new Proxy(db, { get(target, p) {
    if (p === 'batch') return async (stmts) => { await target.batch(stmts); landed = true; throw new Error('answer lost'); };
    if (p === 'prepare' && landed) return () => { throw new Error('d1 down'); };
    const v = target[p]; return typeof v === 'function' ? v.bind(target) : v; } });
  const lost = await sayWith(P1, s, PNG);
  env.SUPPORT_DB = db;
  const keptRow = await db.prepare('SELECT a.object_key FROM attachments a ORDER BY a.created_at DESC LIMIT 1').first();
  check('r5f a batch that lands but loses its answer, with the lookup failing too, keeps the stored file (503)',
    lost.status === 503 && keptRow && (await bucket.head(keptRow.object_key)) !== null, { status: lost.status });
  // AUDIT inbox-3 r1 L7: a body that breaks off part-way is a 400, nothing stored.
  tick(11_000);
  const before7 = { o: (await objects(bucket)).length, m: await count(db, 'messages') };
  const broken = new ReadableStream({ pull(c) { c.error(new Error('connection reset')); } });
  const cut = await messages.POST(new Request(`${OURS}/api/inbox/threads/${s}/messages`, { method: 'POST', duplex: 'half', headers: { 'x-test-user': P1, Origin: OURS, 'Content-Type': client.IMAGE_SEND_TYPE }, body: broken }), vctx(s));
  check('r5g a body that breaks off part-way answers 400 with nothing stored', cut.status === 400 && (await objects(bucket)).length === before7.o && (await count(db, 'messages')) === before7.m);
  await mf.dispose();
}

// --- 2. The person's image route and Remove -------------------------------------
let ownerCase;
{
  const { mf, db, bucket } = await fresh();
  const t = await newWith(P1, PNG);
  const s = t.json.shortId;
  const read = await personRead(P1, s);
  const img = read.messages?.[0]?.image;
  const id = img?.id;
  const g = await personGet(P1, s, id);
  const bytes = Buffer.from(await g.arrayBuffer());
  check('r6 the person\'s read gives the image\'s id and facts, and its route serves their own file with the five headers',
    img && img.kind === 'png' && img.width === 30 && img.height === 20 && g.status === 200 && headersOk(g) && bytes.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])) && !bytes.includes('Somewhere'), { img, status: g.status });
  const other = await personGet(P2, s, id);
  const signedOut = await images.GET(new Request(`${OURS}/api/inbox/threads/${s}/images/${id}`), ictx(s, id));
  const badId = await personGet(P1, s, 'not-an-id');
  check('r6b another account, a bad id and no sign-in get nothing (404, 404, 401)', other.status === 404 && badId.status === 404 && signedOut.status === 401);
  const foreignOrigin = await images.POST(new Request(`${OURS}/api/inbox/threads/${s}/images/${id}`, { method: 'POST', headers: { 'x-test-user': P1, Origin: 'https://evil.example', 'Content-Type': 'application/json' }, body: '{}' }), ictx(s, id));
  check('r6c the person\'s Remove refuses a foreign origin (403) and leaves the file', foreignOrigin.status === 403 && (await objects(bucket)).length === 1);
  const rm = await personRemove(P1, s, id);
  const after = await personGet(P1, s, id);
  const read2 = await personRead(P1, s);
  check('r7 the person\'s Remove deletes the file; the route then answers 404 and the read says removed',
    rm.status === 200 && after.status === 404 && (await objects(bucket)).length === 0 && read2.messages[0].image === 'removed');
  check('r7b another account\'s Remove is 404', (await personRemove(P2, s, id)).status === 404);
  ownerCase = { mf, db, bucket };
}

// --- 3. The owner and the reader --------------------------------------------------
{
  const { mf, db, bucket } = ownerCase;
  const t = await newWith(P2, PNG);
  const s = t.json.shortId;
  await sayWith(P2, s, PNG);
  const v = await (await viewAs(s)).json();
  const imgs = v.messages.map((m) => m.image).filter(Boolean);
  const vtext = JSON.stringify(v);
  check('r8 the owner\'s thread view carries placeholders (type, size, width, height) and never a key',
    imgs.length === 2 && imgs[0].kind === 'png' && imgs[0].bytes > 0 && imgs[0].width === 30 && imgs[0].height === 20 && !vtext.includes('s/') && imgs[0].held === false);
  const r = await (await viewAs(s, { user: READER, fva: null })).json();
  const rimgs = r.messages.map((m) => m.image).filter(Boolean);
  check('r8b the reader\'s view says an image is there and not shown, with no id or size', rimgs.length === 2 && rimgs.every((x) => x.notShown === true && Object.keys(x).length === 1));
  const id = imgs[0].id;
  const readerGet = await getAct(s, 'image', id, { user: READER, fva: null });
  check('r8c the reader has no image route (403) and nothing is logged for it', readerGet.status === 403 && (await db.prepare("SELECT count(*) AS n FROM admin_log WHERE action = 'view_image'").first()).n === 0);
  const noStep = await getAct(s, 'image', id, { fva: [30, 30] });
  check('r8d the owner without a fresh person-only step gets 403 and no file', noStep.status === 403 && !(noStep.headers.get('content-type') ?? '').startsWith('image/'));

  const g = await getAct(s, 'image', id);
  const logRow = await db.prepare("SELECT action, target_user_id FROM admin_log WHERE action = 'view_image'").first();
  check('r9 the owner\'s click serves the file with the five headers, after its view_image row', g.status === 200 && headersOk(g) && logRow?.target_user_id === P2);
  // AUDIT inbox-3 r1 L9: view_image is written before the file is read.
  let logsAtGet = null;
  env.SUPPORT_FILES = { put: bucket.put.bind(bucket), head: (k) => bucket.head(k), delete: (k) => bucket.delete(k),
    get: async (k) => { logsAtGet = (await db.prepare("SELECT count(*) AS n FROM admin_log WHERE action = 'view_image'").first()).n; return bucket.get(k); } };
  await getAct(s, 'image', id);
  env.SUPPORT_FILES = bucket;
  check('r9b the second view_image row is written before the file is read', logsAtGet === 2, { logsAtGet });

  const h = await doAct(s, 'hold-report', { imageId: id });
  const hj = await h.json();
  check('r10 Hold for report writes report_hold and hides the image from both routes', h.status === 200 && hj.present === true
    && (await getAct(s, 'image', id)).status === 404 && (await personGet(P2, s, id)).status === 404
    && (await db.prepare("SELECT count(*) AS n FROM admin_log WHERE action = 'report_hold'").first()).n === 1);
  const v2 = await (await viewAs(s)).json();
  check('r10b the owner\'s placeholder now says held', v2.messages.find((m) => m.image?.id === id)?.image.held === true);
  const ex = await getAct(s, 'export', id);
  const zip = ex.status === 200 ? await JSZip.loadAsync(Buffer.from(await ex.arrayBuffer())) : null;
  check('r11 Export for report writes export_report and serves a .zip with the file, as application/zip, no-store, nosniff, attachment',
    ex.status === 200 && headersOk(ex, { 'content-type': 'application/zip', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox" })
    && /attachment; filename="report-[^"]+\.zip"/.test(ex.headers.get('content-disposition') ?? '') && zip && Object.keys(zip.files).length === 1
    && (await db.prepare("SELECT count(*) AS n FROM admin_log WHERE action = 'export_report'").first()).n === 1);
  const id2 = imgs[1].id;
  check('r11b Export for report on an image that is not held is 404, and writes no export_report row', (await getAct(s, 'export', id2)).status === 404
    && (await db.prepare("SELECT count(*) AS n FROM admin_log WHERE action = 'export_report'").first()).n === 1);
  const msgOf = async (imageId) => (await db.prepare('SELECT message_id FROM attachments WHERE id = ?1').bind(imageId).first()).message_id;
  const heldRemove = await doAct(s, 'remove', { messageId: await msgOf(id) });
  check('r12 Remove on the message with the held file is refused (409 held)', heldRemove.status === 409);
  const lift = await doAct(s, 'lift-report', { imageId: id });
  check('r12b Lift writes lift_report_hold, deletes the file and the hold', lift.status === 200 && (await count(db, 'report_holds')) === 0
    && (await db.prepare("SELECT count(*) AS n FROM admin_log WHERE action = 'lift_report_hold'").first()).n === 1);
  const before = (await objects(bucket)).length;
  const rm = await doAct(s, 'remove', { messageId: await msgOf(id2) });
  check('r13 the owner\'s Remove on a message with a file deletes the file and marks the message', rm.status === 200 && (await objects(bucket)).length === before - 1
    && (await getAct(s, 'image', id2)).status === 404);
  check('r13b the reader cannot hold, lift or export (403)', (await doAct(s, 'hold-report', { imageId: id2 }, { user: READER, fva: null })).status === 403
    && (await doAct(s, 'lift-report', { imageId: id2 }, { user: READER, fva: null })).status === 403 && (await getAct(s, 'export', id2, { user: READER, fva: null })).status === 403);

  // Spec draft 10, 4.12 (ENG 2026-12-11-048 item 1): a removed image the
  // freeze still keeps can be held; outside a freeze it cannot.
  const imageOf = async (imageId) => (await (await viewAs(s)).json()).messages.find((m) => m.image?.id === imageId)?.image;
  check('r14 outside a freeze, the owner\'s view says a removed image is not holdable, and holding it is 404',
    (await imageOf(id2))?.holdable === false && (await doAct(s, 'hold-report', { imageId: id2 })).status === 404 && (await count(db, 'report_holds')) === 0);
  await sayWith(P2, s, PNG);
  await sayWith(P2, s, PNG);
  const ids = (await (await viewAs(s)).json()).messages.map((m) => m.image?.id).filter(Boolean).slice(-2);
  const [wId, rId] = ids;
  await doAct(s, 'hold-report', { imageId: wId });
  const rmUnder = await doAct(s, 'remove', { messageId: await msgOf(rId) });
  const shownR = await imageOf(rId);
  check('r14b during a freeze, the owner\'s view says the removed image is removed and holdable', rmUnder.status === 200 && shownR?.removed === true && shownR?.holdable === true && shownR?.held === false, shownR);
  const hR = await doAct(s, 'hold-report', { imageId: rId });
  check('r14c holding it is 200 with the file there; both image routes still answer 404; Export serves it',
    hR.status === 200 && (await hR.json()).present === true && (await getAct(s, 'image', rId)).status === 404 && (await personGet(P2, s, rId)).status === 404
    && (await getAct(s, 'export', rId)).status === 200 && (await imageOf(rId))?.held === true);
  await mf.dispose();
}

out(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
