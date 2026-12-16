import * as THREE from 'three';
import type { Side } from '../sim/constants';
import { dist, pointAt, type Vec2 } from '../sim/geom';
import type { RoutePlan, World } from '../sim/world';
import { threadHex } from './palette';
import { toWorld } from './stage';

const THREAD_R = 0.16;
const BASE_Y = THREAD_R * 0.75;

/** A standard material whose cylinders show twisted plies along their length. */
function twistedMaterial(sheen = 0.6) {
  const m = new THREE.MeshPhysicalMaterial({ roughness: 0.62, metalness: 0, sheen, sheenRoughness: 0.5, sheenColor: new THREE.Color(0xffffff) });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aLen;\nattribute float aPhase;\nattribute float aShine;\nvarying vec2 vTw;\nvarying float vShine;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvTw = vec2(uv.x, uv.y * aLen + aPhase);\nvShine = aShine;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vTw;\nvarying float vShine;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float ply = sin((vTw.x * 3.0 + vTw.y * 2.6) * 6.2831853);
        float fib = sin((vTw.x * 17.0 + vTw.y * 21.0) * 6.2831853) * 0.5 + 0.5;
        float band = smoothstep(-0.65, 0.9, ply);
        diffuseColor.rgb *= mix(0.55, 1.12, band) * mix(0.92, 1.04, fib);
        diffuseColor.rgb += vShine * band * 0.18;`,
      );
  };
  return m;
}

interface Rope {
  wait: number; // seconds before the zip reaches this piece; until then it lies flat and still
  p: Float32Array; // x,y,z per point
  q: Float32Array; // previous
  n: number;
  side: Side;
  kind: 'wool' | 'silk' | 'gold';
  color: THREE.Color;
  age: number;
  life: number;
  rest: number;
}

export class ThreadLayer {
  group = new THREE.Group();
  private segs: THREE.InstancedMesh;
  private tacks: THREE.InstancedMesh;
  private knots: THREE.InstancedMesh;
  private preview: THREE.InstancedMesh;
  private ropes: THREE.InstancedMesh;
  private crossRings: THREE.InstancedMesh;
  private targetMark: THREE.Mesh;
  private hint: THREE.InstancedMesh;
  private originMark: THREE.Mesh;
  private aLen: THREE.InstancedBufferAttribute;
  private aPhase: THREE.InstancedBufferAttribute;
  private aShine: THREE.InstancedBufferAttribute;
  private ropeLen: THREE.InstancedBufferAttribute;
  private ropeList: Rope[] = [];
  /** called where the zip tears each piece loose, so fx can throw fibres */
  onTear?: (x: number, z: number, side: Side, kind: 'wool' | 'silk' | 'gold') => void;
  private tmpM = new THREE.Matrix4();
  private tmpQ = new THREE.Quaternion();
  private tmpS = new THREE.Vector3();
  private tmpA = new THREE.Vector3();
  private tmpB = new THREE.Vector3();
  private up = new THREE.Vector3(0, 1, 0);
  private lastSig = '';
  private col = new THREE.Color();

  constructor() {
    const cyl = new THREE.CylinderGeometry(THREAD_R, THREAD_R, 1, 8, 1, true);
    const MAX = 6000;
    const mat = twistedMaterial(0.7);
    this.segs = new THREE.InstancedMesh(cyl, mat, MAX);
    this.aLen = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1);
    this.aPhase = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1);
    this.aShine = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1);
    cyl.setAttribute('aLen', this.aLen);
    cyl.setAttribute('aPhase', this.aPhase);
    cyl.setAttribute('aShine', this.aShine);
    this.segs.castShadow = true;
    this.segs.receiveShadow = true;
    this.segs.count = 0;
    this.segs.frustumCulled = false;
    this.segs.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.segs);

    const tackGeo = new THREE.CylinderGeometry(0.03, 0.03, 1, 4, 1, true);
    this.tacks = new THREE.InstancedMesh(tackGeo, new THREE.MeshStandardMaterial({ color: 0xe8dcc0, roughness: 0.8 }), MAX);
    this.tacks.count = 0;
    this.tacks.frustumCulled = false;
    this.group.add(this.tacks);

    const knotGeo = new THREE.TorusKnotGeometry(0.17, 0.075, 48, 6, 2, 3);
    this.knots = new THREE.InstancedMesh(knotGeo, new THREE.MeshPhysicalMaterial({ roughness: 0.55, sheen: 0.6 }), 400);
    this.knots.count = 0;
    this.knots.castShadow = true;
    this.knots.frustumCulled = false;
    this.group.add(this.knots);

    // basting-stitch preview of the route you're drawing
    const dash = new THREE.BoxGeometry(1, 0.05, 0.14);
    this.preview = new THREE.InstancedMesh(dash, new THREE.MeshBasicMaterial({ color: 0xfff4dc, transparent: true, opacity: 0.95, depthWrite: false }), 800);
    this.preview.count = 0;
    this.preview.frustumCulled = false;
    this.preview.renderOrder = 5;
    this.group.add(this.preview);

    const ropeGeo = new THREE.CylinderGeometry(THREAD_R * 0.8, THREAD_R * 0.8, 1, 6, 1, true);
    this.ropeLen = new THREE.InstancedBufferAttribute(new Float32Array(8000), 1);
    ropeGeo.setAttribute('aLen', this.ropeLen);
    ropeGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(new Float32Array(8000), 1));
    ropeGeo.setAttribute('aShine', new THREE.InstancedBufferAttribute(new Float32Array(8000), 1));
    this.ropes = new THREE.InstancedMesh(ropeGeo, twistedMaterial(0.5), 8000);
    this.ropes.count = 0;
    this.ropes.castShadow = true;
    this.ropes.frustumCulled = false;
    this.group.add(this.ropes);

    const ring = new THREE.RingGeometry(0.42, 0.55, 32);
    ring.rotateX(-Math.PI / 2);
    this.crossRings = new THREE.InstancedMesh(ring, new THREE.MeshBasicMaterial({ color: 0xffe7a8, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }), 64);
    this.crossRings.count = 0;
    this.crossRings.frustumCulled = false;
    this.group.add(this.crossRings);

    // a golden basting line the tutorial uses to show where to draw
    this.hint = new THREE.InstancedMesh(dash, new THREE.MeshBasicMaterial({ color: 0xe39a1c, transparent: true, opacity: 0.95, depthWrite: false }), 300);
    this.hint.count = 0;
    this.hint.frustumCulled = false;
    this.hint.renderOrder = 6;
    this.group.add(this.hint);

    const tm = new THREE.RingGeometry(0.5, 0.7, 6);
    tm.rotateX(-Math.PI / 2);
    this.targetMark = new THREE.Mesh(tm, new THREE.MeshBasicMaterial({ color: 0xff8a6a, transparent: true, opacity: 0.9, depthWrite: false }));
    this.targetMark.visible = false;
    this.group.add(this.targetMark);
    const om = new THREE.RingGeometry(0.75, 0.9, 40);
    om.rotateX(-Math.PI / 2);
    this.originMark = new THREE.Mesh(om, new THREE.MeshBasicMaterial({ color: 0xfff1cc, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.originMark.visible = false;
    this.group.add(this.originMark);
  }

  private place(mesh: THREE.InstancedMesh, i: number, a: THREE.Vector3, b: THREE.Vector3, thick = 1) {
    const d = this.tmpS.subVectors(b, a);
    const len = d.length();
    if (len < 1e-5) {
      this.tmpM.makeScale(0, 0, 0);
      mesh.setMatrixAt(i, this.tmpM);
      return 0;
    }
    this.tmpQ.setFromUnitVectors(this.up, d.divideScalar(len));
    const mid = this.tmpA.addVectors(a, b).multiplyScalar(0.5);
    this.tmpM.compose(mid, this.tmpQ, new THREE.Vector3(thick, len, thick));
    mesh.setMatrixAt(i, this.tmpM);
    return len;
  }

  /** Rebuild laid threads when the world's lines changed. */
  sync(world: World, me: Side) {
    let sig = '';
    for (const l of world.lines.values()) sig += `${l.id}:${l.version}:${l.laid.toFixed(2)};`;
    for (const c of world.crossings) sig += `${c.id}>${c.over};`;
    if (sig === this.lastSig) return;
    this.lastSig = sig;
    let n = 0;
    let t = 0;
    let k = 0;
    const heightsFor = (lineId: number, pts: Vec2[]) => {
      const h = new Float32Array(pts.length).fill(BASE_Y);
      for (const c of world.crossings) {
        const s = c.a === lineId ? c.as : c.b === lineId ? c.bs : -1;
        if (s < 0) continue;
        const over = c.over === lineId;
        for (let i = Math.max(0, Math.floor(s - 2)); i <= Math.min(pts.length - 1, Math.ceil(s + 2)); i++) {
          const f = Math.max(0, 1 - Math.abs(i - s) / 1.6);
          h[i] += over ? 0.2 * f : -0.09 * f;
        }
      }
      return h;
    };
    for (const l of world.lines.values()) {
      if (!l.alive || l.laid <= 0) continue;
      const h = heightsFor(l.id, l.pts);
      const full = Math.floor(l.laid);
      this.col.setHex(threadHex(l.side, l.kind));
      const shine = l.kind === 'silk' ? 0.8 : l.kind === 'gold' ? 1.2 : 0.15;
      const thick = l.kind === 'wool' ? 1.15 : l.kind === 'silk' ? 0.78 : 1.0;
      const enemy = l.side !== me;
      for (let i = 0; i <= full && n < 5990; i++) {
        // dense weave hides an enemy's thread from you
        if (enemy && (world.nodeHidden(l, i) || world.nodeHidden(l, i + 1))) continue;
        const sEnd = Math.min(i + 1, l.laid);
        if (sEnd <= i) break;
        const pa = l.pts[i];
        const pb = sEnd < i + 1 ? pointAt(l.pts, sEnd) : l.pts[i + 1];
        if (!pb) break;
        const hb = sEnd < i + 1 ? h[i] + (h[i + 1] - h[i]) * (sEnd - i) : h[i + 1];
        const a = toWorld(pa, h[i]);
        const b = toWorld(pb, hb);
        // overlap a little so joints don't show gaps
        const dir = this.tmpB.subVectors(b, a).normalize().multiplyScalar(THREAD_R * 0.6);
        a.sub(dir);
        b.add(dir);
        const len = this.place(this.segs, n, a, b, thick);
        this.segs.setColorAt(n, this.col);
        this.aLen.setX(n, len * 2.2);
        this.aPhase.setX(n, i * 2.2);
        this.aShine.setX(n, shine);
        n++;
        // couching tack across the thread
        if (sEnd === i + 1 && t < 5990) {
          const p = toWorld(pb, hb);
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const L = Math.hypot(dx, dz) || 1;
          const nx = (-dz / L) * 0.2 * thick;
          const nz = (dx / L) * 0.2 * thick;
          this.place(this.tacks, t++, new THREE.Vector3(p.x - nx, p.y + 0.02, p.z - nz), new THREE.Vector3(p.x + nx, p.y + 0.02, p.z + nz));
        }
      }
      const knotList = l.anchorKnot ? [0, ...l.knots] : l.knots;
      for (const ki of knotList) {
        if (k >= 400) break;
        if (enemy && world.nodeHidden(l, ki)) continue;
        const p = toWorld(l.pts[ki], 0.2);
        this.tmpM.compose(p, this.tmpQ.setFromEuler(new THREE.Euler(Math.PI / 2, 0, ki)), new THREE.Vector3(1.4, 1.4, 1.4));
        this.knots.setMatrixAt(k, this.tmpM);
        this.knots.setColorAt(k, this.col.clone().multiplyScalar(1.1));
        k++;
      }
    }
    this.segs.count = n;
    this.tacks.count = t;
    this.knots.count = k;
    this.segs.instanceMatrix.needsUpdate = true;
    if (this.segs.instanceColor) this.segs.instanceColor.needsUpdate = true;
    this.aLen.needsUpdate = this.aPhase.needsUpdate = this.aShine.needsUpdate = true;
    this.tacks.instanceMatrix.needsUpdate = true;
    this.knots.instanceMatrix.needsUpdate = true;
    if (this.knots.instanceColor) this.knots.instanceColor.needsUpdate = true;
  }

  /** Crossings where the player is under get a pulsing ring: click to go over. */
  syncCrossings(world: World, me: Side, t: number) {
    let n = 0;
    for (const c of world.crossings) {
      const a = world.lines.get(c.a);
      const b = world.lines.get(c.b);
      if (!a || !b) continue;
      const mine = a.side === me ? a : b.side === me ? b : null;
      if (!mine || c.over === mine.id || n >= 64) continue;
      const theirs = mine === a ? b : a;
      if (theirs.kind === 'gold' && mine.kind !== 'gold') continue;
      const s = 1 + Math.sin(t * 5 + n) * 0.12;
      this.tmpM.compose(toWorld(c.pos, 0.25), this.tmpQ.identity(), new THREE.Vector3(s, 1, s));
      this.crossRings.setMatrixAt(n++, this.tmpM);
    }
    this.crossRings.count = n;
    this.crossRings.instanceMatrix.needsUpdate = true;
  }

  showOrigin(p: Vec2 | null, t: number) {
    this.originMark.visible = !!p;
    if (p) {
      this.originMark.position.copy(toWorld(p, 0.22));
      const s = 1 + Math.sin(t * 6) * 0.08;
      this.originMark.scale.set(s, 1, s);
    }
  }

  /** Basting stitches along the planned route; red where it can't go. */
  showPlan(plan: RoutePlan | null, raw: Vec2[] | null, t: number) {
    let n = 0;
    const mat = this.preview.material as THREE.MeshBasicMaterial;
    if (plan && plan.pts.length >= 2) {
      mat.color.setHex(plan.valid ? (plan.target ? 0xffd2b8 : 0xfff4dc) : 0xff8f7a);
      const pts = plan.pts;
      let s = (t * 1.5) % 0.5;
      const total = pts.length - 1;
      while (s < total && n < 790) {
        const a = pointAt(pts, s);
        const b = pointAt(pts, Math.min(total, s + 0.3));
        this.dash(n++, a, b);
        s += 0.5;
      }
      // the part the cursor drew beyond what's affordable or passable: faint red
      if (raw && raw.length > 1 && plan.clipped !== 'none') {
        const end = pts[pts.length - 1];
        let started = false;
        for (let i = 1; i < raw.length && n < 790; i++) {
          if (!started && dist(raw[i], end) < 0.8) started = true;
          if (started && i % 2 === 0) this.dash(n++, raw[i - 1], raw[i], true);
        }
      }
      this.targetMark.visible = !!plan.target;
      if (plan.target) {
        this.targetMark.position.copy(toWorld(plan.target.pos, 0.3));
        this.targetMark.rotation.y = t * 2;
        const s = 1 + Math.sin(t * 9) * 0.1;
        this.targetMark.scale.set(s, 1, s);
      }
    } else this.targetMark.visible = false;
    this.preview.count = n;
    this.preview.instanceMatrix.needsUpdate = true;
  }

  /** Show (or clear) a guide path: dashes that run toward its end. */
  showHint(pts: Vec2[] | null, t: number) {
    let n = 0;
    if (pts && pts.length >= 2) {
      let total = 0;
      for (let i = 1; i < pts.length; i++) total += dist(pts[i - 1], pts[i]);
      const along = (d: number): Vec2 => {
        for (let i = 1; i < pts.length; i++) {
          const L = dist(pts[i - 1], pts[i]);
          if (d <= L || i === pts.length - 1) {
            const f = Math.min(1, d / (L || 1));
            return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * f, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * f };
          }
          d -= L;
        }
        return pts[pts.length - 1];
      };
      // reveal along the path in a loop, so it reads as 'drag this way'
      // the whole path stays drawn; the stitches crawl toward the end so it reads as 'drag this way'
      const reveal = total;
      for (let d = (t * 1.6) % 0.7; d < Math.min(total, reveal) && n < 299; d += 0.7) {
        const a = along(d);
        const b = along(Math.min(total, d + 0.4));
        const A = toWorld(a, 0.24);
        const B = toWorld(b, 0.24);
        const v = B.clone().sub(A);
        this.tmpM.compose(A.add(B).multiplyScalar(0.5), this.tmpQ.setFromAxisAngle(this.up, Math.atan2(-v.z, v.x)), new THREE.Vector3(v.length(), 1.2, 2.6));
        this.hint.setMatrixAt(n++, this.tmpM);
      }
      // a pulsing ring of stitches where the drag should end
      const end = pts[pts.length - 1];
      if (dist(end, pts[0]) > 2) {
        const r = 0.9 + Math.sin(t * 5) * 0.15;
        for (let k = 0; k < 14 && n < 299; k++) {
          const a0 = (k / 14) * Math.PI * 2 + t * 0.8;
          const a1 = a0 + (Math.PI * 2) / 14 * 0.55;
          const A = toWorld({ x: end.x + Math.cos(a0) * r, y: end.y + Math.sin(a0) * r }, 0.24);
          const B = toWorld({ x: end.x + Math.cos(a1) * r, y: end.y + Math.sin(a1) * r }, 0.24);
          const v = B.clone().sub(A);
          this.tmpM.compose(A.add(B).multiplyScalar(0.5), this.tmpQ.setFromAxisAngle(this.up, Math.atan2(-v.z, v.x)), new THREE.Vector3(v.length(), 1.2, 2.6));
          this.hint.setMatrixAt(n++, this.tmpM);
        }
      }
    }
    this.hint.count = n;
    this.hint.instanceMatrix.needsUpdate = true;
  }

  private dash(i: number, a: Vec2, b: Vec2, bad = false) {
    const A = toWorld(a, 0.22);
    const B = toWorld(b, 0.22);
    const d = B.clone().sub(A);
    const len = d.length();
    const yaw = Math.atan2(-d.z, d.x);
    this.tmpM.compose(A.add(B).multiplyScalar(0.5), this.tmpQ.setFromAxisAngle(this.up, yaw), new THREE.Vector3(len, bad ? 0.5 : 1, bad ? 0.6 : 1));
    this.preview.setMatrixAt(i, this.tmpM);
  }

  // ---------------------------------------------------------------- unravel

  /** A cut thread springs loose: rope physics, curling and lifting off the cloth. */
  unravel(pts: Vec2[], side: Side, kind: 'wool' | 'silk' | 'gold', cutAtStart = true, wave?: { delay: number; runs: number }) {
    const dense: Vec2[] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      dense.push(pts[i]);
      dense.push({ x: (pts[i].x + pts[i + 1].x) / 2, y: (pts[i].y + pts[i + 1].y) / 2 });
    }
    dense.push(pts[pts.length - 1]);
    // break long threads into a few pieces so they curl separately
    // short pieces when a zip runs, so the tear travels visibly; longer ones for a plain wind home
    const pieceLen = wave ? 5 + Math.floor(Math.random() * 3) : 14 + Math.floor(Math.random() * 8);
    for (let start = 0; start < dense.length - 1; start += pieceLen) {
      const chunk = dense.slice(start, Math.min(dense.length, start + pieceLen + 1));
      if (chunk.length < 2) continue;
      const n = chunk.length;
      const p = new Float32Array(n * 3);
      const q = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const w = toWorld(chunk[i], BASE_Y);
        p[i * 3] = w.x;
        p[i * 3 + 1] = w.y;
        p[i * 3 + 2] = w.z;
        // initial velocity: recoil along the thread away from the cut, a kick upward and a sideways curl
        const k = cutAtStart ? (start + i) / dense.length : 1 - (start + i) / dense.length;
        const j = Math.min(n - 1, i + 1);
        const tx = chunk[j].x - chunk[Math.max(0, j - 1)].x;
        const ty = chunk[j].y - chunk[Math.max(0, j - 1)].y;
        const curl = Math.sin(i * 0.9 + start) * 0.09;
        const dt = 1 / 60;
        q[i * 3] = w.x - (tx * 0.05 * (1 - k) - ty * curl) * 1;
        q[i * 3 + 1] = w.y - (0.06 + Math.random() * 0.06) * (0.4 + Math.sin(i * 0.5) * 0.6 + 0.6) * dt * 60;
        q[i * 3 + 2] = w.z - (ty * 0.05 * (1 - k) + tx * curl) * 1;
      }
      const wait = wave ? wave.delay + wave.runs * (start / Math.max(1, dense.length - 1)) : 0;
      this.ropeList.push({ p, q, n, color: new THREE.Color(threadHex(side, kind)), age: 0, life: 2.6 + Math.random() * 0.8, rest: 0.5, wait, side, kind });
    }
    if (this.ropeList.length > 260) this.ropeList.splice(0, this.ropeList.length - 260);
  }

  stepRopes(dt: number) {
    const h = Math.min(dt, 1 / 30);
    let n = 0;
    const live: Rope[] = [];
    for (const r of this.ropeList) {
      if (r.wait > 0) {
        r.wait -= dt;
        if (r.wait <= 0) this.onTear?.(r.p[0], r.p[2], r.side, r.kind);
      } else r.age += dt;
      if (r.age > r.life) continue;
      live.push(r);
      const { p, q } = r;
      if (r.wait > 0) {
        // still woven in: draw it flat where it lies
        for (let i = 0; i < r.n - 1 && n < 7990; i++) {
          this.tmpA.set(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
          this.tmpB.set(p[i * 3 + 3], p[i * 3 + 4], p[i * 3 + 5]);
          const len = this.place(this.ropes, n, this.tmpA.clone(), this.tmpB.clone(), 1);
          this.ropes.setColorAt(n, r.color);
          this.ropeLen.setX(n, len * 2.2);
          n++;
        }
        continue;
      }
      const g = -9 * h * h;
      for (let i = 0; i < r.n; i++) {
        const ix = i * 3;
        const vx = (p[ix] - q[ix]) * 0.985;
        const vy = (p[ix + 1] - q[ix + 1]) * 0.985;
        const vz = (p[ix + 2] - q[ix + 2]) * 0.985;
        q[ix] = p[ix];
        q[ix + 1] = p[ix + 1];
        q[ix + 2] = p[ix + 2];
        p[ix] += vx;
        p[ix + 1] += vy + g;
        p[ix + 2] += vz;
        if (p[ix + 1] < 0.06) {
          p[ix + 1] = 0.06;
          q[ix] = p[ix] - vx * 0.6;
          q[ix + 2] = p[ix + 2] - vz * 0.6;
        }
      }
      // keep the strand's length (a few relaxations), with a slight bend preference so it curls
      for (let it = 0; it < 4; it++) {
        for (let i = 0; i < r.n - 1; i++) {
          const a = i * 3;
          const b = a + 3;
          const dx = p[b] - p[a];
          const dy = p[b + 1] - p[a + 1];
          const dz = p[b + 2] - p[a + 2];
          const d = Math.hypot(dx, dy, dz) || 1e-6;
          const diff = ((d - r.rest) / d) * 0.5;
          p[a] += dx * diff;
          p[a + 1] += dy * diff;
          p[a + 2] += dz * diff;
          p[b] -= dx * diff;
          p[b + 1] -= dy * diff;
          p[b + 2] -= dz * diff;
        }
      }
      // shorten the rest length over time: the thread kinks up as it frays
      r.rest = 0.5 * (1 - Math.min(0.45, r.age * 0.25));
      const fade = r.age > r.life - 0.7 ? Math.max(0.01, (r.life - r.age) / 0.7) : 1;
      for (let i = 0; i < r.n - 1 && n < 7990; i++) {
        this.tmpA.set(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
        this.tmpB.set(p[i * 3 + 3], p[i * 3 + 4], p[i * 3 + 5]);
        const len = this.place(this.ropes, n, this.tmpA.clone(), this.tmpB.clone(), fade);
        this.ropes.setColorAt(n, r.color);
        this.ropeLen.setX(n, len * 2.2);
        n++;
      }
    }
    this.ropeList = live;
    this.ropes.count = n;
    this.ropes.instanceMatrix.needsUpdate = true;
    if (this.ropes.instanceColor) this.ropes.instanceColor.needsUpdate = true;
    this.ropeLen.needsUpdate = true;
  }

  clear() {
    this.ropeList = [];
    this.lastSig = '';
  }
}
