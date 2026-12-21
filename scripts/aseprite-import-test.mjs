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
    ok: same(two, ['Layers were flattened into one image: Weapon, Outfit, Body.', 'Hidden layers were left out: Sketch. Show them in Aseprite to bring them in.'])
      && one.length === 0 && many[0] === 'Layers were flattened into one image: a, b, c, d, e and 2 more.',
    detail: [two, one, many],
  };
});
await attempt('1g3: the flattened layers are the drawn normal ones, top first as Aseprite lists them; groups and undrawn layers are not named', () => {
  const got = P.flattenedNames([
    { name: 'Body', kind: 'normal', drawn: true }, { name: 'Sketch', kind: 'normal', drawn: false }, { name: 'Kit', kind: 'group', drawn: true },
    { name: 'Outfit', kind: 'normal', drawn: true }, { name: 'Weapon', kind: 'normal', drawn: true },
  ]);
  const plan = P.planImport({ width: 1, height: 1, frames: [{ durationMs: 100 }], tags: [], notes: [], flattened: got });
  return { ok: same(got, ['Weapon', 'Outfit', 'Body']) && same(plan.notice, ['Layers were flattened into one image: Weapon, Outfit, Body.']), detail: [got, plan && plan.notice] };
});
await attempt('1h: the sheet\'s grid is near square, no side past 4096, and refuses frames past 4096 by 4096 in all', () => {
  const g = (n, w, h) => P.sheetGrid(n, w, h);
  const got = [g(100, 58, 58), g(1, 640, 640), g(256, 256, 256), g(12, 32, 32), g(65, 512, 512), g(3, 4096, 1), g(2, 4096, 2048), g(0, 8, 8)];
  return { ok: same(got, [{ columns: 10, rows: 10 }, { columns: 1, rows: 1 }, { columns: 16, rows: 16 }, { columns: 4, rows: 3 }, null, { columns: 1, rows: 3 }, { columns: 1, rows: 2 }, null]), detail: got };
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
    if (!g && n * w * h <= 4096 * 4096 && w <= 4096 && h <= 4096 && Math.floor(4096 / w) * Math.floor(4096 / h) >= n) bad = { n, w, h, g: null };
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

// ---------------------------------------------------------------------------
// 2. The client: checked answers, the limit, failures, no Worker.
const W2 = 2, H2 = 1;
const good = () => ({ id: 1, ok: true, width: W2, height: H2, frames: [{ durationMs: 80, pixels: new Uint8ClampedArray(W2 * H2 * 4) }], tags: [{ name: 't', from: 0, to: 0, direction: 'forward', repeat: 0 }, { name: 'bad', from: 0, to: 3, direction: 'forward', repeat: 0 }], notes: [] });
class StandIn {
  constructor(behave) { this.behave = behave; this.terminated = false; this.posted = null; this.transfer = null; StandIn.last = this; }
  postMessage(msg, transfer) {
    if (this.behave === 'throw') throw new Error('cannot post');
    this.posted = msg; this.transfer = transfer;
    if (this.behave === 'ok') setTimeout(() => this.onmessage?.({ data: good() }), 5);
    if (this.behave === 'refuse') setTimeout(() => this.onmessage?.({ data: { id: 1, ok: false, error: 'tilemap', message: 'x' } }), 5);
    if (this.behave === 'junk') setTimeout(() => this.onmessage?.({ data: { id: 1, ok: true, width: 2, height: 1, frames: [{ durationMs: 80, pixels: new Uint8ClampedArray(3) }] } }), 5);
    if (this.behave === 'crash') setTimeout(() => this.onerror?.({}), 5);
    if (this.behave === 'garbled') setTimeout(() => this.onmessageerror?.({}), 5);
  }
  terminate() { this.terminated = true; }
}
await attempt('2a: a good answer comes back checked; tags past the frames are dropped; only names count as flattened layers; the bytes are transferred and the Worker stopped', async () => {
  const bytes = new ArrayBuffer(8);
  const r = await CL.readAsepriteInWorker(bytes, { makeWorker: () => new StandIn('ok') });
  const w = StandIn.last;
  const f = CL.checkReply({ ...good(), flattened: ['Top', 3, null, 'Base'] });
  const none = CL.checkReply({ ...good(), flattened: 'Top' });
  return { ok: r.ok && r.sprite.frames.length === 1 && r.sprite.tags.length === 1 && w.terminated && w.posted.bytes === bytes && same(w.transfer, [bytes])
    && f.ok && same(f.sprite.flattened, ['Top', 'Base']) && none.ok && same(none.sprite.flattened, []), detail: [r, f.ok && f.sprite.flattened] };
});
await attempt('2b: no answer within the limit: timeout, with DESIGN\'s words, and the Worker is stopped', async () => {
  const t = Date.now();
  const r = await CL.readAsepriteInWorker(new ArrayBuffer(4), { timeoutMs: 60, makeWorker: () => new StandIn('silent') });
  return { ok: !r.ok && r.error === 'timeout' && r.message === P.ASE_IMPORT_WORDS.timeout && StandIn.last.terminated && Date.now() - t < 1000, detail: r };
});
await attempt('2c: the default limit is 20 s', () => /opts\.timeoutMs \?\? ASE_IMPORT_TIMEOUT_MS/.test(read('src/lib/asepriteImportClient.ts')));
await attempt('2d: no Worker in the browser, or one that cannot take the message: no-worker, never a read on the page', async () => {
  const a = await CL.readAsepriteInWorker(new ArrayBuffer(4), { makeWorker: () => null });
  const b = await CL.readAsepriteInWorker(new ArrayBuffer(4), { makeWorker: () => new StandIn('throw') });
  const c = CL.makeReaderWorker();
  return { ok: !a.ok && a.error === 'no-worker' && a.message === P.ASE_IMPORT_WORDS.noWorker && !b.ok && b.error === 'no-worker' && c === null, detail: [a, b, c] };
});
await attempt('2e: a Worker that fails (likely out of memory) gives too-complex; a refusal keeps its code; a malformed or unreadable answer gives bad-chunk', async () => {
  const a = await CL.readAsepriteInWorker(new ArrayBuffer(4), { makeWorker: () => new StandIn('crash') });
  const b = await CL.readAsepriteInWorker(new ArrayBuffer(4), { makeWorker: () => new StandIn('refuse') });
  const c = await CL.readAsepriteInWorker(new ArrayBuffer(4), { makeWorker: () => new StandIn('junk') });
  const d = await CL.readAsepriteInWorker(new ArrayBuffer(4), { timeoutMs: 500, makeWorker: () => new StandIn('garbled') });
  return { ok: a.error === 'too-complex' && b.error === 'tilemap' && b.message === RD.ASE_ERROR_WORDS.tilemap && c.error === 'bad-chunk' && d.error === 'bad-chunk', detail: [a.error, b.error, c.error, d.error] };
});
await attempt('2f: checkReply refuses missing sizes, wrong frame lengths, bad durations and an unknown error code', () => {
  const cases = [null, {}, { ok: true }, { ok: true, width: 2, height: 1, frames: [] }, { ok: true, width: 2, height: 1, frames: [{ durationMs: 0, pixels: new Uint8ClampedArray(8) }] }, { ok: false, error: 'rm -rf' }];
  const got = cases.map((c) => CL.checkReply(c)).map((r) => (r.ok ? 'ok' : r.error));
  return { ok: got.every((e) => e === 'bad-chunk'), detail: got };
});

// ---------------------------------------------------------------------------
// 2g. The session built from a plan, with a stand-in canvas: each frame drawn
//     at its place, its own duration kept, groups pointing at the right
//     frames, and the whole surviving the save and restore records.
await attempt('2g: the session: sheet size, frames at their places with their durations, groups as planned, and a save round trip', async () => {
  const draws = [];
  const mkCanvas = () => {
    const c = { width: 0, height: 0, toDataURL: () => `data:image/png;base64,F${draws.length}`, toBlob: (cb) => cb(new Blob(['png'], { type: 'image/png' })) };
    c.getContext = () => ({ putImageData: (img, x, y) => draws.push({ c, first: img.data[0], x, y }), clearRect: () => {} });
    return c;
  };
  globalThis.document = { createElement: () => mkCanvas() };
  globalThis.ImageData = class { constructor(data, w, h) { this.data = data; this.width = w; this.height = h; } };
  const S = await load('src/lib/asepriteImportSession.ts', 'session');
  const SS = await load('src/lib/sheetSession.ts', 'sheetSession');
  const w = 2, h = 2, n = 6;
  const frames = Array.from({ length: n }, (_, i) => ({ durationMs: i === 5 ? 500 : 50, pixels: new Uint8ClampedArray(w * h * 4).fill(10 + i) }));
  const tags = [{ name: 'Hit', from: 3, to: 5, direction: 'pingpong', repeat: 0 }, { name: 'Idle', from: 0, to: 1, direction: 'forward', repeat: 2 }];
  const sprite = { width: w, height: h, frames, tags, notes: [] };
  const plan = P.planImport(sprite);
  const st = await S.buildImportSession(sprite, plan, S.importSheetName('hero.walk.aseprite'), 42);
  const sheet = st.spriteSheet;
  const sheetDraws = draws.filter((d) => d.c.width === plan.columns * w);
  const placed = sheetDraws.map((d) => [d.first, d.x, d.y]);
  const all = sheet.animations[0];
  const [hit, idle] = st.animations;
  const okSheet = sheet.name === 'hero.walk' && sheet.id === 'sheet-42' && sheet.columns === 3 && sheet.rows === 2 && sheet.totalFrames === n && sheet.frameWidth === w && /^blob:/.test(sheet.sourceImage);
  const okPlaced = same(placed, [[10, 0, 0], [11, 2, 0], [12, 4, 0], [13, 0, 2], [14, 2, 2], [15, 4, 2]]);
  const okFrames = all.id === 'all-frames' && all.fps === 20 && all.loop && all.frames.length === n && same(all.frames.map((f) => f.duration), [50, 50, 50, 50, 50, 500]) && st.frameDataUrls.size === n && all.frames.every((f) => st.frameDataUrls.has(f.id));
  const okGroups = hit.id === 'aseprite-42-0' && same(hit.frames.map((f) => all.frames.indexOf(f)), [3, 4, 5, 4]) && hit.loop && hit.fps === 20 && idle.name === 'Idle' && !idle.loop && same(idle.frames.map((f) => all.frames.indexOf(f)), [0, 1]);
  const rec = SS.serializeSheetSession(st, new Blob(['png']), 1);
  const back = SS.deserializeSheetSession(JSON.parse(JSON.stringify({ ...rec, sheetBytes: null })), 'blob:x');
  const okRound = !!back && same(back.animations[0].frames.map((f) => f.duration), [50, 50, 500, 50]) && back.animations[1].loop === false && back.spriteSheet.columns === 3;
  URL.revokeObjectURL(sheet.sourceImage);
  return { ok: okSheet && okPlaced && okFrames && okGroups && okRound, detail: { okSheet, okPlaced, placed, okFrames, okGroups, okRound } };
});

// ---------------------------------------------------------------------------
// 3. The Worker itself, with a stand-in scope: it reads, answers once, and
//    transfers the frames.
await attempt('3a: the Worker reads a real file and answers with its frames, transferred', async () => {
  const posted = [];
  globalThis.self = { postMessage: (msg, transfer) => posted.push({ msg, transfer }) };
  await load('src/lib/asepriteImport.worker.ts', 'worker');
  const bytes = fs.readFileSync(path.join(ROOT, 'scripts/fixtures/aseprite-cc0/pixel-art-key-blue.aseprite'));
  const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length);
  await globalThis.self.onmessage({ data: { id: 7, bytes: ab } });
  const m = posted[0];
  const checked = m && CL.checkReply(m.msg);
  return { ok: posted.length === 1 && m.msg.id === 7 && m.msg.ok && m.msg.frames.length === 12 && m.transfer.length === 12 && m.transfer[0] === m.msg.frames[0].pixels.buffer && checked.ok && same(m.msg.flattened, ['Layer 1']) && same(checked.sprite.flattened, ['Layer 1']), detail: m && { id: m.msg.id, ok: m.msg.ok, n: m.msg.frames?.length } };
});
await attempt('3b: the Worker answers a damaged file with its error code', async () => {
  const posted = [];
  globalThis.self.postMessage = (msg) => posted.push(msg);
  await globalThis.self.onmessage({ data: { id: 8, bytes: new Uint8Array([1, 2, 3, 4, 5, 6, 7]).buffer } });
  return { ok: posted.length === 1 && posted[0].id === 8 && posted[0].ok === false && posted[0].error === 'not-aseprite', detail: posted };
});

// ---------------------------------------------------------------------------
// 4. The wiring.
const zone = read('src/components/sprites/UploadZone.tsx');
const page = read('src/app/upload/page.tsx');
await attempt('4a: UploadZone takes Aseprite files only where onAsepriteFile is given, up to 50 MB, by name', () =>
  /accept=\{onAsepriteFile \? '\.png,\.webp,\.gif,\.aseprite,\.ase' : '\.png,\.webp,\.gif'\}/.test(zone)
  && /if \(onAsepriteFile && isAsepriteName\(file\.name\)\)/.test(zone)
  && /file\.size > ASE_IMPORT_MAX_FILE_BYTES/.test(zone)
  && /ACCEPTED_TYPES\.includes\(f\.type\) \|\| \(!!onAsepriteFile && isAsepriteName\(f\.name\)\)/.test(zone));
await attempt('4b: UploadZone shows the reading line while the file is read, and the drop line where it takes Aseprite', () =>
  /if \(reading\) \{[\s\S]*?ASE_IMPORT_WORDS\.reading/.test(zone) && /setReading\(true\);\s+onAsepriteFile\(file, note\)[\s\S]*?\.finally\(\(\) => setReading\(false\)\)/.test(zone) && /\{onAsepriteFile \? ASE_IMPORT_WORDS\.dropLine : <>PNG, WEBP, or GIF &middot; Max 10 MB<\/>\}/.test(zone));
await attempt('4c: the Upload page hands Aseprite files to the Worker\'s client, plans, builds, and loads the sheet whole after asking', () =>
  /onAsepriteFile=\{handleAsepriteFile\}/.test(page) && /readAsepriteInWorker\(await file\.arrayBuffer\(\)\)/.test(page)
  && /planImport\(read\.sprite\)/.test(page) && /buildImportSession\(read\.sprite, plan, importSheetName\(file\.name\)\)/.test(page)
  && /\n      askBeforeDiscard\(\s*\(\) => \{[\s\S]*?restoreSheetSession\(session\);[\s\S]*?\},\s*\(\) => URL\.revokeObjectURL\(sheetUrl\),\s*\);/.test(page.slice(page.indexOf('const handleAsepriteFile'), page.indexOf('/** B4 view\'s "Replace sheet"'))));
await attempt('4d: a later action wins: the page checks it still owns the read after the Worker and after the sheet is drawn', () => {
  const body = page.slice(page.indexOf('const handleAsepriteFile'), page.indexOf('/** B4 view\'s "Replace sheet"'));
  return (body.match(/!ownership\.isCurrent\(token\)/g) || []).length === 2 && /if \(!ownership\.isCurrent\(token\)\) \{\s+URL\.revokeObjectURL\(sheetUrl\);/.test(body);
});
await attempt('4e: the notice shows in amber under "Sprite sheet loaded", for the sheet it came with only', () =>
  /aseNotice\?\.sheetId === spriteSheet\.id &&[\s\S]*?text-accent-amber/.test(page));
await attempt('4e2: a drop of several files carries its note to the loaded sheet, first among the notice lines', () =>
  /onAsepriteFile\(file, note\)/.test(zone) && /async \(file: File, dropNote: string \| null\)/.test(page)
  && /const lines = dropNote \? \[dropNote, \.\.\.plan\.notice\] : plan\.notice;/.test(page));
await attempt('4f: other UploadZones (the editor landing) are unchanged: they pass no onAsepriteFile', () =>
  !/onAsepriteFile/.test(read('src/components/sprites/EditorLanding.tsx')));
await attempt('4g: none of the five held files is touched, and no em dash in the new or changed files', () => {
  const dash = String.fromCharCode(0x2014);
  // New files whole; the two changed files carry older em dashes in comments this change did not write.
  const files = ['src/lib/asepriteImport.ts', 'src/lib/asepriteImportClient.ts', 'src/lib/asepriteImportSession.ts', 'src/lib/asepriteImport.worker.ts', 'scripts/aseprite-import-test.mjs'];
  const held = ['src/components/sprites/AnimateForm.tsx', 'src/components/sprites/GenerationForm.tsx', 'src/app/generate/page.tsx', 'src/app/buy-tokens/page.tsx', 'src/components/sprites/TextAnimationForm.tsx'];
  return files.every((f) => has(f) && !read(f).includes(dash)) && held.every((f) => !read(f).includes('aseprite') && !read(f).includes('Aseprite'));
});

console.log(`\n${failed === 0 ? 'all passed' : `${failed} failed`}`);
process.exit(failed === 0 ? 0 : 1);
