/**
 * Keys named for the machine (HQ 2026-12-29-080, -086): Cmd on a Mac, an
 * iPad or an iPhone, Ctrl elsewhere, for every shortcut the editor names.
 * Pure, so it is tested offline (scripts/editor-download-test.mjs).
 */

export function isAppleAgent(userAgent: string): boolean {
  return /Mac|iPhone|iPad|iPod/.test(userAgent);
}

/** "Cmd+Shift+Z" or "Ctrl+Shift+Z". */
export function keyCombo(apple: boolean, ...keys: string[]): string {
  return [apple ? 'Cmd' : 'Ctrl', ...keys].join('+');
}

export const undoTitle = (apple: boolean) => `Undo (${keyCombo(apple, 'Z')})`;
export const redoTitle = (apple: boolean) => `Redo (${keyCombo(apple, 'Shift', 'Z')})`;
