// scripts/privacy-rd-fix-test.mjs
//
// The Privacy Policy corrected (support/drafts/privacy-rd-training-fix.md,
// SUP draft 3, sha256 4b21c221; HQ 2026-12-29-089, -094, -107), and what
// rides with it: release 0.7.1 on the Updates page (the correction, and the
// Gallery's loops in HQ's words), DESIGN's upload line under the reference
// images (DESIGN 2026-12-29-084, approved HQ -086), and the signed-out
// Gallery (DESIGN -103 part 1, approved HQ -107). Words checked against the
// approved files, word for word. Run from the repo root:
// `node scripts/privacy-rd-fix-test.mjs`. Prints only case names and pass or fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.privacy-rd-fix-test', 'changelog.mjs');
let failed = 0;
function check(name, ok, note) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || note === undefined ? '' : ` (${JSON.stringify(note).slice(0, 300)})`}`);
  if (!ok) failed++;
}
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
/** A page's words as a reader sees them: tags out, JSX spacing and entities settled. */
const words = (src) => src
  .replace(/\{' '\}/g, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&apos;/g, "'")
  .replace(/\s+/g, ' ')
  .replace(/ ([.,;:])/g, '$1');

// ── 1. The privacy page ──
const privacy = read('src/app/privacy/page.tsx');
const P = words(privacy);
const S2 = "When you generate, your prompt, the style and size you chose, and any image you upload (a character to animate or a reference image) are sent to Retro Diffusion, which creates the art. We do not send them your name, email address or account id. Retro Diffusion's terms let it use prompts and uploaded images to train and improve its own models, if they are anonymized and cannot identify a person. Yours may be among them. The terms say it does not train on prompts or images that can identify a person. They let it use the art it creates to train and improve its own models. They also give Retro Diffusion a lasting license to what you send and what it makes, to run its service and to train its models. That license cannot be taken back, and Retro Diffusion can pass it on to others. That is up to Retro Diffusion, not us.";
check('1a section 2, first paragraph: draft 3, word for word', P.includes(S2));
check('1b the old claim is gone', !P.includes('does not train AI on your prompts or uploaded images'));
check('1c section 6: the pointer after the sentence that stays', P.includes('We do not use your prompts or images to train AI models. Retro Diffusion may; see section 2.'));
check('1d the pointer links to section 2', /<section id="what-you-create">\s*<h2[^>]*>2\. What you create<\/h2>/.test(privacy) && /href="#what-you-create"/.test(privacy));
check('1e the date: the day it ships (December 29, 2026)', P.includes('Last updated: December 29, 2026') && !P.includes('December 13, 2026'));

// ── 2. Release 0.7.1 ──
let log = null;
try {
  await build({ entryPoints: [path.join(ROOT, 'src/lib/changelog.ts')], bundle: true, format: 'esm', platform: 'node', outfile: OUT, logLevel: 'silent', tsconfig: path.join(ROOT, 'tsconfig.json') });
  log = await import(pathToFileURL(OUT).href);
} catch (err) {
  check('the changelog builds', false, String(err).slice(0, 200));
}
// 0.8.0 (ships 3, 4 and 5) came after it: scripts/updates-080-test.mjs.
const top = log?.RELEASES.find((r) => r.version === '0.7.1');
check('2a release 0.7.1, DEC 29, 2026, stays as written, between 0.8.0 and 0.7.0', top?.version === '0.7.1' && top?.date === 'DEC 29, 2026' && log?.RELEASES[log.RELEASES.indexOf(top) - 1]?.version === '0.8.0' && log?.RELEASES[log.RELEASES.indexOf(top) + 1]?.version === '0.7.0', top && { v: top.version, d: top.date });
const PRIV = 'Our Privacy Policy said the service that makes our art does not train AI on your prompts or uploaded images. Its terms, as updated on December 22, 2026, say otherwise: it may train its models on prompts and uploads that are anonymized and cannot identify a person, as well as on the art it makes, and its license to them is lasting. Our Privacy Policy now says so. SpriteBrew itself still does not train AI on anything you make or upload.';
const GAL = 'Animations in your Gallery no longer jump between pieces of the picture, at any size. If we can\'t tell where the frames are, the card shows the whole sheet, and the Slicer asks you for the size.';
check('2b first entry: "Privacy Policy corrected", the draft\'s words, "Privacy Policy" linked once to /privacy',
  top?.entries[0]?.title === 'Privacy Policy corrected' && top.entries[0].description === PRIV &&
  JSON.stringify(log.entrySegments(top.entries[0]).filter((s) => s.href)) === JSON.stringify([{ text: 'Privacy Policy', href: '/privacy' }]));
check('2c second entry: the Gallery\'s loops in HQ\'s words, "Gallery" linked once to /gallery',
  top?.entries[1]?.description === GAL && top.entries.length === 2 &&
  JSON.stringify(log.entrySegments(top.entries[1]).filter((s) => s.href)) === JSON.stringify([{ text: 'Gallery', href: '/gallery' }]));
const said = (top?.entries ?? []).map((e) => `${e.title} ${e.description}`).join(' ') + ` ${top?.title ?? ''}`;
check('2d no em dash and no supplier\'s name in the release', !said.includes('\u2014') && !/Retro Diffusion|retrodiffusion/i.test(said));

// ── 3. The upload line under the reference images ──
const refs = read('src/components/sprites/ReferenceImagesPanel.tsx');
const R = words(refs);
check('3a the line, word for word', R.includes('Uploads go to the service that makes the art, which may use them to train its models if they cannot identify a person. Privacy Policy'));
check('3b "Privacy Policy" links to section 2, in a new tab, muted at the form\'s 12 px floor',
  /<p className="mt-2 text-xs font-mono text-text-muted leading-relaxed">/.test(refs) &&
  /<a href="\/privacy#what-you-create" target="_blank" rel="noopener" className=\{TEXT_LINK\}>\s*Privacy Policy\s*<\/a>/.test(refs));
check('3c it sits in the open panel, after the drop zone or the images, before the error line',
  refs.indexOf('Uploads go to the service') > refs.indexOf('Add More') && refs.indexOf('Uploads go to the service') < refs.indexOf('{error && ('));

// ── 4. The signed-out Gallery ──
const gallery = read('src/app/gallery/page.tsx');
check('4a the line: "Sign in to see your gallery."; the old line is gone', /const SIGNED_OUT = 'Sign in to see your gallery\.';/.test(gallery) && !gallery.includes('Please sign in to view your gallery.'));
check('4b both signed-out paths use it', (gallery.match(/setError\(SIGNED_OUT\);/g) ?? []).length === 2);
// HQ 2026-12-29-134: "generate", not "make": the Gallery keeps generations,
// not editor work or uploads (REV -128's Low). It rides with "Edit".
const so = gallery.slice(gallery.indexOf('if (error === SIGNED_OUT) {'), gallery.indexOf('// Render: error'));
check('4c one "Sign in" button, the sidebar\'s modal sign-in, and the line under it; no "Try again"',
  /<SignInButton mode="modal">/.test(so) && (so.match(/Sign in\s*<\/button>/g) ?? []).length === 1 &&
  so.includes('Everything you generate while signed in is kept here.') && so.includes('text-[11px] font-mono text-text-muted') && !so.includes('Try again'));
check('4d the button is 44 px tall at least', /min-h-11/.test(so));
check('4e a real failure keeps its "Try again"', /if \(error\) \{[\s\S]{0,700}Try again/.test(gallery.slice(gallery.indexOf('// Render: error'))));
check('4f signed out comes before the error branch', gallery.indexOf('if (error === SIGNED_OUT) {') > 0 && gallery.indexOf('if (error === SIGNED_OUT) {') < gallery.indexOf('// Render: error'));

console.log(`\n${failed} failed`);
process.exit(failed ? 1 : 0);
