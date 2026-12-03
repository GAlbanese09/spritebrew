// scripts/gallery-clear-all-test.mjs
//
// Clear all keeps calling the route until it says done (build/pr2-follow-up.md
// G-8). Since ENG's #63, `DELETE /api/gallery` deletes up to 3,400 entries a
// call and answers `{ deleted, remaining, done, cursor }`; the page called it
// once, so a gallery over 3,400 kept the rest and the page still said
// "Gallery cleared" (REV ran 3,500 on #65's merge tree: 100 left).
// `clearAllPages` in src/lib/galleryPaging.ts makes the calls; the page's
// deleteAll hands it one fetch. Run from the repo root:
// `node scripts/gallery-clear-all-test.mjs`. Bundles src/lib/galleryPaging.ts
// with esbuild into local/.gallery-clear-all-test/ (gitignored).

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let failed = 0;
const check = (name, ok) => { console.log(`${ok ? 'pass' : 'FAIL'}  ${name}`); if (!ok) failed++; };

const OUT_DIR = path.join(ROOT, 'local', '.gallery-clear-all-test');
fs.mkdirSync(OUT_DIR, { recursive: true });
const outfile = path.join(OUT_DIR, 'galleryPaging.mjs');
await build({ entryPoints: [path.join(ROOT, 'src/lib/galleryPaging.ts')], bundle: true, format: 'esm', platform: 'neutral', outfile, logLevel: 'silent' });
const G = await import(pathToFileURL(outfile).href + `?t=${Date.now()}`);

check('0 galleryPaging exports clearAllPages', typeof G.clearAllPages === 'function');

// A stand-in for the route: `left` entries, at most `per` deleted a call, as
// the route answers; `fail` names the call (from 1) that answers instead.
function route(left, { per = 3400, fail = {}, body = null } = {}) {
  const calls = [];
  const call = async (cursor) => {
    calls.push(cursor);
    const n = calls.length;
    if (fail[n]) return fail[n];
    if (body) return { ok: true, status: 200, body };
    const deleted = Math.min(per, left);
    left -= deleted;
    const done = left === 0;
    return { ok: true, status: 200, body: { deleted, remaining: left, done, cursor: done ? null : `c${n}` } };
  };
  return { call, calls, left: () => left };
}

