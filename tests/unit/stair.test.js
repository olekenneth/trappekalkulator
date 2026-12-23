import { describe, expect, it } from 'vitest';
import { alternatives, design, layout, passes, DEFAULTS } from '../../src/core/stair.js';
import { parse, sanitize, serialize } from '../../src/core/urlstate.js';

const base = { ...DEFAULTS };

describe('layout', () => {
  it('has one going fewer than risers when the floor is the top step', () => {
    const l = layout({ ...base, height: 2700, run: 3640, top: 'floor' }, 15);
    expect(l.riser).toBeCloseTo(180);
    expect(l.goings).toBe(14);
    expect(l.going).toBeCloseTo(260);
    expect(l.formula).toBeCloseTo(620);
    expect(l.angle).toBeCloseTo(34.7, 1);
  });

  it('has as many goings as risers when the top tread is flush with the deck', () => {
    const l = layout({ ...base, height: 1190, run: 2100, top: 'flush' }, 7);
    expect(l.goings).toBe(7);
    expect(l.riser).toBeCloseTo(170);
    expect(l.going).toBeCloseTo(300);
  });

  it('takes the going from the stair formula when only the height is known', () => {
    const l = layout({ ...base, mode: 'h', height: 2700 }, 15);
    expect(l.going).toBe(260);
    expect(l.run).toBe(14 * 260);
  });

  it('uses the wanted going in height-only mode', () => {
    expect(layout({ ...base, mode: 'h', height: 2700, going: 280 }, 15).going).toBe(280);
  });
});

describe('number of risers', () => {
  it('picks the count closest to the stair formula for a given run', () => {
    expect(alternatives({ ...base, height: 2700, run: 3640 }).best).toBe(15);
    expect(alternatives({ ...base, height: 2400, run: 3400 }).best).toBe(14);
  });

  it('picks a comfortable riser when only the height is known', () => {
    const d = design({ ...base, mode: 'h', height: 2500 });
    expect(d.risers).toBe(14);
    expect(d.riser).toBeCloseTo(178.6, 1);
    expect(passes(d)).toBe(true);
  });

  it('keeps a number the user chose', () => {
    const d = design({ ...base, risers: 13 });
    expect(d.auto).toBe(false);
    expect(d.risers).toBe(13);
  });

  it('gives a deck stair gentle steps', () => {
    const d = design({ ...base, mode: 'h', profile: 'outdoor', top: 'flush', height: 1190 });
    expect(d.riser).toBeGreaterThanOrEqual(140);
    expect(d.riser).toBeLessThanOrEqual(180);
    expect(d.goings).toBe(d.risers);
  });
});

describe('too little room', () => {
  it('says the shortest run that would pass', () => {
    const d = design({ ...base, height: 2700, run: 2800 });
    expect(d.alternatives.some((a) => a.ok)).toBe(false);
    // 14 risers of 192.9 mm with the smallest going allowed, 250 mm: 13 x 250.
    expect(d.fix).toMatchObject({ risers: 14, going: 250, run: 3250 });
    expect(passes(design({ ...base, height: 2700, run: d.fix.run, risers: d.fix.risers }))).toBe(true);
  });

  it('says nothing when something fits or the run is free', () => {
    expect(design({ ...base, height: 2700, run: 3640 }).fix).toBeNull();
    expect(design({ ...base, mode: 'h', height: 2700 }).fix).toBeNull();
  });
});

describe('checks', () => {
  const check = (d, id) => d.checks.find((c) => c.id === id);

  it('accepts 180 / 260 in a dwelling', () => {
    const d = design({ ...base, height: 2700, run: 3640 });
    expect(passes(d)).toBe(true);
    expect(check(d, 'formula').ok).toBe(true);
    expect(check(d, 'going').ok).toBe(true);
  });

  it('refuses a going under 250 mm and a formula outside 600-640', () => {
    const d = design({ ...base, height: 2700, run: 2800, risers: 15 });
    expect(d.going).toBeCloseTo(200);
    expect(check(d, 'going').ok).toBe(false);
    expect(check(d, 'formula').ok).toBe(false);
    expect(passes(d)).toBe(false);
  });

  it('uses the width of the building type', () => {
    expect(check(design({ ...base, width: 850 }), 'width').ok).toBe(true);
    expect(check(design({ ...base, width: 850, profile: 'general' }), 'width').ok).toBe(false);
    expect(check(design({ ...base, width: 1000, profile: 'shared' }), 'width').ok).toBe(false);
  });

  it('asks for a landing above 3.3 m', () => {
    expect(check(design({ ...base, mode: 'h', height: 3300 }), 'landing').ok).toBe(true);
    expect(check(design({ ...base, mode: 'h', height: 3400 }), 'landing').ok).toBe(false);
  });

  it('only advises for an outdoor stair', () => {
    const d = design({ ...base, profile: 'outdoor', height: 1000, run: 800, risers: 6 });
    expect(d.checks.every((c) => c.kind === 'raad')).toBe(true);
    expect(passes(d)).toBe(true);
  });
});

