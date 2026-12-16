import { BackendClient } from '../network/BackendClient.js';
import { ECONOMY_CONFIG } from '../data/economyConfig.js';

const SAVE_KEY = 'turbo_rush_3d_save_v2';

export function detectDefaultControlMode() {
  if (typeof window === 'undefined') return 'pc';
  const coarse = window.matchMedia?.('(pointer: coarse)')?.matches;
  const touchCapable = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  const narrow = Math.min(window.innerWidth, window.innerHeight) <= 900;
  return coarse || (touchCapable && narrow) ? 'mobile' : 'pc';
}

export function detectRecommendedGraphicsPreset() {
  if (typeof window === 'undefined') return 'high';
  const mem = navigator.deviceMemory || 4;
  const cores = navigator.hardwareConcurrency || 4;
  const isMobile = detectDefaultControlMode() === 'mobile';
  if (isMobile) return 'low';
  if (mem >= 8 && cores >= 8) return 'ultra';
  if (mem >= 4 && cores >= 4) return 'high';
  return 'medium';
}

export const GRAPHICS_PRESETS = {
  low: {
    renderScale: 0.75,
    shadows: false,
    shadowMapSize: 512,
    reflections: false,
    particles: 'low',
    drawDistance: 450,
    vegetationDensity: 0.35,
    postProcessing: false,
    motionBlur: false,
    cameraShake: true,
    antialias: false,
    fpsLimit: 60,
  },
  medium: {
    renderScale: 0.9,
    shadows: true,
    shadowMapSize: 1024,
    reflections: false,
    particles: 'medium',
    drawDistance: 700,
    vegetationDensity: 0.65,
    postProcessing: false,
    motionBlur: false,
    cameraShake: true,
    antialias: true,
    fpsLimit: 60,
  },
  high: {
    renderScale: 1.0,
    shadows: true,
    shadowMapSize: 2048,
    reflections: true,
    particles: 'high',
    drawDistance: 1000,
    vegetationDensity: 1.0,
    postProcessing: true,
    motionBlur: false,
    cameraShake: true,
    antialias: true,
    fpsLimit: 60,
  },
  ultra: {
    renderScale: 1.0,
    shadows: true,
    shadowMapSize: 2048,
    reflections: true,
    particles: 'ultra',
    drawDistance: 1300,
    vegetationDensity: 1.25,
    postProcessing: true,
    motionBlur: true,
    cameraShake: true,
    antialias: true,
    fpsLimit: 120,
  },
  cinematic: {
    renderScale: 1.0,
    shadows: true,
    shadowMapSize: 4096,
    reflections: true,
    particles: 'ultra',
    drawDistance: 1600,
    vegetationDensity: 1.5,
    postProcessing: true,
    motionBlur: true,
    cameraShake: true,
    antialias: true,
    fpsLimit: 0,
  },
};

const DEFAULT_SAVE = {
  credits: ECONOMY_CONFIG.startingCredits,
  highestCompletedLevel: 0, // 0..31 (15 unlocks Online, 31 unlocks Open-World)
  unlockedCars: ['apex_gt', 'volt_drift'],
  selectedCarId: 'apex_gt',
  selectedTrackId: 'level_01_sunset_coast',
  upgrades: {
    speed: 0,
    accel: 0,
    grip: 0,
    braking: 0,
    handling: 0,
    durability: 0,
  },
  carCondition: {}, // carId -> 0..100
  carCustomColors: {}, // carId -> hex number
  trackWins: {}, // trackId -> win count
  bestTimes: {}, // trackId -> seconds
  distanceStats: {
    totalKm: 0,
    bestKm: 0,
    bestScore: 0,
    runsCompleted: 0,
  },
  playerProfile: {
    displayName: '',
    country: 'US',
    accountId: '',
    sessionToken: '',
  },
  social: {
    friends: [], // [{ username, status: 'offline'|'online'|'in_race', addedAt }]
    incomingRequests: [], // [{ id, fromUsername, createdAt, expiresAt }]
    outgoingRequests: [], // [{ id, toUsername, status, createdAt }]
    raceInvites: [], // [{ id, fromUsername, toUsername, lobbyCode, trackId, status, fromReady, toReady, expiresAt }]
  },
  openWorld: {
    reputation: 0,
    stolenVehicles: [],
    completedMissions: [],
    ownedGarages: ['downtown_garage'],
    outfitColor: 0x3b82f6,
  },
  graphics: {
    preset: detectRecommendedGraphicsPreset(),
    ...GRAPHICS_PRESETS[detectRecommendedGraphicsPreset()],
  },
  audio: {
    muted: false,
    masterVolume: 0.85,
    engineVolume: 0.85,
    musicVolume: 0.45,
    sfxVolume: 0.85,
  },
  muted: false,
  controlMode: null,
  dualMode: false,
  steeringSensitivity: 1.0,
  touchScale: 1.0,
  touchOpacity: 0.9,
};

