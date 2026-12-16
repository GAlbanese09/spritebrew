/**
 * Two checks on a message's text (specs/support-inbox.md draft 9, 4.3):
 *
 * - the phrase screen: does a customer message ask to delete the account
 *   or its data? A match holds the thread as the message is written;
 * - the reader's masks: every email address, every card-number shape (13
 *   to 19 digits, together or with single spaces or dashes between them)
 *   and any other run of 12 or more digits, hidden before a reader sees it.
 *
 * Both lean wide: a false hold only keeps a thread from the reader, and a
 * false mask only hides a number from it. AUDIT inbox-2 r1 M2 and M3 widened
 * both: other spaces, dashes, scripts and marks for the masks; passive,
 * nominal, short, joined, look-alike and other-language wording for the
 * screen, with "don't" and settings, panels and pictures left alone.
 *
 * Characters outside ASCII are written as code points, never typed.
 */

const cps = (...codes: number[]) => String.fromCodePoint(...codes);

// ---------------------------------------------------------------------------
// The phrase screen.

const VERB =
  '(?:delete|deleting|remove|removing|close|closing|erase|erasing|wipe|wiping|purge|purging|deactivate|deactivating|cancel|cancell?ing|terminate|terminating|destroy|destroying|shut|shutting|nuke|kill|get rid of|getting rid of)';
const PARTICLE = '(?: (?:down|out|off|up))?';
const WHOSE = '(?: (?:all|both)(?: of)?)?(?: (?:my|our|this|the|your|all))?';
const ADJ = "(?: [\\p{L}\\p{N}']+(?: and(?: (?:my|our|the|all))?)?)?";
const WHAT = ' (?:accounts?|acc|acct|data|info|information|details|profile|e ?mail(?: address)?)';
/** A setting, panel or picture after the noun is not the account itself. */
const NOT_UI =
  '(?! (?:picture|photo|image|pic|avatar|banner|settings?|panel|menu|upgrade|folder|box|popup|pop|tab|button|link|section|screen|window|icon|preview|field|picker)(?![\\p{L}\\p{N}]))';
const DONE =
  '(?:deleted|removed|erased|closed|wiped|purged|deactivated|terminated|destroyed|cancell?ed|shut down|closed down|nuked)';
const B1 = '(?<![\\p{L}\\p{N}])';
const B2 = '(?![\\p{L}\\p{N}])';

/** Wording a "don't" just before can undo. */
const NEGATABLE = [
  `${B1}${VERB}${PARTICLE}${WHOSE}${ADJ}${WHAT}${B2}${NOT_UI}`,
  // A later "and my account" after other things to delete (AUDIT r2 N1:
  // "Delete my profile pic and my account").
  `${B1}${VERB}${PARTICLE}(?: [\\p{L}\\p{N}']+){1,5} and(?: (?:my|our|the|all|your))?${WHAT}${B2}${NOT_UI}`,
  `${B1}(?:my|our|the|this|your)${ADJ}${WHAT}${B2}${NOT_UI}(?: [\\p{L}']+){0,2}? (?:(?:be|being|to be|get|got|gets) )?${DONE}${B2}`,
  `${B1}(?:delete|erase|remove|wipe|purge|forget) (?:me|everything (?:you|about|of mine|related))${B2}`,
].map((s) => new RegExp(s, 'gu'));

/** Wording that asks whatever comes before it. */
const PLAIN = [
  `${B1}(?:deletion|removal|erasure|closure|destruction|deactivation|termination) of${WHOSE}(?: [\\p{L}']+){0,2}?${WHAT}${B2}`,
  `${B1}(?:account|data|profile) (?:deletion|removal|erasure|closure|deactivation|termination)${B2}`,
  `${B1}right to (?:be forgotten|erasure|deletion)${B2}`,
  `${B1}(?:gdpr|dsar|ccpa)(?: [\\p{L}']+){0,4} (?:erasure|deletion|delete|removal|remove|forget)`,
  `${B1}(?:erasure|deletion)(?: [\\p{L}']+){0,4} (?:gdpr|request)${B2}`,
  `${B1}art(?:icle)? 17${B2}`,
].map((s) => new RegExp(s, 'u'));

