// scripts/inbox-pages-test.mjs
//
// Offline tests for the person's side of the support inbox in the browser
// (specs/support-inbox.md draft 8, 4.2, 4.6; DESIGN design/support-inbox/
// screens.md sections 1, 3, 4 and 5):
//
// 1. The words: the chips, the authors, the times in the person's own zone,
//    the started line, a list row as a screen reader hears it, the counter
//    and when it is said, the badge up to 99+, and each refusal's line with
//    when they can write again.
// 2. The calls: the session's token on every call, no-store, refusals read
//    by name, and a sign-in that is gone.
// 3. The badge's count belongs to one account: a count for another is
//    dropped, and a change of account empties it.
// 4. Source pins: Help & messages replaces Tally's Feedback link in the
//    sidebar and on the home page; BETA leads to it signed in and to our
//    address signed out; "Trouble signing in?" beside the sign-in buttons;
//    the menu button keeps its name and carries the dot; the page is kept
//    out of search, stores nothing on the device, refreshes every 30
//    seconds only while visible, sends with Cmd or Ctrl+Enter, shows bodies
//    as text, and names its regions.
//
// Run from the repo root: `node scripts/inbox-pages-test.mjs`. Writes only its
// esbuild bundle, to local/.inbox-pages-test (gitignored); prints only case
// names and pass or fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.inbox-pages-test');
await build({
  entryPoints: { client: path.join(ROOT, 'src/lib/support/client.ts'), store: path.join(ROOT, 'src/stores/inboxStore.ts') },
  bundle: true, platform: 'node', format: 'esm', outdir: OUT, outExtension: { '.js': '.mjs' }, logLevel: 'silent',
});
const c = await import(pathToFileURL(path.join(OUT, 'client.mjs')).href);
const { useInboxStore } = await import(pathToFileURL(path.join(OUT, 'store.mjs')).href);
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

let failed = 0;
const check = (name, ok) => { if (ok) console.log(`pass  ${name}`); else { failed++; console.log(`FAIL  ${name}`); } };

// 1. The words.
const NY = 'America/New_York';
const now = Date.UTC(2026, 11, 14, 19, 14); // 2:14 PM in New York
const t = (over = {}) => ({ shortId: '7K2Q9XMA', kind: 'bug', state: 'answered', createdAt: Date.UTC(2026, 11, 14, 18, 2), updatedAt: now, lastCustomerAt: Date.UTC(2026, 11, 14, 18, 2), lastAdminAt: now, unread: true, ...over });
check('1a the chips: Waiting when theirs is unanswered, Answered, Closed',
  c.chipLabel(t({ state: 'open', lastAdminAt: null })) === 'Waiting' && c.chipLabel(t({ state: 'new', lastAdminAt: null })) === 'Waiting'
  && c.chipLabel(t()) === 'Answered' && c.chipLabel(t({ state: 'closed' })) === 'Closed'
  && c.chipLabel(t({ state: 'open', lastCustomerAt: now + 1 })) === 'Waiting');
check('1b the authors', c.authorLabel('customer') === 'You' && c.authorLabel('admin') === 'SpriteBrew support');
check('1c times in the person\'s own zone: today, another day, another year',
  c.shortWhen(now, now, NY) === 'today 2:14 PM' && c.shortWhen(Date.UTC(2026, 10, 18, 15), now, NY) === 'Nov 18'
  && c.shortWhen(Date.UTC(2025, 10, 18, 15), now, NY) === 'Nov 18, 2025'
  && c.messageWhen(now, now, NY) === '2:14 PM' && c.messageWhen(Date.UTC(2026, 10, 18, 15), now, NY) === 'Nov 18, 10:00 AM');
check('1d the started line', c.startedLine(t(), now, NY) === 'Started today 1:02 PM · Answered');
check('1e a list row as a screen reader hears it', c.rowName(t(), now, NY) === 'Bug, IN 7K2Q9XMA, Answered, new reply, today 2:14 PM'
  && c.rowName(t({ kind: null, unread: false, state: 'closed' }), now, NY) === 'No kind, IN 7K2Q9XMA, Closed, today 2:14 PM');
