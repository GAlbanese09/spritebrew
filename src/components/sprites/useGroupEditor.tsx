'use client';

/**
 * ED-11 on Upload & Slice: the editor on an animation group's frames. Used by
 * the group row's "Edit all frames" and by the Frames grid's pencil when the
 * frame belongs to a group (DESIGN's ticket section 1). Save writes every
 * frame and its duration back to the group (src/lib/groupEditing.ts).
 */

import { useCallback, useMemo, useRef, useState } from 'react';
import { useSpriteStore } from '@/stores/spriteStore';
import PixelEditor from './PixelEditor';
import { copyGroup, openGroup, recolorName, saveGroup, type OpenedGroup } from '@/lib/groupEditing';
import { generateAnimationId, generateFrameId } from '@/lib/spriteUtils';
import type { SavedEditorFrame } from '@/lib/editorFrames';
import { idleFromHints } from '@/lib/sheetCheckView';
import { resolveStyleRowKey } from '@/lib/styleRowKey';

interface Session {
  frames: { id: string; dataUrl: string; durationMs: number }[];
  activeFrameId: string;
  opened: OpenedGroup;
}

export function useGroupEditor() {
  const [session, setSession] = useState<Session | null>(null);
  // The sheet's AI mark source goes with the group into the editor (specs/ai-mark.md),
  // with the group's frames a person saved before (REV-AIM-L3): the editor
  // marks each file by its own frames (editorAiMark.ts).
  const sheetAi = useSpriteStore((s) => s.sheetAi);
  const sheetEdited = useSpriteStore((s) => s.sheetEdited);
  const returnRef = useRef<HTMLElement | null>(null);

  /** Opens the group at frame `index`; false when it cannot (no such group,
   *  or a frame without an image), so the caller can fall back. */
  const open = useCallback((animId: string, index: number): boolean => {
    const st = useSpriteStore.getState();
    const group = st.animations.find((a) => a.id === animId);
    if (!group) return false;
    const o = openGroup(group, st.frameDataUrls, index);
    if (!o) return false;
    returnRef.current = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
    setSession(o);
    return true;
  }, []);

  const close = useCallback(() => {
    setSession(null);
    const back = returnRef.current;
    returnRef.current = null;
    if (back) requestAnimationFrame(() => back.focus());
  }, []);

  const save = useCallback((saved: SavedEditorFrame[]) => {
    if (!session) return;
    const st = useSpriteStore.getState();
    const group = st.animations.find((a) => a.id === session.opened.animId);
    if (!group) return;
    const out = saveGroup(group, session.opened, saved, generateFrameId);
    for (const [id, url] of out.images) st.updateFrameData(id, url);
    st.updateFrameOrder(group.id, out.frames);
    if (out.fps !== undefined) st.updateAnimationFps(group.id, out.fps);
  }, [session]);

  // ED-16, "Apply to a copy" (DESIGN's remap ticket, section 6): a new
  // animation beside the group, "{name} recolor" ("{name} recolor 2" if
  // taken), with the same timing. The group and the editor's frames are not
  // changed, and it is outside the editor's undo. Gives the new name, or
  // null when the group is gone.
  const saveCopy = useCallback((copies: { dataUrl: string; durationMs: number }[]): string | null => {
    if (!session || copies.length === 0) return null;
    const st = useSpriteStore.getState();
    const group = st.animations.find((a) => a.id === session.opened.animId);
    if (!group || group.frames.length === 0) return null;
    const name = recolorName(group.name, new Set(st.animations.map((a) => a.name)));
    const out = copyGroup(group, copies, name, generateAnimationId, generateFrameId);
    for (const [id, url] of out.images) st.updateFrameData(id, url);
    st.addAnimation(out.animation);
    return name;
  }, [session]);

  const active = session?.frames.find((f) => f.id === session.activeFrameId);
  // The sheet check reads the group's name and type (HQ 2026-12-26-064).
  const openedId = session?.opened.animId ?? null;
  const groupName = useSpriteStore((s) => s.animations.find((a) => a.id === openedId)?.name ?? null);
  const groupType = useSpriteStore((s) => s.animations.find((a) => a.id === openedId)?.type ?? null);
  // The sheet's hints, read as Upload & Slice reads them (AUDIT -096 L1).
  const idleHinted = useSpriteStore((s) => idleFromHints(s.currentSheetMetadata, s.generationStyle, s.generationStyle ? resolveStyleRowKey(s.generationStyle) : null));
  const checkGroup = useMemo(
    () => (groupName !== null && groupType !== null ? { name: groupName, type: groupType, idleHinted } : null),
    [groupName, groupType, idleHinted]
  );
  const savedHere = session ? session.opened.entries.filter((e) => sheetEdited.includes(e.sourceId)).map((e) => e.editorId) : [];
  const element = session && active ? (
    <PixelEditor
      frameDataUrl={active.dataUrl}
      frameWidth={session.opened.width}
      frameHeight={session.opened.height}
      onSave={() => {}}
      onClose={close}
      source={sheetAi ? { kind: 'sheet-import', aiMark: sheetAi, ...(savedHere.length ? { editedFrames: savedHere } : {}) } : { kind: 'sheet-import' }}
      refusalPlace="plain"
      frames={session.frames}
      activeFrameId={session.activeFrameId}
      onSaveFrames={save}
      onSaveCopy={saveCopy}
      checkGroup={checkGroup}
    />
  ) : null;

  return { open, element };
}
