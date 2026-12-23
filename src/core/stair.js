// The stair itself: pure functions, everything in millimetres and degrees. No DOM, no React.
//
// Words: a riser (opptrinn) is the vertical step from one tread to the next; the going (inntrinn) is the horizontal
// distance from nosing to nosing. A stair that climbs to a floor has one going fewer than it has risers, because the
// floor is the last "tread" (top: 'floor'). A deck stair is often built with its top tread level with the deck
// (top: 'flush'), and then there are as many goings as risers.

const deg = (rad) => (rad * 180) / Math.PI;
const rad = (d) => (d * Math.PI) / 180;

/** What the checks compare against. Numbers from TEK17 § 12-14 (read 23.12.2026) unless marked as advice. */
export const PROFILES = {
  // Stair inside one dwelling: § 12-14 (1) h, second sentence.
  dwelling: { minWidth: 800, minHeadroom: 2000, formula: [600, 640], target: 620, minGoing: 250, idealRiser: 175, tek: true },
  // Any other stair with straight flights: § 12-14 (1) h, first sentence.
  general: { minWidth: 900, minHeadroom: 2100, formula: [600, 640], target: 620, minGoing: 250, idealRiser: 170, tek: true },
  // Main stair serving more than one dwelling: § 12-14 (2) a.
  shared: { minWidth: 1100, minHeadroom: 2100, formula: [600, 640], target: 620, minGoing: 250, idealRiser: 165, tek: true },
  // Garden and deck stairs: advice from builders' guides, not regulation. Gentler and longer strides.
  outdoor: { minWidth: 900, minHeadroom: 2100, formula: [600, 660], target: 640, minGoing: 250, idealRiser: 160, tek: false, angle: [17, 30] },
};

export const LANDING_MAX_RISE = 3300; // § 12-14 (1) e: a landing when the height difference is more than 3.3 m
export const MIN_THROAT = 90; // advice: what should be left of a cut timber stringer under the notches
export const MAX_OPENING = 100; // § 12-15 (5): openings in a guard at most 0.10 m

export const DEFAULTS = {
  mode: 'hl', // 'hl' height + run, 'h' height only, 'ca' stringer + angle (the old calculator)
  height: 2700,
  run: 3640,
  going: null, // wanted going in mode 'h'; null lets the stair formula choose
  c: 3300,
  a: 30,
  risers: null, // null: choose automatically
  top: 'floor',
  treadThickness: 40,
  nosing: 20,
  width: 900,
  stringerWidth: 298,
  stringers: 2,
  profile: 'dwelling',
  ceiling: null, // clear height from the lower floor to the underside of the floor above
  unit: 'cm',
};

export const goingsFor = (risers, top) => (top === 'flush' ? risers : risers - 1);

/** Height and run of the stair as the chosen input mode gives them. Run is null when the going decides it. */
export function spanOf(input) {
  if (input.mode === 'ca') {
    return { height: input.c * Math.sin(rad(input.a)), run: input.c * Math.cos(rad(input.a)) };
  }
  if (input.mode === 'h') return { height: input.height, run: null };
  return { height: input.height, run: input.run };
}

/** Riser, going and the rest for one number of risers. */
export function layout(input, risers) {
  const p = PROFILES[input.profile] ?? PROFILES.dwelling;
  const { height, run: givenRun } = spanOf(input);
  const goings = goingsFor(risers, input.top);
  const riser = height / risers;
  let going;
  if (givenRun != null) going = goings > 0 ? givenRun / goings : 0;
  else if (input.going > 0) going = input.going;
  else going = Math.max(p.minGoing, Math.round(p.target - 2 * riser));
  const run = goings * going;
  const formula = 2 * riser + going;
  const angle = going > 0 ? deg(Math.atan2(riser, going)) : 90;
  return { risers, goings, riser, going, run, height, formula, angle };
}

/** How far a layout is from what the profile asks. 0 is a stair with nothing to remark. */
function penalty(l, p) {
  let s = 0;
  if (l.going < p.minGoing) s += 1000 + (p.minGoing - l.going);
  if (l.formula < p.formula[0]) s += 1000 + (p.formula[0] - l.formula);
  if (l.formula > p.formula[1]) s += 1000 + (l.formula - p.formula[1]);
  return s;
}

const fits = (l, p) => penalty(l, p) === 0;

/** Every sensible number of risers for this height, with how well each fits. Best first is `best`. */
export function alternatives(input) {
  const p = PROFILES[input.profile] ?? PROFILES.dwelling;
  const { height, run } = spanOf(input);
  if (!(height > 0)) return { best: 1, list: [] };
  const min = Math.max(input.top === 'flush' ? 1 : 2, Math.ceil(height / 230));
  const max = Math.max(min, Math.floor(height / 110));
  const list = [];
  for (let n = min; n <= max; n++) {
    const l = layout(input, n);
    // With a given run the stair formula says which count is best. Without one the formula always fits (the going is
    // derived from it), so the riser closest to a comfortable one wins.
    const distance = run != null ? Math.abs(l.formula - p.target) : Math.abs(l.riser - p.idealRiser);
    list.push({ ...l, ok: fits(l, p), score: penalty(l, p) + distance });
  }
  const best = list.reduce((a, b) => (b.score < a.score ? b : a), list[0]);
  return { best: best.risers, list };
}

/**
 * When no number of risers fits the run that is given, the shortest run that would: which is what somebody with
 * too little room needs to know. Null when something already fits, or when the run decides nothing.
 */
