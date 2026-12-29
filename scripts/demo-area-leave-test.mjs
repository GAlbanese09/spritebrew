// scripts/demo-area-leave-test.mjs
//
// The preview page's Demo Area, left while it starts (HQ room
// 2026-12-29-375; BUILD-2 -373): its set-up awaits each frame's picture,
// and the page can be left in between. The cleanup destroys the app; the
// set-up must then stop, not go on to the destroyed app's ticker (which
// threw "Cannot read properties of null (reading 'add')" in the console).
// BUILD's browser run leaves /preview mid-start and counts page errors
// (build/harness/ai-mark/ship5/). Run from the repo root:
// `node scripts/demo-area-leave-test.mjs`. Prints only case names and pass
// or fail.

import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
let failed = 0;
function check(name, ok, note) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || note === undefined ? '' : ` (${JSON.stringify(note).slice(0, 300)})`}`);
  if (!ok) failed++;
}
const src = fs.readFileSync(path.join(ROOT, 'src/components/sprites/DemoArea.tsx'), 'utf8');
const init = src.slice(src.indexOf('const init = async () => {'), src.indexOf('init();'));

check('1 the set-up stops after app.init when the page was left', /await app\.init\([\s\S]*?\}\);\s*if \(destroyed\) \{\s*app\.destroy\(true\);\s*return;\s*\}/.test(init));
const awaits = [...init.matchAll(/await new Promise<void>\(\(r\) => \{[\s\S]*?\}\);/g)];
check('2 after each frame\'s picture loads, it stops if the page was left meanwhile', awaits.length === 1 && /^\s*(\/\/[^\n]*\n\s*)*if \(destroyed\) return;/.test(init.slice(awaits[0].index + awaits[0][0].length)), init.slice(awaits[0]?.index ?? 0, (awaits[0]?.index ?? 0) + 260));
check('3 no other await in the set-up', (init.match(/\bawait\b/g) || []).length === 2);
const guard = awaits[0] ? init.indexOf('if (destroyed) return;', awaits[0].index) : -1;
check('4 the ticker is reached only past those checks', guard > 0 && init.indexOf('app.ticker.add(') > guard && init.indexOf('spritesRef.current = spriteMap;') > guard);
check('5 no em dash in this test', !fs.readFileSync(path.join(ROOT, 'scripts/demo-area-leave-test.mjs'), 'utf8').includes('\u2014'));

console.log(`\n${failed} failed`);
process.exit(failed ? 1 : 0);