if (G.clearAllPages) {
  // 1. Calls again until done, with the cursor it was given.
  {
    const r = route(3500);
    const out = await G.clearAllPages(r.call);
    check('1a 3,500 entries: two calls, all deleted, said as deleted', r.calls.length === 2 && r.left() === 0 && out.outcome === 'deleted' && out.deleted === 3500);
    check('1b the first call has no cursor; the next passes the one it was given', r.calls[0] === null && r.calls[1] === 'c1');
  }
  {
    const r = route(178);
    const out = await G.clearAllPages(r.call);
    check('1c a gallery under 3,400 (the largest today is 178): one call, as before', r.calls.length === 1 && out.outcome === 'deleted' && out.deleted === 178);
  }
  {
    const r = route(10000);
    const out = await G.clearAllPages(r.call);
    check('1d 10,000 entries: three calls (3,400, 3,400 and 3,200), all deleted', r.calls.length === 3 && r.left() === 0 && out.outcome === 'deleted' && out.deleted === 10000);
  }
  // 2. A cursor of null means start again from the beginning (the route's
  //    own words): the next call goes with none, even after a call that
  //    gave one (AUDIT 2026-12-02-022 L4). After such a restart a list that
  //    lags can count an entry twice, so the total is not told (L1).
  {
    const answers = [
      { ok: true, status: 200, body: { deleted: 3400, remaining: 3450, done: false, cursor: 'c1' } },
      { ok: true, status: 200, body: { deleted: 3400, remaining: 50, done: false, cursor: null } },
      { ok: true, status: 200, body: { deleted: 50, remaining: 0, done: true, cursor: null } },
    ];
    const seen = [];
    const out = await G.clearAllPages(async (c) => { seen.push(c); return answers[seen.length - 1]; });
    check('2a a cursor of null after one that was given: the next call starts with none', seen.length === 3 && seen[1] === 'c1' && seen[2] === null && out.outcome === 'deleted');
    check('2b after a restart the total is not told (it can count an entry twice)', out.deleted === null);
  }
  // 3. What it cannot confirm is said as unknown, so the page reads the
  //    gallery again; a first answer that refuses stays refused.
  {
    const r = route(3500, { fail: { 1: { ok: false, status: 401, body: null } } });
    const out = await G.clearAllPages(r.call);
    check('3a the first call refused (signed out): refused, nothing more sent', out.outcome === 'refused' && r.calls.length === 1);
  }
  {
    const r = route(7000, { fail: { 2: { ok: false, status: 503, body: { error: 'x', deleted: 1200, done: false, cursor: 'c2' } } } });
    const out = await G.clearAllPages(r.call);
    check('3b a later call stops part-way (503): unknown, nothing more sent', out.outcome === 'unknown' && r.calls.length === 2);
  }
  {
    const r = route(7000, { fail: { 2: { ok: false, status: 401, body: null } } });
    const out = await G.clearAllPages(r.call);
    check('3c a later call refused: unknown, since the first call deleted', out.outcome === 'unknown' && r.calls.length === 2);
  }
  {
    let n = 0;
    const out = await G.clearAllPages(async () => { n += 1; return { ok: true, status: 200, body: { deleted: 0, remaining: 5, done: false, cursor: `x${n}` } }; });
    check('3d a route that never says done: stops at its cap, unknown', out.outcome === 'unknown' && n === G.CLEAR_ALL_MAX_CALLS);
  }
  {
    let n = 0;
    const out = await G.clearAllPages(async () => { n += 1; if (n === 2) throw new Error('offline'); return { ok: true, status: 200, body: { deleted: 3400, remaining: 1, done: false, cursor: 'c' } }; });
    check('3e a later call that throws: unknown', out.outcome === 'unknown' && n === 2);
  }
  {
    let n = 0;
    let alive = true;
    const out = await G.clearAllPages(async () => { n += 1; alive = false; return { ok: true, status: 200, body: { deleted: 3400, remaining: 1, done: false, cursor: 'c' } }; }, () => alive);
    check('3f the visit ends between calls: nothing more sent, unknown', out.outcome === 'unknown' && n === 1);
  }
  // 4. Only `done: true` ends Clear all as deleted (AUDIT 2026-12-02-022
  //    M1): any other answer of 200, first or later, is unknown, so the page
  //    reads the gallery again.
  {
    const shapes = [['a lost or unreadable body', null], ['an HTML page (no JSON)', null], ['a count with no done', { deleted: 5 }], ['done: null', { deleted: 5, done: null }], ['done: "true" as a word', { deleted: 5, done: 'true' }]];
    for (const first of [true, false]) {
      const where = first ? 'as the first answer' : 'after a call that said done: false';
      check(`4${first ? 'a' : 'b'} ${where}, a 200 that is not done: true (${shapes.map((x) => x[0]).join('; ')}): unknown, nothing more sent`, (await Promise.all(shapes.map(async ([, body]) => {
        const answers = first ? [{ ok: true, status: 200, body }] : [{ ok: true, status: 200, body: { deleted: 3400, remaining: 9, done: false, cursor: 'c1' } }, { ok: true, status: 200, body }];
        let n = 0;
        const out = await G.clearAllPages(async () => answers[n++]);
        return out.outcome === 'unknown' && n === answers.length;
      }))).every(Boolean));
    }
  }
  {
    const answers = [{ ok: true, status: 200, body: { deleted: 3400, remaining: 9, done: false, cursor: 'c1' } }, { ok: true, status: 200, body: { deleted: -5, remaining: 0, done: true, cursor: null } }];
    let n = 0;
    const out = await G.clearAllPages(async () => answers[n++]);
    check('4d a negative count is not a count: done, the total not told', out.outcome === 'deleted' && out.deleted === null);
  }
  check('4e the cap is a whole number of calls that covers far more than any gallery (20 x 3,400)', Number.isInteger(G.CLEAR_ALL_MAX_CALLS) && G.CLEAR_ALL_MAX_CALLS >= 20);
}

