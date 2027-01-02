// scripts/updates-090-test.mjs
//
// Release 0.9.0 on the Updates page and in What's New: ships 6 and 7
// together, in DESIGN's words (design/ship7-george-reads.md section 3;
// HQ 2027-01-01-005, -010, -018), and the AI mark page's answer for a file
// with no mark, which now says when the mark began (section 3.1). The date
// is the day ship 7 goes live, which BUILD's push line writes in
// changelog.ts (HQ -018), so no day is pinned here: it must be a real day,
// after 0.8.0's. Run from the repo root: `node scripts/updates-090-test.mjs`.

import { build } from 'esbuild';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.updates-090-test');
await build({ entryPoints: [path.join(ROOT, 'src/lib/changelog.ts')], bundle: true, format: 'esm', platform: 'node', outfile: path.join(OUT, 'changelog.mjs'), logLevel: 'silent' });
await build({ stdin: { contents: "export { AI_MARK_WORDS } from './src/lib/aiMarkWords';\nexport { versionOn } from './src/lib/aiMarkFile';", resolveDir: ROOT, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: path.join(OUT, 'mark.mjs'), logLevel: 'silent', tsconfig: path.join(ROOT, 'tsconfig.json') });
const log = await import(pathToFileURL(path.join(OUT, 'changelog.mjs')).href);
const M = await import(pathToFileURL(path.join(OUT, 'mark.mjs')).href);
let failed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  ${JSON.stringify(detail).slice(0, 300)}`}`);
  if (!ok) failed++;
}
const key = (v) => JSON.stringify(v);

// DESIGN's words, entry by entry, as section 3 has them under "The words"
// (4ed75b93: entry 4 says the line comes back until answered, DESIGN -023).
const WANT = [
  {
    emoji: '\u{1F501}',
    title: 'LPC sheets to Godot 4',
    description: "A new free page, LPC sprite sheet to Godot 4, turns a Universal LPC character sheet into Godot 4 files in your browser: no sign-up, and your sheet is not uploaded. You get SpriteFrames with every action and direction named, such as walk_down, and a scene that plays it. Add the sheet's credits file and it goes in the zip. SpriteBrew is not part of the LPC project, and LPC art comes under its own licenses, which you must follow.",
    links: [['LPC sprite sheet to Godot 4', '/lpc-to-godot']],
  },
  {
    emoji: '\u{1F50D}',
    title: 'Look checks on new animations',
    description: 'When Animate makes an animation, its card now also looks for one frame that stands apart: a frame missing a color the others have, such as a glove, a frame with a color they lack, one that bobs or slides in a loop meant to stay in place, or one that matches neither neighbor. It names the frame and says "may". Each line has its own Not a problem.',
    links: [],
  },
  {
    emoji: '\u{1F9F9}',
    title: 'One Clean',
    description: 'Clean leftover background now removes old background, pink or white, and marks with a dashed outline what may be part of your art; "Clean the marked pixels too" takes those as well. Capes and outlines drawn in magenta or violet are kept. It replaces the White edge tool, and the card\'s Clean gives the same answer, with See it in the editor to show what it left.',
    links: [],
  },
  {
    emoji: '\u{1F440}',
    title: 'A line when a sprite opens',
    description: 'When an AI-made sprite opens in the editor with bits of old background left, a line says which frames, with Clean, Show where and Not a problem. It comes back each time the sprite opens until you answer it.',
    links: [['editor', '/editor']],
  },
  {
    emoji: '\u{1F58C}\u{FE0F}',
    title: 'Image colors from every frame',
    description: 'Image colors, the palette the editor takes from your picture, now reads every frame, so a color that lives in one frame still gets its place.',
    links: [],
  },
  {
    emoji: '\u{1F5BC}\u{FE0F}',
    title: 'The whole picture in view',
    description: "The editor's view now ends above the frame strip, so the bottom of your sprite no longer hides under it, zoomed in or not.",
    links: [['editor', '/editor']],
  },
];
const NONE = 'This file carries no AI mark this page can read. That does not mean it was made without AI: marks are often lost when a file is re-saved, sliced or packed by a game engine. SpriteBrew began marking files on December 30, 2026, so files downloaded from it before then have none.';

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const dayOf = (d) => {
  const m = /^([A-Z]{3}) (\d{1,2}), (\d{4})$/.exec(d);
  if (!m || MONTHS.indexOf(m[1]) < 0 || Number(m[2]) < 1 || Number(m[2]) > new Date(Date.UTC(Number(m[3]), MONTHS.indexOf(m[1]) + 1, 0)).getUTCDate()) return null;
  return Date.UTC(Number(m[3]), MONTHS.indexOf(m[1]), Number(m[2]));
};

