/**
 * The admin page's words and calls (specs/support-inbox.md draft 9, 4.3;
 * DESIGN design/support-inbox/screens.md section 2). The server decides
 * what each role sees; this only shows it. Nothing here keeps an email or
 * an account id beyond the call that asked for it.
 */

import { messageWhen, orientationOf, shortIdLabel, type GetToken } from './client';
import { kindLabel, type InboxKind } from './text';

export const ADMIN_HEADING = 'Support inbox';
export const STEP_TITLE = "Confirm it's you";
export const STEP_TEXT =
  'Account details, emails and screenshots open only after you confirm with your sign-in. This lasts for a short while, then asks again.';
export const STEP_BUTTON = "Confirm it's you";
export const READER_LABEL = 'Reader';
export const READER_BAR = 'Reader: emails, numbers, account ids and held threads are hidden.';
export const NOT_AVAILABLE = 'This page is not available.';
export const LIST_LABEL = 'Threads, waiting first';
export const CARD_TITLE = 'Account card';
export const CARD_NOTE = 'opening it is logged';
export const REPLY_HINT = 'The customer gets an email that a reply is waiting. Plain text only.';
export const NEWER_LINE = 'A newer message came in. Read it, then send again.';
export const HELD_TAIL =
  'Only the owner sees this thread, and no chat is told its text. Follow the deletion runbook, then lift the hold.';
export const BLOCK_ASK = 'Block this account from writing? Its messages are kept, and its email address stays blocked for 12 months.';
export const REMOVE_ASK = 'Remove this message? Both sides will see "Removed".';
export const UNBLOCK_ADDRESS_TITLE = 'Unblock an address';
export const UNBLOCK_ADDRESS_LABEL = 'Email address';
export const FAILED_LINE = 'That did not work. Try again in a minute.';

export interface AdminRow {
  shortId: string;
  kind: InboxKind | null;
  state: 'new' | 'open' | 'answered' | 'closed';
  held?: boolean;
  waitingSince: number | null;
  messages: number;
  updatedAt: number;
}

export interface AdminListData {
  role: 'owner' | 'reader';
  threads: AdminRow[];
  waiting: { count: number; oldestSince: number | null };
  held?: { count: number; oldestSince: number | null };
  notices: { failed: number; heldBack: number };
  warnings?: string[];
  /** Owner only (spec 4.9, 4.12). */
  sweep?: SweepStatus;
  reportHolds?: number;
}

export interface SweepStatus {
  last: { startedAt: number; deleted: number; failed: number } | null;
  pastRetention: number;
  /** When the inbox's first message came, or null before any: the 36 hours
   *  before a first sweep is overdue count from it (DESIGN 2026-12-14-026). */
  since: number | null;
  /** When a newer run started that stopped before it finished, or null
   *  (AUDIT inbox-4 r1 L1). */
  stopped?: number | null;
  /** Stored files the sweep cannot delete, as of the last completed run
   *  (DESIGN 2026-12-16-027, AUDIT inbox-4 r1 L2). */
  unreadable?: number;
}

/** What the owner's list says about a setup problem (AUDIT inbox-2 r1 L6). */
export const WARNING_LINES: Record<string, string> = {
  block_key_missing: 'People cannot send messages: an address block is on and BLOCK_HASH_KEY is not set.',
};

export function warningLines(list: Pick<AdminListData, 'warnings'>): string[] {
  return (list.warnings ?? []).map((w) => WARNING_LINES[w]).filter((x): x is string => typeof x === 'string');
}

/** A message's screenshot in the thread view: the owner's placeholder
 *  facts, or for the reader only that one is there (4.11). */
export type AdminImageView =
  | { id: string; kind: 'png' | 'jpg'; bytes: number; width: number; height: number; orientation: number; removed: boolean; held: boolean; holdable?: boolean }
  | { notShown: true };

export interface AdminThreadData {
  role: 'owner' | 'reader';
  thread: {
    shortId: string;
    kind: InboxKind | null;
    state: AdminRow['state'];
    held: boolean;
    heldReason?: 'kind' | 'screen' | 'marked' | null;
    blocked?: boolean;
    sourcePage: string | null;
    sourceClient: string | null;
    createdAt: number;
    waitingSince: number | null;
  };
  messages: Array<{ id: string; author: 'customer' | 'admin'; body: string; removed: boolean; createdAt: number; image?: AdminImageView | null }>;
}

export interface CardData {
  account?: string;
  signedUp: string | null;
  plan: 'paid' | 'free' | 'unknown';
  balance: number | 'none' | 'unknown';
  status: 'active' | 'locked' | 'unknown';
  sentFrom: { page: string | null; client: string | null };
}

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "4 min", "3 h", "1 d 4 h", for a list row. */
export function ageShort(ms: number): string {
  const m = Math.max(0, Math.floor(ms / MIN));
  if (m < 60) return `${m} min`;
  const h = Math.floor(ms / HOUR);
  if (h < 24) return `${h} h`;
  const d = Math.floor(ms / DAY);
  const rest = h - d * 24;
  return rest ? `${d} d ${rest} h` : `${d} d`;
}

