/**
 * The Export page's normal map words (DESIGN room 2026-12-29-014; spec
 * specs/normal-maps.md "New words"), kept in one place so the page and its
 * tests say the same. Drafts until HQ approves them (DESIGN's copy note).
 */
export const LIGHTING_HEADING = '2D lighting';
export const NORMAL_MAP_LABEL = 'Add a normal map for 2D lighting';
/** The limit first, then what it is for, then the real file names. */
export const NORMAL_MAP_HINT =
  "It is worked out from your sprite's shape, not drawn, so every part lights as if it were rounded. Godot and Unity use it to light your sprite from any side. You get a matching file beside each PNG, with _normal in its name.";
export const STRENGTH_LABEL = 'Strength';
export const STRENGTH_SOFT = 'Soft';
export const STRENGTH_STRONG = 'Strong';
export const NO_NORMAL_RPG = 'RPG Maker has no 2D lighting, so no normal map is added.';
export const NO_NORMAL_GIF = 'A GIF cannot carry a normal map.';
export const PREVIEW_HEADING = 'Lit preview';
export const VIEW_LIT = 'Lit';
export const VIEW_NORMAL = 'Normal map';
export const PREVIEW_HINT = 'Drag on the preview or use the arrow keys to move the light.';
export const NORMAL_READY = 'Normal map ready.';
/** After a download whose normal map could not be made (REV 2026-12-29-233). Draft words, for DESIGN. */
export const NORMAL_FAILED = 'Could not make the normal map, so this download has the color files only.';
export const DEFAULT_STRENGTH_PERCENT = 50;

/** The preview's accessible name: "Lit preview of walk". */
export function previewName(animationName: string): string {
  return `${PREVIEW_HEADING} of ${animationName}`;
}

/** Every format but RPG Maker and the GIF can carry a normal map. */
export function normalMapOffered(engine: string): boolean {
  return engine !== 'rpgmaker' && engine !== 'animated-gif';
}

/** Why a format has no normal map, or null when it can have one. */
export function noNormalLine(engine: string): string | null {
  if (engine === 'rpgmaker') return NO_NORMAL_RPG;
  if (engine === 'animated-gif') return NO_NORMAL_GIF;
  return null;
}

/** Godot's preset note, at its end (DESIGN part 1; the order, DESIGN room 2026-12-29-276). */
export const GODOT_NORMAL_NOTE = 'With a normal map, NAME.tscn is already set up for light: add a PointLight2D to see it.';
/** Unity's preset note, at its end (DESIGN part 2). Each 2D light's Use
 *  Normal Map step follows Unity's guide, "Add a normal map or a mask map to
 *  a sprite in URP" (DESIGN 2027-01-01-027; HQ -029): without it the light
 *  ignores the map. */
export const UNITY_NORMAL_NOTE =
  "The .aseprite file cannot carry a normal map. For lighting, use the PNG sliced by cell size: set NAME_normal.png's Texture Type to Normal Map (sRGB off), then add it in the Sprite Editor's Secondary Textures as _NormalMap. Then on each 2D light, set Use Normal Map to Fast or Accurate. Lights need URP's 2D Renderer.";

/**
 * A preset's note with the normal map's sentence when one is on, at the
 * end, for Godot and Unity. For Godot that is after what holds for every
 * zip (the starter scene, then the crisp-pixels advice) and after the
 * palette swap's line, which the page passes in with the note: the page
 * shows the swap box above the 2D lighting block, and the note follows the
 * page (DESIGN room 2026-12-29-276; AUDIT 2026-12-29-337, S4NM-L6; REV -303
 * nit). NAME is filled in by presetNote, as for the rest of the
 * note. Format ids are ExportConfig's (rpgmaker, animated-gif and the rest).
 */
export function noteWithNormalMap(presetId: string, note: string, normalOn: boolean): string {
  if (!normalOn) return note;
  if (presetId === 'godot') return `${note} ${GODOT_NORMAL_NOTE}`;
  if (presetId === 'unity') return `${note} ${UNITY_NORMAL_NOTE}`;
  return note;
}