// 5. The page hands it one fetch: the sign-in token at each call, checked
//    against the account and the run the question was asked for once it
//    arrives (AUDIT 2026-12-02-022 L2), the cursor encoded, the answer's
//    body read and passed whole (L4), and the visit's end.
{
  const page = read('src/app/gallery/page.tsx');
  const at = page.indexOf('deleteAll: async () => {');
  const block = at >= 0 ? page.slice(at, page.indexOf('deleteOne: async', at)) : '';
  check('5a deleteAll runs clearAllPages with the page\'s current()', /clearAllPages\(\s*async \(cursor\) => \{/.test(block) && /\},\s*\(\) => alive\(\) && clearRunRef\.current === run,?\s*\);/.test(block));
  check('5b each call fetches its token at the call, and none refuses', /const token = await getToken\(\);\s*if \(!token\) return \{ ok: false, status: 401, body: null \};/.test(block));
  check('5c the cursor goes as ?cursor=, encoded, and only when there is one',
    /fetch\(`\/api\/gallery\$\{cursor === null \? '' : `\?cursor=\$\{encodeURIComponent\(cursor\)\}`\}`, \{ method: 'DELETE', headers: \{ Authorization: `Bearer \$\{token\}` \} \}\)/.test(block));
  check('5d the total deleted is what the page reports', /if \(out\.deleted !== null\) deletedAllRef\.current = out\.deleted;/.test(block) && /return out\.outcome;/.test(block));
  check('5e the answer\'s body is read as JSON and passed whole, never dropped', /const body: unknown = await resp\.json\(\)\.catch\(\(\) => null\);\s*return \{ ok: resp\.ok, status: resp\.status, body \};/.test(block) && !/resp\.text\(\)/.test(block));
  check('5f once the token arrives, a run that ended or a token for another account sends nothing, and the fetch follows the check with nothing awaited between (a token it cannot read is not refused for that: Clerk\'s own format)',
    /const account = tokenAccount\(token\);\s*if \(!\(alive\(\) && clearRunRef\.current === run\)\) throw new Error\('not this run'\);\s*if \(account !== null && account !== owner\) return \{ ok: false, status: 0, body: null, notSent: true \};\s*const resp = await fetch\(/.test(block)
    && /const owner = userId;/.test(page.slice(page.indexOf('const run = (clearRunRef.current += 1);') - 400, page.indexOf('const run = (clearRunRef.current += 1);') + 400)));
}

// 5g. The account the question was asked for is this render's: the press's
//     callback lists userId among its dependencies, so a switch never leaves
//     a stale owner (AUDIT 2026-12-02-024 N2; other dependencies can mask it
//     in a run).
{
  const page = read('src/app/gallery/page.tsx');
  const at = page.indexOf('const owner = userId;');
  const deps = at >= 0 ? page.slice(at).match(/\n {2}\}, \[([^\]]*)\]\);/) : null;
  check('5g the Clear press lists userId among its dependencies', !!deps && deps[1].split(',').map((x) => x.trim()).includes('userId'));
}

