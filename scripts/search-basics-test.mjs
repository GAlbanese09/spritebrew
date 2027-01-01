// scripts/search-basics-test.mjs
//
// The site's search and share words (HQ room 2026-11-17-101, DESIGN's
// attachment to 2026-11-17-099): each public page carries its approved title
// and description, word for word; the share picture is the approved file;
// /gallery, /buy-tokens, /sign-in, /sign-up and /preview stay out of search
// (HQ 2026-12-14-016 ruling 3); the sitemap lists the public pages and no
// others, each with the newest release's date; the home page names SpriteBrew
// as an organization and a website. Reads the source, and runs seo.ts,
// changelog.ts and sitemap.ts from esbuild bundles in local/.search-basics-test
// (gitignored). Run from the repo root: `node scripts/search-basics-test.mjs`.

import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.search-basics-test');
async function bundle(entry, name) {
  const outfile = path.join(OUT, `${name}.mjs`);
  await build({
    entryPoints: [path.join(ROOT, entry)], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'silent',
    alias: { '@': path.join(ROOT, 'src') }, external: ['react', 'react-dom', 'next'],
  });
  return import(pathToFileURL(outfile).href + '?' + Date.now());
}

let failed = 0;
let passed = 0;
const check = (name, ok) => {
  if (ok) { passed++; console.log(`pass ${name}`); } else { failed++; console.log(`FAIL ${name}`); }
};
const read = (p) => readFileSync(p, 'utf8');
const DASH = String.fromCharCode(0x2014);

const seo = read('src/lib/seo.ts');
const APPROVED = {
  'src/lib/seo.ts': ['SpriteBrew: AI Sprite Sheet Generator for Pixel Art', 'Describe a character and get pixel art sprites and animated sprite sheets for your game. Slice, edit and export for Unity, Godot or GameMaker. Start free.'],
  'src/app/upload/layout.tsx': ['Sprite Sheet Slicer: Cut a Sheet into Frames | SpriteBrew', 'Upload a sprite sheet and slice it into frames by grid or automatically, then preview, edit and export them. Free, no account needed.'],
  'src/app/generate/layout.tsx': ['AI Pixel Art Sprite and Animation Generator | SpriteBrew', 'Describe a character and get a pixel art sprite, or animate it into a walk, idle or attack sprite sheet. Bring your own character too. Start free.'],
  'src/app/resize/layout.tsx': ['Free Pixel Art Resizer | SpriteBrew', 'Resize pixel art and sprite sheets without blurring. Shrink or grow by whole steps, free, no account, and your image never leaves your browser.'],
  'src/app/updates/page.tsx': ['Updates | SpriteBrew', 'Every SpriteBrew update, newest first.'],
  'src/app/terms/page.tsx': ['Terms of Service | SpriteBrew', 'The terms for using SpriteBrew: your account, the free tier, who owns what you make, refunds and acceptable use.'],
  'src/app/privacy/page.tsx': ['Privacy Policy | SpriteBrew', 'What SpriteBrew collects, why, the services it uses, and how to delete your data.'],
  'src/app/refund-policy/page.tsx': ['Refund Policy | SpriteBrew', 'When you can get a refund on SpriteBrew token purchases, the 14-day window, and how to ask for one.'],
  // DESIGN 2026-12-14-026 item 1, approved by HQ 2026-12-14-029.
  'src/app/editor/layout.tsx': ['Free Pixel Art Editor: Draw and Fix Sprites | SpriteBrew', 'Edit pixel art sprites in your browser: pencil, fill, select, line, color tools and Magic fix for specks. Start blank or open a PNG. Free, no account.'],
  'src/app/export/layout.tsx': ['Export Sprite Sheets for Unity, Godot and More | SpriteBrew', 'Export sprite sheets for Unity, Godot, GameMaker, RPG Maker or Aseprite, or as PNG frames. Aseprite files keep frames, tags and timing. Free, no account.'],
};
for (const [file, [title, description]] of Object.entries(APPROVED)) {
  const src = read(file);
  check(`1: ${file} carries its approved title`, src.includes(`'${title}'`));
  check(`2: ${file} carries its approved description`, src.includes(`'${description}'`));
  check(`3: ${file}: title within 60 and description within 155 characters, no em dash`, title.length <= 60 && description.length <= 155 && !title.includes(DASH) && !description.includes(DASH));
}

