// scripts/ai-mark-wiring-test.mjs
//
// The hidden AI mark reaches every download that should carry it, and none
// that should not (specs/ai-mark.md section 1; BUILD's list of sixteen,
// build/ai-mark.md; HQ room 2026-12-29-346, -356). Runs the store, the
// Slicer's saved session and the job finish from esbuild bundles in
// local/.ai-mark-wiring-test/ (gitignored), and reads the pages' source for
// the rest: what each button writes is checked on real downloads by BUILD's
// browser harness (build/harness/ai-mark/). Run from the repo root:
// `node scripts/ai-mark-wiring-test.mjs`.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.ai-mark-wiring-test');

let failed = 0;
function check(name, ok, note) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || note === undefined ? '' : ` (${JSON.stringify(note).slice(0, 300)})`}`);
  if (!ok) failed++;
}
const read = (p) => (fs.existsSync(path.join(ROOT, p)) ? fs.readFileSync(path.join(ROOT, p), 'utf8') : '');
/** The body of the first `const name = useCallback(` or function `name(`. */
function body(src, name) {
  const at = src.search(new RegExp(`(const ${name} = (useCallback\\()?|function ${name}\\()`));
  if (at < 0) return '';
  const next = src.slice(at + 10).search(/\n  const [a-zA-Z]+ = (useCallback|useMemo)\(|\nfunction |\nexport /);
  return src.slice(at, next < 0 ? undefined : at + 10 + next);
}

let S, SS, J;
try {
  await build({
    entryPoints: {
      spriteStore: path.join(ROOT, 'src/stores/spriteStore.ts'),
      sheetSession: path.join(ROOT, 'src/lib/sheetSession.ts'),
      jobResult: path.join(ROOT, 'src/lib/jobResult.ts'),
    },
    bundle: true, platform: 'node', format: 'esm', outdir: OUT, logLevel: 'silent',
    tsconfig: path.join(ROOT, 'tsconfig.json'), outExtension: { '.js': '.mjs' },
    external: ['react', 'react/*', 'react-dom', 'react-dom/*', 'zustand', 'zustand/*', 'idb'],
  });
  const load = (name) => import(pathToFileURL(path.join(OUT, `${name}.mjs`)).href);
  S = await load('spriteStore');
  SS = await load('sheetSession');
  J = await load('jobResult');
} catch (err) {
  check('0 the store, the session and the job finish build', false, String(err && err.message));
}

// ─── 1. The result card's source ───

/** Runs a section; a throw is that section's failure, and the rest still run. */
async function section(name, fn) {
  try { await fn(); } catch (err) { check(`${name} runs`, false, String(err && err.message)); }
}

if (S) await section('1-2 the store', () => {
  const st = () => S.useSpriteStore.getState();
  st().setGeneratedImage('data:a', 'data:a');
  check('1a a new result with no source is the AI\'s, as made, date unknown', JSON.stringify(st().resultAi) === '{"editedByPerson":false}');
  const src = { createdAt: 5, action: 'created', editedByPerson: false };
  st().setGeneratedImage('data:b', 'data:b', src);
  check('1b a result with its source keeps it', st().resultAi === src);
  st().setGeneratedImage('data:c', 'data:c', null);
  check('1c a picture we do not know the AI made: none', st().resultAi === null);
  st().setGeneratedImage('data:d', 'data:d', src);
  st().clearGeneratedImage();
  check('1d clearing the card clears it', st().resultAi === null);

  // ─── 2. The Slicer's source ───
  st().setSheetAiFor(st().sheetOrigin, src);
  const o1 = st().sheetOrigin;
  st().clearSpriteSheet();
  check('2a a new picture in the Slicer clears its source and moves the origin', st().sheetAi === null && st().sheetOrigin === o1 + 1);
  st().setSheetAiFor(o1, src);
  check('2b a mark read for an older picture does not land', st().sheetAi === null);
  st().setSheetAiFor(st().sheetOrigin, src);
  check('2c a mark read for this picture lands', st().sheetAi === src);
  const o2 = st().sheetOrigin;
  st().setSpriteSheet({ id: 's', name: 's', sourceImage: 'x', frameWidth: 1, frameHeight: 1, columns: 1, rows: 1, totalFrames: 1, animations: [], padding: 0 });
  check('2d slicing keeps the source and the origin', st().sheetAi === src && st().sheetOrigin === o2);
  st().updateFrameData('f1', 'data:e');
  // HQ 2026-12-29-370, REV-AIM-L3: the per-file rule reaches the Slicer. The
  // store keeps which frames a person saved; the sheet's own word stays.
  check('2e a frame saved from the editor: the frame is kept as a person\'s, the sheet\'s source unchanged', JSON.stringify(st().sheetEdited) === '["f1"]' && st().sheetAi === src && src.editedByPerson === false, { edited: st().sheetEdited, ai: st().sheetAi });
  st().updateFrameData('f1', 'data:e2');
  st().setFrameDataUrls(new Map([...st().frameDataUrls, ['f2', 'data:z']]));
  st().updateFrameData('f2', 'data:z');
  check('2e2 each frame once; saving a frame\'s own picture back unchanged is no hand', JSON.stringify(st().sheetEdited) === '["f1"]', st().sheetEdited);
  st().setSpriteSheet({ id: 's2', name: 's', sourceImage: 'x', frameWidth: 1, frameHeight: 1, columns: 1, rows: 1, totalFrames: 1, animations: [], padding: 0 });
  check('2e3 slicing anew forgets the saved frames, keeps the source', JSON.stringify(st().sheetEdited) === '[]' && st().sheetAi === src);
  st().clearSpriteSheet();
  st().updateFrameData('f1', 'data:e');
  check('2f an unmarked sheet stays unmarked after an edit', st().sheetAi === null);
  st().clearSpriteSheet();
  check('2f2 a new picture forgets the saved frames', JSON.stringify(st().sheetEdited) === '[]');
  const sess = { spriteSheet: { id: 'r' }, animations: [], frameDataUrls: new Map(), currentSheetMetadata: null, generationStyle: null, sheetAi: { editedByPerson: true }, sheetEdited: ['f3'] };
  const o3 = st().sheetOrigin;
  st().restoreSheetSession(sess);
  check('2g a saved session put back brings its source, its saved frames, and moves the origin', st().sheetAi === sess.sheetAi && JSON.stringify(st().sheetEdited) === '["f3"]' && st().sheetOrigin === o3 + 1);
  st().restoreSheetSession({ ...sess, sheetEdited: undefined });
  check('2g2 a session saved before this keeps no saved frames', JSON.stringify(st().sheetEdited) === '[]');
});

// ─── 3. The Slicer's saved session ───

if (SS) await section('3 the session', () => {
  const state = { spriteSheet: { id: 's', name: 'n', frameWidth: 1, frameHeight: 1, columns: 1, rows: 1, totalFrames: 0, padding: 0, animations: [] }, animations: [], frameDataUrls: new Map(), currentSheetMetadata: null, generationStyle: null, sheetAi: { createdAt: 9, action: 'altered', editedByPerson: false } };
  const rec = SS.serializeSheetSession(state, new Blob([]), 1);
  check('3a the session keeps the source', JSON.stringify(rec.aiMark) === JSON.stringify(state.sheetAi) && rec.aiMark !== state.sheetAi);
  check('3b and gives it back', JSON.stringify(SS.deserializeSheetSession(rec, 'blob:x').sheetAi) === JSON.stringify(state.sheetAi));
  const none = SS.serializeSheetSession({ ...state, sheetAi: null }, new Blob([]), 1);
  check('3c a sheet with no mark is saved with none', none.aiMark === null && SS.deserializeSheetSession(none, 'blob:x').sheetAi === null);
  const older = { ...rec };
  delete older.aiMark;
  check('3d a record from before the mark with the generation\'s hints counts as ours, nothing else known', JSON.stringify(SS.deserializeSheetSession({ ...older, sheetMetadata: { source: 'animate', animationType: 'walk', frameCount: 4, directional: false } }, 'blob:x').sheetAi) === '{}');
  check('3e one from before the mark without hints: none', SS.deserializeSheetSession({ ...older, sheetMetadata: null }, 'blob:x').sheetAi === null);
  const a = SS.deserializeSheetSession(rec, 'blob:x');
  check('3f a changed source reads as a changed session', SS.sameSheetSession(a, { ...a }) && !SS.sameSheetSession(a, { ...a, sheetAi: { ...a.sheetAi } }));
  const ed = SS.serializeSheetSession({ ...state, sheetEdited: ['f1', 'f4'] }, new Blob([]), 1);
  check('3g REV-AIM-L3 the session keeps the frames a person saved, and gives them back', JSON.stringify(ed.aiEdited) === '["f1","f4"]' && JSON.stringify(SS.deserializeSheetSession(ed, 'blob:x').sheetEdited) === '["f1","f4"]');
  check('3h a record without them gives none back; junk in them is dropped', JSON.stringify(SS.deserializeSheetSession(rec, 'blob:x').sheetEdited) === '[]' && JSON.stringify(SS.deserializeSheetSession({ ...ed, aiEdited: ['f1', 3, null] }, 'blob:x').sheetEdited) === '["f1"]');
  const b = SS.deserializeSheetSession(ed, 'blob:x');
  check('3i a changed list of saved frames reads as a changed session', SS.sameSheetSession(b, { ...b }) && !SS.sameSheetSession(b, { ...b, sheetEdited: [...b.sheetEdited] }));
});

// ─── 4. A finished job hands its source to the card ───

if (J) await section('4 the job finish', async () => {
  const calls = [];
  const sink = {
    setRescueInfo() {}, setOriginalCharacter() {}, setGenerationStyle() {}, setCurrentSheetMetadata() {}, fetchBalance() {}, onGenerated() {},
    setGeneratedImage: (...a) => calls.push(a),
  };
  const io = { despill: async (u) => u, decodedSize: async () => null };
  await J.finishJob({ result: { resultBase64: 'AAAA', completedAt: 1767016927000 }, mode: 'create', context: null, jobId: 'j' }, io, sink);
  await J.finishJob({ result: { resultBase64: 'AAAA', completedAt: 1767016927000 }, mode: 'animate', context: null, jobId: 'j' }, io, sink);
  check('4a a Create job: created, at its finish time, as made', JSON.stringify(calls[0]?.[2]) === '{"editedByPerson":false,"createdAt":1767016927000,"action":"created"}', calls[0]?.[2]);
  check('4b an Animate job: altered', calls[1]?.[2]?.action === 'altered');
  check('4c the job id and prompt never go to the source', !JSON.stringify(calls.map((c) => c[2])).includes('"j"'));
});

// ─── 5. Every button: the sixteen (build/ai-mark.md) ───

const GR = read('src/components/sprites/GenerationResult.tsx');
check('5.1 result: Download PNG carries the card\'s source', /saveCardPicture\(actionUrl, `[^`]*`, cardAi\)/.test(body(GR, 'handleDownload')));
const played = body(GR, 'handleDownloadPlayed');
check('5.2 result: the loop as it plays, both ways', /saveCardPicture\(src, `[^`]*`, cardAi\)/.test(played) && /markBlob\(await canvasToBlob\(sheet\), cardAi\)/.test(played));
check('5.3 result: as delivered carries the source as made, not the card\'s edit', /saveCardPicture\(delivered, `[^`]*`, resultAi\)/.test(body(GR, 'handleDownloadOriginal')));
check('5.4 result: Download GIF', /const blob = encodeGif\(frames, \{ scale: gifScale, fps: loopSeq\.fps \}\);\s*downloadFile\(await markBlob\(blob, cardAi\), /.test(body(GR, 'handleDownloadGif')));
check('5.5 result: Download for Godot or Unity', /aiMark: cardAi/.test(body(GR, 'handleDownloadFor')));
check('5.5b result: the card is edited while it shows an editor save', /cardSource\(resultAi, card\)/.test(GR) && /source=\{\{ kind: 'generation', aiMark: cardAi \}\}/.test(GR));
check('5.5c result: saveCardPicture marks with a source, else saves byte for byte, never held back', /if \(!source\) \{\s*saveDataUrl\(url, filename\);\s*return;\s*\}\s*try \{\s*await saveMarkedUrl\(url, filename, source\);\s*\} catch \{\s*saveDataUrl\(url, filename\);\s*\}/.test(body(GR, 'saveCardPicture')));
const GP = read('src/app/gallery/page.tsx');
check('5.6 Gallery: Download, with the item\'s own date', /saveMarkedUrl\(url, name, gallerySource\(entry\)\)/.test(GP));
check('5.7 Gallery: the backup zip marks each picture with its saved time', /markedBytes\(bytes, gallerySource\(\{ mode: entry\.mode, createdAt: entry\.timestamp \}\)\)/.test(GP) && !/base64: true/.test(GP));
check('5.7b Gallery: Send to Slicer and Edit carry the item\'s source', /setGeneratedImage\(url, url, gallerySource\(entry\)\)/.test(GP) && /aiMark: gallerySource\(entry\)/.test(GP));
const EE = read('src/lib/exportEngine.ts');
check('5.13 Export: every engine writes through deliver, which marks each picture by the frames it holds, and not the palette files nor the palette swap texture',
  /const art = await markFiles\(files, \(f\) => \(plain\.has\(f\.name\) \? null : framesSource\(opts\.aiMark, opts\.aiEdited, f\.frameIds \?\? framesOf\(opts\.animations\)\)\)\);\s*const all = \[\.\.\.art, \.\.\.\(await paletteFiles\(opts, files\)\)\]/.test(EE) && (EE.match(/await deliver\(/g) || []).length === 6 && !/downloadFile\(|downloadAsZip\(/.test(EE.replace(/async function deliver[\s\S]*?\n}\n/, '')));
const EC = read('src/components/sprites/ExportConfig.tsx');
check('5.13b Export: the engines get the Slicer\'s source and its saved frames', /aiMark: sheetAi,\s*aiEdited: sheetEdited,\s*\};/.test(EC) && /useSpriteStore\(\(s\) => s\.sheetAi\)/.test(EC) && /useSpriteStore\(\(s\) => s\.sheetEdited\)/.test(EC));
check('5.13c Export: a file of one frame, of one animation or of RPG Maker\'s rows says which frames it holds; a sheet holds them all',
  /files\.push\(\{ name: filename, data: blob, frameIds: \[drawn\[i\]\.id\] \}\)/.test(EE) && /files\.push\(\{ name, data: blob, frameIds: anim\.frames\.map\(\(f\) => f\.id\) \}\)/.test(EE) &&
  /\{ name: filename, data: blob, frameIds: rows\.flatMap\(\(r\) => \(r \? r\.frameIds : \[\]\)\) \}/.test(EE) && /const drawn = anim\.frames\.filter\(\(f\) => frameDataUrls\.has\(f\.id\)\);/.test(EE));
check('5.13d Export: a normal map holds the frames of the picture beside it (HQ -356 item 3, per file)',
  /return \{ name: normalStripName\(names\[animIdx\]\.file, canvases\.length\), data: await canvasToBlob\(normal\), frameIds: anim\.frames\.map\(\(f\) => f\.id\) \};/.test(EE) &&
  /return \{ name: normalFrameName\(animName, i\), data: await canvasToBlob\(normal\), frameIds: \[drawn\[i\]\.id\] \};/.test(EE));
check('5.14 Export: the GIFs, each by its own animation\'s frames', /const marked = await markFiles\(files, \(f\) => framesSource\(opts\.aiMark, opts\.aiEdited, f\.frameIds\)\)/.test(EC) &&
  /frameIds: anim\.frames\.map\(\(f\) => f\.id\) \}\);/.test(EC) && /aiMark: sheetAi,\s*aiEdited: sheetEdited,\s*\}\);/.test(EC));
const RV = read('src/components/sprites/RecolorVariants.tsx');
check('5.15 Recolor: one variant and the zip carry the editor sprite\'s source, the whole picture (HQ -364)', /downloadFile\(await markBlob\(blob, editorMarkNow\('sheet'\)\), file\)/.test(RV) && /downloadAsZip\(await markFiles\(out, editorMarkNow\('sheet'\)\), zip\)/.test(RV) &&
  /return editorSource\(st\.source, scope === 'shown' \? shownChanged\(st\) : sheetChanged\(st\)\);/.test(read('src/components/sprites/editorAiMark.ts')));
check('5.15b savePicture: marked for a source, byte for byte without, never held back', /if \(!source\) \{\s*plain\(\);\s*return;\s*\}\s*void saveMarkedUrl\(url, filename, source\)\.catch\(plain\);/.test(read('src/lib/aiMarkFile.ts')));
const RS = read('src/app/resize/page.tsx');
check('5.16 Resize: a file brought in marked keeps it, any other none', /const aiMark = await sourceOfFile\(file\)/.test(RS) && /markBlob\(blob, aiMark\)/.test(RS) && /aiMark: loaded\.aiMark \}\)/.test(RS));
check('5.12 the editor\'s palette .hex is never marked', !/markBlob|markFiles|aiMark/.test(read('src/components/sprites/EditorPalettes.tsx')));

