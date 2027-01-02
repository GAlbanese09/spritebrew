// scripts/help-page-test.mjs
//
// The help page (DESIGN design/tickets/help-page.md, 1324186a; approved HQ
// 2026-12-29-150), with SUP's text as data (src/content/helpPage.ts, from
// support/help-page-text.md, SUP draft 3, 7c9b05b4). Run from the repo root:
// `node scripts/help-page-test.mjs`. Prints only case names and pass or fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.help-page-test');
let failed = 0;
function check(name, ok, note) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || note === undefined ? '' : ` (${JSON.stringify(note).slice(0, 300)})`}`);
  if (!ok) failed++;
}
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
async function load(entry, name) {
  const outfile = path.join(OUT, `${name}.mjs`);
  await build({ entryPoints: [path.join(ROOT, entry)], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent', tsconfig: path.join(ROOT, 'tsconfig.json'), external: ['react', 'react/*'], jsx: 'automatic' });
  return import(pathToFileURL(outfile).href);
}
let H, C, W;
try {
  H = await load('src/lib/helpContent.ts', 'helpContent');
  C = await load('src/content/helpPage.ts', 'helpPage');
  W = await load('src/components/help/WhatToDo.tsx', 'whatToDo');
} catch (err) {
  check('the help page\'s modules build', false, String(err).slice(0, 200));

console.log(`\n${failed} failed`);
  process.exit(1);
}
const content = H.parseHelp(C.HELP_MARKDOWN);
const answers = content.groups.flatMap((g) => g.answers);

// ── 1. The text, read as data ──
check('1a four groups, in SUP\'s order', JSON.stringify(content.groups.map((g) => g.title)) === JSON.stringify(['Making a sprite', 'Animating', 'Fixing and editing', 'Tokens, payments and your account']), content.groups.map((g) => g.title));
// Twenty-one since the AI mark's answer (HQ 2026-12-29-346, -356 item 4).
check('1b twenty-one answers, each with words', answers.length === 21 && answers.every((a) => a.paragraphs.length > 0 && H.answerText(a).length > 20), answers.length);
const ids = H.helpAnchors(content);
check('1c every link is unique and well formed', new Set(ids).size === ids.length && ids.every((id) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)), ids);
check('1d named links keep their names; the rest come from the question', ['where-is-my-work', 'leftover-background', 'generation-failed', 'upload-formats', 'aseprite', 'download-frames', 'check-sheet', 'open-from-gallery', 'export', 'can-i-try-spritebrew-before-paying', 'fixing-and-editing'].every((id) => ids.includes(id)), ids);
check('1e "[words](/path)" becomes a link; an address becomes a mailto link',
  JSON.stringify(H.segmentsOf('See ([Refund Policy](/refund-policy)) or write to support@spritebrew.com.')) === JSON.stringify([{ text: 'See (' }, { text: 'Refund Policy', href: '/refund-policy' }, { text: ') or write to ' }, { text: 'support@spritebrew.com', href: 'mailto:support@spritebrew.com' }, { text: '.' }]));
check('1f the foot, "Still stuck?", SUP\'s words, read apart from the groups', content.foot?.title === 'Still stuck?' && content.foot.id === 'still-stuck' && !content.groups.some((g) => g.id === 'still-stuck') && content.foot.paragraphs.map((p) => p.map((x) => x.text).join('')).join(' ') === "Write to support@spritebrew.com from your account's email. Say what you tried and roughly when it happened. We read every message.");
check('1g the page\'s links point to pages that exist', answers.flatMap((a) => a.paragraphs.flat()).filter((s) => s.href && s.href.startsWith('/')).every((s) => fs.existsSync(path.join(ROOT, 'src/app', s.href.split('#')[0], 'page.tsx'))));
check('1h no em dash, no backtick in the text', !C.HELP_MARKDOWN.includes('\u2014') && !C.HELP_MARKDOWN.includes('`'));

