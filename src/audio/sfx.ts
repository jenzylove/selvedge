/**
 * All of Selvedge's sound is made here, in the browser, with Web Audio: plucked strings for
 * threads (Karplus-Strong), shear blades for snips, a thread zipping through cloth for an
 * unravel, a creaking embroidery frame for the pause, and a quiet modal score underneath.
 * Optional recorded files (taunts, or ElevenLabs sound effects) are layered on top when a
 * manifest is present in /voice/manifest.json; the game never needs them.
 */
import type { Kind, Side } from '../sim/constants';

type Bus = { in: GainNode };

const D_DORIAN = [0, 2, 3, 5, 7, 9, 10]; // semitones above D
const D3 = 146.83;
const note = (deg: number, oct = 0) => {
  const o = Math.floor(deg / 7);
  const d = ((deg % 7) + 7) % 7;
  return D3 * Math.pow(2, oct + o + D_DORIAN[d] / 12);
};

class Sfx {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: Bus;
  private music!: Bus;
  private voice!: Bus;
  private musicFilter!: BiquadFilterNode;
  private sfxFilter!: BiquadFilterNode;
  private reverb!: ConvolverNode;
  private noise!: AudioBuffer;
  private plucks = new Map<string, AudioBuffer>();
  private last = new Map<string, number>();
  private files: Record<string, string[]> | null = null;
  private fileCache = new Map<string, Promise<AudioBuffer | null>>();
  /** silenced by the OpenGame page (its mute button, or before Play); separate from the player's own M */
  hostSilent = false;
  muted = typeof localStorage !== 'undefined' && localStorage.getItem('selvedge.mute') === '1';
  private quiet = false;
  // score state
  private scoreOn = false;
  private nextBeat = 0;
  private step = 0;
  private melodyDeg = 4;
  tension = 0; // 0..1, raised while a hold timer runs
  private drone: { stop: () => void } | null = null;
  /** the recorded score (ElevenLabs), looped; the synth drone plays only until it has loaded */
  private bed: { src: AudioBufferSourceNode; g: GainNode; name: string } | null = null;
  private bedWant: 'title' | 'battle' | null = null;

  setHostSilent(on: boolean) {
    this.hostSilent = on;
    if (!this.ctx) return;
    this.master.gain.setTargetAtTime(this.muted || on ? 0 : 0.9, this.ctx.currentTime, 0.05);
    if (on) void this.ctx.suspend();
    else if (!this.muted) void this.ctx.resume();
  }

