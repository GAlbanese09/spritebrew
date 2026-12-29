// scripts/export-file-names-test.mjs
//
// The names of an export's own files (AUDIT's sweep of main 647c9324, M2 and
// L2; HQ 2026-12-22-118). A sheet whose name has no Latin letters or digits
// (歩く騎士, or emoji only) used to export ".png", ".json", ".tres" and a
// ".tscn" pointing at res://.tres: hidden files, and a scene that loads
// nothing. Now every exporter, the starter scene and the export page use one
// fallback, "spritesheet", as the GIF zip already did. And a file base is cut
// to 100 characters, so a long name or tag never makes an entry longer than
// file systems take, while names stay unique after the cut.
//
// Runs the real exportEngine.ts and the real sanitizeFilename under a
// stand-in DOM; downloads and zips are captured instead of saved. Run from
// the repo root: `node scripts/export-file-names-test.mjs`.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.export-file-names-test');
fs.mkdirSync(OUT, { recursive: true });
let failed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  ${JSON.stringify(detail).slice(0, 400)}`}`);
  if (!ok) failed++;
}
async function attempt(name, fn) {
  try {
    const r = await fn();
    if (r && typeof r === 'object' && 'ok' in r) check(name, r.ok, r.detail);
    else check(name, !!r);
  } catch (e) { check(name, false, { error: String(e && e.message ? e.message : e).slice(0, 200) }); }
}

fs.writeFileSync(path.join(OUT, 'downloadUtils.stub.mjs'), `
export { assembleGridSheet, assembleStripSheet, resizeFrame, sanitizeFilename } from ${JSON.stringify(path.join(ROOT, 'src/lib/downloadUtils.ts'))};
const captured = (globalThis.__fnCaptured ??= []);
export async function canvasToBlob(c) { return { png: true, w: c.width, h: c.height }; }
export function downloadFile(data, name) { captured.push({ name, data }); }
export async function downloadAsZip(files, name) { captured.push({ zip: name, files }); }
`);
fs.writeFileSync(path.join(OUT, 'spriteUtils.stub.mjs'), `
export async function loadImage() { return { naturalWidth: 2, naturalHeight: 2, width: 2, height: 2 }; }
`);
class FakeCanvas {
  constructor() { this._w = 300; this._h = 150; }
  get width() { return this._w; }
  set width(v) { this._w = Math.max(0, Math.trunc(Number(v)) || 0); }
  get height() { return this._h; }
  set height(v) { this._h = Math.max(0, Math.trunc(Number(v)) || 0); }
  getContext() {
    return new FakeContext(this);
  }
}
class FakeContext {
  constructor(canvas) { this.canvas = canvas; this.imageSmoothingEnabled = true; }
  drawImage() {}
  getImageData(x, y, w, h) { return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; }
  putImageData() {}
  fillRect() {}
  clearRect() {}
}
globalThis.document = { createElement: (tag) => { if (tag !== 'canvas') throw new Error(tag); return new FakeCanvas(); } };

await build({
  entryPoints: { exportEngine: path.join(ROOT, 'src/lib/exportEngine.ts') },
  bundle: true, format: 'esm', platform: 'node', outdir: OUT, outExtension: { '.js': '.mjs' }, logLevel: 'silent',
  alias: { '@': path.join(ROOT, 'src') },
  plugins: [{ name: 'stubs', setup(b) {
    b.onResolve({ filter: /^@\/lib\/downloadUtils$/ }, () => ({ path: path.join(OUT, 'downloadUtils.stub.mjs') }));
    b.onResolve({ filter: /^@\/lib\/spriteUtils$/ }, () => ({ path: path.join(OUT, 'spriteUtils.stub.mjs') }));
  } }],
});
const has = (rel) => fs.existsSync(path.join(ROOT, rel));
await build({
  entryPoints: { exportNames: path.join(ROOT, 'src/lib/exportNames.ts') },
  bundle: true, format: 'esm', platform: 'node', outdir: OUT, outExtension: { '.js': '.mjs' }, logLevel: 'silent',
  alias: { '@': path.join(ROOT, 'src') },
});
const E = await import(pathToFileURL(path.join(OUT, 'exportEngine.mjs')).href);
const N = await import(pathToFileURL(path.join(OUT, 'exportNames.mjs')).href);
const cap = (globalThis.__fnCaptured ??= []);
const last = () => cap[cap.length - 1];
const namesOf = (d) => (d.files ? d.files.map((f) => f.name) : [d.name]);
const key = (v) => JSON.stringify(v);

