// Login: OpenID Connect against login.trygwe.no, authorization code with PKCE. The Worker is the client; the browser
// never sees a token. Trygwe gives a random subject and nothing else: no name and no e-mail address.
//
// Verification is done with WebCrypto instead of a library: one issuer, one algorithm (RS256), one flow.
import { b64url, hmac, randomToken, sameSecret, sha256B64url, unb64url } from './util.js';

export const LOGIN_TTL_MS = 10 * 60_000;

export async function startLogin(cfg, returnTo, now) {
  const login = { state: randomToken(16), nonce: randomToken(16), verifier: randomToken(32), returnTo, exp: now + LOGIN_TTL_MS };
  const u = new URL(`${cfg.issuer}/authorize`);
  u.searchParams.set('client_id', cfg.clientId);
  u.searchParams.set('redirect_uri', cfg.redirectUri);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('scope', 'openid');
  u.searchParams.set('state', login.state);
  u.searchParams.set('nonce', login.nonce);
  u.searchParams.set('code_challenge', await sha256B64url(login.verifier));
  u.searchParams.set('code_challenge_method', 'S256');
  return { url: u.toString(), login };
}

/** The login state rides in a cookie between /auth/login and /auth/callback, signed so it cannot be made up. */
export async function sealLogin(login, secret) {
  const body = b64url(new TextEncoder().encode(JSON.stringify(login)));
  return `${body}.${await hmac(secret, body)}`;
}

export async function openLogin(sealed, secret, now) {
  if (!sealed) return null;
  const [body, mac] = sealed.split('.');
  if (!body || !mac || !sameSecret(mac, await hmac(secret, body))) return null;
  try {
    const v = JSON.parse(new TextDecoder().decode(unb64url(body)));
    return typeof v.exp === 'number' && v.exp > now ? v : null;
  } catch {
    return null;
  }
}

// The issuer's keys, kept in the isolate for ten minutes and fetched again when a token names a key that is not there.
let jwksCache = null;
const JWKS_TTL_MS = 10 * 60_000;

async function keys(issuer, now, force) {
  if (!force && jwksCache && jwksCache.issuer === issuer && now - jwksCache.at < JWKS_TTL_MS) return jwksCache.keys;
  const res = await fetch(`${issuer}/jwks`, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`jwks ${res.status}`);
  const body = await res.json();
  jwksCache = { issuer, at: now, keys: Array.isArray(body.keys) ? body.keys : [] };
  return jwksCache.keys;
}

/** Verifies an RS256 JWS from the issuer and returns its claims. Throws on anything else. */
export async function verifyJws(token, issuer, now) {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('not a JWS');
  const header = JSON.parse(new TextDecoder().decode(unb64url(parts[0])));
  if (header.alg !== 'RS256') throw new Error('unexpected alg');
  const find = (l) => l.find((k) => k.kty === 'RSA' && (header.kid ? k.kid === header.kid : true));
  let jwk = find(await keys(issuer, now, false));
  if (!jwk) jwk = find(await keys(issuer, now, true));
  if (!jwk) throw new Error('unknown key');
  const key = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, unb64url(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  if (!ok) throw new Error('bad signature');
  const claims = JSON.parse(new TextDecoder().decode(unb64url(parts[1])));
  if (claims.iss !== issuer) throw new Error('wrong issuer');
  return claims;
}

const audienceIs = (aud, clientId) => aud === clientId || (Array.isArray(aud) && aud.length === 1 && aud[0] === clientId);

const SKEW_S = 60;

/** Exchanges the code and validates the ID token (signature, iss, aud, exp, nonce). Returns the subject. */
export async function finishLogin(cfg, code, login, now) {
  const res = await fetch(`${cfg.issuer}/token`, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      accept: 'application/json',
      authorization: `Basic ${btoa(`${encodeURIComponent(cfg.clientId)}:${encodeURIComponent(cfg.clientSecret)}`)}`,
    },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: cfg.redirectUri, code_verifier: login.verifier }).toString(),
  });
  if (!res.ok) throw new Error(`token ${res.status}`);
  const body = await res.json();
  if (typeof body.id_token !== 'string') throw new Error('no id_token');
  const c = await verifyJws(body.id_token, cfg.issuer, now);
  if (!audienceIs(c.aud, cfg.clientId)) throw new Error('wrong audience');
  if (typeof c.exp !== 'number' || c.exp + SKEW_S < now / 1000) throw new Error('expired');
  if (c.nonce !== login.nonce) throw new Error('wrong nonce');
  if (typeof c.sub !== 'string' || !/^[A-Za-z0-9_.-]{1,200}$/.test(c.sub)) throw new Error('no subject');
  return c.sub;
}

export const PURGED = 'https://schemas.openid.net/secevent/risc/event-type/account-purged';

/** A deletion event from Trygwe (a Security Event Token, RFC 8417): the subject whose account is gone, and its jti. */
export async function readPurge(token, cfg, now) {
  const c = await verifyJws(token.trim(), cfg.issuer, now);
  if (!audienceIs(c.aud, cfg.clientId)) throw new Error('wrong audience');
  const event = c.events?.[PURGED];
  if (!event) return null;
  const s = event.subject;
  if (!s || s.format !== 'iss_sub' || s.iss !== cfg.issuer || typeof s.sub !== 'string') throw new Error('bad subject');
  return { sub: s.sub, jti: typeof c.jti === 'string' ? c.jti : '' };
}
