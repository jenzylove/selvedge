import { HOLD_TO_WIN, LATE_HOLD, ROOT_WARD, KIND_STATS, type Kind, type Side } from '../sim/constants';
import type { World } from '../sim/world';
import { SIDE_COLORS } from '../render/palette';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = '') => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
};

export type Tool = Kind | 'knot';

const KIND_TEXT: Record<Kind, { name: string; job: string }> = {
  wool: { name: 'Wool', job: 'Footmen. Steady, strong, cheap.' },
  silk: { name: 'Silk', job: 'Raiders. Fast; snip twice as quick.' },
  gold: { name: 'Gold', job: 'Knights. Ride over, cut through knots.' },
};

/** Everything on screen that isn't the cloth: the top bar, the thread tray, notes and banners. */
export class Hud {
  root = el('div', 'hud');
  private thread: [HTMLElement, HTMLElement];
  private stats: [HTMLElement, HTMLElement];
  private rivalName: HTMLElement;
  private pips: HTMLElement[] = [];
  private holdTimer: HTMLElement;
  private cards = new Map<Tool, HTMLElement>();
  private tipEl = el('div', 'tip');
  private toastBox = el('div', 'toasts');
  private promptEl = el('div', 'prompt');
  private bannerEl = el('div', 'banner');
  private sayEl = el('div', 'say');
  private sayTimer = 0;
  private pausedEl = el('div', 'paused', 'PAUSED &middot; PLANNING');
  private helpEl = el('div', 'help');
  private tagBox = el('div', 'tags');
  private tagEls: HTMLElement[] = [];
  onTool?: (t: Tool) => void;
  onPause?: () => void;

  constructor(host: HTMLElement) {
    const top = el('div', 'topbar');
    const left = el('div', 'side left');
    left.append(el('div', 'name', 'Woad <small>your host</small>'));
    const lb = el('div', 'bar', '<i></i>');
    left.append(lb);
    const ls = el('div', 'stats');
    left.append(ls);
    const mid = el('div', 'prizes');
    const pips = el('div', 'pips');
    for (let i = 0; i < 3; i++) {
      const p = el('div', 'pip');
      pips.append(p);
      this.pips.push(p);
    }
    this.holdTimer = el('div', 'holdtimer');
    mid.append(pips, this.holdTimer);
    const right = el('div', 'side right');
    this.rivalName = el('div', 'name', 'Madder');
    right.append(this.rivalName);
    const rb = el('div', 'bar', '<i></i>');
    right.append(rb);
    const rs = el('div', 'stats');
    right.append(rs);
    top.append(left, mid, right);
    this.thread = [lb.firstElementChild as HTMLElement, rb.firstElementChild as HTMLElement];
    this.stats = [ls, rs];

    const tray = el('div', 'tray');
    (['wool', 'silk', 'gold'] as Kind[]).forEach((k, i) => {
      const c = el('div', 'card clickable');
      const col = SIDE_COLORS[0][k];
      c.innerHTML = `<span class="key">${i + 1}</span><div class="t"><span class="sw" style="background:${col}"></span>${KIND_TEXT[k].name}</div>
        <div class="d">${KIND_TEXT[k].job}</div><div class="c">${KIND_STATS[k].cost} thread a span</div>`;
      c.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        this.onTool?.(k);
      });
      tray.append(c);
      this.cards.set(k, c);
    });
    const knot = el('div', 'card tool clickable', `<span class="key">K</span><div class="t">Knot</div><div class="d">Click your line. Holds it past a cut.</div><div class="c">8 thread</div>`);
    knot.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      this.onTool?.('knot');
    });
    tray.append(knot);
    this.cards.set('knot', knot);
    const pause = el('div', 'card tool clickable', `<span class="key">Space</span><div class="t">Pause</div><div class="d">Stop time and plan.</div>`);
    pause.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      this.onPause?.();
    });
    tray.append(pause);

    this.helpEl.innerHTML = '<b>Drag</b> from your spool to march &middot; <b>Right click</b> your line to retreat<br><b>Click</b> a glowing crossing to go over &middot; <b>Scroll</b> to zoom, <b>right drag</b> to pan';
    this.root.append(this.tagBox, top, tray, this.tipEl, this.toastBox, this.promptEl, this.bannerEl, this.sayEl, this.pausedEl, this.helpEl);
    host.append(this.root);
  }

  setRival(name: string) {
    this.rivalName.innerHTML = `${name} <small>madder</small>`;
  }

  setTool(t: Tool) {
    for (const [k, c] of this.cards) c.classList.toggle('on', k === t);
  }

  setPaused(on: boolean) {
    this.pausedEl.classList.toggle('on', on);
  }

  showHelp(on: boolean) {
    this.helpEl.style.display = on ? '' : 'none';
  }

  update(w: World, me: Side) {
    for (const side of [0, 1] as Side[]) {
      const st = w.sides[side];
      const cap = w.cap(side);
      this.thread[side].style.width = `${(100 * st.thread) / cap}%`;
      const idx = side === me ? 0 : 1;
      this.stats[idx].innerHTML = `<span><b>${Math.floor(st.thread)}</b> / ${cap} thread</span><span>+${w.income(side).toFixed(0)}/s</span><span><b>${w.armySize(side)}</b> soldiers</span>`;
    }
    w.holdings.forEach((h, i) => {
      const p = this.pips[i];
      p.className = `pip${h.owner === -1 ? '' : ` o${h.owner}`}${h.contested ? ' contested' : ''}`;
    });
    const s: Side | null = w.holdTimer[0] > 0 ? 0 : w.holdTimer[1] > 0 ? 1 : null;
    if (s !== null) {
      const left = Math.max(0, HOLD_TO_WIN - w.holdTimer[s]);
      this.holdTimer.className = `holdtimer on s${s}`;
      this.holdTimer.textContent = `${s === me ? 'You hold' : 'They hold'} ${w.holdingsOwned(s) === 3 ? 'all three' : 'two of three'} · ${Math.ceil(left)}s`;
    } else if (w.time < ROOT_WARD) {
      this.holdTimer.className = 'holdtimer on ward';
      this.holdTimer.innerHTML = `Cut their spool's thread, or hold all three<small>The opening: no win for ${Math.ceil(ROOT_WARD - w.time)}s</small>`;
    } else {
      this.holdTimer.className = 'holdtimer on goal';
      this.holdTimer.textContent = w.time >= LATE_HOLD ? 'Cut their spool’s thread, or hold two of three for 45s' : 'Cut their spool’s thread, or hold all three for 45s';
    }
    const thread = w.sides[me].thread;
    for (const k of ['wool', 'silk', 'gold'] as Kind[]) this.cards.get(k)!.classList.toggle('dim', thread < KIND_STATS[k].cost * 3);
    this.cards.get('knot')!.classList.toggle('dim', thread < w.mods[me].knotCost);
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
    while (this.toastBox.children.length > 5) this.toastBox.lastElementChild!.remove();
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

  prompt(text: string | null, sub = '') {
    if (!text) {
      this.promptEl.classList.remove('on');
      return;
    }
    this.promptEl.innerHTML = `${text}${sub ? `<small>${sub}</small>` : ''}`;
    this.promptEl.classList.add('on');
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
