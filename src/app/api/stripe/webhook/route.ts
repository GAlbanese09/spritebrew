export const runtime = 'edge';

import Stripe from 'stripe';
import { stripe } from '@/lib/stripe';
import { creditTokens, getTokenBalance, setUserPaid } from '@/lib/tokenBalance';
import { debitTokensForRefund } from '@/lib/tokenDebit';
import { setAccountStatus } from '@/lib/accountLock';
import { recordEvidenceSnapshot, loadConsentSnapshot } from '@/lib/disputeEvidence';
import { admitMoney } from '@/lib/moneyAdmission';
import { registerPipeline } from '@/lib/continuation';
import { devDelay } from '@/lib/moneyPause';
import { recordStripeRefusal } from '@/lib/stripeHeld';

// ── KV binding ──

interface KV {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

function getKV(): KV | null {
  const kv = (process.env as Record<string, unknown>).SPRITEBREW_KV;
  if (kv && typeof (kv as KV).put === 'function') return kv as KV;
  return null;
}

// ── Purchase record for linking charges to users/tokens ──

interface PurchaseRecord {
  userId: string;
  tokens: number;
  packId: string;
  sessionId: string;
  chargeId: string;
  amount: number; // cents
  createdAt: string;
}

// ── POST /api/stripe/webhook ──

// The whole request, registered with waitUntil and still awaited (wait-until 001).
export function POST(request: Request): Promise<Response> {
  return registerPipeline('stripe_webhook', () => handlePost(request));
}

async function handlePost(request: Request) {
  // Read raw body FIRST — before any JSON parsing
  const body = await request.text();
  const sig = request.headers.get('stripe-signature');

  if (!sig) {
    return Response.json({ error: 'Missing stripe-signature header.' }, { status: 400 });
  }

  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(
      body,
      sig,
      process.env.STRIPE_WEBHOOK_SECRET!,
      undefined,
      Stripe.createSubtleCryptoProvider()
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown';
    console.error('[Stripe Webhook] Signature verification failed:', msg);
    return Response.json({ error: `Webhook signature verification failed: ${msg}` }, { status: 400 });
  }

  const kv = getKV();
  const eventKey = `webhook:stripe:${event.id}`;

  // S0's admission record replaces the pause read (n1-release-2-spec.md 6.2,
  // R5-1): admitted only while money is open, completed in the finally after
  // the mark. A checkout names its user in its metadata; a refund or dispute
  // learns its user later, from the purchase mapping, so its record has none.
  const checkoutUserId = event.type === 'checkout.session.completed'
    ? ((event.data.object as Stripe.Checkout.Session).metadata?.userId ?? null)
    : null;
  const admission = await admitMoney({
    route: 'stripe_webhook',
    kind: 'event',
    subject: event.id,
    userId: checkoutUserId,
    ids: { event_id: event.id, event_type: event.type },
  });
  let outcome = 'exception';
  try {
    // Money paused (n1-ledger 005 section 4): answer 503 without marking the
    // event, so Stripe retries it after the pause. Before the 503, the
    // refusal row records the event with release 1's two keys (spec 4.13).
    if (!admission.admitted) {
      const r1Keys = await recordStripeRefusal({
        kv,
        eventId: event.id,
        eventType: event.type,
        eventCreatedS: event.created,
      });
      outcome = `paused (r1_keys ${r1Keys})`;
      return Response.json({ error: 'Money writes are paused. Retry later.' }, { status: 503 });
    }

    // Idempotency check
    if (kv) {
      try {
        const existing = await kv.get(eventKey);
        if (existing) {
          outcome = 'deduplicated';
          return Response.json({ received: true, deduplicated: true });
        }
      } catch {
        // KV check failed: continue processing
      }
    }

    // A handler that throws leaves the event unmarked and answers 500, so
    // Stripe retries it; creditTokens keyed on event.id credits once.
    let checkout: CheckoutResult | undefined;
    try {
      // ── checkout.session.completed ──
      if (event.type === 'checkout.session.completed') {
        checkout = await handleCheckoutCompleted(event, kv);
      }

      // ── charge.refunded ──
      if (event.type === 'charge.refunded') {
        await handleChargeRefunded(event, kv);
      }

      // ── charge.dispute.created ──
      if (event.type === 'charge.dispute.created') {
        await handleDisputeCreated(event, kv);
      }
    } catch (err) {
      console.error('[Stripe Webhook] Handler failed, event left unmarked:', event.type, err instanceof Error ? err.message : err);
      outcome = 'handler_failed (500, unmarked)';
      return Response.json({ error: 'Webhook handler failed.' }, { status: 500 });
    }

    // Mark event as processed
    if (kv) {
      try {
        await kv.put(eventKey, '1', { expirationTtl: 604800 }); // 7 days
      } catch { /* best effort */ }
    }

    // A Checkout that is not paid is still marked: it is not an error, and a
    // retry would not change it (paid-only 001).
    outcome = checkout === 'not_paid' ? 'processed (not paid, no credit)' : 'processed';
    return Response.json({ received: true });
  } finally {
    await admission.complete(outcome);
  }
}

// ── checkout.session.completed ──

/** What the Checkout handler did: credited, refused as not paid, or skipped
 *  for bad metadata (logged, as before). Only 'not_paid' changes POST's outcome. */
type CheckoutResult = 'credited' | 'not_paid' | 'skipped';

async function handleCheckoutCompleted(event: Stripe.Event, kv: KV | null): Promise<CheckoutResult> {
  const session = event.data.object as Stripe.Checkout.Session;

  // paid-only 001: credit only a paid Checkout. Card, Link, Cash App and Alipay
  // arrive 'paid'; a delayed method (ACH, SEPA, bank transfer) arrives 'unpaid'
  // and settles later, so crediting it here would credit before the money
  // lands. Anything but 'paid', a missing status included, credits nothing,
  // sets no flag and stores no record. A delayed method's credit would go in a
  // checkout.session.async_payment_succeeded handler, which does not exist yet,
  // so no delayed method may be turned on until it does.
  if (session.payment_status !== 'paid') {
    console.log(`[Stripe Webhook] Checkout not paid; no credit (status: ${session.payment_status ?? 'missing'}, session: ${session.id})`);
    return 'not_paid';
  }

  const userId = session.metadata?.userId;
  const packId = session.metadata?.packId;
  const tokensStr = session.metadata?.tokens;

  if (!userId || !packId || !tokensStr) {
    console.error('[Stripe Webhook] Missing metadata:', { userId, packId, tokensStr });
    return 'skipped';
  }

  const tokens = parseInt(tokensStr, 10);
  if (isNaN(tokens) || tokens <= 0) {
    console.error('[Stripe Webhook] Invalid token amount:', tokensStr);
    return 'skipped';
  }

  // Dev only (spec 10.3): hold the delivery before its credit.
  await devDelay('delay_before_credit');

  // No catch here: a failed credit must reach POST, which answers 500
  // unmarked so Stripe retries (n1-ledger 005 section 4, ruling F).
  const credit = await creditTokens(userId, tokens, `token_pack_purchase:${packId}`, event.id);
  if (!credit.success) {
    throw new Error(`credit failed for pack ${packId}`);
  }
  console.log(`[Stripe Webhook] Credited ${tokens} tokens to ${userId} (pack: ${packId})`);
  // Mark user as paid: bypasses free-tier lifetime caps from this point on.
  await setUserPaid(userId);

  // Store purchase record for refund/dispute lookups
  if (kv && session.payment_intent) {
    const piId = typeof session.payment_intent === 'string'
      ? session.payment_intent
      : session.payment_intent.id;

    try {
      // Retrieve the PaymentIntent to get the charge ID
      const pi = await stripe.paymentIntents.retrieve(piId);
      const chargeId = typeof pi.latest_charge === 'string'
        ? pi.latest_charge
        : pi.latest_charge?.id ?? '';

      if (chargeId) {
        const purchaseRecord: PurchaseRecord = {
          userId,
          tokens,
          packId,
          sessionId: session.id,
          chargeId,
          amount: session.amount_total ?? 0,
          createdAt: new Date().toISOString(),
        };
        // Store by charge ID for refund/dispute lookups (no TTL — permanent)
        await kv.put(`purchase:${chargeId}`, JSON.stringify(purchaseRecord));
      }
    } catch (err) {
      console.error('[Stripe Webhook] Failed to store purchase record:', err);
    }
  }
  return 'credited';
}

// ── charge.refunded ──

async function handleChargeRefunded(event: Stripe.Event, kv: KV | null): Promise<void> {
  const charge = event.data.object as Stripe.Charge;

  if (!kv) {
    console.error('[Stripe Webhook] KV unavailable for refund processing');
    return;
  }

  // Look up original purchase
  const purchaseRaw = await kv.get(`purchase:${charge.id}`);
  if (!purchaseRaw) {
    console.warn(`[Stripe Webhook] No purchase record for charge ${charge.id} — not our charge`);
    return;
  }

  const purchase = JSON.parse(purchaseRaw) as PurchaseRecord;
  const userId = purchase.userId;

  // Velocity checks (informational, not blocking)
  const refundCountRaw = await kv.get(`refund_count:${userId}`);
  const refundCount = refundCountRaw ? parseInt(refundCountRaw, 10) : 0;

  if (refundCount >= 2) {
    console.warn(`[Stripe Webhook] LIFETIME REFUND CAP EXCEEDED for user ${userId}; refund is still being applied because Stripe already approved it, but flag for review`);
  }

  const lastRefundRaw = await kv.get(`last_refund_at:${userId}`);
  if (lastRefundRaw) {
    const lastRefundAt = new Date(lastRefundRaw).getTime();
    const cooldownMs = 180 * 24 * 60 * 60 * 1000; // 180 days
    if (Date.now() - lastRefundAt < cooldownMs) {
      console.warn(`[Stripe Webhook] REFUND COOLDOWN VIOLATED for user ${userId}; flag for review`);
    }
  }

  // Compute refund ratio and tokens to debit
  const refundRatio = charge.amount_refunded / charge.amount;
  const tokensToDebit = Math.ceil(purchase.tokens * refundRatio);

  // Debit tokens (may go negative)
  const newBalance = await debitTokensForRefund(userId, tokensToDebit, 'refund_debit', {
    stripe_charge_id: charge.id,
    stripe_event_id: event.id,
    refund_amount: charge.amount_refunded,
    refund_ratio: refundRatio,
  });

  console.log(`[Stripe Webhook] Debited ${tokensToDebit} tokens from ${userId} (refund). New balance: ${newBalance}`);

  // Lock account if balance went negative
  if (newBalance < 0) {
    await setAccountStatus(userId, 'refund_locked', {
      reason: 'negative_balance_after_refund',
      stripe_charge_id: charge.id,
    });
    console.warn(`[Stripe Webhook] Account ${userId} locked — negative balance ${newBalance} after refund`);
  }

  // Update refund tracking
  try {
    await kv.put(`refund_count:${userId}`, String(refundCount + 1));
    await kv.put(`last_refund_at:${userId}`, new Date().toISOString());
  } catch { /* best effort */ }

  // Record evidence snapshot
  try {
    const consentSnapshot = purchase.sessionId
      ? await loadConsentSnapshot(purchase.sessionId)
      : null;

    await recordEvidenceSnapshot('refund', charge.id, {
      userId,
      eventType: 'charge.refunded',
      stripeEventId: event.id,
      consentSnapshot,
      currentBalance: newBalance,
      refundCount: refundCount + 1,
      tokensDebited: tokensToDebit,
      refundRatio,
      rawStripeEvent: { id: event.id, type: event.type, created: event.created },
    });
  } catch { /* best effort */ }

  // Populate Stripe Radar lists (best-effort, lists may not exist yet)
  try {
    const email = charge.billing_details?.email;
    const cardFingerprint = (charge.payment_method_details?.card as { fingerprint?: string } | undefined)?.fingerprint;
    const ip = charge.metadata?.consent_ip;

    if (email) {
      await stripe.radar.valueListItems.create({ value_list: 'refunded_emails', value: email }).catch(() => {});
    }
    if (cardFingerprint) {
      await stripe.radar.valueListItems.create({ value_list: 'refunded_cards', value: cardFingerprint }).catch(() => {});
    }
    if (ip && ip !== 'unknown') {
      await stripe.radar.valueListItems.create({ value_list: 'refunded_ips', value: ip }).catch(() => {});
    }
  } catch {
    console.warn('[Stripe Webhook] Radar list update failed (lists may not exist yet)');
  }
}

// ── charge.dispute.created ──

async function handleDisputeCreated(event: Stripe.Event, kv: KV | null): Promise<void> {
  const dispute = event.data.object as Stripe.Dispute;
  const chargeId = typeof dispute.charge === 'string' ? dispute.charge : dispute.charge?.id ?? '';

  if (!kv) {
    console.error('[Stripe Webhook] KV unavailable for dispute processing');
    return;
  }

  // Look up original purchase
  const purchaseRaw = chargeId ? await kv.get(`purchase:${chargeId}`) : null;
  if (!purchaseRaw) {
    console.warn(`[Stripe Webhook] No purchase record for charge ${chargeId} — not our charge`);
    return;
  }

  const purchase = JSON.parse(purchaseRaw) as PurchaseRecord;
  const userId = purchase.userId;

  // Debit 100% of tokens (regardless of dispute amount — adversarial signal)
  const newBalance = await debitTokensForRefund(userId, purchase.tokens, 'dispute_debit', {
    stripe_charge_id: chargeId,
    stripe_dispute_id: dispute.id,
    stripe_event_id: event.id,
  });

  console.warn(`[DISPUTE_ALERT] User ${userId} filed chargeback on charge ${chargeId}. Debited ${purchase.tokens} tokens. Balance: ${newBalance}`);

  // Permanent account lock
  await setAccountStatus(userId, 'disputed', {
    reason: 'chargeback_filed',
    stripe_charge_id: chargeId,
    stripe_dispute_id: dispute.id,
  });

  // Permanent dispute record (no TTL)
  try {
    await kv.put(`disputed:${userId}`, JSON.stringify({
      charge_id: chargeId,
      dispute_id: dispute.id,
      filed_at: new Date().toISOString(),
    }));
  } catch { /* best effort */ }

  // Get refund count for evidence
  const refundCountRaw = await kv.get(`refund_count:${userId}`);
  const refundCount = refundCountRaw ? parseInt(refundCountRaw, 10) : 0;

  // Record evidence snapshot
  try {
    const consentSnapshot = purchase.sessionId
      ? await loadConsentSnapshot(purchase.sessionId)
      : null;

    await recordEvidenceSnapshot('dispute', chargeId, {
      userId,
      eventType: 'charge.dispute.created',
      stripeEventId: event.id,
      stripeDisputeId: dispute.id,
      consentSnapshot,
      currentBalance: newBalance,
      refundCount,
      tokensDebited: purchase.tokens,
      disputeAmount: dispute.amount,
      disputeReason: dispute.reason,
      rawStripeEvent: { id: event.id, type: event.type, created: event.created },
    });
  } catch { /* best effort */ }

  // Populate Stripe Radar lists (best-effort)
  try {
    // Retrieve charge for billing details
    const charge = await stripe.charges.retrieve(chargeId);
    const email = charge.billing_details?.email;
    const cardFingerprint = (charge.payment_method_details?.card as { fingerprint?: string } | undefined)?.fingerprint;
    const ip = charge.metadata?.consent_ip;

    if (email) {
      await stripe.radar.valueListItems.create({ value_list: 'refunded_emails', value: email }).catch(() => {});
      await stripe.radar.valueListItems.create({ value_list: 'disputed_accounts', value: email }).catch(() => {});
    }
    if (cardFingerprint) {
      await stripe.radar.valueListItems.create({ value_list: 'refunded_cards', value: cardFingerprint }).catch(() => {});
    }
    if (ip && ip !== 'unknown') {
      await stripe.radar.valueListItems.create({ value_list: 'refunded_ips', value: ip }).catch(() => {});
    }
  } catch {
    console.warn('[Stripe Webhook] Radar list update failed (lists may not exist yet)');
  }
}
