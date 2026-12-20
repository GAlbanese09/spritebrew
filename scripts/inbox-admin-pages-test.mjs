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
const NB = String.fromCharCode(0xa0);
const sp = (t) => t.replace(/\u00a0/g, ' ');
// DESIGN 2026-12-14-041 item 4.1: each part kept whole, the "·" ending the
// part before it, so no line starts with "·" and no word sits alone.
const kept = (t) => t.split(' ').every((w, i, all) => i === all.length - 1 || w.endsWith('·'));
{
  const h = a.listHeader({ waiting: { count: 3, oldestSince: now - DAY - 4 * HOUR }, notices: { failed: 1, heldBack: 2 }, reportHolds: 1 }, now);
  check('1b2 the header keeps each part whole: plain spaces only after a "·", and a non-breaking one before it', kept(h) && h.includes(`1${NB}day${NB}4${NB}h${NB}·`) && h.includes(`1${NB}screenshot${NB}held${NB}for${NB}report`) && !h.includes(' ·'), JSON.stringify(h));
}
check('1b the header: waiting, the oldest, failed and held-back notices',
  sp(a.listHeader({ waiting: { count: 3, oldestSince: now - DAY - 4 * HOUR }, notices: { failed: 1, heldBack: 2 } }, now)) === '3 waiting · oldest 1 day 4 h · 1 notice failed · 2 notices held back'
  && sp(a.listHeader({ waiting: { count: 0, oldestSince: null }, notices: { failed: 0, heldBack: 0 } }, now)) === '0 waiting');