// ─── 6. Where it travels ───

const UP = read('src/app/upload/page.tsx');
check('6a Slicer: a result or Gallery sheet sent over keeps the card\'s source', /setSheetAiFor\(sheetOrigin, cardSource\(resultAi, \{ version: cardVersion \}\)\)/.test(UP));
check('6b Slicer: a file brought in marked keeps it, read for that picture only', /void sourceOfFile\(file\)\.then\(\(ai\) => \{ if \(ai\) setSheetAiFor\(sheetOrigin, ai\); \}\)/.test(UP));
check('6c Slicer to editor: a frame and a group carry the sheet\'s source as their own frames have it; Open in the editor, the sheet\'s own',
  /const editingAi = editingFrameId \? framesSource\(sheetAi, sheetEdited, \[editingFrameId\]\) : null;/.test(read('src/components/sprites/FrameGrid.tsx')) &&
  /source=\{editingAi \? \{ kind: 'sheet-import', aiMark: editingAi \} : \{ kind: 'sheet-import' \}\}/.test(read('src/components/sprites/FrameGrid.tsx')) &&
  /const savedHere = session \? session\.opened\.entries\.filter\(\(e\) => sheetEdited\.includes\(e\.sourceId\)\)\.map\(\(e\) => e\.editorId\) : \[\];/.test(read('src/components/sprites/useGroupEditor.tsx')) &&
  /source=\{sheetAi \? \{ kind: 'sheet-import', aiMark: sheetAi, \.\.\.\(savedHere\.length \? \{ editedFrames: savedHere \} : \{\}\) \} : \{ kind: 'sheet-import' \}\}/.test(read('src/components/sprites/useGroupEditor.tsx')) &&
  /aiMark: useSpriteStore\.getState\(\)\.sheetAi/.test(read('src/components/sprites/SlicerConfig.tsx')));
