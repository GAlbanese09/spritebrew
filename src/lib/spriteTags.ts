/**
 * Layers L4 (HQ 2026-12-23-069, call A): a file's tags ride along in the
 * editor. They are kept on the document, not shown or edited, moved with
 * their frames, and written back by the Aseprite download. Pure: the store
 * calls these on every frame change, and its history keeps the tags of
 * each step, so undo puts them back exactly.
 *
 * The rules are Aseprite's own (src/app/doc_api.cpp, DocApi::adjustTags,
 * read at a42748c7, default handling):
 * - a frame inserted at `at` (it becomes frame `at`): a tag starting at or
 *   after it moves on one; a tag ending at or after `at - 1` grows by one,
 *   so a frame added right after a tag's last frame joins it;
 * - a frame deleted at `at`: a tag starting after it moves back one; a tag
 *   ending at or after it shrinks by one; a tag left with no frame goes;
 * - a frame moved: deleted where it was, then inserted where it lands. One
 *   change from Aseprite: a tag of that frame alone moves with it rather
 *   than going.
 */

export type SpriteTagDirection = 'forward' | 'reverse' | 'pingpong' | 'pingpong_reverse';

/** A tag as the document keeps it: frames `from` to `to`, by index. */
export interface SpriteTag {
  name: string;
  from: number;
  to: number;
  direction: SpriteTagDirection;
  /** 0 is forever. */
  repeat: number;
  /** Its color, as Aseprite shows it in the timeline. */
  color?: [number, number, number];
}

export const SPRITE_TAG_DIRECTIONS: readonly SpriteTagDirection[] = ['forward', 'reverse', 'pingpong', 'pingpong_reverse'];
/** As many as the reader keeps (asepriteReader's limit). */
export const MAX_SPRITE_TAGS = 256;

const keep = (t: SpriteTag, from: number, to: number): SpriteTag | null => (from > to ? null : from === t.from && to === t.to ? t : { ...t, from, to });

/** The tags after a frame is inserted at `at`. */
export function tagsAfterInsert(tags: readonly SpriteTag[], at: number): SpriteTag[] {
  return tags.map((t) => keep(t, at <= t.from ? t.from + 1 : t.from, at <= t.to + 1 ? t.to + 1 : t.to) as SpriteTag);
}

/** The tags after the frame at `at` is deleted; a tag left empty goes. */
export function tagsAfterDelete(tags: readonly SpriteTag[], at: number): SpriteTag[] {
  return tags.flatMap((t) => {
    const k = keep(t, at < t.from ? t.from - 1 : t.from, at <= t.to ? t.to - 1 : t.to);
    return k ? [k] : [];
  });
}

/** The tags after the frame at `from` moves to `to` (its index afterwards). */
export function tagsAfterMove(tags: readonly SpriteTag[], from: number, to: number): SpriteTag[] {
  if (from === to) return [...tags];
  return tags.map((t) => {
    if (t.from === from && t.to === from) return keep(t, to, to) as SpriteTag;
    const [gone] = tagsAfterDelete([t], from);
    if (!gone) return t; // unreachable: only a tag of that frame alone empties
    return tagsAfterInsert([gone], to)[0];
  });
}

/** Tags checked for the document (validateProject): null when they hold,
 *  else the reason. */
export function tagsError(input: unknown, frames: number): string | null {
  if (!Array.isArray(input)) return 'Tags must be an array.';
  if (input.length > MAX_SPRITE_TAGS) return `At most ${MAX_SPRITE_TAGS} tags.`;
  for (let i = 0; i < input.length; i++) {
    const t = input[i] as Record<string, unknown> | undefined;
    if (!t || typeof t !== 'object') return `Tag ${i} is not an object.`;
    if (typeof t.name !== 'string' || t.name.length > 256) return `Tag ${i} has an invalid name.`;
    if (!Number.isInteger(t.from) || !Number.isInteger(t.to) || (t.from as number) < 0 || (t.from as number) > (t.to as number) || (t.to as number) >= frames) return `Tag ${i} has an invalid frame range.`;
    if (!SPRITE_TAG_DIRECTIONS.includes(t.direction as SpriteTagDirection)) return `Tag ${i} has an invalid direction.`;
    if (!Number.isInteger(t.repeat) || (t.repeat as number) < 0 || (t.repeat as number) > 0xffff) return `Tag ${i} has an invalid repeat.`;
    if (t.color !== undefined && !(Array.isArray(t.color) && t.color.length === 3 && t.color.every((v) => Number.isInteger(v) && v >= 0 && v <= 255))) return `Tag ${i} has an invalid color.`;
  }
  return null;
}
