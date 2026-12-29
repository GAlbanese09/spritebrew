/**
 * Prompt help for Animate's motion box (DESIGN, design/tickets/prompt-help-v1a.md;
 * HQ 2026-11-11-075). The picture decides which way an animation goes; the
 * motion text cannot. People still type directions there and spend tokens
 * on a result that ignores them, so the form says so as they type.
 *
 * Pure, no network: small word lists matched in the browser. A false alarm
 * costs one line of text, never tokens, and nothing here blocks Generate.
 * Tested in scripts/motion-words-test.mjs.
 */

import { actionPromptStyle } from './animateConfig';
import { getTokenCost } from './styleRegistry';

/** The words name an action the picked one will not make (DESIGN's ticket
 *  design/tickets/motion-mismatch.md, part A): the action picked, the
 *  action that makes it ('none' when no set action does), and the words as
 *  the person typed them. */
export interface MotionMismatch {
  action: string;
  mismatch: MotionTarget;
  word: string;
}

/** What the motion text asks for that an animation cannot do: another
 *  action (it wins), more than one direction, or a direction; on Custom
 *  Action, one or two words ('short'). */
export type MotionCatch = MotionMismatch | 'directions' | 'direction' | 'short' | null;

/** The actions whose result keeps the way the picture faces, so a direction
 *  word in the motion text is ignored. The others (crouch, destroy, subtle
 *  motion, a custom action) get no direction line. */
export const DIRECTION_ACTIONS: readonly string[] = ['walking', 'idle', 'attack', 'jump'];

/** Asking for more than one direction in so many words, on any action.
 *  "left and right" and "front and back" are not here: they are often
 *  about legs. "4-angle" is the style's own name; the plural ("4 angles")
 *  is with the looser ways below (DESIGN, room 2026-11-14-058). */
const DIRECTIONS_PATTERNS: readonly RegExp[] = [
  /\b(?:8|eight|4|four|16|sixteen)[ -]?direction(?:al|s)?\b/,
  /\bmulti[ -]?direction(?:al|s)?\b/,
  /\b(?:4|four)[ -]?angle\b/,
  /\b(?:4|8|16)[ -]?dirs?\b/,
];

/** Looser ways to ask for many directions. On Walk and Idle they are about
 *  facing; on the other actions they are usually about the motion itself
 *  ("pieces fly in all directions", "360 flip", "rotating blade", "8-way
 *  shot", "turnaround kick"), so they count only on these two (DESIGN, room
 *  2026-11-14-028 and the round 2 rulings). */
export const LOOSE_DIRECTIONS_ACTIONS: readonly string[] = ['walking', 'idle'];
const LOOSE_DIRECTIONS_PATTERNS: readonly RegExp[] = [
  /\b(?:all|every|both|multiple) directions?\b/,
  /\brotat(?:e|es|ed|ing|ion)\b/,
  /\b360\b/,
  /\b(?:2|two|4|four|8|eight|16|sixteen)[ -]?ways?\b/,
  /\b(?:2|two|4|four|8|eight|16|sixteen)[ -]?angles?\b/,
  /\bturn-?arounds?\b/,
  /\b(?:side|front|back)[ -]?views\b/,
  // "in two directions", "several directions": a number word, as ruled (DESIGN, room 2026-11-14-320).
  /\b(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|several)[ -]directions\b/,
  // "{n} views", "{n} angles", any n; never the "4" of "3/4 views".
  /(?:^|[^/\d.])\b(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|several|multiple|[2-9]|[1-9]\d+)[ -]?(?:views|angles)\b/,
];

/** A list of views: three or more of front, side, back, left and right
 *  ("front, side, back"), or two with "views" or "angles" after them
 *  ("front and side views"). Two alone are already ruled (a pair, a body
 *  side, legs), and "sides" does not count (DESIGN, room 2026-11-15-021).
 *  "side to side", "back and forth" and "to and fro" are motions and are
 *  set aside first. */
const VIEW_WORD = '(?:front|side|back|left|right)';
const VIEW_JOIN = '(?:, (?:and )?|,| and )';
const VIEW_LISTS: readonly RegExp[] = [
  new RegExp(`\\b${VIEW_WORD}(?:${VIEW_JOIN}${VIEW_WORD}\\b){2,}`),
  new RegExp(`\\b${VIEW_WORD}${VIEW_JOIN}${VIEW_WORD}[ -]?(?:views|angles)\\b`),
];
const MOTION_PHRASES = /\b(?:side[ -]to[ -]side|back[ -]and[ -]forth|to[ -]and[ -]fro)\b/g;

/** A pair of sides is a motion, not a way to face: "slash from left to
 *  right", "sways left and right". On these actions the pair is set aside
 *  before the direction test; a single side ("attack from the left") still
 *  counts. "side to side" and "back and forth" hold no direction word, so
 *  they need no pattern here; the test keeps them quiet. On Walk a pair still counts:
 *  pacing left and right needs both facings (DESIGN, room 2026-11-14-169). */
