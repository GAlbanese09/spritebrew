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
 * becomes a line feed first. Draft 9 (spec 4.1, ENG -085) keeps four
 * cases that only join visible text; see keepJoiner.
 */
const STRIP_ONE = /^[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2028\u2029]$/u;

const ZWJ = 0x200d;
const ZWNJ = 0x200c;
const VS15 = 0xfe0e;
const VS16 = 0xfe0f;
const WAVING_BLACK_FLAG = 0x1f3f4;
const CANCEL_TAG = 0xe007f;
/** The three RGI subdivision flags' tag letters: England, Scotland, Wales. */
const FLAG_TAGS = ['gbeng', 'gbsct', 'gbwls'].map((s) => [...s].map((ch) => 0xe0000 + ch.charCodeAt(0)));

const PICTOGRAPH = /^\p{Extended_Pictographic}$/u;
const EMOJI = /^\p{Emoji}$/u;
const EMOJI_MODIFIER = /^\p{Emoji_Modifier}$/u;
/** A letter of the Arabic script or an Indic script (Script_Extensions). */
const JOINING_LETTER =
  /^(?=\p{L})[\p{scx=Arab}\p{scx=Deva}\p{scx=Beng}\p{scx=Guru}\p{scx=Gujr}\p{scx=Orya}\p{scx=Taml}\p{scx=Telu}\p{scx=Knda}\p{scx=Mlym}\p{scx=Sinh}]$/u;

const is = (re: RegExp, c: number | undefined) => c !== undefined && re.test(String.fromCodePoint(c));

/** Where each kept flag's tag characters sit: exact whole sequences only. */
function flagTagSpots(cps: number[]): Set<number> {
  const spots = new Set<number>();
  for (let i = 0; i < cps.length; i++) {
    if (cps[i] !== WAVING_BLACK_FLAG) continue;
    for (const letters of FLAG_TAGS) {
      const end = i + 1 + letters.length;
      if (letters.every((c, k) => cps[i + 1 + k] === c) && cps[end] === CANCEL_TAG) {
        for (let k = i + 1; k <= end; k++) spots.add(k);
        break;
      }
    }
  }
  return spots;
}

/** The emoji that ends at i, as Unicode's emoji ZWJ sequences count one:
 *  a pictograph, alone or with its own U+FE0F or skin tone modifier. */
function emojiEndsAt(cps: number[], i: number): boolean {
  if (is(PICTOGRAPH, cps[i])) return true;
  if (cps[i] === VS16) return is(PICTOGRAPH, cps[i - 1]) && is(EMOJI, cps[i - 1]);
  return is(EMOJI_MODIFIER, cps[i]) && is(PICTOGRAPH, cps[i - 1]);
}

/**
 * Draft 9's four kept cases, each decided on its unremoved neighbours, so
 * a doubled joiner or selector, or one at either end, joins nothing and goes:
 * one U+200D between two emoji; one U+200C between two Arabic or Indic
 * letters; one U+FE0E or U+FE0F right after an Emoji character; and the tag
 * characters of the three RGI subdivision flags, as exact whole sequences.
 */
function keepJoiner(cps: number[], i: number, flagSpots: Set<number>): boolean {
  const c = cps[i];
  if (c === ZWJ) return emojiEndsAt(cps, i - 1) && is(PICTOGRAPH, cps[i + 1]);
  if (c === ZWNJ) return is(JOINING_LETTER, cps[i - 1]) && is(JOINING_LETTER, cps[i + 1]);
  if (c === VS15 || c === VS16) return is(EMOJI, cps[i - 1]);
  return flagSpots.has(i);
}

function strip(text: string): string {
  const cps = [...text].map((ch) => ch.codePointAt(0) as number);
  const flagSpots = flagTagSpots(cps);
  let out = '';
  for (let i = 0; i < cps.length; i++) {
    const c = cps[i];
    if (c !== 0x0a && is(STRIP_ONE, c) && !keepJoiner(cps, i, flagSpots)) continue;
    out += String.fromCodePoint(c);
  }
  return out;
}

/** A character a person can see: a letter, digit, mark of punctuation or
 *  symbol that is not one of the blank-looking ones. */
const VISIBLE_RE = /[\p{L}\p{N}\p{P}\p{S}]/u;
const BLANK_LOOKING = new Set([0x2800, 0xfffc, 0x3164, 0xffa0, 0x115f, 0x1160]);

export function cleanBody(raw: string): string {
  return strip(raw.replace(/\r\n?/g, '\n')).trim();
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
