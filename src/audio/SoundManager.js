export class SoundManager {
  constructor(initialMuted = false, audioSettings = {}) {
    this.muted = initialMuted;
    this.masterVolume = audioSettings.masterVolume ?? 0.85;
    this.musicVolume = audioSettings.musicVolume ?? 0.45;
    this.sfxVolume = audioSettings.sfxVolume ?? 0.85;
    this.ctx = null;
    this.engineOsc = null;
    this.engineGain = null;
    this.engineFilter = null;
    this.sirenOsc = null;
    this.sirenGain = null;
    this.sirenPhase = 0;
    this.carClassPitch = 1.0;
    this.musicTimer = null;
  }

  ensureContext() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setMuted(muted) {
    this.muted = muted;
    if (muted) {
      this.stopEngine();
      this.stopSiren();
      this.stopMusic();
    }
  }

  setVolumes({ masterVolume, musicVolume, sfxVolume }) {
    if (masterVolume != null) this.masterVolume = masterVolume;
    if (musicVolume != null) this.musicVolume = musicVolume;
    if (sfxVolume != null) this.sfxVolume = sfxVolume;
  }

  setCarClass(carClass = '') {
    const c = carClass.toLowerCase();
    if (c.includes('muscle') || c.includes('truck') || c.includes('suv')) {
      this.carClassPitch = 0.72;
    } else if (c.includes('hyper') || c.includes('open wheel') || c.includes('exotic')) {
      this.carClassPitch = 1.28;
    } else if (c.includes('rally') || c.includes('tuner')) {
      this.carClassPitch = 1.08;
    } else {
      this.carClassPitch = 1.0;
    }
  }

  startEngine() {
    const ctx = this.ensureContext();
    if (!ctx || this.engineOsc) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();

    osc.type = 'sawtooth';
    osc.frequency.value = 58 * this.carClassPitch;
    filter.type = 'lowpass';
    filter.frequency.value = 280;
    gain.gain.value = 0.03 * this.masterVolume * this.sfxVolume;

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start();

    this.engineOsc = osc;
    this.engineGain = gain;
    this.engineFilter = filter;
  }

  updateEngine(speedRatio, active, inCockpit = false) {
    if (this.muted || !this.ctx || !this.engineOsc || !this.engineGain) return;
    const now = this.ctx.currentTime;
    const gearMod = ((Math.abs(speedRatio) * 4.5) % 1) * 0.25;
    const targetFreq = (55 + Math.min(1.25, Math.abs(speedRatio)) * 130 + gearMod * 35) * this.carClassPitch;
    const cockpitMuffle = inCockpit ? 0.65 : 1.0;
    const targetGain = active
      ? (0.028 + Math.min(1, Math.abs(speedRatio)) * 0.032) * this.masterVolume * this.sfxVolume * cockpitMuffle
      : 0.0;
    this.engineOsc.frequency.setTargetAtTime(targetFreq, now, 0.05);
    this.engineGain.gain.setTargetAtTime(targetGain, now, 0.06);
    if (this.engineFilter) {
      this.engineFilter.frequency.setTargetAtTime(inCockpit ? 200 : 340, now, 0.08);
    }
  }

  stopEngine() {
    if (this.engineOsc) {
      try {
        this.engineOsc.stop();
        this.engineOsc.disconnect();
      } catch {
        // Ignore
      }
      this.engineOsc = null;
      this.engineGain = null;
      this.engineFilter = null;
    }
  }

  startSiren() {
    const ctx = this.ensureContext();
    if (!ctx || this.sirenOsc || this.muted) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = 650;
    gain.gain.value = 0.025 * this.masterVolume * this.sfxVolume;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    this.sirenOsc = osc;
    this.sirenGain = gain;
  }

  updateSiren(dt, active) {
    if (!active || this.muted) {
      this.stopSiren();
      return;
    }
    if (!this.sirenOsc) this.startSiren();
    if (!this.ctx || !this.sirenOsc) return;
    this.sirenPhase += dt * 3.2;
    const freq = 620 + Math.sin(this.sirenPhase) * 240;
    this.sirenOsc.frequency.setTargetAtTime(freq, this.ctx.currentTime, 0.03);
    this.sirenGain.gain.setTargetAtTime(0.024 * this.masterVolume * this.sfxVolume, this.ctx.currentTime, 0.05);
  }

  stopSiren() {
    if (this.sirenOsc) {
      try {
        this.sirenOsc.stop();
        this.sirenOsc.disconnect();
      } catch {
        // Ignore
      }
      this.sirenOsc = null;
      this.sirenGain = null;
    }
  }

  startMusic() {
    if (this.muted || this.musicTimer || this.musicVolume <= 0.01) return;
    const notes = [130.81, 155.56, 174.61, 196.0, 174.61, 155.56, 116.54, 130.81];
    let step = 0;
    this.musicTimer = setInterval(() => {
      if (this.muted || this.musicVolume <= 0.01) return;
      const freq = notes[step % notes.length];
      step++;
      this.playTone(freq, 0.34, 'triangle', 0.03 * this.masterVolume * this.musicVolume);
    }, 380);
  }

  stopMusic() {
    if (this.musicTimer) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  playTone(freq, duration = 0.14, type = 'sine', volume = 0.09) {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    const vol = Math.max(0.001, volume * this.masterVolume * this.sfxVolume);
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.0005, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  playCountdown(isGo = false) {
    this.playTone(isGo ? 880 : 440, isGo ? 0.28 : 0.14, 'triangle', 0.11);
  }

  playNearMiss() {
    this.playTone(660, 0.1, 'sine', 0.09);
    setTimeout(() => this.playTone(990, 0.16, 'sine', 0.09), 55);
  }

  playCrash() {
    this.playTone(95, 0.2, 'sawtooth', 0.13);
  }

  playThunder() {
    this.playTone(52, 0.65, 'sawtooth', 0.08);
  }

  playFinish() {
    [523, 659, 784, 1046].forEach((f, idx) => {
      setTimeout(() => this.playTone(f, 0.22, 'triangle', 0.1), idx * 90);
    });
  }
}