export class SaveManager {
  constructor(accountKey = 'guest', onSaveStatus = null) {
    this.accountKey = accountKey;
    this.onSaveStatus = onSaveStatus;
    this.lastSavedAt = null;
    this.retryCount = 0;
    this.retryTimer = null;
    this.data = this.load();
  }

  getGoogleSub() {
    return this.accountKey?.startsWith('google_') ? this.accountKey.slice(7) : '';
  }

  getStorageKey() {
    return `${SAVE_KEY}_${this.accountKey || 'guest'}`;
  }

  switchAccount(accountKey) {
    const prevKey = this.accountKey;
    const guestSnapshot = prevKey === 'guest' ? structuredClone(this.data) : null;
    this.accountKey = accountKey || 'guest';
    this.data = this.load();
    if (guestSnapshot && this.accountKey !== 'guest') {
      this.mergeGuestProgress(guestSnapshot);
    }
    return this.data;
  }

  mergeGuestProgress(guest) {
    if (!guest) return;
    this.data.credits = Math.max(this.data.credits, guest.credits || 0);
    this.data.highestCompletedLevel = Math.max(this.data.highestCompletedLevel, guest.highestCompletedLevel || 0);
    this.data.unlockedCars = Array.from(new Set([...(this.data.unlockedCars || []), ...(guest.unlockedCars || [])]));
    for (const [k, v] of Object.entries(guest.upgrades || {})) {
      this.data.upgrades[k] = Math.max(this.data.upgrades[k] || 0, v || 0);
    }
    for (const [tid, wins] of Object.entries(guest.trackWins || {})) {
      this.data.trackWins[tid] = Math.max(this.data.trackWins[tid] || 0, wins || 0);
    }
    for (const [tid, t] of Object.entries(guest.bestTimes || {})) {
      const prev = this.data.bestTimes[tid];
      if (prev == null || t < prev) this.data.bestTimes[tid] = t;
    }
    if (guest.distanceStats) {
      this.data.distanceStats.totalKm = Math.max(this.data.distanceStats.totalKm || 0, guest.distanceStats.totalKm || 0);
      this.data.distanceStats.bestKm = Math.max(this.data.distanceStats.bestKm || 0, guest.distanceStats.bestKm || 0);
      this.data.distanceStats.bestScore = Math.max(this.data.distanceStats.bestScore || 0, guest.distanceStats.bestScore || 0);
    }
    this.save();
  }

