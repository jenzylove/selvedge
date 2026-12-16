import { HOLDING_RADIUS, KIND_STATS, KNOT_COST, LATE_HOLD, OVER_COST, ROOT_CUT_RANGE, ROOT_WARD, SOLDIER_CAP_PER_SIDE, type Kind, type Side } from '../sim/constants';
import { dist, type Vec2 } from '../sim/geom';
import type { GeneralId } from '../sim/panels';
import { Rng } from '../sim/rng';
import type { Line, RoutePlan, World } from '../sim/world';

interface Persona {
  think: number; // seconds between decisions at normal difficulty
  kinds: Kind[]; // kinds it likes, best first
  holdW: number;
  snipW: number;
  knotW: number;
  flipW: number;
  saveFor: number; // keeps this much thread in hand
  silkSnip: boolean;
}

const PERSONAS: Record<GeneralId, Persona> = {
  // the Weaver: patient, long lines to the holdings, knots everything
  weaver: { think: 2.6, kinds: ['wool', 'wool', 'silk'], holdW: 1.3, snipW: 0.7, knotW: 1.4, flipW: 0.8, saveFor: 6, silkSnip: false },
  // the Cutter: raids with silk, snips the moment a column passes
  cutter: { think: 1.8, kinds: ['silk', 'wool', 'silk'], holdW: 0.7, snipW: 1.6, knotW: 0.6, flipW: 1.0, saveFor: 2, silkSnip: true },
  // the Queen: gold over everything, slow and heavy
  queen: { think: 2.8, kinds: ['gold', 'wool', 'gold'], holdW: 1.1, snipW: 1.1, knotW: 0.9, flipW: 0.5, saveFor: 18, silkSnip: false },
  // the Tailor: measured; flips crossings and mends
  tailor: { think: 2.0, kinds: ['wool', 'silk', 'gold'], holdW: 1.0, snipW: 1.2, knotW: 1.1, flipW: 1.4, saveFor: 8, silkSnip: true },
};

type Action =
  | { kind: 'route'; plan: RoutePlan; score: number; why: string; key?: string }
  | { kind: 'knot'; pos: Vec2; score: number; why: string; key?: string }
  | { kind: 'flip'; pos: Vec2; score: number; why: string; key?: string }
  | { kind: 'retreat'; pos: Vec2; score: number; why: string; key?: string };

/** A rival general. Looks at the cloth every couple of seconds and makes one move. */
export class General {
  private timer: number;
  private rng: Rng;
  persona: Persona;
  /** 0 gentle, 1 even, 2 sharp */
  level: number;
  /** the first battle's rival never goes for your spool */
  noRoot = false;
  /** slows every decision (the first battle's rival thinks at a learner's pace) */
  thinkMul = 1;
  /** most threads it keeps on the cloth at once */
  maxLines = Infinity;
  enabled = true;
  lastWhy = '';
  private clock = 0;
  /** recent orders, so it doesn't send the same column at the same thing twice */
  private recent = new Map<string, number>();

  constructor(public world: World, public side: Side, public id: GeneralId, level = 1, seed = 7) {
    this.persona = PERSONAS[id];
    this.level = level;
    this.rng = new Rng(seed);
    this.timer = 4 + this.rng.next() * 2;
  }

  private get interval() {
    return this.thinkMul * this.persona.think * [1.55, 1, 0.7][this.level] * (0.8 + this.rng.next() * 0.4);
  }

  step(dt: number) {
    if (!this.enabled || this.world.winner !== -1) return;
    this.timer -= dt;
    this.clock += dt;
    if (this.timer > 0) return;
    this.timer = this.interval;
    const act = this.decide();
    if (!act) return;
    this.lastWhy = act.why;
    if (act.key) this.recent.set(act.key, this.clock);
    const w = this.world;
    if (act.kind === 'route') {
      if ([...w.lines.values()].filter((l) => l.side === this.side && w.soldiersOf(l.id).some((s) => s.alive)).length >= this.maxLines) return;
      w.commitRoute(act.plan);
    }
    else if (act.kind === 'knot') w.tieKnot(this.side, act.pos);
    else if (act.kind === 'retreat') w.retreat(this.side, act.pos);
    else w.flipCrossing(this.side, act.pos);
  }

