// scripts/sample-session-test.mjs
//
// Offline tests for "Try with a sample" and the saved sheet session (SB-12;
// AUDIT 2026-12-01-115 H1). A sample is never saved, and it must never cost
// the person their own saved sheet: with the sample loaded, Replace sheet,
// Continue on "This clears your frames and groups", a new file, Remove, a
// resize, a slice and Extract all run forgetSheetSession() first, which must
// then leave the saved copy alone. Once the sample is gone, the Restore offer
// comes back. With the person's own sheet loaded, forgetting it deletes its
// saved copy as before. Run from the repo root:
// `node scripts/sample-session-test.mjs`. Prints only case names and pass or
// fail; exit code 1 on any FAIL.
//
// The real useSheetSession, sheetSession, sheetSessionSignal and sprite store
// are bundled with esbuild into local/.sample-session-test/ (gitignored),
// with the stand-ins of sheet-tabs-test.mjs: a small react that runs effects
// and a fake IndexedDB that logs each call.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const DIR = path.join(ROOT, 'local', '.sample-session-test');
fs.mkdirSync(DIR, { recursive: true });
const lines = (...l) => l.join(String.fromCharCode(10)) + String.fromCharCode(10);

fs.writeFileSync(path.join(DIR, 'fake-react.mjs'), lines(
  'let current = null;',
  'const same = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));',
  'function slot(init) { const c = current; const i = c.i++; if (!(i in c.slots)) c.slots[i] = init(); return c.slots[i]; }',
  'export function useState(init) {',
  '  const c = current;',
  '  const s = slot(() => ({ value: typeof init === "function" ? init() : init }));',
  '  if (!s.set) s.set = (v) => { s.value = typeof v === "function" ? v(s.value) : v; if (!c.rendering) c.render(); };',
  '  return [s.value, s.set];',
  '}',
  'export function useRef(init) { return slot(() => ({ current: init })); }',
  'export function useCallback(fn, deps) { const s = slot(() => ({ fn, deps })); if (!same(s.deps, deps)) { s.fn = fn; s.deps = deps; } return s.fn; }',
  'export function useMemo(fn, deps) { const s = slot(() => ({ v: fn(), deps })); if (!same(s.deps, deps)) { s.v = fn(); s.deps = deps; } return s.v; }',
  'export function useSyncExternalStore(subscribe, getSnapshot) { return getSnapshot(); }',
  'export function useDebugValue() {}',
  'function effectHook(kind) {',
  '  return function (fn, deps) {',
  '    const c = current; const i = c.i++; const prev = c.slots[i];',
  '    if (prev && deps !== undefined && same(prev.deps, deps)) return;',
  '    const s = { deps, cleanup: prev && prev.cleanup, effect: kind, fn };',
  '    c.slots[i] = s;',
  '    c.pending.push(() => { if (s.cleanup) s.cleanup(); const k = fn(); s.cleanup = typeof k === "function" ? k : undefined; });',
  '  };',
  '}',
  'export const useLayoutEffect = effectHook("layout");',
  'export const useEffect = effectHook("passive");',
  'const React = { useState, useRef, useCallback, useMemo, useSyncExternalStore, useDebugValue, useLayoutEffect, useEffect };',
  'export default React;',
  'export function mount(component) {',
  '  const c = { slots: {}, pending: [], i: 0, rendering: false };',
  '  c.render = () => { current = c; c.i = 0; c.rendering = true; try { c.value = component(); } finally { current = null; c.rendering = false; } c.pending.splice(0).forEach((r) => r()); };',
  '  c.unmount = () => Object.values(c.slots).forEach((s) => s && s.cleanup && s.cleanup());',
  '  c.render();',
  '  return c;',
  '}',
));

// One IndexedDB for every tab. A tab's writes can be held (gates) or made to
// fail (failPut) per tab; every call is logged with the tab's name.
fs.writeFileSync(path.join(DIR, 'fake-idb.mjs'), lines(
  'const TAB = __SHEET_TAB__;',
  'const idb = () => globalThis.__sheetIdb;',
  'export async function openDB() {',
  '  return {',
  '    objectStoreNames: { contains: () => true },',
  '    async put(store, value, key) {',
  '      const s = idb(); s.ops.push([TAB, "put"]);',
  '      if (s.gates[TAB]) await s.gates[TAB].promise;',
  '      if (s.failPut[TAB]) throw new Error("quota");',
  '      s.data.set(key, structuredClone(value));',
  '    },',
  '    async get(store, key) { const s = idb(); s.ops.push([TAB, "get"]); const v = s.data.get(key); return v === undefined ? undefined : structuredClone(v); },',
  '    async delete(store, key) { const s = idb(); s.ops.push([TAB, "delete"]); s.data.delete(key); },',
  '    async count(store, key) { const s = idb(); s.ops.push([TAB, "count"]); return s.data.has(key) ? 1 : 0; },',
  '  };',
  '}',
));

fs.writeFileSync(path.join(DIR, 'entry.mjs'), lines(
  `export { forgetSheetSession, useSheetSession } from ${JSON.stringify(path.join(ROOT, 'src/hooks/useSheetSession.ts'))};`,
  `export { setSheetSessionTransport } from ${JSON.stringify(path.join(ROOT, 'src/lib/sheetSessionSignal.ts'))};`,
  `export { useSpriteStore } from ${JSON.stringify(path.join(ROOT, 'src/stores/spriteStore.ts'))};`,
  `export { mount } from ${JSON.stringify(path.join(DIR, 'fake-react.mjs'))};`,
));
await build({
  entryPoints: [path.join(DIR, 'entry.mjs')],
  bundle: true, format: 'esm', platform: 'node', outfile: path.join(DIR, 'tab-a.mjs'), logLevel: 'silent',
  tsconfig: path.join(ROOT, 'tsconfig.json'),
  define: { window: 'globalThis.__tabWindow_a', document: 'globalThis.__tabDocument_a', __SHEET_TAB__: JSON.stringify('a') },
  plugins: [{ name: 'stand-ins', setup(b) {
    b.onResolve({ filter: /^react$/ }, () => ({ path: path.join(DIR, 'fake-react.mjs') }));
    b.onResolve({ filter: /^idb$/ }, () => ({ path: path.join(DIR, 'fake-idb.mjs') }));
  } }],
});

