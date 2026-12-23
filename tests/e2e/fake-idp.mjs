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
  send(res, 404, { error: 'not_found' });
}).listen(PORT, () => console.log(`fake idp on ${ISSUER}`));
