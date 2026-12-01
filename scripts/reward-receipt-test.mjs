// scripts/reward-receipt-test.mjs
//
// Offline tests for the daily reward receipt (SB-10; DESIGN
// design/tickets/reward-receipt-and-sample.md; HQ 2026-11-30-001). The daily
// login and the streak bonus leave the modal for a receipt that never takes
// focus and has no backdrop: a polite status, 5 s, paused under the pointer
// or focus, with a Dismiss. The one-time rewards keep today's dialog. Every
// number comes from the reward, the balance and the constants. Run from the
// repo root: `node scripts/reward-receipt-test.mjs`. Bundles
// src/lib/rewardReceipt.ts with esbuild into local/.reward-receipt-test/.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let failed = 0;
const check = (name, ok) => { console.log(`${ok ? 'pass' : 'FAIL'}  ${name}`); if (!ok) failed++; };

const OUT = path.join(ROOT, 'local', '.reward-receipt-test');
fs.rmSync(OUT, { recursive: true, force: true });
await build({ entryPoints: { r: path.join(ROOT, 'src/lib/rewardReceipt.ts') }, bundle: true, format: 'esm', platform: 'node', outdir: OUT, outExtension: { '.js': '.mjs' }, logLevel: 'silent', tsconfig: path.join(ROOT, 'tsconfig.json') });
const r = await import(pathToFileURL(path.join(OUT, 'r.mjs')).href);
const DOT = String.fromCharCode(0x00b7);

// 1. Which rewards become a receipt.
check('1a daily_login and streak_bonus are receipts', r.isReceiptReward({ type: 'daily_login' }) && r.isReceiptReward({ type: 'streak_bonus' }));
check('1b signup, early_adopter and email_list keep the dialog', ['signup', 'early_adopter', 'email_list'].every((t) => !r.isReceiptReward({ type: t })));

// 2. The day that doubles: the next multiple of the interval.
check('2a day 1 looks to day 7', r.nextDoubleDay(1, 7) === 7);
check('2b day 7 looks to day 14', r.nextDoubleDay(7, 7) === 14);
check('2c day 13 looks to day 14', r.nextDoubleDay(13, 7) === 14);

// 3. The words, as DESIGN wrote them.
{
  const w = r.receiptWords({ type: 'daily_login', amount: 3, streakDay: 2 }, 123, 7);
  check('3a daily: line 1', w.bold === '3 tokens added' && w.rest === ` ${DOT} day 2 of your streak`);
  check('3b daily: line 2', w.line2 === 'Balance 123 tokens. Day 7 doubles it.');
  check('3c daily: spoken, line 1 then the balance', w.spoken === '3 tokens added, day 2 of your streak. Balance 123 tokens.');
  const six = r.receiptWords({ type: 'daily_login', amount: 3, streakDay: 6 }, 140, 7);
  check('3d daily, the day before: "Tomorrow doubles it."', six.line2 === 'Balance 140 tokens. Tomorrow doubles it.');
  const b = r.receiptWords({ type: 'streak_bonus', amount: 6, streakDay: 7 }, 129, 7);
  check('3e bonus: line 1', b.bold === '6 tokens added' && b.rest === ` ${DOT} 7-day streak bonus`);
  check('3f bonus: line 2', b.line2 === 'Balance 129 tokens.');
  check('3g bonus: spoken', b.spoken === '6 tokens added, 7-day streak bonus. Balance 129 tokens.');
  const one = r.receiptWords({ type: 'streak_bonus', amount: 6, streakDay: 14 }, 1, 7);
  check('3h one token is "1 token"', one.line2 === 'Balance 1 token.');
  const big = r.receiptWords({ type: 'daily_login', amount: 3, streakDay: 1 }, 12345, 7);
  check('3i a large balance is grouped', big.line2 === 'Balance 12,345 tokens. Day 7 doubles it.');
  const all = [w, six, b, one, big].flatMap((x) => [x.bold, x.rest, x.line2, x.spoken]).join(' ');
  check('3j no em dash', !all.includes(String.fromCharCode(0x2014)));
}

