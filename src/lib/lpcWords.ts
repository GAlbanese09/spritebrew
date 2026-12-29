/**
 * The words of the LPC sheet to Godot 4 page (HQ room 2026-12-29-404 item 3,
 * -407). BUILD's draft; DESIGN sets the layout and words after the sheet
 * check's three lines. No license is named as the one: an LPC sheet's parts
 * each carry their own.
 */
export const LPC_WORDS = {
  metaTitle: 'LPC Spritesheet to Godot 4: Free Converter | SpriteBrew',
  metaDescription: 'Drop an LPC character sheet and get Godot 4 files: the sheet, its SpriteFrames and a starter scene. Free, in your browser, nothing uploaded.',
  title: 'LPC sheet to Godot 4',
  intro: 'Drop a character sheet from the Liberated Pixel Cup generator and download Godot 4 files: the sheet, a SpriteFrames with every action and facing, and a starter scene. It all happens in your browser; nothing is uploaded.',
  drop: 'Drop an LPC sheet (PNG) here, with its credits file if you have it',
  choose: 'or choose files',
  reading: 'Reading the sheet...',
  notPng: 'This file is not a PNG. The page reads LPC sheets saved as PNG.',
  unreadable: 'This PNG could not be read.',
  noSheet: 'Add the sheet itself, a PNG, with the credits file.',
  oneSheet: 'This page reads one sheet at a time. Here is the first.',
  wrongSize: (w: number, h: number) =>
    `This picture is ${w} x ${h} px. The page reads LPC sheets 832 px wide and 1,344 px (21 rows) or 3,456 px (54 rows) tall.`,
  classic: (n: number) => `Classic LPC sheet, 21 rows: ${n} ${n === 1 ? 'animation' : 'animations'} found.`,
  full: (n: number) => `Full LPC sheet, 54 rows: ${n} ${n === 1 ? 'animation' : 'animations'} found.`,
  rowsBelow: 'The rows below row 54 (the larger weapon frames) are not read yet.',
  empty: (names: readonly string[]) => `Empty, so left out: ${names.join(', ')}.`,
  nothingDrawn: 'No row of this sheet has a frame drawn, so there is nothing to export.',
  creditsKept: (name: string) => `${name} goes into the download unchanged.`,
  action: 'Action',
  facing: 'Facing',
  play: 'Play',
  pause: 'Pause',
  previewLabel: (name: string) => `The animation ${name}`,
  download: 'Download for Godot 4 (.zip)',
  downloaded: (file: string) => `Downloaded ${file}.`,
  layoutHeading: 'How an LPC sheet is laid out',
  layoutIntro: 'Frames are 64 px, 13 to a row. Each action has a row for each way it faces: up, left, down, right.',
  layoutRows: (first: number, last: number) => (first === last ? `Row ${first}` : `Rows ${first} to ${last}`),
  layoutFrames: (n: number) => `${n} ${n === 1 ? 'frame' : 'frames'}`,
  notTheProject: 'SpriteBrew is not the LPC project and is not part of the Liberated Pixel Cup.',
  licenses: 'LPC art is not ours. Each part of a sheet has its own license, which you must follow: most ask you to credit the artists, and some ask that what you change is shared the same way.',
  keptAsIs: 'Your sheet goes into the download exactly as it came, so nothing in it is changed or removed.',
  keepCredits: 'Keep the credits file the LPC generator gave you with this sheet, and credit the artists as it says.',
  readmeFiles: 'In this folder:',
  readmeUse: 'In Godot 4, copy these files into your project, open the .tscn file, and pick an animation on the AnimatedSprite2D.',
} as const;
