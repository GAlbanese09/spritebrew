// scripts/inbox-privacy-test.mjs
//
// Support inbox PR 4, piece G (spec draft 10, 4.6 and 4.7; DESIGN's words in
// design/support-inbox/privacy-words.md, approved by HQ 2026-12-14-029, with
// ENG's two facts, 2026-12-15-034): the privacy page is rendered to HTML and
// its new words compared sentence for sentence; the Updates entry for the
// release that ships the inbox; README line 201; Tally left only for the
// Gallery survey. Run from the repo root: `node scripts/inbox-privacy-test.mjs`.
// Writes only its esbuild bundles, to local/.inbox-privacy-test (gitignored).

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.inbox-privacy-test');
async function bundle(entry, name) {
  const outfile = path.join(OUT, `${name}.mjs`);
  await build({
    entryPoints: [path.join(ROOT, entry)], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'silent',
    jsx: 'automatic', alias: { '@': path.join(ROOT, 'src') }, external: ['react', 'react-dom', 'next'],
  });
  return import(pathToFileURL(outfile).href + '?' + Date.now());
}
const { renderToStaticMarkup } = await import('react-dom/server');
const React = await import('react');
const privacy = await bundle('src/app/privacy/page.tsx', 'privacy');
const log = await bundle('src/lib/changelog.ts', 'changelog');

// The privacy page's whole text at inbox PR 4: main's words with DESIGN's
// (privacy-words.md v2, the coded address "for one year", DESIGN -032) and
// ENG's two facts in place.
const PAGE_WORDS_SHA = '6f2bff366dabd6608360e7728f64dc9bb834aeda5dcf8424351dd57122649e11';

