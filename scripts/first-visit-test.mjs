// scripts/first-visit-test.mjs
//
// Offline tests for "the first visit leads to Generate" (DESIGN
// design/first-visit.md draft 2, which carries HQ 2026-12-24-104's two changes). Run from the
// repo root: `node scripts/first-visit-test.mjs`.
//
// 1. The words: the window's body from the reward's own amount, the count
//    from Retro Arcade's cost, "sprite" for one, nothing about it under one.
// 2. The focus decisions: on arrival at /generate, and Tab inside the window.
// 3. The window (source pins): no 5 second close on sign-up, the others'
//    timers as they were; the main button, "Maybe later", Escape and the
//    backdrop; focus held inside and given back; the page behind inert; the
//    queue held while the person is taken to /generate; reduced motion.
// 4. The home page: "Open App" goes to /generate; the hero line and the
//    Free box's line take the computed count (HQ 2026-12-26-004).
//
// The harness writes only its esbuild bundle, to local/.first-visit-test
// (gitignored), and prints only case names and pass or fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.first-visit-test');
await build({
  entryPoints: { fv: path.join(ROOT, 'src/lib/firstVisit.ts') },
  bundle: true, platform: 'node', format: 'esm', outdir: OUT, logLevel: 'silent',
  tsconfig: path.join(ROOT, 'tsconfig.json'), outExtension: { '.js': '.mjs' },
}).catch(() => {});
let f = {};
try { f = await import(pathToFileURL(path.join(OUT, 'fv.mjs')).href); } catch { /* not built yet: each case fails alone */ }
const read = (p) => { try { return fs.readFileSync(path.join(ROOT, p), 'utf8'); } catch { return ''; } };