export const PAIR_QUIET_ACTIONS: readonly string[] = ['idle', 'attack', 'jump'];
const SIDE_PAIRS = /\b(?:left|right)[ -](?:to|and)[ -](?:left|right)\b/g;

/** A side of the body is not a direction: "right hand", "left legs",
 *  "right-handed", "left-legged", "left hook", "left front paw", "right
 *  upper arm", "left and right arms". The words before it (up to three,
 *  never a side themselves) are taken with it (see TRAVEL_VERBS). A part followed by a place ("to the
 *  right hand side", "the right-hand corner") is a direction and is left
 *  in. */
const BODY_SIDE = /((?:\b(?!(?:left|right) )[a-z]+ ){0,3})\b(?:left|right)(?: and (?:left|right))?[ -]+(?:(?:front|back|hind|upper|lower)[ -]+)?(?:hand|arm|leg|legged|foot|feet|eye|ear|fist|knee|shoulder|wing|claw|paw|hook|jab|uppercut|kick|wrist|elbow|hip|palm|finger|thumb|heel|toe|horn|tentacle|fin|hoof|tail|punch|cross|talon)(?:s|es|ed|d)?\b(?![ -]+(?:side|corner|edge|wall|lane|half)\b)/g;

/** Verbs of travel. After one, with up to two words between, "left" or
 *  "right" is where the character goes, whatever follows: "walk left arms
 *  swinging" and "walks slowly left arms swinging" are directions, "raises
 *  left arm" is not. A miss costs the person tokens; a false alarm ("moves
 *  left arm") costs a line of text (DESIGN, room 2026-11-14-058). */
const TRAVEL_VERBS: readonly string[] = [
  'walk', 'walks', 'walked', 'walking', 'run', 'runs', 'ran', 'running', 'move', 'moves', 'moved', 'moving',
  'go', 'goes', 'went', 'going', 'step', 'steps', 'stepped', 'stepping', 'march', 'marches', 'marched', 'marching',
  'dash', 'dashes', 'dashed', 'dashing', 'jump', 'jumps', 'jumped', 'jumping', 'hop', 'hops', 'hopped', 'hopping',
  'leap', 'leaps', 'leaped', 'leapt', 'leaping', 'sneak', 'sneaks', 'sneaked', 'snuck', 'sneaking',
  'creep', 'creeps', 'crept', 'creeping', 'crawl', 'crawls', 'crawled', 'crawling',
  'stride', 'strides', 'strode', 'striding', 'sprint', 'sprints', 'sprinted', 'sprinting',
  'slide', 'slides', 'slid', 'sliding', 'roll', 'rolls', 'rolled', 'rolling', 'dodge', 'dodges', 'dodged', 'dodging',
  'strafe', 'strafes', 'strafed', 'strafing', 'float', 'floats', 'floated', 'floating',
  'fly', 'flies', 'flew', 'flying', 'swim', 'swims', 'swam', 'swum', 'swimming',
  'pace', 'paces', 'paced', 'pacing', 'jog', 'jogs', 'jogged', 'jogging',
  'wander', 'wanders', 'wandered', 'wandering', 'trot', 'trots', 'trotted', 'trotting',
];
const afterTravel = (before: string): boolean => before.split(' ').some((word) => TRAVEL_VERBS.includes(word));

/** Verbs of the body. Up or down right after one is the motion ("sits
 *  down", "bobbing up and down"), even with a verb of travel before it
 *  (DESIGN, room 2026-11-14-320). */
const BODY_VERBS: readonly string[] = [
  'sit', 'sits', 'sat', 'sitting', 'bob', 'bobs', 'bobbed', 'bobbing', 'bounce', 'bounces', 'bounced', 'bouncing',
  'crouch', 'crouches', 'crouched', 'crouching', 'look', 'looks', 'looked', 'looking',
  'kneel', 'kneels', 'knelt', 'kneeled', 'kneeling', 'duck', 'ducks', 'ducked', 'ducking',
];

/** On Walk, a verb of travel and then (up to two words between) "up",
 *  "down" or "away", a compass word, "diagonally", or a way of pacing
 *  ("back and forth", "side to side") is a direction too: up and down are
 *  two of the four ways a top-down walk goes. Walk only: "jump up" on Jump
 *  is the jump itself (DESIGN, rooms 2026-11-14-169 and -320). */
