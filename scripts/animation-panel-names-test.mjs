// scripts/animation-panel-names-test.mjs
//
// Offline source pins for the frame panel's row names (AnimationPanel.tsx,
// STYLE_ROW_NAMES and STYLE_ROW_TYPES, and the names for an Animate My
// Character result). HQ 2026-12-09-014 (DESIGN -011): the row for Retro
// Diffusion's Destroy action is named "Destroy", the action's name in the
// form, not "Death", in both places. HQ 2026-12-09-036 (AUDIT 2026-12-09-034
// L1): its row type is `destroy` in both, as a result with sheet details
// already gets, so the Type select reads "Destroy" over it too. Run from the repo root:
// `node scripts/animation-panel-names-test.mjs`. Reads the source only and
// prints only case names and pass or fail.

import fs from 'node:fs';
import path from 'node:path';

const src = fs.readFileSync(path.join(process.cwd(), 'src/components/sprites/AnimationPanel.tsx'), 'utf8');
const block = (name) => {
  const m = src.match(new RegExp(`const ${name}: Record<string, string\\[\\]> = \\{([\\s\\S]*?)\\n\\};`));
  return m ? m[1] : '';
};
const names = block('STYLE_ROW_NAMES');
const types = block('STYLE_ROW_TYPES');
let failed = 0;
const check = (name, ok) => { console.log(`${ok ? 'pass' : 'FAIL'}  ${name}`); if (!ok) failed++; };

check('1: Destroy\'s row is named "Destroy"', names.includes("advanced_animation_destroy: ['Destroy'],"));
check('2: no row is named "Death"', names !== '' && !/'Death'/.test(names));
check('3: Destroy\'s row type is destroy', types.includes("advanced_animation_destroy: ['destroy'],"));
check('4: the other advanced action rows keep their names', [
  "advanced_animation_walking: ['Walk'],", "advanced_animation_idle: ['Idle'],", "advanced_animation_attack: ['Attack'],",
  "advanced_animation_jump: ['Jump'],", "advanced_animation_crouch: ['Crouch'],", "advanced_animation_subtle_motion: ['Subtle Motion'],",
  "advanced_animation_custom_action: ['Animation'],",
].every((l) => names.includes(l)));
// An Animate My Character result (any_animation_<action>) with no sheet
// details, or with the layout set by hand, takes its row name from this map.
const animate = (src.match(/const nameMap: Record<string, \{ name: string; type: string; fps: number \}> = \{([\s\S]*?)\n {4}\};/) ?? [])[1] ?? '';
check('5: an Animate My Character Destroy row is named "DESTROY", its type destroy', animate.includes("destroy: { name: 'DESTROY', type: 'destroy', fps: 8 },"));
check('6: no Animate My Character row is named "DEATH"', animate !== '' && !/'DEATH'/.test(animate));
check('7: the other Animate My Character rows keep their names', [
  "walking: { name: 'WALK', type: 'walk', fps: 8 },", "idle: { name: 'IDLE', type: 'idle', fps: 6 },",
  "attack: { name: 'ATTACK', type: 'attack', fps: 12 },", "jump: { name: 'JUMP', type: 'jump', fps: 10 },",
  "crouch: { name: 'CROUCH', type: 'crouch', fps: 6 },", "subtle_motion: { name: 'SUBTLE MOTION', type: 'subtle', fps: 4 },",
  "custom_action: { name: 'ANIMATION', type: 'custom', fps: 8 },",
].every((l) => animate.includes(l)));
// The type's own label, which the Type select shows over the row.
const constants = fs.readFileSync(path.join(process.cwd(), 'src/lib/constants.ts'), 'utf8');
check('8: the destroy type is labelled "Destroy", with the death type\'s defaults (6 frames, 8 fps, not directional)',
  constants.includes("{ id: 'destroy', label: 'Destroy', defaultFrames: 6, defaultFps: 8, description: 'Death/destruction', defaultDirectional: false },")
  && constants.includes("{ id: 'death', label: 'Death', defaultFrames: 6, defaultFps: 8, description: 'Death animation', defaultDirectional: false },"));
check('9: no row type in the panel is death any more', types !== '' && !/'death'/.test(types) && animate !== '' && !/type: 'death'/.test(animate));
process.exit(failed ? 1 : 0);
