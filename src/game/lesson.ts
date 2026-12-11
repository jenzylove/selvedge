import type { Side } from '../sim/constants';
import { dist, type Vec2 } from '../sim/geom';
import type { SimEvent } from '../sim/world';
import type { Battle } from './battle';

const ME: Side = 0;
const FOE: Side = 1;

type Step = 'arrive' | 'snip' | 'marching' | 'snipped' | 'pause' | 'route' | 'knot' | 'march' | 'cross' | 'hold' | 'done';

/**
 * The guided first battle on the River Ford. The Weaver's silk raiders march in, you cut them off,
 * then you pause, plan a knotted route to a holding and learn to go over at a crossing.
 * The rival general stays asleep until the lesson ends (or Tab skips it).
 */
export class Lesson {
  step: Step = 'arrive';
  private stepT = 0;
  private t = 0;
  private red = -1;
  private cutPt: Vec2 | null = null;
  private column = new Set<number>();
  private asked = false;
  private mine = -1;
  private savedPauses: number;
  private onKey = (e: KeyboardEvent) => {
    if (e.key === 'Tab' && this.step !== 'done') {
      e.preventDefault();
      this.finish();
    }
  };

  constructor(private b: Battle) {
    const w = b.world;
    b.general.enabled = false;
    this.savedPauses = b.pausesLeft;
    b.pausesLeft = Infinity;
    w.mods[FOE].speedMul = 0.5;
    window.addEventListener('keydown', this.onKey);

    // a long red silk line already on the march: over the top of the cloth and down at your spool
    const sp = w.spool(FOE);
    const raw: Vec2[] = [sp, { x: 57, y: 15 }, { x: 46, y: 12.5 }, { x: 36, y: 9 }, { x: 24, y: 5 }, { x: 15, y: 5 }, { x: 10, y: 9 }, { x: 9, y: 15 }, { x: 5.5, y: 19.5 }];
    const plan = w.planRoute(FOE, 'silk', raw, { budget: 9999 });
    if (!plan.valid) return;
    plan.soldiers = 24;
    w.sides[FOE].thread = plan.cost;
    const line = w.commitRoute(plan);
    w.sides[FOE].thread = 30;
    if (!line) return;
    this.red = line.id;
    const len = w.lineLen(line);
    const front = len - 16;
    const ss = w.soldiersOf(line.id);
    ss.forEach((s, i) => {
      if (i < 18) {
        s.s = front - i * 0.7;
        this.column.add(s.id);
      }
      else s.s = s.post = 4 + (ss.length - 1 - i) * 4; // a rear guard strung along the line near their spool
    });
    line.laid = front;
    line.version++;
    b.hud.prompt('The Weaver’s silk raiders are marching on your spool.', 'Tab skips the lesson');
  }

  private go(step: Step) {
    this.step = step;
    this.stepT = 0;
  }

  onEvent(e: SimEvent) {
    const w = this.b.world;
    if (this.step === 'done') return;
    if ((this.step === 'arrive' || this.step === 'snip' || this.step === 'marching') && e.type === 'route' && e.side === ME) {
      const l = w.lines.get(e.lineId);
      if (l?.target?.lineId === this.red) {
        this.go('marching');
        this.b.hud.prompt('Your footmen march out, stitching thread behind them.');
      }
    }
    if (e.type === 'unravel' && e.side === FOE && e.by === ME && this.step !== 'snipped' && ['arrive', 'snip', 'marching'].includes(this.step)) {
      w.mods[FOE].speedMul = 1;
      this.go('snipped');
      this.b.hud.prompt('One cut ends everything beyond it.');
    }
    if (this.step === 'route' && e.type === 'route' && e.side === ME) {
      this.mine = e.lineId;
      this.go('knot');
      this.b.hud.prompt('Press K, then click halfway along your line to tie a knot.', 'A cut behind a knot only unravels up to it.');
    }
    if (this.step === 'knot' && e.type === 'knot' && e.side === ME) {
      this.go('march');
      this.asked = this.b.paused;
      this.b.hud.prompt(this.b.paused ? 'Press Space to march.' : 'Your line is knotted. Watch the crossing ahead.');
    }
    if (this.step === 'cross' && e.type === 'cross' && e.side === ME) {
      this.b.togglePause(false);
      this.go('hold');
      this.b.hud.prompt('Yours is on top now. Their raiders are stuck at the crossing.', 'Take the holding.');
    }
    if (this.step === 'hold' && e.type === 'holding' && e.owner === ME) this.finish();
  }

