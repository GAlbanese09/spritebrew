// scripts/copy-lines-test.mjs
//
// Pins for small copy changes that have no test of their own. Reads the
// files and checks the words; writes nothing. Run from the repo root:
// `node scripts/copy-lines-test.mjs`.
//
// 1. README: the official-site line (HQ 2026-11-17-235, 2026-11-18-008); no
//    count of styles, which went stale (COM 2026-11-18-016); no hidden style
//    in its list.
//    The style list matches OFFERED_STYLES by category; the name-and-logo
//    notice (HQ 2026-11-18-064).
// 2. The generation poll's 8-minute stop says DESIGN's words (HQ
//    2026-11-18-008).

import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
const check = (name, ok) => {
  if (ok) { pass++; console.log(`pass  ${name}`); } else { fail++; console.log(`FAIL  ${name}`); }
};

const readme = read('README.md');
// The words since the README rewrite George approved (HQ 2026-12-01-199);
// the meaning HQ approved on Nov 17 (2026-11-17-235) stands.
check('1a: README says the only official site is spritebrew.com', readme.includes('**[spritebrew.com](https://spritebrew.com)** is the only official SpriteBrew site.'));
check('1b: README gives no count of styles', !/\b\d+ (?:visual )?styles\b/i.test(readme) && !/\b\d+ categories\b/i.test(readme));
check('1c: README does not list the hidden 8-Direction Rotation', !readme.includes('8-Direction Rotation'));

// 1d to 1f: the README's style table is the styles Create offers, by
// category (AUDIT small-fixes-1 r1 Low 1), and the name-and-logo notice is
// in, word for word (HQ 2026-11-18-064).
{
  const { buildSync } = await import('esbuild');
  const out = path.join(ROOT, 'local', '.copy-lines-test', 'styleRegistry.cjs');
  buildSync({ entryPoints: [path.join(ROOT, 'src/lib/styleRegistry.ts')], bundle: true, format: 'cjs', platform: 'node', outfile: out, logLevel: 'silent' });
  const { createRequire } = await import('node:module');
  const { OFFERED_STYLES } = createRequire(import.meta.url)(out);
  // The style table under "### Generate": one row per category.
  const HEAD = { characters: 'Characters', items: 'Items', tiles: 'Tiles', ui: 'UI', animations: 'Animations' };
  const at = readme.indexOf('### Generate');
  const section = at < 0 ? '' : readme.slice(at, readme.indexOf('\n### ', at + 5));
  const listed = {};
  for (const m of section.matchAll(/^\| ([^|]+?) \| ([^|]+?) \|$/gm)) {
    if (m[1] === 'Kind' || /^-+$/.test(m[1])) continue;
    listed[m[1]] = m[2].split(', ');
  }
  const want = {};
  for (const s of OFFERED_STYLES) (want[HEAD[s.category] ?? s.category] ??= []).push(s.label);
  check('1d: every category Create offers has its line, in the registry\'s order',
    JSON.stringify(Object.keys(listed)) === JSON.stringify(Object.keys(want)));
  check('1e: each line names exactly the labels Create offers, in order',
    Object.keys(want).every((k) => JSON.stringify(listed[k]) === JSON.stringify(want[k])));
  check('1f: the name-and-logo notice, word for word',
    readme.includes('Name and logo. The SpriteBrew name and logo are not covered by the AGPL-3.0 license. A copy or changed version of this code must use its own name and logo, and must not suggest it is SpriteBrew or comes from us (AGPL-3.0 section 7(e)).'));
}

const poll = read('src/hooks/useGenerationPoll.ts');
check('2a: the 8-minute stop says DESIGN\'s words', poll.includes("'This is taking much longer than usual. If it finishes, it will be in your gallery. If your balance looks wrong after a day, contact support.'"));
check('2b: ... and no longer promises the tokens back', !poll.includes('If it fails, your tokens come back automatically.'));

const DASH = String.fromCharCode(0x2014);
check('3: no em dash in this test or anywhere in the README', !read('scripts/copy-lines-test.mjs').includes(DASH) && !readme.includes(DASH));

// 4. The tests that look for an em dash write it as an escape, never the
//    character (HQ 2026-11-25-137, 2026-11-30-001).
check('4: changelog, landing and muted-text tests hold no em dash character',
  ['scripts/changelog-test.mjs', 'scripts/landing-test.mjs', 'scripts/muted-text-test.mjs'].every((f) => !read(f).includes(DASH)));

// 5. The README's roadmap names no isometric style that Create does not
//    offer (AUDIT 2026-11-30-043 L6).
check('5: the README roadmap names no "existing isometric style"', !/existing isometric style/i.test(read('README.md')));

// 6. The privacy page's counting paragraph, word for word (DESIGN
//    2026-12-03-006 with "views" dropped, George's word in HQ -040; first
//    HQ 2026-11-30-063), beside the generation records, with a new date.
//    It replaces the older counting line.
{
  const pv = read('src/app/privacy/page.tsx');
  const flat = pv.replace(/\s+/g, ' ');
  const PARA = 'We also use these records to count, in totals only, how many accounts create something and what kinds of sprites people ask for: subjects (such as elves or dragons), styles and sizes. For subjects, a script counts keywords in the prompt text saved with your gallery entries. No one reads individual prompts for this, and any group smaller than 10 accounts is counted as &quot;other&quot;. Prompts you delete are not counted. We use these totals to decide what to improve and what to make next, and we share only the totals, never prompts or anything that identifies you.';
  const OLD = 'We also use these generation records to count, in totals only, how many accounts create something, so we can decide what to improve. We do not look at individual accounts for this.';
  const at = flat.indexOf(PARA);
  const records = flat.indexOf('To find and fix failures, we record each generation&apos;s progress');
  check('6a: the privacy page holds the counting paragraph word for word, in its own <p>', at > 0 && flat.slice(at - 4, at) === '<p> ' && flat.slice(at + PARA.length, at + PARA.length + 5) === ' </p>');
  check('6b: it follows the generation records paragraph', records > 0 && at > records && at - records < 700);
  check('6c: the older counting line is gone, and the page claims no "views"', !flat.includes(OLD) && !/\bviews\b/i.test(flat));
  // Moved again by the Terms change (specs/terms-no-training.md 1.6); its ship
  // date is pinned in scripts/terms-no-training-test.mjs.
  check('6d: the page\'s last updated date moved', !/Last updated: December (1|3), 2026/.test(pv) && /Last updated: [A-Z][a-z]+ \d{1,2}, \d{4}/.test(pv));
  // The follow-ons (DESIGN -006), then the support inbox (piece G, DESIGN's
  // privacy-words.md): the feedback form is retired, so Tally runs only the
  // survey. The new section 4 and 5 words are pinned in inbox-privacy-test.
  check('6e: section 4 names the survey, and no feedback form', flat.includes('If you answer our survey, your answers are collected by Tally.') && !flat.includes('through our feedback form,') && !flat.includes('our feedback and survey forms'));
  check('6f: the services list names it too', flat.includes('<strong className="text-text-primary">Tally</strong> (tally.so): our survey form.') && !flat.includes('(tally.so): the feedback form.'));
  check('6g: section 6 still says prompts and images do not train AI models', flat.includes('We do not use your prompts or images to train AI models'));
  check('6h: no em dash on the page', !pv.includes(DASH));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
