// Procedural ambience: no audio files needed. Must only start from a user gesture (iOS).
//
//   wind  – looping brown noise through a slowly swept low-pass (softer indoors)
//   campfire – the lakeside firepit: the same kind of crackle, deeper and airier,
//           heard as you walk down to it
//   fire  – woodstove crackle: a low ember rumble plus sparse random pops, its level
//           set every frame from the fire's heat and how close the player is
//   sizzle – a skillet supper: bright hiss with fat spits, while the meal cooks
//   creak – the porch rocking chair: a soft wooden groan at each end of its rock
//   radio – the radio-phonograph's stations (see radio.ts), louder close by
//   rain  – filtered noise, hushed to a roof patter indoors
//   birds – sparse little chirps by day; crickets – a soft pulsing trill on summer evenings

import type { RadioStation } from '../systems/interior';
import { RadioAudio } from './radio';
import { keepAudioAlive } from './unlock';

export interface AmbientMix {
  /** Fire loudness, 0 (cold or far away) – 1 (roaring, right beside it). */
  fire: number;
  /** 0 (outside) – 1 (inside the cabin): wind is muffled indoors. */
  indoors: number;
  /** Skillet sizzle loudness, 0 (quiet) – 1 (fresh in the pan, right beside it). */
  sizzle: number;
  /** The rocking chair's tilt in radians (0 when nobody is sitting in it). */
  rock: number;
  /** What the radio plays, and how loud it is where the player stands (0–1). */
  radio: RadioStation;
  radioLevel: number;
  /** The lakeside campfire's crackle, 0 (cold or far away) – 1 (right beside it). */
  campfire: number;
  /** Rain on leaves and roof, 0–1 (the mixer muffles it into a patter indoors). */
  rain: number;
  /** Wind loudness multiplier (1 = the usual breeze; more in autumn and winter gusts). */
  windScale: number;
  /** Daytime bird song, 0–1. */
  birds: number;
  /** Summer-evening crickets, 0–1. */
  crickets: number;
}

export class AmbientAudio {
  private ctx: AudioContext | undefined;
  /**
   * Every voice plugs in here: a master gain into a soft limiter, so fire, campfire,
   * rain, wind, the radio and a loon all at once never clip the speaker.
   */
  private bus: AudioNode | undefined;
  /** The paddle splash's noise, made once (not on every stroke). */
  private paddleNoise: AudioBuffer | undefined;
  private windGain: GainNode | undefined;
  private windFilter: BiquadFilterNode | undefined;
  private fireGain: GainNode | undefined;
  private campfireGain: GainNode | undefined;
  private sizzleGain: GainNode | undefined;
  private radio: RadioAudio | undefined;
  private rainGain: GainNode | undefined;
  private rainFilter: BiquadFilterNode | undefined;
  private cricketGain: GainNode | undefined;
  private birdLevel = 0;
  private nextChirp = 0;
  private last = {
    fire: 0,
    indoors: 0,
    sizzle: 0,
    rock: 0,
    campfire: 0,
    rain: 0,
    rainIn: 0,
    wind: 1,
    crickets: 0,
  };
  /** Which way the chair was last rocking (+1 back, -1 forward), for the creak. */
  private rockDir = 0;

  /** Call synchronously inside the first user gesture (e.g. the "Enter Cabin" tap). */
  unlock(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;
    void ctx.resume();
    this.bus = createBus(ctx);
    this.startWind(ctx);
    this.startFire(ctx);
    this.startSizzle(ctx);
    this.startRain(ctx);
    this.startCrickets(ctx);
    this.radio = new RadioAudio(ctx, this.bus);
    // iOS leaves the context "interrupted" after a call, Siri or the screen locking, and
    // only a touch may resume it: retry on the next tap or key while it isn't running.
    keepAudioAlive(ctx, window);
  }

  suspend(): void {
    void this.ctx?.suspend();
  }

  resume(): void {
    void this.ctx?.resume();
  }

