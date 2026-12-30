// scripts/motion-mismatch-test.mjs
//
// The motion box names a different action (DESIGN's ticket
// design/tickets/motion-mismatch.md, draft 2, part A; HQ room
// 2026-12-22-219 and -226). One line, never blocking, when the words in the
// motion box name an action the picked one will not make: the quiet cases
// matter as much as the loud ones, since a false alarm on a person who used
// the box right is the worse look. Run from the repo root:
// `node scripts/motion-mismatch-test.mjs`. Every example is invented.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'local', '.motion-mismatch-test');
await build({
  entryPoints: [path.join(ROOT, 'src/lib/motionWords.ts'), path.join(ROOT, 'src/lib/styleRegistry.ts'), path.join(ROOT, 'src/lib/animateConfig.ts')],
  bundle: true, format: 'esm', platform: 'node', outdir: OUT_DIR, outExtension: { '.js': '.mjs' }, logLevel: 'silent',
  alias: { '@': path.join(ROOT, 'src') },
});
const M = await import(pathToFileURL(path.join(OUT_DIR, 'motionWords.mjs')).href);
const { getTokenCost } = await import(pathToFileURL(path.join(OUT_DIR, 'styleRegistry.mjs')).href);
const { actionPromptStyle } = await import(pathToFileURL(path.join(OUT_DIR, 'animateConfig.mjs')).href);

let failed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  ${JSON.stringify(detail).slice(0, 500)}`}`);
  if (!ok) failed++;
}
function attempt(name, fn) {
  try {
    const r = fn();
    if (r && typeof r === 'object' && 'ok' in r) check(name, r.ok, r.detail);
    else check(name, !!r);
  } catch (e) { check(name, false, { threw: String(e && e.message ? e.message : e).slice(0, 200) }); }
}
const LABEL = '4-Angle Walking';
/** The line under the box for these words on this action, or null. */
const line = (text, action) => {
  const l = typeof M.motionLine === 'function' ? M.motionLine(M.motionCatch(text, action), text, null, LABEL) : null;
  return l ? l.text : null;
};
const kindOf = (text, action) => {
  const l = M.motionLine(M.motionCatch(text, action), text, null, LABEL);
  return l ? l.kind : null;
};
/** Each [words, action] that is not quiet. */
const loud = (cases) => cases.filter(([t, a]) => kindOf(t, a) === 'action').map(([t, a]) => `${a}: ${t} -> ${line(t, a)}`);

