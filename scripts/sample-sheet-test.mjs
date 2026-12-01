// scripts/sample-sheet-test.mjs
//
// Offline pins for "Try with a sample" (SB-12; DESIGN
// design/tickets/reward-receipt-and-sample.md; HQ 2026-11-30-001). The sample
// is our own walking wizard, sliced at its 4 by 4 grid of 64 px frames with
// one animation, Walk; it is never written to the saved sheet session; the
// Upload, Preview and Export pages offer it; Upload asks first when a sheet
// is loaded, without deleting the saved copy. Run from the repo root:
// `node scripts/sample-sheet-test.mjs`. Bundles src/lib/sampleSheet.ts with
// esbuild into local/.sample-sheet-test/ (gitignored).

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let failed = 0;
const check = (name, ok) => { console.log(`${ok ? 'pass' : 'FAIL'}  ${name}`); if (!ok) failed++; };

const OUT = path.join(ROOT, 'local', '.sample-sheet-test');
fs.rmSync(OUT, { recursive: true, force: true });
await build({ entryPoints: { sample: path.join(ROOT, 'src/lib/sampleSheet.ts') }, bundle: true, format: 'esm', platform: 'node', outdir: OUT, outExtension: { '.js': '.mjs' }, logLevel: 'silent', tsconfig: path.join(ROOT, 'tsconfig.json') });
const s = await import(pathToFileURL(path.join(OUT, 'sample.mjs')).href);

// 1. The words, as DESIGN wrote them.
check('1a the button', s.SAMPLE_WORDS?.button === 'Try with a sample');
check('1b the line beside it', s.SAMPLE_WORDS?.hint === 'A walking wizard, ready to slice, preview and export.');
check('1c the loaded marker', s.SAMPLE_WORDS?.marker === 'Sample sheet: a walking wizard. Upload your own any time.');
check('1d no em dash in any', Object.values(s.SAMPLE_WORDS ?? {}).every((w) => !w.includes(String.fromCharCode(0x2014))));

