// scripts/terms-no-training-test.mjs
//
// The Terms change (specs/terms-no-training.md draft 3, section 1; HQ
// 2026-12-12-017; DESIGN 2026-12-12-011): the Terms and Privacy pages are
// rendered to HTML and their words compared with the spec's, sentence for
// sentence; the order of the parts; the links; "Last updated" on both pages
// and the Updates entry's date agree; the entry and its links. Run from the
// repo root: `node scripts/terms-no-training-test.mjs`. Writes only its
// esbuild bundles, to local/.terms-no-training-test (gitignored).

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.terms-no-training-test');
async function bundle(entry, name) {
  const outfile = path.join(OUT, `${name}.mjs`);
  await build({
    entryPoints: [path.join(ROOT, entry)], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'silent',
    jsx: 'automatic', alias: { '@': path.join(ROOT, 'src') }, external: ['react', 'react-dom', 'next'],
  });
  return import(pathToFileURL(outfile).href);
}
const { renderToStaticMarkup } = await import('react-dom/server');
const React = await import('react');
const terms = await bundle('src/app/terms/page.tsx', 'terms');
const privacy = await bundle('src/app/privacy/page.tsx', 'privacy');
const log = await bundle('src/lib/changelog.ts', 'changelog');

let failed = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : ' ' + JSON.stringify(detail).slice(0, 400)}`);
  if (!ok) failed++;
};

const html = (Page) => renderToStaticMarkup(React.createElement(Page));
const decode = (s) => s.replace(/&#x27;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const text = (s) => decode(s.replace(/<[^>]+>/g, '')).replace(/[“”]/g, '"').replace(/’/g, "'").replace(/\s+/g, ' ').trim();
const T = html(terms.default);
const P = html(privacy.default);
const sectionOf = (page, heading) => {
  const at = page.indexOf(`>${heading}</h2>`);
  if (at < 0) return '';
  return page.slice(at, page.indexOf('</section>', at));
};
const paragraphs = (section) => [...section.matchAll(/<(p|h3)[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => ({ tag: m[1], html: m[2], text: text(m[2]) }));

// The spec's lines (section 1), with straight quotes as the spec writes them.
const S11 = 'You own the sprites and images you generate with SpriteBrew. You may use them for any lawful purpose, including commercial use in games and other projects, but not to train AI, except as allowed under "No AI training" below. We do not claim ownership of your generated content. We do not use your generated content to train AI models. What Retro Diffusion may do with the art it creates is explained in section 2 of our Privacy Policy.';
// With DESIGN 2026-12-20-012's clause for Retro Diffusion's December 14 terms
// and -028's "for any of these" (scripts/terms-benchmark-test.mjs pins the
// rest of that change).
const S13 = "SpriteBrew's AI art is made with Retro Diffusion's models, and their terms require this rule. Unless Retro Diffusion has given you written permission, you may not use art generated with SpriteBrew to train, fine-tune, distill, evaluate or otherwise improve any AI or machine-learning model, benchmark one to build a competing model or service, build a dataset for any of these, or let anyone else do any of this. This covers the art in any format, and edited copies of it. It applies even though you own the art. It does not cover pictures you drew yourself and upload (not ones made with SpriteBrew or another AI tool), or your own edits of them.";
// Corrected Dec 29 (support/drafts/privacy-rd-training-fix.md, SUP draft 3,
// 4b21c221; HQ 2026-12-29-089, -094): the service's terms of Dec 22 let it
// train on anonymized prompts and uploads.
const S14 = "Retro Diffusion's terms let it use prompts and uploaded images to train and improve its own models, if they are anonymized and cannot identify a person. Yours may be among them. The terms say it does not train on prompts or images that can identify a person. They let it use the art it creates to train and improve its own models. They also give Retro Diffusion a lasting license to what you send and what it makes, to run its service and to train its models. That license cannot be taken back, and Retro Diffusion can pass it on to others. That is up to Retro Diffusion, not us.";
const S15 = "Don't use SpriteBrew to make sexual content involving minors in any form, sexual, intimate or deceptive images of real people without their consent, or AI art passed off as a real photograph or evidence. Don't use it to harass, threaten, defame, defraud or impersonate anyone, or to promote violence or hatred. Don't upload malware, try to break SpriteBrew's security, or abuse free tokens, promotions or refunds.";
const HOWEVER = "However, AI-generated pixel art is produced by Retro Diffusion's models. We encourage you to be transparent about AI usage in your projects, consistent with industry norms and any applicable platform policies (such as Steam's disclosure requirements).";

// --- Terms, "Your Generated Content" (1.1 to 1.3) ---
{
  const parts = paragraphs(sectionOf(T, 'Your Generated Content'));
  check('t1 the ownership paragraph is 1.1, word for word', parts[0]?.text === S11, parts[0]?.text);
  check('t1b "Privacy Policy" in it links to /privacy, and nothing else in it is a link',
    /<a [^>]*href="\/privacy"[^>]*>Privacy Policy<\/a>/.test(parts[0]?.html ?? '') && (parts[0]?.html.match(/<a /g) ?? []).length === 1);
  check('t2 "However" stays second, unchanged (1.2)', parts[1]?.text === HOWEVER, parts[1]?.text);
  check('t3 then the subheading "No AI training", an h3 inside the section, and its paragraph (1.3), word for word',
    parts[2]?.tag === 'h3' && parts[2]?.text === 'No AI training' && parts[3]?.text === S13 && parts.length === 4, parts.map((p) => `${p.tag}:${p.text.slice(0, 30)}`));
}

// --- Terms, "Acceptable Use" (1.5) ---
{
  const first = paragraphs(sectionOf(T, 'Acceptable Use'))[0]?.text ?? '';
  const lead = "Don't use SpriteBrew to generate content that is illegal, harmful, or violates the rights of others.";
  check('t4 flag B follows the first sentence of Acceptable Use, word for word, before the rest',
    first.startsWith(`${lead} ${S15} Don't attempt to reverse-engineer, scrape, or abuse the API.`), first.slice(0, 200));
}

