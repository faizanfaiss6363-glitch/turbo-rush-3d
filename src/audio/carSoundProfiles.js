/**
 * 30 UNIQUE CAR SOUND PROFILES (Turbo Rush 3D)
 * Each car has a distinct engine architecture, pitch, rev range, gear count,
 * harmonic mix, forced induction, exhaust character, and pop/crackle amount.
 */
export const CAR_SOUND_PROFILES = {
  apex_gt: {
    engineType: 'I4', basePitch: 52, idleRpm: 800, redlineRpm: 7000, gears: 5,
    harmonics: [0.45, 0.85, 0.25], forcedInduction: 'none', turboIntensity: 0,
    exhaustTone: 'warm', popCrackle: 0.05, warmth: 0.25, stereoWidth: 0.25,
  },
  volt_drift: {
    engineType: 'I4', basePitch: 58, idleRpm: 850, redlineRpm: 7600, gears: 5,
    harmonics: [0.4, 0.9, 0.38], forcedInduction: 'turbo', turboIntensity: 0.45,
    exhaustTone: 'raspy', popCrackle: 0.25, warmth: 0.35, stereoWidth: 0.3,
  },
  solaris_s4: {
    engineType: 'I4', basePitch: 55, idleRpm: 780, redlineRpm: 7200, gears: 6,
    harmonics: [0.5, 0.82, 0.3], forcedInduction: 'turbo', turboIntensity: 0.35,
    exhaustTone: 'warm', popCrackle: 0.15, warmth: 0.28, stereoWidth: 0.28,
  },
  brawler_v8: {
    engineType: 'V8', basePitch: 38, idleRpm: 650, redlineRpm: 6200, gears: 5,
    harmonics: [0.95, 0.75, 0.22], forcedInduction: 'none', turboIntensity: 0,
    exhaustTone: 'deep', popCrackle: 0.35, warmth: 0.65, stereoWidth: 0.45,
  },
  kestrel_rs: {
    engineType: 'Flat-4', basePitch: 49, idleRpm: 900, redlineRpm: 7800, gears: 6,
    harmonics: [0.7, 0.88, 0.42], forcedInduction: 'turbo', turboIntensity: 0.65,
    exhaustTone: 'raspy', popCrackle: 0.55, warmth: 0.45, stereoWidth: 0.38,
  },
  mirage_gt: {
    engineType: 'V6', basePitch: 62, idleRpm: 820, redlineRpm: 7500, gears: 6,
    harmonics: [0.55, 0.92, 0.44], forcedInduction: 'none', turboIntensity: 0,
    exhaustTone: 'warm', popCrackle: 0.22, warmth: 0.35, stereoWidth: 0.35,
  },
  lynx_turbo: {
    engineType: 'I4', basePitch: 64, idleRpm: 920, redlineRpm: 8000, gears: 6,
    harmonics: [0.35, 0.95, 0.5], forcedInduction: 'turbo', turboIntensity: 0.72,
    exhaustTone: 'raspy', popCrackle: 0.48, warmth: 0.4, stereoWidth: 0.35,
  },
  titan_hauler: {
    engineType: 'V8', basePitch: 34, idleRpm: 600, redlineRpm: 5800, gears: 5,
    harmonics: [1.0, 0.7, 0.18], forcedInduction: 'supercharger', turboIntensity: 0.4,
    exhaustTone: 'deep', popCrackle: 0.2, warmth: 0.72, stereoWidth: 0.5,
  },
  cipher_z: {
    engineType: 'Rotary', basePitch: 76, idleRpm: 1100, redlineRpm: 9200, gears: 6,
    harmonics: [0.3, 0.98, 0.72], forcedInduction: 'turbo', turboIntensity: 0.6,
    exhaustTone: 'screaming', popCrackle: 0.62, warmth: 0.42, stereoWidth: 0.42,
  },
  valkyrie_suv: {
    engineType: 'V8', basePitch: 41, idleRpm: 680, redlineRpm: 6500, gears: 6,
    harmonics: [0.88, 0.78, 0.26], forcedInduction: 'twin_turbo', turboIntensity: 0.5,
    exhaustTone: 'deep', popCrackle: 0.3, warmth: 0.58, stereoWidth: 0.45,
  },
  cortina_gt: {
    engineType: 'V8', basePitch: 48, idleRpm: 750, redlineRpm: 7200, gears: 6,
    harmonics: [0.78, 0.86, 0.36], forcedInduction: 'none', turboIntensity: 0,
    exhaustTone: 'warm', popCrackle: 0.28, warmth: 0.48, stereoWidth: 0.46,
  },
  diablo_muscle: {
    engineType: 'V8', basePitch: 36, idleRpm: 620, redlineRpm: 6400, gears: 5,
    harmonics: [0.98, 0.8, 0.28], forcedInduction: 'supercharger', turboIntensity: 0.82,
    exhaustTone: 'deep', popCrackle: 0.5, warmth: 0.78, stereoWidth: 0.55,
  },
  stratos_evo: {
    engineType: 'V6', basePitch: 66, idleRpm: 950, redlineRpm: 8200, gears: 6,
    harmonics: [0.58, 0.92, 0.52], forcedInduction: 'turbo', turboIntensity: 0.7,
    exhaustTone: 'raspy', popCrackle: 0.68, warmth: 0.48, stereoWidth: 0.44,
  },
  phantom_v6: {
    engineType: 'V6', basePitch: 57, idleRpm: 760, redlineRpm: 7600, gears: 7,
    harmonics: [0.62, 0.88, 0.4], forcedInduction: 'twin_turbo', turboIntensity: 0.52,
    exhaustTone: 'warm', popCrackle: 0.32, warmth: 0.38, stereoWidth: 0.42,
  },
  hyperion_rs: {
    engineType: 'Flat-6', basePitch: 70, idleRpm: 900, redlineRpm: 8800, gears: 7,
    harmonics: [0.52, 0.95, 0.62], forcedInduction: 'none', turboIntensity: 0,
    exhaustTone: 'raspy', popCrackle: 0.45, warmth: 0.44, stereoWidth: 0.52,
  },
  nebula_r: {
    engineType: 'I6', basePitch: 68, idleRpm: 880, redlineRpm: 8400, gears: 6,
    harmonics: [0.55, 0.94, 0.56], forcedInduction: 'twin_turbo', turboIntensity: 0.85,
    exhaustTone: 'raspy', popCrackle: 0.75, warmth: 0.52, stereoWidth: 0.5,
  },
  glacier_awd: {
    engineType: 'I5', basePitch: 60, idleRpm: 900, redlineRpm: 8100, gears: 6,
    harmonics: [0.65, 0.92, 0.54], forcedInduction: 'turbo', turboIntensity: 0.78,
    exhaustTone: 'raspy', popCrackle: 0.72, warmth: 0.5, stereoWidth: 0.48,
  },
  vanguard_gt: {
    engineType: 'V8', basePitch: 54, idleRpm: 800, redlineRpm: 8200, gears: 7,
    harmonics: [0.76, 0.92, 0.48], forcedInduction: 'twin_turbo', turboIntensity: 0.62,
    exhaustTone: 'deep', popCrackle: 0.55, warmth: 0.56, stereoWidth: 0.58,
  },
  scorpion_sv: {
    engineType: 'V10', basePitch: 78, idleRpm: 950, redlineRpm: 9000, gears: 7,
    harmonics: [0.46, 0.96, 0.76], forcedInduction: 'none', turboIntensity: 0,
    exhaustTone: 'screaming', popCrackle: 0.65, warmth: 0.5, stereoWidth: 0.62,
  },
  spectre_v10: {
    engineType: 'V10', basePitch: 84, idleRpm: 1000, redlineRpm: 9400, gears: 7,
    harmonics: [0.42, 0.98, 0.82], forcedInduction: 'none', turboIntensity: 0,
    exhaustTone: 'screaming', popCrackle: 0.7, warmth: 0.52, stereoWidth: 0.64,
  },
  monarch_coupe: {
    engineType: 'V12', basePitch: 65, idleRpm: 750, redlineRpm: 8500, gears: 7,
    harmonics: [0.68, 0.92, 0.64], forcedInduction: 'twin_turbo', turboIntensity: 0.45,
    exhaustTone: 'warm', popCrackle: 0.35, warmth: 0.48, stereoWidth: 0.6,
  },
  tempest_gt3: {
    engineType: 'Flat-6', basePitch: 75, idleRpm: 1050, redlineRpm: 9200, gears: 6,
    harmonics: [0.5, 0.96, 0.78], forcedInduction: 'none', turboIntensity: 0,
    exhaustTone: 'screaming', popCrackle: 0.82, warmth: 0.62, stereoWidth: 0.62,
  },
  colossus_rs: {
    engineType: 'V8', basePitch: 42, idleRpm: 700, redlineRpm: 7000, gears: 6,
    harmonics: [0.95, 0.84, 0.34], forcedInduction: 'supercharger', turboIntensity: 0.72,
    exhaustTone: 'deep', popCrackle: 0.45, warmth: 0.74, stereoWidth: 0.58,
  },
  aurora_e: {
    engineType: 'Electric', basePitch: 135, idleRpm: 0, redlineRpm: 16000, gears: 1,
    harmonics: [0.2, 0.95, 0.68], forcedInduction: 'electric_inverter', turboIntensity: 0.9,
    exhaustTone: 'futuristic', popCrackle: 0, warmth: 0.12, stereoWidth: 0.7,
  },
  zenith_gtr: {
    engineType: 'V8', basePitch: 60, idleRpm: 950, redlineRpm: 8800, gears: 7,
    harmonics: [0.7, 0.94, 0.66], forcedInduction: 'twin_turbo', turboIntensity: 0.85,
    exhaustTone: 'raspy', popCrackle: 0.8, warmth: 0.64, stereoWidth: 0.68,
  },
  kronos_lm: {
    engineType: 'Hybrid', basePitch: 74, idleRpm: 1000, redlineRpm: 9600, gears: 7,
    harmonics: [0.54, 0.95, 0.78], forcedInduction: 'twin_turbo', turboIntensity: 0.75,
    exhaustTone: 'screaming', popCrackle: 0.68, warmth: 0.55, stereoWidth: 0.72,
  },
  vulcan_x: {
    engineType: 'V12', basePitch: 80, idleRpm: 980, redlineRpm: 9800, gears: 7,
    harmonics: [0.58, 0.98, 0.85], forcedInduction: 'none', turboIntensity: 0,
    exhaustTone: 'screaming', popCrackle: 0.78, warmth: 0.6, stereoWidth: 0.74,
  },
  nemesis_f1: {
    engineType: 'V10', basePitch: 112, idleRpm: 2200, redlineRpm: 13500, gears: 8,
    harmonics: [0.25, 1.0, 0.95], forcedInduction: 'none', turboIntensity: 0,
    exhaustTone: 'screaming', popCrackle: 0.85, warmth: 0.58, stereoWidth: 0.78,
  },
  eclipse_proto: {
    engineType: 'Hybrid', basePitch: 88, idleRpm: 1100, redlineRpm: 10500, gears: 8,
    harmonics: [0.48, 0.98, 0.88], forcedInduction: 'twin_turbo', turboIntensity: 0.88,
    exhaustTone: 'screaming', popCrackle: 0.85, warmth: 0.64, stereoWidth: 0.8,
  },
  sovereign_one: {
    engineType: 'V12', basePitch: 94, idleRpm: 1150, redlineRpm: 11200, gears: 8,
    harmonics: [0.62, 1.0, 0.94], forcedInduction: 'twin_turbo', turboIntensity: 0.92,
    exhaustTone: 'screaming', popCrackle: 0.92, warmth: 0.68, stereoWidth: 0.85,
  },
};

export function getCarSoundProfile(carId) {
  return CAR_SOUND_PROFILES[carId] || CAR_SOUND_PROFILES.apex_gt;
}