// 6. The token's account, read from its payload (no check of its signature:
//    the route checks that); anything unreadable is no account.
if (G.tokenAccount) {
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const tok = (payload) => `${enc({ alg: 'RS256' })}.${enc(payload)}.sig`;
  check('6a a token\'s account is its sub', G.tokenAccount(tok({ sub: 'user_A', sid: 's' })) === 'user_A');
  check('6b base64url characters are read', G.tokenAccount(tok({ sub: 'user_>?>?', x: '???>>>' })) === 'user_>?>?');
  check('6c no sub, a sub that is not a word, or a token that is not three parts: no account',
    G.tokenAccount(tok({ sid: 's' })) === null && G.tokenAccount(tok({ sub: 5 })) === null && G.tokenAccount('abc') === null && G.tokenAccount('a.%%%.c') === null);
  check('6d two parts, or four, are no token, even with a readable payload', G.tokenAccount(`${enc({ alg: 'x' })}.${enc({ sub: 'user_A' })}`) === null && G.tokenAccount(`${tok({ sub: 'user_A' })}.x`) === null);
} else {
  check('6 galleryPaging exports tokenAccount', false);
}

// 9. How a Clear all stopped, for the page's line (AUDIT 2026-12-02-022 L3,
//    -024 N1; DESIGN -047, read by HQ -089). "account": the page's own guard
//    refused a token for another account before sending, so nothing more
//    left; "partway": an earlier call deleted and said there was more, then
//    one did not finish; "none": anything else.
if (G.clearAllPages) {
  const more = (n, cursor = `c${n}`) => ({ ok: true, status: 200, body: { deleted: n, remaining: 9, done: false, cursor } });
  const run = async (answers, current) => { let n = 0; const out = await G.clearAllPages(async () => answers[n++] ?? answers[answers.length - 1], current); return { ...out, calls: n }; };
  const notSent = { ok: false, status: 0, body: null, notSent: true };
  let r = await run([notSent]);
  check('9a the guard refused the first call: stop "account", first, unknown, nothing deleted', r.outcome === 'unknown' && r.calls === 1 && r.stop?.kind === 'account' && r.stop.first === true && r.deleted === 0);
  r = await run([more(12), notSent]);
  check('9b the guard refused a later call: stop "account", not first, the deleted kept', r.outcome === 'unknown' && r.calls === 2 && r.stop?.kind === 'account' && r.stop.first === false && r.deleted === 12);
  r = await run([more(12), { ok: false, status: 503, body: { deleted: 3, done: false, cursor: 'c2' } }]);
  check('9c a later 503 that states its own count: stop "partway", that count added (AUDIT clear-all-follow r1 M1)', r.outcome === 'unknown' && r.stop?.kind === 'partway' && r.deleted === 15);
  r = await run([more(12), { ok: true, status: 200, body: { deleted: 5 } }]);
  check('9d a later 200 that is not done: stop "partway"', r.outcome === 'unknown' && r.stop?.kind === 'partway');
  r = await run([more(1)]);
  check('9e the cap: stop "partway"', r.outcome === 'unknown' && r.calls === G.CLEAR_ALL_MAX_CALLS && r.stop?.kind === 'partway');
  r = await run([{ ok: false, status: 503, body: null }]);
  check('9f a first call that fails: stop "none" (nothing known deleted)', r.outcome === 'unknown' && r.stop?.kind === 'none');
  r = await run([more(12), { ok: true, status: 200, body: { deleted: 1, done: true, cursor: null } }]);
  check('9g done: stop "none"', r.outcome === 'deleted' && r.stop?.kind === 'none' && r.deleted === 13);
  // M1: what a later call that did not finish adds to the count.
  r = await (async () => { let n = 0; const out = await G.clearAllPages(async () => { n += 1; if (n === 1) return more(12); throw new TypeError('lost'); }); return out; })();
  check('9i a later answer lost: stop "partway" with no count (it may have deleted)', r.outcome === 'unknown' && r.stop?.kind === 'partway' && r.deleted === null);
  r = await run([more(12), { ok: false, status: 502, body: null }]);
  check('9j a later failure with no body to read: stop "partway" with no count', r.outcome === 'unknown' && r.stop?.kind === 'partway' && r.deleted === null);
  r = await run([more(12), { ok: false, status: 503, body: { error: 'Storage unavailable.' } }]);
  check('9k a later failure the route answers before deleting (an error with no count): the count stays', r.outcome === 'unknown' && r.stop?.kind === 'partway' && r.deleted === 12);
  r = await run([more(12), { ok: false, status: 503, body: { error: 'x', deleted: -1 } }]);
  check('9l a later failure whose count is not a count: no count', r.stop?.kind === 'partway' && r.deleted === null);
  let alive = true;
  r = await run([more(12), more(12)], () => { const a = alive; alive = false; return a; });
  check('9h the visit ends between calls: stop "none" (the page is gone)', r.outcome === 'unknown' && r.stop?.kind === 'none');
}

