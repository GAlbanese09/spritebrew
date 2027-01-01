// scripts/ai-mark-page-test.mjs
//
// The AI mark's reader page, /ai-mark, its words, its Help answer and its
// Export line (specs/ai-mark.md draft 2, section 3; words approved as drafts
// in HQ room 2026-12-29-346; placements -356 item 4). The words are DESIGN's,
// letter for letter, and claim nothing. The page reads a file in the browser
// and makes no request; BUILD's browser harness drops a file and watches the
// network too (build/harness/ai-mark/). Run from the repo root:
// `node scripts/ai-mark-page-test.mjs`. Bundles the words with esbuild into
// local/.ai-mark-page-test/ (gitignored).

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.ai-mark-page-test');

let failed = 0;
function check(name, ok, note) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || note === undefined ? '' : ` (${JSON.stringify(note).slice(0, 300)})`}`);
  if (!ok) failed++;
}
const read = (p) => (fs.existsSync(path.join(ROOT, p)) ? fs.readFileSync(path.join(ROOT, p), 'utf8') : '');

let W, H;
try {
  const outfile = path.join(OUT, 'aiMarkWords.mjs');
  await build({ entryPoints: [path.join(ROOT, 'src/lib/aiMarkWords.ts')], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent', tsconfig: path.join(ROOT, 'tsconfig.json') });
  W = await import(pathToFileURL(outfile).href);
  const hout = path.join(OUT, 'helpContent.mjs');
  await build({ stdin: { contents: "export { HELP_MARKDOWN } from './src/content/helpPage';\nexport { parseHelp, answerText } from './src/lib/helpContent';", resolveDir: ROOT, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: hout, logLevel: 'silent', tsconfig: path.join(ROOT, 'tsconfig.json') });
  H = await import(pathToFileURL(hout).href);
} catch (err) {
  check('0 the words build', false, String(err && err.message));
  console.log(`\n${failed} failed`);
  process.exit(1);
}

const A = W.AI_MARK_WORDS;

// ─── 1. DESIGN's words, letter for letter ───

check('1a title, intro and drop zone', A.title === "Check a file's AI mark" &&
  A.intro === 'Drop a PNG or GIF to see what it says about itself. The file stays on your device; nothing is uploaded.' &&
  A.drop === 'Drop a PNG or GIF here, or choose a file');
check('1b our mark\'s line and rows', A.ours === 'This file says it was made with AI.' && A.madeWith === 'Made with' && A.pictureMade === 'Picture made' && A.fileSaved === 'File saved' &&
  A.whatAiDid === 'What the AI did' && A.created === 'made the picture' && A.altered === 'changed a picture it was given' && A.editedAfter === 'Edited by a person after' && A.yes === 'Yes' && A.no === 'No' && A.fileId === 'File id' && A.copy === 'Copy');
check('1c another tool\'s line, with and without its name', W.otherToolLine('Painter AI 3') === 'This file says it was made with AI by Painter AI 3.' && W.otherToolLine(undefined) === 'This file says it was made with AI by another tool.' && W.otherToolLine('  ') === 'This file says it was made with AI by another tool.');
// The no-mark answer ends with when the mark began (DESIGN
// design/ship7-george-reads.md section 3.1; HQ 2027-01-01-010, -018).
check('1d no mark, not a PNG or GIF, cannot be read', A.none === 'This file carries no AI mark this page can read. That does not mean it was made without AI: marks are often lost when a file is re-saved, sliced or packed by a game engine. SpriteBrew began marking files on December 30, 2026, so files downloaded from it before then have none.' &&
  A.notPngGif === 'This page reads PNG and GIF files only.' && A.unreadable === 'This file could not be read as a PNG or GIF.');
check('1e the foot', A.foot === 'The mark is a few lines of text inside the file, in the IPTC format photo tools read. It holds no name, account or prompt. It is not a signature, so it can be removed or copied: it shows what a file says about itself, not proof of where it came from.');
// HQ room 2026-12-29-391 (S4AIM-L6's last part): two or more files dropped at once.
check('1g two files dropped at once, HQ\'s words', A.oneAtATime === 'This page reads one file at a time. Here is the first.', A.oneAtATime);
check('1f the Export line', W.EXPORT_MARK_LINE === 'Files you download carry a hidden AI mark.' && W.EXPORT_MARK_LINK === 'Check a file' && W.AI_MARK_PATH === '/ai-mark');

// ─── 2. The rows ───

const t = Date.UTC(2026, 11, 29, 14, 2, 7);
const d = new Date(t);
const local = `${d.getDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]} ${d.getFullYear()}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
check('2a a date in the viewer\'s own time, "29 Dec 2026, 14:02"', W.shownDate('2026-12-29T14:02:07Z') === local && W.shownDate('not a date') === null && W.shownDate(undefined) === null);
// AUDIT S4AIM-L7 (ship 5): a date with no time shows as the date it is, no time invented.
check('2a2 S4AIM-L7 a date alone shows no time: "29 Dec 2026", "Dec 2026", "2026"', W.shownDate('2026-12-29') === '29 Dec 2026' && W.shownDate('2026-12') === 'Dec 2026' && W.shownDate('2026') === '2026', [W.shownDate('2026-12-29'), W.shownDate('2026-12'), W.shownDate('2026')]);
const all = W.markRows({ creatorTool: 'SpriteBrew 0.7.1', createDate: '2026-12-29T14:02:07Z', modifyDate: '2026-12-29T14:02:07Z', aiAction: 'altered', editedByPerson: true, instanceId: 'xmp.iid:x' });
check('2b five rows in the spec\'s order', all.map((r) => r.label).join('|') === 'Made with|Picture made|File saved|What the AI did|Edited by a person after' &&
  all[3].value === 'changed a picture it was given' && all[4].value === 'Yes' && all[0].value === 'SpriteBrew 0.7.1');
