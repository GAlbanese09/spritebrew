// The support inbox pages' screenshot helpers (specs/support-inbox.md draft
// 9, 4.11, 4.12; DESIGN design/support-inbox/screens.md): the words, the
// send with a screenshot (a fresh token first, one frame, "slow" after a
// second 401), the hints on a picked file, the file reads, and the
// orientation. Fetch and the token are stand-ins. Run from the repo root:
// `node scripts/inbox-image-client-test.mjs`. Writes only its esbuild
// bundles, to local/.inbox-image-client-test (gitignored).

import { build } from 'esbuild';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'local', '.inbox-image-client-test');
await build({
  entryPoints: { client: path.join(ROOT, 'src/lib/support/client.ts'), admin: path.join(ROOT, 'src/lib/support/adminClient.ts') },
  bundle: true, platform: 'node', format: 'esm', outdir: OUT, outExtension: { '.js': '.mjs' }, logLevel: 'silent', alias: { '@': path.join(ROOT, 'src') },
});
const c = await import(pathToFileURL(path.join(OUT, 'client.mjs')).href);
const a = await import(pathToFileURL(path.join(OUT, 'admin.mjs')).href);

let failed = 0;
const check = (name, ok, detail) => {
  if (ok) console.log(`pass  ${name}`);
  else { failed++; console.log(`FAIL  ${name}${detail === undefined ? '' : ' ' + JSON.stringify(detail)}`); }
};
const TIMES = String.fromCodePoint(0xd7);

// --- Words ------------------------------------------------------------------
const at = Date.UTC(2026, 11, 29, 0, 0, 0);
check('c1 the refusals for a screenshot read as DESIGN wrote them',
  c.sendErrorLine('images_today', at, 'America/New_York') === "You've added 5 screenshots today. You can add more at 7:00 PM; the text can go now."
  && c.sendErrorLine('not_image', null) === 'PNG or JPG only.'
  && c.sendErrorLine('unreadable', null) === 'PNG or JPG only.'
  && c.sendErrorLine('too_large', null) === 'That screenshot is over 5 MB. Crop it, or capture a single window, and try again.'
  && c.sendErrorLine('bad_size', null) === 'That screenshot is over 4,096 pixels on a side. Crop it, or capture a single window, and try again.'
  && c.sendErrorLine('slow', null) === 'Your connection is slow. Try a smaller screenshot, or send the text on its own.',
  c.sendErrorLine('images_today', at, 'America/New_York'));
check('c1b the person\'s lines: the button, its hint, the screenshot and a removed one',
  c.ADD_SCREENSHOT === 'Add a screenshot' && c.SCREENSHOT_HINT === 'PNG or JPG, up to 5 MB' && c.imageLine('png') === 'Screenshot, PNG' && c.imageLine('jpg') === 'Screenshot, JPG'
  && c.IMAGE_REMOVED_LINE === 'Screenshot removed' && c.REMOVE_LABEL === 'Remove' && c.IMAGE_ALT === 'Your screenshot');
check('c1c the owner\'s placeholder, a held one, a removed one, and the reader\'s line',
  a.imagePlaceholder({ kind: 'png', bytes: 1_258_291, width: 1170, height: 2532 }) === `Screenshot, PNG, 1.2 MB, 1170 ${TIMES} 2532`
  && a.imagePlaceholder({ kind: 'jpg', bytes: 40_000, width: 800, height: 600 }) === `Screenshot, JPG, 39 KB, 800 ${TIMES} 600`
  && a.IMAGE_VIEW === 'View' && a.IMAGE_HOLD === 'Hold for report' && a.IMAGE_HELD === 'Held for report' && a.IMAGE_REMOVED === 'Screenshot removed'
  && a.READER_IMAGE_LINE === '1 image, not shown to Reader'
  && a.imagePlaceholder({ kind: 'jpg', bytes: 2048, width: 300, height: 200, orientation: 6 }) === `Screenshot, JPG, 2 KB, 200 ${TIMES} 300`,
  a.imagePlaceholder({ kind: 'png', bytes: 1_258_291, width: 1170, height: 2532 }));