// 10. The lines (DESIGN -047, read and accepted by HQ -089).
{
  const L = G.clearStoppedLine;
  const tail = ', then Clear all stopped. Press Clear all again to delete the rest.';
  check('10a total known: "Deleted 12 of 40 generations, then Clear all stopped. ..."', typeof L === 'function' && L(12, 40) === `Deleted 12 of 40 generations${tail}` && L(1, 40) === `Deleted 1 of 40 generations${tail}`);
  check('10b more than asked (made after the press): the count-only form, with its singular', typeof L === 'function' && L(45, 40) === `Deleted 45 generations${tail}` && L(1, 0) === `Deleted 1 generation${tail}`);
  check('10f as many as were counted: the count-only form, never "40 of 40 ... the rest" (AUDIT clear-all-follow r1 L3)', typeof L === 'function' && L(40, 40) === `Deleted 40 generations${tail}` && L(1, 1) === `Deleted 1 generation${tail}`);
  check('10c no count, or none confirmed: "Clear all stopped part way. ..."', typeof L === 'function' && L(null, 40) === 'Clear all stopped part way. Press Clear all again to delete the rest.' && L(0, 40) === 'Clear all stopped part way. Press Clear all again to delete the rest.');
  const A = G.clearAccountChangedLine;
  check('10d the account changed before the first delete', typeof A === 'function' && A(true) === "You're signed in to a different account now, so nothing was deleted.");
  check('10e the account changed after a delete', typeof A === 'function' && A(false) === "You're signed in to a different account now, so Clear all stopped. Nothing more was deleted.");
}

// 11. The page shows them where they are true (HQ -089): the account lines
//     only when the stop is "account", with no read again (it would read
//     with the other account's token); the part-way line only when the stop
//     is "partway", with the read again; the old line otherwise.
{
  const page = read('src/app/gallery/page.tsx');
  check('11a deleteAll keeps how it stopped, reset at each run', /clearStopRef\.current = null;/.test(page) && /clearStopRef\.current = out\.stop;/.test(page));
  check('11b an "account" stop says its line, and reads nothing',
    /else if \(result\.state === 'unconfirmed' && kind === 'all' && clearStopRef\.current\?\.kind === 'account'\) \{\s*heldSlicerRef\.current = null;\s*setClearNote\(clearAccountChangedLine\(clearStopRef\.current\.first\)\);\s*\}/.test(page));
  check('11c a "partway" stop reads the gallery again with its line; anything else with the old one',
    /reload\(kind === 'all' && clearStopRef\.current\?\.kind === 'partway' \? clearStoppedLine\(deletedAllRef\.current, result\.asked\) : clearUnconfirmedLine\(\)\);/.test(page));
}

