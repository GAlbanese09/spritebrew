/**
 * What a file written from the editor carries of the AI mark
 * (specs/ai-mark.md; HQ room 2026-12-29-356, -364): the editor sprite's
 * source, edited by a person when the picture that file writes differs from
 * what the editor opened. Per file (HQ -364 item 2): a file of the shown
 * frame takes that frame's own change; the Sheet and Recolor take the whole
 * picture (selectHasPictureChanges, as Save does: an empty layer or a rename
 * is no change, B2-AIM-L1). A group opened from the Slicer also counts the
 * frames a person saved there before (REV-AIM-L3, HQ -370). Null for a
 * sprite whose pixels we do not know the AI made.
 */

import { editorSource, type AiSource } from '@/lib/aiMarkFile';
import { selectHasPictureChanges, useEditorStore } from './editorStore';

type EditorState = ReturnType<typeof useEditorStore.getState>;

/** The editor frames a person saved in the Slicer before this group opened. */
function savedBefore(st: EditorState): ReadonlySet<string> {
  const s = st.source;
  return new Set(s && s.kind === 'sheet-import' && s.editedFrames ? s.editedFrames : []);
}

/** The shown frame's own change, as Save would write it; the whole picture
 *  when the editor holds a single picture with no frame list. */
function shownChanged(st: EditorState): boolean {
  const frame = st.getFramesForSave()[st.activeFrame];
  return frame ? frame.changed || savedBefore(st).has(frame.id) : selectHasPictureChanges(st);
}

/** The whole picture's change, or a frame in it a person saved before. */
function sheetChanged(st: EditorState): boolean {
  if (selectHasPictureChanges(st)) return true;
  const saved = savedBefore(st);
  return saved.size > 0 && st.getFramesForSave().some((f) => saved.has(f.id));
}

export function editorMarkNow(scope: 'shown' | 'sheet' = 'sheet'): AiSource | null {
  const st = useEditorStore.getState();
  return editorSource(st.source, scope === 'shown' ? shownChanged(st) : sheetChanged(st));
}
