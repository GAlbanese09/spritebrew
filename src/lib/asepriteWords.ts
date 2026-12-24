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

/** Layers L4, the editor opening and saving .aseprite with layers: DESIGN's
 *  words (specs/layers-l3-l4-words.md part 2, draft 3, b9d54377). */
/** Where a file's User Data notes sit (Layers L4, DESIGN 2026-12-24-027). */
export type AseNoteKind = 'layers' | 'cels' | 'tags' | 'sprite';
/** The kinds, in the order the download's list names them. */
export const NOTE_KINDS: readonly AseNoteKind[] = ['layers', 'cels', 'tags', 'sprite'];

/** "a", "a and b", "a, b and c". */
function andList(items: readonly string[]): string {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

export const ASE_LAYERS_WORDS = {
  opened: (name: string, layers: number) => `Opened ${name} with ${layers} ${layers === 1 ? 'layer' : 'layers'}. Your file is unchanged.`,
  blend: (names: string) => `These layers use a blend mode SpriteBrew draws as Normal: ${names}.`,
  opacity: (names: string) => `These layers have opacity below 100%, which SpriteBrew draws at full: ${names}.`,
  reordered: (names: string) => `Some cels in these layers are set to sit above or below other layers. SpriteBrew draws them in plain layer order: ${names}.`,
  groups: (names: string) => `Groups were opened as plain layers: ${names}.`,
  tags: (names: string) => `These tags point past the last frame and were left out: ${names}.`,
  tagsKept: (names: string) => `This file's tags are kept and saved back with it, but this editor does not show them: ${names}.`,
  equipmentChanged: (name: string) => `${name} was changed in Aseprite, so it opened as an art layer, not equipment.`,
  equipmentAsReference: (name: string) => `${name} opened as a reference layer, because it is marked as one in Aseprite.`,
  tooManyLayers: 'This file has too many layers to edit at this size and frame count. Merge some layers in Aseprite, or open it in Upload & Slice, which brings it in as one image.',
  download: 'Keeps your layers, tags and frame timing.',
  savedAsNormal: (names: string) => `These layers are saved as Normal at full opacity: ${names}.`,
  savedFlat: (names: string) => `Groups are saved as plain layers: ${names}.`,
  savedInLayerOrder: (names: string) => `These layers are saved in plain layer order, without their cels' own order: ${names}.`,
  /** The heading of the dialog's short list of what the file had that the
   *  save leaves out, one item each (DESIGN 2026-12-24-027 item 2). */
  notKeptHeading: 'Saving does not keep:',
  notKeptBackground: (names: string) => `the Background setting on ${names}`,
  notKeptIndexed: 'Indexed color mode (saved as full color)',
  notKeptGrayscale: 'Grayscale color mode (saved as full color)',
  notKeptPixelRatio: (w: number, h: number) => `its ${w}:${h} pixel shape (saved as square pixels)`,
  notKeptSlices: 'slices',
  /** Only the kinds this file had, in the order layers, cels, the sprite
   *  (DESIGN 2026-12-24-057). */
  notKeptNotes: (kinds: readonly Exclude<AseNoteKind, 'tags'>[]) => `notes, colors and properties on ${andList(kinds.map((k) => (k === 'sprite' ? 'the sprite' : k)))}`,
  /** A tag's color is kept, so only its notes and properties go (BUILD-2's
   *  reading of -057, for DESIGN to correct). */
  notKeptTagNotes: 'notes and properties on tags',
  readFailed: 'This file could not be read. Try again, or re-save it in Aseprite.',
} as const;
