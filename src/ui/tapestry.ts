import { GRID_H, GRID_W, T_BLOCK, T_DENSE, T_LOOSE, type Side } from '../sim/constants';
import type { Vec2 } from '../sim/geom';
import { buildTerrain, type PanelDef } from '../sim/panels';
import { Rng } from '../sim/rng';
import type { World } from '../sim/world';

/** What a won battle leaves behind: enough to weave its panel again later. */
export interface BattleRecord {
  lines: { side: Side; pts: Vec2[]; knots: number[] }[];
  unravels: { side: Side; pts: Vec2[] }[];
  holdings: (Side | -1)[];
  soldiers: { side: Side; x: number; y: number }[];
  won: boolean;
}

const round = (v: number) => Math.round(v * 10) / 10;

export function recordOf(world: World, unravels: { side: Side; pts: Vec2[] }[], won: boolean): BattleRecord {
  const pts = (ps: Vec2[]) => ps.map((p) => ({ x: round(p.x), y: round(p.y) }));
  const lines = [...world.lines.values()]
    .filter((l) => l.alive && l.laid > 0.5)
    .map((l) => ({ side: l.side, pts: pts(l.pts.slice(0, Math.floor(l.laid) + 1)), knots: l.knots.filter((k) => k <= l.laid) }));
  return {
    lines: lines.slice(0, 60),
    unravels: unravels.slice(-40).map((u) => ({ side: u.side, pts: pts(u.pts) })),
    holdings: world.holdings.map((h) => h.owner),
    soldiers: world.soldiers.filter((s) => s.alive).slice(0, 220).map((s) => ({ side: s.side, x: round(s.x), y: round(s.y) })),
    won,
  };
}

// a medieval tapestry palette: madder, woad, weld, walnut, on undyed wool
const WOOL = '#d8c69c';
const WOAD = ['#2b4a86', '#5f86c4'];
const MADDER = ['#9a2c25', '#d06a52'];
const SIDE = [WOAD, MADDER];
const GOLD = '#d6a640';
const LEAF = ['#40603a', '#5f8250', '#2c4428'];
const WATER = ['#6f8f99', '#90adb2'];

/**
 * Weave a battle into a panel: the cloth's map drawn as a tapestry, with the woods, the ford,
 * every thread still standing, the knots, the holdings under their banners and the loose thread of each snip.
 * This is the offline panel; a fal-woven one may replace it when our server answers.
 */