// --- Privacy, section 2 (1.4) ---
{
  const first = paragraphs(sectionOf(P, '2. What you create'))[0]?.text ?? '';
  check('t5 flag A follows "We do not send them your name, email address or account id.", word for word, ending the paragraph',
    first.endsWith(`We do not send them your name, email address or account id. ${S14}`), first.slice(-260));
}

// --- Last updated, and the Updates entry (1.6) ---
const dateOn = (page) => (text(page).match(/Last updated: ([A-Z][a-z]+ \d{1,2}, \d{4})/) ?? [])[1];
const td = dateOn(T);
const pd = dateOn(P);
// Release 0.6.6 by its number: newer releases follow it (the support inbox's
// HELP & MESSAGES, which also moves the privacy page's date).
const top = log.RELEASES.find((r) => r.version === '0.6.6');
const asDate = (s) => new Date(`${s} 12:00 UTC`);
const relDay = (r) => asDate(r.date.replace(/^([A-Z]{3})/, (m) => m[0] + m.slice(1).toLowerCase())).getTime();
// The ship day itself (AUDIT terms-no-training-1 r1 L1): #129 shipped on
// December 13, 2026, the day release 0.6.6 carries. Since then each page
// moves on its own: the Terms with the December 23 change (terms-benchmark-test
// b5, no Updates entry), the privacy page with the support inbox's release.
// These hold before and after the support inbox ships (AUDIT terms-benchmark-1
// r1 L2).
check('t6b release 0.6.6 is DEC 13, 2026; the privacy page is that day or later; the Terms are later', top?.date === 'DEC 13, 2026' && !!pd && asDate(pd) >= asDate('December 13, 2026') && !!td && asDate(td) > asDate('December 13, 2026'), { td, pd, entry: top?.date });
check('t6 "Last updated" on the privacy page is the day of a release on the Updates page, and later than before (December 3, 2026)',
  pd && log.RELEASES.some((r) => relDay(r) === asDate(pd).getTime()) && asDate(pd) > asDate('December 3, 2026'), { td, pd });
