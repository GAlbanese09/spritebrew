// What the owner and the reader can do on one thread (specs/support-inbox.md
// draft 9, 4.3, 4.11 to 4.13). GET `card`, and the owner's `image` and
// `export` (`?id=`); POST `reply`, `state`, `hold`, `lift`, `remove`,
// `copy-id`, `email`, `block`, `unblock`, `hold-report`, `lift-report`.
// The server decides what
// each role gets, whatever is clicked: the reader may reply, close and hold;
// everything else is the owner's, after the person-only step. Every call
// checks its input, then writes its log row, then acts, and does nothing
// if the row cannot be written. A reader gets 404 for a held thread.

import { registerPipeline } from '@/lib/continuation';
import {
  adminGate,
  logFirst,
  ownerOnly,
  threadFor,
} from '@/lib/support/adminRoutes';
import {
  CONTENT_TYPE,
  exportReport,
  holdForReport,
  liftReportHold,
  ownerImage,
  ownerImages,
  ownerRemoveMessage,
} from '@/lib/support/attachments';
import {
  blockAccount,
  holdThread,
  liftHold,
  messageTimeIn,
  unblockAccount,
  type AdminAction,
  type AdminThreadRow,
  type Who,
} from '@/lib/support/adminStore';
import { blockExpiry, blockHashOf, blockKey } from '@/lib/support/blockHash';
import { cardFor, CLERK_READ_MS } from '@/lib/support/card';
import { readClerkUser } from '@/lib/support/clerkEmail';
import { json, supportFiles } from '@/lib/support/env';
import { fileResponse, logCode, notify, readJson, sendFields, staleAfterBody } from '@/lib/support/routes';
import { adminReply, closeThread, type D1Db } from '@/lib/support/store';

export const runtime = 'edge';

type Params = { params: Promise<{ shortId: string; action: string }> };

interface Act {
  /** Only the owner may call it. */
  owner: boolean;
  log: AdminAction;
  /** Checks the input before the row: an answer refuses, a value goes on. */
  check?: (input: Record<string, unknown>, thread: AdminThreadRow, db: D1Db) => Promise<Response | Record<string, unknown>>;
  run: (c: {
    db: D1Db;
    who: Who;
    issuedAt: number;
    thread: AdminThreadRow;
    input: Record<string, unknown>;
    checked: Record<string, unknown>;
    now: number;
  }) => Promise<Response>;
}

const isId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{32}$/.test(v);

