// scripts/stray-drop-test.mjs
//
// A file dropped beside a drop zone must not open in the tab (REV's /resize
// review, REV-L1; build/pr2-follow-up.md RZ-5). The same gap sat on /upload,
// the Editor's landing and the reference images panel while it is off: no
// page cancelled a file drag or drop that its zone did not take, so the
// browser opened the file and the page, with its work, was gone.
// src/lib/strayDrop.ts cancels, at the window, a file drag or drop that no
// zone took; AppShell installs it once for every page. Run from the repo
// root: `node scripts/stray-drop-test.mjs`. Bundles src/lib/strayDrop.ts with
// esbuild into local/.stray-drop-test/ (gitignored).

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let failed = 0;
const check = (name, ok) => { console.log(`${ok ? 'pass' : 'FAIL'}  ${name}`); if (!ok) failed++; };

let g = null;
try {
  const OUT = path.join(ROOT, 'local', '.stray-drop-test');
  fs.rmSync(OUT, { recursive: true, force: true });
  await build({ entryPoints: { guard: path.join(ROOT, 'src/lib/strayDrop.ts') }, bundle: true, format: 'esm', platform: 'node', outdir: OUT, outExtension: { '.js': '.mjs' }, logLevel: 'silent', tsconfig: path.join(ROOT, 'tsconfig.json') });
  g = await import(pathToFileURL(path.join(OUT, 'guard.mjs')).href);
} catch {
  g = null;
}
check('0 src/lib/strayDrop.ts exists and exports guardStrayFileDrops', typeof g?.guardStrayFileDrops === 'function');

// A stand-in for the window, with both phases (AUDIT 2026-12-02-014 L3): the
// window's capture listeners run first, then the drop zone's own handler (it
// cancels the event), then the window's bubble listeners.
const isCapture = (o) => o === true || !!(o && typeof o === 'object' && o.capture);
function fakeWindow() {
  const capture = new Map();
  const bubble = new Map();
  const calls = [];
  const add = (m, type, fn) => { if (!m.has(type)) m.set(type, new Set()); m.get(type).add(fn); };
  return {
    calls,
    listeners: bubble,
    addEventListener(type, fn, opts) { calls.push({ type, opts }); add(isCapture(opts) ? capture : bubble, type, fn); },
    removeEventListener(type, fn, opts) { (isCapture(opts) ? capture : bubble).get(type)?.delete(fn); },
    dispatch(ev) {
      for (const fn of [...(capture.get(ev.type) ?? [])]) fn(ev);
      if (ev.zone) ev.preventDefault();
      for (const fn of [...(bubble.get(ev.type) ?? [])]) fn(ev);
      return ev;
    },
    count() { let n = 0; for (const m of [capture, bubble]) for (const s of m.values()) n += s.size; return n; },
  };
}

// A stand-in element: its attributes, its parent, and `closest` over a small
// selector grammar (a tag, [a], [a="v"], :not([a]), :not([a="v"]), joined, in
// a comma list), enough for the guard's own selectors.
function matchOne(e, sel) {
  const m = /^([a-z]+)?((?:\[[^\]]+\]|:not\(\[[^\]]+\]\))*)$/.exec(sel);
  if (!m) throw new Error(`stand-in cannot read selector: ${sel}`);
  if (m[1] && e.tagName !== m[1].toUpperCase()) return false;
  for (const part of m[2].match(/\[[^\]]+\]|:not\(\[[^\]]+\]\)/g) ?? []) {
    const neg = part.startsWith(':not(');
    const a = /\[([a-z-]+)(?:="([^"]*)")?\]/.exec(part);
    const has = a[1] in e.attrs && (a[2] === undefined || e.attrs[a[1]] === a[2]);
    if (neg ? has : !has) return false;
  }
  return true;
}
function el(tag, attrs = {}, parent = null) {
  const e = { tagName: tag.toUpperCase(), attrs, parentElement: parent };
  e.matches = (sel) => sel.split(',').some((s) => matchOne(e, s.trim()));
  e.closest = (sel) => { for (let n = e; n; n = n.parentElement) if (n.matches(sel)) return n; return null; };
  return e;
}

