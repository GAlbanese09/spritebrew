// A file dropped beside a drop zone must not open in the tab (REV's /resize
// review, REV-L1; RZ-5). Every drop zone cancels its own dragover and drop,
// so what reaches the window uncancelled was taken by no zone: for a file,
// the browser would open it in place of the page, and the page's work would
// be gone. This cancels those at the window, and shows the drag as "no drop"
// there. Drags that carry no file (text into a field, a link) are left alone,
// and so are two drops the browser itself handles (AUDIT 2026-12-02-014):
// a file on a visible file input, and text that rides with a file onto a
// text field. AppShell installs it once for every page, in the bubble phase,
// so every zone has had the event first.

type DropTarget = Pick<Window, 'addEventListener' | 'removeEventListener'>;

/** A visible file input takes a dropped file itself (Import HEX's .hex). */
const FILE_INPUT = 'input[type="file"]';
/** Where the browser drops text: a text field that can take it (not read-only
 *  or disabled, AUDIT 2026-12-02-016 L4), or an editable block. */
const WRITABLE = ':not([readonly]):not([disabled])';
const TEXT_ENTRY = [
  'textarea',
  'input:not([type])',
  'input[type="text"]',
  'input[type="search"]',
  'input[type="url"]',
  'input[type="email"]',
  'input[type="tel"]',
  'input[type="number"]',
]
  .map((field) => field + WRITABLE)
  .concat('[contenteditable]:not([contenteditable="false"])')
  .join(', ');

// A drag's types are an array in today's browsers and a DOMStringList in some
// older ones; both are read the same way.
function carries(types: ArrayLike<string> | null | undefined, kind: string): boolean {
  if (!types) return false;
  for (let i = 0; i < types.length; i += 1) {
    if (types[i] === kind) return true;
  }
  return false;
}

function within(target: EventTarget | null, selector: string): boolean {
  const el = target as { closest?: (s: string) => unknown } | null;
  return !!el && typeof el.closest === 'function' && !!el.closest(selector);
}

/** Cancels file drags and drops that no drop zone took. Returns the remover. */
export function guardStrayFileDrops(target: DropTarget): () => void {
  const onStray = (e: Event) => {
    const drag = e as DragEvent;
    const types = drag.dataTransfer?.types;
    if (drag.defaultPrevented || !drag.dataTransfer || !carries(types, 'Files')) return;
    if (within(drag.target, FILE_INPUT)) return;
    if ((carries(types, 'text/plain') || carries(types, 'text/uri-list')) && within(drag.target, TEXT_ENTRY)) return;
    drag.preventDefault();
    if (drag.type === 'dragover') drag.dataTransfer.dropEffect = 'none';
  };
  target.addEventListener('dragover', onStray);
  target.addEventListener('drop', onStray);
  return () => {
    target.removeEventListener('dragover', onStray);
    target.removeEventListener('drop', onStray);
  };
}