let pass = 0, fail = 0;
const check = (name, ok, detail) => {
  if (ok) { pass++; console.log(`pass  ${name}`); } else { fail++; console.log(`FAIL  ${name}${detail === undefined ? '' : `  ${JSON.stringify(detail)}`}`); }
};

globalThis.indexedDB = {}; // sheetSession.ts only asks whether it exists
console.warn = () => {};
const settle = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 10)); };
function freshIdb() {
  globalThis.__sheetIdb = { data: new Map(), ops: [], gates: {}, failPut: {} };
  return globalThis.__sheetIdb;
}
const bus = () => ({ post: () => {}, listen: () => () => {} });

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const sheet = (id) => ({ id, name: id, sourceImage: PNG, frameWidth: 16, frameHeight: 16, columns: 1, rows: 1, totalFrames: 1, padding: 0, animations: [] });

let runs = 0;
/** A page load: fresh module instances, the Upload page's hook mounted. */
async function openPage() {
  globalThis.__tabWindow_a = new EventTarget();
  globalThis.__tabDocument_a = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const mod = await import(`${pathToFileURL(path.join(DIR, 'tab-a.mjs')).href}?run=${++runs}`);
  mod.setSheetSessionTransport(bus());
  const view = mod.mount(() => mod.useSheetSession());
  const store = mod.useSpriteStore;
  // As React does for the hook's store selector: render again on a change.
  store.subscribe(() => view.render());
  return {
    get hook() { return view.value; },
    load: (id) => store.setState({ spriteSheet: sheet(id), animations: [], frameDataUrls: new Map(), currentSheetMetadata: null, generationStyle: null }),
    restoreSample: () => store.getState().restoreSheetSession({ spriteSheet: sheet('sample-1'), animations: [], frameDataUrls: new Map(), currentSheetMetadata: null, generationStyle: null }),
    forget: () => mod.forgetSheetSession(),
    clearStore: () => store.setState({ spriteSheet: null, animations: [], frameDataUrls: new Map() }),
    flush: () => globalThis.__tabWindow_a.dispatchEvent(new Event('pagehide')),
    savedId: () => globalThis.__sheetIdb.data.size ? [...globalThis.__sheetIdb.data.values()][0]?.sheet?.id ?? 'unreadable' : null,
    ops: () => globalThis.__sheetIdb.ops.map(([, op]) => op),
    unmount: () => view.unmount(),
  };
}
/** The person's own sheet sliced and saved, then a reload: the offer shows. */
async function ownSavedThenReload() {
  const first = await openPage(); first.load('own-1'); first.flush(); await settle(); first.unmount();
  const p = await openPage(); await settle();
  return p;
}

// 1. The sample loaded over a saved sheet, then every way of leaving it.
{
  freshIdb();
  const p = await ownSavedThenReload();
  check('1a after a reload the person\'s own sheet is offered', p.hook.offerRestore === true && p.savedId() === 'own-1');
  p.restoreSample(); await settle();
  check('1b with the sample loaded the offer hides, and the saved copy stays', p.hook.offerRestore === false && p.savedId() === 'own-1');
  const before = p.ops().length;
  p.forget(); await settle();
  check('1c Replace sheet or Continue with the sample loaded leaves the saved copy alone', p.savedId() === 'own-1' && !p.ops().slice(before).includes('delete'), p.ops().slice(before));
  p.clearStore(); await settle();
  check('1d once the sample is gone, the person\'s own sheet is offered again', p.hook.offerRestore === true, p.hook);
  check('1e and Restore brings it back', (await p.hook.restore()) === true && p.savedId() === 'own-1');
}
{
  freshIdb();
  const p = await ownSavedThenReload();
  p.restoreSample(); await settle();
  p.forget(); p.load('own-2'); p.flush(); await settle();
  check('1f a new file of their own over the sample is saved in its place, as any new sheet is', p.savedId() === 'own-2' && p.hook.offerRestore === false);
}
{
  freshIdb();
  const p = await ownSavedThenReload();
  p.restoreSample(); await settle(); p.flush(); await settle(); p.unmount();
  const q = await openPage(); await settle();
  check('1g a reload with the sample loaded offers the person\'s own sheet', q.hook.offerRestore === true && q.savedId() === 'own-1');
}

// 2. Unchanged: the person's own sheet, forgotten, takes its saved copy with it.
{
  freshIdb();
  const p = await openPage(); p.load('own-1'); p.flush(); await settle();
  check('2a their own sheet is saved', p.savedId() === 'own-1');
  p.forget(); await settle();
  check('2b Replace sheet with their own sheet loaded deletes its saved copy', p.savedId() === null && p.ops().includes('delete'));
}
{
  freshIdb();
  const p = await openPage(); p.restoreSample(); await settle(); p.flush(); await settle(); p.forget(); await settle();
  check('2c a sample with nothing saved: nothing is written and nothing deleted', p.savedId() === null && !p.ops().includes('put') && !p.ops().includes('delete'), p.ops());
}

console.log(fail ? `\n${fail} of ${pass + fail} failed` : `\nall pass (${pass} cases)`);
process.exit(fail ? 1 : 0);
