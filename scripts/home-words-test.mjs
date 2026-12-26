// scripts/home-words-test.mjs
//
// The homepage names what SpriteBrew does that a plain editor does not
// (DESIGN design/landing/homepage-three.md v2 5c232be0, editor-export-words.md
// 7eb802e1 and signup-words.md 2eb7d0a5 items 1 and 2; George approved the
// words, HQ 2026-12-10-018 and 2026-12-11-001):
//
// 1. The feature grid: Animate from Text (wide), Four directions, Animate
//    your own art, any action, then Smart Sprite Detection and Background
//    Removal as they were, Edit frame by frame, and the export card.
// 2. The hero's sentence and its note, the Free box's added line, "How it
//    works" step 2, and the export page's opening.
// 3. Every name and number the words use is true on this tree: the styles a
//    customer can pick, Custom Action, what 15 tokens buy, and the editor's
//    timeline, timing, onion skin, recolor and .aseprite tags and timing.
// 4. No text on the homepage is 10 px (the 12 px rule).
//
// Reads src/app/page.tsx, src/app/export/page.tsx and the sources the words
// name. Run from the repo root:
// `node scripts/home-words-test.mjs`. Prints only case names and pass or fail.

import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const home = read('src/app/page.tsx');

let failed = 0;
const check = (name, ok) => { console.log(`${ok ? 'pass' : 'FAIL'}  ${name}`); if (!ok) failed++; };

const featuresSrc = (home.match(/const FEATURES = \[([\s\S]*?)\] as const;/) || [])[1] || '';
const cards = [...featuresSrc.matchAll(/icon: (\w+),\s*(?:\/\/[^\n]*\n\s*)?title: (`[^`]*`|'[^']*'),\s*desc: (`[^`]*`|'(?:[^'\\]|\\.)*'),\s*span: '([^']*)'/g)]
  .map((m) => ({ icon: m[1], title: m[2].slice(1, -1), desc: m[3].slice(1, -1), span: m[4] }));

// 1. The grid.
check('1a seven cards in DESIGN\'s order',
  JSON.stringify(cards.map((c) => c.title)) === JSON.stringify([
    'Animate from Text', 'Four directions', 'Animate your own art, any action',
    'Smart Sprite Detection', 'Background Removal', 'Edit frame by frame', '${ENGINE_TARGETS.length + 1} Export Formats',
  ]));
check('1b Animate from Text: wide, Sparkles, its count read from the registry',
  cards[0]?.icon === 'Sparkles' && cards[0]?.span === 'sm:col-span-2'
  && cards[0]?.desc === 'Describe a character and get a moving sprite sheet: a walk, an idle, an attack, or any of ${ANIMATED_STYLE_COUNT} animation styles. No drawing needed.');
check('1c Four directions: Compass, one column, no hidden style named (DESIGN -021)',
  cards[1]?.icon === 'Compass' && cards[1]?.span === ''
  && cards[1]?.desc === 'Get a walk in four directions with 4-Angle Walking.');
check('1d Animate your own art, any action: Upload, ending at Custom Action (HQ -010 cut the promise after it)',
  cards[2]?.icon === 'Upload' && cards[2]?.span === ''
  && cards[2]?.desc === 'Upload your pixel art and animate it: walk, attack, idle, jump, or describe your own move with Custom Action.'
  && !/keeps its look|preserves your character/i.test(home));
check('1e the old cards\' words are gone', !home.includes('AI Character Generation') && !home.includes("title: 'Animate Your Own Art'")
  && !home.includes("title: 'Pixel Editor'") && !home.includes('Touch up AI output'));
check('1f Compass comes from the icon set the page already uses', /import \{[^}]*\bCompass\b[^}]*\} from 'lucide-react';/.test(home));
check('1g Smart Sprite Detection and Background Removal keep their words; the export card stays wide',
  cards[3]?.desc.startsWith('Auto-detect characters on any sprite sheet') && cards[4]?.desc.startsWith('One-click background removal') && cards[6]?.span === 'sm:col-span-2');
check('1h Edit frame by frame: Pencil, one column, editor-export-words.md item 1',
  cards[5]?.icon === 'Pencil' && cards[5]?.span === ''
  && cards[5]?.desc === 'Fix AI output one frame at a time: a frame timeline with per-frame timing, onion skin, palettes and recolor. Then take it to Aseprite with its frames, tags and timing.');

