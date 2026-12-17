// "Unblock an address" (specs/support-inbox.md draft 9, 4.13): owner only,
// after the person-only step. It hashes an address George types, as Block
// hashes one, and deletes a match, so it covers an account that is gone or
// whose address changed. Logged as `unblock_address` before anything is
// changed; the address itself is never logged or stored.

import { registerPipeline } from '@/lib/continuation';
import { adminGate, logFirst, ownerOnly } from '@/lib/support/adminRoutes';
import { unblockHash } from '@/lib/support/adminStore';
import { blockHashOf, blockKey } from '@/lib/support/blockHash';
import { json } from '@/lib/support/env';
import { logCode, readJson, staleAfterBody } from '@/lib/support/routes';

export const runtime = 'edge';

export function POST(request: Request): Promise<Response> {
  return registerPipeline('inbox_admin', () => handlePost(request));
}

async function handlePost(request: Request): Promise<Response> {
  const g = await adminGate(request, true);
  if (!g.ok) return g.response;
  if (g.who.role !== 'owner') return ownerOnly();
  const input = await readJson(request);
  // The token's age again once the body is read (AUDIT inbox-2 r1 C1).
  const stale = staleAfterBody(g);
  if (stale) return stale;
  const email = typeof input?.email === 'string' ? input.email.trim() : '';
  if (email.length < 3 || email.length > 320 || !email.includes('@')) return json({ error: 'bad_request' }, 400);
  const key = blockKey();
  if (!key) return json({ error: 'unavailable' }, 503);
  try {
    const now = Date.now();
    const failed = await logFirst(g.db, g.who, 'unblock_address', null, now);
    if (failed) return failed;
    return json({ removed: await unblockHash(g.db, await blockHashOf(email, key)) });
  } catch {
    logCode('admin_unblock_address', 'store_error');
    return json({ error: 'unavailable' }, 503);
  }
}
