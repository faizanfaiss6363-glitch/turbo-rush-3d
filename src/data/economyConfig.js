/**
 * CENTRALIZED ECONOMY CONFIGURATION (Turbo Rush 3D)
 * Tweak any reward, cap, car price, or upgrade multiplier here.
 */
export const ECONOMY_CONFIG = {
  // Starting credits for brand-new players (existing players keep their saved balance)
  startingCredits: 100,

  // Position prize multipliers relative to 1st place (1.0 = 100%)
  // 5th-8th place receive the consolation rate so finishing last still pays a small reward
  positionMultipliers: {
    1: 1.0,
    2: 0.65,
    3: 0.42,
    4: 0.25,
    consolation: 0.14,
  },
  minConsolationCredits: 25,

  // Near-miss bonuses during Career / Online / Quick Races
  nearMiss: {
    baseCredits: 15,          // Credits for 1st near miss (x1)
    comboStepCredits: 5,      // Extra credits per combo level (x2=20, x3=25, x4=30)
    maxCombo: 4,              // Maximum combo multiplier
    maxRaceCapRatio: 0.55,    // Cap near-miss credits per race at 55% of track's 1st-place prize
    minRaceCapCredits: 90,    // Floor for the per-race near-miss cap on Level 1
  },

  // Distance Mode credit earn rate & anti-exploit cap
  distanceMode: {
    nearMissPoints: 120,
    creditsPer1000Score: 20,  // Reduced from 45 to match rebalanced career economy
    maxCreditsPerRun: 900,    // Reduced from 2500
  },

  // Career 1st-place prizes (roughly 40-45% of original values with smooth difficulty scaling)
  // Levels 1-3 are tutorial tracks; Levels 4-30 scale smoothly; Race 31 is the Grand Finale.
  trackFirstPlacePrizes: {
    1: 180,
    2: 210,
    3: 240,
    4: 280,
    5: 320,
    6: 360,
    7: 400,
    8: 440,
    9: 490,
    10: 540,
    11: 590,
    12: 640,
    13: 700,
    14: 760,
    15: 820,
    16: 890,
    17: 960,
    18: 1030,
    19: 1110,
    20: 1190,
    21: 1280,
    22: 1370,
    23: 1470,
    24: 1570,
    25: 1680,
    26: 1790,
    27: 1910,
    28: 2040,
    29: 2180,
    30: 2320,
    31: 5000,
  },

  // Workshop upgrade pricing
  // Cost formula: roundTo10(baseCost * (levelMultiplier ^ currentLevel) * carScale)
  upgrades: {
    levelMultiplier: 1.6,     // Each tier costs 1.6x the previous tier
    carPriceScaleDivisor: 100000, // Premium cars cost more to upgrade (up to +85% on 85,000 CR car)
    baseCosts: {
      braking: 450,
      durability: 470,
      grip: 490,
      handling: 510,
      accel: 530,
      speed: 560,
    },
  },

  // Repair cost per 1% missing condition
  repairCostPerPercent: 3,

  // Car unlock credit prices (starter cars are 0; mid-tier ~7,500 CR; top car 85,000 CR)
  carPrices: {
    apex_gt: 0,
    volt_drift: 0,
    solaris_s4: 1200,
    brawler_v8: 1600,
    kestrel_rs: 2000,
    mirage_gt: 2450,
    lynx_turbo: 2950,
    titan_hauler: 3500,
    cipher_z: 4100,
    valkyrie_suv: 4750,
    cortina_gt: 5450,
    diablo_muscle: 6200,
    stratos_evo: 7000,
    phantom_v6: 7850,
    hyperion_rs: 8750,
    nebula_r: 10500,
    glacier_awd: 12500,
    vanguard_gt: 15000,
    scorpion_sv: 18000,
    spectre_v10: 21500,
    monarch_coupe: 25500,
    tempest_gt3: 30000,
    colossus_rs: 35500,
    aurora_e: 41500,
    zenith_gtr: 48000,
    kronos_lm: 55500,
    vulcan_x: 64000,
    nemesis_f1: 73500,
    eclipse_proto: 79000,
    sovereign_one: 85000,
  },
};

export function getTrackPrizes(level) {
  const first = ECONOMY_CONFIG.trackFirstPlacePrizes[level] ?? 180;
  const m = ECONOMY_CONFIG.positionMultipliers;
  return [
    first,
    Math.round(first * m[2]),
    Math.round(first * m[3]),
    Math.round(first * m[4]),
    Math.max(ECONOMY_CONFIG.minConsolationCredits, Math.round(first * m.consolation)),
  ];
}

export function getNearMissRaceCap(firstPlacePrize) {
  const { maxRaceCapRatio, minRaceCapCredits } = ECONOMY_CONFIG.nearMiss;
  return Math.max(minRaceCapCredits, Math.round(firstPlacePrize * maxRaceCapRatio));
}