export function weavePanel(panel: PanelDef, rec: BattleRecord | null, w = 960, h = 600): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d')!;
  const rng = new Rng(panel.id.length * 131 + panel.index * 17 + 3);
  const B = Math.round(h * 0.075); // border
  const top = Math.round(h * 0.1); // inscription band
  const mx = B;
  const my = top + B * 0.4;
  const mw = w - B * 2;
  const mh = h - my - B * 1.15;
  const sx = mw / GRID_W;
  const sy = mh / GRID_H;
  const X = (x: number) => mx + x * sx;
  const Y = (y: number) => my + y * sy;
  const sketch = !rec; // an unwoven panel is only drawn in faint underdrawing on bare linen

  // ground
  g.fillStyle = sketch ? '#e4d8bb' : WOOL;
  g.fillRect(0, 0, w, h);

  // terrain, cell by cell, with a little hand to it
  const t = buildTerrain(panel);
  g.save();
  g.globalAlpha = sketch ? 0.25 : 1;
  for (let y = 0; y < GRID_H; y++)
    for (let x = 0; x < GRID_W; x++) {
      const c = t.cells[y * GRID_W + x];
      if (c === T_LOOSE) {
        g.fillStyle = WATER[(x + y) % 2];
        g.fillRect(X(x) - 0.5, Y(y) - 0.5, sx + 1, sy + 1);
      } else if (c === T_DENSE) {
        g.fillStyle = '#b9a873';
        g.fillRect(X(x) - 0.5, Y(y) - 0.5, sx + 1, sy + 1);
      }
    }
  // water ripples
  g.strokeStyle = sketch ? '#8a8270' : '#dfe7e2';
  g.lineWidth = 1.4;
  for (let y = 0; y < GRID_H; y++)
    for (let x = 0; x < GRID_W; x++) {
      if (t.cells[y * GRID_W + x] !== T_LOOSE || (x * 7 + y * 3) % 3) continue;
      g.beginPath();
      const cx = X(x + 0.5);
      const cy = Y(y + 0.5);
      g.moveTo(cx - sx * 0.6, cy);
      g.quadraticCurveTo(cx - sx * 0.3, cy - sy * 0.35, cx, cy);
      g.quadraticCurveTo(cx + sx * 0.3, cy + sy * 0.35, cx + sx * 0.6, cy);
      g.stroke();
    }
  // millefleur in the dense weave: little five-dot flowers
  for (let y = 0; y < GRID_H; y++)
    for (let x = 0; x < GRID_W; x++) {
      if (t.cells[y * GRID_W + x] !== T_DENSE || rng.next() > 0.55) continue;
      const cx = X(x + rng.next());
      const cy = Y(y + rng.next());
      g.fillStyle = rng.pick(['#f1e6c4', '#c9573f', '#e9c25a', '#7d9ac4']);
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        g.beginPath();
        g.arc(cx + Math.cos(a) * sx * 0.16, cy + Math.sin(a) * sx * 0.16, sx * 0.09, 0, Math.PI * 2);
        g.fill();
      }
    }
  // woods: rows of round trees, back to front
  for (let y = 0; y < GRID_H; y++)
    for (let x = 0; x < GRID_W; x++) {
      if (t.cells[y * GRID_W + x] !== T_BLOCK || (x + y * 2) % 2) continue;
      const cx = X(x + 0.5 + (rng.next() - 0.5) * 0.6);
      const cy = Y(y + 0.5);
      g.fillStyle = '#5b3d22';
      g.fillRect(cx - sx * 0.08, cy, sx * 0.16, sy * 0.7);
      g.fillStyle = LEAF[(x * 3 + y) % 3];
      g.beginPath();
      g.arc(cx, cy, sx * 0.78, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = 'rgba(30,40,20,0.55)';
      g.lineWidth = 1.2;
      g.stroke();
      g.fillStyle = 'rgba(220,230,170,0.25)';
      g.beginPath();
      g.arc(cx - sx * 0.25, cy - sy * 0.25, sx * 0.25, 0, Math.PI * 2);
      g.fill();
    }
  g.restore();

  const path = (pts: Vec2[], wob = 0) => {
    g.beginPath();
    pts.forEach((p, i) => {
      const o = wob ? Math.sin(i * 1.9 + p.x) * wob : 0;
      if (i === 0) g.moveTo(X(p.x) + o, Y(p.y) - o);
      else g.lineTo(X(p.x) + o, Y(p.y) - o);
    });
  };

  if (rec) {
    // loose thread from every snip: faded curls
    for (const u of rec.unravels) {
      g.strokeStyle = SIDE[u.side][1];
      g.globalAlpha = 0.75;
      g.lineWidth = sx * 0.16;
      g.lineCap = 'round';
      g.beginPath();
      u.pts.forEach((p, i) => {
        const a = i * 2.3;
        const r = sx * 0.55;
        const px = X(p.x) + Math.cos(a) * r;
        const py = Y(p.y) + Math.sin(a) * r;
        if (i === 0) g.moveTo(px, py);
        else g.quadraticCurveTo(X(p.x), Y(p.y), px, py);
      });
      g.stroke();
      g.globalAlpha = 1;
    }
    // standing thread: a dark couched cord with a light satin stitch running along it
    for (const l of rec.lines) {
      const [dark, light] = SIDE[l.side];
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.strokeStyle = 'rgba(30,20,10,0.45)';
      g.lineWidth = sx * 0.5;
      path(l.pts);
      g.stroke();
      g.strokeStyle = dark;
      g.lineWidth = sx * 0.36;
      path(l.pts);
      g.stroke();
      g.strokeStyle = light;
      g.lineWidth = sx * 0.12;
      g.setLineDash([sx * 0.45, sx * 0.35]);
      path(l.pts);
      g.stroke();
      g.setLineDash([]);
      for (const k of l.knots) {
        const p = l.pts[k];
        if (!p) continue;
        g.fillStyle = GOLD;
        g.beginPath();
        g.arc(X(p.x), Y(p.y), sx * 0.42, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = dark;
        g.lineWidth = 1.5;
        g.stroke();
      }
    }
  }

  // holdings: gold towers flying the banner of whoever held them at the end
  panel.holdings.forEach((hp, i) => {
    const owner = rec ? rec.holdings[i] : -1;
    const cx = X(hp.x);
    const cy = Y(hp.y);
    const s = sx * 1.25;
    g.globalAlpha = sketch ? 0.35 : 1;
    g.fillStyle = 'rgba(40,25,10,0.35)';
    g.beginPath();
    g.ellipse(cx, cy + s * 0.95, s * 1.1, s * 0.3, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = GOLD;
    g.strokeStyle = '#6b4a16';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(cx - s * 0.7, cy + s);
    g.lineTo(cx - s * 0.7, cy - s * 0.4);
    for (let k = 0; k < 4; k++) {
      const x0 = cx - s * 0.7 + (k * s * 1.4) / 3.5;
      g.lineTo(x0, cy - s * 0.7);
      g.lineTo(x0 + s * 0.2, cy - s * 0.7);
      g.lineTo(x0 + s * 0.2, cy - s * 0.4);
      g.lineTo(x0 + s * 0.4, cy - s * 0.4);
    }
    g.lineTo(cx + s * 0.7, cy - s * 0.4);
    g.lineTo(cx + s * 0.7, cy + s);
    g.closePath();
    g.fill();
    g.stroke();
    g.fillStyle = '#4a3214';
    g.beginPath();
    g.arc(cx, cy + s * 0.55, s * 0.25, Math.PI, 0);
    g.lineTo(cx + s * 0.25, cy + s);
    g.lineTo(cx - s * 0.25, cy + s);
    g.fill();
    if (owner !== -1) {
      g.strokeStyle = '#3a2810';
      g.beginPath();
      g.moveTo(cx, cy - s * 0.7);
      g.lineTo(cx, cy - s * 1.9);
      g.stroke();
      g.fillStyle = SIDE[owner][0];
      g.beginPath();
      g.moveTo(cx, cy - s * 1.9);
      g.lineTo(cx + s * 0.95, cy - s * 1.65);
      g.lineTo(cx, cy - s * 1.4);
      g.fill();
    }
    g.globalAlpha = 1;
  });

  // spools: two great bobbins at the edges
  panel.spools.forEach((sp, i) => {
    const cx = X(Math.max(1.4, Math.min(GRID_W - 1.4, sp.x)));
    const cy = Y(sp.y);
    g.globalAlpha = sketch ? 0.35 : 1;
    g.fillStyle = '#7a5530';
    g.fillRect(cx - sx * 0.9, cy - sy * 1.6, sx * 1.8, sy * 0.35);
    g.fillRect(cx - sx * 0.9, cy + sy * 1.25, sx * 1.8, sy * 0.35);
    g.fillStyle = SIDE[i][0];
    g.fillRect(cx - sx * 0.6, cy - sy * 1.25, sx * 1.2, sy * 2.5);
    g.strokeStyle = SIDE[i][1];
    g.lineWidth = 1;
    for (let k = 0; k < 6; k++) {
      g.beginPath();
      g.moveTo(cx - sx * 0.6, cy - sy * 1.1 + k * sy * 0.45);
      g.lineTo(cx + sx * 0.6, cy - sy * 0.95 + k * sy * 0.45);
      g.stroke();
    }
    g.globalAlpha = 1;
  });

  // the soldiers still standing, as small stitched figures
  if (rec) {
    for (const s of rec.soldiers) {
      const cx = X(s.x);
      const cy = Y(s.y);
      const k = sx * 0.55;
      g.fillStyle = SIDE[s.side][0];
      g.beginPath();
      g.moveTo(cx, cy - k * 0.6);
      g.lineTo(cx + k * 0.55, cy + k * 0.9);
      g.lineTo(cx - k * 0.55, cy + k * 0.9);
      g.closePath();
      g.fill();
      g.fillStyle = '#e9c9a0';
      g.beginPath();
      g.arc(cx, cy - k * 0.85, k * 0.32, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#3a2a1a';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(cx + k * 0.5, cy - k * 1.2);
      g.lineTo(cx + k * 0.5, cy + k * 0.8);
      g.stroke();
    }
  }

  // the weave itself: horizontal weft and vertical warp shading over everything
  g.save();
  for (let y = 0; y < h; y += 3) {
    g.fillStyle = y % 6 === 0 ? 'rgba(255,245,220,0.07)' : 'rgba(40,25,10,0.07)';
    g.fillRect(0, y, w, 1.5);
  }
  for (let x = 0; x < w; x += 4) {
    g.fillStyle = 'rgba(30,20,10,0.05)';
    g.fillRect(x, 0, 1, h);
  }
  // slubs: the irregular thickness of handspun wool
  for (let i = 0; i < (w * h) / 900; i++) {
    g.fillStyle = rng.next() < 0.5 ? 'rgba(255,250,230,0.08)' : 'rgba(30,20,10,0.08)';
    g.fillRect(rng.next() * w, rng.next() * h, 6 + rng.next() * 18, 1.5);
  }
  g.restore();

  // the border: woad ground, a running vine of madder and weld
  g.fillStyle = sketch ? '#9aa1a8' : '#243a66';
  g.fillRect(0, 0, w, top);
  g.fillRect(0, h - B, w, B);
  g.fillRect(0, 0, B * 0.6, h);
  g.fillRect(w - B * 0.6, 0, B * 0.6, h);
  g.strokeStyle = sketch ? '#c8c0ad' : GOLD;
  g.lineWidth = 2;
  g.strokeRect(B * 0.6 + 2, top + 2, w - B * 1.2 - 4, h - top - B - 4);
  g.fillStyle = sketch ? '#c8c0ad' : '#c9573f';
  for (let x = B; x < w - B; x += h * 0.05) {
    const y = h - B / 2 + Math.sin(x * 0.05) * B * 0.18;
    g.beginPath();
    g.arc(x, y, B * 0.13, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = sketch ? '#c8c0ad' : GOLD;
  for (let x = B * 1.5; x < w - B; x += h * 0.1) {
    const y = h - B / 2 - Math.sin(x * 0.05) * B * 0.18;
    g.beginPath();
    g.ellipse(x, y, B * 0.18, B * 0.08, 0.6, 0, Math.PI * 2);
    g.fill();
  }
  // the inscription
  g.fillStyle = sketch ? '#ece4d0' : '#f0d488';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `${Math.round(top * 0.46)}px 'IM Fell English', Georgia, serif`;
  g.fillText(panel.latin, w / 2, top / 2 + 2);
  return cv;
}

/** Where the battle field sits inside a w x h panel, under the inscription band and inside the border. */
export function fieldRect(w: number, h: number) {
  const B = Math.round(h * 0.075);
  const top = Math.round(h * 0.1);
  const my = top + B * 0.4;
  return { x: B, y: my, w: w - B * 2, h: h - my - B * 1.15 };
}

/** A panel as a small JPEG for keeping between visits. */
export function panelDataUrl(panel: PanelDef, rec: BattleRecord, w = 768, h = 480, field: HTMLCanvasElement | null = null) {
  const cv = weavePanel(panel, rec, w, h);
  if (field) {
    // the real cloth, as the battle left it, laid into the panel inside our border and inscription
    const d = fieldRect(w, h);
    const g = cv.getContext('2d')!;
    g.drawImage(field, d.x, d.y, d.w, d.h);
    g.strokeStyle = 'rgba(70,45,20,0.55)';
    g.lineWidth = 2;
    g.strokeRect(d.x, d.y, d.w, d.h);
  }
  return cv.toDataURL('image/jpeg', 0.82);
}
