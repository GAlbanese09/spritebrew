/**
 * The palette shelf in the editor's Palette panel (design/five-bets.md bet 6;
 * HQ 2026-12-22-088, 2026-12-23-047; DESIGN's words 2026-12-23-048).
 * Ready-made palettes whose makers state terms that allow reuse, and the
 * colors of a few machines. The list is static: nothing is fetched. Every
 * palette here has a section in PALETTE-CREDITS.md with its maker, its source
 * and its terms. Pure, no DOM; tested by scripts/palette-shelf-test.mjs.
 *
 * Artists' palettes on Lospec whose authors state no terms are not copied in;
 * the shelf ends with a line that sends people to Lospec for them (HQ -047).
 */

import type { SavedPalette } from './palettes';

// ---- Words (DESIGN 2026-12-23-048; drafts until HQ approves) ----
export const BROWSE_LABEL = 'Browse palettes';
export const SHELF_INTRO = 'Ready-made palettes. Each one lists its maker and its terms.';
export const VIEW_ON_LOSPEC = 'View on Lospec';
export const YOUR_PROJECT_PALETTE = 'Your project palette';
export const CREDITS_LINE = 'Makers, sources and terms for every palette: ';
export const CREDITS_FILE = 'PALETTE-CREDITS.md';
export const CREDITS_URL = 'https://github.com/GAlbanese09/spritebrew/blob/main/PALETTE-CREDITS.md';
export const CC0_URL = 'https://creativecommons.org/publicdomain/zero/1.0/';
/** PICO-8's CC0 links its maker's own answer, the source (DESIGN -050). */
export const PICO8_FAQ_URL = 'https://www.lexaloffle.com/pico-8.php?page=faq';
export const TIC80_LICENSE_URL = 'https://github.com/nesbox/TIC-80/blob/main/LICENSE';
/** The shelf's last line, above the credits line: the artists' palettes are
 *  on Lospec (HQ -047; DESIGN -050). The two names are examples, unlinked. */
export const LOSPEC_MORE = {
  before: 'More palettes, such as Endesga 32 and Resurrect 64, are ',
  link: 'on Lospec',
  label: 'on Lospec (opens in a new tab)',
  href: 'https://lospec.com/palette-list',
  after: '. Download one as .hex, then use Import palette file in the palette menu.',
} as const;

export type ShelfTerms =
  /** `source`: where "CC0" links, when not the deed. */
  | { kind: 'cc0'; source?: string }
  | { kind: 'mit-tic80' }
  /** A machine's colors: no license is stated. */
  | { kind: 'machine'; machine: string };

export interface ShelfPalette {
  id: string;
  name: string;
  /** The maker the source names; null for a machine's colors. */
  author: string | null;
  /** The palette's own Lospec page. */
  lospec: string;
  terms: ShelfTerms;
  /** #rrggbb, lower case, in the source's order. */
  colors: string[];
}

const hex = (t: string) => t.split(' ').map((h) => `#${h}`);
const lospec = (slug: string) => `https://lospec.com/palette-list/${slug}`;

/** Stated terms first, then the machines (HQ -047). NES is left out: there
 *  is no one NES palette, and Lospec holds only other programs' versions. */