check('c1e the owner\'s screenshot words as DESIGN set them (room 2026-12-11-039)',
  a.IMAGE_EXPORT === 'Export for report' && a.IMAGE_LIFT === 'Lift report hold' && a.IMAGE_HIDE === 'Hide'
  && a.HOLD_ASK === "Hold this screenshot for a report? It is hidden everywhere at once, and this account's messages and screenshots are kept until you lift the hold."
  && a.LIFT_ASK === "Lift the hold? The screenshot is deleted and cannot be brought back. If this is the account's last hold, anything removed while it was held is deleted too."
  && a.HOLD_GONE_LINE === 'Held. The file was already gone when the hold was placed.'
  && a.HELD_REMOVE_LINE === 'That message has a screenshot held for a report. Lift the hold first.'
  && a.HOLD_UNCHECKED_LINE === 'Held. The file could not be checked just now; the hold stands either way.');

// --- The send ---------------------------------------------------------------
const calls = [];
const tokens = [];
let answers = [];
globalThis.fetch = async (url, init) => { calls.push({ url, init }); const [status, body] = answers.shift() ?? [500, {}]; return new Response(JSON.stringify(body), { status }); };
const getToken = async (o) => { tokens.push(o?.fresh === true); return 'tok'; };
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
answers = [[201, { shortId: 'ABCDEFGH', replayed: false }]];
const r1 = await c.startThread(getToken, { kind: 'bug', body: 'hi', clientKey: 'k1', sourcePage: '/export' }, png);
const sent = calls[0];
const fields = JSON.parse(new TextDecoder().decode(new Uint8Array(sent.init.body).subarray(4, 4 + new DataView(new Uint8Array(sent.init.body).buffer).getUint32(0))));
check('c2 a new thread with a screenshot posts one frame, typed as such, after a fresh token',
  r1.ok && sent.url === '/api/inbox/threads' && sent.init.headers['Content-Type'] === c.IMAGE_SEND_TYPE && tokens[0] === true
  && fields.clientKey === 'k1' && fields.body === 'hi' && new Uint8Array(sent.init.body).subarray(-7).every((b, i) => b === png[i]));
calls.length = 0; tokens.length = 0;
answers = [[401, { error: 'signin', reason: 'token_age' }], [401, { error: 'signin', reason: 'token_age' }]];
const r2 = await c.sendReply(getToken, 'ABCDEFGH', { body: 'hi', clientKey: 'k2' }, png);
check('c3 a screenshot send that gets 401 twice (fresh token both times, same key) says the connection is slow',
  !r2.ok && r2.error === 'slow' && calls.length === 2 && tokens.every((t) => t === true)
  && calls[0].init.body.length === calls[1].init.body.length, { r2, tokens });
calls.length = 0; tokens.length = 0;
answers = [[401, { error: 'signin' }], [401, { error: 'signin' }]];
const r3 = await c.sendReply(getToken, 'ABCDEFGH', { body: 'hi', clientKey: 'k3' });
check('c3b a text send that gets 401 twice is still "signin"', !r3.ok && r3.error === 'signin' && tokens[0] === false);
// AUDIT inbox-3 r1 L10: only the token-age refusal is "slow".
answers = [[401, { error: 'signin' }], [401, { error: 'signin' }]];
const r3c = await c.sendReply(getToken, 'ABCDEFGH', { body: 'hi', clientKey: 'k3c' }, png);
check('c3d a screenshot send refused 401 twice for another reason is "signin", not "slow"', !r3c.ok && r3c.error === 'signin', r3c);
answers = [[429, { error: 'images_today', retryAt: at }], [400, { error: 'unreadable' }], [413, { error: 'too_large' }]];
const e1 = await c.sendReply(getToken, 'ABCDEFGH', { body: 'x', clientKey: 'k4' }, png);
const e2 = await c.sendReply(getToken, 'ABCDEFGH', { body: 'x', clientKey: 'k5' }, png);
const e3 = await c.sendReply(getToken, 'ABCDEFGH', { body: 'x', clientKey: 'k6' }, png);
check('c3c the server\'s screenshot refusals come through by name', e1.error === 'images_today' && e1.retryAt === at && e2.error === 'unreadable' && e3.error === 'too_large');

