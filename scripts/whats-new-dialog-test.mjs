// scripts/whats-new-dialog-test.mjs
//
// Offline pins for the What's New pop-up as a dialog (PILOT 2026-11-25-135;
// DESIGN 2026-11-30-027 item 3) and for the two dead bits (item 4). Run from
// the repo root: `node scripts/whats-new-dialog-test.mjs`. Reads files only.

import fs from 'node:fs';
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const ROOT = process.cwd();
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let failed = 0;
const check = (name, ok) => { console.log(`${ok ? 'pass' : 'FAIL'}  ${name}`); if (!ok) failed++; };

const wn = read('src/components/layout/WhatsNew.tsx');

// ── 1. A dialog, named by its heading ──
const labelled = wn.match(/aria-labelledby="([^"]+)"/);
check('the panel is a modal dialog', /role="dialog"/.test(wn) && /aria-modal="true"/.test(wn));
check('it is named by its heading', Boolean(labelled) && new RegExp(`<h2 id="${labelled?.[1]}"`).test(wn));

// ── 2. Escape closes it, as "Got it!" does ──
check('Escape dismisses it', /e\.key === 'Escape'[\s\S]{0,80}handleDismiss\(\)/.test(wn));

// ── 3. Focus: starts on "Got it!", stays inside, returns ──
check('focus starts on "Got it!"', /gotItRef\.current\?\.focus\(\)/.test(wn) && /ref=\{gotItRef\}[\s\S]{0,400}Got it!/.test(wn));
// Tab is handled on the window, so focus that left the dialog (a click on the
// backdrop or on its text) still comes back in (AUDIT 2026-11-30-043 L1).
check('Tab is handled on the window while it is open',
  /window\.addEventListener\('keydown', onKey\)/.test(wn) && /e\.key === 'Tab'[\s\S]{0,400}edgeTrapTarget\(stops, active, dialog\.contains\(active\), e\.shiftKey\)/.test(wn) && !/onKeyDown=\{keepFocusIn\}/.test(wn));
check('focus returns where it was', /returnFocusRef\.current = document\.activeElement/.test(wn) && /const back = returnFocusRef\.current;[\s\S]{0,120}back\.focus\(\)/.test(wn));

// ── 4. The X is named "Close"; the X and "See all updates" are 44 px by touch ──
check('the X is named "Close"', /aria-label="Close"/.test(wn) && !/title="Dismiss"/.test(wn));
check('the X is 44 px by touch',
  /aria-label="Close"[\s\S]{0,300}pointer-coarse:min-h-11 pointer-coarse:min-w-11/.test(wn) || /pointer-coarse:min-h-11 pointer-coarse:min-w-11[\s\S]{0,300}aria-label="Close"/.test(wn));
check('"See all updates" is 44 px by touch', /pointer-coarse:min-h-11[^"]*"\s*>\s*See all updates/.test(wn));

// The handler moves focus where the trap says, and its stops include the
// link (AUDIT 2026-12-01-093 L1: either line could go unnoticed).
check('Tab moves focus where the trap says', /if \(to\) \{ e\.preventDefault\(\); to\.focus\(\); \}/.test(wn));
check('the stops are the buttons and the links, so "See all updates" is one', /dialog\.querySelectorAll<HTMLElement>\('button, a\[href\]'\)/.test(wn) && /<a[\s\S]{0,400}See all updates/.test(wn));

// ── 4b. The trap, case by case (AUDIT 2026-11-30-043 L2: each wrap). In the
//    middle Tab moves on as usual, so the scrolling list keeps its stop. ──
{
  const out = path.join(ROOT, 'local', '.whats-new-dialog-test');
  fs.rmSync(out, { recursive: true, force: true });
  await build({ entryPoints: { trap: path.join(ROOT, 'src/lib/edgeTrap.ts') }, bundle: true, format: 'esm', platform: 'node', outdir: out, outExtension: { '.js': '.mjs' }, logLevel: 'silent' });
  const { edgeTrapTarget } = await import(pathToFileURL(path.join(out, 'trap.mjs')).href);
  const [a, b, c] = ['first', 'middle', 'last'];
  check('trap: Shift+Tab on the first stop goes to the last', edgeTrapTarget([a, b, c], a, true, true) === c);
  check('trap: Tab on the last stop goes to the first', edgeTrapTarget([a, b, c], c, true, false) === a);
  check('trap: in the middle Tab moves on as usual', edgeTrapTarget([a, b, c], b, true, false) === null && edgeTrapTarget([a, b, c], b, true, true) === null);
  check('trap: focus outside comes back in, at the first on Tab', edgeTrapTarget([a, b, c], null, false, false) === a);
  check('trap: focus outside comes back in, at the last on Shift+Tab', edgeTrapTarget([a, b, c], null, false, true) === c);
  check('trap: no stops, nothing to do', edgeTrapTarget([], null, false, false) === null);
}

// ── 4c. The name has no emoji (AUDIT 2026-11-30-043 L4) ──
{
  const h2 = wn.match(/<h2 id="whats-new-title"[^>]*>([\s\S]*?)<\/h2>/);
  const spoken = h2 ? h2[1].replace(/<span aria-hidden="true">[\s\S]*?<\/span>/g, '') : '';
  check('the dialog\'s name is words only; the emoji is hidden from it', Boolean(h2) && !/\p{Extended_Pictographic}/u.test(spoken) && /What&apos;s New in SpriteBrew/.test(spoken));
}

// ── 5. The dead bits (DESIGN -027 item 4) ──
const ref = read('src/components/sprites/ReferenceImagesPanel.tsx');
const afterReturn = ref.slice(ref.indexOf('if (!enabled) {'));
const tail = afterReturn.slice(afterReturn.indexOf('\n  }') + 4);
check('ReferenceImagesPanel has no branch on enabled after its early return', !/\benabled\b/.test(tail));
check('WaitlistModal is gone, and nothing names it',
  !fs.existsSync(path.join(ROOT, 'src/components/layout/WaitlistModal.tsx')) && !/WaitlistModal/.test(read('src/app/page.tsx')));

console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