check('t7 release 0.6.6 is TERMS AND PRIVACY, with DESIGN\'s one entry',
  top.version === '0.6.6' && top.title === 'TERMS AND PRIVACY' && top.entries.length === 1 && top.entries[0].title === 'Terms and Privacy updated'
  && top.entries[0].emoji === String.fromCodePoint(0x1f4dc)
  && top.entries[0].description === "You still own what you make, but art made with SpriteBrew may not be used to train AI without written permission from the service that generates it. Our Privacy Policy now says what that service may do with the art, and the Terms name more of what is not allowed.");
const segs = log.entrySegments(top.entries[0]);
check('t8 the entry\'s links turn "Privacy Policy" and "Terms" into links to /privacy and /terms, once each, and the text reads the same',
  segs.map((s) => s.text).join('') === top.entries[0].description
  && JSON.stringify(segs.filter((s) => s.href).map((s) => [s.text, s.href])) === JSON.stringify([['Privacy Policy', '/privacy'], ['Terms', '/terms']]));
check('t8b an entry without links is one plain segment', JSON.stringify(log.entrySegments({ emoji: 'x', title: 'y', description: 'Plain words.' })) === JSON.stringify([{ text: 'Plain words.' }]));
check('t8c a link label matches only a whole word with its case ("terms" in "its terms require" and "Termsheet" stay plain)',
  log.entrySegments({ emoji: 'x', title: 'y', description: 'its terms and Terms', links: [{ label: 'Terms', href: '/terms' }] }).map((s) => (s.href ? `[${s.text}]` : s.text)).join('') === 'its terms and [Terms]'
  && log.entrySegments({ emoji: 'x', title: 'y', description: 'Termsheet, Terms', links: [{ label: 'Terms', href: '/terms' }] }).map((s) => (s.href ? `[${s.text}]` : s.text)).join('') === 'Termsheet, [Terms]');
check('t8d a label is linked only where it first appears, also after an earlier link splits the text',
  log.entrySegments({ emoji: 'x', title: 'y', description: 'Terms, then Terms again', links: [{ label: 'Terms', href: '/terms' }] }).map((s) => (s.href ? `[${s.text}]` : s.text)).join('') === '[Terms], then Terms again'
  && log.entrySegments({ emoji: 'x', title: 'y', description: 'Terms and Privacy Policy and Terms', links: [{ label: 'Privacy Policy', href: '/privacy' }, { label: 'Terms', href: '/terms' }] }).map((s) => (s.href ? `[${s.text}]` : s.text)).join('') === '[Terms] and [Privacy Policy] and Terms');
for (const [name, file] of [['the Updates page', 'src/app/updates/page.tsx'], ['What\'s New', 'src/components/layout/WhatsNew.tsx']]) {
  const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
  check(`t9 ${name} renders entries through entryPieces (the pieces, or the plain words if they cannot be made), with links as anchors`, /entryPieces\(entry\)/.test(src) && /href=\{s(eg)?\.href\}/.test(src) && !/\{entry\.description\}/.test(src));
}

{
  // A link in the What's New pop-up marks the notes seen and closes it, as
  // "See all updates" does, so the page it opens is not covered by the
  // pop-up again.
  const wn = fs.readFileSync(path.join(ROOT, 'src/components/layout/WhatsNew.tsx'), 'utf8');
  check('t9b What\'s New: an entry\'s link dismisses the pop-up when clicked',
    /<a key=\{k\} href=\{s\.href\} onClick=\{handleDismiss\}/.test(wn));
}

