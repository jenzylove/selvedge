import * as THREE from 'three';
import {
  BloomEffect, BrightnessContrastEffect, EffectComposer, EffectPass, HueSaturationEffect, NoiseEffect, RenderPass,
  SMAAEffect, TiltShiftEffect, ToneMappingEffect, ToneMappingMode, VignetteEffect, BlendFunction,
} from 'postprocessing';
import { GRID_H, GRID_W } from '../sim/constants';
import type { Vec2 } from '../sim/geom';
import { CLOTH_H, CLOTH_W, softDot, woodTexture } from './textures';
import { film } from '../film';

export type Quality = 'high' | 'medium' | 'low';

/** Touch-first or small screens, or ?lite in the address: lighter buffers that every GPU can draw into. */
const LITE = new URLSearchParams(location.search).has('lite') || matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 600;

/** Sim (x, y) on the cloth -> three.js world position on the cloth surface. */
export const toWorld = (p: Vec2, y = 0) => new THREE.Vector3(p.x - GRID_W / 2, y, p.y - GRID_H / 2);
export const fromWorld = (v: THREE.Vector3): Vec2 => ({ x: v.x + GRID_W / 2, y: v.z + GRID_H / 2 });

export class Stage {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  composer: EffectComposer;
  lamp: THREE.SpotLight;
  flame: THREE.PointLight;
  flameSprite: THREE.Sprite;
  quality: Quality = 'high';
  private pauseFx: { bc: BrightnessContrastEffect; hs: HueSaturationEffect };
  private tilt: TiltShiftEffect;
  private bloom: BloomEffect;
  private vignette: VignetteEffect;
  private pauseAmt = 0;
  pausedTarget = 0;
  // camera rig
  target = new THREE.Vector3(0, 0, 0.5);
  zoom = 1; // 1 = whole frame in view, smaller = closer
  private zoomGoal = 1;
  private targetGoal = new THREE.Vector3(0, 0, 0.5);
  private yaw = 0;
  shake = 0;
  intro = 0; // 0..1 camera push-in for the title sequence
  private motes: THREE.Points;
  private raycaster = new THREE.Raycaster();
  private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.1);
  maxAniso: number;
  lite = false;
  /** Tall screens turn the cloth so it runs from bottom (you) to top (them). */
  portrait = false;

  constructor(host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false, depth: true });
    this.renderer.setSize(host.clientWidth, host.clientHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    host.appendChild(this.renderer.domElement);
    this.maxAniso = this.renderer.capabilities.getMaxAnisotropy();

    this.camera = new THREE.PerspectiveCamera(30, host.clientWidth / host.clientHeight, 0.5, 400);
    this.scene.background = new THREE.Color(0x0c0806);
    this.scene.fog = new THREE.Fog(0x0c0806, 90, 190);

    // light: one warm lamp above, a little to the top-left, plus a faint cool fill from the tent
    this.lamp = new THREE.SpotLight(0xffd7a0, 2600, 140, 0.62, 0.75, 1.6);
    this.lamp.position.set(-14, 58, -12);
    this.lamp.target.position.set(2, 0, 2);
    this.lamp.castShadow = true;
    this.lamp.shadow.mapSize.set(2048, 2048);
    this.lamp.shadow.bias = -0.0004;
    this.lamp.shadow.normalBias = 0.02;
    this.lamp.shadow.camera.near = 20;
    this.lamp.shadow.camera.far = 110;
    this.lamp.shadow.radius = 4;
    this.scene.add(this.lamp, this.lamp.target);
    this.scene.add(new THREE.HemisphereLight(0x5a6a88, 0x2a1a10, 0.35));
    const rim = new THREE.DirectionalLight(0x8aa0c8, 0.25);
    rim.position.set(30, 20, 40);
    this.scene.add(rim);

    // the table lamp in the corner: a small flame that flickers
    this.flame = new THREE.PointLight(0xff9a40, 60, 30, 1.8);
    this.flame.position.set(-CLOTH_W / 2 - 6, 5.5, -CLOTH_H / 2 + 1);
    this.scene.add(this.flame);
    const flameMat = new THREE.SpriteMaterial({ map: softDot(64, 'rgba(255,200,120,1)'), color: 0xffc070, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    this.flameSprite = new THREE.Sprite(flameMat);
    this.flameSprite.scale.set(1.6, 2.6, 1);
    this.flameSprite.position.copy(this.flame.position).add(new THREE.Vector3(0, -0.4, 0));
    this.scene.add(this.flameSprite);
    this.buildRoom();

    // dust in the lamp light
    const N = 260;
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 70;
      pos[i * 3 + 1] = Math.random() * 24 + 1;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 44;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.motes = new THREE.Points(g, new THREE.PointsMaterial({
      size: 0.16, map: softDot(32, 'rgba(255,230,190,1)'), transparent: true, opacity: 0.55, depthWrite: false,
      blending: THREE.AdditiveBlending, color: 0xffe2b0,
    }));
    this.scene.add(this.motes);

    // post-processing
    // Phones and some laptops can't render into multisampled half-float buffers: the screen then stays black.
    // Use plain 8-bit buffers without multisampling wherever float colour buffers aren't supported, and on touch devices.
    const ext = this.renderer.extensions;
    const floatOk = this.renderer.capabilities.isWebGL2 && (ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float'));
    this.lite = LITE || !floatOk;
    // 8-bit buffers and SMAA everywhere: half-float plus 4x multisampling cost 11 ms a frame on an Iris Xe at 1080p for no visible gain
    this.composer = new EffectComposer(this.renderer, { frameBufferType: THREE.UnsignedByteType, multisampling: 0 });
    // the shadow map is redrawn every other frame (see render)
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new BloomEffect({ intensity: 0.7, luminanceThreshold: 0.72, luminanceSmoothing: 0.25, mipmapBlur: true, radius: 0.7 });
    this.tilt = new TiltShiftEffect({ offset: 0.0, rotation: 0, focusArea: 0.86, feather: 0.22, kernelSize: 3 });
    this.vignette = new VignetteEffect({ offset: 0.28, darkness: 0.62 });
    const bc = new BrightnessContrastEffect({ brightness: 0, contrast: 0 });
    const hs = new HueSaturationEffect({ saturation: 0, hue: 0 });
    this.pauseFx = { bc, hs };
    const noise = new NoiseEffect({ blendFunction: BlendFunction.OVERLAY, premultiply: false });
    noise.blendMode.opacity.value = 0.06;
    const tone = new ToneMappingEffect({ mode: ToneMappingMode.AGX });
    this.composer.addPass(new EffectPass(this.camera, this.bloom, this.tilt));
    // no BrightnessContrast in the chain: its negative brightness wrapped dark pixels to white on 8-bit buffers (Iris Xe); the pause dim is a multiply layer in the HUD
    this.composer.addPass(new EffectPass(this.camera, tone, hs, this.vignette, noise, new SMAAEffect()));
    this.resize(host);
    window.addEventListener('resize', () => this.resize(host));
  }

  private buildRoom() {
    // table top
    const wood = woodTexture(1024, 256, '#3a2416');
    wood.repeat.set(3, 6);
    const table = new THREE.Mesh(
      new THREE.PlaneGeometry(240, 160),
      new THREE.MeshStandardMaterial({ map: wood, roughness: 0.72, metalness: 0.0, color: 0x8a6a52 }),
    );
    table.rotation.x = -Math.PI / 2;
    table.position.y = -2.2;
    table.receiveShadow = true;
    this.scene.add(table);

    // embroidery frame: four bars with turned pegs
    const frameWood = woodTexture(1024, 128, '#7a4e2a');
    const barMat = new THREE.MeshStandardMaterial({ map: frameWood, roughness: 0.48, metalness: 0.02, color: 0xc9a07a });
    const fw = CLOTH_W + 3.2;
    const fh = CLOTH_H + 3.2;
    const mk = (w: number, d: number, x: number, z: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, 1.4, d), barMat);
      m.position.set(x, -0.55, z);
      m.castShadow = m.receiveShadow = true;
      this.scene.add(m);
    };
    mk(fw + 2.4, 1.6, 0, -fh / 2);
    mk(fw + 2.4, 1.6, 0, fh / 2);
    mk(1.6, fh, -fw / 2, 0);
    mk(1.6, fh, fw / 2, 0);
    const pegMat = new THREE.MeshStandardMaterial({ color: 0x6a4024, roughness: 0.4 });
    const pegGeo = new THREE.LatheGeometry([
      new THREE.Vector2(0.0, 0), new THREE.Vector2(0.55, 0), new THREE.Vector2(0.62, 0.3), new THREE.Vector2(0.4, 0.6),
      new THREE.Vector2(0.48, 1.0), new THREE.Vector2(0.2, 1.3), new THREE.Vector2(0.0, 1.35),
    ], 16);
    for (const [x, z] of [[-fw / 2, -fh / 2], [fw / 2, -fh / 2], [-fw / 2, fh / 2], [fw / 2, fh / 2]]) {
      const p = new THREE.Mesh(pegGeo, pegMat);
      p.position.set(x, 0.15, z);
      p.castShadow = true;
      this.scene.add(p);
    }
    // lacing: thread from the cloth edge to the bars
    const laceMat = new THREE.MeshStandardMaterial({ color: 0xcdb88e, roughness: 0.9 });
    const laceGeo = new THREE.CylinderGeometry(0.05, 0.05, 1, 5);
    laceGeo.rotateZ(Math.PI / 2);
    const laces: THREE.Matrix4[] = [];
    const addLace = (a: THREE.Vector3, b: THREE.Vector3) => {
      const mid = a.clone().add(b).multiplyScalar(0.5);
      const dir = b.clone().sub(a);
      const len = dir.length();
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir.normalize());
      laces.push(new THREE.Matrix4().compose(mid, q, new THREE.Vector3(len, 1, 1)));
    };
    for (let x = -CLOTH_W / 2 + 1; x <= CLOTH_W / 2 - 1; x += 2) {
      addLace(new THREE.Vector3(x, 0, -CLOTH_H / 2), new THREE.Vector3(x + 1, -0.1, -fh / 2 + 0.6));
      addLace(new THREE.Vector3(x, 0, CLOTH_H / 2), new THREE.Vector3(x + 1, -0.1, fh / 2 - 0.6));
    }
    for (let z = -CLOTH_H / 2 + 1; z <= CLOTH_H / 2 - 1; z += 2) {
      addLace(new THREE.Vector3(-CLOTH_W / 2, 0, z), new THREE.Vector3(-fw / 2 + 0.6, -0.1, z + 1));
      addLace(new THREE.Vector3(CLOTH_W / 2, 0, z), new THREE.Vector3(fw / 2 - 0.6, -0.1, z + 1));
    }
    const lace = new THREE.InstancedMesh(laceGeo, laceMat, laces.length);
    laces.forEach((m, i) => lace.setMatrixAt(i, m));
    lace.castShadow = true;
    this.scene.add(lace);

    // brass lamp on the table
    const brass = new THREE.MeshStandardMaterial({ color: 0xb08840, metalness: 0.9, roughness: 0.28 });
    const lampGeo = new THREE.LatheGeometry([
      new THREE.Vector2(0, 0), new THREE.Vector2(2.2, 0), new THREE.Vector2(2.4, 0.3), new THREE.Vector2(0.6, 0.8),
      new THREE.Vector2(0.5, 2.6), new THREE.Vector2(1.9, 3.2), new THREE.Vector2(2.1, 3.9), new THREE.Vector2(0.4, 4.4),
      new THREE.Vector2(0.25, 4.9), new THREE.Vector2(0, 5.0),
    ], 32);
    const lamp = new THREE.Mesh(lampGeo, brass);
    lamp.position.set(this.flame.position.x, -2.2, this.flame.position.z);
    lamp.castShadow = true;
    this.scene.add(lamp);
    // a pair of shears and a needle cushion on the table, for the eye
    const cushion = new THREE.Mesh(new THREE.SphereGeometry(2.2, 24, 12), new THREE.MeshStandardMaterial({ color: 0x6b1f1a, roughness: 0.95 }));
    cushion.scale.y = 0.45;
    cushion.position.set(CLOTH_W / 2 + 6.5, -1.6, CLOTH_H / 2 - 3);
    cushion.castShadow = true;
    this.scene.add(cushion);
    const pinMat = new THREE.MeshStandardMaterial({ color: 0xd8d4cc, metalness: 0.9, roughness: 0.2 });
    for (let i = 0; i < 7; i++) {
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2, 4), pinMat);
      const a = (i / 7) * Math.PI * 2;
      pin.position.set(cushion.position.x + Math.cos(a) * 1, -0.6, cushion.position.z + Math.sin(a) * 1);
      pin.rotation.set(Math.sin(a) * 0.4, 0, -Math.cos(a) * 0.4);
      this.scene.add(pin);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), new THREE.MeshStandardMaterial({ color: [0x2e5f93, 0xd6a93e, 0x9c2b25][i % 3], roughness: 0.3 }));
      head.position.copy(pin.position).add(new THREE.Vector3(-Math.cos(a) * 0.4, 0.95, -Math.sin(a) * 0.4));
      this.scene.add(head);
    }
  }

  /** Pixels drawn are chosen from a budget in device pixels, so a Retina or 4K screen never multiplies the GPU cost. */
  private pixelRatio(w: number, h: number) {
    const budget = 1920 * 1080 * (this.lite ? 0.8 : 1);
    const scale = { high: 1, medium: 0.85, low: 0.7 }[this.quality];
    return Math.min(window.devicePixelRatio, Math.sqrt(budget / Math.max(1, w * h))) * scale;
  }

  resize(host: HTMLElement) {
    const w = host.clientWidth;
    const h = host.clientHeight;
    this.renderer.setPixelRatio(this.pixelRatio(w, h));
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.portrait = w / h < 0.9;
    this.yaw = this.portrait ? -Math.PI / 2 : 0;
    // a tall, narrow screen needs a wider lens, or the camera backs off into the fog
    this.camera.fov = w / h < 1.2 ? 30 + Math.min(24, (1.2 - w / h) * 40) : 30;
    this.camera.updateProjectionMatrix();
  }

  setQuality(q: Quality) {
    this.quality = q;
    this.tilt.blendMode.opacity.value = q === 'low' ? 0 : 1;
    this.lamp.shadow.mapSize.set(q === 'low' ? 1024 : 2048, q === 'low' ? 1024 : 2048);
    this.lamp.shadow.map?.dispose();
    this.lamp.shadow.map = null;
    this.renderer.shadowMap.type = q === 'low' ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    this.resize(this.renderer.domElement.parentElement!);
  }

  // ---------------------------------------------------------------- camera

  setZoom(z: number, toward?: Vec2) {
    const nz = Math.max(0.42, Math.min(1, z));
    if (toward && nz < this.zoomGoal) {
      const w = new THREE.Vector3(toward.x - GRID_W / 2, 0, toward.y - GRID_H / 2);
      const k = 1 - nz / this.zoomGoal;
      this.targetGoal.lerp(w, k * 0.9);
    }
    this.zoomGoal = nz;
    this.clampTarget();
  }

  /** Pan in screen terms: dx to the right, dz down the screen. */
  pan(dx: number, dz: number) {
    if (this.portrait) [dx, dz] = [-dz, dx];
    this.targetGoal.x += dx;
    this.targetGoal.z += dz;
    this.clampTarget();
  }

  private clampTarget() {
    const slackX = (1 - this.zoomGoal) * 30 + 2;
    const slackZ = (1 - this.zoomGoal) * 17 + 2;
    this.targetGoal.x = Math.max(-slackX, Math.min(slackX, this.targetGoal.x));
    this.targetGoal.z = Math.max(-slackZ + 0.5, Math.min(slackZ + 0.5, this.targetGoal.z));
    if (this.zoomGoal >= 0.999) this.targetGoal.set(0, 0, 0.5);
  }

  resetView() {
    this.zoomGoal = 1;
    this.targetGoal.set(0, 0, 0.5);
  }

  private placeCamera(dt: number) {
    const k = 1 - Math.exp(-dt * 7);
    this.zoom += (this.zoomGoal - this.zoom) * k;
    this.target.lerp(this.targetGoal, k);
    // fit the whole frame at zoom 1
    const tilt = THREE.MathUtils.degToRad(24);
    const vfov = THREE.MathUtils.degToRad(this.camera.fov);
    const needH = this.portrait ? CLOTH_W + 4 : CLOTH_H + 7;
    const needW = this.portrait ? CLOTH_H + 2 : CLOTH_W + 7;
    const distH = needH / 2 / Math.tan(vfov / 2);
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * this.camera.aspect);
    const distW = needW / 2 / Math.tan(hfov / 2);
    let dist = Math.max(distH, distW) * 1.02 * this.zoom;
    // keep the fog behind the cloth however far the camera has to stand
    const fog = this.scene.fog as THREE.Fog;
    fog.near = Math.max(90, dist * 1.15);
    fog.far = fog.near + 100;
    // title push-in
    dist *= 1 + (1 - this.intro) * 0.0;
    const introTilt = tilt + (1 - this.intro) * 0.32;
    const yaw = this.yaw + (1 - this.intro) * -0.18;
    const offset = new THREE.Vector3(Math.sin(yaw) * Math.sin(introTilt), Math.cos(introTilt), Math.cos(yaw) * Math.sin(introTilt)).multiplyScalar(dist * (1 - (1 - this.intro) * 0.45));
    const shakeV = new THREE.Vector3((Math.random() - 0.5) * this.shake, 0, (Math.random() - 0.5) * this.shake);
    this.camera.position.copy(this.target).add(offset).add(shakeV);
    this.camera.lookAt(this.target.clone().add(shakeV.multiplyScalar(0.5)));
    this.shake *= Math.exp(-dt * 9);
    if (film.cam) {
      // the trailer's camera, set by its capture script
      const c = film.cam;
      if (c.fov && c.fov !== this.camera.fov) {
        this.camera.fov = c.fov;
        this.camera.updateProjectionMatrix();
      }
      this.camera.position.set(...c.p);
      this.camera.lookAt(...c.t);
    }
  }

  /** Cloth coordinates under a screen point. */
  pick(clientX: number, clientY: number): Vec2 | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(this.plane, hit)) return null;
    return fromWorld(hit);
  }

  /** Screen position (CSS px) of a cloth point. */
  project(p: Vec2, y = 0): { x: number; y: number; visible: boolean } {
    const v = toWorld(p, y).project(this.camera);
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height, visible: v.z < 1 };
  }

  // ---------------------------------------------------------------- frame

  private warming = false;
  /**
   * Compile every shader the scene needs in parallel, without freezing the page, before it is drawn.
   * Drawing first would compile them one by one on the main thread, a stall of seconds on a cold load.
   */
  warmUp(): Promise<void> {
    this.warming = true;
    const done = () => {
      this.warming = false;
    };
    const compile = this.renderer.compileAsync(this.scene, this.camera).catch(() => undefined);
    const cap = new Promise((r) => setTimeout(r, 6000));
    return Promise.race([compile, cap]).then(done);
  }
  get ready() {
    return !this.warming;
  }

  /**
   * The battle field as it stands, seen straight down: the picture that is woven into the tapestry panel.
   * Rendered into the screen canvas and copied out in the same task, then the next frame puts the view back.
   */
  snapshot(w: number, h: number): HTMLCanvasElement | null {
    try {
      const cam = this.camera;
      const prev = { pos: cam.position.clone(), q: cam.quaternion.clone() };
      const canvas = this.renderer.domElement;
      const aspect = canvas.width / canvas.height;
      const vfov = THREE.MathUtils.degToRad(cam.fov);
      const hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);
      const fieldW = GRID_W + 4;
      const fieldH = GRID_H + 2.5;
      const dist = Math.max(fieldH / 2 / Math.tan(vfov / 2), fieldW / 2 / Math.tan(hfov / 2));
      cam.position.set(0, dist, 0.0001);
      cam.lookAt(0, 0, 0);
      cam.updateMatrixWorld();
      const tm = this.renderer.toneMapping;
      this.renderer.toneMapping = THREE.AgXToneMapping;
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.scene, cam);
      this.renderer.toneMapping = tm;
      // the part of the frame the field fills
      const pxPerUnit = canvas.height / (2 * dist * Math.tan(vfov / 2));
      const sw = fieldW * pxPerUnit;
      const sh = fieldH * pxPerUnit;
      const out = document.createElement('canvas');
      out.width = w;
      out.height = h;
      out.getContext('2d')!.drawImage(canvas, (canvas.width - sw) / 2, (canvas.height - sh) / 2, sw, sh, 0, 0, w, h);
      cam.position.copy(prev.pos);
      cam.quaternion.copy(prev.q);
      return out;
    } catch {
      return null;
    }
  }

  render(dt: number, t: number) {
    if (this.warming) return;
    this.placeCamera(dt);
    const flick = 1 + Math.sin(t * 11.3) * 0.04 + Math.sin(t * 17.7) * 0.03 + (Math.random() - 0.5) * 0.04;
    this.flame.intensity = 60 * flick;
    this.lamp.intensity = 2600 * (1 + (flick - 1) * 0.25);
    this.flameSprite.scale.set(1.5 * flick, 2.5 * (2 - flick), 1);
    // motes drift
    const pos = this.motes.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      let y = pos.getY(i) + dt * (0.15 + (i % 5) * 0.04);
      let x = pos.getX(i) + Math.sin(t * 0.3 + i) * dt * 0.2;
      if (y > 26) {
        y = 1;
        x = (Math.random() - 0.5) * 70;
      }
      pos.setXY(i, x, y);
    }
    pos.needsUpdate = true;
    // planning pause: dim and desaturate
    this.pauseAmt += (this.pausedTarget - this.pauseAmt) * (1 - Math.exp(-dt * 8));
    this.pauseFx.hs.saturation = -0.2 * this.pauseAmt;
    this.vignette.darkness = 0.62 + 0.22 * this.pauseAmt;
    if ((this.frameNo = (this.frameNo + 1) % 2) === 0) this.renderer.shadowMap.needsUpdate = true;
    this.composer.render(dt);
  }
  private frameNo = 0;
}
