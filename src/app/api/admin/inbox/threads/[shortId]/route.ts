// One thread for the owner or the reader (specs/support-inbox.md draft 9,
// 4.3): its messages and facts, never its account id or email. A reader
// gets 404 for a held thread, and every email address and long number
// masked. An open writes its `view_thread` row first; `?refresh=1` writes
// none while this session's open of the thread in the last 10 minutes
// covers it. A screenshot shows as a placeholder: its type, size and
// pixels for the owner, "not shown" for the reader (4.11); never its key.

import { adminMessages, coveredByOpen } from '@/lib/support/adminStore';
import { ownerImages } from '@/lib/support/attachments';
import { adminGate, logFirst, threadFor } from '@/lib/support/adminRoutes';
import { json, supportFiles } from '@/lib/support/env';
import { logCode } from '@/lib/support/routes';
import { maskForReader } from '@/lib/support/screen';

export const runtime = 'edge';

export async function GET(request: Request, context: { params: Promise<{ shortId: string }> }): Promise<Response> {
  const g = await adminGate(request, false);
  if (!g.ok) return g.response;
  const now = Date.now();
  const refresh = new URL(request.url).searchParams.get('refresh') === '1';
  try {
    const t = await threadFor(g.db, g.who, context);
    if (!t.ok) return t.response;
    const thread = t.thread;
    if (!refresh || !(await coveredByOpen(g.db, g.who, 'view_thread', thread.id, now))) {
      const failed = await logFirst(g.db, g.who, 'view_thread', thread, now);
      if (failed) return failed;
    }
    const owner = g.who.role === 'owner';
    const read = await adminMessages(g.db, thread.id, owner);
    // Every thread has a message: none for a reader means it was held since
    // its lookup (AUDIT inbox-2 r1 L8).
    if (read.length === 0) return json({ error: 'not_found' }, 404);
    const images = new Map((await ownerImages(g.db, thread.id, owner ? supportFiles() : null)).map((i) => [i.messageId, i]));
    const messages = read.map((m) => {
      const i = images.get(m.id);
      const image = !i ? null : owner ? { id: i.id, kind: i.kind, bytes: i.bytes, width: i.width, height: i.height, orientation: i.orientation, removed: i.removed, held: i.held, holdable: i.holdable } : { notShown: true };
      return owner ? { ...m, image } : { ...m, body: maskForReader(m.body), image };
    });
    return json({
      role: g.who.role,
      thread: {
        shortId: thread.shortId,
        kind: thread.kind,
        state: thread.state,
        held: thread.held,
        ...(owner ? { heldReason: thread.heldReason, blocked: thread.blocked } : {}),
        sourcePage: thread.sourcePage,
        sourceClient: thread.sourceClient,
        createdAt: thread.createdAt,
        waitingSince: thread.waitingSince,
      },
      messages,
    });
  } catch {
    logCode('admin_thread', 'store_error');
    return json({ error: 'unavailable' }, 503);
  }
}