check('1f the counter, and said only from 3,800', c.counterText('') === '0 / 4,000' && c.counterText('\u{1F600}'.repeat(3)) === '3 / 4,000'
  && c.counterAnnouncement('x'.repeat(3799)) === null && c.counterAnnouncement('x'.repeat(3800)) === '200 characters left'
  && c.counterAnnouncement('x'.repeat(3999)) === '1 character left' && c.counterAnnouncement('x'.repeat(4100)) === '0 characters left'
  && c.overLimit('x'.repeat(4001)) && !c.overLimit('x'.repeat(4000)));
check('1g the badge: 1, 9, 10, 99, then 99+', ['1', '9', '10', '99', '99+'].join() === [1, 9, 10, 99, 100].map(c.badgeText).join()
  && c.badgeAnnouncement(1) === '1 new reply in Help & messages' && c.badgeAnnouncement(3) === '3 new replies in Help & messages');
const midnightUtc = Date.UTC(2026, 11, 15);
check('1h each refusal\'s line, in DESIGN\'s words, with the local time',
  c.sendErrorLine('threads_today', midnightUtc, NY) === "You've reached today's limit of 3 new conversations. You can start another at 7:00 PM. You can still reply in the ones you have."
  && c.sendErrorLine('messages_today', midnightUtc, NY) === "You've sent 20 messages today. You can write again at 7:00 PM."
  && c.sendErrorLine('too_fast', now + 5000, NY) === 'Please wait a few seconds before sending again.'
  && c.sendErrorLine('blocked', null) === 'Sending is turned off for this account. You can still read your conversations.'
  && c.sendErrorLine('too_long', null) === 'That message is over 4,000 characters. Shorten it, or split it into two.'
  && c.sendErrorLine('failed', null) === 'Try again in a minute, or email support@spritebrew.com.');
check('1i the page a person came from goes only when the server takes it', c.sourcePageOf('/generate') === '/generate' && c.sourcePageOf('/generate?x=1') === null
  && c.sourcePageOf('/sign-in/factor-one') === null && c.sourcePageOf(null) === null);
check('1j a client key is the server\'s shape', /^[A-Za-z0-9_-]{8,64}$/.test(c.newClientKey()) && c.newClientKey() !== c.newClientKey());

// 2. The calls.
{
  const calls = [];
  let answer = { status: 200, body: { threads: [] } };
  globalThis.fetch = async (url, init) => { calls.push({ url, init }); return new Response(JSON.stringify(answer.body), { status: answer.status }); };
  const tok = async () => 'tok-1';
  const r1 = await c.fetchThreads(tok);
  check('2a every call carries the session\'s token and is not cached', r1.ok && calls[0].url === '/api/inbox/threads' && calls[0].init.headers.Authorization === 'Bearer tok-1' && calls[0].init.cache === 'no-store');
  answer = { status: 429, body: { error: 'threads_today', retryAt: midnightUtc } };
  const r2 = await c.startThread(tok, { kind: 'bug', body: 'Hi', clientKey: 'k_12345678', sourcePage: null });
  check('2b a refusal is read by name, with when', !r2.ok && r2.error === 'threads_today' && r2.retryAt === midnightUtc && calls[1].init.method === 'POST'
    && JSON.parse(calls[1].init.body).kind === 'bug' && calls[1].init.headers['Content-Type'] === 'application/json');
  answer = { status: 500, body: { error: 'store exploded', detail: 'x' } };
  const r3 = await c.sendReply(tok, '7K2Q9XMA', { body: 'Hi', clientKey: 'k_12345678' });
  check('2c an unknown failure reads as failed', !r3.ok && r3.error === 'failed' && calls[2].url === '/api/inbox/threads/7K2Q9XMA/messages');
  const r4 = await c.fetchUnread(async () => null);
  check('2d with no session token nothing is sent, and it reads as signed out', !r4.ok && r4.error === 'signin' && calls.length === 3);
  globalThis.fetch = async () => { throw new Error('offline'); };
  const r5 = await c.markSeen(tok, '7K2Q9XMA', 5);
  check('2e offline reads as failed', !r5.ok && r5.error === 'failed');

  // PR 2 (spec 4.11 step 7): a 401 on a send gets a fresh token and is sent
  // once more with the same body and key; a second 401 stays signed out.
  const sends = [];
  const asked = [];
  let answers = [{ status: 401, body: { error: 'signin' } }, { status: 201, body: { shortId: '7K2Q9XMA', replayed: false } }];
  globalThis.fetch = async (url, init) => { sends.push({ url, init }); const a = answers.shift(); return new Response(JSON.stringify(a.body), { status: a.status }); };
  const tok2 = async (opts) => { asked.push(Boolean(opts?.fresh)); return opts?.fresh ? 'tok-fresh' : 'tok-old'; };
  const r6 = await c.sendReply(tok2, '7K2Q9XMA', { body: 'Hi', clientKey: 'k_12345678' });
  check('2f a send refused 401 is sent once more with a fresh token, the same body and key',
    r6.ok && sends.length === 2 && asked.join() === 'false,true' && sends[1].init.headers.Authorization === 'Bearer tok-fresh'
    && sends[0].init.body === sends[1].init.body && JSON.parse(sends[1].init.body).clientKey === 'k_12345678');
  answers = [{ status: 401, body: { error: 'signin' } }, { status: 401, body: { error: 'signin' } }, { status: 200, body: {} }];
  sends.length = 0;
  const r7 = await c.startThread(tok2, { kind: null, body: 'Hi', clientKey: 'k_12345678', sourcePage: null });
  answers = [{ status: 401, body: { error: 'signin' } }, { status: 200, body: { threads: [] } }];
  const before = sends.length;
  const r8 = await c.fetchThreads(tok2);
  check('2g only once, and only for a send: a second 401 stays signed out, and a read is not sent again',
    !r7.ok && r7.error === 'signin' && before === 2 && !r8.ok && r8.error === 'signin' && sends.length === 3);
}

