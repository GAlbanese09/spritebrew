/// <reference lib="webworker" />
/**
 * Runs the Aseprite reader off the page's thread (S2; AUDIT 2026-12-20-116,
 * H3), so a file that takes long to draw never freezes Upload & Slice; the
 * page stops this Worker at its limit (src/lib/asepriteImportClient.ts).
 * One message in, one out; the file's bytes and the frames move, they are
 * not copied.
 */
import { flattenedNames } from './asepriteImport';
import { readAseprite } from './asepriteReader';

interface ReadAsk {
  id: number;
  bytes: ArrayBuffer;
}

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = async (event: MessageEvent<ReadAsk>) => {
  const { id, bytes } = event.data;
  try {
    const r = await readAseprite(new Uint8Array(bytes));
    if (!r.ok) {
      scope.postMessage({ id, ok: false, error: r.error, message: r.message });
      return;
    }
    const s = r.sprite;
    scope.postMessage(
      { id, ok: true, width: s.width, height: s.height, frames: s.frames, tags: s.tags, notes: s.notes, flattened: flattenedNames(s.layers) },
      s.frames.map((f) => f.pixels.buffer as ArrayBuffer),
    );
  } catch {
    scope.postMessage({ id, ok: false, error: 'bad-chunk' });
  }
};
