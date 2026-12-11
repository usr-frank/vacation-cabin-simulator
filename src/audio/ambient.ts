// Procedural ambience: no audio files needed. Must only start from a user gesture (iOS).
//
//   wind  – looping brown noise through a slowly swept low-pass (softer indoors)
//   fire  – woodstove crackle: a low ember rumble plus sparse random pops, its level
//           set every frame from the fire's heat and how close the player is

export interface AmbientMix {
  /** Fire loudness, 0 (cold or far away) – 1 (roaring, right beside it). */
  fire: number;
  /** 0 (outside) – 1 (inside the cabin): wind is muffled indoors. */
  indoors: number;
}

export class AmbientAudio {
  private ctx: AudioContext | undefined;
  private windGain: GainNode | undefined;
  private windFilter: BiquadFilterNode | undefined;
  private fireGain: GainNode | undefined;
  private last: AmbientMix = { fire: 0, indoors: 0 };

  /** Call synchronously inside the first user gesture (e.g. the "Enter Cabin" tap). */
  unlock(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;
    void ctx.resume();
    this.startWind(ctx);
    this.startFire(ctx);
  }

  suspend(): void {
    void this.ctx?.suspend();
  }

  resume(): void {
    void this.ctx?.resume();
  }

  /** Eases the mix toward `mix` (cheap: only touches the graph when it changes). */
  setMix(mix: AmbientMix): void {
    const ctx = this.ctx;
    if (!ctx || !this.windGain || !this.fireGain || !this.windFilter) return;
    const now = ctx.currentTime;
    if (Math.abs(mix.fire - this.last.fire) > 0.01) {
      this.fireGain.gain.setTargetAtTime(0.55 * mix.fire, now, 0.3);
      this.last.fire = mix.fire;
    }
    if (Math.abs(mix.indoors - this.last.indoors) > 0.01) {
      this.windGain.gain.setTargetAtTime(0.25 - 0.17 * mix.indoors, now, 0.4);
      this.windFilter.frequency.setTargetAtTime(500 - 230 * mix.indoors, now, 0.4);
      this.last.indoors = mix.indoors;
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

    source.connect(filter).connect(gain).connect(ctx.destination);
    source.start();
    lfo.start();
    this.windGain = gain;
    this.windFilter = filter;
  }

  /** A looping crackle: a warm ember rumble with sparse, uneven pops and snaps. */
  private startFire(ctx: AudioContext): void {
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
    tone.frequency.value = 1400;
    tone.Q.value = 0.5;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    source.connect(tone).connect(gain).connect(ctx.destination);
    source.start();
    this.fireGain = gain;
  }
}