// 3. The badge's count belongs to one account.
{
  const s = useInboxStore.getState();
  s.resetFor('user_TESTONLYa');
  s.setUnread('user_TESTONLYa', 3);
  s.setUnread('user_TESTONLYb', 9);
  const afterOther = useInboxStore.getState().unread;
  useInboxStore.getState().resetFor('user_TESTONLYb');
  const afterSwitch = useInboxStore.getState().unread;
  useInboxStore.getState().setUnread('user_TESTONLYa', 5);
  check('3a a count for another account is dropped, and a change of account empties it', afterOther === 3 && afterSwitch === 0 && useInboxStore.getState().unread === 0);
}

// 4. Source pins.
{
  const sidebar = read('src/components/layout/Sidebar.tsx');
  const header = read('src/components/layout/Header.tsx');
  const home = read('src/app/page.tsx');
  const links = read('src/lib/externalLinks.ts');
  const page = read('src/components/inbox/MessagesPage.tsx');
  const nav = read('src/components/inbox/InboxNavLink.tsx');
  const layout = read('src/app/messages/layout.tsx');
  const all = sidebar + header + home + links;
  check('4a Tally\'s feedback form is gone from the sidebar, the home page and the links', !all.includes('tally.so/r/Y5oGp6') && !all.includes('FEEDBACK_URL'));
  check('4b the sidebar\'s Help & messages entry, with the badge', /<InboxNavLink active=\{pathname === '\/messages'\}/.test(sidebar) && /href="\/messages"/.test(nav)
    && /badgeText\(unread\)/.test(nav) && /new \$\{unread === 1 \? 'reply' : 'replies'\}/.test(nav));
  check('4c the badge is fetched when the account is known and on focus, and reset on a change', /resetFor\(userId \?\? null\)/.test(nav) && /addEventListener\('focus'/.test(nav));
  check('4d BETA: Help & messages signed in, our address signed out', /<Show when="signed-in">\s*<Link\s+href="\/messages"[\s\S]{0,200}BETA/.test(sidebar)
    && /<Show when="signed-out">\s*<a\s+href=\{`mailto:\$\{SUPPORT_ADDRESS\}`\}[\s\S]{0,200}BETA/.test(sidebar));
  check('4e "Trouble signing in?" beside the sidebar\'s and the home page\'s sign-in buttons', /<\/SignInButton>[\s\S]{0,200}Trouble signing in\? Email/.test(sidebar)
    && /<Show when="signed-out">\s*<p[^>]*>\s*Trouble signing in\? Email/.test(home));
  check('4f the home footer: Help & messages for the signed in, Contact for everyone', /<Show when="signed-in">\s*<a\s+href="\/messages"[\s\S]{0,200}Help &amp; messages/.test(home)
    && /href="mailto:support@spritebrew.com"[\s\S]{0,200}Contact/.test(home));
  check('4g the menu button keeps its name "Menu", carries the dot, and the count is announced politely', /aria-label="Menu"/.test(header)
    && /aria-describedby=\{unread > 0 \? 'menu-unread-note' : undefined\}/.test(header) && /aria-live="polite"[\s\S]{0,80}badgeAnnouncement\(unread\)/.test(header));
  check('4h the page is kept out of search', /robots: NOINDEX/.test(layout) && /Help & messages \| SpriteBrew/.test(layout));
  check('4i nothing from the inbox is stored on the device', !/localStorage|sessionStorage|indexedDB|caches\./.test(page + nav + read('src/stores/inboxStore.ts') + read('src/lib/support/client.ts')));
  check('4j the 30-second refresh runs only while visible, and stops on leaving', /REFRESH_MS = 30_000/.test(page) && /visibilitychange/.test(page) && /clearInterval/.test(page));
  check('4k Cmd or Ctrl+Enter sends; Enter is a new line', /e\.key === 'Enter' && \(e\.metaKey \|\| e\.ctrlKey\)/.test(page));
  check('4l bodies show as text, wrapping anywhere; no HTML is rendered', !/dangerouslySetInnerHTML/.test(page) && /whitespace-pre-wrap[^"]*\[overflow-wrap:anywhere\]/.test(page));
  check('4m the regions are named: the list, the conversation, the messages log', /<nav aria-label="Your conversations"/.test(page) && /aria-labelledby="inbox-thread-heading"/.test(page)
    && /role="log" aria-label="Messages in this conversation"/.test(page));
  check('4n the box is described by the warning and the counter; a refusal is an alert', /aria-describedby=\{`\$\{id\}-warning \$\{id\}-counter`\}/.test(page) && /role="alert"/.test(page));
  check('4o an answer for an account no longer signed in is dropped', /forAccount\(account,/.test(page) && /accountRef\.current !== account/.test(page));
  check('4p "Don\'t send passwords or card numbers." under the box', c.WARNING_LINE === "Don't send passwords or card numbers." && /\{WARNING_LINE\}/.test(page));
}

// 5. Round 1's findings on the page (AUDIT audit/inbox-1-r1.md); the browser
// harness (build/harness/inbox-1/) drives each.
{
  const page = read('src/components/inbox/MessagesPage.tsx');
  const nav = read('src/components/inbox/InboxNavLink.tsx');
  check('5a r1 M3: a conversation\'s answer is applied only while it is still the one in view', /if \(openRef\.current !== shortId\) return;/.test(page));
  check('5b r1 L6: a failed conversation read says so, with Try again; an answer with no list is a failed read; the form shows while the list is unknown',
    /threadError &&[\s\S]{0,1200}Try again/.test(page) && /Array\.isArray\(r\.data\.threads\)/.test(page) && /const showMain = !narrow \|\| view\.kind !== 'list' \|\| threads === null \|\| noThreads;/.test(page));
  check('5c r1 L7: the address\'s ?t= is dropped once used; the list is read again after a mark', /history\.replaceState/.test(page) && /markSeen\([\s\S]{0,200}loadList\(\)/.test(page));
  const st = useInboxStore.getState();
  st.resetFor('user_TESTONLYc');
  st.setSourcePage('/export');
  useInboxStore.getState().resetFor('user_TESTONLYd');
  check('5d r1 L7: a change of account drops the page the last one came from', useInboxStore.getState().sourcePage === null);
  check('5e r1 L8: "Message sent" is said again for each send', /setAnnounce\(''\)/.test(page) && /function sayOnce|sayOnce\(/.test(page));
  check('5f r1 L5: the entry\'s label stays on one line, so the badge never sets its height', /<span className="min-w-0 flex-1 truncate whitespace-nowrap">\{HEADING\}<\/span>/.test(nav));
  check('5g the 30-second refresh reads the badge too', /const tick = \(\) => \{[\s\S]{0,200}refreshUnread\(\)/.test(page));
  check('5h after a new message, focus stays in the emptied box of its conversation', /focusReply\.current = true/.test(page));
}

console.log(failed === 0 ? 'all passed' : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
