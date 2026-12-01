// SSE-streaming API route for sprite generation.
//
// Both Create New and Animate My Character now use the Retro Diffusion direct
// API. Replicate has been fully removed. SSE streaming with 15-second heartbeat
// pings keeps the Cloudflare proxy alive during long generations.
//
// Authentication: Clerk session JWT in the Authorization Bearer header.

export const runtime = 'edge';

// This route's wording for the shared helper's four failure cases.
const AUTH_MESSAGES: AuthMessages = {
  missing: 'Please sign in to generate sprite sheets.',
  empty: 'Invalid session. Please sign in again.',
  invalid: 'Invalid token. Please sign in again.',
  expired: 'Your session expired. Please sign in again.',
};

// ── Constants ──

const RD_API_URL = 'https://api.retrodiffusion.ai/v1/inferences';

// Animate My Character: action → rd_advanced_animation__* prompt_style
const VALID_ACTIONS = ['walking', 'idle', 'attack', 'jump', 'crouch', 'destroy', 'subtle_motion', 'custom_action'];
const VALID_FRAME_DURATIONS = [4, 6, 8, 10, 12, 16];

const ACTION_STYLE_MAP: Record<string, string> = {
  walking: 'rd_advanced_animation__walking',
  idle: 'rd_advanced_animation__idle',
  attack: 'rd_advanced_animation__attack',
  jump: 'rd_advanced_animation__jump',
  crouch: 'rd_advanced_animation__crouch',
  destroy: 'rd_advanced_animation__destroy',
  subtle_motion: 'rd_advanced_animation__subtle_motion',
  custom_action: 'rd_advanced_animation__custom_action',
};

const ACTION_PROMPT_PREFIX: Record<string, string> = {
  walking: 'walking animation, smooth steps',
  idle: 'idle breathing animation, subtle movement',
  attack: 'attack animation, melee swing',
  jump: 'jump animation, rising and falling',
  crouch: 'crouching animation, ducking down',
  destroy: 'death animation, falling and fading',
  subtle_motion: 'subtle ambient motion, wind effect',
  custom_action: '',
};

const FALLBACK_STYLE = 'animation__any_animation';

// RD API parameter name for reference images.
// Wrapped in a constant per recon recommendation — if RD ever renames this,
// change one line instead of hunting through the route.
const RD_REFERENCE_IMAGES_PARAM = 'reference_images';

export interface GenerateBody {
  prompt?: string;
  // Create New fields
  promptStyle?: string;   // the RD prompt_style value from the style registry
  style?: string;         // legacy field name (alias for promptStyle)
  width?: number;
  height?: number;
  removeBg?: boolean;
  /** Optional base64-encoded reference images (no `data:` prefix). Max 9.
   *  Only honoured for rd_pro__* styles per RD's API. */
  referenceImages?: string[];
  // Animate My Character fields
  mode?: 'create' | 'animate';
  inputImage?: string;
  action?: string;
  motionPrompt?: string;
  framesDuration?: number;
  /** Client-supplied UUID for the queue-kickoff path (Build #2A).
   *  Required only when QUEUE_KICKOFF_ENABLED is on for this user. */
  idempotencyKey?: string;
  /** Create only (G2): the page's card and fine-tune ids. Ids, never words;
   *  checked by the private side before any debit (src/lib/createWords.ts). */
  promptSpec?: unknown;
  /** Create with `promptSpec` only: the person's text. Such a request sends
   *  `description` and never `prompt`, so a route without G2 refuses it
   *  ("Prompt is required.") instead of charging for the bare text (AUDIT
   *  g2 r1 M2). */
  description?: unknown;
  /** Create with `promptSpec`, optional: the table version the page's "Adds"
   *  line showed. A different version is refused with nothing charged, so
   *  the words sent are the words shown (AUDIT g2 r1 L3). */
  wordsVersion?: unknown;
  /**
   * Optional 64×64 opaque PNG base64 (no data: prefix) rendered by the
   * client alongside the primary inputImage. Threaded into the QUEUE
   * ENVELOPE only (never into the RD wire body). Consumer uses it as the
   * animation__any_animation fallback input when the primary style fails
   * on a >64px request. Omitted from the envelope when adding it would
   * push the message past the queue budget.
   */
  fallbackInputImage?: string;
  /** The price the page showed (price-50 006). Checked against the charge, never charged. */
  expectedTokenCost?: unknown;
}

// ── SSE helpers ──

