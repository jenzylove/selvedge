import { OVER_COST, TICK, type Side } from '../sim/constants';
import { dist, type Vec2 } from '../sim/geom';
import type { PanelDef } from '../sim/panels';
import { GENERAL_NAMES } from '../sim/panels';
import { World, type Mods, type RoutePlan } from '../sim/world';
import { Board } from '../render/board';
import { Fx } from '../render/fx';
import { SoldierLayer } from '../render/soldiers';
import type { Stage } from '../render/stage';
import { ThreadLayer } from '../render/threads';
import type { Hud, Tool } from '../ui/hud';
import { General } from './ai';
import { Lesson } from './lesson';
import { Zips } from './zips';
import { platform } from '../platform';
import { narrKey } from './narration';
import { sfx } from '../audio/sfx';
import { TAUNTS, tauntKey, type TauntEvent } from './taunts';

export interface BattleResult {
  won: boolean;
  reason: 'root' | 'hold' | 'last' | 'quit';
  time: number;
  world: World;
  /** loose thread from every snip, for the tapestry */
  unravels: { side: Side; pts: Vec2[] }[];
}

export interface BattleOpts {
  panel: PanelDef;
  level: 0 | 1 | 2;
  mods?: [Mods, Mods];
  onEnd: (r: BattleResult) => void;
  /** a scripted battle (the tutorial) drives the rival itself */
  noAi?: boolean;
  /** the title screen: two generals play each other behind the menu */
  demo?: boolean;
  /** run the guided first battle (River Ford, campaign only) */
  lesson?: boolean;
  /** the practice round before the first real battle: a gentle rival */
  practice?: boolean;
  /** the narrator's opening line for this panel (campaign and daily) */
  narrate?: string;
}

const ME: Side = 0;
const FOE: Side = 1;

/** One battle on one panel: the world, the rival general, the drawn layers and the player's hands. */
export class Battle {
  world: World;
  general: General;
  /** debug only: a general playing your side, for screenshots */
  ally: General | null = null;
  board: Board;
  threads = new ThreadLayer();
  soldiers = new SoldierLayer();
  fx = new Fx();
  tool: Tool = 'wool';
  paused = false;
  timeScale = 1;
  private slowT = 0;
  private slowLen = 0.7;
  private zips = new Zips();
  /** the most of theirs one of your snips unravelled, for the board */
  private bestCut = 0;
  private counts: { el: HTMLElement; at: Vec2; wait: number; age: number }[] = [];
  private acc = 0;
  private t = 0;
  private drawing: { raw: Vec2[]; plan: RoutePlan | null } | null = null;
  private panning: { x: number; y: number; moved: boolean } | null = null;
  private mouse = { x: 0, y: 0, p: null as Vec2 | null };
  private ended = false;
  private endTimer = -1;
  private listeners: [EventTarget, string, EventListener][] = [];
  /** hooks for the tutorial */
  onEvent?: (e: ReturnType<World['drainEvents']>[number]) => void;
  allowPause = true;
  inputLocked = false;
  pausesLeft = Infinity;
  lesson: Lesson | null = null;
  unravels: { side: Side; pts: Vec2[] }[] = [];
  private tauntAt = -99;
  private saidStart = false;
  private saidNarr = false;
  private saidHalf = [false, false];