check('1b2 the owner\'s header counts screenshots held for report, and only while there are some (DESIGN 2026-12-13-022)',
  sp(a.listHeader({ waiting: { count: 3, oldestSince: now - DAY - 4 * HOUR }, notices: { failed: 0, heldBack: 0 }, reportHolds: 1 }, now)) === '3 waiting · oldest 1 day 4 h · 1 screenshot held for report'
  && sp(a.listHeader({ waiting: { count: 0, oldestSince: null }, notices: { failed: 0, heldBack: 0 }, reportHolds: 2 }, now)) === '0 waiting · 2 screenshots held for report'
  && sp(a.listHeader({ waiting: { count: 0, oldestSince: null }, notices: { failed: 0, heldBack: 0 }, reportHolds: 0 }, now)) === '0 waiting');
{
  // The retention line (spec 4.9; design/support-inbox/screens.md line 107),
  // in George's time zone; New York here.
  const tz = 'America/New_York';
  const at = (y, mo, d, h, mi) => Date.UTC(y, mo, d, h, mi);
  const n = at(2026, 11, 28, 15, 0); // 10:00 AM in New York
  const s = (last, pastRetention = 0, since = n - 30 * DAY) => a.sweepLines({ last, pastRetention, since }, n, tz);
  const today = s({ startedAt: at(2026, 11, 28, 8, 17), deleted: 12, failed: 0 });
  check('1e the last sweep today: its time and counts, no warning', sp(today.line) === 'Last sweep today 3:17 AM: 12 deleted, 0 failed.' && today.failed === false && today.warnings.length === 0, today);
  check('1e2 "N deleted" and "N failed." stay whole on the line', today.line.includes(`12${NB}deleted,`) && today.line.endsWith(`0${NB}failed.`), JSON.stringify(today.line));
  const yday = s({ startedAt: at(2026, 11, 27, 8, 17), deleted: 3, failed: 2 });
  check('1f yesterday\'s, with failed deletes: the line, and DESIGN\'s warning on its own line (2026-12-14-041 item 4.2)', sp(yday.line) === 'Last sweep yesterday 3:17 AM: 3 deleted, 2 failed.' && yday.failed === true && JSON.stringify(yday.warnings) === JSON.stringify(['2 deletes failed. The next sweep tries them again.']), yday);
  const one = s({ startedAt: at(2026, 11, 28, 8, 17), deleted: 0, failed: 1 });
  check('1f2 one failed delete: the singular warning', JSON.stringify(one.warnings) === JSON.stringify(['1 delete failed. The next sweep tries it again.']), one);
  const both = s({ startedAt: at(2026, 11, 26, 7, 0), deleted: 0, failed: 3 }, 2);
  check('1f3 failed deletes come first, then the overdue and retention warnings', JSON.stringify(both.warnings) === JSON.stringify(['3 deletes failed. The next sweep tries them again.', 'The daily sweep has not run for 56 hours.', '2 items are past retention.']), both);
  // AUDIT inbox-4 r1 L1: a newer run opened and never closed (words of mine,
  // for DESIGN): after the failed deletes, before the others.
  const stopped = a.sweepLines({ last: { startedAt: at(2026, 11, 27, 8, 17), deleted: 3, failed: 2 }, pastRetention: 1, since: n - 30 * DAY, stopped: at(2026, 11, 28, 8, 17) }, n, tz);
  check('1h (L1) a run that stopped: its own warning, after the failed deletes and before the rest',
    JSON.stringify(stopped.warnings) === JSON.stringify(['2 deletes failed. The next sweep tries them again.', 'The last sweep stopped before it finished. The next sweep picks up what is left.', '1 item is past retention.']), stopped);
  // DESIGN 2026-12-16-027 (L2): files the sweep can never delete, on their own
  // line after the failed deletes.
  const stuck = (k) => a.sweepLines({ last: { startedAt: at(2026, 11, 28, 8, 17), deleted: 3, failed: 2 }, pastRetention: 0, since: n - 30 * DAY, stopped: at(2026, 11, 28, 9, 17), unreadable: k }, n, tz).warnings;
  check('1i (L2) one stored file the sweep cannot delete: DESIGN\'s line, after the failed deletes and before a stopped run',
    JSON.stringify(stuck(1)) === JSON.stringify(['2 deletes failed. The next sweep tries them again.', "1 screenshot's stored file can't be deleted by the sweep. Ask ENG to clear it; the log has its name.", 'The last sweep stopped before it finished. The next sweep picks up what is left.']), stuck(1));
  check('1i2 (L2) two: the plural', stuck(2)[1] === "2 screenshots' stored files can't be deleted by the sweep. Ask ENG to clear them; the log has their names.", stuck(2));
  check('1i3 (L2) none: no such line', !stuck(0).some((w) => /stored file/.test(w)));
  check('1h2 (L1) no stopped run, no such line', !s({ startedAt: at(2026, 11, 28, 8, 17), deleted: 1, failed: 0 }).warnings.some((w) => /stopped/.test(w)));
  const old = s({ startedAt: at(2026, 11, 26, 7, 0), deleted: 0, failed: 0 });
  check('1g one over 36 hours old: its date, and the warning in hours', sp(old.line) === 'Last sweep Dec 26 2:00 AM: 0 deleted, 0 failed.' && JSON.stringify(old.warnings) === JSON.stringify(['The daily sweep has not run for 56 hours.']), old);
  const past = s({ startedAt: at(2026, 11, 28, 8, 17), deleted: 1, failed: 0 }, 3);
  const past1 = s({ startedAt: at(2026, 11, 28, 8, 17), deleted: 1, failed: 0 }, 1);
  check('1h items past retention, counted', JSON.stringify(past.warnings) === JSON.stringify(['3 items are past retention.']) && JSON.stringify(past1.warnings) === JSON.stringify(['1 item is past retention.']));
  // Before the first run: a plain line, and a warning once 36 hours have
  // passed since the inbox's first message (DESIGN 2026-12-14-026 item 4).
  const fresh = s(null, 0, n - 35 * HOUR);
  check('1i no sweep yet, 35 hours after the first message: a plain line, no warning', fresh.line === null && fresh.notice === 'The daily sweep has not run yet.' && fresh.warnings.length === 0, fresh);
  const empty = s(null, 0, null);
  check('1j no sweep yet and no message yet: the plain line', empty.notice === 'The daily sweep has not run yet.' && empty.warnings.length === 0, empty);
  const late = s(null, 0, n - 37 * HOUR);
  check('1k no sweep 37 hours after the first message: the same words as a warning, no plain line', late.notice === null && JSON.stringify(late.warnings) === JSON.stringify(['The daily sweep has not run yet.']), late);
  check('1l with a sweep on record, no plain line', today.notice === null && old.notice === null, [today.notice, old.notice]);
}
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
  check('3n a removed screenshot a hold keeps shows the kept line with Hold for report', /state === 'removed_holdable'[\s\S]{0,400}<span>\{IMAGE_REMOVED_KEPT\}<\/span>/.test(page));
  check('3m the retention line shows only in the owner\'s view, under the header', /ownerView && list\.sweep \? sweepLines\(list\.sweep, now\) : null/.test(page));
  check('3p the "Last sweep" line is always in the plain colour; the failed deletes have their own warning line', /\{sweep\.line && \(\s*<p className="mb-3 text-xs font-mono text-text-muted">\{sweep\.line\}<\/p>/.test(page) && !/sweep\.failed \?/.test(page));
  check('3q no Remove on a message whose screenshot is held for a report (DESIGN 2026-12-14-041 item 4.4)', /ownerView && !m\.removed && !\(m\.image && 'held' in m\.image && m\.image\.held\) && \(/.test(page));
  check('3o the plain line before the first sweep is in the muted colour, not the warning colour', /sweep\.notice && \(\s*<p className="mb-3 text-xs font-mono text-text-muted">\{sweep\.notice\}<\/p>/.test(page));
  check('3k never the x-admin-token path', !/x-admin-token/.test(page + read('src/lib/support/adminClient.ts')));
  // AUDIT inbox-4 r1 L7 (W2): the page draws each warning, in the warning colour.
  check('3r (L7) every sweep warning is drawn on its own line in the warning colour', /\{sweep\.warnings\.map\(\(w\) => \(\s*<p key=\{w\} className="mb-3 text-xs font-mono text-red-300">\s*\{w\}\s*<\/p>\s*\)\)\}/.test(page));
  // AUDIT inbox-4 r1 L8: the two disclosure lines keep 44 px for touch at md and up, as the buttons beside them do.
  const summaries = [...page.matchAll(/<summary className="([^"]*)"/g)].map((m) => m[1]);
  check('3s (L8) both disclosure lines are 44 px tall for touch at every width', summaries.length === 2 && summaries.every((c) => /(^| )min-h-11( |$)/.test(c) && /md:pointer-coarse:min-h-11/.test(c)), summaries);
}

console.log(failed === 0 ? 'all passed' : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
