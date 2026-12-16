import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import type { PanelDef } from '../src/sim/panels';
import { LATE_HOLD, ROOT_WARD, TICK } from '../src/sim/constants';

const flat: PanelDef = {
  id: 'test', index: -1, name: 'Test', latin: 'TEST', general: 'weaver',
  spools: [{ x: 1.2, y: 18 }, { x: 62.8, y: 18 }],
  holdings: [{ x: 32, y: 6 }, { x: 32, y: 18 }, { x: 32, y: 30 }],
  shapes: [],
};

const run = (w: World, seconds: number) => {
  for (let t = 0; t < seconds; t += TICK) w.step(TICK);
};

const straight = (from: { x: number; y: number }, to: { x: number; y: number }) => [from, to];

describe('routes', () => {
  it('spends thread and lays it as soldiers march', () => {
    const w = new World(flat);
    w.sides[0].thread = 100;
    const plan = w.planRoute(0, 'wool', straight({ x: 1.2, y: 18 }, { x: 21.2, y: 18 }), { smooth: false });
    expect(plan.valid).toBe(true);
    expect(plan.pts.length - 1).toBe(20);
    expect(plan.cost).toBe(20);
    expect(plan.soldiers).toBe(5);
    const line = w.commitRoute(plan)!;
    expect(w.sides[0].thread).toBeCloseTo(80);
    run(w, 3);
    expect(line.laid).toBeGreaterThan(7);
    run(w, 20);
    expect(line.laid).toBe(20);
    const ss = w.soldiersOf(line.id);
    expect(ss.length).toBe(5);
    // halted column bunches at the tip
    expect(Math.min(...ss.map((s) => s.s))).toBeGreaterThan(17);
  });

  it('clips a route to the thread you can afford', () => {
    const w = new World(flat);
    w.sides[0].thread = 10;
    const plan = w.planRoute(0, 'silk', straight({ x: 1.2, y: 18 }, { x: 30, y: 18 }), { smooth: false });
    expect(plan.clipped).toBe('thread');
    expect(plan.pts.length - 1).toBe(5);
  });

  it('refuses to start away from your spool, knots or holdings', () => {
    const w = new World(flat);
    const plan = w.planRoute(0, 'wool', straight({ x: 20, y: 20 }, { x: 30, y: 20 }));
    expect(plan.valid).toBe(false);
  });
});

