/**
 * An account's verified primary email address, read from Clerk on the
 * server (specs/support-inbox.md draft 8, 4.4, 4.13). Copied from the helper
 * private to src/app/api/account/email-list/route.ts, a frozen file (spec 9),
 * with one change: only a primary address Clerk shows as verified counts.
 * The address is never logged or stored, and never sent to the browser but
 * by the owner's "Show email" (4.3). The person's side uses it only as the
 * "to" of one email, and to check a block (4.13).
 */

interface ClerkUser {
  created_at?: number;
  primary_email_address_id?: string | null;
  email_addresses?: Array<{ id: string; email_address: string; verification?: { status?: string } | null }>;
}

export type EmailRead = { ok: true; email: string | null } | { ok: false };

/** What the inbox reads of an account: its verified primary address, and
 *  when it signed up (ms), which the card passes on as a date only. */
export type UserRead = { ok: true; email: string | null; createdAt: number | null } | { ok: false };

/** The most of Clerk's answer we read: a user record is a few KB. */
const MAX_USER_BYTES = 64 * 1024;

type ClerkIo = { fetch: typeof fetch; secret: string | null };

/** `{ ok: false }` when Clerk cannot be read; `email: null` when the account
 *  has no verified primary address. Stops when `signal` does (AUDIT r1 M1:
 *  the read is inside the notice's one limit), and reads a bounded answer. */
export async function readClerkUser(
  userId: string,
  signal?: AbortSignal,
  io: ClerkIo = { fetch, secret: clerkSecret() }
): Promise<UserRead> {
  if (!io.secret) return { ok: false };
  try {
    const res = await io.fetch(`https://api.clerk.com/v1/users/${encodeURIComponent(userId)}`, {
      headers: { Authorization: `Bearer ${io.secret}` },
      signal,
    });
    if (!res.ok) return { ok: false };
    const text = await boundedText(res, MAX_USER_BYTES);
    if (text === null) return { ok: false };
    const user = JSON.parse(text) as ClerkUser;
    const createdAt = typeof user.created_at === 'number' && Number.isFinite(user.created_at) ? user.created_at : null;
    const primary = user.email_addresses?.find((e) => e.id === user.primary_email_address_id);
    const verified = primary && primary.verification?.status === 'verified' && typeof primary.email_address === 'string';
    return { ok: true, email: verified ? primary.email_address : null, createdAt };
  } catch {
    return { ok: false };
  }
}

/** The verified primary address alone (4.4's person email, 4.13's blocks). */
export async function verifiedPrimaryEmail(userId: string, signal?: AbortSignal, io?: ClerkIo): Promise<EmailRead> {
  const r = await readClerkUser(userId, signal, io);
  return r.ok ? { ok: true, email: r.email } : { ok: false };
}

async function boundedText(res: Response, max: number): Promise<string | null> {
  const reader = res.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    bytes.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

function clerkSecret(): string | null {
  const v = (process.env as Record<string, unknown>).CLERK_SECRET_KEY;
  return typeof v === 'string' && v ? v : null;
}
