// The person opened a thread and saw it up to its newest message
// (specs/support-inbox.md draft 9, 4.1, 4.11): `{ seenUpTo }` is that message's
// time. A newer reply keeps the mark. Names no message id (4.2).

import { markRead } from '@/lib/support/store';
import { gate, logCode, notFound, readJson, shortIdOf, staleAfterBody } from '@/lib/support/routes';
import { json } from '@/lib/support/env';

export const runtime = 'edge';

export async function POST(
  request: Request,
  context: { params: Promise<{ shortId: string }> | { shortId: string } }
): Promise<Response> {
  const g = await gate(request, true);
  if (!g.ok) return g.response;
  const shortId = await shortIdOf(context);
  if (!shortId) return notFound();
  const input = await readJson(request);
  // The token's age again once the body is read (AUDIT inbox-2 r1 L1).
  const stale = staleAfterBody(g);
  if (stale) return stale;
  const seenUpTo = input?.seenUpTo;
  if (typeof seenUpTo !== 'number' || !Number.isSafeInteger(seenUpTo) || seenUpTo < 0) return json({ error: 'bad_request' }, 400);
  try {
    return (await markRead(g.db, g.userId, shortId, seenUpTo, Date.now())) ? json({ ok: true }) : notFound();
  } catch {
    logCode('read_post', 'store_error');
    return json({ error: 'unavailable' }, 503);
  }
}
