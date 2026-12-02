// scripts/generate-leave-guard-test.mjs
//
// Offline tests for the leave guard in fetchGeneration (src/lib/sseClient.ts).
// While a Generate POST is open, a reload, a close or a full-page navigation
// (Next's own fallback included) must ask first, with the browser's own
// prompt: a page load that cuts the request can leave the tokens charged with
// no job (HQ 2026-11-30-040, 045). The guard must never delay the request,
// and it comes off once the answer arrives or the request fails.
//
// Run from the repo root: `node scripts/generate-leave-guard-test.mjs`.
// Bundles the module with esbuild into local/.generate-leave-guard-test/
// (gitignored). Prints only case names and pass or fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.generate-leave-guard-test');

let failed = 0;
function check(name, ok) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}`);
  if (!ok) failed++;
}

async function load(tag, paused) {
  const outdir = path.join(OUT, tag);
  await build({
    entryPoints: { client: path.join(ROOT, 'src/lib/sseClient.ts') },
    bundle: true, format: 'esm', platform: 'node', outdir, logLevel: 'silent',
    outExtension: { '.js': '.mjs' },
    tsconfig: path.join(ROOT, 'tsconfig.json'),
    define: { 'process.env.NEXT_PUBLIC_GENERATION_PAUSED': paused ? '"true"' : 'undefined' },
  });
  return import(pathToFileURL(path.join(outdir, 'client.mjs')).href);
}

/** A stand-in window that records beforeunload listeners. */
function stubWindow() {
  const listeners = new Set();
  const added = [];
  globalThis.window = {
    addEventListener(type, fn) { if (type === 'beforeunload') { listeners.add(fn); added.push(fn); } },
    removeEventListener(type, fn) { if (type === 'beforeunload') listeners.delete(fn); },
  };
  return {
    count: () => listeners.size,
    added,
    /** What a beforeunload event would see: whether the page asked first. */
    leave() {
      const ev = { prevented: false, returnValue: undefined, preventDefault() { this.prevented = true; } };
      for (const fn of listeners) fn(ev);
      return ev;
    },
  };
}

/** A fetch whose answers the test hands out by hand. */
function deferredFetch() {
  const calls = [];
  globalThis.fetch = (url, init) => new Promise((resolve, reject) => { calls.push({ url, init, resolve, reject }); });
  return calls;
}
const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const tick = () => new Promise((r) => setTimeout(r, 0));

fs.rmSync(OUT, { recursive: true, force: true });
const client = await load('on', false);

// 1. The request starts at once, before any wait.
{
  const win = stubWindow();
  const calls = deferredFetch();
  const p = client.fetchGeneration({ prompt: 'a knight' }, 'tok');
  check('1a fetch is called in the same turn as the press (the guard adds no wait)', calls.length === 1);
  check('1b it is the POST to /api/generate', calls[0]?.url === '/api/generate' && calls[0]?.init?.method === 'POST');
  calls[0].resolve(json(202, { jobId: 'job-1' }));
  await p;
  void win;
}

// 2. While the POST is open, leaving asks first, with the browser's own prompt.
{
  const win = stubWindow();
  const calls = deferredFetch();
  check('2a no guard before the press', win.count() === 0);
  const p = client.fetchGeneration({ prompt: 'a knight' }, 'tok');
  check('2b one guard while the POST is open', win.count() === 1);
  const ev = win.leave();
  check('2c leaving while the POST is open asks first (preventDefault)', ev.prevented === true);
  check('2d no custom words: returnValue is not a string', typeof ev.returnValue !== 'string' && ev.returnValue !== undefined);
  calls[0].resolve(json(202, { jobId: 'job-2' }));
  const r = await p;
  check('2e the answer is unchanged (poll mode, the job id)', r.mode === 'poll' && r.jobId === 'job-2');
  check('2f the guard comes off once the answer arrives', win.count() === 0);
  check('2g leaving after the answer does not ask', win.leave().prevented === false);
}

// 3. The guard comes off when the request fails or is refused.
{
  const win = stubWindow();
  const calls = deferredFetch();
  const p = client.fetchGeneration({ prompt: 'a knight' }, 'tok');
  calls[0].reject(new TypeError('Failed to fetch'));
  let threw = null;
  try { await p; } catch (e) { threw = e; }
  check('3a a network failure still throws to the form', threw instanceof Error);
  check('3b the guard comes off after a network failure', win.count() === 0);
}
{
  const win = stubWindow();
  const calls = deferredFetch();
  const p = client.fetchGeneration({ prompt: 'a knight' }, 'tok');
  calls[0].resolve(json(402, { success: false, error: 'insufficient_tokens', balance: 1, required: 5 }));
  let threw = null;
  try { await p; } catch (e) { threw = e; }
  check('3c a refusal (402) still throws with its balance', threw && threw.balance === 1 && threw.required === 5);
  check('3d the guard comes off after a refusal', win.count() === 0);
}
{
  const win = stubWindow();
  const calls = deferredFetch();
  const p = client.fetchGeneration({ prompt: 'a knight' }, 'tok');
  calls[0].resolve(json(503, { success: false, error: 'submission_failed', message: 'busy' }));
  try { await p; } catch { /* expected */ }
  check('3e the guard comes off after a 503', win.count() === 0);
}

// 4. Two open POSTs keep one guard until both have answered.
{
  const win = stubWindow();
  const calls = deferredFetch();
  const p1 = client.fetchGeneration({ prompt: 'one' }, 'tok');
  const p2 = client.fetchGeneration({ prompt: 'two' }, 'tok');
  check('4a two open POSTs register one guard', win.count() === 1 && win.added.length === 1);
  calls[0].resolve(json(202, { jobId: 'a' }));
  await p1;
  check('4b still guarded while the second is open', win.count() === 1 && win.leave().prevented === true);
  calls[1].resolve(json(202, { jobId: 'b' }));
  await p2;
  check('4c no guard once both have answered', win.count() === 0);
}

// 5. The guard holds until the answer's body has been read (HQ
//    2026-12-01-197: a charged 202 whose body is lost was unguarded).
{
  const win = stubWindow();
  const calls = deferredFetch();
  let release;
  const body = new ReadableStream({ start(c) { release = () => { c.enqueue(new TextEncoder().encode('{"jobId":"slow"}')); c.close(); }; } });
  const p = client.fetchGeneration({ prompt: 'a knight' }, 'tok');
  calls[0].resolve(new Response(body, { status: 202, headers: { 'Content-Type': 'application/json' } }));
  await tick(); await tick();
  check('5a while the answer\'s body is still coming the guard holds', win.count() === 1 && win.leave().prevented === true);
  release();
  const r = await p;
  check('5b once the body is read the guard is off, and the job comes back', win.count() === 0 && r.jobId === 'slow');
}

// 6. Without a window (a server render) nothing breaks.
{
  delete globalThis.window;
  const calls = deferredFetch();
  const p = client.fetchGeneration({ prompt: 'a knight' }, 'tok');
  calls[0].resolve(json(202, { jobId: 'srv' }));
  let ok = true;
  try { await p; } catch { ok = false; }
  check('6a no window: the request still runs', ok && calls.length === 1);
}

// 7. While paused, nothing is sent and nothing is guarded.
{
  const paused = await load('paused', true);
  const win = stubWindow();
  const calls = deferredFetch();
  let threw = false;
  try { await paused.fetchGeneration({ prompt: 'a knight' }, 'tok'); } catch { threw = true; }
  check('7a paused: refused before any request, and no guard left', threw && calls.length === 0 && win.count() === 0);
}

// 8. The guard is in the client that every Generate form uses.
{
  const forms = ['src/components/sprites/GenerationForm.tsx', 'src/components/sprites/TextAnimationForm.tsx', 'src/components/sprites/AnimateForm.tsx'];
  const all = forms.every((f) => /from '@\/lib\/sseClient'/.test(fs.readFileSync(path.join(ROOT, f), 'utf8')) && /fetchGeneration\(/.test(fs.readFileSync(path.join(ROOT, f), 'utf8')));
  check('8a the three Generate forms send through fetchGeneration', all);
  const routes = fs.readdirSync(path.join(ROOT, 'src'), { recursive: true })
    .filter((f) => /\.(ts|tsx)$/.test(f))
    .filter((f) => /['"`]\/api\/generate['"`]/.test(fs.readFileSync(path.join(ROOT, 'src', f), 'utf8')))
    .filter((f) => !f.startsWith('app/api/'));
  check('8b no other client code posts to /api/generate', routes.length === 1 && routes[0].endsWith('lib/sseClient.ts'));
}

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log('\nall passed');