  constructor(public stage: Stage, public hud: Hud, public opts: BattleOpts) {
    this.world = new World(opts.panel, opts.mods);
    const first = !!opts.practice; // the practice round: a slow rival on half thread that cannot win at your spool
    this.general = new General(this.world, FOE, opts.panel.general, first || opts.panel.index === 0 ? 0 : opts.level, (opts.panel.index + 1) * 977); // the first real battle is a step up from practice, not a cliff
    if (first) {
      this.general.noRoot = true;
      this.general.thinkMul = 3;
      this.general.maxLines = 4;
      this.world.mods[FOE].incomeBonus -= 1; // half the base thread
      this.world.mods[FOE].noRootWin = true;
    } else if (opts.panel.index === 0 && !opts.demo) {
      // the first real battle: the full rules, but a Weaver who thinks slower and spreads thinner
      this.general.thinkMul = 1.6;
      this.general.maxLines = 6;
    }
    if (opts.noAi) this.general.enabled = false;
    if (opts.level === 2) this.pausesLeft = 3;
    if (opts.demo) {
      this.ally = new General(this.world, ME, 'tailor', 1, 4242);
      this.inputLocked = true;
      this.allowPause = false;
    }
    this.board = new Board(opts.panel, stage.maxAniso);
    for (const g of [this.board.group, this.threads.group, this.soldiers.group, this.fx.group]) stage.scene.add(g);
    this.soldiers.onFray = (x, y, side, kind) => this.fx.fray(x, y, side, kind);
    this.soldiers.holdFray = (x, y, side) => this.zips.holdAt(x, y, side);
    this.threads.onTear = (x, z, side, kind) => this.fx.tear(x, z, side, kind);
    this.fx.setViewportHeight(stage.renderer.domElement.clientHeight);
    hud.setRival(GENERAL_NAMES[opts.panel.general]);
    hud.setTool(this.tool);
    hud.onTool = (t) => this.setTool(t);
    hud.onPause = () => this.togglePause();
    hud.show(!opts.demo);
    if (!opts.demo) this.bind();
    if (opts.lesson) this.lesson = new Lesson(this);
    sfx.setQuiet(!!opts.demo);
    sfx.tension = 0;
  }

  // ---------------------------------------------------------------- input

  private on(t: EventTarget, type: string, fn: (e: never) => void) {
    t.addEventListener(type, fn as EventListener);
    this.listeners.push([t, type, fn as EventListener]);
  }

  private bind() {
    const cv = this.stage.renderer.domElement;
    this.on(cv, 'contextmenu', (e: MouseEvent) => e.preventDefault());
    this.on(cv, 'pointerdown', (e: PointerEvent) => this.down(e));
    this.on(window, 'pointermove', (e: PointerEvent) => this.move(e));
    this.on(window, 'pointerup', (e: PointerEvent) => this.up(e));
    this.on(cv, 'wheel', (e: WheelEvent) => {
      e.preventDefault();
      const p = this.stage.pick(e.clientX, e.clientY);
      this.stage.setZoom(this.stage.zoom * Math.exp(e.deltaY * 0.0012), p ?? undefined);
    });
    this.on(window, 'keydown', (e: KeyboardEvent) => this.key(e));
    this.on(window, 'resize', () => this.fx.setViewportHeight(cv.clientHeight));
  }

  setTool(t: Tool) {
    this.tool = t;
    this.hud.setTool(t);
  }

  togglePause(force?: boolean) {
    if (this.ended || !this.allowPause) return;
    const next = force ?? !this.paused;
    if (next && !this.paused) {
      if (this.pausesLeft <= 0) {
        this.hud.toast('No pauses left this battle.');
        return;
      }
      this.pausesLeft--;
    }
    if (next !== this.paused) sfx.creak(next);
    this.paused = next;
    this.stage.pausedTarget = next ? 1 : 0;
    this.hud.setPaused(next);
    sfx.setPaused(next);
  }

  /** The face off already said the rival's opening line. */
  skipOpeningTaunt() {
    this.saidStart = true;
  }

  /** The rival speaks, now and then: on screen always, aloud when a recording exists. */
  taunt(ev: TauntEvent, force = false) {
    if (this.opts.demo || this.ended && !force) return;
    if (this.lesson && this.lesson.step !== 'done') return;
    if (!force && this.t - this.tauntAt < 14) return;
    this.tauntAt = this.t;
    const g = this.opts.panel.general;
    const lines = TAUNTS[g][ev];
    const i = Math.floor(Math.random() * lines.length);
    this.hud.say(GENERAL_NAMES[g], lines[i]);
    sfx.file(tauntKey(g, ev, i));
  }