const COMPASS = '(?:north|south|east|west|northeast|northwest|southeast|southwest|north-east|north-west|south-east|south-west)(?:wards?)?';
const TRAVEL_AT = new RegExp(`\\b(?:${TRAVEL_VERBS.join('|')})(?= )`, 'g');
// After the verb, none, one or two words, then the way it goes. Each count is
// tried at each verb, so "walks up looking down" is caught by "walks up"
// even though "walks up looking down" itself is the body's (AUDIT, v1a step 3 r1, M1).
const TRAVEL_WAYS = [0, 1, 2].map((words) => new RegExp(`((?: [a-z]+){${words}}) (up|down|away|upwards?|downwards?|${COMPASS}|diagonal(?:ly)?|back[ -]and[ -]forth|to[ -]and[ -]fro|side[ -]to[ -]side)\\b`, 'y'));
function travelsOnWalk(t: string): boolean {
  for (const verb of t.matchAll(TRAVEL_AT)) {
    for (const way of TRAVEL_WAYS) {
      way.lastIndex = (verb.index ?? 0) + verb[0].length;
      const m = way.exec(t);
      if (!m) continue;
      const last = m[1].split(' ').pop() ?? '';
      if (/^(?:up|down)/.test(m[2]) && BODY_VERBS.includes(last)) continue;
      return true;
    }
  }
  return false;
}

/** More ways to go on Walk, with or without a verb of travel: slopes and
 *  stairs (the generator draws flat ground), a mirrored walk, the other way
 *  (DESIGN, room 2026-11-14-320). */
const WALK_ONLY_PATTERNS: readonly RegExp[] = [
  /\b(?:uphill|downhill|upstairs|downstairs)\b/,
  /\b(?:up|down) (?:the stairs|stairs|a hill|the hill|a slope|the slope)\b/,
  /\bmirrored\b/,
  /\bopposite[ -]directions?\b/,
  /\bthe other way\b/,
  // Table B's row for "from behind" names Idle only: on Walk it still counts alone, as on main
  // (DESIGN, room 2026-11-14-320; AUDIT, v1a step 3 r1, M2).
  /\bfrom behind\b/,
];

/** Where the character is seen from. On Walk and Idle that is a way to
 *  face; on Attack "strike from the side" is the motion. Here "from behind"
 *  counts only beside a word for seeing: "wind from behind" is the motion on
 *  Idle (DESIGN, room 2026-11-14-320). On Walk it counts alone (WALK_ONLY_PATTERNS). */
export const SEEN_FROM_ACTIONS: readonly string[] = ['walking', 'idle'];
const SEEN_FROM_PATTERNS: readonly RegExp[] = [
  /\b(?:seen|viewed|shown|views?) from behind\b/,
  /\bfrom behind[ -]views?\b/,
  /\bfrom (?:the|one|either|a) side\b/,
  /\bside[ -]?profile\b/,
  /\btop[ -]?down\b/,
  /\bisometric\b/,
  /\b(?:3\/4|three[ -]quarters?)[ -]?views?\b/,
  /\bprofile[ -]?views?\b/,
];

/** Direction words and phrases, whole words only, on all four actions. */
const DIRECTION_PATTERNS: readonly RegExp[] = [
  /\b(?:left|right)(?:wards?)?\b/,
  /\bsideways?\b/,
  /\bto (?:the|one|either|a) side\b/,
  /\b(?:side|front|back)[ -]?views?\b/,
  /\btowards?\b/,
  /\bfacing\b/,
];

/** "Forward" and "backward" are a way to go on Walk and Idle; on Attack and
 *  Jump they are the motion ("thrust forward", "forward flip"). A turn with
 *  no side is a motion on Walk and Idle ("head turns"; a side, "turns left",
 *  is caught by its side); on Attack and Jump it still counts (DESIGN, room
 *  2026-11-14-320). */
export const FORWARD_ACTIONS: readonly string[] = ['walking', 'idle'];
const FORWARD_PATTERN = /\b(?:forward|backward)s?\b/;
export const TURN_ACTIONS: readonly string[] = ['attack', 'jump'];
const TURN_PATTERN = /\bturn(?:s|ed|ing)?\b/;

/**
 * What to say about a motion text for an action: another action first, when
 * the words name one the picked action will not make (motionMismatch; the
 * ticket design/tickets/motion-mismatch.md, A6), then the direction lines
 * (motionDirectionCatch), then, on Custom Action, one or two words
 * (shortCatch).
 */
export function motionCatch(text: string, action: string): MotionCatch {
  return motionMismatch(text, action) ?? motionDirectionCatch(text, action) ?? shortCatch(text, action);
}

/** One or two words on Custom Action (design/tickets/custom-action-words.md,
 *  part 1; HQ 2026-12-27-016). Words are counted as the mismatch line counts
 *  them, so a hyphen or underscore splits them; an empty box is left to the
 *  form's own required handling. */
export function shortCatch(text: string, action: string): 'short' | null {
  if (action !== 'custom_action') return null;
  const n = wordsOf(text).length;
  return n >= 1 && n <= 2 ? 'short' : null;
}

