// The account side of the calculator: login with Trygwe, saved drafts and (in stripe.js) the Pro purchase.
// The calculator itself is static files and needs none of this; an ordinary visitor never reaches the Worker's code.
import { sanitize } from '../src/core/urlstate.js';
import { finishLogin, LOGIN_TTL_MS, openLogin, readPurge, sealLogin, startLogin } from './oidc.js';
import { checkout, liveMode, PRODUCT, readEvent, session as stripeSession, StripeError } from './stripe.js';
import { HttpError, hmac, isLocalhost, json, readCookie, readJson, sameSecret, setCookie } from './util.js';

export { Store } from './store.js';

const SESSION_COOKIE = 'tk_session';
const LOGIN_COOKIE = 'tk_login';
// Not a secret and not trusted by the server: it only tells the page that asking /api/me is worth a request.
const HINT_COOKIE = 'tk_in';
const SESSION_S = 30 * 24 * 3600;

// Kept in the EU, like the other databases of the owner's services. (Local workerd has no jurisdictions.)
const store = (env) => {
  const ns = env.STORE_JURISDICTION === 'eu' ? env.STORE.jurisdiction('eu') : env.STORE;
  return ns.get(ns.idFromName('main'));
};

const devMode = (env, url) => env.DEV_LOGIN === '1' && isLocalhost(url);

function sessionSecret(env, url) {
  if (env.SESSION_SECRET) return env.SESSION_SECRET;
  // Only a local test run may go without a real secret.
  if (devMode(env, url)) return 'dev-only-session-secret';
  throw new Error('SESSION_SECRET is not set');
}

function oidcConfig(env, url) {
  if (!env.OIDC_CLIENT_SECRET || !env.OIDC_ISSUER || !env.OIDC_CLIENT_ID) return null;
  return { issuer: env.OIDC_ISSUER, clientId: env.OIDC_CLIENT_ID, clientSecret: env.OIDC_CLIENT_SECRET, redirectUri: `${url.origin}/auth/callback` };
}

// --- Session: who is logged in, as a signed cookie ----------------------------------------------------------------

async function sessionCookies(env, url, sub, now) {
  const exp = Math.floor(now / 1000) + SESSION_S;
  const body = `v1.${sub}.${exp}`;
  const secure = url.protocol === 'https:';
  return [
    setCookie(SESSION_COOKIE, `${body}.${await hmac(sessionSecret(env, url), body)}`, { maxAge: SESSION_S, secure }),
    setCookie(HINT_COOKIE, '1', { maxAge: SESSION_S, secure, httpOnly: false }),
  ];
}

function clearSession(url) {
  const secure = url.protocol === 'https:';
  return [setCookie(SESSION_COOKIE, '', { maxAge: 0, secure }), setCookie(HINT_COOKIE, '', { maxAge: 0, secure, httpOnly: false })];
}

async function readSession(request, env, url, now) {
  const raw = readCookie(request, SESSION_COOKIE);
  if (!raw) return null;
  const i = raw.lastIndexOf('.');
  if (i < 0) return null;
  const body = raw.slice(0, i);
  const parts = body.split('.');
  // The subject may contain dots: v1 . <sub…> . exp
  if (parts.length < 3 || parts[0] !== 'v1') return null;
  const exp = Number(parts[parts.length - 1]);
  if (!Number.isFinite(exp) || exp < now / 1000) return null;
  if (!sameSecret(raw.slice(i + 1), await hmac(sessionSecret(env, url), body))) return null;
  return parts.slice(1, -1).join('.');
}

/** The account behind the request, or null. An account deleted at Trygwe is gone here too, cookie or not. */
async function currentUser(request, env, url, now) {
  const sub = await readSession(request, env, url, now);
  return sub ? store(env).userBySub(sub) : null;
}

async function requireUser(request, env, url, now) {
  const user = await currentUser(request, env, url, now);
  if (!user) throw new HttpError(401, 'not_logged_in');
  return user;
}

/** Only local paths are accepted as a place to return to after login. */
function safeReturn(v) {
  return v && v.length < 600 && /^\/(?!\/)[A-Za-z0-9/_\-.?=&%]*$/.test(v) && !v.startsWith('/auth/') && !v.startsWith('/api/') ? v : '/';
}

function redirect(location, cookies = []) {
  const h = new Headers({ location, 'cache-control': 'no-store' });
  for (const c of cookies) h.append('set-cookie', c);
  return new Response(null, { status: 302, headers: h });
}

// --- /auth --------------------------------------------------------------------------------------------------------

async function login(request, env, url, now) {
  const returnTo = safeReturn(url.searchParams.get('til'));
  if (await currentUser(request, env, url, now)) return redirect(returnTo);
  const cfg = oidcConfig(env, url);
  if (!cfg) return new Response('Innlogging er ikke satt opp.', { status: 503 });
  const { url: location, login } = await startLogin(cfg, returnTo, now);
  const cookie = setCookie(LOGIN_COOKIE, await sealLogin(login, sessionSecret(env, url)), { maxAge: LOGIN_TTL_MS / 1000, secure: url.protocol === 'https:', path: '/auth' });
  return redirect(location, [cookie]);
}

