// A helper for scripts/inbox-routes-test.mjs only: an admin reply through the
// store, and the same with its notices sent, as the admin reply route (spec
// 4.3, PR 2) will do. Not part of the app.

import { adminReply, type D1Db } from '../src/lib/support/store';
import { notify } from '../src/lib/support/routes';

let n = 0;

export async function reply(db: D1Db, threadId: string, now: number) {
  return adminReply(db, { adminId: 'admin_TEST', threadId, body: 'Our reply', seenCustomerAt: now, clientKey: `k_admin_${++n}_test`, now });
}

export async function replyAndNotify(db: D1Db, threadId: string, now: number) {
  const r = await reply(db, threadId, now);
  if (r.ok) await notify(db, r.notices);
  return r;
}

// Round 1's tests (AUDIT audit/inbox-1-r1.md) reach the store and the
// notices directly through these.
export { createThread, markNotice } from '../src/lib/support/store';
export { emailBody, sendNotices } from '../src/lib/support/notify';
