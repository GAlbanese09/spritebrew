// scripts/editor-strip-room-test.mjs
//
// XF-L1 (AUDIT features-r1; HQ 2026-12-29-404): the editor's view ends above
// the frame strip, so every row of the picture stays clear of it, at opening
// and with Every frame on; a picture shown whole stays whole when bars take
// room at the top; and the view from before comes back when they go, if the
// person left it as the editor set it; Replace color's sheet counts only
// past the strip (XF-R1). The pure steps are in
// editor-zoom-test 9; these are the wiring pins. Run from the repo root:
// `node scripts/editor-strip-room-test.mjs`.

import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const src = fs.readFileSync(path.join(ROOT, 'src/components/sprites/PixelEditorBody.tsx'), 'utf8');
let failed = 0;
function check(name, ok) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}`);
  if (!ok) failed++;
}

check('s1: the strip is measured from [data-frame-strip], from the canvas area\'s bottom, plus 8 px, and 0 while it has no height',
  src.includes("const strip = stripShown ? area?.querySelector<HTMLElement>('[data-frame-strip]') : null;")
  && src.includes('const v = r.height > 0 ? Math.max(0, Math.ceil(area.getBoundingClientRect().bottom - r.top + 8)) : 0;')
  && src.includes('const stripShown = framesMode && editorWidth > 0;'));
check('s2: the view ends above the strip or above Replace color\'s sheet, whichever reaches further',
  src.includes('const viewBottom = Math.max(replaceInset, stripInset);') && src.includes('...(viewBottom > 0 ? { bottom: viewBottom } : {}),') && !src.includes('...(replaceInset > 0 ? { bottom: replaceInset } : {}),'));
check('s3: with the strip ending the view, a fitted picture keeps the top\'s padding below it, in every fit and centring',
  src.includes('padBottomRef.current = stripInset > 0 && stripInset >= replaceInset ? FIT_PAD_TOP : FIT_PAD_BOTTOM;')
  && (src.match(/fitPanY\(\)/g) || []).length === 0 && (src.match(/fitZoom\(/g) || []).length === 2
  && src.includes('fitZoom(c.clientWidth, c.clientHeight, frameWidth, frameHeight, pad)') && src.includes('fitZoom(container.clientWidth, container.clientHeight, editorWidth, editorHeight, pad)'));
check('s4: the strip arriving just after opening opens the picture again in the room above it, by the opening rule, if the view is still the opening one',
  src.includes('if (old === 0 && v > 0) stripArrivedRef.current = true;')
  && src.includes('if (arrived && opened && sameZoomView({ zoom: zoomRef.current, pan: panRef.current }, opened)) {')
  && src.includes('const z1 = openingZoom(openingPreferredRef.current || zoomRef.current, f);'));
check('s5: bars or a growing strip: a picture shown whole is fitted if it no longer fits, centred again at its zoom if it does',
  src.includes("const step = keepWhole ? roomTakenStep(z, prev, f, MAX_ZOOM) : 'none';")
  && src.includes("} else if (atFit || step === 'fit' || z < minZoomRef.current - 1e-9) {")
  && src.includes("} else if (step === 'centre') {\n        put(z, { x: panRef.current.x, y: fitPanY(pad) });"));
check('s6: the view before the bars, and the one the editor left (as commitZoomPan clamps it), are kept; when the bars go and the view is untouched, the first comes back',
  src.includes('barsSavedRef.current = { zoom: zoomRef.current, pan: { ...panRef.current } };')
  && src.includes('left = { zoom: clamp(nz, minZoomRef.current, MAX_ZOOM), pan: { ...panRef.current } };')
  && src.includes('barsRestoreRef.current = saved && left && sameZoomView({ zoom: zoomRef.current, pan: panRef.current }, left) ? saved : null;')
  && src.includes('const barsBack = barsRestoreRef.current;'));

check('s7: XF-R1 (AUDIT ship-6-repairs-r1): Replace color\'s sheet is measured against the frame strip, so a sheet that reaches no higher than the strip changes no view and leaves no view waiting for a later resize',
  src.includes('const reach = sheetReach(v, stripInsetRef.current);')
  && src.includes('const r = sheetInset(sheetViewStateRef.current, reach, { zoom: zoomRef.current, pan: panRef.current });')
  && src.includes('setReplaceInset(reach);') && !src.includes('setReplaceInset(v);')
  && src.includes('stripInsetRef.current = stripInset;'));

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