/** The direction lines alone (design/tickets/prompt-help-v1a.md): 'directions'
 *  when the text asks for more than one direction (it wins), 'direction' when
 *  it names a direction on an action that keeps the picture's facing, else
 *  null. motionCatch puts the mismatch line first (the ticket's A6). */
export function motionDirectionCatch(text: string, action: string): 'directions' | 'direction' | null {
  // Any run of spaces, tabs, line breaks or underscores reads as one space,
  // and a hyphen with spaces round it as a hyphen, so a phrase on the lists
  // is caught however its words are spaced.
  const t = text.toLowerCase().replace(/[\s_]+/g, ' ').replace(/ ?- ?/g, '-');
  if (DIRECTIONS_PATTERNS.some((p) => p.test(t))) return 'directions';
  if (LOOSE_DIRECTIONS_ACTIONS.includes(action)) {
    if (LOOSE_DIRECTIONS_PATTERNS.some((p) => p.test(t))) return 'directions';
    const withoutMotions = t.replace(MOTION_PHRASES, ' ');
    if (VIEW_LISTS.some((p) => p.test(withoutMotions))) return 'directions';
  }
  if (!DIRECTION_ACTIONS.includes(action)) return null;
  const withoutPairs = PAIR_QUIET_ACTIONS.includes(action) ? t.replace(SIDE_PAIRS, ' ') : t;
  const withoutBodySides = withoutPairs.replace(BODY_SIDE, (side: string, before: string) =>
    afterTravel(before) ? side : `${before} `,
  );
  if (DIRECTION_PATTERNS.some((p) => p.test(withoutBodySides))) return 'direction';
  if (FORWARD_ACTIONS.includes(action) && FORWARD_PATTERN.test(withoutBodySides)) return 'direction';
  if (TURN_ACTIONS.includes(action) && TURN_PATTERN.test(withoutBodySides)) return 'direction';
  if (action === 'walking' && (travelsOnWalk(t) || WALK_ONLY_PATTERNS.some((p) => p.test(t)))) return 'direction';
  if (SEEN_FROM_ACTIONS.includes(action) && SEEN_FROM_PATTERNS.some((p) => p.test(t))) return 'direction';
  return null;
}

/** How long after the last key the line is worked out, so it does not
 *  flicker or get read out on every key: typing has to pause for a second,
 *  so a line never shows, or is read out, while a sentence is still coming
 *  ("the " is one word only for a moment; DESIGN 2026-12-29-313, AUDIT
 *  2026-12-29-310 FU2-L3). Every line in the motion box keeps this one
 *  rhythm. */
export const MOTION_CATCH_DELAY_MS = 1000;

/** A line is read out once. The same line coming back is read out again
 *  only after it has been gone this long, so a word that grows ("turn" to
 *  "turning") is not announced twice. More than four times the pause. */
export const MOTION_SPEAK_AGAIN_MS = 5000;

/** How long the words stay in the read-out element: long enough to be
 *  picked up, then gone, so the line is not found twice on the page. */
export const MOTION_SPOKEN_CLEAR_MS = 1000;

/** The motion box's example text, by action. */
export function motionPlaceholder(action: string): string {
  switch (action) {
    case 'walking': return 'Leave blank, or say how: heavy steps, sneaking, limping';
    case 'idle': return 'Leave blank, or: breathing, cape blowing';
    case 'attack': return 'Leave blank, or: sword swing, punch';
    case 'jump': return 'Leave blank, or: one jump in place';
    case 'crouch': return 'Leave blank, or: slow crouch, one hand on the ground';
    case 'destroy': return 'Leave blank, or: falls backward, then fades';
    case 'subtle_motion': return 'Leave blank, or: cape and hair in the wind';
    // Settled by PILOT's ten runs (design/tickets/custom-action-words.md; HQ 2026-12-27-013).
    // DESIGN's short form (2026-12-29-038): the long one takes five lines and the ticket's fallback four
    // at 390 px, where the box shows three; the short-prompt line keeps the whole sentence.
    case 'custom_action': return 'Required: who it is and what it does, e.g. the armored knight runs';
    default: return 'Leave blank, or a few words';
  }
}

/** The motion box's label. */
export function motionLabel(required: boolean): string {
  return required ? 'How it moves (required for Custom Action)' : 'How it moves (optional)';
}

/** The one help line under the box. */
export const MOTION_HELP = 'Say how it moves, not which way. The way it faces comes from the picture.';

/** The style a side view is made with, and the 4-direction walk's style
 *  (ids in styleRegistry); the lines take their names and costs from there. */
export const SIDE_VIEW_STYLE_ID = 'pro-platformer';
export const FOUR_ANGLE_STYLE_ID = 'anim-4angle-walking';

/** The lines' shared start (generate-pass.md 4.2). */
const IGNORED = 'The animation keeps the way your character faces, so direction words in the motion box are ignored.';

