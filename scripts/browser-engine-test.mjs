// scripts/browser-engine-test.mjs
//
// Offline tests for HQ 2026-12-30-077 items 1 and 2: src/lib/browserEngine.ts
// tells Gecko (Firefox) by features only Gecko has; asking the browser to
// keep our storage (requestPersistentStorage in
// src/lib/editorRecovery/indexedDbDraftStore.ts) never puts a question on
// the screen: in Gecko it asks only once the person has said yes; and the
// card reads a picture as an ImageBitmap only outside Gecko (proven byte for
// byte in Chromium and WebKit; Firefox could not be fetched here).
// Run from the repo root: `node scripts/browser-engine-test.mjs`. Bundles the
// modules with esbuild into local/.browser-engine-test/ (gitignored). Prints
// only case names and pass or fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.browser-engine-test');

async function load(rel) {
  const outfile = path.join(OUT, path.basename(rel).replace(/\.tsx?$/, '.mjs'));
  if (!fs.existsSync(path.join(ROOT, rel))) return {};
  try {
    await build({ entryPoints: [path.join(ROOT, rel)], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent', tsconfig: path.join(ROOT, 'tsconfig.json') });
    return await import(pathToFileURL(outfile).href);
  } catch {
    return {};
  }
}
const src = (rel) => (fs.existsSync(path.join(ROOT, rel)) ? fs.readFileSync(path.join(ROOT, rel), 'utf8') : '');

let failed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  ${JSON.stringify(detail)}`}`);
  if (!ok) failed++;
}

const B = await load('src/lib/browserEngine.ts');
const D = await load('src/lib/editorRecovery/indexedDbDraftStore.ts');

/** Runs fn with a made-up window, CSS and navigator, then puts the real ones back. */
async function withBrowser({ gecko = false, mozProp = gecko, mozCss = gecko, state = 'prompt', persisted = false, granted = true } = {}, fn) {
  const keep = {};
  for (const k of ['window', 'CSS', 'navigator']) keep[k] = Object.getOwnPropertyDescriptor(globalThis, k);
  const calls = { persist: 0, query: 0 };
  const win = mozProp ? { mozInnerScreenX: 0 } : {};
  const css = { supports: (p) => mozCss && p === '-moz-appearance' };
  const nav = {
    storage: { persisted: async () => persisted, persist: async () => { calls.persist++; return granted; } },
    permissions: state === 'throws'
      ? { query: async () => { calls.query++; throw new TypeError('persistent-storage is not a permission here'); } }
      : { query: async (d) => { calls.query++; return { state: d && d.name === 'persistent-storage' ? state : 'prompt' }; } },
  };
  Object.defineProperty(globalThis, 'window', { value: win, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'CSS', { value: css, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true, writable: true });
  try {
    return { result: await fn(), calls };
  } finally {
    for (const k of Object.keys(keep)) {
      if (keep[k]) Object.defineProperty(globalThis, k, keep[k]);
      else delete globalThis[k];
    }
  }
}

// ---- 1. Gecko, by its own features ----
{
  const a = await withBrowser({ gecko: false }, () => B.isGecko?.());
  const b = await withBrowser({ gecko: true }, () => B.isGecko?.());
  const c = await withBrowser({ mozProp: true, mozCss: false }, () => B.isGecko?.());
  const d = await withBrowser({ mozProp: false, mozCss: true }, () => B.isGecko?.());
  check('1a Gecko is told by features only Gecko has (window.mozInnerScreenX, or CSS -moz-appearance), either one; Chromium and WebKit have neither',
    typeof B.isGecko === 'function' && a.result === false && b.result === true && c.result === true && d.result === true, [a.result, b.result, c.result, d.result]);
  const keepW = Object.getOwnPropertyDescriptor(globalThis, 'window');
  if (keepW) delete globalThis.window;
  let noWindow;
  try { noWindow = typeof B.isGecko === 'function' ? B.isGecko() : 'none'; } finally { if (keepW) Object.defineProperty(globalThis, 'window', keepW); }
  check('1b with no window (the server, a test) it is not Gecko, and it does not throw', noWindow === false, noWindow);
}

// ---- 2. Keeping our storage, never with a question on the screen ----
{
  const ask = () => D.requestPersistentStorage();
  const chrome = await withBrowser({ gecko: false, state: 'prompt' }, ask);
  const safari = await withBrowser({ gecko: false, state: 'throws' }, ask);
  const ffPrompt = await withBrowser({ gecko: true, state: 'prompt' }, ask);
  const ffThrows = await withBrowser({ gecko: true, state: 'throws' }, ask);
  const ffDenied = await withBrowser({ gecko: true, state: 'denied' }, ask);
  const ffGranted = await withBrowser({ gecko: true, state: 'granted' }, ask);
  const ffKept = await withBrowser({ gecko: true, state: 'prompt', persisted: true }, ask);
  const rows = { chrome, safari, ffPrompt, ffThrows, ffDenied, ffGranted, ffKept };
  check('2a Chromium and WebKit, which decide by themselves, are asked as before (Chromium says "prompt" and then decides with no question; WebKit has no such permission)',
    chrome.calls.persist === 1 && chrome.result === true && safari.calls.persist === 1 && safari.result === true, rows);
  check('2b Gecko, which asks the person, is asked only once they have said yes ("granted"); "prompt", "denied" or no answer asks nothing and resolves false; already kept resolves true with no ask',
    ffPrompt.calls.persist === 0 && ffPrompt.result === false && ffThrows.calls.persist === 0 && ffThrows.result === false && ffDenied.calls.persist === 0 && ffDenied.result === false
    && ffGranted.calls.persist === 1 && ffGranted.result === true && ffKept.calls.persist === 0 && ffKept.result === true, rows);
}

// ---- 3. The card's read of a picture ----
{
  const s = src('src/lib/resultCheckImage.ts');
  check('3a the card reads a picture as an ImageBitmap only outside Gecko, not premultiplied (Chromium\'s default changes see-through pixels of a picture with a profile); in Gecko it draws the picture itself, the old way (HQ 2026-12-30-077)',
    /import \{ isGecko \} from '@\/lib\/browserEngine';/.test(s) && /bitmap = typeof createImageBitmap === 'function' && !isGecko\(\) \? await createImageBitmap\(el, \{ premultiplyAlpha: 'none' \}\) : null;/.test(s) && /ctx\.drawImage\(bitmap \?\? el, 0, 0\);/.test(s));
  const e = src('src/lib/browserEngine.ts');
  check('3b browserEngine imports nothing, and never reads the browser\'s name', e.length > 0 && !/^import /m.test(e) && !/userAgent|vendor|appName/.test(e));
}

if (failed > 0) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log('\nall passed');
