// scripts/aseprite-import-test.mjs
//
// Offline tests for the Aseprite import on Upload & Slice (BUILD-2; editor
// parity part 2, item 1, slice S2; HQ 2026-12-20-121 and -126; DESIGN -128):
// the plan (src/lib/asepriteImport.ts), the Worker's client with its limit
// (src/lib/asepriteImportClient.ts, with stand-in Workers), the Worker
// itself (src/lib/asepriteImport.worker.ts, run with a stand-in scope), and
// the wiring in UploadZone and the Upload page.
// Run from the repo root: `node scripts/aseprite-import-test.mjs`.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const DIR = path.join(ROOT, 'local', '.aseprite-import-test');
const has = (rel) => fs.existsSync(path.join(ROOT, rel));
const read = (rel) => (has(rel) ? fs.readFileSync(path.join(ROOT, rel), 'utf8') : '');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

let failed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  ${JSON.stringify(detail).slice(0, 400)}`}`);
  if (!ok) failed++;
}
async function attempt(name, fn) {
  try {
    let timer;
    const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timed out after 20 s')), 20000); });
    const r = await Promise.race([fn(), limit]).finally(() => clearTimeout(timer));
    if (r && typeof r === 'object' && 'ok' in r) check(name, r.ok, r.detail);
    else check(name, !!r);
  } catch (e) { check(name, false, { threw: String(e && e.message ? e.message : e).slice(0, 200) }); }
}
async function load(rel, name) {
  if (!has(rel)) return null;
  await build({ entryPoints: [path.join(ROOT, rel)], bundle: true, format: 'esm', platform: 'node', outfile: path.join(DIR, `${name}.mjs`), logLevel: 'silent', alias: { '@': path.join(ROOT, 'src') } });
  return import(pathToFileURL(path.join(DIR, `${name}.mjs`)).href);
}
const P = (await load('src/lib/asepriteImport.ts', 'plan')) ?? {};
const CL = (await load('src/lib/asepriteImportClient.ts', 'client')) ?? {};
const RD = (await load('src/lib/asepriteReader.ts', 'reader')) ?? {};
check('0: the plan and the client load', typeof P.planImport === 'function' && typeof CL.readAsepriteInWorker === 'function');

// ---------------------------------------------------------------------------
// 1. The plan.
await attempt('1a: files are taken by name: .aseprite and .ase, any case', () =>
  ['a.aseprite', 'B.ASE', 'c.Aseprite'].every(P.isAsepriteName) && !['a.png', 'aseprite', 'a.ase.png', 'a.asepritex'].some(P.isAsepriteName));
await attempt('1b: a tag\'s frames as played: forward, reverse, ping-pong both ways, and short tags', () => {
  const t = (from, to, direction) => P.tagFrames({ from, to, direction });
  const got = [t(2, 5, 'forward'), t(2, 5, 'reverse'), t(2, 5, 'pingpong'), t(2, 5, 'pingpong_reverse'), t(3, 3, 'pingpong'), t(3, 4, 'pingpong'), t(3, 4, 'pingpong_reverse')];
  const want = [[2, 3, 4, 5], [5, 4, 3, 2], [2, 3, 4, 5, 4, 3], [5, 4, 3, 2, 3, 4], [3], [3, 4], [4, 3]];
  return { ok: same(got, want), detail: got };
});
await attempt('1c: a group\'s fps comes from the median duration, within the panel\'s 1 to 30', () => {
  const got = [P.groupFps([100, 100, 100]), P.groupFps([50, 50, 500]), P.groupFps([125, 250]), P.groupFps([10]), P.groupFps([5000]), P.groupFps([])];
  return { ok: same(got, [10, 20, 5, 30, 1, 8]), detail: got };
});
await attempt('1d: DESIGN\'s names: the tag\'s name; "Tag n" when it has none; "name 2" for a name taken', () => {
  const got = P.groupNames([{ name: 'Walk' }, { name: '' }, { name: 'walk' }, { name: 'Walk' }, { name: '  ' }, { name: 'Run' }]);
  return { ok: same(got, ['Walk', 'Tag 2', 'walk 2', 'Walk 3', 'Tag 5', 'Run']), detail: got };
});
await attempt('1e: a group\'s type from its name, else custom', () => {
  const got = ['Idle', 'Run (Bomb)', 'Dead Hit', 'Hit', 'Jump Anticipation', 'Door-in', 'Attack', 'Custom', 'Magic burst', 'Custom walk'].map(P.groupType);
  return { ok: same(got, ['idle', 'run', 'death', 'hurt', 'jump', 'custom', 'attack', 'custom', 'cast', 'walk']), detail: got };
});
await attempt('1f: at most five names, then "and N more"', () =>
  P.listNames(['a', 'b']) === 'a, b' && P.listNames(['1', '2', '3', '4', '5', '6', '7']) === '1, 2, 3, 4, 5 and 2 more');
