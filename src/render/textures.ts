import * as THREE from 'three';
import { GRID_H, GRID_W, T_BLOCK, T_DENSE, T_LOOSE, type Kind, type Side } from '../sim/constants';
import { inShape, type PanelDef } from '../sim/panels';
import { GOLD, INK, LINEN, SIDE_COLORS, SIDE_TRIM, SKIN } from './palette';
import { couched, makeCanvas, outline, rand, reseed, running, satin, shade, type Ctx } from './stitch';

export const MARGIN_X = 2.6;
export const MARGIN_Y = 4.6;
export const CLOTH_W = GRID_W + MARGIN_X * 2;
export const CLOTH_H = GRID_H + MARGIN_Y * 2;

function finish(c: HTMLCanvasElement, srgb = true, aniso = 8) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}

// ---------------------------------------------------------------- the cloth

export function paintCloth(panel: PanelDef, pxPerSpan = 44): HTMLCanvasElement {
  reseed(panel.id.length * 977 + panel.index * 31 + 7);
  const W = Math.round(CLOTH_W * pxPerSpan);
  const H = Math.round(CLOTH_H * pxPerSpan);
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d')!;
  const S = pxPerSpan;
  const ox = MARGIN_X * S;
  const oy = MARGIN_Y * S;
  const P = (x: number, y: number): [number, number] => [ox + x * S, oy + y * S];

  // linen ground with mottling
  ctx.fillStyle = LINEN;
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 900; i++) {
    const x = rand() * W;
    const y = rand() * H;
    const r = (0.5 + rand() * 3) * S;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const dark = rand() < 0.55;
    g.addColorStop(0, dark ? 'rgba(120,96,60,0.05)' : 'rgba(255,248,230,0.06)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // grain: warp and weft
  ctx.globalAlpha = 0.07;
  for (let x = 0; x < W; x += 3) {
    ctx.fillStyle = rand() < 0.5 ? '#6b5636' : '#fff6e0';
    ctx.fillRect(x, 0, 1, H);
  }
  for (let y = 0; y < H; y += 3) {
    ctx.fillStyle = rand() < 0.5 ? '#6b5636' : '#fff6e0';
    ctx.fillRect(0, y, W, 1);
  }
  ctx.globalAlpha = 1;
  // slubs
  for (let i = 0; i < 260; i++) {
    const horiz = rand() < 0.5;
    const x = rand() * W;
    const y = rand() * H;
    const L = (0.5 + rand() * 2.5) * S;
    ctx.strokeStyle = rand() < 0.5 ? 'rgba(110,88,55,0.18)' : 'rgba(255,250,235,0.25)';
    ctx.lineWidth = 1.2 + rand();
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(horiz ? x + L : x, horiz ? y : y + L);
    ctx.stroke();
  }

  // terrain, shape by shape
  ctx.save();
  ctx.beginPath();
  ctx.rect(ox, oy, GRID_W * S, GRID_H * S);
  ctx.clip();
  const cellPath = (terrain: number) => {
    const p = new Path2D();
    const step = 0.25;
    for (let y = 0; y < GRID_H; y += step)
      for (let x = 0; x < GRID_W; x += step) {
        const q = { x: x + step / 2, y: y + step / 2 };
        let t = 0;
        for (const s of panel.shapes) if (inShape(q, s)) t = s.terrain;
        if (t === terrain) p.rect(ox + x * S - 0.5, oy + y * S - 0.5, step * S + 1, step * S + 1);
      }
    return p;
  };
  const loose = cellPath(T_LOOSE);
  const dense = cellPath(T_DENSE);
  const block = cellPath(T_BLOCK);

  // loose weave: water/marsh as couched wavy wool in woad-green
  ctx.save();
  ctx.clip(loose);
  ctx.fillStyle = 'rgba(96,128,126,0.32)';
  ctx.fillRect(0, 0, W, H);
  for (let y = 0; y < H; y += S * 0.42) {
    const pts: [number, number][] = [];
    const ph = rand() * 10;
    for (let x = 0; x <= W; x += S * 0.3) pts.push([x, y + Math.sin(x / (S * 1.3) + ph) * S * 0.12]);
    couched(ctx, pts, rand() < 0.5 ? '#557c86' : '#6e9a96', S * 0.13);
  }
  ctx.restore();

  // dense weave: tight brown-olive cross-hatch (laid work)
  ctx.save();
  ctx.clip(dense);
  ctx.fillStyle = 'rgba(122,110,70,0.42)';
  ctx.fillRect(0, 0, W, H);
  ctx.lineWidth = S * 0.05;
  for (let d = -H; d < W; d += S * 0.18) {
    ctx.strokeStyle = rand() < 0.5 ? 'rgba(80,72,40,0.45)' : 'rgba(150,138,90,0.4)';
    ctx.beginPath();
    ctx.moveTo(d, 0);
    ctx.lineTo(d + H, H);
    ctx.stroke();
  }
  for (let y = 0; y < H; y += S * 0.6) running(ctx, [[0, y], [W, y]], 'rgba(205,180,110,0.55)', S * 0.05, S * 0.25, S * 0.35);
  ctx.restore();

  // blocked: embroidered woods (trees in satin stitch)
  ctx.save();
  ctx.clip(block);
  ctx.fillStyle = 'rgba(70,86,52,0.35)';
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
  const trees: [number, number][] = [];
  for (let y = 0; y < GRID_H; y += 0.85)
    for (let x = 0; x < GRID_W; x += 0.95) {
      const q = { x: x + rand() * 0.5, y: y + rand() * 0.5 };
      let t = 0;
      for (const s of panel.shapes) if (inShape(q, s)) t = s.terrain;
      if (t === T_BLOCK) trees.push([q.x, q.y]);
    }
  trees.sort((a, b) => a[1] - b[1]);
  for (const [x, y] of trees) drawTree(ctx, ...P(x, y), S * (0.75 + rand() * 0.35));

  // scenes in the open cloth, as the tapestry fills its ground: hamlets, trees, hills, birds, and longships on the water.
  // Slightly faded, so the armies' threads stay the loudest thing on the cloth.
  const terrainAt = (q: { x: number; y: number }) => {
    let t = 0;
    for (const sh of panel.shapes) if (inShape(q, sh)) t = sh.terrain;
    return t;
  };
  const keepClear = [...panel.spools.map((p) => ({ ...p, r: 5.5 })), ...panel.holdings.map((p) => ({ ...p, r: 4.2 }))];
  const placed: { x: number; y: number }[] = [];
  const free = (q: { x: number; y: number }, gap: number) =>
    keepClear.every((k) => Math.hypot(k.x - q.x, k.y - q.y) > k.r) && placed.every((p) => Math.hypot(p.x - q.x, p.y - q.y) > gap);
  ctx.save();
  ctx.globalAlpha = 0.62;
  // longships on loose weave (rivers, marsh)
  for (let tries = 0; tries < 400 && placed.length < 2; tries++) {
    const q = { x: 4 + rand() * (GRID_W - 8), y: 3 + rand() * (GRID_H - 6) };
    if (terrainAt(q) !== T_LOOSE || !free(q, 10)) continue;
    // the whole hull must sit on water
    if (terrainAt({ x: q.x - 1.2, y: q.y }) !== T_LOOSE || terrainAt({ x: q.x + 1.2, y: q.y }) !== T_LOOSE) continue;
    placed.push(q);
    drawShip(ctx, ...P(q.x, q.y), S * 3.4, rand() < 0.5);
  }
  const motifs = ['hamlet', 'trees', 'birds', 'hills', 'hamlet', 'trees', 'birds', 'hills', 'hamlet', 'trees', 'birds', 'hills', 'trees', 'birds'];
  let m = 0;
  for (let tries = 0; tries < 1500 && m < motifs.length; tries++) {
    const q = { x: 3 + rand() * (GRID_W - 6), y: 2.5 + rand() * (GRID_H - 5) };
    if (terrainAt(q) !== 0 || !free(q, 6.5)) continue;
    const ok = [-2.6, 2.6].every((dx) => terrainAt({ x: q.x + dx, y: q.y }) === 0);
    if (!ok) continue;
    placed.push(q);
    const [x, y] = P(q.x, q.y);
    const kind = motifs[m++];
    if (kind === 'hamlet') {
      drawHouse(ctx, x - S * 1.5, y, S * 2.7, rand());
      drawHouse(ctx, x + S * 1.2, y + S * 0.3, S * 2.1, rand());
      drawTree(ctx, x + S * 2.9, y + S * 0.3, S * 1.6);
    } else if (kind === 'trees') {
      drawTree(ctx, x - S * 0.9, y, S * 2);
      drawTree(ctx, x + S * 0.8, y + S * 0.2, S * 1.7);
      drawTree(ctx, x, y + S * 0.5, S * 1.4);
    } else if (kind === 'birds') {
      const colors = ['#2e5f93', '#9c2b25', '#3f6b46', '#c79a3a'];
      for (let i = 0; i < 3; i++) drawBird(ctx, x + (i - 1) * S * 1.6, y + Math.sin(i * 2.1) * S * 0.6, S * 1.35, colors[(i + m) % colors.length], i === 1);
    } else drawHills(ctx, x, y, S * 1.8);
  }
  ctx.restore();
  ctx.restore();

  // the selvedge: a double stitched edge around the field
  const edge: [number, number][] = [P(0, 0), P(GRID_W, 0), P(GRID_W, GRID_H), P(0, GRID_H), P(0, 0)];
  couched(ctx, edge, '#8a6a3a', S * 0.12);
  const edge2: [number, number][] = [P(-0.35, -0.35), P(GRID_W + 0.35, -0.35), P(GRID_W + 0.35, GRID_H + 0.35), P(-0.35, GRID_H + 0.35), P(-0.35, -0.35)];
  running(ctx, edge2, '#6d4f2a', S * 0.06, S * 0.3, S * 0.18);

  // spool homes
  panel.spools.forEach((sp, side) => {
    const [x, y] = P(sp.x, sp.y);
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, S * 2.4, 0, Math.PI * 2);
    ctx.setLineDash([S * 0.25, S * 0.18]);
    ctx.strokeStyle = shade(SIDE_COLORS[side as Side].wool, 0.1);
    ctx.lineWidth = S * 0.07;
    ctx.stroke();
    ctx.restore();
  });
  // holding grounds: faint gold rings
  for (const h of panel.holdings) {
    const [x, y] = P(h.x, h.y);
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, S * 1.9, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(176,132,48,0.55)';
    ctx.lineWidth = S * 0.06;
    ctx.setLineDash([S * 0.15, S * 0.12]);
    ctx.stroke();
    ctx.restore();
  }

  drawBands(ctx, W, H, S, oy, panel);
  return c;
}

