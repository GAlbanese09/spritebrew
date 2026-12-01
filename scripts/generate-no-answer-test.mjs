// scripts/generate-no-answer-test.mjs
//
// Offline tests for a Generate press whose request got no answer (AUDIT
// 2026-11-30-056 M1; HQ 2026-11-30-059; words DESIGN 2026-11-30-060).
// With no answer, the route may have charged before the request was cut
// (HQ 2026-11-30-040), so no form may promise "(your tokens are safe)".
// fetchGeneration throws such a press as `submission_failed` with DESIGN's
// line, which every Generate form shows as it is and follows with a balance
// refresh. A server error page in place of the route's own answer is
// treated the same way; an answer the route gave keeps its own words.
//
// Run from the repo root: `node scripts/generate-no-answer-test.mjs`.
// Bundles the module with esbuild into local/.generate-no-answer-test/
// (gitignored). Prints only case names and pass or fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.generate-no-answer-test');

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
globalThis.window = { addEventListener() {}, removeEventListener() {} };

async function press(answer) {
  globalThis.fetch = () => answer();
  try {
    await client.fetchGeneration({ prompt: 'a knight' }, 'tok');
    return { threw: null };
  } catch (e) {
    return { threw: e };
  }
}
const reply = (status, type, body) => () => Promise.resolve(new Response(body, { status, headers: { 'Content-Type': type } }));
const isNoAnswer = (e) => e instanceof Error && e.error === 'submission_failed' && e.message === LINE;

// 1. No answer at all.
{
  const { threw } = await press(() => Promise.reject(new TypeError('Failed to fetch')));
  check('1a a request with no answer throws submission_failed with DESIGN\'s line', isNoAnswer(threw));
  check('1b it makes no promise that the tokens are safe', threw && !/safe/i.test(threw.message));
}

// 2. A server error page in place of the route's own answer.
for (const [status, type, body] of [[502, 'text/html', '<html>Bad gateway</html>'], [500, 'text/plain', 'Internal Server Error'], [524, 'text/html', '<html>timeout</html>']]) {
  const { threw } = await press(reply(status, type, body));
  check(`2 a ${status} ${type} page is treated as no answer`, isNoAnswer(threw));
}

// 3. Answers the route gave keep their own words.
{
  const { threw } = await press(reply(503, 'application/json', JSON.stringify({ success: false, error: 'submission_failed', message: 'Your tokens were refunded.' })));
  check('3a the route\'s own 503 keeps its words', threw && threw.error === 'submission_failed' && threw.message === 'Your tokens were refunded.');
}
{
  const { threw } = await press(reply(402, 'application/json', JSON.stringify({ success: false, error: 'insufficient_tokens', balance: 1, required: 5 })));
  check('3b a 402 keeps its balance and no no-answer words', threw && threw.balance === 1 && threw.message !== LINE);
}
{
  const { threw } = await press(reply(404, 'text/html', '<html>Not found</html>'));
  check('3c a 4xx page is not treated as no answer (the route did not run)', threw && threw.message !== LINE && threw.error === undefined);
}
{
  const { threw } = await press(reply(202, 'application/json', JSON.stringify({ jobId: 'j1' })));
  check('3d a 202 is still the job', threw === null);
}

// 4. The words.
check('4a the line names Generate and has no em dash', LINE.includes('Generate') && !LINE.includes(String.fromCharCode(0x2014)));

// 5. Every Generate form shows submission_failed as it is and refreshes the balance.
for (const f of ['src/components/sprites/GenerationForm.tsx', 'src/components/sprites/TextAnimationForm.tsx', 'src/components/sprites/AnimateForm.tsx']) {
  const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
  const m = src.match(/if \(errObj\.error === 'submission_failed'[^)]*\) \{([\s\S]*?)\n\s*\}\n/);
  const branch = m ? m[1] : '';
  check(`5 ${path.basename(f)}: submission_failed is shown as sent, then the balance refreshes`,
    /setGenerationError\(msg\);/.test(branch) && /fetchBalance\(\)/.test(branch) && !/safe/.test(branch.replace(/\/\/.*$/gm, '')));
}

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log('\nall passed');