check('1i "4-Angle Walking" never breaks at its hyphen: the card renders it in a span that does not wrap, with the words unchanged (AUDIT home-words-r1 L1)',
  /const KEEP_TOGETHER = \['4-Angle Walking'\]/.test(home) && /<span key=\{i\} className="whitespace-nowrap">/.test(home)
  && /FEATURES\.map\([\s\S]{0,800}?\{keepTogether\(desc\)\}<\/p>/.test(home));

// 2. The hero, its note, the Free box, step 2, the export page.
const flat = (x) => x.replace(/\s+/g, ' ').trim();
const hero = (home.match(/<p className="mt-6 text-sm sm:text-base[^"]*">\s*([\s\S]*?)\s*<\/p>/) || [])[1] || '';
check('2a the hero paragraph is DESIGN\'s one sentence, without the hidden style\'s clause',
  flat(hero) === 'Describe a character or upload your own, animate it from a list of actions or your own words, and export to Unity, Godot or GameMaker in one click.');
check('2b "How it works" step 2 adds "or describe your own"',
  home.includes("desc: 'Pick an action (walk, attack, idle, jump) or describe your own. AI generates the frames. Adjust with the built-in pixel editor.'"));
const note = (home.match(/<p className="[^"]*text-text-muted[^"]*">\s*(Start free[\s\S]*?)\s*<\/p>/) || [])[1] || '';
check('2c the hero\'s note: signup-words.md item 1, the start read from SIGNUP_BONUS_TOKENS and the count computed (DESIGN first-visit.md), no daily figure',
  flat(note) === 'Start free with {SIGNUP_BONUS_TOKENS} tokens, enough for {retroSprites(retroCount(SIGNUP_BONUS_TOKENS))}, and more every day you visit. No credit card required.'
  && !/DAILY_LOGIN_TOKENS/.test(note));
check('2d the Free box: signup-words.md item 2 right after the start line, the count computed (HQ 2026-12-26-004), the other lines as they were',
  /`\$\{SIGNUP_BONUS_TOKENS\} tokens to start`,\s*`Enough for \$\{retroSprites\(retroCount\(SIGNUP_BONUS_TOKENS\)\)\} on your first visit`,\s*`\$\{DAILY_LOGIN_TOKENS\} free tokens each day/.test(home));
const exportPage = read('src/app/export/page.tsx');
const lead = (exportPage.match(/<h1[^>]*>Export<\/h1>\s*<p className="text-sm font-mono text-text-secondary">\s*([\s\S]*?)\s*<\/p>/) || [])[1] || '';
check('2e the export page opens with editor-export-words.md item 2, in the same paragraph and style',
  flat(lead) === 'Generate here, polish anywhere. Export your sprite sheets in the format your game engine expects: Unity, Godot, GameMaker, RPG Maker, Aseprite or raw PNG frames. The .aseprite file keeps your frames, tags and timing, so you can carry on in Aseprite.');
check('2f no em dash in the words', ![featuresSrc, hero, note, lead].some((x) => /\u2014/.test(x)) && !/desc: '[^']*\u2014/.test(home));

// 3. The names and numbers are true on this tree.
const registry = read('src/lib/styleRegistry.ts');
const style = (label) => (registry.match(new RegExp(`label: '${label}'[\\s\\S]*?\\n  \\},`)) || [''])[0];
const hiddenLabels = [...registry.matchAll(/label: '([^']+)'[\s\S]*?\n  \},/g)].filter((m) => /hidden: true/.test(m[0])).map((m) => m[1]);
check('3a 4-Angle Walking can be picked on Create; no hidden style is named on the page',
  /isAnimation: true/.test(style('4-Angle Walking')) && !/hidden: true/.test(style('4-Angle Walking'))
  && hiddenLabels.includes('8-Direction Rotation') && hiddenLabels.every((l) => !home.includes(l)));
check('3b Custom Action is an action on Animate', /\{ id: 'custom_action', name: 'Custom Action'/.test(read('src/components/sprites/AnimateForm.tsx')));
const constants = read('src/lib/constants.ts');
const bonus = Number((constants.match(/export const SIGNUP_BONUS_TOKENS = (\d+);/) || [])[1]);
const retro = style('Retro Arcade');
const retroCost = Number((retro.match(/tokenCost: (\d+)/) || [])[1]);
check('3c "enough for 3 Retro Arcade sprites": Retro Arcade can be picked, and the sign-up tokens buy exactly 3',
  retro && !/hidden: true/.test(retro) && retroCost > 0 && Math.floor(bonus / retroCost) === 3);
check('3d the editor has what its card names: a frame timeline with per-frame timing, onion skin, recolor, and .aseprite tags and timing',
  /durationMs/.test(read('src/components/sprites/EditorFrameStrip.tsx')) && /onionLayer/.test(read('src/components/sprites/PixelEditorBody.tsx'))
  && fs.existsSync(path.join(ROOT, 'src/components/sprites/EditorRemapColors.tsx')) && fs.existsSync(path.join(ROOT, 'src/components/sprites/EditorReplaceColor.tsx'))
  && /tags: AseTag\[\]/.test(read('src/lib/asepriteWriter.ts')) && /durationMs: number/.test(read('src/lib/asepriteWriter.ts')));

// 4. The 12 px rule.
check('4a no 10 px text on the page', !/text-\[10px\]/.test(home));
check('4b the section titles, "Generated with SpriteBrew" and the plan notes are 12 px',
  (home.match(/<h2 className="font-display text-xs text-\[#9a918a\] uppercase/g) || []).length === 4
  && /<p className="text-xs font-mono text-text-muted">\s*Generated with SpriteBrew/.test(home)
  && (home.match(/<p className="text-xs text-text-muted uppercase tracking-wider mt-0\.5">/g) || []).length === 3);

console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
