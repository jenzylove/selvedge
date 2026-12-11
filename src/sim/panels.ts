import { GRID_H, GRID_W, T_BLOCK, T_DENSE, T_LOOSE, T_PLAIN } from './constants';
import { closestOnSeg, type Vec2 } from './geom';
import { Rng } from './rng';

export type GeneralId = 'weaver' | 'cutter' | 'queen' | 'tailor';

export type Shape =
  | { type: 'river'; pts: Vec2[]; width: number; terrain: number }
  | { type: 'ellipse'; c: Vec2; rx: number; ry: number; terrain: number }
  | { type: 'rect'; x: number; y: number; w: number; h: number; terrain: number };

export interface PanelDef {
  id: string;
  index: number; // 0..7 in the campaign; -1 for skirmish/daily
  name: string; // English name, e.g. "The River Ford"
  latin: string; // the inscription woven above it
  general: GeneralId;
  spools: [Vec2, Vec2]; // you, rival
  holdings: [Vec2, Vec2, Vec2];
  shapes: Shape[];
  tutorial?: boolean;
}

export interface Terrain {
  w: number;
  h: number;
  cells: Uint8Array;
}

export function buildTerrain(panel: PanelDef): Terrain {
  const cells = new Uint8Array(GRID_W * GRID_H);
  for (let y = 0; y < GRID_H; y++) {
    for (let x = 0; x < GRID_W; x++) {
      const p = { x: x + 0.5, y: y + 0.5 };
      let t = T_PLAIN;
      for (const s of panel.shapes) {
        if (inShape(p, s)) t = s.terrain;
      }
      cells[y * GRID_W + x] = t;
    }
  }
  // keep spools and holdings clear
  for (const c of [...panel.spools, ...panel.holdings]) {
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++) {
        const x = Math.floor(c.x) + dx;
        const y = Math.floor(c.y) + dy;
        if (x >= 0 && y >= 0 && x < GRID_W && y < GRID_H && cells[y * GRID_W + x] === T_BLOCK) cells[y * GRID_W + x] = T_PLAIN;
      }
  }
  return { w: GRID_W, h: GRID_H, cells };
}

export function inShape(p: Vec2, s: Shape): boolean {
  if (s.type === 'rect') return p.x >= s.x && p.x <= s.x + s.w && p.y >= s.y && p.y <= s.y + s.h;
  if (s.type === 'ellipse') return ((p.x - s.c.x) / s.rx) ** 2 + ((p.y - s.c.y) / s.ry) ** 2 <= 1;
  const r2 = (s.width / 2) ** 2;
  for (let i = 0; i < s.pts.length - 1; i++) if (closestOnSeg(p, s.pts[i], s.pts[i + 1]).d2 <= r2) return true;
  return false;
}

export function terrainAt(t: Terrain, p: Vec2): number {
  const x = Math.floor(p.x);
  const y = Math.floor(p.y);
  if (x < 0 || y < 0 || x >= t.w || y >= t.h) return T_BLOCK;
  return t.cells[y * t.w + x];
}

const P = (x: number, y: number): Vec2 => ({ x, y });

