// scripts/inbox-admin-pages-test.mjs
//
// Offline tests for the support inbox's admin page in the browser
// (specs/support-inbox.md draft 9, 4.3, 4.13; DESIGN design/support-inbox/
// screens.md sections 2 to 5):
//
// 1. The words: the list's header and held line, the chips, a row as
//    written and as a screen reader hears it, the ages, the held notes, the
//    card's rows, the reply's labels.
// 2. The calls: the session's token on every call, no-store, every answer
//    with its status, a send refused 401 once more with a fresh token, and
//    the server's step answer known as one.
// 3. Source pins: the page is kept out of search, asks for the step with
//    Clerk's useReverification, hides itself on its list call's 403, shows
//    "Reader" in every view, refreshes with ?refresh=1 only while visible,
//    hides the email at 60 s and when the tab hides, asks before Block and
//    Remove with focus on Cancel, shows bodies as text, and stores nothing
//    on the device.
//
// Run from the repo root: `node scripts/inbox-admin-pages-test.mjs`. Writes
// only its esbuild bundle, to local/.inbox-admin-pages-test (gitignored);
// prints only case names and pass or fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.inbox-admin-pages-test');
await build({
  entryPoints: { admin: path.join(ROOT, 'src/lib/support/adminClient.ts') },
  bundle: true, platform: 'node', format: 'esm', outdir: OUT, outExtension: { '.js': '.mjs' }, logLevel: 'silent',
});
const a = await import(pathToFileURL(path.join(OUT, 'admin.mjs')).href);
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

let failed = 0;
const check = (name, ok) => { if (ok) console.log(`pass  ${name}`); else { failed++; console.log(`FAIL  ${name}`); } };

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const now = Date.UTC(2026, 11, 28, 15);

// 1. The words.
check('1a ages: minutes, hours, then days and hours, short and long',
  a.ageShort(4 * MIN) === '4 min' && a.ageShort(3 * HOUR + 5 * MIN) === '3 h' && a.ageShort(DAY + 4 * HOUR) === '1 d 4 h' && a.ageShort(2 * DAY) === '2 d'
  && a.ageLong(DAY + 4 * HOUR) === '1 day 4 h' && a.ageLong(2 * DAY) === '2 days' && a.ageLong(-5) === '0 min');
check('1b the header: waiting, the oldest, failed and held-back notices',
  a.listHeader({ waiting: { count: 3, oldestSince: now - DAY - 4 * HOUR }, notices: { failed: 1, heldBack: 2 } }, now) === '3 waiting · oldest 1 day 4 h · 1 notice failed · 2 notices held back'
  && a.listHeader({ waiting: { count: 0, oldestSince: null }, notices: { failed: 0, heldBack: 0 } }, now) === '0 waiting');
check('1c the reader\'s held line, and none with nothing held',
  a.heldLine({ count: 1, oldestSince: now - 2 * DAY }, now) === 'Held: 1 thread, oldest 2 days. Only the owner sees held threads.'
  && a.heldLine({ count: 0, oldestSince: null }, now) === null);
const row = { shortId: '7K2Q9XMA', kind: 'bug', state: 'open', waitingSince: now - DAY - 4 * HOUR, messages: 3, updatedAt: now };
check('1d the chips: held first, then closed, waiting, answered',
  a.adminChip({ ...row, held: true }) === 'Held' && a.adminChip({ ...row, state: 'closed', waitingSince: null }) === 'Closed'
  && a.adminChip(row) === 'Waiting' && a.adminChip({ ...row, state: 'answered', waitingSince: null }) === 'Answered');
check('1e a row as written and as heard, with no name, email or account id',
  a.rowLine(row, now) === 'Bug · waiting 1 d 4 h · 3 messages' && a.rowLine({ ...row, waitingSince: null, messages: 1 }, now) === 'Bug · 1 message'
  && a.rowName(row, now) === 'IN 7K2Q9XMA, Waiting, Bug · waiting 1 d 4 h · 3 messages');
