export const UPGRADES = [
  {
    id: 'accel',
    name: 'Engine & Induction',
    description: 'Increases launch & midrange acceleration (+6.5% per level)',
    maxLevel: 5,
    baseCost: 150,
    costStep: 130,
  },
  {
    id: 'speed',
    name: 'Transmission & Gearset',
    description: 'Increases top speed (+4.5% per level)',
    maxLevel: 5,
    baseCost: 160,
    costStep: 140,
  },
  {
    id: 'grip',
    name: 'Tires & Compound',
    description: 'Increases lateral grip & wet-road traction (+0.012 grip per level)',
    maxLevel: 5,
    baseCost: 140,
    costStep: 120,
  },
  {
    id: 'braking',
    name: 'Carbon-Ceramic Brakes',
    description: 'Increases stopping power & late-braking stability (+7% per level)',
    maxLevel: 5,
    baseCost: 130,
    costStep: 110,
  },
  {
    id: 'handling',
    name: 'Suspension & Aero',
    description: 'Sharpens steering response & cornering stability (+5.5% per level)',
    maxLevel: 5,
    baseCost: 145,
    costStep: 125,
  },
  {
    id: 'durability',
    name: 'Reinforced Chassis',
    description: 'Increases collision durability & reduces damage slowdown (+14% HP per level)',
    maxLevel: 5,
    baseCost: 135,
    costStep: 115,
  },
];

export function getUpgradeCost(upgradeDef, currentLevel) {
  return upgradeDef.baseCost + currentLevel * upgradeDef.costStep;
}