async function callback(request, env, url, now) {
  const clear = setCookie(LOGIN_COOKIE, '', { maxAge: 0, secure: url.protocol === 'https:', path: '/auth' });
  const back = (why, to = '/') => redirect(`${to}${to.includes('?') ? '&' : '?'}innlogging=${why}`, [clear]);
  const cfg = oidcConfig(env, url);
  if (!cfg) return new Response('Innlogging er ikke satt opp.', { status: 503 });
  const state = await openLogin(readCookie(request, LOGIN_COOKIE), sessionSecret(env, url), now);
  if (!state) return back('utlopt');
  const q = url.searchParams;
  if (q.get('error')) return back('avbrutt', state.returnTo);
  if (q.get('state') !== state.state) return back('feil');
  // RFC 9207: the answer names who it is from.
  if (q.get('iss') && q.get('iss') !== cfg.issuer) return back('feil');
  const code = q.get('code');
  if (!code) return back('feil');
  try {
    const sub = await finishLogin(cfg, code, state, now);
    await store(env).ensureUser(sub, now);
    return redirect(state.returnTo, [...(await sessionCookies(env, url, sub, now)), clear]);
  } catch (e) {
    console.error('login failed', e instanceof Error ? e.message : e);
    return back('feil', state.returnTo);
  }
}

// Deletion events from Trygwe (RFC 8935): when an account is gone there, everything about that person goes here too.
async function purgeEvent(request, env, url, now) {
  const cfg = oidcConfig(env, url);
  if (!cfg) return new Response(null, { status: 503 });
  const text = await request.text();
  if (text.length > 20_000) return json({ err: 'invalid_request' }, 400);
  try {
    const event = await readPurge(text, cfg, now);
    if (event) await store(env).purge(event.sub, event.jti, now);
    return new Response(null, { status: 202 });
  } catch (e) {
    console.error('purge event refused', e instanceof Error ? e.message : e);
    return json({ err: 'invalid_request' }, 400);
  }
}

// Test login without Trygwe. Exists only when DEV_LOGIN=1 AND the address is localhost.
async function devLogin(env, url, now) {
  if (!devMode(env, url)) return new Response('Not found', { status: 404 });
  const sub = url.searchParams.get('sub') ?? '';
  if (!/^[A-Za-z0-9_-]{3,60}$/.test(sub)) return new Response('bad sub', { status: 400 });
  const user = await store(env).ensureUser(sub, now);
  if (url.searchParams.has('pro')) await store(env).devSetPro(user.id, url.searchParams.get('pro') === '1', now);
  return redirect(safeReturn(url.searchParams.get('til')), await sessionCookies(env, url, sub, now));
}

// --- /stripe ------------------------------------------------------------------------------------------------------

// An event is only a reason to ask Stripe: what is stored is what Stripe answers about the session.
async function webhook(request, env, now) {
  const body = await request.text();
  if (body.length > 1_000_000) return json({ error: 'too_large' }, 413);
  const event = await readEvent(body, request.headers.get('stripe-signature'), env.STRIPE_WEBHOOK_SECRET ?? '', now);
  if (!event) return json({ error: 'bad_signature' }, 400);
  const db = store(env);
  const o = event.object;

  if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
    if (o.metadata?.product !== PRODUCT) return json({ ok: true, ignored: 'not ours' });
    const s = await stripeSession(env, String(o.id));
    if (!s.ours || !s.userId) return json({ ok: true, ignored: 'not ours' });
    if (!s.paid) return json({ ok: true, ignored: 'not paid' });
    if (s.live !== liveMode(env)) return json({ ok: true, ignored: 'other mode' });
    const granted = await db.grantPro(s.userId, s, now);
    // Paid, but the account was deleted in the meantime: nothing to give Pro to. Logged so it can be refunded by hand.
    if (!granted) console.warn('paid session without an account', s.id, s.paymentIntent);
    return json({ ok: true, ...(granted ? {} : { ignored: 'no user' }) });
  }

  if (event.type === 'charge.refunded') {
    // Only a full refund takes Pro away, and only for a payment we have recorded as ours.
    const intent = typeof o.payment_intent === 'string' ? o.payment_intent : o.payment_intent?.id;
    if (!o.refunded || !intent) return json({ ok: true, ignored: 'partial' });
    if (!(await db.newStripeEvent(event.id, now))) return json({ ok: true, ignored: 'seen' });
    return json({ ok: true, ...((await db.refund(intent)) ? {} : { ignored: 'not ours' }) });
  }

  return json({ ok: true, ignored: event.type });
}

// --- /api ---------------------------------------------------------------------------------------------------------

// Pro counts only when it was bought in the mode the Worker is in now: a test purchase gives nothing in live mode.
const hasPro = (env, user) => user.proSince != null && user.proLive === liveMode(env);
const publicUser = (env, user) => ({ pro: hasPro(env, user), proSince: hasPro(env, user) ? user.proSince : null, createdAt: user.createdAt });

