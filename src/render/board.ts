import * as THREE from 'three';
import { HOLDING_RADIUS, type Side } from '../sim/constants';
import type { PanelDef } from '../sim/panels';
import type { World } from '../sim/world';
import { SIDE_COLORS, SIDE_TRIM } from './palette';
import { toWorld } from './stage';
import { CLOTH_H, CLOTH_W, castleTexture, clothTexture, medallionTexture, weaveNormal, woodTexture, woundTexture } from './textures';

/** The cloth itself, the three goldwork holdings and the two spools at the selvedges. */
export class Board {
  group = new THREE.Group();
  cloth: THREE.Mesh;
  private holdings: { disc: THREE.Mesh; ring: THREE.Mesh; ringMat: THREE.MeshStandardMaterial; banner: THREE.Mesh; bannerMat: THREE.MeshStandardMaterial; pole: THREE.Group; castle: THREE.Mesh; glow: number }[] = [];
  private spools: { wound: THREE.Mesh; group: THREE.Group; pulse: number }[] = [];
  private bannerGeo: THREE.PlaneGeometry;

  constructor(panel: PanelDef, maxAniso: number) {
    const tex = clothTexture(panel, maxAniso);
    const nrm = weaveNormal();
    nrm.wrapS = nrm.wrapT = THREE.RepeatWrapping;
    nrm.repeat.set(CLOTH_W * 1.6, CLOTH_H * 1.6);
    nrm.anisotropy = maxAniso;
    const geo = new THREE.PlaneGeometry(CLOTH_W, CLOTH_H, 96, 56);
    geo.rotateX(-Math.PI / 2);
    // the cloth is laced taut but still gives a little between the bars
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) / (CLOTH_W / 2);
      const z = pos.getZ(i) / (CLOTH_H / 2);
      pos.setY(i, -0.12 * (1 - x * x) * (1 - z * z));
    }
    geo.computeVertexNormals();
    const mat = new THREE.MeshPhysicalMaterial({
      map: tex, normalMap: nrm, normalScale: new THREE.Vector2(0.55, 0.55), roughness: 0.86, sheen: 0.35,
      sheenRoughness: 0.8, sheenColor: new THREE.Color(0xfff0d8),
    });
    this.cloth = new THREE.Mesh(geo, mat);
    this.cloth.receiveShadow = true;
    this.group.add(this.cloth);

    // holdings: raised goldwork medallions with a ring of the owner's colour and a little banner
    const medTex = medallionTexture();
    const discGeo = new THREE.CylinderGeometry(HOLDING_RADIUS * 0.82, HOLDING_RADIUS * 0.9, 0.16, 48);
    const top = new THREE.MeshPhysicalMaterial({ map: medTex, metalness: 0.75, roughness: 0.38, clearcoat: 0.2, color: 0xffffff });
    const rim = new THREE.MeshStandardMaterial({ color: 0x8a6a2a, metalness: 0.8, roughness: 0.45 });
    this.bannerGeo = new THREE.PlaneGeometry(0.9, 0.55, 8, 1);
    this.bannerGeo.translate(0.45, 0, 0);
    // one embroidered castle card per holding, standing on the medallion and turned to the lens
    const castleTex = castleTexture();
    const CASTLE = 4.2;
    const castleGeo = new THREE.PlaneGeometry(CASTLE, CASTLE);
    castleGeo.translate(0, CASTLE * 0.47, 0);
    const castleMat = new THREE.MeshLambertMaterial({ map: castleTex, alphaTest: 0.5, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: castleTex, emissiveIntensity: 0.32 });
    const castleDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: castleTex, alphaTest: 0.5, side: THREE.DoubleSide });
    for (const h of panel.holdings) {
      const disc = new THREE.Mesh(discGeo, [rim, top, rim]);
      disc.position.copy(toWorld(h, 0.06));
      disc.castShadow = disc.receiveShadow = true;
      this.group.add(disc);
      const ringMat = new THREE.MeshStandardMaterial({ color: 0xbfae88, roughness: 0.55, emissive: 0x000000 });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(HOLDING_RADIUS, 0.09, 8, 64), ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.copy(toWorld(h, 0.1));
      ring.castShadow = true;
      this.group.add(ring);
      const pole = new THREE.Group();
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.9, 6), new THREE.MeshStandardMaterial({ color: 0x5a3a20, roughness: 0.6 }));
      stick.position.y = 0.95;
      stick.castShadow = true;
      pole.add(stick);
      const bannerMat = new THREE.MeshStandardMaterial({ color: 0xd8ccb0, side: THREE.DoubleSide, roughness: 0.8 });
      const banner = new THREE.Mesh(this.bannerGeo.clone(), bannerMat);
      banner.position.y = 1.55;
      banner.castShadow = true;
      pole.add(banner);
      const castle = new THREE.Mesh(castleGeo, castleMat);
      castle.customDepthMaterial = castleDepth;
      castle.castShadow = true;
      castle.position.copy(toWorld(h, 0.1));
      this.group.add(castle);
      // the owner's flag flies from the keep's finial
      pole.scale.setScalar(0.8);
      pole.position.set(0, CASTLE * 0.47 + CASTLE * 0.41 - 0.1, 0.02);
      castle.add(pole);
      this.holdings.push({ disc, ring, ringMat, banner, bannerMat, pole, castle, glow: 0 });
    }

    // spools: turned wood with the side's wool wound on, standing at each home selvedge
    const endGeo = new THREE.LatheGeometry([
      new THREE.Vector2(0.25, 0), new THREE.Vector2(1.35, 0), new THREE.Vector2(1.42, 0.08), new THREE.Vector2(1.42, 0.26),
      new THREE.Vector2(1.3, 0.34), new THREE.Vector2(0.3, 0.34),
    ], 40);
    const spoolWood = woodTexture(512, 128, '#8a5a30');
    const endMat = new THREE.MeshStandardMaterial({ map: spoolWood, roughness: 0.5, color: 0xd0a070 });
    panel.spools.forEach((sp, side) => {
      // the spool lies on its side so the wound wool, not the end cap, faces the lamp and the player
      const g = new THREE.Group();
      const inner = new THREE.Group();
      const bottom = new THREE.Mesh(endGeo, endMat);
      const topEnd = new THREE.Mesh(endGeo, endMat);
      topEnd.rotation.x = Math.PI;
      topEnd.position.y = 2.55;
      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 2.3, 20), endMat);
      core.position.y = 1.28;
      const wt = woundTexture(SIDE_COLORS[side as Side].wool);
      wt.wrapS = wt.wrapT = THREE.RepeatWrapping;
      wt.repeat.set(2, 3);
      const wound = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 2.05, 40, 1, false), new THREE.MeshPhysicalMaterial({ map: wt, roughness: 0.62, sheen: 0.6, sheenColor: new THREE.Color(0xffffff), color: 0xffffff }));
      wound.position.y = 1.28;
      for (const m of [bottom, topEnd, core, wound]) {
        m.castShadow = m.receiveShadow = true;
        inner.add(m);
      }
      inner.position.y = -1.28;
      const axle = new THREE.Group();
      axle.add(inner);
      axle.rotation.x = Math.PI / 2;
      axle.position.y = 1.42;
      g.add(axle);
      g.position.copy(toWorld(sp, 0));
      g.scale.setScalar(1.15);
      this.group.add(g);
      this.spools.push({ wound, group: g, pulse: 0 });
    });
  }

  /** Flash a spool (when it pays out a column, or is threatened). */
  pulseSpool(side: Side) {
    const s = this.spools[side];
    if (s) s.pulse = 1;
  }

  update(world: World, dt: number, t: number, camera?: THREE.Camera) {
    world.holdings.forEach((h, i) => {
      const v = this.holdings[i];
      if (!v) return;
      const target = new THREE.Color(h.owner === -1 ? 0xbfae88 : SIDE_COLORS[h.owner].silk);
      v.ringMat.color.lerp(target, 1 - Math.exp(-dt * 6));
      v.bannerMat.color.lerp(h.owner === -1 ? new THREE.Color(0xd8ccb0) : new THREE.Color(SIDE_COLORS[h.owner].wool), 1 - Math.exp(-dt * 6));
      const pulse = h.contested ? 0.4 + 0.4 * Math.sin(t * 8) : h.owner !== -1 ? 0.12 : 0;
      v.ringMat.emissive.copy(v.ringMat.color).multiplyScalar(pulse);
      v.ring.scale.setScalar(1 + (h.contested ? Math.sin(t * 8) * 0.03 : 0));
      // flag ripple
      const p = v.banner.geometry.attributes.position as THREE.BufferAttribute;
      const base = this.bannerGeo.attributes.position as THREE.BufferAttribute;
      for (let j = 0; j < p.count; j++) {
        const x = base.getX(j);
        p.setZ(j, Math.sin(x * 5 - t * 4 + i) * 0.08 * x);
      }
      p.needsUpdate = true;
      v.pole.visible = h.owner !== -1 || h.contested;
      if (camera) {
        // face the lens and lean back toward it, as the soldiers do
        const p = v.castle.position;
        const c = camera.position;
        const yaw = Math.atan2(c.x - p.x, c.z - p.z);
        const elev = Math.atan2(c.y - p.y, Math.hypot(c.x - p.x, c.z - p.z));
        v.castle.rotation.set(-(Math.PI / 2 - elev) * 0.9, yaw, 0, 'YXZ');
      }
    });
    this.spools.forEach((s, side) => {
      const frac = Math.max(0, Math.min(1, world.sides[side as Side].thread / world.cap(side as Side)));
      const r = 0.48 + 0.82 * frac;
      s.wound.scale.set(r, 1, r);
      s.wound.rotation.y += dt * (world.armySize(side as Side) > 0 ? 0.2 : 0.02);
      s.pulse = Math.max(0, s.pulse - dt * 2);
      s.group.position.y = s.pulse * 0.3;
      const mat = s.wound.material as THREE.MeshPhysicalMaterial;
      mat.emissive.set(SIDE_TRIM[side as Side]).multiplyScalar(s.pulse * 0.6);
    });
  }

  dispose() {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        const m = o.material;
        (Array.isArray(m) ? m : [m]).forEach((x) => {
          (x as THREE.MeshStandardMaterial).map?.dispose();
          x.dispose();
        });
      }
    });
  }
}
