/// <reference lib="webworker" />
/**
 * Runs the Aseprite import off the page's thread (S2; AUDIT 2026-12-20-116,
 * H3, and 2026-12-21-010, M1): it reads the file, plans the sheet, lays the
 * frames out and encodes the sheet and each frame as PNGs, so a file that
 * takes long to read or draw never freezes Upload & Slice. The page stops
 * this Worker at its limit (src/lib/asepriteImportClient.ts). It says it is
 * ready when it loads, then answers one message.
 *
 * Layers L4: an ask with `layers` is the editor's open. It reads every
 * layer's cels and answers with the editor's shape (asepriteLayers.ts),
 * every cel's buffer handed over, not copied.
 */
import { ASE_IMPORT_SHEET_PIXELS, flattenedNames, planImport } from './asepriteImport';
import { readAseprite } from './asepriteReader';
import { encodeImport } from './asepriteImportEncode';
import { layersAnswer, openAsepriteLayers } from './asepriteLayers';

interface ReadAsk {
  id: number;
  bytes: ArrayBuffer;
  /** Layers L4: the editor's open, with every layer. */
  layers?: boolean;
}

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = async (event: MessageEvent<ReadAsk>) => {
  const { id, bytes } = event.data;
  try {
    if (event.data.layers === true) {
      const r = await readAseprite(new Uint8Array(bytes), { layers: true });
      if (!r.ok) {
        scope.postMessage({ id, ok: false, error: r.error });
        return;
      }
      const opened = openAsepriteLayers(r.sprite, '');
      if (!opened.ok) {
        scope.postMessage({ id, ok: false, error: opened.reason === 'too-many-layers' ? 'layers-dont-fit' : 'read-failed' });
        return;
      }
      const { message, transfer } = layersAnswer(opened.sprite);
      scope.postMessage({ id, ...message }, transfer);
      return;
    }
    // Every browser that can unpack the file can draw off the page too; one
    // that cannot gets the plain refusal.
    if (typeof OffscreenCanvas === 'undefined' || typeof FileReaderSync === 'undefined') {
      scope.postMessage({ id, ok: false, error: 'no-worker' });
      return;
    }
    // The sheet's budget is checked from the header, before anything is drawn.
    const r = await readAseprite(new Uint8Array(bytes), { limits: { maxFramePixels: ASE_IMPORT_SHEET_PIXELS } });
    if (!r.ok) {
      scope.postMessage({ id, ok: false, error: r.error });
      return;
    }
    const s = r.sprite;
    const input = { width: s.width, height: s.height, frames: s.frames.map((f) => ({ durationMs: f.durationMs })), tags: s.tags, notes: s.notes, flattened: flattenedNames(s.layers) };
    const plan = planImport(input);
    if (!plan) {
      scope.postMessage({ id, ok: false, error: 'too-much-data' });
      return;
    }
    const encoded = await encodeImport(s.frames.map((f) => f.pixels), plan, (w, h) => new OffscreenCanvas(w, h), (blob) => new FileReaderSync().readAsDataURL(blob));
    scope.postMessage({
      id,
      ok: true,
      width: s.width,
      height: s.height,
      durations: input.frames.map((f) => f.durationMs),
      tags: s.tags,
      notes: s.notes,
      flattened: input.flattened,
      sheet: encoded.sheet,
      frames: encoded.frameUrls,
      palette: s.palette ?? [],
    });
  } catch {
    scope.postMessage({ id, ok: false, error: 'read-failed' });
  }
};

scope.postMessage({ ready: true });