export function shortestFit(input) {
  const p = PROFILES[input.profile] ?? PROFILES.dwelling;
  const { height, run } = spanOf(input);
  if (run == null || !(height > 0)) return null;
  const alt = alternatives(input);
  if (alt.list.some((a) => a.ok)) return null;
  let best = null;
  for (const a of alt.list) {
    const going = Math.ceil(Math.max(p.minGoing, p.formula[0] - 2 * a.riser));
    if (going > p.formula[1] - 2 * a.riser) continue;
    const needed = a.goings * going;
    if (!best || needed < best.run) best = { risers: a.risers, riser: a.riser, going, run: needed };
  }
  return best && best.run > run ? best : null;
}

/** The stair: layout, stringer, opening in the floor above, parts and checks. */
export function design(raw) {
  const input = { ...DEFAULTS, ...raw };
  const p = PROFILES[input.profile] ?? PROFILES.dwelling;
  const alt = alternatives(input);
  const auto = !(input.risers >= 1);
  const risers = auto ? alt.best : Math.round(input.risers);
  const l = layout(input, risers);

  // The stringer. `step` is the distance between two notches measured along the board.
  const step = Math.hypot(l.riser, l.going);
  const notch = step > 0 ? (l.riser * l.going) / step : 0; // how deep a notch goes into the board
  const throat = input.stringerWidth - notch;
  const pitchLength = Math.hypot(l.run, l.goings * l.riser);
  const boardLength = Math.ceil((Math.hypot(l.run, l.height) + 300) / 300) * 300; // timber is sold in steps of 0.3 m
  const marks = [];
  for (let i = 1; i <= l.goings; i++) marks.push({ n: i, along: i * step, x: i * l.going, y: i * l.riser });
  const stringer = {
    step,
    notch,
    throat,
    pitchLength,
    boardLength,
    levelCut: l.angle, // between the board's edge and a tread (horizontal) cut
    plumbCut: 90 - l.angle, // between the board's edge and a riser (vertical) cut
    firstRiser: l.riser - input.treadThickness, // treads on top of the notches lift every step but the floor
    marks,
  };

  // The hole in the floor above: from where the line through the nosings comes closer to the ceiling than the
  // headroom, to the top of the stair. x is measured from the nosing of the first step.
  let opening = null;
  if (input.ceiling > 0 && input.ceiling < l.height) {
    const from = Math.max(0, ((input.ceiling - p.minHeadroom - l.riser) * l.going) / l.riser);
    const length = Math.max(0, l.run - from);
    opening = { from, length, slab: l.height - input.ceiling, headroom: p.minHeadroom, needed: length > 0 };
  }

  // Parts.
  const treadDepth = l.going + input.nosing;
  const railLength = pitchLength;
  const balusterThickness = 34;
  const balusters = Math.max(0, Math.ceil((l.run - MAX_OPENING) / (MAX_OPENING + balusterThickness)));
  const parts = {
    stringers: { count: input.stringers, length: boardLength, width: input.stringerWidth },
    treads: { count: l.goings, length: input.width, depth: treadDepth, thickness: input.treadThickness },
    risers: { count: l.risers, length: input.width, height: l.riser },
    rail: { length: railLength },
    balusters: { count: balusters, thickness: balusterThickness, gap: balusters > 0 ? (l.run - balusters * balusterThickness) / (balusters + 1) : l.run },
  };

  return { input, profile: p, auto, ...l, alternatives: alt.list, best: alt.best, fix: shortestFit(input), stringer, opening, parts, checks: checks(input, p, l, stringer) };
}

/**
 * What can be checked from the numbers. `kind` is 'krav' for a requirement of TEK17 and 'raad' for advice;
 * `ref` names the paragraph. The texts are made in i18n from `id` and the values.
 */
function checks(input, p, l, stringer) {
  const out = [];
  const req = p.tek ? 'krav' : 'raad';
  out.push({ id: 'formula', kind: req, ok: l.formula >= p.formula[0] - 0.05 && l.formula <= p.formula[1] + 0.05, value: l.formula, min: p.formula[0], max: p.formula[1], ref: p.tek ? '§ 12-14 (1) c og d' : null });
  out.push({ id: 'going', kind: req, ok: l.going >= p.minGoing - 0.05, value: l.going, min: p.minGoing, ref: p.tek ? '§ 12-14 (1) d' : null });
  out.push({ id: 'width', kind: req, ok: input.width >= p.minWidth, value: input.width, min: p.minWidth, ref: p.tek ? (input.profile === 'shared' ? '§ 12-14 (2) a' : '§ 12-14 (1) h') : null });
  out.push({ id: 'landing', kind: req, ok: l.height <= LANDING_MAX_RISE, value: l.height, max: LANDING_MAX_RISE, ref: p.tek ? '§ 12-14 (1) e' : null });
  if (p.angle) out.push({ id: 'angle', kind: 'raad', ok: l.angle >= p.angle[0] && l.angle <= p.angle[1], value: l.angle, min: p.angle[0], max: p.angle[1], ref: null });
  out.push({ id: 'throat', kind: 'raad', ok: stringer.throat >= MIN_THROAT, value: stringer.throat, min: MIN_THROAT, ref: null });
  return out;
}

/** True when no requirement fails (advice may still have remarks). */
export const passes = (d) => d.checks.every((c) => c.ok || c.kind !== 'krav');