const ACTS: Record<string, Act> = {
  // A send names its thread and the last message the sender saw; a newer
  // customer message refuses it (4.3).
  reply: {
    owner: false,
    log: 'reply',
    check: async (input, thread, db) => {
      const f = sendFields(input);
      if (!f.ok) return f.response;
      const seenAt = isId(input.seenMessageId) ? await messageTimeIn(db, thread.id, input.seenMessageId) : null;
      if (seenAt === null) return json({ error: 'bad_request' }, 400);
      return { body: f.body, clientKey: f.clientKey, seenAt, seenId: input.seenMessageId };
    },
    run: async ({ db, who, thread, checked, now }) => {
      const r = await adminReply(db, {
        adminId: who.adminId,
        threadId: thread.id,
        body: checked.body as string,
        clientKey: checked.clientKey as string,
        seenCustomerAt: checked.seenAt as number,
        seenMessageId: checked.seenId as string,
        now,
      });
      if (!r.ok) {
        logCode('admin_reply', r.reason);
        return json({ error: r.reason }, r.reason === 'newer_message' ? 409 : 404);
      }
      await notify(db, r.notices);
      return json({ ok: true, replayed: r.replayed });
    },
  },
  // Closing is the one state an admin sets; the rest follow the messages.
  state: {
    owner: false,
    log: 'set_state',
    check: async (input) => (input.state === 'closed' ? {} : json({ error: 'bad_request' }, 400)),
    run: async ({ db, thread, now }) => {
      await closeThread(db, thread.id, now);
      return json({ ok: true });
    },
  },
  hold: {
    owner: false,
    log: 'hold',
    run: async ({ db, thread, now }) => {
      await holdThread(db, thread.id, now);
      return json({ ok: true });
    },
  },
  lift: {
    owner: true,
    log: 'lift_hold',
    run: async ({ db, thread }) => {
      await liftHold(db, thread.id);
      return json({ ok: true });
    },
  },
  remove: {
    owner: true,
    log: 'remove_message',
    check: async (input, thread, db) =>
      isId(input.messageId) && (await messageTimeIn(db, thread.id, input.messageId)) !== null
        ? { messageId: input.messageId }
        : json({ error: 'not_found' }, 404),
    // A held file refuses; under a hold on the account it marks for display
    // only; otherwise the file is deleted and checked before anything is
    // marked (4.11, 4.12).
    run: async ({ db, thread, checked }) => {
      const r = await ownerRemoveMessage(db, supportFiles(), thread.id, checked.messageId as string);
      if (r === 'held') return json({ error: 'held' }, 409);
      if (r === 'not_found') return json({ error: 'not_found' }, 404);
      if (r === 'failed') {
        logCode('admin_remove', 'delete_failed');
        return json({ error: 'unavailable' }, 503);
      }
      return json({ ok: true, state: r });
    },
  },
  'copy-id': {
    owner: true,
    log: 'copy_id',
    run: async ({ thread }) => json({ accountId: thread.userId }),
  },
  // "Show email": the verified primary address only, read after its row.
  email: {
    owner: true,
    log: 'view_email',
    run: async ({ thread }) => {
      const r = await readClerkUser(thread.userId, AbortSignal.timeout(CLERK_READ_MS));
      if (!r.ok) {
        logCode('admin_email', 'lookup_failed');
        return json({ error: 'unavailable' }, 503);
      }
      return json({ email: r.email });
    },
  },
  // 4.13: the account stops writing; its address's hash keeps a new account
  // on that address out for 12 months. Nothing is written unless the
  // address could be read (or the account has none) and the key is set.
  block: {
    owner: true,
    log: 'block',
    check: async () => (blockKey() ? {} : json({ error: 'unavailable' }, 503)),
    run: async ({ db, thread, issuedAt, now }) => {
      const key = blockKey();
      const r = await readClerkUser(thread.userId, AbortSignal.timeout(CLERK_READ_MS));
      if (!key || !r.ok) {
        logCode('admin_block', key ? 'lookup_failed' : 'no_key');
        return json({ error: 'unavailable' }, 503);
      }
      // Again just before the write, after up to 3 seconds on Clerk (4.11 step 2).
      const late = staleAfterBody({ issuedAt });
      if (late) return late;
      const hash = r.email ? await blockHashOf(r.email, key) : null;
      await blockAccount(db, thread.userId, hash, now, blockExpiry(now));
      return json({ ok: true, hashed: hash !== null });
    },
  },
  unblock: {
    owner: true,
    log: 'unblock',
    run: async ({ db, thread }) => {
      await unblockAccount(db, thread.userId);
      return json({ ok: true });
    },
  },
  // 4.12: hide the image everywhere and freeze the account's support data.
  'hold-report': {
    owner: true,
    log: 'report_hold',
    check: imageOfThread,
    run: async ({ db, thread, checked, now }) => {
      const bucket = supportFiles();
      if (!bucket) return json({ error: 'unavailable' }, 503);
      const r = await holdForReport(db, bucket, thread.id, checked.imageId as string, now);
      if (!r.ok) return json({ error: 'not_found' }, 404);
      return json({ ok: true, present: r.present });
    },
  },
  'lift-report': {
    owner: true,
    log: 'lift_report_hold',
    check: imageOfThread,
    run: async ({ db, thread, checked }) => {
      const bucket = supportFiles();
      if (!bucket) return json({ error: 'unavailable' }, 503);
      const r = await liftReportHold(db, bucket, thread.id, checked.imageId as string);
      if (r === 'not_found') return json({ error: 'not_found' }, 404);
      if (r === 'failed') {
        logCode('admin_lift_report', 'delete_failed');
        return json({ error: 'unavailable' }, 503);
      }
      return json({ ok: true });
    },
  },
};

/** An image of this thread, named in the body as `imageId`. */
async function imageOfThread(input: Record<string, unknown>, thread: AdminThreadRow, db: D1Db): Promise<Response | Record<string, unknown>> {
  if (!isId(input.imageId)) return json({ error: 'not_found' }, 404);
  const known = (await ownerImages(db, thread.id)).some((i) => i.id === input.imageId);
  return known ? { imageId: input.imageId } : json({ error: 'not_found' }, 404);
}

