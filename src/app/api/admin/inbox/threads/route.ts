// The admin list (specs/support-inbox.md draft 9, 4.3): waiting first, the
// longest-waiting first, then the rest newest first; per thread its short
// id, kind, state, waiting time and message count, and no account id, email
// or name. A reader's list leaves held threads out and carries their count.
// An open writes its `list` row first; `?refresh=1` writes none while this
// session's open in the last 10 minutes covers it.

import { adminList, coveredByOpen } from '@/lib/support/adminStore';
import { adminGate, logFirst } from '@/lib/support/adminRoutes';
import { json } from '@/lib/support/env';
import { logCode } from '@/lib/support/routes';

export const runtime = 'edge';

export async function GET(request: Request): Promise<Response> {
  const g = await adminGate(request, false);
  if (!g.ok) return g.response;
  const now = Date.now();
  const refresh = new URL(request.url).searchParams.get('refresh') === '1';
  try {
    if (!refresh || !(await coveredByOpen(g.db, g.who, 'list', null, now))) {
      const failed = await logFirst(g.db, g.who, 'list', null, now);
      if (failed) return failed;
    }
    return json({ role: g.who.role, ...(await adminList(g.db, g.who.role, now)) });
  } catch {
    logCode('admin_list', 'store_error');
    return json({ error: 'unavailable' }, 503);
  }
}
