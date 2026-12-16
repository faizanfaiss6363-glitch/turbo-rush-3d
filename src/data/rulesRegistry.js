import { CARS } from './cars.js';
import { TRACKS } from './tracks.js';
import { UPGRADES } from './upgrades.js';
import { ECONOMY_CONFIG } from './economyConfig.js';

/**
 * PROJECT SENTINEL — AUTHORITATIVE GAME RULES & PHYSICS REGISTRY
 * Versioned single source of truth for legitimate vehicle limits, upgrade multipliers,
 * weather modifiers, movement bounds, and scoring rules.
 * Used by both client simulation and server-side anti-cheat validation.
 */
export const RULES_VERSION = '2.0.0';

export const WEATHER_PHYSICS = {
  sunny: { gripMult: 1.0, dragMult: 1.0, visibility: 1.0 },
  cloudy: { gripMult: 0.98, dragMult: 1.0, visibility: 0.95 },
  fog: { gripMult: 0.94, dragMult: 1.01, visibility: 0.65 },
  light_rain: { gripMult: 0.88, dragMult: 1.03, visibility: 0.82 },
  heavy_rain: { gripMult: 0.78, dragMult: 1.06, visibility: 0.68 },
  thunderstorm: { gripMult: 0.74, dragMult: 1.08, visibility: 0.58 },
};

export const HOME_TRACK_BONUS = {
  topSpeedMult: 1.07,
  accelMult: 1.08,
  gripAdd: 0.035,
};

export const CHARACTER_LIMITS = {
  walkSpeed: 4.5,   // m/s
  runSpeed: 8.8,    // m/s
  crouchSpeed: 2.6, // m/s
  jumpVel: 7.2,     // m/s
  maxStamina: 100,
};

export const DISTANCE_SCORING_RULES = {
  basePointsPerMeter: 0.5,
  nearMissPoints: ECONOMY_CONFIG.distanceMode.nearMissPoints,
  cleanDriveBonusPerSec: 12,
  maxAllowedSpeedMargin: 1.06, // 6% tolerance for downhill/slipstream/latency
  maxCreditsPerRun: ECONOMY_CONFIG.distanceMode.maxCreditsPerRun,
  creditsPer1000Score: ECONOMY_CONFIG.distanceMode.creditsPer1000Score,
};

export const POLICE_RULES = {
  bustedStopSpeedThreshold: 1.6, // m/s (~5.8 km/h)
  bustedCountdownSeconds: 10.0,  // Caught if stopped/nearly stopped > 10s during active pursuit
  maxWantedStars: 5,
};

export function computeAuthoritativeCarStats(carDef, upgrades = {}, trackId = null, weather = 'sunny', damageRatio = 1.0) {
  const speedLvl = Math.min(5, Math.max(0, upgrades.speed || 0));
  const accelLvl = Math.min(5, Math.max(0, upgrades.accel || 0));
  const gripLvl = Math.min(5, Math.max(0, upgrades.grip || 0));
  const brakingLvl = Math.min(5, Math.max(0, upgrades.braking || 0));
  const handlingLvl = Math.min(5, Math.max(0, upgrades.handling || 0));
  const durabilityLvl = Math.min(5, Math.max(0, upgrades.durability || 0));

  const isHomeTrack = Boolean(trackId && carDef.homeTrackId === trackId);
  const homeSpeed = isHomeTrack ? HOME_TRACK_BONUS.topSpeedMult : 1.0;
  const homeAccel = isHomeTrack ? HOME_TRACK_BONUS.accelMult : 1.0;
  const homeGrip = isHomeTrack ? HOME_TRACK_BONUS.gripAdd : 0.0;

  const weatherMod = WEATHER_PHYSICS[weather] || WEATHER_PHYSICS.sunny;
  // Heavy damage (below 50% HP) reduces top speed & accel up to 22%
  const dmgFactor = damageRatio >= 0.5 ? 1.0 : 0.78 + (damageRatio / 0.5) * 0.22;

  return {
    topSpeed: carDef.stats.topSpeed * (1 + speedLvl * 0.045) * homeSpeed * dmgFactor,
    accel: carDef.stats.accel * (1 + accelLvl * 0.065) * homeAccel * dmgFactor,
    handling: carDef.stats.handling * (1 + handlingLvl * 0.055),
    grip: Math.min(0.995, (carDef.stats.grip + gripLvl * 0.012 + homeGrip) * weatherMod.gripMult),
    braking: carDef.stats.braking * (1 + brakingLvl * 0.07),
    maxDurability: Math.round(carDef.stats.durability * (1 + durabilityLvl * 0.14)),
    isHomeTrack,
    weatherMod,
  };
}

export function getRulesRegistrySnapshot() {
  return {
    version: RULES_VERSION,
    carCount: CARS.length,
    trackCount: TRACKS.length,
    upgradeCount: UPGRADES.length,
    weatherPhysics: WEATHER_PHYSICS,
    homeTrackBonus: HOME_TRACK_BONUS,
    characterLimits: CHARACTER_LIMITS,
    distanceScoringRules: DISTANCE_SCORING_RULES,
    policeRules: POLICE_RULES,
    cars: CARS.map((c) => ({
      id: c.id,
      name: c.name,
      homeTrackId: c.homeTrackId,
      baseStats: c.stats,
      maxPossibleTopSpeed: Math.round(c.stats.topSpeed * (1 + 5 * 0.045) * HOME_TRACK_BONUS.topSpeedMult * 100) / 100,
    })),
  };
}