  load() {
    try {
      const raw = localStorage.getItem(this.getStorageKey());
      if (!raw) return structuredClone(DEFAULT_SAVE);
      const parsed = JSON.parse(raw);
      return {
        ...structuredClone(DEFAULT_SAVE),
        ...parsed,
        upgrades: { ...DEFAULT_SAVE.upgrades, ...(parsed.upgrades || {}) },
        carCondition: { ...(parsed.carCondition || {}) },
        carCustomColors: { ...(parsed.carCustomColors || {}) },
        trackWins: { ...(parsed.trackWins || {}) },
        bestTimes: { ...(parsed.bestTimes || {}) },
        distanceStats: { ...DEFAULT_SAVE.distanceStats, ...(parsed.distanceStats || {}) },
        playerProfile: { ...DEFAULT_SAVE.playerProfile, ...(parsed.playerProfile || {}) },
        social: { ...DEFAULT_SAVE.social, ...(parsed.social || {}) },
        openWorld: { ...DEFAULT_SAVE.openWorld, ...(parsed.openWorld || {}) },
        graphics: { ...DEFAULT_SAVE.graphics, ...(parsed.graphics || {}) },
        audio: { ...DEFAULT_SAVE.audio, ...(parsed.audio || {}) },
        unlockedCars: Array.isArray(parsed.unlockedCars)
          ? Array.from(new Set([...DEFAULT_SAVE.unlockedCars, ...parsed.unlockedCars]))
          : [...DEFAULT_SAVE.unlockedCars],
      };
    } catch (err) {
      this.onSaveStatus?.({ ok: false, action: 'load', error: err.message || 'Failed to load save data.' });
      return structuredClone(DEFAULT_SAVE);
    }
  }

  save() {
    try {
      localStorage.setItem(this.getStorageKey(), JSON.stringify(this.data));
      this.lastSavedAt = new Date().toLocaleTimeString();
      this.retryCount = 0;
      clearTimeout(this.retryTimer);
      this.onSaveStatus?.({ ok: true, action: 'save', timestamp: this.lastSavedAt });
      this.syncToCloud();
      return { ok: true, timestamp: this.lastSavedAt };
    } catch (err) {
      const msg = err?.message || 'Storage quota exceeded or blocked';
      this.onSaveStatus?.({ ok: false, action: 'save', error: `${msg} — retrying safely...` });
      this.scheduleSaveRetry();
      return { ok: false, error: msg };
    }
  }