describe('cutting', () => {
  it('a route ending on an enemy thread snips it and everything past unravels', () => {
    const w = new World(flat);
    w.sides[1].thread = 120;
    w.sides[0].thread = 120;
    // rival: down from its spool then left across the board
    const r = w.commitRoute(
      w.planRoute(1, 'wool', [{ x: 62.8, y: 18 }, { x: 50, y: 18 }, { x: 50, y: 8 }, { x: 12, y: 8 }], { smooth: false }),
    )!;
    run(w, 25);
    const before = w.soldiersOf(r.id).length;
    expect(before).toBeGreaterThan(10);
    // you: up to the rival thread, well behind its column
    const plan = w.planRoute(0, 'silk', [{ x: 1.2, y: 18 }, { x: 40, y: 18 }, { x: 40, y: 8.2 }], { smooth: false });
    expect(plan.target).not.toBeNull();
    w.commitRoute(plan);
    run(w, 12);
    const events = w.drainEvents();
    expect(events.some((e) => e.type === 'snip')).toBe(true);
    expect(events.some((e) => e.type === 'unravel')).toBe(true);
    const after = w.soldiersOf(r.id).length;
    expect(after).toBeLessThan(before);
    expect(w.sides[0].stats.cuts).toBe(1);
  });

  it('a knot holds everything beyond it', () => {
    const w = new World(flat);
    w.sides[1].thread = 120;
    const r = w.commitRoute(w.planRoute(1, 'wool', [{ x: 62.8, y: 18 }, { x: 30, y: 18 }], { smooth: false }))!;
    run(w, 20);
    expect(r.laid).toBeGreaterThan(30);
    w.sides[1].thread = 50;
    expect(w.tieKnot(1, r.pts[20])).toBe(true);
    const n = w.soldiersOf(r.id).length;
    w.sever(r, 10, { kind: 'enemy', side: 0, cutter: 'wool' });
    const pieces = [...w.lines.values()].filter((l) => l.side === 1);
    expect(pieces.length).toBe(2);
    const survivor = pieces.find((l) => l.anchorKnot)!;
    expect(survivor.parent.type).toBe('free');
    expect(w.soldiersOf(survivor.id).length).toBe(n); // column was at the tip, beyond the knot
  });

  it('a knot on thread that winds back goes with it', () => {
    const w = new World(flat);
    w.sides[0].thread = 100;
    const r = w.commitRoute(w.planRoute(0, 'wool', [{ x: 1.2, y: 18 }, { x: 31.2, y: 18 }], { smooth: false }))!;
    run(w, 2);
    w.sides[0].thread = 50;
    expect(w.tieKnot(0, r.pts[25])).toBe(true); // on the planned part, ahead of the column
    w.soldiers = w.soldiers.filter((x) => x.lineId !== r.id); // the column dies on the way
    run(w, 1);
    expect(r.pts.length).toBeLessThan(26);
    for (const k of r.knots) expect(r.pts[k]).toBeDefined();
  });

  it('gold cuts through knots', () => {
    const w = new World(flat);
    w.sides[1].thread = 120;
    const r = w.commitRoute(w.planRoute(1, 'wool', [{ x: 62.8, y: 18 }, { x: 30, y: 18 }], { smooth: false }))!;
    run(w, 20);
    w.tieKnot(1, r.pts[20]);
    w.sever(r, 10, { kind: 'enemy', side: 0, cutter: 'gold' });
    expect([...w.lines.values()].filter((l) => l.side === 1).length).toBe(1);
    expect(w.soldiersOf(r.id).length).toBe(0);
  });

  it('cutting a root thread near the spool wins, once the selvedges are bound', () => {
    const w = new World(flat);
    w.sides[1].thread = 120;
    const r = w.commitRoute(w.planRoute(1, 'wool', [{ x: 62.8, y: 18 }, { x: 40, y: 18 }], { smooth: false }))!;
    run(w, 10);
    w.sever(r, 2, { kind: 'enemy', side: 0, cutter: 'wool' });
    expect(w.winner).toBe(-1);
    w.sides[1].thread = 120;
    const r2 = w.commitRoute(w.planRoute(1, 'wool', [{ x: 62.8, y: 18 }, { x: 40, y: 18 }], { smooth: false }))!;
    w.time = ROOT_WARD;
    run(w, 10);
    w.sever(r2, 2, { kind: 'enemy', side: 0, cutter: 'wool' });
    expect(w.winner).toBe(0);
    expect(w.winReason).toBe('root');
  });

  it('retreat winds thread back to the spool', () => {
    const w = new World(flat);
    w.sides[0].thread = 100;
    const l = w.commitRoute(w.planRoute(0, 'wool', [{ x: 1.2, y: 18 }, { x: 21.2, y: 18 }], { smooth: false }))!;
    run(w, 10);
    const before = w.sides[0].thread;
    w.retreat(0, l.pts[5]);
    expect(w.sides[0].thread).toBeGreaterThan(before + 10);
    expect(w.winner).toBe(-1);
  });
});