const few = W.markRows({ creatorTool: 'SpriteBrew 0.7.1', modifyDate: '2026-12-29T14:02:07Z', editedByPerson: false });
check('2c a row shows only when its field is there', few.map((r) => r.label).join('|') === 'Made with|File saved|Edited by a person after' && few[2].value === 'No');
check('2d the file id: shortened, and in full for Copy', W.fullId('xmp.iid:3f2a0000-1111-4222-8333-c91e0000c91e') === '3f2a0000-1111-4222-8333-c91e0000c91e' && W.shortId('3f2a0000-1111-4222-8333-c91e0000c91e') === '3f2a\u2026c91e' && W.fullId('') === null);

// ─── 3. The Help answer, under Fixing and editing ───

const content = H.parseHelp(H.HELP_MARKDOWN);
const group = content.groups.find((g) => g.title === 'Fixing and editing');
const ans = group?.answers.find((a) => a.id === 'ai-mark');
check('3a under "Fixing and editing", after the export answer, link #ai-mark', !!ans && group.answers[group.answers.indexOf(ans) - 1]?.id === 'export');
check('3b DESIGN\'s question and answer, word for word', ans?.question === 'Do the files I download say they were made with AI?' &&
  H.answerText(ans) === "Yes. Every PNG and GIF with AI-made pixels carries a short hidden mark saying it was made with AI in SpriteBrew, when, and a random file id. It never holds your name, your account or your words. Sprites you start blank or bring in from a file get no mark, unless the file already carries ours: then it keeps it. Game engines and some editors drop the mark when they re-pack a file. You can check any file on Check a file's AI mark.", ans && H.answerText(ans));
check('3c the last words link to the page', JSON.stringify(ans?.paragraphs.flat().filter((s) => s.href)) === JSON.stringify([{ text: "Check a file's AI mark", href: '/ai-mark' }]));

// ─── 4. Claims nothing ───