  /** Must run inside a user gesture the first time. Safe to call again. */
  unlock() {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC() as AudioContext;
      this.build();
      setInterval(() => this.schedule(), 90);
      this.loadManifest();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private build() {
    const c = this.ctx!;
    this.master = c.createGain();
    this.master.gain.value = this.muted || this.hostSilent ? 0 : 0.9;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.2;
    this.master.connect(comp).connect(c.destination);

    this.reverb = c.createConvolver();
    this.reverb.buffer = this.impulse(2.2);
    const wet = c.createGain();
    wet.gain.value = 0.28;
    this.reverb.connect(wet).connect(this.master);

    const bus = (gain: number, filter?: BiquadFilterNode): Bus => {
      const g = c.createGain();
      g.gain.value = gain;
      if (filter) {
        g.connect(filter);
        filter.connect(this.master);
        filter.connect(this.reverb);
      } else {
        g.connect(this.master);
        g.connect(this.reverb);
      }
      return { in: g };
    };
    this.sfxFilter = c.createBiquadFilter();
    this.sfxFilter.type = 'lowpass';
    this.sfxFilter.frequency.value = 18000;
    this.musicFilter = c.createBiquadFilter();
    this.musicFilter.type = 'lowpass';
    this.musicFilter.frequency.value = 5200;
    this.sfx = bus(0.8, this.sfxFilter);
    this.music = bus(0.34, this.musicFilter);
    this.voice = bus(0.95);

    const len = c.sampleRate * 2;
    this.noise = c.createBuffer(1, len, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  private impulse(sec: number) {
    const c = this.ctx!;
    const n = Math.floor(c.sampleRate * sec);
    const b = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      for (let i = 0; i < n; i++) {
        const t = i / n;
        // early wooden-room reflections, then a soft tail
        const early = i < c.sampleRate * 0.06 && Math.random() < 0.004 ? 0.8 : 0;
        d[i] = ((Math.random() * 2 - 1) * Math.pow(1 - t, 3.2) + early) * 0.6;
      }
    }
    return b;
  }

  /** A plucked string of the given pitch, rendered once and cached (Karplus-Strong). */
  private pluckBuf(freq: number, bright: number, sec = 1.8) {
    const key = `${Math.round(freq * 10)}:${bright}`;
    const hit = this.plucks.get(key);
    if (hit) return hit;
    const c = this.ctx!;
    const sr = c.sampleRate;
    const n = Math.floor(sr * sec);
    const b = c.createBuffer(1, n, sr);
    const d = b.getChannelData(0);
    const period = sr / freq;
    const p = Math.max(2, Math.floor(period));
    const frac = period - p;
    const ring = new Float32Array(p + 2);
    for (let i = 0; i < ring.length; i++) ring[i] = Math.random() * 2 - 1;
    // soften the excitation for darker strings
    for (let k = 0; k < 3 - bright; k++) for (let i = 1; i < ring.length; i++) ring[i] = (ring[i] + ring[i - 1]) * 0.5;
    const damp = 0.4985 + bright * 0.0005;
    let idx = 0;
    for (let i = 0; i < n; i++) {
      const a = ring[idx];
      const nxt = (idx + 1) % p;
      const bval = ring[nxt];
      const v = a * (1 - frac * 0.5) + bval * (frac * 0.5);
      d[i] = v;
      ring[idx] = (a + bval) * damp;
      idx = nxt;
    }
    // gentle fade at the end
    const fade = Math.floor(sr * 0.05);
    for (let i = 0; i < fade; i++) d[n - 1 - i] *= i / fade;
    this.plucks.set(key, b);
    return b;
  }

  private ok(name: string, gap: number) {
    if (!this.ctx || this.muted || this.hostSilent || this.quiet) return false;
    const now = this.ctx.currentTime;
    if ((this.last.get(name) ?? -9) + gap > now) return false;
    this.last.set(name, now);
    return true;
  }

  private pluck(freq: number, at: number, gain: number, bright = 1, bus: Bus = this.sfx, pan = 0) {
    const c = this.ctx!;
    const src = c.createBufferSource();
    src.buffer = this.pluckBuf(freq, bright);
    const g = c.createGain();
    g.gain.value = gain;
    const p = c.createStereoPanner();
    p.pan.value = pan;
    src.connect(g).connect(p).connect(bus.in);
    src.start(at);
  }

  private noiseHit(at: number, dur: number, gain: number, type: BiquadFilterType, freq: number, q = 1, freqEnd?: number, bus: Bus = this.sfx) {
    const c = this.ctx!;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, at);
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, at + dur);
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(gain, at + Math.min(0.006, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    src.connect(f).connect(g).connect(bus.in);
    src.start(at, Math.random() * 1.5, dur + 0.05);
    return g;
  }

  private tone(type: OscillatorType, freq: number, at: number, dur: number, gain: number, freqEnd?: number, bus: Bus = this.sfx, attack = 0.005) {
    const c = this.ctx!;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, at);
    if (freqEnd) o.frequency.exponentialRampToValueAtTime(freqEnd, at + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(gain, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g).connect(bus.in);
    o.start(at);
    o.stop(at + dur + 0.05);
  }

  /** A small bell (two inharmonic partials). */
  private bell(freq: number, at: number, gain: number, dur = 1.6) {
    this.tone('sine', freq, at, dur, gain);
    this.tone('sine', freq * 2.76, at, dur * 0.45, gain * 0.35);
    this.tone('sine', freq * 5.4, at, dur * 0.2, gain * 0.15);
  }

  // ------------------------------------------------------------------ game sounds

  snip(kind: Kind, mine: boolean) {
    if (!this.ok('snip', 0.06)) return;
    const t = this.ctx!.currentTime + 0.005;
    const pan = mine ? -0.15 : 0.15;
    // two blades closing: a bright scrape then the bite
    this.noiseHit(t, 0.05, 0.5, 'bandpass', 5200, 2.5, 7800);
    this.noiseHit(t + 0.055, 0.08, 0.85, 'highpass', 3800, 0.8);
    const ring = kind === 'gold' ? 2.2 : kind === 'silk' ? 1.6 : 1.2;
    this.tone('sine', 3150 * ring * 0.5, t + 0.055, 0.35, 0.08);
    this.tone('sine', 4730 * ring * 0.5, t + 0.055, 0.22, 0.05);
    this.pluck(kind === 'wool' ? 220 : kind === 'silk' ? 330 : 440, t + 0.06, 0.35, 2, this.sfx, pan);
    this.file('sfx-snip', 0.45);
  }

  /** A thread pulled out of the cloth: a zip that falls, and the soldiers' stitches popping. */
  unravel(count: number, mine: boolean) {
    if (!this.ok('unravel', 0.12)) return;
    const c = this.ctx!;
    const t = c.currentTime + 0.02;
    const dur = Math.min(1.4, 0.45 + count * 0.04);
    const g = this.noiseHit(t, dur, 0.7, 'bandpass', mine ? 2400 : 3400, 6, mine ? 380 : 700);
    // the stutter of fibre slipping through weave
    const lfo = c.createOscillator();
    lfo.type = 'square';
    lfo.frequency.setValueAtTime(38, t);
    lfo.frequency.linearRampToValueAtTime(16, t + dur);
    const depth = c.createGain();
    depth.gain.value = 0.35;
    lfo.connect(depth).connect(g.gain);
    lfo.start(t);
    lfo.stop(t + dur + 0.05);
    const pops = Math.min(14, Math.max(3, Math.round(count / 2)));
    for (let i = 0; i < pops; i++) {
      const at = t + (i / pops) * dur * 0.9 + Math.random() * 0.02;
      const deg = mine ? 6 - i : 2 + i;
      this.pluck(note(deg, mine ? 0 : 1), at, 0.16, 2, this.sfx, (Math.random() - 0.5) * 0.6);
    }
    if (count >= 10) this.tone('sine', mine ? 70 : 110, t, 0.8, 0.35, mine ? 42 : 60);
    this.file('sfx-unravel', 0.55);
  }

  route(kind: Kind) {
    if (!this.ok('route', 0.08)) return;
    const t = this.ctx!.currentTime + 0.005;
    const base = kind === 'wool' ? 0 : kind === 'silk' ? 2 : 4;
    this.pluck(note(base, 0), t, 0.45, kind === 'wool' ? 0 : 2);
    this.pluck(note(base + 4, 0), t + 0.07, 0.3, 1);
    if (kind === 'gold') this.bell(note(base + 7, 1), t + 0.12, 0.08);
  }

  knot() {
    if (!this.ok('knot', 0.08)) return;
    const t = this.ctx!.currentTime + 0.005;
    this.pluck(note(0, -1), t, 0.5, 0);
    this.pluck(note(0, -1), t + 0.09, 0.45, 0);
    this.noiseHit(t + 0.09, 0.07, 0.3, 'lowpass', 600, 1);
  }

  cross() {
    if (!this.ok('cross', 0.08)) return;
    const t = this.ctx!.currentTime + 0.005;
    this.pluck(note(4, 1), t, 0.35, 2);
    this.pluck(note(6, 1), t + 0.05, 0.3, 2);
  }

  clash(size: number) {
    if (!this.ok('clash', 0.16)) return;
    const t = this.ctx!.currentTime + 0.005;
    const v = Math.min(0.55, 0.18 + size * 0.04);
    this.tone('sine', 120, t, 0.22, v, 48);
    this.noiseHit(t, 0.05, v * 0.6, 'bandpass', 1800, 1.2);
    // a couple of tiny blade clicks
    for (let i = 0; i < 2; i++) this.noiseHit(t + 0.03 + Math.random() * 0.08, 0.025, v * 0.4, 'highpass', 6000, 1);
  }

  holding(owner: Side | -1, mine: boolean) {
    if (!this.ok('holding', 0.3)) return;
    const t = this.ctx!.currentTime + 0.01;
    if (owner === -1) {
      this.bell(note(3, 1), t, 0.1);
      return;
    }
    if (mine) {
      [0, 2, 4, 7].forEach((d, i) => this.bell(note(d, 1), t + i * 0.11, 0.13));
    } else {
      [4, 2, 0].forEach((d, i) => this.tone('sawtooth', note(d, -1), t + i * 0.16, 0.6, 0.06, undefined, this.sfx, 0.04));
      this.bell(note(1, 0), t + 0.1, 0.12, 2.4);
    }
  }

  /** The embroidery frame creaks as you lean over it. */
  creak(opening: boolean) {
    if (!this.ok('creak', 0.12)) return;
    const c = this.ctx!;
    const t = c.currentTime + 0.005;
    const dur = opening ? 0.55 : 0.32;
    const o = c.createOscillator();
    o.type = 'sawtooth';
    const f0 = opening ? 58 : 82;
    o.frequency.setValueAtTime(f0, t);
    // stick-slip: the pitch jitters as wood rubs on wood
    for (let i = 1; i < 14; i++) o.frequency.linearRampToValueAtTime(f0 * (1 + (Math.random() - 0.3) * 0.6) * (1 + i * 0.03), t + (dur * i) / 14);
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = opening ? 820 : 1100;
    bp.Q.value = 7;
    const bp2 = c.createBiquadFilter();
    bp2.type = 'peaking';
    bp2.frequency.value = 2300;
    bp2.gain.value = 8;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.55, t + 0.04);
    g.gain.setValueAtTime(0.5, t + dur * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(bp).connect(bp2).connect(g).connect(this.sfx.in);
    o.start(t);
    o.stop(t + dur + 0.05);
    this.noiseHit(t, 0.03, 0.25, 'bandpass', 1400, 2);
    this.file('sfx-creak', 0.6);
  }

  /** Shears at a root thread: a warning bell that repeats. */
  alarm(mine: boolean) {
    if (!this.ok('alarm', 1.2)) return;
    const t = this.ctx!.currentTime + 0.01;
    for (let i = 0; i < 3; i++) this.bell(note(mine ? 1 : 4, 1), t + i * 0.18, 0.16, 0.7);
  }

  ui() {
    if (!this.ok('ui', 0.04)) return;
    const t = this.ctx!.currentTime;
    this.noiseHit(t, 0.03, 0.25, 'bandpass', 2600, 3);
    this.pluck(note(4, 1), t, 0.12, 2);
  }

  win() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime + 0.05;
    [0, 2, 4, 7, 9, 11, 14].forEach((d, i) => this.pluck(note(d, 0), t + i * 0.1, 0.4, 1));
    [0, 4, 7].forEach((d) => this.bell(note(d, 1), t + 0.75, 0.12, 3));
  }

  lose() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime + 0.05;
    [7, 5, 3, 2, 0].forEach((d, i) => this.pluck(note(d, 0), t + i * 0.18, 0.4, 0));
    this.tone('sawtooth', note(0, -2), t + 0.8, 2.2, 0.08, undefined, this.sfx, 0.3);
  }

