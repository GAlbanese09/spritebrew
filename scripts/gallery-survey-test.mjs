// scripts/gallery-survey-test.mjs
//
// The Gallery's survey link (HQ 2026-12-03-005, -040; DESIGN -006, in
// George's words): "Tell us what to make next" opens the one-question Tally
// form in a new tab, with the helper line "One question. No name or email
// needed.", under the Gallery heading (loading and loaded) and in the empty
// state. Renders src/components/gallery/SurveyLink.tsx with react-dom/server
// (bundled by esbuild into local/.gallery-survey-test/, gitignored) and reads
// the Gallery page's source. Run from the repo root:
// `node scripts/gallery-survey-test.mjs`.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let failed = 0;
const check = (name, ok, info) => { console.log(`${ok ? 'pass' : 'FAIL'}  ${name}`); if (!ok) { failed++; if (info !== undefined) console.log('      ', JSON.stringify(info).slice(0, 600)); } };

const URL_ = 'https://tally.so/r/X5W2vO';
const FILE = 'src/components/gallery/SurveyLink.tsx';
const exists = fs.existsSync(path.join(ROOT, FILE));
check('1 the link has its own component', exists);

let html = '';
if (exists) {
  const OUT_DIR = path.join(ROOT, 'local', '.gallery-survey-test');
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const entry = path.join(OUT_DIR, 'entry.tsx');
  fs.writeFileSync(entry, `import { renderToStaticMarkup } from 'react-dom/server';\nimport SurveyLink from ${JSON.stringify(path.join(ROOT, FILE))};\nexport const html = renderToStaticMarkup(<SurveyLink />);\n`);
  const outfile = path.join(OUT_DIR, 'entry.mjs');
  await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', jsx: 'automatic', outfile, logLevel: 'silent',
    external: ['react', 'react-dom', 'react/jsx-runtime', 'lucide-react'], alias: { '@': path.join(ROOT, 'src') } });
  ({ html } = await import(pathToFileURL(outfile).href + `?t=${Date.now()}`));
}
const a = html.match(/<a\b[^>]*>[\s\S]*?<\/a>/)?.[0] ?? '';
const attr = (n) => a.match(new RegExp(`\\s${n}="([^"]*)"`))?.[1];
check('2 one link, to the survey form', (html.match(/<a\b/g) ?? []).length === 1 && attr('href') === URL_, { a });
check('3 it opens in a new tab, with no opener and no referrer', attr('target') === '_blank' && /\bnoopener\b/.test(attr('rel') ?? '') && /\bnoreferrer\b/.test(attr('rel') ?? ''), { rel: attr('rel') });
check('4 its accessible name says where it goes', attr('aria-label') === 'Tell us what to make next (opens a Tally form in a new tab)');
check('5 its words, and a small icon hidden from screen readers', a.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, '').trim() === 'Tell us what to make next' && /<svg[^>]*aria-hidden="true"/.test(a), { a });
const text = html.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
check('6 the helper line after it, in DESIGN\'s words', text === 'Tell us what to make next One question. No name or email needed.', { text });
const cls = (attr('class') ?? '').split(/\s+/);
check('7 the target: 24 px with a mouse, 44 px by touch', cls.includes('min-h-6') && cls.includes('pointer-coarse:min-h-11'), { cls });
check('8 the site\'s link style (amber, underlined) and its focus ring', cls.includes('text-accent-amber') && cls.includes('underline') && cls.includes('focus-visible:outline-2') && cls.includes('focus-visible:outline-accent-amber'), { cls });
const p = html.match(/^<p\b[^>]*>/)?.[0] ?? '';
check('9 14 px text, the helper muted', /\btext-sm\b/.test(p) && /\btext-text-muted\b/.test(p), { p });
// The link and the helper are two flex items that wrap whole: on a phone the
// helper goes under the link as one line, never split around a 44 px row.
check('9b the link and its helper wrap as two whole items', /\bflex\b/.test(p) && /\bflex-wrap\b/.test(p) && /\bitems-center\b/.test(p) && /<\/a> <span>One question\. No name or email needed\.<\/span><\/p>$/.test(html), { p });
check('10 no em dash', !html.includes('—') && !(exists && read(FILE).includes('—')));

// The page: under the heading while loading and when loaded, and in the empty state.
const page = read('src/app/gallery/page.tsx');
check('11 the page imports it', /^import SurveyLink from '@\/components\/gallery\/SurveyLink';$/m.test(page));
const loading = page.slice(page.indexOf('// Render: loading.'), page.indexOf('// Render: error'));
const empty = page.slice(page.indexOf('// Render: empty'), page.indexOf('// What Clear says while it counts'));
const loaded = page.slice(page.indexOf('// What Clear says while it counts'));
check('12 while loading: under the heading', /<h1 className="text-2xl font-bold text-text-primary">Your Gallery<\/h1>\s*<p className="text-sm text-text-secondary mt-1" aria-hidden="true">&nbsp;<\/p>\s*<SurveyLink \/>/.test(loading));
check('13 loaded: under the heading and its count line', /<h1 className="text-2xl font-bold text-text-primary">Your Gallery<\/h1>\s*<p className="text-sm text-text-secondary mt-1">\s*\{countLine\(entries\.length, cursor !== null, total\)\}\s*<\/p>\s*<SurveyLink \/>/.test(loaded));
check('14 empty: after Go to Generate, where new accounts land', /<\/Link>\s*<SurveyLink className="justify-center text-center" \/>\s*<\/div>\s*<\/div>\s*\);/.test(empty));
check('15 nowhere else on the page', (page.match(/<SurveyLink\b/g) ?? []).length === 3);

console.log(`\n${failed ? `${failed} failed` : 'all pass'}`);
process.exit(failed ? 1 : 0);
