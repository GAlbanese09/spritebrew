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
  check('5f once the token arrives, a run that ended or a token for another account sends nothing (a token it cannot read is not refused for that: Clerk\'s own format)',
    /const account = tokenAccount\(token\);\s*if \(!\(alive\(\) && clearRunRef\.current === run\) \|\| \(account !== null && account !== owner\)\) throw new Error\('not this run'\);/.test(block)
    && /const owner = userId;/.test(page.slice(page.indexOf('const run = (clearRunRef.current += 1);') - 400, page.indexOf('const run = (clearRunRef.current += 1);') + 400)));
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

const DASH = String.fromCharCode(0x2014);
check('7a no em dash in this test', !read('scripts/gallery-clear-all-test.mjs').includes(DASH));

console.log(failed ? `\n${failed} failed` : '\nall pass');
process.exit(failed ? 1 : 0);
