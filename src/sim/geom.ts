export interface Vec2 {
  x: number;
  y: number;
}

export const v2 = (x: number, y: number): Vec2 => ({ x, y });
export const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);
export const dist2 = (a: Vec2, b: Vec2) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
export const lerpV = (a: Vec2, b: Vec2, t: number): Vec2 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** Closest point on segment ab to p: returns parameter t in [0,1] and squared distance. */
export function closestOnSeg(p: Vec2, a: Vec2, b: Vec2): { t: number; d2: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const L = dx * dx + dy * dy;
  let t = L > 1e-9 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / L : 0;
  t = Math.max(0, Math.min(1, t));
  const x = a.x + dx * t - p.x;
  const y = a.y + dy * t - p.y;
  return { t, d2: x * x + y * y };
}

/** Proper intersection of segments p1p2 and p3p4. Returns params (t on first, u on second) or null. */
export function segIntersect(p1: Vec2, p2: Vec2, p3: Vec2, p4: Vec2): { t: number; u: number } | null {
  const d1x = p2.x - p1.x;
  const d1y = p2.y - p1.y;
  const d2x = p4.x - p3.x;
  const d2y = p4.y - p3.y;
  const den = d1x * d2y - d1y * d2x;
  if (Math.abs(den) < 1e-9) return null;
  const ex = p3.x - p1.x;
  const ey = p3.y - p1.y;
  const t = (ex * d2y - ey * d2x) / den;
  const u = (ex * d1y - ey * d1x) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { t, u };
}

/** Chaikin smoothing, keeps endpoints. */
export function chaikin(pts: Vec2[], iterations = 2): Vec2[] {
  let out = pts;
  for (let k = 0; k < iterations; k++) {
    if (out.length < 3) return out;
    const n: Vec2[] = [out[0]];
    for (let i = 0; i < out.length - 1; i++) {
      const a = out[i];
      const b = out[i + 1];
      n.push(lerpV(a, b, 0.25), lerpV(a, b, 0.75));
    }
    n.push(out[out.length - 1]);
    out = n;
  }
  return out;
}

/** Resample a polyline so consecutive points are exactly `step` apart (last segment may be shorter). */
export function resample(pts: Vec2[], step = 1): Vec2[] {
  if (pts.length === 0) return [];
  const out: Vec2[] = [{ ...pts[0] }];
  let carry = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const segLen = dist(a, b);
    if (segLen < 1e-9) continue;
    let d = step - carry;
    while (d <= segLen) {
      out.push(lerpV(a, b, d / segLen));
      d += step;
    }
    carry = segLen - (d - step);
  }
  const last = pts[pts.length - 1];
  if (dist(out[out.length - 1], last) > 0.05) out.push({ ...last });
  return out;
}

export function polylineLength(pts: Vec2[]): number {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += dist(pts[i - 1], pts[i]);
  return L;
}

/** Point at arc-length s along a polyline whose nodes are 1 span apart (index = arclength). */
export function pointAt(pts: Vec2[], s: number): Vec2 {
  if (pts.length === 0) return { x: 0, y: 0 };
  if (s <= 0) return { ...pts[0] };
  const i = Math.floor(s);
  if (i >= pts.length - 1) return { ...pts[pts.length - 1] };
  return lerpV(pts[i], pts[i + 1], s - i);
}

export function dirAt(pts: Vec2[], s: number): Vec2 {
  const n = pts.length;
  if (n < 2) return { x: 1, y: 0 };
  const i = Math.max(0, Math.min(n - 2, Math.floor(s)));
  const dx = pts[i + 1].x - pts[i].x;
  const dy = pts[i + 1].y - pts[i].y;
  const L = Math.hypot(dx, dy) || 1;
  return { x: dx / L, y: dy / L };
}