  private enemy(): Side {
    return (1 - this.side) as Side;
  }

  /** Places this general can start a route from. */
  private origins(): Vec2[] {
    const w = this.world;
    const out: Vec2[] = [w.spool(this.side)];
    for (const l of w.lines.values()) {
      if (!l.alive || l.side !== this.side) continue;
      for (const k of l.knots) out.push(l.pts[k]);
      if (l.anchorKnot) out.push(l.pts[0]);
      const len = w.lineLen(l);
      if (l.laid >= len - 1e-6 && !l.target) out.push(l.pts[len]);
    }
    for (const h of w.holdings) if (h.owner === this.side) out.push(h.pos);
    return out;
  }

  /** A straight path, or one bent around whatever blocks it. */
  private bestPlan(from: Vec2, to: Vec2, kind: Kind, budget: number, accept: (p: RoutePlan) => boolean): RoutePlan | null {
    const w = this.world;
    const mk = (via: Vec2 | null) => {
      const way = via ? [from, via, to] : [from, to];
      const raw: Vec2[] = [];
      for (let i = 0; i < way.length - 1; i++) {
        const a = way[i];
        const b = way[i + 1];
        const n = Math.max(1, Math.ceil(dist(a, b)));
        for (let j = 0; j < n; j++) raw.push({ x: a.x + ((b.x - a.x) * j) / n, y: a.y + ((b.y - a.y) * j) / n });
      }
      raw.push(to);
      return w.planRoute(this.side, kind, raw, { smooth: true, budget });
    };
    let p = mk(null);
    if (p.valid && accept(p)) return p;
    if (p.clipped !== 'terrain') return null;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const L = Math.hypot(dx, dy) || 1;
    const nx = -dy / L;
    const ny = dx / L;
    for (const off of [5, -5, 9, -9, 13, -13]) {
      const via = { x: from.x + dx * 0.5 + nx * off, y: from.y + dy * 0.5 + ny * off };
      p = mk(via);
      if (p.valid && accept(p)) return p;
    }
    return null;
  }