/**
 * The owner's click on a placeholder (`image`) and "Export for report"
 * (`export`), each behind the person-only step, with its log row written
 * before any byte. `export` serves only a held file, inside a .zip.
 */
async function ownerFile(request: Request, context: Params, action: 'image' | 'export'): Promise<Response> {
  const g = await adminGate(request, false);
  if (!g.ok) return g.response;
  if (g.who.role !== 'owner') return ownerOnly();
  const id = new URL(request.url).searchParams.get('id');
  if (!isId(id)) return json({ error: 'not_found' }, 404);
  const bucket = supportFiles();
  if (!bucket) return json({ error: 'unavailable' }, 503);
  const t = await threadFor(g.db, g.who, context);
  if (!t.ok) return t.response;
  if (action === 'image') {
    const img = await ownerImage(g.db, t.thread.id, id);
    if (!img) return json({ error: 'not_found' }, 404);
    const failed = await logFirst(g.db, g.who, 'view_image', t.thread, Date.now());
    if (failed) return failed;
    const object = await bucket.get(img.objectKey);
    if (!object) return json({ error: 'not_found' }, 404);
    return fileResponse(await object.arrayBuffer(), CONTENT_TYPE[img.kind]);
  }
  const known = (await ownerImages(g.db, t.thread.id)).find((i) => i.id === id && i.held);
  if (!known) return json({ error: 'not_found' }, 404);
  const failed = await logFirst(g.db, g.who, 'export_report', t.thread, Date.now());
  if (failed) return failed;
  const ex = await exportReport(g.db, bucket, t.thread.id, id);
  if (!ex) return json({ error: 'not_found' }, 404);
  return fileResponse(ex.zip, 'application/zip', `attachment; filename="${ex.fileName}"`);
}

export async function GET(request: Request, context: Params): Promise<Response> {
  const { action } = await context.params;
  if (action === 'image' || action === 'export') {
    try {
      return await ownerFile(request, context, action);
    } catch {
      logCode(`admin_${action}`, 'store_error');
      return json({ error: 'unavailable' }, 503);
    }
  }
  if (action !== 'card') return json({ error: 'not_found' }, 404);
  const g = await adminGate(request, false);
  if (!g.ok) return g.response;
  try {
    const t = await threadFor(g.db, g.who, context);
    if (!t.ok) return t.response;
    const failed = await logFirst(g.db, g.who, 'view_card', t.thread, Date.now());
    if (failed) return failed;
    return json({ card: await cardFor(t.thread, g.who.role) });
  } catch {
    logCode('admin_card', 'store_error');
    return json({ error: 'unavailable' }, 503);
  }
}

export function POST(request: Request, context: Params): Promise<Response> {
  return registerPipeline('inbox_admin', () => handlePost(request, context));
}

async function handlePost(request: Request, context: Params): Promise<Response> {
  const g = await adminGate(request, true);
  if (!g.ok) return g.response;
  const { action } = await context.params;
  const act = Object.prototype.hasOwnProperty.call(ACTS, action) ? ACTS[action] : undefined;
  if (!act) return json({ error: 'not_found' }, 404);
  if (act.owner && g.who.role !== 'owner') return ownerOnly();
  const input = (await readJson(request)) ?? {};
  // The token's age again once the body is read (4.11 step 2; AUDIT
  // inbox-2 r1 C1): a request opened on a fresh token cannot finish later.
  const stale = staleAfterBody(g);
  if (stale) return stale;
  try {
    const t = await threadFor(g.db, g.who, context);
    if (!t.ok) return t.response;
    const checked = act.check ? await act.check(input, t.thread, g.db) : {};
    if (checked instanceof Response) return checked;
    // And just before the row and the write.
    const late = staleAfterBody(g);
    if (late) return late;
    const now = Date.now();
    const failed = await logFirst(g.db, g.who, act.log, t.thread, now);
    if (failed) return failed;
    return await act.run({ db: g.db, who: g.who, issuedAt: g.issuedAt, thread: t.thread, input, checked, now });
  } catch {
    logCode('admin_action', 'store_error');
    return json({ error: 'unavailable' }, 503);
  }
}
