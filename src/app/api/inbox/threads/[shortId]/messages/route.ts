// The person writes again in one of their own threads (specs/support-inbox.md
// draft 8, 4.1, 4.2, 4.5). A closed thread can always be written to.

import { registerPipeline } from '@/lib/continuation';
import { appendMessage } from '@/lib/support/store';
import { gate, logCode, notFound, notify, readJson, refused, sendFields, shortIdOf } from '@/lib/support/routes';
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
  const input = await readJson(request);
  if (!input) return json({ error: 'bad_request' }, 400);
  const f = sendFields(input);
  if (!f.ok) return f.response;
  try {
    const r = await appendMessage(g.db, { userId: g.userId, shortId, body: f.body, clientKey: f.clientKey, now: Date.now() });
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
