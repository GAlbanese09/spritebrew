/**
 * SpriteBrew's release notes, newest first: one source for the What's New
 * pop-up (src/components/layout/WhatsNew.tsx) and the /updates page.
 *
 * To ship a release: add it at the top with the next version. CURRENT_VERSION
 * follows from the first entry. Release labels read "DATE: TITLE" (no dashes).
 */

export interface ChangelogEntry {
  emoji: string;
  title: string;
  description: string;
  /** Words of the description shown as links: each label, as a whole word
   *  with its case, becomes a link to its path where it first appears. */
  links?: Array<{ label: string; href: string }>;
}

/** An entry's description in pieces, with the linked words carrying their
 *  path; joined, the pieces read as the description. */
export function entrySegments(entry: ChangelogEntry): Array<{ text: string; href?: string }> {
  const text = entry.description;
  // Each label is found as written, with no pattern built from it and no
  // lookbehind (AUDIT terms-no-training-1 r1 L3, L4): a match counts only
  // where the characters either side, in the whole description, are not a
  // letter, a digit or an underscore, and where it overlaps no earlier link.
  const taken: Array<{ start: number; end: number; href: string }> = [];
  for (const link of entry.links ?? []) {
    if (!link.label) continue;
    for (let at = text.indexOf(link.label); at !== -1; at = text.indexOf(link.label, at + 1)) {
      const end = at + link.label.length;
      if (WORD_BEFORE.test(text.slice(0, at)) || WORD_AFTER.test(text.slice(end))) continue;
      if (taken.some((t) => at < t.end && end > t.start)) continue;
      taken.push({ start: at, end, href: link.href });
      break;
    }
  }
  taken.sort((a, b) => a.start - b.start);
  const parts: Array<{ text: string; href?: string }> = [];
  let from = 0;
  for (const t of taken) {
    if (t.start > from) parts.push({ text: text.slice(from, t.start) });
    parts.push({ text: text.slice(t.start, t.end), href: t.href });
    from = t.end;
  }
  if (from < text.length || parts.length === 0) parts.push({ text: text.slice(from) });
  return parts;
}

const WORD_BEFORE = /[\p{L}\p{N}_]$/u;
const WORD_AFTER = /^[\p{L}\p{N}_]/u;

/** The entry's pieces, or its plain words if they cannot be made: a fault
 *  here must never take down the pop-up, which loads on every page. */
export function entryPieces(entry: ChangelogEntry): Array<{ text: string; href?: string }> {
  try {
    return entrySegments(entry);
  } catch {
    return [{ text: entry.description }];
  }
}

export interface Release {
  /** Dotted numbers, unique, strictly decreasing down the list. */
  version: string;
  /** As shown: "OCT 21, 2026", "May 2026" or "Earlier". */
  date: string;
  title: string;
  entries: ChangelogEntry[];
}

