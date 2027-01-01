import {
  CombatEvent,
  ElementId,
  GameSettings,
  Pickup,
  RenderSnapshot,
  WeaponId,
} from '../types';

export type BgmMode = 'none' | 'title' | 'combat' | 'boss' | 'eclipse';

/** Filter settings of the music bus: wide open, and behind a menu. */
const OPEN_HZ = 18000;
const MENU_HZ = 620;
const MENU_LEVEL = 0.5;
/** Arena pixels between two footfalls. */
const STRIDE = 62;
/** -10 dB. */
const DUCK_LEVEL = 0.316;

/** Every act bends the same bass line to another mode and wears another timbre. */
const ACT_TONES: Record<1 | 2 | 3, { shift: number; bend: Record<number, number>; wave: OscillatorType; open: number }> = {
  1: { shift: 1, bend: {}, wave: 'sawtooth', open: 1 }, // D Phrygian, forge grit
  2: { shift: 2 ** (-2 / 12), bend: { 77.78: 82.41 }, wave: 'square', open: 0.72 }, // C Dorian, hollow ice
  3: { shift: 2 ** (1 / 12), bend: { 98: 103.83, 87.31: 92.5 }, wave: 'sawtooth', open: 1.35 }, // E flat, raised and harsh
};

type AudioContextCtor = new () => AudioContext;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export class CombatAudioSynth {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  /** Music passes through these two: big moments duck the first, menus muffle both. */
  private duckGain: GainNode | null = null;
  private bgmFilter: BiquadFilterNode | null = null;
  private muffled = false;
  private act: 1 | 2 | 3 = 1;
  private weapon: WeaponId = 'katana';
  private lastStep: { x: number; y: number; walked: number } | null = null;

  private masterVolume = 0.78;
  private sfxVolume = 0.85;
  private bgmVolume = 0.48;
  private muted = false;

  // BGM sequencer state
  private bgmMode: BgmMode = 'none';
  private bgmTimer: ReturnType<typeof setInterval> | null = null;
  private bgmStep = 0;
  private nextStepTime = 0;

  // Event cooldown throttling (ms timestamps) to keep multi-hit cleaves punchy & clean
  private lastPlayed = new Map<string, number>();

  constructor(initialSettings?: Partial<GameSettings>) {
    if (initialSettings) {
      this.applySettings(initialSettings);
    }
  }

  private getAudioCtor(): AudioContextCtor | null {
    if (typeof window === 'undefined') return null;
    const w = window as unknown as {
      AudioContext?: AudioContextCtor;
      webkitAudioContext?: AudioContextCtor;
    };
    return w.AudioContext ?? w.webkitAudioContext ?? null;
  }

  /**
   * Call on first user pointer/key gesture to unlock Web Audio cleanly.
   * Safe no-op in headless/non-WebAudio environments.
   */
  public unlock(): void {
    try {
      if (!this.ctx) {
        const Ctor = this.getAudioCtor();
        if (!Ctor) return;
        const ctx = new Ctor();
        this.ctx = ctx;

        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.value = -14;
        compressor.knee.value = 18;
        compressor.ratio.value = 6;
        compressor.attack.value = 0.003;
        compressor.release.value = 0.16;

        this.masterGain = ctx.createGain();
        this.sfxGain = ctx.createGain();
        this.bgmGain = ctx.createGain();

        this.sfxGain.connect(compressor);
        this.duckGain = ctx.createGain();
        this.bgmFilter = ctx.createBiquadFilter();
        this.bgmFilter.type = 'lowpass';
        this.bgmFilter.frequency.value = OPEN_HZ;
        this.bgmGain.connect(this.bgmFilter);
        this.bgmFilter.connect(this.duckGain);
        this.duckGain.connect(compressor);
        compressor.connect(this.masterGain);
        this.masterGain.connect(ctx.destination);

        this.noiseBuffer = this.createNoiseBuffer(ctx, 1.5);
        this.updateGainNodes();
      }

      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {
          // Ignore autoplay restriction rejections safely
        });
      }

      if (this.bgmMode !== 'none' && !this.bgmTimer) {
        this.startBgmScheduler();
      }
    } catch {
      // Fail silently if Web Audio is unavailable or blocked
    }
  }

  public applySettings(settings: Partial<GameSettings>): void {
    if (typeof settings.masterVolume === 'number') {
      this.masterVolume = clamp(settings.masterVolume, 0, 1);
    }
    if (typeof settings.sfxVolume === 'number') {
      this.sfxVolume = clamp(settings.sfxVolume, 0, 1);
    }
    if (typeof settings.bgmVolume === 'number') {
      this.bgmVolume = clamp(settings.bgmVolume, 0, 1);
    }
    if (typeof settings.muted === 'boolean') {
      this.muted = settings.muted;
    }
    this.updateGainNodes();
  }

  private updateGainNodes(): void {
    if (!this.ctx || !this.masterGain || !this.sfxGain || !this.bgmGain) return;
    const now = this.ctx.currentTime;
    const master = this.muted ? 0 : this.masterVolume;
    this.masterGain.gain.setTargetAtTime(master, now, 0.02);
    this.sfxGain.gain.setTargetAtTime(this.sfxVolume, now, 0.02);
    this.bgmGain.gain.setTargetAtTime(this.bgmVolume * 0.45, now, 0.04);
  }

  /** Pulls the music down by 10 dB and dulls it for a moment, so a parry rings through. */
  public duck(hold = 0.16): void {
    if (!this.ctx || !this.duckGain || !this.bgmFilter) return;
    const now = this.ctx.currentTime;
    const level = this.muffled ? MENU_LEVEL : 1;
    const g = this.duckGain.gain;
    g.cancelScheduledValues(now);
    g.setTargetAtTime(DUCK_LEVEL * level, now, 0.008);
    g.setTargetAtTime(level, now + hold, 0.16);
    const f = this.bgmFilter.frequency;
    f.cancelScheduledValues(now);
    f.setTargetAtTime(520, now, 0.008);
    f.setTargetAtTime(this.muffled ? MENU_HZ : OPEN_HZ, now + hold, 0.09);
  }

  /** Softens the music behind menus. */
  private setMuffled(on: boolean): void {
    if (on === this.muffled || !this.ctx || !this.duckGain || !this.bgmFilter) return;
    this.muffled = on;
    const now = this.ctx.currentTime;
    for (const [p, v] of [[this.duckGain.gain, on ? MENU_LEVEL : 1], [this.bgmFilter.frequency, on ? MENU_HZ : OPEN_HZ]] as const) {
      p.cancelScheduledValues(now);
      p.setTargetAtTime(v, now, 0.14);
    }
  }

  /** Silence while the page is in the background. */
  public setBackground(hidden: boolean): void {
    if (!this.ctx) return;
    void (hidden ? this.ctx.suspend() : this.ctx.resume()).catch(() => undefined);
  }

  private createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private canPlay(key: string, minIntervalMs: number): boolean {
    if (!this.ctx || this.muted || this.masterVolume <= 0.001 || this.sfxVolume <= 0.001) {
      return false;
    }
    if (this.ctx.state === 'suspended') {
      return false;
    }
    const now = performance.now();
    const prev = this.lastPlayed.get(key) ?? 0;
    if (now - prev < minIntervalMs) return false;
    this.lastPlayed.set(key, now);
    return true;
  }

  private spawnNoise(
    startTime: number,
    duration: number,
    filterType: BiquadFilterType,
    freqStart: number,
    freqEnd: number,
    q: number,
    gainPeak: number,
    target: AudioNode,
  ): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(Math.max(30, freqStart), startTime);
    filter.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), startTime + duration);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, startTime);
    g.gain.linearRampToValueAtTime(gainPeak, startTime + Math.min(0.012, duration * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    src.connect(filter);
    filter.connect(g);
    g.connect(target);

    src.start(startTime);
    src.stop(startTime + duration + 0.02);
  }

  /** One oscillator with a percussive envelope: the building block of most sounds below. */
  private tone(
    at: number,
    dur: number,
    type: OscillatorType,
    from: number,
    to: number,
    peak: number,
    o: { attack?: number; filter?: [BiquadFilterType, number, number]; out?: AudioNode | null } = {},
  ): void {
    const out = o.out ?? this.sfxGain;
    if (!this.ctx || !out) return;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(peak, at + Math.min(o.attack ?? 0.004, dur * 0.5));
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    let last: AudioNode = osc;
    if (o.filter) {
      const f = this.ctx.createBiquadFilter();
      f.type = o.filter[0];
      f.frequency.value = o.filter[1];
      f.Q.value = o.filter[2];
      last.connect(f);
      last = f;
    }
    last.connect(g);
    g.connect(out);
    osc.start(at);
    osc.stop(at + dur + 0.03);
  }

  /** Each weapon has its own voice; the combo climbs one, then two semitones. */
  public playSlash(comboStep: number, weaponId: WeaponId, dashStrike = false): void {
    if (!this.canPlay('slash', 35) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const out = this.sfxGain;
    const step = Math.min(2, comboStep);
    // A little drift keeps rapid cuts from wearing on the ear
    const drift = 1 + (Math.random() * 2 - 1) * (weaponId === 'daggers' ? 0.06 : 0.02);
    const k = 2 ** ([0, 1, 3][step] / 12) * drift;
    const last = step === 2 || dashStrike;

    if (weaponId === 'daggers') {
      // Two short cuts, one for each hand
      for (const [i, p] of [1, 1.14].entries()) {
        const t = now + i * 0.042;
        this.spawnNoise(t, 0.075, 'bandpass', 4600 * k * p, 1700 * k, 2.8, last ? 0.34 : 0.25, out);
        this.tone(t, 0.07, 'triangle', 1850 * k * p, 1150 * k, 0.07);
      }
    } else if (weaponId === 'scythe') {
      // A slow body of air with iron behind it
      this.spawnNoise(now, 0.3, 'bandpass', 300 * k, 980 * k, 1.5, last ? 0.55 : 0.42, out);
      this.spawnNoise(now + 0.05, 0.24, 'lowpass', 760 * k, 190, 0.9, 0.3, out);
      this.tone(now, 0.26, 'triangle', 250 * k, 128 * k, 0.17, { attack: 0.03 });
    } else {
      // Thin air, then the steel singing in uneven overtones
      this.spawnNoise(now, 0.14, 'bandpass', 2700 * k, 820 * k, 2.6, last ? 0.4 : 0.29, out);
      for (const [f, peak, dur] of [[1480, 0.07, 0.26], [2217, 0.045, 0.2], [3340, 0.024, 0.15]] as const) {
        this.tone(now + 0.012, dur, 'sine', f * k * 1.02, f * k, peak);
      }
    }
    // Finishers carry a wide low tail
    if (last) {
      this.tone(now, weaponId === 'scythe' ? 0.42 : 0.28, 'sine', weaponId === 'scythe' ? 118 : 150, 42, weaponId === 'daggers' ? 0.2 : 0.34);
      this.spawnNoise(now + 0.03, 0.3, 'lowpass', 420, 90, 0.8, 0.2, out);
    }
    if (dashStrike) this.spawnNoise(now, 0.2, 'highpass', 1400, 5200, 0.9, 0.2, out);
  }

  public playHit(isCrit: boolean, element?: ElementId): void {
    if (!this.canPlay(isCrit ? 'crit' : 'hit', isCrit ? 28 : 34) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const out = this.sfxGain;
    const drift = 0.95 + Math.random() * 0.1;
    const weapon = this.weapon;

    // Body: how heavy the weapon lands
    const body = weapon === 'scythe' ? 0.76 : weapon === 'daggers' ? 1.35 : 1;
    this.tone(now, (isCrit ? 0.15 : 0.1) / Math.sqrt(body), 'sine', (isCrit ? 195 : 145) * body * drift, 42, (isCrit ? 0.5 : 0.32) / Math.sqrt(body), { attack: 0.002 });
    this.spawnNoise(now, isCrit ? 0.11 : 0.07, 'bandpass', (isCrit ? 2400 : 1500) * body * drift, 420, 1.8, isCrit ? 0.36 : 0.22, out);

    // Edge: what it is made of
    if (weapon === 'katana') this.tone(now, 0.13, 'triangle', 1960 * drift, 1860 * drift, 0.05);
    else if (weapon === 'daggers') this.spawnNoise(now + 0.028, 0.045, 'highpass', 4200 * drift, 3000, 1.2, 0.14, out);
    else {
      for (const f of [212, 331]) this.tone(now, 0.24, 'triangle', f * drift, f * 0.94, 0.11);
    }

    if (isCrit) {
      const freqs = element === 'frost' ? [1320, 1980] : element === 'volt' ? [1180, 1760] : [980, 1480];
      for (const f of freqs) this.tone(now, 0.18, 'sawtooth', f, f * 1.12, 0.14, { attack: 0.002, filter: ['bandpass', f * 1.2, 3] });
    }
  }

  /** A body thrown against stone. */
  public playWallSlam(): void {
    if (!this.canPlay('wall_slam', 70) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    this.tone(now, 0.4, 'sine', 96, 30, 0.6);
    this.spawnNoise(now, 0.34, 'lowpass', 520, 80, 0.8, 0.5, this.sfxGain);
    this.spawnNoise(now + 0.07, 0.2, 'bandpass', 900, 380, 1.2, 0.14, this.sfxGain);
  }

  /** A cursed lid lifting: a cluster that never settles. */
  public playChestOpen(): void {
    if (!this.canPlay('chest_open', 200) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    this.spawnNoise(now, 0.5, 'bandpass', 240, 720, 3, 0.26, this.sfxGain);
    [146.83, 207.65, 311.13, 440, 622.25].forEach((f, i) => {
      this.tone(now + i * 0.06, 1.25 - i * 0.1, i % 2 ? 'sine' : 'triangle', f * 0.97, f, 0.13, { attack: 0.14 });
    });
  }

  /** A blow stopped dead by a raised shield. */
  public playGuard(): void {
    if (!this.canPlay('guard', 60) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    this.spawnNoise(now, 0.06, 'bandpass', 1900, 900, 1.6, 0.34, this.sfxGain);
    this.tone(now, 0.13, 'sine', 170, 70, 0.34);
    for (const [f, peak] of [[392, 0.2], [587, 0.14], [935, 0.08]] as const) this.tone(now, 0.3, 'triangle', f * 1.02, f, peak);
  }

  public playBulletCut(): void {
    if (!this.canPlay('bullet_cut', 40) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const drift = 0.95 + Math.random() * 0.1;
    this.spawnNoise(now, 0.04, 'highpass', 6000, 4400, 1, 0.24, this.sfxGain);
    this.tone(now, 0.11, 'sine', 3100 * drift, 3900 * drift, 0.1, { attack: 0.002 });
  }

  public playObjective(won: boolean): void {
    if (!this.canPlay('objective', 300) || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = won ? [587.33, 880, 1174.66] : [311.13, 233.08];
    notes.forEach((f, i) => {
      this.tone(now + i * 0.085, 0.6, 'sine', f, f, 0.17);
      this.tone(now + i * 0.085, 0.3, 'triangle', f * 2, f * 2, 0.05);
    });
  }

  /** A shield bursting like thick glass. */
  public playShieldBreak(): void {
    if (!this.canPlay('shield_break', 80) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    this.tone(now, 0.22, 'sine', 210, 52, 0.45);
    this.spawnNoise(now, 0.05, 'highpass', 2600, 5200, 1, 0.46, this.sfxGain);
    for (let i = 0; i < 7; i++) {
      const t = now + 0.012 + i * 0.024 + Math.random() * 0.012;
      this.tone(t, 0.16, 'sine', 2300 + Math.random() * 2600, 2100, 0.1 - i * 0.009, { attack: 0.001 });
    }
  }

  /** One blow of a Bloodmoon art; the last one lands hardest. */
  public playUltStrike(weaponId: WeaponId, final: boolean): void {
    if (!this.canPlay('ult_strike', 50) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    if (final) {
      this.tone(now, 0.6, 'sine', weaponId === 'scythe' ? 120 : 165, 28, 0.62);
      this.spawnNoise(now, 0.34, 'bandpass', 2600, 300, 1.2, 0.5, this.sfxGain);
      for (const f of [196, 293.66, 466.16]) this.tone(now, 0.8, 'triangle', f * 1.01, f, 0.13);
    } else if (weaponId === 'daggers') {
      this.spawnNoise(now, 0.07, 'bandpass', 5200, 2100, 2.4, 0.24, this.sfxGain);
    } else {
      this.spawnNoise(now, 0.1, 'bandpass', 3600, 1100, 2.6, 0.34, this.sfxGain);
      this.tone(now, 0.24, 'sine', 2100 + Math.random() * 240, 1980, 0.11);
    }
  }

  /** Leather on wet stone; quiet enough to be felt rather than heard. */
  public playFootstep(): void {
    if (!this.canPlay('footstep', 140) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const drift = 0.85 + Math.random() * 0.3;
    this.spawnNoise(now, 0.055, 'lowpass', 560 * drift, 170, 0.8, 0.075, this.sfxGain);
    this.spawnNoise(now + 0.012, 0.03, 'bandpass', 2400 * drift, 1500, 1.4, 0.018, this.sfxGain);
  }

  /** Cards sliding onto the table, one after the other. */
  public playCardDeal(count = 3): void {
    if (!this.canPlay('card_deal', 200) || !this.ctx || !this.sfxGain) return;
    for (let i = 0; i < count; i++) {
      const t = this.ctx.currentTime + 0.05 + i * 0.09;
      this.spawnNoise(t, 0.07, 'bandpass', 2000 + i * 260, 4200, 1.1, 0.11, this.sfxGain);
      this.tone(t + 0.05, 0.05, 'sine', 190, 110, 0.1);
    }
  }

  public playCardFlip(): void {
    if (!this.canPlay('card_flip', 70) || !this.ctx || !this.sfxGain) return;
    this.spawnNoise(this.ctx.currentTime, 0.045, 'bandpass', 3200, 5200, 1.2, 0.08, this.sfxGain);
  }

  /**
   * Iconic Sekiro-style resonant metallic PARRY CLANG!
   */
  public playParry(): void {
    if (!this.canPlay('parry', 45) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;

    // Sharp steel strike noise transient
    this.spawnNoise(now, 0.09, 'highpass', 3200, 1400, 1.4, 0.45, this.sfxGain);

    // Resonant inharmonic katana steel partials
    const partials: Array<[number, number, number, OscillatorType]> = [
      [1120, 0.34, 0.46, 'triangle'],
      [1765, 0.28, 0.42, 'sine'],
      [2580, 0.22, 0.36, 'triangle'],
      [3690, 0.16, 0.28, 'sine'],
    ];

    for (const [freq, amp, dur, type] of partials) {
      const osc = this.ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(freq * 1.03, now);
      osc.frequency.exponentialRampToValueAtTime(freq, now + 0.04);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(amp, now + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + dur + 0.03);
    }

    // Punchy low steel body knock
    const knock = this.ctx.createOscillator();
    knock.type = 'sine';
    knock.frequency.setValueAtTime(240, now);
    knock.frequency.exponentialRampToValueAtTime(68, now + 0.12);
    const kg = this.ctx.createGain();
    kg.gain.setValueAtTime(0.36, now);
    kg.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
    knock.connect(kg);
    kg.connect(this.sfxGain);
    knock.start(now);
    knock.stop(now + 0.14);
  }

  /**
   * Deep sub-bass drop + glacial time-warp shimmer on Perfect Dodge bullet-time!
   */
  public playPerfectDodge(): void {
    if (!this.canPlay('perfect_dodge', 120) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;

    // Deep sub-bass drop
    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(125, now);
    sub.frequency.exponentialRampToValueAtTime(34, now + 0.42);

    const subG = this.ctx.createGain();
    subG.gain.setValueAtTime(0.0001, now);
    subG.gain.linearRampToValueAtTime(0.55, now + 0.015);
    subG.gain.exponentialRampToValueAtTime(0.0001, now + 0.48);

    sub.connect(subG);
    subG.connect(this.sfxGain);
    sub.start(now);
    sub.stop(now + 0.5);

    // Time-dilation glacial harmonic swell
    const shimmer = this.ctx.createOscillator();
    shimmer.type = 'triangle';
    shimmer.frequency.setValueAtTime(880, now);
    shimmer.frequency.exponentialRampToValueAtTime(440, now + 0.34);

    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(0.0001, now);
    sg.gain.linearRampToValueAtTime(0.18, now + 0.04);
    sg.gain.exponentialRampToValueAtTime(0.0001, now + 0.36);

    shimmer.connect(sg);
    sg.connect(this.sfxGain);
    shimmer.start(now);
    shimmer.stop(now + 0.38);
  }

  public playDash(): void {
    if (!this.canPlay('dash', 55) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    this.spawnNoise(now, 0.14, 'bandpass', 1400, 340, 1.5, 0.28, this.sfxGain);
  }

  public playBurrowDive(): void {
    if (!this.canPlay('burrow_dive', 80) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    this.spawnNoise(now, 0.22, 'lowpass', 720, 150, 1.2, 0.38, this.sfxGain);

    const dive = this.ctx.createOscillator();
    dive.type = 'sawtooth';
    dive.frequency.setValueAtTime(140, now);
    dive.frequency.exponentialRampToValueAtTime(45, now + 0.2);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    dive.connect(g);
    g.connect(this.sfxGain);
    dive.start(now);
    dive.stop(now + 0.24);
  }

  /**
   * Volcanic rumble + basalt rock crack on Burrow Eruption!
   */
  public playBurrowErupt(): void {
    if (!this.canPlay('burrow_erupt', 80) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;

    // Seismic volcanic sub boom
    const boom = this.ctx.createOscillator();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(155, now);
    boom.frequency.exponentialRampToValueAtTime(32, now + 0.42);
    const bg = this.ctx.createGain();
    bg.gain.setValueAtTime(0.62, now);
    bg.gain.exponentialRampToValueAtTime(0.0001, now + 0.46);
    boom.connect(bg);
    bg.connect(this.sfxGain);
    boom.start(now);
    boom.stop(now + 0.48);

    // Basalt fracture crack + volcanic debris
    this.spawnNoise(now, 0.14, 'bandpass', 1800, 480, 1.2, 0.48, this.sfxGain);
    this.spawnNoise(now + 0.02, 0.36, 'lowpass', 620, 110, 1.0, 0.42, this.sfxGain);
  }

  public playLightning(): void {
    if (!this.canPlay('lightning', 45) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;

    // High-voltage crackle bursts
    this.spawnNoise(now, 0.06, 'bandpass', 4200, 1600, 3.2, 0.36, this.sfxGain);
    this.spawnNoise(now + 0.045, 0.09, 'bandpass', 3400, 900, 2.5, 0.28, this.sfxGain);

    const zap = this.ctx.createOscillator();
    zap.type = 'sawtooth';
    zap.frequency.setValueAtTime(920, now);
    zap.frequency.exponentialRampToValueAtTime(190, now + 0.12);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
    zap.connect(g);
    g.connect(this.sfxGain);
    zap.start(now);
    zap.stop(now + 0.14);
  }

  public playFrostShatter(): void {
    if (!this.canPlay('frost_shatter', 60) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    this.spawnNoise(now, 0.14, 'highpass', 3600, 2200, 1.6, 0.32, this.sfxGain);

    const notes = [1567.98, 2093.0, 2637.02, 3135.96];
    notes.forEach((f, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const t = now + idx * 0.018;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.14, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.26);
    });
  }

  public playExplosion(): void {
    if (!this.canPlay('explosion', 55) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(115, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + 0.35);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.5, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);
    sub.connect(g);
    g.connect(this.sfxGain);
    sub.start(now);
    sub.stop(now + 0.4);

    this.spawnNoise(now, 0.34, 'lowpass', 950, 140, 0.9, 0.44, this.sfxGain);
  }

  /**
   * Bloodmoon Ultimate choir-synth burst + steel gong crash!
   */
  public playUltimate(): void {
    if (!this.canPlay('ultimate', 200) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;

    // 1. Dark Bloodmoon D-minor choir-synth chord swell (D3, A3, F4, D5)
    const choirNotes = [146.83, 220.0, 349.23, 587.33];
    for (const freq of choirNotes) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      osc.detune.value = (Math.random() - 0.5) * 14;

      const formant = this.ctx.createBiquadFilter();
      formant.type = 'bandpass';
      formant.frequency.setValueAtTime(freq * 1.4, now);
      formant.frequency.exponentialRampToValueAtTime(freq * 3.1, now + 0.38);
      formant.Q.value = 2.4;

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.16, now + 0.06);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.82);

      osc.connect(formant);
      formant.connect(g);
      g.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.86);
    }

    // 2. Massive blade flash + bass drop
    this.spawnNoise(now, 0.28, 'bandpass', 2600, 400, 1.5, 0.45, this.sfxGain);
    const drop = this.ctx.createOscillator();
    drop.type = 'sine';
    drop.frequency.setValueAtTime(160, now);
    drop.frequency.exponentialRampToValueAtTime(34, now + 0.6);
    const dg = this.ctx.createGain();
    dg.gain.setValueAtTime(0.58, now);
    dg.gain.exponentialRampToValueAtTime(0.0001, now + 0.65);
    drop.connect(dg);
    dg.connect(this.sfxGain);
    drop.start(now);
    drop.stop(now + 0.68);
  }

  /**
   * Deep menacing dark-fantasy Boss War Horn!
   */
  public playBossHorn(): void {
    if (!this.canPlay('boss_horn', 300) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const freqs = [73.42, 73.85, 110.0, 146.83]; // Detuned D2 brass cluster
    for (const f of freqs) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f * 0.96, now);
      osc.frequency.linearRampToValueAtTime(f, now + 0.18);
      osc.frequency.linearRampToValueAtTime(f * 0.94, now + 1.05);

      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(240, now);
      lp.frequency.linearRampToValueAtTime(880, now + 0.25);
      lp.frequency.exponentialRampToValueAtTime(210, now + 1.1);
      lp.Q.value = 3.2;

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.18, now + 0.12);
      g.gain.setValueAtTime(0.16, now + 0.65);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 1.15);

      osc.connect(lp);
      lp.connect(g);
      g.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 1.18);
    }
  }

  public playEnemyDie(isBoss: boolean): void {
    if (!this.canPlay(isBoss ? 'boss_die' : 'enemy_die', isBoss ? 200 : 40) || !this.ctx || !this.sfxGain) {
      return;
    }
    const now = this.ctx.currentTime;
    if (isBoss) {
      this.playExplosion();
      this.playBossHorn();
      return;
    }

    const pop = this.ctx.createOscillator();
    pop.type = 'triangle';
    pop.frequency.setValueAtTime(260, now);
    pop.frequency.exponentialRampToValueAtTime(64, now + 0.14);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    pop.connect(g);
    g.connect(this.sfxGain);
    pop.start(now);
    pop.stop(now + 0.18);

    this.spawnNoise(now, 0.12, 'bandpass', 1200, 360, 1.4, 0.18, this.sfxGain);
  }

  public playPlayerHit(blockedByShield: boolean): void {
    if (!this.canPlay('player_hit', 80) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    if (blockedByShield) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(840, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.18);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.28, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.22);
      return;
    }

    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(130, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.22);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.42, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.25);
    this.spawnNoise(now, 0.15, 'lowpass', 600, 140, 1.2, 0.3, this.sfxGain);
  }

  public playPickup(kind: Pickup['kind']): void {
    if (!this.canPlay(`pickup_${kind}`, 35) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const notes =
      kind === 'gold'
        ? [1046.5, 1396.91]
        : kind === 'heal'
          ? [523.25, 659.25, 783.99]
          : [440, 659.25];
    notes.forEach((f, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const t = now + idx * 0.045;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.16, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.18);
    });
  }

  public playRoomClear(): void {
    if (!this.canPlay('room_clear', 300) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    // Stone doors rumbling open
    this.spawnNoise(now, 0.48, 'lowpass', 360, 120, 1.2, 0.3, this.sfxGain);
    // Ascending dark-gold fifth arpeggio
    const chord = [293.66, 440.0, 587.33, 880.0];
    chord.forEach((f, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const t = now + idx * 0.07;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.18, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.58);
    });
  }

  public playDoorEnter(): void {
    if (!this.canPlay('door_enter', 200) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    this.spawnNoise(now, 0.3, 'bandpass', 420, 1100, 2.0, 0.25, this.sfxGain);
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(440, now + 0.25);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  public playBoonPick(isDuo = false, isChaos = false): void {
    if (!this.canPlay('boon_pick', 120) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const notes = isDuo
      ? [392, 587.33, 783.99, 1174.66]
      : isChaos
        ? [293.66, 311.13, 440, 622.25]
        : [349.23, 523.25, 698.46];
    notes.forEach((f, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const t = now + idx * 0.055;
      const osc = this.ctx.createOscillator();
      osc.type = isChaos ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(f, t);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.16, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.42);
    });
  }

  public playUiClick(): void {
    if (!this.canPlay('ui_click', 35) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(720, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.045);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  /**
   * Soft, non-harsh micro-tick for button/card hover feedback.
   */
  public playUiHover(): void {
    if (!this.canPlay('ui_hover', 45) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.028);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.045, now + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);

    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.038);
  }

  /**
   * Crisp ascending emerald chime for Room 1 onboarding checklist completions.
   */
  public playChecklistTick(): void {
    if (!this.canPlay('checklist_tick', 60) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const notes = [880.0, 1318.51]; // A5 -> E6 clean fifth
    notes.forEach((f, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const t = now + idx * 0.052;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(idx === 1 ? 0.14 : 0.11, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);

      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.22);
    });
  }

  /**
   * Throttled, subtle low-frequency lub-dub heartbeat pulse for critical HP <= 28%.
   */
  public playLowHpPulse(): void {
    if (!this.canPlay('low_hp_pulse', 920) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const beats: Array<[number, number, number, number, number]> = [
      // [offsetSec, startFreq, endFreq, gainPeak, duration]
      [0, 66, 40, 0.17, 0.14],
      [0.19, 58, 36, 0.115, 0.12],
    ];
    for (const [offset, fStart, fEnd, peak, dur] of beats) {
      const t = now + offset;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(fStart, t);
      osc.frequency.exponentialRampToValueAtTime(fEnd, t + dur);

      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 140;

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(peak, t + 0.018);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

      osc.connect(lp);
      lp.connect(g);
      g.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    }
  }

  public playVictory(): void {
    if (!this.canPlay('victory', 500) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const fanfare = [293.66, 369.99, 440.0, 587.33, 739.99, 880.0];
    fanfare.forEach((f, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const t = now + idx * 0.095;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.2, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.72);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.75);
    });
  }

  public playGameOver(): void {
    if (!this.canPlay('game_over', 500) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const notes = [293.66, 261.63, 220.0, 146.83];
    notes.forEach((f, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const t = now + idx * 0.19;
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, t);
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 520;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.18, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
      osc.connect(lp);
      lp.connect(g);
      g.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.58);
    });
  }

  public handleEvents(events: CombatEvent[]): void {
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      switch (ev.type) {
        case 'slash':
          this.weapon = ev.weaponId;
          this.playSlash(ev.comboStep, ev.weaponId, ev.dashStrike);
          break;
        case 'hit':
          this.playHit(false, ev.element);
          break;
        case 'crit':
          this.playHit(true, ev.element);
          break;
        case 'parry':
          this.playParry();
          this.duck();
          break;
        case 'guard':
          this.playGuard();
          break;
        case 'blink':
          this.playDash();
          break;
        case 'revive':
          this.playUltimate();
          break;
        case 'perfect_dodge':
          this.playPerfectDodge();
          this.duck();
          break;
        case 'dash':
          this.playDash();
          break;
        case 'burrow_dive':
          this.playBurrowDive();
          break;
        case 'burrow_erupt':
          this.playBurrowErupt();
          break;
        case 'ultimate':
          this.playUltimate();
          break;
        case 'lightning_arc':
          this.playLightning();
          break;
        case 'explosion':
          this.playExplosion();
          break;
        case 'frost_shatter':
          this.playFrostShatter();
          break;
        case 'enemy_die':
          this.playEnemyDie(ev.isBoss);
          break;
        case 'wall_slam':
          this.playWallSlam();
          break;
        case 'bullet_cut':
          this.playBulletCut();
          break;
        case 'chest_open':
          this.playChestOpen();
          break;
        case 'objective':
          this.playObjective(ev.won);
          break;
        case 'shield_break':
          this.playShieldBreak();
          break;
        case 'ult_strike':
          this.playUltStrike(ev.weaponId, ev.final);
          break;
        case 'player_hit':
          this.playPlayerHit(ev.blockedByShield);
          break;
        case 'room_clear':
          this.playRoomClear();
          break;
        case 'door_enter':
          this.playDoorEnter();
          break;
        case 'boon_pick':
          this.playBoonPick(Boolean(ev.isDuo), Boolean(ev.isChaos));
          break;
        case 'shop_buy':
          this.playPickup('gold');
          break;
        case 'boss_phase':
          this.playBossHorn();
          break;
        case 'pickup':
          this.playPickup(ev.kind);
          break;
        case 'victory':
          this.playVictory();
          break;
        case 'game_over':
          this.playGameOver();
          break;
      }
    }
  }

  public setBgmMode(mode: BgmMode): void {
    if (this.bgmMode === mode) return;
    this.bgmMode = mode;
    if (mode === 'none') {
      this.stopBgm();
      return;
    }
    if (this.ctx && !this.bgmTimer) {
      this.startBgmScheduler();
    }
  }

  public startBgm(mode: Exclude<BgmMode, 'none'> = 'combat'): void {
    this.setBgmMode(mode);
  }

  public stopBgm(): void {
    if (this.bgmTimer !== null) {
      clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
    this.bgmMode = 'none';
  }

  /** A step for every stride the hero really takes. */
  private walk(s: RenderSnapshot): void {
    const p = s.player;
    const from = this.lastStep;
    const moved = from ? Math.hypot(p.x - from.x, p.y - from.y) : 0;
    const quiet = s.phase !== 'playing' || p.dashTimer > 0 || p.burrowState !== 'none' || !p.alive || moved > 60;
    let walked = quiet || !from ? 0 : from.walked + moved;
    if (walked > STRIDE) {
      walked -= STRIDE;
      this.playFootstep();
    }
    this.lastStep = { x: p.x, y: p.y, walked };
  }

  public syncBgmWithSnapshot(snapshot: RenderSnapshot): void {
    this.act = snapshot.act;
    this.setMuffled(snapshot.phase === 'paused' || snapshot.phase === 'draft' || snapshot.phase === 'shop');
    this.walk(snapshot);
    if (snapshot.phase === 'title') {
      this.setBgmMode('title');
    } else if (snapshot.phase === 'victory' || snapshot.phase === 'game_over') {
      this.setBgmMode('none');
    } else if (snapshot.phase === 'playing') {
      if (snapshot.eclipseIntensity > 0.2) {
        this.setBgmMode('eclipse');
      } else if (snapshot.bosses.some((b) => b.alive)) {
        this.setBgmMode('boss');
      } else {
        this.setBgmMode('combat');
      }

      if (
        snapshot.player.alive &&
        snapshot.player.maxHp > 0 &&
        snapshot.player.hp / snapshot.player.maxHp <= 0.28
      ) {
        this.playLowHpPulse();
      }
    }
  }

  private startBgmScheduler(): void {
    if (!this.ctx || this.bgmTimer !== null) return;
    this.nextStepTime = this.ctx.currentTime + 0.06;
    this.bgmTimer = setInterval(() => this.tickBgmScheduler(), 50);
  }

  private tickBgmScheduler(): void {
    if (!this.ctx || !this.bgmGain || this.bgmMode === 'none') return;
    if (this.ctx.state !== 'running') {
      this.nextStepTime = this.ctx.currentTime + 0.06;
      return;
    }

    const bpm =
      this.bgmMode === 'eclipse'
        ? 142
        : this.bgmMode === 'boss'
          ? 134
          : this.bgmMode === 'combat'
            ? 124
            : 92;
    const sixteenth = 60 / bpm / 4;

    while (this.nextStepTime < this.ctx.currentTime + 0.14) {
      this.scheduleBgmStep(this.bgmStep, this.nextStepTime, sixteenth);
      this.nextStepTime += sixteenth;
      this.bgmStep = (this.bgmStep + 1) % 32;
    }
  }

  private scheduleBgmStep(step: number, time: number, stepDur: number): void {
    if (!this.ctx || !this.bgmGain || this.muted || this.bgmVolume <= 0.001) return;

    const mode = this.bgmMode;
    // D Phrygian dark-action bassline (D2, D2, Eb2, D2, F2, D2, A1, Bb1)
    const bassPattern = [
      73.42, 0, 73.42, 73.42, 77.78, 0, 73.42, 0,
      87.31, 0, 73.42, 73.42, 55.0, 0, 58.27, 65.41,
      73.42, 0, 73.42, 73.42, 77.78, 0, 87.31, 0,
      98.0, 0, 87.31, 77.78, 73.42, 0, 55.0, 0,
    ];

    // 1. Industrial Kick Drum on beats (combat / boss / eclipse)
    if (mode !== 'title') {
      const isKick =
        step % 4 === 0 || (mode !== 'combat' && (step === 14 || step === 30));
      if (isKick) {
        const kick = this.ctx.createOscillator();
        kick.type = 'sine';
        kick.frequency.setValueAtTime(122, time);
        kick.frequency.exponentialRampToValueAtTime(38, time + 0.11);
        const kg = this.ctx.createGain();
        kg.gain.setValueAtTime(mode === 'eclipse' ? 0.56 : 0.45, time);
        kg.gain.exponentialRampToValueAtTime(0.0001, time + 0.14);
        kick.connect(kg);
        kg.connect(this.bgmGain);
        kick.start(time);
        kick.stop(time + 0.15);
      }

      // Metallic hi-hat / snare pulse on offbeats
      if (step % 2 === 1) {
        this.spawnNoise(
          time,
          0.032,
          'highpass',
          6200,
          4200,
          1.2,
          step % 4 === 2 ? 0.11 : 0.06,
          this.bgmGain,
        );
      }
      if (step % 8 === 4) {
        this.spawnNoise(time, 0.09, 'bandpass', 1800, 700, 1.1, 0.16, this.bgmGain);
      }
    }

    // 2. Driving Synthwave Sawtooth Bass Ostinato
    const act = ACT_TONES[mode === 'title' ? 1 : this.act];
    const bassFreq = (act.bend[bassPattern[step]] ?? bassPattern[step]) * act.shift;
    if (bassFreq > 0 && (mode !== 'title' || step % 4 === 0)) {
      const osc = this.ctx.createOscillator();
      osc.type = mode === 'title' ? 'triangle' : act.wave;
      osc.frequency.setValueAtTime(bassFreq, time);

      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime((mode === 'eclipse' ? 620 : mode === 'boss' ? 520 : 380) * act.open, time);
      lp.frequency.exponentialRampToValueAtTime(130, time + stepDur * 1.4);
      lp.Q.value = 3.5;

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, time);
      g.gain.linearRampToValueAtTime(mode === 'title' ? 0.2 : act.wave === 'square' ? 0.2 : 0.28, time + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, time + stepDur * (mode === 'title' ? 3.2 : 1.5));

      osc.connect(lp);
      lp.connect(g);
      g.connect(this.bgmGain);
      osc.start(time);
      osc.stop(time + stepDur * 3.4);
    }

    // 3. Dark Dungeon Lead Arp during Boss / Eclipse fights
    if ((mode === 'boss' || mode === 'eclipse') && step % 2 === 0) {
      const arpScale = [293.66, 311.13, 349.23, 440.0, 466.16, 587.33];
      const arpIdx = (step / 2 + (step >= 16 ? 2 : 0)) % arpScale.length;
      const freq = arpScale[arpIdx] * act.shift * (mode === 'eclipse' && step % 8 === 0 ? 2 : 1);

      const lead = this.ctx.createOscillator();
      lead.type = 'square';
      lead.frequency.setValueAtTime(freq, time);

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'lowpass';
      bp.frequency.setValueAtTime(mode === 'eclipse' ? 1850 : 1280, time);
      bp.Q.value = 2.5;

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, time);
      g.gain.linearRampToValueAtTime(mode === 'eclipse' ? 0.11 : 0.08, time + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, time + stepDur * 1.8);

      lead.connect(bp);
      bp.connect(g);
      g.connect(this.bgmGain);
      lead.start(time);
      lead.stop(time + stepDur * 1.9);
    }
  }

  public destroy(): void {
    this.stopBgm();
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.masterGain = null;
    this.sfxGain = null;
    this.bgmGain = null;
    this.duckGain = null;
    this.bgmFilter = null;
  }
}
