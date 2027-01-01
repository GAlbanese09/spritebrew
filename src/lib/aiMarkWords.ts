/**
 * The words around the hidden AI mark (specs/ai-mark.md section 3, DESIGN
 * draft 2, 8d05082d; approved as drafts in HQ room 2026-12-29-346, George
 * sees the page before it ships). They claim nothing: no "compliant",
 * "certified", "verified" or "guaranteed" (scripts/ai-mark-page-test.mjs
 * fails on any of them). Kept here so DESIGN and SUP can change a line
 * without touching the page.
 */

import type { ReadFields } from '@/lib/aiMark';

export const AI_MARK_PATH = '/ai-mark';

/** One line under Export's download button, only when that export is marked. */
export const EXPORT_MARK_LINE = 'Files you download carry a hidden AI mark.';
export const EXPORT_MARK_LINK = 'Check a file';

export const AI_MARK_WORDS = {
  title: "Check a file's AI mark",
  intro: 'Drop a PNG or GIF to see what it says about itself. The file stays on your device; nothing is uploaded.',
  drop: 'Drop a PNG or GIF here, or choose a file',
  reading: 'Reading the file\u2026',
  ours: 'This file says it was made with AI.',
  madeWith: 'Made with',
  pictureMade: 'Picture made',
  fileSaved: 'File saved',
  whatAiDid: 'What the AI did',
  created: 'made the picture',
  altered: 'changed a picture it was given',
  editedAfter: 'Edited by a person after',
  yes: 'Yes',
  no: 'No',
  fileId: 'File id',
  copy: 'Copy',
  copied: 'Copied',
  // Its last sentence: files from before the mark began have none (DESIGN
  // design/ship7-george-reads.md section 3.1; HQ 2027-01-01-010, -018).
  none: 'This file carries no AI mark this page can read. That does not mean it was made without AI: marks are often lost when a file is re-saved, sliced or packed by a game engine. SpriteBrew began marking files on December 30, 2026, so files downloaded from it before then have none.',
  notPngGif: 'This page reads PNG and GIF files only.',
  unreadable: 'This file could not be read as a PNG or GIF.',
  /** Two or more files dropped at once (HQ room 2026-12-29-391); the first is read. */
  oneAtATime: 'This page reads one file at a time. Here is the first.',
  foot: 'The mark is a few lines of text inside the file, in the IPTC format photo tools read. It holds no name, account or prompt. It is not a signature, so it can be removed or copied: it shows what a file says about itself, not proof of where it came from.',
} as const;

/** "This file says it was made with AI by {CreatorTool}.", or "by another
 *  tool" without one. */
export function otherToolLine(creatorTool: string | undefined): string {
  const tool = creatorTool?.trim();
  return `This file says it was made with AI by ${tool ? tool : 'another tool'}.`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "29 Dec 2026, 14:02" in the viewer's own time, or null when the file's
 *  date cannot be read. A date with no time shows as the date it is ("29
 *  Dec 2026", "Dec 2026", "2026"), no time invented (AUDIT S4AIM-L7). */
export function shownDate(xmpDate: string | undefined): string | null {
  if (!xmpDate) return null;
  const only = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(xmpDate.trim());
  if (only) {
    const [, y, m, d] = only;
    const month = m ? Number(m) : 0;
    if (m && (month < 1 || month > 12)) return null;
    if (!m) return y;
    return d ? `${Number(d)} ${MONTHS[month - 1]} ${y}` : `${MONTHS[month - 1]} ${y}`;
  }
  const t = Date.parse(xmpDate);
  if (!Number.isFinite(t)) return null;
  const d = new Date(t);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** The id as stored, without XMP's "xmp.iid:" prefix. */
export function fullId(instanceId: string | undefined): string | null {
  const id = instanceId?.replace(/^xmp\.iid:/i, '').trim();
  return id ? id : null;
}

/** "3f2a\u2026c91e": the first and last four of a long id. */
export function shortId(id: string): string {
  return id.length > 12 ? `${id.slice(0, 4)}\u2026${id.slice(-4)}` : id;
}

/** The rows the page shows for a mark, each only when its field is there,
 *  in the spec's order. The file id goes last, on its own line. */
export function markRows(f: ReadFields): Array<{ label: string; value: string }> {
  const rows: Array<{ label: string; value: string }> = [];
  if (f.creatorTool) rows.push({ label: AI_MARK_WORDS.madeWith, value: f.creatorTool });
  const made = shownDate(f.createDate);
  if (made) rows.push({ label: AI_MARK_WORDS.pictureMade, value: made });
  const saved = shownDate(f.modifyDate);
  if (saved) rows.push({ label: AI_MARK_WORDS.fileSaved, value: saved });
  if (f.aiAction) rows.push({ label: AI_MARK_WORDS.whatAiDid, value: f.aiAction === 'created' ? AI_MARK_WORDS.created : AI_MARK_WORDS.altered });
  if (typeof f.editedByPerson === 'boolean') rows.push({ label: AI_MARK_WORDS.editedAfter, value: f.editedByPerson ? AI_MARK_WORDS.yes : AI_MARK_WORDS.no });
  return rows;
}