  private key(e: KeyboardEvent) {
    if (this.ended) return;
    if (e.code === 'Space') {
      e.preventDefault();
      this.togglePause();
    } else if (e.key === '1') this.setTool('wool');
    else if (e.key === '2') this.setTool('silk');
    else if (e.key === '3') this.setTool('gold');
    else if (e.key === 'k' || e.key === 'K') this.setTool(this.tool === 'knot' ? 'wool' : 'knot');
    else if (e.key === 'Home' || e.key === '0') this.stage.resetView();
    else if (e.key === 'w' || e.key === 'ArrowUp') this.stage.pan(0, -2);
    else if (e.key === 's' || e.key === 'ArrowDown') this.stage.pan(0, 2);
    else if (e.key === 'a' || e.key === 'ArrowLeft') this.stage.pan(-2, 0);
    else if (e.key === 'd' || e.key === 'ArrowRight') this.stage.pan(2, 0);
  }

  private down(e: PointerEvent) {
    if (this.ended) return;
    const p = this.stage.pick(e.clientX, e.clientY);
    if (e.button === 2 || e.button === 1) {
      this.panning = { x: e.clientX, y: e.clientY, moved: false };
      return;
    }
    if (e.button !== 0 || !p || this.inputLocked) return;
    const w = this.world;
    if (this.tool === 'knot') {
      if (w.tieKnot(ME, p)) this.setTool('wool');
      else this.hud.toast(w.sides[ME].thread < w.mods[ME].knotCost ? 'A knot takes 8 thread.' : 'Click on one of your own laid threads.');
      return;
    }
    const c = w.crossingNear(p, 0.9);
    if (c && this.canFlip(c)) {
      if (!w.flipCrossing(ME, p)) this.hud.toast(`Going over costs ${OVER_COST} thread.`);
      return;
    }
    if (w.findOrigin(ME, p)) {
      this.drawing = { raw: [p], plan: null };
      (e.target as Element).setPointerCapture?.(e.pointerId);
    } else this.hud.toast('Start from your spool, one of your knots, a finished tip or a holding you own.');
  }

  private canFlip(c: { a: number; b: number; over: number }) {
    const a = this.world.lines.get(c.a);
    const b = this.world.lines.get(c.b);
    if (!a || !b) return false;
    const mine = a.side === ME ? a : b.side === ME ? b : null;
    if (!mine || c.over === mine.id) return false;
    const other = mine === a ? b : a;
    return !(other.kind === 'gold' && mine.kind !== 'gold');
  }

