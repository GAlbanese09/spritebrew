// scripts/gallery-edit-test.mjs
//
// "Edit" on a Gallery card (DESIGN 2026-12-29-103 part 2, approved HQ -107;
// HQ -124: a waiting draft stays in the list, no question first). A card
// sure of its frame size hands the sheet to the editor; a card that is not
// sends it to the Slicer, which says "Check the frame size, then press Open
// in the editor." and offers that button; a still sprite opens as one frame.
// The editor's landing card links to the Gallery. Run from the repo root:
// `node scripts/gallery-edit-test.mjs`. The sheets are built from the repo's
// own art. Prints only case names and pass or fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.gallery-edit-test', 'galleryEditorHandoff.mjs');
let failed = 0;
function check(name, ok, note) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || note === undefined ? '' : ` (${JSON.stringify(note).slice(0, 300)})`}`);
  if (!ok) failed++;
}
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

let H = null;
try {
  await build({ entryPoints: [path.join(ROOT, 'src/lib/galleryEditorHandoff.ts')], bundle: true, format: 'esm', platform: 'node', outfile: OUT, logLevel: 'silent', tsconfig: path.join(ROOT, 'tsconfig.json') });
  H = await import(pathToFileURL(OUT).href);
} catch (err) {
  check('the handoff library builds', false, String(err).slice(0, 200));
  console.log(`\n${failed} failed`);
  process.exit(1);
}

/** Decodes an 8-bit RGBA, non-interlaced PNG. */
function readPng(file) {
  const b = fs.readFileSync(path.join(ROOT, file));
  let p = 8, width = 0, height = 0;
  const idat = [];
  while (p < b.length) {
    const len = b.readUInt32BE(p), type = b.toString('latin1', p + 4, p + 8), body = b.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') { width = body.readUInt32BE(0); height = body.readUInt32BE(4); } else if (type === 'IDAT') idat.push(body);
    p += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * 4, data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)], row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? data[y * stride + x - 4] : 0, up = y ? data[(y - 1) * stride + x] : 0, ul = y && x >= 4 ? data[(y - 1) * stride + x - 4] : 0;
      let v = row[x];
      if (f === 1) v += a; else if (f === 2) v += up; else if (f === 3) v += (a + up) >> 1;
      else if (f === 4) { const pp = a + up - ul, pa = Math.abs(pp - a), pb = Math.abs(pp - up), pc = Math.abs(pp - ul); v += pa <= pb && pa <= pc ? a : pb <= pc ? up : ul; }
      data[y * stride + x] = v & 255;
    }
  }
  return { width, height, data };
}
const sheet = readPng('showcase/wizard-side-walk.png'); // 256 by 256, 16 frames of 64 px
const cellOf = (s, x0, y0, w, h) => {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) out.set(s.data.subarray(((y0 + y) * s.width + x0) * 4, ((y0 + y) * s.width + x0 + w) * 4), y * w * 4);
  return out;
};
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// ── 1. The sheet as the editor opens it ──
{
  const o = H.openedFromSheet(sheet, { grid: { frameW: 64, frameH: 64, offsetX: 0, offsetY: 0, padding: 0, count: 16 }, tag: 'walk', fps: 8 });
  check('1a sixteen frames of 64 by 64', o?.width === 64 && o?.height === 64 && o?.frames.length === 16);
  check('1b in order, row-major, each the cell it came from',
    !!o && o.frames.every((f, i) => same(f.cels[0], cellOf(sheet, (i % 4) * 64, Math.floor(i / 4) * 64, 64, 64))));
  check('1c one layer, "Art", shown and unlocked', o?.layers.length === 1 && o.layers[0].name === 'Art' && o.layers[0].role === 'art' && o.layers[0].visible && !o.layers[0].locked);
  check('1d one tag over every frame, named for the action', JSON.stringify(o?.tags) === JSON.stringify([{ name: 'walk', from: 0, to: 15, direction: 'forward', repeat: 0 }]));
  check('1e 8 frames a second, as the card plays: 125 ms each', !!o && o.frames.every((f) => f.durationMs === 125));
  check('1f no notice and nothing marked from a file', o?.notice.title === '' && o.notice.lines.length === 0 && o.fromFile.notes.length === 0);
}
{
  const o = H.openedFromSheet(sheet, { grid: { frameW: 64, frameH: 64, offsetX: 0, offsetY: 0, padding: 0, count: 6 }, tag: null, fps: 8 });
  check('1g a count takes the first frames only, and no tag without an action', o?.frames.length === 6 && o.tags.length === 0);
}
{
  const o = H.openedFromSheet(sheet, { grid: null, tag: null, fps: 8 });
  check('1h a still sprite: the whole picture is one frame', o?.frames.length === 1 && o.width === 256 && o.height === 256 && same(o.frames[0].cels[0], sheet.data));
}
{
  const places = H.framePlaces(100, 60, { frameW: 20, frameH: 20, offsetX: 4, offsetY: 2, padding: 2, count: null });
  check('1i the Slicer\'s grid: offset and padding, row-major', JSON.stringify(places.slice(0, 5)) === JSON.stringify([{ x: 4, y: 2 }, { x: 26, y: 2 }, { x: 48, y: 2 }, { x: 70, y: 2 }, { x: 4, y: 24 }]) && places.length === 8, places);
}
check('1j a grid that takes no frame gives nothing', H.openedFromSheet(sheet, { grid: { frameW: 300, frameH: 300, offsetX: 0, offsetY: 0, padding: 0, count: null }, tag: null, fps: 8 }) === null);
check('1k a size that is not a whole number gives nothing', H.openedFromSheet(sheet, { grid: { frameW: 0, frameH: 64, offsetX: 0, offsetY: 0, padding: 0, count: null }, tag: null, fps: 8 }) === null);

// ── 2. Handed over once, in memory ──
{
  const h = { url: 'blob:x', grid: null, tag: null, fps: 8, name: 'n', jobId: 'j' };
  H.sendGalleryToEditor(h);
  check('2a the editor takes it once', H.takeGalleryForEditor() === h && H.takeGalleryForEditor() === null);
  H.askSlicerForEditor({ name: 'n', tag: 'walk', jobId: 'j' });
  check('2b the Slicer takes the ask once', H.takeSlicerEditorAsk()?.tag === 'walk' && H.takeSlicerEditorAsk() === null);
  check('2c the project\'s name: the prompt\'s first six words, or "Gallery sprite"', H.editorNameOf('  a knight with a long red cape and sword ') === 'a knight with a long red' && H.editorNameOf('   ') === 'Gallery sprite');
  check('2d DESIGN\'s line for the Slicer', H.SLICER_EDITOR_LINE === 'Check the frame size, then press Open in the editor.');
}

// ── 3. The Gallery card ──
const gallery = read('src/app/gallery/page.tsx');
const flat = gallery.replace(/\s+/g, ' ');
const slicerBtn = flat.indexOf('<Scissors size={14} className="mr-2 shrink-0" aria-hidden="true" /> Slicer');
const editBtn = flat.indexOf('<Pencil size={14} className="mr-2 shrink-0" aria-hidden="true" /> Edit');
const dlBtn = flat.lastIndexOf('<Download size={14} className="mr-2 shrink-0" aria-hidden="true" /> Download');
check('3a "Edit" between Send to Slicer and Download, the same kind of button', slicerBtn > 0 && editBtn > slicerBtn && dlBtn > editBtn);
check('3a2 the three wrap rather than squeeze: each keeps its words and icon', /<div className="flex flex-wrap gap-2 mt-auto">/.test(gallery) && (flat.match(/className="flex-1 min-w-fit! whitespace-nowrap"/g) ?? []).length === 3);
check('3b its name: "Edit {first words of the prompt} in the editor"', /aria-label=\{`Edit \$\{entry\.prompt\.trim\(\)\.split\(\/\\s\+\/\)\.slice\(0, 5\)\.join\(' '\)\} in the editor`\}/.test(gallery));
check('3c it runs the same act as Send to Slicer, with edit set', /onEdit=\{\(read\) => \{\s*slicerJobRef\.current = entry\.jobId;\s*slicerPressRef\.current = \{ read, edit: true \};\s*return handleSendToSlicer\(entry, read, true\);\s*\}\}/.test(gallery));
check('3d sure, or a still sprite: the editor, with the read grid and the action\'s tag',
  /if \(edit && \(entry\.mode === 'animate' \? read !== null : entryKind\(entry\) === 'create'\)\) \{\s*sendGalleryToEditor\(\{/.test(gallery) &&
  /grid: entry\.mode === 'animate' && read \? \{ frameW: read\.frameSize, frameH: read\.frameSize, offsetX: 0, offsetY: 0, padding: 0, count: read\.frames \} : null,/.test(gallery) &&
  /router\.push\('\/editor'\);\s*return;/.test(gallery));
check('3e not sure: the Slicer, asked to offer "Open in the editor"', /if \(edit\) askSlicerForEditor\(\{ name, tag: editorTagOf\(entry\.action\), jobId: entry\.jobId \}\);\s*router\.push\('\/upload'\);/.test(gallery));
check('3f "Opening in the editor…" in the card\'s live line', /<p role="status" className="sr-only">\{opening \? 'Opening in the editor…' : ''\}<\/p>/.test(gallery));
// REV 2026-12-29-171: L1, a set-aside Edit is sent again as an Edit, with its read; the nit, the line goes when the act is refused.
check('3g L1: a Send to Slicer or Edit set aside at a yes is sent again as it was pressed, with its read',
  /slicerPressRef\.current = \{ read, edit: false \};/.test(gallery) && /slicerPressRef\.current = \{ read, edit: true \};/.test(gallery) &&
  /heldPressRef\.current = slicerPressRef\.current;/.test(gallery) && /void handleSendToSlicer\(entry, heldPressRef\.current\.read, heldPressRef\.current\.edit\);/.test(gallery));
check('3h "Opening in the editor…" goes when the act is refused', /void Promise\.resolve\(onEdit\(readNow\)\)\.then\(\(acted\) => \{ if \(!acted\) setOpening\(false\); \}\);/.test(gallery));

// ── 4. The editor takes it ──
const editor = read('src/app/editor/page.tsx');
check('4a the editor takes the handoff once, on arrival, and cuts it on its grid', /const handed = takeGalleryForEditor\(\);/.test(editor) && /openedFromSheet\(ctx\.getImageData\(0, 0, W, H\), handed\)/.test(editor));
// With the AI mark's source beside the entry since specs/ai-mark.md.
check('4b its source is the Gallery, with the entry', /source: \{ kind: 'gallery' as const, \.\.\.\(handed\.jobId \? \{ galleryImageId: handed\.jobId \} : \{\}\), \.\.\.\(handed\.aiMark \? \{ aiMark: handed\.aiMark \} : \{\}\) \}/.test(editor));
// The result card's "See it in the editor" comes this way with what its Clean left, shown as marks (HQ 2026-12-30-093; result-check-card-test L4).
check('4c it opens as a layered draft, with no notice and no discard (a new open, as the other handoffs); the card\'s way in may bring marks, nothing else', /\| \{ kind: 'gallery'; draftKey: string; envelope: SpriteProject; bytes: Uint8ClampedArray; frames: Uint8ClampedArray\[\]; marks\?: \{ frame: number; idx: Int32Array \}\[\] \};/.test(editor) && /: pending\.kind === 'gallery'\s*\? \(pending\.marks \? \{ openMarks: pending\.marks \} : \{\}\)/.test(editor));
check('4e L2: a picture the editor cannot read says so, on the landing', (editor.match(/setHandoffError\(GALLERY_UNREADABLE\)/g) ?? []).length === 3 && /const GALLERY_UNREADABLE = '[^']+';/.test(editor));
check('4d a frame too large for the editor is refused with the editor\'s own words', /if \(!dimsWithinEditorLimits\(fw, fh\)\) \{\s*setHandoffError\(editorDimsRejectionMessage\(fw, fh, 'card'\)\);/.test(editor));

// ── 5. The Slicer ──
const slicer = read('src/components/sprites/SlicerConfig.tsx');
check('5a the Slicer takes the ask once, after mount', /useEffect\(\(\) => \{\s*const ask = takeSlicerEditorAsk\(\);\s*if \(ask\) setEditorAsk\(ask\);\s*\}, \[\]\);/.test(slicer));
check('5b with the ask, DESIGN\'s line at its top and "Open in the editor"', /\{editorAsk && \(\s*<div[^>]*>\s*<p[^>]*>\{SLICER_EDITOR_LINE\}<\/p>\s*<Button onClick=\{openInEditor\}[^>]*>\s*Open in the editor\s*<\/Button>/.test(slicer));
check('5c "Open in the editor" hands over the grid the person checked', /grid: \{ frameW: frameWidth, frameH: frameHeight, offsetX, offsetY, padding, count: totalFrames \},/.test(slicer) && /router\.push\('\/editor'\);/.test(slicer));

// ── 6. The editor's landing ──
const landing = read('src/components/sprites/EditorLanding.tsx');
check('6a the old "Pick from gallery" card is gone', !landing.includes('Pick from gallery') && !landing.includes('Edit a past generation. Coming soon.'));
check('6b signed in: "Edit from your Gallery", "Open one of your sprites here.", a link to /gallery',
  /<Link\s+href="\/gallery"/.test(landing) && landing.includes('>Edit from your Gallery<') && landing.includes('>Open one of your sprites here.<'));
check('6c signed out: "Sign in to edit sprites from your Gallery."', landing.includes('>Sign in to edit sprites from your Gallery.<'));
check('6d nothing until Clerk has loaded, so the signed-out line never flashes for a signed-in person', /if \(!isLoaded\) return null;/.test(landing));


// AUDIT 2026-12-29-293, ED1-L1 (HQ -296): the tag is named for the action with the Slicer's own map ("walk", not
// "walking"), on both ways into the editor.
{
  const gallery = read('src/app/gallery/page.tsx');
  const tagOf = typeof H.editorTagOf === 'function' ? H.editorTagOf : () => undefined;
  check('7a the tag is the Slicer\'s name for the action: walk, subtle, custom; jump stays jump; an unknown action keeps its name; none, no tag',
    tagOf('walking') === 'walk' && tagOf('subtle_motion') === 'subtle' && tagOf('custom_action') === 'custom' && tagOf('jump') === 'jump' && tagOf('spin') === 'spin' && tagOf(null) === null && tagOf(undefined) === null && tagOf('') === null);
  check('7b both ways into the editor use it: a sure card, and the Slicer\'s Open in the editor',
    gallery.includes("tag: entry.mode === 'animate' ? editorTagOf(entry.action) : null,") && gallery.includes('askSlicerForEditor({ name, tag: editorTagOf(entry.action), jobId: entry.jobId })') && !/tag: entry\.action/.test(gallery) && !/entry\.action \?\? null : null/.test(gallery));
}

console.log(`\n${failed} failed`);
process.exit(failed ? 1 : 0);
