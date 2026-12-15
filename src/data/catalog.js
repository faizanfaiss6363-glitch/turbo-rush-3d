import { CARS } from './cars.js';
import { TRACKS, getTrackById } from './tracks.js';
import { UPGRADES, getUpgradeCost } from './upgrades.js';
import { computeAuthoritativeCarStats } from './rulesRegistry.js';

export { CARS, TRACKS, UPGRADES, getTrackById, getUpgradeCost };

export function getCarById(id) {
  return CARS.find((c) => c.id === id) || CARS[0];
}

export function getEffectiveCarStats(car, upgrades, trackId = null, weather = 'sunny', damageRatio = 1.0) {
  return computeAuthoritativeCarStats(car, upgrades, trackId, weather, damageRatio);
}