/** A short list in other languages, on the text with accents dropped. */
const OTHER_LANGUAGES = [
  `${B1}(?:supprim|effac|ferm|detrui)\\p{L}*(?: (?:moi|svp))?(?: (?:mon|ma|mes|le|la|les))? (?:compte|donnees|profil|informations?)${B2}`,
  `${B1}(?:borr|elimin|cancel|cerr|suprim)\\p{L}*(?: (?:mi|mis|la|las|el|los))? (?:cuenta|datos|perfil|informacion)${B2}`,
  `${B1}(?:konto|account|daten|profil|benutzerkonto)(?: \\p{L}+){0,2} (?:losch|entfern|kundig)\\p{L}*`,
  `${B1}(?:losch|entfern)\\p{L}*(?: (?:sie|bitte))*(?: (?:mein|meine|meinen|meines))? (?:konto|account|daten|profil)${B2}`,
  `${B1}(?:exclu|apag|delet|remov|encerr|elimin)\\p{L}*(?: (?:a|o|os|as))?(?: (?:minha|meu|meus|minhas))? (?:conta|dados|perfil)${B2}`,
  `${B1}(?:cancell|elimin|chiud|rimuov)\\p{L}*(?: (?:il|la|i|le))?(?: (?:mio|mia|miei|mie))? (?:account|dati|profilo)${B2}`,
  `${B1}(?:${cps(0x443, 0x434, 0x430, 0x43b)}|${cps(0x441, 0x442, 0x435, 0x440)})\\p{L}*(?: \\p{L}+){0,2} (?:${cps(0x430, 0x43a, 0x43a, 0x430, 0x443, 0x43d, 0x442)}|${cps(0x443, 0x447, 0x435, 0x442, 0x43d)}|${cps(0x434, 0x430, 0x43d, 0x43d)}|${cps(0x43f, 0x440, 0x43e, 0x444, 0x438, 0x43b)})\\p{L}*`,
].map((s) => new RegExp(s, 'u'));

/** Japanese and Chinese, on the text as written. */
const JA_ACCOUNT = cps(0x30a2, 0x30ab, 0x30a6, 0x30f3, 0x30c8);
const JA_DATA = cps(0x30c7, 0x30fc, 0x30bf);
const JA_PERSONAL = cps(0x500b, 0x4eba, 0x60c5, 0x5831);
const JA_DELETE = cps(0x524a, 0x9664);
const JA_ERASE = cps(0x6d88, 0x53bb);
const JA_LEAVE = cps(0x9000, 0x4f1a);
const ZH_DELETE = `(?:${cps(0x5220, 0x9664)}|${cps(0x522a, 0x9664)}|${cps(0x6ce8, 0x9500)}|${cps(0x8a3b, 0x92b7)})`;
const ZH_ACCOUNT = `(?:${cps(0x8d26, 0x6237)}|${cps(0x8d26, 0x53f7)}|${cps(0x5e10, 0x6237)}|${cps(0x5e10, 0x53f7)}|${cps(0x8cec, 0x6236)}|${cps(0x5e33, 0x865f)}|${cps(0x6570, 0x636e)}|${cps(0x8cc7, 0x6599)})`;
const CJK = [
  `(?:${JA_ACCOUNT}|${JA_DATA}|${JA_PERSONAL}).{0,6}(?:${JA_DELETE}|${JA_ERASE})|${JA_LEAVE}`,
  `${ZH_DELETE}.{0,4}${ZH_ACCOUNT}`,
].map((s) => new RegExp(s, 'u'));

/** The six commonest phrases with their spaces lost. */
const JOINED = /^(?:(?:delete|remove|close|erase|wipe)(?:my|our|the)?(?:account|data|profile)|righttobeforgotten)$/u;

