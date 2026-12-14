import * as THREE from 'three';
import type { Kind, Side } from '../sim/constants';
import type { Vec2 } from '../sim/geom';
import { SIDE_COLORS } from './palette';
import { toWorld } from './stage';
import { makeCanvas } from './stitch';

const MAXP = 3000;

function shearsTexture(): THREE.Texture {
  const N = 256;
  const c = makeCanvas(N, N);
  const ctx = c.getContext('2d')!;
  ctx.translate(N / 2, N / 2);
  const blade = (sgn: number) => {
    ctx.save();
    ctx.scale(1, sgn);
    const g = ctx.createLinearGradient(0, -10, 0, 12);
    g.addColorStop(0, '#f4f1ea');
    g.addColorStop(0.5, '#a8a49c');
    g.addColorStop(1, '#5c5850');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-10, 0);
    ctx.quadraticCurveTo(50, -14, 112, -2);
    ctx.lineTo(112, 3);
    ctx.quadraticCurveTo(50, 8, -10, 10);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(30,25,20,0.8)';
    ctx.lineWidth = 2;
    ctx.stroke();
    // bow (finger loop) in brass
    ctx.strokeStyle = '#b08840';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.ellipse(-52, 22, 30, 20, 0.25, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,235,180,0.6)';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.restore();
  };
  blade(1);
  blade(-1);
  ctx.fillStyle = '#d6b060';
  ctx.beginPath();
  ctx.arc(0, 0, 8, 0, Math.PI * 2);
  ctx.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface Snip {
  mesh: THREE.Mesh;
  age: number;
}
interface Wave {
  mesh: THREE.Mesh;
  age: number;
  life: number;
  size: number;
}