check('1f the held notes by reason', a.heldNote('screen', 'bug') === 'Held: its words ask for deletion.' && a.heldNote('marked', 'bug') === 'Held: marked by hand.'
  && a.heldNote('kind', 'delete') === 'Held: its kind asks for deletion.' && a.heldNote('kind', 'refund') === 'Held: its kind is Refund.');
check('1g the card\'s rows', a.planLabel('paid') === 'Paid' && a.planLabel('unknown') === 'Unknown' && a.statusLabel('locked') === 'Locked'
  && a.balanceLabel(145) === '145 tokens' && a.balanceLabel(1450) === '1,450 tokens' && a.balanceLabel('none') === 'No balance yet' && a.balanceLabel('unknown') === 'Unknown'
  && a.sentFromLabel({ page: '/export', client: 'Chrome, desktop' }) === '/export · Chrome, desktop' && a.hidesIn(54) === 'hides in 54 s');
check('1h the reply names its thread', a.replyLabel('7K2Q9XMA') === 'Reply to IN 7K2Q9XMA' && a.sendLabel('7K2Q9XMA') === 'Send to IN 7K2Q9XMA'
  && a.NEWER_LINE === 'A newer message came in. Read it, then send again.');
check('1h2 a setup warning reads as a line, and an unknown one as nothing (AUDIT inbox-2 r1 L6)',
  JSON.stringify(a.warningLines({ warnings: ['block_key_missing', 'other'] })) === JSON.stringify(['People cannot send messages: an address block is on and BLOCK_HASH_KEY is not set.'])
  && a.warningLines({}).length === 0);
check('1i DESIGN\'s words for the step, the reader and the dialogs', a.STEP_TITLE === "Confirm it's you" && a.READER_BAR === 'Reader: emails, numbers, account ids and held threads are hidden.'
  && a.BLOCK_ASK === 'Block this account from writing? Its messages are kept, and its email address stays blocked for 12 months.'
  && a.REMOVE_ASK === 'Remove this message? Both sides will see "Removed".');

// 2. The calls.
{
  const calls = [];
  let answers = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    const x = answers.shift() ?? { status: 200, body: {} };
    return new Response(x.raw ?? JSON.stringify(x.body), { status: x.status });
  };
  const asked = [];
  const tok = async (o) => { asked.push(Boolean(o?.fresh)); return o?.fresh ? 'tok-fresh' : 'tok-1'; };
  answers = [{ status: 200, body: { role: 'owner', threads: [] } }];
  const b1 = await a.adminFetch(tok, a.adminUrls.list());
  check('2a every call carries the session\'s token, is not cached, and comes back with its status',
    b1.httpStatus === 200 && b1.role === 'owner' && a.isOk(b1) && calls[0].url === '/api/admin/inbox/threads' && calls[0].init.headers.Authorization === 'Bearer tok-1' && calls[0].init.cache === 'no-store');
  check('2b the refresh asks with ?refresh=1', a.adminUrls.list(true) === '/api/admin/inbox/threads?refresh=1'
    && a.adminUrls.thread('7K2Q9XMA', true) === '/api/admin/inbox/threads/7K2Q9XMA?refresh=1' && a.adminUrls.action('7K2Q9XMA', 'copy-id') === '/api/admin/inbox/threads/7K2Q9XMA/copy-id');
  const hint = { clerk_error: { type: 'forbidden', reason: 'reverification-error', metadata: { reverification: 'strict' } } };
  answers = [{ status: 403, body: hint }];
  const b2 = await a.adminFetch(tok, a.adminUrls.list());
  check('2c the server\'s step answer comes back whole, with clerk_error at the top, and is known as one',
    a.isStepHint(b2) && b2.httpStatus === 403 && b2.clerk_error.reason === 'reverification-error' && !a.isStepHint({ error: 'forbidden' }));
  asked.length = 0;
  answers = [{ status: 401, body: { error: 'signin' } }, { status: 200, body: { ok: true } }];
  const b3 = await a.adminFetch(tok, a.adminUrls.action('7K2Q9XMA', 'hold'), a.postJson({}));
  check('2d a write refused 401 goes once more with a fresh token', a.isOk(b3) && asked.join() === 'false,true'
    && calls[calls.length - 1].init.headers.Authorization === 'Bearer tok-fresh' && calls[calls.length - 1].init.headers['Content-Type'] === 'application/json');
  answers = [{ status: 500, raw: 'not json' }];
  const b4 = await a.adminFetch(tok, a.adminUrls.list());
  const b5 = await a.adminFetch(async () => null, a.adminUrls.list());
  globalThis.fetch = async () => { throw new Error('offline'); };
  const b6 = await a.adminFetch(tok, a.adminUrls.list());
  check('2e a broken answer, no session and offline each read as failures, never a throw',
    b4.httpStatus === 500 && !a.isOk(b4) && b5.httpStatus === 401 && b6.httpStatus === 0 && !a.isOk(b6));
}

