// scripts/words-2-test.mjs
//
// The second words change (HQ 2026-12-13-020; DESIGN 2026-12-13-021, -022;
// HQ 2026-12-14-002 ruling 1; COM 2026-12-14-002):
// - the 0.6.6 Updates entry without Retro Diffusion's name;
// - REV-L1: "recolor" on the homepage (REV 2026-12-12-023);
// - one h1 per page: the header's page title is not a heading (AUDIT
//   home-words-r1: two "Export" h1s);
// - links inside running text are underlined, keep their colour, and lift it
//   on hover (AUDIT terms-no-training-1 r1 L2; DESIGN -022): Terms, Privacy,
//   Refunds, /updates and the What's New pop-up;
// - showcase/: the measured sheet, its README and its check script.
// Run from the repo root: `node scripts/words-2-test.mjs`. Writes only its
// esbuild bundles, to local/.words-2-test (gitignored).

import { build } from 'esbuild';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.words-2-test');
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

let failed = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : ' ' + JSON.stringify(detail).slice(0, 400)}`);
  if (!ok) failed++;
};
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

// --- The 0.6.6 entry (DESIGN -021) ---
const log = await bundle('src/lib/changelog.ts', 'changelog');
const r066 = log.RELEASES.find((r) => r.version === '0.6.6');
const NEW_066 = "You still own what you make, but art made with SpriteBrew may not be used to train AI without written permission from the service that generates it. Our Privacy Policy now says what that service may do with the art, and the Terms name more of what is not allowed.";
check('w1 the 0.6.6 entry reads as DESIGN wrote it, with the same title, date and links', r066 && r066.entries.length === 1 && r066.entries[0].description === NEW_066
  && r066.entries[0].title === 'Terms and Privacy updated' && r066.date === 'DEC 13, 2026' && r066.title === 'TERMS AND PRIVACY'
  && JSON.stringify(r066.entries[0].links) === JSON.stringify([{ label: 'Privacy Policy', href: '/privacy' }, { label: 'Terms', href: '/terms' }]));
check('w1b no Updates entry names Retro Diffusion', log.RELEASES.every((r) => r.entries.every((e) => !/Retro Diffusion/i.test(e.description + e.title))));
check('w1c its links still find their words', JSON.stringify(log.entrySegments(r066.entries[0]).filter((s) => s.href).map((s) => s.text)) === '["Privacy Policy","Terms"]');

// --- REV-L1 ---
const walk = (dir) => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]));
const srcFiles = walk('src').filter((f) => /\.(tsx?|css)$/.test(f));
check('w2 the homepage says "recolor"; no "recolour" is left anywhere in src', /palettes and recolor\b/.test(read('src/app/page.tsx')) && srcFiles.every((f) => !/recolour/i.test(read(f))), srcFiles.filter((f) => /recolour/i.test(read(f))));

// --- REV-L2 and the badge (DESIGN 2026-12-14-011) ---
const home = read('src/app/page.tsx');
check('w9 the Four directions card promises no flip: "Get a walk in four directions with 4-Angle Walking."', /desc: 'Get a walk in four directions with 4-Angle Walking\.',/.test(home) && !/Flip it for free|Facing the wrong way/.test(home));
const badge = (home.match(/<div className="([^"]*)">\s*Most Popular/) ?? [])[1] ?? '';
check('w10 the homepage\'s "Most Popular" badge is 12 px, its offset and look kept', /\btext-xs\b/.test(badge) && !/text-\[\d+px\]/.test(badge) && /-top-2\.5/.test(badge) && /uppercase/.test(badge) && /tracking-wider/.test(badge) && /py-0\.5/.test(badge), badge);

// --- One h1 per page ---
const header = read('src/components/layout/Header.tsx');
check('w3 the header\'s page title is not a heading, and keeps its look', !/<h1\b/.test(header) && /<p className="text-sm font-mono font-medium text-text-primary tracking-wide">\s*\{title\}/.test(header));
const pages = ['src/app/page.tsx', 'src/app/export/page.tsx', 'src/app/upload/page.tsx', 'src/app/preview/page.tsx', 'src/app/resize/page.tsx', 'src/app/refund-policy/page.tsx', 'src/app/updates/page.tsx', 'src/app/terms/page.tsx', 'src/app/privacy/page.tsx'];
check('w3b each of these pages still has its own h1', pages.every((f) => /<h1\b/.test(read(f))), pages.filter((f) => !/<h1\b/.test(read(f))));

// --- Underlined links in running text (DESIGN -022) ---
const link = await bundle('src/lib/textLink.ts', 'textLink');
check('w4 one style for links in running text: amber, underlined 2 px below, a stronger amber on hover', link.TEXT_LINK === 'text-accent-amber underline underline-offset-2 hover:text-accent-amber-strong');
const html = async (file, name) => renderToStaticMarkup(React.createElement((await bundle(file, name)).default));
const anchors = (h) => [...h.matchAll(/<a\b[^>]*>/g)].map((m) => m[0]);
const styled = (a) => /class="[^"]*\btext-accent-amber\b/.test(a) && /class="[^"]*\bunderline\b/.test(a) && /class="[^"]*\bunderline-offset-2\b/.test(a) && /class="[^"]*hover:text-accent-amber-strong\b/.test(a) && !/hover:underline/.test(a);
for (const [file, name, min] of [['src/app/terms/page.tsx', 'terms', 4], ['src/app/privacy/page.tsx', 'privacy', 2], ['src/app/refund-policy/page.tsx', 'refunds', 1], ['src/app/updates/page.tsx', 'updates', 2]]) {
  const a = anchors(await html(file, name));
  check(`w5 ${name}: every link in its text is underlined and keeps its colour (${a.length})`, a.length >= min && a.every(styled), a.filter((x) => !styled(x)));
}
const wn = read('src/components/layout/WhatsNew.tsx');
check('w6 What\'s New: an entry\'s link uses the same style and still closes the pop-up', /<a key=\{k\} href=\{s\.href\} onClick=\{handleDismiss\} className=\{TEXT_LINK\}>/.test(wn));

// --- showcase/ (COM -002) ---
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, f))).digest('hex');
const files = fs.existsSync(path.join(ROOT, 'showcase')) ? fs.readdirSync(path.join(ROOT, 'showcase')).sort() : [];
// The showcase update (COM 2026-12-29-018, HQ -016 item 2): two knight sheets beside the wizard, the README and the check script replaced.
check('w7 showcase/ holds the five files and nothing else', JSON.stringify(files) === JSON.stringify(['README.md', 'check_sheet.py', 'knight-4direction-walk.png', 'knight-sword-swing.png', 'wizard-side-walk.png']), files);
check('w7b each is COM\'s file, byte for byte', files.length === 5 && sha('showcase/wizard-side-walk.png') === '02f662739fe381673e26a31c09e03c3bbe967ec6adbda5850253323585fced2c'
  && sha('showcase/knight-4direction-walk.png') === '0fc188f607a9ab132b6dd08ed92b810b5f4fab2ac714324b8498acd1e7d8400a' && sha('showcase/knight-sword-swing.png') === '26e73a5514b959324caab0be204ab0de247dbb8de6e9985b7a4775ff0a07e46c'
  && sha('showcase/check_sheet.py') === '2c5302cb9d482461d9a18df51afcb0193e0e1797d8e0e2a652a19f7aac184a2e' && sha('showcase/README.md') === 'f672f4b293c1bf38c6e67edb02b120c2f9cabd8d27adc5843789dfe8c035757c'); // the README gains the wizard's stutter line (HQ 2026-12-30-115, -131)
const readme = files.length ? read('showcase/README.md') : '';
check('w7c the README names no provider and no price, and has no em dash', readme.length > 0 && !/Retro Diffusion|\$|price/i.test(readme) && !readme.includes(String.fromCodePoint(0x2014)));

// --- The home H1 and the one-word logo (HQ 2026-12-14-016 ruling 4; DESIGN
// 2026-12-14-026 item 2, approved by HQ -029; ship waits for George's yes) ---
const homeSrc = read('src/app/page.tsx');
const h1 = (homeSrc.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1] || '';
const h1Text = h1.replace(/<br \/>/g, '|').replace(/\{'\\u00a0'\}|&nbsp;|\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
check('w11a the home H1 reads "SpriteBrew: / AI sprite sheet generator. / In minutes, not months." (DESIGN 2026-12-14-041 item 2)', h1Text === 'SpriteBrew:|AI sprite sheet generator.|In minutes, not months.', h1Text);
check('w11b "Pixel-perfect" is gone from the H1', !/Pixel-perfect/.test(h1));
check('w11c the H1 keeps its look (display font, amber), lines balanced, the largest size from lg only (DESIGN 2026-12-14-043)', /<h1 className="font-display text-lg sm:text-2xl lg:text-3xl text-\[#d4871c\] leading-relaxed text-balance"/.test(homeSrc));
check('w11d "AI sprite" cannot break after "AI"', /AI(\u00a0|\{'\\u00a0'\}|&nbsp;)sprite/.test(h1));
const logoSpan = (src) => (src.match(/<span className="font-display[^"]*">\s*Sprite[^<]*(?:<br \/>)?[^<]*Brew\s*<\/span>/) || [''])[0];
check('w12a the home nav logo is one word, on one line from 640 px, stacked below it by CSS only, as before in size and colour (DESIGN 2026-12-14-041 item 1)', /<span className="font-display text-xs text-\[#d4871c\] tracking-wide leading-tight whitespace-nowrap">Sprite<span className="max-sm:block">Brew<\/span><\/span>/.test(homeSrc), logoSpan(homeSrc));
check('w12d the home nav link is named "SpriteBrew"', /<Link href="\/" aria-label="SpriteBrew" className="flex items-center gap-2 pointer-coarse:min-h-11">/.test(homeSrc));
const side = read('src/components/layout/Sidebar.tsx');
check('w12b the sidebar logo is one word on one line, as before in size and colour', /<span className="font-display text-\[11px\] text-accent-amber leading-tight tracking-wide whitespace-nowrap">\s*SpriteBrew\s*<\/span>/.test(side), logoSpan(side));
check('w12c no "Sprite<br />Brew" is left in the app', !/Sprite<br \/>Brew/.test(homeSrc + side));

// --- /updates and What's New at 12 px at least (DESIGN 2026-12-14-041 item 5) ---
for (const [name, file] of [['/updates', 'src/app/updates/page.tsx'], ["What's New", 'src/components/layout/WhatsNew.tsx']]) {
  check(`w13 ${name} has no text below 12 px (no text-[9px], [10px] or [11px])`, !/text-\[(9|10|11)px\]/.test(read(file)));
}

// --- No em dash in the changed files ---
const dash = String.fromCodePoint(0x2014);
const changed = ['src/lib/changelog.ts', 'src/lib/textLink.ts', 'src/app/page.tsx', 'src/components/layout/Header.tsx', 'src/components/layout/Sidebar.tsx', 'src/components/layout/WhatsNew.tsx', 'src/app/terms/page.tsx', 'src/app/privacy/page.tsx', 'src/app/refund-policy/page.tsx', 'src/app/updates/page.tsx'];
check('w8 no em dash in the changed files', changed.every((f) => !fs.existsSync(path.join(ROOT, f)) || !read(f).includes(dash)));

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