/** The line for a direction word, with "Make a side view" (4.2). */
export const SIDE_LINE = `${IGNORED} To walk sideways, start from a side view.`;

/** The line for left words, with "Make a side view": a new side view faces
 *  right, and the result card's "Face the other way, free" turns it to face
 *  left (4.2, "Left words"; G3, g3-ticket.md 1.7). */
export const LEFT_LINE = `${IGNORED} To walk left, make a side view, then press Face the other way on it.`;

/** The line for a request for more than one direction, with "Open 4-Angle
 *  Walking" (4.2). The 4-direction style draws a new character from text;
 *  it cannot use the person's picture, and the line says so. The cost
 *  follows in brackets, shown with its coin and read with its unit. */
export function directionsLine(styleLabel: string): string {
  return `One animation makes one direction. For each other direction, make a picture of your character facing that way and animate it. For a new character walking 4 ways, ${styleLabel} draws all four from a description`;
}

/** Left words: "left", "leftward", "to the left" (4.2). */
const LEFT_PATTERN = /\bleft(?:ward|wards)?\b/i;
const RIGHT_PATTERN = /\bright(?:ward|wards)?\b/i;
const FRONT_PATTERN = /\b(?:toward(?:s)? the (?:camera|viewer)|facing (?:the )?(?:camera|viewer|front)|front view|from the front)\b/i;

/** The way the motion text asks the character to face or go, as far as a
 *  facing can match it: right, left or front, or null for anything else
 *  (north, away, up a slope). A side of the body ("left arm") is not a
 *  facing, as in motionCatch. */
export function askedFacing(text: string): 'right' | 'left' | 'front' | null {
  const t = text.toLowerCase().replace(BODY_SIDE, (side: string, before: string) => (afterTravel(before) ? side : `${before} `));
  const left = LEFT_PATTERN.test(t);
  const right = RIGHT_PATTERN.test(t);
  if (left && !right) return 'left';
  if (right && !left) return 'right';
  if (!left && !right && FRONT_PATTERN.test(t)) return 'front';
  return null;
}

/** The line under the motion box and its button (4.2), or null.
 *  - "directions": the many-directions line and "Open 4-Angle Walking".
 *  - "action": the words name another action (the ticket's A2), with no
 *    button until part B (after Jan 30, in AnimateForm).
 *  - "direction": none when a handed-over character's facing is known and
 *    the text asks for that same facing; the left line for left words,
 *    otherwise the side line, each with "Make a side view". */
export interface MotionLine {
  kind: 'side' | 'left' | 'directions' | 'action';
  text: string;
  button: 'side-view' | 'four-angle' | null;
}
export function motionLine(
  caught: MotionCatch,
  text: string,
  facing: 'right' | 'left' | 'front' | null,
  fourAngleLabel: string | null
): MotionLine | null {
  if (caught !== null && typeof caught === 'object') return { kind: 'action', text: mismatchLine(caught), button: null };
  if (caught === 'short') return { kind: 'action', text: SHORT_LINE, button: null };
  if (caught === 'directions') {
    return fourAngleLabel === null ? null : { kind: 'directions', text: directionsLine(fourAngleLabel), button: 'four-angle' };
  }
  if (caught !== 'direction') return null;
  const asked = askedFacing(text);
  if (facing !== null && asked === facing) return null;
  if (asked === 'left') return { kind: 'left', text: LEFT_LINE, button: 'side-view' };
  return { kind: 'side', text: SIDE_LINE, button: 'side-view' };
}

// ---------------------------------------------------------------------------
// The motion box names a different action (DESIGN's ticket
// design/tickets/motion-mismatch.md, draft 2, part A; HQ 2026-12-22-219 and
// -226). The picked action sets the style and the first words sent, and the
// box only adds words after them, so the style wins: "dodge roll" under
// Subtle Motion came back as a character standing in the wind. One line says
// so, plainly. It never blocks Generate, and Custom Action never gets it.

/** The action that makes a family's motion, 'custom_try' when Custom Action
 *  may, as something to try (the run family: design/tickets/custom-action-words.md,
 *  part 3), or 'none' when no set action does. */
export type MotionTarget = 'walking' | 'idle' | 'attack' | 'jump' | 'crouch' | 'destroy' | 'custom_try' | 'none';

/** The actions' names. Keep in sync with AnimateForm.tsx (ACTIONS), which is
 *  held, as animateConfig.ts keeps its id list. */
export const ACTION_NAMES: Readonly<Record<string, string>> = {
  walking: 'Walk',
  idle: 'Idle',
  attack: 'Attack',
  jump: 'Jump',
  crouch: 'Crouch',
  destroy: 'Destroy',
  subtle_motion: 'Subtle Motion',
  custom_action: 'Custom Action',
};

