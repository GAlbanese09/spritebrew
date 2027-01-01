// scripts/signup-bonus-test.mjs
//
// The sign-up bonus is 15 tokens (HQ 2026-12-02-028, on FIN -002 and ENG
// -012; it was 5). One constant sets it: the opening grant in tokenBalance.ts
// and the landing line read SIGNUP_BONUS_TOKENS, and release 2's opening reads
// it too. The README says the number in two places. The frozen s0-test's BA-1
// reads the constant instead of a literal 5 (ENG's yes, -012), so a later
// change needs no frozen edit. Run from the repo root:
// `node scripts/signup-bonus-test.mjs`.

import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let failed = 0;
const check = (name, ok) => { console.log(`${ok ? 'pass' : 'FAIL'}  ${name}`); if (!ok) failed++; };

const constants = read('src/lib/constants.ts');
check('1a the constant is 15', /^export const SIGNUP_BONUS_TOKENS = 15;/m.test(constants));
check('1b ... and set once', (constants.match(/SIGNUP_BONUS_TOKENS =/g) ?? []).length === 1);

const tb = read('src/lib/tokenBalance.ts');
check('2a the opening grant reads the constant, never a number of its own', /bonus = SIGNUP_BONUS_TOKENS;/.test(tb) && !/bonus = (5|15);/.test(tb));
check('2b the landing line reads the constant', read('src/app/page.tsx').includes('`${SIGNUP_BONUS_TOKENS} tokens to start`'));

const readme = read('README.md');
check('3a the README says a new account starts with 15', readme.includes('A new account starts with 15 tokens') && !readme.includes('A new account starts with 5 tokens'));
// The front page of Dec 30, 2026 (HQ 2026-12-30-131) has no tokens table; it must name no other starting number.
check('3b the README names no other number for a new account', !/starts with (?!15 tokens)\d+ tokens/.test(readme) && !/^\| New account \| (?!15 \|)\d+ \|$/m.test(readme));

const s0 = read('scripts/s0-test.mjs');
check('4a s0-test BA-1 compares the guess with the constant, not a literal 5 (ENG -012)',
  /guessed\?\.balance === C\.SIGNUP_BONUS_TOKENS/.test(s0) && !/guessed\?\.balance === 5\b/.test(s0) && /const C = await load\('constants'\);/.test(s0));

const DASH = String.fromCharCode(0x2014);
check('5a no em dash on the constant\'s line or in this test', !constants.split('\n').find((l) => l.includes('SIGNUP_BONUS_TOKENS ='))?.includes(DASH) && !read('scripts/signup-bonus-test.mjs').includes(DASH));

console.log(failed ? `\n${failed} failed` : '\nall pass');
process.exit(failed ? 1 : 0);