const encoder = new TextEncoder();
function sseEvent(data: Record<string, unknown>): Uint8Array {
  return encoder.encode(`data: ${JSON.stringify(data)}\n\n`);
}
function sseComment(text: string): Uint8Array {
  return encoder.encode(`: ${text}\n\n`);
}
function sseDone(): Uint8Array {
  return encoder.encode('data: [DONE]\n\n');
}
function startHeartbeat(writer: WritableStreamDefaultWriter<Uint8Array>, ms = 15_000) {
  return setInterval(async () => {
    try { await writer.write(sseComment('heartbeat')); } catch { /* closed */ }
  }, ms);
}

// ── POST handler ──

import { getAuthedUserId, type AuthMessages } from '@/lib/edgeAuth';
import {
  debitTokens,
  creditTokens,
  getLifetimeFreeCount,
  incrementLifetimeFreeCount,
  hasUserPaid,
  type FreeTierBucket,
} from '@/lib/tokenBalance';
import type { TxContext } from '@/lib/tokenTxMeta';
import { getTokenCost, getResolutionMode, getFreeTierBucket } from '@/lib/styleRegistry';
import { validateCreateBody } from '@/lib/createValidation';
import { refusesPriceQuote, PRICE_CHANGED_MESSAGE } from '@/lib/priceQuote';
import { getAccountStatus } from '@/lib/accountLock';
import { isAdminUserServer } from '@/lib/adminIds';
import { isQueueKickoffEnabled } from '@/lib/featureFlag';
import { deriveJobId } from '@/lib/jobIdHelper';
import { DEBT_TTL_S, putJobState } from '@/lib/jobState';
import { enqueueJob } from '@/lib/queueProducer';
import { askCreateWords, CREATE_SPEC_MESSAGES, parseCreateSpecIds, type CreateSpecIds } from '@/lib/createWords';
import { buildRdCreateBody, buildRdAnimateBody } from '@/lib/rdBodyBuilder';
import { devDelay, devFault, MoneyPausedError, PAUSED_MESSAGE } from '@/lib/moneyPause';
import { admitMoney } from '@/lib/moneyAdmission';
import { registerPipeline } from '@/lib/continuation';
import { recordUnrefundedAlarm } from '@/lib/unrefundedAlarm';
import {
  FREE_TIER_LIFETIME_PRO_CAP,
  FREE_TIER_LIFETIME_FAST_CAP,
  ANIMATE_INPUT_B64_SERVER_MAX,
  REFS_TOTAL_B64_QUEUE_MAX,
} from '@/lib/constants';

const FREE_TIER_CAP: Record<FreeTierBucket, number> = {
  pro: FREE_TIER_LIFETIME_PRO_CAP,
  fast: FREE_TIER_LIFETIME_FAST_CAP,
};


// The whole request, registered with waitUntil and still awaited (wait-until 001).
export function POST(request: Request): Promise<Response> {
  return registerPipeline('generate', () => handlePost(request));
}