/** "4 min", "3 h", "1 day 4 h", "2 days", for a sentence. */
export function ageLong(ms: number): string {
  const m = Math.max(0, Math.floor(ms / MIN));
  if (m < 60) return `${m} min`;
  const h = Math.floor(ms / HOUR);
  if (h < 24) return `${h} h`;
  const d = Math.floor(ms / DAY);
  const rest = h - d * 24;
  return rest ? `${plural(d, 'day')} ${rest} h` : plural(d, 'day');
}

/** "3 waiting · oldest 1 day 4 h · 1 notice failed · 2 notices held back",
 *  and for the owner " · 1 screenshot held for report" while there are some
 *  (DESIGN 2026-12-13-022). */
export function listHeader(list: Pick<AdminListData, 'waiting' | 'notices' | 'reportHolds'>, now: number): string {
  const parts = [`${list.waiting.count} waiting`];
  if (list.waiting.count > 0 && list.waiting.oldestSince !== null) parts.push(`oldest ${ageLong(now - list.waiting.oldestSince)}`);
  if (list.notices.failed > 0) parts.push(`${plural(list.notices.failed, 'notice')} failed`);
  if (list.notices.heldBack > 0) parts.push(`${plural(list.notices.heldBack, 'notice')} held back`);
  if ((list.reportHolds ?? 0) > 0) parts.push(`${plural(list.reportHolds ?? 0, 'screenshot')} held for report`);
  // Each part kept whole, with the "·" ending the part before it, so a narrow
  // column never starts a line with "·" (DESIGN 2026-12-14-041 item 4.1).
  return parts.map(whole).join(`${NBSP}· `);
}

const NBSP = '\u00a0';
/** A phrase that does not break inside. */
function whole(text: string): string {
  return text.replace(/ /g, NBSP);
}

/** A sweep not run for longer than this warns (spec 4.9). */
const SWEEP_STALE_MS = 36 * HOUR;

/** "today 3:17 AM", "yesterday 3:17 AM" or "Dec 26 2:00 AM", in the
 *  viewer's time zone (or the one given). */
function sweepWhen(at: number, now: number, timeZone?: string): string {
  const day = (t: number) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(t);
  const time = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }).format(at);
  if (day(at) === day(now)) return `today ${time}`;
  if (day(at) === day(now - DAY)) return `yesterday ${time}`;
  return `${new Intl.DateTimeFormat('en-US', { timeZone, month: 'short', day: 'numeric' }).format(at)} ${time}`;
}

const NOT_RUN_YET = 'The daily sweep has not run yet.';
const SWEEP_STOPPED = 'The last sweep stopped before it finished. The next sweep picks up what is left.';
const unreadableLine = (n: number) =>
  n === 1
    ? "1 screenshot's stored file can't be deleted by the sweep. Ask ENG to clear it; the log has its name."
    : `${n} screenshots' stored files can't be deleted by the sweep. Ask ENG to clear them; the log has their names.`;

/** The retention line and its warnings, in DESIGN's words
 *  (design/support-inbox/screens.md line 107; spec 4.9). Before the first
 *  sweep, "not run yet" is a plain notice; it becomes a warning once 36 hours
 *  have passed since the first message (DESIGN 2026-12-14-026 item 4). */
export function sweepLines(sweep: SweepStatus, now: number, timeZone?: string): { line: string | null; failed: boolean; notice: string | null; warnings: string[] } {
  const warnings: string[] = [];
  const last = sweep.last;
  const overdue = !last && sweep.since !== null && now - sweep.since > SWEEP_STALE_MS;
  if (overdue) warnings.push(NOT_RUN_YET);
  else if (last && now - last.startedAt > SWEEP_STALE_MS) warnings.push(`The daily sweep has not run for ${Math.floor((now - last.startedAt) / HOUR)} hours.`);
  if (last && last.failed > 0) {
    // Its own line, first, in the warning colour (DESIGN 2026-12-14-041 item 4.2;
    // spec 4.9). True by 4.14: what is left goes on the next run.
    warnings.unshift(last.failed === 1 ? '1 delete failed. The next sweep tries it again.' : `${last.failed} deletes failed. The next sweep tries them again.`);
  }
  // After the failed deletes, in this order: the files the sweep cannot
  // delete, then a run that stopped (DESIGN 2026-12-16-027).
  const after = [
    ...(sweep.unreadable && sweep.unreadable > 0 ? [unreadableLine(sweep.unreadable)] : []),
    ...(sweep.stopped != null ? [SWEEP_STOPPED] : []),
  ];
  warnings.splice(last && last.failed > 0 ? 1 : 0, 0, ...after);
  if (sweep.pastRetention > 0) warnings.push(sweep.pastRetention === 1 ? '1 item is past retention.' : `${sweep.pastRetention} items are past retention.`);
  return {
    line: last ? `Last sweep ${sweepWhen(last.startedAt, now, timeZone)}: ${whole(`${last.deleted} deleted`)}, ${whole(`${last.failed} failed`)}.` : null,
    failed: (last?.failed ?? 0) > 0,
    notice: !last && !overdue ? NOT_RUN_YET : null,
    warnings,
  };
}

