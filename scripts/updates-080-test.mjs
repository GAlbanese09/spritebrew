// scripts/updates-080-test.mjs
//
// Release 0.8.0 on the Updates page and in What's New: ships 3, 4 and 5
// together, in DESIGN's words (design/updates-0.8.0.md draft 2, 662b477b;
// HQ 2026-12-29-384, -388, -391), and the Help answer's corrected clause on
// a file that already carries our mark. The date is a real day, since the
// AI mark reads the version from it: JAN 1, 2027, the day ship 5 went live
// (HQ 2027-01-01-005); 0.9.0 comes above it. Run from the repo root:
// `node scripts/updates-080-test.mjs`.

import { build } from 'esbuild';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.updates-080-test');
await build({ entryPoints: [path.join(ROOT, 'src/lib/changelog.ts')], bundle: true, format: 'esm', platform: 'node', outfile: path.join(OUT, 'changelog.mjs'), logLevel: 'silent' });
await build({ stdin: { contents: "export { HELP_MARKDOWN } from './src/content/helpPage';\nexport { parseHelp, answerText } from './src/lib/helpContent';", resolveDir: ROOT, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: path.join(OUT, 'help.mjs'), logLevel: 'silent', tsconfig: path.join(ROOT, 'tsconfig.json') });
const log = await import(pathToFileURL(path.join(OUT, 'changelog.mjs')).href);
const H = await import(pathToFileURL(path.join(OUT, 'help.mjs')).href);
let failed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  ${JSON.stringify(detail).slice(0, 300)}`}`);
  if (!ok) failed++;
}
const key = (v) => JSON.stringify(v);

// DESIGN's words, entry by entry, as draft 2 has them under "The words".
const WANT = [
 {
  "emoji": "🧭",
  "title": "A tidier editor, and Help",
  "description": "The editor's side panel is now in sections: Draw, Layers, Fix and check, Colors and palettes, Recolor and Image. A new Help page answers common questions; find it in the sidebar, the footer and under the editor's ? button.",
  "links": [
   [
    "editor",
    "/editor"
   ],
   [
    "Help page",
    "/help"
   ]
  ]
 },
 {
  "emoji": "🎨",
  "title": "Make variants",
  "description": "Recolor a sprite into up to three variants, say a slime in green, red and purple, playing side by side. It turns the colors in your project palette's ramps and leaves your sheet as it was. Art with many near colors recolors badly until it is snapped to your palette.",
  "links": []
 },
 {
  "emoji": "🌈",
  "title": "Suggest ramps",
  "description": "In Show as ramps, Suggest ramps sorts the colors not yet in a ramp into new ramps, dark to light. It sorts by color, not by what a color is for, so a skin and a wood of the same hue can land together; move any color after. One Undo puts them all back.",
  "links": []
 },
 {
  "emoji": "💥",
  "title": "Destroy animations play",
  "description": "Destroy animations, the ones that end in crumbs on the floor, now play in your Gallery instead of standing still.",
  "links": [
   [
    "Gallery",
    "/gallery"
   ]
  ]
 },
 {
  "emoji": "🏷️",
  "title": "A hidden AI mark in your downloads",
  "description": "PNGs and GIFs with AI-made pixels now carry a short hidden mark: made with AI in SpriteBrew, when, and a random file id, never your name or your words. Sprites you start blank or bring in get none, unless the file already carries ours. Game engines can drop it. Check any file on Check a file's AI mark.",
  "links": [
   [
    "Check a file's AI mark",
    "/ai-mark"
   ]
  ]
 },
 {
  "emoji": "📦",
  "title": "Asset packs",
  "description": "Choose sprites in your Gallery and make an asset pack: a zip with the sprites, a cover sized for itch.io, a license and a short note on how they were made, plus page text to copy for your store page. Pick one of three licenses in plain words. Each says the sprites may not be used to train AI.",
  "links": [
   [
    "Gallery",
    "/gallery"
   ]
  ]
 },
 {
  "emoji": "💡",
  "title": "Normal maps for 2D lighting",
  "description": "On Export, turn on \"Add a normal map for 2D lighting\" and Godot and Unity can light your sprite from any side. The map is worked out from your sprite's shape, not drawn, so every part lights as if it were rounded. A lit preview lets you move the light before you download, and the Godot starter scene comes set up for light.",
  "links": [
   [
    "Export",
    "/export"
   ]
  ]
 },
 {
  "emoji": "🎛️",
  "title": "Variants in Godot",
  "description": "With variants made, Export for Godot 4 can add them as a palette swap: one sheet, a palette with a row per variant, and a shader. Change palette_row on the starter scene to recolor in the game; 0 is the original. Godot 4 only.",
  "links": []
 }
];
const HELP_ANSWER = "Yes. Every PNG and GIF with AI-made pixels carries a short hidden mark saying it was made with AI in SpriteBrew, when, and a random file id. It never holds your name, your account or your words. Sprites you start blank or bring in from a file get no mark, unless the file already carries ours: then it keeps it. Game engines and some editors drop the mark when they re-pack a file. You can check any file on Check a file's AI mark.";

