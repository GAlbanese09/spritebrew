// The person's threads (specs/support-inbox.md draft 8, 4.2): GET lists their
// own, newest first; POST starts a new one with its first message. Signed in
// only; the account comes from the session, never the body.

import { registerPipeline } from '@/lib/continuation';
import { CURRENT_VERSION } from '@/lib/changelog';
import { createThread, listThreads, sentBefore } from '@/lib/support/store';
import { addressCheck, gate, logCode, notify, readSend, refused, sendFields, staleAfterBody, writeWithImage } from '@/lib/support/routes';
import { json } from '@/lib/support/env';
import { parseKind, parseSourcePage, sourceClientOf } from '@/lib/support/text';

export const runtime = 'edge';

export async function GET(request: Request): Promise<Response> {
  const g = await gate(request, false);
  if (!g.ok) return g.response;
  try {
    return json({ threads: await listThreads(g.db, g.userId) });
  } catch {
    logCode('threads_get', 'store_error');
    return json({ error: 'unavailable' }, 503);
  }
}

export function POST(request: Request): Promise<Response> {
  return registerPipeline('inbox_new', () => handlePost(request));
}

async function handlePost(request: Request): Promise<Response> {
  const g = await gate(request, true);
  if (!g.ok) return g.response;
  const sent = await readSend(request);
  const stale = staleAfterBody(g);
  if (stale) return stale;
  if (!sent.ok) return sent.response;
  const input = sent.input;
  const f = sendFields(input);
  if (!f.ok) return f.response;
  const kind = parseKind(input.kind);
  const sourcePage = parseSourcePage(input.sourcePage);
  if (kind === undefined || sourcePage === undefined) return json({ error: 'bad_request' }, 400);
  try {
    const blocked = await addressCheck(g.db, g.userId);
    if (blocked) return blocked;
    // Again just before the write: the check above may read Clerk for up to
    // 3 seconds (4.11 step 2; AUDIT inbox-2 r1 L2).
    const late = staleAfterBody(g);
    if (late) return late;
    const write = (image: Parameters<typeof createThread>[1]['image']) =>
      createThread(g.db, {
        userId: g.userId,
        kind,
        body: f.body,
        clientKey: f.clientKey,
        sourcePage,
        sourceClient: sourceClientOf(request.headers.get('User-Agent')),
        appVersion: CURRENT_VERSION,
        now: Date.now(),
        image,
      });
    // A screenshot goes in by 4.11's order of writes (routes.ts).
    const r = sent.image
      ? await writeWithImage(g, sent.image, true, () => sentBefore(g.db, g.userId, f.clientKey, null), write)
      : await write(null);
    if (r instanceof Response) return r;
    if (!r.ok) {
      logCode('threads_post', r.reason);
      return refused(r);
    }
    await notify(g.db, r.notices);
    return json({ shortId: r.shortId, replayed: r.replayed }, r.replayed ? 200 : 201);
  } catch {
    logCode('threads_post', 'store_error');
    return json({ error: 'unavailable' }, 503);
  }
}
