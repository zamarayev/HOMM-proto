// @ts-check
// Лёгкий синтезатор звуковых эффектов на Web Audio API (без внешних аудиофайлов).

const STORAGE_KEY = 'homm_proto_sfx';

class SoundFX {
  constructor() {
    /** @type {AudioContext | null} */
    this.ctx = null;
    this.enabled = true;
    try {
      const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
      if (saved === '0') this.enabled = false;
    } catch {
      // Игнорируем ограничения localStorage в приватном режиме
    }
  }

  /** @returns {boolean} */
  toggle() {
    this.enabled = !this.enabled;
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, this.enabled ? '1' : '0');
    } catch {
      // Игнорируем
    }
    if (this.enabled) this.play('click');
    return this.enabled;
  }

  /** @returns {AudioContext | null} */
  ensureContext() {
    if (!this.enabled || typeof window === 'undefined') return null;
    const Ctor = window.AudioContext || /** @type {any} */ (window).webkitAudioContext;
    if (!Ctor) return null;
    if (!this.ctx) {
      try {
        this.ctx = new Ctor();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  /**
   * Воспроизводит короткий тон.
   * @param {AudioContext} ctx
   * @param {{ freq: number, endFreq?: number, dur: number, type?: OscillatorType, gain?: number, delay?: number }} p
   */
  tone(ctx, p) {
    const t0 = ctx.currentTime + (p.delay ?? 0);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = p.type ?? 'triangle';
    osc.frequency.setValueAtTime(p.freq, t0);
    if (p.endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, p.endFreq), t0 + p.dur);

    const vol = p.gain ?? 0.08;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + p.dur);

    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + p.dur + 0.02);
  }

  /** @param {'click'|'step'|'pickup'|'capture'|'build'|'recruit'|'hit'|'shoot'|'victory'|'defeat'} name */
  play(name) {
    const ctx = this.ensureContext();
    if (!ctx) return;

    switch (name) {
      case 'click':
        this.tone(ctx, { freq: 520, endFreq: 380, dur: 0.05, type: 'sine', gain: 0.05 });
        break;
      case 'step':
        this.tone(ctx, { freq: 135, endFreq: 75, dur: 0.06, type: 'triangle', gain: 0.045 });
        break;
      case 'pickup':
        this.tone(ctx, { freq: 660, dur: 0.08, type: 'sine', gain: 0.07 });
        this.tone(ctx, { freq: 990, dur: 0.13, type: 'sine', gain: 0.07, delay: 0.06 });
        break;
      case 'capture':
        this.tone(ctx, { freq: 392, dur: 0.11, type: 'triangle', gain: 0.08 });
        this.tone(ctx, { freq: 494, dur: 0.11, type: 'triangle', gain: 0.08, delay: 0.08 });
        this.tone(ctx, { freq: 587, dur: 0.2, type: 'triangle', gain: 0.09, delay: 0.16 });
        break;
      case 'build':
        this.tone(ctx, { freq: 180, endFreq: 110, dur: 0.09, type: 'square', gain: 0.05 });
        this.tone(ctx, { freq: 240, endFreq: 140, dur: 0.09, type: 'square', gain: 0.05, delay: 0.09 });
        this.tone(ctx, { freq: 523, dur: 0.18, type: 'triangle', gain: 0.07, delay: 0.18 });
        break;
      case 'recruit':
        this.tone(ctx, { freq: 330, dur: 0.1, type: 'sawtooth', gain: 0.045 });
        this.tone(ctx, { freq: 440, dur: 0.18, type: 'triangle', gain: 0.07, delay: 0.09 });
        break;
      case 'hit':
        this.tone(ctx, { freq: 190, endFreq: 65, dur: 0.11, type: 'sawtooth', gain: 0.08 });
        break;
      case 'shoot':
        this.tone(ctx, { freq: 720, endFreq: 260, dur: 0.09, type: 'triangle', gain: 0.06 });
        break;
      case 'victory':
        this.tone(ctx, { freq: 440, dur: 0.12, type: 'triangle', gain: 0.08 });
        this.tone(ctx, { freq: 554, dur: 0.12, type: 'triangle', gain: 0.08, delay: 0.11 });
        this.tone(ctx, { freq: 659, dur: 0.14, type: 'triangle', gain: 0.08, delay: 0.22 });
        this.tone(ctx, { freq: 880, dur: 0.32, type: 'triangle', gain: 0.09, delay: 0.34 });
        break;
      case 'defeat':
        this.tone(ctx, { freq: 311, dur: 0.18, type: 'triangle', gain: 0.07 });
        this.tone(ctx, { freq: 277, dur: 0.18, type: 'triangle', gain: 0.07, delay: 0.16 });
        this.tone(ctx, { freq: 220, dur: 0.34, type: 'triangle', gain: 0.08, delay: 0.32 });
        break;
    }
  }
}

export const sfx = new SoundFX();