// --- Hints on a picked file ---------------------------------------------------
check('c4 a picked file over 5 MB, or not a PNG or JPEG by its type, gets its line before any send; the server still decides',
  c.pickedFileHint({ size: 5 * 1024 * 1024 + 1, type: 'image/png' }) === 'too_large' && c.pickedFileHint({ size: 10, type: 'image/gif' }) === 'not_image'
  && c.pickedFileHint({ size: 10, type: 'image/heic' }) === 'not_image' && c.pickedFileHint({ size: 10, type: 'image/png' }) === null && c.pickedFileHint({ size: 10, type: 'image/jpeg' }) === null);

// --- File reads ---------------------------------------------------------------
calls.length = 0;
globalThis.fetch = async (url, init) => { calls.push({ url, init }); return url.includes('missing') ? new Response('{"error":"not_found"}', { status: 404 }) : new Response(png, { status: 200, headers: { 'Content-Type': 'image/png' } }); };
const blob = await c.fetchImage(getToken, 'ABCDEFGH', '0'.repeat(32));
const none = await c.fetchImage(getToken, 'missing0', '0'.repeat(32));
check('c5 the person\'s file is read as a blob, with the token, never cached; a 404 is null',
  blob instanceof Blob && blob.size === 7 && none === null && calls[0].url === `/api/inbox/threads/ABCDEFGH/images/${'0'.repeat(32)}` && calls[0].init.cache === 'no-store'
  && calls[0].init.headers.Authorization === 'Bearer tok');
globalThis.fetch = async (url, init) => { calls.push({ url, init }); return new Response('{"ok":true}', { status: 200 }); };
calls.length = 0;
const rm = await c.removeImage(getToken, 'ABCDEFGH', '1'.repeat(32));
check('c6 the person\'s Remove posts to the image', rm.ok && calls[0].url === `/api/inbox/threads/ABCDEFGH/images/${'1'.repeat(32)}` && calls[0].init.method === 'POST');
check('c6b the owner\'s file urls', a.adminUrls.image('ABCDEFGH', 'f'.repeat(32)) === `/api/admin/inbox/threads/ABCDEFGH/image?id=${'f'.repeat(32)}`
  && a.adminUrls.exportReport('ABCDEFGH', 'f'.repeat(32)) === `/api/admin/inbox/threads/ABCDEFGH/export?id=${'f'.repeat(32)}`);

// --- The owner's screenshot state (AUDIT inbox-3 r1 H1) -------------------------
check('c8 a held screenshot reads as held, with Export and Lift, whatever "removed" says; then removed; then shown',
  a.ownerImageState({ held: true, removed: true }) === 'held' && a.ownerImageState({ held: true, removed: false }) === 'held'
  && a.ownerImageState({ held: false, removed: true }) === 'removed' && a.ownerImageState({ held: false, removed: false }) === 'shown');
check('c8c its line says the file is kept while the hold is on (DESIGN 2026-12-13-022)', a.IMAGE_REMOVED_KEPT === 'Screenshot removed · kept while a report hold is on');
check('c8b a removed screenshot a freeze still keeps reads as removed with Hold for report; without holdable, plain removed (spec draft 10, 4.12)',
  a.ownerImageState({ held: false, removed: true, holdable: true }) === 'removed_holdable' && a.ownerImageState({ held: false, removed: true, holdable: false }) === 'removed'
  && a.ownerImageState({ held: true, removed: true, holdable: true }) === 'held' && a.ownerImageState({ held: false, removed: false, holdable: true }) === 'shown');

// --- Orientation ----------------------------------------------------------------
const o = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => c.orientationOf(n));
check('c7 each EXIF orientation maps to its turn and mirror; 5 to 8 swap width and height',
  o[0].turn === 0 && !o[0].mirror && o[1].mirror && o[2].turn === 180 && o[3].turn === 180 && o[3].mirror && o[5].turn === 90 && !o[5].mirror && o[7].turn === 270
  && o.slice(4).every((x) => x.swap) && o.slice(0, 4).every((x) => !x.swap) && c.orientationOf(9).turn === 0);

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
