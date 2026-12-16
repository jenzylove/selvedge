import {
  BASE_INCOME, CAPTURE_SHARE, COLUMN_SPACING, CUT_REACH, DEFEND_RANGE, FIGHT_RANGE, FIGHT_TIME, GRID_H, GRID_W,
  GUARD_RESPAWN, GUARD_SALLY, GUARD_STRENGTH, GUARDS_PER_SPOOL, HOLD_TO_WIN, HOLDING_INCOME, HOLDING_RADIUS, KIND_STATS, KNOT_COST,
  LATE_HOLD, LAST_STITCH, LAST_STITCH_HOLD, MARCH_SPACING, OVER_COST, ROOT_CUT_RANGE, ROOT_WARD, ROOT_CUT_SLOW, UNRAVEL_REFUND, SOLDIER_CAP_PER_SIDE, SPOOL_CAP, START_THREAD, T_BLOCK, T_DENSE, T_LOOSE,
  UNDER_GAP, type Kind, type Side,
} from './constants';
import { chaikin, closestOnSeg, dist, dist2, pointAt, segIntersect, type Vec2 } from './geom';
import { buildTerrain, terrainAt, type PanelDef, type Terrain } from './panels';

export type ParentRef = { type: 'spool' } | { type: 'line'; id: number; idx: number } | { type: 'free' };

export interface Line {
  id: number;
  side: Side;
  kind: Kind;
  pts: Vec2[]; // route nodes ~1 span apart; pts[0] is the origin
  laid: number; // spans of thread actually stitched (0..len)
  knots: number[]; // sorted node indices
  anchorKnot: boolean; // a surviving piece held by a knot at its start
  parent: ParentRef;
  target: { lineId: number; s: number } | null; // the enemy thread this route's tip will snip
  cutTimer: number;
  born: number;
  rootSpool: boolean;
  alive: boolean;
  version: number; // bumps whenever geometry or laid length changes (renderer cache key)
}

export interface Soldier {
  id: number;
  side: Side;
  kind: Kind;
  lineId: number; // -1 for spool guards
  s: number; // arc position along the line (negative = still inside the spool/knot)
  post: number;
  x: number;
  y: number;
  heading: number;
  alive: boolean;
  engagedT: number;
  fighting: boolean;
  cutting: boolean;
  moving: boolean;
  strength: number;
  home?: Vec2;
}

export interface Crossing {
  id: number;
  a: number; // line id
  as: number; // arc position on a
  b: number;
  bs: number;
  over: number; // line id on top
  pos: Vec2;
}

export interface Holding {
  pos: Vec2;
  owner: -1 | Side;
  contested: boolean;
}

export interface Mods {
  cutSpeed: number; // multiplier on snip speed
  capBonus: number;
  indigo: boolean; // lines hidden in loose weave too
  knotCost: number;
  speedMul: number;
  woolBonus: number;
  incomeBonus: number;
  guards: number;
  goldDiscount: number;
  doubleKnot: boolean; // knots hold even against gold
  noRootWin?: boolean; // this side cannot win by a cut at the spool (the first battle's rival)
}

export const defaultMods = (): Mods => ({
  cutSpeed: 1, capBonus: 0, indigo: false, knotCost: KNOT_COST, speedMul: 1, woolBonus: 0, incomeBonus: 0,
  guards: GUARDS_PER_SPOOL, goldDiscount: 0, doubleKnot: false,
});

export interface SideState {
  thread: number;
  guardTimer: number;
  kindsUsed: Record<Kind, number>;
  stats: { cuts: number; unravelled: number; soldiersLost: number; threadSpent: number };
}

export type SimEvent =
  | { type: 'route'; side: Side; lineId: number; kind: Kind }
  | { type: 'snip'; side: Side; pos: Vec2; kind: Kind; retreat: boolean }
  | { type: 'unravel'; side: Side; kind: Kind; pts: Vec2[]; retreat: boolean; by: Side | -1; lost: number }
  | { type: 'fray'; side: Side; kind: Kind; pos: Vec2 }
  | { type: 'clash'; pos: Vec2; size: number }
  | { type: 'battle'; pos: Vec2; winner: Side | -1; size: number }
  | { type: 'knot'; side: Side; pos: Vec2 }
  | { type: 'cross'; side: Side; pos: Vec2 }
  | { type: 'holding'; index: number; owner: Side | -1 }
  | { type: 'cutStart'; side: Side; pos: Vec2; root: boolean }
  | { type: 'win'; side: Side; reason: 'root' | 'hold' | 'last' }
  | { type: 'ward' }
  | { type: 'late' }
  | { type: 'stitch' };

export interface RoutePlan {
  valid: boolean;
  reason: string;
  side: Side;
  kind: Kind;
  parent: ParentRef;
  pts: Vec2[];
  cost: number;
  clipped: 'none' | 'terrain' | 'thread' | 'edge';
  target: { lineId: number; s: number; pos: Vec2 } | null;
  crossings: { s: number; otherId: number; otherS: number; pos: Vec2; weOver: boolean }[];
  soldiers: number;
}

const kindCost = (k: Kind, m: Mods) => (k === 'gold' ? Math.max(1, KIND_STATS.gold.cost - m.goldDiscount) : KIND_STATS[k].cost);