// ---- A2: the examples, word for word ----
attempt('a1 Subtle Motion, "Dodge roll": the phrase is quoted whole, as typed; no set action makes it', () => {
  const t = line('Dodge roll', 'subtle_motion');
  return { ok: t === 'Subtle Motion only makes small motion, like wind, so it will not make "Dodge roll". No set action makes that.', detail: t };
});
attempt('a2 Crouch, "Running"', () => {
  const t = line('Running', 'crouch');
  // The run family points to Custom Action (design/tickets/custom-action-words.md, 3; HQ 2026-12-27-016).
  return { ok: t === 'Crouch only makes a crouch, so it will not make "Running". For that, try Custom Action, which costs 50 tokens. Say who it is and what it does.', detail: t };
});
attempt('a3 Walk, "running fast": the walk does not run (test 1); "fast" alone is quiet', () => {
  const t = line('running fast', 'walking');
  return { ok: t === 'Walk only makes a walk, so it will not make "running". For that, try Custom Action, which costs 50 tokens. Say who it is and what it does.' && line('fast', 'walking') === null && line('walking fast', 'walking') === null, detail: t };
});
attempt('a4 Subtle Motion, "jumping": pick Jump, with its price from the registry since it differs', () => {
  const t = line('jumping', 'subtle_motion');
  const n = getTokenCost(actionPromptStyle('jump'));
  return { ok: n === 25 && getTokenCost(actionPromptStyle('subtle_motion')) === 50 && t === `Subtle Motion only makes small motion, like wind, so it will not make "jumping". For that, pick Jump, which costs ${n} tokens.`, detail: t };
});
attempt('a5 the same price says no price: Walk, "sword swing" picks Attack; Jump, "dies" picks Destroy', () => {
  const r = [line('sword swing', 'walking'), line('dies', 'jump')];
  return { ok: r[0] === 'Walk only makes a walk, so it will not make "swing". For that, pick Attack.' && r[1] === 'Jump only makes a jump, so it will not make "dies". For that, pick Destroy.', detail: r };
});
attempt('a6 each action says what it makes, after "only makes"', () => {
  const r = ['walking', 'idle', 'attack', 'jump', 'crouch', 'destroy', 'subtle_motion'].map((a) => line('dancing', a));
  const want = ['Walk only makes a walk', 'Idle only makes a standing idle loop', 'Attack only makes a melee swing', 'Jump only makes a jump', 'Crouch only makes a crouch', 'Destroy only makes a fall and fade-out', 'Subtle Motion only makes small motion, like wind'];
  return { ok: r.every((t, i) => t === `${want[i]}, so it will not make "dancing". No set action makes that.`), detail: r };
});
attempt('a7 the line is the new kind, "action", with no button, so the held form shows it as it shows the others', () => {
  const l = M.motionLine(M.motionCatch('jumping', 'walking'), 'jumping', null, LABEL);
  return { ok: l && l.kind === 'action' && l.button === null, detail: l };
});
attempt('a8 the first matching word is the one named, in its own case', () => {
  const r = [line('Kicking, then JUMPING', 'walking'), line('a cartwheel and a backflip', 'idle')];
  return { ok: r[0] === 'Walk only makes a walk, so it will not make "Kicking". No set action makes that.' && r[1] === 'Idle only makes a standing idle loop, so it will not make "cartwheel". No set action makes that.', detail: r };
});
attempt('a9 a phrase is found however it is spaced or joined: "dodge-roll", "Dodge_Roll", "fall   over"', () => {
  const r = [line('dodge-roll', 'walking'), line('Dodge_Roll', 'walking'), line('fall   over', 'jump')];
  return { ok: r[0] === 'Walk only makes a walk, so it will not make "dodge-roll". No set action makes that.' && r[1] === 'Walk only makes a walk, so it will not make "Dodge_Roll". No set action makes that.' && r[2] === 'Jump only makes a jump, so it will not make "fall   over". For that, pick Destroy.', detail: r };
});

attempt('a10 a phrase is found before its own first word: "dies and fades" is quoted whole, not "dies"', () => {
  const t = line('Dies and fades', 'jump');
  return { ok: t === 'Jump only makes a jump, so it will not make "Dies and fades". For that, pick Destroy.', detail: t };
});

// ---- A1: Custom Action never gets the line ----
attempt('c1 Custom Action: no mismatch line for any words ("Running" included); one or two words get the short-prompt line instead, and its example words name who it is (custom-action-words.md, 1 and 2)', () => {
  const r = ['Running', 'dodge roll', 'jumping', 'sword swing', 'dies'].map((t) => M.motionMismatch(t, 'custom_action'));
  const c = ['Running', 'dodge roll', 'jumping', 'sword swing', 'dies'].map((t) => M.motionCatch(t, 'custom_action'));
  return { ok: r.every((m) => m === null) && c.every((k) => k === 'short') && M.motionPlaceholder('custom_action') === 'Required: who it is and what it does, e.g. the armored knight runs', detail: { r, c } };
});

