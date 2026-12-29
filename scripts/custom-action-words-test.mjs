// scripts/custom-action-words-test.mjs
//
// Custom Action's words, from PILOT's ten runs (DESIGN's ticket
// design/tickets/custom-action-words.md, draft 1; HQ room 2026-12-27-013 and
// -016, which changed "a picture" to "an animation"). Three strings in
// src/lib/motionWords.ts: the short-prompt line on Custom Action, Custom
// Action's example words, and the pointer to Custom Action for the run
// family only. Run from the repo root: `node scripts/custom-action-words-test.mjs`.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'local', '.custom-action-words-test');
await build({
  entryPoints: [path.join(ROOT, 'src/lib/motionWords.ts'), path.join(ROOT, 'src/lib/styleRegistry.ts'), path.join(ROOT, 'src/lib/animateConfig.ts')],
  bundle: true, format: 'esm', platform: 'node', outdir: OUT_DIR, outExtension: { '.js': '.mjs' }, logLevel: 'silent',
  alias: { '@': path.join(ROOT, 'src') },
});
const M = await import(pathToFileURL(path.join(OUT_DIR, 'motionWords.mjs')).href);
const { getTokenCost } = await import(pathToFileURL(path.join(OUT_DIR, 'styleRegistry.mjs')).href);
const { actionPromptStyle } = await import(pathToFileURL(path.join(OUT_DIR, 'animateConfig.mjs')).href);
const src = fs.readFileSync(path.join(ROOT, 'src/lib/motionWords.ts'), 'utf8');
const form = fs.readFileSync(path.join(ROOT, 'src/components/sprites/AnimateForm.tsx'), 'utf8');

let failed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  ${JSON.stringify(detail).slice(0, 500)}`}`);
  if (!ok) failed++;
}
const LABEL = '4-Angle Walking';
const lineOf = (text, action) => {
  try {
    const l = M.motionLine(M.motionCatch(text, action), text, null, LABEL);
    return l ? { kind: l.kind, text: l.text, button: l.button } : null;
  } catch (e) { return { threw: String(e.message ?? e) }; }
};
const textOf = (t, a) => lineOf(t, a)?.text ?? null;

const SHORT = 'One or two words often give an animation that barely moves. Say who it is and what it does, such as "the armored knight runs, keeping his armor, cape and sword".';
const CUSTOM = getTokenCost(actionPromptStyle('custom_action'));

// 1, 2: the short-prompt line, word for word, as an action line with no button.
check('1: Custom Action with "Running" gets the short-prompt line, as a plain line with no button', JSON.stringify(lineOf('Running', 'custom_action')) === JSON.stringify({ kind: 'action', text: SHORT, button: null }), lineOf('Running', 'custom_action'));
check('2: "Dodge roll" and "Dodge-roll" (a hyphen reads as a space) get the same line; so does "Running fast"', ['Dodge roll', 'Dodge-roll', 'Running fast', 'dodge_roll'].every((t) => textOf(t, 'custom_action') === SHORT), ['Dodge roll', 'Dodge-roll', 'Running fast', 'dodge_roll'].map((t) => textOf(t, 'custom_action')));
check('3: three words or more get no line ("knight runs fast")', textOf('knight runs fast', 'custom_action') === null && textOf('the armored knight runs, keeping his armor, cape and sword', 'custom_action') === null);
check('4: an empty or blank box gets no new line (today\'s required handling)', ['', '   ', '\n'].every((t) => lineOf(t, 'custom_action') === null));
check('5: many directions still win ("running in 4 directions" gets the directions line)', lineOf('running in 4 directions', 'custom_action')?.kind === 'directions' && lineOf('8-directional', 'custom_action')?.kind === 'directions');
check('1b: the short line is Custom Action\'s only: one word on another action is quiet or its own line', textOf('breathing', 'idle') === null && textOf('Running', 'walking') !== SHORT && textOf('punch', 'attack') === null);
check('1c: the catch is a value of its own, "short"', M.motionCatch('Running', 'custom_action') === 'short' && M.motionMismatch('Running', 'custom_action') === null);

// 6, 7: the pointer for the run family.
check('6: Walk with "Running": the line ends with the pointer and Custom Action\'s price, since it differs', CUSTOM === 50
  && textOf('Running', 'walking') === 'Walk only makes a walk, so it will not make "Running". For that, try Custom Action, which costs 50 tokens. Say who it is and what it does.', textOf('Running', 'walking'));
check('7: Idle with "sprinting": the same ending, the price from the registry', textOf('sprinting', 'idle') === `Idle only makes a standing idle loop, so it will not make "sprinting". For that, try Custom Action, which costs ${CUSTOM} tokens. Say who it is and what it does.`, textOf('sprinting', 'idle'));
check('7b: with the same price (Subtle Motion), no price: "For that, try Custom Action. Say who it is and what it does."', getTokenCost(actionPromptStyle('subtle_motion')) === CUSTOM
  && textOf('jogging', 'subtle_motion') === 'Subtle Motion only makes small motion, like wind, so it will not make "jogging". For that, try Custom Action. Say who it is and what it does.', textOf('jogging', 'subtle_motion'));
check('7c: every word of the run family points to Custom Action', ['run', 'runs', 'running', 'sprint', 'sprinting', 'jog', 'jogging', 'dashes', 'sprints', 'jogs'].every((w) => (textOf(w, 'crouch') ?? '').endsWith('For that, try Custom Action, which costs 50 tokens. Say who it is and what it does.')), ['run', 'dashes'].map((w) => textOf(w, 'crouch')));

// 8 to 10: everything else as today.
check('8: Subtle Motion with "dodge roll": "No set action makes that.", no pointer', textOf('dodge roll', 'subtle_motion') === 'Subtle Motion only makes small motion, like wind, so it will not make "dodge roll". No set action makes that.', textOf('dodge roll', 'subtle_motion'));
check('8b: roll, dodge, kick, cast, climb and the rest keep "No set action makes that."', ['rolling', 'dodging', 'kick', 'cast a spell', 'climbing', 'swimming', 'teleport'].every((w) => (textOf(w, 'walking') ?? '').endsWith('No set action makes that.')));
check('9: Attack with "kick" is quiet (the kick exception)', textOf('kick', 'attack') === null);
check('10: Walk with "sneaking" is quiet', textOf('sneaking', 'walking') === null);

// 11 is the look at 390 px; 2 below pins the words.
check('11: Custom Action\'s example words: who it is and what it does, as DESIGN shortened it to fit the box at 390 px (DESIGN 2026-12-29-038)', M.motionPlaceholder('custom_action') === 'Required: who it is and what it does, e.g. the armored knight runs');

// 12: the held file is not touched, and nothing in it breaks on the new value.
check('12a: AnimateForm passes the catch only to motionLine and shows an action line as plain text', (form.match(/\bmotionCaught\b/g) ?? []).length === 2
  && /motionLine\(motionCaught, motionText, handoffFacing, fourAngleStyle\?\.label \?\? null\)/.test(form));
check('12b: the "WAITS FOR ENG\'S TEST" notes are gone, each replaced by one line naming the ticket and HQ -013',
  !/WAITS FOR ENG'S TEST/.test(src) && (src.match(/design\/tickets\/custom-action-words\.md; HQ 2026-12-27-013/g) ?? []).length === 3);
check('12c: no em dash in motionWords.ts', !src.includes('\u2014'));

console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