/** What each action makes, read after "only makes" (the ticket's A2). */
const ACTION_MOTION: Readonly<Record<string, string>> = {
  walking: 'a walk',
  idle: 'a standing idle loop',
  attack: 'a melee swing',
  jump: 'a jump',
  crouch: 'a crouch',
  destroy: 'a fall and fade-out',
  subtle_motion: 'small motion, like wind',
};

interface Family {
  /** Whole words or phrases, as the normalised text has them. */
  words: readonly string[];
  target: MotionTarget;
  /** The actions on which this family is quiet. */
  fits: readonly string[];
}

/** The families (the ticket's A4). Bare words that are often a name or a
 *  look are left out (death, dead, strike, charge, block, spell, fly,
 *  flying, floating, wave, duck, dash, dashing, limp, pace, hit, defeated);
 *  their verb forms and phrases stay. */
const FAMILIES: readonly Family[] = [
  { target: 'walking', fits: ['walking'], words: ['walk', 'walks', 'walking', 'sneak', 'sneaking', 'tiptoe', 'tiptoeing', 'limping', 'march', 'marching', 'stroll', 'strolling', 'stride', 'striding', 'pacing', 'trudge', 'trudging', 'stagger', 'staggering', 'sneaks', 'tiptoes', 'marches', 'strolls', 'strides', 'trudges', 'staggers', 'limps'] },
  { target: 'custom_try', fits: [], words: ['run', 'runs', 'running', 'sprint', 'sprinting', 'jog', 'jogging', 'dashes', 'sprints', 'jogs'] },
  { target: 'attack', fits: ['attack'], words: ['attack', 'attacking', 'swing', 'swings', 'swinging', 'slash', 'slashing', 'stab', 'stabbing', 'punch', 'punching', 'striking', 'thrust', 'thrusting', 'jab', 'chop', 'chopping', 'smash', 'smashing', 'lunge', 'lunging', 'attacks', 'slashes', 'stabs', 'punches', 'thrusts', 'jabs', 'chops', 'smashes', 'lunges'] },
  { target: 'jump', fits: ['jump'], words: ['jump', 'jumps', 'jumping', 'hop', 'hopping', 'leap', 'leaping', 'hops', 'leaps'] },
  { target: 'crouch', fits: ['crouch'], words: ['crouch', 'crouching', 'ducking', 'duck down', 'ducks down', 'kneel', 'kneeling', 'squat', 'squatting', 'crouches', 'kneels', 'squats'] },
  { target: 'destroy', fits: ['destroy'], words: ['dies', 'dying', 'death animation', 'dies and fades', 'collapse', 'collapsing', 'faint', 'fainting', 'explode', 'exploding', 'shatter', 'shattering', 'crumble', 'crumbling', 'fall over', 'falls over', 'knocked out', 'disintegrate', 'collapses', 'faints', 'explodes', 'shatters', 'crumbles', 'disintegrates'] },
  { target: 'idle', fits: ['idle', 'subtle_motion'], words: ['idle', 'standing still', 'stand still', 'waiting'] },
  { target: 'none', fits: [], words: ['dodge roll', 'roll', 'rolling', 'dodge', 'dodging', 'kick', 'kicking', 'casting', 'cast a spell', 'casts a spell', 'climb', 'climbing', 'swim', 'swimming', 'fly away', 'flies away', 'takes off', 'waving', 'wave hello', 'waves hello', 'dance', 'dancing', 'throw', 'throwing', 'shoot', 'shooting', 'blocking', 'slide', 'sliding', 'crawl', 'crawling', 'sit', 'sitting', 'sleep', 'sleeping', 'spin', 'spinning', 'flip', 'backflip', 'cartwheel', 'push', 'pushing', 'pull', 'pulling', 'eat', 'eating', 'drink', 'drinking', 'cheer', 'cheering', 'laugh', 'laughing', 'teleport', 'transform', 'rolls', 'dodges', 'kicks', 'climbs', 'swims', 'dances', 'throws', 'shoots', 'slides', 'crawls', 'sits', 'sleeps', 'spins', 'flips', 'backflips', 'cartwheels', 'pushes', 'pulls', 'eats', 'drinks', 'cheers', 'laughs', 'teleports', 'transforms'] },
];

/** A kick is an attack, though Attack's style is a swing: quiet on Attack. */
const KICK_WORDS: readonly string[] = ['kick', 'kicking', 'kicks'];

/** The ticket's A8 (drafts 3 and 4; AUDIT 2026-12-22-237 M1 and L1, -244).
 *  A family word does not count when one of these comes before it, with at
 *  most one word between ("no walking", "not really jumping"). It quiets that
 *  word and the family words chained to it by "or", "nor", "and" or a comma
 *  ("no running, jumping or kicking"); the chain ends at any other word. */