describe('crossings, fights and holdings', () => {
  it('the newer thread goes under and is pinned until it pays to go over', () => {
    const w = new World(flat);
    w.sides[0].thread = 120;
    w.sides[1].thread = 120;
    w.commitRoute(w.planRoute(0, 'wool', [{ x: 1.2, y: 18 }, { x: 20, y: 18 }, { x: 20, y: 34 }], { smooth: false }));
    run(w, 15);
    const plan = w.planRoute(1, 'wool', [{ x: 62.8, y: 18 }, { x: 30, y: 18 }, { x: 30, y: 26 }, { x: 10, y: 26 }], { smooth: false });
    expect(plan.crossings.length).toBe(1);
    expect(plan.crossings[0].weOver).toBe(false);
    const r = w.commitRoute(plan)!;
    run(w, 25);
    const cs = plan.crossings[0].s;
    expect(r.laid).toBeLessThanOrEqual(cs);
    w.sides[1].thread = 50;
    expect(w.flipCrossing(1, plan.crossings[0].pos)).toBe(true);
    run(w, 10);
    expect(r.laid).toBeGreaterThan(cs);
  });

  it('bigger columns win fights', () => {
    const w = new World(flat);
    w.sides[0].thread = 120;
    w.sides[1].thread = 120;
    w.commitRoute(w.planRoute(0, 'wool', [{ x: 1.2, y: 18 }, { x: 33, y: 18 }], { smooth: false }));
    w.commitRoute(w.planRoute(1, 'silk', [{ x: 62.8, y: 18 }, { x: 52, y: 18 }, { x: 52, y: 22 }, { x: 34, y: 22 }, { x: 33.3, y: 18.4 }], { smooth: false }));
    run(w, 20);
    const ev = w.drainEvents();
    expect(ev.some((e) => e.type === 'battle')).toBe(true);
  });

  it('a holding is yours when only your thread runs through it', () => {
    const w = new World(flat);
    w.sides[0].thread = 120;
    w.commitRoute(w.planRoute(0, 'silk', [{ x: 1.2, y: 18 }, { x: 34, y: 18 }], { smooth: false }));
    run(w, 10);
    expect(w.holdings[1].owner).toBe(0);
    expect(w.income(0)).toBe(3);
  });

  it('holding all three for 45 seconds wins', () => {
    const w = new World(flat);
    w.sides[0].thread = 120;
    w.commitRoute(w.planRoute(0, 'silk', [{ x: 1.2, y: 18 }, { x: 32, y: 18 }, { x: 32, y: 6 }], { smooth: false }));
    w.sides[0].thread = 120;
    w.commitRoute(w.planRoute(0, 'silk', [{ x: 1.2, y: 18 }, { x: 20, y: 25 }, { x: 32, y: 30 }], { smooth: false }));
    run(w, 70);
    expect(w.winner).toBe(-1); // the hold count waits until the selvedges are bound
    run(w, ROOT_WARD - 70 + 46);
    expect(w.winner).toBe(0);
    expect(w.winReason).toBe('hold');
  });

  it('after the long stand-off, two of three holdings held for 45 seconds wins', () => {
    const w = new World(flat);
    w.sides[0].thread = 120;
    w.commitRoute(w.planRoute(0, 'silk', [{ x: 1.2, y: 18 }, { x: 32, y: 18 }, { x: 32, y: 6 }], { smooth: false }));
    run(w, LATE_HOLD - 5);
    expect(w.winner).toBe(-1); // two of three is not enough early on
    expect(w.drainEvents().some((e) => e.type === 'late')).toBe(false);
    run(w, 10);
    expect(w.drainEvents().some((e) => e.type === 'late')).toBe(true);
    run(w, 46);
    expect(w.winner).toBe(0);
    expect(w.winReason).toBe('hold');
  });
});

describe('the last stitch', () => {
  it('ends a deadlock: with nothing held, the bigger army wins 30 seconds after the last stitch', async () => {
    const { LAST_STITCH, LAST_STITCH_HOLD } = await import('../src/sim/constants');
    const { CAMPAIGN } = await import('../src/sim/panels');
    const w = new World(CAMPAIGN[1]);
    w.time = LAST_STITCH - 1;
    (w as unknown as { armySize: (s: number) => number }).armySize = (s: number) => (s === 1 ? 20 : 10);
    for (let t = 0; t < 1 + LAST_STITCH_HOLD - 0.5; t += TICK) w.step(TICK);
    expect(w.winner).toBe(-1);
    for (let t = 0; t < 1; t += TICK) w.step(TICK);
    expect(w.winner).toBe(1);
    expect(w.winReason).toBe('last');
  });
});