// 12. One rule for every Gallery read and delete (AUDIT clear-all-follow r1
//     L1, L2): a token that is readably for another account than the one the
//     page shows is not used; one it cannot read is left to the route.
{
  const O = G.ownToken;
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const tok = (sub) => `${b64({ alg: 'RS256' })}.${b64({ sub })}.sig`;
  check('12a no token: null', typeof O === 'function' && O(null, 'user_a') === null && O(undefined, 'user_a') === null && O('', 'user_a') === null);
  check('12b the shown account\'s own token: used', typeof O === 'function' && O(tok('user_a'), 'user_a') === tok('user_a'));
  check('12c a token readably for another account: null', typeof O === 'function' && O(tok('user_b'), 'user_a') === null);
  check('12d a token it cannot read: left to the route', typeof O === 'function' && O('opaque-token', 'user_a') === 'opaque-token');
  check('12e no account shown yet (null or undefined): the token is used', typeof O === 'function' && O(tok('user_b'), null) === tok('user_b') && O(tok('user_b'), undefined) === tok('user_b'));
  const page = read('src/app/gallery/page.tsx');
  const sites = page.match(/await getToken\(\)/g)?.length ?? 0;
  check('12f the page: every token read goes through ownToken, but Clear all\'s own guard (which tells the refusal apart) and the first read (which tells signed out apart)',
    sites === 8 && (page.match(/ownToken\(await getToken\(\), /g)?.length ?? 0) === 6 &&
    /const raw = await getToken\(\);\s*if \(!raw\) \{[\s\S]{0,200}?Please sign in to view your gallery\.[\s\S]{0,200}?const token = ownToken\(raw, userId\);\s*if \(!token\) throw new Error\('another account'\);/.test(page), { sites });
  // L5: a late answer from an earlier run writes nothing the next run reads.
  check('12g Clear all keeps its count and how it stopped only while its run is current (AUDIT clear-all-follow r1 L5)',
    /if \(clearRunRef\.current === run\) \{\s*if \(out\.deleted !== null\) deletedAllRef\.current = out\.deleted;\s*clearStopRef\.current = out\.stop;\s*\}/.test(page));
}

// 8. The coupling the page leans on (AUDIT 2026-12-02-024 N2): a token the
//    page cannot read (tokenAccount gives null) is never acted on by the
//    route. The route's own sign-in check (src/lib/edgeAuth.ts) refuses each
//    one, so leaving them to the route sends nothing that could delete.
{
  const authOut = path.join(OUT_DIR, 'edgeAuth.mjs');
  let auth = null;
  try {
    await build({ entryPoints: [path.join(ROOT, 'src/lib/edgeAuth.ts')], bundle: true, format: 'esm', platform: 'node', outfile: authOut, logLevel: 'silent', tsconfig: path.join(ROOT, 'tsconfig.json') });
    auth = await import(pathToFileURL(authOut).href + `?t=${Date.now()}`);
  } catch { auth = null; }
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unreadable = ['abc', `${enc({ alg: 'RS256' })}.${enc({ sub: 'user_A' })}`, `${enc({ alg: 'RS256' })}.%%%.sig`,
    `${enc({ alg: 'RS256' })}.${enc({ sid: 's' })}.sig`, `${enc({ alg: 'RS256' })}.${enc({ sub: 5, sid: 's' })}.sig`, `${enc({ alg: 'RS256' })}.${enc({ sub: '', sid: 's' })}.sig`];
  const allUnread = G.tokenAccount ? unreadable.every((t) => G.tokenAccount(t) === null) : false;
  const keep = { APP_ENV: process.env.APP_ENV, CLERK_JWT_KEY: process.env.CLERK_JWT_KEY };
  process.env.APP_ENV = 'production';
  process.env.CLERK_JWT_KEY = 'stand-in key';
  const errLog = console.error; console.error = () => {};
  let refused = false;
  try {
    refused = !!auth?.getAuthedUserId && (await Promise.all(unreadable.map((t) => auth.getAuthedUserId(new Request('https://spritebrew.com/api/gallery', { method: 'DELETE', headers: { Authorization: `Bearer ${t}` } }))))).every((r) => r && r.status === 401 && !r.userId);
  } catch { refused = false; }
  console.error = errLog;
  for (const [k, v] of Object.entries(keep)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  check('8a every token the page cannot read is refused by the route\'s sign-in check (401, no account)', allUnread && refused);
}

const DASH = String.fromCharCode(0x2014);
check('7a no em dash in this test', !read('scripts/gallery-clear-all-test.mjs').includes(DASH));

console.log(failed ? `\n${failed} failed` : '\nall pass');
process.exit(failed ? 1 : 0);