const NEGATIONS: readonly string[][] = [
  'no', 'not', 'never', 'without', "don't", "doesn't", "didn't", "isn't", "won't",
  "can't", 'cannot', "aren't", "wasn't", 'instead of', 'rather than', 'no more',
  // The same, typed without the apostrophe (AUDIT 2026-12-22-244, L2).
  'dont', 'doesnt', 'didnt', 'isnt', 'wont', 'cant', 'arent', 'wasnt',
].map((w) => w.split(' '));
/** "Stop" quiets only the word right after it, and starts no chain (A8.5):
 *  "walks, then stops and kicks" still warns. */
const STOP_WORDS: ReadonlySet<string> = new Set(['stop', 'stops', 'stopped', 'stopping']);
const JOINERS: ReadonlySet<string> = new Set(['or', 'nor', 'and']);
/** Forms that are also nouns, quiet right after one of these words (A8.6):
 *  "on the swings", "a sack of hops". Bare, or after a number, they count. */
const NOUN_FORMS: ReadonlySet<string> = new Set(['rolls', 'swings', 'hops', 'chops', 'kicks']);
const DETERMINERS: ReadonlySet<string> = new Set(['the', 'a', 'an', 'of', 'some', 'his', 'her', 'its', 'their', 'my', 'your', 'our', 'these', 'those']);
/** Nor does a family word right before one of these nouns: it names a thing
 *  ("walking stick", "sleeping bag", "a shooting star"). */
const PROP_NOUNS: ReadonlySet<string> = new Set(['stick', 'cane', 'pin', 'shoes', 'boots', 'bag', 'rope', 'gear', 'staff', 'pool', 'trunks', 'knife', 'knives', 'axe', 'axes', 'star', 'stars', 'wheel', 'top', 'mat']);

/** Details, never read for this line on any action (the ticket's A4): the
 *  subtle family, breathing and blinking in any form, and any family word
 *  next to a detail noun, with at most one word between. Weapons are not
 *  detail nouns, so "sword swing" on Walk still warns. */
const SUBTLE_WORDS: readonly string[] = ['cape blowing', 'hair blowing', 'wind', 'breeze', 'flutter', 'fluttering', 'sway', 'swaying', 'flicker', 'flickering', 'glow', 'glowing', 'ripple', 'rippling'];
const DETAIL_NOUNS: ReadonlySet<string> = new Set(['cape', 'cloak', 'scarf', 'robe', 'coat', 'skirt', 'hair', 'tail', 'ears', 'wings', 'feathers', 'arms', 'dust', 'sparks', 'leaves', 'smoke', 'flames', 'fire', 'flag', 'banner', 'chain', 'lantern']);
const BODY_DETAIL = /^(?:breath|blink)/;

/** Each phrase as its words, longest first, so a phrase is found before its
 *  own words ("dodge roll" before "roll"). */
interface Phrase { words: string[]; family: number }
const PHRASES: readonly Phrase[] = [
  ...FAMILIES.flatMap((f, family) => f.words.map((w) => ({ words: w.split(' '), family }))),
  ...SUBTLE_WORDS.map((w) => ({ words: w.split(' '), family: -1 })),
].sort((a, b) => b.words.length - a.words.length);
/** The phrases by their first word, longest first, so each word of a long
 *  text costs one lookup. */
const PHRASES_BY_FIRST: ReadonlyMap<string, readonly Phrase[]> = PHRASES.reduce((m, p) => {
  m.set(p.words[0], [...(m.get(p.words[0]) ?? []), p]);
  return m;
}, new Map<string, Phrase[]>());

/** The words of a text, in lower case, with where each sits in it. Letters,
 *  digits and apostrophes make a word; anything else (spaces, underscores,
 *  hyphens, commas) parts them, so "dodge-roll" and "Dodge_Roll" are the
 *  phrase "dodge roll", quoted as typed. */
