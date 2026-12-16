import { HOLD_TO_WIN, LAST_STITCH_HOLD, LATE_HOLD, ROOT_WARD, KIND_STATS, type Kind, type Side } from '../sim/constants';
import type { World } from '../sim/world';

/** a holding in the top bar: an embroidered tower on a roundel, ringed by how close its owner is to winning */
/** their red thread straight across, yours in blue arching over it */
const OVER_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 16h18" stroke="#b03a30" stroke-width="3" stroke-linecap="round"/><path d="M4 19c2-12 14-12 16 0" fill="none" stroke="#3a6ea5" stroke-width="3" stroke-linecap="round"/><path d="M4 19c2-12 14-12 16 0" fill="none" stroke="#cfe2fa" stroke-width="1" stroke-dasharray="1.6 1.6" stroke-linecap="round"/></svg>`;
const TOWER = `<svg viewBox="0 0 48 48" aria-hidden="true"><circle class="rd" cx="24" cy="24" r="17"/><circle class="trk" cx="24" cy="24" r="21.5"/><circle class="prog" cx="24" cy="24" r="21.5" pathLength="100"/><path class="tw" d="M15 33V19h3.2v3h3v-3h5.6v3h3v-3H33v14z"/><path class="dr" d="M21.6 33v-5.2a2.4 2.4 0 0 1 4.8 0V33z"/></svg>`;
import { SIDE_COLORS } from '../render/palette';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = '') => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
};

export type Tool = Kind | 'knot';

const KIND_TEXT: Record<Kind, { name: string; role: string; job: string }> = {
  wool: { name: 'Wool', role: 'Footmen.', job: 'Steady, strong and cheap.' },
  silk: { name: 'Silk', role: 'Raiders.', job: 'Fast, and they cut twice as quickly.' },
  gold: { name: 'Gold', role: 'Knights.', job: 'They ride over other threads and cut through knots.' },
};

const SOLDIER_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="3.6" r="2.3"/><path d="M4 15V9.4C4 7.5 5.6 6.4 8 6.4s4 1.1 4 3V15z"/><path d="M13.2 1.5v13" stroke="currentColor" stroke-width="1.3"/></svg>';
const KNOT_ICON = '<svg viewBox="0 0 20 12" aria-hidden="true"><path d="M1 6h6M13 6h6" stroke="currentColor" stroke-width="2" fill="none"/><circle cx="10" cy="6" r="3.6"/></svg>';
const PAUSE_ICON = '<svg viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="1.5" width="3" height="9" rx="1"/><rect x="7" y="1.5" width="3" height="9" rx="1"/></svg>';

/** Everything on screen that isn't the cloth: the top bar, the thread tray, notes and banners. */
export class Hud {
  root = el('div', 'hud');
  private thread: [HTMLElement, HTMLElement];
  private army: [HTMLElement, HTMLElement];
  private stats: [HTMLElement, HTMLElement];
  private pauseCard: HTMLElement;
  private coachEl = el('div', 'coach');
  private coachText = el('div', 'ct');
  private coachAt: { x: number; y: number } | null = null;
  private skipEl = el('button', 'skip clickable', 'Skip the lesson');
  onSkip?: () => void;
  /** While the lesson runs, the coach does the talking and the top bar keeps quiet. */
  lesson = false;
  private rivalName: HTMLElement;
  private pips: HTMLElement[] = [];
  private holdTimer: HTMLElement;
  private cards = new Map<Tool, HTMLElement>();
  private tipEl = el('div', 'tip');
  private toastBox = el('div', 'toasts');
  private bannerEl = el('div', 'banner');
  private sayEl = el('div', 'say');
  private sayTimer = 0;
  private pausedEl = el('div', 'paused', 'PAUSED &middot; PLANNING');
  private helpEl = el('div', 'help');
  private ringBox = el('div', 'rings');
  private ringEls: HTMLElement[] = [];
  private flagBox = el('div', 'flags');
  private flagEls: HTMLElement[] = [];
  private overBox = el('div', 'overs');
  private overEls: HTMLElement[] = [];
  private tagBox = el('div', 'tags');
  private tagEls: HTMLElement[] = [];
  onTool?: (t: Tool) => void;
  onPause?: () => void;

