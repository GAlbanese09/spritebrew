/**
 * The words of the LPC sheet to Godot 4 page: DESIGN's ticket,
 * design/tickets/lpc-to-godot.md (2458bf54), approved as written in HQ room
 * 2026-12-29-410. No license is named as the one: an LPC sheet's parts each
 * carry their own (HQ -407). The description is BUILD's, from the line
 * under the H1, kept within 155 characters.
 */
export const LPC_WORDS = {
  // Within 60, like every page (HQ 2026-12-30-004).
  metaTitle: 'LPC Spritesheet to Godot 4 Converter, Free | SpriteBrew',
  metaDescription: 'Drop a Universal LPC character sheet and get Godot 4 SpriteFrames, every action and direction named. In your browser: no sign-up, nothing uploaded.',
  title: 'LPC sprite sheet to Godot 4',
  intro: 'Drop a Universal LPC character sheet and get Godot 4 SpriteFrames, with every action and direction named. It runs in your browser: no sign-up, and your sheet is not uploaded.',

  drop: 'Drop an LPC sheet (PNG) here, or choose a file',
  dropUnder: 'Reads LPC sheets with 64 \u00d7 64 frames, 13 across: the classic 832 \u00d7 1344 and the full 832 \u00d7 3456 from the Universal LPC generator.',
  reading: 'Reading the sheet...',

  fullRows: 'Full sheet rows',
  directions: 'up \u00b7 left \u00b7 down \u00b7 right',
  layoutUnder: 'Each action has four rows, one per direction: up, left, down, right. Hurt and Climb have one.',

  sheetLine: (name: string, w: number, h: number, n: number) => `${name} \u00b7 ${w} \u00d7 ${h} \u00b7 ${n} ${n === 1 ? 'action' : 'actions'} found`,
  sheetLabel: 'Your sheet',
  actionsLabel: 'Actions',
  facingLabel: 'Direction',
  facings: { up: 'Up', left: 'Left', down: 'Down', right: 'Right' } as Record<string, string>,
  idleFromWalk: "Idle uses Walk's standing frame. Walk plays the other eight.",
  // A full sheet's Walk (HQ 2026-12-30-004).
  walkNoStanding: 'Walk leaves out its standing frame, as the LPC generator does.',
  previewLabel: (name: string) => `The animation ${name}, playing`,
  play: 'Play',
  pause: 'Pause',
  speed: (n: number) => `Speed: ${n} ${n === 1 ? 'frame' : 'frames'} a second`,
  speedLabel: 'Frames a second',
  loop: 'Loop',
  leftOutRows: (label: string) => `Left out ${label}: its rows are empty.`,
  leftOutRow: (label: string) => `Left out ${label}: its row is empty.`,
  // A classic sheet's Idle where Walk's standing frame is clear (DESIGN's note, HQ 2026-12-30-014).
  idleClear: (facing: string) => `Left out Idle ${facing}: Walk's standing frame there is clear.`,
  idleClearAll: "Left out Idle: Walk's standing frames are clear.",
  name: 'Name',

  download: 'Download for Godot 4 (.zip)',
  downloaded: (file: string) => `Downloaded ${file}.`,
  files: (name: string) => [
    `${name}.png: your sheet, byte for byte`,
    `${name}.tres: SpriteFrames, one animation per action and direction, such as walk_down (hurt and climb have one facing, so no direction in the name)`,
    `${name}.tscn: an AnimatedSprite2D that plays it. Open it in Godot 4 and press play.`,
  ],
  creditsFileLine: 'CREDITS.txt or credits.csv, if you add one above',
  // The README's own lines: read in the zip, "below" and "here" point at nothing (AUDIT LPC-L4).
  readmeNoCredits: "Your sheet's credits file (CREDITS.txt or credits.csv) is not in this zip: keep it with these files and ship it with your game.",
  readmeCredit:
    'SpriteBrew is not part of the LPC project. LPC art comes under its own licenses, which differ from part to part, and you must follow them: they ask you to credit the artists, and some ask you to share changes under the same license. Keep the credits file that came with your sheet and ship it with your game.',
  creditsFileAdded: (file: string) => `${file}: your credits file, unchanged`,

  credit:
    'SpriteBrew is not part of the LPC project. LPC art comes under its own licenses, which differ from part to part, and you must follow them: they ask you to credit the artists, and some ask you to share changes under the same license. Keep the credits file that came with your sheet; add it here and it goes in the zip.',
  notLegalAdvice: 'Not legal advice.',
  creditsDrop: 'Add credits file (optional)',
  creditsKept: (file: string) => `${file} goes in the zip unchanged.`,
  // A credits file goes with one sheet (REV-LPC-L1, HQ 2026-12-30-035).
  creditsCleared: (file: string) => `${file} came with the last sheet, so it is not in this zip. Add this sheet's own credits file.`,
  creditsRemove: 'Remove',
  creditsRemoveLabel: (file: string) => `Remove ${file}`,
  creditsRemoved: (file: string) => `${file} is out of the zip.`,

  oneSheet: 'This page reads one sheet at a time. Here is the first.',
  notPng: 'This page reads PNG sheets only.',
  wrongSize: (w: number, h: number) => `This sheet is ${w} \u00d7 ${h}. This page reads LPC sheets of 832 \u00d7 1344 or 832 \u00d7 3456.`,
  rowsBelow: 'This sheet has rows past the full layout, such as large weapon frames. This page reads the first 54 rows; the rest were left out.',
  nothingDrawn: 'No art was found in this sheet.',
  unreadable: 'This file could not be read as a PNG.',

  answers: [
    { q: 'Does it upload my sheet?', a: 'No. Everything happens in your browser, and the sheet never leaves your device.' },
    { q: 'Which Godot version?', a: 'Godot 4. The .tres and .tscn are Godot 4 files.' },
    {
      q: 'What about credits?',
      a: 'SpriteBrew is not the LPC project. LPC art has its own licenses, different for different parts, and they ask you to credit the artists. Keep the credits file that came with your sheet and ship it with your game; this page puts it in the zip if you add it.',
    },
    { q: 'Can I make my own sprites in this layout?', a: 'SpriteBrew makes and edits pixel art sprites, and its Export has the same Godot files.', href: '/' },
  ] as readonly { q: string; a: string; href?: string }[],

  // Export's Godot note (the ticket's URL section; HQ -410).
  exportLink: 'Have an LPC sheet? Turn it into Godot files',
} as const;