async function handlePost(request: Request) {
  const authResult = await getAuthedUserId(request, AUTH_MESSAGES);
  if ('error' in authResult) {
    return Response.json({ success: false, error: authResult.error }, { status: 401 });
  }
  const userId = authResult.userId;

  // Account lock check
  const accountStatus = await getAccountStatus(userId);
  if (accountStatus === 'refund_locked') {
    return Response.json(
      { success: false, error: 'Your account is temporarily locked because a recent refund resulted in a negative token balance. Contact support@spritebrew.com to resolve.' },
      { status: 403 }
    );
  }
  if (accountStatus === 'disputed') {
    return Response.json(
      { success: false, error: 'This account has been permanently closed due to a chargeback. If you believe this is an error, contact support@spritebrew.com.' },
      { status: 403 }
    );
  }

  let body: GenerateBody;
  try {
    body = await request.json();
  } catch {
    return Response.json({ success: false, error: 'Invalid request body.' }, { status: 400 });
  }

  // size-limits 006 (Second 076): an omitted or null mode is Create, as before.
  // After that default only 'create' and 'animate' pass, so the validator, the
  // price and the RD body all see the same mode.
  const requestedMode: unknown = body.mode ?? 'create';
  if (requestedMode !== 'create' && requestedMode !== 'animate') {
    return Response.json({ success: false, error: 'Unknown mode.' }, { status: 400 });
  }
  const mode: 'create' | 'animate' = requestedMode;

  // G2 (AUDIT g2 r1 M2): a Create with the page's card ids carries its text as
  // `description`, never `prompt`, so a route that does not know cards refuses
  // it rather than charging for the bare text. Here the text moves to
  // `prompt` for the checks and the body below.
  if (mode === 'create' && body.promptSpec !== undefined) {
    if (body.prompt !== undefined || typeof body.description !== 'string') {
      return Response.json(
        { success: false, error: 'create_spec_refused', reason: 'spec', message: CREATE_SPEC_MESSAGES.spec },
        { status: 400 }
      );
    }
    body.prompt = body.description;
  }

  // Validate before streaming (fast errors as plain JSON)
  if (mode === 'create') {
    const err = validateCreateBody(body);
    if (err) return Response.json({ success: false, error: err }, { status: 400 });
  } else {
    const err = validateAnimateBody(body);
    if (err) return Response.json({ success: false, error: err }, { status: 400 });
  }

  // Determine the prompt style and token cost
  let promptStyle: string;
  if (mode === 'animate') {
    promptStyle = ACTION_STYLE_MAP[body.action!] ?? FALLBACK_STYLE;
  } else {
    promptStyle = body.promptStyle ?? body.style ?? '';
  }
  const tokenCost = getTokenCost(promptStyle);
  // price-50 006 (Second 077): refuse a price the page did not show, before
  // anything reads or writes money.
  if (refusesPriceQuote(body, promptStyle, tokenCost)) {
    return Response.json(
      { success: false, error: 'price_changed', message: PRICE_CHANGED_MESSAGE },
      { status: 409 }
    );
  }
  const bucket: FreeTierBucket = getFreeTierBucket(promptStyle);
  const isAdmin = isAdminUserServer(userId);

  // Generation context recorded on the debit and any refund tx rows (KV
  // metadata) so the admin failure-rate scan can bucket by style/mode/size
  // without a get() per row. Animate defaults to 64 when width is omitted,
  // matching validateAnimateBody; create has no server-side default.
  const txCtx: TxContext = {
    style: promptStyle,
    mode,
    size: body.width ?? (mode === 'animate' ? 64 : undefined),
  };

  // Queue-kickoff routing decision — hoisted so the pre-debit guards below
  // can short-circuit cleanly for users on the queue path without re-running
  // the feature-flag check inside the post-debit branch.
  const queueKickoff = isQueueKickoffEnabled(userId, process.env as Record<string, unknown>);

  // The SSE path is retired (n1-ledger 007 section 4): refused before any
  // debit. Unreachable while QUEUE_KICKOFF_ENABLED is "true".
  if (!queueKickoff) {
    return Response.json(
      { success: false, error: 'path_retired', message: 'This generation path is retired.' },
      { status: 503 }
    );
  }

  // Pre-debit gates for the queue-kickoff path. All return 400 BEFORE any
  // debit fires, so there's no refund/orphan-debit churn for these cases.

  // 1. idempotencyKey requirement — moved here from inside the queue branch
  //    (previously a post-debit 400 that orphaned the debit on misbehaving
  //    clients). Same JSON shape as the old check.
  if (queueKickoff) {
    const idempotencyKey = body.idempotencyKey;
    if (typeof idempotencyKey !== 'string' || idempotencyKey.length < 8) {
      return new Response(
        JSON.stringify({ error: 'idempotencyKey required for queue-kickoff path' }),
        { status: 400, headers: { 'content-type': 'application/json' } }
      );
    }
  }

  // 2. Animate inputImage payload-size guard. Cloudflare Queues caps a
  //    message at 128 KB and the base64-encoded inputImage is the dominant
  //    field. Reject above ANIMATE_INPUT_B64_SERVER_MAX with a friendly
  //    message; client now budgets to a stricter ANIMATE_INPUT_B64_CLIENT_MAX,
  //    so this only fires for misbehaving clients or stale tabs.
  if (
    queueKickoff &&
    mode === 'animate' &&
    typeof body.inputImage === 'string' &&
    body.inputImage.length > ANIMATE_INPUT_B64_SERVER_MAX
  ) {
    return Response.json(
      {
        success: false,
        error: 'input_image_too_large',
        message: 'Your character image is too large to process. Re-upload it (it will be optimized automatically) or choose a smaller resolution.',
      },
      { status: 400 }
    );
  }

  // 3. Create-mode reference-images total-size guard (queue path only).
  //    Reference uploads aren't client-side budgeted today, so this is the
  //    only line of defense against an oversized aggregate.
  if (
    queueKickoff &&
    mode === 'create' &&
    Array.isArray(body.referenceImages) &&
    body.referenceImages.length > 0
  ) {
    const totalRefBytes = body.referenceImages.reduce(
      (sum, img) => sum + (typeof img === 'string' ? img.length : 0),
      0
    );
    if (totalRefBytes > REFS_TOTAL_B64_QUEUE_MAX) {
      return Response.json(
        {
          success: false,
          error: 'reference_images_too_large',
          message: 'Reference images this large are not supported for queued generations yet. Use fewer or smaller references for now.',
        },
        { status: 400 }
      );
    }
  }

  // (S16: email-verify earn-back removed — bots pass OTP trivially. Engagement
  // rewards now live in the daily-login + email-list flows. We keep the
  // bonus_email_verified:* and email_verified_cache:* KV keys untouched for
  // historical analytics; nothing here writes to them anymore.)

  // S0 (n1-release-2-spec.md 6.2, R5-1): the request id and the job id exist
  // before the admission, so the record and both log lines carry them. The
  // job id is a pure hash of the user and the idempotency key validated above.
  const requestId = `gen:${userId}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
  const idempotencyKey = body.idempotencyKey as string;
  const jobId = await deriveJobId(userId, idempotencyKey);

  // replay-first 001: a repeated request (the same idempotency key, so the same
  // job id) is answered here, before the admission, the free-tier count and the
  // debit, so it is never charged. A failed read carries on as before; the late
  // check below still guards, and refunds this request's own debit.
  try {
    const kv = (process.env as Record<string, unknown>).SPRITEBREW_KV as
      { get: (k: string) => Promise<string | null> } | undefined;
    if (kv && typeof kv.get === 'function' && (await kv.get(`job:${jobId}`))) {
      // No admission records this request, so this line is its trace; the job
      // id finds the first request's admission.
      console.log(JSON.stringify({ source: 'generate', event: 'replay_before_admission', jobId }));
      return new Response(
        JSON.stringify({ jobId, replayed: true }),
        { status: 202, headers: { 'content-type': 'application/json' } }
      );
    }
  } catch { /* carry on: the late check guards */ }

  // G2 (HQ 2026-11-18-049, -056): a Create with the page's card and fine-tune
  // ids. The private side, through the CREATE_WORDS binding, checks the ids
  // and the final prompt's length before any admission or debit. A refusal,
  // or a binding that is missing or fails, is answered here with nothing
  // charged: a card the person chose is never dropped. The ids ride on the
  // queue message; the description goes as typed (rdBodyBuilder trims it, so
  // the check uses the trimmed text too).
  let createSpec: CreateSpecIds | undefined;
  if (mode === 'create' && body.promptSpec !== undefined) {
    const ids = parseCreateSpecIds(body.promptSpec);
    if (!ids) {
      return Response.json(
        { success: false, error: 'create_spec_refused', reason: 'spec', message: CREATE_SPEC_MESSAGES.spec },
        { status: 400 }
      );
    }
    const answer = await askCreateWords(process.env as Record<string, unknown>, {
      style: promptStyle,
      promptSpec: ids,
      description: body.prompt!.trim(),
    });
    if (answer.kind === 'unavailable') {
      return Response.json(
        { success: false, error: 'create_words_unavailable', message: CREATE_SPEC_MESSAGES.unavailable },
        { status: 503 }
      );
    }
    if (answer.kind === 'refused') {
      return Response.json(
        { success: false, error: 'create_spec_refused', reason: answer.reason, message: CREATE_SPEC_MESSAGES[answer.reason] },
        { status: 400 }
      );
    }
    if (body.wordsVersion !== undefined && body.wordsVersion !== answer.version) {
      return Response.json(
        // The current version, so the page can ask for the words again once
        // and show the ones that will be sent (H1; HQ 2026-11-24-053).
        { success: false, error: 'create_words_changed', message: CREATE_SPEC_MESSAGES.changed, version: answer.version },
        { status: 409 }
      );
    }
    createSpec = ids;
  }

  // Money paused (n1-ledger 005 section 4): no fresh generation starts, so
  // nothing is debited. S0's admission record replaces the pause read: zero
  // rows is the paused answer, and the record is completed in the finally,
  // after the last money write (the send, or the catch's refund and records).
  const admission = await admitMoney({
    route: 'generate',
    kind: 'job',
    subject: jobId,
    userId,
    meta: { mode, tokenCost, requestId },
    ids: { request_id: requestId, job_id: jobId, user_id: userId },
  });
  let outcome = 'exception';
  try {
    if (!admission.admitted) {
      outcome = 'paused';
      return Response.json(
        { success: false, error: 'money_paused', message: PAUSED_MESSAGE },
        { status: 503 }
      );
    }


    // Free-tier lifetime cap enforcement, only for users who haven't paid.
    // Admins are exempt. Plus / Pro / Animation roll up under the `pro` bucket;
    // Fast has its own counter.
    if (!isAdmin) {
      const paid = await hasUserPaid(userId);
      if (!paid) {
        const used = await getLifetimeFreeCount(userId, bucket);
        if (used >= FREE_TIER_CAP[bucket]) {
          outcome = 'free_tier_cap (402)';
          return Response.json(
            {
              success: false,
              error: 'free_tier_cap_reached',
              code: 'free_tier_cap_reached',
              message: `You've used all free generations for this style tier. Top up to continue.`,
              tier: bucket,
            },
            { status: 402 }
          );
        }
      }
    }

    // Dev only (spec 10.3): hold the request before its debit.
    await devDelay('delay_before_debit');

    // Debit tokens before generation. A first-ever balance can still meet a
    // pause that began after the gate above; nothing was debited then.
    let debitResult: Awaited<ReturnType<typeof debitTokens>>;
    try {
      debitResult = await debitTokens(userId, tokenCost, requestId, txCtx);
    } catch (err) {
      if (err instanceof MoneyPausedError) {
        outcome = 'paused (no balance to open)';
        return Response.json(
          { success: false, error: 'money_paused', message: PAUSED_MESSAGE },
          { status: 503 }
        );
      }
      throw err;
    }
    if (!debitResult.success) {
      outcome = 'insufficient_tokens (402)';
      return Response.json(
        {
          success: false,
          error: 'Insufficient tokens',
          balance: debitResult.balance,
          required: debitResult.required,
        },
        { status: 402 }
      );
    }

    // Dev only (spec 10.3): hold the request after its debit.
    await devDelay('delay_after_debit');

    // Free-tier lifetime counter: increment after successful debit, before the
    // (potentially long) generation. A failed-and-refunded gen still counts as
    // one free attempt; that's intentional to keep cap enforcement tight.
    if (!isAdmin) {
      try {
        const paid = await hasUserPaid(userId);
        if (!paid) {
          await incrementLifetimeFreeCount(userId, bucket);
        }
      } catch { /* best effort */ }
    }

    // === QUEUE-KICKOFF FEATURE FLAG (Confluence 87490562 §14) ===
    // When enabled for this user, return 202 {jobId} after enqueueing instead
    // of opening the SSE stream. The consumer Worker (sibling repo) handles
    // the long-running RD call out-of-band; browser polls /api/generation-status.
    //
    // Day-1+ rollout: env var stays 'false'; admin auto-included via isAdminUserServer, staged-rollout users via isQueueBetaUser.
    // When flag is OFF, behavior below is byte-identical to pre-refactor.
    // queueKickoff hoisted above the debit; idempotencyKey already validated.
    if (queueKickoff) {
      // Wrap everything from here through the 202 in try/catch so a throw at
      // any step (KV get/put, RD body build, enqueueJob's binding check, or
      // q.send) refunds the debit and returns a structured 503. Mirrors the
      // SSE path's compensating refund at line ~342-343. Without this, a
      // synchronous throw bubbles to the Edge runtime → bare 500 text/plain
      // → consumer never runs → consumer-side refund never fires → debit
      // orphaned (Day-21 incident).
      let enqueuedAt: number | undefined;
      try {
        const env = process.env as Record<string, unknown>;
        const kv = env.SPRITEBREW_KV as {
          get: (k: string) => Promise<string | null>;
          put: (k: string, v: string, opts?: unknown) => Promise<void>;
        };

        // Request-side idempotency. After replay-first's early check this fires
        // whenever the early read missed or failed and this read sees the job:
        // an identical request running at the same time, or a stale or failed
        // early read of an older job. It never writes job:<jobId>, which belongs
        // to the request that got there first. The alarm never throws, so this
        // branch cannot reach the catch below, which writes it.
        //
        // It acts on what the debit did, not on its `success`, which the
        // fail-open paths answer with nothing debited (replay-first 007, Second
        // 101), and it never credits (replay-first 012, Second 104). `debited`
        // 'yes' means this request's balance write resolved, not that it took
        // tokens of its own: the debit reads and writes the balance with no
        // compare-and-set, so two overlapping identical requests can both
        // answer 'yes' for one net charge, and crediting one would make the job
        // free. So a debit held ('yes') or possibly held ('unknown') becomes
        // this request's own obligation: an alarm, settled by hand from its
        // evidence. Each alarm is keyed on this request's refund key, so two
        // requests' debts for one job, or a consumer alarm for the first
        // request's job, keep a row each.
        const existing = await kv.get(`job:${jobId}`);
        if (existing) {
          const refundKey = `refund:${requestId}`;
          let alarm: { reason: string; balanceWritten?: boolean; detail?: string } | undefined;
          if (debitResult.debited === 'yes') {
            alarm = {
              reason: 'replay_debit_unsettled',
              detail: 'debit acknowledged; not credited automatically: an overlapping debit cannot be excluded',
            };
            outcome = 'replay after debit (202, held for settlement)';
          } else if (debitResult.debited === 'unknown') {
            alarm = { reason: 'debit_uncertain', detail: 'debit balance write threw; it may have landed' };
            outcome = 'replay after debit (202, debit uncertain)';
          } else {
            outcome = 'replay (202, nothing debited)';
          }
          if (alarm) {
            const alarmed = await recordUnrefundedAlarm({
              userId,
              jobId,
              tokenCost,
              reason: alarm.reason,
              requestId,
              idempotencyKey: refundKey,
              obligationKey: refundKey,
              balanceWritten: alarm.balanceWritten,
              detail: alarm.detail,
            });
            if (!alarmed) {
              // The record of last resort. No email, no token.
              console.error(JSON.stringify({
                source: 'generate',
                event: 'unrefunded_alarm_not_written',
                reason: alarm.reason,
                jobId,
                userId,
                tokenCost,
                requestId,
                balanceWritten: alarm.balanceWritten,
              }));
            }
          }
          return new Response(
            JSON.stringify({ jobId, replayed: true }),
            { status: 202, headers: { 'content-type': 'application/json' } }
          );
        }

        const now = Date.now();
        enqueuedAt = now;
        // S0 (spec 5.1, A3, N4): the pending record carries its cost and request
        // id, both or neither, so an import can tie it to its debit.
        await putJobState(kv, jobId, {
          status: 'pending',
          userId,
          mode,
          enqueuedAt: now,
          tokenCost,
          requestId,
        });

        // Translate camelCase request body → snake_case RD wire format BEFORE
        // enqueueing. The consumer forwards body verbatim to RD, so the producer
        // must hand it the exact RD shape (Build #2A.1). Mirrors runCreate/runAnimate.
        const rdBody = mode === 'animate'
          ? buildRdAnimateBody(body)
          : buildRdCreateBody(body);

        // fallbackInputImage: envelope-only (never sent to RD directly). Consumer
        // uses it as the animation__any_animation fallback input for oversized
        // primaries. Cloudflare Queues cap is 128KB per message; the primary
        // inputImage already spends up to ANIMATE_INPUT_B64_SERVER_MAX (124KB),
        // leaving ~4KB headroom. A 64×64 nearest-neighbor PNG is typically
        // ~1-2KB base64, so the fallback fits in the common case, but we
        // budget-check defensively and omit it if the combined size would
        // approach the cap. Consumer degrades gracefully when absent.
        const QUEUE_MSG_BUDGET_B64 = 125_000;
        const primaryLen = typeof body.inputImage === 'string' ? body.inputImage.length : 0;
        const fallbackLen =
          typeof body.fallbackInputImage === 'string' ? body.fallbackInputImage.length : 0;
        const includeFallback =
          mode === 'animate' &&
          typeof body.fallbackInputImage === 'string' &&
          body.fallbackInputImage.length > 0 &&
          primaryLen + fallbackLen <= QUEUE_MSG_BUDGET_B64;
        if (
          mode === 'animate' &&
          typeof body.fallbackInputImage === 'string' &&
          body.fallbackInputImage.length > 0 &&
          !includeFallback
        ) {
          console.warn(
            '[enqueue] fallbackInputImage omitted: total b64 would exceed queue budget',
            JSON.stringify({ jobId, primaryLen, fallbackLen, budget: QUEUE_MSG_BUDGET_B64 })
          );
        }

        // Dev-only fault for ruling G's test: the enqueue fails after the debit.
        if ((await devFault())?.split(',').includes('enqueue_throw')) {
          throw new Error('dev fault: enqueue');
        }

        // Dev only (spec 10.3): hold the request before its queue send.
        await devDelay('delay_before_send');

        await enqueueJob(env.RD_QUEUE, {
          jobId,
          userId,
          idempotencyKey,
          tokenCost,
          mode,
          // G2 (AUDIT g2 r1 M2): a spec'd Create carries its provider body as
          // createBody, so a consumer that does not know specs cannot run it
          // bare: it finds no body, the message dead-letters and is refunded.
          ...(createSpec ? { createBody: rdBody, promptSpec: createSpec } : { body: rdBody }),
          enqueuedAt: now,
          ...(includeFallback ? { fallbackInputImage: body.fallbackInputImage } : {}),
        });

        // Dev only (G5's abort test): hold the request after its queue send,
        // before its answer. Outside dev it returns at once and reads nothing.
        // It never throws; the catch on it also keeps a sent job from ever
        // reaching the refund below.
        await devDelay('delay_after_send').catch(() => {});

        outcome = 'enqueued (202)';
        return new Response(
          JSON.stringify({ jobId }),
          { status: 202, headers: { 'content-type': 'application/json' } }
        );
      } catch {
        // Dev only (G5's abort test): hold the request inside its error path,
        // before the refund. Outside dev it returns at once and reads nothing;
        // it never throws, and the catch on it keeps the refund reachable.
        await devDelay('delay_in_refund').catch(() => {});
        // Compensating refund. Same idempotency seed as the SSE path so a
        // retry that lands in this branch (or in SSE) dedupes correctly via
        // tokenBalance's token_idempotency:* check. Not gated by the money
        // pause: it undoes this request's own debit.
        const refundKey = `refund:${requestId}`;
        const refund = await creditTokens(userId, tokenCost, 'generation_failed_refund', refundKey, txCtx);
        // Ruling G, as amended by n1-ledger-02.md 002 B and C: claim no refund
        // that was not confirmed. The record carries the debt with its evidence
        // (24 h) so the consumer's sweep settles it once stores recover; the
        // alarm row puts it on the morning digest as the fallback.
        const refundOwed = refund.success
          ? undefined
          : {
              tokenCost,
              reason: 'refund_credit_failed',
              requestId,
              idempotencyKey: refundKey,
              balanceWritten: refund.balanceWritten === true,
            };

        // Best-effort: write the job record as a terminal error, shaped like
        // the consumer's error records, so the status route serves it and a
        // resumed poll ends with the refund message instead of polling
        // "pending" until it abandons. Inner try/catch: must never mask the
        // refund return path above.
        {
          try {
            const env = process.env as Record<string, unknown>;
            const kv = env.SPRITEBREW_KV as {
              put: (k: string, v: string, opts?: unknown) => Promise<void>;
            } | undefined;
            if (kv && typeof kv.put === 'function') {
              const failedAt = Date.now();
              await putJobState(kv, jobId, {
                status: 'error',
                userId,
                mode,
                enqueuedAt: enqueuedAt ?? failedAt,
                failedAt,
                error: 'Could not start your generation.',
                errorCode: 'submission_failed',
                attempts: 0,
                refunded: refund.success,
                ...(refundOwed ? { refundOwed } : {}),
              }, refundOwed ? DEBT_TTL_S : undefined);
            }
          } catch { /* best-effort cleanup */ }
        }

        if (refundOwed) {
          const alarmed = await recordUnrefundedAlarm({
            userId,
            jobId,
            tokenCost,
            reason: 'refund_credit_failed',
            requestId,
            idempotencyKey: refundKey,
            balanceWritten: refundOwed.balanceWritten,
          });
          if (!alarmed) {
            // The record of last resort. No email, no token.
            console.error(JSON.stringify({
              source: 'generate',
              event: 'unrefunded_alarm_not_written',
              jobId,
              userId,
              tokenCost,
              requestId,
              balanceWritten: refundOwed.balanceWritten,
            }));
          }
        }

        outcome = refundOwed ? 'refund_owed (503)' : 'refunded (503)';
        return new Response(
          JSON.stringify({
            success: false,
            error: 'submission_failed',
            // balanceWritten: the refund's balance write landed before the
            // failure, so the tokens are back even though it is unconfirmed.
            message: refund.success || refund.balanceWritten === true
              ? 'Could not start your generation. Your tokens were refunded. Please try again.'
              : 'Could not start your generation. We could not confirm your refund yet; your tokens will be returned. Please try again later.',
          }),
          { status: 503, headers: { 'content-type': 'application/json' } }
        );
      }
    }
    // === END QUEUE-KICKOFF GATE ===

    // Open SSE stream
    const { readable, writable } = new TransformStream<Uint8Array>();
    const writer = writable.getWriter();

    (async () => {
      const heartbeat = startHeartbeat(writer);
      try {
        await writer.write(sseEvent({ type: 'status', message: 'Starting generation...' }));
        const result = mode === 'animate' ? await runAnimate(body) : await runCreate(body);
        await writer.write(sseEvent({ type: 'result', data: result }));
      } catch (err) {
        // RD API failure: refund the tokens
        const refundKey = `refund:${requestId}`;
        await creditTokens(userId, tokenCost, 'generation_failed_refund', refundKey, txCtx);
        const message = err instanceof Error ? err.message : 'Unknown error';
        await writer.write(sseEvent({ type: 'error', message })).catch(() => {});
      } finally {
        clearInterval(heartbeat);
        await writer.write(sseDone()).catch(() => {});
        await writer.close().catch(() => {});
      }
    })();

    return new Response(readable, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      },
    });

  } finally {
    await admission.complete(outcome);
  }
}