const top = log.RELEASES[0];
check('u1 0.9.0 is the newest release, "LPC, LOOK CHECKS AND ONE CLEAN", and CURRENT_VERSION follows it', top.version === '0.9.0' && top.title === 'LPC, LOOK CHECKS AND ONE CLEAN' && log.CURRENT_VERSION === '0.9.0', [top.version, top.title, log.CURRENT_VERSION]);
const d9 = dayOf(top.date), d8 = dayOf(log.RELEASES[1]?.date ?? '');
check('u2 its date is a real day in the form the AI mark reads, after 0.8.0\'s JAN 1, 2027 (the day ship 7 goes live; BUILD\'s line writes it, HQ -018)', d9 !== null && d8 !== null && d9 > d8 && log.RELEASES[1].date === 'JAN 1, 2027', [top.date, log.RELEASES[1]?.date]);
check('u3 its six entries, in DESIGN\'s order, word for word from section 3',
  top.entries.length === 6 && WANT.every((w, i) => top.entries[i].emoji === w.emoji && top.entries[i].title === w.title && top.entries[i].description === w.description),
  top.entries.map((e, i) => (e.description === WANT[i]?.description && e.title === WANT[i]?.title && e.emoji === WANT[i]?.emoji ? 'ok' : e.title)));
check('u4 each link is the word DESIGN named, once, to its page; entries without links have none',
  WANT.every((w, i) => {
    const segs = log.entrySegments(top.entries[i]);
    const linked = segs.filter((s) => s.href).map((s) => [s.text, s.href]);
    return key(linked) === key(w.links) && segs.map((s) => s.text).join('') === w.description && key((top.entries[i].links ?? []).map((l) => [l.label, l.href])) === key(w.links);
  }));
check('u5 0.8.0 comes right after it, and 0.7.1 after that', log.RELEASES[1]?.version === '0.8.0' && log.RELEASES[1]?.title === 'VARIANTS, PACKS AND LIGHTING' && log.RELEASES[2]?.version === '0.7.1');
const said = [top.title, ...top.entries.map((e) => `${e.title} ${e.description}`)].join(' ');
check('u6 no em dash, no supplier\'s name, no claim about any law, and no number typed in but the engine\'s name', !said.includes('\u2014') && !/Retro Diffusion|retrodiffusion/i.test(said) && !/complian|certif|guarantee|verified|law\b|legal/i.test(said) && (said.match(/\d+/g) ?? []).every((n) => n === '4'), said.match(/\d+/g));
check('u7 the release label reads "DATE: TITLE"', log.releaseLabel(top) === `${top.date}: ${top.title}`, log.releaseLabel(top));
check('u8 the AI mark page\'s answer for a file with no mark ends with when the mark began (section 3.1)', M.AI_MARK_WORDS.none === NONE, M.AI_MARK_WORDS.none);
// The AI mark reads the version from these days: a picture made on 0.9.0's
// day cannot tell, the day after is 0.9.0, the day before is 0.8.0, and a
// picture made on December 31, 2026 is 0.7.1 now that 0.8.0 went on January 1.
const ny = (ms) => ms + 17 * 3600 * 1000; // midday in New York, whatever the day
check('u9 the AI mark\'s version by day: 0.9.0\'s day cannot tell; the day after, 0.9.0; the day before, 0.8.0; December 31, 2026, 0.7.1',
  M.versionOn(ny(d9)) === null && M.versionOn(ny(d9 + 86400000)) === '0.9.0' && M.versionOn(ny(d9 - 86400000)) === (d9 - 86400000 > d8 ? '0.8.0' : null) && M.versionOn(ny(Date.UTC(2026, 11, 31))) === '0.7.1',
  [M.versionOn(ny(d9)), M.versionOn(ny(d9 + 86400000)), M.versionOn(ny(d9 - 86400000)), M.versionOn(ny(Date.UTC(2026, 11, 31)))]);

console.log(failed === 0 ? 'all passed' : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
