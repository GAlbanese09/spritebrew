/**
 * The asset pack builder, the pure part (DESIGN design/tickets/asset-pack.md,
 * draft 2; HQ 2026-12-29-071 item 6, -083): file names from prompts, the
 * three license texts with the fixed no-AI-training line, the page text,
 * the README, the AI note, the cover's layout and the zip's file list.
 * The license texts are drafts for George; HQ -083: they go to him before
 * the pack ships, not before the build.
 *
 * No Creative Commons choice (HQ -071): each lets a buyer train on the art,
 * which SpriteBrew's Terms and Retro Diffusion's forbid.
 *
 * Pure, so it is tested offline (scripts/asset-pack-test.mjs).
 */

import type { AiSource } from '@/lib/aiMark';

export const PACK_MAX = 60;
export const COVER_MAX = 12;
export const COVER_W = 630;
export const COVER_H = 500;

export type LicenseChoice = 'any' | 'credit' | 'own';

/** The same in every LICENSE.txt, word for word. */
export const NO_TRAINING_LINE = [
  'Not for training AI: you may not use these sprites to train, fine-tune,',
  'evaluate or improve any AI or machine-learning model, or put them in a',
  'dataset for that.',
].join('\n');

export interface PackSprite {
  /** The file name the person kept, without the extension. */
  name: string;
  /** Frames across and down in the sheet; 1 x 1 for a still. Absent for an
   *  animation whose frames could not be found (REV-AP-M1): never guessed. */
  columns?: number;
  rows?: number;
  /** The frame size, only when the Gallery knows it. */
  frameWidth?: number;
  frameHeight?: number;
  animated: boolean;
  /** False for an animation whose frames could not be found: it gets no GIF. */
  framesKnown?: boolean;
  /** Animate My Character: animated from a picture the person supplied. */
  fromPicture?: boolean;
}

/** Whether the pack holds a GIF for this sprite. */
export function hasGif(s: PackSprite): boolean {
  return s.animated && s.framesKnown !== false;
}

/** Lower case, words joined by hyphens, nothing a file system minds. */
export function hyphenate(text: string): string {
  return text
    .replace(/ß/g, 'ss')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
}

/** The default name: the prompt's first three words, then the action for
 *  an animation ("armored-knight-walk"). */
export function defaultSpriteName(prompt: string, action?: string): string {
  const words = hyphenate(prompt).split('-').filter(Boolean).slice(0, 3).join('-');
  const act = action ? hyphenate(action.replace(/_/g, ' ')) : '';
  return [words || 'sprite', act].filter(Boolean).join('-');
}

/** Names Windows keeps for devices; a file or folder so named breaks there. */
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/;

/** Names as typed, hyphenated; a repeat gets "-2", "-3" and so on, in order. */
export function uniqueNames(names: readonly string[]): string[] {
  const seen = new Set<string>();
  return names.map((n) => {
    const h = hyphenate(n) || 'sprite';
    const base = RESERVED.test(h) ? `${h}-sprite` : h;
    let name = base;
    for (let k = 2; seen.has(name); k++) name = `${base}-${k}`;
    seen.add(name);
    return name;
  });
}

/** The zip's folder and file name from the pack name ("my-pixel-pack"). */
export function packSlug(packName: string): string {
  const h = hyphenate(packName) || 'my-pixel-pack';
  return RESERVED.test(h) ? `${h}-pack` : h;
}

const byLine = (packName: string, name?: string) => `${packName.trim() || 'My pixel pack'}${name && name.trim() ? ` by ${name.trim()}` : ''}`;

/** Choices 1 and 2, before the training line, so the next person sees it
 *  (HQ 2026-12-30-028 item 3). */
const KEEP_THIS_FILE = 'If you share them, keep this file with them.';

/** LICENSE.txt for each choice (drafts for George; a lawyer may change them).
 *  No text a pack carries names the AI provider (HQ 2026-12-30-028; rule
 *  2026-11-18-012: the provider is named in named places only). */
export function licenseText(choice: LicenseChoice, packName: string, name?: string): string {
  const head = byLine(packName, name);
  const who = name && name.trim() ? name.trim() : 'the author';
  if (choice === 'any') {
    return [head, '',
      'You may use, change and share these sprites for any project, free,',
      'including in commercial games. Credit is welcome but not required.', '',
      KEEP_THIS_FILE, '',
      NO_TRAINING_LINE, '',
      'The sprites are provided as they are, with no warranty.', ''].join('\n');
  }
  if (choice === 'credit') {
    return [head, '',
      'You may use, change and share these sprites for any project, free,',
      `including in commercial games, if you credit ${who} wherever your`,
      'project lists its credits.', '',
      KEEP_THIS_FILE, '',
      NO_TRAINING_LINE, '',
      'The sprites are provided as they are, with no warranty.', ''].join('\n');
  }
  return [head, '',
    '[Write your terms for these sprites here before you publish.]', '',
    NO_TRAINING_LINE, '',
    'This last line stays whatever your terms say: these sprites were made',
    'with SpriteBrew, whose terms do not allow AI training on them.', ''].join('\n');
}