// ── Validation ──

function validateAnimateBody(body: GenerateBody): string | null {
  if (!body.inputImage) return 'An input image is required for animation. Please upload a character first.';
  if (!body.action || !VALID_ACTIONS.includes(body.action))
    return `Invalid action. Must be one of: ${VALID_ACTIONS.join(', ')}`;
  const w = body.width ?? 64;
  const h = body.height ?? 64;
  if (w !== h) return `Animation requires square dimensions. Got ${w}x${h}.`;

  // Validate against the action's prompt style resolution mode
  const promptStyle = ACTION_STYLE_MAP[body.action] ?? FALLBACK_STYLE;
  const mode = getResolutionMode(promptStyle);
  if (mode) {
    if (mode.kind === 'locked') {
      if (w !== mode.size) {
        return `This style is locked at ${mode.size}x${mode.size}. Got ${w}x${h}.`;
      }
    } else {
      if (w < mode.min || w > mode.max) {
        return `Resolution must be between ${mode.min} and ${mode.max} for this style. Got ${w}.`;
      }
      if (mode.kind === 'variable_special' && !mode.presets.includes(w)) {
        return `Resolution must be one of: ${mode.presets.join(', ')}. Got ${w}.`;
      }
    }
  }
  return null;
}

// ── Runners ──

