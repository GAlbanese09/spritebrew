/// <reference lib="webworker" />
/**
 * Runs the sheet check off the page's thread (REV 2026-12-27-005 L2, C19:
 * no frozen screens), so a large sheet never freezes Upload & Slice or the
 * editor while it is checked. It answers each message with checkSheet's
 * result under the message's id (src/lib/sheetCheckClient.ts).
 */
import { checkSheet, type CheckAnimation, type SheetCheckOptions } from './sheetCheck';

interface CheckAsk {
  id: number;
  anims: CheckAnimation[];
  opts: SheetCheckOptions;
}

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = (event: MessageEvent<CheckAsk>) => {
  const { id, anims, opts } = event.data;
  try {
    scope.postMessage({ id, ok: true, result: checkSheet(anims, opts) });
  } catch {
    scope.postMessage({ id, ok: false });
  }
};
