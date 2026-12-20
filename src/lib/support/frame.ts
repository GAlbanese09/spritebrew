/**
 * A send with a screenshot, in one body (specs/support-inbox.md draft 9,
 * 4.11): four bytes giving the length of the JSON fields, the fields, then
 * the file. The browser builds it; the route reads it as a stream, counting
 * as it goes, and never as form data.
 */

export const IMAGE_SEND_TYPE = 'application/x-spritebrew-send';

export function frameSend(fields: Record<string, unknown>, image: Uint8Array): Uint8Array {
  const head = new TextEncoder().encode(JSON.stringify(fields));
  const out = new Uint8Array(4 + head.length + image.length);
  new DataView(out.buffer).setUint32(0, head.length);
  out.set(head, 4);
  out.set(image, 4 + head.length);
  return out;
}

/** The fields and the file, or null when the body is not one frame. */
export function unframeSend(body: Uint8Array, maxFields: number): { fields: Record<string, unknown>; image: Uint8Array } | null {
  if (body.length < 4) return null;
  const n = new DataView(body.buffer, body.byteOffset, body.byteLength).getUint32(0);
  if (n === 0 || n > maxFields || 4 + n >= body.length) return null;
  try {
    const v = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body.subarray(4, 4 + n)));
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
    return { fields: v as Record<string, unknown>, image: body.subarray(4 + n) };
  } catch {
    return null;
  }
}
