// "Suggest ramps" (DESIGN design/tickets/suggest-ramps.md; HQ 2026-12-29-075):
// the pure part. DESIGN's five tests in words, the grouping rules and the
// words. Made-up palettes only. Run: node scripts/suggest-ramps-test.mjs
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.suggest-ramps-test');
await build({
  entryPoints: { sr: path.join(ROOT, 'src/lib/suggestRamps.ts'), pr: path.join(ROOT, 'src/lib/paletteRamps.ts') },
  bundle: true, format: 'esm', platform: 'node', outdir: OUT, outExtension: { '.js': '.mjs' }, logLevel: 'silent',
  tsconfig: path.join(ROOT, 'tsconfig.json'),
});
const S = await import(pathToFileURL(path.join(OUT, 'sr.mjs')).href);
const R = await import(pathToFileURL(path.join(OUT, 'pr.mjs')).href);

let failed = 0;
function check(name, ok, note) {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || note === undefined ? '' : ` (${JSON.stringify(note).slice(0, 500)})`}`);
  if (!ok) failed++;
}
const pal = (colors, rows) => ({ id: 'p1', name: 'Test', colors, ...(rows ? { rows } : {}) });
const darkToLight = (p, row) => row.every((i, k) => k === 0 || R.lightness(p.colors[row[k - 1]]) <= R.lightness(p.colors[i]));

// A made-up 16-color palette: four ramps of four (red, green, blue, grey),
// shuffled so places and ramps do not line up.
const red = ['#3a0d12', '#7a1f26', '#c0393f', '#f2867a'];
const green = ['#12301a', '#2d6a35', '#4fa64f', '#a6e08a'];
const blue = ['#101a3a', '#24407a', '#3f72c0', '#8ec0f2'];
const grey = ['#1a1a1a', '#555555', '#999999', '#dddddd'];
const sixteen = [red[2], grey[0], blue[3], green[1], red[0], grey[2], blue[1], green[3], red[3], grey[1], blue[0], green[0], red[1], grey[3], blue[2], green[2]];

// ── 1. DESIGN's test 1: sixteen colors, none in ramps.
{
  const p = pal(sixteen);
  check('1a: the button shows with 3 loose colors or more', S.canSuggest(p) && !S.canSuggest(pal(['#000000', '#ffffff'])) && S.canSuggest(pal(['#000000', '#777777', '#ffffff'])));
  const s = S.suggestRamps(p);
  check('1b: four ramps from 16 colors, none left out', s.made === 4 && s.used === 16 && s.left === 0 && !s.hadRamps, s);
  check('1c: every ramp runs dark to light', s.palette.rows.every((r) => darkToLight(s.palette, r)));
  const asSets = s.palette.rows.map((r) => r.map((i) => sixteen[i]).sort().join(',')).sort();
  const want = [red, green, blue, grey].map((r) => [...r].sort().join(',')).sort();
  check('1d: the ramps are the four hues', JSON.stringify(asSets) === JSON.stringify(want), asSets);
  check('1e: every color keeps its place; only the rows change', JSON.stringify(s.palette.colors) === JSON.stringify(sixteen) && s.palette.id === 'p1' && s.palette.name === 'Test');
  check('1f: the line counts them', S.SUGGEST_WORDS.made(s) === 'Made 4 ramps from 16 colors.', S.SUGGEST_WORDS.made(s));
  const back = S.undoSuggest(s.palette, p);
  check('1g: Undo puts all 16 back, with no rows', JSON.stringify(back.colors) === JSON.stringify(sixteen) && back.rows === undefined);
  check('1h: Undo stands while the palette is as the press left it, and goes after any other change', S.suggestUndoStands(s.palette, s.palette)
    && !S.suggestUndoStands({ ...s.palette, colors: [...s.palette.colors.slice(0, 15), '#123456'] }, s.palette)
    && !S.suggestUndoStands({ ...s.palette, rows: s.palette.rows.slice(1) }, s.palette) && !S.suggestUndoStands(null, s.palette)
    && !S.suggestUndoStands({ ...s.palette, id: 'other' }, s.palette));
  check('1i: Undo keeps a rename made since', S.undoSuggest({ ...s.palette, name: 'Renamed' }, p).name === 'Renamed');
}

// ── 2. DESIGN's test 2: Ramp 1 already set.
{
  const p = pal(sixteen, [[4, 12, 0, 8]]);
  const s = S.suggestRamps(p);
  check('2a: Ramp 1 is unchanged byte for byte; the new ramps come after it', JSON.stringify(s.palette.rows[0]) === JSON.stringify([4, 12, 0, 8]) && s.made === 3 && s.palette.rows.length === 4 && s.used === 12, s.palette.rows);
  check('2b: no place of Ramp 1 is put into a new ramp', s.palette.rows.slice(1).flat().every((i) => ![4, 12, 0, 8].includes(i)));
  check('2c: the line adds "Your other ramps were not changed."', S.SUGGEST_WORDS.made(s) === 'Made 3 ramps from 12 colors. Your other ramps were not changed.', S.SUGGEST_WORDS.made(s));
  const back = S.undoSuggest(s.palette, p);
  check('2d: Undo puts Ramp 1 back alone', JSON.stringify(back.rows) === JSON.stringify([[4, 12, 0, 8]]));
}

// ── 3. DESIGN's test 3: colors too far apart.
{
  const p = pal(['#ff0000', '#00c000', '#0000ff', '#ffff00']);
  const far = pal(['#e01010', '#10a010', '#1010e0']);
  const s = S.suggestRamps(far);
  check('3a: three hues 120 degrees apart: no ramps, nothing changed', s.made === 0 && s.palette === far && s.left === 3, s);
  check('3b: the "No ramps found" words', S.SUGGEST_WORDS.none === 'No ramps found: these colors are too far apart to group. Move them into ramps one by one.');
  check('3c: one grey with chromatic colors far apart groups nothing either', S.suggestRamps(pal(['#808080', '#e01010', '#10a010', '#1010e0'])).made === 0 && S.suggestRamps(p).made === 0);
}

// ── 4. The rules: left out, the hue shift, the wrap at red, equal lightness.
{
  const p = pal([...red, ...blue, '#c8a000']);
  const s = S.suggestRamps(p);
  check('4a: a color alone in its hue stays out, and the line says so', s.made === 2 && s.left === 1 && S.SUGGEST_WORDS.made(s) === 'Made 2 ramps from 8 colors. 1 color fit no ramp and stayed out.', S.SUGGEST_WORDS.made(s));
  const two = S.SUGGEST_WORDS.made({ made: 4, used: 14, left: 2, hadRamps: false });
  check('4b: two left out reads as DESIGN wrote it', two === 'Made 4 ramps from 14 colors. 2 colors fit no ramp and stayed out.', two);
  check('4c: one ramp of one color... of three colors reads "1 ramp"', S.SUGGEST_WORDS.made({ made: 1, used: 3, left: 0, hadRamps: false }) === 'Made 1 ramp from 3 colors.');
  // A pixel artist's skin ramp: redder shadows, yellower lights, about 53 degrees in all.
  const shifted = pal(['#f0c080', '#5a2a2a', '#d08050', '#9a4a3a']);
  const t = S.suggestRamps(shifted);
  check('4d: a ramp with a hue shift of up to 60 degrees stays one ramp, dark to light', t.made === 1 && JSON.stringify(t.palette.rows[0]) === JSON.stringify([1, 3, 2, 0]), t.palette.rows);
  // Purple to yellow (about 150 degrees) is no single ramp.
  check('4d2: purple to yellow is too wide for one ramp', !S.suggestRamps(pal(['#2a1a4a', '#5a2a5a', '#a04a4a', '#e0904a', '#f8d890'])).palette.rows?.some((r) => r.length === 5));
  // Reds either side of 0 degrees: pinkish and orangey reds.
  const wrap = pal(['#5a0a20', '#a01836', '#e0405a', '#c03018', '#f07050']);
  const w = S.suggestRamps(wrap);
  check('4e: reds on both sides of 0 degrees can share a ramp (the circle is cut at its widest gap)', w.made >= 1 && w.palette.rows.some((r) => r.includes(0) && r.includes(3)), w.palette.rows);
  // Steps of 20 degrees but 80 in all: the ramp stops at 60.
  const chain = pal(['#3a1a10', '#6a3a10', '#9a7020', '#c0b040', '#d8e080']);
  const ch = S.suggestRamps(chain);
  check('4e2: small steps that run past 60 degrees start a new group', !ch.palette.rows || ch.palette.rows.every((r) => r.length < 5), ch.palette.rows);
  // Reds either side of 0 degrees, truly: 349 to 357, and 12 to 16.
  const wrap2 = pal(['#60083c', '#a01060', '#f060a0', '#5a0a20', '#a01836']);
  const w2 = S.suggestRamps(wrap2);
  check('4e3: magenta-reds at 349 to 357 degrees and reds at 12 to 16 share a ramp across 0', w2.made === 1 && w2.palette.rows[0].length >= 4, w2.palette.rows);
  // The lighter of two near twins is the more colorful: it takes the place.
  const twin2 = pal(['#3a4672', '#304484', '#6080c0', '#a0c0f0']);
  const tv = S.suggestRamps(twin2);
  check('4f2: of two near twins the more colorful stays, whichever is lighter', tv.made === 1 && tv.palette.rows[0].includes(1) && !tv.palette.rows[0].includes(0), tv.palette.rows);
  // Two colors of one lightness and hue: the more colorful one stays.
  const twin = pal(['#304080', '#3a4672', '#6080c0', '#a0c0f0']);
  const tw = S.suggestRamps(twin);
  check('4f: two of one lightness never share a ramp; the more colorful stays', tw.made === 1 && tw.palette.rows[0].length === 3 && tw.palette.rows[0].includes(0) && !tw.palette.rows[0].includes(1) && tw.left === 1, tw.palette.rows);
  // REV-SR-L1: a long smooth run of one hue (REV's 20 browns, rev-sr-split.mjs) has no chroma step that stands out.
  const hx = (r, g, b) => '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
  const browns = Array.from({ length: 20 }, (_, k) => hx(60 + k * 9, 35 + k * 6, 15 + k * 3));
  const br = S.suggestRamps(pal(browns));
  check('4i: 20 browns in even steps make 3 ramps of 8 or fewer, none left out (REV-SR-L1)', br.made === 3 && br.used === 20 && br.left === 0 && br.palette.rows.every((r) => r.length >= S.MIN_RAMP && r.length <= S.MAX_RAMP), { made: br.made, used: br.used, rows: br.palette.rows });
  check('4i2: each of those ramps runs dark to light across the whole run, every third brown', br.palette.rows?.length === 3 && br.palette.rows.every((r) => darkToLight(br.palette, r)) && JSON.stringify(br.palette.rows.map((r) => [r[0], r[r.length - 1]])) === JSON.stringify([[0, 18], [1, 19], [2, 17]]), br.palette.rows);
  check('4i3: the line counts them all', S.SUGGEST_WORDS.made(br) === 'Made 3 ramps from 20 colors.', S.SUGGEST_WORDS.made(br));
  // Six muted and six vivid browns of one hue: a real step in chroma, so the split is muted against vivid.
  const muted = ['#402712', '#5c412c', '#795d46', '#977a62', '#b69880', '#d7b79e'];
  const vivid = ['#7a4702', '#935e24', '#ac763d', '#c68e56', '#e1a76e', '#fcc087'];
  const mv = S.suggestRamps(pal([...muted, ...vivid]));
  check('4j: twelve browns with a clear step in chroma split muted against vivid', mv.made === 2 && mv.used === 12 && JSON.stringify(mv.palette.rows.map((r) => [...r].sort((a, b) => a - b))) === JSON.stringify([[0, 1, 2, 3, 4, 5], [6, 7, 8, 9, 10, 11]]), mv.palette.rows);
  {
    // REV's brown run from end to end, in 9 to 40 steps: a split never drops a color by itself.
    let bad = null;
    for (let n = 9; n <= 40 && !bad; n++) {
      const run = Array.from({ length: n }, (_, k) => hx(60 + Math.round((k * 171) / (n - 1)), 35 + Math.round((k * 114) / (n - 1)), 15 + Math.round((k * 57) / (n - 1))));
      const r = S.suggestRamps(pal(run));
      if (r.left !== 0 || r.made !== Math.ceil(n / S.MAX_RAMP)) bad = { n, made: r.made, left: r.left, rows: r.palette.rows };
    }
    check('4k2: the same brown run in 9 to 40 steps: every brown in a ramp, in the fewest ramps of 8 or fewer', bad === null, bad);
  }
  {
    // Nine muted browns and one vivid: a step in chroma that would leave one color alone is not a split, so the vivid one stays in.
    const nine = ['#402712', '#513721', '#614731', '#735741', '#856851', '#977a62', '#aa8b74', '#bd9e86', '#d0b198'];
    const one = S.suggestRamps(pal([...nine, '#fcc087']));
    check('4j2: nine muted browns and one vivid: two ramps of five, the vivid one in a ramp', one.made === 2 && one.used === 10 && one.left === 0 && one.palette.rows.some((r) => r.includes(9)), one.palette.rows);
  }
  // Long runs of every kind: a split never makes a part under 2 or over 8, so it never drops a color by itself.
  {
    let bad = null;
    for (let n = 9; n <= 40 && !bad; n++) for (const [dr, dg, db] of [[9, 6, 3], [6, 5, 4], [4, 7, 9], [8, 3, 5]]) {
      const run = Array.from({ length: n }, (_, k) => hx(Math.min(255, 20 + Math.round(k * dr * 20 / n)), Math.min(255, 15 + Math.round(k * dg * 20 / n)), Math.min(255, 10 + Math.round(k * db * 20 / n))));
      const r = S.suggestRamps(pal(run));
      const rows = r.palette.rows ?? [];
      if (rows.some((row) => row.length > S.MAX_RAMP || row.length < S.MIN_RAMP) || r.used + r.left !== n) { bad = { n, d: [dr, dg, db], rows }; break; }
    }
    check('4k: long runs of 9 to 40: every ramp holds 2 to 8, and the counts add up', bad === null, bad);
  }
  check('4g: a bad color value is passed over, never a crash', S.suggestRamps(pal(['#000000', 'oops', '#444444', '#888888'])).made === 1);
  check('4h: greys make one ramp of their own, even beside a grey-blue', S.suggestRamps(pal(['#202020', '#606060', '#a0a0a0', '#405080', '#6070a0'])).palette.rows.some((r) => r.join() === '0,1,2'));
}

// ── 5. Art mapped by place is unchanged: the colors and their order never move.
{
  for (const p of [pal(sixteen), pal(sixteen, [[1, 9, 5, 13]]), pal([...red, ...green])]) {
    const s = S.suggestRamps(p);
    if (JSON.stringify(s.palette.colors) !== JSON.stringify(p.colors)) { check('5: colors and places unchanged', false, p.colors); break; }
  }
  check('5: colors and places are unchanged for every palette tried', true);
  check('5b: no place sits in two rows after a press', (() => { const s = S.suggestRamps(pal(sixteen, [[0, 8]])); const f = s.palette.rows.flat(); return f.length === new Set(f).size; })());
}

// ── 6. Words and no em dash.
check('6a: the button and its hint', S.SUGGEST_WORDS.button === 'Suggest ramps' && S.SUGGEST_WORDS.hint === 'Sorts these colors into ramps by color, dark to light. You can move any color after.');
check('6b: the way in from "Make variants"', S.SUGGEST_WORDS.variantsNone === 'Variants recolor ramps, and this palette has none yet.' && S.SUGGEST_WORDS.variantsFew === 'Variants recolor ramps. Add colors to this palette to make one.');
for (const f of ['src/lib/suggestRamps.ts', 'scripts/suggest-ramps-test.mjs']) {
  check(`6c: no em dash in ${f}`, !fs.readFileSync(path.join(ROOT, f), 'utf8').includes(String.fromCharCode(0x2014)));
}

// ── 7. The button's wiring (HQ 2026-12-29-205: build the button); the browser checks the rest.
{
  const ep = fs.readFileSync(path.join(ROOT, 'src/components/sprites/EditorPalettes.tsx'), 'utf8');
  const rv = fs.readFileSync(path.join(ROOT, 'src/components/sprites/RecolorVariants.tsx'), 'utf8');
  check('7a: under "Not in a ramp", while 3 colors or more are there', /\{canSuggest\(p\) && \(\s*<div className="flex flex-col gap-1 pt-1" data-suggest-ramps="">/.test(ep) && ep.indexOf('data-suggest-ramps') > ep.indexOf('{NOT_IN_RAMP_LABEL}</span>'));
  check('7b: nothing groups: the "No ramps found" line and no Undo; else the palette, the line and one Undo', /* the line names its reason now, and the last Undo stays (11l, 11m) */ /if \(s\.made === 0\) \{ sayLine\(SUGGEST_WORDS\.noneLine\(s\.why \?\? null\)\); return; \}/.test(ep) && /\{suggested && suggested\.from === 'ramps' && suggestUndoStands\(p, suggested\.after\) && suggestLine\(p, suggested\)\}/.test(ep));
  check('7c: the way in from "Make variants": its line, then "Suggest ramps"; with under 3 colors the other line and no button', /state === 'no-ramps' && onSuggest \? \(few \? SUGGEST_WORDS\.variantsFew : SUGGEST_WORDS\.variantsNone\)/.test(rv) && /state === 'no-ramps' && onSuggest && !few && \(/.test(rv) && /if \(!book\.ramps\) book\.setRamps\(true\); runSuggest\(pr, 'variants'\);/.test(ep));
}
// ── AUDIT 2026-12-29-309 (ship 3, round 1): SR-M1, SR-L1, SR-L2, SR-M2.
{
  const hx2 = (r, g, b) => '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  const brownRun = (n, top) => Array.from({ length: n }, (_, k) => { const f = 1 + ((top - 1) * k) / (n - 1); return hx2(0x6e * f, 0x46 * f, 0x23 * f); });
  const spaced = (p, row) => row.every((i, k) => k === 0 || R.lightness(p.colors[i]) - R.lightness(p.colors[row[k - 1]]) >= S.SAME_LIGHT);
  const five = ['#6e4623', '#744a25', '#794d27', '#7e5128', '#84542a'];
  const s5 = S.suggestRamps(pal(five));
  check('11a: SR-M1: AUDIT\'s five browns make a ramp (they made none, "too far apart")', s5.made === 1 && s5.used >= 2 && spaced(s5.palette, s5.palette.rows[0]), s5);
  const s3 = S.suggestRamps(pal([five[0], five[2], five[4]]));
  check('11b: three of the same five still make one', s3.made === 1, s3);
  let bad = null;
  for (const top of [1.3, 1.6]) for (const n of [9, 10, 12, 16, 20, 30]) {
    const p = pal(brownRun(n, top)); const r = S.suggestRamps(p);
    if (r.made === 0 || !r.palette.rows.every((row) => row.length >= S.MIN_RAMP && row.length <= S.MAX_RAMP && spaced(r.palette, row) && darkToLight(r.palette, row))) { bad = { top, n, made: r.made, rows: r.palette.rows }; break; }
  }
  check('11c: browns x1 to x1.3 and x1 to x1.6, at 9 to 30 colors: ramps every time, each dark to light with no two within 0.02', bad === null, bad);
  // A run with small steps and rising chroma never collapses into one color: more is kept than one per 0.02 of the span would drop.
  const run = brownRun(12, 1.3); const pr = pal(run); const rr = S.suggestRamps(pr);
  const span = R.lightness(run[run.length - 1]) - R.lightness(run[0]);
  check('11d: kept colors cover the run: at least one per two windows of 0.02', rr.used >= Math.floor(span / S.SAME_LIGHT / 2), { used: rr.used, span });
  // DESIGN 2026-12-29-313, approved in HQ -316: a line names a reason only when that reason is why nothing was made.
  check('11e: the three empty lines, word for word', S.SUGGEST_WORDS.noneLine('close') === 'No ramps found: these colors are too close to each other to sort from dark to light. Move them into ramps one by one.' && S.SUGGEST_WORDS.noneLine('apart') === 'No ramps found: these colors are too far apart to group. Move them into ramps one by one.' && S.SUGGEST_WORDS.noneLine(null) === 'No ramps found among these colors. Move them into ramps one by one.');
  const nearCopies = S.suggestRamps(pal(['#7a4a26', '#7b4a26', '#7a4b27']));
  check('11f: near-copies make none, and the reason is "too close"', nearCopies.made === 0 && nearCopies.why === 'close', nearCopies);
  const apart = S.suggestRamps(pal(['#d02020', '#20d020', '#2020d0']));
  check('11g: one color in each of three hues: none, and the reason is "too far apart"', apart.made === 0 && apart.why === 'apart', apart);
  const both = S.suggestRamps(pal(['#7a4a26', '#7b4a26', '#20d020', '#2020d0']));
  check('11h: both reasons in one palette: none, and no reason named', both.made === 0 && both.why === null, both);
  check('11i: a press that makes ramps names no reason', s5.why === null || s5.why === undefined);
  // SR-L1: the chroma split never fires on 8-bit rounding: smooth runs from one color to a lighter one are cut every n-th.
  let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  let split = 0; let runs = 0; const firstBad = [];
  for (let t = 0; t < 128; t++) {
    const n = 9 + Math.floor(rnd() * 24);
    const a = [40 + rnd() * 60, 30 + rnd() * 50, 20 + rnd() * 40]; const f = 1.4 + rnd() * 0.9;
    const cols = [...new Set(Array.from({ length: n }, (_, k) => { const m = 1 + ((f - 1) * k) / (n - 1); return hx2(a[0] * m, a[1] * m, a[2] * m); }))];
    if (cols.length < 9) continue;
    const r = S.suggestRamps(pal(cols)); runs++;
    // every-n-th parts overlap in the run; a split by chroma gives ramps that do not (one darker block, one lighter).
    const rs = r.palette.rows || [];
    const blocky = rs.length > 1 && rs.every((a, x) => rs.every((b, y) => x === y || Math.max(...a) < Math.min(...b) || Math.max(...b) < Math.min(...a)));
    if (r.made > 1 && blocky) { split++; if (firstBad.length < 2) firstBad.push({ n: cols.length, rows: r.palette.rows }); }
  }
  check('11j: SR-L1: 128 smooth runs: none is cut into blocks by a chroma step made of rounding noise', split === 0 && runs > 100, { split, runs, firstBad });
  check('11k: the chroma step must also be at least CHROMA_BREAK_MIN', S.CHROMA_BREAK_MIN === 0.02);
  // Even chroma steps of about 0.02 each are no break either: the step must also stand out against the mean.
  const even = ['#4a5b46', '#4e6948', '#527749', '#55864a', '#58954b', '#5ba44a', '#5db349', '#5fc347', '#60d244', '#61e23f'];
  const ev = S.suggestRamps(pal(even)); const er = ev.palette.rows || [];
  const overlap = er.length > 1 && er.some((a, x) => er.some((b, y) => x !== y && !(Math.max(...a) < Math.min(...b) || Math.max(...b) < Math.min(...a))));
  check('11n: ten greens in even steps of lightness and chroma: two ramps taking every other color, not a darker and a lighter block', ev.made === 2 && ev.used === 10 && overlap, er);
  const ui = fs.readFileSync(path.join(ROOT, 'src/components/sprites/EditorPalettes.tsx'), 'utf8');
  check('11l: SR-L2: a press that makes nothing says why and leaves the last press\'s Undo as it was', /if \(s\.made === 0\) \{ sayLine\(SUGGEST_WORDS\.noneLine\(s\.why \?\? null\)\); return; \}/.test(ui));
  check('11m: SR-M2: the line and its Undo stand where the press came from: under "Not in a ramp", or under "Make variants" (the phone\'s Colors sheet too)', /setSuggested\(\{ before: p, after: s\.palette, line, from \}\);/.test(ui) && /suggested\.from === 'ramps' && suggestUndoStands\(p, suggested\.after\)/.test(ui) && /suggested\.from === 'variants' && book\.project && suggestUndoStands\(book\.project, suggested\.after\)/.test(ui) && /runSuggest\(pr, 'variants'\)/.test(ui) && /runSuggest\(p, 'ramps'\)/.test(ui));
}

console.log(failed === 0 ? 'all passed' : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
