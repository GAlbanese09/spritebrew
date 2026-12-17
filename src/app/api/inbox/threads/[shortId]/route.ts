// One of the person's own threads with its messages (specs/support-inbox.md
// draft 8, 4.2). 404 alike for no such thread and another account's.

import { readThread } from '@/lib/support/store';
import { gate, logCode, notFound, shortIdOf } from '@/lib/support/routes';
import { json } from '@/lib/support/env';

export const runtime = 'edge';

export async function GET(
  request: Request,
  context: { params: Promise<{ shortId: string }> | { shortId: string } }
): Promise<Response> {
  const g = await gate(request, false);
  if (!g.ok) return g.response;
  const shortId = await shortIdOf(context);
  if (!shortId) return notFound();
  try {
    const t = await readThread(g.db, g.userId, shortId);
    return t ? json(t) : notFound();
  } catch {
    logCode('thread_get', 'store_error');
    return json({ error: 'unavailable' }, 503);
  }
}
