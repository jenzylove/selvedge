// Incentive probe: does each mechanic change who wins? Mirror matches, side 0 loses one ability.
import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { General } from '../src/game/ai';
import { TICK } from '../src/sim/constants';
import { CAMPAIGN } from '../src/sim/panels';
import { World } from '../src/sim/world';

const SEEDS = Number(process.env.PROBE_SEEDS ?? 12);
const VARIANTS: Record<string, (g: General) => void> = {
  control: () => {},
  noKnots: (g) => { g.persona = { ...g.persona, knotW: 0 }; },
  noSnips: (g) => { g.persona = { ...g.persona, snipW: 0, silkSnip: false }; },
  noOver: (g) => { g.persona = { ...g.persona, flipW: 0 }; },
};

it('probe', () => {
  const rows: string[] = [];
  const only = process.env.PROBE_ONLY?.split(',');
  for (const [name, apply] of Object.entries(VARIANTS)) {
    if (only && !only.includes(name)) continue;
    let w0 = 0, w1 = 0, draw = 0, unr = 0, root = 0;
    for (const panel of CAMPAIGN) for (let s = 0; s < SEEDS; s++) {
      for (const side of [0, 1] as const) {
        const w = new World(panel);
        const g = [new General(w, 0, 'tailor', 1, 11 + s), new General(w, 1, 'tailor', 1, 97 + s * 3)];
        apply(g[side]);
        let t = 0;
        while (w.winner === -1 && t < 600) { g[0].step(TICK); g[1].step(TICK); w.step(TICK); w.drainEvents(); t += TICK; }
        if (w.winner === -1) draw++; else if (w.winner === side) w1++; else w0++;
        unr += w.sides[0].stats.unravelled + w.sides[1].stats.unravelled;
        if (w.winner !== -1 && w.holdTimer[w.winner] < 45) root++;
      }
    }
    const n = w0 + w1 + draw;
    rows.push(`${name.padEnd(8)} handicapped side won ${(100 * w1 / n).toFixed(0)}%  lost ${(100 * w0 / n).toFixed(0)}%  draw ${(100 * draw / n).toFixed(0)}%  root cut wins ${(100 * root / Math.max(1, n - draw)).toFixed(0)}%  avg unravel ${(unr / n).toFixed(0)}  (n=${n})`);
    console.log(rows[rows.length - 1]);
  }
  writeFileSync(process.env.PROBE_OUT ?? 'tools/probe-result.txt', rows.join('\n') + '\n');
}, 3_600_000);
