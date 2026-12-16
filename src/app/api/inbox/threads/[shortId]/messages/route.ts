// The person writes again in one of their own threads (specs/support-inbox.md
// draft 9, 4.1, 4.2, 4.5, 4.13). A closed thread can always be written to.

import { registerPipeline } from '@/lib/continuation';
import { appendMessage, sentBefore } from '@/lib/support/store';
import { addressCheck, gate, logCode, notFound, notify, readSend, refused, sendFields, shortIdOf, staleAfterBody, writeWithImage } from '@/lib/support/routes';
import { json } from '@/lib/support/env';

export const runtime = 'edge';

type Ctx = { params: Promise<{ shortId: string }> | { shortId: string } };

export function POST(request: Request, context: Ctx): Promise<Response> {
  return registerPipeline('inbox_append', () => handlePost(request, context));
}

async function handlePost(request: Request, context: Ctx): Promise<Response> {
  const g = await gate(request, true);
  if (!g.ok) return g.response;
  const shortId = await shortIdOf(context);
  if (!shortId) return notFound();
  const sent = await readSend(request);
  const stale = staleAfterBody(g);
  if (stale) return stale;
  if (!sent.ok) return sent.response;
  const f = sendFields(sent.input);
  if (!f.ok) return f.response;
  try {
    const blocked = await addressCheck(g.db, g.userId);
    if (blocked) return blocked;
    // Again just before the write: the check above may read Clerk for up to
    // 3 seconds (4.11 step 2; AUDIT inbox-2 r1 L2).
    const late = staleAfterBody(g);
    if (late) return late;
    const write = (image: Parameters<typeof appendMessage>[1]['image']) =>
      appendMessage(g.db, { userId: g.userId, shortId, body: f.body, clientKey: f.clientKey, now: Date.now(), image });
    // A screenshot goes in by 4.11's order of writes (routes.ts).
    const r = sent.image
      ? await writeWithImage(g, sent.image, false, () => sentBefore(g.db, g.userId, f.clientKey, shortId), write)
      : await write(null);
    if (r instanceof Response) return r;
    if (!r.ok) {
      logCode('messages_post', r.reason);
      return refused(r);
    }
    await notify(g.db, r.notices);
    return json({ shortId: r.shortId, replayed: r.replayed }, r.replayed ? 200 : 201);
  } catch {
    logCode('messages_post', 'store_error');
    return json({ error: 'unavailable' }, 503);
  }
}