  /**
   * A skipping stone's little water blip, a touch lower each bounce: the "plip"
   * before the final "plunk".
   */
  plip(skip = 0): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    const f0 = 820 - Math.min(10, skip) * 45;
    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.exponentialRampToValueAtTime(f0 * 0.5, now + 0.09);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.13, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(gain).connect(this.out(ctx));
    osc.start(now);
    osc.stop(now + 0.16);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
  }

  /** An oar dipping and pulling through the water: a soft swish with a low, round splash. */
  paddle(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const length = 0.38;
    if (!this.paddleNoise) {
      const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * length), ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        const t = i / data.length;
        data[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * Math.min(1, t * 1.4)) * (1 - t);
      }
      this.paddleNoise = buffer;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = this.paddleNoise;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.setValueAtTime(900, now);
    band.frequency.linearRampToValueAtTime(420, now + length);
    band.Q.value = 0.9;
    const gain = ctx.createGain();
    gain.gain.value = 0.16;
    noise.connect(band).connect(gain).connect(this.out(ctx));
    noise.start(now);
    noise.onended = () => {
      noise.disconnect();
      band.disconnect();
      gain.disconnect();
    };
    // The round "bloop" of the blade going in.
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.18);
    const thump = ctx.createGain();
    thump.gain.setValueAtTime(0, now);
    thump.gain.linearRampToValueAtTime(0.07, now + 0.015);
    thump.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(thump).connect(this.out(ctx));
    osc.start(now);
    osc.stop(now + 0.25);
    osc.onended = () => {
      osc.disconnect();
      thump.disconnect();
    };
  }

  /** The bloop when a stone runs out of skips (or a thud when it misses the water). */
  plunk(water = true): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(water ? 300 : 210, now);
    osc.frequency.exponentialRampToValueAtTime(water ? 85 : 120, now + 0.24);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(water ? 0.2 : 0.1, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    osc.connect(gain).connect(this.out(ctx));
    osc.start(now);
    osc.stop(now + 0.34);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
  }

  /** A loon's far-off wail across the lake: a slow gliding tremolo, softer when distant. */
  loonCall(level = 1): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const length = 1.5 + Math.random() * 0.4;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    // The classic yodel: up, a little shiver at the top, then back down.
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.linearRampToValueAtTime(920, now + length * 0.35);
    osc.frequency.linearRampToValueAtTime(880, now + length * 0.6);
    osc.frequency.linearRampToValueAtTime(540, now + length);
    const tremble = ctx.createOscillator();
    tremble.frequency.value = 7;
    const depth = ctx.createGain();
    depth.gain.value = 20;
    tremble.connect(depth).connect(osc.frequency);
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1150;
    band.Q.value = 1.1;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.05 * level, now + length * 0.3);
    gain.gain.linearRampToValueAtTime(0.0001, now + length);
    osc.connect(band).connect(gain).connect(this.out(ctx));
    osc.start(now);
    tremble.start(now);
    osc.stop(now + length + 0.05);
    tremble.stop(now + length + 0.05);
    osc.onended = () => {
      osc.disconnect();
      tremble.disconnect();
      depth.disconnect();
      band.disconnect();
      gain.disconnect();
    };
  }

  /** Where voices connect: the limited master bus (the speakers before unlock()). */
  private out(ctx: AudioContext): AudioNode {
    return this.bus ?? ctx.destination;
  }

  /** Eases the mix toward `mix` (cheap: only touches the graph when it changes). */
  setMix(mix: AmbientMix): void {
    const ctx = this.ctx;
    if (!ctx || !this.windGain || !this.fireGain || !this.windFilter) return;
    const now = ctx.currentTime;
    this.radio?.setStation(mix.radio);
    this.radio?.setLevel(mix.radioLevel);
    if (this.sizzleGain && Math.abs(mix.sizzle - this.last.sizzle) > 0.01) {
      this.sizzleGain.gain.setTargetAtTime(0.32 * mix.sizzle, now, 0.25);
      this.last.sizzle = mix.sizzle;
    }
    // A creak each time the chair turns at the end of its rock.
    const delta = mix.rock - this.last.rock;
    this.last.rock = mix.rock;
    if (Math.abs(delta) > 1e-5) {
      const dir = Math.sign(delta);
      if (this.rockDir !== 0 && dir !== this.rockDir && Math.abs(mix.rock) > 0.03) {
        this.creak(ctx, mix.rock > 0 ? 1 : 0.7);
      }
      this.rockDir = dir;
    } else if (mix.rock === 0) {
      this.rockDir = 0;
    }
    if (this.campfireGain && Math.abs(mix.campfire - this.last.campfire) > 0.01) {
      this.campfireGain.gain.setTargetAtTime(0.7 * mix.campfire, now, 0.4);
      this.last.campfire = mix.campfire;
    }
    if (Math.abs(mix.fire - this.last.fire) > 0.01) {
      this.fireGain.gain.setTargetAtTime(0.55 * mix.fire, now, 0.3);
      this.last.fire = mix.fire;
    }
    if (
      Math.abs(mix.indoors - this.last.indoors) > 0.01 ||
      Math.abs(mix.windScale - this.last.wind) > 0.01
    ) {
      this.windGain.gain.setTargetAtTime((0.25 - 0.17 * mix.indoors) * mix.windScale, now, 0.4);
      this.windFilter.frequency.setTargetAtTime(500 - 230 * mix.indoors, now, 0.4);
      this.last.indoors = mix.indoors;
      this.last.wind = mix.windScale;
    }
    if (this.rainGain && this.rainFilter) {
      const rainKey = mix.rain * (1 - 0.5 * mix.indoors);
      if (
        Math.abs(rainKey - this.last.rain) > 0.01 ||
        Math.abs(mix.indoors - this.last.rainIn) > 0.01
      ) {
        // Outdoors: a broad hiss on leaves. Indoors: a duller patter on the roof.
        this.rainGain.gain.setTargetAtTime(0.2 * rainKey, now, 0.6);
        this.rainFilter.frequency.setTargetAtTime(5200 - 3200 * mix.indoors, now, 0.6);
        this.last.rain = rainKey;
        this.last.rainIn = mix.indoors;
      }
    }
    if (this.cricketGain && Math.abs(mix.crickets - this.last.crickets) > 0.01) {
      this.cricketGain.gain.setTargetAtTime(0.012 * mix.crickets, now, 1.5);
      this.last.crickets = mix.crickets;
    }
    this.birdLevel = mix.birds;
    if (this.birdLevel > 0.02 && now >= this.nextChirp) {
      this.chirp(ctx, this.birdLevel);
      this.nextChirp = now + 1.2 + (Math.random() * 4.5) / Math.max(0.3, this.birdLevel);
    }
  }

  /** Looping noise through a low-pass whose cut-off (and level) the mixer sets. */
  private startRain(ctx: AudioContext): void {
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * 0.6;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 5200;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(this.out(ctx));
    source.start();
    this.rainGain = gain;
    this.rainFilter = filter;
  }

  /** A soft trill: a high tone pulsed on and off about fourteen times a second. */
  private startCrickets(ctx: AudioContext): void {
    const tone = ctx.createOscillator();
    tone.frequency.value = 4300;
    const pulse = ctx.createGain();
    pulse.gain.value = 0.5;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 14;
    const depth = ctx.createGain();
    depth.gain.value = 0.5;
    lfo.connect(depth).connect(pulse.gain);
    const level = ctx.createGain();
    level.gain.value = 0;
    tone.connect(pulse).connect(level).connect(this.out(ctx));
    tone.start();
    lfo.start();
    this.cricketGain = level;
  }

  /** One little bird: two or three quick rising notes. */
  private chirp(ctx: AudioContext, level: number): void {
    const now = ctx.currentTime;
    const notes = 2 + Math.floor(Math.random() * 2);
    const base = 2400 + Math.random() * 1800;
    for (let n = 0; n < notes; n++) {
      const start = now + n * 0.13;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(base * (1 + n * 0.08), start);
      osc.frequency.exponentialRampToValueAtTime(base * (1.35 + n * 0.08), start + 0.09);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(0.022 * level, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0005, start + 0.1);
      osc.connect(gain).connect(this.out(ctx));
      osc.start(start);
      osc.stop(start + 0.12);
      osc.onended = () => {
        osc.disconnect();
        gain.disconnect();
      };
    }
  }

  private startWind(ctx: AudioContext): void {
    const seconds = 4;
    const buffer = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    // Brown-ish noise: smoother and softer than white noise.
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      data[i] = last * 3.5;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 500;

    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.gain.linearRampToValueAtTime(0.25, ctx.currentTime + 3);

    // Slow gusts.
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.08;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 250;
    lfo.connect(lfoGain).connect(filter.frequency);

    source.connect(filter).connect(gain).connect(this.out(ctx));
    source.start();
    lfo.start();
    this.windGain = gain;
    this.windFilter = filter;
  }

  /** A looping sizzle: bright, fizzy hiss with little spits of fat. Silent until cooking. */
  private startSizzle(ctx: AudioContext): void {
    const seconds = 3;
    const rate = ctx.sampleRate;
    const buffer = ctx.createBuffer(1, rate * seconds, rate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      // Fizz: noise whose level flutters quickly.
      const flutter = 0.55 + 0.45 * Math.sin(i * 0.0021) * Math.sin(i * 0.00037);
      data[i] = (Math.random() * 2 - 1) * 0.35 * flutter;
    }
    let t = 0;
    while (t < seconds - 0.05) {
      t += 0.01 + Math.random() * 0.09;
      const start = Math.floor(t * rate);
      const length = Math.floor((0.002 + Math.random() * 0.008) * rate);
      const amp = 0.3 + Math.random() * 0.7;
      for (let k = 0; k < length && start + k < data.length; k++) {
        data[start + k] = (data[start + k] ?? 0) + (Math.random() * 2 - 1) * amp * (1 - k / length);
      }
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const tone = ctx.createBiquadFilter();
    tone.type = 'highpass';
    tone.frequency.value = 2600;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    source.connect(tone).connect(gain).connect(this.out(ctx));
    source.start();
    this.sizzleGain = gain;
  }

  /** One soft wooden creak: a slow, wavering groan through a narrow band. */
  private creak(ctx: AudioContext, level: number): void {
    const now = ctx.currentTime;
    const length = 0.32 + Math.random() * 0.12;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    const base = 150 + Math.random() * 60;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.linearRampToValueAtTime(base * 1.35, now + length * 0.6);
    osc.frequency.linearRampToValueAtTime(base * 1.1, now + length);
    // Stick-slip: a fast wobble in pitch makes it sound like wood, not a whistle.
    const wobble = ctx.createOscillator();
    wobble.frequency.value = 38 + Math.random() * 14;
    const depth = ctx.createGain();
    depth.gain.value = base * 0.12;
    wobble.connect(depth).connect(osc.frequency);
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 900;
    band.Q.value = 3;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.07 * level, now + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.0005, now + length);
    osc.connect(band).connect(gain).connect(this.out(ctx));
    osc.start(now);
    wobble.start(now);
    osc.stop(now + length + 0.05);
    wobble.stop(now + length + 0.05);
    // One-shot nodes free themselves once stopped and disconnected.
    osc.onended = () => {
      osc.disconnect();
      wobble.disconnect();
      depth.disconnect();
      band.disconnect();
      gain.disconnect();
    };
  }

  /** The woodstove's crackle, and a deeper, airier one for the campfire by the lake. */
  private startFire(ctx: AudioContext): void {
    this.fireGain = this.crackle(ctx, 1400, 0.5);
    this.campfireGain = this.crackle(ctx, 900, 0.35);
  }

  /** A looping crackle: a warm ember rumble with sparse, uneven pops and snaps. */
  private crackle(ctx: AudioContext, band: number, q: number): GainNode {
    const seconds = 6;
    const rate = ctx.sampleRate;
    const buffer = ctx.createBuffer(1, rate * seconds, rate);
    const data = buffer.getChannelData(0);
    let rumble = 0;
    for (let i = 0; i < data.length; i++) {
      rumble = (rumble + 0.04 * (Math.random() * 2 - 1)) / 1.04;
      data[i] = rumble * 1.6;
    }
    // Pops: short decaying noise bursts at random moments (busier in clusters).
    let t = 0;
    while (t < seconds - 0.1) {
      t += 0.03 + Math.random() * (Math.random() < 0.3 ? 0.05 : 0.35);
      const start = Math.floor(t * rate);
      const length = Math.floor((0.004 + Math.random() * 0.02) * rate);
      const amp = 0.15 + Math.random() * (Math.random() < 0.1 ? 0.85 : 0.35);
      for (let k = 0; k < length && start + k < data.length; k++) {
        const env = Math.exp((-6 * k) / length);
        data[start + k] = (data[start + k] ?? 0) + (Math.random() * 2 - 1) * amp * env;
      }
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const tone = ctx.createBiquadFilter();
    tone.type = 'bandpass';
    tone.frequency.value = band;
    tone.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    source.connect(tone).connect(gain).connect(this.out(ctx));
    source.start();
    return gain;
  }
}

/** Master gain → limiter → speakers. Headroom for every loop and one-shot together. */
function createBus(ctx: AudioContext): AudioNode {
  const master = ctx.createGain();
  master.gain.value = 0.85;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -9;
  limiter.knee.value = 6;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.25;
  master.connect(limiter).connect(ctx.destination);
  return master;
}
