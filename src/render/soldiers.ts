import * as THREE from 'three';
import type { Kind, Side } from '../sim/constants';
import type { Soldier, World } from '../sim/world';
import { ATLAS_COLS, ATLAS_ROWS, FRAMES, KIND_ROW, soldierAtlas, softDot } from './textures';
import { toWorld } from './stage';

const MAX = 420;
// big enough to read as an army at the default zoom on a laptop
const SIZE: Record<Kind, number> = { wool: 2.9, silk: 2.7, gold: 3.7 };

interface Shown {
  id: number;
  side: Side;
  kind: Kind;
  x: number;
  y: number;
  flip: number;
  phase: number;
  dying: number; // 0 alive, >0 seconds since death
  hit: number; // brief flash when a fight starts
  wasFighting: boolean;
  hold?: number; // seconds a cut soldier keeps standing until the unravel reaches him
}

/**
 * Embroidered soldiers: satin-stitch figures cut from one atlas, standing up off the cloth
 * as camera-facing cards with a soft shadow. Walk frames alternate while they march,
 * they lunge while fighting, and when their thread is cut they come apart into loose floss.
 */
export class SoldierLayer {
  group = new THREE.Group();
  private cards: THREE.InstancedMesh;
  private shadows: THREE.InstancedMesh;
  private aCell: THREE.InstancedBufferAttribute;
  private aFx: THREE.InstancedBufferAttribute;
  private shown = new Map<number, Shown>();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler(0, 0, 0, 'YXZ');
  private v = new THREE.Vector3();
  private sc = new THREE.Vector3();
  atlasCanvas: HTMLCanvasElement;
  /** called when a soldier comes apart, so fx can throw floss */
  onFray?: (x: number, y: number, side: Side, kind: Kind) => void;
  /** seconds until an unravel wave reaches this spot (0 when none is coming) */
  holdFray?: (x: number, y: number, side: Side) => number;

