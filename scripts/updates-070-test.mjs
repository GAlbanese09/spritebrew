// scripts/updates-070-test.mjs
//
// Release 0.7.0 on the Updates page and in What's New, and one homepage
// line under the hero (DESIGN 2026-12-22-185; HQ 2026-12-22-186, -199). The
// words are DESIGN's, with HQ's changes: entry 5 says "its origin at the
// bottom center", entry 6 opens with "Picking a color keeps the tool you
// had", and the homepage line says "Generated sheets". Run from the repo
// root: `node scripts/updates-070-test.mjs`.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.updates-070-test', 'changelog.mjs');
await build({ entryPoints: [path.join(ROOT, 'src/lib/changelog.ts')], bundle: true, format: 'esm', platform: 'node', outfile: OUT, logLevel: 'silent' });
const log = await import(pathToFileURL(OUT).href);
let failed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  ${JSON.stringify(detail).slice(0, 300)}`}`);
  if (!ok) failed++;
}
const key = (v) => JSON.stringify(v);

const WANT = [
  { emoji: '📑', title: 'Layers in the editor', links: [['editor', '/editor']],
    description: 'The editor has layers: add, hide, lock, reorder and rename them, and draw on one at a time. A generated sprite opens on its own Generated layer with an empty Art layer above it, so your edits can stay apart. Reference layers show a picture at half strength to draw over, and are never saved or exported.' },
  { emoji: '🗡️', title: 'Equipment layers', links: [],
    description: 'Draw a hat or a sword once on an equipment layer and it shows on every frame. Nudge it a pixel on any frame to follow the motion. Duplicate layer and Merge down are in the Layers group too.' },
  { emoji: '📥', title: 'Open Aseprite files', links: [['Upload & Slice', '/upload']],
    description: 'Upload & Slice opens .aseprite and .ase files up to 50 MB. Each tag becomes an animation, and every frame keeps its own timing. Layers are flattened into one image, a notice says what changed, and your file is unchanged.' },
  { emoji: '🎨', title: 'A palette for your project', links: [['Palette panel', '/editor']],
    description: "Choose a project palette in the editor's Palette panel, or import one from a .gpl file (GIMP, Aseprite, Krita) or a .hex file. Exports can then be indexed in your palette's order, safe for palette-swap shaders, and can include the palette as .hex, .gpl and a PNG strip." },
  { emoji: '🎮', title: 'A Godot starter scene', links: [],
    description: 'The Godot download now holds a starter scene: an AnimatedSprite2D with crisp pixels and its origin at the bottom center, playing your first animation. Animation names come in snake_case (walk, attack_ne) unless you keep them as typed.' },
  { emoji: '🔧', title: 'Also fixed', links: [],
    description: "Each editor tool now shows how it works where you use it. Picking a color keeps the tool you had, and the eyedropper hands it back. Magic fix's bar floats over the canvas. Replace and Remap colors say when the colors you see are on another layer. The Godot download's note now gives the full path to the setting for crisp pixels." },
];

// 0.7.1 (Dec 29: the Privacy Policy corrected, the Gallery's loops) came after
// it: scripts/privacy-rd-fix-test.mjs.
const top = log.RELEASES.find((r) => r.version === '0.7.0') ?? log.RELEASES[0];
check('u1 release 0.7.0, "LAYERS, PALETTES AND ASEPRITE", dated DEC 23, 2026, stays as written, right under 0.7.1', top.version === '0.7.0' && top.title === 'LAYERS, PALETTES AND ASEPRITE' && top.date === 'DEC 23, 2026' && log.RELEASES[log.RELEASES.indexOf(top) - 1]?.version === '0.7.1', { v: top.version, t: top.title, d: top.date });
check('u2 its six entries, in order, word for word (entry 5 with "bottom center"; entry 6 with the held sentences of #145, #146 and #147)',
  top.entries.length === 6 && WANT.every((w, i) => top.entries[i].emoji === w.emoji && top.entries[i].title === w.title && top.entries[i].description === w.description),
  top.entries.map((e) => e.title));
check('u3 each link is the word DESIGN named, once, to its page; entries without links have none',
  WANT.every((w, i) => {
    const segs = log.entrySegments(top.entries[i]);
    const linked = segs.filter((s) => s.href).map((s) => [s.text, s.href]);
    return key(linked) === key(w.links) && segs.map((s) => s.text).join('') === w.description && key((top.entries[i].links ?? []).map((l) => [l.label, l.href])) === key(w.links);
  }));
check('u4 0.6.6 comes right after it, unchanged in place', log.RELEASES[log.RELEASES.indexOf(top) + 1]?.version === '0.6.6' && log.RELEASES[log.RELEASES.indexOf(top) + 1]?.date === 'DEC 13, 2026');
const said = top.entries.map((e) => `${e.title} ${e.description}`).join(' ');
check('u5 no em dash, no supplier\'s name, and "at the feet" is gone', !said.includes('\u2014') && !/Retro Diffusion|retrodiffusion/i.test(said) && !said.includes('at the feet'));

// ---- What's New: a long label wraps (at 390 px this release's label ran past the dialog's edge) ----
const wn = fs.readFileSync(path.join(ROOT, 'src/components/layout/WhatsNew.tsx'), 'utf8').replace(/\s+/g, ' ');
check('u6 What\'s New lets a release label wrap, centered, between its two rules', /<span className="text-xs font-mono text-text-muted uppercase tracking-wider text-center text-balance"> \{releaseLabel\(release\)\} <\/span>/.test(wn)
  && (wn.match(/<div className="h-px min-w-4 flex-1"/g) ?? []).length === 2);

// ---- The homepage line ----
const page = fs.readFileSync(path.join(ROOT, 'src/app/page.tsx'), 'utf8');
const LINE = 'Nothing to install: it runs in your browser. Generated sheets come at their true pixel size, and the editor and slicer work without an account.';
const flat = page.replace(/\s+/g, ' ');
const hero = flat.indexOf('one click. </p>');
const line = flat.indexOf(LINE);
const sprite = flat.indexOf('{/* Hero sprite animation');
check('h1 the line is under the hero paragraph and before the hero sprite, word for word', hero > 0 && line > hero && line < sprite, { hero, line, sprite });
check('h2 it sits in a paragraph a size smaller than the hero paragraph, in its muted color', /<p className="mt-3 text-xs sm:text-sm text-\[#9a918a\] max-w-2xl mx-auto leading-relaxed"> Nothing to install: it runs in your browser\. Generated sheets come at their true pixel size, and the editor and slicer work without an account\. <\/p>/.test(flat));
check('h3 the H1 and the hero paragraph are word for word as before', flat.includes("SpriteBrew:<br />AI{'\\u00a0'}sprite sheet generator.<br />In minutes, not months.")
  && flat.includes('Describe a character or upload your own, animate it from a list of actions or your own words, and export to Unity, Godot or GameMaker in one click.'));
check('h4 no em dash in either file', !fs.readFileSync(path.join(ROOT, 'src/lib/changelog.ts'), 'utf8').includes('\u2014') && !page.includes('\u2014'));

console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