// ── 2. The filter ──
const tok = H.filterHelp(content, 'token');
check('2a "token" keeps only answers that say it', tok.size > 0 && tok.size < 20 && answers.filter((a) => tok.has(a.id)).every((a) => `${a.question} ${H.answerText(a)}`.toLowerCase().includes('token')));
check('2b any case, every word', H.filterHelp(content, 'GODOT scene').size === 1 && H.filterHelp(content, 'godot unicorn').size === 0);
check('2c an empty filter keeps all', H.filterHelp(content, '  ').size === 21);
check('2d the count line, DESIGN\'s words', H.matchLine('token', 2) === '2 answers match.' && H.matchLine('x', 1) === '1 answer matches.' && H.matchLine('x', 0) === 'No answer matches. Try another word, or write to us (below).' && H.matchLine('', 5) === null);

// ── 3. Structured data, word for word ──
const faq = H.faqStructuredData(content);
check('3a FAQPage with every answer, word for word the page\'s', faq['@type'] === 'FAQPage' && faq.mainEntity.length === 21 && faq.mainEntity.every((q, i) => q.name === answers[i].question && q.acceptedAnswer.text === H.answerText(answers[i])));

// ── 4. "What to do" never points to an answer the page does not have ──
check('4a every "What to do" link names an answer on the page', Object.values(W.HELP_LINKS).every((id) => ids.includes(id)), Object.values(W.HELP_LINKS).filter((id) => !ids.includes(id)));
const uses = [...fs.readdirSync(path.join(ROOT, 'src'), { recursive: true })].filter((f) => /\.tsx?$/.test(f)).flatMap((f) => [...read(path.join('src', f)).matchAll(/<WhatToDo to=\{HELP_LINKS\.(\w+)\}/g)].map((m) => m[1]));
check('4b every use names a link from HELP_LINKS', uses.every((k) => k in W.HELP_LINKS), uses);
// The five dead ends in files that are not held (DESIGN section 4; SUP -167 named where each lands; BUILD-2 does the editor's and the sheet check's).
const placed = (f, re) => re.test(read(f));
check('4c the Gallery\'s failed read: "What to do" to where-is-my-work', placed('src/app/gallery/page.tsx', /\{error === LOAD_FAILED && <>\{' '\}<WhatToDo to=\{HELP_LINKS\.whereIsMyWork\} \/><\/>\}/));
check('4d the GIF too big, on Export and on the result card: to export', placed('src/components/sprites/ExportConfig.tsx', /\{gifError\}\{' '\}<WhatToDo to=\{HELP_LINKS\.export\} \/>/) && placed('src/components/sprites/GenerationResult.tsx', /\{gifError\.message\}\{' '\}<WhatToDo to=\{HELP_LINKS\.export\} \/>/));
check('4e Align frames could not read the frames: to check-sheet', placed('src/components/sprites/AlignFramesPanel.tsx', /\{status === FRAMES_UNREAD && <>\{' '\}<WhatToDo to=\{HELP_LINKS\.checkSheet\} \/><\/>\}/));
check('4f a reference image it could not read: to upload-formats', placed('src/components/sprites/ReferenceImagesPanel.tsx', /\(error === 'Could not read image file\.' \|\| error === 'Could not process image\.'\) && <>\{' '\}<WhatToDo to=\{HELP_LINKS\.uploadFormats\} \/><\/>/));
check('4g "What to do" never breaks across lines (the look at 390, Dec 29: "What to" then "do")', /className=\{`\$\{TEXT_LINK\} whitespace-nowrap \$\{className\}`\}/.test(read('src/components/help/WhatToDo.tsx')));