  constructor(host: HTMLElement) {
    const top = el('div', 'topbar');
    const mk = (side: 'left' | 'right', name: string) => {
      const box = el('div', `side ${side} clickable`);
      const who = el('div', 'name', name);
      const meter = el('div', 'meter');
      const bar = el('div', 'bar', '<i></i>');
      const army = el('div', 'army', `${SOLDIER_ICON}<b>0</b>`);
      meter.append(bar, army);
      const more = el('div', 'more');
      box.append(who, meter, more);
      return { box, who, bar: bar.firstElementChild as HTMLElement, army: army.querySelector('b') as HTMLElement, more };
    };
    const L = mk('left', 'You');
    const R = mk('right', 'Rival');
    const mid = el('div', 'prizes');
    const pips = el('div', 'pips');
    for (let i = 0; i < 3; i++) {
      const p = el('div', 'pip');
      p.innerHTML = TOWER;
      pips.append(p);
      this.pips.push(p);
    }
    this.holdTimer = el('div', 'holdtimer');
    mid.append(pips, this.holdTimer);
    top.append(L.box, mid, R.box);
    this.rivalName = R.who;
    this.thread = [L.bar, R.bar];
    this.army = [L.army, R.army];
    this.stats = [L.more, R.more];

    const tray = el('div', 'tray');
    (['wool', 'silk', 'gold'] as Kind[]).forEach((k, i) => {
      const c = el('div', 'card clickable');
      const col = SIDE_COLORS[0][k];
      c.innerHTML = `<span class="sw" style="background:${col}"></span><span class="t">${KIND_TEXT[k].name}</span><span class="key">${i + 1}</span>
        <div class="d"><b>${KIND_TEXT[k].role}</b> ${KIND_TEXT[k].job}<br><i>${KIND_STATS[k].cost} thread a span</i></div>`;
      c.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        this.onTool?.(k);
      });
      tray.append(c);
      this.cards.set(k, c);
    });
    const knot = el('div', 'card tool clickable', `<span class="ico">${KNOT_ICON}</span><span class="t">Knot</span><span class="key">K</span><div class="d">Tap one of your lines to tie a knot. A cut nearer your spool unravels only up to it.<br><i>8 thread</i></div>`);
    knot.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      this.onTool?.('knot');
    });
    tray.append(knot);
    this.cards.set('knot', knot);
    const pause = el('div', 'card tool pausebtn clickable', `<span class="ico">${PAUSE_ICON}</span><span class="t">Pause</span><span class="key">Space</span><div class="d">Stop time and plan your lines.</div>`);
    pause.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      this.onPause?.();
    });
    tray.append(pause);
    this.pauseCard = pause;

    this.coachEl.append(this.coachText);
    this.skipEl.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      this.onSkip?.();
    });
    this.helpEl.innerHTML = `<b>Drag</b> from a glowing ring to lay a thread<br><b>End</b> your thread on theirs to cut it<br><b>K</b> then click your thread to tie a knot<br><b>Right click</b> your line to fall back<br><b>Click</b> a glowing crossing to go over<br><b>Scroll</b> to zoom &middot; <b>right drag</b> to pan`;
    const helpBtn = el('button', 'helpbtn clickable', '?');
    helpBtn.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      this.helpEl.classList.toggle('on');
    });
    this.root.append(this.ringBox, this.overBox, this.flagBox, this.tagBox, top, tray, this.tipEl, this.toastBox, this.coachEl, this.skipEl, this.bannerEl, this.sayEl, this.pausedEl, this.helpEl, helpBtn);
    host.append(this.root);
  }

  setRival(name: string) {
    this.rivalName.textContent = name;
  }

  setTool(t: Tool) {
    for (const [k, c] of this.cards) c.classList.toggle('on', k === t);
  }

  setPaused(on: boolean) {
    this.pausedEl.classList.toggle('on', on);
    document.querySelector('canvas')?.classList.toggle('dim', on);
    this.pauseCard.classList.toggle('on', on);
    this.pauseCard.querySelector('.t')!.textContent = on ? 'Play' : 'Pause';
  }

  /** Esc closes the help card first. */
  closeHelp() {
    const open = this.helpEl.classList.contains('on');
    this.helpEl.classList.remove('on');
    return open;
  }

  showHelp(on: boolean) {
    this.helpEl.classList.toggle('on', on);
  }

  update(w: World, me: Side) {
    for (const side of [0, 1] as Side[]) {
      const st = w.sides[side];
      const cap = w.cap(side);
      const idx = side === me ? 0 : 1;
      this.thread[idx].style.width = `${(100 * st.thread) / cap}%`;
      const n = String(w.armySize(side));
      if (this.army[idx].textContent !== n) this.army[idx].textContent = n;
      this.stats[idx].innerHTML = `Thread <b>${Math.floor(st.thread)}</b> of ${cap}, +${w.income(side).toFixed(0)} a second<br>Soldiers on the cloth <b>${n}</b>`;
    }
    const s: Side | null = w.holdTimer[0] > 0 ? 0 : w.holdTimer[1] > 0 ? 1 : null;
    const prog = s === null ? 0 : Math.min(100, (100 * w.holdTimer[s]) / HOLD_TO_WIN);
    w.holdings.forEach((h, i) => {
      const p = this.pips[i];
      const cls = `pip${h.owner === -1 ? '' : ` o${h.owner}`}${h.contested ? ' contested' : ''}`;
      if (p.className !== cls) p.className = cls;
      const v = s !== null && h.owner === s ? prog.toFixed(1) : '0';
      if (p.dataset.p !== v) { p.dataset.p = v; p.style.setProperty('--p', v); }
    });
    let cls = 'holdtimer on goal';
    let text: string;
    if (s !== null) {
      const left = Math.max(0, HOLD_TO_WIN - w.holdTimer[s]);
      cls = `holdtimer on s${s}`;
      text = `${s === me ? 'You hold' : 'They hold'} ${w.holdingsOwned(s) === 3 ? 'all three' : 'two'} · ${Math.ceil(left)}s to win`;
    } else if (w.lastTimer[0] > 0 || w.lastTimer[1] > 0) {
      const ls: Side = w.lastTimer[0] > 0 ? 0 : 1;
      cls = `holdtimer on s${ls}`;
      text = `Last stitch · ${ls === me ? 'You lead' : 'They lead'} · ${Math.ceil(Math.max(0, LAST_STITCH_HOLD - w.lastTimer[ls]))}s to win`;
    } else if (this.lesson) {
      text = 'To win: hold all 3 gold holdings, or cut their thread at their spool';
    } else if (w.time < ROOT_WARD) {
      text = `To win: hold all 3 holdings, or cut beside their spool <span class="soon">· wins count in ${Math.ceil(ROOT_WARD - w.time)}s</span>`;
    } else text = w.time >= LATE_HOLD ? 'To win: hold 2 of 3 holdings, or cut beside their spool' : 'To win: hold all 3 holdings, or cut beside their spool';
    if (this.holdTimer.className !== cls) this.holdTimer.className = cls;
    if (this.holdTimer.innerHTML !== text) this.holdTimer.innerHTML = text;
    const thread = w.sides[me].thread;
    for (const k of ['wool', 'silk', 'gold'] as Kind[]) this.cards.get(k)!.classList.toggle('dim', thread < KIND_STATS[k].cost * 3);
    this.cards.get('knot')!.classList.toggle('dim', thread < w.mods[me].knotCost);
    if (this.coachAt) {
      const r = this.coachEl.getBoundingClientRect();
      const x = Math.max(r.width / 2 + 8, Math.min(innerWidth - r.width / 2 - 8, this.coachAt.x));
      const below = this.coachAt.y - r.height - 56 < 90;
      const y = below ? this.coachAt.y + 44 : this.coachAt.y - 56; // clear of the soldiers standing on the spot
      this.coachEl.classList.toggle('below', below);
      this.coachEl.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, ${below ? '0' : '-100%'})`;
      this.coachEl.style.setProperty('--arrow', `${Math.round(this.coachAt.x - x)}px`);
    }
  }

  /**
   * The one instruction a new player needs now, pinned beside the thing it is about.
   * Call anchor() every frame with the screen point; without one it sits under the top bar.
   */
  coach(text: string | null) {
    if (!text) {
      this.coachEl.classList.remove('on');
      return;
    }
    if (this.coachText.innerHTML !== text) {
      this.coachText.innerHTML = text;
      this.coachEl.classList.remove('on');
      void this.coachEl.offsetWidth;
    }
    this.coachEl.classList.add('on');
  }

  anchor(at: { x: number; y: number } | null) {
    this.coachAt = at;
    this.coachEl.classList.toggle('free', !at);
    if (!at) {
      this.coachEl.style.transform = '';
      this.coachEl.style.removeProperty('--arrow');
    }
  }

  showSkip(on: boolean) {
    this.skipEl.classList.toggle('on', on);
  }

  /** Older call sites: a plain instruction, no anchor. */
  prompt(text: string | null, _sub = '') {
    this.anchor(null);
    this.coach(text);
  }

  /** Soft rings on every place a new thread can start. */
  rings(list: { x: number; y: number }[] | null, near: { x: number; y: number } | null = null) {
    const n = list?.length ?? 0;
    while (this.ringEls.length < n) {
      const r = el('i', 'ring');
      this.ringBox.append(r);
      this.ringEls.push(r);
    }
    this.ringEls.forEach((r, i) => {
      const on = i < n;
      if (r.classList.contains('on') !== on) r.classList.toggle('on', on);
      if (!on) return;
      const q = list![i];
      r.style.transform = `translate(${Math.round(q.x)}px, ${Math.round(q.y)}px)`;
      const quiet = !!near && Math.hypot(q.x - near.x, q.y - near.y) > 170;
      if (r.classList.contains('quiet') !== quiet) r.classList.toggle('quiet', quiet);
    });
  }

  /** A small cloth flag over each marching group with its head count, so two armies can be compared at a glance. */
  flags(list: { x: number; y: number; n: number; side: Side }[] | null) {
    const n = list?.length ?? 0;
    while (this.flagEls.length < n) {
      const f = el('i', 'flag');
      this.flagBox.append(f);
      this.flagEls.push(f);
    }
    this.flagEls.forEach((f, i) => {
      const on = i < n;
      if (f.classList.contains('on') !== on) f.classList.toggle('on', on);
      if (!on) return;
      const q = list![i];
      f.style.transform = `translate(${Math.round(q.x)}px, ${Math.round(q.y)}px)`;
      const t = String(q.n);
      if (f.textContent !== t) f.textContent = t;
      const cls = `flag on s${q.side}`;
      if (f.className !== cls) f.className = cls;
    });
  }

  /** Where your thread runs under theirs: a stitched badge of your thread arching over, to click and go over. */
  overs(list: { x: number; y: number }[] | null) {
    const n = list?.length ?? 0;
    while (this.overEls.length < n) {
      const o = el('i', 'over');
      o.innerHTML = OVER_ICON;
      this.overBox.append(o);
      this.overEls.push(o);
    }
    this.overEls.forEach((o, i) => {
      const on = i < n;
      if (o.classList.contains('on') !== on) o.classList.toggle('on', on);
      if (on) o.style.transform = `translate(${Math.round(list![i].x)}px, ${Math.round(list![i].y)}px)`;
    });
  }

  /** Names pinned to things on the cloth (your spool, theirs, the holdings) for a new player. */
  tags(list: { x: number; y: number; text: string; cls: string }[] | null) {
    this.tagBox.classList.toggle('on', !!list && list.length > 0);
    if (!list) return;
    while (this.tagEls.length < list.length) {
      const t = el('div', 'tag');
      this.tagBox.append(t);
      this.tagEls.push(t);
    }
    this.tagEls.forEach((t, i) => {
      const d = list[i];
      t.style.display = d ? '' : 'none';
      if (!d) return;
      if (t.textContent !== d.text) t.textContent = d.text;
      t.className = `tag ${d.cls}`;
      t.style.transform = `translate(${Math.round(d.x)}px, ${Math.round(d.y)}px) translate(-50%, 0)`;
    });
  }

  /** A big stitched count over the cloth where a cut landed ("18 unravelled"). Battle moves and removes it. */
  stitchCount(n: number, mine: boolean): HTMLElement {
    const e = el('div', `count ${mine ? 'me' : 'them'}`, `<b>${n}</b> unravelled`);
    this.root.insertBefore(e, this.tagBox.nextSibling);
    return e;
  }

  tip(x: number, y: number, html: string | null, bad = false) {
    if (!html) {
      this.tipEl.classList.remove('on');
      return;
    }
    this.tipEl.innerHTML = html;
    this.tipEl.className = `tip on${bad ? ' bad' : ''}`;
    this.tipEl.style.left = `${x}px`;
    this.tipEl.style.top = `${y}px`;
  }

  toast(text: string, side: Side | -1 = -1) {
    const t = el('div', `toast${side >= 0 ? ` s${side}` : ''}`);
    t.textContent = text;
    this.toastBox.prepend(t);
    while (this.toastBox.children.length > 2) this.toastBox.lastElementChild!.remove();
    setTimeout(() => t.remove(), 4100);
  }

  /** A line spoken by the rival general, shown as a hanging scroll under their name. */
  say(who: string, text: string) {
    this.sayEl.innerHTML = '';
    const name = el('div', 'who');
    name.textContent = who;
    const line = el('div', 'line');
    line.textContent = `“${text}”`;
    this.sayEl.append(name, line);
    this.sayEl.classList.remove('on');
    void this.sayEl.offsetWidth;
    this.sayEl.classList.add('on');
    clearTimeout(this.sayTimer as unknown as ReturnType<typeof setTimeout>);
    this.sayTimer = +setTimeout(() => this.sayEl.classList.remove('on'), 4200 + text.length * 30);
  }

  banner(big: string | null, sub = '') {
    if (!big) {
      this.bannerEl.classList.remove('on');
      return;
    }
    this.bannerEl.innerHTML = `<div class="big">${big}</div><div class="sub">${sub}</div>`;
    this.bannerEl.classList.add('on');
  }

  show(on: boolean) {
    this.root.style.display = on ? '' : 'none';
  }
}