const ED = read('src/app/editor/page.tsx');
check('6d editor page: a result, a Gallery item and a resized file carry their source', /source: \{ kind: 'generation', aiMark \}/.test(ED) && /aiMark: handed\.aiMark/.test(ED) && /\.\.\.\(handed\.aiMark \? \{ aiMark: handed\.aiMark \} : \{\}\)/.test(ED));
check('6e editor page: a reopened draft forgets "as made" (HQ -356 item 2)', /draft\.project\.source = reopenedSource\(draft\.project\.source\);\s*show\(\{ kind: 'restore', draftKey: draftId, envelope: draft\.project,/.test(ED));
check('6f editor: a file opened marked keeps it', /void sourceOfFile\(file\)\.then\(\(aiMark\) =>/.test(read('src/components/sprites/EditorLanding.tsx')));
check('6g Help never says what a held file says: no held file touched', ['src/components/sprites/AnimateForm.tsx', 'src/components/sprites/GenerationForm.tsx', 'src/app/generate/page.tsx', 'src/app/buy-tokens/page.tsx', 'src/components/sprites/TextAnimationForm.tsx'].every((f) => !/aiMark|AiSource/.test(read(f))));

// ─── 6b. Every export call states its mark (HQ 2026-12-29-375, AUDIT S4AIM-H1) ───
// Upload and slice's "Download all frames" was a seventeenth button. aiMark is
// now required in ExportOptions, so the type check refuses a call that forgets
// it; these pin that, and list every call so a new one is looked at here.

const UPL = read('src/app/upload/page.tsx');
check('6h S4AIM-H1 Upload and slice: Download all frames carries the Slicer\'s source and its saved frames (REV-AIM-L3)', /aiMark: sheetAi,\s*aiEdited: sheetEdited,/.test(body(UPL, 'handleDownloadAllFrames')) && /const sheetAi = useSpriteStore\(\(s\) => s\.sheetAi\);/.test(UPL) && /const sheetEdited = useSpriteStore\(\(s\) => s\.sheetEdited\);/.test(UPL), body(UPL, 'handleDownloadAllFrames').slice(0, 400));
const EEX = read('src/lib/exportEngine.ts');
check('6i every export call states its mark: aiMark is required in ExportOptions, and the card\'s loop options leave it to their caller',
  /\n  aiMark: AiSource \| null;\n/.test(EEX) && !/aiMark\?: AiSource/.test(EEX) && /\n  aiEdited: readonly string\[\];\n/.test(EEX) && /\): Omit<ExportOptions, 'aiMark' \| 'aiEdited'> \{/.test(read('src/lib/loopExport.ts')));
const srcFiles = [];
(function walk(d) { for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) { const r = `${d}/${e.name}`; if (e.isDirectory()) walk(r); else if (/\.tsx?$/.test(e.name)) srcFiles.push(r); } })('src');
const sites = [];
for (const f of srcFiles.sort()) {
  const t = read(f);
  for (const m of t.matchAll(/(function\s+)?\bexport(TexturePacker|Aseprite|GameMaker|RPGMaker|Godot|RawFrames|AnimatedGifs)\(/g)) if (!m[1]) sites.push(`${f}:${m[2]}`);
}
check('6j the export calls are the eleven known; each states its mark', JSON.stringify(sites) === JSON.stringify([
  'src/app/upload/page.tsx:RawFrames',
  'src/components/sprites/ExportConfig.tsx:TexturePacker', 'src/components/sprites/ExportConfig.tsx:Aseprite', 'src/components/sprites/ExportConfig.tsx:GameMaker',
  'src/components/sprites/ExportConfig.tsx:RPGMaker', 'src/components/sprites/ExportConfig.tsx:Godot', 'src/components/sprites/ExportConfig.tsx:RawFrames', 'src/components/sprites/ExportConfig.tsx:AnimatedGifs',
  'src/components/sprites/GenerationResult.tsx:Godot', 'src/components/sprites/GenerationResult.tsx:Aseprite',
]) && /aiMark: cardAi, aiEdited: \[\] \}/.test(body(read('src/components/sprites/GenerationResult.tsx'), 'handleDownloadFor')), sites);

// ─── 7. The Export line, only when that export is marked ───

check('7a Export: the line and its link, only with a source', /\{sheetAi && \(\s*<p data-ai-mark-line="" [^>]*>\s*\{EXPORT_MARK_LINE\}\{' '\}<a href=\{AI_MARK_PATH\} className=\{TEXT_LINK\}>\{EXPORT_MARK_LINK\}<\/a>/.test(EC));

// ─── 8. No em dash in what this adds ───

for (const f of ['scripts/ai-mark-wiring-test.mjs', 'src/stores/spriteStore.ts', 'src/lib/sheetSession.ts']) {
  const s = read(f);
  const added = f === 'src/stores/spriteStore.ts' ? s.split('\n').filter((l) => /sheetAi|sheetEdited|resultAi|sheetOrigin|AI mark/.test(l)).join('\n') : s;
  check(`8 no em dash added in ${f}`, !added.includes('\u2014'));
}

console.log(`\n${failed} failed`);
process.exit(failed ? 1 : 0);