export class World {
  panel: PanelDef;
  terrain: Terrain;
  time = 0;
  lines = new Map<number, Line>();
  soldiers: Soldier[] = [];
  crossings: Crossing[] = [];
  holdings: Holding[];
  holdTimer: [number, number] = [0, 0];
  sides: [SideState, SideState];
  mods: [Mods, Mods];
  events: SimEvent[] = [];
  winner: -1 | Side = -1;
  winReason: 'root' | 'hold' | 'last' | null = null;
  /** seconds the current leader has led since the last stitch */
  lastTimer: [number, number] = [0, 0];
  private nextId = 1;

  constructor(panel: PanelDef, mods?: [Mods, Mods]) {
    this.panel = panel;
    this.terrain = buildTerrain(panel);
    this.mods = mods ?? [defaultMods(), defaultMods()];
    this.holdings = panel.holdings.map((p) => ({ pos: { ...p }, owner: -1, contested: false }));
    const mk = (): SideState => ({
      thread: START_THREAD, guardTimer: 0,
      kindsUsed: { wool: 0, silk: 0, gold: 0 },
      stats: { cuts: 0, unravelled: 0, soldiersLost: 0, threadSpent: 0 },
    });
    this.sides = [mk(), mk()];
    for (const side of [0, 1] as Side[]) for (let i = 0; i < this.mods[side].guards; i++) this.spawnGuard(side, i);
  }

  id() {
    return this.nextId++;
  }

  cap(side: Side) {
    return SPOOL_CAP + this.mods[side].capBonus;
  }

  spool(side: Side): Vec2 {
    return this.panel.spools[side];
  }

  // ---------------------------------------------------------------- queries

  lineLen(l: Line) {
    return l.pts.length - 1;
  }

  soldiersOf(lineId: number) {
    return this.soldiers.filter((s) => s.alive && s.lineId === lineId);
  }

  armySize(side: Side) {
    let n = 0;
    for (const s of this.soldiers) if (s.alive && s.side === side && s.lineId >= 0) n++;
    return n;
  }

  holdingsOwned(side: Side) {
    return this.holdings.filter((h) => h.owner === side).length;
  }

  income(side: Side) {
    return BASE_INCOME + HOLDING_INCOME * this.holdingsOwned(side) + this.mods[side].incomeBonus;
  }

  /** True when this node of a line is hidden from the other side (dense weave; loose too with indigo dye). */
  nodeHidden(line: Line, idx: number): boolean {
    const p = line.pts[Math.max(0, Math.min(line.pts.length - 1, Math.round(idx)))];
    const t = terrainAt(this.terrain, p);
    return t === T_DENSE || (t === T_LOOSE && this.mods[line.side].indigo);
  }

  passable(p: Vec2): boolean {
    if (p.x < 0.3 || p.y < 0.3 || p.x > GRID_W - 0.3 || p.y > GRID_H - 0.3) return false;
    return terrainAt(this.terrain, p) !== T_BLOCK;
  }

  /** Nearest point on any laid enemy thread within `reach`. */
  nearestEnemyThread(side: Side, p: Vec2, reach: number) {
    let best: { lineId: number; s: number; pos: Vec2; d2: number } | null = null;
    const r2 = reach * reach;
    for (const l of this.lines.values()) {
      if (!l.alive || l.side === side || l.laid <= 0) continue;
      const maxI = Math.min(l.pts.length - 1, Math.ceil(l.laid));
      for (let i = 0; i < maxI; i++) {
        const a = l.pts[i];
        const b = l.pts[i + 1];
        const c = closestOnSeg(p, a, b);
        const s = i + c.t;
        if (s > l.laid) continue;
        if (c.d2 <= r2 && (!best || c.d2 < best.d2)) {
          best = { lineId: l.id, s, pos: { x: a.x + (b.x - a.x) * c.t, y: a.y + (b.y - a.y) * c.t }, d2: c.d2 };
        }
      }
    }
    return best;
  }

  /** Nearest laid node of one of `side`'s own lines. */
  nearestOwnNode(side: Side, p: Vec2, reach: number, planned = false) {
    let best: { line: Line; idx: number; d2: number } | null = null;
    const r2 = reach * reach;
    for (const l of this.lines.values()) {
      if (!l.alive || l.side !== side) continue;
      const maxI = planned ? l.pts.length - 2 : Math.min(l.pts.length - 1, Math.floor(l.laid + 1e-6));
      for (let i = 0; i <= maxI; i++) {
        const d = dist2(p, l.pts[i]);
        if (d <= r2 && (!best || d < best.d2)) best = { line: l, idx: i, d2: d };
      }
    }
    return best;
  }