export const CAMPAIGN: PanelDef[] = [
  {
    id: 'river-ford',
    index: 0,
    name: 'The River Ford',
    latin: 'UBI EXERCITUS AD VADUM VENIT',
    general: 'weaver',
    tutorial: true,
    spools: [P(1.2, 15), P(62.8, 20)],
    holdings: [P(24, 22), P(34, 14), P(44, 25)],
    shapes: [
      { type: 'river', pts: [P(30, -2), P(29, 8), P(33, 18), P(30, 28), P(32, 38)], width: 4.2, terrain: T_LOOSE },
      { type: 'ellipse', c: P(52, 7), rx: 5, ry: 3.2, terrain: T_BLOCK },
      { type: 'ellipse', c: P(8, 31), rx: 6, ry: 3, terrain: T_BLOCK },
      { type: 'ellipse', c: P(46, 31), rx: 6, ry: 3.5, terrain: T_DENSE },
    ],
  },
  {
    id: 'mill',
    index: 1,
    name: 'The Loom Mill',
    latin: 'HIC TEXTOR MOLAM DEFENDIT',
    general: 'weaver',
    spools: [P(1.2, 18), P(62.8, 18)],
    holdings: [P(32, 8), P(32, 18), P(32, 28)],
    shapes: [
      { type: 'rect', x: 26, y: 12, w: 3, h: 3, terrain: T_BLOCK },
      { type: 'rect', x: 35, y: 21, w: 3, h: 3, terrain: T_BLOCK },
      { type: 'river', pts: [P(-2, 30), P(20, 26), P(44, 34), P(66, 30)], width: 3, terrain: T_LOOSE },
      { type: 'ellipse', c: P(18, 9), rx: 5, ry: 3, terrain: T_DENSE },
      { type: 'ellipse', c: P(46, 9), rx: 5, ry: 3, terrain: T_DENSE },
    ],
  },
  {
    id: 'hedge',
    index: 2,
    name: 'The Long Hedge',
    latin: 'TONSOR PER SAEPEM CURRIT',
    general: 'cutter',
    spools: [P(1.2, 30), P(62.8, 6)],
    holdings: [P(20, 10), P(32, 18), P(44, 26)],
    shapes: [
      { type: 'river', pts: [P(10, 18), P(26, 18)], width: 1.8, terrain: T_BLOCK },
      { type: 'river', pts: [P(38, 18), P(54, 18)], width: 1.8, terrain: T_BLOCK },
      { type: 'ellipse', c: P(32, 6), rx: 7, ry: 3, terrain: T_LOOSE },
      { type: 'ellipse', c: P(32, 30), rx: 7, ry: 3, terrain: T_LOOSE },
    ],
  },
  {
    id: 'marsh',
    index: 3,
    name: 'The Salt Marsh',
    latin: 'IN PALUDE SALSA FILA PERIERUNT',
    general: 'cutter',
    spools: [P(32, 34.8), P(32, 1.2)],
    holdings: [P(14, 18), P(32, 18), P(50, 18)],
    shapes: [
      { type: 'ellipse', c: P(23, 18), rx: 6, ry: 9, terrain: T_LOOSE },
      { type: 'ellipse', c: P(41, 18), rx: 6, ry: 9, terrain: T_LOOSE },
      { type: 'ellipse', c: P(6, 6), rx: 5, ry: 4, terrain: T_DENSE },
      { type: 'ellipse', c: P(58, 30), rx: 5, ry: 4, terrain: T_DENSE },
    ],
  },
  {
    id: 'golden-hill',
    index: 4,
    name: 'The Golden Hill',
    latin: 'REGINA AURUM SUPER OMNIA TEXIT',
    general: 'queen',
    spools: [P(1.2, 6), P(62.8, 30)],
    holdings: [P(26, 24), P(32, 16), P(40, 9)],
    shapes: [
      { type: 'ellipse', c: P(32, 16), rx: 10, ry: 7, terrain: T_DENSE },
      { type: 'ellipse', c: P(14, 28), rx: 6, ry: 3.5, terrain: T_BLOCK },
      { type: 'ellipse', c: P(50, 7), rx: 6, ry: 3.5, terrain: T_BLOCK },
    ],
  },
  {
    id: 'bridges',
    index: 5,
    name: 'The Twin Bridges',
    latin: 'DUO PONTES, UNUM REGNUM',
    general: 'queen',
    spools: [P(1.2, 18), P(62.8, 18)],
    holdings: [P(32, 7), P(32, 18), P(32, 29)],
    shapes: [
      { type: 'river', pts: [P(32, -2), P(31, 12), P(33, 24), P(32, 38)], width: 6, terrain: T_BLOCK },
      { type: 'rect', x: 27, y: 5.5, w: 10, h: 3, terrain: T_PLAIN },
      { type: 'rect', x: 27, y: 27.5, w: 10, h: 3, terrain: T_PLAIN },
      { type: 'rect', x: 28.5, y: 16, w: 7, h: 4, terrain: T_LOOSE },
    ],
  },
  {
    id: 'broken-hem',
    index: 6,
    name: 'The Broken Hem',
    latin: 'SARTOR VESTIGIA TUA SEQUITUR',
    general: 'tailor',
    spools: [P(1.2, 34), P(62.8, 2)],
    holdings: [P(16, 8), P(32, 18), P(48, 28)],
    shapes: [
      { type: 'river', pts: [P(-2, 20), P(14, 18), P(22, 26), P(34, 30)], width: 2.6, terrain: T_LOOSE },
      { type: 'river', pts: [P(30, 6), P(42, 10), P(50, 18), P(66, 16)], width: 2.6, terrain: T_LOOSE },
      { type: 'ellipse', c: P(24, 13), rx: 3, ry: 2.5, terrain: T_BLOCK },
      { type: 'ellipse', c: P(40, 23), rx: 3, ry: 2.5, terrain: T_BLOCK },
    ],
  },
  {
    id: 'last-selvedge',
    index: 7,
    name: 'The Last Selvedge',
    latin: 'FINIS TELAE, FINIS BELLI',
    general: 'tailor',
    spools: [P(1.2, 18), P(62.8, 18)],
    holdings: [P(22, 18), P(32, 8), P(42, 18)],
    shapes: [
      { type: 'ellipse', c: P(32, 26), rx: 8, ry: 4, terrain: T_BLOCK },
      { type: 'ellipse', c: P(32, 18), rx: 4, ry: 3, terrain: T_DENSE },
      { type: 'river', pts: [P(12, -2), P(14, 12), P(10, 38)], width: 2.4, terrain: T_LOOSE },
      { type: 'river', pts: [P(52, -2), P(50, 24), P(54, 38)], width: 2.4, terrain: T_LOOSE },
    ],
  },
];

