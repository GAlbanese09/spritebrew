/**
 * The Aseprite reader's error codes and DESIGN's words for them, on their
 * own so a page can show the words without loading the reader (AUDIT
 * 2026-12-21-010, L4). The reader re-exports both.
 */

export type AseErrorCode =
  | 'not-aseprite' | 'too-big' | 'truncated' | 'bad-depth' | 'too-many-frames' | 'too-large-canvas'
  | 'too-many-chunks' | 'too-many-layers' | 'bad-chunk' | 'bad-cel' | 'too-much-data' | 'too-complex' | 'tilemap' | 'no-inflate';

/** DESIGN's words (2026-12-20-128); George approves them at S2's go report. */
export const ASE_ERROR_WORDS: Record<AseErrorCode, string> = {
  'not-aseprite': 'This is not an Aseprite file (.aseprite or .ase).',
  'too-big': 'This file is over 50 MB, the largest Aseprite file SpriteBrew can open.',
  truncated: 'This file ends too early. It may not have finished saving or downloading.',
  'bad-depth': 'This file uses a color mode SpriteBrew cannot read, so it cannot be opened.',
  'too-many-frames': 'This file has more than 256 frames. Files up to 256 frames can be opened.',
  'too-large-canvas': 'This sprite is larger than 1024 by 1024 pixels, or has no size. Sprites up to 1024 by 1024 can be opened.',
  'too-many-chunks': 'This file has far more parts than a sprite this size needs. It may be damaged, so it was not opened.',
  'too-many-layers': 'This file has more than 256 layers. Files up to 256 layers can be opened.',
  'bad-chunk': 'Part of this file is damaged, so it cannot be opened. Re-saving it in Aseprite may fix it.',
  'bad-cel': 'One of the images in this file is damaged, so it cannot be opened. Re-saving it in Aseprite may fix it.',
  'too-much-data': 'The images in this file are too large to open together.',
  'too-complex': 'This file is too much to draw here: too many layers, tags or large images across its frames.',
  tilemap: 'This file uses tilemap layers, which cannot be opened yet. Convert them to normal layers in Aseprite, then try again.',
  'no-inflate': 'This browser cannot unpack Aseprite images. Try a current version of Chrome, Edge, Firefox or Safari.',
};