  /** Where a new route may start: your spool, one of your knots, the tip of a finished line, or a holding you own. */
  findOrigin(side: Side, p: Vec2): { parent: ParentRef; point: Vec2; label: string } | null {
    // knots and tips first (most precise)
    let best: { parent: ParentRef; point: Vec2; label: string; d: number } | null = null;
    for (const l of this.lines.values()) {
      if (!l.alive || l.side !== side) continue;
      const cand: { idx: number; label: string }[] = l.knots.map((k) => ({ idx: k, label: 'knot' }));
      if (l.anchorKnot) cand.push({ idx: 0, label: 'knot' });
      const len = this.lineLen(l);
      if (l.laid >= len - 1e-6 && !l.target) cand.push({ idx: len, label: 'tip' });
      for (const c of cand) {
        const d = dist(p, l.pts[c.idx]);
        if (d <= 1.5 && (!best || d < best.d)) best = { parent: { type: 'line', id: l.id, idx: c.idx }, point: { ...l.pts[c.idx] }, label: c.label, d };
      }
    }
    if (best) return best;
    const sp = this.spool(side);
    if (dist(p, sp) <= 2.2) return { parent: { type: 'spool' }, point: { ...sp }, label: 'spool' };
    for (const h of this.holdings) {
      if (h.owner !== side || dist(p, h.pos) > HOLDING_RADIUS + 0.4) continue;
      const n = this.nearestOwnNode(side, h.pos, HOLDING_RADIUS + 0.3);
      if (n) return { parent: { type: 'line', id: n.line.id, idx: n.idx }, point: { ...n.line.pts[n.idx] }, label: 'holding' };
    }
    return null;
  }

  // ---------------------------------------------------------------- planning

  planRoute(side: Side, kind: Kind, raw: Vec2[], opts: { smooth?: boolean; budget?: number } = {}): RoutePlan {
    const plan: RoutePlan = {
      valid: false, reason: '', side, kind, parent: { type: 'spool' }, pts: [], cost: 0, clipped: 'none',
      target: null, crossings: [], soldiers: 0,
    };
    if (raw.length < 1) return { ...plan, reason: 'empty' };
    const origin = this.findOrigin(side, raw[0]);
    if (!origin) return { ...plan, reason: 'Start on a glowing ring: your spool, the end of a finished thread, a knot, or a holding you own.' };
    plan.parent = origin.parent;
    let path = [origin.point, ...raw.slice(1).filter((p) => dist(p, origin.point) > 0.4)];
    if (path.length < 2) return { ...plan, pts: [origin.point], reason: 'too short' };
    if (opts.smooth !== false) path = chaikin(path, 2);
    path[0] = origin.point;

    // walk the path in 1-span steps, stopping at the cloth's edge or a blocked patch
    const pts: Vec2[] = [origin.point];
    const per = kindCost(kind, this.mods[side]);
    const budget = opts.budget ?? this.sides[side].thread;
    const maxSpans = Math.floor(budget / per + 1e-6);
    let acc = 0;
    let prev = origin.point;
    outer: for (let i = 1; i < path.length; i++) {
      const a = path[i - 1];
      const b = path[i];
      const segLen = dist(a, b);
      if (segLen < 1e-6) continue;
      let d = 1 - acc;
      while (d <= segLen + 1e-9) {
        const q = { x: a.x + ((b.x - a.x) * d) / segLen, y: a.y + ((b.y - a.y) * d) / segLen };
        if (!this.passable(q)) {
          plan.clipped = q.x < 0.3 || q.y < 0.3 || q.x > GRID_W - 0.3 || q.y > GRID_H - 0.3 ? 'edge' : 'terrain';
          break outer;
        }
        if (pts.length - 1 >= maxSpans) {
          plan.clipped = 'thread';
          break outer;
        }
        pts.push(q);
        prev = q;
        d += 1;
      }
      acc = segLen - (d - 1);
      if (i === path.length - 1 && acc > 0.35 && plan.clipped === 'none') {
        // keep the final partial step if it's meaningful and affordable
        if (this.passable(b) && pts.length - 1 < maxSpans) {
          pts.push({ ...b });
          prev = b;
        }
      }
    }
    void prev;
    if (pts.length < 3) {
      plan.pts = pts;
      plan.reason = plan.clipped === 'thread' ? 'Not enough thread on your spool.' : 'Draw a longer route.';
      return plan;
    }

    // a route whose tip rests on an enemy thread is an order to cut it
    const tip = pts[pts.length - 1];
    const t = this.nearestEnemyThread(side, tip, CUT_REACH + 0.25);
    if (t) {
      pts[pts.length - 1] = { ...t.pos };
      plan.target = { lineId: t.lineId, s: t.s, pos: t.pos };
    }

    // crossings with enemy threads (laid or still planned)
    for (const l of this.lines.values()) {
      if (!l.alive || l.side === side) continue;
      for (let i = 0; i < pts.length - 1; i++) {
        for (let j = 0; j < l.pts.length - 1; j++) {
          const hit = segIntersect(pts[i], pts[i + 1], l.pts[j], l.pts[j + 1]);
          if (!hit) continue;
          const s = i + hit.t;
          const os = j + hit.u;
          const pos = { x: pts[i].x + (pts[i + 1].x - pts[i].x) * hit.t, y: pts[i].y + (pts[i + 1].y - pts[i].y) * hit.t };
          if (plan.target && plan.target.lineId === l.id && dist(pos, plan.target.pos) < 1.2) continue;
          if (s < 0.3) continue;
          const weOver = kind === 'gold' && l.kind !== 'gold';
          plan.crossings.push({ s, otherId: l.id, otherS: os, pos, weOver });
        }
      }
    }

    plan.pts = pts;
    plan.cost = (pts.length - 1) * per;
    const room = SOLDIER_CAP_PER_SIDE - this.armySize(side);
    plan.soldiers = Math.min(room, Math.max(1, Math.round((pts.length - 1) / MARCH_SPACING)));
    if (plan.soldiers <= 0) {
      plan.reason = 'Your army is at full strength.';
      return plan;
    }
    plan.valid = true;
    return plan;
  }