function wordsOf(text: string): { w: string; start: number; end: number }[] {
  const out: { w: string; start: number; end: number }[] = [];
  // A curly apostrophe reads as a straight one ("doesn\u2019t"); it is one
  // character either way, so the places stay the text's own.
  for (const m of text.replace(/[\u2018\u2019]/g, "'").matchAll(/[\p{L}\p{N}']+/gu)) out.push({ w: m[0].toLowerCase(), start: m.index, end: m.index + m[0].length });
  return out;
}

/** A quoted word over 30 characters is cut at a word boundary, with "...". */
export function quotedWord(word: string): string {
  if (word.length <= 30) return word;
  const cut = word.slice(0, 31);
  const space = cut.lastIndexOf(' ');
  return `${(space > 0 ? cut.slice(0, space) : word.slice(0, 30)).trimEnd()}...`;
}

/** The ticket's A1: the first word from another family, unless the picked
 *  action's own family (or one it fits) is there too. Custom Action never. */
export function motionMismatch(text: string, action: string): MotionMismatch | null {
  if (action === 'custom_action' || !(action in ACTION_MOTION)) return null;
  const words = wordsOf(text);
  const found: { family: number; from: number; to: number }[] = [];
  for (let i = 0; i < words.length; ) {
    const hit = PHRASES_BY_FIRST.get(words[i].w)?.find((p) => p.words.every((w, k) => words[i + k]?.w === w));
    if (!hit) { i++; continue; }
    found.push({ family: hit.family, from: i, to: i + hit.words.length });
    i += hit.words.length;
  }
  const near = (from: number, to: number) =>
    [from - 2, from - 1, to, to + 1].some((k) => k >= 0 && k < words.length && DETAIL_NOUNS.has(words[k].w));
  // A negation ending one or two words before the family word (A8.1), or
  // "stop" right before it (A8.5).
  const negatedHere = (from: number) =>
    NEGATIONS.some((n) => [from - n.length, from - n.length - 1].some((at) => at >= 0 && n.every((w, k) => words[at + k].w === w)));
  const stoppedHere = (from: number) => from >= 1 && STOP_WORDS.has(words[from - 1].w);
  // Two finds joined by one "or", "nor" or "and", or by a comma alone (A8.4).
  const joined = (a: { to: number }, b: { from: number }) => {
    if (b.from - a.to === 1) return JOINERS.has(words[a.to].w);
    return b.from === a.to && text.slice(words[a.to - 1].end, words[b.from].start).includes(',');
  };
  const negated = new Set<{ family: number; from: number; to: number }>();
  let chain: { to: number } | null = null;
  for (const f of found) {
    const direct = negatedHere(f.from);
    const chained: boolean = chain !== null && joined(chain, f);
    if (direct || chained || stoppedHere(f.from)) negated.add(f);
    chain = direct || chained ? f : null;
  }
  // A prop noun right after it (A8.2).
  const prop = (to: number) => to < words.length && PROP_NOUNS.has(words[to].w);
  // A form that is also a noun, right after a determiner (A8.6).
  const nounSense = (f: { from: number; to: number }) =>
    f.to - f.from === 1 && NOUN_FORMS.has(words[f.from].w) && f.from >= 1 && DETERMINERS.has(words[f.from - 1].w);
  const counted = found.filter((f) => f.family >= 0 && !near(f.from, f.to) && !BODY_DETAIL.test(words[f.from].w) && !negated.has(f) && !prop(f.to) && !nounSense(f));
  const quiet = (f: { family: number; from: number; to: number }) =>
    FAMILIES[f.family].fits.includes(action) || (action === 'attack' && KICK_WORDS.includes(words[f.from].w) && f.to - f.from === 1);
  if (counted.some(quiet)) return null;
  const first = counted[0];
  if (!first) return null;
  return { action, mismatch: FAMILIES[first.family].target, word: text.slice(words[first.from].start, words[first.to - 1].end) };
}

/** "No set action makes that." The run family points to Custom Action
 *  instead; roll, dodge, kick and the rest keep this end. Settled by PILOT's
 *  ten runs (design/tickets/custom-action-words.md; HQ 2026-12-27-013). */
const NO_PRESET = 'No set action makes that.';
/** After the pointer to Custom Action. */
const SAY_WHO = 'Say who it is and what it does.';

/** The mismatch line (the ticket's A2). The price comes from the registry,
 *  and is said only when it differs from the picked action's. */
export function mismatchLine(m: MotionMismatch): string {
  const name = ACTION_NAMES[m.action] ?? m.action;
  const first = `${name} only makes ${ACTION_MOTION[m.action] ?? 'its own motion'}, so it will not make "${quotedWord(m.word)}".`;
  if (m.mismatch === 'none') return `${first} ${NO_PRESET}`;
  if (m.mismatch === 'custom_try') {
    // "Try", since one of the two named runs came back as a brisk walk.
    const price = getTokenCost(actionPromptStyle('custom_action'));
    return price === getTokenCost(actionPromptStyle(m.action))
      ? `${first} For that, try Custom Action. ${SAY_WHO}`
      : `${first} For that, try Custom Action, which costs ${price} tokens. ${SAY_WHO}`;
  }
  const target = ACTION_NAMES[m.mismatch];
  const cost = getTokenCost(actionPromptStyle(m.mismatch));
  return cost === getTokenCost(actionPromptStyle(m.action))
    ? `${first} For that, pick ${target}.`
    : `${first} For that, pick ${target}, which costs ${cost} tokens.`;
}

// The short-prompt line on Custom Action, for one or two words. Settled by
// PILOT's ten runs (design/tickets/custom-action-words.md; HQ 2026-12-27-013),
// with HQ -016's "an animation". It leads with what was seen; it never blocks
// Generate.
export const SHORT_LINE =
  'One or two words often give an animation that barely moves. Say who it is and what it does, such as "the armored knight runs, keeping his armor, cape and sword".';
