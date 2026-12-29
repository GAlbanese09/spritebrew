'use client';

import { Dialog } from '@headlessui/react';
import { ASE_LAYERS_WORDS } from '@/lib/asepriteWords';

/** The download's button label, and its short form on phones (BUILD-2's
 *  proposal, kept by DESIGN 2026-12-24-027 item 1). */
export const ASEPRITE_DOWNLOAD_LABEL = 'Download .aseprite';
export const ASEPRITE_DOWNLOAD_SHORT = '.aseprite';

interface EditorAsepriteDialogProps {
  open: boolean;
  /** What saving changes in the file as opened, one line each (downloadLines). */
  lines: readonly string[];
  /** What saving does not keep, as a short list under its heading. */
  notKept: readonly string[];
  onCancel: () => void;
  onDownload: () => void;
}

/**
 * Layers L4 (specs/layers-l3-l4-words.md 2.2; DESIGN 2026-12-24-027): the
 * editor's Aseprite download, said before it saves, only when the file had
 * something the save changes or drops (HQ 2026-12-23-098). The title, "Keeps
 * your layers, tags and frame timing.", the lines, then "Saving does not
 * keep:" with a short list. Download is filled and has focus; Esc and the
 * backdrop are Cancel.
 */
export default function EditorAsepriteDialog({ open, lines, notKept, onCancel, onDownload }: EditorAsepriteDialogProps) {
  return (
    <Dialog open={open} onClose={onCancel} className="relative z-[110]">
      <div className="fixed inset-0 bg-black/60" aria-hidden="true" />
      <div className="fixed inset-0 flex items-center justify-center p-4">
        <Dialog.Panel data-aseprite-download="" className="bg-bg-primary border border-border-default rounded-xl shadow-2xl w-full max-w-sm p-5 flex flex-col gap-3">
          <Dialog.Title className="text-sm font-mono font-semibold text-text-primary">
            {ASEPRITE_DOWNLOAD_LABEL}
          </Dialog.Title>
          <Dialog.Description className="text-xs font-mono text-text-secondary leading-relaxed">
            {ASE_LAYERS_WORDS.download}
          </Dialog.Description>
          {lines.length > 0 && (
            <ul className="flex flex-col gap-1.5 text-xs font-mono text-text-primary leading-relaxed" data-aseprite-download-lines="">
              {lines.map((l) => <li key={l}>{l}</li>)}
            </ul>
          )}
          {notKept.length > 0 && (
            <div className="text-xs font-mono text-text-primary leading-relaxed" data-aseprite-not-kept="">
              <p id="aseprite-not-kept-heading">{ASE_LAYERS_WORDS.notKeptHeading}</p>
              <ul aria-labelledby="aseprite-not-kept-heading" className="mt-1 flex flex-col gap-1 list-disc pl-5">
                {notKept.map((l) => <li key={l}>{l}</li>)}
              </ul>
            </div>
          )}
          <div className="flex items-center justify-end gap-2 flex-wrap pt-1">
            <button
              onClick={onCancel}
              className="min-h-8 pointer-coarse:min-h-11 px-3 py-1.5 rounded text-xs font-mono cursor-pointer
                bg-bg-elevated text-text-secondary hover:bg-bg-hover border border-border-subtle"
            >
              Cancel
            </button>
            <button
              autoFocus
              onClick={onDownload}
              className="min-h-8 pointer-coarse:min-h-11 px-3 py-1.5 rounded text-xs font-mono cursor-pointer
                bg-accent-amber text-bg-primary hover:bg-accent-amber-strong"
            >
              Download
            </button>
          </div>
        </Dialog.Panel>
      </div>
    </Dialog>
  );
}
