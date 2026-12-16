import { getCarSoundProfile } from './carSoundProfiles.js';

function makeDistortionCurve(amount = 20) {
  const n = 256;
  const curve = new Float32Array(n);
  const k = Math.max(0, amount * 45);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = k === 0 ? x : ((3 + k) * x * 20 * (Math.PI / 180)) / (Math.PI + k * Math.abs(x));
  }
  return curve;
}

export class SoundManager {
  constructor(initialMuted = false, audioSettings = {}) {
    this.muted = initialMuted;
    this.masterVolume = audioSettings.masterVolume ?? 0.85;
    this.engineVolume = audioSettings.engineVolume ?? 0.85;
    this.sfxVolume = audioSettings.sfxVolume ?? 0.85;
    this.musicVolume = audioSettings.musicVolume ?? 0.45;

    this.ctx = null;
    this.compressor = null;
    this.masterGain = null;
    this.engineBus = null;
    this.sfxBus = null;
    this.musicBus = null;
    this.noiseBuffer = null;

    this.carProfile = getCarSoundProfile('apex_gt');
    this.carClassPitch = 1.0;
    this.engineNodes = null;
    this.tireNodes = null;
    this.windNodes = null;
    this.opponentVoices = [];

    this.currentGear = 1;
    this.lastThrottle = false;
    this.lastPopTime = 0;
    this.lastShiftTime = 0;
    this.sirenOsc = null;
    this.sirenGain = null;
    this.sirenPhase = 0;
    this.musicTimer = null;
    this.paused = false;

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (!this.ctx) return;
        if (document.hidden) {
          this.ctx.suspend().catch(() => {});
        } else if (!this.muted && !this.paused) {
          this.ctx.resume().catch(() => {});
        }
      });
    }
  }

  ensureContext() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.setupMasterGraph();
    }
    if (this.ctx.state === 'suspended' && !document.hidden) {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setupMasterGraph() {
    const ctx = this.ctx;
    if (!ctx || this.compressor) return;

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 12;
    comp.ratio.value = 8;
    comp.attack.value = 0.003;
    comp.release.value = 0.16;

    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : this.masterVolume;

    const engineBus = ctx.createGain();
    engineBus.gain.value = this.engineVolume;

    const sfxBus = ctx.createGain();
    sfxBus.gain.value = this.sfxVolume;

    const musicBus = ctx.createGain();
    musicBus.gain.value = this.musicVolume;

    engineBus.connect(comp);
    sfxBus.connect(comp);
    musicBus.connect(comp);
    comp.connect(master);
    master.connect(ctx.destination);

    this.compressor = comp;
    this.masterGain = master;
    this.engineBus = engineBus;
    this.sfxBus = sfxBus;
    this.musicBus = musicBus;

    // Shared 1.5s white noise buffer for wind, tires, and blow-off valve
    const len = Math.floor(ctx.sampleRate * 1.5);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buf;
  }

  duckMusic(amount = 0.35, duration = 0.45) {
    if (!this.ctx || !this.musicBus || this.muted) return;
    const now = this.ctx.currentTime;
    const target = Math.max(0.02, this.musicVolume * amount);
    this.musicBus.gain.cancelScheduledValues(now);
    this.musicBus.gain.setTargetAtTime(target, now, 0.04);
    this.musicBus.gain.setTargetAtTime(this.musicVolume, now + duration, 0.25);
  }

  setPaused(paused) {
    this.paused = paused;
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(paused || this.muted ? 0.0 : this.masterVolume, now, 0.06);
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : this.masterVolume, this.ctx.currentTime, 0.04);
    }
    if (muted) {
      this.stopEngine();
      this.stopSiren();
      this.stopMusic();
    }
  }

  setVolumes({ masterVolume, engineVolume, musicVolume, sfxVolume }) {
    if (masterVolume != null) this.masterVolume = masterVolume;
    if (engineVolume != null) this.engineVolume = engineVolume;
    if (musicVolume != null) this.musicVolume = musicVolume;
    if (sfxVolume != null) this.sfxVolume = sfxVolume;
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.masterGain) this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.masterVolume, now, 0.04);
    if (this.engineBus) this.engineBus.gain.setTargetAtTime(this.engineVolume, now, 0.04);
    if (this.sfxBus) this.sfxBus.gain.setTargetAtTime(this.sfxVolume, now, 0.04);
    if (this.musicBus) this.musicBus.gain.setTargetAtTime(this.musicVolume, now, 0.04);
  }

  setCarProfile(carId) {
    this.carProfile = getCarSoundProfile(carId);
    if (this.engineNodes) {
      this.stopEngine();
      this.startEngine();
    }
  }

  setCarClass(carClass = '') {
    const c = carClass.toLowerCase();
    if (c.includes('muscle') || c.includes('truck') || c.includes('suv')) this.carClassPitch = 0.88;
    else if (c.includes('hyper') || c.includes('open wheel') || c.includes('exotic')) this.carClassPitch = 1.12;
    else this.carClassPitch = 1.0;
  }

  playEngineStartup() {
    const ctx = this.ensureContext();
    if (!ctx || this.muted || !this.engineBus) return;
    if (this.carProfile.engineType === 'Electric') {
      this.playTone(320, 0.28, 'sine', 0.08, this.engineBus);
      setTimeout(() => this.playTone(640, 0.24, 'sine', 0.06, this.engineBus), 110);
      return;
    }
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(this.carProfile.basePitch * 0.7, now);
    osc.frequency.exponentialRampToValueAtTime(this.carProfile.basePitch * 2.1, now + 0.18);
    osc.frequency.exponentialRampToValueAtTime(this.carProfile.basePitch * 1.05, now + 0.45);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.11, now + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    osc.connect(g);
    g.connect(this.engineBus);
    osc.start(now);
    osc.stop(now + 0.5);
  }

  startEngine() {
    const ctx = this.ensureContext();
    if (!ctx || this.engineNodes || this.muted) return;
    const p = this.carProfile;
    const isElectric = p.engineType === 'Electric';

    const subOsc = ctx.createOscillator();
    const mainOsc = ctx.createOscillator();
    const overOsc = ctx.createOscillator();
    const turboOsc = ctx.createOscillator();

    subOsc.type = isElectric ? 'sine' : 'triangle';
    mainOsc.type = isElectric ? 'sine' : (p.exhaustTone === 'screaming' ? 'sawtooth' : 'sawtooth');
    overOsc.type = isElectric ? 'triangle' : (p.engineType === 'V8' ? 'square' : 'sawtooth');
    turboOsc.type = 'sine';

    const subGain = ctx.createGain();
    const mainGain = ctx.createGain();
    const overGain = ctx.createGain();
    const turboGain = ctx.createGain();

    subGain.gain.value = p.harmonics[0] * 0.07;
    mainGain.gain.value = p.harmonics[1] * 0.08;
    overGain.gain.value = p.harmonics[2] * 0.045;
    turboGain.gain.value = 0.0001;

    const shaper = ctx.createWaveShaper();
    shaper.curve = makeDistortionCurve(p.warmth);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = isElectric ? 2400 : 520;
    filter.Q.value = 2.4;

    const masterEng = ctx.createGain();
    masterEng.gain.value = 0.001;

    subOsc.connect(subGain);
    mainOsc.connect(mainGain);
    overOsc.connect(overGain);
    subGain.connect(shaper);
    mainGain.connect(shaper);
    overGain.connect(shaper);
    shaper.connect(filter);
    filter.connect(masterEng);

    turboOsc.connect(turboGain);
    turboGain.connect(masterEng);
    masterEng.connect(this.engineBus);

    subOsc.start();
    mainOsc.start();
    overOsc.start();
    turboOsc.start();

    this.engineNodes = {
      subOsc, mainOsc, overOsc, turboOsc,
      subGain, mainGain, overGain, turboGain,
      filter, masterEng,
    };
    this.currentGear = 1;
    this.startAmbientLayers();
  }

  startAmbientLayers() {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuffer || !this.sfxBus) return;

    if (!this.tireNodes) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1150;
      bp.Q.value = 3.2;
      const g = ctx.createGain();
      g.gain.value = 0.0001;
      src.connect(bp);
      bp.connect(g);
      g.connect(this.sfxBus);
      src.start();
      this.tireNodes = { src, bp, g };
    }

    if (!this.windNodes) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 360;
      bp.Q.value = 0.9;
      const g = ctx.createGain();
      g.gain.value = 0.0001;
      src.connect(bp);
      bp.connect(g);
      g.connect(this.sfxBus);
      src.start();
      this.windNodes = { src, bp, g };
    }
  }

  playBlowOffValve() {
    if (!this.ctx || !this.noiseBuffer || !this.sfxBus || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(3400, now);
    hp.frequency.exponentialRampToValueAtTime(1400, now + 0.16);
    hp.Q.value = 3.0;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.045 * (this.carProfile.turboIntensity || 0.5), now);
    g.gain.exponentialRampToValueAtTime(0.0005, now + 0.17);
    src.connect(hp);
    hp.connect(g);
    g.connect(this.sfxBus);
    src.start(now);
    src.stop(now + 0.18);
  }

  playExhaustPop() {
    if (!this.ctx || !this.sfxBus || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(125 + Math.random() * 60, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.08);
    g.gain.setValueAtTime(0.09 * (this.carProfile.popCrackle || 0.4), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    osc.connect(g);
    g.connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  updateEngine(speedRatio, active, inCockpit = false, options = {}) {
    if (this.muted || !this.ctx || !this.engineNodes) return;
    const now = this.ctx.currentTime;
    const p = this.carProfile;
    const absSpd = Math.min(1.15, Math.max(0, Math.abs(speedRatio)));
    const throttle = options.throttle !== false && absSpd > 0.02;
    const rearView = Boolean(options.rearView);

    // Gear & RPM simulation
    const gears = Math.max(1, p.gears || 6);
    const gearFloat = absSpd * gears;
    const newGear = Math.min(gears, Math.max(1, Math.floor(gearFloat) + 1));
    if (newGear > this.currentGear && now - this.lastShiftTime > 0.25) {
      this.lastShiftTime = now;
      if (p.forcedInduction === 'turbo' || p.forcedInduction === 'twin_turbo') {
        this.playBlowOffValve();
      } else if (p.popCrackle > 0.35) {
        this.playExhaustPop();
      }
    }
    this.currentGear = newGear;

    // Exhaust pops on sudden throttle lift-off at medium/high speed
    if (this.lastThrottle && !throttle && absSpd > 0.35 && p.popCrackle > 0.2 && now - this.lastPopTime > 0.28) {
      this.lastPopTime = now;
      if (Math.random() < p.popCrackle) this.playExhaustPop();
    }
    this.lastThrottle = throttle;

    const gearProgress = gears === 1 ? absSpd : ((gearFloat - (newGear - 1)) * 0.78 + 0.22);
    const limiterBounce = gearProgress > 0.94 && p.redlineRpm >= 8000 ? Math.sin(now * 65) * 0.045 : 0;
    const rpmNorm = Math.min(1.04, Math.max(0.08, gearProgress + limiterBounce));

    if (p.engineType === 'Electric') {
      const f = p.basePitch + absSpd * 980;
      this.engineNodes.mainOsc.frequency.setTargetAtTime(f, now, 0.04);
      this.engineNodes.subOsc.frequency.setTargetAtTime(f * 0.5, now, 0.04);
      this.engineNodes.overOsc.frequency.setTargetAtTime(f * 2.0, now, 0.04);
      this.engineNodes.turboGain.gain.setTargetAtTime(active ? 0.025 + absSpd * 0.04 : 0, now, 0.06);
      this.engineNodes.turboOsc.frequency.setTargetAtTime(420 + absSpd * 1800, now, 0.05);
    } else {
      const freq = p.basePitch * (0.85 + rpmNorm * 2.75) * this.carClassPitch;
      this.engineNodes.mainOsc.frequency.setTargetAtTime(freq, now, 0.035);
      this.engineNodes.subOsc.frequency.setTargetAtTime(freq * 0.5, now, 0.035);
      this.engineNodes.overOsc.frequency.setTargetAtTime(freq * (p.engineType === 'V10' || p.engineType === 'V12' ? 1.5 : 2.0), now, 0.035);

      // Turbo / Supercharger whine
      if (p.forcedInduction !== 'none') {
        const boost = throttle ? rpmNorm * p.turboIntensity : 0.05;
        const whineFreq = p.forcedInduction === 'supercharger' ? 520 + rpmNorm * 1400 : 1200 + rpmNorm * 2600;
        this.engineNodes.turboOsc.frequency.setTargetAtTime(whineFreq, now, 0.05);
        this.engineNodes.turboGain.gain.setTargetAtTime(active ? boost * 0.032 : 0, now, 0.06);
      }
    }

    // Camera-aware filter & throttle load
    const baseCutoff = p.engineType === 'Electric' ? 2600 : (p.exhaustTone === 'screaming' ? 1650 : p.exhaustTone === 'raspy' ? 1200 : 780);
    const cutoff = inCockpit ? Math.min(340, baseCutoff * 0.35) : rearView ? baseCutoff * 0.65 : baseCutoff + rpmNorm * 550;
    this.engineNodes.filter.frequency.setTargetAtTime(cutoff, now, 0.06);
    this.engineNodes.filter.Q.setTargetAtTime(inCockpit ? 4.2 : 2.0, now, 0.06);

    const loadGain = throttle ? 1.0 : 0.58;
    const camGain = inCockpit ? 0.72 : rearView ? 0.65 : 1.0;
    const targetVol = active ? (0.14 + rpmNorm * 0.16) * loadGain * camGain : 0.0001;
    this.engineNodes.masterEng.gain.setTargetAtTime(targetVol, now, 0.05);

    this.updateWind(absSpd, inCockpit);
    this.updateTireScreech(options.drifting ? 0.85 : options.braking && absSpd > 0.3 ? 0.45 : 0);
  }

  updateTireScreech(slip = 0, onGravel = false) {
    if (!this.ctx || !this.tireNodes || this.muted) return;
    const now = this.ctx.currentTime;
    this.tireNodes.bp.frequency.setTargetAtTime(onGravel ? 420 : 1200 + slip * 450, now, 0.04);
    this.tireNodes.g.gain.setTargetAtTime(slip > 0.05 ? slip * 0.07 : 0.0001, now, 0.04);
  }

  updateWind(speedRatio = 0, inCockpit = false) {
    if (!this.ctx || !this.windNodes || this.muted) return;
    const now = this.ctx.currentTime;
    const cockpitFactor = inCockpit ? 0.32 : 1.0;
    const gain = speedRatio > 0.2 ? Math.pow(speedRatio, 1.5) * 0.055 * cockpitFactor : 0.0001;
    this.windNodes.bp.frequency.setTargetAtTime(280 + speedRatio * 680, now, 0.08);
    this.windNodes.g.gain.setTargetAtTime(gain, now, 0.08);
  }

  stopEngine() {
    if (this.engineNodes) {
      ['subOsc', 'mainOsc', 'overOsc', 'turboOsc'].forEach((k) => {
        try { this.engineNodes[k]?.stop(); this.engineNodes[k]?.disconnect(); } catch {}
      });
      this.engineNodes = null;
    }
    if (this.tireNodes) {
      try { this.tireNodes.src.stop(); this.tireNodes.src.disconnect(); } catch {}
      this.tireNodes = null;
    }
    if (this.windNodes) {
      try { this.windNodes.src.stop(); this.windNodes.src.disconnect(); } catch {}
      this.windNodes = null;
    }
  }

  startSiren() {
    const ctx = this.ensureContext();
    if (!ctx || this.sirenOsc || this.muted || !this.sfxBus) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = 650;
    gain.gain.value = 0.04;
    osc.connect(gain);
    gain.connect(this.sfxBus);
    osc.start();
    this.sirenOsc = osc;
    this.sirenGain = gain;
  }

  updateSiren(dt, active) {
    if (!active || this.muted) { this.stopSiren(); return; }
    if (!this.sirenOsc) this.startSiren();
    if (!this.ctx || !this.sirenOsc) return;
    this.sirenPhase += dt * 3.2;
    this.sirenOsc.frequency.setTargetAtTime(620 + Math.sin(this.sirenPhase) * 240, this.ctx.currentTime, 0.03);
  }

  stopSiren() {
    if (this.sirenOsc) {
      try { this.sirenOsc.stop(); this.sirenOsc.disconnect(); } catch {}
      this.sirenOsc = null;
      this.sirenGain = null;
    }
  }

  startMusic() {
    const ctx = this.ensureContext();
    if (!ctx || this.muted || this.musicTimer || this.musicVolume <= 0.01) return;
    const bass = [110, 110, 130.81, 146.83, 130.81, 110, 98, 110];
    const lead = [220, 261.63, 293.66, 329.63, 293.66, 261.63, 196, 220];
    let step = 0;
    this.musicTimer = setInterval(() => {
      if (this.muted || this.paused || this.musicVolume <= 0.01 || !this.musicBus) return;
      const idx = step % bass.length;
      step++;
      this.playTone(bass[idx], 0.28, 'triangle', 0.06, this.musicBus);
      if (idx % 2 === 0) {
        this.playTone(lead[idx], 0.22, 'sine', 0.035, this.musicBus);
      }
    }, 340);
  }

  stopMusic() {
    if (this.musicTimer) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  playTone(freq, duration = 0.14, type = 'sine', volume = 0.09, targetBus = null, pan = 0) {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    const bus = targetBus || this.sfxBus || ctx.destination;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(Math.max(0.001, volume), now);
    gain.gain.exponentialRampToValueAtTime(0.0005, now + duration);
    osc.connect(gain);

    if (pan !== 0 && ctx.createStereoPanner) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      gain.connect(panner);
      panner.connect(bus);
    } else {
      gain.connect(bus);
    }
    osc.start(now);
    osc.stop(now + duration);
  }

  playCountdown(isGo = false) {
    this.duckMusic(0.3, 0.35);
    this.playTone(isGo ? 880 : 440, isGo ? 0.3 : 0.14, 'triangle', 0.14);
  }

  playNearMiss(pan = 0) {
    this.duckMusic(0.55, 0.28);
    const ctx = this.ensureContext();
    if (!ctx || this.muted || !this.sfxBus) return;
    const now = ctx.currentTime;
    // Doppler pitch drop whoosh
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(210, now + 0.18);
    g.gain.setValueAtTime(0.09, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    osc.connect(g);
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      g.connect(p);
      p.connect(this.sfxBus);
    } else {
      g.connect(this.sfxBus);
    }
    osc.start(now);
    osc.stop(now + 0.2);

    this.playTone(660, 0.09, 'sine', 0.08, null, pan);
    setTimeout(() => this.playTone(990, 0.14, 'sine', 0.08, null, pan), 55);
  }

  playCrash(strength = 1.0) {
    this.duckMusic(0.35, 0.35);
    const s = Math.min(1.5, Math.max(0.35, strength));
    this.playTone(92 * (1.2 - s * 0.2), 0.18 + s * 0.06, 'sawtooth', 0.12 * s);
  }

  playThunder() {
    this.playTone(52, 0.65, 'sawtooth', 0.1);
  }

  playFinish() {
    this.duckMusic(0.2, 0.8);
    [523, 659, 784, 1046].forEach((f, idx) => {
      setTimeout(() => this.playTone(f, 0.24, 'triangle', 0.12), idx * 90);
    });
  }

  playUiClick() {
    this.playTone(540, 0.05, 'sine', 0.05);
  }

  playPurchase() {
    this.playTone(587, 0.08, 'triangle', 0.09);
    setTimeout(() => this.playTone(880, 0.14, 'triangle', 0.1), 70);
  }

  playLevelUp() {
    [440, 554, 659, 880].forEach((f, i) => {
      setTimeout(() => this.playTone(f, 0.18, 'triangle', 0.1), i * 70);
    });
  }

  playCreditTick() {
    this.playTone(980, 0.03, 'sine', 0.03);
  }
}