export const RELEASES: Release[] = [
  {
    // Ships 6 and 7 together (DESIGN design/ship7-george-reads.md section 3,
    // 4ed75b93; HQ 2027-01-01-005, -010, -018). The date is the day ship 7 goes live,
    // a real day, since the AI mark reads the version from it: BUILD's push
    // line writes the day HQ sets, in this line only.
    version: '0.9.0',
    date: 'JAN 2, 2027',
    title: 'LPC, LOOK CHECKS AND ONE CLEAN',
    entries: [
      {
        emoji: '\u{1F501}',
        title: 'LPC sheets to Godot 4',
        description:
          'A new free page, LPC sprite sheet to Godot 4, turns a Universal LPC character sheet into Godot 4 files in your browser: no sign-up, and your sheet is not uploaded. You get SpriteFrames with every action and direction named, such as walk_down, and a scene that plays it. Add the sheet\'s credits file and it goes in the zip. SpriteBrew is not part of the LPC project, and LPC art comes under its own licenses, which you must follow.',
        links: [{ label: 'LPC sprite sheet to Godot 4', href: '/lpc-to-godot' }],
      },
      {
        emoji: '\u{1F50D}',
        title: 'Look checks on new animations',
        description:
          'When Animate makes an animation, its card now also looks for one frame that stands apart: a frame missing a color the others have, such as a glove, a frame with a color they lack, one that bobs or slides in a loop meant to stay in place, or one that matches neither neighbor. It names the frame and says "may". Each line has its own Not a problem.',
      },
      {
        emoji: '\u{1F9F9}',
        title: 'One Clean',
        description:
          'Clean leftover background now removes old background, pink or white, and marks with a dashed outline what may be part of your art; "Clean the marked pixels too" takes those as well. Capes and outlines drawn in magenta or violet are kept. It replaces the White edge tool, and the card\'s Clean gives the same answer, with See it in the editor to show what it left.',
      },
      {
        emoji: '\u{1F440}',
        title: 'A line when a sprite opens',
        description:
          'When an AI-made sprite opens in the editor with bits of old background left, a line says which frames, with Clean, Show where and Not a problem. It comes back each time the sprite opens until you answer it.',
        links: [{ label: 'editor', href: '/editor' }],
      },
      {
        emoji: '\u{1F58C}\u{FE0F}',
        title: 'Image colors from every frame',
        description:
          'Image colors, the palette the editor takes from your picture, now reads every frame, so a color that lives in one frame still gets its place.',
      },
      {
        emoji: '\u{1F5BC}\u{FE0F}',
        title: 'The whole picture in view',
        description:
          'The editor\'s view now ends above the frame strip, so the bottom of your sprite no longer hides under it, zoomed in or not.',
        links: [{ label: 'editor', href: '/editor' }],
      },
    ],
  },
  {
    // Ships 3, 4 and 5 together (DESIGN design/updates-0.8.0.md draft 2,
    // 662b477b; HQ 2026-12-29-384, -388, -391). The date is the day ship 5
    // went live, a real day, since the AI mark reads the version from it
    // (HQ -391; set to that day by HQ 2027-01-01-005).
    version: '0.8.0',
    date: 'JAN 1, 2027',
    title: 'VARIANTS, PACKS AND LIGHTING',
    entries: [
      {
        emoji: '\u{1F9ED}',
        title: 'A tidier editor, and Help',
        description:
          'The editor\'s side panel is now in sections: Draw, Layers, Fix and check, Colors and palettes, Recolor and Image. A new Help page answers common questions; find it in the sidebar, the footer and under the editor\'s ? button.',
        links: [
          { label: 'editor', href: '/editor' },
          { label: 'Help page', href: '/help' },
        ],
      },
      {
        emoji: '\u{1F3A8}',
        title: 'Make variants',
        description:
          'Recolor a sprite into up to three variants, say a slime in green, red and purple, playing side by side. It turns the colors in your project palette\'s ramps and leaves your sheet as it was. Art with many near colors recolors badly until it is snapped to your palette.',
      },
      {
        emoji: '\u{1F308}',
        title: 'Suggest ramps',
        description:
          'In Show as ramps, Suggest ramps sorts the colors not yet in a ramp into new ramps, dark to light. It sorts by color, not by what a color is for, so a skin and a wood of the same hue can land together; move any color after. One Undo puts them all back.',
      },
      {
        emoji: '\u{1F4A5}',
        title: 'Destroy animations play',
        description:
          'Destroy animations, the ones that end in crumbs on the floor, now play in your Gallery instead of standing still.',
        links: [{ label: 'Gallery', href: '/gallery' }],
      },
      {
        emoji: '\u{1F3F7}\u{FE0F}',
        title: 'A hidden AI mark in your downloads',
        description:
          'PNGs and GIFs with AI-made pixels now carry a short hidden mark: made with AI in SpriteBrew, when, and a random file id, never your name or your words. Sprites you start blank or bring in get none, unless the file already carries ours. Game engines can drop it. Check any file on Check a file\'s AI mark.',
        links: [{ label: 'Check a file\'s AI mark', href: '/ai-mark' }],
      },
      {
        emoji: '\u{1F4E6}',
        title: 'Asset packs',
        description:
          'Choose sprites in your Gallery and make an asset pack: a zip with the sprites, a cover sized for itch.io, a license and a short note on how they were made, plus page text to copy for your store page. Pick one of three licenses in plain words. Each says the sprites may not be used to train AI.',
        links: [{ label: 'Gallery', href: '/gallery' }],
      },
      {
        emoji: '\u{1F4A1}',
        title: 'Normal maps for 2D lighting',
        description:
          'On Export, turn on "Add a normal map for 2D lighting" and Godot and Unity can light your sprite from any side. The map is worked out from your sprite\'s shape, not drawn, so every part lights as if it were rounded. A lit preview lets you move the light before you download, and the Godot starter scene comes set up for light.',
        links: [{ label: 'Export', href: '/export' }],
      },
      {
        emoji: '\u{1F39B}\u{FE0F}',
        title: 'Variants in Godot',
        description:
          'With variants made, Export for Godot 4 can add them as a palette swap: one sheet, a palette with a row per variant, and a shader. Change palette_row on the starter scene to recolor in the game; 0 is the original. Godot 4 only.',
      },
    ],
  },
  {
    // The Privacy Policy corrected (support/drafts/privacy-rd-training-fix.md,
    // SUP draft 3, 4b21c221; HQ 2026-12-29-089, -094) and the Gallery's loops
    // (HQ 2026-12-29-107: its own entry, with HQ's words; -302: a sheet whose
    // frames cannot be told stands still, and the line says so). The Gallery fix
    // ships first, so this line is never up before it.
    version: '0.7.1',
    date: 'DEC 29, 2026',
    title: 'PRIVACY AND GALLERY',
    entries: [
      {
        emoji: '\u{1F4DC}',
        title: 'Privacy Policy corrected',
        description:
          'Our Privacy Policy said the service that makes our art does not train AI on your prompts or uploaded images. Its terms, as updated on December 22, 2026, say otherwise: it may train its models on prompts and uploads that are anonymized and cannot identify a person, as well as on the art it makes, and its license to them is lasting. Our Privacy Policy now says so. SpriteBrew itself still does not train AI on anything you make or upload.',
        links: [{ label: 'Privacy Policy', href: '/privacy' }],
      },
      {
        emoji: '\u{1F39E}\u{FE0F}',
        title: 'Gallery animations fixed',
        description:
          'Animations in your Gallery no longer jump between pieces of the picture, at any size. If we can\'t tell where the frames are, the card shows the whole sheet, and the Slicer asks you for the size.',
        links: [{ label: 'Gallery', href: '/gallery' }],
      },
    ],
  },
  {
    // Layers, the project palette, Aseprite files and the Godot starter scene
    // (words DESIGN 2026-12-22-185; HQ 2026-12-22-186: "bottom center" in
    // entry 5; HQ -199: entry 6's color-pick sentence). Entry 6's last two
    // sentences are #145 and #147's, then #146's.
    version: '0.7.0',
    date: 'DEC 23, 2026',
    title: 'LAYERS, PALETTES AND ASEPRITE',
    entries: [
      {
        emoji: '📑',
        title: 'Layers in the editor',
        description:
          'The editor has layers: add, hide, lock, reorder and rename them, and draw on one at a time. A generated sprite opens on its own Generated layer with an empty Art layer above it, so your edits can stay apart. Reference layers show a picture at half strength to draw over, and are never saved or exported.',
        links: [{ label: 'editor', href: '/editor' }],
      },
      {
        emoji: '🗡️',
        title: 'Equipment layers',
        description:
          'Draw a hat or a sword once on an equipment layer and it shows on every frame. Nudge it a pixel on any frame to follow the motion. Duplicate layer and Merge down are in the Layers group too.',
      },
      {
        emoji: '📥',
        title: 'Open Aseprite files',
        description:
          'Upload & Slice opens .aseprite and .ase files up to 50 MB. Each tag becomes an animation, and every frame keeps its own timing. Layers are flattened into one image, a notice says what changed, and your file is unchanged.',
        links: [{ label: 'Upload & Slice', href: '/upload' }],
      },
      {
        emoji: '🎨',
        title: 'A palette for your project',
        description:
          "Choose a project palette in the editor's Palette panel, or import one from a .gpl file (GIMP, Aseprite, Krita) or a .hex file. Exports can then be indexed in your palette's order, safe for palette-swap shaders, and can include the palette as .hex, .gpl and a PNG strip.",
        links: [{ label: 'Palette panel', href: '/editor' }],
      },
      {
        emoji: '🎮',
        title: 'A Godot starter scene',
        description:
          'The Godot download now holds a starter scene: an AnimatedSprite2D with crisp pixels and its origin at the bottom center, playing your first animation. Animation names come in snake_case (walk, attack_ne) unless you keep them as typed.',
      },
      {
        emoji: '🔧',
        title: 'Also fixed',
        description:
          "Each editor tool now shows how it works where you use it. Picking a color keeps the tool you had, and the eyedropper hands it back. Magic fix's bar floats over the canvas. Replace and Remap colors say when the colors you see are on another layer. The Godot download's note now gives the full path to the setting for crisp pixels.",
      },
    ],
  },
  {
    // The Terms change: no AI training on generated art, as the generating
    // service's terms require (specs/terms-no-training.md; words DESIGN
    // 2026-12-12-011, without the service's name since DESIGN 2026-12-13-021).
    version: '0.6.6',
    date: 'DEC 13, 2026',
    title: 'TERMS AND PRIVACY',
    entries: [
      {
        emoji: '\u{1F4DC}',
        title: 'Terms and Privacy updated',
        description:
          "You still own what you make, but art made with SpriteBrew may not be used to train AI without written permission from the service that generates it. Our Privacy Policy now says what that service may do with the art, and the Terms name more of what is not allowed.",
        links: [
          { label: 'Privacy Policy', href: '/privacy' },
          { label: 'Terms', href: '/terms' },
        ],
      },
    ],
  },
  {
    // Generate's three tabs by their names on the page (the external audit's
    // SB-21; words DESIGN 2026-11-25-117).
    version: '0.6.5',
    date: 'NOV 25, 2026',
    title: 'THREE WAYS TO MAKE A SPRITE',
    entries: [
      {
        emoji: '🧍',
        title: 'Create Sprite makes a still',
        description: 'A character, item or icon from a description, standing still. Try: a knight in silver armor with a red cape.',
      },
      {
        emoji: '🏃',
        title: 'Animate from Text makes it move',
        description: 'Describe a character and pick an animation: you get a moving sprite sheet, with no picture needed. Try: a knight swinging a sword overhead.',
      },
      {
        emoji: '🎨',
        title: 'Animate My Character moves your own art',
        description: 'Bring your own pixel character and pick an action such as walk or idle. Try it with a sprite you made in Create Sprite.',
      },
      {
        emoji: '🗂️',
        title: 'Animated in the Gallery',
        description: 'Animate from Text results, and older Creates made with an animation style, now show under Animated in the Gallery. Clear Animated deletes them with the rest, and its question says how many.',
      },
      {
        emoji: '🔧',
        title: 'Also fixed',
        description: "A sheet with 1 px gaps now slices into its frames, ping-pong plays both ways, and RPG Maker's preview matches its download.",
      },
    ],
  },
  {
    version: '0.6.4',
    date: 'OCT 27, 2026',
    title: 'ANIMATION PRICES',
    entries: [
      {
        emoji: '🪙',
        title: 'Two animation styles now cost 50 tokens',
        description:
          'Custom Animation and 8-Direction Rotation on the Create tab now cost 50 tokens, the same as Custom Action and Subtle Motion on the Animate tab, because they cost us more to make than their old price of 25. Every other price is the same. If a page you opened before the change still shows 25, Generate asks you to refresh first and takes no tokens.',
      },
    ],
  },
  {
    version: '0.6.3',
    date: 'OCT 24, 2026',
    title: 'SMARTER UPLOADS',
    entries: [
      {
        emoji: '🔍',
        title: 'Better guesses for big frames',
        description:
          'When you upload a sheet with large frames, such as four 256 px characters on a 512 px sheet, the Resize screen now reads the pixels to find the grid. It works best on transparent backgrounds. Check the rows and columns it picks, and change them if they are off.',
      },
      {
        emoji: '📜',
        title: 'Every update in one place',
        description:
          'Click the version number at the bottom of the sidebar to see every SpriteBrew update, newest first. The What\'s New window now shows only what is new since you last closed it.',
      },
    ],
  },
  {
    version: '0.6.2',
    date: 'OCT 21, 2026',
    title: 'EASIER ANIMATIONS',
    entries: [
      {
        emoji: '🧩',
        title: 'Drag frames to make animations',
        description:
          'In Sheet Tools, drag a frame onto the Animations panel to start a new animation, and drop more frames to add them. "Use all frames" makes one from the whole sheet in a click, and you can rename an animation and set its type right on its card.',
      },
      {
        emoji: '🎯',
        title: 'Your prepared character stays put',
        description:
          'On the Animate tab, changing the resolution no longer throws away a character you prepared or touched up by hand. Switch back and it is still there, or click "Prepare at" to make a fresh version at the new size. Pixel edits also survive padding changes now.',
      },
    ],
  },
  {
    version: '0.6.1',
    date: 'OCT 4, 2026',
    title: 'PRIVACY POLICY UPDATED',
    entries: [
      {
        emoji: '🔒',
        title: 'Privacy policy updated',
        description:
          'We rewrote our privacy policy to match how SpriteBrew handles your data today, including payments, your saved generations and what you can delete. You can read it on the Privacy page.',
      },
    ],
  },
  {
    version: '0.6.0',
    date: 'JUN 18, 2026',
    title: 'MOBILE EDITING AND EDIT RECOVERY',
    entries: [
      {
        emoji: '📱',
        title: 'Edit on your phone',
        description:
          'The pixel editor now works with touch. Draw with your finger, pinch to zoom and pan, and the layout adapts to phone screens, so you no longer need a desktop to edit sprites.',
      },
      {
        emoji: '🔄',
        title: 'Edit recovery',
        description:
          'Close or refresh the editor by accident? We will now offer to bring your last in-progress sprite back, so you can pick up where you left off.',
      },
    ],
  },
  {
    version: '0.5.13',
    date: 'JUN 2, 2026',
    title: 'ANIMATE & PREVIEW POLISH',
    entries: [
      {
        emoji: '🎨',
        title: 'Smarter defaults and a cleaner result preview',
        description:
          'Two improvements: new animations now default to a magenta background fill, which keeps your character cleaner when the background is removed. And the result preview now picks the right zoom automatically based on the image size, so your sprite fits the view and stays centered instead of getting cut off or shrunk.',
      },
    ],
  },
  {
    version: '0.5.12',
    date: 'MAY 31, 2026',
    title: 'SAVE YOUR ANIMATION PRESETS',
    entries: [
      {
        emoji: '⭐',
        title: 'Save and reuse your animation settings',
        description:
          'You can now save your animation settings as named templates and load them with one click. Set up your favorite frame count, action, background, and resolution once, save it as a preset, and reuse it on any character. Find it in the Animate tab above the action picker.',
      },
    ],
  },
  {
    version: '0.5.11',
    date: 'MAY 31, 2026',
    title: 'ANIMATE SETTINGS REMEMBERED',
    entries: [
      {
        emoji: '💾',
        title: 'Your animation settings now stick around',
        description:
          'The Animate form now remembers your settings. Frame count, animation action, background color, resolution, and the rest stay put if you refresh the page or switch tabs, so you no longer lose your setup partway through. Your last-used settings are waiting for you next time too.',
      },
    ],
  },
  {
    version: '0.5.10',
    date: 'MAY 30, 2026',
    title: 'SMOOTHER PIXEL EDITOR',
    entries: [
      {
        emoji: '🖌️',
        title: 'Faster, smoother brush on large canvases',
        description:
          'The pixel editor brush is now much smoother on larger canvases. Strokes keep up with fast movements without gaps, and the canvas no longer stutters while you draw at higher zoom levels. Editing at 128x128 and above feels the way it should.',
      },
    ],
  },
  {
    version: '0.5.9',
    date: 'MAY 30, 2026',
    title: 'EDITOR ROUND-TRIP COMPLETE',
    entries: [
      {
        emoji: '🔄',
        title: 'Send your edited sprite straight to the Animator',
        description:
          'Added a "Send to Animator" button inside the Pixel Editor. Now you can take a fresh generation, clean it up in the editor (removing unwanted details or fixing pixels), then send it straight into the Animate flow without downloading and re-uploading. Closes the full round-trip: generate, edit, animate. Your edited sprite is preserved exactly as you made it: background removal is skipped by default since you just spent time editing.',
      },
    ],
  },
  {
    version: '0.5.8',
    date: 'MAY 28, 2026',
    title: 'SEND TO ANIMATOR + BG CONTROL',
    entries: [
      {
        emoji: '🎬',
        title: 'Send your generated sprites straight to the Animator',
        description:
          "Added a \"Send to Animator\" button on every Create-mode generation result. Click it to drop your sprite straight into the Animate flow with no download-and-reupload step. Now you can also choose whether to keep your sprite's background: your \"Remove background\" choice from the result carries through to AutoPrep, and there is a new \"Skip background removal\" toggle for when you want to keep the original background completely intact.",
      },
    ],
  },
  {
    version: '0.5.7',
    date: 'MAY 27, 2026',
    title: 'SEND TO EDITOR',
    entries: [
      {
        emoji: '🖌️',
        title: 'Send your generated sprites straight to the Pixel Editor',
        description:
          "Added a new 'Send to Editor' button on every generation result. Click it to open your sprite in the Pixel Editor for pixel-level refinements, perfect for cleaning up small details the AI got slightly wrong. Honors the 'Remove background' toggle so you get the variant you saw on the result.",
      },
    ],
  },
  {
    version: '0.5.6',
    date: 'MAY 22, 2026',
    title: 'GALLERY GOES SERVER-SIDE',
    entries: [
      {
        emoji: '🌐',
        title: 'Your gallery now syncs across devices',
        description:
          'Sign in on any browser or device and your generations are there. No more losing work when you clear your browser cache.',
      },
    ],
  },
  {
    version: '0.5.5',
    date: 'MAY 21, 2026',
    title: 'EDITOR HAS A HOME',
    entries: [
      {
        emoji: '🎨',
        title: 'Pixel Editor now has its own tab',
        description:
          'Find it as "Edit" in the sidebar. Start a blank canvas at any size or upload an image to edit pixel by pixel. No more digging through Generate → Animate → upload to find the editor.',
      },
      {
        emoji: '🧩',
        title: 'Editor toolbar layout fixed',
        description:
          'The color palette no longer clips at the right edge. Cleaner editor surface across the board.',
      },
    ],
  },
  {
    version: '0.5.4',
    date: 'MAY 20, 2026',
    title: 'SLICER QUICK EXPORT',
    entries: [
      {
        emoji: '📦',
        title: 'Quick download all sliced frames',
        description:
          'After slicing your sprite sheet on the Upload & Slice page, you can now download every frame as a separate transparent PNG with a single click. Look for "Download all frames (PNG ZIP)" right next to "Continue to Preview."',
      },
    ],
  },
  {
    version: '0.5.3',
    date: 'MAY 19, 2026',
    title: 'EDITOR FOUNDATION',
    entries: [
      {
        emoji: '💾',
        title: 'Your edits are safe now',
        description:
          'Clicking outside the editor or pressing Esc with unsaved work now asks before discarding. Auto-save coming next.',
      },
      {
        emoji: '🖌️',
        title: 'Brush sizes',
        description:
          'Pencil and eraser now support sizes 1, 2, 4, 8, and 16 pixels. Use [ and ] keys to cycle.',
      },
      {
        emoji: '⚡',
        title: 'Editor under the hood',
        description:
          'Big architectural upgrade: the editor is now built on a foundation that will support animation preview, palette swap, and onion skinning in upcoming releases.',
      },
    ],
  },
  {
    version: '0.5.2',
    date: 'MAY 12, 2026',
    title: 'STYLE PREVIEW UPGRADE',
    entries: [
      {
        emoji: '🎨',
        title: 'See examples for every style',
        description:
          'Tap the ⤢ icon on any style card to open a carousel showing what each style actually produces. 15 of 21 styles now have curated examples, animation previews coming in a future release.',
      },
      {
        emoji: '🌅',
        title: 'Background toggle on the generate bar',
        description:
          "The 'Remove background' control is now always visible on the sticky generate bar, no more hunting through the form. Default is on for character styles, off for tiles. Toggle off to keep environmental detail in your generation.",
      },
      {
        emoji: '📐',
        title: 'Larger downloads coming soon',
        description:
          "All generations output at 256×256 native pixel grid, the right size for sprite sheets and pixel-perfect game engines. Some example images may display at larger sizes; a 'Download at 2× / 4×' option for upscaled PNG output is coming in a future release.",
      },
    ],
  },
  {
    version: '0.5.1',
    date: 'MAY 10, 2026',
    title: 'UX POLISH',
    entries: [
      {
        emoji: '🎯',
        title: 'Always-visible Generate button',
        description:
          'The Generate button now stays pinned at the bottom of the screen while you scroll through styles or settings. No more scrolling back up after picking your style.',
      },
      {
        emoji: '📁',
        title: 'Collapsible style picker',
        description:
          'Each style category (Characters, Items, Tiles, UI, Animations) now collapses with a single click. Focus on the kind of sprite you want without wading through every option.',
      },
      {
        emoji: '📱',
        title: 'Mobile polish',
        description:
          'Better layouts, bigger tap targets, and a cleaner Generate bar that stacks gracefully on phones and tablets.',
      },
    ],
  },
  {
    version: '0.5.0',
    date: 'May 10, 2026',
    title: 'Reliability',
    entries: [
      {
        emoji: '🛡️',
        title: 'More reliable generations',
        description:
          "We've made big improvements behind the scenes so generations finish smoothly even when they take a while. If anything ever goes wrong, your tokens are refunded automatically.",
      },
    ],
  },
  {
    version: '0.4.0',
    date: 'May 2026',
    title: 'Daily Brew & Pixel Polish',
    entries: [
      {
        emoji: '🔥',
        title: 'Daily Login Rewards',
        description:
          'Earn +3 tokens every day you generate. Streak builds with each consecutive day.',
      },
      {
        emoji: '⭐',
        title: '7-Day Streak Bonus',
        description:
          'Hit a 7-day streak and earn +6 tokens instead of +3. Miss a day and the streak resets.',
      },
      {
        emoji: '📬',
        title: 'Newsletter Signup Bonus',
        description:
          'Subscribe to product updates from inside the app and earn +5 tokens. One-time, your account email only.',
      },
      {
        emoji: '🖼️',
        title: 'Reference Images on Pro Styles',
        description:
          'Attach up to 9 images to guide the style, palette, and design feel of your generation. Pro tier only.',
      },
      {
        emoji: '↔️',
        title: 'Sprite-Flip Toggle',
        description:
          'Demo Area now lets you flip your sprite’s natural facing, fixes moonwalk on left-facing sheets.',
      },
      {
        emoji: '🔍',
        title: 'Pixel-Perfect Demo Area',
        description:
          'Integer-scale rendering (1×/2×/4×/8×) with drop shadows. Crisp pixels at every zoom level.',
      },
      {
        emoji: '🎬',
        title: 'Showcase Mode',
        description:
          'Press F in the Demo Area for distraction-free fullscreen preview. Esc or F to exit.',
      },
    ],
  },
  {
    version: '0.3.0',
    date: 'Earlier',
    title: 'Token Economy & Foundations',
    entries: [
      {
        emoji: '🪙',
        title: 'Token Economy',
        description:
          'Replaced daily limits with tokens. Signup bonus, token packs from $4.99, and tokens that never expire.',
      },
      {
        emoji: '💳',
        title: 'Buy Token Packs',
        description:
          'Purchase tokens via Stripe. Four packs available: Starter, Creator, Studio, and Pro.',
      },
      {
        emoji: '📜',
        title: 'Refund Policy',
        description:
          'Refund policy now live. 14-day refund on unused token packs. See /refund-policy for full terms.',
      },
      {
        emoji: '✨',
        title: 'Animate My Character',
        description:
          'Upload your pixel art and generate walk, idle, and attack animations from it.',
      },
      {
        emoji: '🔍',
        title: 'Auto-Detect Sprites',
        description:
          'Find individual sprites in any layout, no grid required. Uses contour detection.',
      },
      {
        emoji: '🪄',
        title: 'Auto-Prep Character',
        description:
          'Drop any image: SpriteBrew finds, crops, removes background, and resizes your character automatically.',
      },
      {
        emoji: '🔐',
        title: 'Sign In to Generate',
        description:
          'Free account required for AI features. Upload, slice, preview, and export stay free.',
      },
      {
        emoji: '🖼️',
        title: 'Generation Gallery',
        description:
          'Browse past generations. Filter, download, or send to slicer.',
      },
      {
        emoji: '📐',
        title: 'Smart Image Resizer',
        description:
          'Choose target frame size: SpriteBrew calculates sheet dimensions automatically.',
      },
      {
        emoji: '🖌️',
        title: 'Pixel Editor',
        description:
          'Click any frame to edit. Pencil, eraser, eyedropper, undo/redo.',
      },
      {
        emoji: '🎯',
        title: 'Background Removal',
        description:
          'Remove solid backgrounds from generated animations automatically.',
      },
    ],
  },
];