export const SHELF: readonly ShelfPalette[] = [
  {
    id: 'pico-8', name: 'PICO-8', author: 'Lexaloffle', lospec: lospec('pico-8'), terms: { kind: 'cc0', source: PICO8_FAQ_URL },
    colors: hex('000000 1d2b53 7e2553 008751 ab5236 5f574f c2c3c7 fff1e8 ff004d ffa300 ffec27 00e436 29adff 83769c ff77a8 ffccaa'),
  },
  {
    // The values are TIC-80's own (src/cart.c, `Sweetie16`), under its MIT license.
    id: 'sweetie-16', name: 'Sweetie 16', author: 'GrafxKid', lospec: lospec('sweetie-16'), terms: { kind: 'mit-tic80' },
    colors: hex('1a1c2c 5d275d b13e53 ef7d57 ffcd75 a7f070 38b764 257179 29366f 3b5dc9 41a6f6 73eff7 f4f4f4 94b0c2 566c86 333c57'),
  },
  {
    id: 'deep-sea', name: 'Deep Sea', author: 'Paleto', lospec: lospec('deep-sea'), terms: { kind: 'cc0' },
    colors: hex('020810 040e1e 061828 082535 0a3848 0d5068 1080a0 20b0d0 00d4ff 00ff9d 80ffcc ff6090 ff9040 ffe060 c0e8f8 ffffff'),
  },
  {
    id: 'western-desert', name: 'Western Desert', author: 'Paleto', lospec: lospec('western-desert'), terms: { kind: 'cc0' },
    colors: hex('120a04 201408 3a2010 5c3418 8a5428 b87840 d4a060 f0c880 e8603a c83820 a06820 608840 386030 507898 a09870 f8e8c8'),
  },
  {
    id: 'horror-dark', name: 'Horror Dark', author: 'Paleto', lospec: lospec('horror-dark'), terms: { kind: 'cc0' },
    colors: hex('050508 0d0a12 150f1e 221830 352545 4a3860 6a5580 9080a0 b0ff60 60dd20 ff4040 990000 cc44ff ff9900 d0c8e0 ffffff'),
  },
  {
    id: 'game-boy', name: 'Game Boy (DMG)', author: null, lospec: lospec('nintendo-gameboy-bgb'), terms: { kind: 'machine', machine: 'Game Boy' },
    colors: hex('081820 346856 88c070 e0f8d0'),
  },
  {
    id: 'commodore-64', name: 'Commodore 64', author: null, lospec: lospec('commodore64'), terms: { kind: 'machine', machine: 'Commodore 64' },
    colors: hex('000000 626262 898989 adadad ffffff 9f4e44 cb7e75 6d5412 a1683c c9d487 9ae29b 5cab5e 6abfc6 887ecb 50459b a057a3'),
  },
  {
    id: 'cga', name: 'CGA', author: null, lospec: lospec('color-graphics-adapter'), terms: { kind: 'machine', machine: 'CGA graphics card' },
    colors: hex('000000 555555 aaaaaa ffffff 0000aa 5555ff 00aa00 55ff55 00aaaa 55ffff aa0000 ff5555 aa00aa ff55ff aa5500 ffff55'),
  },
  {
    id: 'zx-spectrum', name: 'ZX Spectrum', author: null, lospec: lospec('zx-spectrum'), terms: { kind: 'machine', machine: 'ZX Spectrum' },
    colors: hex('000000 0000d8 0000ff d80000 ff0000 d800d8 ff00ff 00d800 00ff00 00d8d8 00ffff d8d800 ffff00 d8d8d8 ffffff'),
  },
];

/** "{name} by {author}"; a machine's palette, its name alone (DESIGN -050). */
export function shelfByline(p: ShelfPalette): string {
  return p.author ? `${p.name} by ${p.author}` : p.name;
}

/** The terms line: the text before and after its link, and the link. A
 *  machine's line has no link and claims nothing. */
export function termsParts(p: ShelfPalette): { before: string; link?: { text: string; href: string }; after: string } {
  switch (p.terms.kind) {
    case 'cc0':
      return { before: 'Free for any use, no credit needed (', link: { text: 'CC0', href: p.terms.source ?? CC0_URL }, after: ')' };
    case 'mit-tic80':
      // Only what TIC-80's license says; the maker states no terms of his
      // own (HQ 2026-12-23-085).
      return { before: 'Part of TIC-80, which is under the ', link: { text: 'MIT license', href: TIC80_LICENSE_URL }, after: '.' };
    case 'machine':
      return { before: `The colors of the ${p.terms.machine}. No license is stated.`, after: '' };
  }
}

export function viewLabel(p: ShelfPalette): string {
  return `View ${p.name} on Lospec (opens in a new tab)`;
}
export function projectButtonLabel(p: ShelfPalette): string {
  return `Use ${p.name} as project palette`;
}
export function adoptedLine(p: ShelfPalette): string {
  return `${p.name} is now your project palette.`;
}

/** The same colors in the same order, any case. */
export function sameColors(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((c, i) => c.toLowerCase() === b[i].toLowerCase());
}

/** A saved palette with the shelf palette's colors, whatever its name: the
 *  click uses it rather than saving a copy. */
export function savedMatch(palettes: readonly SavedPalette[], p: ShelfPalette): SavedPalette | null {
  return palettes.find((q) => sameColors(q.colors, p.colors)) ?? null;
}
