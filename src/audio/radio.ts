// The cabin's radio-phonograph, all procedural (no audio files):
//
//   folk    – "the folk hour": plucked guitar arpeggios over G–D–Em–C, a walking bass
//             and a slow, sweet fiddle line, through a narrow FM-radio band
//   record  – a crackly piano record: slow rolled seventh chords over vinyl hiss
//   weather – a calm murmur (band-passed noise shaped into syllables, like a far
//             voice on the radio) over a soft pad, after a little chime
//
// Tuning to a new station plays a short burst of static. Notes are scheduled a
// little ahead of the audio clock, so nothing drifts while the tab is busy, and
// everything stops advancing while the AudioContext is suspended (tab hidden).

import type { RadioStation } from '../systems/interior';

/** Seconds scheduled ahead of the audio clock, and how often the scheduler runs. */
const LOOKAHEAD = 0.3;
const TICK_MS = 60;

/** Note names → frequency (A4 = 440 Hz). */
const NOTE: Record<string, number> = {};
['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'].forEach((n, i) => {
  for (let o = 1; o <= 6; o++) NOTE[`${n}${o}`] = 440 * 2 ** ((i - 9) / 12 + (o - 4));
});
const hz = (n: string): number => NOTE[n] ?? 440;

/** Folk hour: G – D – Em – C, a bar each (root, fifth, octave, third…). */
const FOLK_CHORDS: readonly (readonly string[])[] = [
  ['G2', 'D3', 'G3', 'B3', 'D4', 'G4'],
  ['D2', 'A2', 'D3', 'F#3', 'A3', 'D4'],
  ['E2', 'B2', 'E3', 'G3', 'B3', 'E4'],
  ['C2', 'G2', 'C3', 'E3', 'G3', 'C4'],
];
/** Picking pattern over the chord's six strings, eighth notes. */
const PICK = [0, 2, 3, 4, 5, 4, 3, 2];
/** A gentle fiddle tune, one note per beat (null = rest), in G major pentatonic. */
const FIDDLE: readonly (string | null)[] = [
  'B4',
  'D5',
  'E5',
  'D5',
  'A4',
  'B4',
  'A4',
  null,
  'G4',
  'E4',
  'G4',
  'A4',
  'G4',
  null,
  null,
  null,
];
/** Piano record: Cmaj7 – Am7 – Fmaj7 – G7, rolled slowly. */
const PIANO_CHORDS: readonly (readonly string[])[] = [
  ['C3', 'G3', 'B3', 'E4', 'G4'],
  ['A2', 'E3', 'G3', 'C4', 'E4'],
  ['F2', 'C3', 'E3', 'A3', 'C4'],
  ['G2', 'D3', 'F3', 'B3', 'D4'],
];

export class RadioAudio {
  /** Where every voice of the radio plugs in (before the radio band and the volume). */
  private readonly input: AudioNode;
  private readonly out: GainNode;
  private readonly band: BiquadFilterNode;
  private readonly hiss: GainNode;
  private station: RadioStation = 'off';
  private timer = 0;
  /** Next beat to schedule (audio-clock seconds) and its index since tuning in. */
  private next = 0;
  private beat = 0;
  private level = 0;

  constructor(
    private readonly ctx: AudioContext,
    destination: AudioNode = ctx.destination,
  ) {
    // Everything goes through a narrow "radio" band, then the volume.
    const low = ctx.createBiquadFilter();
    low.type = 'highpass';
    low.frequency.value = 180;
    this.band = ctx.createBiquadFilter();
    this.band.type = 'lowpass';
    this.band.frequency.value = 3600;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    low.connect(this.band).connect(this.out).connect(destination);
    this.input = low;
    // A constant faint crackle (the record makes it louder).
    this.hiss = ctx.createGain();
    this.hiss.gain.value = 0;
    const crackle = ctx.createBufferSource();
    crackle.buffer = crackleBuffer(ctx);
    crackle.loop = true;
    crackle.connect(this.hiss).connect(low);
    crackle.start();
  }

