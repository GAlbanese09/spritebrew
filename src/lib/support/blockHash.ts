/**
 * The hash that lets a block survive re-registration (specs/support-inbox.md
 * draft 9, 4.13): HMAC-SHA256 of the account's verified primary address,
 * lowercased and trimmed, keyed by the `BLOCK_HASH_KEY` secret. It can be
 * matched only by someone who holds the key, against an address they
 * already know. Without the key, nothing is hashed and the caller refuses.
 */

import { setting } from './env';

export function blockKey(): string | null {
  return setting('BLOCK_HASH_KEY');
}

/** Hex HMAC-SHA256 of the address as 4.13 normalizes it. */
export async function blockHashOf(email: string, key: string): Promise<string> {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', k, enc.encode(email.trim().toLowerCase()));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** A block's address row lasts 12 months from the block. */
export function blockExpiry(now: number): number {
  const d = new Date(now);
  d.setUTCMonth(d.getUTCMonth() + 12);
  return d.getTime();
}