describe('stringer', () => {
  const d = design({ ...base, height: 2700, run: 3640, treadThickness: 40, stringerWidth: 298 });

  it('measures the marks along the board', () => {
    expect(d.stringer.step).toBeCloseTo(Math.hypot(180, 260));
    expect(d.stringer.marks).toHaveLength(14);
    expect(d.stringer.marks[13].along).toBeCloseTo(14 * Math.hypot(180, 260));
  });

  it('lowers the first riser by the tread and gives the cut angles', () => {
    expect(d.stringer.firstRiser).toBeCloseTo(140);
    expect(d.stringer.levelCut + d.stringer.plumbCut).toBeCloseTo(90);
  });

  it('says what is left of the board under the notches', () => {
    expect(d.stringer.notch).toBeCloseTo((180 * 260) / Math.hypot(180, 260));
    expect(d.stringer.throat).toBeCloseTo(298 - d.stringer.notch);
    expect(d.checks.find((c) => c.id === 'throat').ok).toBe(true);
    expect(design({ ...base, stringerWidth: 198 }).checks.find((c) => c.id === 'throat').ok).toBe(false);
  });

  it('orders timber in steps of 0.3 m with room for the cuts', () => {
    expect(d.stringer.boardLength % 300).toBe(0);
    expect(d.stringer.boardLength).toBeGreaterThan(Math.hypot(3640, 2700));
  });
});

describe('opening in the floor above', () => {
  it('starts where the headroom runs out', () => {
    const d = design({ ...base, height: 2700, run: 3640, ceiling: 2400 });
    // Nosing line y = 180 + x * 180/260; headroom 2000 under a ceiling at 2400 ends at y = 400.
    expect(d.opening.from).toBeCloseTo((220 * 260) / 180);
    expect(d.opening.length).toBeCloseTo(3640 - (220 * 260) / 180);
    expect(d.opening.slab).toBe(300);
  });

  it('is not worked out without a ceiling height', () => {
    expect(design(base).opening).toBeNull();
  });
});

describe('parts', () => {
  it('lists treads, risers and balusters within 100 mm', () => {
    const d = design({ ...base, height: 2700, run: 3640 });
    expect(d.parts.treads).toMatchObject({ count: 14, length: 900, depth: 280, thickness: 40 });
    expect(d.parts.risers.count).toBe(15);
    expect(d.parts.balusters.gap).toBeLessThanOrEqual(100);
  });
});

describe('links', () => {
  it('opens an old link as the same stair', () => {
    const s = parse('?c=330&a=30&steps=10&unit=cm');
    expect(s).toMatchObject({ mode: 'ca', c: 3300, a: 30, risers: 10, top: 'flush' });
    const d = design(s);
    expect(d.height).toBeCloseTo(1650);
    expect(d.riser).toBeCloseTo(165);
    expect(d.going).toBeCloseTo((3300 * Math.cos(Math.PI / 6)) / 10);
  });

  it('survives a round trip', () => {
    const s = sanitize({ ...base, mode: 'hl', height: 2650, run: 3500, risers: 15, top: 'flush', profile: 'outdoor', width: 1200, ceiling: 2400, unit: 'mm' });
    expect(parse(`?${serialize(s)}`)).toEqual(s);
    const h = sanitize({ mode: 'h', height: 1200, going: 300 });
    expect(parse(`?${serialize(h)}`)).toEqual(h);
  });

  it('replaces nonsense with the defaults', () => {
    const s = parse('?m=xx&h=-5&l=abc&n=0&p=castle&u=inch&w=1e9');
    expect(s).toEqual(sanitize({}));
    expect(s.mode).toBe('hl');
  });
});