  scheduleSaveRetry() {
    if (this.retryCount >= 3) return;
    this.retryCount += 1;
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      this.save();
    }, this.retryCount * 2000);
  }

  async syncToCloud() {
    const token = this.data.playerProfile?.sessionToken;
    if (!token) return;
    const res = await BackendClient.saveCloudData(token, this.data);
    if (!res.ok && res.status !== 503 && res.status !== 404 && res.status !== 0) {
      this.onSaveStatus?.({ ok: false, action: 'cloud_save', error: res.data?.error || 'Cloud save failed; kept locally.' });
    }
  }

  async restoreFromCloud() {
    return false;
  }

  reset() {
    this.data = structuredClone(DEFAULT_SAVE);
    this.save();
  }

  addCredits(amount) {
    this.data.credits = Math.max(0, Math.round(this.data.credits + amount));
    this.save();
  }

  spendCredits(amount) {
    if (this.data.credits < amount) return false;
    this.data.credits -= amount;
    this.save();
    return true;
  }

  isTrackUnlocked(trackLevel) {
    return trackLevel <= this.data.highestCompletedLevel + 1;
  }

  isOnlineUnlocked() {
    return this.data.highestCompletedLevel >= 15;
  }

  isOpenWorldUnlocked() {
    return this.data.highestCompletedLevel >= 31;
  }

  recordTrackResult(trackDef, position, timeSec) {
    const isWin = position === 1;
    if (isWin) {
      this.data.trackWins[trackDef.id] = (this.data.trackWins[trackDef.id] || 0) + 1;
      if (trackDef.level > this.data.highestCompletedLevel) {
        this.data.highestCompletedLevel = trackDef.level;
      }
    }
    const prev = this.data.bestTimes[trackDef.id];
    let isBest = false;
    if (prev == null || timeSec < prev) {
      this.data.bestTimes[trackDef.id] = timeSec;
      isBest = true;
    }
    this.save();
    return isBest;
  }

  getTrackWins(trackId) {
    return this.data.trackWins[trackId] || 0;
  }

  isCarUnlocked(carId) {
    return this.data.unlockedCars.includes(carId);
  }

  getCarUnlockStatus(carDef) {
    if (this.isCarUnlocked(carDef.id)) {
      return { unlocked: true, meetsMilestone: true, wins: 0, winsReq: 0, distKm: 0, distReq: 0 };
    }
    const req = carDef.unlockRequirement || { homeWins: 2, distanceKm: 0, credits: 0 };
    const wins = this.getTrackWins(carDef.homeTrackId);
    const distKm = this.data.distanceStats.totalKm || 0;
    // Must have repeat wins on home track AND/OR distance milestone (never 1 single win alone)
    const meetsWins = wins >= req.homeWins;
    const meetsDistance = distKm >= req.distanceKm;
    const meetsMilestone = meetsWins && meetsDistance;
    return {
      unlocked: false,
      meetsMilestone,
      wins,
      winsReq: req.homeWins,
      distKm: Math.round(distKm * 10) / 10,
      distReq: req.distanceKm,
      creditsReq: req.credits,
    };
  }

  unlockCar(carId) {
    if (!this.data.unlockedCars.includes(carId)) {
      this.data.unlockedCars.push(carId);
      this.save();
    }
  }

  getCarCondition(carId) {
    const val = this.data.carCondition[carId];
    return val == null ? 100 : Math.max(0, Math.min(100, val));
  }

  setCarCondition(carId, pct) {
    this.data.carCondition[carId] = Math.max(15, Math.min(100, Math.round(pct)));
    this.save();
  }

  getCarColor(carDef) {
    return this.data.carCustomColors[carDef.id] ?? carDef.color;
  }

  setCarColor(carId, hexColor) {
    this.data.carCustomColors[carId] = hexColor;
    this.save();
  }

  recordDistanceRun(km, score) {
    this.data.distanceStats.totalKm = Math.round((this.data.distanceStats.totalKm + km) * 100) / 100;
    if (km > this.data.distanceStats.bestKm) this.data.distanceStats.bestKm = Math.round(km * 100) / 100;
    if (score > this.data.distanceStats.bestScore) this.data.distanceStats.bestScore = Math.round(score);
    this.data.distanceStats.runsCompleted += 1;
    this.save();
  }

  getDistanceDifficultyLevel() {
    return Math.max(1, this.data.highestCompletedLevel - 2);
  }

  setSelectedCar(carId) {
    this.data.selectedCarId = carId;
    this.save();
  }

  setSelectedTrack(trackId) {
    this.data.selectedTrackId = trackId;
    this.save();
  }

  applyGraphicsPreset(presetName) {
    const p = GRAPHICS_PRESETS[presetName];
    if (!p) return;
    this.data.graphics = { preset: presetName, ...p };
    this.save();
  }

  updateGraphicsSetting(key, value) {
    this.data.graphics[key] = value;
    this.save();
  }

  getControlMode() {
    if (this.data.controlMode === 'pc' || this.data.controlMode === 'mobile') {
      return this.data.controlMode;
    }
    return detectDefaultControlMode();
  }

  isControlModeAuto() {
    return this.data.controlMode !== 'pc' && this.data.controlMode !== 'mobile';
  }

  setControlMode(mode) {
    if (mode === 'pc' || mode === 'mobile') {
      this.data.controlMode = mode;
      this.save();
    }
  }

  isDualMode() {
    return Boolean(this.data.dualMode);
  }

  setDualMode(enabled) {
    this.data.dualMode = Boolean(enabled);
    this.save();
  }

  getSteeringSensitivity() {
    return this.data.steeringSensitivity ?? 1.0;
  }

  setSteeringSensitivity(val) {
    this.data.steeringSensitivity = Math.max(0.4, Math.min(1.8, Number(val) || 1.0));
    this.save();
  }
}
