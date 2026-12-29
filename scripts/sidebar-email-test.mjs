// scripts/sidebar-email-test.mjs
//
// Offline tests for the account email in the sidebar (design/tickets/sidebar-email.md,
// approved by HQ 2026-12-23-018): the name never falls back to any part of the
// email, and the email is behind "Show email", hidden on every page load. Run
// from the repo root: `node scripts/sidebar-email-test.mjs`. Bundles
// src/lib/accountIdentity.ts with esbuild into local/.sidebar-email-test/
// (gitignored), and reads Sidebar.tsx as text. Prints only case names and pass
// or fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.sidebar-email-test', 'accountIdentity.mjs');
await build({
  entryPoints: [path.join(ROOT, 'src/lib/accountIdentity.ts')],
  bundle: true, format: 'esm', platform: 'node', outfile: OUT, logLevel: 'silent',
  tsconfig: path.join(ROOT, 'tsconfig.json'),
});
const id = await import(pathToFileURL(OUT).href);
const side = fs.readFileSync(path.join(ROOT, 'src/components/layout/Sidebar.tsx'), 'utf8');
const ui = side.slice(side.indexOf('function UserIdentity'), side.indexOf('function TokenBalanceDisplay'));

let failed = 0;
function check(name, ok) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}`);
  if (!ok) failed++;
}

// ── 1. The words ──
check('1a: the words are the ticket\'s', id.SIGNED_IN_NAME === 'Signed in' && id.SHOW_EMAIL_LABEL === 'Show email' && id.HIDE_EMAIL_LABEL === 'Hide email');

// ── 2. The name: first name, then username, then "Signed in" ──
check('2a: the first name first', id.identityName({ firstName: 'Ada', username: 'ada99' }) === 'Ada');
check('2b: then the username', id.identityName({ firstName: null, username: 'ada99' }) === 'ada99');
check('2c: then "Signed in", never a part of the email', id.identityName({ firstName: null, username: null }) === 'Signed in'
  && id.identityName({}) === 'Signed in' && id.identityName(null) === 'Signed in' && id.identityName(undefined) === 'Signed in');
check('2d: blank names count as none', id.identityName({ firstName: '   ', username: '' }) === 'Signed in');
check('2e: a name holding an @ is never shown (it may be an address)', id.identityName({ firstName: 'ada@example.com', username: 'ada@example.com' }) === 'Signed in'
  && id.identityName({ firstName: 'x@y', username: 'ada99' }) === 'ada99');
check('2f: names are trimmed', id.identityName({ firstName: '  Ada ' }) === 'Ada');
check('2g: a user with an email and no names reads "Signed in", never a part of the email (REV 2026-12-24-042 L1)', (() => {
  const u = { firstName: null, username: null, primaryEmailAddress: { emailAddress: 'zq7mail@example.com' }, emailAddresses: [{ emailAddress: 'zq7mail@example.com' }] };
  const n = id.identityName(u);
  return n === 'Signed in' && !n.includes('zq7mail') && id.identityName({ ...u, firstName: 'Ada' }) === 'Ada';
})());
check('2g: the avatar letter follows the name: "S" for "Signed in"', id.avatarLetter('Signed in') === 'S' && id.avatarLetter('ada99') === 'A');

// ── 3. The sidebar ──
check('3a: the name comes from identityName, and no part of the email is used as a name, in the sidebar or in identityName',
  /const name = identityName\(user\);/.test(ui) && !/email\.split\(/.test(side) && !/split\('@'\)/.test(ui)
  && !/\.split\(|emailAddress/.test(fs.readFileSync(path.join(ROOT, 'src/lib/accountIdentity.ts'), 'utf8')));
check('3b: the email starts hidden on every page load: plain state, never stored',
  /const \[emailShown, setEmailShown\] = useState\(false\);/.test(ui)
  && !/localStorage|sessionStorage|document\.cookie/.test(ui));
check('3c: "Show email" / "Hide email" is a button with aria-expanded and aria-controls the email line',
  /<button[\s\S]*?type="button"[\s\S]*?aria-expanded=\{emailShown\}[\s\S]*?aria-controls=\{emailId\}[\s\S]*?\{emailShown \? HIDE_EMAIL_LABEL : SHOW_EMAIL_LABEL\}[\s\S]*?<\/button>/.test(ui));
check('3d: the email line is in the page only as an empty, hidden element until shown',
  /<p id=\{emailId\} hidden=\{!emailShown\} className="text-\[9px\] font-mono text-text-muted truncate">\s*\{emailShown \? email : ''\}\s*<\/p>/.test(ui));
check('3e: the button only when there is an email, at the line\'s 9 px muted style with an amber hover, and a 44 px tap area on touch',
  /\{email && \(/.test(ui)
  && /className="relative text-\[9px\] leading-\[12px\] font-mono text-text-muted hover:text-accent-amber cursor-pointer transition-colors after:absolute after:inset-x-0 after:-inset-y-1 after:content-\[''\] pointer-coarse:after:-inset-y-\[16px\]"/.test(ui));
check('3f: Sign out stays as it was', /onClick=\{handleSignOut\}\s*className="text-\[10px\] font-mono text-text-muted hover:text-accent-amber cursor-pointer transition-colors"\s*>\s*Sign out/.test(ui));
check('3g: the avatar letter uses avatarLetter', /\{avatarLetter\(name\)\}/.test(ui) && !/name\.charAt\(0\)/.test(ui));

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