// ── 5. The page and its ways in ──
const page = read('src/app/help/page.tsx');
check('5a /help: "Help", DESIGN\'s lead, its title, edge like the other pages', page.includes(">Help</h1>") && page.includes("'Answers to what people ask most. Each one has its own link.'") && page.includes("pageMetadata('Help · SpriteBrew', LEAD)") && page.includes("export const runtime = 'edge';"));
check('5b the structured data goes in the page, "<" escaped', /<script type="application\/ld\+json" dangerouslySetInnerHTML=\{\{ __html: structured \}\} \/>/.test(page) && page.includes(".replace(/</g, '\\\\u003c')"));
const ans = read('src/components/help/HelpAnswers.tsx');
check('5c each answer a native <details>, its question the <summary>, 44 px at least, with its link as its id', /<details\s+key=\{a\.id\}\s+id=\{a\.id\}/.test(ans) && /<summary className="flex items-center min-h-11/.test(ans));
check('5d the filter is labelled "Filter answers", with DESIGN\'s example (ticket leftover-on-open 8.4.3: "pink" for "white edge")', ans.includes('Filter answers') && ans.includes(`placeholder='e.g. "tokens" or "pink"'`));
{
  // Every example in the filter finds at least one answer, so it cannot go stale again (8.4.3).
  const ph = (ans.match(/placeholder='([^']*)'/) || [])[1] || '';
  const examples = [...ph.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  const found = examples.map((e) => [e, H.filterHelp(content, e).size]);
  check('5l every example in the filter finds at least one answer', examples.length >= 2 && found.every(([, n]) => n >= 1) && H.filterHelp(content, 'pink').has('leftover-background') && H.filterHelp(content, 'pink').has('check-sheet'), found);
}
{
  const cs = answers.find((a) => a.id === 'check-sheet');
  const t = cs ? H.answerText(cs) : '';
  check('5m "#check-sheet" after ship 7 (8.4.4): Clean removes old background, pink or white, and marks what may be art; the second press named; "Check this sheet" still does not look for white patches', t.includes('"Clean leftover background" in the same group removes old background, pink or white, and marks with a dashed outline what may be part of your art; "Clean the marked pixels too" takes those as well.') && t.includes('it does not look for white patches or stray marks'), t.slice(0, 200));
}
check('5e an address with a link opens that answer and brings it into view', /if \(el instanceof HTMLDetailsElement\) el\.open = true;\s*el\.scrollIntoView/.test(ans) && ans.includes("window.addEventListener('hashchange', openNamed)"));
check('5f "Copy link" copies the full address, said as "Link copied"', ans.includes('`${window.location.origin}/help#${id}`') && ans.includes("say('Link copied')"));
check('5g the sitemap lists /help', /SITEMAP_PATHS = \[[^\]]*'\/help'[^\]]*\]/.test(read('src/lib/seo.ts')));
check('5h the sidebar: "Help", after Buy Tokens', /\{ href: '\/buy-tokens', label: 'Buy Tokens', icon: Coins, soon: false \},\s*\/\/[^\n]*\n\s*\{ href: '\/help', label: 'Help', icon: CircleHelp, soon: false \},/.test(read('src/components/layout/Sidebar.tsx')));
check('5i the header names the page "Help" (REV-HP nit: it ran only when the modules failed)', /'\/help': 'Help',/.test(read('src/components/layout/Header.tsx')));
check('5j a bad address such as /help#% cannot take the page down: no decodeURIComponent, and only a link name is looked up (REV-HP-L1)', !ans.includes('decodeURIComponent') && ans.includes('if (!/^[a-z0-9-]+$/.test(id)) return;'));
check('5k a second "Copy link" is said again: the line is cleared, then set (REV-HP nit)', /const say = \(text: string\) => \{\s*setSaid\(''\);/.test(ans));

// The Safari sentence (DESIGN design/tickets/kept-in-this-browser.md, HQ
// 2026-12-30-073; George's reading page section 1; HQ 2027-01-01-046): in
// "Where is my work kept?", just before its last sentence.
const kept = answers.find((a) => a.id === 'where-is-my-work');
check('5s "Where is my work kept?" says Safari also removes it after 7 days without a visit, just before "Download what you want to keep."', !!kept && H.answerText(kept).endsWith("clearing this site's data removes it. In Safari, on a Mac, iPhone or iPad, it is also removed after 7 days of using Safari without opening SpriteBrew. Download what you want to keep."), kept && H.answerText(kept).slice(-260));
check('5t the filter finds it by "Safari" and by "7 days"', H.filterHelp(content, 'safari').has('where-is-my-work') && H.filterHelp(content, '7 days').has('where-is-my-work'));

console.log(`\n${failed} failed`);
process.exit(failed ? 1 : 0);