/** The reader's line for the held threads it may not see. */
export function heldLine(held: NonNullable<AdminListData['held']>, now: number): string | null {
  if (held.count === 0) return null;
  const oldest = held.oldestSince === null ? '' : `, oldest ${ageLong(now - held.oldestSince)}`;
  return `Held: ${plural(held.count, 'thread')}${oldest}. Only the owner sees held threads.`;
}

export type AdminChip = 'Waiting' | 'Answered' | 'Closed' | 'Held';

export function adminChip(t: { held?: boolean; state: AdminRow['state']; waitingSince: number | null }): AdminChip {
  if (t.held) return 'Held';
  if (t.state === 'closed') return 'Closed';
  return t.waitingSince !== null ? 'Waiting' : 'Answered';
}

/** "Bug · waiting 1 d 4 h · 3 messages". */
export function rowLine(t: AdminRow, now: number): string {
  const waiting = t.waitingSince !== null ? ` · waiting ${ageShort(now - t.waitingSince)}` : '';
  return `${kindLabel(t.kind)}${waiting} · ${plural(t.messages, 'message')}`;
}

/** A row as a screen reader hears it. */
export function rowName(t: AdminRow, now: number): string {
  return `${shortIdLabel(t.shortId)}, ${adminChip(t)}, ${rowLine(t, now)}`;
}

export function heldNote(reason: AdminThreadData['thread']['heldReason'], kind: InboxKind | null): string {
  if (reason === 'screen') return 'Held: its words ask for deletion.';
  if (reason === 'marked') return 'Held: marked by hand.';
  return kind === 'refund' ? 'Held: its kind is Refund.' : 'Held: its kind asks for deletion.';
}

export function adminAuthor(author: 'customer' | 'admin'): string {
  return author === 'customer' ? 'Customer' : 'SpriteBrew';
}

export const whenLine = messageWhen;

export function replyLabel(shortId: string): string {
  return `Reply to ${shortIdLabel(shortId)}`;
}

export function sendLabel(shortId: string): string {
  return `Send to ${shortIdLabel(shortId)}`;
}

export function planLabel(p: CardData['plan']): string {
  return p === 'paid' ? 'Paid' : p === 'free' ? 'Free' : 'Unknown';
}

export function statusLabel(s: CardData['status']): string {
  return s === 'active' ? 'Active' : s === 'locked' ? 'Locked' : 'Unknown';
}

export function balanceLabel(b: CardData['balance']): string {
  if (b === 'none') return 'No balance yet';
  if (b === 'unknown') return 'Unknown';
  return `${b.toLocaleString('en-US')} tokens`;
}

export function sentFromLabel(f: CardData['sentFrom']): string {
  return [f.page ?? 'Unknown page', f.client ?? 'Unknown browser'].join(' · ');
}

export function hidesIn(seconds: number): string {
  return `hides in ${seconds} s`;
}

// Screenshots (4.11, 4.12; DESIGN screens.md section 2).
export const IMAGE_VIEW = 'View';
export const IMAGE_HOLD = 'Hold for report';
export const IMAGE_HELD = 'Held for report';
export const IMAGE_REMOVED = 'Screenshot removed';
/** A removed screenshot a report hold still keeps (DESIGN 2026-12-13-022). */
export const IMAGE_REMOVED_KEPT = 'Screenshot removed · kept while a report hold is on';
export const IMAGE_EXPORT = 'Export for report';
export const IMAGE_LIFT = 'Lift report hold';
export const IMAGE_HIDE = 'Hide';
export const READER_IMAGE_LINE = '1 image, not shown to Reader';
export const HOLD_ASK =
  "Hold this screenshot for a report? It is hidden everywhere at once, and this account's messages and screenshots are kept until you lift the hold.";
export const LIFT_ASK =
  "Lift the hold? The screenshot is deleted and cannot be brought back. If this is the account's last hold, anything removed while it was held is deleted too.";
export const HOLD_GONE_LINE = 'Held. The file was already gone when the hold was placed.';
export const HOLD_UNCHECKED_LINE = 'Held. The file could not be checked just now; the hold stands either way.';
export const HELD_REMOVE_LINE = 'That message has a screenshot held for a report. Lift the hold first.';