// A drag event as the window sees it: `takenByZone` stands for a drop zone's
// own handler on the way between the two phases; `target` for what is under
// the pointer.
function dragEvent(type, { types = ['Files'], takenByZone = false, dropEffect = 'copy', noTransfer = false, target = el('div') } = {}) {
  return {
    type,
    target,
    zone: takenByZone,
    defaultPrevented: false,
    dataTransfer: noTransfer ? null : { types, dropEffect },
    preventDefault() { this.defaultPrevented = true; },
  };
}

if (g) {
  const w = fakeWindow();
  const remove = g.guardStrayFileDrops(w);

  // 1. Outside every zone, a file drag and drop are cancelled: the browser
  //    neither opens the file nor shows a drop it would take.
  const over = w.dispatch(dragEvent('dragover'));
  check('1a a file dragged over no zone: cancelled at the window', over.defaultPrevented === true);
  check('1b ... and shown as no drop', over.dataTransfer.dropEffect === 'none');
  const drop = w.dispatch(dragEvent('drop'));
  check('1c a file dropped on no zone: cancelled, so the tab keeps the page', drop.defaultPrevented === true);

  // 2. A zone that took the event keeps it as it set it.
  const zOver = w.dispatch(dragEvent('dragover', { takenByZone: true, dropEffect: 'copy' }));
  check('2a a dragover a zone took: left as the zone set it', zOver.defaultPrevented === true && zOver.dataTransfer.dropEffect === 'copy');
  const zDrop = w.dispatch(dragEvent('drop', { takenByZone: true, dropEffect: 'copy' }));
  check('2b a drop a zone took: left alone', zDrop.dataTransfer.dropEffect === 'copy');

  // 3. Drags that carry no file are not the guard's: text into a field, a
  //    link, the page's own drags.
  const text = w.dispatch(dragEvent('drop', { types: ['text/plain'] }));
  check('3a a text drop is left to the browser', text.defaultPrevented === false);
  const textOver = w.dispatch(dragEvent('dragover', { types: ['text/plain', 'text/html'] }));
  check('3b a text dragover is left alone, its drop effect untouched', textOver.defaultPrevented === false && textOver.dataTransfer.dropEffect === 'copy');
  const none = w.dispatch(dragEvent('drop', { noTransfer: true }));
  check('3c an event with no data transfer is left alone', none.defaultPrevented === false);
  const listTypes = w.dispatch(dragEvent('drop', { types: { 0: 'Files', length: 1, contains: (t) => t === 'Files' } }));
  check('3d a types list that is not an array (an older DOMStringList) still counts its Files', listTypes.defaultPrevented === true);

  // 4. Installed once, removed whole.
  check('4a it listens for dragover and drop, once each', w.count() === 2 && ['dragover', 'drop'].every((t) => w.listeners.get(t)?.size === 1));
  remove();
  check('4b its remover takes both away', w.count() === 0);
  const after = w.dispatch(dragEvent('drop'));
  check('4c once removed, a stray drop is not touched', after.defaultPrevented === false);
}

// 7. A visible file input takes a dropped file itself: Import HEX's "Choose a
//    .hex file" (AUDIT 2026-12-02-014 L1).
if (g) {
  const w = fakeWindow();
  g.guardStrayFileDrops(w);
  const input = el('input', { type: 'file' }, el('label', {}, el('div')));
  const over = w.dispatch(dragEvent('dragover', { target: input }));
  check('7a a file dragged over a file input: left to the browser', over.defaultPrevented === false && over.dataTransfer.dropEffect === 'copy');
  const drop = w.dispatch(dragEvent('drop', { target: input }));
  check('7b ... and dropped on it: left to the browser, so the input takes it', drop.defaultPrevented === false);
  const beside = w.dispatch(dragEvent('drop', { target: el('label', {}, el('div')) }));
  check('7c beside the file input, still cancelled', beside.defaultPrevented === true);
}

