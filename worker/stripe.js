// Stripe, called with fetch. One product: Trappekalkulator Pro, the drawings for one stair, paid once per stair.
// The Stripe account has other products too, so everything of ours carries metadata product = PRODUCT, and nothing
// without that mark is acted on.
import { hmacHex, sameSecret, sha256Hex } from './util.js';

export const PRODUCT = 'trappekalkulator-pro';

/** True when the Worker holds Stripe's live key. With a test key no money moves, and what is bought that way counts only in test mode. */
export const liveMode = (env) => /^(sk|rk)_live_/.test(env.STRIPE_SECRET_KEY ?? '');

export class StripeError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function call(env, method, path, form, idempotencyKey) {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(form ?? {})) if (v != null) body.append(k, v);
  const get = method === 'GET';
  const base = env.STRIPE_API || 'https://api.stripe.com';
  const res = await fetch(`${base}/v1${path}${get && form ? `?${body}` : ''}`, {
    method,
    redirect: 'manual',
    headers: {
      authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      ...(get ? {} : { 'content-type': 'application/x-www-form-urlencoded' }),
      ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
    },
    body: get ? undefined : body.toString(),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new StripeError(res.status, data?.error?.message ?? 'stripe');
  return data;
}

/** The price is found by its lookup key, so a new price at Stripe needs no deploy. Its tax rate is noted on it. */
async function price(env) {
  const r = await call(env, 'GET', '/prices', { 'lookup_keys[]': env.STRIPE_PRICE_LOOKUP, active: 'true', limit: '1' });
  const p = r.data?.[0];
  if (!p) throw new StripeError(500, 'no price');
  return { id: p.id, taxRate: p.metadata?.tax_rate || null };
}

/** A Checkout page for the drawings of one draft. User and draft ride along, so the webhook knows what was bought. */
export async function checkout(env, userId, draft, site, returnTo, now) {
  const p = await price(env);
  const join = returnTo.includes('?') ? '&' : '?';
  // A double click within ten minutes gets the same session instead of two.
  const key = await sha256Hex(`trappekalkulator-checkout:${userId}:${draft.id}:${p.id}:${site}${returnTo}:${Math.floor(now / 600_000)}`);
  const r = await call(
    env,
    'POST',
    '/checkout/sessions',
    {
      mode: 'payment',
      'line_items[0][price]': p.id,
      'line_items[0][quantity]': '1',
      'line_items[0][tax_rates][0]': p.taxRate,
      allow_promotion_codes: 'true',
      client_reference_id: userId,
      'metadata[user_id]': userId,
      'metadata[draft_id]': draft.id,
      'metadata[product]': PRODUCT,
      'payment_intent_data[metadata][user_id]': userId,
      'payment_intent_data[metadata][product]': PRODUCT,
      locale: 'auto',
      success_url: `${site}${returnTo}${join}pro=ok&session={CHECKOUT_SESSION_ID}`,
      cancel_url: `${site}${returnTo}${join}pro=avbrutt`,
      'custom_text[submit][message]': `Selger: Rait, org.nr. 987 174 072 MVA. Pris inkl. mva. Gjelder én trapp. Leveres digitalt med en gang. 14 dagers angrerett. Vilkår: ${site.replace(/^https?:\/\//, '')}/vilkar`,
    },
    key,
  );
  return r.url;
}

/** What Stripe says about a Checkout session, reduced to what we act on. */
export async function session(env, id) {
  const s = await call(env, 'GET', `/checkout/sessions/${id}`);
  return {
    id: s.id,
    ours: s.metadata?.product === PRODUCT,
    userId: s.metadata?.user_id ?? null,
    draftId: s.metadata?.draft_id ?? null,
    paid: s.payment_status === 'paid',
    paymentIntent: typeof s.payment_intent === 'string' ? s.payment_intent : (s.payment_intent?.id ?? null),
    amount: s.amount_total ?? null,
    currency: s.currency ?? null,
    live: s.livemode === true,
  };
}

const TOLERANCE_S = 300;

/** Checks the Stripe-Signature header (HMAC-SHA256 over "t.body", not older than five minutes) and returns the event. */
export async function readEvent(body, header, secret, now) {
  if (!header || !secret) return null;
  let t = '';
  const given = [];
  for (const part of header.split(',')) {
    const [k, v] = part.split('=');
    if (k?.trim() === 't') t = v ?? '';
    if (k?.trim() === 'v1' && v) given.push(v);
  }
  if (!/^\d+$/.test(t) || Math.abs(now / 1000 - Number(t)) > TOLERANCE_S) return null;
  const expected = await hmacHex(secret, `${t}.${body}`);
  // Every candidate is compared, so the number of them does not show which one matched.
  let ok = false;
  for (const g of given) if (sameSecret(g, expected)) ok = true;
  if (!ok) return null;
  try {
    const e = JSON.parse(body);
    if (typeof e.id !== 'string' || typeof e.type !== 'string' || !e.data || typeof e.data.object !== 'object' || !e.data.object) return null;
    return { id: e.id, type: e.type, object: e.data.object };
  } catch {
    return null;
  }
}