  commitRoute(plan: RoutePlan): Line | null {
    if (!plan.valid) return null;
    const side = plan.side;
    if (this.sides[side].thread + 1e-6 < plan.cost) return null;
    this.sides[side].thread -= plan.cost;
    this.sides[side].stats.threadSpent += plan.cost;
    this.sides[side].kindsUsed[plan.kind] += plan.pts.length - 1;
    const line: Line = {
      id: this.id(), side, kind: plan.kind, pts: plan.pts.map((p) => ({ ...p })), laid: 0, knots: [], anchorKnot: false,
      parent: plan.parent, target: plan.target ? { lineId: plan.target.lineId, s: plan.target.s } : null, cutTimer: 0,
      born: this.time, rootSpool: plan.parent.type === 'spool', alive: true, version: 0,
    };
    this.lines.set(line.id, line);
    const len = this.lineLen(line);
    const str = KIND_STATS[plan.kind].strength + (plan.kind === 'wool' ? this.mods[side].woolBonus : 0);
    for (let i = 0; i < plan.soldiers; i++) {
      this.soldiers.push({
        id: this.id(), side, kind: plan.kind, lineId: line.id, s: -i * MARCH_SPACING, post: Math.max(0.3, len - i * COLUMN_SPACING),
        x: line.pts[0].x, y: line.pts[0].y, heading: 0, alive: true, engagedT: 0, fighting: false, cutting: false, moving: true,
        strength: str,
      });
    }
    for (const c of plan.crossings) {
      const other = this.lines.get(c.otherId);
      if (!other) continue;
      const over = c.weOver ? line.id : other.id;
      this.crossings.push({ id: this.id(), a: line.id, as: c.s, b: other.id, bs: c.otherS, over, pos: c.pos });
    }
    this.events.push({ type: 'route', side, lineId: line.id, kind: plan.kind });
    return line;
  }

  // ---------------------------------------------------------------- orders

  tieKnot(side: Side, p: Vec2): boolean {
    const cost = this.mods[side].knotCost;
    if (this.sides[side].thread < cost) return false;
    // a knot can go anywhere on your own line, stitched or still planned (that's what pausing is for)
    const n = this.nearestOwnNode(side, p, 1.0, true);
    if (!n || n.idx < 1) return false;
    const l = n.line;
    if (l.knots.includes(n.idx) || (l.anchorKnot && n.idx === 0)) return false;
    l.knots.push(n.idx);
    l.knots.sort((a, b) => a - b);
    l.version++;
    this.sides[side].thread -= cost;
    this.sides[side].stats.threadSpent += cost;
    this.events.push({ type: 'knot', side, pos: { ...l.pts[n.idx] } });
    return true;
  }

  crossingNear(p: Vec2, reach = 1.0): Crossing | null {
    let best: Crossing | null = null;
    let bd = reach * reach;
    for (const c of this.crossings) {
      const d = dist2(p, c.pos);
      if (d <= bd) {
        bd = d;
        best = c;
      }
    }
    return best;
  }

  /** Pay to lay your thread over the enemy's at a crossing. Gold always stays on top of anything but gold. */
  flipCrossing(side: Side, p: Vec2): boolean {
    const c = this.crossingNear(p);
    if (!c) return false;
    const a = this.lines.get(c.a);
    const b = this.lines.get(c.b);
    if (!a || !b) return false;
    const mine = a.side === side ? a : b.side === side ? b : null;
    const theirs = mine === a ? b : a;
    if (!mine || c.over === mine.id) return false;
    if (theirs.kind === 'gold' && mine.kind !== 'gold') return false;
    if (this.sides[side].thread < OVER_COST) return false;
    this.sides[side].thread -= OVER_COST;
    this.sides[side].stats.threadSpent += OVER_COST;
    c.over = mine.id;
    mine.version++;
    theirs.version++;
    this.events.push({ type: 'cross', side, pos: { ...c.pos } });
    return true;
  }

  /** Right-click: cut your own line to pull back. The thread winds home. */
  retreat(side: Side, p: Vec2): boolean {
    const n = this.nearestOwnNode(side, p, 0.9);
    if (!n) return false;
    const idx = Math.max(1, n.idx);
    if (idx >= this.lineLen(n.line) && n.line.laid >= this.lineLen(n.line) && !n.line.target) {
      // clicking the very tip trims the last span
      this.sever(n.line, Math.max(1, idx - 1), { kind: 'retreat', side });
      return true;
    }
    this.sever(n.line, idx, { kind: 'retreat', side });
    return true;
  }

  // ---------------------------------------------------------------- severing