async function callRD(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  const rdToken = process.env.RETRO_DIFFUSION_API_KEY;
  if (!rdToken) throw new Error('Retro Diffusion API key not configured — contact the administrator.');

  const res = await fetch(RD_API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-RD-Token': rdToken },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => 'Unknown');
    throw new Error(`Retro Diffusion error (${res.status}): ${errBody.slice(0, 300)}`);
  }

  const data = await res.json();
  if (!data.base64_images?.length) {
    throw new Error('Generation completed but no image was returned.');
  }

  return {
    success: true,
    imageUrl: `data:image/png;base64,${data.base64_images[0]}`,
    prediction: {
      status: 'succeeded',
      cost: data.balance_cost,
      remaining_balance: data.remaining_balance,
    },
  };
}

/** Create New — text-to-sprite via RD direct API. */
async function runCreate(body: GenerateBody): Promise<Record<string, unknown>> {
  const promptStyle = body.promptStyle ?? body.style;
  const isAnimation = promptStyle?.startsWith('animation__');

  const payload: Record<string, unknown> = {
    prompt: body.prompt!.trim(),
    prompt_style: promptStyle,
    width: body.width,
    height: body.height,
    num_images: 1,
  };

  if (body.removeBg) payload.remove_bg = true;
  if (isAnimation) payload.return_spritesheet = true;

  // Forward reference images only when present — keeps non-reference calls
  // unchanged on the RD side.
  if (body.referenceImages && body.referenceImages.length > 0) {
    payload[RD_REFERENCE_IMAGES_PARAM] = body.referenceImages;
  }

  return callRD(payload);
}