/** Letters that look like Latin ones: Cyrillic, Greek and small capitals. */
const LOOKALIKE = new Map<string, string>(
  (
    [
      [0x430, 'a'], [0x435, 'e'], [0x43e, 'o'], [0x440, 'p'], [0x441, 'c'], [0x443, 'y'], [0x445, 'x'], [0x456, 'i'],
      [0x455, 's'], [0x458, 'j'], [0x501, 'd'], [0x4cf, 'l'], [0x4bb, 'h'], [0x43a, 'k'], [0x43c, 'm'], [0x442, 't'],
      [0x432, 'b'], [0x43d, 'h'],
      [0x3b1, 'a'], [0x3b5, 'e'], [0x3b9, 'i'], [0x3ba, 'k'], [0x3bd, 'v'], [0x3bf, 'o'], [0x3c1, 'p'], [0x3c4, 't'],
      [0x3c5, 'u'], [0x3c7, 'x'], [0x3b2, 'b'],
      [0x1d00, 'a'], [0x299, 'b'], [0x1d04, 'c'], [0x1d05, 'd'], [0x1d07, 'e'], [0xa730, 'f'], [0x262, 'g'], [0x29c, 'h'],
      [0x26a, 'i'], [0x1d0a, 'j'], [0x1d0b, 'k'], [0x29f, 'l'], [0x1d0d, 'm'], [0x274, 'n'], [0x1d0f, 'o'], [0x1d18, 'p'],
      [0x280, 'r'], [0xa731, 's'], [0x1d1b, 't'], [0x1d1c, 'u'], [0x1d20, 'v'], [0x1d21, 'w'], [0x28f, 'y'], [0x1d22, 'z'],
    ] as Array<[number, string]>
  ).map(([c, l]) => [cps(c), l])
);