let failed = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : ' ' + JSON.stringify(detail).slice(0, 500)}`);
  if (!ok) failed++;
};
const decode = (s) => s.replace(/&#x27;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const text = (s) => decode(s.replace(/<[^>]+>/g, '')).replace(/[“”]/g, '"').replace(/’/g, "'").replace(/\s+/g, ' ').trim();
const P = renderToStaticMarkup(React.createElement(privacy.default));
const sectionOf = (heading) => {
  const at = P.indexOf(`${heading}</h2>`);
  return at < 0 ? '' : P.slice(at, P.indexOf('</section>', at));
};
const blocks = (section) => [...section.matchAll(/<(p|li)[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => ({ tag: m[1], html: m[2], text: text(m[2]) }));

// --- Section 2: the device line ---
{
  const s2 = blocks(sectionOf('2. What you create'));
  const device = s2.find((b) => b.text.startsWith('Some things are kept only on your device'));
  check('g1 section 2: the device paragraph ends "Nothing from your support messages is kept on your device."', !!device && device.text.endsWith('anything saved to your account. Nothing from your support messages is kept on your device.'), device?.text);
}

// --- Section 4: title and paragraphs ---
{
  check('g2 section 4 is titled "4. Newsletter, waitlist, survey and support messages"', /<h2[^>]*>\s*4\. Newsletter, waitlist, survey and support messages\s*<\/h2>/.test(P));
  const s4 = blocks(sectionOf('4. Newsletter, waitlist, survey and support messages')).map((b) => b.text);
  const want = [
    'If you subscribe to the newsletter inside the app, we add your account email address to our mailing list at Resend and give you a one-time token bonus. Ask us at any time and we will remove you.',
    'If you join the Pixel Pass waitlist, we keep your email address until you ask us to remove it.',
    'If you answer our survey, your answers are collected by Tally.',
    'If you send us a message in the app, we keep it with its topic (such as a question or a refund), the page you sent it from, your browser family, whether you were on a phone or a computer, and the app version. We also keep our replies, which messages have been read, a log of each thing our staff do in the support inbox (such as opening or replying to your conversation, with your account id, the staff member\'s account and the sign-in session they used), and a log of each notice we send about it. Only our admins read your messages.',
    'You can attach a screenshot to a message. Before we store it, we remove details kept in the file besides the picture, such as location.',
    'We delete a conversation, with its screenshots, 365 days after its last message. Logs of what our staff do are deleted after 365 days, and logs of notices after 90 days.',
    // The coded address's code (blockHash.ts blockExpiry) adds 12 calendar
    // months: "for one year" (DESIGN 2026-12-16-032).
    'If we block an account for abuse, we keep a record of the block (the account and when) until we lift it or the account is deleted. We also keep a coded form of its email address, which is not readable, for one year, so the same address cannot write to us again from a new account.',
    'If we hold a screenshot for a report the law may require, we keep a record of the hold (the account, the conversation, the message\'s time and a fingerprint of the file) for as long as the hold lasts.',
    'If you email us, we keep the conversation.',
  ];
  check('g3 section 4 holds the nine paragraphs in order, word for word (privacy-words.md v2)', JSON.stringify(s4) === JSON.stringify(want), s4);
}

// --- Section 5: services ---
{
  const items = blocks(sectionOf('5. Services we use')).filter((b) => b.tag === 'li').map((b) => b.text);
  const want = [
    'Clerk (clerk.com): sign-in and account management.',
    'Retro Diffusion (retrodiffusion.ai): creates the art from your prompts and uploaded images.',
    'Stripe (stripe.com): payments.',
    'Cloudflare (cloudflare.com): hosts the site, runs our processing queue, and stores the data described above (KV, R2, D1 and logs).',
    'Resend (resend.com): sends the newsletter if you subscribe, a daily operations report to our own inbox that includes shortened generation-job identifiers and failure and refund details, and support notices to our inbox and to you, which carry no message text.',
    'Discord (discord.com): sends us a notice when a support message is waiting, with no message or account details.',
    'Purelymail (purelymail.com): holds our email, including conversations with support@spritebrew.com.',
    'Tally (tally.so): our survey form.',
  ];
  check('g4 section 5 lists the eight services in order, word for word (ENG: Purelymail)', JSON.stringify(items) === JSON.stringify(want), items);
}

// --- Section 7: deleting ---
{
  const s7 = blocks(sectionOf('7. Deleting your data')).map((b) => b.text);
  const acct = s7.find((t) => t.startsWith('To delete your account'));
  check('g5 section 7: the account paragraph, word for word', acct === "To delete your account and everything tied to it, email support@spritebrew.com from your account's email address, or ask us in Help & messages in the app. If you ask in the app, we first confirm by email to your account's address before we delete anything. We delete your account, balance and history, images, newsletter subscription, generation records, and support messages with their screenshots and logs, and email you when it is done. When you delete your account, we delete your messages and screenshots at once. Our database keeps automatic backup copies for 30 days, and then they are gone too. If you write from another address, we first confirm with your account email.", acct);
  const record = s7.find((t) => t.startsWith('We keep a record that you asked'));
  check('g6 section 7: the record paragraph ends with the notices, screenshots, law and hold sentences (ENG: 30 days; v2)', !!record && record.endsWith('Backups clear themselves within 30 days, and logs within 7 days. Resend keeps its own logs of the notices it sent for 30 days; they carry no message text. A screenshot is also deleted with its message or conversation. If the law requires us to keep something, we keep it only as long as the law requires, and then delete it. If we hold a screenshot for a report the law may require, we keep all of that account\'s support messages and screenshots, including any removed, until every such hold is lifted, and then delete them as this section says.'), record);
  check('g7 section 7: the copy sentence names messages and screenshots; the browser sentence stays', s7.includes('You can also ask us for a copy of your data, including your messages and screenshots.') && s7.includes('Clearing your browser data removes only what is on your device (see section 2).'), s7.slice(-3));
  const s7html = sectionOf('7. Deleting your data');
  check('g7b "Help & messages" in section 7 links to /messages', /<a [^>]*href="\/messages"[^>]*>Help &amp; messages<\/a>/.test(s7html));
}

// --- Section 9 ---
{
  const s9 = sectionOf('9. Changes to this policy');
  check('g8 section 9: "Significant changes are noted on our Updates page."', text(s9).endsWith('Significant changes are noted on our Updates page.'), text(s9));
  check('g8b "Updates page" links to /updates, underlined like the other links', /<a [^>]*href="\/updates"[^>]*class="[^"]*underline[^"]*"[^>]*>Updates page<\/a>|<a [^>]*class="[^"]*underline[^"]*"[^>]*href="\/updates"[^>]*>Updates page<\/a>/.test(s9), s9.slice(-400));
}

// --- The Updates entry, and the date ---
const rel = log.RELEASES.find((r) => r.title === 'HELP & MESSAGES');
{
  check('g9 the release that ships the inbox is the newest, HELP & MESSAGES, with one entry', !!rel && log.RELEASES[0] === rel && rel.entries.length === 1, rel);
  const e = rel?.entries[0] ?? {};
  check('g10 its entry: "Write to us in the app", DESIGN\'s words', e.title === 'Write to us in the app' && e.description === 'Open Help & messages to ask a question, report a bug or ask for a refund, with a screenshot if it helps. We answer within 3 business days and email you when a reply is waiting. The feedback form is retired, and our Privacy Policy says what we keep.', e);
  const segs = rel ? log.entrySegments(e) : [];
  check('g11 "Help & messages" links to /messages and "Privacy Policy" to /privacy, once each, and the text reads the same', segs.map((s) => s.text).join('') === e.description
    && JSON.stringify(segs.filter((s) => s.href).map((s) => [s.text, s.href])) === JSON.stringify([['Help & messages', '/messages'], ['Privacy Policy', '/privacy']]), segs);
  const pd = (text(P).match(/Last updated: ([A-Z][a-z]+ \d{1,2}, \d{4})/) ?? [])[1];
  const asDate = (s) => new Date(`${s} 12:00 UTC`);
  check('g12 the privacy page\'s date is the release\'s date, after December 13, 2026', !!pd && !!rel && asDate(pd).getTime() === asDate(rel.date.replace(/^([A-Z]{3})/, (m) => m[0] + m.slice(1).toLowerCase())).getTime() && asDate(pd) > asDate('December 13, 2026'), { pd, date: rel?.date });
  const order = log.RELEASES.map((r) => r.version);
  check('g13 its version follows 0.6.6', !!rel && order.indexOf(rel.version) === 0 && order[1] === '0.6.6', order.slice(0, 2));
}

// --- README and Tally ---
{
  const line = fs.readFileSync('README.md', 'utf8').split('\n').find((l) => l.startsWith('- **Bug reports and ideas:**'));
  check('g14 README: bug reports through GitHub Issues or Help & messages, with no feedback form', line === '- **Bug reports and ideas:** welcome through [GitHub Issues](https://github.com/GAlbanese09/spritebrew/issues), or from [Help & messages](https://spritebrew.com/messages) in the app.', line);
  const files = [];
  const walk = (d) => { for (const n of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, n.name); if (n.isDirectory()) walk(p); else if (/\.(tsx?|md)$/.test(n.name)) files.push(p); } };
  walk('src');
  const withTally = files.filter((f) => /tally\.so/i.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(ROOT, f)).sort();
  check('g15 tally.so remains only for the Gallery survey and its privacy line', JSON.stringify(withTally) === JSON.stringify(['src/app/privacy/page.tsx', 'src/components/gallery/SurveyLink.tsx']) && !/tally\.so/i.test(fs.readFileSync('README.md', 'utf8')), withTally);
  check('g16 no "feedback form" left on the privacy page', !/feedback (and survey )?form/i.test(text(P)));
}

// --- The whole page, as George reads it (AUDIT inbox-4 r1 L7, P2) ---
{
  // Any change to the page's words, inside the approved blocks or outside
  // them, changes this; a new pin needs DESIGN's words and George's yes.
  const { createHash } = await import('node:crypto');
  const words = text(P.slice(P.indexOf('<h1'), P.lastIndexOf('</main>') > 0 ? P.lastIndexOf('</main>') : P.length));
  const sha = createHash('sha256').update(words).digest('hex');
  check('g18 (L7) the page\'s words are the approved ones, every sentence (sha256 of its text)', sha === PAGE_WORDS_SHA, sha);
}

// --- No em dash in the changed files ---
check('g17 no em dash in the privacy page, the changelog or README', ['src/app/privacy/page.tsx', 'src/lib/changelog.ts', 'README.md'].every((f) => !fs.readFileSync(f, 'utf8').includes('—')));

console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
