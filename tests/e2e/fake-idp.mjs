// A stand-in for login.trygwe.no in the browser tests: the same endpoints and the same checks a client depends on
// (exact redirect, PKCE S256, client secret, RS256 ID token with nonce, RFC 9207 iss), but no passkey and no person.
// The test says who "logs in" next with GET /__next?sub=…  ("cancel" makes the login fail the way a refusal does).
import { createHash, createSign, generateKeyPairSync, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';

const PORT = Number(process.env.IDP_PORT ?? 8795);
const ISSUER = `http://localhost:${PORT}`;
const CLIENT_ID = 'trappekalkulator-test';
const CLIENT_SECRET = 'test-client-secret';
const PURGED = 'https://schemas.openid.net/secevent/risc/event-type/account-purged';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test-1', alg: 'RS256', use: 'sig' };
const b64 = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
const sign = (claims, typ = 'JWT') => {
  const head = `${b64({ alg: 'RS256', kid: jwk.kid, typ })}.${b64(claims)}`;
  return `${head}.${createSign('RSA-SHA256').update(head).sign(privateKey).toString('base64url')}`;
};

let nextSub = 'test-user';
const codes = new Map();
const sessions = new Map();
let nextPay = 'pay';

const send = (res, status, body, headers = {}) => {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
};

createServer(async (req, res) => {
  const url = new URL(req.url, ISSUER);
  const q = url.searchParams;
  if (url.pathname === '/jwks') return send(res, 200, { keys: [jwk] });
  if (url.pathname === '/__next') {
    nextSub = q.get('sub') ?? 'test-user';
    return send(res, 200, { sub: nextSub });
  }
  if (url.pathname === '/__set') {
    const now = Math.floor(Date.now() / 1000);
    const set = { iss: ISSUER, aud: q.get('aud') ?? CLIENT_ID, iat: now, jti: randomBytes(8).toString('hex'), events: { [PURGED]: { subject: { format: 'iss_sub', iss: ISSUER, sub: q.get('sub') } } } };
    return send(res, 200, sign(set, 'secevent+jwt'), { 'content-type': 'application/secevent+jwt' });
  }
  if (url.pathname === '/authorize') {
    const redirect = q.get('redirect_uri') ?? '';
    const ok = q.get('client_id') === CLIENT_ID && /^http:\/\/localhost:\d+\/auth\/callback$/.test(redirect) && q.get('response_type') === 'code' && q.get('scope') === 'openid' && q.get('state') && q.get('nonce') && q.get('code_challenge_method') === 'S256' && q.get('code_challenge')?.length === 43;
    if (!ok) return send(res, 400, { error: 'invalid_request' });
    const back = new URL(redirect);
    back.searchParams.set('state', q.get('state'));
    back.searchParams.set('iss', ISSUER);
    if (nextSub === 'cancel') back.searchParams.set('error', 'access_denied');
    else {
      const code = randomBytes(16).toString('hex');
      codes.set(code, { challenge: q.get('code_challenge'), nonce: q.get('nonce'), redirect, sub: nextSub });
      back.searchParams.set('code', code);
    }
    res.writeHead(302, { location: back.toString() });
    return res.end();
  }
  if (url.pathname === '/token' && req.method === 'POST') {
    let body = '';
    for await (const chunk of req) body += chunk;
    const form = new URLSearchParams(body);
    const basic = Buffer.from((req.headers.authorization ?? '').replace(/^Basic /, ''), 'base64').toString();
    const grant = codes.get(form.get('code'));
    codes.delete(form.get('code'));
    const pkce = createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url');
    if (basic !== `${CLIENT_ID}:${CLIENT_SECRET}`) return send(res, 401, { error: 'invalid_client' });
    if (!grant || grant.redirect !== form.get('redirect_uri') || grant.challenge !== pkce) return send(res, 400, { error: 'invalid_grant' });
    const now = Math.floor(Date.now() / 1000);
    const id_token = sign({ iss: ISSUER, sub: grant.sub, aud: CLIENT_ID, azp: CLIENT_ID, iat: now, exp: now + 600, auth_time: now, nonce: grant.nonce, trygwe_assurance: 1 });
    return send(res, 200, { access_token: randomBytes(16).toString('hex'), token_type: 'Bearer', expires_in: 600, id_token, scope: 'openid' });
  }
  // --- A stand-in for Stripe: prices, Checkout sessions and a "hosted page" that pays at once ----------------------
  if (url.pathname.startsWith('/v1/') && req.headers.authorization !== 'Bearer sk_test_local') return send(res, 401, { error: { message: 'bad key' } });
  if (url.pathname === '/v1/prices') {
    return send(res, 200, { data: q.getAll('lookup_keys[]').includes('trappekalkulator_pro_stair') ? [{ id: 'price_test', metadata: { tax_rate: 'txr_test' } }] : [] });
  }
  if (url.pathname === '/v1/checkout/sessions' && req.method === 'POST') {
    let body = '';
    for await (const chunk of req) body += chunk;
    const form = new URLSearchParams(body);
    const key = req.headers['idempotency-key'];
    let s = [...sessions.values()].find((x) => x.key === key);
    if (!s) {
      const id = `cs_test_${randomBytes(12).toString('hex')}`;
      s = { key, id, form, payment_status: 'unpaid', payment_intent: `pi_test_${randomBytes(8).toString('hex')}`, metadata: { user_id: form.get('metadata[user_id]'), draft_id: form.get('metadata[draft_id]'), product: form.get('metadata[product]') } };
      sessions.set(id, s);
    }
    return send(res, 200, { id: s.id, url: `${ISSUER}/pay/${s.id}` });
  }
  const one = url.pathname.match(/^\/v1\/checkout\/sessions\/(cs_test_[a-f0-9]+)$/);
  if (one) {
    const s = sessions.get(one[1]);
    if (!s) return send(res, 404, { error: { message: 'no such session' } });
    return send(res, 200, { id: s.id, metadata: s.metadata, payment_status: s.payment_status, payment_intent: s.payment_intent, amount_total: 4900, currency: 'nok' });
  }
  // The payment page: ?do=cancel goes back without paying, ?do=later pays but "loses" the browser on the way back.
  const pay = url.pathname.match(/^\/pay\/(cs_test_[a-f0-9]+)$/);
  if (pay) {
    const s = sessions.get(pay[1]);
    if (!s) return send(res, 404, { error: 'not_found' });
    const mode = nextPay;
    nextPay = 'pay';
    if (mode === 'cancel') {
      res.writeHead(302, { location: s.form.get('cancel_url') });
      return res.end();
    }
    s.payment_status = 'paid';
    if (mode === 'later') return send(res, 200, `paid ${s.id} ${s.payment_intent}`, { 'content-type': 'text/plain' });
    res.writeHead(302, { location: s.form.get('success_url').replace('{CHECKOUT_SESSION_ID}', s.id) });
    return res.end();
  }
  if (url.pathname === '/__pay') {
    nextPay = q.get('do') ?? 'pay';
    return send(res, 200, { do: nextPay });
  }
  if (url.pathname === '/__last-session') {
    const s = [...sessions.values()].at(-1);
    return send(res, 200, s ? { id: s.id, payment_intent: s.payment_intent, form: Object.fromEntries(s.form) } : {});
  }
  send(res, 404, { error: 'not_found' });
}).listen(PORT, () => console.log(`fake idp on ${ISSUER}`));
