// ?film: a capture clock for the trailer. Off unless the address asks for it.
// Time, timers, randomness and CSS animations all advance only when the capture script steps them,
// so every take can be replayed frame for frame.
export const FILM = typeof location !== 'undefined' && new URLSearchParams(location.search).has('film');

type Timer = { id: number; at: number; fn: () => void; every: number };

export const film = {
  now: 0,
  frame: 0,
  log: [] as { f: number; k: string; a?: unknown }[],
  /** a camera the capture script sets each frame; null leaves the game's own camera */
  cam: null as null | { p: [number, number, number]; t: [number, number, number]; fov?: number },
  advance(_dt: number) {},
};

if (FILM) {
  let s = 20261217 >>> 0;
  Math.random = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const t0 = performance.now();
  performance.now = () => t0 + film.now;
  const timers: Timer[] = [];
  let nextId = 1;
  const add = (fn: unknown, ms: unknown, every: boolean, args: unknown[]) => {
    const id = nextId++;
    const wait = Math.max(0, Number(ms) || 0);
    timers.push({ id, at: film.now + wait, fn: () => (fn as (...a: unknown[]) => void)(...args), every: every ? Math.max(1, wait) : 0 });
    return id;
  };
  const w = window as unknown as Record<string, unknown>;
  w.setTimeout = (fn: unknown, ms?: unknown, ...args: unknown[]) => add(fn, ms, false, args);
  w.setInterval = (fn: unknown, ms?: unknown, ...args: unknown[]) => add(fn, ms, true, args);
  w.clearTimeout = w.clearInterval = (id: number) => {
    const i = timers.findIndex((x) => x.id === id);
    if (i >= 0) timers.splice(i, 1);
  };
  film.advance = (dt: number) => {
    film.now += dt * 1000;
    film.frame++;
    for (let guard = 0; guard < 200; guard++) {
      timers.sort((a, b) => a.at - b.at || a.id - b.id);
      const due = timers[0];
      if (!due || due.at > film.now) break;
      if (due.every) due.at += due.every;
      else timers.shift();
      due.fn();
    }
    for (const a of document.getAnimations()) {
      a.pause();
      a.currentTime = (Number(a.currentTime) || 0) + dt * 1000;
    }
  };
}