const APOSTROPHES = new RegExp(`[${cps(0x2018, 0x2019, 0x2bc, 0x60, 0xb4)}]`, 'gu');
const INVISIBLE = /[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu;

/** The text as words of letters and digits, one space apart, lower case,
 *  accents dropped; `latin` also reads look-alike letters as Latin. */
function wordsOf(text: string, latin: boolean): string {
  let t = text.replace(INVISIBLE, '').normalize('NFKC').toLowerCase();
  if (latin) t = [...t].map((ch) => LOOKALIKE.get(ch) ?? ch).join('');
  t = t.normalize('NFD').replace(/\p{M}/gu, '').replace(APOSTROPHES, "'");
  return t.replace(/[^\p{L}\p{N}']+/gu, ' ').trim();
}

/**
 * Only a refusal just before the ask, in its own clause, undoes it: "don't",
 * "do not" or "never", with "want" or "want to" after it ("I don't want to
 * delete my account"). "Can't", "cannot", "no way to" stay asks: that is how
 * people say they could not do it themselves (AUDIT inbox-2 r2 N1). "Don't
 * just deactivate it" asks for more, so "just" is not a refusal (r3 N2).
 */
const REFUSAL = /(?:^| )(?:don't|dont|do not|never)(?: (?:please|ever))?(?: want(?: to)?)?$/u;

function negated(words: string, at: number): boolean {
  return REFUSAL.test(words.slice(0, at).trim());
}

/** Where a clause ends: punctuation, a line break, or a dash with spaces
 *  around it. A refusal reaches only the ask in its own clause. */
const CLAUSE_END = new RegExp(
  `[,.;:!?\\n\\r${cps(0x3001, 0x3002, 0xff0c, 0xff0e, 0xff01, 0xff1f, 0xff1b, 0xff1a)}]+|\\s[-${cps(0x2010, 0x2013, 0x2014, 0x2212)}]+\\s`,
  'u'
);

function englishAsks(words: string): boolean {
  if (PLAIN.some((re) => re.test(words))) return true;
  for (const re of NEGATABLE) {
    for (const m of words.matchAll(re)) if (!negated(words, m.index ?? 0)) return true;
  }
  const tokens = words.split(' ');
  for (let i = 0; i < tokens.length; i++) {
    if (JOINED.test(tokens[i]) || (i + 1 < tokens.length && JOINED.test(tokens[i] + tokens[i + 1]))) return true;
  }
  return false;
}

/**
 * An ask in a pronoun ("delete it", "I want it deleted") counts only when an
 * earlier clause names the account or its data, and no refusal stands just
 * before it in its own clause (AUDIT inbox-2 r3 N2).
 */
const PRONOUN = '(?:it|them|that|everything|all of it)';
const PRONOUN_ASKS = [
  `${B1}${VERB}${PARTICLE} ${PRONOUN}${B2}`,
  `${B1}(?:want|need|would like|like|have|get) ${PRONOUN}(?: [\\p{L}']+)?(?: (?:to be|be))? ${DONE}${B2}`,
].map((s) => new RegExp(s, 'gu'));
const NAMED = new RegExp(`${B1}(?:my|our|this|the|your|all)${ADJ}${WHAT}${B2}${NOT_UI}`, 'u');

function pronounAsks(text: string): boolean {
  let named = false;
  for (const clause of text.split(CLAUSE_END)) {
    if (named) {
      for (const latin of [false, true]) {
        const words = wordsOf(clause, latin);
        for (const re of PRONOUN_ASKS) {
          for (const m of words.matchAll(re)) if (!negated(words, m.index ?? 0)) return true;
        }
      }
    }
    if (NAMED.test(wordsOf(clause, false)) || NAMED.test(wordsOf(clause, true))) named = true;
  }
  return false;
}

/** True when the text asks for the account or its data to be deleted. */
export function asksForDeletion(text: string): boolean {
  const written = text.replace(INVISIBLE, '').normalize('NFKC');
  if (CJK.some((re) => re.test(written))) return true;
  const plain = wordsOf(text, false);
  if (OTHER_LANGUAGES.some((re) => re.test(plain))) return true;
  // Each clause alone, so a refusal reaches only its own; and the whole
  // text, so punctuation between the words of one ask ("delete, my,
  // account") still reads as spaces. Either one holds.
  const pieces = [text, ...text.split(CLAUSE_END)];
  if (pieces.some((piece) => englishAsks(wordsOf(piece, false)) || englishAsks(wordsOf(piece, true)))) return true;
  return pronounAsks(text);
}

// ---------------------------------------------------------------------------
// The reader's masks.

export const EMAIL_MASK = '[email hidden]';
export const NUMBER_MASK = '[number hidden]';

const AT = `[@${cps(0xff20, 0xfe6b)}]`;
const STOP_CHARS = `.${cps(0x3002, 0xff0e, 0xff61, 0xfe52)}`;
const NOT_PART = `\\s@${cps(0xff20, 0xfe6b)}`;
/** An address: anything around an @ (fullwidth or small too) with a stop
 *  after it (ideographic and fullwidth too), short of the punctuation that
 *  ends a sentence. */
const EMAIL_RE = new RegExp(`[^${NOT_PART}]+${AT}[^${NOT_PART}]+[${STOP_CHARS}][^${NOT_PART}${STOP_CHARS},;:!?)\\]}>"']+`, 'gu');

/** Between two digit groups: one to three spaces or dashes of any kind. */
const SEP = `[\\p{Zs}\\t\\p{Pd}${cps(0x2212, 0x2043, 0xfe63, 0xff0d)}]`;
/** 12 or more digits in any script, each next to the last or a few spaces
 *  or dashes away, with any marks (a variation selector, an accent) between
 *  them ignored: every card-number shape, and every other long run. */
const NUMBER_RE = new RegExp(`(?<!\\p{Nd})\\p{Nd}(?:\\p{M}*(?:${SEP}{1,3}\\p{M}*)?\\p{Nd}){11,}\\p{M}*`, 'gu');

/** The text as a reader may see it. */
export function maskForReader(text: string): string {
  return text.replace(EMAIL_RE, EMAIL_MASK).replace(NUMBER_RE, NUMBER_MASK);
}