/** Particles and one-shot marks: floss bursts, sparks, dust, the shears' snap, shock rings. */
export class Fx {
  group = new THREE.Group();
  private pts: THREE.Points;
  private pos = new Float32Array(MAXP * 3);
  private vel = new Float32Array(MAXP * 3);
  private col = new Float32Array(MAXP * 3);
  private size = new Float32Array(MAXP);
  private life = new Float32Array(MAXP);
  private age = new Float32Array(MAXP);
  private alpha = new Float32Array(MAXP);
  private drag = new Float32Array(MAXP);
  private grav = new Float32Array(MAXP);
  private n = 0;
  private cursor = 0;
  private snips: Snip[] = [];
  private waves: Wave[] = [];
  private shearTex = shearsTexture();
  private waveGeo = new THREE.RingGeometry(0.85, 1, 48).rotateX(-Math.PI / 2);
  private c = new THREE.Color();

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexColors: true,
      uniforms: { uScale: { value: 600 } },
      vertexShader: `attribute float aSize; attribute float aAlpha; varying vec3 vC; varying float vA; uniform float uScale;
        void main(){ vC = color; vA = aAlpha; vec4 mv = modelViewMatrix * vec4(position,1.0);
          gl_PointSize = aSize * uScale / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec3 vC; varying float vA;
        void main(){ vec2 d = gl_PointCoord - 0.5; float r = length(d); if (r > 0.5) discard;
          float a = smoothstep(0.5, 0.15, r) * vA; gl_FragColor = vec4(vC, a); }`,
    });
    this.pts = new THREE.Points(g, mat);
    this.pts.frustumCulled = false;
    this.pts.renderOrder = 8;
    this.group.add(this.pts);
  }

  setViewportHeight(h: number) {
    ((this.pts.material as THREE.ShaderMaterial).uniforms.uScale.value as number) = h * 0.9;
  }

  private emit(p: THREE.Vector3, v: THREE.Vector3, color: THREE.Color, size: number, life: number, drag = 2, grav = -4) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % MAXP;
    this.n = Math.max(this.n, i + 1);
    this.pos.set([p.x, p.y, p.z], i * 3);
    this.vel.set([v.x, v.y, v.z], i * 3);
    this.col.set([color.r, color.g, color.b], i * 3);
    this.size[i] = size;
    this.life[i] = life;
    this.age[i] = 0;
    this.alpha[i] = 1;
    this.drag[i] = drag;
    this.grav[i] = grav;
  }

  /** A soldier coming apart: a puff of loose floss in his colours. */
  fray(x: number, y: number, side: Side, kind: Kind) {
    const base = toWorld({ x, y }, 0.5);
    const colA = new THREE.Color(SIDE_COLORS[side][kind]);
    const colB = new THREE.Color(0xf3e6c8);
    // a tuft of loose yarn: a burst of floss and a ring in his colours
    this.wave({ x, y }, 1.3, 0.45, SIDE_COLORS[side][kind]);
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 0.9 + Math.random() * 2.4;
      this.emit(
        base.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.4, Math.random() * 0.6, 0)),
        new THREE.Vector3(Math.cos(a) * sp, 1 + Math.random() * 2, Math.sin(a) * sp),
        i % 4 === 0 ? colB : colA,
        0.08 + Math.random() * 0.09,
        0.7 + Math.random() * 0.8,
        2.5,
        -5,
      );
    }
  }

  /** Where the unravel tears a piece of thread loose: a flick of fibres. */
  tear(wx: number, wz: number, side: Side, kind: Kind) {
    const c = new THREE.Color(SIDE_COLORS[side][kind]);
    const cream = new THREE.Color(0xf3e6c8);
    for (let i = 0; i < 6; i++) {
      const a = Math.random() * Math.PI * 2;
      this.emit(new THREE.Vector3(wx, 0.15, wz), new THREE.Vector3(Math.cos(a) * 1.2, 1.5 + Math.random() * 2, Math.sin(a) * 1.2), i % 3 ? c : cream, 0.05 + Math.random() * 0.05, 0.4 + Math.random() * 0.4, 3, -6);
    }
  }

  /** The cut itself: shears snap shut over the thread, with a spray of fibres. */
  snip(p: Vec2, side: Side, kind: Kind) {
    const w = toWorld(p, 0.35);
    const mat = new THREE.MeshBasicMaterial({ map: this.shearTex, transparent: true, depthWrite: false, depthTest: false });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.4), mat);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = Math.random() * Math.PI * 2;
    m.position.copy(w);
    m.renderOrder = 20;
    this.group.add(m);
    this.snips.push({ mesh: m, age: 0 });
    const c = new THREE.Color(SIDE_COLORS[side][kind]);
    const white = new THREE.Color(0xfff6e0);
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 1 + Math.random() * 4;
      this.emit(w, new THREE.Vector3(Math.cos(a) * sp, 1.5 + Math.random() * 3, Math.sin(a) * sp), i % 3 ? c : white, 0.06 + Math.random() * 0.05, 0.5 + Math.random() * 0.5, 3, -6);
    }
    this.wave(p, 1.2, 0.45, 0xfff1d0);
  }

  /** Gold sparks: knots tied, crossings flipped, holdings taken. */
  sparks(p: Vec2, count = 18, color = 0xffd27a, h = 0.3) {
    const w = toWorld(p, h);
    this.c.setHex(color);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 0.8 + Math.random() * 2.2;
      this.emit(w, new THREE.Vector3(Math.cos(a) * sp, 2 + Math.random() * 3, Math.sin(a) * sp), this.c, 0.05 + Math.random() * 0.04, 0.5 + Math.random() * 0.6, 2.2, -7);
    }
  }

  /** Dust kicked up where two columns meet. */
  dust(p: Vec2, size: number) {
    const w = toWorld(p, 0.2);
    this.c.setHex(0xd8c8a4);
    const n = Math.min(30, 6 + size * 2);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 0.4 + Math.random() * 1.2;
      this.emit(w.clone().add(new THREE.Vector3(Math.cos(a) * 0.3, 0, Math.sin(a) * 0.3)), new THREE.Vector3(Math.cos(a) * sp, 0.6 + Math.random(), Math.sin(a) * sp), this.c, 0.16 + Math.random() * 0.14, 0.8 + Math.random() * 0.6, 1.6, 0.3);
    }
  }

  wave(p: Vec2, size: number, life: number, color: number | string) {
    const m = new THREE.Mesh(this.waveGeo, new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    m.position.copy(toWorld(p, 0.15));
    m.renderOrder = 9;
    this.group.add(m);
    this.waves.push({ mesh: m, age: 0, life, size });
  }

  update(dt: number) {
    for (let i = 0; i < this.n; i++) {
      if (this.age[i] >= this.life[i]) {
        this.alpha[i] = 0;
        continue;
      }
      this.age[i] += dt;
      const k = Math.exp(-this.drag[i] * dt);
      const j = i * 3;
      this.vel[j] *= k;
      this.vel[j + 2] *= k;
      this.vel[j + 1] = this.vel[j + 1] * k + this.grav[i] * dt;
      this.pos[j] += this.vel[j] * dt;
      this.pos[j + 1] += this.vel[j + 1] * dt;
      this.pos[j + 2] += this.vel[j + 2] * dt;
      if (this.pos[j + 1] < 0.08) {
        this.pos[j + 1] = 0.08;
        this.vel[j + 1] *= -0.2;
        this.vel[j] *= 0.5;
        this.vel[j + 2] *= 0.5;
      }
      const f = this.age[i] / this.life[i];
      this.alpha[i] = f < 0.1 ? f / 0.1 : 1 - Math.max(0, (f - 0.6) / 0.4);
    }
    const g = this.pts.geometry;
    g.setDrawRange(0, this.n);
    (g.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;

    this.snips = this.snips.filter((s) => {
      s.age += dt;
      const f = s.age / 0.55;
      const mat = s.mesh.material as THREE.MeshBasicMaterial;
      // drop in, snap (squash on the close), fade
      const sc = f < 0.25 ? 1.4 - f * 1.6 : f < 0.4 ? 1 - Math.sin(((f - 0.25) / 0.15) * Math.PI) * 0.18 : 1;
      s.mesh.scale.set(sc, f < 0.4 && f > 0.25 ? 0.75 : 1, 1);
      mat.opacity = f < 0.7 ? 1 : Math.max(0, 1 - (f - 0.7) / 0.3);
      s.mesh.position.y = 0.35 + Math.max(0, 0.25 - f) * 4;
      if (f >= 1) {
        this.group.remove(s.mesh);
        s.mesh.geometry.dispose();
        mat.dispose();
        return false;
      }
      return true;
    });
    this.waves = this.waves.filter((w) => {
      w.age += dt;
      const f = w.age / w.life;
      w.mesh.scale.setScalar(0.3 + f * w.size);
      (w.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - f) * 0.8;
      if (f >= 1) {
        this.group.remove(w.mesh);
        (w.mesh.material as THREE.Material).dispose();
        return false;
      }
      return true;
    });
  }
}
