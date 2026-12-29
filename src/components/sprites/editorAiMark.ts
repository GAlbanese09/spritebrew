/**
 * What a file written from the editor carries of the AI mark
 * (specs/ai-mark.md; HQ room 2026-12-29-356, -364): the editor sprite's
 * source, edited by a person when the picture that file writes differs from
 * what the editor opened. Per file (HQ -364 item 2): a file of the shown
 * frame takes that frame's own change; the Sheet and Recolor take the whole
 * picture (selectHasPictureChanges, as Save does: an empty layer or a rename
 * is no change, B2-AIM-L1; nor is timing alone, S4AIM-L3). A group opened
 * from the Slicer also counts the frames a person saved there before
 * (REV-AIM-L3, HQ -370). Null for a sprite whose pixels we do not know the
 * AI made.
 */

import { editorSource, type AiSource } from '@/lib/aiMarkFile';
import { selectHasPictureChanges, useEditorStore } from './editorStore';

type EditorState = ReturnType<typeof useEditorStore.getState>;

/** The editor frames a person saved in the Slicer before this group opened. */
function savedBefore(st: EditorState): ReadonlySet<string> {
  const s = st.source;
  return new Set(s && s.kind === 'sheet-import' && s.editedFrames ? s.editedFrames : []);
}

/** The state with every frame's time as it opened: a PNG holds no times,
 *  so a change of timing alone changes no picture (AUDIT S4AIM-L3). */
function timesAsOpened(st: EditorState): EditorState {
  const opened = new Map(st.loadedFrames.map((f) => [f.id, f.durationMs]));
  return { ...st, frames: st.frames.map((f) => { const ms = opened.get(f.id); return ms === undefined ? f : { ...f, durationMs: ms }; }) };
}

function pictureChanged(st: EditorState): boolean {
  return selectHasPictureChanges(timesAsOpened(st));
}

function samePixels(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** The shown frame's own change, as Save would write it; the whole picture
 *  when the editor holds a single picture with no frame list. A frame that
 *  is a copy of a frame as opened holds that frame's picture, the AI's
 *  unless a person saved it in the Slicer (AUDIT S4AIM-L4). */
function shownChanged(st: EditorState): boolean {
  const frames = st.getFramesForSave();
  const frame = frames[st.activeFrame];
  if (!frame) return pictureChanged(st);
  const saved = savedBefore(st);
  if (!frame.changed) return saved.has(frame.id);
  const twin = frames.find((o) => o !== frame && !o.changed && samePixels(o.pixels, frame.pixels));
  return !twin || saved.has(twin.id);
}

/** The whole picture's change, or a frame in it a person saved before. */
function sheetChanged(st: EditorState): boolean {
  if (pictureChanged(st)) return true;
  const saved = savedBefore(st);
  return saved.size > 0 && st.getFramesForSave().some((f) => saved.has(f.id));
}

export function editorMarkNow(scope: 'shown' | 'sheet' = 'sheet'): AiSource | null {
  const st = useEditorStore.getState();
  return editorSource(st.source, scope === 'shown' ? shownChanged(st) : sheetChanged(st));
}