  sever(line: Line, sAt: number, cause: { kind: 'enemy'; side: Side; cutter: Kind } | { kind: 'retreat'; side: Side }) {
    if (!line.alive) return;
    const len = this.lineLen(line);
    const c = Math.max(0, Math.min(len, Math.round(sAt)));
    const enemy = cause.kind === 'enemy';
    const ignoresKnots = enemy && cause.cutter === 'gold' && !this.mods[line.side].doubleKnot;
    const knot = !enemy || ignoresKnots ? undefined : line.knots.find((k) => k > c);
    const end = knot ?? len;
    const per = kindCost(line.kind, this.mods[line.side]);
    const owner = line.side;

    if (enemy && line.rootSpool && c <= ROOT_CUT_RANGE && this.winner === -1 && this.time >= ROOT_WARD && !this.mods[cause.side].noRootWin) {
      this.winner = cause.side;
      this.winReason = 'root';
      this.events.push({ type: 'win', side: cause.side, reason: 'root' });
    }

    // the thread that springs loose
    const laidEnd = Math.min(line.laid, end);
    const loose: Vec2[] = [];
    if (laidEnd > c) {
      for (let i = c; i <= Math.floor(laidEnd); i++) loose.push({ ...line.pts[i] });
      const frac = laidEnd - Math.floor(laidEnd);
      if (frac > 0.05) loose.push(pointAt(line.pts, laidEnd));
    }
    const looseLen = Math.max(0, laidEnd - c);
    const unlaidRefund = knot === undefined ? Math.max(0, len - Math.max(c, line.laid)) * per : 0;
    this.sides[owner].thread = Math.min(this.cap(owner), this.sides[owner].thread + unlaidRefund);
    if (enemy) {
      const s = this.sides[cause.side];
      s.thread = Math.min(this.cap(cause.side), s.thread + looseLen * per * CAPTURE_SHARE);
      // the loose thread partly winds home, so one bad cut hurts without ending the war
      this.sides[owner].thread = Math.min(this.cap(owner), this.sides[owner].thread + looseLen * per * UNRAVEL_REFUND);
      this.sides[owner].stats.unravelled += looseLen;
      this.events.push({ type: 'snip', side: cause.side, pos: pointAt(line.pts, c), kind: cause.cutter, retreat: false });
    } else {
      this.sides[owner].thread = Math.min(this.cap(owner), this.sides[owner].thread + looseLen * per);
      this.events.push({ type: 'snip', side: owner, pos: pointAt(line.pts, c), kind: line.kind, retreat: true });
    }
    const unravelEv: SimEvent | null = loose.length >= 2 ? { type: 'unravel', side: owner, kind: line.kind, pts: loose, retreat: !enemy, by: enemy ? cause.side : -1, lost: 0 } : null;
    if (unravelEv) this.events.push(unravelEv);

    // a knot keeps everything beyond it: split it off as its own piece
    let survivor: Line | null = null;
    if (knot !== undefined && knot < len) {
      survivor = {
        id: this.id(), side: owner, kind: line.kind, pts: line.pts.slice(knot).map((p) => ({ ...p })),
        laid: Math.max(0, line.laid - knot), knots: line.knots.filter((k) => k > knot).map((k) => k - knot), anchorKnot: true,
        parent: { type: 'free' }, target: line.target, cutTimer: line.cutTimer, born: line.born, rootSpool: false, alive: true,
        version: 0,
      };
      this.lines.set(survivor.id, survivor);
    }

    // soldiers
    for (const s of this.soldiers) {
      if (!s.alive || s.lineId !== line.id) continue;
      if (survivor && s.s >= (knot as number)) {
        s.lineId = survivor.id;
        s.s -= knot as number;
        s.post -= knot as number;
      } else if (s.s >= c - 1e-6 && s.s > 0) {
        this.killSoldier(s, true);
        if (unravelEv && unravelEv.type === 'unravel') unravelEv.lost++;
      }
    }

    // children
    for (const ch of [...this.lines.values()]) {
      if (!ch.alive || ch.parent.type !== 'line' || ch.parent.id !== line.id) continue;
      const pi = ch.parent.idx;
      if (pi >= c && (knot === undefined || pi < knot)) {
        this.sever(ch, 0, cause);
        if (ch.alive) ch.parent = { type: 'free' };
      } else if (survivor && knot !== undefined && pi >= knot) {
        ch.parent = { type: 'line', id: survivor.id, idx: pi - knot };
      }
    }

    // crossings and targets pointing at the removed part
    this.crossings = this.crossings.filter((x) => {
      for (const which of ['a', 'b'] as const) {
        const id = which === 'a' ? x.a : x.b;
        if (id !== line.id) continue;
        const sOn = which === 'a' ? x.as : x.bs;
        if (sOn >= c && (knot === undefined || sOn < knot)) return false;
        if (survivor && knot !== undefined && sOn >= knot) {
          if (which === 'a') {
            x.a = survivor.id;
            x.as -= knot;
          } else {
            x.b = survivor.id;
            x.bs -= knot;
          }
          if (x.over === line.id) x.over = survivor.id;
        }
      }
      return true;
    });
    for (const other of this.lines.values()) {
      if (!other.target || other.target.lineId !== line.id) continue;
      const ts = other.target.s;
      if (ts >= c - 0.5 && (knot === undefined || ts < knot)) {
        other.target = null;
        other.cutTimer = 0;
      } else if (survivor && knot !== undefined && ts >= knot) {
        other.target = { lineId: survivor.id, s: ts - knot };
      }
    }

    // truncate the original
    line.pts = line.pts.slice(0, c + 1);
    line.laid = Math.min(line.laid, c);
    line.knots = line.knots.filter((k) => k < c);
    line.target = null;
    line.cutTimer = 0;
    line.version++;
    if (line.pts.length < 2 || line.laid <= 0.01 && c === 0) this.removeLine(line);
    else this.repost(line);
    if (survivor) this.repost(survivor);
  }