  /** The nearest few origins, plus the spool itself (long routes raise bigger columns). */
  private nearestOrigins(to: Vec2, n = 3) {
    const near = this.origins()
      .map((o) => ({ o, d: dist(o, to) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, n)
      .map((x) => x.o);
    const sp = this.world.spool(this.side);
    if (!near.some((o) => o === sp || dist(o, sp) < 0.01)) near.push(sp);
    return near;
  }

  /** Enemy strength that could meet a column arriving at p (spool guards included). */
  private defence(p: Vec2, r = 4) {
    let str = 0;
    for (const s of this.world.soldiers) {
      if (!s.alive || s.side === this.side || (s.lineId >= 0 && s.s < 0)) continue;
      if ((s.x - p.x) ** 2 + (s.y - p.y) ** 2 <= r * r) str += s.strength;
    }
    const foeSpool = this.world.spool(this.enemy());
    if (dist(p, foeSpool) < 6) str += 3; // guards come back
    return str;
  }

  private columnStrength(plan: RoutePlan) {
    return plan.soldiers * KIND_STATS[plan.kind].strength;
  }

  /** Seconds since this order was last given (Infinity if never). */
  private since(key: string) {
    const t = this.recent.get(key);
    return t === undefined ? Infinity : this.clock - t;
  }

  /** One of our columns is already on its way to cut this line. */
  private alreadyCutting(lineId: number) {
    for (const l of this.world.lines.values())
      if (l.alive && l.side === this.side && l.target?.lineId === lineId && this.world.soldiersOf(l.id).length > 0) return true;
    return false;
  }

  /** Our soldiers still marching toward this holding. */
  private enRoute(pos: Vec2) {
    let n = 0;
    for (const l of this.world.lines.values()) {
      if (!l.alive || l.side !== this.side) continue;
      const end = l.pts[l.pts.length - 1];
      if (dist(end, pos) > HOLDING_RADIUS + 0.5) continue;
      n += this.world.soldiersOf(l.id).filter((s) => s.moving).length;
    }
    return n;
  }

  /** Our soldiers standing at a place. */
  private present(pos: Vec2, r = HOLDING_RADIUS + 1) {
    let n = 0;
    for (const q of this.world.soldiers) if (q.alive && q.side === this.side && q.lineId >= 0 && !q.moving && (q.x - pos.x) ** 2 + (q.y - pos.y) ** 2 <= r * r) n++;
    return n;
  }

  /** Where an enemy line enters a holding we want: cutting it there frees the holding. */
  private holdingCuts(l: Line) {
    const w = this.world;
    const out: { pt: Vec2; s: number; value: number }[] = [];
    for (const h of w.holdings) {
      if (h.owner === this.side && !h.contested) continue;
      const i = l.pts.findIndex((p, k) => k <= l.laid && dist(p, h.pos) < HOLDING_RADIUS + 0.4);
      if (i < 0) continue;
      const knotBefore = l.knots.filter((k) => k < i).pop() ?? (l.anchorKnot ? 0 : -1);
      const s = Math.max(knotBefore + 0.6, i - 1.8);
      if (s <= 0.3 || s >= l.laid) continue;
      const p0 = l.pts[Math.floor(s)];
      const p1 = l.pts[Math.min(l.pts.length - 1, Math.floor(s) + 1)];
      const f = s - Math.floor(s);
      out.push({ pt: { x: p0.x + (p1.x - p0.x) * f, y: p0.y + (p1.y - p0.y) * f }, s, value: h.owner === this.enemy() ? 9 : 6 });
    }
    return out;
  }

  decide(): Action | null {
    const w = this.world;
    const me = this.side;
    const foe = this.enemy();
    let P = this.persona;
    if (this.id === 'tailor') {
      // the Tailor cuts from your pattern: it prefers whichever thread you have spent the most on
      const used = w.sides[foe].kindsUsed;
      const order = (['wool', 'silk', 'gold'] as Kind[]).sort((a, b) => used[b] - used[a]);
      if (used[order[0]] > 0) P = { ...P, kinds: [order[0], order[1], order[0]], silkSnip: order[0] === 'silk' || P.silkSnip };
    }
    const thread = w.sides[me].thread;
    const acts: Action[] = [];
    const noise = () => (this.rng.next() - 0.5) * [3, 1.6, 0.6][this.level];

    // --- danger: an enemy column is heading for one of our threads; cut its line first, or knot ours
    for (const l of w.lines.values()) {
      if (!l.alive || l.side !== foe || !l.target) continue;
      // a column marching through dense weave can't be seen coming
      if (w.nodeHidden(l, Math.max(0, l.laid))) continue;
      const mine = w.lines.get(l.target.lineId);
      if (!mine) continue;
      const nearRoot = mine.rootSpool && l.target.s <= ROOT_CUT_RANGE + 0.5;
      const downstream = w.soldiersOf(mine.id).filter((s) => s.s > l.target!.s).length;
      const threat = (nearRoot ? 40 : 0) + downstream * 1.5 + 3;
      // counter-snip: cut their line behind their column
      const cut = this.alreadyCutting(l.id) ? null : (this.snipPoints(l).find((c) => !c.root)?.pt ?? null);
      if (cut) {
        const def = this.defence(cut, 2.5);
        for (const o of this.nearestOrigins(cut, 2)) {
          for (const kind of ['silk', 'wool'] as Kind[]) {
            const plan = this.bestPlan(o, cut, kind, thread, (p) => p.target?.lineId === l.id);
            if (!plan || this.columnStrength(plan) <= def) continue;
            acts.push({ kind: 'route', plan, score: threat * 1.2 * P.snipW - plan.cost * 0.08 + noise(), why: 'counter-snip', key: `cut${l.id}` });
          }
        }
      }
      // knot our line just past where they'll cut: a knot keeps everything beyond it
      if (!nearRoot && downstream > 0 && thread >= w.mods[me].knotCost) {
        const k = Math.ceil(l.target.s) + 1;
        if (k < mine.pts.length - 1 && !mine.knots.includes(k) && k < mine.laid && this.since(`knot${mine.id}`) > 5) acts.push({ kind: 'knot', pos: mine.pts[k], score: downstream * 1.4 * P.knotW + noise(), why: 'knot against a snip', key: `knot${mine.id}` });
      }
    }

    // --- take holdings (with a full spool, go big)
    const full = thread / w.cap(me);
    const owned = w.holdingsOwned(me);
    w.holdings.forEach((h, hi) => {
      if (h.owner === me && !h.contested) return;
      const coming = this.enRoute(h.pos);
      if (coming >= 6 && full < 0.8) return;
      // already standing there and it's still contested: more soldiers won't help, the crossing line must be cut
      if (h.contested && this.present(h.pos) >= 4) return;
      if (this.since(`hold${hi}`) < 6) return;
      for (const o of this.nearestOrigins(h.pos, 2)) {
        for (const kind of new Set(P.kinds)) {
          const plan = this.bestPlan(o, h.pos, kind, Math.max(0, thread - P.saveFor * 0.3), (p) => dist(p.pts[p.pts.length - 1], h.pos) < HOLDING_RADIUS && !p.target);
          if (!plan) continue;
          const def = this.defence(h.pos, HOLDING_RADIUS + 3);
          if (this.columnStrength(plan) + coming * 2 <= def) continue;
          const value = (h.owner === foe ? 9 : 7) + (h.contested ? 4 : 0) + (owned === 2 ? 8 : 0) + (owned === 1 && w.time >= LATE_HOLD - 20 ? 5 : 0) + (w.holdTimer[foe] > 0 ? 10 : 0);
          const kindBias = kind === P.kinds[0] ? 2 : 0;
          const push = full > 0.7 ? plan.soldiers * 1.2 : 0;
          acts.push({ kind: 'route', plan, score: value * P.holdW + kindBias + push + plan.soldiers * 0.6 - plan.cost * 0.06 - coming * 0.8 + noise(), why: 'march on a holding', key: `hold${hi}` });
        }
      }
    });

    // --- snip enemy lines that carry soldiers
    for (const l of w.lines.values()) {
      if (!l.alive || l.side !== foe || l.laid < 3) continue;
      if (this.alreadyCutting(l.id) || this.since(`cut${l.id}`) < 8) continue;
      const carried = w.soldiersOf(l.id).length;
      for (const cand of this.snipPoints(l)) {
        const pt = cand.pt;
        const root = cand.root && w.time >= ROOT_WARD - 8;
        if (w.nodeHidden(l, cand.s)) continue; // can't cut what it can't see
        if (root && (this.noRoot || this.since('root') < 14 || w.time < [150, 100, 60][this.level])) continue;
        const downstream = root ? carried : w.soldiersOf(l.id).filter((q) => q.s > cand.s).length;
        if (!root && downstream === 0) continue;
        const def = this.defence(pt, root ? 5 : 2.5);
        const kinds: Kind[] = root ? ['wool', 'gold', 'silk'] : P.silkSnip ? ['silk', 'wool'] : [P.kinds[0], 'silk'];
        for (const o of this.nearestOrigins(pt, 2)) {
          for (const kind of kinds) {
            const plan = this.bestPlan(o, pt, kind, thread, (p) => p.target?.lineId === l.id);
            if (!plan) continue;
            const str = this.columnStrength(plan);
            if (str <= def * 1.15) continue;
            acts.push({ kind: 'route', plan, score: (downstream * 1.3 + (root ? 25 : 0) + 2) * P.snipW - plan.cost * 0.07 + Math.min(6, (str - def) * 0.3) + noise(), why: root ? 'root raid' : 'snip', key: root ? 'root' : `cut${l.id}` });
          }
        }
      }
    }

    // --- cut enemy lines that hold or contest a holding, even with no soldiers on them
    for (const l of w.lines.values()) {
      if (!l.alive || l.side !== foe || l.laid < 2) continue;
      if (this.alreadyCutting(l.id) || this.since(`cut${l.id}`) < 8) continue;
      for (const c of this.holdingCuts(l)) {
        if (w.nodeHidden(l, c.s)) continue;
        const def = this.defence(c.pt, 2.5);
        for (const o of this.nearestOrigins(c.pt, 2)) {
          for (const kind of [P.kinds[0], 'silk'] as Kind[]) {
            const plan = this.bestPlan(o, c.pt, kind, thread, (p) => p.target?.lineId === l.id);
            if (!plan || this.columnStrength(plan) <= def * 1.1) continue;
            const urgent = w.holdTimer[foe] > 0 ? 14 : w.holdingsOwned(foe) >= 2 ? 6 : 0;
            acts.push({ kind: 'route', plan, score: (c.value + urgent) * P.holdW + 2 - plan.cost * 0.06 + noise(), why: 'free a holding', key: `cut${l.id}` });
          }
        }
      }
    }

    // --- flip crossings where our column is held under
    if (thread >= OVER_COST) {
      for (const c of w.crossings) {
        const a = w.lines.get(c.a);
        const b = w.lines.get(c.b);
        if (!a || !b) continue;
        const mine = a.side === me ? a : b.side === me ? b : null;
        if (!mine || c.over === mine.id) continue;
        const other = mine === a ? b : a;
        if (other.kind === 'gold' && mine.kind !== 'gold') continue;
        const sOn = mine === a ? c.as : c.bs;
        const pinned = w.soldiersOf(mine.id).filter((s) => s.s <= sOn + 0.01 && !s.moving).length;
        if (pinned > 0 && this.since(`flip${c.id}`) > 4) acts.push({ kind: 'flip', pos: c.pos, score: (pinned * 1.2 + 3) * P.flipW + noise(), why: 'flip a crossing', key: `flip${c.id}` });
      }
    }

    // --- a full army can't raise another column: wind in a line that's doing nothing
    if (w.armySize(me) >= SOLDIER_CAP_PER_SIDE - 6) {
      let idle: { l: Line; n: number } | null = null;
      for (const l of w.lines.values()) {
        if (!l.alive || l.side !== me || l.target) continue;
        const tip = l.pts[l.pts.length - 1];
        if (w.holdings.some((h) => dist(h.pos, tip) < HOLDING_RADIUS + 0.5 && h.owner === me && !h.contested)) continue;
        const ss = w.soldiersOf(l.id);
        if (!ss.length || ss.some((q) => q.moving || q.fighting || q.cutting)) continue;
        if (!idle || ss.length > idle.n) idle = { l, n: ss.length };
      }
      if (idle && this.since(`wind${idle.l.id}`) > 6) {
        const at = idle.l.knots.length ? idle.l.knots[0] + 1 : Math.min(2, idle.l.pts.length - 1);
        acts.push({ kind: 'retreat', pos: idle.l.pts[at], score: 6 + idle.n * 0.3, why: 'wind in an idle line', key: `wind${idle.l.id}` });
      }
    }

    if (!acts.length) return null;
    acts.sort((x, y) => y.score - x.score);
    const best = acts[0];
    if (best.score < 2) return null;
    return best;
  }

  /** Where to cut an enemy line: at its root (a win, if it can be reached), or just behind its rearmost soldier. */
  private snipPoints(l: Line): { pt: Vec2; root: boolean; s: number }[] {
    const w = this.world;
    const out: { pt: Vec2; root: boolean; s: number }[] = [];
    const at = (s: number) => {
      const i = Math.floor(s);
      const p = l.pts[i];
      const q = l.pts[Math.min(l.pts.length - 1, i + 1)];
      const f = s - i;
      return { x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f };
    };
    if (l.rootSpool && l.laid > ROOT_CUT_RANGE) {
      const s = Math.min(ROOT_CUT_RANGE - 0.6, l.laid - 0.5);
      out.push({ pt: at(s), root: true, s });
    }
    const sold = w.soldiersOf(l.id).filter((q) => q.s >= 0);
    if (sold.length) {
      const rear = Math.min(...sold.map((q) => q.s));
      // behind the column, but past any knot that would hold it
      const knotBefore = l.knots.filter((k) => k < rear).pop() ?? (l.anchorKnot ? 0 : -1);
      const s = Math.max(knotBefore + 0.6, rear - 1.6);
      if (s > 0.3 && s < l.laid && s < rear) out.push({ pt: at(s), root: false, s });
    }
    return out;
  }
}

export { KNOT_COST };
