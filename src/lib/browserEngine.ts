/**
 * Whether this page runs in Gecko (Firefox and the browsers built on it),
 * told by features only Gecko has, never by the browser's name.
 *
 * Two things differ there (HQ 2026-12-30-077):
 * - Asking the browser to keep our storage puts a question on the screen in
 *   Gecko; Chromium and WebKit decide by themselves. The Permissions API
 *   cannot tell them apart: Chromium also says "prompt", then decides with
 *   no question (BUILD-2's probe, Dec 30, 2026).
 * - Reading a picture as an ImageBitmap gives the same bytes as drawing the
 *   picture itself in Chromium and WebKit (checked with see-through pixels
 *   and a color profile inside); Gecko could not be checked, so it reads the
 *   old way.
 */
export function isGecko(): boolean {
  if (typeof window === 'undefined') return false;
  if ('mozInnerScreenX' in window) return true;
  try {
    return typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('-moz-appearance', 'none');
  } catch {
    return false;
  }
}