  /** How loud the radio is where the player stands: 0 (far, or outside) – 1. */
  setLevel(level: number): void {
    if (Math.abs(level - this.level) < 0.01) return;
    this.level = level;
    this.out.gain.setTargetAtTime(0.5 * level, this.ctx.currentTime, 0.3);
  }

  /** Tunes in (with a burst of static), or switches off. */
  setStation(station: RadioStation): void {
    if (station === this.station) return;
    const ctx = this.ctx;
    this.station = station;
    window.clearInterval(this.timer);
    this.timer = 0;
    const now = ctx.currentTime;
    this.hiss.gain.setTargetAtTime(
      station === 'record' ? 0.5 : station === 'off' ? 0 : 0.12,
      now,
      0.2,
    );
    this.band.frequency.setTargetAtTime(station === 'record' ? 5200 : 3400, now, 0.1);
    if (station === 'off') return;
    this.static(now, 0.45);
    this.next = now + 0.5;
    this.beat = 0;
    if (station === 'weather') this.chime(this.next);
    this.timer = window.setInterval(() => this.schedule(), TICK_MS);
    this.schedule();
  }

  private schedule(): void {
    const until = this.ctx.currentTime + LOOKAHEAD;
    // Out of earshot (well away from the radio): the tune pauses rather than building
    // dozens of silent notes a second; it picks up again as you walk back in.
    if (this.level < 0.005) {
      this.next = Math.max(this.next, until);
      return;
    }
    while (this.next < until) {
      const t = this.next;
      const b = this.beat++;
      switch (this.station) {
        case 'folk':
          this.next += this.folk(t, b);
          break;
        case 'record':
          this.next += this.piano(t, b);
          break;
        case 'weather':
          this.next += this.weather(t, b);
          break;
        case 'off':
          return;
      }
    }
  }

  /** One eighth note of the folk hour (96 bpm). Returns its length. */
  private folk(t: number, b: number): number {
    const eighth = 60 / 96 / 2;
    const bar = Math.floor(b / 8) % FOLK_CHORDS.length;
    const chord = FOLK_CHORDS[bar] ?? [];
    const step = b % 8;
    this.pluck(t, hz(chord[PICK[step] ?? 0] ?? 'G3'), 0.11, 0.9);
    if (step === 0 || step === 4)
      this.tone(t, hz(chord[step === 0 ? 0 : 1] ?? 'G2'), 'sine', 0.13, 0.5, 0.01);
    if (step % 2 === 0) {
      const note = FIDDLE[Math.floor(b / 2) % FIDDLE.length];
      if (note) this.fiddle(t, hz(note), eighth * 2.1);
    }
    return eighth;
  }

  /** One slow rolled chord of the piano record, every four seconds. */
  private piano(t: number, b: number): number {
    const chord = PIANO_CHORDS[b % PIANO_CHORDS.length] ?? [];
    chord.forEach((n, i) => this.tone(t + i * 0.07, hz(n), 'triangle', 0.07, 3.4, 0.005));
    // A quiet melody note on top, now and then.
    if (b % 2 === 1)
      this.tone(t + 2, hz(chord[chord.length - 1] ?? 'E4') * 2, 'sine', 0.05, 1.6, 0.01);
    return 4;
  }

  /** A phrase of the weather report, then a breath. */
  private weather(t: number, b: number): number {
    const words = 5 + (b % 4);
    let at = t;
    for (let i = 0; i < words; i++) {
      const len = 0.12 + ((b * 7 + i * 3) % 5) * 0.035;
      this.syllable(at, len, 380 + ((b + i * 5) % 7) * 70);
      at += len + 0.05;
    }
    if (b % 3 === 0) this.tone(t, hz('D3'), 'sine', 0.03, 4, 1.2); // soft pad under the voice
    return at - t + 0.55;
  }