  update(dt: number) {
    if (this.step === 'done') return;
    this.t += dt;
    if (!this.b.paused) this.stepT += dt;
    const w = this.b.world;
    const th = this.b.threads;
    let hint: Vec2[] | null = null;
    const red = w.lines.get(this.red);

    switch (this.step) {
      case 'arrive': {
        if (!red) {
          this.finish();
          break;
        }
        const col = w.soldiersOf(this.red).filter((s) => s.alive && this.column.has(s.id));
        const len = w.lineLen(red);
        const halted = col.length > 0 && col.every((s) => !s.moving) && col[0].s > len - 1;
        if (halted || this.stepT > 9) {
          const tail = Math.min(...col.map((s) => s.s), len);
          const cs = Math.max(2, tail - 3.5);
          const i = Math.floor(cs);
          const a = red.pts[i];
          const b2 = red.pts[Math.min(red.pts.length - 1, i + 1)];
          this.cutPt = { x: a.x + (b2.x - a.x) * (cs - i), y: a.y + (b2.y - a.y) * (cs - i) };
          this.go('snip');
          this.b.hud.prompt('Drag from your spool to the red thread.', 'Cut it behind their column.');
        }
        break;
      }
      case 'snip': {
        if (this.cutPt) {
          const sp = w.spool(ME);
          hint = [sp, { x: (sp.x + this.cutPt.x) / 2 - 1, y: (sp.y + this.cutPt.y) / 2 - 1.5 }, this.cutPt];
        }
        break;
      }
      case 'snipped':
        if (this.stepT > 3.2) {
          this.go('pause');
          this.b.hud.prompt('Now protect your own. Press Space to pause and plan.');
        }
        break;
      case 'pause':
        if (this.b.paused) {
          this.go('route');
          this.b.hud.prompt('Drag from your spool to the gold holding.', 'Time is stopped. Plan as long as you like.');
        }
        break;
      case 'route': {
        const sp = w.spool(ME);
        const h = [...w.holdings].sort((a, b) => dist(a.pos, sp) - dist(b.pos, sp))[0];
        if (h) hint = [sp, h.pos];
        break;
      }
      case 'knot': {
        const l = w.lines.get(this.mine);
        if (!l) {
          this.go('march');
          break;
        }
        const c = l.pts[Math.floor((l.pts.length - 1) / 2)];
        hint = [];
        for (let k = 0; k <= 12; k++) hint.push({ x: c.x + Math.cos((k / 12) * Math.PI * 2) * 0.9, y: c.y + Math.sin((k / 12) * Math.PI * 2) * 0.9 });
        break;
      }
      case 'march':
        if (this.b.paused) {
          if (this.stepT === 0 && !this.asked) {
            this.asked = true;
            this.b.hud.prompt('Press Space to march.');
          }
        } else if (this.stepT > 1.4) this.sendCrossingLine();
        break;
      case 'hold':
        if (this.stepT > 30 || !w.lines.get(this.mine)) this.finish();
        break;
      default:
        break;
    }
    th.showHint(hint, this.t);
  }

  /** The Weaver answers: a silk line from the end of the cut thread, laid over yours. */
  private sendCrossingLine() {
    const w = this.b.world;
    const mine = w.lines.get(this.mine);
    const stub = w.lines.get(this.red);
    if (!mine || !stub) return this.skipToHold();
    const len = mine.pts.length - 1;
    const lead = Math.max(0, ...w.soldiersOf(mine.id).filter((s) => s.alive).map((s) => s.s));
    const sP = Math.round(Math.min(len - 2, Math.max(lead + 5, len * 0.65)));
    if (sP < 2 || sP > len - 2) return this.skipToHold();
    const P = mine.pts[sP];
    const A = mine.pts[sP - 1];
    const B = mine.pts[sP + 1];
    const dl = Math.hypot(B.x - A.x, B.y - A.y) || 1;
    let n = { x: -(B.y - A.y) / dl, y: (B.x - A.x) / dl };
    const tip = stub.pts[stub.pts.length - 1];
    if ((tip.x - P.x) * n.x + (tip.y - P.y) * n.y < 0) n = { x: -n.x, y: -n.y };
    for (const far of [5, 7, 9]) {
      const raw = [tip, { x: P.x + n.x * 2.5, y: P.y + n.y * 2.5 }, { x: P.x - n.x * far, y: P.y - n.y * far }];
      const plan = w.planRoute(FOE, 'silk', raw, { budget: 9999 });
      if (!plan.valid || plan.target || !plan.crossings.some((c) => c.otherId === mine.id)) continue;
      plan.soldiers = 4;
      w.sides[FOE].thread = Math.max(w.sides[FOE].thread, plan.cost);
      const l = w.commitRoute(plan);
      if (!l) continue;
      for (const c of w.crossings) if ((c.a === l.id && c.b === mine.id) || (c.b === l.id && c.a === mine.id)) c.over = l.id;
      l.version++;
      mine.version++;
      this.b.togglePause(true);
      this.go('cross');
      this.b.hud.prompt('Their silk runs over your wool, so your footmen will stop there.', 'Click the crossing. Over pins them.');
      return;
    }
    this.skipToHold();
  }

  private skipToHold() {
    this.go('hold');
    this.b.hud.prompt('Take the gold holding.', 'Your line has to run through it.');
  }

  finish() {
    if (this.step === 'done') return;
    this.step = 'done';
    const b = this.b;
    b.world.mods[FOE].speedMul = 1;
    b.general.enabled = true;
    b.pausesLeft = this.savedPauses;
    if (b.paused) b.togglePause(false);
    b.threads.showHint(null, 0);
    b.hud.prompt(null);
    b.hud.banner('The River Ford', 'Panel 1 of 8 &middot; the Weaver wakes');
    setTimeout(() => b.hud.banner(null), 3200);
    window.removeEventListener('keydown', this.onKey);
  }

  dispose() {
    window.removeEventListener('keydown', this.onKey);
  }
}