export const GENERAL_NAMES: Record<GeneralId, string> = {
  weaver: 'The Weaver',
  cutter: 'The Cutter',
  queen: 'The Queen',
  tailor: 'The Tailor',
};

/** A fixed daily layout, the same for everyone on a given date. */
export function dailyPanel(seed: number): PanelDef {
  const rng = new Rng(seed);
  // draw layouts until one lets both spools reach all three holdings
  for (let tries = 0; tries < 40; tries++) {
    const p = drawDaily(rng);
    if (connected(p)) return p;
  }
  return { ...CAMPAIGN[1], id: 'daily', index: -1, name: 'The Daily Panel' };
}

/** Can every spool walk to every holding (4-way steps over cells that aren't blocked)? */
function connected(panel: PanelDef): boolean {
  // no woods or stone within three spans of a spool or a holding
  for (const c of [...panel.spools, ...panel.holdings])
    for (const sh of panel.shapes)
      if (sh.terrain === T_BLOCK)
        for (let dy = -3; dy <= 3; dy += 1.5) for (let dx = -3; dx <= 3; dx += 1.5) if (inShape({ x: c.x + dx, y: c.y + dy }, sh)) return false;
  const t = buildTerrain(panel);
  const cell = (p: Vec2) => Math.min(t.h - 1, Math.max(0, Math.floor(p.y))) * t.w + Math.min(t.w - 1, Math.max(0, Math.floor(p.x)));
  const seen = new Uint8Array(t.w * t.h);
  const start = cell(panel.spools[0]);
  const q = [start];
  seen[start] = 1;
  while (q.length) {
    const c = q.pop() as number;
    const x = c % t.w;
    const y = (c - x) / t.w;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= t.w || ny >= t.h) continue;
      const n = ny * t.w + nx;
      if (seen[n] || t.cells[n] === T_BLOCK) continue;
      seen[n] = 1;
      q.push(n);
    }
  }
  return [panel.spools[1], ...panel.holdings].every((p) => seen[cell(p)] === 1);
}

function drawDaily(rng: Rng): PanelDef {
  const generals: GeneralId[] = ['weaver', 'cutter', 'queen', 'tailor'];
  const shapes: Shape[] = [];
  const nShapes = rng.int(3, 5);
  for (let i = 0; i < nShapes; i++) {
    const terrain = rng.pick([T_LOOSE, T_LOOSE, T_DENSE, T_BLOCK]);
    if (terrain !== T_BLOCK && rng.next() < 0.4) {
      const x0 = rng.range(10, 54);
      shapes.push({
        type: 'river',
        pts: [P(x0, -2), P(x0 + rng.range(-6, 6), 12), P(x0 + rng.range(-6, 6), 24), P(x0 + rng.range(-6, 6), 38)],
        width: rng.range(2.4, 4),
        terrain,
      });
    } else {
      shapes.push({ type: 'ellipse', c: P(rng.range(12, 52), rng.range(5, 31)), rx: rng.range(3, 7), ry: rng.range(2.5, 4.5), terrain });
    }
  }
  const ly = rng.range(8, 28);
  return {
    id: 'daily',
    index: -1,
    name: 'The Daily Panel',
    latin: 'HODIE OMNES EADEM TELA PUGNANT',
    general: rng.pick(generals),
    spools: [P(1.2, ly), P(62.8, 36 - ly)],
    holdings: [P(rng.range(20, 26), rng.range(8, 28)), P(32, rng.range(10, 26)), P(rng.range(38, 44), rng.range(8, 28))],
    shapes,
  };
}
