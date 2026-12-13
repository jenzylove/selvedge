// 2D canvas helpers that draw shapes the way they'd be embroidered:
// satin-stitch fills (parallel strokes with a sheen), split-stitch outlines and couched lines.

export type Ctx = CanvasRenderingContext2D;

let seed = 1234567;
export function rand() {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
}
export function reseed(s: number) {
  seed = s >>> 0 || 1;
}

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

export function shade(hex: string, f: number): string {
  const [r, g, b] = hexToRgb(hex);
  const k = (v: number) => Math.max(0, Math.min(255, Math.round(f >= 0 ? v + (255 - v) * f : v * (1 + f))));
  return `rgb(${k(r)},${k(g)},${k(b)})`;
}

/**
 * Fill the current path with satin stitches: parallel strokes across the shape at `angle`,
 * each stroke slightly different in tone so the fill catches light like floss.
 */
export function satin(ctx: Ctx, path: Path2D, color: string, angle: number, spacing = 1.6, width = 1.5, sheen = 0.18) {
  ctx.save();
  ctx.clip(path);
  ctx.fillStyle = shade(color, -0.25);
  ctx.fill(path);
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  const R = Math.hypot(w, h);
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  ctx.lineCap = 'round';
  ctx.lineWidth = width;
  for (let d = -R; d < R; d += spacing) {
    const v = (rand() - 0.5) * 0.16 + Math.sin(d * 0.35) * 0.05;
    ctx.strokeStyle = shade(color, v + (rand() < 0.5 ? sheen * 0.5 : -sheen * 0.3));
    const cx = w / 2 - sa * d;
    const cy = h / 2 + ca * d;
    ctx.beginPath();
    ctx.moveTo(cx - ca * R, cy - sa * R);
    ctx.lineTo(cx + ca * R, cy + sa * R);
    ctx.stroke();
  }
  // a soft highlight band, like light on floss
  const g = ctx.createLinearGradient(0, 0, w * ca + h * sa * 0.2, h * sa + w * 0.1);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.45, `rgba(255,248,225,${sheen * 0.6})`);
  g.addColorStop(0.6, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fill(path);
  ctx.restore();
}

/** Split-stitch outline: short overlapping dashes along the path edge. */
export function outline(ctx: Ctx, path: Path2D, color: string, width = 1.6, dash = 3) {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.setLineDash([dash, dash * 0.35]);
  ctx.stroke(path);
  ctx.setLineDash([]);
  ctx.restore();
}

/** Stem / couched line with a twisted look. */
export function couched(ctx: Ctx, pts: [number, number][], color: string, width: number) {
  if (pts.length < 2) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = shade(color, -0.35);
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (const p of pts.slice(1)) ctx.lineTo(p[0], p[1]);
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = width * 0.62;
  ctx.setLineDash([width * 0.9, width * 0.45]);
  ctx.stroke();
  ctx.strokeStyle = shade(color, 0.3);
  ctx.lineWidth = width * 0.22;
  ctx.setLineDash([width * 0.4, width * 0.95]);
  ctx.stroke();
  ctx.restore();
}

/** Running stitch (dashed) line. */
export function running(ctx: Ctx, pts: [number, number][], color: string, width: number, on: number, off: number) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.setLineDash([on, off]);
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (const p of pts.slice(1)) ctx.lineTo(p[0], p[1]);
  ctx.stroke();
  ctx.restore();
}

export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  // paint on the CPU: a big GPU-backed 2D canvas can be dropped mid-paint on some machines, leaving the cloth blank
  c.getContext('2d', { willReadFrequently: true });
  return c;
}