// ---- A4: one quiet case per family on its own action, and the fits ----
attempt('q1 a family on its own action is quiet, whatever else is there: "spin attack" on Attack, "sneaking" on Walk, "kick" on Attack', () => {
  const r = loud([
    ['sneaking', 'walking'], ['heavy steps, marching', 'walking'], ['standing still, waiting', 'idle'], ['spin attack', 'attack'], ['slash then stab', 'attack'],
    ['high kick', 'attack'], ['kicking', 'attack'], ['hop in place', 'jump'], ['leaping', 'jump'], ['kneeling slowly', 'crouch'], ['ducks down', 'crouch'],
    ['falls over', 'destroy'], ['explodes then dies', 'destroy'], ['crumbling to dust', 'destroy'], ['idle', 'subtle_motion'], ['standing still', 'subtle_motion'],
  ]);
  return { ok: r.length === 0, detail: r };
});
attempt('q2 HQ\'s details, all quiet: "cape blowing" on Walk, "breathing heavily" on Walk, "hair swaying" on Jump, "dust flying" on Walk, "cape swings" on Idle', () => {
  const r = loud([['cape blowing', 'walking'], ['breathing heavily', 'walking'], ['hair swaying', 'jump'], ['dust flying', 'walking'], ['cape swings', 'idle']]);
  return { ok: r.length === 0, detail: r };
});
attempt('q3 more details: a family word next to a detail noun, one word between at most, either side; breathing and blinking anywhere; the subtle family anywhere', () => {
  const r = loud([
    ['cape gently swings', 'walking'], ['swinging arms', 'walking'], ['hair flip', 'idle'], ['dust rolling', 'walking'], ['wings flapping, tail swinging', 'idle'],
    ['blinking', 'attack'], ['breathes', 'jump'], ['breath', 'crouch'], ['wind', 'walking'], ['flickering flames', 'attack'], ['glowing', 'jump'],
    ['fluttering', 'crouch'], ['rippling', 'destroy'], ['breeze', 'idle'], ['banner waving', 'walking'], ['smoke rising, sparks flying', 'destroy'],
  ]);
  return { ok: r.length === 0, detail: r };
});
attempt('q3b the detail reach is one word between at most: "cape and then swinging" on Walk still warns (AUDIT 2026-12-22-237, L3)', () => {
  const t = line('cape and then swinging', 'walking');
  return { ok: t === 'Walk only makes a walk, so it will not make "swinging". For that, pick Attack.' && kindOf('cape then swinging', 'walking') === null, detail: t };
});
attempt('q4 the names, all quiet: "death knight", "dead king", "undead archer", "a flying dragon", "a dashing hero", "lightning strike", "spellbook glowing", "stone block golem"', () => {
  const r = loud([
    ['death knight', 'walking'], ['dead king', 'idle'], ['undead archer', 'attack'], ['a flying dragon', 'idle'], ['a dashing hero', 'walking'],
    ['lightning strike', 'subtle_motion'], ['spellbook glowing', 'idle'], ['stone block golem', 'walking'], ['charging a spell', 'idle'], ['a wave of fire', 'idle'],
    ['a duck', 'walking'], ['limp hair', 'idle'], ['slow pace', 'walking'], ['hit reaction', 'idle'], ['a defeated knight', 'idle'],
  ]);
  return { ok: r.length === 0, detail: r };
});
attempt('q5 a word in no family says nothing: "fast", "slowly", "heavy steps", "happy", "with a big smile"', () => {
  const r = loud(['fast', 'slowly', 'heavy steps', 'happy', 'with a big smile', 'determined look', 'bouncy'].flatMap((t) => ['walking', 'idle', 'attack', 'jump', 'crouch', 'destroy', 'subtle_motion'].map((a) => [t, a])));
  return { ok: r.length === 0, detail: r };
});
attempt('q6 a weapon is not a detail noun: "sword swing" on Walk still warns; Idle is quiet on "breathing" and warns on "idle" only from other actions', () => {
  return { ok: kindOf('sword swing', 'walking') === 'action' && kindOf('breathing', 'walking') === null && kindOf('idle', 'walking') === 'action' && kindOf('breathing', 'idle') === null, detail: [line('idle', 'walking')] };
});
attempt('q7 Subtle Motion is never a target: its words quiet nothing and set nothing off', () => {
  const r = ['walking', 'idle', 'attack', 'jump', 'crouch', 'destroy'].map((a) => kindOf('cape and hair in the wind', a));
  return { ok: r.every((k) => k === null) && kindOf('jumping in the wind', 'subtle_motion') === 'action', detail: r };
});