await attempt('1g: the notice\'s lines are DESIGN\'s, one per kind, in its order; none with nothing to report', () => {
  const lines = P.noticeLines([{ code: 'tags-left-out', names: ['run'] }, { code: 'hidden-left-out', names: ['Sketch', 'Guides'] }, { code: 'blend-as-normal', names: ['Shade'] }, { code: 'reference-left-out', names: ['Ref'] }]);
  return {
    ok: same(lines, [
      'Hidden layers were left out: Sketch, Guides. Show them in Aseprite to bring them in.',
      'Reference layers were left out: Ref.',
      'These layers use a blend mode SpriteBrew draws as Normal: Shade.',
      'These tags point past the last frame and were left out: run.',
    ]) && P.noticeLines([]).length === 0,
    detail: lines,
  };
});
await attempt('1g2: two or more drawn layers flattened lead the notice in its own line; one layer loses nothing and says nothing (HQ -004)', () => {
  const two = P.noticeLines([{ code: 'hidden-left-out', names: ['Sketch'] }], ['Weapon', 'Outfit', 'Body']);
  const one = P.noticeLines([], ['Body']);
  const many = P.noticeLines([], ['a', 'b', 'c', 'd', 'e', 'f', 'g']);
  return {
    ok: same(two, ['Layers were flattened into one image: Weapon, Outfit, Body. Your file is unchanged.', 'Hidden layers were left out: Sketch. Show them in Aseprite to bring them in.'])
      && one.length === 0 && many[0] === 'Layers were flattened into one image: a, b, c, d, e and 2 more. Your file is unchanged.',
    detail: [two, one, many],
  };
});
await attempt('1g3: the flattened layers are the drawn normal ones, top first as Aseprite lists them; groups and undrawn layers are not named', () => {
  const got = P.flattenedNames([
    { name: 'Body', kind: 'normal', drawn: true }, { name: 'Sketch', kind: 'normal', drawn: false }, { name: 'Kit', kind: 'group', drawn: true },
    { name: 'Outfit', kind: 'normal', drawn: true }, { name: 'Weapon', kind: 'normal', drawn: true },
  ]);
  const plan = P.planImport({ width: 1, height: 1, frames: [{ durationMs: 100 }], tags: [], notes: [], flattened: got });
  return { ok: same(got, ['Weapon', 'Outfit', 'Body']) && same(plan.notice, ['Layers were flattened into one image: Weapon, Outfit, Body. Your file is unchanged.']), detail: [got, plan && plan.notice] };
});
await attempt('1h: the sheet\'s grid is near square, no side past 4096, and refuses frames past 8 Mpx in all (AUDIT -010, M1)', () => {
  const g = (n, w, h) => P.sheetGrid(n, w, h);
  const got = [g(100, 58, 58), g(1, 640, 640), g(256, 256, 256), g(128, 256, 256), g(12, 32, 32), g(32, 512, 512), g(33, 512, 512), g(3, 4096, 1), g(2, 4096, 2048), g(0, 8, 8)];
  return { ok: same(got, [{ columns: 10, rows: 10 }, { columns: 1, rows: 1 }, null, { columns: 12, rows: 11 }, { columns: 4, rows: 3 }, { columns: 6, rows: 6 }, null, { columns: 1, rows: 3 }, null, null]), detail: got };
});
await attempt('1i: DESIGN\'s words for the drop zone, the reading line, the limit and no Worker', () => {
  const W = P.ASE_IMPORT_WORDS ?? {};
  return W.dropLine === 'PNG, WEBP, GIF or Aseprite · Max 10 MB (Aseprite 50 MB)' && W.reading === 'Reading the Aseprite file...'
    && W.timeout === 'This file took too long to open, so we stopped. Try one with fewer frames or layers.'
    && W.noWorker === 'This browser cannot open Aseprite files here. Try a current version of Chrome, Edge, Firefox or Safari.'
    && P.ASE_IMPORT_TIMEOUT_MS === 20000 && P.ASE_IMPORT_MAX_FILE_BYTES === 50 * 1024 * 1024;
});
await attempt('1j: a real file\'s plan (Bomb Guy, CC0): 100 frames on a 10 by 10 sheet, 11 groups as tagged, each frame\'s own duration', async () => {
  const bytes = new Uint8Array(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/aseprite-cc0/pirate-bomb-1-player-bomb-guy.aseprite')));
  const r = await RD.readAseprite(bytes);
  const plan = r.ok ? P.planImport(r.sprite) : null;
  const ok = !!plan && plan.columns === 10 && plan.rows === 10 && plan.frames.length === 100 && plan.groups.length === 11
    && plan.groups[0].name === 'Idle' && plan.groups[0].frames.length === 26 && plan.groups[0].type === 'idle' && plan.groups[0].fps === 20 && plan.groups[0].loop
    && same(plan.frames[11], { x: 58, y: 58, durationMs: 50 }) && plan.allFps === 20 && plan.notice.length === 0;
  return { ok, detail: plan && { c: plan.columns, g: plan.groups.slice(0, 2), f11: plan.frames[11] } };
});
await attempt('1h2: tall frames: when near square would pass 4096 down, the frames go across instead; every grid fits and holds every frame', () => {
  const tall = P.sheetGrid(30, 100, 2100);
  let bad = null;
  for (let n = 1; n <= 256 && !bad; n += 7) for (const w of [1, 7, 58, 100, 333, 1024]) for (const h of [1, 9, 64, 700, 1024, 2100]) {
    const g = P.sheetGrid(n, w, h);
    if (g && (g.columns * w > 4096 || g.rows * h > 4096 || g.columns * g.rows < n)) bad = { n, w, h, g };
    if (!g && n * w * h <= 8 * 1024 * 1024 && w <= 4096 && h <= 4096 && Math.floor(4096 / w) * Math.floor(4096 / h) >= n) bad = { n, w, h, g: null };
  }
  return { ok: same(tall, { columns: 30, rows: 1 }) && !bad, detail: { tall, bad } };
});
await attempt('1h3: frames are laid out row by row across the grid\'s columns', () => {
  const plan = P.planImport({ width: 10, height: 10, frames: Array.from({ length: 6 }, () => ({ durationMs: 100 })), tags: [], notes: [] });
  return { ok: !!plan && plan.columns === 3 && plan.rows === 2 && same(plan.frames.map((f) => [f.x, f.y]), [[0, 0], [10, 0], [20, 0], [0, 10], [10, 10], [20, 10]]), detail: plan && plan.frames };
});
await attempt('1k: a repeat count gives a group that does not loop; frames outside every tag stay only in All Frames', () => {
  const plan = P.planImport({ width: 2, height: 2, frames: [{ durationMs: 100 }, { durationMs: 100 }, { durationMs: 100 }], tags: [{ name: 'once', from: 1, to: 2, direction: 'forward', repeat: 1 }], notes: [] });
  return { ok: !!plan && plan.groups.length === 1 && !plan.groups[0].loop && same(plan.groups[0].frames, [1, 2]) && plan.frames.length === 3, detail: plan };
});
await attempt('1l: frames too large for one sheet give no plan (the page shows too-much-data)', () =>
  P.planImport({ width: 512, height: 512, frames: Array.from({ length: 65 }, () => ({ durationMs: 100 })), tags: [], notes: [] }) === null);
await attempt('1l2: within the budget every grid exists: frames up to 1024 a side and 8 Mpx in all always fit within 4096 a side', () => {
  let bad = null;
  for (let w = 1; w <= 1024 && !bad; w += 37) for (let h = 1; h <= 1024 && !bad; h += 41) {
    const n = Math.min(256, Math.floor((8 * 1024 * 1024) / (w * h)));
    if (n >= 1 && !P.sheetGrid(n, w, h)) bad = { n, w, h };
  }
  return { ok: !bad && P.ASE_IMPORT_SHEET_PIXELS === 8 * 1024 * 1024, detail: bad };
});
const fr = (n, ms = 100) => Array.from({ length: n }, () => ({ durationMs: ms }));
const tag = (name, from, to, direction = 'forward') => ({ name, from, to, direction, repeat: 0 });
await attempt('1m: AUDIT H1: 256 ping-pong tags over 256 frames make two groups, the rest named in the notice, and the plan stays quick', () => {
  const t0 = Date.now();
  const plan = P.planImport({ width: 16, height: 16, frames: fr(256), tags: Array.from({ length: 256 }, () => tag('', 0, 255, 'pingpong')), notes: [] });
  const ms = Date.now() - t0;
  const total = plan.groups.reduce((a, g) => a + g.frames.length, 0);
  return { ok: plan.groups.length === 2 && total === 1020 && plan.notice.length === 1 && plan.notice[0] === 'Some tags were left out: one file brings in at most 64 animations and 1,024 frames across them. Left out: Tag 3, Tag 4, Tag 5, Tag 6, Tag 7 and 249 more.' && ms < 200, detail: { g: plan.groups.length, total, notice: plan.notice, ms } };
});
await attempt('1m2: at most 64 groups; a tag too long to fit is left out while a shorter later one still fits', () => {
  const many = P.planImport({ width: 4, height: 4, frames: fr(100), tags: Array.from({ length: 70 }, (_, i) => tag(`t${i}`, i, i)), notes: [] });
  const mixed = P.planImport({ width: 4, height: 4, frames: fr(256), tags: [tag('long', 0, 255, 'pingpong'), tag('mid', 0, 255), tag('too', 0, 255, 'pingpong'), tag('short', 0, 3)], notes: [] });
  return {
    ok: many.groups.length === 64 && many.notice[0] === 'Some tags were left out: one file brings in at most 64 animations and 1,024 frames across them. Left out: t64, t65, t66, t67, t68 and 1 more.'
      && same(mixed.groups.map((g) => g.name), ['long', 'mid', 'short']) && mixed.notice[0] === 'Some tags were left out: one file brings in at most 64 animations and 1,024 frames across them. Left out: too.'
      && P.ASE_IMPORT_MAX_GROUPS === 64 && P.ASE_IMPORT_MAX_GROUP_FRAMES === 1024,
    detail: [many.groups.length, many.notice, mixed.groups.map((g) => g.name), mixed.notice],
  };
});
await attempt('1m3: a ping-pong tag counts as played (2n - 2 frames); exactly 1,024 group frames fit, one more does not', () => {
  const exact = P.planImport({ width: 4, height: 4, frames: fr(256), tags: [tag('a', 0, 255), tag('b', 0, 255), tag('c', 0, 255), tag('d', 0, 255)], notes: [] });
  const over = P.planImport({ width: 4, height: 4, frames: fr(256), tags: [tag('a', 0, 255), tag('b', 0, 255), tag('c', 0, 255), tag('d', 0, 255), tag('e', 0, 0)], notes: [] });
  const pp = P.planImport({ width: 4, height: 4, frames: fr(256), tags: [tag('p', 0, 255, 'pingpong'), tag('q', 0, 7, 'pingpong_reverse'), tag('r', 0, 2, 'pingpong')], notes: [] });
  return { ok: exact.groups.length === 4 && over.groups.length === 4 && over.notice.length === 1 && same(pp.groups.map((g) => g.frames.length), [510, 14, 4]), detail: [exact.groups.length, over.groups.length, pp.groups.map((g) => g.frames.length)] };
});
await attempt('1n: the file is refused before reading only past 50 MiB; a hand-off that throws or rejects shows the read-failed words', async () => {
  const at = P.asepriteFileRefusal({ size: 50 * 1024 * 1024 });
  const past = P.asepriteFileRefusal({ size: 50 * 1024 * 1024 + 1 });
  const fine = await P.handOffAseprite(async () => 'words', {}, null);
  const rejects = await P.handOffAseprite(async () => { throw new Error('x'); }, {}, null);
  const throws = await P.handOffAseprite(() => { throw new Error('y'); }, {}, null);
  const note = await P.handOffAseprite(async (f, n) => n, {}, 'note');
  return { ok: at === null && past === RD.ASE_ERROR_WORDS['too-big'] && fine === 'words' && rejects === P.ASE_IMPORT_WORDS.readFailed && throws === P.ASE_IMPORT_WORDS.readFailed && note === 'note', detail: [at, past, fine, rejects, throws, note] };
});
await attempt('1o: DESIGN\'s new words (2026-12-21-019): the reader not starting, a failed read, the file types', () => {
  const W = P.ASE_IMPORT_WORDS;
  return W.noStart === 'The Aseprite reader did not start. Reload the page and try again.' && W.readFailed === 'This file could not be read. Try again, or re-save it in Aseprite.'
    && W.badType === 'This file type is not supported. Use PNG, WEBP, GIF or Aseprite.';
});

// ---------------------------------------------------------------------------
// 2. The client: checked answers, the limit, failures, no Worker.
const W2 = 2, H2 = 1;
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const good = () => ({ id: 1, ok: true, width: W2, height: H2, durations: [80], frames: [PNG], sheet: new Blob(['png']), tags: [{ name: 't', from: 0, to: 0, direction: 'forward', repeat: 0 }, { name: 'bad', from: 0, to: 3, direction: 'forward', repeat: 0 }], notes: [], flattened: [] });
class StandIn {
  constructor(behave) { this.behave = behave; this.terminated = false; this.posted = null; this.transfer = null; StandIn.last = this; }
  postMessage(msg, transfer) {
    if (this.behave === 'throw') throw new Error('cannot post');
    this.posted = msg; this.transfer = transfer;
    const send = (data) => setTimeout(() => this.onmessage?.({ data }), 5);
    if (this.behave !== 'crash' && this.behave !== 'silent') send({ ready: true });
    if (this.behave === 'ok') send(good());
    if (this.behave === 'refuse') send({ id: 1, ok: false, error: 'tilemap', message: 'x' });
    if (this.behave === 'junk') send({ id: 1, ok: true, width: 2, height: 1, durations: [80], frames: ['not a png'], sheet: new Blob(['x']) });
    if (this.behave === 'crash' || this.behave === 'readycrash') setTimeout(() => this.onerror?.({}), 10);
    if (this.behave === 'garbled') setTimeout(() => this.onmessageerror?.({}), 10);
  }
  terminate() { this.terminated = true; }
}
await attempt('2a: a good answer comes back checked; tags past the frames are dropped; only names count as flattened layers; the bytes are transferred and the Worker stopped', async () => {
  const bytes = new ArrayBuffer(8);
  const r = await CL.readAsepriteInWorker(bytes, { makeWorker: () => new StandIn('ok') });
  const w = StandIn.last;
  const f = CL.checkReply({ ...good(), flattened: ['Top', 'Base'] });
  const bad = CL.checkReply({ ...good(), flattened: ['Top', 3] });
  return { ok: r.ok && r.sprite.frames.length === 1 && same(r.sprite.frameUrls, [PNG]) && r.sprite.sheet instanceof Blob && r.sprite.tags.length === 1 && w.terminated && w.posted.bytes === bytes && same(w.transfer, [bytes])
    && f.ok && same(f.sprite.flattened, ['Top', 'Base']) && !bad.ok && bad.error === 'bad-chunk', detail: [r, f.ok && f.sprite.flattened, bad.error] };
});
await attempt('2b: no answer within the limit: timeout, with DESIGN\'s words, and the Worker is stopped', async () => {
  const t = Date.now();
  const r = await CL.readAsepriteInWorker(new ArrayBuffer(4), { timeoutMs: 60, makeWorker: () => new StandIn('silent') });
  return { ok: !r.ok && r.error === 'timeout' && r.message === P.ASE_IMPORT_WORDS.timeout && StandIn.last.terminated && Date.now() - t < 1000, detail: r };
});
await attempt('2c: the default limit is 20 s (the timer\'s own delay, AUDIT -010 L8)', async () => {
  const real = globalThis.setTimeout;
  const delays = [];
  globalThis.setTimeout = (fn, ms, ...rest) => { delays.push(ms); return real(fn, Math.min(ms ?? 0, 5), ...rest); };
  try {
    await CL.readAsepriteInWorker(new ArrayBuffer(4), { makeWorker: () => new StandIn('silent') });
  } finally { globalThis.setTimeout = real; }
  return { ok: delays.includes(20000) && !delays.some((d) => d > 20000), detail: delays };
});
await attempt('2d: no Worker in the browser, or one that cannot take the message: no-worker, never a read on the page', async () => {
  const a = await CL.readAsepriteInWorker(new ArrayBuffer(4), { makeWorker: () => null });
  const b = await CL.readAsepriteInWorker(new ArrayBuffer(4), { makeWorker: () => new StandIn('throw') });
  const c = CL.makeReaderWorker();
  return { ok: !a.ok && a.error === 'no-worker' && a.message === P.ASE_IMPORT_WORDS.noWorker && !b.ok && b.error === 'no-worker' && c === null, detail: [a, b, c] };
});
await attempt('2e: a Worker that fails before it is ready did not start (no-start); after, likely out of memory (too-complex); a refusal keeps its code; a malformed or unreadable answer gives bad-chunk', async () => {
  const a = await CL.readAsepriteInWorker(new ArrayBuffer(4), { makeWorker: () => new StandIn('crash') });
  const a2 = await CL.readAsepriteInWorker(new ArrayBuffer(4), { makeWorker: () => new StandIn('readycrash') });
  const b = await CL.readAsepriteInWorker(new ArrayBuffer(4), { makeWorker: () => new StandIn('refuse') });
  const c = await CL.readAsepriteInWorker(new ArrayBuffer(4), { makeWorker: () => new StandIn('junk') });
  const d = await CL.readAsepriteInWorker(new ArrayBuffer(4), { timeoutMs: 500, makeWorker: () => new StandIn('garbled') });
  return { ok: a.error === 'no-start' && a.message === P.ASE_IMPORT_WORDS.noStart && a2.error === 'too-complex' && b.error === 'tilemap' && b.message === RD.ASE_ERROR_WORDS.tilemap && c.error === 'bad-chunk' && d.error === 'bad-chunk', detail: [a.error, a2.error, b.error, c.error, d.error] };
});
await attempt('2e2: a stop from the page (abort) ends the read at once and stops the Worker; an abort before it starts makes no Worker', async () => {
  const ctl = new AbortController();
  const p = CL.readAsepriteInWorker(new ArrayBuffer(4), { makeWorker: () => new StandIn('silent'), signal: ctl.signal });
  const w = StandIn.last;
  ctl.abort();
  const r = await p;
  let made = 0;
  const pre = new AbortController(); pre.abort();
  const r2 = await CL.readAsepriteInWorker(new ArrayBuffer(4), { makeWorker: () => { made++; return new StandIn('ok'); }, signal: pre.signal });
  return { ok: !r.ok && r.error === 'aborted' && r.message === '' && w.terminated && !r2.ok && r2.error === 'aborted' && made === 0, detail: [r, r2, made] };
});
await attempt('2f: checkReply refuses malformed answers: sizes, frames by index, durations, images, the sheet, caps, and prototype keys as codes (AUDIT -010 L1)', () => {
  const g = good();
  const sparse = [80]; sparse.length = 2;
  const sparseUrls = [PNG]; sparseUrls.length = 2;
  const many = (n) => ({ ...g, durations: Array(n).fill(80), frames: Array(n).fill(PNG) });
  const cases = {
    nul: null, empty: {}, okOnly: { ok: true }, okString: { ...g, ok: 'true' }, noFrames: { ...g, durations: [], frames: [] },
    zero: { ...g, durations: [0] }, inf: { ...g, durations: [Infinity] }, nan: { ...g, durations: [NaN] }, holes: { ...g, durations: sparse, frames: sparseUrls },
    notPng: { ...g, frames: ['data:image/gif;base64,AA'] }, noSheet: { ...g, sheet: undefined }, emptySheet: { ...g, sheet: new Blob([]) },
    wide: { ...g, width: 1025 }, frames257: many(257), tags257: { ...g, tags: Array(257).fill(g.tags[0]) }, badTag: { ...g, tags: [{ name: 't', from: 0, to: 0, direction: 'sideways', repeat: 0 }] },
    badNote: { ...g, notes: [{ code: 'eval', names: [] }] }, rm: { ok: false, error: 'rm -rf' },
    ctor: { ok: false, error: 'constructor' }, proto: { ok: false, error: '__proto__' }, toStr: { ok: false, error: 'toString' }, valueOf: { ok: false, error: 'valueOf' },
  };
  const got = Object.fromEntries(Object.entries(cases).map(([k, c]) => { const r = CL.checkReply(c); return [k, r.ok ? 'ok' : `${r.error}:${typeof r.message}`]; }));
  const big = CL.checkReply({ ...g, width: 1024, height: 1024, durations: Array(9).fill(80), frames: Array(9).fill(PNG) });
  const pass = CL.checkReply({ ok: false, error: 'read-failed' });
  const nw = CL.checkReply({ ok: false, error: 'no-worker' });
  const words = CL.checkReply({ ok: false, error: 'toString' });
  const direct = ['constructor', '__proto__', 'toString', 'hasOwnProperty'].map((c) => CL.importErrorMessage(c));
  return {
    ok: Object.values(got).every((v) => v === 'bad-chunk:string') && words.message === RD.ASE_ERROR_WORDS['bad-chunk'] && direct.every((m) => m === RD.ASE_ERROR_WORDS['bad-chunk'])
      && !big.ok && big.error === 'too-much-data' && pass.error === 'read-failed' && pass.message === P.ASE_IMPORT_WORDS.readFailed && nw.error === 'no-worker' && CL.checkReply(g).ok,
    detail: { got, big: big.error, pass: pass.error, nw: nw.error },
  };
});

// ---------------------------------------------------------------------------
// 2g. The session, from the Worker's images: frames at their places with
//     their durations, groups as planned, and a save round trip.
await attempt('2g: the session: sheet size, frames with their images and durations, groups as planned, and a save round trip', async () => {
  const S = await load('src/lib/asepriteImportSession.ts', 'session');
  const SS = await load('src/lib/sheetSession.ts', 'sheetSession');
  const w = 2, h = 2, n = 6;
  const frames = Array.from({ length: n }, (_, i) => ({ durationMs: i === 5 ? 500 : 50 }));
  const frameUrls = Array.from({ length: n }, (_, i) => `${PNG}#${i}`);
  const tags = [{ name: 'Hit', from: 3, to: 5, direction: 'pingpong', repeat: 0 }, { name: 'Idle', from: 0, to: 1, direction: 'forward', repeat: 2 }];
  const sprite = { width: w, height: h, frames, tags, notes: [], flattened: [], sheet: new Blob(['png'], { type: 'image/png' }), frameUrls };
  const plan = P.planImport(sprite);
  const st = await S.buildImportSession(sprite, plan, S.importSheetName('hero.walk.aseprite'), 42);
  const sheet = st.spriteSheet;
  const all = sheet.animations[0];
  const [hit, idle] = st.animations;
  const okSheet = sheet.name === 'hero.walk' && sheet.id === 'sheet-42' && sheet.columns === 3 && sheet.rows === 2 && sheet.totalFrames === n && sheet.frameWidth === w && /^blob:/.test(sheet.sourceImage);
  const okPlaced = same(all.frames.map((f) => [f.x, f.y]), [[0, 0], [2, 0], [4, 0], [0, 2], [2, 2], [4, 2]]) && same(all.frames.map((f) => st.frameDataUrls.get(f.id)), frameUrls);
  const okFrames = all.id === 'all-frames' && all.fps === 20 && all.loop && all.frames.length === n && same(all.frames.map((f) => f.duration), [50, 50, 50, 50, 50, 500]) && st.frameDataUrls.size === n;
  const okGroups = hit.id === 'aseprite-42-0' && same(hit.frames.map((f) => all.frames.indexOf(f)), [3, 4, 5, 4]) && hit.loop && hit.fps === 20 && idle.name === 'Idle' && !idle.loop && same(idle.frames.map((f) => all.frames.indexOf(f)), [0, 1]);
  const rec = SS.serializeSheetSession(st, new Blob(['png']), 1);
  const back = SS.deserializeSheetSession(JSON.parse(JSON.stringify({ ...rec, sheetBytes: null })), 'blob:x');
  const okRound = !!back && same(back.animations[0].frames.map((f) => f.duration), [50, 50, 500, 50]) && back.animations[1].loop === false && back.spriteSheet.columns === 3;
  let refused = false;
  try { await S.buildImportSession({ ...sprite, frameUrls: frameUrls.slice(1) }, plan, 'x', 1); } catch { refused = true; }
  URL.revokeObjectURL(sheet.sourceImage);
  return { ok: okSheet && okPlaced && okFrames && okGroups && okRound && refused, detail: { okSheet, okPlaced, okFrames, okGroups, okRound, refused } };
});

// ---------------------------------------------------------------------------
// 2h. The encoder, with stand-in canvases: each frame at its place on the
//     sheet, a PNG per frame in order, the sheet last.
globalThis.ImageData = globalThis.ImageData ?? class { constructor(data, w, h) { this.data = data; this.width = w; this.height = h; } };
const drawLog = [];
class FakeCanvas {
  constructor(w, h) { this.width = w; this.height = h; this.last = null; }
  getContext() { return { putImageData: (img, x, y) => { this.last = img.data[0]; drawLog.push({ w: this.width, first: img.data[0], x, y }); }, clearRect: () => {} }; }
  async convertToBlob() { return new Blob([`${this.width}x${this.height}:${this.last}`], { type: 'image/png' }); }
}
await attempt('2h: the encoder lays each frame at its place on the sheet and gives a PNG per frame in order, then the sheet', async () => {
  const E = await load('src/lib/asepriteImportEncode.ts', 'encode');
  drawLog.length = 0;
  const plan = P.planImport({ width: 2, height: 2, frames: fr(5), tags: [], notes: [] });
  const pixels = Array.from({ length: 5 }, (_, i) => new Uint8ClampedArray(16).fill(10 + i));
  const urls = [];
  const out = await E.encodeImport(pixels, plan, (w, h) => new FakeCanvas(w, h), (blob) => { urls.push(blob.size); return `${PNG}#${urls.length}`; });
  const onSheet = drawLog.filter((d) => d.w === plan.columns * 2).map((d) => [d.first, d.x, d.y]);
  const text = await out.sheet.text();
  return { ok: same(onSheet, [[10, 0, 0], [11, 2, 0], [12, 4, 0], [13, 0, 2], [14, 2, 2]]) && out.frameUrls.length === 5 && out.frameUrls[4] === `${PNG}#5` && text === '6x4:14', detail: { onSheet, n: out.frameUrls.length, text } };
});

// ---------------------------------------------------------------------------
// 2i. The page's steps (runAsepriteImport), with stand-ins: the confirm
//     decides, a later action wins and stops the read, failures have words.
const F = (await load('src/lib/asepriteImportFlow.ts', 'flow')) ?? {};
const okRead = () => ({ ok: true, sprite: { width: 2, height: 2, frames: fr(2), tags: [tag('Walk', 0, 1)], notes: [], flattened: ['A', 'B'], sheet: new Blob(['x']), frameUrls: [PNG, PNG] } });
function flowDeps(over = {}) {
  const log = [];
  let current = true;
  const d = {
    log, setCurrent: (v) => { current = v; },
    begin: () => { log.push('begin'); return 1; },
    isCurrent: () => current,
    onStale: () => log.push('stale'),
    bytesOf: async () => new ArrayBuffer(4),
    read: async () => okRead(),
    build: async (sprite, plan, name) => { log.push(`build:${name}`); return { spriteSheet: { id: 's1', sourceImage: 'blob:sheet' }, animations: [] }; },
    confirm: (run, cancel) => { log.push('confirm'); d.pending = { run, cancel }; },
    apply: (session, notice) => log.push(`apply:${session.spriteSheet.id}:${notice.join('|')}`),
    revoke: (url) => log.push(`revoke:${url}`),
    watchMs: 5,
    ...over,
  };
  return d;
}
await attempt('2i: nothing is replaced before the confirm runs; the notice leads with the drop note; Cancel gives the sheet\'s URL back (AUDIT -010 L8)', async () => {
  const a = flowDeps();
  const r = await F.runAsepriteImport({ name: 'hero.aseprite' }, 'note', a);
  const before = [...a.log];
  a.pending.run();
  const b = flowDeps();
  await F.runAsepriteImport({ name: 'hero.aseprite' }, null, b);
  b.pending.cancel();
  return {
    ok: r === null && same(before, ['begin', 'build:hero.aseprite', 'confirm']) && a.log.at(-1) === 'apply:s1:note|Layers were flattened into one image: A, B. Your file is unchanged.'
      && same(b.log, ['begin', 'build:hero.aseprite', 'confirm', 'revoke:blob:sheet']),
    detail: [before, a.log, b.log],
  };
});
await attempt('2i2: a later action wins: a result that lands late is dropped (and its sheet URL given back), and the read is stopped as soon as something newer happens', async () => {
  const a = flowDeps({ read: async () => { a.setCurrent(false); return okRead(); } });
  const ra = await F.runAsepriteImport({ name: 'a.ase' }, null, a);
  const b = flowDeps({ build: async () => { b.setCurrent(false); return { spriteSheet: { id: 's2', sourceImage: 'blob:late' } }; } });
  const rb = await F.runAsepriteImport({ name: 'b.ase' }, null, b);
  let seen = null;
  const c = flowDeps({ read: (bytes, signal) => new Promise((res) => { seen = signal; signal.addEventListener('abort', () => res({ ok: false, error: 'aborted', message: '' })); setTimeout(() => c.setCurrent(false), 20); }) });
  const t = Date.now();
  const rc = await F.runAsepriteImport({ name: 'c.ase' }, null, c);
  return {
    ok: ra === null && same(a.log, ['begin', 'stale']) && rb === null && same(b.log, ['begin', 'revoke:blob:late', 'stale']) && rc === null && seen.aborted && Date.now() - t < 500 && !c.log.includes('confirm'),
    detail: [a.log, b.log, c.log, Date.now() - t],
  };
});
await attempt('2i3: failures have words: an unreadable file and a failed build give the read-failed words; a refusal gives its own; too much data for one sheet gives too-much-data', async () => {
  const a = await F.runAsepriteImport({ name: 'a.ase' }, null, flowDeps({ bytesOf: async () => { throw new Error('gone'); } }));
  const b = await F.runAsepriteImport({ name: 'b.ase' }, null, flowDeps({ build: async () => { throw new Error('no'); } }));
  const c = await F.runAsepriteImport({ name: 'c.ase' }, null, flowDeps({ read: async () => ({ ok: false, error: 'tilemap', message: 'T' }) }));
  const big = okRead(); big.sprite.width = 1024; big.sprite.height = 1024; big.sprite.frames = fr(9); big.sprite.frameUrls = Array(9).fill(PNG);
  const d = await F.runAsepriteImport({ name: 'd.ase' }, null, flowDeps({ read: async () => big }));
  return { ok: a === P.ASE_IMPORT_WORDS.readFailed && b === P.ASE_IMPORT_WORDS.readFailed && c === 'T' && d === RD.ASE_ERROR_WORDS['too-much-data'], detail: [a, b, c, d] };
});

// ---------------------------------------------------------------------------
// 3. The Worker itself, with a stand-in scope, canvases and data URL reader:
//    it says it is ready, reads, plans, encodes, and answers once.
const posted = [];
globalThis.self = { postMessage: (msg, transfer) => posted.push({ msg, transfer }) };
const W = await load('src/lib/asepriteImport.worker.ts', 'worker');
const ask = async (id, bytes) => { posted.length = 0; await globalThis.self.onmessage({ data: { id, bytes } }); return posted.map((x) => x.msg); };
const fileBytes = (rel) => { const b = fs.readFileSync(path.join(ROOT, rel)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const readyFirst = posted.length === 1 && posted[0].msg.ready === true && posted[0].msg.id === undefined;
await attempt('3a: the Worker says it is ready when it loads, then reads a real file and answers with the plan\'s inputs, a PNG per frame and the sheet', async () => {
  globalThis.OffscreenCanvas = FakeCanvas;
  globalThis.FileReaderSync = class { readAsDataURL(blob) { return `${PNG}#${blob.size}`; } };
  const [m] = await ask(7, fileBytes('scripts/fixtures/aseprite-cc0/pixel-art-key-blue.aseprite'));
  const checked = m && CL.checkReply(m);
  return { ok: !!W && readyFirst && m.id === 7 && m.ok && m.durations.length === 12 && m.frames.length === 12 && m.frames.every((u) => u.startsWith(PNG)) && m.sheet instanceof Blob && same(m.flattened, ['Layer 1']) && checked.ok && checked.sprite.frameUrls.length === 12, detail: m && { id: m.id, ok: m.ok, n: m.frames?.length, readyFirst } };
});
await attempt('3b: the Worker answers a damaged file with its error code', async () => {
  const out = await ask(8, new Uint8Array([1, 2, 3, 4, 5, 6, 7]).buffer);
  return { ok: out.length === 1 && out[0].id === 8 && out[0].ok === false && out[0].error === 'not-aseprite', detail: out };
});
await attempt('3c: past the sheet\'s budget the reader refuses from the header, before reading anything else (AUDIT -010 M1)', async () => {
  // A bare header: 200 frames of 256 by 256 (13 Mpx), 32 bpp, nothing after it.
  const h = new DataView(new ArrayBuffer(128));
  h.setUint32(0, 128, true); h.setUint16(4, 0xa5e0, true); h.setUint16(6, 200, true); h.setUint16(8, 256, true); h.setUint16(10, 256, true); h.setUint16(12, 32, true);
  const out = await ask(9, h.buffer);
  const under = new DataView(new ArrayBuffer(128));
  under.setUint32(0, 128, true); under.setUint16(4, 0xa5e0, true); under.setUint16(6, 100, true); under.setUint16(8, 256, true); under.setUint16(10, 256, true); under.setUint16(12, 32, true);
  const out2 = await ask(10, under.buffer);
  return { ok: out[0].error === 'too-much-data' && out2[0].error !== 'too-much-data', detail: [out, out2] };
});
await attempt('3d: a browser that cannot draw off the page gets the plain refusal; a failure while drawing gives read-failed, never a damaged-file message (L2)', async () => {
  const saved = globalThis.OffscreenCanvas;
  delete globalThis.OffscreenCanvas;
  const [a] = await ask(11, fileBytes('scripts/fixtures/aseprite-cc0/pixel-art-key-blue.aseprite'));
  globalThis.OffscreenCanvas = class extends FakeCanvas { getContext() { return null; } };
  const [b] = await ask(12, fileBytes('scripts/fixtures/aseprite-cc0/pixel-art-key-blue.aseprite'));
  globalThis.OffscreenCanvas = saved;
  return { ok: a.error === 'no-worker' && b.error === 'read-failed' && CL.checkReply(b).message === P.ASE_IMPORT_WORDS.readFailed, detail: [a, b] };
});

// ---------------------------------------------------------------------------
// 4. The wiring.
const zone = read('src/components/sprites/UploadZone.tsx');
const page = read('src/app/upload/page.tsx');
const handler = page.slice(page.indexOf('const handleAsepriteFile'), page.indexOf('/** B4 view\'s "Replace sheet"'));
await attempt('4a: UploadZone takes Aseprite files only where onAsepriteFile is given, by name, refusing past 50 MB before reading', () =>
  /accept=\{onAsepriteFile \? '\.png,\.webp,\.gif,\.aseprite,\.ase' : '\.png,\.webp,\.gif'\}/.test(zone)
  && /if \(onAsepriteFile && isAsepriteName\(file\.name\)\) \{\s+const refusal = asepriteFileRefusal\(file\);\s+if \(refusal\) \{\s+setError\(refusal\);\s+return;/.test(zone)
  && /ACCEPTED_TYPES\.includes\(f\.type\) \|\| \(!!onAsepriteFile && isAsepriteName\(f\.name\)\)/.test(zone));
await attempt('4b: UploadZone shows the reading line while the page reads, hands the file over through handOffAseprite, and names Aseprite in the wrong-type words', () =>
  /if \(reading\) \{[\s\S]*?ASE_IMPORT_WORDS\.reading/.test(zone) && /setReading\(true\);\s+void handOffAseprite\(onAsepriteFile, file, note\)\.then\(\(message\) => \{\s+if \(message\) refocusRef\.current = true;\s+setError\(message\);\s+setReading\(false\);/.test(zone)
  && /\{onAsepriteFile \? ASE_IMPORT_WORDS\.dropLine : <>PNG, WEBP, or GIF &middot; Max 10 MB<\/>\}/.test(zone)
  && /setError\(onAsepriteFile \? ASE_IMPORT_WORDS\.badType : 'Invalid file type\. Please use PNG, WEBP, or GIF\.'\)/.test(zone));
await attempt('4c: the Upload page runs runAsepriteImport with the Worker\'s client (stoppable), the session builder, and its confirm counting a saved sheet', () =>
  /onAsepriteFile=\{handleAsepriteFile\}/.test(page) && /runAsepriteImport\(file, dropNote, \{/.test(handler)
  && /read: \(bytes, signal\) => readAsepriteInWorker\(bytes, \{ signal \}\)/.test(handler)
  // Project palette P3: build also keeps the file's palette for "Use this file's palette".
  && /build: \(sprite, plan, fileName\) => \{\s*importPaletteRef\.current = sprite\.palette;\s*return buildImportSession\(sprite, plan, importSheetName\(fileName\)\);\s*\}/.test(handler)
  && /confirm: \(run, cancel\) => askBeforeDiscard\(run, cancel, \{ alsoSaved: true \}\)/.test(handler)
  && /begin: \(\) => \{\s+ownership\.bump\(\);\s+return ownership\.capture\(\);/.test(handler) && /apply: \(session, notice\) => \{[\s\S]*?restoreSheetSession\(session\);/.test(handler));
await attempt('4d: the confirm asks while a saved sheet is offered for Restore (AUDIT -010 L3)', () =>
  /offerRestoreRef\.current = sheetSession\.offerRestore;/.test(page)
  && /if \(useSpriteStore\.getState\(\)\.animations\.length > 0 \|\| \(opts\?\.alsoSaved && offerRestoreRef\.current\)\)/.test(page));
await attempt('4d2: an imported sheet\'s image URL is given back once another sheet replaces it, or another import does (L5)', () =>
  /if \(importedSheet\) URL\.revokeObjectURL\(importedSheet\.url\);\s+importedSheet = \{ sheetId: session\.spriteSheet\.id, url: session\.spriteSheet\.sourceImage \};\s+restoreSheetSession\(session\);/.test(handler)
  && /if \(importedSheet && importedSheet\.sheetId !== loadedSheetId\) \{\s+URL\.revokeObjectURL\(importedSheet\.url\);\s+importedSheet = null;/.test(page));
await attempt('4e: the notice shows in amber at the panel\'s full width, wrapping long names, for the sheet it came with only, and comes back after Continue and back (L7)', () =>
  /\{aseNotice\?\.sheetId === spriteSheet\.id && \(\s+<div className="mt-3 \[overflow-wrap:anywhere\]">[\s\S]*?text-accent-amber/.test(page)
  && /useState<\{ sheetId: string; lines: string\[\] \} \| null>\(\(\) => importNotice\)/.test(page) && /importNotice = n;/.test(page));
await attempt('4e2: a drop of several files carries its note to the loaded sheet', () =>
  /handOffAseprite\(onAsepriteFile, file, note\)/.test(zone) && /\(file: File, dropNote: string \| null\): Promise<string \| null> =>\s+runAsepriteImport\(file, dropNote,/.test(handler));
await attempt('4e3: after a failed read focus goes back to Browse files, not the page (L6)', () =>
  /if \(message\) refocusRef\.current = true;/.test(zone) && /if \(!active \|\| active === document\.body\) zoneRef\.current\?\.querySelector<HTMLButtonElement>\('button'\)\?\.focus\(\);/.test(zone) && /<div ref=\{zoneRef\}>/.test(zone));
await attempt('4f: the editor landing passes onAsepriteFile only when its page opens Aseprite files with layers (Layers L4, S3), and reads them with readAsepriteLayersInWorker, not the sheet import', () => {
  const src = read('src/components/sprites/EditorLanding.tsx');
  return /onAsepriteFile=\{onAsepriteReady \? handleAsepriteFile : undefined\}/.test(src) && /readAsepriteLayersInWorker\(bytes, file\.name\)/.test(src) && !/runAsepriteImport|readAsepriteInWorker\(/.test(src);
});
await attempt('4h: the pages load the words, not the reader: nothing outside the Worker imports a value from asepriteReader (L4)', () => {
  const files = ['src/components/sprites/UploadZone.tsx', 'src/app/upload/page.tsx', 'src/lib/asepriteImport.ts', 'src/lib/asepriteImportClient.ts', 'src/lib/asepriteImportFlow.ts', 'src/lib/asepriteImportSession.ts', 'src/lib/asepriteImportEncode.ts'];
  const bad = files.filter((f) => /^import (?!type )[^;]*from '(?:@\/lib\/|\.\/)asepriteReader';/m.test(read(f)));
  return { ok: bad.length === 0 && /from '\.\/asepriteWords'/.test(read('src/lib/asepriteReader.ts')), detail: bad };
});
await attempt('4g: none of the five held files is touched, and no em dash in the new or changed files', () => {
  const dash = String.fromCharCode(0x2014);
  // New files whole; the two changed files carry older em dashes in comments this change did not write.
  const files = ['src/lib/asepriteImport.ts', 'src/lib/asepriteImportClient.ts', 'src/lib/asepriteImportSession.ts', 'src/lib/asepriteImport.worker.ts', 'src/lib/asepriteImportEncode.ts', 'src/lib/asepriteImportFlow.ts', 'src/lib/asepriteWords.ts', 'scripts/aseprite-import-test.mjs'];
  const held = ['src/components/sprites/AnimateForm.tsx', 'src/components/sprites/GenerationForm.tsx', 'src/app/generate/page.tsx', 'src/app/buy-tokens/page.tsx', 'src/components/sprites/TextAnimationForm.tsx'];
  return files.every((f) => has(f) && !read(f).includes(dash)) && held.every((f) => !read(f).includes('aseprite') && !read(f).includes('Aseprite'));
});

console.log(`\n${failed === 0 ? 'all passed' : `${failed} failed`}`);
process.exit(failed === 0 ? 0 : 1);