function draftName(v) {
  if (typeof v !== 'string') throw new HttpError(400, 'bad_name');
  // eslint-disable-next-line no-control-regex
  const name = v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  if (!name || name.length > 80) throw new HttpError(400, 'bad_name');
  return name;
}

async function api(request, env, url, now) {
  const { pathname } = url;
  const method = request.method;
  // A change must come from our own pages: the cookie is SameSite=Lax, and this closes what that leaves open.
  if (method !== 'GET' && request.headers.get('origin') !== url.origin) throw new HttpError(403, 'bad_origin');

  if (pathname === '/api/me' && method === 'GET') {
    const user = await currentUser(request, env, url, now);
    if (!user) return json({ user: null }, 200, { 'set-cookie': clearSession(url)[1] });
    return json({ user: publicUser(env, user), pro: env.PRO === 'on' && env.STRIPE_SECRET_KEY ? 'on' : 'off', test: !liveMode(env) });
  }

  const user = await requireUser(request, env, url, now);
  const db = store(env);

  if (pathname === '/api/me' && method === 'DELETE') {
    await db.deleteUser(user.id);
    const h = new Headers({ 'content-type': 'application/json', 'cache-control': 'no-store' });
    for (const c of clearSession(url)) h.append('set-cookie', c);
    return new Response('{"ok":true}', { headers: h });
  }

  if (pathname === '/api/pro/checkout' && method === 'POST') {
    if (env.PRO !== 'on' || !env.STRIPE_SECRET_KEY) throw new HttpError(503, 'pro_off');
    if (hasPro(env, user)) throw new HttpError(409, 'already_pro');
    const body = await readJson(request);
    return json({ url: await checkout(env, user.id, url.origin, safeReturn(body.returnTo), now) });
  }

  // Back from Checkout: ask Stripe about that session instead of waiting for the webhook.
  if (pathname === '/api/pro/confirm' && method === 'POST') {
    const body = await readJson(request);
    if (typeof body.session !== 'string' || !/^cs_[A-Za-z0-9_]{10,200}$/.test(body.session)) throw new HttpError(400, 'bad_session');
    const s = await stripeSession(env, body.session);
    if (s.ours && s.paid && s.userId === user.id && s.live === liveMode(env)) await db.grantPro(user.id, s, now);
    return json({ user: publicUser(env, await db.userById(user.id)) });
  }

  if (pathname === '/api/drafts' && method === 'GET') return json({ drafts: await db.listDrafts(user.id) });

  if (pathname === '/api/drafts' && method === 'POST') {
    const body = await readJson(request);
    const draft = await db.createDraft(user.id, draftName(body.name), sanitize(body.data), now);
    if (!draft) throw new HttpError(409, 'too_many');
    return json({ draft }, 201);
  }

  const m = pathname.match(/^\/api\/drafts\/([0-9a-f-]{36})$/);
  if (m && method === 'PUT') {
    const body = await readJson(request);
    const draft = await db.updateDraft(user.id, m[1], body.name === undefined ? null : draftName(body.name), body.data === undefined ? null : sanitize(body.data), now);
    if (!draft) throw new HttpError(404, 'not_found');
    return json({ draft });
  }
  if (m && method === 'DELETE') {
    if (!(await db.deleteDraft(user.id, m[1]))) throw new HttpError(404, 'not_found');
    return json({ ok: true });
  }

  throw new HttpError(404, 'not_found');
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const now = Date.now();
    const { pathname } = url;
    try {
      if (pathname.startsWith('/api/')) return await api(request, env, url, now);
      if (pathname === '/auth/login' && request.method === 'GET') return await login(request, env, url, now);
      if (pathname === '/auth/callback' && request.method === 'GET') return await callback(request, env, url, now);
      if (pathname === '/auth/logout' && request.method === 'POST') {
        // Logs out of the calculator only. The passkey session at Trygwe is the user's own business.
        if (request.headers.get('origin') !== url.origin) throw new HttpError(403, 'bad_origin');
        return redirect('/', clearSession(url));
      }
      if (pathname === '/auth/hendelser' && request.method === 'POST') return await purgeEvent(request, env, url, now);
      if (pathname === '/auth/dev' && request.method === 'GET') return await devLogin(env, url, now);
      if (pathname === '/stripe/webhook' && request.method === 'POST') return await webhook(request, env, now);
      if (pathname.startsWith('/auth/') || pathname.startsWith('/stripe/')) return json({ error: 'not_found' }, 404);
      return env.ASSETS.fetch(request);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.code }, e.status);
      if (e instanceof StripeError) {
        console.error('stripe', pathname, e.status, e.message);
        return json({ error: 'stripe' }, 502);
      }
      console.error('request failed', pathname, e instanceof Error ? e.message : e);
      return json({ error: 'server_error' }, 500);
    }
  },
};