const at = log.RELEASES.findIndex((r) => r.version === '0.8.0');
const top = log.RELEASES[at] ?? log.RELEASES[0];
check('v1 0.8.0, "VARIANTS, PACKS AND LIGHTING", comes right after 0.9.0 (HQ 2027-01-01-005)', top.version === '0.8.0' && top.title === 'VARIANTS, PACKS AND LIGHTING' && at === 1 && log.RELEASES[0].version === '0.9.0', [at, top.version, top.title]);
check('v2 its date is a real day, JAN 1, 2027, the day ship 5 went live (HQ -391, 2027-01-01-005), the way the AI mark reads a release day', top.date === 'JAN 1, 2027' && /^[A-Z]{3} \d{1,2}, \d{4}$/.test(top.date), top.date);
check('v3 its eight entries, in HQ\'s order, word for word from DESIGN\'s draft 2',
  top.entries.length === 8 && WANT.every((w, i) => top.entries[i].emoji === w.emoji && top.entries[i].title === w.title && top.entries[i].description === w.description),
  top.entries.map((e, i) => (e.description === WANT[i]?.description ? 'ok' : e.title)));
check('v4 each link is the word DESIGN named, once, to its page; entries without links have none',
  WANT.every((w, i) => {
    const segs = log.entrySegments(top.entries[i]);
    const linked = segs.filter((s) => s.href).map((s) => [s.text, s.href]);
    return key(linked) === key(w.links) && segs.map((s) => s.text).join('') === w.description && key((top.entries[i].links ?? []).map((l) => [l.label, l.href])) === key(w.links);
  }));
check('v5 0.7.1 comes right after it, unchanged in place', log.RELEASES[at + 1]?.version === '0.7.1' && log.RELEASES[at + 1]?.date === 'DEC 29, 2026' && log.RELEASES[at + 1]?.title === 'PRIVACY AND GALLERY');
const said = top.entries.map((e) => `${e.title} ${e.description}`).join(' ');
check('v6 no em dash, no supplier\'s name, and no claim about any law', !said.includes('\u2014') && !/Retro Diffusion|retrodiffusion/i.test(said) && !/complian|certif|guarantee|verified|law\b|legal/i.test(said));
const group = H.parseHelp(H.HELP_MARKDOWN).groups.find((g) => g.title === 'Fixing and editing');
const ans = group?.answers.find((a) => a.id === 'ai-mark');
check('v7 the Help answer carries DESIGN\'s clause: a file that already carries our mark keeps it', !!ans && H.answerText(ans) === HELP_ANSWER.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\.$/, '') + '.', ans && H.answerText(ans));

console.log(failed === 0 ? 'all passed' : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
