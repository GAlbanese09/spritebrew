// The badge (specs/support-inbox.md draft 8, 4.2): how many of the person's
// threads have a reply unread.

import { unreadCount } from '@/lib/support/store';
import { gate, logCode } from '@/lib/support/routes';
import { json } from '@/lib/support/env';

export const runtime = 'edge';

export async function GET(request: Request): Promise<Response> {
  const g = await gate(request, false);
  if (!g.ok) return g.response;
  try {
    return json({ unread: await unreadCount(g.db, g.userId) });
  } catch {
    logCode('unread_get', 'store_error');
    return json({ error: 'unavailable' }, 503);
  }
}
