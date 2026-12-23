// The stair as a query string, so a link is the whole design. Lengths are millimetres.
// Links from the old calculator (?c=330&a=30&steps=10, with c in centimetres) still open as the same stair.
import { DEFAULTS, PROFILES } from './stair.js';

const NUMBERS = { h: 'height', l: 'run', g: 'going', c: 'c', a: 'a', n: 'risers', tt: 'treadThickness', nos: 'nosing', w: 'width', sw: 'stringerWidth', sn: 'stringers', ch: 'ceiling' };
const LIMITS = { height: [1, 20000], run: [1, 50000], going: [1, 1000], c: [1, 50000], a: [1, 89], risers: [1, 100], treadThickness: [0, 200], nosing: [0, 100], width: [100, 5000], stringerWidth: [50, 1000], stringers: [1, 9], ceiling: [1, 20000] };
const NULLABLE = new Set(['going', 'risers', 'ceiling']);

const num = (v) => {
  if (v == null || v === '') return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

const within = (field, n) => n != null && n >= LIMITS[field][0] && n <= LIMITS[field][1];

/** Makes any object a valid stair input: unknown fields dropped, bad values replaced by the defaults. */
export function sanitize(raw) {
  const out = { ...DEFAULTS };
  if (!raw || typeof raw !== 'object') return out;
  for (const field of Object.values(NUMBERS)) {
    const n = num(raw[field]);
    if (within(field, n)) out[field] = n;
    else if (NULLABLE.has(field)) out[field] = null;
  }
  if (out.risers != null) out.risers = Math.round(out.risers);
  out.stringers = Math.round(out.stringers);
  if (['hl', 'h', 'ca'].includes(raw.mode)) out.mode = raw.mode;
  if (['floor', 'flush'].includes(raw.top)) out.top = raw.top;
  if (raw.profile in PROFILES) out.profile = raw.profile;
  if (['cm', 'mm'].includes(raw.unit)) out.unit = raw.unit;
  return out;
}

export function parse(search) {
  const q = new URLSearchParams(search);
  // The old calculator: stringer and angle, as many goings as risers, lengths in centimetres.
  if (!q.has('m') && q.has('c')) {
    const c = num(q.get('c'));
    const legacy = { mode: 'ca', top: 'flush', c: c != null ? c * 10 : null, a: q.get('a'), risers: q.get('steps'), unit: q.get('unit') };
    return sanitize(legacy);
  }
  const raw = { mode: q.get('m'), top: q.get('top') === 'u' ? 'flush' : q.get('top') === 'f' ? 'floor' : undefined, profile: q.get('p'), unit: q.get('u') };
  for (const [key, field] of Object.entries(NUMBERS)) if (q.has(key)) raw[field] = q.get(key);
  return sanitize(raw);
}

const round = (n) => String(Math.round(n * 10) / 10);

/** Only what differs from the defaults, and only the lengths the mode uses. */
export function serialize(s) {
  const q = new URLSearchParams();
  q.set('m', s.mode);
  if (s.mode === 'ca') {
    q.set('c', round(s.c));
    q.set('a', round(s.a));
  } else {
    q.set('h', round(s.height));
    if (s.mode === 'hl') q.set('l', round(s.run));
    else if (s.going != null) q.set('g', round(s.going));
  }
  if (s.risers != null) q.set('n', String(s.risers));
  if (s.top !== DEFAULTS.top) q.set('top', s.top === 'flush' ? 'u' : 'f');
  if (s.profile !== DEFAULTS.profile) q.set('p', s.profile);
  for (const [key, field] of [['tt', 'treadThickness'], ['nos', 'nosing'], ['w', 'width'], ['sw', 'stringerWidth'], ['sn', 'stringers']]) {
    if (s[field] !== DEFAULTS[field]) q.set(key, round(s[field]));
  }
  if (s.ceiling != null) q.set('ch', round(s.ceiling));
  if (s.unit !== DEFAULTS.unit) q.set('u', s.unit);
  return q.toString();
}
