// scripts/generate-lost-body-test.mjs
//
// Offline tests for a Generate answer whose headers arrive but whose body is
// lost (ENG 2026-12-01-196, build/tokens-safe/lost-body-check.mjs; HQ -197).
// A 202 means the press was charged and its job queued; a 5xx may carry a
// refund that is not yet confirmed. If the body cannot be read, neither may
// end in "(your tokens are safe)": fetchGeneration throws #101's no-answer
// error (`submission_failed`, DESIGN's line), as it does when no answer
// comes. Answers under 500 come before any charge, so they keep their own
// error. #94's leave guard now holds until the body has been read. A 202 or
// a 5xx that is not the route's own JSON object is no answer too (AUDIT
// 2026-12-01-206 L1).
//
// Run from the repo root: `node scripts/generate-lost-body-test.mjs`.
// Bundles the module with esbuild into local/.generate-lost-body-test/
// (gitignored). Prints only case names and pass or fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.generate-lost-body-test');

// DESIGN 2026-11-30-060, word for word.
const LINE = 'We lost the connection before the server answered, so your tokens may have been used. '
  + 'If no sprite reaches your Gallery, we will give them back; you do not need to ask. '
  + 'Check your balance before you press Generate again.';

let failed = 0;
function check(name, ok) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}`);
  if (!ok) failed++;
}

fs.rmSync(OUT, { recursive: true, force: true });
await build({
  entryPoints: { client: path.join(ROOT, 'src/lib/sseClient.ts') },
  bundle: true, format: 'esm', platform: 'node', outdir: OUT, logLevel: 'silent',
  outExtension: { '.js': '.mjs' },
  tsconfig: path.join(ROOT, 'tsconfig.json'),
  define: { 'process.env.NEXT_PUBLIC_GENERATION_PAUSED': 'undefined' },
});
const client = await import(pathToFileURL(path.join(OUT, 'client.mjs')).href);

const listeners = new Set();
globalThis.window = {
  addEventListener(type, fn) { if (type === 'beforeunload') listeners.add(fn); },
  removeEventListener(type, fn) { if (type === 'beforeunload') listeners.delete(fn); },
};
const tick = () => new Promise((r) => setTimeout(r, 0));

async function press(answer) {
  globalThis.fetch = async () => answer();
  try {
    return { value: await client.fetchGeneration({ prompt: 'a knight' }, 'tok'), threw: null };
  } catch (e) {
    return { value: null, threw: e };
  }
}
const isNoAnswer = (e) => e instanceof Error && e.error === 'submission_failed' && e.message === LINE;
/** Headers arrive; the body errors as the connection drops (ENG's case). */
const lostBody = (status, type = 'application/json') =>
  new Response(new ReadableStream({ start(c) { c.error(new TypeError('network error')); } }), { status, headers: { 'Content-Type': type } });
const reply = (status, type, body) => new Response(body, { status, headers: { 'Content-Type': type } });

// 1. A charged 202 whose body is lost, or unreadable.
{
  const { threw } = await press(() => lostBody(202));
  check('1a a 202 whose body is lost throws the no-answer error', isNoAnswer(threw));
  check('1b it carries submission_failed, so no form adds "(your tokens are safe)"', threw && threw.error === 'submission_failed');
}
{
  const { threw } = await press(() => reply(202, 'application/json', '{"jobId":'));
  check('1c a 202 whose body is cut short (not JSON) throws the no-answer error', isNoAnswer(threw));
}
{
  const { threw } = await press(() => reply(202, 'application/json', '{"ok":true}'));
  check('1d a 202 with no job id throws the no-answer error', isNoAnswer(threw));
}

// 2. A 5xx whose body is lost, or unreadable.
for (const status of [500, 502, 503]) {
  const { threw } = await press(() => lostBody(status));
  check(`2 a ${status} whose body is lost throws the no-answer error`, isNoAnswer(threw));
}
{
  const { threw } = await press(() => reply(503, 'application/json', '<html>error</html>'));
  check('2d a 503 marked JSON whose body is not JSON throws the no-answer error', isNoAnswer(threw));
}

// 3. Answers under 500 come before any charge: they keep their own error.
for (const status of [400, 401, 402, 403, 409]) {
  const { threw } = await press(() => lostBody(status));
  check(`3 a ${status} whose body is lost is not the no-answer error`, threw instanceof Error && threw.error !== 'submission_failed' && threw.message !== LINE);
}

// 4. Unchanged: the answers ENG's check shows today.
{
  const r = await press(() => reply(202, 'application/json', JSON.stringify({ jobId: 'j1', replayed: true })));
  check('4a a whole 202 is still the job', r.threw === null && r.value.mode === 'poll' && r.value.jobId === 'j1' && r.value.replayed === true);
}
{
  const { threw } = await press(() => reply(503, 'application/json', JSON.stringify({ success: false, error: 'submission_failed', message: 'Your tokens were refunded.' })));
  check('4b the route\'s own 503 keeps its words', threw && threw.error === 'submission_failed' && threw.message === 'Your tokens were refunded.');
}
{
  const { threw } = await press(() => { throw new TypeError('Failed to fetch'); });
  check('4c no answer at all is still the no-answer error', isNoAnswer(threw));
}
{
  const { threw } = await press(() => reply(503, 'text/html', '<html>error</html>'));
  check('4d a 503 page is still the no-answer error', isNoAnswer(threw));
}
{
  const { threw } = await press(() => reply(403, 'text/html', '<html>blocked</html>'));
  check('4e a 403 edge page keeps its own error', threw && /Unexpected response: status=403/.test(threw.message));
}

// 5. #94's leave guard holds until the body has been read.
{
  listeners.clear();
  let deliver;
  const body = new ReadableStream({ start(c) { deliver = () => { c.enqueue(new TextEncoder().encode('{"jobId":"slow"}')); c.close(); }; } });
  globalThis.fetch = async () => reply(202, 'application/json', body);
  const p = client.fetchGeneration({ prompt: 'a knight' }, 'tok');
  await tick(); await tick();
  check('5a while the 202\'s body is still coming, leaving still asks first', listeners.size === 1);
  deliver();
  const r = await p;
  check('5b once the body is read the guard is off, and the job comes back', listeners.size === 0 && r.jobId === 'slow');
}
{
  listeners.clear();
  const { threw } = await press(() => lostBody(202));
  check('5c a lost body also ends the guard', isNoAnswer(threw) && listeners.size === 0);
}

// 6. A 202 or a 5xx that is not the route's own JSON object (AUDIT
//    2026-12-01-206 L1): no answer too. Below 500 the error stays its own.
for (const [label, make] of [
  ['a 202 marked text/plain', () => reply(202, 'text/plain', '{"jobId":"j"}')],
  // Bytes, not a string: a string body would get text/plain by itself.
  ['a 202 with no content type', () => new Response(new TextEncoder().encode('{"jobId":"j"}'), { status: 202 })],
  ['a 202 marked JSON whose body is null', () => reply(202, 'application/json', 'null')],
  ['a 503 marked JSON whose body is null', () => reply(503, 'application/json', 'null')],
  ['a 503 marked JSON whose body is []', () => reply(503, 'application/json', '[]')],
  ['a 502 marked JSON whose body is a number', () => reply(502, 'application/json', '7')],
]) {
  const { threw } = await press(make);
  check(`6 ${label} throws the no-answer error`, isNoAnswer(threw));
}
{
  const r = await press(() => reply(202, 'Application/JSON', JSON.stringify({ jobId: 'j2' })));
  check('6g a whole 202 marked Application/JSON is the job (the type is matched without case)', r.threw === null && r.value.jobId === 'j2');
}
{
  const { threw } = await press(() => reply(402, 'application/json', 'null'));
  check('6h a 402 whose body is null keeps an error of its own', threw instanceof Error && threw.error !== 'submission_failed' && threw.message !== LINE);
}

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log('\nall passed');
