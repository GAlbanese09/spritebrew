// The sheet check, off the page's thread (REV 2026-12-27-005 L2, C19). One
// Worker serves the page; each check is a message with its own id. Where no
// Worker can be made, or it fails or does not answer in time, the check runs
// on the page in steps, one row at a time (checkSheetInSteps), so the page
// still takes a press while it works.

import { checkSheetInSteps, type CheckAnimation, type SheetCheckOptions, type SheetCheckResult } from '@/lib/sheetCheck';

/** How long a check may take in the Worker before the page does it itself. */
export const SHEET_CHECK_WORKER_TIMEOUT_MS = 20_000;

interface WorkerLike {
  postMessage(message: unknown): void;
  terminate(): void;
  onmessage: ((event: MessageEvent) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
}

export interface SheetCheckRunner {
  check(anims: readonly CheckAnimation[], opts: SheetCheckOptions): Promise<SheetCheckResult>;
  /** Stops the Worker and drops the checks waiting on it; a later check
   *  makes a new one. */
  stop(): void;
}

function defaultWorker(): WorkerLike | null {
  if (typeof Worker === 'undefined') return null;
  try {
    return new Worker(new URL('./sheetCheck.worker.ts', import.meta.url));
  } catch {
    return null;
  }
}

/** The Worker's answer, if it has the result's shape. */
function resultOf(data: unknown): SheetCheckResult | null {
  const d = data as { ok?: unknown; result?: { rows?: unknown; set?: unknown; ran?: unknown } } | null;
  if (!d || d.ok !== true || !d.result || !Array.isArray(d.result.rows) || !Array.isArray(d.result.set) || !Array.isArray(d.result.ran)) return null;
  return d.result as SheetCheckResult;
}

export function makeSheetCheckRunner(deps: { makeWorker?: () => WorkerLike | null; timeoutMs?: number; pause?: () => Promise<void> } = {}): SheetCheckRunner {
  const makeWorker = deps.makeWorker ?? defaultWorker;
  const timeoutMs = deps.timeoutMs ?? SHEET_CHECK_WORKER_TIMEOUT_MS;
  // undefined: not tried yet; null: none, or it failed (steps from then on).
  let worker: WorkerLike | null | undefined;
  let next = 0;
  const waiting = new Map<number, (data: unknown) => void>();
  const inSteps = (anims: readonly CheckAnimation[], opts: SheetCheckOptions) => checkSheetInSteps(anims, opts, deps.pause);

  const give = () => {
    if (worker !== undefined) return worker;
    worker = makeWorker();
    if (worker) {
      worker.onmessage = (event) => {
        const id = (event.data as { id?: unknown } | null)?.id;
        if (typeof id === 'number') waiting.get(id)?.(event.data);
      };
      // A Worker that fails is let go; every check waiting on it, and every
      // later one, runs in steps.
      worker.onerror = () => letGo();
    }
    return worker;
  };
  function letGo() {
    worker?.terminate();
    worker = null;
    for (const answer of [...waiting.values()]) answer(null);
  }

  return {
    check(anims, opts) {
      const w = give();
      if (!w) return inSteps(anims, opts);
      const id = ++next;
      return new Promise<SheetCheckResult>((resolve) => {
        // A Worker that does not answer in time is let go too, so no later
        // check waits for it (REV 2026-12-27-032 F9-L1).
        const timer = setTimeout(() => {
          if (waiting.has(id) && worker === w) letGo();
          else answer(null);
        }, timeoutMs);
        function answer(data: unknown) {
          if (!waiting.has(id)) return;
          waiting.delete(id);
          clearTimeout(timer);
          const result = resultOf(data);
          if (result) resolve(result);
          else void inSteps(anims, opts).then(resolve);
        }
        waiting.set(id, answer);
        try {
          w.postMessage({ id, anims, opts });
        } catch {
          answer(null);
        }
      });
    },
    stop() {
      // The page is going: nothing waits for these answers.
      worker?.terminate();
      worker = undefined;
      waiting.clear();
    },
  };
}