const surfaces = ['src/lib/aiMarkWords.ts', 'src/app/ai-mark/page.tsx', 'src/components/aiMark/AiMarkReader.tsx'];
const banned = /\b(compliant|compliance|certified|certify|verified|verify|guarantee[ds]?|guaranteed)\b/i;
const wordsOnly = (s) => s.replace(/^\s*(\/\/|\*|\/\*\*).*$/gm, '');
for (const f of surfaces) check(`4 no claim word in ${f}`, !!read(f) && !banned.test(wordsOnly(read(f))));
check('4b none in the Help answer or the Export line', ans && !banned.test(H.answerText(ans)) && !banned.test(W.EXPORT_MARK_LINE));

// ─── 5. The page ───

const page = read('src/app/ai-mark/page.tsx');
check('5a /ai-mark: public, its title and intro, the reader, the foot', page.includes("export const runtime = 'edge'") && /pageMetadata\(`\$\{W\.title\} \| SpriteBrew`, W\.intro\)/.test(page) &&
  page.includes('{W.title}') && page.includes('{W.intro}') && page.includes('<AiMarkReader />') && page.includes('{W.foot}') && !/auth\(|currentUser|useUser|SignedIn/.test(page));
const reader = read('src/components/aiMark/AiMarkReader.tsx');
// AUDIT S4AIM-L6 (ship 5): a long word, another tool's name say, breaks inside the result, not past it.
check('5b2 S4AIM-L6 the result breaks a long word anywhere', /data-ai-mark-result=\{[^}]*\} className="[^"]*\[overflow-wrap:anywhere\][^"]*"/.test(read('src/components/aiMark/AiMarkReader.tsx')));
// REV-AIM-L2: the size limit and the read live in readFileMark (aiMark.ts), tested offline in ai-mark-test 8h and 8i.
check('5b the reader reads the file here, through readFileMark with its 64 MB limit, and sends nothing', /out = await readFileMark\(file\);/.test(reader) && !/arrayBuffer|MAX_BYTES/.test(reader) && !/fetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|navigator\.share|action=|method=/.test(reader));
check('5c PNG and GIF chosen, dropped or picked', reader.includes('accept="image/png,image/gif,.png,.gif"') && reader.includes('onDrop={onDrop}') && reader.includes('e.dataTransfer.files?.[0]'));
check('5d all five outcomes are shown', ["result.kind === 'ours'", "result?.kind === 'none'", "result?.kind === 'not-png-gif'", "result?.kind === 'unreadable'", 'otherToolLine('].every((w) => reader.includes(w)) && reader.includes('aria-live="polite"'));
// S4AIM-L6: more than one file dropped reads the first and says so; one file, dropped or chosen, says nothing more.
check('5f S4AIM-L6 two or more files dropped: the first is read and the line shows with its result, only then', /const many = \(e\.dataTransfer\.files\?\.length \?\? 0\) > 1;/.test(reader) && /void read\(file, many\)/.test(reader) &&
  /if \(mine !== turn\.current\) return;\s*setMany\(many\);\s*setResult\(out\);/.test(reader) && /\{!reading && many && result && <p[^>]*data-ai-mark-many[^>]*>\{W\.oneAtATime\}<\/p>\}/.test(reader) &&
  /onChange=\{\(e\) => \{\s*const file = e\.target\.files\?\.\[0\];\s*if \(file\) void read\(file, false\);/.test(reader) && !/\bmultiple\b/.test(reader));
check('5e the sitemap lists /ai-mark', /SITEMAP_PATHS = \[[^\]]*'\/ai-mark'[^\]]*\]/.test(read('src/lib/seo.ts')));

for (const f of ['scripts/ai-mark-page-test.mjs', ...surfaces]) check(`6 no em dash in ${f}`, !read(f).includes('\u2014'));

console.log(`\n${failed} failed`);
process.exit(failed ? 1 : 0);
