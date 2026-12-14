import type { Side } from '../sim/constants';
import type { Vec2 } from '../sim/geom';

/**
 * The unravel runs like a zip: it starts at the cut and travels out along the loose thread.
 * Soldiers stand until it reaches them, rope pieces stay flat until it passes, and threads that
 * branch off beyond the cut start their own zip when this one reaches the branch.
 */
interface Zip {
  side: Side;
  pts: Vec2[];
  cum: number[]; // arc length to each point
  start: number; // zip clock time the wave leaves pts[0]
  speed: number; // spans per second
}

const NEAR = 1.3;

export class Zips {
  clock = 0;
  private list: Zip[] = [];

  step(dt: number) {
    this.clock += dt;
    this.list = this.list.filter((z) => this.clock < z.start + z.cum[z.cum.length - 1] / z.speed + 0.5);
  }

  /** Register a loose thread. Returns the seconds until its wave starts and how long it runs. */
  add(side: Side, pts: Vec2[]): { delay: number; runs: number } {
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
    const len = cum[cum.length - 1];
    // long threads go faster so even a huge unravel lands in about a second and a half
    const speed = Math.max(22, len / 1.5);
    // a branch starts when its parent's wave reaches the branch point
    let start = this.clock;
    const head = pts[0];
    for (const z of this.list) {
      if (z.side !== side) continue;
      const at = this.arcNear(z, head);
      if (at >= 0) start = Math.max(start, z.start + at / z.speed);
    }
    this.list.push({ side, pts, cum, start, speed });
    return { delay: start - this.clock, runs: len / speed };
  }

  /** Seconds until the wave reaches this spot, or 0 if no wave is coming for it. */
  holdAt(x: number, y: number, side: Side): number {
    let best = -1;
    for (const z of this.list) {
      if (z.side !== side) continue;
      const at = this.arcNear(z, { x, y });
      if (at < 0) continue;
      const left = z.start + at / z.speed - this.clock;
      if (left > 0 && (best < 0 || left < best)) best = left;
    }
    return Math.max(0, best);
  }

  /** Arc length along the zip of the point nearest p, or -1 when p is not on it. */
  private arcNear(z: Zip, p: Vec2): number {
    let bestD = NEAR * NEAR;
    let at = -1;
    for (let i = 0; i < z.pts.length - 1; i++) {
      const a = z.pts[i];
      const b = z.pts[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const l2 = dx * dx + dy * dy || 1e-6;
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
      const ex = a.x + dx * t - p.x;
      const ey = a.y + dy * t - p.y;
      const d = ex * ex + ey * ey;
      if (d < bestD) {
        bestD = d;
        at = z.cum[i] + (z.cum[i + 1] - z.cum[i]) * t;
      }
    }
    return at;
  }

  clear() {
    this.list = [];
    this.clock = 0;
  }
}