  private removeLine(line: Line) {
    line.alive = false;
    this.lines.delete(line.id);
    for (const s of this.soldiers) if (s.alive && s.lineId === line.id) this.killSoldier(s, s.s > 0);
    this.crossings = this.crossings.filter((x) => x.a !== line.id && x.b !== line.id);
    for (const ch of this.lines.values()) if (ch.parent.type === 'line' && ch.parent.id === line.id) ch.parent = { type: 'free' };
  }

  private repost(line: Line) {
    const len = this.lineLen(line);
    const ss = this.soldiers.filter((s) => s.alive && s.lineId === line.id).sort((a, b) => b.s - a.s);
    ss.forEach((s, i) => (s.post = Math.max(0.3, len - i * COLUMN_SPACING)));
  }

  private killSoldier(s: Soldier, visible: boolean) {
    if (!s.alive) return;
    s.alive = false;
    this.sides[s.side].stats.soldiersLost++;
    if (visible) this.events.push({ type: 'fray', side: s.side, kind: s.kind, pos: { x: s.x, y: s.y } });
  }

  private spawnGuard(side: Side, i: number) {
    const sp = this.spool(side);
    const ang = (i / Math.max(1, this.mods[side].guards)) * Math.PI * 2 + 0.6;
    let home = { x: sp.x + Math.cos(ang) * 1.6, y: sp.y + Math.sin(ang) * 1.6 };
    home = { x: Math.max(0.6, Math.min(GRID_W - 0.6, home.x)), y: Math.max(0.6, Math.min(GRID_H - 0.6, home.y)) };
    this.soldiers.push({
      id: this.id(), side, kind: 'wool', lineId: -1, s: 0, post: 0, x: home.x, y: home.y, heading: 0, alive: true,
      engagedT: 0, fighting: false, cutting: false, moving: false, strength: GUARD_STRENGTH, home,
    });
  }

  // ---------------------------------------------------------------- tick

  step(dt: number) {
    if (this.winner !== -1) return;
    const before = this.time;
    this.time += dt;
    if (before < ROOT_WARD && this.time >= ROOT_WARD) this.events.push({ type: 'ward' });
    if (before < LATE_HOLD && this.time >= LATE_HOLD) this.events.push({ type: 'late' });
    if (before < LAST_STITCH && this.time >= LAST_STITCH) this.events.push({ type: 'stitch' });
    this.economy(dt);
    this.march(dt);
    this.fights(dt);
    this.cuts(dt);
    this.updateHoldings(dt);
    this.guards(dt);
    if (this.soldiers.length > 600) this.soldiers = this.soldiers.filter((s) => s.alive);
  }

  private economy(dt: number) {
    for (const side of [0, 1] as Side[]) {
      const st = this.sides[side];
      st.thread = Math.min(this.cap(side), st.thread + this.income(side) * dt);
    }
  }

  private march(dt: number) {
    const byLine = new Map<number, Soldier[]>();
    for (const s of this.soldiers) {
      if (!s.alive || s.lineId < 0) continue;
      let arr = byLine.get(s.lineId);
      if (!arr) byLine.set(s.lineId, (arr = []));
      arr.push(s);
    }
    for (const line of [...this.lines.values()]) {
      if (!line.alive) continue;
      const len = this.lineLen(line);
      const ss = (byLine.get(line.id) ?? []).sort((a, b) => b.s - a.s);
      // under-crossings pin this line's soldiers
      const unders: number[] = [];
      for (const c of this.crossings) {
        if (c.over === line.id) continue;
        const sOn = c.a === line.id ? c.as : c.b === line.id ? c.bs : -1;
        if (sOn >= 0) unders.push(sOn);
      }
      const baseSpeed = KIND_STATS[line.kind].speed * this.mods[line.side].speedMul;
      let ahead = Infinity;
      for (const s of ss) {
        let limit = Math.min(s.post, ahead - COLUMN_SPACING);
        for (const u of unders) if (s.s <= u) limit = Math.min(limit, u - UNDER_GAP);
        const startS = s.s;
        if (!s.fighting && s.s < limit) {
          const here = pointAt(line.pts, Math.max(0, s.s));
          const slow = terrainAt(this.terrain, here) === T_LOOSE ? 0.5 : 1;
          s.s = Math.min(limit, s.s + baseSpeed * slow * dt);
        }
        s.moving = s.s > startS + 1e-5;
        const p = pointAt(line.pts, Math.max(0, s.s));
        const q = pointAt(line.pts, Math.max(0, s.s) + 0.3);
        if (Math.hypot(q.x - p.x, q.y - p.y) > 1e-4) s.heading = Math.atan2(q.y - p.y, q.x - p.x);
        s.x = p.x;
        s.y = p.y;
        ahead = s.s;
      }
      const lead = ss[0];
      const before = line.laid;
      if (lead) line.laid = Math.max(line.laid, Math.min(len, lead.s));
      if (line.laid !== before) line.version++;
      if (!lead && line.laid < len - 1e-3) {
        // the army died before finishing its route: unstitched thread winds back
        const per = kindCost(line.kind, this.mods[line.side]);
        const keep = Math.floor(line.laid);
        this.sides[line.side].thread = Math.min(this.cap(line.side), this.sides[line.side].thread + (len - keep) * per);
        if (keep < 1) {
          this.removeLine(line);
        } else {
          line.pts = line.pts.slice(0, keep + 1);
          line.knots = line.knots.filter((k) => k < keep); // knots on thread that wound back go with it
          line.laid = keep;
          line.target = null;
          line.version++;
          this.crossings = this.crossings.filter((c) => !((c.a === line.id && c.as > keep) || (c.b === line.id && c.bs > keep)));
        }
      }
    }
    // spool guards: sally out at anything that comes near the spool, then walk back home
    for (const s of this.soldiers) {
      if (!s.alive || s.lineId >= 0 || !s.home) continue;
      const sp = this.spool(s.side);
      let foe: Soldier | null = null;
      let best = Infinity;
      for (const o of this.soldiers) {
        if (!o.alive || o.side === s.side || (o.lineId >= 0 && o.s < 0)) continue;
        const dSp = (o.x - sp.x) ** 2 + (o.y - sp.y) ** 2;
        if (dSp > GUARD_SALLY * GUARD_SALLY) continue;
        const d = (o.x - s.x) ** 2 + (o.y - s.y) ** 2;
        if (d < best) {
          best = d;
          foe = o;
        }
      }
      const goal = foe ? { x: foe.x, y: foe.y } : s.home;
      const dx = goal.x - s.x;
      const dy = goal.y - s.y;
      const d = Math.hypot(dx, dy);
      const stop = foe ? FIGHT_RANGE * 0.7 : 0.02;
      if (d > stop && !s.fighting) {
        const step = Math.min(d - stop, KIND_STATS.wool.speed * dt);
        s.x += (dx / d) * step;
        s.y += (dy / d) * step;
        s.heading = Math.atan2(dy, dx);
        s.moving = true;
      } else s.moving = false;
    }
  }