  constructor() {
    const { texture, canvas } = soldierAtlas();
    this.atlasCanvas = canvas;
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.translate(0, 0.5 - 0.06, 0); // feet sit at 94% of the cell
    this.aCell = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
    this.aFx = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 2), 2);
    geo.setAttribute('aCell', this.aCell);
    geo.setAttribute('aFx', this.aFx);
    const mat = new THREE.MeshLambertMaterial({ map: texture, transparent: false, alphaTest: 0.5, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec3 aCell; attribute vec2 aFx; varying vec2 vFx; varying vec2 vLocal;`)
        .replace('#include <uv_vertex>', `#include <uv_vertex>
          vec2 cuv = uv; if (aCell.z > 0.5) cuv.x = 1.0 - cuv.x;
          vMapUv = vec2((aCell.x + cuv.x) / ${ATLAS_COLS.toFixed(1)}, 1.0 - (aCell.y + 1.0 - cuv.y) / ${ATLAS_ROWS.toFixed(1)});
          vFx = aFx; vLocal = uv;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec2 vFx; varying vec2 vLocal;
          float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }`)
        .replace('#include <alphatest_fragment>', `
          // fray: the figure comes apart from the feet up, in stitch-sized flecks
          float grain = h21(floor(vLocal * vec2(26.0, 40.0)));
          float edge = vFx.x * 1.25 - (1.0 - vLocal.y) * 0.35 - grain * 0.5;
          if (edge > 0.0) discard;
          #include <alphatest_fragment>
          if (edge > -0.08) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.86, 0.6), 0.8);
          diffuseColor.rgb += vFx.y * vec3(0.55, 0.42, 0.3);`)
        // embroidery reads as coloured thread, not as figures in shade: lift it a little off the lamp
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          totalEmissiveRadiance += diffuseColor.rgb * 0.38;`);
    };
    // the shadow pass needs the same cut-out, so cards cast stitched silhouettes
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: texture, alphaTest: 0.5, side: THREE.DoubleSide });
    depth.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>\nattribute vec3 aCell;`)
        .replace('#include <uv_vertex>', `#include <uv_vertex>
          vec2 cuv = uv; if (aCell.z > 0.5) cuv.x = 1.0 - cuv.x;
          vMapUv = vec2((aCell.x + cuv.x) / ${ATLAS_COLS.toFixed(1)}, 1.0 - (aCell.y + 1.0 - cuv.y) / ${ATLAS_ROWS.toFixed(1)});`);
    };
    this.cards = new THREE.InstancedMesh(geo, mat, MAX);
    this.cards.customDepthMaterial = depth;
    this.cards.castShadow = true;
    this.cards.count = 0;
    this.cards.frustumCulled = false;
    this.cards.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.cards);

    const sgeo = new THREE.PlaneGeometry(1, 1);
    sgeo.rotateX(-Math.PI / 2);
    this.shadows = new THREE.InstancedMesh(
      sgeo,
      new THREE.MeshBasicMaterial({ map: softDot(64, 'rgba(0,0,0,1)'), color: 0x000000, transparent: true, opacity: 0.38, depthWrite: false }),
      MAX,
    );
    this.shadows.count = 0;
    this.shadows.frustumCulled = false;
    this.shadows.renderOrder = 1;
    this.group.add(this.shadows);
  }

  update(world: World, camera: THREE.Camera, dt: number, t: number, me: Side) {
    const seen = new Set<number>();
    const k = 1 - Math.exp(-dt * 18);
    for (const s of world.soldiers) {
      if (!s.alive) continue;
      seen.add(s.id);
      let d = this.shown.get(s.id);
      if (!d) {
        d = { id: s.id, side: s.side, kind: s.kind, x: s.x, y: s.y, flip: 0, phase: Math.random() * 6, dying: 0, hit: 0, wasFighting: false };
        this.shown.set(s.id, d);
      }
      // a soldier still inside the spool (s<0) stays hidden
      const line = s.lineId >= 0 ? world.lines.get(s.lineId) : undefined;
      (d as Shown & { hidden?: boolean }).hidden = (s.lineId >= 0 && s.s < -0.01) || (s.side !== me && !!line && world.nodeHidden(line, s.s));
      d.x += (s.x - d.x) * k;
      d.y += (s.y - d.y) * k;
      if (s.moving || s.fighting) d.flip = Math.cos(s.heading) < -0.05 ? 1 : Math.cos(s.heading) > 0.05 ? 0 : d.flip;
      if (s.fighting && !d.wasFighting) d.hit = 1;
      d.wasFighting = s.fighting;
      d.hit = Math.max(0, d.hit - dt * 3);
      (d as Shown & { src?: Soldier }).src = s;
    }
    for (const [id, d] of this.shown) {
      if (seen.has(id) || d.dying > 0) continue;
      if (d.hold === undefined) d.hold = this.holdFray?.(d.x, d.y, d.side) ?? 0;
      if (d.hold > 0) {
        // the zip has not reached him yet: he stands, trembling
        d.hold -= dt;
        d.hit = 0.6;
        continue;
      }
      d.dying = 0.0001;
      this.onFray?.(d.x, d.y, d.side, d.kind);
    }

    // camera-facing yaw (cards stay upright, turned toward the lens)
    const camPos = camera.position;
    let n = 0;
    const list = [...this.shown.values()].sort((a, b) => a.y - b.y);
    for (const d of list) {
      if (d.dying > 0) {
        d.dying += dt;
        if (d.dying > 0.7) {
          this.shown.delete(d.id);
          continue;
        }
      }
      if ((d as Shown & { hidden?: boolean }).hidden || n >= MAX) continue;
      const src = (d as Shown & { src?: Soldier }).src;
      const size = SIZE[d.kind];
      let frame: number = FRAMES.stand;
      let bob = 0;
      if (src && d.dying === 0) {
        if (src.fighting) {
          frame = Math.sin(t * 9 + d.phase) > 0 ? FRAMES.fight : FRAMES.stand;
        } else if (src.moving) {
          const ph = t * (d.kind === 'silk' ? 9 : d.kind === 'gold' ? 6 : 7) + d.phase;
          frame = Math.sin(ph) > 0 ? FRAMES.walk0 : FRAMES.walk1;
          bob = Math.abs(Math.sin(ph)) * 0.05 * size;
        } else if (src.cutting) {
          frame = Math.sin(t * 12 + d.phase) > 0 ? FRAMES.fight : FRAMES.stand;
        }
      }
      if (d.hold !== undefined && d.hold > 0) bob = Math.abs(Math.sin(t * 40 + d.phase)) * 0.03 * size;
      const p = toWorld({ x: d.x, y: d.y }, 0.05 + bob);
      const yaw = Math.atan2(camPos.x - p.x, camPos.z - p.z);
      // lean the card back toward the lens: the camera looks almost straight down, so an upright card reads as a sliver
      const elev = Math.atan2(camPos.y - p.y, Math.hypot(camPos.x - p.x, camPos.z - p.z));
      this.e.set(-(Math.PI / 2 - elev) * 0.95, yaw, 0);
      this.q.setFromEuler(this.e);
      const grow = d.dying > 0 ? 1 + d.dying * 0.2 : 1;
      this.sc.set(size * grow, size, 1);
      this.m.compose(p, this.q, this.sc);
      this.cards.setMatrixAt(n, this.m);
      this.aCell.setXYZ(n, d.side * 4 + frame, KIND_ROW[d.kind], d.flip);
      this.aFx.setXY(n, d.dying > 0 ? d.dying / 0.7 : 0, d.hit * 0.8);
      const sh = size * 0.75 * (1 - (d.dying > 0 ? d.dying / 0.7 : 0));
      this.v.set(p.x, 0.04, p.z + 0.05);
      this.m.compose(this.v, this.q.identity(), this.sc.set(sh * (d.kind === 'gold' ? 1.3 : 1), 1, sh * 0.55));
      this.shadows.setMatrixAt(n, this.m);
      n++;
    }
    this.cards.count = n;
    this.shadows.count = n;
    this.cards.instanceMatrix.needsUpdate = true;
    this.shadows.instanceMatrix.needsUpdate = true;
    this.aCell.needsUpdate = true;
    this.aFx.needsUpdate = true;
  }

  clear() {
    this.shown.clear();
  }
}
