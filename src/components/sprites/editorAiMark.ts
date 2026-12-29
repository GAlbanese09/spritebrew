/**
 * What a file written from the editor carries of the AI mark
 * (specs/ai-mark.md; HQ room 2026-12-29-356): the editor sprite's source,
 * edited by a person once its pixels differ from what the editor opened
 * (selectHasPixelChanges): any change made here, a Flip or a Clean
 * included. A stroke that was cancelled, or undone back to the opening, is
 * no change (BUILD-2 2026-12-29-359). Null for a sprite whose pixels we do
 * not know the AI made.
 */

import { editorSource, type AiSource } from '@/lib/aiMarkFile';
import { selectHasPixelChanges, useEditorStore } from './editorStore';

export function editorMarkNow(): AiSource | null {
  const st = useEditorStore.getState();
  return editorSource(st.source, selectHasPixelChanges(st));
}