// 2. The sheet: our own wizard, 4 by 4 frames of 64 px, one animation, Walk.
{
  const png = fs.readFileSync(path.join(ROOT, 'public', s.SAMPLE_SRC?.replace(/^\//, '') ?? 'missing'));
  const w = png.readUInt32BE(16), h = png.readUInt32BE(20);
  check('2a the source is public/hero-wizard-walk.png, 256 by 256', s.SAMPLE_SRC === '/hero-wizard-walk.png' && w === 256 && h === 256);
  check('2b the grid is 4 by 4 frames of 64 px', s.SAMPLE_GRID?.columns === 4 && s.SAMPLE_GRID?.rows === 4 && s.SAMPLE_GRID?.frameWidth === 64 && s.SAMPLE_GRID?.frameHeight === 64 && s.SAMPLE_GRID.columns * s.SAMPLE_GRID.frameWidth === w);
  check('2c one animation named Walk holds every frame', s.SAMPLE_ANIMATION?.name === 'Walk' && s.SAMPLE_ANIMATION?.type === 'walk');
  // AUDIT 2026-12-01-115 L2: Walk holding 4 of the 16 frames passed.
  const rects = s.sampleFrameRects?.() ?? [];
  check('2d the grid gives 16 frames of 64 px in reading order over the whole picture',
    rects.length === 16 && rects.every((q, i) => q.x === (i % 4) * 64 && q.y === Math.floor(i / 4) * 64 && q.width === 64 && q.height === 64));
  const frames = rects.map((q, i) => ({ id: `f${i}`, imageData: null, ...q, duration: 125 }));
  const session = s.sampleSessionFrom?.(frames, new Map(frames.map((f) => [f.id, 'data:x'])), 42);
  const walk = session?.animations ?? [];
  check('2e Walk holds all 16 frames in order, and the sheet counts 16',
    walk.length === 1 && walk[0].name === 'Walk' && walk[0].type === 'walk' && walk[0].frames.length === 16 && walk[0].frames.every((f, i) => f.id === `f${i}`)
    && session.spriteSheet.totalFrames === 16 && session.spriteSheet.animations[0].frames.length === 16 && session.frameDataUrls.size === 16);
  check('2f the session is a sample, at the sample\'s own frame rate', s.isSampleSheet(session?.spriteSheet) && walk[0]?.fps === s.SAMPLE_ANIMATION.fps);
  const lib = read('src/lib/sampleSheet.ts');
  check('2g the browser path slices with these two', /sampleFrameRects\(\)/.test(lib.slice(lib.indexOf('export async function buildSampleSession'))) && /return sampleSessionFrom\(/.test(lib));
}

// 3. A sample is known by its id; nothing else is.
check('3a a sample sheet is a sample', s.isSampleSheet({ id: `${s.SAMPLE_ID_PREFIX}123` }) === true);
check('3b a person\'s sheet is not', s.isSampleSheet({ id: 'sheet-123' }) === false && s.isSampleSheet(null) === false);

// 4. Never saved: the session snapshot skips a sample, and the sample path
//    never deletes the saved copy.
{
  const hook = read('src/hooks/useSheetSession.ts');
  const snap = hook.slice(hook.indexOf('function snapshot()'), hook.indexOf('function snapshot()') + 500);
  check('4a the saved session never holds a sample', /isSampleSheet\(s\.spriteSheet\)/.test(snap) && /return null/.test(snap));
  check('4b pending saves are written before a sample replaces a sheet', /export async function flushSheetSessionNow\(\)/.test(hook));
  const tryHook = read('src/hooks/useTrySample.ts');
  check('4c loading the sample flushes first and never forgets the saved copy', /await flushSheetSessionNow\(\)/.test(tryHook) && !/forgetSheetSession/.test(tryHook) && /restoreSheetSession\(/.test(tryHook));
  // AUDIT 2026-12-01-115 H1; behaviour in scripts/sample-session-test.mjs.
  const forget = hook.slice(hook.indexOf('export function forgetSheetSession()'), hook.indexOf('export function forgetSheetSession()') + 400);
  check('4d leaving the sample never deletes the person\'s saved copy', /if \(!sheet \|\| isSampleSheet\(sheet\)\) return;/.test(forget));
  check('4e the Restore offer hides only for a sheet of their own', /if \(s\.spriteSheet && !isSampleSheet\(s\.spriteSheet\)\) setSaved\(false\);/.test(hook));
}

// 5. Where it is offered.
{
  const up = read('src/app/upload/page.tsx');
  check('5a Upload offers it under the drop zone', /<TrySample\b/.test(up) && up.indexOf('<TrySample') > up.indexOf('<UploadZone'));
  check('5b Upload asks first when a sheet is loaded, without deleting the saved copy',
    /const handleTrySample = useCallback\(/.test(up) && /setPendingDiscard\(\{ run: loadSample/.test(up) && !/askBeforeDiscard\(loadSample/.test(up));
  check('5c Upload marks a loaded sample', /isSampleSheet\(spriteSheet\)[\s\S]{0,200}SAMPLE_WORDS\.marker/.test(up));
  for (const page of ['src/app/preview/page.tsx', 'src/app/export/page.tsx']) {
    const t = read(page);
    const empty = t.slice(t.indexOf('No sprite data loaded.'));
    check(`5d ${page.split('/')[2]}: offered beside Go to Upload, after it, with nothing loaded`,
      /Go to Upload[\s\S]{0,600}<TrySample\b/.test(empty) && /!hasSheet && <TrySample\b|\{!hasSheet && \(\s*<TrySample\b/.test(t));
  }
  const btn = read('src/components/sprites/TrySample.tsx');
  check('5e the button is secondary and 44 px by touch', /variant="ghost"|variant="secondary"/.test(btn) && /pointer-coarse:min-h-11/.test(btn));
}

console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
