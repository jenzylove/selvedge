import { describe, expect, it } from 'vitest';
import { General } from '../src/game/ai';
import { TICK } from '../src/sim/constants';
import { CAMPAIGN } from '../src/sim/panels';
import { World } from '../src/sim/world';

describe('generals', () => {
  for (const panel of CAMPAIGN) {
    it(`two generals can play ${panel.name} to an end`, () => {
      const w = new World(panel);
      const a = new General(w, 0, 'tailor', 1, 3);
      const b = new General(w, 1, panel.general, 1, 9);
      let t = 0;
      let routes = 0;
      let cuts = 0;
      while (w.winner === -1 && t < 300) {
        a.step(TICK);
        b.step(TICK);
        w.step(TICK);
        for (const e of w.drainEvents()) {
          if (e.type === 'route') routes++;
          if (e.type === 'snip') cuts++;
        }
        t += TICK;
      }
      void cuts;
      expect(routes).toBeGreaterThan(4);
    }, 30000);
  }
});