// ---- A8 (draft 3): negation, props and third-person forms (AUDIT 2026-12-22-237 M1, L1, L2; DESIGN -241) ----
attempt('g1 a negated family word does not count: AUDIT\'s five, "no more jumping", "rather than a kick", one word between, and a curly apostrophe', () => {
  const r = loud([
    ['no walking, just the cape in the wind', 'subtle_motion'], ['not jumping, only breathing', 'idle'], ["doesn't walk, stays in place", 'idle'], ['without running', 'walking'], ['stops running', 'walking'],
    ['no more jumping, stands still', 'idle'], ['rather than a kick, a slow swing', 'attack'], ['not really jumping', 'idle'], ['doesn\u2019t walk', 'idle'],
    ['never dances', 'walking'], ["can't jump", 'crouch'], ['cannot run', 'idle'], ['instead of rolling', 'jump'], ["won't attack", 'walking'], ['stopped kicking', 'idle'],
  ]);
  return { ok: r.length === 0, detail: r };
});
attempt('g2 a negation quiets only its own word: "stops running, then kicks" on Walk warns about "kicks"; two words between still warns', () => {
  const r = [line('stops running, then kicks', 'walking'), kindOf('not at all really jumping', 'idle')];
  return { ok: r[0] === 'Walk only makes a walk, so it will not make "kicks". No set action makes that.' && r[1] === 'action', detail: r };
});
attempt('g3 a family word right before a prop noun names a thing: all quiet', () => {
  const r = loud([
    ['walking stick', 'attack'], ['rolling pin', 'idle'], ['running shoes', 'walking'], ['sleeping bag', 'walking'], ['throwing knives on his belt', 'idle'],
    ['a shooting star overhead', 'subtle_motion'], ['swimming pool', 'idle'], ['a spinning top', 'walking'], ['climbing gear', 'idle'], ['swimming trunks', 'walking'],
    ['a walking staff', 'jump'], ['throwing axes', 'idle'], ['a rolling wheel', 'attack'], ['a sleeping mat', 'crouch'], ['jump rope', 'idle'], ['walking cane', 'attack'], ['dancing boots', 'walking'],
  ]);
  return { ok: r.length === 0, detail: r };
});
attempt('g4 "throws a knife" on Walk still warns: "throws" is not right before the noun', () => {
  const t = line('throws a knife', 'walking');
  return { ok: t === 'Walk only makes a walk, so it will not make "throws". No set action makes that.', detail: t };
});
const FORMS = {
  walking: ['sneaks', 'tiptoes', 'marches', 'strolls', 'strides', 'trudges', 'staggers', 'limps'],
  none: ['sprints', 'jogs', 'rolls', 'dodges', 'kicks', 'climbs', 'swims', 'dances', 'throws', 'shoots', 'slides', 'crawls', 'sits', 'sleeps', 'spins', 'flips', 'backflips', 'cartwheels', 'pushes', 'pulls', 'eats', 'drinks', 'cheers', 'laughs', 'teleports', 'transforms'],
  attack: ['attacks', 'slashes', 'stabs', 'punches', 'thrusts', 'jabs', 'chops', 'smashes', 'lunges'],
  jump: ['hops', 'leaps'],
  crouch: ['crouches', 'kneels', 'squats'],
  destroy: ['collapses', 'faints', 'explodes', 'shatters', 'crumbles', 'disintegrates'],
};
attempt('g5 the 53 third-person forms, and "limps", set the line off with their family\'s target (on Subtle Motion)', () => {
  const NAME = { walking: 'Walk', attack: 'Attack', jump: 'Jump', crouch: 'Crouch', destroy: 'Destroy' };
  const bad = [];
  let n = 0;
  for (const [fam, words] of Object.entries(FORMS)) for (const w of words) {
    n++;
    const t = line(w, 'subtle_motion');
    // Subtle Motion costs what Custom Action costs, so the run family's pointer has no price there.
    const end = fam === 'none' ? (['sprints', 'jogs'].includes(w) ? 'For that, try Custom Action. Say who it is and what it does.' : 'No set action makes that.') : `For that, pick ${NAME[fam]}, which costs 25 tokens.`;
    if (t === null || !t.endsWith(end) || !t.includes(`"${w}"`)) bad.push([w, t]);
  }
  return { ok: n === 54 && bad.length === 0, detail: { n, bad } };
});
attempt('g6 the forms on their own action are quiet, and the kept-out words (strikes, paces, blocks, waves, ducks, charges, flies) are quiet everywhere', () => {
  const own = loud([...FORMS.walking.map((w) => [w, 'walking']), ...FORMS.attack.map((w) => [w, 'attack']), ['kicks', 'attack'], ...FORMS.jump.map((w) => [w, 'jump']), ...FORMS.crouch.map((w) => [w, 'crouch']), ...FORMS.destroy.map((w) => [w, 'destroy'])]);
  const kept = loud(['lightning strikes', 'paces', 'blocks', 'waves', 'ducks', 'charges', 'flies'].flatMap((t) => ['walking', 'idle', 'attack', 'jump', 'crouch', 'destroy', 'subtle_motion'].map((a) => [t, a])));
  return { ok: own.length === 0 && kept.length === 0, detail: { own, kept } };
});