function anim(id, name, n = 2) {
  return { id, name, type: 'walk', fps: 8, loop: true, frames: Array.from({ length: n }, (_, i) => ({ id: `${id}-${i}` })) };
}
function opts(anims, extra = {}) {
  const m = new Map();
  for (const a of anims) for (const f of a.frames) m.set(f.id, 'img:2x2');
  return { animations: anims, frameDataUrls: m, frameWidth: 2, frameHeight: 2, padding: 0, powerOfTwo: false, includeMetadata: true, sheetName: 'sheet', ...extra };
}
const JA = '歩く騎士';
const EMOJI = '🐉🐉';

// ---- The helper ----
await attempt('n1 sheetFileBase: a name with Latin letters as before; one with none, or nothing, is "spritesheet"; leading and trailing dots go too', () => {
  const r = [N.sheetFileBase('My Hero'), N.sheetFileBase(JA), N.sheetFileBase(EMOJI), N.sheetFileBase(''), N.sheetFileBase(null), N.sheetFileBase(undefined), N.sheetFileBase('...'), N.sheetFileBase('.hidden'), N.sheetFileBase('Knight 歩く')];
  return { ok: key(r) === key(['my_hero', 'spritesheet', 'spritesheet', 'spritesheet', 'spritesheet', 'spritesheet', 'spritesheet', 'hidden', 'knight']) && N.SHEET_FILE_FALLBACK === 'spritesheet', detail: r };
});
await attempt('n2 a file base is cut to 100 characters, with no "_" left at the cut', () => {
  const long = 'a'.repeat(99) + ' b' + 'c'.repeat(200);
  const b = N.sheetFileBase(long);
  const f = N.fileBase('x'.repeat(300), 'animation');
  return { ok: N.FILE_BASE_MAX === 100 && b === 'a'.repeat(99) && f === 'x'.repeat(100) && N.fileBase(JA, 'animation') === 'animation', detail: { b: b.length, f: f.length } };
});
await attempt('n3 exportNames: two long names alike for 100 characters stay apart after the cut', () => {
  const a = 'walk '.repeat(30) + 'left', b = 'walk '.repeat(30) + 'right';
  const r = N.exportNames([a, b]).map((x) => x.file);
  return { ok: r[0].length <= 100 && r[1].length <= 102 && r[0] !== r[1] && r[1] === r[0] + '_2', detail: r };
});