let failed = 0;
function check(name, ok) {
  if (typeof ok === 'function') {
    try { ok = ok(); } catch { ok = false; }
  }
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}`);
  if (!ok) failed++;
}

const constants = read('src/lib/constants.ts');
const BONUS = Number((constants.match(/export const SIGNUP_BONUS_TOKENS = (\d+);/) || [])[1]);
const registry = read('src/lib/styleRegistry.ts');
const retro = (registry.match(/id: 'fast-retro'[\s\S]*?\n  \},/) || [''])[0];
const RETRO = Number((retro.match(/tokenCost: (\d+)/) || [])[1]);

// 1. The words
check('1a the heading, the two buttons', () => f.WELCOME_HEADING === 'Welcome to SpriteBrew' && f.FIRST_SPRITE_LABEL === 'Make your first sprite' && f.MAYBE_LATER_LABEL === 'Maybe later');
check('1b the count is the tokens over Retro Arcade\'s cost, rounded down', () => RETRO > 0 && f.retroCount(BONUS) === Math.floor(BONUS / RETRO) && f.retroCount(RETRO * 2 + 1) === 2 && f.retroCount(0) === 0 && f.retroCount(-5) === 0);
check('1c the body for the sign-up bonus, word for word (HQ -104: "Here are", from the reward\'s amount)', () => f.welcomeBody(BONUS) === `Here are ${BONUS} tokens, enough for ${Math.floor(BONUS / RETRO)} Retro Arcade sprites. Describe a character, press Generate, and see what comes back.`);
check('1d for one sprite, "sprite"', () => f.welcomeBody(RETRO) === `Here are ${RETRO} tokens, enough for 1 Retro Arcade sprite. Describe a character, press Generate, and see what comes back.`);
check('1e under one sprite (4, and 0), no "enough for"', () => f.welcomeBody(RETRO - 1) === `Here are ${RETRO - 1} tokens. Describe a character, press Generate, and see what comes back.` && f.welcomeBody(0) === 'Here are 0 tokens. Describe a character, press Generate, and see what comes back.' && f.welcomeBody(1) === 'Here are 1 token. Describe a character, press Generate, and see what comes back.');
check('1f never "You have", no promise beyond a result, no em dash', () => !/You have/.test(f.welcomeBody(BONUS)) && !/\u2014/.test(f.welcomeBody(BONUS)) && !/\u2014/.test(read('src/lib/firstVisit.ts')));
check('1g "3 Retro Arcade sprites", "1 Retro Arcade sprite"', () => f.retroSprites(3) === '3 Retro Arcade sprites' && f.retroSprites(1) === '1 Retro Arcade sprite');

// 2. The focus decisions
check('2a on arrival: the first field when it is there', () => f.arrivalFocus({ hasField: true, hasTabs: true, waitedMs: 0 }) === 'field');
check('2b another tab open (the tabs show, no field): the main heading', () => f.arrivalFocus({ hasField: false, hasTabs: true, waitedMs: 100 }) === 'heading');
check('2c the page not shown yet: wait, then give up quietly after 3 s', () => f.arrivalFocus({ hasField: false, hasTabs: false, waitedMs: 2999 }) === 'wait' && f.arrivalFocus({ hasField: false, hasTabs: false, waitedMs: 3000 }) === 'give-up' && f.FIRST_FIELD_WAIT_MS === 3000);
check('2d Tab and Shift+Tab cycle between the two buttons', () => f.trapStep(0, 2, false) === 1 && f.trapStep(1, 2, false) === 0 && f.trapStep(0, 2, true) === 1 && f.trapStep(1, 2, true) === 0 && f.trapStep(-1, 2, false) === 0 && f.trapStep(-1, 2, true) === 1);
check('2f (r1 L2) the queue waits only while the person is still on the page they left for /generate', () => f.queueWaits({ for: '/generate', from: '/upload' }, '/upload') === true && f.queueWaits({ for: '/generate', from: '/upload' }, '/generate') === false && f.queueWaits({ for: '/generate', from: '/upload' }, '/gallery') === false && f.queueWaits({ for: null, from: null }, '/upload') === false);
check('2g (r1 L2) at the next page the hold ends; on /generate focus goes now; elsewhere the focus is dropped', () => {
  const h = { for: '/generate', from: '/upload' };
  const a = f.arrivalStep(h, '/generate', true), b2 = f.arrivalStep(h, '/gallery', true), c = f.arrivalStep(h, '/upload', true), d = f.arrivalStep({ for: null, from: null }, '/generate', false);
  return a.release && a.focusNow && a.dropFocus && b2.release && !b2.focusNow && b2.dropFocus && !c.release && !c.focusNow && !c.dropFocus && !d.release && !d.focusNow;
});
check('2e where it leads', () => f.GENERATE_PATH === '/generate' && f.FIRST_FIELD_ID === 'create-prompt');

// 3. The window
{
  const md = read('src/components/rewards/RewardModal.tsx');
  check('3a sign-up has no 5 second close; the receipt line as it was', /if \(!current \|\| isReceiptReward\(current\)\) return;\s*if \(current\.type === 'signup'\) return;/.test(md));
  check('3b sign-up\'s words: the heading, the body from the reward\'s amount, no beer', /\{WELCOME_HEADING\}/.test(md) && /welcomeBody\(current\.amount\)/.test(md) && !/\u{1F37A}/u.test(md) && !/Welcome to SpriteBrew!/.test(md));
  check('3c the main button "Make your first sprite" and "Maybe later", 44 px by touch', /\{FIRST_SPRITE_LABEL\}/.test(md) && /\{MAYBE_LATER_LABEL\}/.test(md) && (md.match(/pointer-coarse:min-h-11/g) || []).length >= 2);
  check('3d the main button: on /generate it closes and puts focus in the field; elsewhere it goes to /generate', /pathname === GENERATE_PATH/.test(md) && /router\.push\(GENERATE_PATH\)/.test(md) && /getElementById\(FIRST_FIELD_ID\)/.test(md));
  check('3e Escape and the backdrop do what "Maybe later" does', /e\.key === 'Escape'/.test(md) && /onClick=\{signup \? later : handleDismiss\}/.test(md));
  // REV-L1 (first-visit-rev.md): Escape's branch itself calls later(), so a
  // handler that stops calling it fails here.
  check('3e2 (REV-L1) Escape calls later(): the default is stopped, later() runs, and nothing else follows', /if \(e\.key === 'Escape'\) \{\s*e\.preventDefault\(\);\s*later\(\);\s*return;\s*\}/.test(md));
  check('3f focus starts on the main button', /mainRef\.current\?\.focus\(\);/.test(md));
  check('3f2 Tab and Shift+Tab are held: the default move is stopped and the next button is focused by trapStep', /if \(e\.key !== 'Tab'\) return;[\s\S]{0,240}e\.preventDefault\(\);\s*const at = order\.indexOf\(document\.activeElement as HTMLButtonElement\);\s*order\[trapStep\(at, order\.length, e\.shiftKey\)\]\?\.focus\(\);/.test(md));
  check('3f3 focus goes back: the opener is kept when the window opens, and focused again when it closes', /openerRef\.current = document\.activeElement instanceof HTMLElement \? document\.activeElement : null;/.test(md) && /const opener = openerRef\.current;\s*setCurrent\(null\);\s*requestAnimationFrame\(\(\) => \{\s*if \(opener && opener\.isConnected && opener !== document\.body\) opener\.focus\(\);\s*else focusHeading\(\);/.test(md));
  check('3g the page behind is inert while it shows (aria-hidden where inert is missing)', /setAttribute\('inert'/.test(md) && /'aria-hidden'/.test(md) && /createPortal\(/.test(md));
  check('3h the body describes the dialog', /aria-describedby=\{signup \? bodyId : undefined\}/.test(md) && /id=\{bodyId\}/.test(md));
  check('3h2 (r1 L1) the sign-up window is named by its heading, not by "+15"', /aria-labelledby=\{signup \? headingId : 'reward-modal-title'\}/.test(md) && /<h2 id=\{headingId\}[^>]*>\{WELCOME_HEADING\}<\/h2>/.test(md));
  check('3i the queue waits while the person is taken to /generate (queueWaits, before any dequeue)', /if \(queueWaits\(held, pathname\)\) return;\s*if \(!current && pendingRewards\.length > 0\)/.test(md) && /held\.for = GENERATE_PATH;\s*held\.from = pathname;\s*focusOnArrival = true;\s*router\.push\(GENERATE_PATH\);/.test(md));
  check('3j at the next page: the hold ends and, on /generate, focus goes to the first field by arrivalFocus, checked every 100 ms', /const step = arrivalStep\(held, pathname, focusOnArrival\);/.test(md) && /if \(step\.focusNow\) return focusFirstField\(\);/.test(md) && /arrivalFocus\(\{ hasField: !!field/.test(md) && /setInterval\(/.test(md));
  check('3k the pop-in and the glow stop under prefers-reduced-motion: all four animations off when still', /const REDUCE_QUERY = '\(prefers-reduced-motion: reduce\)';/.test(md) && /const still = signup && reduceMotion;/.test(md) && (md.match(/animation: still \? undefined : 'reward(BackdropFadeIn|CardPopIn|CoinBounce|AmountGlow)/g) || []).length === 4);
  check('3l the other rewards keep their words and button', /case 'early_adopter':/.test(md) && /case 'email_list':/.test(md) && /Awesome, let me brew →/.test(md));
  check('3m no em dash in the window', !/\u2014/.test(md));
}

// 4. The home page
{
  const home = read('src/app/page.tsx');
  const openApp = (home.match(/<Link\s+href="([^"]+)"[^>]*>\s*Open App\s*<\/Link>/) || [])[1];
  check('4a "Open App" goes to /generate', openApp === '/generate');
  check('4b the hero line takes the computed count from SIGNUP_BONUS_TOKENS', /Start free with \{SIGNUP_BONUS_TOKENS\} tokens, enough for \{retroSprites\(retroCount\(SIGNUP_BONUS_TOKENS\)\)\}, and more every day you visit\. No credit card required\./.test(home));
  check('4c ...which reads as before with today\'s constants', () => `enough for ${f.retroSprites(f.retroCount(BONUS))},` === 'enough for 3 Retro Arcade sprites,');
  check('4d the Free box\'s line takes the same computed count; no typed "3" is left', /`Enough for \$\{retroSprites\(retroCount\(SIGNUP_BONUS_TOKENS\)\)\} on your first visit`/.test(home) && !/'Enough for 3 Retro Arcade sprites on your first visit'/.test(home));
}

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log('\nall passed');