attempt('g7 negations typed without the apostrophe count the same (AUDIT 2026-12-22-244, L2)', () => {
  const r = loud([['dont walk', 'idle'], ['doesnt walk', 'idle'], ['didnt jump', 'crouch'], ['isnt running', 'walking'], ['wont attack', 'walking'], ['cant jump', 'idle'], ['arent kicking', 'idle'], ['wasnt rolling', 'jump']]);
  return { ok: r.length === 0, detail: r };
});
attempt('g8 "no more" reaches one word further than "no": "no more big jumps" on Idle is quiet (AUDIT 2026-12-22-244, L5)', () => {
  return { ok: kindOf('no more big jumps', 'idle') === null && kindOf('no more big happy jumps', 'idle') === 'action', detail: [line('no more big jumps', 'idle')] };
});

attempt('g9 a negation covers the family words chained to it by "or", "nor", "and" or a comma; the chain ends at any other word (draft 4, A8.4)', () => {
  const q = loud([['no running or jumping', 'walking'], ['not walking, jumping or kicking', 'idle'], ['no running or jumping or kicking', 'walking'], ['no running, jumping or kicking', 'idle'], ['never kicks nor punches', 'jump'], ['without rolling, and dancing', 'idle'], ['no running, jumping, kicking', 'walking'], ['never kicks, punches, slashes', 'jump']]);
  const t = line('no running, then jumps', 'walking');
  return { ok: q.length === 0 && t === 'Walk only makes a walk, so it will not make "jumps". For that, pick Jump.', detail: { q, t } };
});
// Draft 4 names "walks, then stops and kicks" on Walk as still warning; it
// stays quiet by A1 rule 2, since "walks" is Walk's own word. Without it the
// rule shows: "then stops and kicks" warns.
attempt('g10 "stop" reaches only the word right after it, and starts no chain (draft 4, A8.5)', () => {
  const r = [line('then stops and kicks', 'walking'), kindOf('stops running', 'walking'), kindOf('stops quickly running', 'walking'), kindOf('stops running or jumping', 'walking'), kindOf('not quickly running', 'walking'), kindOf('walks, then stops and kicks', 'walking')];
  return { ok: r[0] === 'Walk only makes a walk, so it will not make "kicks". No set action makes that.' && r[1] === null && r[2] === 'action' && r[3] === 'action' && r[4] === null && r[5] === null, detail: r };
});
attempt('g11 rolls, swings, hops, chops and kicks after a determiner name things; bare or after a number they count (draft 4, A8.6)', () => {
  // "Right after" only: "some lamb chops" (draft 4's quiet test) has a word
  // between, and so does "the knight rolls forward", a motion (AUDIT -237 L2).
  const q = loud([['on the swings', 'idle'], ['a sack of hops', 'walking'], ['his kicks', 'jump'], ['those rolls', 'crouch'], ['our swings', 'walking']]);
  const w = [kindOf('rolls forward', 'walking'), kindOf('two kicks', 'walking'), kindOf('bread rolls', 'walking'), kindOf('lamb chops', 'idle'), kindOf('fresh kicks', 'walking'), kindOf('the knight rolls forward', 'walking')];
  return { ok: q.length === 0 && w.every((k) => k === 'action'), detail: { q, w } };
});

// ---- The four results' words, and the loud families ----
attempt('l1 the four results: "Dodge roll" on Subtle Motion and "Running" on Crouch warn; "Running" on Custom Action gets no mismatch line, only the short-prompt line', () =>
  kindOf('Dodge roll', 'subtle_motion') === 'action' && kindOf('Running', 'crouch') === 'action' && M.motionMismatch('Running', 'custom_action') === null && M.motionCatch('Running', 'custom_action') === 'short');