  private fights(dt: number) {
    const live = this.soldiers.filter((s) => s.alive && (s.lineId < 0 || s.s >= 0));
    const n = live.length;
    const parent = new Int32Array(n).map((_, i) => i);
    const find = (i: number): number => {
      while (parent[i] !== i) i = parent[i] = parent[parent[i]];
      return i;
    };
    const unite = (a: number, b: number) => {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent[ra] = rb;
    };
    const grid = new Map<number, number[]>();
    const key = (x: number, y: number) => (Math.floor(x) + 4) * 1000 + Math.floor(y) + 4;
    live.forEach((s, i) => {
      const k = key(s.x, s.y);
      let a = grid.get(k);
      if (!a) grid.set(k, (a = []));
      a.push(i);
    });
    const opposed = new Uint8Array(n);
    const r2 = FIGHT_RANGE * FIGHT_RANGE;
    for (let i = 0; i < n; i++) {
      const s = live[i];
      const gx = Math.floor(s.x);
      const gy = Math.floor(s.y);
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++) {
          const cell = grid.get((gx + dx + 4) * 1000 + gy + dy + 4);
          if (!cell) continue;
          for (const j of cell) {
            if (j <= i) continue;
            const o = live[j];
            if ((s.x - o.x) ** 2 + (s.y - o.y) ** 2 > r2) continue;
            unite(i, j);
            if (o.side !== s.side) opposed[i] = opposed[j] = 1;
          }
        }
    }
    const clusters = new Map<number, number[]>();
    for (let i = 0; i < n; i++) {
      const r = find(i);
      let a = clusters.get(r);
      if (!a) clusters.set(r, (a = []));
      a.push(i);
    }
    for (const s of live) s.fighting = false;
    for (const members of clusters.values()) {
      if (!members.some((i) => opposed[i])) {
        for (const i of members) live[i].engagedT = 0;
        continue;
      }
      let maxT = 0;
      const str = [0, 0];
      let cx = 0;
      let cy = 0;
      for (const i of members) {
        const s = live[i];
        if (s.engagedT === 0) {
          // first frame of a fight
        }
        s.fighting = true;
        s.engagedT += dt;
        maxT = Math.max(maxT, s.engagedT);
        str[s.side] += s.strength;
        cx += s.x;
        cy += s.y;
      }
      const pos = { x: cx / members.length, y: cy / members.length };
      if (maxT <= dt + 1e-6) this.events.push({ type: 'clash', pos, size: members.length });
      if (maxT >= FIGHT_TIME) {
        const winner: Side | -1 = str[0] > str[1] ? 0 : str[1] > str[0] ? 1 : -1;
        for (const i of members) {
          const s = live[i];
          if (winner === -1 || s.side !== winner) this.killSoldier(s, true);
          else {
            s.engagedT = 0;
            s.fighting = false;
          }
        }
        this.events.push({ type: 'battle', pos, winner, size: members.length });
      }
    }
  }

  private cuts(dt: number) {
    for (const line of this.lines.values()) {
      if (!line.alive || !line.target) continue;
      const len = this.lineLen(line);
      const ss = this.soldiers.filter((s) => s.alive && s.lineId === line.id);
      let lead: Soldier | null = null;
      for (const s of ss) if (!lead || s.s > lead.s) lead = s;
      for (const s of ss) s.cutting = false;
      if (!lead || lead.s < len - 0.08 || lead.fighting) {
        line.cutTimer = 0;
        continue;
      }
      const tl = this.lines.get(line.target.lineId);
      if (!tl || !tl.alive || tl.laid < line.target.s - 0.05) {
        if (!tl || !tl.alive) line.target = null;
        line.cutTimer = 0;
        continue;
      }
      const cp = pointAt(tl.pts, line.target.s);
      const dr2 = DEFEND_RANGE * DEFEND_RANGE;
      const defended = this.soldiers.some(
        (o) => o.alive && o.side === tl.side && (o.lineId < 0 || o.s >= 0) && (o.x - cp.x) ** 2 + (o.y - cp.y) ** 2 <= dr2,
      );
      if (defended) {
        line.cutTimer = 0;
        continue;
      }
      const atRoot = tl.rootSpool && line.target.s <= ROOT_CUT_RANGE;
      if (line.cutTimer === 0) this.events.push({ type: 'cutStart', side: line.side, pos: cp, root: atRoot });
      lead.cutting = true;
      line.cutTimer += dt * this.mods[line.side].cutSpeed;
      if (line.cutTimer >= KIND_STATS[line.kind].cutTime * (atRoot ? ROOT_CUT_SLOW : 1)) {
        const target = line.target;
        line.target = null;
        line.cutTimer = 0;
        line.version++;
        this.sides[line.side].stats.cuts++;
        this.sever(tl, target.s, { kind: 'enemy', side: line.side, cutter: line.kind });
      }
    }
  }

  private updateHoldings(dt: number) {
    const r2 = HOLDING_RADIUS * HOLDING_RADIUS;
    this.holdings.forEach((h, idx) => {
      const present = [false, false];
      for (const l of this.lines.values()) {
        if (!l.alive || present[l.side]) continue;
        const maxI = Math.min(l.pts.length - 1, Math.floor(l.laid + 1e-6));
        for (let i = 0; i <= maxI; i++) {
          if (dist2(l.pts[i], h.pos) <= r2) {
            present[l.side] = true;
            break;
          }
        }
      }
      if (present[0] && present[1] && this.time >= LATE_HOLD) {
        // A long stand-off: the side with clearly more soldiers on the holding takes it.
        const n = [0, 0];
        for (const s of this.soldiers) if (s.alive && s.lineId >= 0 && dist2(s, h.pos) <= r2 * 4) n[s.side]++;
        if (n[0] >= 2 * n[1] + 1) present[1] = false;
        else if (n[1] >= 2 * n[0] + 1) present[0] = false;
      }
      const owner: -1 | Side = present[0] && !present[1] ? 0 : present[1] && !present[0] ? 1 : -1;
      h.contested = present[0] && present[1];
      if (owner !== h.owner) {
        h.owner = owner;
        this.events.push({ type: 'holding', index: idx, owner });
      }
    });
    const held = (side: Side) => this.holdings.filter((h) => h.owner === side && !h.contested).length;
    for (const side of [0, 1] as Side[]) {
      const late = this.time >= LATE_HOLD && held(side) >= 2 && held(side) > held((1 - side) as Side);
      if (this.holdings.every((h) => h.owner === side) || late) {
        if (this.time >= ROOT_WARD) this.holdTimer[side] += dt;
        if (this.holdTimer[side] >= HOLD_TO_WIN && this.winner === -1) {
          this.winner = side;
          this.winReason = 'hold';
          this.events.push({ type: 'win', side, reason: 'hold' });
        }
      } else this.holdTimer[side] = 0;
    }
    if (this.time >= LAST_STITCH && this.winner === -1) {
      const dh = held(0) - held(1);
      const da = this.armySize(0) - this.armySize(1);
      const dt2 = Math.floor(this.sides[0].thread) - Math.floor(this.sides[1].thread);
      const dl = this.sides[1].stats.soldiersLost - this.sides[0].stats.soldiersLost;
      // more holdings, then the bigger army, then more thread, then fewer lost; a dead level field goes to the rival
      const lead: Side = [dh, da, dt2, dl].map((d) => (d > 0 ? 0 : d < 0 ? 1 : -1)).find((x) => x !== -1) as Side | undefined ?? 1;
      for (const side of [0, 1] as Side[]) this.lastTimer[side] = side === lead ? this.lastTimer[side] + dt : 0;
      if (this.lastTimer[lead] >= LAST_STITCH_HOLD) {
        this.winner = lead;
        this.winReason = 'last';
        this.events.push({ type: 'win', side: lead, reason: 'last' });
      }
    }
  }

  private guards(dt: number) {
    for (const side of [0, 1] as Side[]) {
      const have = this.soldiers.filter((s) => s.alive && s.side === side && s.lineId < 0).length;
      const st = this.sides[side];
      if (have < this.mods[side].guards) {
        st.guardTimer += dt;
        if (st.guardTimer >= GUARD_RESPAWN) {
          st.guardTimer = 0;
          this.spawnGuard(side, have);
        }
      } else st.guardTimer = 0;
    }
  }

  drainEvents(): SimEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }
}

export const T_BLOCK_CODE = T_BLOCK;
