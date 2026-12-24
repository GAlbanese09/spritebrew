// scripts/animate-headroom-test.mjs
//
// Offline tests for "Room to move", Part 1 of the headroom ticket
// (design/tickets/animate-headroom.md, HQ 2026-11-12-091, 2026-12-03-024):
// the character size is one slider from 50 to 100 with no checkbox (100 is
// today's "off"), each action starts at its suggested size, and Jump starts
// with words that lift it off the ground. Run from the repo root:
// `node scripts/animate-headroom-test.mjs`. Bundles src/lib/animateConfig.ts
// with esbuild into local/.animate-headroom-test/ (gitignored). Prints only
// case names and pass or fail.

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.animate-headroom-test', 'animateConfig.mjs');

await build({
  entryPoints: [path.join(ROOT, 'src/lib/animateConfig.ts')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: OUT,
  logLevel: 'silent',
  tsconfig: path.join(ROOT, 'tsconfig.json'),
});
const cfg = await import(pathToFileURL(OUT).href);
const OUT2 = path.join(ROOT, 'local', '.animate-headroom-test', 'animateCharacter.mjs');
await build({
  entryPoints: [path.join(ROOT, 'src/lib/animateCharacter.ts')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: OUT2,
  logLevel: 'silent',
  tsconfig: path.join(ROOT, 'tsconfig.json'),
});
const ch = await import(pathToFileURL(OUT2).href);
const OUT_MW = path.join(ROOT, 'local', '.animate-headroom-test', 'motionWords.mjs');
await build({
  entryPoints: [path.join(ROOT, 'src/lib/motionWords.ts')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: OUT_MW,
  logLevel: 'silent',
  tsconfig: path.join(ROOT, 'tsconfig.json'),
});
const mw = await import(pathToFileURL(OUT_MW).href);
const OUT3 = path.join(ROOT, 'local', '.animate-headroom-test', 'roomToMove.mjs');
let rm = {};
try {
  await build({
    entryPoints: [path.join(ROOT, 'src/lib/roomToMove.ts')],
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile: OUT3,
    logLevel: 'silent',
    tsconfig: path.join(ROOT, 'tsconfig.json'),
  });
  rm = await import(pathToFileURL(OUT3).href);
} catch { /* not built yet: section 5 fails */ }

let failed = 0;
function check(name, ok) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}`);
  if (!ok) failed++;
}
function attempt(name, fn) {
  let ok = false;
  try { ok = fn() === true; } catch { ok = false; }
  check(name, ok);
}

// A localStorage for the loaders, in node.
const store = new Map();
globalThis.window = {
  localStorage: {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  },
};
const LATEST = 'spritebrew:animate:latest';
const saved = (fields) => ({
  v: 1, selectedAction: 'walking', frameCount: 4, motionPrompt: '', selectedResolution: 128,
  bgColor: '#ff00ff', paddingEnabled: false, characterSizePct: 75, ...fields,
});
const restore = (fields) => {
  store.set(LATEST, JSON.stringify(saved(fields)));
  return cfg.loadLatestConfig();
};

// ── 1. The range: 50 to 100, where 100 fills the frame ──

attempt('1a: the largest size is 100 (it was 95)', () => cfg.MAX_CHARACTER_SIZE_PCT === 100);
attempt('1b: the smallest size stays 50', () => cfg.MIN_CHARACTER_SIZE_PCT === 50);
attempt('1c: a save at 100 with the size on is kept at 100', () =>
  restore({ paddingEnabled: true, characterSizePct: 100 }).characterSizePct === 100);
attempt('1d: an old save at 95 restores 95', () =>
  restore({ paddingEnabled: true, characterSizePct: 95 }).characterSizePct === 95);
attempt('1e: an old save with padding off restores 100, whatever size it held', () =>
  restore({ paddingEnabled: false, characterSizePct: 75 }).characterSizePct === 100);
attempt('1f: a save with no padding field restores 100 (today it meant off)', () => {
  const o = saved({ characterSizePct: 60 });
  delete o.paddingEnabled;
  store.set(LATEST, JSON.stringify(o));
  return cfg.loadLatestConfig().characterSizePct === 100;
});
attempt('1g: a size below 50 is raised to 50, above 100 lowered to 100', () =>
  restore({ paddingEnabled: true, characterSizePct: 20 }).characterSizePct === 50 &&
  restore({ paddingEnabled: true, characterSizePct: 140 }).characterSizePct === 100);
attempt('1h: a template with padding off loads at 100, as the latest save does', () => {
  store.set('spritebrew:animate:templates', JSON.stringify([
    { id: 't1', name: 'Off', createdAt: 1, config: saved({ paddingEnabled: false, characterSizePct: 70 }) },
    { id: 't2', name: 'On', createdAt: 2, config: saved({ paddingEnabled: true, characterSizePct: 70 }) },
  ]));
  const t = cfg.loadTemplates();
  const by = (n) => t.find((x) => x.name === n).config.characterSizePct;
  return by('Off') === 100 && by('On') === 70;
});
attempt('1i: the saved padding field is written from the size: on below 100, off at 100', () =>
  cfg.paddingFromSize(75) === true && cfg.paddingFromSize(50) === true && cfg.paddingFromSize(100) === false);

// ── 2. Each action starts at its suggested size (the ticket's table) ──

const SUGGESTED = { attack: 65, destroy: 65, idle: 85, jump: 75, custom_action: 75, walking: 100, crouch: 100, subtle_motion: 100 };
for (const [action, pct] of Object.entries(SUGGESTED)) {
  attempt(`2: ${action} starts at ${pct}%`, () => cfg.suggestedSizePct(action) === pct);
}
attempt('2i: every Animate action has a suggestion on the slider\'s steps', () =>
  Object.keys(cfg.ACTION_STYLE_MAP).every((a) => {
    const p = cfg.suggestedSizePct(a);
    return Number.isInteger(p) && p >= 50 && p <= 100 && p % 5 === 0;
  }));
attempt('2j: an unknown action starts at 100, today\'s default for a plain action', () =>
  cfg.suggestedSizePct('not_an_action') === 100);
attempt('2k: only Attack, Destroy and Idle start somewhere today\'s defaults did not (75 on, 100 off)', () => {
  const today = { attack: 75, jump: 75, destroy: 75, custom_action: 75, walking: 100, idle: 100, crouch: 100, subtle_motion: 100 };
  const changed = Object.keys(today).filter((a) => cfg.suggestedSizePct(a) !== today[a]).sort();
  return JSON.stringify(changed) === JSON.stringify(['attack', 'destroy', 'idle']);
});

// ── 3. Jump's starting words (DESIGN 2026-12-11-038: one jump that lands, at 16, 8 and 6 frames) ──

// DESIGN 2026-12-11-058 (route 1 of BUILD-2 -056): the -038 words in 55
// characters, so they fit the motion box on every phone (AUDIT r1 F1).
const JUMP = 'one jump in place: crouch, spring up, land, stand still';
// The words before (test 3), which gave a run or a hang (DESIGN -038).
const FORMER = 'jumping high into the air';
attempt('3a: Jump\'s starting words are DESIGN\'s: "one jump in place: crouch, spring up, land, stand still"', () => cfg.startWordsFor('jump') === JUMP);
attempt('3a2: they are 55 characters at most, the most the motion box shows on every phone (AUDIT r1 F1)', () => cfg.startWordsFor('jump').length <= 55);
attempt('3b: no other action has starting words', () =>
  Object.keys(cfg.ACTION_STYLE_MAP).filter((a) => a !== 'jump').every((a) => cfg.startWordsFor(a) === ''));
attempt('3c: picking Jump with an empty box fills it', () => cfg.nextMotionText('walking', 'jump', '') === JUMP);
attempt('3d: picking Jump with only spaces in the box fills it', () => cfg.nextMotionText('attack', 'jump', '   ') === JUMP);
attempt('3e: picking Jump keeps text the person typed', () => cfg.nextMotionText('walking', 'jump', 'small hop') === 'small hop');
attempt('3f: leaving Jump with its words unchanged clears them', () => cfg.nextMotionText('jump', 'walking', JUMP) === '');
attempt('3g: leaving Jump keeps words the person edited', () =>
  cfg.nextMotionText('jump', 'walking', `${JUMP}, arms up`) === `${JUMP}, arms up`);
attempt('3h: changing between two other actions never touches the box', () =>
  cfg.nextMotionText('walking', 'attack', '') === '' && cfg.nextMotionText('walking', 'attack', 'sword swing') === 'sword swing');
attempt('3i: the same action again changes nothing', () =>
  cfg.nextMotionText('jump', 'jump', JUMP) === JUMP && cfg.nextMotionText('jump', 'jump', '') === '');
attempt('3j: the words fit the box (500 characters) and stay one line', () => JUMP.length < 500 && !/\n/.test(JUMP));
attempt('3k: the motion check stays quiet on them (no line under the box)', () => mw.motionCatch(JUMP, 'jump') === null);
attempt('3l: no em dash in them', () => !JUMP.includes('\u2014'));
// A form saved with Jump and the words before, untouched, loads with today's
// (HQ 2026-12-11-041): the form restores the last-used words, so without this
// a returning person keeps sending the words that gave a run.
attempt('3m: the last form, saved with Jump and the words before, loads with today\'s', () =>
  restore({ selectedAction: 'jump', motionPrompt: FORMER }).motionPrompt === JUMP);
attempt('3n: so does a template saved that way', () => {
  store.set('spritebrew:animate:templates', JSON.stringify([{ id: 't1', name: 'Hop', createdAt: 1, config: saved({ selectedAction: 'jump', motionPrompt: FORMER }) }]));
  const t = cfg.loadTemplates();
  store.delete('spritebrew:animate:templates');
  return t.length === 1 && t[0].config.motionPrompt === JUMP;
});
attempt('3o: words the person changed stay as they are', () =>
  restore({ selectedAction: 'jump', motionPrompt: `${FORMER}, arms up` }).motionPrompt === `${FORMER}, arms up`);
// HQ 2026-12-11-045: only the card's own words, exactly; a person's own words
// are never replaced, George's "Hop" and "Jumping" among them.
attempt('3o2: a person\'s own words stay: "Hop", "Jumping"', () =>
  restore({ selectedAction: 'jump', motionPrompt: 'Hop' }).motionPrompt === 'Hop'
  && restore({ selectedAction: 'jump', motionPrompt: 'Jumping' }).motionPrompt === 'Jumping');
attempt('3o3: so does anything not exactly the card\'s words: capitals, a space, a full stop', () =>
  ['Jumping high into the air', 'jumping high into the air ', ' jumping high into the air', 'jumping high into the air.']
    .every((t) => restore({ selectedAction: 'jump', motionPrompt: t }).motionPrompt === t));
attempt('3p: the words before, saved with another action, stay (the person kept them there)', () =>
  restore({ selectedAction: 'walking', motionPrompt: FORMER }).motionPrompt === FORMER);
attempt('3q: today\'s words and an empty box load as saved', () =>
  restore({ selectedAction: 'jump', motionPrompt: JUMP }).motionPrompt === JUMP && restore({ selectedAction: 'jump', motionPrompt: '' }).motionPrompt === '');
// AUDIT jump-words-1 r1 F2: a saved copy of the words before loads as today's
// (3m, 3n), so the words before can only be in the box because the person put
// them there: leaving Jump keeps them, as it keeps anything typed.
attempt('3r: leaving Jump with the words before keeps them (the person\'s own now)', () =>
  cfg.nextMotionText('jump', 'walking', FORMER) === FORMER);
// AUDIT jump-words-1 r1 F3: only the filled-in words exactly are cleared.
attempt('3s: leaving Jump keeps near misses: today\'s words or the words before with a space or in capitals', () =>
  [`${JUMP} `, JUMP.toUpperCase(), `${FORMER} `, FORMER.toUpperCase()].every((t) => cfg.nextMotionText('jump', 'walking', t) === t));

// ── 4. The accepted character follows the size (DESIGN 2026-12-03-026) ──
// G4 puts the action after Use This, so the size must re-fit the accepted
// character: from Auto-Prep's base when it has one; a character with pixel
// edits, or one kept from before this change, is prepared again instead
// (edits were made at their own size, as with a resolution change).

const SRC = { dataUrl: 'data:src', width: 48, height: 48, skipBgRemoval: false, tolerance: 30 };
const pending = ch.startPrep(SRC);
const accept = (extra) => ch.acceptPrep(pending, { dataUrl: 'data:fit100', width: 128, height: 128, edited: false, skipBgRemoval: false, tolerance: 30, pct: 100, base: 'data:base', ...extra });
attempt('4a: Use This keeps the size the character was fitted at and its base', () => {
  const c = accept().character;
  return c.pct === 100 && c.base === 'data:base' && c.dataUrl === 'data:fit100';
});
attempt('4b: a character with pixel edits keeps no base (it is never re-fitted)', () => {
  const c = accept({ edited: true }).character;
  return c.edited === true && c.base === undefined && c.pct === 100;
});
attempt('4c: no character: nothing to do', () => ch.sizePlan(null, 65) === 'none');
attempt('4d: the same size: nothing to do', () => ch.sizePlan(accept().character, 100) === 'same');
attempt('4e: another size with a base: re-fit', () => ch.sizePlan(accept().character, 65) === 'refit');
attempt('4f: another size with pixel edits: prepare again', () => ch.sizePlan(accept({ edited: true }).character, 65) === 'reprep');
attempt('4g: a kept character from before (no size, no base): prepare again only for room under 100', () => {
  const old = { dataUrl: 'data:old', width: 128, height: 128, edited: false, source: SRC };
  return ch.sizePlan(old, 65) === 'reprep' && ch.sizePlan(old, 100) === 'same';
});
attempt('4h: a re-fit replaces only the image and its size', () => {
  const st = accept();
  const next = ch.applyRefit(st, { base: 'data:base', pct: 65, dataUrl: 'data:fit65' });
  const c = next.character;
  return c.dataUrl === 'data:fit65' && c.pct === 65 && c.base === 'data:base' && c.width === 128 && c.height === 128 &&
    c.edited === false && c.source === st.character.source && next.pending === st.pending;
});
attempt('4i: a late re-fit for a character since replaced or removed changes nothing', () => {
  const st = accept({ base: 'data:other' });
  const removed = ch.removeCharacter();
  return ch.applyRefit(st, { base: 'data:base', pct: 65, dataUrl: 'data:fit65' }) === st &&
    ch.applyRefit(removed, { base: 'data:base', pct: 65, dataUrl: 'data:fit65' }) === removed;
});
attempt('4j: back to the first size gives the first fit\'s size again', () => {
  const st = ch.applyRefit(ch.applyRefit(accept(), { base: 'data:base', pct: 65, dataUrl: 'data:fit65' }), { base: 'data:base', pct: 100, dataUrl: 'data:fit100' });
  return st.character.pct === 100 && st.character.dataUrl === 'data:fit100' && ch.sizePlan(st.character, 100) === 'same';
});
attempt('4l: Use This carries the fit\'s plan with the character, with pixel edits too (whole pixels)', () => {
  const f = { mode: 'up', k: 2 };
  return accept({ fit: f }).character.fit === f && accept({ fit: f, edited: true }).character.fit === f && !('fit' in accept().character);
});
attempt('4k: a re-prep opens on the character\'s source, as "Prepare at N" does', () => {
  const st = ch.startReprep(accept({ edited: true }));
  return st.pending && st.pending.dataUrl === 'data:src' && st.character && st.character.edited === true;
});

// ── 5. The words (the ticket, with DESIGN 2026-12-03-026's three changes) ──

attempt('5a: the label is "Room to move"', () => rm.ROOM_TO_MOVE_LABEL === 'Room to move');
attempt('5b: the help line', () => rm.ROOM_TO_MOVE_HELP === 'Leave room for jumps, swings and effects. The frame size and the cost stay the same.');
// The slider sets a ceiling, so its words say "up to" (DESIGN 2026-12-23-013,
// section 4; HQ -015): the "Used" line says why the figure may be smaller.
attempt('5c: the slider\'s value: "up to {65}% of the frame", and at 100 "up to 100% of the frame"', () =>
  rm.sizeValueText(65) === 'up to 65% of the frame' && rm.sizeValueText(100) === 'up to 100% of the frame'
  && !rm.sizeValueText(100).includes('fills'));
attempt('5d: Auto-Prep\'s detail row before a fit: "up to {65}% of the frame, set in step 2", at 100 too (after a fit, scripts/pixel-fit-test.mjs 4)', () =>
  rm.characterSizeDetail(null, 65) === 'up to 65% of the frame, set in step 2' && rm.characterSizeDetail(null, 100) === 'up to 100% of the frame, set in step 2');
attempt('5e: the step 1 line under the size line', () =>
  rm.roomToMoveStepOneLine(65) === 'Room to move: 65% of the frame. Change it in step 2.');
attempt('5f: the Suggested line and its Use', () =>
  rm.suggestedLine('Attack', 65) === 'Suggested for Attack: 65%' && rm.suggestionButtonLabel(65) === 'Use 65%');
attempt('5g: the card\'s line and button when a fresh prep is needed', () =>
  rm.cardSizeLine(100, 65) === 'Prepared at 100%. Room to move is set to 65%.' && rm.prepareAtLabel(65) === 'Prepare at 65%');
attempt('5h: the card\'s line for a character kept from before Room to move (its size unknown)', () =>
  rm.cardSizeLine(undefined, 65) === 'Room to move is set to 65%.');
attempt('5i: the line under the motion box while it holds Jump\'s filled words (DESIGN 2026-12-11-038, -067; the background tip, DESIGN 2026-12-14-080, HQ -081)', () =>
  rm.JUMP_FILLED_LINE === 'Filled in for Jump: it asks for one jump that lands. Works best from a standing picture with its background removed.');
attempt('5i3: the tip names the prep card\'s own control, the background removed (a kept background swung, PILOT 2026-12-14-077 J-5)', () =>
  /with its background removed\.$/.test(rm.JUMP_FILLED_LINE) && (rm.JUMP_FILLED_LINE.match(/\./g) || []).length === 2);
attempt('5i2: the line no longer says a mid-step picture comes back as a walk (the confirm test\'s mid-step knight jumped, DESIGN -067)', () =>
  !/mid-step|walk/i.test(rm.JUMP_FILLED_LINE));
attempt('5j: no em dash in any of the words', () =>
  Object.values(rm).filter((v) => typeof v === 'string').every((v) => !v.includes('\u2014')) &&
  [rm.sizeValueText(65), rm.characterSizeDetail(65), rm.roomToMoveStepOneLine(65), rm.suggestedLine('Idle', 85), rm.cardSizeLine(100, 65)].every((v) => !v.includes('\u2014')));

// ── 6. The re-fit itself, run offline with a fake decode and fit (AUDIT headroom r1, L1 and L2) ──
// runRefit is the hook's whole job: it decodes the base, fits it at the
// character's width and the new size, and applies it; a re-fit that fails
// drops the base, so the card offers "Prepare at {pct}%" and Generate is on
// again; a cancelled one changes nothing.

async function attemptAsync(name, fn) {
  let ok = false;
  try { ok = (await fn()) === true; } catch { ok = false; }
  check(name, ok);
}
function harness(st, { failLoad = false, failFit = false } = {}) {
  const h = { state: st, loads: [], fits: [], updates: 0 };
  h.deps = {
    load: async (src) => { h.loads.push(src); if (failLoad) throw new Error('decode'); return { img: src }; },
    fit: (img, size, pct) => { h.fits.push([img.img, size, pct]); if (failFit) throw new Error('fit'); return { dataUrl: `data:fit${pct}`, fit: { mode: 'up', k: 1, frame: size, pct } }; },
  };
  h.update = (fn) => { h.updates++; h.state = fn(h.state); };
  return h;
}

attempt('6a: Generate waits exactly while a re-fit is due (refitPending is sizePlan\'s refit)', () =>
  typeof ch.refitPending === 'function' &&
  ch.refitPending(accept().character, 65) === true && ch.refitPending(accept().character, 100) === false &&
  ch.refitPending(accept({ edited: true }).character, 65) === false && ch.refitPending(null, 65) === false);
await attemptAsync('6b: the re-fit fits the base at the character\'s width and the new size, then applies it with its plan', async () => {
  const h = harness(accept());
  await ch.runRefit(h.state.character, 65, h.deps, h.update, () => false);
  const c = h.state.character;
  return h.loads.length === 1 && h.loads[0] === 'data:base' && h.fits.length === 1 &&
    h.fits[0][0] === 'data:base' && h.fits[0][1] === 128 && h.fits[0][2] === 65 &&
    c.pct === 65 && c.dataUrl === 'data:fit65' && c.base === 'data:base' && ch.refitPending(c, 65) === false &&
    c.fit && c.fit.pct === 65 && c.fit.frame === 128; // whole pixels: the re-fit's plan goes with the character
});
await attemptAsync('6c: a re-fit cancelled while it decodes changes nothing', async () => {
  const h = harness(accept());
  const st = h.state;
  await ch.runRefit(st.character, 65, h.deps, h.update, () => true);
  return h.updates === 0 && h.state === st && h.fits.length === 0;
});
await attemptAsync('6d: a base that cannot be decoded is dropped: the card offers "Prepare at 65%" and Generate is on', async () => {
  const h = harness(accept(), { failLoad: true });
  await ch.runRefit(h.state.character, 65, h.deps, h.update, () => false);
  const c = h.state.character;
  return h.updates === 1 && c.base === undefined && c.pct === 100 && c.dataUrl === 'data:fit100' &&
    ch.sizePlan(c, 65) === 'reprep' && ch.refitPending(c, 65) === false && ch.sizePlan(c, 100) === 'same';
});
await attemptAsync('6e: a fit that throws is treated the same way', async () => {
  const h = harness(accept(), { failFit: true });
  await ch.runRefit(h.state.character, 65, h.deps, h.update, () => false);
  return h.state.character.base === undefined && ch.sizePlan(h.state.character, 65) === 'reprep';
});
await attemptAsync('6f: a failure cancelled meanwhile changes nothing', async () => {
  const h = harness(accept(), { failLoad: true });
  const st = h.state;
  await ch.runRefit(st.character, 65, h.deps, h.update, () => true);
  return h.updates === 0 && h.state === st;
});
attempt('6g: a late failure for a character since replaced or removed changes nothing', () => {
  const st = accept({ base: 'data:other' });
  const removed = ch.removeCharacter();
  return ch.dropRefitBase(st, 'data:base') === st && ch.dropRefitBase(removed, 'data:base') === removed;
});
await attemptAsync('6h: nothing to do (same size, pixel edits, no character): no decode', async () => {
  const h = harness(accept());
  await ch.runRefit(h.state.character, 100, h.deps, h.update, () => false);
  await ch.runRefit(accept({ edited: true }).character, 65, h.deps, h.update, () => false);
  return h.loads.length === 0 && h.updates === 0;
});

// ── 7. The lines that wire it in (source pins, so each is held by name, not only by D0's whole-file pin) ──

const readSrc = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const hook = readSrc('src/components/sprites/useCharacterRefit.ts');
const form = readSrc('src/components/sprites/AnimateForm.tsx');
const prep = readSrc('src/components/sprites/CharacterAutoPrep.tsx');
// Where it stands (headroom Part 2, HQ 2026-12-08-017): the hook also takes
// the placement and the move for a character with no base
// (scripts/where-it-stands-test.mjs 6c).
check('7a: the hook runs the re-fit at the form\'s size with the real decode and the whole-pixel fit',
  hook.includes('void runRefit(character, characterSizePct, { load: loadImage, fit: fitToTransparentSquareWhole, place: placeWhole }, update, () => cancelled, anchor);'));
check('7b: the hook cancels a re-fit on any change', /return \(\) => \{\s*cancelled = true;\s*\};/.test(hook));
check('7c: the form runs the hook on the accepted character and the size',
  form.includes('useCharacterRefit(character, characterSizePct, characterAnchor, setCharState);'));
check('7d: Generate is off while a re-fit is due',
  form.includes('&& !refitPending(character, characterSizePct, characterAnchor);') && /const canGenerate = [^\n]*!refitPending\(character, characterSizePct, characterAnchor\)/.test(form));
check('7e: an action picked sets its suggested size, except while a saved config is restored',
  /if \(restoringPaddingRef\.current\) \{\s*restoringPaddingRef\.current = false;\s*return;\s*\}\s*setCharacterSizePct\(suggestedSizePct\(selectedAction\)\);/.test(form));
check('7f: the preview shows the accepted character', form.includes('previewDataUrl={characterDataUrl}'));
check('7g: the card offers "Prepare at {pct}%" when a fresh prep is needed',
  /\{!sizeWarning && roomReprep && !pendingPrep && \([\s\S]{0,400}?onClick=\{handleReprep\}[\s\S]{0,80}?\{prepareAtLabel\(characterSizePct\)\}/.test(form));
check('7i: the line shows only while the box holds the action\'s filled-in words, exactly (only Jump has them)',
  form.includes('{startWordsFor(selectedAction) !== \'\' && motionPrompt === startWordsFor(selectedAction) && (')
  && /<p data-jump-filled className="text-xs font-mono text-text-secondary mt-1">\{JUMP_FILLED_LINE\}<\/p>/.test(form)
  && (form.match(/JUMP_FILLED_LINE/g) || []).length === 2);
check('7h: Use This passes the fitted size, the base and the fit\'s plan from Auto-Prep',
  /pct: prepared\.pct,\s*base,\s*fit: prepared\.fit,\s*\}\);/.test(prep));

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
