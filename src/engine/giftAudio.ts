/**
 * Shared procedural Web Audio synthesizer with a magical, fantasy sound palette.
 * Pure crystalline tones, warm pads, harp/celesta harmonics, and silky stereo reverb —
 * deliberately avoiding chiptune/retro waveforms.
 *
 * Shared at the App level so unlocking AudioContext on the first tap in Scene 1
 * lets all transitions and Scene 2 reveals play seamlessly on mobile browsers.
 */

// Dreamy D-Lydian / Maj9 frequencies (warm fairy-tale / Studio Ghibli resonance)
const MAGICAL_ARPEGGIO_HZ = [
  293.66, // D4
  369.99, // F#4
  440.0,  // A4
  554.37, // C#5
  659.25, // E5
  880.0,  // A5
  1108.73, // C#6
];

const SHIMMER_NOTES_HZ = [
  587.33, // D5
  659.25, // E5
  739.99, // F#5
  880.0,  // A5
  1108.73, // C#6
  1318.51, // E6
];

const ROSE_CHORD_HZ = [
  293.66, // D4
  440.0,  // A4
  554.37, // C#5
  659.25, // E5
  739.99, // F#5
];

export class GiftAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private muted: boolean;
  private lastPopTime = 0;
  private lastShimmerTime = 0;
  private popChimeStep = 0;

  constructor(muted = false) {
    this.muted = muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(muted ? 0.0001 : 0.9, now, 0.04);
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  /**
   * Call inside any pointer/touch event so mobile Safari & Chrome unlock audio cleanly.
   */
  unlock(): void {
    if (typeof window === 'undefined') return;
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume();
    }
  }

  /**
   * Organic soap bubble pop with a whisper-soft magical fairy bell overtone.
   */
  playPop(radius: number, cause: 'click' | 'collision' | 'overinflate'): void {
    if (this.muted || typeof window === 'undefined') return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    if (ctx.state === 'suspended') void ctx.resume();

    const now = ctx.currentTime;
    if (now - this.lastPopTime < 0.022) return;
    this.lastPopTime = now;

    const sizeNorm = Math.max(0, Math.min(1, (radius - 24) / 135));
    const baseFreq = 560 - sizeNorm * 380 + (Math.random() - 0.5) * 24;
    const duration = 0.042 + sizeNorm * 0.048;
    const baseGain = cause === 'overinflate' ? 0.145 : cause === 'click' ? 0.125 : 0.085;
    const gainLevel = baseGain * (0.85 + sizeNorm * 0.25);

    // 1. Soft organic soap-bubble bloop
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * (2.15 - sizeNorm * 0.3), now + duration);

    oscGain.gain.setValueAtTime(0.0001, now);
    oscGain.gain.linearRampToValueAtTime(gainLevel, now + 0.004);
    oscGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(oscGain);
    oscGain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + duration + 0.015);

    // 2. Delicate filtered air snap
    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1900 - sizeNorm * 900, now);
      filter.Q.setValueAtTime(2.0, now);

      const noiseGain = ctx.createGain();
      const snapDuration = 0.015 + sizeNorm * 0.014;
      noiseGain.gain.setValueAtTime(gainLevel * 0.42, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + snapDuration);

      noise.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(this.masterGain);
      noise.start(now);
      noise.stop(now + snapDuration + 0.01);
    }

    // 3. Whisper-soft enchanted bell chime climbing a dreamy scale
    const chimeHz = SHIMMER_NOTES_HZ[this.popChimeStep % SHIMMER_NOTES_HZ.length];
    this.popChimeStep += 1;
    this.triggerCrystalBell(ctx, now + 0.006, chimeHz, 0.032, 0.72);
  }

  /**
   * Subtle magical transition sound: ethereal wind-chime harp sweep & silky pad swell
   * as Scene 1 dissolves into the Aurora Borealis.
   */
  playTransitionToAurora(): void {
    if (this.muted || typeof window === 'undefined') return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    if (ctx.state === 'suspended') void ctx.resume();

    const now = ctx.currentTime;

    // 1. Airy aurora breath (gentle bandpass-swept pink-ish whisper)
    this.triggerAuroraBreath(ctx, now, 2.4, 0.048);

    // 2. Ascending celestial harp / celesta arpeggio into stereo reverb
    for (let i = 0; i < MAGICAL_ARPEGGIO_HZ.length; i++) {
      const start = now + 0.06 + i * 0.105;
      const amp = 0.042 * (1 - i * 0.06);
      this.triggerCrystalBell(ctx, start, MAGICAL_ARPEGGIO_HZ[i], amp, 1.85);
    }

    // 3. Warm fantasy fifth pad underneath
    this.triggerWarmPadNote(ctx, now + 0.1, 146.83, 0.045, 3.2); // D3
    this.triggerWarmPadNote(ctx, now + 0.25, 220.0, 0.038, 3.1); // A3
  }

  /**
   * Warm enchanted bloom when the 3D rose reveals itself from within the aurora.
   */
  playRoseReveal(): void {
    if (this.muted || typeof window === 'undefined') return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    if (ctx.state === 'suspended') void ctx.resume();

    const now = ctx.currentTime;

    // Lush slow-blooming Maj9 chord pad
    for (let i = 0; i < ROSE_CHORD_HZ.length; i++) {
      const freq = ROSE_CHORD_HZ[i];
      this.triggerWarmPadNote(ctx, now + i * 0.14, freq, 0.032, 4.2);
    }

    // Delicate fairy dust sparkles floating upward
    const sparkleOrder = [587.33, 739.99, 880.0, 1108.73, 1318.51];
    for (let i = 0; i < sparkleOrder.length; i++) {
      this.triggerCrystalBell(ctx, now + 0.35 + i * 0.17, sparkleOrder[i], 0.026, 2.1);
    }
  }

  /**
   * Whisper-quiet crystalline shimmer when gently rotating the 3D rose.
   */
  playRoseShimmer(speedNorm = 0.5): void {
    if (this.muted || typeof window === 'undefined') return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    if (ctx.state === 'suspended') void ctx.resume();

    const now = ctx.currentTime;
    if (now - this.lastShimmerTime < 0.34) return;
    this.lastShimmerTime = now;

    const idx = Math.floor(Math.random() * SHIMMER_NOTES_HZ.length);
    const freq = SHIMMER_NOTES_HZ[idx];
    const amp = 0.015 + Math.min(1, Math.max(0, speedNorm)) * 0.014;
    this.triggerCrystalBell(ctx, now, freq, amp, 1.35);
  }

  /**
   * Playful, delicate fairy-chime flutter when gently touching one of the bees on the rose.
   */
  playBeeFlutter(): void {
    if (this.muted || typeof window === 'undefined') return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    if (ctx.state === 'suspended') void ctx.resume();

    const now = ctx.currentTime;
    // Two tiny ascending crystalline fairy notes + a whisper-soft airy lift
    const baseIdx = Math.floor(Math.random() * (SHIMMER_NOTES_HZ.length - 1));
    const f1 = SHIMMER_NOTES_HZ[baseIdx];
    const f2 = SHIMMER_NOTES_HZ[baseIdx + 1];
    this.triggerCrystalBell(ctx, now, f1, 0.026, 0.85);
    this.triggerCrystalBell(ctx, now + 0.065, f2, 0.022, 1.05);
    this.triggerAuroraBreath(ctx, now, 0.24, 0.018);
  }

  dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
      this.masterGain = null;
      this.reverbNode = null;
      this.noiseBuffer = null;
    }
  }

  private triggerCrystalBell(
    ctx: AudioContext,
    startTime: number,
    freq: number,
    amplitude: number,
    decaySec: number
  ): void {
    if (!this.masterGain) return;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(5400, freq * 4.5), startTime);
    filter.frequency.exponentialRampToValueAtTime(Math.max(900, freq * 1.4), startTime + decaySec);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(amplitude, startTime + 0.014);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + decaySec);

    // Pure fundamental sine
    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, startTime);

    // Soft octave + slight celesta shimmer harmonic
    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2.002, startTime);
    const osc2Gain = ctx.createGain();
    osc2Gain.gain.setValueAtTime(0.24, startTime);
    osc2Gain.gain.exponentialRampToValueAtTime(0.001, startTime + decaySec * 0.45);

    osc1.connect(filter);
    osc2.connect(osc2Gain);
    osc2Gain.connect(filter);
    filter.connect(env);

    // Route to both dry master and lush stereo reverb
    env.connect(this.masterGain);
    if (this.reverbNode) {
      env.connect(this.reverbNode);
    }

    osc1.start(startTime);
    osc2.start(startTime);
    osc1.stop(startTime + decaySec + 0.05);
    osc2.stop(startTime + decaySec + 0.05);
  }

  private triggerWarmPadNote(
    ctx: AudioContext,
    startTime: number,
    freq: number,
    amplitude: number,
    durationSec: number
  ): void {
    if (!this.masterGain) return;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(650, startTime);
    filter.frequency.linearRampToValueAtTime(1450, startTime + durationSec * 0.42);
    filter.frequency.exponentialRampToValueAtTime(420, startTime + durationSec);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(amplitude, startTime + durationSec * 0.34);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

    // Gently detuned pure sines + soft triangle for warm orchestral string/choir shimmer
    const oscA = ctx.createOscillator();
    oscA.type = 'sine';
    oscA.frequency.setValueAtTime(freq * 0.997, startTime);

    const oscB = ctx.createOscillator();
    oscB.type = 'triangle';
    oscB.frequency.setValueAtTime(freq * 1.003, startTime);
    const oscBGain = ctx.createGain();
    oscBGain.gain.setValueAtTime(0.35, startTime);

    oscA.connect(filter);
    oscB.connect(oscBGain);
    oscBGain.connect(filter);
    filter.connect(env);

    env.connect(this.masterGain);
    if (this.reverbNode) {
      env.connect(this.reverbNode);
    }

    oscA.start(startTime);
    oscB.start(startTime);
    oscA.stop(startTime + durationSec + 0.08);
    oscB.stop(startTime + durationSec + 0.08);
  }

  private triggerAuroraBreath(
    ctx: AudioContext,
    startTime: number,
    durationSec: number,
    amplitude: number
  ): void {
    if (!this.masterGain || !this.noiseBuffer) return;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(3.2, startTime);
    filter.frequency.setValueAtTime(380, startTime);
    filter.frequency.exponentialRampToValueAtTime(1650, startTime + durationSec * 0.55);
    filter.frequency.exponentialRampToValueAtTime(520, startTime + durationSec);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(amplitude, startTime + durationSec * 0.35);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

    src.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);
    if (this.reverbNode) {
      env.connect(this.reverbNode);
    }

    src.start(startTime);
    src.stop(startTime + durationSec + 0.05);
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.setValueAtTime(this.muted ? 0.0001 : 0.9, ctx.currentTime);
      master.connect(ctx.destination);
      this.masterGain = master;

      // Silky algorithmic stereo reverb tail for ethereal fantasy space
      const convolver = ctx.createConvolver();
      convolver.buffer = this.createReverbImpulse(ctx, 2.35, 2.8);
      const wet = ctx.createGain();
      wet.gain.setValueAtTime(0.46, ctx.currentTime);
      convolver.connect(wet);
      wet.connect(master);
      this.reverbNode = convolver;

      this.noiseBuffer = this.createNoiseBuffer(ctx);
      return ctx;
    } catch {
      return null;
    }
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 0.5);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private createReverbImpulse(ctx: AudioContext, seconds: number, decay: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const env = Math.pow(1 - t, decay);
        // Gentle low-pass smoothing inside the impulse so reverb stays velvety, never harsh
        const white = (Math.random() * 2 - 1) * env;
        lp = lp * 0.55 + white * 0.45;
        data[i] = lp;
      }
    }
    return impulse;
  }
}