attempt('l2 each family sets the line off on another action, with its target', () => {
  const want = { walking: 'For that, pick Walk.', attack: 'For that, pick Attack.', jump: 'For that, pick Jump.', crouch: 'For that, pick Crouch.', destroy: 'For that, pick Destroy.', idle: 'For that, pick Idle.' };
  const r = [['striding', 'idle', 'walking'], ['punching', 'jump', 'attack'], ['leap', 'crouch', 'jump'], ['squatting', 'walking', 'crouch'], ['disintegrate', 'attack', 'destroy'], ['waiting', 'walking', 'idle']]
    .map(([t, a, target]) => [line(t, a), want[target]]);
  return { ok: r.every(([t, end]) => t !== null && t.endsWith(end)), detail: r };
});
attempt('l3 the no-preset family has no target; the run family points to Custom Action, as something to try (custom-action-words.md, 3)', () => {
  const r = [line('swimming', 'walking'), line('teleport', 'attack'), line('kick', 'walking')];
  const run = [line('sprinting', 'idle'), line('jogging', 'jump')];
  return { ok: r.every((t) => t !== null && t.endsWith('No set action makes that.')) && run.every((t) => t !== null && t.endsWith('For that, try Custom Action, which costs 50 tokens. Say who it is and what it does.')), detail: { r, run } };
});

// ---- A6: one line at a time ----
attempt('o1 the mismatch line wins over the direction lines', () => {
  const r = [kindOf('jumping left', 'walking'), kindOf('running in four directions', 'idle'), kindOf('walking left', 'walking'), kindOf('walks in all four directions', 'walking')];
  return { ok: r[0] === 'action' && r[1] === 'action' && r[2] === 'left' && r[3] === 'directions', detail: r };
});

// ---- A2: a long quoted word is cut at a word boundary ----
attempt('w1 a quoted word over 30 characters is cut at a word boundary with "..."', () => {
  const r = [M.quotedWord('dodge roll'), M.quotedWord('a b c d e f g h i j k l m n o p q r s'), M.quotedWord('x'.repeat(40))];
  return { ok: r[0] === 'dodge roll' && r[1].length <= 33 && r[1].endsWith('...') && !r[1].slice(0, -3).endsWith(' ') && r[2] === 'x'.repeat(30) + '...', detail: r };
});

// ---- A5: better example words ----
attempt('e1 Crouch, Destroy and Subtle Motion get example words for what they make', () => {
  const r = ['crouch', 'destroy', 'subtle_motion'].map((a) => M.motionPlaceholder(a));
  return { ok: r[0] === 'Leave blank, or: slow crouch, one hand on the ground' && r[1] === 'Leave blank, or: falls backward, then fades' && r[2] === 'Leave blank, or: cape and hair in the wind', detail: r };
});
attempt('e2 their own example words are quiet on their own action', () =>
  ['crouch', 'destroy', 'subtle_motion', 'walking', 'idle', 'attack', 'jump'].every((a) => kindOf(M.motionPlaceholder(a).replace(/^Leave blank, or(?: say how)?: /, ''), a) === null));

// ---- The held form needs no change, and what waits for ENG's test is marked ----
const form = fs.readFileSync(path.join(ROOT, 'src/components/sprites/AnimateForm.tsx'), 'utf8');
const src = fs.readFileSync(path.join(ROOT, 'src/lib/motionWords.ts'), 'utf8');
attempt('h1 AnimateForm shows the line\'s text, adds the coin only to "directions" and buttons only to "side-view" and "four-angle"', () =>
  /\{motionLineNow\.text\}/.test(form) && /motionLineNow\.kind === 'directions' && fourAngleStyle && \(/.test(form)
  && /motionLineNow\.button === 'side-view'/.test(form) && /motionLineNow\.button === 'four-angle'/.test(form)
  && (form.match(/motionLineNow\.(?:kind|button) ===/g) ?? []).length === 4);
attempt('h2 the action names are kept here in step with AnimateForm\'s ACTIONS', () => {
  const ids = [...form.matchAll(/\{ id: '([a-z_]+)', name: '([^']+)'/g)].map((m) => [m[1], m[2]]);
  return { ok: ids.length === 8 && ids.every(([id, name]) => M.ACTION_NAMES[id] === name), detail: ids };
});
attempt('h3 the three pieces that waited for ENG\'s test now name the ticket that settled them', () =>
  !/WAITS FOR ENG'S TEST/.test(src) && (src.match(/design\/tickets\/custom-action-words\.md; HQ 2026-12-27-013/g) ?? []).length === 3);
attempt('h4 no em dash in motionWords.ts', () => !src.includes('\u2014'));

console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