/** Animate My Character — advanced animation via RD direct API. */
async function runAnimate(body: GenerateBody): Promise<Record<string, unknown>> {
  const { inputImage, action, framesDuration, motionPrompt } = body;
  const duration = framesDuration && VALID_FRAME_DURATIONS.includes(framesDuration) ? framesDuration : 4;
  const rawBase64 = inputImage!.replace(/^data:image\/[a-z]+;base64,/, '');
  const animSize = body.width ?? 64;

  const prefix = ACTION_PROMPT_PREFIX[action!] ?? '';
  const userMotion = motionPrompt?.trim() ?? '';
  const prompt = action === 'custom_action'
    ? (userMotion || 'smooth animation')
    : [prefix, userMotion].filter(Boolean).join(', ');

  const promptStyle = ACTION_STYLE_MAP[action!] ?? FALLBACK_STYLE;

  const payload: Record<string, unknown> = {
    prompt, width: animSize, height: animSize, num_images: 1,
    prompt_style: promptStyle, frames_duration: duration,
    return_spritesheet: true, input_image: rawBase64,
  };

  // Fix a: RD honors remove_bg: true on rd_advanced_animation__* + the
  // animation__any_animation fallback, returning genuine hard 1-bit alpha
  // — no client-side keyer halo. Mirrors runCreate's gating at ~line 604.
  // Both the initial call and the fallback branch below inherit this because
  // remove_bg lives on the shared payload object.
  if (body.removeBg) payload.remove_bg = true;

  try {
    return await callRD(payload);
  } catch {
    // Fallback to animation__any_animation if advanced style fails.
    // The last-resort retry sheds untested parameters so a toggle-ON user
    // degrades to today's opaque-plus-banner behavior rather than a hard
    // double-charged failure — the July 7 RD confirmation covered
    // rd_advanced_animation__* only, so we don't know that remove_bg is
    // honored on animation__any_animation. Same rationale as dropping
    // frames_duration: the fallback style has a different pipeline that may
    // 400 on parameters the primary path accepts.
    if (promptStyle !== FALLBACK_STYLE) {
      payload.prompt_style = FALLBACK_STYLE;
      delete payload.frames_duration;
      delete payload.remove_bg;
      return callRD(payload);
    }
    throw new Error('Animation generation failed.');
  }
}