  private move(e: PointerEvent) {
    this.mouse.x = e.clientX;
    this.mouse.y = e.clientY;
    if (this.panning) {
      const dx = e.clientX - this.panning.x;
      const dy = e.clientY - this.panning.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) this.panning.moved = true;
      const k = 0.06 * this.stage.zoom;
      this.stage.pan(-dx * k, -dy * k);
      this.panning.x = e.clientX;
      this.panning.y = e.clientY;
      return;
    }
    const p = this.stage.pick(e.clientX, e.clientY);
    this.mouse.p = p;
    if (this.drawing && p) {
      const last = this.drawing.raw[this.drawing.raw.length - 1];
      if (dist(last, p) > 0.3) this.drawing.raw.push(p);
    }
  }

  private up(e: PointerEvent) {
    if (this.panning && (e.button === 2 || e.button === 1)) {
      const wasClick = !this.panning.moved;
      this.panning = null;
      if (wasClick && e.button === 2 && !this.inputLocked) {
        const p = this.stage.pick(e.clientX, e.clientY);
        if (p && !this.world.retreat(ME, p)) this.hud.toast('Right click one of your own threads to cut it and fall back.');
      }
      return;
    }
    if (!this.drawing || e.button !== 0) return;
    const d = this.drawing;
    this.drawing = null;
    const plan = this.world.planRoute(ME, this.tool === 'knot' ? 'wool' : this.tool, d.raw);
    if (plan.valid) this.world.commitRoute(plan);
    else if (d.raw.length > 3 && plan.reason !== 'too short') this.hud.toast(plan.reason);
  }

  // ---------------------------------------------------------------- tick

  private hoverTip() {
    const { x, y, p } = this.mouse;
    const w = this.world;
    if (this.drawing) {
      const kind = this.tool === 'knot' ? 'wool' : this.tool;
      const plan = w.planRoute(ME, kind, this.drawing.raw);
      this.drawing.plan = plan;
      if (plan.pts.length >= 2) {
        if (plan.valid) {
          const what = plan.target ? ' &middot; <b>snip</b> at the tip' : '';
          const under = plan.crossings.filter((c) => !c.weOver).length;
          const crossings = under ? ' &middot; goes under: soldiers stop' : '';
          this.hud.tip(x, y, `<b>${plan.soldiers}</b> ${kind === 'gold' ? 'knights' : kind === 'silk' ? 'raiders' : 'footmen'}${what}${crossings}`);
        } else this.hud.tip(x, y, plan.reason, true);
      } else this.hud.tip(x, y, null);
      return;
    }
    if (!p || this.inputLocked) {
      this.hud.tip(x, y, null);
      return;
    }
    if (this.tool === 'knot') {
      const n = w.nearestOwnNode(ME, p, 1.0, true);
      this.hud.tip(x, y, n ? `Knot &middot; <b>${w.mods[ME].knotCost}</b> thread` : null);
      return;
    }
    const c = w.crossingNear(p, 0.9);
    if (c && this.canFlip(c)) {
      this.hud.tip(x, y, `Go over &middot; <b>${OVER_COST}</b> thread`);
      return;
    }
    this.hud.tip(x, y, null);
  }

  /** For the opening seconds (and while planning), name the spools and holdings on the cloth. */
  private pinTags() {
    const w = this.world;
    const show = !this.opts.demo && !this.ended && (w.time < 24 || this.paused);
    if (!show) return this.hud.tags(null);
    const list: { x: number; y: number; text: string; cls: string }[] = [];
    const rival = GENERAL_NAMES[this.opts.panel.general];
    ([ME, FOE] as Side[]).forEach((side) => {
      const p = this.stage.project(w.spool(side), 0);
      list.push({ x: p.x, y: p.y + 30, text: side === ME ? 'Your spool' : `${rival}’s spool`, cls: side === ME ? 'me' : 'foe' });
    });
    if (this.lesson && this.lesson.step !== 'done') return this.hud.tags(list);
    w.holdings.forEach((h) => {
      const p = this.stage.project(h.pos, 0);
      const owner = h.owner === -1 ? 'Holding' : h.owner === ME ? 'Your holding' : 'Their holding';
      list.push({ x: p.x, y: p.y + 26, text: owner, cls: 'gold' });
    });
    this.hud.tags(list);
  }

  private overMarks() {
    if (this.opts.demo || this.ended) return this.hud.overs(null);
    const list: { x: number; y: number }[] = [];
    for (const c of this.world.crossings) {
      if (list.length >= 24 || !this.canFlip(c)) continue;
      list.push(this.stage.project(c.pos, 0));
    }
    this.hud.overs(list);
  }

  /** Head counts over each group of four or more on a line, flown above its leading soldier. */
  private groupFlags() {
    const w = this.world;
    if (this.opts.demo || this.ended || w.time < 6) return this.hud.flags(null);
    const lead = new Map<number, { s: number; x: number; y: number; n: number; side: Side }>();
    for (const s of w.soldiers) {
      if (!s.alive || s.lineId < 0 || s.s < 0) continue;
      const g = lead.get(s.lineId);
      if (!g) lead.set(s.lineId, { s: s.s, x: s.x, y: s.y, n: 1, side: s.side });
      else {
        g.n++;
        if (s.s > g.s) Object.assign(g, { s: s.s, x: s.x, y: s.y });
      }
    }
    const list: { x: number; y: number; n: number; side: Side }[] = [];
    for (const g of lead.values()) {
      if (g.n < 4) continue;
      const p = this.stage.project({ x: g.x, y: g.y }, 0);
      list.push({ x: p.x, y: p.y - 34, n: g.n, side: g.side });
    }
    this.hud.flags(list.slice(0, 16));
  }

  /** Every place you can start a thread from, as a soft ring: your spool, finished tips, knots, holdings you own. */
  private startRings() {
    const w = this.world;
    if (this.opts.demo || this.ended || this.tool === 'knot' || this.drawing) return this.hud.rings(null);
    const pts: { x: number; y: number }[] = [];
    const add = (p: { x: number; y: number }) => pts.push(this.stage.project(p, 0));
    add(w.spool(ME));
    for (const l of w.lines.values()) {
      if (!l.alive || l.side !== ME) continue;
      for (const k of l.knots) add(l.pts[k]);
      const len = w.lineLen(l);
      if (l.laid >= len - 1e-6 && !l.target) add(l.pts[len]);
    }
    for (const h of w.holdings) if (h.owner === ME) add(h.pos);
    // after the opening, rings far from the cursor go quiet so a busy cloth stays readable
    this.hud.rings(pts, w.time > 40 ? this.mouse : null);
  }

  /** Move the stitched counts with the camera: pop in when the wave lands, rise, fade. */
  private moveCounts(dt: number) {
    this.counts = this.counts.filter((c) => {
      if (c.wait > 0) {
        c.wait -= dt;
        return true;
      }
      c.age += dt;
      const f = c.age / 2.6;
      if (f >= 1) {
        c.el.remove();
        return false;
      }
      const p = this.stage.project(c.at, 1.5);
      const pop = f < 0.1 ? 1.4 - f * 4 : 1;
      c.el.style.opacity = String(f < 0.06 ? f / 0.06 : f > 0.75 ? 1 - (f - 0.75) / 0.25 : 1);
      c.el.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y - 60 - f * 40)}px) translate(-50%, -50%) scale(${pop.toFixed(3)})`;
      return true;
    });
  }

  update(dt: number) {
    this.t += dt;
    if (this.slowT > 0) {
      this.slowT -= dt;
      this.timeScale = 0.3 + 0.7 * Math.max(0, 1 - this.slowT / this.slowLen) ** 2;
    } else this.timeScale = 1;
    const simDt = this.paused ? 0 : dt * this.timeScale;
    if (!this.ended) {
      this.acc += simDt;
      let n = 0;
      while (this.acc >= TICK && n < 8) {
        this.general.step(TICK);
        this.ally?.step(TICK);
        this.world.step(TICK);
        this.acc -= TICK;
        n++;
        this.handleEvents();
      }
      // orders given while paused (routes, knots, crossings) still need their effects now
      if (this.paused) this.handleEvents();
    } else if (this.endTimer > 0) {
      this.endTimer -= dt;
      if (this.endTimer <= 0) this.finish();
    }
    if (!this.opts.demo) this.hoverTip();
    this.lesson?.update(dt);
    if (!this.opts.demo && !this.ended) {
      const ht = this.world.holdTimer;
      sfx.tension += (Math.min(1, Math.max(ht[0], ht[1]) / 30) - sfx.tension) * Math.min(1, dt * 2);
      if (!this.saidNarr && this.opts.narrate && this.t > 0.8) {
        this.saidNarr = true;
        sfx.file(narrKey(this.opts.narrate), 0.95);
      }
      // the rival speaks after the narrator has finished
      if (!this.saidStart && this.t > (this.opts.narrate ? 6.5 : 2.5) && (!this.lesson || this.lesson.step === 'done')) {
        this.saidStart = true;
        this.taunt('start');
      }
      for (const side of [ME, FOE] as Side[]) {
        if (!this.saidHalf[side] && ht[side] > 22) {
          this.saidHalf[side] = true;
          this.taunt(side === FOE ? 'winning' : 'losing', true);
        }
      }
    }
    const origin = !this.drawing && this.mouse.p && this.tool !== 'knot' && !this.inputLocked ? this.world.findOrigin(ME, this.mouse.p) : null;
    this.threads.showOrigin(this.drawing ? this.drawing.raw[0] && this.world.findOrigin(ME, this.drawing.raw[0])?.point || null : origin?.point ?? null, this.t);
    this.threads.showPlan(this.drawing?.plan ?? null, this.drawing?.raw ?? null, this.t);
    this.threads.sync(this.world, ME);
    this.threads.syncCrossings(this.world, ME, this.t);
    this.overMarks();
    this.zips.step(dt * (this.paused ? 0.05 : this.timeScale));
    this.moveCounts(this.paused ? 0 : dt * this.timeScale);
    this.threads.stepRopes(dt * (this.paused ? 0.05 : this.timeScale));
    this.soldiers.update(this.world, this.stage.camera, this.paused ? 0 : dt * this.timeScale, this.t, ME);
    this.board.update(this.world, dt, this.t, this.stage.camera);
    this.fx.update(this.paused ? 0 : dt * this.timeScale);
    this.hud.update(this.world, ME);
    this.pinTags();
    this.groupFlags();
    this.startRings();
  }

  private handleEvents() {
    const evs = this.world.drainEvents();
    let unravelled: [number, number] = [0, 0];
    // per side in this batch: where the cut was and when the last wave finishes
    const cutAt: (Vec2 | null)[] = [null, null];
    const waveEnd = [0, 0];
    for (const e of evs) {
      this.onEvent?.(e);
      this.lesson?.onEvent(e);
      switch (e.type) {
        case 'route':
          if (this.world.lines.get(e.lineId)?.parent.type === 'spool') this.board.pulseSpool(e.side);
          if (e.side === ME) sfx.route(e.kind);
          break;
        case 'snip':
          if (!e.retreat) {
            this.fx.snip(e.pos, e.side, e.kind);
            this.stage.shake = Math.min(1, this.stage.shake + 0.35);
            sfx.snip(e.kind, e.side === ME);
          } else this.fx.sparks(e.pos, 8, 0xfff0d0);
          break;
        case 'unravel': {
          if (e.retreat) {
            this.threads.unravel(e.pts, e.side, e.kind);
            break;
          }
          const wave = this.zips.add(e.side, e.pts);
          this.threads.unravel(e.pts, e.side, e.kind, true, wave);
          if (this.unravels.length < 80) this.unravels.push({ side: e.side, pts: e.pts.map((p) => ({ ...p })) });
          unravelled[e.side] += e.lost;
          if (e.by === ME && !this.opts.demo) platform.unlock('first_snip');
          if (e.side === ME && e.by !== ME && !this.opts.demo && !localStorage.getItem('selvedge.knotTip')) {
            localStorage.setItem('selvedge.knotTip', '1');
            this.hud.toast('They cut your thread, so everything past the cut unravelled. Press K and click your thread to tie a knot: a cut then only takes the thread past the knot.');
          }
          cutAt[e.side] ??= { ...e.pts[0] };
          waveEnd[e.side] = Math.max(waveEnd[e.side], wave.delay + wave.runs);
          break;
        }
        case 'clash':
          this.fx.dust(e.pos, e.size);
          sfx.clash(e.size * 0.5);
          break;
        case 'battle':
          sfx.clash(e.size);
          this.fx.wave(e.pos, 1.6 + e.size * 0.15, 0.5, e.winner === -1 ? 0xfff0d0 : e.winner === ME ? 0x9cc8f0 : 0xf0a090);
          this.fx.dust(e.pos, e.size);
          break;
        case 'cutStart':
          if (e.root && !this.opts.demo) {
            const theirs = e.side === FOE;
            this.board.pulseSpool(theirs ? ME : FOE);
            this.hud.toast(theirs ? 'They are cutting your root thread at the spool! Send soldiers home.' : 'Your shears are at their root thread. Hold on!', theirs ? FOE : ME);
            sfx.alarm(theirs);
          }
          break;
        case 'late':
          if (!this.opts.demo) this.hud.toast('The battle drags on: now two of three holdings, held for 45 seconds, wins, and the bigger force takes a shared holding.');
          break;
        case 'stitch':
          if (!this.opts.demo) this.hud.toast('The last stitch. Whoever leads for 30 seconds wins: more holdings first, then the bigger army.');
          break;
        case 'ward':
          if (!this.opts.demo) {
            this.hud.toast('Wins count now. Hold all 3 holdings for 45 seconds, or cut their thread beside their spool.');
            sfx.holding(-1, false);
          }
          break;
        case 'knot':
          this.fx.sparks(e.pos, 16);
          sfx.knot();
          break;
        case 'cross':
          this.fx.sparks(e.pos, 14, 0xfff2c0, 0.4);
          this.fx.wave(e.pos, 1, 0.35, 0xffe6a0);
          sfx.cross();
          break;
        case 'holding': {
          const h = this.world.holdings[e.index];
          this.fx.wave(h.pos, 2.6, 0.9, e.owner === -1 ? 0xfff0d0 : e.owner === ME ? 0x8ec0f0 : 0xf09080);
          this.fx.sparks(h.pos, 24);
          sfx.holding(e.owner, e.owner === ME);
          if (e.owner === ME) this.hud.toast('A holding is yours: +1 thread a second.', ME);
          else if (e.owner === FOE) {
            this.hud.toast('They took a holding.', FOE);
            this.taunt('holding');
          }
          break;
        }
        case 'win':
          if (this.opts.demo) this.opts.onEnd({ won: e.side === ME, reason: e.reason, time: this.world.time, world: this.world, unravels: this.unravels });
          else this.endBattle(e.side === ME, e.reason);
          break;
        default:
          break;
      }
    }
    if (!this.opts.demo) {
      // one snip and every branch it took with it
      this.bestCut = Math.max(this.bestCut, unravelled[FOE]);
      if (unravelled[FOE] >= 30) platform.unlock('thirty_in_one');
    }
    for (const side of [0, 1] as Side[]) {
      const n = unravelled[side];
      if (n <= 0 || this.opts.demo) continue;
      // the wave runs in slow time, and the count is stitched where the cut was once it lands
      if (n >= 4) {
        this.slowLen = Math.min(1.8, waveEnd[side] * 0.5 + 0.5);
        this.slowT = this.slowLen;
      }
      const at = cutAt[side];
      if (at && n >= 2) this.counts.push({ el: this.hud.stitchCount(n, side === ME), at, wait: waveEnd[side], age: 0 });
      sfx.unravel(n, side === ME);
      if (n >= 6) this.taunt(side === ME ? 'cutYou' : 'cutThem');
      this.hud.toast(side === ME ? `Your line was cut: ${n} soldier${n === 1 ? "" : "s"} unravelled.` : `Snip! ${n} of theirs unravelled.`, side === ME ? FOE : ME);
    }
    unravelled = [0, 0];
  }


  private endBattle(won: boolean, reason: 'root' | 'hold' | 'last') {
    if (this.ended) return;
    this.ended = true;
    if (!this.opts.demo) {
      if (won) platform.unlock(reason === 'root' ? 'root_cut' : 'held_three');
      platform.biggestUnravel(this.bestCut, this.opts.panel.name);
      platform.track('battle_end', { result: won ? 'won' : 'lost', level: this.opts.panel.index + 1, duration_ms: Math.round(this.world.time * 1000) });
    }
    this.endTimer = 3.8;
    sfx.tension = 0;
    if (won) sfx.win();
    else sfx.lose();
    this.taunt(won ? 'losing' : 'winning', true);
    this.slowLen = 0.7;
    this.slowT = 0.7;
    this.togglePauseOff();
    this.hud.banner(won ? 'Victory' : 'Defeat', reason === 'root' ? (won ? 'You cut their root thread.' : 'They cut your root thread.') : reason === 'last' ? (won ? 'You led at the last stitch.' : 'They led at the last stitch.') : won ? 'Your holdings stood for 45 seconds.' : 'Their holdings stood for 45 seconds.');
  }

  private togglePauseOff() {
    this.paused = false;
    this.stage.pausedTarget = 0;
    this.hud.setPaused(false);
  }

  quit() {
    if (this.ended) return;
    this.ended = true;
    this.opts.onEnd({ won: false, reason: 'quit', time: this.world.time, world: this.world, unravels: this.unravels });
  }

  private finish() {
    this.hud.banner(null);
    const w = this.world;
    this.opts.onEnd({ won: w.winner === ME, reason: w.winReason ?? 'quit', time: w.time, world: w, unravels: this.unravels });
  }

  dispose() {
    for (const c of this.counts) c.el.remove();
    this.counts = [];
    this.lesson?.dispose();
    this.hud.rings(null);
    this.hud.flags(null);
    this.hud.overs(null);
    this.threads.showHint(null, 0);
    for (const [t, type, fn] of this.listeners) t.removeEventListener(type, fn);
    this.listeners = [];
    for (const g of [this.board.group, this.threads.group, this.soldiers.group, this.fx.group]) this.stage.scene.remove(g);
    this.board.dispose();
    this.hud.tip(0, 0, null);
    this.hud.tags(null);
    this.hud.setPaused(false);
    this.stage.pausedTarget = 0;
  }
}