// --- AUDIT terms-no-training-1 r1 L1, L3, L4 ---
{
  // 1.1's quotes are curly as written; 1.3's apostrophes stay straight.
  const raw = sectionOf(T, 'Your Generated Content');
  const h3Class = (raw.match(/<h3 class="([^"]*)"/) ?? [])[1] ?? '';
  const h2Class = (T.match(/<h2 class="([^"]*)"[^>]*>Your Generated Content</) ?? [])[1] ?? '';
  check('l1a 1.1 carries the curly quotes as written, and 1.3 straight apostrophes', decode(raw).includes('\u201cNo AI training\u201d') && decode(raw).includes("SpriteBrew's AI art") && !decode(raw).includes('\u2019'));
  check('l1b the subheading is smaller than the section headings (text-xs under text-sm)', /\btext-xs\b/.test(h3Class) && /\btext-sm\b/.test(h2Class) && !/\btext-(sm|base|lg|xl)\b/.test(h3Class), { h3Class, h2Class });
  const pieces = (d, links) => log.entrySegments({ emoji: 'x', title: 'y', description: d, links }).map((p) => (p.href ? `[${p.text}]` : p.text)).join('');
  const T1 = [{ label: 'Terms', href: '/terms' }];
  check('l3a a label inside a longer word stays plain: PreTerms, Terms2, 2Terms, Terms_v2, \u00e9Terms, Terms\u00e9',
    ['PreTerms', 'Terms2', '2Terms', 'Terms_v2', '\u00e9Terms', 'Terms\u00e9'].every((w) => pieces(`${w} then`, T1) === `${w} then`), ['PreTerms', 'Terms2', '2Terms', 'Terms_v2', '\u00e9Terms', 'Terms\u00e9'].map((w) => pieces(`${w} then`, T1)));
  check('l3b a label at the start, at the end, and beside punctuation is linked', pieces('Terms.', T1) === '[Terms].' && pieces('read the Terms', T1) === 'read the [Terms]' && pieces('(Terms)', T1) === '([Terms])');
  check('l3c a label with regex characters is found as written', pieces('Try C++ (beta) now', [{ label: 'C++ (beta)', href: '/x' }]) === 'Try [C++ (beta)] now' && pieces('Try C (beta) now', [{ label: 'C++ (beta)', href: '/x' }]) === 'Try C (beta) now');
  check('l3d two labels that touch are both left plain', pieces('TermsPrivacy', [{ label: 'Terms', href: '/t' }, { label: 'Privacy', href: '/p' }]) === 'TermsPrivacy');
  check('l3e an empty label makes no link', JSON.stringify(log.entrySegments({ emoji: 'x', title: 'y', description: 'Plain words.', links: [{ label: '', href: '/x' }] })) === JSON.stringify([{ text: 'Plain words.' }]));
  check('l4a the label search uses no lookbehind', !/\(\?<[!=]/.test(fs.readFileSync(path.join(ROOT, 'src/lib/changelog.ts'), 'utf8')));
  const throwing = { emoji: 'x', title: 'y', description: 'Plain words.', get links() { throw new Error('stand-in fault'); } };
  check('l4b if the pieces cannot be made, an entry shows as its plain words', typeof log.entryPieces === 'function' && JSON.stringify(log.entryPieces(throwing)) === JSON.stringify([{ text: 'Plain words.' }])
    && JSON.stringify(log.entryPieces(top.entries[0])) === JSON.stringify(log.entrySegments(top.entries[0])));
}

// --- No em dash ---
const dash = String.fromCodePoint(0x2014);
const files = ['src/app/terms/page.tsx', 'src/app/privacy/page.tsx', 'src/lib/changelog.ts', 'src/app/updates/page.tsx', 'src/components/layout/WhatsNew.tsx'];
check('t10 no em dash in the five files, or on either rendered page', files.every((f) => !fs.readFileSync(path.join(ROOT, f), 'utf8').includes(dash)) && !T.includes(dash) && !P.includes(dash));

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
