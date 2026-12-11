import { defaultMods, type Mods } from '../sim/world';
import type { GeneralId } from '../sim/panels';
import type { Rng } from '../sim/rng';

export interface Upgrade {
  id: string;
  name: string;
  text: string;
  apply: (m: Mods) => void;
}

/** What you can take between panels of the campaign. Each one once. */
export const UPGRADES: Upgrade[] = [
  { id: 'shears', name: 'Sharper shears', text: 'Your soldiers snip 30% faster.', apply: (m) => (m.cutSpeed *= 1.3) },
  { id: 'spool', name: 'A heavier spool', text: 'Your spool holds 40 more thread.', apply: (m) => (m.capBonus += 40) },
  { id: 'indigo', name: 'Indigo dye', text: 'Your lines hide in loose weave as well as dense.', apply: (m) => (m.indigo = true) },
  { id: 'double', name: 'The double knot', text: 'Your knots hold even when gold knights cut.', apply: (m) => (m.doubleKnot = true) },
  { id: 'tithe', name: 'The ford toll', text: 'Half a thread more every second.', apply: (m) => (m.incomeBonus += 0.5) },
  { id: 'fleece', name: 'Fleece mail', text: 'Wool footmen fight one stronger.', apply: (m) => (m.woolBonus += 1) },
  { id: 'bobbins', name: 'Light bobbins', text: 'Every column marches 15% faster.', apply: (m) => (m.speedMul *= 1.15) },
  { id: 'garrison', name: 'A spool garrison', text: 'Two more guards stand at your spool.', apply: (m) => (m.guards += 2) },
  { id: 'purse', name: 'A gilded purse', text: 'Gold thread costs 3 a span, not 4.', apply: (m) => (m.goldDiscount += 1) },
  { id: 'wax', name: 'Waxed cord', text: 'Knots cost 5 thread, not 8.', apply: (m) => (m.knotCost = 5) },
];

export const upgradeById = (id: string) => UPGRADES.find((u) => u.id === id);

export function modsFrom(ids: string[]): Mods {
  const m = defaultMods();
  for (const id of ids) upgradeById(id)?.apply(m);
  return m;
}

/** Three upgrades you haven't taken, drawn at random. */
export function offer(taken: string[], rng: Rng, n = 3): Upgrade[] {
  const left = UPGRADES.filter((u) => !taken.includes(u.id));
  const out: Upgrade[] = [];
  while (out.length < n && left.length) out.push(left.splice(Math.floor(rng.next() * left.length), 1)[0]);
  return out;
}

/** The rival's own gifts: each general has a strength, and later panels add to it. The Tailor copies yours. */
export function rivalMods(general: GeneralId, panelIndex: number, yours: string[]): Mods {
  if (general === 'tailor') return modsFrom(yours);
  const m = defaultMods();
  if (general === 'weaver') m.knotCost = 6;
  if (general === 'cutter') m.cutSpeed *= 1.25;
  if (general === 'queen') m.goldDiscount += 1;
  m.incomeBonus += Math.max(0, panelIndex - 1) * 0.12;
  if (panelIndex >= 4) m.capBonus += 20;
  return m;
}