// 8. Text that rides with a file (an image dragged from another page carries
//    its link) still drops into a text field; a file alone on a text field,
//    or file and text anywhere else, stays cancelled (AUDIT 2026-12-02-014 L2).
if (g) {
  const w = fakeWindow();
  g.guardStrayFileDrops(w);
  const withText = ['Files', 'text/uri-list', 'text/plain'];
  const left = (target, types = withText, type = 'drop') => w.dispatch(dragEvent(type, { target, types })).defaultPrevented === false;
  check('8a file and text on the prompt (a textarea): left to the browser', left(el('textarea')));
  check('8b file and a link on a text input: left to the browser', left(el('input', { type: 'text' }), ['Files', 'text/uri-list']) && left(el('input', { type: 'text' }), ['Files', 'text/uri-list'], 'dragover'));
  check('8c file and text on an input with no type, and on a search field: left to the browser', left(el('input')) && left(el('input', { type: 'search' })));
  check('8d file and text inside an editable block: left to the browser', left(el('span', {}, el('div', { contenteditable: 'true' }))) && left(el('div', { contenteditable: '' })));
  check('8e a file alone on a text field: cancelled', !left(el('textarea'), ['Files']) && !left(el('input', { type: 'text' }), ['Files'], 'dragover'));
  check('8f file and text on what is not a text field (a heading, a checkbox, a non-editable block): cancelled',
    !left(el('h1')) && !left(el('input', { type: 'checkbox' })) && !left(el('div', { contenteditable: 'false' })));
  // A field that cannot take text is not a text field (AUDIT 2026-12-02-016
  // L4: /upload's read-only Columns and Rows boxes).
  check('8g file and text on a read-only or disabled field: cancelled',
    !left(el('input', { type: 'number', readonly: '' })) && !left(el('textarea', { readonly: '' }))
    && !left(el('input', { type: 'text', disabled: '' })) && !left(el('textarea', { disabled: '' }), withText, 'dragover'));
}

// 9. The guard listens in the bubble phase, after the zones (AUDIT
//    2026-12-02-014 L3): with capture, it would answer "no drop" before a
//    zone took the file.
if (g) {
  const w = fakeWindow();
  g.guardStrayFileDrops(w);
  check('9a no listener asks for the capture phase', w.calls.length === 2 && w.calls.every((c) => !isCapture(c.opts)));
  const zOver = w.dispatch(dragEvent('dragover', { takenByZone: true }));
  check('9b with both phases run, a zone\'s dragover keeps its own drop', zOver.defaultPrevented === true && zOver.dataTransfer.dropEffect === 'copy');
}

// 5. AppShell installs it for every page, the landing page included: the
//    effect runs on the window and is cleaned up, before the landing page's
//    early return.
{
  const shell = read('src/components/layout/AppShell.tsx');
  const at = shell.indexOf('guardStrayFileDrops(window)');
  const landing = shell.indexOf("if (pathname === '/')");
  check('5a AppShell imports the guard', /import \{ guardStrayFileDrops \} from '@\/lib\/strayDrop';/.test(shell));
  check('5b ... runs it on the window in an effect that returns its remover', /useEffect\(\(\) => guardStrayFileDrops\(window\), \[\]\);/.test(shell));
  check('5c ... before the landing page returns early, so / is guarded too', at > 0 && landing > 0 && at < landing);
}

// 6. No frozen file changes for this (decision 5's freeze), and no em dash
//    in the new files (written as an escape here).
{
  const DASH = String.fromCharCode(0x2014);
  const files = ['src/lib/strayDrop.ts', 'scripts/stray-drop-test.mjs'];
  check('6a no em dash in the guard or this test', files.every((f) => fs.existsSync(path.join(ROOT, f)) && !read(f).includes(DASH)));
}

console.log(failed ? `\n${failed} failed` : '\nall pass');
process.exit(failed ? 1 : 0);
