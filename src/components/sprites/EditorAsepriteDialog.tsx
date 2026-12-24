'use client';

import { Dialog } from '@headlessui/react';
import { ASE_LAYERS_WORDS } from '@/lib/asepriteWords';

/** The download's button label (BUILD-2's proposal, DESIGN 2026-12-24-007
 *  item 1, until DESIGN's words come), and its short form on phones. */
export const ASEPRITE_DOWNLOAD_LABEL = 'Download .aseprite';
export const ASEPRITE_DOWNLOAD_SHORT = '.aseprite';

interface EditorAsepriteDialogProps {
  open: boolean;
  /** What saving drops from the file as opened (downloadLines); none for a
   *  sprite from no file, or a file that loses nothing. */
  lines: readonly string[];
  onCancel: () => void;
  onDownload: () => void;
}

/**
 * Layers L4 (specs/layers-l3-l4-words.md 2.2, draft 3): the editor's
 * Aseprite download, said before it saves. The dialog names the file kind,
 * says "Keeps your layers, tags and frame timing.", then each line for what
 * this save leaves out of the file as it was opened (HQ 2026-12-23-098: the
 * person is told before saving). The ConfirmDiscardDialog pattern: Esc and
 * the backdrop are Cancel, which has focus.
 */
export default function EditorAsepriteDialog({ open, lines, onCancel, onDownload }: EditorAsepriteDialogProps) {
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
          <div className="flex items-center justify-end gap-2 flex-wrap pt-1">
            <button
              autoFocus
              onClick={onCancel}
              className="min-h-8 pointer-coarse:min-h-11 px-3 py-1.5 rounded text-xs font-mono cursor-pointer
                bg-bg-elevated text-text-secondary hover:bg-bg-hover border border-border-subtle"
            >
              Cancel
            </button>
            <button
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
