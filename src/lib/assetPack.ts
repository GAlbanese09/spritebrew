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

/** Names as typed, hyphenated; a repeat gets "-2", "-3" and so on, in order. */
export function uniqueNames(names: readonly string[]): string[] {
  const seen = new Set<string>();
  return names.map((n) => {
    const base = hyphenate(n) || 'sprite';
    let name = base;
    for (let k = 2; seen.has(name); k++) name = `${base}-${k}`;
    seen.add(name);
    return name;
  });
}

/** The zip's folder and file name from the pack name ("my-pixel-pack"). */
export function packSlug(packName: string): string {
  return hyphenate(packName) || 'my-pixel-pack';
}

const byLine = (packName: string, name?: string) => `${packName.trim() || 'My pixel pack'}${name && name.trim() ? ` by ${name.trim()}` : ''}`;

/** LICENSE.txt for each choice (drafts for George; a lawyer may change them). */
export function licenseText(choice: LicenseChoice, packName: string, name?: string): string {
  const head = byLine(packName, name);
  const who = name && name.trim() ? name.trim() : 'the author';
  if (choice === 'any') {
    return [head, '',
      'You may use, change and share these sprites for any project, free,',
      'including in commercial games. Credit is welcome but not required.', '',
      NO_TRAINING_LINE, '',
      'The sprites are provided as they are, with no warranty.', ''].join('\n');
  }
  if (choice === 'credit') {
    return [head, '',
      'You may use, change and share these sprites for any project, free,',
      `including in commercial games, if you credit ${who} wherever your`,
      'project lists its credits.', '',
      NO_TRAINING_LINE, '',
      'The sprites are provided as they are, with no warranty.', ''].join('\n');
  }
  return [head, '',
    '[Write your terms for these sprites here before you publish.]', '',
    NO_TRAINING_LINE, '',
    'This last line stays whatever your terms say: these sprites were made',
    'with SpriteBrew, whose terms, and those of the company behind its AI',
    'models, do not allow AI training on them.', ''].join('\n');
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
export function pageText(o: { packName: string; sprites: readonly PackSprite[]; choice: LicenseChoice; name?: string }): string {
  const n = o.sprites.length;
  const k = o.sprites.filter((s) => s.animated).length;
  // "A GIF for each animation" only when each has one (REV-AP-M1).
  const gifs = k > 0 && o.sprites.every((s) => !s.animated || hasGif(s));
  const m = n - k;
  const fromPictures = o.sprites.some((s) => s.fromPicture);
  const kinds = k > 0 && m > 0 ? `: ${plural(k, 'animation', 'animations')} and ${plural(m, 'still', 'stills')}` : '';
  const known = o.sprites.every((s) => s.frameWidth && s.frameHeight);
  const sizes = known ? [...new Set(o.sprites.map((s) => `${s.frameWidth} × ${s.frameHeight}`))] : [];
  const sizeLine = sizes.length === 0 ? '' : ` Frame size${sizes.length > 1 ? 's' : ''}: ${sizes.length > 1 ? `${sizes.slice(0, -1).join(', ')} and ${sizes[sizes.length - 1]}` : sizes[0]}.`;
  const license = o.choice === 'any' ? 'free for any project' : o.choice === 'credit' ? `free with credit to ${o.name?.trim() || 'the author'}` : 'see LICENSE.txt';
  return [
    o.packName.trim() || 'My pixel pack', '',
    `${plural(n, 'pixel art sprite', 'pixel art sprites')}${kinds}. Sheets are PNG${gifs ? `, with a GIF preview for each animation` : ''}.${sizeLine}`, '',
    'Made with SpriteBrew, which generates pixel art with Retro Diffusion\'s AI',
    `image models. Every sprite in this pack is AI-generated.${fromPictures ? " Some were animated from the maker's own pictures." : ''}`, '',
    `License: ${license}. Not for training AI.`,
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

/** ai_disclosure.txt for a Gallery pack, in DESIGN's words (2026-12-29-259,
 *  item 1; REV-AP-L2): what SpriteBrew knows and what it does not. A line
 *  with a zero count is dropped; it never says "drawn by hand" in any form,
 *  and every line is under 76 characters. */
export function aiNoteText(sprites: readonly Pick<PackSprite, 'fromPicture'>[]): string {
  const n = sprites.length;
  const a = sprites.filter((s) => s.fromPicture).length;
  const c = n - a;
  const were = (k: number) => (k === 1 ? 'was' : 'were');
  const lines = ['About the AI in this pack', ''];
  lines.push(n === 1 ? 'The sprite in this pack was made with AI in SpriteBrew, using' : `All ${n} sprites in this pack were made with AI in SpriteBrew, using`, "Retro Diffusion's image models.", '');
  if (a > 0) lines.push(`${a} ${were(a)} animated from a picture supplied by the person who made this`, 'pack. SpriteBrew does not know how that picture was made.', '');
  if (c > 0) lines.push(`${c} ${were(c)} made from a written description, and may also have used a`, 'reference picture that person supplied.', '');
  lines.push(
    'The files are as SpriteBrew made them. If anyone changed them after',
    'this pack was downloaded, this note does not show it.', '',
    'This note states facts SpriteBrew recorded. It is not legal advice.', '',
  );
  return lines.join('\n');
}

/** The spec's words the note never uses (6.4). */
export const NEVER_WORDS = ['comply', 'compliant', 'compliance', 'certified', 'certify', 'approved', 'guarantee', 'meets', 'satisfies', 'you are required', 'you must', 'safe', 'cleared'];

/** The cover: up to 12 sprites in a grid on 630 x 500, each scaled by a whole
 *  number only (1 at least, even when that overflows its cell, never a
 *  fraction) and centred in its cell. `sizes` are the first frames' sizes. */
export function coverLayout(sizes: readonly { w: number; h: number }[]): { columns: number; rows: number; cells: { x: number; y: number; scale: number; w: number; h: number }[] } {
  const shown = sizes.slice(0, COVER_MAX);
  const n = shown.length;
  if (n === 0) return { columns: 0, rows: 0, cells: [] };
  // The grid closest to the cover's shape.
  let best = { columns: 1, rows: n, score: Infinity };
  for (let c = 1; c <= n; c++) {
    const r = Math.ceil(n / c);
    const cw = COVER_W / c;
    const ch = COVER_H / r;
    const score = Math.abs(Math.log(cw / ch)) + (c * r - n) * 0.05;
    if (score < best.score) best = { columns: c, rows: r, score };
  }
  const cw = Math.floor(COVER_W / best.columns);
  const ch = Math.floor(COVER_H / best.rows);
  const pad = 8;
  const cells = shown.map((s, i) => {
    const scale = Math.max(1, Math.floor(Math.min((cw - pad) / Math.max(1, s.w), (ch - pad) / Math.max(1, s.h))));
    const w = s.w * scale;
    const h = s.h * scale;
    const col = i % best.columns;
    const row = Math.floor(i / best.columns);
    return { x: col * cw + Math.floor((cw - w) / 2), y: row * ch + Math.floor((ch - h) / 2), scale, w, h };
  });
  return { columns: best.columns, rows: best.rows, cells };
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
  cells.forEach((c, k) => {
    const f = frames[k];
    for (let y = 0; y < c.h; y++) {
      const ty = c.y + y;
      if (ty < 0 || ty >= COVER_H) continue;
      const sy = Math.floor(y / c.scale);
      for (let x = 0; x < c.w; x++) {
        const tx = c.x + x;
        if (tx < 0 || tx >= COVER_W) continue;
        const s = (sy * f.w + Math.floor(x / c.scale)) * 4;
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