const PATTERN = {
  'src/app/gallery/layout.tsx': 'Gallery | SpriteBrew',
  'src/app/buy-tokens/layout.tsx': 'Buy Tokens | SpriteBrew',
  'src/app/preview/layout.tsx': 'Preview | SpriteBrew',
  'src/app/sign-in/layout.tsx': 'Sign In | SpriteBrew',
  'src/app/sign-up/layout.tsx': 'Sign Up | SpriteBrew',
};
for (const [file, title] of Object.entries(PATTERN)) {
  check(`4: ${file} is titled "{Page} | SpriteBrew"`, existsSync(file) && read(file).includes(`pageMetadata('${title}')`));
}

check('5a: /gallery is kept out of search', read('src/app/gallery/layout.tsx').includes('robots: NOINDEX'));
check('5b: /buy-tokens is kept out of search', read('src/app/buy-tokens/layout.tsx').includes('robots: NOINDEX'));
const KEPT_OUT = /gallery|buy-tokens|sign-in|sign-up|preview/;
for (const page of ['sign-in', 'sign-up', 'preview']) {
  check(`5e: /${page} is kept out of search (HQ 2026-12-14-016 ruling 3)`, read(`src/app/${page}/layout.tsx`).includes('robots: NOINDEX'));
}
const indexed = [...Object.keys(APPROVED).filter((f) => f !== 'src/lib/seo.ts'), ...Object.keys(PATTERN).filter((f) => !KEPT_OUT.test(f))];
check('5c: no other page is kept out of search', indexed.every((f) => !read(f).includes('NOINDEX')));
check('5f: /editor and /export stay in search (HQ 2026-12-14-016 ruling 3)', ['editor', 'export'].every((p) => indexed.includes(`src/app/${p}/layout.tsx`) && !read(`src/app/${p}/layout.tsx`).includes('robots')));
check('5d: NOINDEX is index false, follow true', /NOINDEX[^=]*=\s*\{\s*index: false, follow: true\s*\}/.test(seo));