  /** Paused: the room goes quiet and muffled while you plan. */
  setPaused(p: boolean) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.musicFilter.frequency.cancelScheduledValues(t);
    this.musicFilter.frequency.setTargetAtTime(p ? 650 : 5200, t, 0.12);
    this.sfxFilter.frequency.setTargetAtTime(p ? 2600 : 18000, t, 0.12);
  }

  /** Mutes game sounds (not the score) for demo battles behind the title. */
  setQuiet(q: boolean) {
    this.quiet = q;
  }

  toggleMute() {
    this.muted = !this.muted;
    try {
      localStorage.setItem('selvedge.mute', this.muted ? '1' : '0');
    } catch {
      /* private mode */
    }
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted || this.hostSilent ? 0 : 0.9, this.ctx.currentTime, 0.05);
    return this.muted;
  }

  // ------------------------------------------------------------------ score

  startScore() {
    this.unlock();
    if (!this.ctx || this.scoreOn) return;
    this.scoreOn = true;
    this.nextBeat = this.ctx.currentTime + 0.3;
    this.startDrone();
    this.playBed();
  }

  /** Which piece of the score plays: the calm title air or the war table march. */
  scene(name: 'title' | 'battle') {
    this.bedWant = name;
    this.playBed();
  }

  private playBed() {
    const want = this.bedWant;
    if (!this.ctx || !this.scoreOn || !want || this.bed?.name === want) return;
    const list = this.files?.[`music-${want}`];
    if (!list?.length) return;
    void this.load(list[0]).then((buf) => {
      if (!buf || !this.ctx || !this.scoreOn || this.bedWant !== want || this.bed?.name === want) return;
      const c = this.ctx;
      const src = c.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, c.currentTime);
      g.gain.exponentialRampToValueAtTime(0.9, c.currentTime + 2.5);
      src.connect(g).connect(this.music.in);
      src.start();
      const old = this.bed;
      if (old) {
        old.g.gain.setTargetAtTime(0.0001, c.currentTime, 0.7);
        setTimeout(() => old.src.stop(), 4000);
      }
      this.bed = { src, g, name: want };
      this.drone?.stop();
      this.drone = null;
    });
  }

  private startDrone() {
    const c = this.ctx!;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.11, c.currentTime + 4);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420;
    lp.Q.value = 0.7;
    const oscs: OscillatorNode[] = [];
    for (const [f, det] of [[D3 / 2, -6], [D3 / 2, 5], [(D3 / 2) * 1.5, 2]] as [number, number][]) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.detune.value = det;
      o.connect(lp);
      o.start();
      oscs.push(o);
    }
    // slow breathing of the drone's filter
    const lfo = c.createOscillator();
    lfo.frequency.value = 0.07;
    const lg = c.createGain();
    lg.gain.value = 160;
    lfo.connect(lg).connect(lp.frequency);
    lfo.start();
    lp.connect(g).connect(this.music.in);
    this.drone = {
      stop: () => {
        const t = c.currentTime;
        g.gain.setTargetAtTime(0.0001, t, 0.6);
        setTimeout(() => [...oscs, lfo].forEach((o) => o.stop()), 3000);
      },
    };
  }

  private schedule() {
    if (!this.ctx || !this.scoreOn) return;
    const c = this.ctx;
    const beat = 0.62 - this.tension * 0.2;
    while (this.nextBeat < c.currentTime + 0.3) {
      const at = this.nextBeat;
      const bar = this.step % 16;
      // a lute-like line wandering over D dorian, resting often
      if (!this.bed && (bar % 2 === 0 || Math.random() < 0.25 + this.tension * 0.4)) {
        if (Math.random() > 0.22) {
          const move = [-2, -1, -1, 1, 1, 2, 0, 3][Math.floor(Math.random() * 8)];
          this.melodyDeg = Math.max(0, Math.min(11, this.melodyDeg + move));
          if (bar === 0) this.melodyDeg = [0, 4, 2, 5][Math.floor(this.step / 16) % 4];
          this.pluck(note(this.melodyDeg, 1), at, 0.22, 1, this.music, (Math.random() - 0.5) * 0.5);
          if (bar === 0 || bar === 8) this.pluck(note(this.melodyDeg - 7, 1), at, 0.16, 0, this.music);
        }
      }
      // a frame drum under rising tension
      if (this.tension > 0.05 && bar % 4 === 0) {
        this.tone('sine', 95, at, 0.25, 0.12 + this.tension * 0.25, 50, this.music);
        this.noiseHit(at, 0.04, 0.08 + this.tension * 0.1, 'bandpass', 900, 1, undefined, this.music);
      }
      this.nextBeat += beat;
      this.step++;
    }
  }

  stopScore() {
    this.scoreOn = false;
    this.drone?.stop();
    this.drone = null;
    if (this.bed && this.ctx) {
      const old = this.bed;
      old.g.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.6);
      setTimeout(() => old.src.stop(), 3000);
    }
    this.bed = null;
  }

  // ------------------------------------------------------------------ optional recordings

  private async loadManifest() {
    try {
      const r = await fetch(`${import.meta.env.BASE_URL}voice/manifest.json`, { cache: 'no-cache' });
      if (r.ok) this.files = await r.json();
    } catch {
      this.files = null;
    }
    // the snip and the unravel must sound on the frame they happen: decode them now, not on first use
    for (const key of Object.keys(this.files ?? {})) if (key.startsWith('sfx-')) this.load(this.files![key][0]);
    this.playBed();
  }

  private load(name: string) {
    let p = this.fileCache.get(name);
    if (!p) {
      p = fetch(`${import.meta.env.BASE_URL}voice/${name}`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject()))
        .then((b) => this.ctx!.decodeAudioData(b))
        .catch(() => null);
      this.fileCache.set(name, p);
    }
    return p;
  }

  hasFile(key: string) {
    return !!this.files?.[key]?.length;
  }

  /** Plays a random recording for the key, if the manifest lists one. Returns whether it will play. */
  file(key: string, gain = 1): boolean {
    if (!this.ctx || this.muted || this.hostSilent || this.quiet) return false;
    const list = this.files?.[key];
    if (!list?.length) return false;
    const name = list[Math.floor(Math.random() * list.length)];
    const p = this.load(name);
    void p.then((buf) => {
      if (!buf || !this.ctx) return;
      const s = this.ctx.createBufferSource();
      s.buffer = buf;
      const g = this.ctx.createGain();
      g.gain.value = gain;
      s.connect(g).connect(key.startsWith('sfx') ? this.sfx.in : this.voice.in);
      s.start();
    });
    return true;
  }
}

export const sfx = new Sfx();