// 3. Source pins.
{
  const page = read('src/components/inbox/AdminInboxPage.tsx');
  const layout = read('src/app/admin/inbox/layout.tsx');
  check('3a the page is kept out of search', layout.includes('robots: NOINDEX'));
  check('3b the step is Clerk\'s useReverification, and the first load never opens its dialog unasked',
    /useReverification\(fetchBody\)/.test(page) && /loadList\('open'\)/.test(page) && /how === 'click' \? await act\(url\) : await fetchBody\(url\)/.test(page));
  check('3c the page hides itself on its list call\'s 403, and clears what it shows when the step lapses',
    /body\.httpStatus === 403 && body\.error === 'forbidden'/.test(page) && /setGate\('hidden'\)/.test(page) && /clearAll\(\);\s*setGate\('step'\)/.test(page));
  check('3d "Reader" in every view', /reader && <span[^>]*>\{READER_LABEL\}<\/span>/.test(page) && /\{READER_BAR\}/.test(page));
  check('3e the refresh: every 30 seconds with ?refresh=1, only while visible', /REFRESH_MS = 30_000/.test(page) && /loadList\('refresh'\)/.test(page)
    && /document\.visibilityState === 'visible'/.test(page) && /removeEventListener\('visibilitychange'/.test(page));
  check('3f the email hides at 60 s and when the tab hides, and focus goes back to Show email',
    /EMAIL_SHOWN_S = 60/.test(page) && /hideEmail\(false\)/.test(page) && /showEmailRef\.current\?\.focus\(\)/.test(page) && /say\('Email hidden'\)/.test(page));
  check('3g Block and Remove ask first, with focus on Cancel and Escape to close', /cancelRef\.current\?\.focus\(\)/.test(page) && /e\.key === 'Escape'/.test(page)
    && /openDialog\(\{ kind: 'block' \}/.test(page) && /openDialog\(\{ kind: 'remove', messageId: m\.id \}/.test(page));
  check('3h bodies show as text, and nothing is kept on the device', !/dangerouslySetInnerHTML/.test(page) && !/localStorage|sessionStorage|indexedDB/.test(page));
  check('3i the reader gets no owner action on screen', /ownerView && opened\.thread\.held/.test(page) && /ownerView && card\.account/.test(page)
    && /ownerView && !m\.removed/.test(page) && /\{ownerView && <UnblockAddress/.test(page));
  check('3j the reply box belongs to its thread and names it', /key=\{`reply:\$\{userId \?\? ''\}:\$\{opened\.thread\.shortId\}`\}/.test(page) && /sendLabel\(shortId\)/.test(page));
  check('3l the setup warning shows only in the owner\'s view (AUDIT inbox-2 r2 L10)', /\(ownerView \? warningLines\(list\) : \[\]\)/.test(page));
  check('3k never the x-admin-token path', !/x-admin-token/.test(page + read('src/lib/support/adminClient.ts')));
}

console.log(failed === 0 ? 'all passed' : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
