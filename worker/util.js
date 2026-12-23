const enc = new TextEncoder();

export function b64url(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function unb64url(s) {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export const randomToken = (bytes) => b64url(crypto.getRandomValues(new Uint8Array(bytes)));

export const sha256B64url = async (text) => b64url(await crypto.subtle.digest('SHA-256', enc.encode(text)));

export async function sha256Hex(text) {
  const d = await crypto.subtle.digest('SHA-256', enc.encode(text));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

async function hmacBytes(secret, text) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(text)));
}

export const hmac = async (secret, text) => b64url(await hmacBytes(secret, text));

export const hmacHex = async (secret, text) => [...(await hmacBytes(secret, text))].map((x) => x.toString(16).padStart(2, '0')).join('');

/** Compares two secrets without leaking where they differ. */
export function sameSecret(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export function setCookie(name, value, o) {
  return `${name}=${value}; Path=${o.path ?? '/'}; Max-Age=${o.maxAge}; SameSite=Lax${o.httpOnly === false ? '' : '; HttpOnly'}${o.secure ? '; Secure' : ''}`;
}

export function readCookie(request, name) {
  const header = request.headers.get('cookie');
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
}

export const isLocalhost = (url) => url.hostname === 'localhost' || url.hostname === '127.0.0.1';

export class HttpError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers },
  });
}

export async function readJson(request, max = 20_000) {
  const text = await request.text();
  if (text.length > max) throw new HttpError(413, 'too_large');
  try {
    const v = JSON.parse(text);
    if (v && typeof v === 'object' && !Array.isArray(v)) return v;
  } catch {
    // falls through
  }
  throw new HttpError(400, 'bad_json');
}