  private tone(
    t: number,
    freq: number,
    type: OscillatorType,
    peak: number,
    decay: number,
    attack: number,
  ): void {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    osc.connect(g).connect(this.input);
    osc.start(t);
    osc.stop(t + attack + decay + 0.05);
    osc.onended = () => g.disconnect();
  }

  /** A plucked string: a bright attack that mellows as it rings. */
  private pluck(t: number, freq: number, peak: number, decay: number): void {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = freq;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.setValueAtTime(freq * 6, t);
    tone.frequency.exponentialRampToValueAtTime(freq * 1.5, t + decay * 0.6);
    const g = ctx.createGain();
    g.gain.setValueAtTime(peak, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    osc.connect(tone).connect(g).connect(this.input);
    osc.start(t);
    osc.stop(t + decay + 0.05);
    osc.onended = () => {
      tone.disconnect();
      g.disconnect();
    };
  }

  /** A bowed note: soft swell, a little vibrato. */
  private fiddle(t: number, freq: number, length: number): void {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = freq;
    const vib = ctx.createOscillator();
    vib.frequency.value = 5.2;
    const depth = ctx.createGain();
    depth.gain.value = freq * 0.006;
    vib.connect(depth).connect(osc.frequency);
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 2200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.045, t + length * 0.3);
    g.gain.linearRampToValueAtTime(0.03, t + length * 0.8);
    g.gain.linearRampToValueAtTime(0, t + length);
    osc.connect(tone).connect(g).connect(this.input);
    osc.start(t);
    vib.start(t);
    osc.stop(t + length + 0.05);
    vib.stop(t + length + 0.05);
    osc.onended = () => {
      depth.disconnect();
      tone.disconnect();
      g.disconnect();
    };
  }

  /** One murmured syllable: noise through a vowel-ish band, swelling and fading. */
  private syllable(t: number, length: number, formant: number): void {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = noise(ctx);
    const vowel = ctx.createBiquadFilter();
    vowel.type = 'bandpass';
    vowel.frequency.setValueAtTime(formant, t);
    vowel.frequency.linearRampToValueAtTime(formant * 1.3, t + length);
    vowel.Q.value = 6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.5, t + length * 0.3);
    g.gain.linearRampToValueAtTime(0, t + length);
    src.connect(vowel).connect(g).connect(this.input);
    src.start(t, Math.random() * 0.5, length + 0.02);
    src.onended = () => {
      vowel.disconnect();
      g.disconnect();
    };
  }

  /** A two-note chime before the weather. */
  private chime(t: number): void {
    this.tone(t, hz('E5'), 'sine', 0.06, 1.2, 0.005);
    this.tone(t + 0.35, hz('B4'), 'sine', 0.06, 1.6, 0.005);
  }

  /** Static between stations. */
  private static(t: number, length: number): void {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = noise(ctx);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.18, t);
    g.gain.linearRampToValueAtTime(0, t + length);
    src.connect(g).connect(this.input);
    src.start(t, 0, length + 0.02);
    src.onended = () => g.disconnect();
  }
}

/** One second of white noise, shared by every static burst and syllable. */
let noiseCache: AudioBuffer | undefined;
function noise(ctx: AudioContext): AudioBuffer {
  if (noiseCache && noiseCache.sampleRate === ctx.sampleRate) return noiseCache;
  const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  noiseCache = buffer;
  return buffer;
}

/** Vinyl surface noise: a soft hiss with sparse ticks and pops. */
function crackleBuffer(ctx: AudioContext): AudioBuffer {
  const seconds = 4;
  const rate = ctx.sampleRate;
  const buffer = ctx.createBuffer(1, rate * seconds, rate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * 0.02;
  let t = 0;
  while (t < seconds - 0.01) {
    t += 0.05 + Math.random() * 0.4;
    const start = Math.floor(t * rate);
    const amp = 0.08 + Math.random() * 0.25;
    for (let k = 0; k < 40 && start + k < data.length; k++) {
      data[start + k] = (data[start + k] ?? 0) + (Math.random() * 2 - 1) * amp * (1 - k / 40);
    }
  }
  return buffer;
}
