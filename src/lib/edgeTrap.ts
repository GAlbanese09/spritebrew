/**
 * Tab at the edges of a modal dialog, or null to let Tab move on as usual
 * (so a scrolling list inside keeps its own stop). `stops` are the dialog's
 * controls in order, `active` the focused element, `inside` whether focus is
 * in the dialog, `shift` Shift+Tab. Focus outside the dialog (after a click
 * on its backdrop or its text) comes back in; the first and last stops wrap.
 */
export function edgeTrapTarget<T>(stops: readonly T[], active: T | null, inside: boolean, shift: boolean): T | null {
  if (stops.length === 0) return null;
  const first = stops[0];
  const last = stops[stops.length - 1];
  if (!inside) return shift ? last : first;
  if (shift && active === first) return last;
  if (!shift && active === last) return first;
  return null;
}