function drawTreeRaw(ctx: Ctx, x: number, y: number, s: number) {
  const trunk = new Path2D();
  trunk.rect(x - s * 0.06, y - s * 0.15, s * 0.12, s * 0.45);
  satin(ctx, trunk, '#6b4a2a', 0, 1.2, 1.2, 0.1);
  const crown = new Path2D();
  const r = s * 0.36;
  crown.ellipse(x, y - s * 0.35, r * (0.85 + rand() * 0.3), r, 0, 0, Math.PI * 2);
  const greens = ['#4f6b3a', '#5e7b3f', '#6f7f3a', '#3f5d3b'];
  satin(ctx, crown, greens[Math.floor(rand() * greens.length)], 0.9 + rand() * 0.6, 1.5, 1.4, 0.22);
  outline(ctx, crown, 'rgba(40,40,25,0.7)', 1.2, 2.5);
}

function drawBands(ctx: Ctx, W: number, H: number, S: number, oy: number, panel: PanelDef) {
  const bandH = oy - S * 0.8;
  const bands = [S * 0.4, H - S * 0.4 - bandH];
  const colors = ['#9c2b25', '#3f6b46', '#c79a3a', '#2e5f93', '#7a4b2e'];
  bands.forEach((by, bi) => {
    couched(ctx, [[S * 0.4, by], [W - S * 0.4, by]], '#5b3f22', S * 0.1);
    couched(ctx, [[S * 0.4, by + bandH], [W - S * 0.4, by + bandH]], '#5b3f22', S * 0.1);
    const unit = S * 5.2;
    let k = 0;
    for (let x = S * 1.2; x < W - S; x += unit, k++) {
      // slanted bars as in the Bayeux border
      const bar = new Path2D();
      bar.moveTo(x, by + bandH * 0.1);
      bar.lineTo(x + S * 0.55, by + bandH * 0.1);
      bar.lineTo(x + S * 1.35, by + bandH * 0.9);
      bar.lineTo(x + S * 0.8, by + bandH * 0.9);
      bar.closePath();
      satin(ctx, bar, colors[k % colors.length], 1.1, 1.6, 1.5, 0.2);
      outline(ctx, bar, 'rgba(40,30,20,0.8)', 1.3);
      const mx = x + unit * 0.55;
      const my = by + bandH * 0.55;
      if (bi === 0 && Math.abs(mx - W / 2) < S * 12) continue; // leave room for the inscription
      if (k % 2 === 0) drawBird(ctx, mx, my, S * 1.15, colors[(k + 2) % colors.length], k % 4 === 0);
      else drawBeast(ctx, mx, my, S * 1.2, colors[(k + 3) % colors.length], k % 3 === 0);
    }
  });
  // inscription
  ctx.save();
  const fs = Math.round(bandH * 0.56);
  ctx.font = `${fs}px "IM Fell English", Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const ty = bands[0] + bandH * 0.53;
  ctx.fillStyle = '#e4d6b3';
  const tw = ctx.measureText(panel.latin).width;
  ctx.fillRect(W / 2 - tw / 2 - S, bands[0] + bandH * 0.12, tw + S * 2, bandH * 0.76);
  ctx.lineWidth = Math.max(1.5, fs * 0.06);
  ctx.strokeStyle = '#3a2a1c';
  ctx.setLineDash([fs * 0.09, fs * 0.035]);
  ctx.fillStyle = '#4a3322';
  ctx.globalAlpha = 0.9;
  ctx.fillText(panel.latin, W / 2, ty);
  ctx.globalAlpha = 1;
  ctx.strokeText(panel.latin, W / 2, ty);
  ctx.restore();
}

function drawBirdRaw(ctx: Ctx, x: number, y: number, s: number, color: string, flip: boolean) {
  ctx.save();
  ctx.translate(x, y);
  if (flip) ctx.scale(-1, 1);
  const body = new Path2D();
  body.ellipse(0, 0, s * 0.42, s * 0.2, -0.2, 0, Math.PI * 2);
  const wing = new Path2D();
  wing.moveTo(-s * 0.1, -s * 0.05);
  wing.quadraticCurveTo(s * 0.05, -s * 0.55, s * 0.32, -s * 0.42);
  wing.quadraticCurveTo(s * 0.15, -s * 0.12, s * 0.12, 0);
  wing.closePath();
  const head = new Path2D();
  head.arc(s * 0.42, -s * 0.12, s * 0.11, 0, Math.PI * 2);
  ctx.translate(-x, -y);
  ctx.restore();
  const m = new DOMMatrix().translate(x, y).scale(flip ? -1 : 1, 1);
  const tb = new Path2D();
  tb.addPath(body, m);
  const tw = new Path2D();
  tw.addPath(wing, m);
  const th = new Path2D();
  th.addPath(head, m);
  satin(ctx, tb, color, 0.4, 1.4, 1.3);
  satin(ctx, tw, shade(color, 0.25), 1.2, 1.4, 1.3);
  satin(ctx, th, color, 0, 1.2, 1.2);
  outline(ctx, tb, 'rgba(35,28,20,0.8)', 1.2);
  outline(ctx, tw, 'rgba(35,28,20,0.8)', 1.2);
}

function drawBeastRaw(ctx: Ctx, x: number, y: number, s: number, color: string, flip: boolean) {
  const m = new DOMMatrix().translate(x, y).scale(flip ? -1 : 1, 1);
  const p = new Path2D();
  p.moveTo(-s * 0.45, -s * 0.05);
  p.quadraticCurveTo(-s * 0.1, -s * 0.25, s * 0.3, -s * 0.12);
  p.lineTo(s * 0.45, -s * 0.32);
  p.lineTo(s * 0.55, -s * 0.18);
  p.lineTo(s * 0.4, -s * 0.02);
  p.lineTo(s * 0.35, s * 0.3);
  p.lineTo(s * 0.26, s * 0.3);
  p.lineTo(s * 0.22, s * 0.08);
  p.lineTo(-s * 0.25, s * 0.08);
  p.lineTo(-s * 0.3, s * 0.3);
  p.lineTo(-s * 0.39, s * 0.3);
  p.lineTo(-s * 0.42, s * 0.05);
  p.quadraticCurveTo(-s * 0.62, -s * 0.15, -s * 0.55, -s * 0.38);
  p.lineTo(-s * 0.5, -s * 0.36);
  p.quadraticCurveTo(-s * 0.52, -s * 0.12, -s * 0.45, -s * 0.05);
  p.closePath();
  const tp = new Path2D();
  tp.addPath(p, m);
  satin(ctx, tp, color, 0.2, 1.5, 1.4);
  outline(ctx, tp, 'rgba(35,28,20,0.85)', 1.3);
}

export function clothTexture(panel: PanelDef, maxAniso: number) {
  return finish(paintCloth(panel), true, maxAniso);
}

/** Plain-weave bump tile turned into a normal map. */
export function weaveNormal(): THREE.Texture {
  const N = 128;
  const h = new Float32Array(N * N);
  const cells = 8;
  const cs = N / cells;
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const cx = Math.floor(x / cs);
      const cy = Math.floor(y / cs);
      const fx = (x % cs) / cs;
      const fy = (y % cs) / cs;
      const warpUp = (cx + cy) % 2 === 0;
      const warp = Math.sin(fx * Math.PI) * (warpUp ? 1 : 0.35) * (0.8 + 0.2 * Math.sin(fy * Math.PI));
      const weft = Math.sin(fy * Math.PI) * (warpUp ? 0.35 : 1) * (0.8 + 0.2 * Math.sin(fx * Math.PI));
      h[y * N + x] = Math.max(warp, weft);
    }
  const c = makeCanvas(N, N);
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(N, N);
  const at = (x: number, y: number) => h[((y + N) % N) * N + ((x + N) % N)];
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * 1.6;
      const dy = (at(x, y + 1) - at(x, y - 1)) * 1.6;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * N + x) * 4;
      img.data[i] = ((-dx / len) * 0.5 + 0.5) * 255;
      img.data[i + 1] = ((dy / len) * 0.5 + 0.5) * 255;
      img.data[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 8;
  return t;
}

export function woodTexture(w = 1024, h = 256, base = '#5a3a22'): THREE.Texture {
  reseed(99);
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 160; i++) {
    const y0 = rand() * h;
    const amp = 2 + rand() * 6;
    const fr = 0.004 + rand() * 0.01;
    ctx.strokeStyle = rand() < 0.5 ? 'rgba(30,16,8,0.25)' : 'rgba(140,96,60,0.16)';
    ctx.lineWidth = 0.6 + rand() * 2;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 6) {
      const y = y0 + Math.sin(x * fr + i) * amp + Math.sin(x * fr * 3.1) * amp * 0.3;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  for (let i = 0; i < 6; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const g = ctx.createRadialGradient(x, y, 0, x, y, 10 + rand() * 12);
    g.addColorStop(0, 'rgba(25,12,5,0.6)');
    g.addColorStop(1, 'rgba(25,12,5,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - 30, y - 30, 60, 60);
  }
  const t = finish(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Couched goldwork medallion for a holding. */
export function medallionTexture(): THREE.Texture {
  reseed(42);
  const N = 512;
  const c = makeCanvas(N, N);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#6b1f1a';
  ctx.beginPath();
  ctx.arc(N / 2, N / 2, N / 2, 0, Math.PI * 2);
  ctx.fill();
  // red velvet ground with a gold spiral couched on it
  const sp: [number, number][] = [];
  for (let a = 0; a < Math.PI * 2 * 9; a += 0.05) {
    const r = 18 + a * 8.6;
    if (r > N / 2 - 14) break;
    sp.push([N / 2 + Math.cos(a) * r, N / 2 + Math.sin(a) * r]);
  }
  couched(ctx, sp, GOLD, 9);
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 24) {
    const r = N / 2 - 8;
    ctx.fillStyle = shade(GOLD, (Math.sin(a * 3) + 1) * 0.1);
    ctx.beginPath();
    ctx.arc(N / 2 + Math.cos(a) * r, N / 2 + Math.sin(a) * r, 6, 0, Math.PI * 2);
    ctx.fill();
  }
  // a small keep in the centre
  const keep = new Path2D();
  const s = 70;
  const cx = N / 2;
  const cy = N / 2 + 6;
  keep.moveTo(cx - s, cy + s * 0.7);
  keep.lineTo(cx - s, cy - s * 0.3);
  for (let i = 0; i < 4; i++) {
    const x = cx - s + (i * 2 * s) / 3.5;
    keep.lineTo(x, cy - s * 0.6);
    keep.lineTo(x + s * 0.28, cy - s * 0.6);
    keep.lineTo(x + s * 0.28, cy - s * 0.3);
    keep.lineTo(x + s * 0.57, cy - s * 0.3);
  }
  keep.lineTo(cx + s, cy - s * 0.6);
  keep.lineTo(cx + s, cy + s * 0.7);
  keep.closePath();
  ctx.fillStyle = '#6b1f1a';
  ctx.beginPath();
  ctx.arc(cx, cy - 6, s * 1.25, 0, Math.PI * 2);
  ctx.fill();
  satin(ctx, keep, '#e0b955', 0.0, 3, 2.6, 0.35);
  const door = new Path2D();
  door.arc(cx, cy + s * 0.35, s * 0.22, Math.PI, 0);
  door.lineTo(cx + s * 0.22, cy + s * 0.7);
  door.lineTo(cx - s * 0.22, cy + s * 0.7);
  door.closePath();
  satin(ctx, door, '#3a1410', 1.57, 2, 2, 0.1);
  outline(ctx, keep, '#5a3a10', 3, 6);
  return finish(c);
}

/** Thread wound on a spool: tight helical stripes. */
export function woundTexture(color: string): THREE.Texture {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = shade(color, -0.2);
  ctx.fillRect(0, 0, 256, 256);
  for (let y = -256; y < 512; y += 5) {
    ctx.strokeStyle = shade(color, (Math.sin(y) * 0.5 + 0.5) * 0.25 - 0.05);
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y + 12);
    ctx.stroke();
  }
  return finish(c);
}

export function softDot(size = 64, inner = 'rgba(255,255,255,1)'): THREE.Texture {
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return finish(c, false);
}

// ---------------------------------------------------------------- soldiers

export const ATLAS_CELL = 160;
export const ATLAS_COLS = 8; // side*4 + frame
export const ATLAS_ROWS = 3; // wool, silk, gold
export const FRAMES = { walk0: 0, walk1: 1, stand: 2, fight: 3 } as const;
export const KIND_ROW: Record<Kind, number> = { wool: 0, silk: 1, gold: 2 };

let atlasCache: HTMLCanvasElement | null = null;
/** The atlas never changes, so it is stitched once and each battle gets a fresh texture of it. */
export function soldierAtlas(): { texture: THREE.Texture; canvas: HTMLCanvasElement } {
  if (atlasCache) return { texture: finish(atlasCache, true, 4), canvas: atlasCache };
  atlasCache = stitchAtlas();
  return { texture: finish(atlasCache, true, 4), canvas: atlasCache };
}

function stitchAtlas(): HTMLCanvasElement {
  reseed(2024);
  const C = ATLAS_CELL;
  const c = makeCanvas(C * ATLAS_COLS, C * ATLAS_ROWS);
  const ctx = c.getContext('2d')!;
  for (const side of [0, 1] as Side[])
    for (const kind of ['wool', 'silk', 'gold'] as Kind[])
      for (let f = 0; f < 4; f++) {
        const x0 = (side * 4 + f) * C;
        const y0 = KIND_ROW[kind] * C;
        ctx.save();
        ctx.beginPath();
        ctx.rect(x0, y0, C, C);
        ctx.clip();
        ctx.translate(x0, y0);
        if (kind === 'gold') drawKnight(ctx, C, side, f);
        else drawFootman(ctx, C, side, kind, f);
        ctx.restore();
      }
  return c;
}

function P(...pts: number[]): Path2D {
  const p = new Path2D();
  p.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) p.lineTo(pts[i], pts[i + 1]);
  p.closePath();
  return p;
}

const OUT = 'rgba(30,22,16,0.92)';

function drawFootman(ctx: Ctx, C: number, side: Side, kind: Kind, frame: number) {
  const s = C / 100; // design on a 100-unit grid, feet at y=94
  const col = SIDE_COLORS[side][kind];
  const trim = SIDE_TRIM[side];
  const silk = kind === 'silk';
  const stride = frame === 0 ? 9 : frame === 1 ? -4 : frame === 3 ? 12 : 2;
  const lean = frame === 3 ? 5 : frame === 0 ? 2 : 0;
  const cx = 46 + lean;
  // legs (hose) in ochre / dark
  const legCol = silk ? '#7a5a3a' : '#5a4a3a';
  const legA = P((cx - 5) * s, 62 * s, (cx - 1) * s, 62 * s, (cx - stride * 0.6 + 1) * s, 93 * s, (cx - stride * 0.6 - 4) * s, 93 * s);
  const legB = P((cx + 1) * s, 62 * s, (cx + 5) * s, 62 * s, (cx + stride + 3) * s, 93 * s, (cx + stride - 2) * s, 93 * s);
  satin(ctx, legA, shade(legCol, -0.15), 1.5, 1.5 * s, 1.3 * s);
  satin(ctx, legB, legCol, 1.5, 1.5 * s, 1.3 * s);
  outline(ctx, legA, OUT, 1.1 * s, 2.5 * s);
  outline(ctx, legB, OUT, 1.1 * s, 2.5 * s);
  // shoes
  for (const fx of [cx - stride * 0.6 - 4, cx + stride - 2]) {
    const shoe = P(fx * s, 92 * s, (fx + 9) * s, 92 * s, (fx + 9) * s, 96 * s, fx * s, 96 * s);
    satin(ctx, shoe, '#2d2219', 0, 1.3 * s, 1.2 * s);
  }
  // tunic: Bayeux knee-length hauberk / tunic
  const tunic = P((cx - 11) * s, 36 * s, (cx + 11) * s, 36 * s, (cx + 15) * s, 66 * s, (cx + 5) * s, 68 * s, (cx) * s, 62 * s, (cx - 5) * s, 68 * s, (cx - 15) * s, 66 * s);
  if (silk) {
    satin(ctx, tunic, col, 1.2, 1.4 * s, 1.3 * s, 0.32);
  } else {
    // mail: ring pattern over the tunic colour
    satin(ctx, tunic, col, 1.57, 1.5 * s, 1.4 * s, 0.2);
    ctx.save();
    ctx.clip(tunic);
    ctx.strokeStyle = 'rgba(230,220,200,0.32)';
    ctx.lineWidth = 0.8 * s;
    for (let y = 36; y < 70; y += 3.2)
      for (let x = cx - 16 + ((y / 3.2) % 2) * 1.6; x < cx + 16; x += 3.2) {
        ctx.beginPath();
        ctx.arc(x * s, y * s, 1.1 * s, 0, Math.PI * 2);
        ctx.stroke();
      }
    ctx.restore();
  }
  outline(ctx, tunic, OUT, 1.3 * s, 3 * s);
  // belt
  const belt = P((cx - 12) * s, 50 * s, (cx + 12) * s, 50 * s, (cx + 12) * s, 53 * s, (cx - 12) * s, 53 * s);
  satin(ctx, belt, GOLD, 0, 1.2 * s, 1.1 * s);
  // head
  const head = new Path2D();
  head.ellipse((cx + 1) * s, 27 * s, 6.5 * s, 7.5 * s, 0, 0, Math.PI * 2);
  satin(ctx, head, SKIN, 0.3, 1.3 * s, 1.2 * s, 0.1);
  outline(ctx, head, OUT, 1.1 * s, 2.6 * s);
  // eye
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.arc((cx + 4) * s, 26 * s, 0.9 * s, 0, Math.PI * 2);
  ctx.fill();
  if (silk) {
    // hood with a liripipe streaming behind
    const hood = P((cx - 7) * s, 31 * s, (cx - 6) * s, 19 * s, (cx + 3) * s, 17 * s, (cx + 8) * s, 22 * s, (cx + 6) * s, 24 * s, (cx - 1) * s, 22 * s, (cx - 2) * s, 33 * s);
    satin(ctx, hood, shade(col, -0.25), 0.8, 1.3 * s, 1.2 * s);
    outline(ctx, hood, OUT, 1.1 * s, 2.6 * s);
    const tail = P((cx - 6) * s, 21 * s, (cx - 22) * s, (frame === 1 ? 30 : 26) * s, (cx - 21) * s, (frame === 1 ? 33 : 29) * s, (cx - 5) * s, 26 * s);
    satin(ctx, tail, shade(col, -0.25), 0.3, 1.3 * s, 1.2 * s);
    outline(ctx, tail, OUT, 1, 2.6 * s);
  } else {
    // conical helmet with nasal
    const helm = P((cx - 7) * s, 25 * s, (cx + 1) * s, 12 * s, (cx + 8) * s, 25 * s);
    satin(ctx, helm, '#8c8a84', 0.4, 1.4 * s, 1.3 * s, 0.35);
    outline(ctx, helm, OUT, 1.2 * s, 2.6 * s);
    const nasal = P((cx + 4) * s, 24 * s, (cx + 6) * s, 24 * s, (cx + 6) * s, 30 * s, (cx + 4) * s, 30 * s);
    satin(ctx, nasal, '#8c8a84', 1.57, 1.2 * s, 1.1 * s);
  }
  // weapon arm
  if (silk) {
    // shears held forward
    const ang = frame === 3 ? -0.15 : 0.35;
    ctx.save();
    ctx.translate((cx + 9) * s, 44 * s);
    ctx.rotate(ang);
    const bladeA = P(0, -1.5 * s, 22 * s, -3.5 * s, 24 * s, -1 * s, 0, 1.5 * s);
    const bladeB = P(0, 1.5 * s, 22 * s, (frame === 3 ? 4.5 : 1.5) * s, 24 * s, (frame === 3 ? 3 : 0.5) * s, 0, -0.5 * s);
    satin(ctx, bladeA, '#c9c6bd', 0, 1.1 * s, 1 * s, 0.4);
    satin(ctx, bladeB, '#b0ada4', 0, 1.1 * s, 1 * s, 0.4);
    outline(ctx, bladeA, OUT, 0.9 * s, 2 * s);
    outline(ctx, bladeB, OUT, 0.9 * s, 2 * s);
    ctx.beginPath();
    ctx.arc(-2 * s, 0, 3 * s, 0, Math.PI * 2);
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 1.6 * s;
    ctx.stroke();
    ctx.restore();
    const arm = P((cx + 4) * s, 38 * s, (cx + 8) * s, 37 * s, (cx + 11) * s, 46 * s, (cx + 7) * s, 47 * s);
    satin(ctx, arm, col, 1.3, 1.3 * s, 1.2 * s);
    outline(ctx, arm, OUT, 1, 2.4 * s);
  } else {
    // spear
    const thrust = frame === 3 ? 10 : 0;
    const tilt = frame === 3 ? 0.35 : -1.25;
    ctx.save();
    ctx.translate((cx + 10) * s, 46 * s);
    ctx.rotate(tilt);
    const shaft = P(-26 * s, -1 * s, (30 + thrust) * s, -1 * s, (30 + thrust) * s, 1 * s, -26 * s, 1 * s);
    satin(ctx, shaft, '#7a5530', 0, 1.2 * s, 1.1 * s);
    const tip = P((30 + thrust) * s, -3 * s, (39 + thrust) * s, 0, (30 + thrust) * s, 3 * s);
    satin(ctx, tip, '#cfcac0', 0, 1.1 * s, 1 * s, 0.4);
    outline(ctx, tip, OUT, 0.9 * s, 2 * s);
    ctx.restore();
    // kite shield on the near arm
    const sh = new Path2D();
    const sx = (cx - 3) * s;
    const sy = 38 * s;
    sh.moveTo(sx - 10 * s, sy);
    sh.quadraticCurveTo(sx, sy - 6 * s, sx + 10 * s, sy);
    sh.quadraticCurveTo(sx + 9 * s, sy + 18 * s, sx, sy + 30 * s);
    sh.quadraticCurveTo(sx - 9 * s, sy + 18 * s, sx - 10 * s, sy);
    satin(ctx, sh, trim, 1.57, 1.5 * s, 1.4 * s, 0.25);
    // emblem: a cross / a cross saltire per side
    ctx.save();
    ctx.clip(sh);
    const em = side === 0 ? P(sx - 1.6 * s, sy - 4 * s, sx + 1.6 * s, sy - 4 * s, sx + 1.6 * s, sy + 30 * s, sx - 1.6 * s, sy + 30 * s) : P(sx - 10 * s, sy + 1 * s, sx - 7 * s, sy - 1 * s, sx + 10 * s, sy + 22 * s, sx + 7 * s, sy + 24 * s);
    satin(ctx, em, GOLD, 0, 1.2 * s, 1.1 * s, 0.3);
    const em2 = side === 0 ? P(sx - 10 * s, sy + 8 * s, sx + 10 * s, sy + 8 * s, sx + 10 * s, sy + 11 * s, sx - 10 * s, sy + 11 * s) : P(sx + 10 * s, sy + 1 * s, sx + 7 * s, sy - 1 * s, sx - 10 * s, sy + 22 * s, sx - 7 * s, sy + 24 * s);
    satin(ctx, em2, GOLD, 1.57, 1.2 * s, 1.1 * s, 0.3);
    ctx.restore();
    outline(ctx, sh, GOLD, 1.4 * s, 3 * s);
    outline(ctx, sh, OUT, 0.8 * s, 2 * s);
  }
}

function drawKnight(ctx: Ctx, C: number, side: Side, frame: number) {
  const s = C / 100;
  const col = SIDE_COLORS[side].wool;
  const trim = SIDE_TRIM[side];
  const horse = side === 0 ? '#b9864a' : '#8a5a34';
  const gallop = frame === 0 ? 1 : frame === 1 ? -1 : frame === 3 ? 1.4 : 0;
  // legs
  const leg = (x: number, ang: number, dark: boolean) => {
    ctx.save();
    ctx.translate(x * s, 66 * s);
    ctx.rotate(ang);
    const l = P(-2.4 * s, 0, 2.4 * s, 0, 2 * s, 27 * s, -2 * s, 27 * s);
    satin(ctx, l, shade(horse, dark ? -0.3 : -0.1), 1.57, 1.3 * s, 1.2 * s);
    outline(ctx, l, OUT, 0.9 * s, 2.2 * s);
    const hoof = P(-2.6 * s, 26 * s, 2.6 * s, 26 * s, 2.8 * s, 29 * s, -2.8 * s, 29 * s);
    satin(ctx, hoof, '#2d2219', 0, 1.2 * s, 1.1 * s);
    ctx.restore();
  };
  leg(28, 0.35 * gallop, true);
  leg(66, -0.3 * gallop, true);
  leg(32, -0.25 * gallop, false);
  leg(70, 0.4 * gallop, false);
  // body
  const body = new Path2D();
  body.ellipse(50 * s, 60 * s, 26 * s, 11 * s, 0, 0, Math.PI * 2);
  satin(ctx, body, horse, 0.15, 1.5 * s, 1.4 * s, 0.25);
  // caparison in side colour
  const cap = P(36 * s, 52 * s, 64 * s, 52 * s, 66 * s, 70 * s, 34 * s, 70 * s);
  satin(ctx, cap, col, 1.57, 1.5 * s, 1.4 * s, 0.25);
  outline(ctx, cap, GOLD, 1.2 * s, 2.6 * s);
  outline(ctx, body, OUT, 1.2 * s, 2.8 * s);
  // neck and head
  const neck = P(68 * s, 56 * s, 76 * s, 38 * s, 84 * s, 34 * s, 92 * s, 44 * s, 88 * s, 47 * s, 80 * s, 46 * s, 76 * s, 62 * s);
  satin(ctx, neck, horse, 0.9, 1.5 * s, 1.4 * s, 0.25);
  outline(ctx, neck, OUT, 1.2 * s, 2.8 * s);
  const mane = P(70 * s, 50 * s, 76 * s, 36 * s, 79 * s, 36 * s, 73 * s, 52 * s);
  satin(ctx, mane, '#2d2219', 0.6, 1.2 * s, 1.1 * s);
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.arc(86 * s, 39 * s, 1 * s, 0, Math.PI * 2);
  ctx.fill();
  // tail
  const tail = P(25 * s, 56 * s, 14 * s, (62 + gallop * 3) * s, 15 * s, (70 + gallop * 3) * s, 25 * s, 62 * s);
  satin(ctx, tail, '#2d2219', 0.8, 1.2 * s, 1.1 * s);
  // rider
  const rider = P(42 * s, 50 * s, 46 * s, 30 * s, 56 * s, 30 * s, 58 * s, 52 * s);
  satin(ctx, rider, '#9a978e', 1.57, 1.4 * s, 1.3 * s, 0.3);
  outline(ctx, rider, OUT, 1.1 * s, 2.6 * s);
  const leg2 = P(48 * s, 50 * s, 54 * s, 50 * s, 53 * s, 66 * s, 49 * s, 66 * s);
  satin(ctx, leg2, '#9a978e', 1.57, 1.3 * s, 1.2 * s);
  const head = new Path2D();
  head.ellipse(51 * s, 24 * s, 5.5 * s, 6.5 * s, 0, 0, Math.PI * 2);
  satin(ctx, head, SKIN, 0.3, 1.3 * s, 1.2 * s);
  outline(ctx, head, OUT, 1.1 * s, 2.6 * s);
  // crowned great helm in gold
  const helm = P(45 * s, 24 * s, 46 * s, 13 * s, 48 * s, 16 * s, 51 * s, 10 * s, 54 * s, 16 * s, 56 * s, 13 * s, 57 * s, 24 * s);
  satin(ctx, helm, GOLD, 0.2, 1.3 * s, 1.2 * s, 0.45);
  outline(ctx, helm, OUT, 1.1 * s, 2.6 * s);
  // lance with pennon
  const tilt = frame === 3 ? 0.08 : -0.5;
  ctx.save();
  ctx.translate(56 * s, 40 * s);
  ctx.rotate(tilt);
  const shaft = P(-14 * s, -1.2 * s, 44 * s, -1.2 * s, 44 * s, 1.2 * s, -14 * s, 1.2 * s);
  satin(ctx, shaft, '#7a5530', 0, 1.2 * s, 1.1 * s);
  const tip = P(44 * s, -3 * s, 53 * s, 0, 44 * s, 3 * s);
  satin(ctx, tip, '#d8d2c6', 0, 1.1 * s, 1 * s, 0.4);
  const pen = P(30 * s, -1 * s, 40 * s, -1 * s, 34 * s, (-9 + gallop) * s, 36 * s, (-5 + gallop) * s);
  satin(ctx, pen, trim, 0.5, 1.2 * s, 1.1 * s, 0.3);
  ctx.restore();
  // shield
  const sh = new Path2D();
  sh.moveTo(38 * s, 32 * s);
  sh.quadraticCurveTo(44 * s, 28 * s, 50 * s, 32 * s);
  sh.quadraticCurveTo(50 * s, 44 * s, 44 * s, 52 * s);
  sh.quadraticCurveTo(38 * s, 44 * s, 38 * s, 32 * s);
  satin(ctx, sh, trim, 1.57, 1.4 * s, 1.3 * s);
  outline(ctx, sh, GOLD, 1.3 * s, 2.6 * s);
}

/**
 * A holding's castle in the Bayeux manner: a keep with a scaled roof between two crenellated towers,
 * blocks of buff, terracotta and sage, arched doors, on a hatched mound. Drawn once, shared by all holdings.
 */
export function castleTexture(): THREE.Texture {
  reseed(77);
  const C = 512;
  const c = makeCanvas(C, C);
  const ctx = c.getContext('2d')!;
  const s = C / 100;
  const R = (x0: number, y0: number, x1: number, y1: number) => P(x0 * s, y0 * s, x1 * s, y0 * s, x1 * s, y1 * s, x0 * s, y1 * s);
  const crenels = (x0: number, x1: number, y: number, col: string) => {
    const w = (x1 - x0) / 5;
    for (let i = 0; i < 5; i += 2) {
      const m = R(x0 + i * w, y - 4, x0 + (i + 1) * w, y);
      satin(ctx, m, col, 1.57, 1.4 * s, 1.3 * s, 0.2);
      outline(ctx, m, OUT, 1.1 * s, 2.4 * s);
    }
  };
  const arch = (cx: number, y0: number, w: number, h: number, col: string) => {
    const a = new Path2D();
    a.moveTo((cx - w / 2) * s, (y0 + h) * s);
    a.lineTo((cx - w / 2) * s, (y0 + w / 2) * s);
    a.arc(cx * s, (y0 + w / 2) * s, (w / 2) * s, Math.PI, 0);
    a.lineTo((cx + w / 2) * s, (y0 + h) * s);
    a.closePath();
    satin(ctx, a, col, 1.57, 1.3 * s, 1.2 * s, 0.05);
    outline(ctx, a, OUT, 1 * s, 2.2 * s);
  };
  // mound
  const mound = new Path2D();
  mound.moveTo(6 * s, 97 * s);
  mound.quadraticCurveTo(50 * s, 72 * s, 94 * s, 97 * s);
  mound.closePath();
  satin(ctx, mound, '#9a7a46', 0.5, 1.6 * s, 1.4 * s, 0.15);
  ctx.save();
  ctx.clip(mound);
  ctx.strokeStyle = 'rgba(60,40,20,0.45)';
  ctx.lineWidth = 0.9 * s;
  for (let x = -20; x < 120; x += 5) {
    ctx.beginPath();
    ctx.moveTo(x * s, 97 * s);
    ctx.lineTo((x + 12) * s, 78 * s);
    ctx.stroke();
  }
  ctx.restore();
  outline(ctx, mound, OUT, 1.3 * s, 3 * s);
  // side towers
  for (const [x0, x1, col] of [[14, 32, '#7d9474'], [68, 86, '#7d9474']] as [number, number, string][]) {
    const t = R(x0, 40, x1, 86);
    satin(ctx, t, col, 1.57, 1.5 * s, 1.4 * s, 0.22);
    ctx.save();
    ctx.clip(t);
    // coursed stone, couched in a darker thread
    ctx.strokeStyle = 'rgba(40,50,36,0.5)';
    ctx.lineWidth = 0.8 * s;
    for (let y = 46; y < 86; y += 7) {
      ctx.beginPath();
      ctx.moveTo(x0 * s, y * s);
      ctx.lineTo(x1 * s, y * s);
      ctx.stroke();
    }
    ctx.restore();
    outline(ctx, t, OUT, 1.3 * s, 3 * s);
    crenels(x0, x1, 40, col);
    arch((x0 + x1) / 2, 52, 6, 10, '#2e2218');
  }
  // keep
  const keep = R(30, 34, 70, 88);
  satin(ctx, keep, '#c9a066', 1.57, 1.5 * s, 1.4 * s, 0.25);
  // bands of terracotta, as on the tapestry's buildings
  for (const y of [48, 66]) {
    const band = R(30, y, 70, y + 4);
    satin(ctx, band, '#b25a3e', 0, 1.3 * s, 1.2 * s, 0.15);
  }
  outline(ctx, keep, OUT, 1.4 * s, 3 * s);
  arch(50, 70, 14, 18, '#2a1e15');
  arch(40, 53, 5, 9, '#3a2a1d');
  arch(60, 53, 5, 9, '#3a2a1d');
  // scaled roof
  const roof = P(26 * s, 35 * s, 50 * s, 10 * s, 74 * s, 35 * s);
  satin(ctx, roof, '#7a3f2c', 0.9, 1.4 * s, 1.3 * s, 0.2);
  ctx.save();
  ctx.clip(roof);
  ctx.strokeStyle = 'rgba(240,210,170,0.35)';
  ctx.lineWidth = 0.8 * s;
  for (let y = 14; y < 36; y += 4)
    for (let x = 20 + ((y / 4) % 2) * 3; x < 80; x += 6) {
      ctx.beginPath();
      ctx.arc(x * s, y * s, 3 * s, 0, Math.PI);
      ctx.stroke();
    }
  ctx.restore();
  outline(ctx, roof, OUT, 1.4 * s, 3 * s);
  // a gold finial for the flag
  const fin = new Path2D();
  fin.arc(50 * s, 9 * s, 2.2 * s, 0, Math.PI * 2);
  satin(ctx, fin, GOLD, 0.3, 1.2 * s, 1.1 * s, 0.4);
  outline(ctx, fin, OUT, 1 * s, 2 * s);
  return finish(c, true, 4);
}

/** A Bayeux house: a gabled hall in blocks of colour with an arched door. */
function drawHouse(ctx: Ctx, x: number, y: number, s: number, r: number) {
  const walls = ['#c9a066', '#7d9474', '#b9806a'][Math.floor(r * 3)];
  const body = P(x - s * 0.4, y - s * 0.5, x + s * 0.4, y - s * 0.5, x + s * 0.4, y + s * 0.15, x - s * 0.4, y + s * 0.15);
  satin(ctx, body, walls, 1.57, 1.3, 1.2, 0.2);
  outline(ctx, body, 'rgba(35,28,20,0.85)', 1.2);
  const roof = P(x - s * 0.52, y - s * 0.48, x, y - s * 0.95, x + s * 0.52, y - s * 0.48);
  satin(ctx, roof, '#7a3f2c', 0.9, 1.3, 1.2, 0.2);
  outline(ctx, roof, 'rgba(35,28,20,0.85)', 1.2);
  const door = new Path2D();
  door.moveTo(x - s * 0.1, y + s * 0.15);
  door.lineTo(x - s * 0.1, y - s * 0.12);
  door.arc(x, y - s * 0.12, s * 0.1, Math.PI, 0);
  door.lineTo(x + s * 0.1, y + s * 0.15);
  door.closePath();
  satin(ctx, door, '#2e2218', 1.57, 1.2, 1.1, 0.05);
}

/** Rolling hills in couched outline, as the tapestry draws its ground. */
function drawHills(ctx: Ctx, x: number, y: number, S: number) {
  for (let k = 0; k < 2; k++) {
    const pts: [number, number][] = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      pts.push([x - S * 2.2 + t * S * 4.4, y + k * S * 0.45 - Math.sin(t * Math.PI) * S * (0.9 - k * 0.3)]);
    }
    couched(ctx, pts, k ? '#6f7f3a' : '#8a6a3a', S * 0.09);
  }
}

/** A longship under sail, shields along the gunwale, dragon at the prow. */
function drawShip(ctx: Ctx, x: number, y: number, s: number, flip: boolean) {
  const m = new DOMMatrix().translate(x, y).scale(flip ? -1 : 1, 1);
  const T = (p: Path2D) => {
    const t = new Path2D();
    t.addPath(p, m);
    return t;
  };
  const hull = new Path2D();
  hull.moveTo(-s * 0.55, -s * 0.12);
  hull.quadraticCurveTo(-s * 0.3, s * 0.12, 0, s * 0.12);
  hull.quadraticCurveTo(s * 0.32, s * 0.12, s * 0.55, -s * 0.14);
  hull.lineTo(s * 0.6, -s * 0.3); // prow
  hull.lineTo(s * 0.5, -s * 0.12);
  hull.lineTo(-s * 0.5, -s * 0.12);
  hull.lineTo(-s * 0.6, -s * 0.28); // stern
  hull.closePath();
  const th = T(hull);
  satin(ctx, th, '#6b4a2a', 0.1, 1.4, 1.3, 0.2);
  // hull strakes in alternating colour
  ctx.save();
  ctx.clip(th);
  for (let i = 0; i < 3; i++) {
    ctx.strokeStyle = ['#c79a3a', '#3f6b46', '#9c2b25'][i];
    ctx.lineWidth = s * 0.025;
    ctx.beginPath();
    ctx.moveTo(x - s * 0.6, y - s * 0.02 + i * s * 0.05);
    ctx.lineTo(x + s * 0.6, y - s * 0.02 + i * s * 0.05);
    ctx.stroke();
  }
  ctx.restore();
  outline(ctx, th, 'rgba(35,28,20,0.85)', 1.3);
  // shields
  const cols = ['#2e5f93', '#c79a3a', '#9c2b25', '#3f6b46'];
  for (let i = 0; i < 5; i++) {
    const sh = new Path2D();
    sh.arc((i - 2) * s * 0.17, -s * 0.14, s * 0.06, 0, Math.PI * 2);
    const ts = T(sh);
    satin(ctx, ts, cols[i % cols.length], 0.3, 1.1, 1, 0.3);
    outline(ctx, ts, 'rgba(35,28,20,0.85)', 1);
  }
  // mast and striped sail
  const mast = P(-s * 0.015, -s * 0.15, s * 0.015, -s * 0.15, s * 0.015, -s * 0.85, -s * 0.015, -s * 0.85);
  satin(ctx, T(mast), '#5a3a20', 1.57, 1, 1, 0.1);
  const sail = new Path2D();
  sail.moveTo(-s * 0.3, -s * 0.78);
  sail.lineTo(s * 0.3, -s * 0.78);
  sail.quadraticCurveTo(s * 0.36, -s * 0.5, s * 0.3, -s * 0.3);
  sail.lineTo(-s * 0.3, -s * 0.3);
  sail.quadraticCurveTo(-s * 0.24, -s * 0.5, -s * 0.3, -s * 0.78);
  const tsail = T(sail);
  satin(ctx, tsail, '#e4d6b3', 1.57, 1.3, 1.2, 0.15);
  ctx.save();
  ctx.clip(tsail);
  for (let i = 0; i < 4; i += 2) {
    const band = P(x - s * 0.4, y - s * 0.78 + i * s * 0.12, x + s * 0.4, y - s * 0.78 + i * s * 0.12, x + s * 0.4, y - s * 0.66 + i * s * 0.12, x - s * 0.4, y - s * 0.66 + i * s * 0.12);
    satin(ctx, band, '#9c2b25', 1.57, 1.2, 1.1, 0.15);
  }
  ctx.restore();
  outline(ctx, tsail, 'rgba(35,28,20,0.85)', 1.2);
}

// ---------------------------------------------------------------- stamps
// Satin stitching every tree, bird and beast by hand cost seconds at boot. Each motif is stitched once per
// look and size step, then stamped: the woods and borders look the same and paint in a fraction of the time.
const stamps = new Map<string, HTMLCanvasElement>();
function stamp(ctx: Ctx, key: string, x: number, y: number, half: number, draw: (c: Ctx, cx: number, cy: number) => void) {
  let c = stamps.get(key);
  if (!c) {
    c = document.createElement('canvas');
    c.width = c.height = Math.ceil(half * 2);
    draw(c.getContext('2d')!, half, half);
    stamps.set(key, c);
  }
  ctx.drawImage(c, x - half, y - half);
}
const step = (s: number) => Math.max(4, Math.round(s / 4) * 4); // sizes within 4px share a stamp

function drawTree(ctx: Ctx, x: number, y: number, s: number) {
  const q = step(s);
  const v = Math.floor(rand() * 6);
  stamp(ctx, `t${q}.${v}`, x, y - q * 0.25, q * 0.62, (c, cx, cy) => drawTreeRaw(c, cx, cy + q * 0.25, q));
}
function drawBird(ctx: Ctx, x: number, y: number, s: number, color: string, flip: boolean) {
  const q = step(s);
  stamp(ctx, `b${q}${color}${flip}`, x, y, q * 0.75, (c, cx, cy) => drawBirdRaw(c, cx, cy, q, color, flip));
}
function drawBeast(ctx: Ctx, x: number, y: number, s: number, color: string, flip: boolean) {
  const q = step(s);
  stamp(ctx, `e${q}${color}${flip}`, x, y, q * 0.75, (c, cx, cy) => drawBeastRaw(c, cx, cy, q, color, flip));
}
