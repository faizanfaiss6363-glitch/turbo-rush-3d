import { ECONOMY_CONFIG } from './economyConfig.js';

export const UPGRADES = [
  {
    id: 'accel',
    name: 'Engine & Induction',
    description: 'Increases launch & midrange acceleration (+6.5% per level)',
    maxLevel: 5,
    baseCost: ECONOMY_CONFIG.upgrades.baseCosts.accel,
  },
  {
    id: 'speed',
    name: 'Transmission & Gearset',
    description: 'Increases top speed (+4.5% per level)',
    maxLevel: 5,
    baseCost: ECONOMY_CONFIG.upgrades.baseCosts.speed,
  },
  {
    id: 'grip',
    name: 'Tires & Compound',
    description: 'Increases lateral grip & wet-road traction (+0.012 grip per level)',
    maxLevel: 5,
    baseCost: ECONOMY_CONFIG.upgrades.baseCosts.grip,
  },
  {
    id: 'braking',
    name: 'Carbon-Ceramic Brakes',
    description: 'Increases stopping power & late-braking stability (+7% per level)',
    maxLevel: 5,
    baseCost: ECONOMY_CONFIG.upgrades.baseCosts.braking,
  },
  {
    id: 'handling',
    name: 'Suspension & Aero',
    description: 'Sharpens steering response & cornering stability (+5.5% per level)',
    maxLevel: 5,
    baseCost: ECONOMY_CONFIG.upgrades.baseCosts.handling,
  },
  {
    id: 'durability',
    name: 'Reinforced Chassis',
    description: 'Increases collision durability & reduces damage slowdown (+14% HP per level)',
    maxLevel: 5,
    baseCost: ECONOMY_CONFIG.upgrades.baseCosts.durability,
  },
];

export function getUpgradeCost(upgradeDef, currentLevel, carDef = null) {
  const base = ECONOMY_CONFIG.upgrades.baseCosts[upgradeDef.id] ?? upgradeDef.baseCost;
  const mult = Math.pow(ECONOMY_CONFIG.upgrades.levelMultiplier, currentLevel);
  const carPrice = carDef?.unlockRequirement?.credits ?? 0;
  const carScale = 1 + carPrice / ECONOMY_CONFIG.upgrades.carPriceScaleDivisor;
  return Math.round((base * mult * carScale) / 10) * 10;
}
