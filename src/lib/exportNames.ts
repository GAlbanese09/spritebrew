import { sanitizeFilename } from '@/lib/downloadUtils';

/**
 * Unique names for a sheet's animation groups in an export.
 *
 * Every exporter builds frame keys and file names from
 * fileBase(group name), which lowercases, so two groups named "Idle",
 * or "Idle" and "idle", used to overwrite each other's frames (TexturePacker
 * and Aseprite key frames by name, GameMaker strips and raw frames are files
 * by name, Godot animation names must be unique). This helper hands each
 * group, in order:
 *
 * - `file`: the base for frame keys and file names. fileBase(name) (the
 *   sanitized name, cut to FILE_BASE_MAX), or "animation" when that is empty, then _2, _3 and so on for a repeat,
 *   compared on the sanitized form. A numbered base never collides with
 *   another group's own sanitized name (so two "Idle" groups beside a group
 *   named "Idle 2" give idle, idle_3 and idle_2).
 * - `label`: the name for tags, the manifest and Godot animations. The
 *   original name, with " 2", " 3" and so on for an exact repeat, likewise
 *   never taking another group's own name.
 *
 * Groups with no frames (`isEmpty`) are left out of the numbering, since
 * every exporter skips them: an empty "Idle" before a full one leaves the
 * full one its own name. A group whose name sanitizes to nothing gets
 * "animation", numbered after any group really named that.
 *
 * A sheet with no repeated names gets exactly today's names (except that an
 * all-symbol name, whose sanitized form is empty, now gets "animation"
 * instead of an empty base).
 */
export interface ExportName {
  file: string;
  label: string;
}

const EMPTY_FILE_BASE = 'animation';

/** The longest file base an export writes (AUDIT's sweep of main 647c9324,
 *  L2): with a suffix and an extension, every zip entry stays well under the
 *  255 bytes file systems take. */
export const FILE_BASE_MAX = 100;

/** The base of an export's own files when the sheet's name has no Latin
 *  letters or digits (AUDIT's sweep, M2), as the GIF zip always had. */
export const SHEET_FILE_FALLBACK = 'spritesheet';

/**
 * A file base: sanitizeFilename(name), without leading or trailing dots and
 * underscores (a leading dot hides a file), cut to FILE_BASE_MAX characters,
 * or `fallback` when nothing is left (歩く騎士, emoji, "...").
 */
export function fileBase(name: string | null | undefined, fallback: string): string {
  const s = sanitizeFilename(name ?? '')
    .replace(/^[._]+/, '')
    .slice(0, FILE_BASE_MAX)
    .replace(/[._]+$/, '');
  return s || fallback;
}

/** The base for a sheet's own files (the PNG, JSON, .aseprite, .tres and
 *  .tscn, the GIF zip) and the starter scene's path and node. */
export function sheetFileBase(name: string | null | undefined): string {
  return fileBase(name, SHEET_FILE_FALLBACK);
}

interface NameItem {
  /** The value to make unique. */
  base: string;
  /** False for a substitute ("animation" for an empty sanitized name): it
   *  does not own its base, so a group really named that keeps it. */
  owns: boolean;
  /** Left out of the numbering (an empty group): returned as is. */
  skip: boolean;
}

/**
 * Assign each item a unique value: its base when free, otherwise
 * `base + sep + n` for the first n >= 2 that no other item owns and no
 * earlier assignment took.
 */
function uniqueInOrder(items: NameItem[], sep: string): string[] {
  const owned = new Set(items.filter((it) => it.owns && !it.skip).map((it) => it.base));
  const taken = new Set<string>();
  return items.map(({ base, owns, skip }) => {
    if (skip) return base;
    let candidate = base;
    for (let n = 2; taken.has(candidate) || ((candidate !== base || !owns) && owned.has(candidate)); n++) {
      candidate = `${base}${sep}${n}`;
    }
    taken.add(candidate);
    return candidate;
  });
}

export function exportNames(
  names: string[],
  isEmpty: (index: number) => boolean = () => false
): ExportName[] {
  const files = uniqueInOrder(
    names.map((name, i) => {
      const sanitized = fileBase(name, '');
      return { base: sanitized || EMPTY_FILE_BASE, owns: sanitized !== '', skip: isEmpty(i) };
    }),
    '_'
  );
  const labels = uniqueInOrder(
    names.map((name, i) => ({ base: name, owns: true, skip: isEmpty(i) })),
    ' '
  );
  return names.map((_, i) => ({ file: files[i], label: labels[i] }));
}

/**
 * An animation's name in snake_case, the form game engines' code expects
 * (export check G1; HQ 2026-12-21-031): letters and digits only, lower
 * case, words joined by "_". "Jump Anticipation" is jump_anticipation,
 * "walkNE" is walk_ne, "Door-in" is door_in. Letters of every script are
 * kept, as Godot takes them (AUDIT godot-starter r1 L1; HQ 2026-12-21-043):
 * 歩く stays 歩く, Ходьба is ходьба, Straße is straße, and the marks
 * Devanagari or Thai need stay. Accents on Latin letters are dropped (Élan
 * is elan). A name with no letters or digits left gives "".
 */
export function snakeName(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/([A-Za-z])\p{M}+/gu, '$1')
    .normalize('NFC')
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1_$2')
    .replace(/(\p{Lu}+)(\p{Lu}\p{Ll})/gu, '$1_$2')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '_')
    .replace(/^_+|_+$/g, '');
}

/** snake_case names for an engine export, unique in order with "_2" as
 *  exportNames does: an empty result becomes "animation", which a group
 *  really named that keeps. Empty groups are left out of the numbering. */
export function snakeLabels(names: string[], isEmpty: (index: number) => boolean = () => false): string[] {
  return uniqueInOrder(
    names.map((name, i) => {
      const snake = snakeName(name);
      return { base: snake || EMPTY_FILE_BASE, owns: snake !== '', skip: isEmpty(i) };
    }),
    '_'
  );
}
