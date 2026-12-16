/**
 * The support inbox's bounds on what a person sends (specs/support-inbox.md
 * draft 8, 4.1): the seven kinds, the body, the page it came from, and the
 * browser family read from the request. Pure; the routes refuse anything out
 * of bounds before the store is touched.
 */

/** The seven kinds, stored by code, shown by label. A message may have none. */
export const INBOX_KINDS = [
  { code: 'bug', label: 'Bug' },
  { code: 'feature', label: 'Feature request' },
  { code: 'style', label: 'Style request' },
  { code: 'feedback', label: 'General feedback' },
  { code: 'question', label: 'Question / need help' },
  { code: 'refund', label: 'Refund' },
  { code: 'delete', label: 'Delete my account or data' },
] as const;

export type InboxKind = (typeof INBOX_KINDS)[number]['code'];

const KIND_CODES: ReadonlySet<string> = new Set(INBOX_KINDS.map((k) => k.code));

/** The kind a request names: a code, `null` for none (absent, null or ""),
 *  or `undefined` when it names anything else, which is refused. */
export function parseKind(value: unknown): InboxKind | null | undefined {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'string' && KIND_CODES.has(value)) return value as InboxKind;
  return undefined;
}

export function kindLabel(kind: string | null): string {
  return INBOX_KINDS.find((k) => k.code === kind)?.label ?? 'No kind';
}

/** At most this many Unicode code points, the same count the box shows. */
export const BODY_MAX = 4000;

/**
 * Removed before anything else (AUDIT r1 M2): every control character but
 * the line feed, every format character, and every default-ignorable code
 * point, the ones above U+FFFF included (the tag block, the variation
 * selectors), and the line and paragraph separators. A carriage return
 * becomes a line feed first.
 */
const STRIP_RE = /(?![\n])[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2028\u2029]/gu;

/** A character a person can see: a letter, digit, mark of punctuation or
 *  symbol that is not one of the blank-looking ones. */
const VISIBLE_RE = /[\p{L}\p{N}\p{P}\p{S}]/u;
const BLANK_LOOKING = new Set([0x2800, 0xfffc, 0x3164, 0xffa0, 0x115f, 0x1160]);

export function cleanBody(raw: string): string {
  return raw.replace(/\r\n?/g, '\n').replace(STRIP_RE, '').trim();
}

function hasVisible(text: string): boolean {
  for (const ch of text) {
    if (!BLANK_LOOKING.has(ch.codePointAt(0) as number) && VISIBLE_RE.test(ch)) return true;
  }
  return false;
}

export function codePoints(text: string): number {
  let n = 0;
  for (const ch of text) {
    void ch;
    n++;
  }
  return n;
}

export type BodyCheck = { ok: true; body: string } | { ok: false; reason: 'empty' | 'too_long' | 'not_text' };

/** The body as stored, or why it is refused. */
export function checkBody(value: unknown): BodyCheck {
  if (typeof value !== 'string') return { ok: false, reason: 'not_text' };
  const body = cleanBody(value);
  if (!body || !hasVisible(body)) return { ok: false, reason: 'empty' };
  if (codePoints(body) > BODY_MAX) return { ok: false, reason: 'too_long' };
  return { ok: true, body };
}

/** The app's pages a message can come from (src/app's routes). */
const SOURCE_PAGE_RE =
  /^\/(?:|buy-tokens|editor|export|gallery|generate|messages|preview|privacy|refund-policy|resize|terms|updates|upload)$/;

/** The longest page path kept (the table checks the same). */
export const SOURCE_PAGE_MAX = 100;

/** The page a message came from: a path on the list, at most 100
 *  characters, `null` when absent, `undefined` when refused. Stored and
 *  shown as text, never as a link. */
export function parseSourcePage(value: unknown): string | null | undefined {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || value.length > SOURCE_PAGE_MAX) return undefined;
  return SOURCE_PAGE_RE.test(value) ? value : undefined;
}

/** "Chrome, desktop", from the request's own User-Agent; never sent by the page. */
export function sourceClientOf(userAgent: string | null): string {
  const ua = userAgent ?? '';
  let family = 'Other';
  if (/Edg(?:e|A|iOS)?\//.test(ua)) family = 'Edge';
  else if (/Firefox\/|FxiOS\//.test(ua)) family = 'Firefox';
  else if (/Chrome\/|CriOS\//.test(ua)) family = 'Chrome';
  else if (/Safari\//.test(ua)) family = 'Safari';
  const phone = /iPhone|iPod|Mobi|Android.*Mobile/.test(ua);
  return `${family}, ${phone ? 'phone' : 'desktop'}`;
}

/** "IN 7K2Q9XMA": eight characters with no 0, O, 1, I or L. */
const SHORT_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

export function newShortId(random: (n: number) => Uint8Array = randomBytes): string {
  // 31 letters; reject bytes past 248 so each letter is equally likely.
  let out = '';
  while (out.length < 8) {
    for (const b of random(16)) {
      if (b < 248 && out.length < 8) out += SHORT_ALPHABET[b % 31];
    }
  }
  return out;
}

export function isShortId(value: unknown): value is string {
  return typeof value === 'string' && /^[2-9A-HJKMNP-Z]{8}$/.test(value);
}

export function newId(random: (n: number) => Uint8Array = randomBytes): string {
  return Array.from(random(16), (b) => b.toString(16).padStart(2, '0')).join('');
}

function randomBytes(n: number): Uint8Array {
  const bytes = new Uint8Array(n);
  crypto.getRandomValues(bytes);
  return bytes;
}

/** A client key: the page's own random key for one send, 8 to 64 safe characters. */
export function isClientKey(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(value);
}