// ---- Every exporter, with a sheet named in Japanese and one in emoji ----
for (const [label, sheetName] of [['Japanese', JA], ['emoji', EMOJI]]) {
  await attempt(`e1 ${label}: TexturePacker writes spritesheet.png and spritesheet.json`, async () => {
    await E.exportTexturePacker(opts([anim('w', 'Walk')], { sheetName }));
    return { ok: key(namesOf(last())) === key(['spritesheet.png', 'spritesheet.json']), detail: namesOf(last()) };
  });
  await attempt(`e2 ${label}: Aseprite writes spritesheet.png, .json and .aseprite`, async () => {
    await E.exportAseprite(opts([anim('w', 'Walk')], { sheetName }));
    return { ok: key(namesOf(last())) === key(['spritesheet.png', 'spritesheet.json', 'spritesheet.aseprite']), detail: namesOf(last()) };
  });
  await attempt(`e3 ${label}: RPG Maker writes $spritesheet.png`, async () => {
    await E.exportRPGMaker({ ...opts([anim('w', 'Walk', 3)], { sheetName }), rpgFrameWidth: 2, rpgFrameHeight: 2, directionMap: ['w', null, null, null] });
    return { ok: key(namesOf(last())) === key(['$spritesheet.png']), detail: namesOf(last()) };
  });
  await attempt(`e4 ${label}: Godot writes spritesheet.png, .tres and .tscn; the scene loads res://spritesheet.tres and its node is named, never res://.tres`, async () => {
    await E.exportGodot(opts([anim('w', 'Walk')], { sheetName }));
    const z = last();
    const tscn = z.files.find((f) => f.name.endsWith('.tscn'))?.data ?? '';
    return {
      ok: key(namesOf(z)) === key(['spritesheet.png', 'spritesheet.tres', 'spritesheet.tscn']) && tscn.includes('path="res://spritesheet.tres"') && !tscn.includes('res://.tres') && tscn.includes('[node name="spritesheet" type="AnimatedSprite2D"]'),
      detail: { names: namesOf(z), tscn },
    };
  });
  await attempt(`e5 ${label}: Godot with metadata off writes spritesheet.png`, async () => {
    await E.exportGodot(opts([anim('w', 'Walk')], { sheetName, includeMetadata: false }));
    return { ok: key(namesOf(last())) === key(['spritesheet.png']), detail: namesOf(last()) };
  });
}
await attempt('e6 GameMaker and raw frames, named by their animations: a tag in Japanese is "animation", never a dot-file', async () => {
  await E.exportGameMaker(opts([anim('w', JA)]));
  const gm = namesOf(last());
  await E.exportRawFrames({ ...opts([anim('w', JA)]), includeManifest: true });
  const raw = namesOf(last());
  return { ok: key(gm) === key(['animation_strip2.png']) && raw.every((n) => !/(^|\/)\./.test(n)) && raw.some((n) => n.startsWith('animation')), detail: { gm, raw } };
});
await attempt('e7 a sheet name of 300 characters: TexturePacker and Godot names are 100 characters before the extension', async () => {
  const long = 'Hero '.repeat(60);
  await E.exportTexturePacker(opts([anim('w', 'Walk')], { sheetName: long }));
  const tp = namesOf(last());
  await E.exportGodot(opts([anim('w', 'Walk')], { sheetName: long }));
  const gd = last();
  const tscn = gd.files.find((f) => f.name.endsWith('.tscn')).data;
  const base = tp[0].replace(/\.png$/, '');
  return { ok: base.length <= 100 && base.length >= 95 && namesOf(gd).every((n) => n.startsWith(base)) && tscn.includes(`res://${base}.tres`), detail: { tp, base: base.length } };
});
await attempt('e8 tags of 300 characters: every GameMaker and raw-frames entry is at most 255 bytes, and two tags alike for 100 characters stay apart', async () => {
  const a = anim('a', 'Swing '.repeat(50) + 'left'), b = anim('b', 'Swing '.repeat(50) + 'right');
  await E.exportGameMaker(opts([a, b]));
  const gm = namesOf(last());
  await E.exportRawFrames({ ...opts([a, b]), includeManifest: true });
  const raw = namesOf(last());
  const bytes = (s) => Buffer.byteLength(s, 'utf8');
  return { ok: gm.length === 2 && new Set(gm).size === 2 && [...gm, ...raw].every((n) => bytes(n) <= 255) && new Set(raw).size === raw.length, detail: { gm, raw: raw.map((n) => bytes(n)) } };
});

await attempt('e9 a project palette named in Japanese exports project_palette.hex, .gpl and .png, never hidden dot-files (AUDIT 2026-12-22-135, L1)', async () => {
  await E.exportTexturePacker(opts([anim('w', 'Walk')], { palette: { name: JA, colors: ['#1a1c2c', '#5d275d'], indexed: false, snap: false, files: true } }));
  const names = namesOf(last());
  return { ok: ['project_palette.hex', 'project_palette.gpl', 'project_palette.png'].every((n) => names.includes(n)) && !names.some((n) => n.startsWith('_') || n.startsWith('.')), detail: names };
});

// ---- The export page ----
await attempt('p1 the export page: the GIF zip and the preset note use the same helper as the exporters', () => {
  const cfg = fs.readFileSync(path.join(ROOT, 'src/components/sprites/ExportConfig.tsx'), 'utf8');
  return {
    ok: /`\$\{sheetFileBase\(opts\.sheetName\)\}_gifs\.zip`/.test(cfg) && /presetNote\(noteWithNormalMap\(activePreset\.id, activePreset\.note, [^)]*\)\), sheetFileBase\(spriteSheet\?\.name\)\)/.test(cfg)
      && /const base = fileBase\(anim\.name, 'animation'\);/.test(cfg) && !/sanitizeFilename\(/.test(cfg),
  };
});
await attempt('p2 exportEngine names its own files only through sheetFileBase', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/lib/exportEngine.ts'), 'utf8');
  return { ok: !/sanitizeFilename\(sheetName\)/.test(src) && (src.match(/sheetFileBase\(sheetName\)/g) ?? []).length === 4 && has('src/lib/exportNames.ts'), detail: (src.match(/sheetFileBase\(sheetName\)/g) ?? []).length };
});

console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
