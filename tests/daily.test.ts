import { describe, expect, it } from 'vitest';
import { General } from '../src/game/ai';
import { TICK } from '../src/sim/constants';
import { dailyPanel } from '../src/sim/panels';
import { World } from '../src/sim/world';

describe('daily panel', () => {
  it('is the same cloth for the same day', () => {
    expect(JSON.stringify(dailyPanel(20261211))).toBe(JSON.stringify(dailyPanel(20261211)));
  });
  it('gives both generals room to march, ten days running', () => {
    for (let d = 1; d <= 10; d++) {
      const panel = dailyPanel(20261210 + d);
      const w = new World(panel);
      const g = [new General(w, 0, 'tailor', 1, 3), new General(w, 1, panel.general, 1, 9)];
      const routes = [0, 0];
      for (let t = 0; t < 90 && w.winner === -1; t += TICK) {
        g[0].step(TICK);
        g[1].step(TICK);
        w.step(TICK);
        for (const e of w.drainEvents()) if (e.type === 'route') routes[e.side]++;
      }
      expect(routes[0], `day ${d}`).toBeGreaterThanOrEqual(2);
      expect(routes[1], `day ${d}`).toBeGreaterThanOrEqual(2);
    }
  }, 60000);
});