/** "Free with credit" needs a name: the line it shows while the box is empty. */
export const CREDIT_NEEDS_NAME = 'Add your name or studio above for the credit line.';

/** Download stays held until a license is picked and the rights box is ticked
 *  (and, for "Free with credit", a name is given). */
export function canDownload(choice: LicenseChoice | null, rights: boolean, count: number, name?: string): boolean {
  if (!choice || !rights || count < 1 || count > PACK_MAX) return false;
  return choice !== 'credit' || !!(name && name.trim());
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The suggested store text: factual, no claims (ticket section 6). */
export function pageText(o: { packName: string; sprites: readonly PackSprite[]; choice: LicenseChoice | null; name?: string }): string {
  const n = o.sprites.length;
  const k = o.sprites.filter((s) => s.animated).length;
  // "A GIF for each animation" only when each has one (REV-AP-M1).
  const gifs = k > 0 && o.sprites.every((s) => !s.animated || hasGif(s));
  const m = n - k;
  const fromPictures = o.sprites.filter((s) => s.fromPicture).length;
  const kinds = k > 0 && m > 0 ? `: ${plural(k, 'animation', 'animations')} and ${plural(m, 'still', 'stills')}` : '';
  const known = o.sprites.every((s) => s.frameWidth && s.frameHeight);
  const sizes = known ? [...new Set(o.sprites.map((s) => `${s.frameWidth} × ${s.frameHeight}`))] : [];
  const sizeLine = sizes.length === 0 ? '' : ` Frame size${sizes.length > 1 ? 's' : ''}: ${sizes.length > 1 ? `${sizes.slice(0, -1).join(', ')} and ${sizes[sizes.length - 1]}` : sizes[0]}.`;
  const license = o.choice === 'any' ? 'free for any project' : o.choice === 'credit' ? `free with credit to ${o.name?.trim() || 'the author'}` : 'see LICENSE.txt';
  return [
    o.packName.trim() || 'My pixel pack', '',
    `${plural(n, 'pixel art sprite', 'pixel art sprites')}${kinds}. Sheets are PNG${gifs ? `, with a GIF preview for each animation` : ''}.${sizeLine}`, '',
    `Made with AI in SpriteBrew (spritebrew.com). ${aiSentences(n, fromPictures)}`, '',
    // No license line until one is picked (AUDIT S4AP nit).
    ...(o.choice ? [`License: ${license}. Not for training AI.`] : []),
  ].join('\n');
}

/** The zip's files, in order (ticket section 7). */
export function zipFiles(o: { packName: string; sprites: readonly PackSprite[]; aiNote: boolean }): string[] {
  const root = packSlug(o.packName);
  const out: string[] = [];
  for (const s of o.sprites) {
    out.push(`${root}/sprites/${s.name}.png`);
    if (hasGif(s)) out.push(`${root}/sprites/${s.name}.gif`);
  }
  out.push(`${root}/${root}_cover.png`, `${root}/LICENSE.txt`);
  if (o.aiNote) out.push(`${root}/ai_disclosure.txt`);
  out.push(`${root}/README.txt`);
  return out;
}

/** README.txt: the files, each sheet's layout, and the one line. */
export function readmeText(o: { packName: string; sprites: readonly PackSprite[]; aiNote: boolean }): string {
  const root = packSlug(o.packName);
  const lines = [byLine(o.packName), '', 'Files:'];
  for (const s of o.sprites) {
    const size = s.frameWidth && s.frameHeight ? `, frames ${s.frameWidth} × ${s.frameHeight}` : '';
    // The layout only when it is known (REV-AP-M1).
    lines.push(s.columns && s.rows ? `- sprites/${s.name}.png: ${s.columns} × ${s.rows}${size}` : `- sprites/${s.name}.png`);
    if (hasGif(s)) lines.push(`- sprites/${s.name}.gif: a preview of the animation`);
  }
  lines.push(`- ${root}_cover.png: the cover, ${COVER_W} × ${COVER_H}`, '- LICENSE.txt: the terms');
  if (o.aiNote) lines.push('- ai_disclosure.txt: a note about the AI in this art');
  lines.push('', 'Made with SpriteBrew (spritebrew.com).', '');
  return lines.join('\n');
}

/** A paragraph wrapped at word boundaries, every line under 76 characters. */
function wrap76(text: string): string[] {
  const out: string[] = [];
  let line = '';
  for (const w of text.split(' ')) {
    if (line && line.length + 1 + w.length > 75) { out.push(line); line = w; } else line = line ? `${line} ${w}` : w;
  }
  if (line) out.push(line);
  return out;
}

/** "The sprite", "Both" or "All of them", by how many of `n` a line is about. */
function whoOf(k: number, n: number): 'it' | 'both' | 'all' | 'one' | 'some' {
  if (k === n) return n === 1 ? 'it' : n === 2 ? 'both' : 'all';
  return k === 1 ? 'one' : 'some';
}

/** ai_disclosure.txt for a Gallery pack, in DESIGN's words (2026-12-29-341,
 *  approved in HQ -345; REV-AP-L2, AUDIT S4AP-L4 and L5): what SpriteBrew
 *  knows and what it does not, by count. Each line stands on its own and
 *  names "the person who made this pack" in full, so any line can be
 *  dropped (a zero count is); it never says "drawn by hand" in any form,
 *  and every line is under 76 characters, wrapped at word boundaries. */
export function aiNoteText(sprites: readonly Pick<PackSprite, 'fromPicture'>[]): string {
  const n = sprites.length;
  const a = sprites.filter((s) => s.fromPicture).length;
  const c = n - a;
  const paras: string[] = [];
  paras.push(`${n === 1 ? 'The sprite in this pack was' : n === 2 ? 'Both sprites in this pack were' : `All ${n} sprites in this pack were`} made with AI in SpriteBrew.`);
  if (a > 0) {
    const w = whoOf(a, n);
    const one = w === 'it' || w === 'one';
    const lead = w === 'it' ? 'It was' : w === 'both' ? 'Both were' : w === 'all' ? 'All of them were' : w === 'one' ? '1 was' : `${a} were`;
    paras.push(`${lead} animated from ${one ? 'a picture' : 'pictures'} supplied by the person who made this pack. SpriteBrew does not know how ${one ? 'that picture was' : 'those pictures were'} made.`);
  }
  if (c > 0) {
    const w = whoOf(c, n);
    const one = w === 'it' || w === 'one';
    const lead = w === 'it' ? 'It was' : w === 'both' ? 'Both were' : w === 'all' ? 'All of them were' : w === 'one' ? '1 was' : `${c} were`;
    paras.push(`${lead} made from ${one ? 'a written description' : 'written descriptions'}, and may also have used ${one ? 'a reference picture' : 'reference pictures'} supplied by the person who made this pack.`);
  }
  paras.push('The files are as SpriteBrew made them. If anyone changed them after this pack was downloaded, this note does not show it.');
  paras.push('This note states facts SpriteBrew recorded. It is not legal advice.');
  return ['About the AI in this pack', '', ...paras.flatMap((p) => [...wrap76(p), '']) ].join('\n');
}

/** The page text's AI sentences, by count (DESIGN 2026-12-29-341). */
export function aiSentences(n: number, a: number): string {
  const first = n === 1 ? 'The sprite in this pack is AI-generated.' : n === 2 ? 'Both sprites in this pack are AI-generated.' : 'Every sprite in this pack is AI-generated.';
  if (a <= 0) return first;
  const w = whoOf(a, n);
  const second = w === 'it' ? "It was animated from the maker's own picture." : w === 'both' || w === 'all' ? "They were animated from the maker's own pictures." : w === 'one' ? "One was animated from the maker's own picture." : "Some were animated from the maker's own pictures.";
  return `${first} ${second}`;
}

/** The spec's words the note never uses (6.4). */
export const NEVER_WORDS = ['comply', 'compliant', 'compliance', 'certified', 'certify', 'approved', 'guarantee', 'meets', 'satisfies', 'you are required', 'you must', 'safe', 'cleared'];

/** The cover: up to 12 sprites in a grid on 630 x 500, each in its own cell
 *  at a whole-number scale of 1 or more, centred, never overlapping and
 *  never past the edge (AUDIT S4AP-M2). The grid is the one that shows the
 *  most sprites that fit their cells at scale 1, in order (one too big for
 *  that grid's cells is passed over, so fewer are shown rather than any
 *  shrunk), then the one whose smallest sprite is drawn largest (AUDIT
 *  S4R2-AP-L1), then the one with fewest empty cells, then the one closest
 *  to the cover's shape. Only a frame too big for the whole cover is shrunk,
 *  by a whole divisor. `sizes` are the first frames' sizes; each cell says
 *  which sprite it shows (`i`). */
export function coverLayout(sizes: readonly { w: number; h: number }[]): { columns: number; rows: number; cells: { i: number; x: number; y: number; scale: number; divisor: number; w: number; h: number }[] } {
  const all = sizes.slice(0, COVER_MAX);
  if (all.length === 0) return { columns: 0, rows: 0, cells: [] };
  const pad = 8;
  const scaleIn = (s: { w: number; h: number }, cw: number, ch: number) => Math.max(1, Math.floor(Math.min((cw - pad) / Math.max(1, s.w), (ch - pad) / Math.max(1, s.h))));
  let best: { columns: number; rows: number; shown: number[]; scale: number; empty: number; shape: number } | null = null;
  for (let c = 1; c <= COVER_MAX; c++) {
    for (let r = 1; c * r <= COVER_MAX; r++) {
      const cw = Math.floor(COVER_W / c);
      const ch = Math.floor(COVER_H / r);
      const shown = all.map((s, i) => (s.w + pad <= cw && s.h + pad <= ch ? i : -1)).filter((i) => i >= 0).slice(0, c * r);
      if (shown.length === 0) continue;
      const scale = Math.min(...shown.map((i) => scaleIn(all[i], cw, ch)));
      const empty = c * r - shown.length;
      const shape = Math.abs(Math.log(cw / ch));
      const better = !best
        || shown.length > best.shown.length
        || (shown.length === best.shown.length && (scale > best.scale
          || (scale === best.scale && (empty < best.empty || (empty === best.empty && shape < best.shape)))));
      if (better) best = { columns: c, rows: r, shown, scale, empty, shape };
    }
  }
  if (!best) {
    // Even alone it is bigger than the cover: shrink it by a whole divisor.
    const s = all[0];
    const divisor = Math.max(2, Math.ceil(Math.max((s.w + pad) / COVER_W, (s.h + pad) / COVER_H)));
    const w = Math.floor(s.w / divisor);
    const h = Math.floor(s.h / divisor);
    return { columns: 1, rows: 1, cells: [{ i: 0, x: Math.floor((COVER_W - w) / 2), y: Math.floor((COVER_H - h) / 2), scale: 1, divisor, w, h }] };
  }
  const { columns, rows, shown } = best;
  const cw = Math.floor(COVER_W / columns);
  const ch = Math.floor(COVER_H / rows);
  const cells = shown.map((i, k) => {
    const s = all[i];
    const scale = scaleIn(s, cw, ch);
    const w = s.w * scale;
    const h = s.h * scale;
    const col = k % columns;
    const row = Math.floor(k / columns);
    return { i, x: col * cw + Math.floor((cw - w) / 2), y: row * ch + Math.floor((ch - h) / 2), scale, divisor: 1, w, h };
  });
  return { columns, rows, cells };
}

/** DESIGN's words (section 8), drafts until HQ approves them. */
export const PACK_WORDS = {
  galleryButton: 'Make an asset pack',
  chosen: (n: number) => `${n} chosen`,
  makePack: 'Make pack',
  cancel: 'Cancel',
  atCap: (n: number) => `${n} chosen · the most is ${PACK_MAX}`,
  checkbox: (firstWords: string) => `Add ${firstWords} to the pack`,
  title: 'Make an asset pack',
  fileHint: 'File names come from your prompts. Change any you would rather not share.',
  licenseHint: 'Pick the terms buyers or players get. SpriteBrew\'s Terms do not let you allow others to use this art to train AI, so each choice keeps that line.',
  licenses: {
    any: { label: 'Free for any project', line: 'Anyone may use, change and share the sprites, including in paid games.' },
    credit: { label: 'Free with credit', line: 'The same, and they must credit you.' },
    own: { label: 'I\'ll write my own', line: 'You write the terms. The file keeps the line about AI training under your text.' },
  } as Record<LicenseChoice, { label: string; line: string }>,
  rights: 'I have the right to share every picture in this pack, including any I uploaded.',
  notAdvice: 'SpriteBrew does not give legal advice, and makes no promise that these sprites are unique or free of anyone else\'s rights.',
  aiNote: 'Add ai_disclosure.txt to the download',
  aiNoteHint: 'A factual note you can adapt for itch.io or Steam. Not legal advice.',
  download: 'Download pack (.zip)',
  back: 'Back to Gallery',
  /** DESIGN 2026-12-29-259, item 2 (REV 2026-12-29-240's nit): chosen
   *  sprites whose picture could not be read are named, by the file names
   *  the pack gave them. */
  missing: (names: readonly string[]) => (names.length === 1 ? `1 chosen sprite could not be read, so it is left out: ${names[0]}.` : `${names.length} chosen sprites could not be read, so they are left out: ${names.join(', ')}.`),
  noneRead: 'None of the chosen sprites could be read, so there is nothing to pack.',
  done: (file: string, n: number, aiNote: boolean) => `Downloaded ${file}: ${plural(n, 'sprite', 'sprites')}, ${aiNote ? 'a cover, a license and an AI note' : 'a cover and a license'}.`,
};

// ── The cover's pixels and the zip (ticket sections 5 and 7).

/** The cover's pixels: a plain dark ground and up to 12 first frames, each
 *  scaled by its whole number and centred, by `coverLayout`. No text. Pure,
 *  so the browser only encodes the result as a PNG. */
export const COVER_GROUND: [number, number, number] = [24, 22, 20];
export function coverPixels(frames: readonly { w: number; h: number; data: Uint8ClampedArray }[]): Uint8ClampedArray {
  const out = new Uint8ClampedArray(COVER_W * COVER_H * 4);
  for (let i = 0; i < COVER_W * COVER_H; i++) out.set([...COVER_GROUND, 255], i * 4);
  const { cells } = coverLayout(frames.map((f) => ({ w: f.w, h: f.h })));
  cells.forEach((c) => {
    const f = frames[c.i];
    for (let y = 0; y < c.h; y++) {
      const ty = c.y + y;
      if (ty < 0 || ty >= COVER_H) continue;
      const sy = Math.floor(y / c.scale) * c.divisor;
      for (let x = 0; x < c.w; x++) {
        const tx = c.x + x;
        if (tx < 0 || tx >= COVER_W) continue;
        const s = (sy * f.w + Math.floor(x / c.scale) * c.divisor) * 4;
        const a = f.data[s + 3] / 255;
        if (a === 0) continue;
        const t = (ty * COVER_W + tx) * 4;
        for (let ch = 0; ch < 3; ch++) out[t + ch] = Math.round(f.data[s + ch] * a + out[t + ch] * (1 - a));
        out[t + 3] = 255;
      }
    }
  });
  return out;
}

/** The cover's AI mark (specs/ai-mark.md; HQ 2026-12-29-364): what every
 *  sprite it shows agrees on. A time, an action or a person's hand they do
 *  not share is left out, as the mark leaves out what it does not know; a
 *  person's hand on any one of them is on the cover. Null with none. */
export function coverSource(sources: readonly AiSource[]): AiSource | null {
  if (sources.length === 0) return null;
  const out: AiSource = {};
  const t = sources[0].createdAt;
  if (t !== undefined && sources.every((s) => s.createdAt === t)) out.createdAt = t;
  const a = sources[0].action;
  if (a !== undefined && sources.every((s) => s.action === a)) out.action = a;
  if (sources.some((s) => s.editedByPerson === true)) out.editedByPerson = true;
  else if (sources.every((s) => s.editedByPerson === false)) out.editedByPerson = false;
  return out;
}

/** Everything the zip holds, path to bytes or text, in the zip's order. The
 *  caller brings each sheet's PNG (cleaned as the Gallery cleans it), each
 *  animation's GIF and the cover's PNG. */
export function packEntries(o: {
  packName: string;
  name?: string;
  choice: LicenseChoice;
  aiNote: boolean;
  sprites: readonly (PackSprite & { png: Uint8Array; gif?: Uint8Array })[];
  cover: Uint8Array;
}): { path: string; data: Uint8Array | string }[] {
  const root = packSlug(o.packName);
  const out: { path: string; data: Uint8Array | string }[] = [];
  for (const s of o.sprites) {
    out.push({ path: `${root}/sprites/${s.name}.png`, data: s.png });
    if (hasGif(s) && s.gif) out.push({ path: `${root}/sprites/${s.name}.gif`, data: s.gif });
  }
  out.push({ path: `${root}/${root}_cover.png`, data: o.cover });
  out.push({ path: `${root}/LICENSE.txt`, data: licenseText(o.choice, o.packName, o.name) });
  if (o.aiNote) out.push({ path: `${root}/ai_disclosure.txt`, data: aiNoteText(o.sprites) });
  out.push({ path: `${root}/README.txt`, data: readmeText({ packName: o.packName, sprites: o.sprites, aiNote: o.aiNote }) });
  return out;
}