const TIMES = String.fromCodePoint(0xd7);

/** What the owner's page shows for a screenshot: held decides first, so a
 *  held file that is also marked removed keeps Export and Lift (AUDIT
 *  inbox-3 r1 H1). */
export function ownerImageState(i: { held: boolean; removed: boolean; holdable?: boolean }): 'held' | 'removed' | 'removed_holdable' | 'shown' {
  if (i.held) return 'held';
  if (i.removed) return i.holdable === true ? 'removed_holdable' : 'removed';
  return 'shown';
}

/** "Screenshot, PNG, 1.2 MB, 1170 x 2532", with a multiplication sign; the
 *  size as the picture is shown, upright by its orientation. */
export function imagePlaceholder(i: { kind: 'png' | 'jpg'; bytes: number; width: number; height: number; orientation?: number }): string {
  const mb = i.bytes / (1024 * 1024);
  const size = mb >= 0.1 ? `${mb.toFixed(1)} MB` : `${Math.max(1, Math.round(i.bytes / 1024))} KB`;
  const [w, h] = orientationOf(i.orientation ?? 1).swap ? [i.height, i.width] : [i.width, i.height];
  return `Screenshot, ${i.kind === 'png' ? 'PNG' : 'JPG'}, ${size}, ${w} ${TIMES} ${h}`;
}

// ---------------------------------------------------------------------------
// Calls. Every answer comes back as its parsed body with its status, so
// Clerk's useReverification can read its step answer and retry the call.

export type AdminBody = Record<string, unknown> & { httpStatus: number };

export const adminUrls = {
  list: (refresh = false) => `/api/admin/inbox/threads${refresh ? '?refresh=1' : ''}`,
  thread: (shortId: string, refresh = false) =>
    `/api/admin/inbox/threads/${encodeURIComponent(shortId)}${refresh ? '?refresh=1' : ''}`,
  action: (shortId: string, action: string) =>
    `/api/admin/inbox/threads/${encodeURIComponent(shortId)}/${encodeURIComponent(action)}`,
  unblockAddress: () => '/api/admin/inbox/unblock-address',
  image: (shortId: string, imageId: string) => `/api/admin/inbox/threads/${encodeURIComponent(shortId)}/image?id=${encodeURIComponent(imageId)}`,
  exportReport: (shortId: string, imageId: string) => `/api/admin/inbox/threads/${encodeURIComponent(shortId)}/export?id=${encodeURIComponent(imageId)}`,
};

/** A file the owner asked for (View, Export for report): the blob, or the
 *  parsed refusal with its status (the person-only step among them). */
export async function adminFile(getToken: GetToken, url: string): Promise<{ blob: Blob } | AdminBody> {
  try {
    const token = await getToken();
    if (!token) return { httpStatus: 401, error: 'signin' };
    const res = await fetch(url, { cache: 'no-store', headers: { Authorization: `Bearer ${token}` } });
    if (res.ok) return { blob: await res.blob() };
    let body: Record<string, unknown> = {};
    try {
      const parsed: unknown = await res.json();
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) body = parsed as Record<string, unknown>;
    } catch {
      // A refusal with no body reads by its status.
    }
    return { ...body, httpStatus: res.status };
  } catch {
    return { httpStatus: 0, error: 'failed' };
  }
}

/** One call: the session's token, no-store, and for a write refused 401,
 *  once more with a fresh token. Never throws. */
export async function adminFetch(getToken: GetToken, url: string, init: RequestInit = {}): Promise<AdminBody> {
  try {
    const send = async (fresh: boolean): Promise<Response | null> => {
      const token = await getToken(fresh ? { fresh: true } : undefined);
      if (!token) return null;
      return fetch(url, {
        ...init,
        cache: 'no-store',
        headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${token}` },
      });
    };
    let res = await send(false);
    if (res && res.status === 401 && init.method === 'POST') res = await send(true);
    if (!res) return { httpStatus: 401, error: 'signin' };
    let body: Record<string, unknown> = {};
    try {
      const parsed: unknown = await res.json();
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) body = parsed as Record<string, unknown>;
    } catch {
      // An empty or broken answer reads as a failure by its status.
    }
    return { ...body, httpStatus: res.status };
  } catch {
    return { httpStatus: 0, error: 'failed' };
  }
}

export function postJson(body: unknown): RequestInit {
  return { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

/** The server's answer that the person-only step is due. */
export function isStepHint(body: unknown): boolean {
  const e = (body as { clerk_error?: { type?: unknown; reason?: unknown } } | null)?.clerk_error;
  return e?.type === 'forbidden' && e?.reason === 'reverification-error';
}

export function isOk(body: AdminBody): boolean {
  return body.httpStatus >= 200 && body.httpStatus < 300;
}