const paths = (seo.match(/SITEMAP_PATHS = \[([^\]]*)\]/) || [])[1];
// /help since Dec 29 (DESIGN design/tickets/help-page.md section 2, approved HQ 2026-12-29-150);
// /ai-mark, the AI mark's reader (specs/ai-mark.md section 3: "in the sitemap");
// /lpc-to-godot, the LPC sheet to Godot page (HQ room 2026-12-29-407, scope call 5).
const PUBLIC = ['/', '/upload', '/generate', '/resize', '/updates', '/terms', '/privacy', '/refund-policy', '/editor', '/export', '/help', '/ai-mark', '/lpc-to-godot'];
check('6a: the sitemap lists the thirteen public pages (with /editor, /export, /help, /ai-mark and /lpc-to-godot), no others', paths && JSON.stringify(paths.split(',').map((s) => s.trim().replace(/'/g, ''))) === JSON.stringify(PUBLIC));

// 6c to 6f: every sitemap entry carries the newest dated release's day, worked
// out here on its own from the changelog's text ("DEC 13, 2026" is 2026-12-13;
// "May 2026" and "Earlier" have no day and are passed over).
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const dayOf = (d) => {
  const m = /^([A-Za-z]{3}) (\d{1,2}), (\d{4})$/.exec(d);
  if (!m || MONTHS.indexOf(m[1].toUpperCase()) < 0) return null;
  return `${m[3]}-${String(MONTHS.indexOf(m[1].toUpperCase()) + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
};
const firstDay = [...read('src/lib/changelog.ts').matchAll(/date: '([^']*)'/g)].map((m) => dayOf(m[1])).find(Boolean);
let siteMap = [];
try { siteMap = (await bundle('src/app/sitemap.ts', 'sitemap')).default(); } catch (e) { console.log(String(e)); }
// 0.9.0's day is the day ship 7 goes live, which BUILD's push line writes
// (HQ 2027-01-01-018), so the pin is that it is found and after 0.8.0's.
check('6c: the newest dated release in the changelog is found (release 0.9.0, the day ship 7 goes live, after 0.8.0\'s JAN 1, 2027)', typeof firstDay === 'string' && firstDay > '2027-01-01' && firstDay === dayOf(/version: '0\.9\.0',\s*date: '([^']*)'/.exec(read('src/lib/changelog.ts'))?.[1] ?? ''), firstDay);
check('6d: every sitemap entry has that day as its lastModified', siteMap.length === PUBLIC.length && siteMap.every((e) => e.lastModified === firstDay));
check('6e: the sitemap\'s addresses are the public pages on the bare domain', JSON.stringify(siteMap.map((e) => e.url)) === JSON.stringify(PUBLIC.map((p) => (p === '/' ? 'https://spritebrew.com' : 'https://spritebrew.com' + p))));
let lib = {};
try { lib = await bundle('src/lib/changelog.ts', 'changelog'); } catch (e) { console.log(String(e)); }
const latest = lib.latestReleaseDay;
check('6f: latestReleaseDay passes over undated releases and pads the day', typeof latest === 'function'
  && latest([{ date: 'Earlier' }, { date: 'May 2026' }, { date: 'OCT 5, 2026' }, { date: 'SEP 30, 2026' }]) === '2026-10-05'
  && latest([{ date: 'Earlier' }]) === undefined && latest([{ date: 'Dec 13, 2026' }]) === '2026-12-13' && latest([{ date: 'XYZ 1, 2026' }]) === undefined);
check('6b: robots allows all and names the sitemap', /allow: '\/'/.test(read('src/app/robots.ts')) && read('src/app/robots.ts').includes("SITE_URL + '/sitemap.xml'"));

const png = readFileSync('public/og-share.png');
check('7a: the share picture is the approved file (sha256 b49fd457)', createHash('sha256').update(png).digest('hex') === 'b49fd457150fd71cc725601f416681f3ce7604ac06a3cb19f8a00ab86d6cce6e');
check('7b: it is a 1200 by 630 PNG', png.readUInt32BE(16) === 1200 && png.readUInt32BE(20) === 630);
check('7c: every page shares it, with its approved alt text', seo.includes("url: '/og-share.png'") && seo.includes("alt: 'SpriteBrew: a 16-frame pixel art wizard walk sheet, beside the words AI sprite sheet generator for pixel art.'"));
check('7d: the share card follows each page\'s own words', /openGraph: \{[^}]*title, description, images: \[SHARE_IMAGE\]/.test(seo) && /twitter: \{ card: 'summary_large_image', title, description, images: \[SHARE_IMAGE\]/.test(seo));

const home = read('src/app/page.tsx');
check('8a: the home page carries its structured data', home.includes('application/ld+json') && home.includes('HOME_JSON_LD'));
const jsonLd = (seo.match(/HOME_JSON_LD = \{[\s\S]*?\n\};/) || [''])[0];
check('8b: the structured data claims no rating or review', jsonLd.length > 0 && !/aggregateRating|ratingValue|"?review"?\s*:/i.test(jsonLd));
check('8c: the structured data makes no price claim (AUDIT search-basics-r1, L1)', jsonLd.length > 0 && !/offers|price/i.test(jsonLd));
check('9: the old shared title is gone from the source', !/AI-Powered Pixel Art Sprite Sheets/.test(read('src/app/layout.tsx')));

// 10: the home page names SpriteBrew as an organization and as a website
// (HQ 2026-12-14-016 ruling 3): its logo, and sameAs for the GitHub repo only.
let seoLib = {};
try { seoLib = await bundle('src/lib/seo.ts', 'seo'); } catch (e) { console.log(String(e)); }
const graph = (seoLib.SITE_JSON_LD && seoLib.SITE_JSON_LD['@graph']) || [];
const org = graph.find((n) => n['@type'] === 'Organization') || {};
const site = graph.find((n) => n['@type'] === 'WebSite') || {};
check('10a: the site structured data is schema.org with two nodes', !!seoLib.SITE_JSON_LD && seoLib.SITE_JSON_LD['@context'] === 'https://schema.org' && graph.length === 2);
check('10b: the Organization is SpriteBrew at the bare domain', org.name === 'SpriteBrew' && org.url === 'https://spritebrew.com' && org['@id'] === 'https://spritebrew.com/#organization');
check('10c: its logo is the 180 px app icon', org.logo === 'https://spritebrew.com/apple-icon.png');
const icon = readFileSync('src/app/apple-icon.png');
check('10d: that icon is a square PNG of at least 112 px', icon.readUInt32BE(16) === icon.readUInt32BE(20) && icon.readUInt32BE(16) >= 112);
check('10e: sameAs names the GitHub repo only', JSON.stringify(org.sameAs) === JSON.stringify(['https://github.com/GAlbanese09/spritebrew']));
check('10f: the WebSite is SpriteBrew at the bare domain, published by the Organization', site.name === 'SpriteBrew' && site.url === 'https://spritebrew.com' && site['@id'] === 'https://spritebrew.com/#website' && !!site.publisher && site.publisher['@id'] === org['@id']);
const siteLd = JSON.stringify(seoLib.SITE_JSON_LD || {});
check('10g: no rating, review, price or search box claimed', siteLd.length > 2 && !/aggregateRating|ratingValue|review|offers|price|SearchAction/i.test(siteLd));
check('10h: the home page renders it beside the app\'s data', home.includes('JSON.stringify(SITE_JSON_LD)') && home.includes('JSON.stringify(HOME_JSON_LD)'));

console.log(`[search-basics-test] ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