// 4. Numbers from the reward and the constants, never typed.
{
  const lib = read('src/lib/rewardReceipt.ts');
  check('4a the interval comes from STREAK_INTERVAL_DAYS', /import \{ STREAK_INTERVAL_DAYS \} from '@\/lib\/constants'/.test(lib) && /interval = STREAK_INTERVAL_DAYS/.test(lib));
  check('4b no number of tokens or days is typed', !/\b(3|6|7)\b/.test(lib.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')));
}

// 5. The receipt: a status that never takes focus, with no backdrop.
{
  const rc = read('src/components/rewards/RewardReceipt.tsx');
  check('5a a polite status region', /role="status"/.test(rc) && /aria-live="polite"/.test(rc));
  check('5b it never takes focus and has no backdrop', !/\.focus\(/.test(rc) && !/autoFocus/.test(rc) && !/inset-0/.test(rc) && !/aria-modal/.test(rc));
  check('5c Dismiss: named, 32 px, 44 by touch', /aria-label="Dismiss"/.test(rc) && /w-8 h-8/.test(rc) && /pointer-coarse:w-11 pointer-coarse:h-11/.test(rc));
  check('5d it pauses under the pointer and while focus is inside', /onMouseEnter=/.test(rc) && /onMouseLeave=/.test(rc) && /onFocus=/.test(rc) && /onBlur=/.test(rc));
  check('5e 5 s, shared with the dialog', /AUTO_DISMISS_MS/.test(rc) && /export const AUTO_DISMISS_MS = 5000/.test(read('src/lib/rewardReceipt.ts')));
  check('5f no slide under reduced motion', /motion-safe:animate-/.test(rc));
  check('5g top right from 1024 px; a full-width bar above the bottom edge below it', /lg:top-\[/.test(rc) && /lg:right-/.test(rc) && /inset-x-3/.test(rc) && /bottom-\[var\(--receipt-bottom\)\]/.test(rc));
  check('5h it measures what sits along the bottom with receiptBottom, and again while it shows',
    /RECEIPT_OBSTACLES/.test(rc) && /receiptBottom\(/.test(rc) && /setInterval\(/.test(rc) && /clearInterval\(/.test(rc));
  const md = read('src/components/rewards/RewardModal.tsx');
  check('5i one queue: the modal shows a receipt for receipt rewards', /isReceiptReward\(current\)/.test(md) && /<RewardReceipt\b/.test(md));
  check('5j the dialog\'s own timer skips receipts', /if \(!current \|\| isReceiptReward\(current\)\) return;/.test(md));
  check('5k the one-time rewards keep the dialog', /role="dialog"/.test(md) && /case 'signup':/.test(md) && /case 'early_adopter':/.test(md) && /case 'email_list':/.test(md));
}

// 6. Below 1024 px: clear of what sits along the bottom edge (AUDIT
//    2026-12-01-115 L1, L2). A box is { top, bottom, width, height } in a
//    viewport of the given height.
{
  const box = (top, bottom, width = 390) => ({ top, bottom, width, height: bottom - top });
  check('6a nothing along the bottom: 12 px above the edge', r.receiptBottom?.([], 844) === 12);
  check('6b the Generate bar at 390: 12 px above it', r.receiptBottom?.([box(719, 844)], 844) === 137);
  check('6c the editor\'s phone tool bar and its zoom controls above it: 12 px above the zoom controls',
    r.receiptBottom?.([box(783, 844), box(739, 775, 120)], 844) === 117);
  check('6d a full-height side panel at 820 is not a bottom bar', r.receiptBottom?.([box(133, 1180, 72)], 1180) === 12);
  check('6e a control floating high above the bottom is left alone', r.receiptBottom?.([box(700, 740, 120)], 1180) === 12);
  check('6f a hidden bar counts for nothing', r.receiptBottom?.([box(844, 844, 0)], 844) === 12);
  const ob = r.RECEIPT_OBSTACLES ?? '';
  check('6g it looks for the Generate bar, the phone Tools bar and the editor\'s zoom controls',
    ob.includes('[data-generate-bar]') && ob.includes('aside[aria-label="Tools"]') && ob.includes('[aria-label="Zoom in"]'));
  // #100 (on main from Dec 1): the editor's frame strip sits above the zoom controls.
  check('6h and the editor\'s frame strip, above the zoom controls', ob.includes('[data-frame-strip]')
    && r.receiptBottom?.([box(783, 844), box(739, 775, 120), box(671, 723)], 844) === 185);
}

console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