export const CURRENT_VERSION = RELEASES[0].version;

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/** The newest release that names a day ("DEC 13, 2026"), as "2026-12-13":
 *  the sitemap's date for every page (HQ 2026-12-14-016 ruling 3). Releases
 *  dated only by month ("May 2026") or "Earlier" are passed over; with none
 *  dated, undefined. */
export function latestReleaseDay(releases: ReadonlyArray<Pick<Release, 'date'>> = RELEASES): string | undefined {
  for (const { date } of releases) {
    const m = /^([A-Za-z]{3}) (\d{1,2}), (\d{4})$/.exec(date);
    const month = m ? MONTHS.indexOf(m[1].toUpperCase()) : -1;
    if (m && month >= 0) return `${m[3]}-${String(month + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  }
  return undefined;
}

/** "DATE: TITLE", as the pop-up and the page show it (both upper-case it). */
export function releaseLabel(release: Release): string {
  return `${release.date}: ${release.title}`;
}

/** The numbers of a dotted version, or null if it is not one. */
export function parseVersion(value: string | null | undefined): number[] | null {
  if (typeof value !== 'string' || !/^\d+(\.\d+)*$/.test(value.trim())) return null;
  return value.trim().split('.').map(Number);
}

/** Negative if a is older than b, 0 if equal, positive if newer (missing parts count as 0). */
export function compareVersions(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/**
 * The releases a returning visitor has not seen: every release newer than the
 * version stored at their last visit. A stored value that is not a version
 * gets the newest release alone; one at or past CURRENT_VERSION gets none.
 */
export function releasesSince(seen: string | null | undefined): Release[] {
  const seenVersion = parseVersion(seen);
  if (!seenVersion) return RELEASES.slice(0, 1);
  return RELEASES.filter((r) => {
    const v = parseVersion(r.version);
    return v !== null && compareVersions(v, seenVersion) > 0;
  });
}
