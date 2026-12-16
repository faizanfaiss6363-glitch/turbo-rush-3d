// 30 Career Tracks + Race 31 Grand Endurance Finale

const THEMES = {
  coast: {
    skyColor: 0x7dd3fc,
    fogColor: 0xbae6fd,
    groundColor: 0xfde68a,
    outerWaterColor: 0x0284c7,
    curbColorA: 0xef4444,
    curbColorB: 0xf8fafc,
    bannerGradient: 'linear-gradient(90deg, #06b6d4, #facc15, #f97316)',
  },
  canyon: {
    skyColor: 0xfdba74,
    fogColor: 0xfed7aa,
    groundColor: 0xd97706,
    outerWaterColor: 0xb45309,
    curbColorA: 0x06b6d4,
    curbColorB: 0xec4899,
    bannerGradient: 'linear-gradient(90deg, #f97316, #ec4899, #8b5cf6)',
  },
  harbor: {
    skyColor: 0x93c5fd,
    fogColor: 0xdbeafe,
    groundColor: 0x94a3b8,
    outerWaterColor: 0x0369a1,
    curbColorA: 0xf59e0b,
    curbColorB: 0xf8fafc,
    bannerGradient: 'linear-gradient(90deg, #0284c7, #38bdf8, #f59e0b)',
  },
  desert: {
    skyColor: 0xfef08a,
    fogColor: 0xfde68a,
    groundColor: 0xeab308,
    outerWaterColor: 0xca8a04,
    curbColorA: 0xdc2626,
    curbColorB: 0xfef08a,
    bannerGradient: 'linear-gradient(90deg, #eab308, #dc2626, #f97316)',
  },
  forest: {
    skyColor: 0xa7f3d0,
    fogColor: 0xd1fae5,
    groundColor: 0x15803d,
    outerWaterColor: 0x065f46,
    curbColorA: 0xfacc15,
    curbColorB: 0x1e293b,
    bannerGradient: 'linear-gradient(90deg, #10b981, #059669, #facc15)',
  },
  city: {
    skyColor: 0x64748b,
    fogColor: 0x94a3b8,
    groundColor: 0x334155,
    outerWaterColor: 0x1e293b,
    curbColorA: 0x3b82f6,
    curbColorB: 0xf8fafc,
    bannerGradient: 'linear-gradient(90deg, #3b82f6, #6366f1, #22d3ee)',
  },
  industrial: {
    skyColor: 0x78716c,
    fogColor: 0xa8a29e,
    groundColor: 0x44403c,
    outerWaterColor: 0x292524,
    curbColorA: 0xf97316,
    curbColorB: 0x18181b,
    bannerGradient: 'linear-gradient(90deg, #f97316, #78716c, #ef4444)',
  },
  night_neon: {
    skyColor: 0x090d1e,
    fogColor: 0x111827,
    groundColor: 0x0f172a,
    outerWaterColor: 0x020617,
    curbColorA: 0xec4899,
    curbColorB: 0x22d3ee,
    bannerGradient: 'linear-gradient(90deg, #ec4899, #8b5cf6, #22d3ee)',
  },
  alpine: {
    skyColor: 0xcbd5e1,
    fogColor: 0xe2e8f0,
    groundColor: 0xf1f5f9,
    outerWaterColor: 0x475569,
    curbColorA: 0x0284c7,
    curbColorB: 0xf8fafc,
    bannerGradient: 'linear-gradient(90deg, #38bdf8, #e2e8f0, #0284c7)',
  },
  sunset_highway: {
    skyColor: 0xfb923c,
    fogColor: 0xfdba74,
    groundColor: 0x78350f,
    outerWaterColor: 0x0e7490,
    curbColorA: 0xf43f5e,
    curbColorB: 0xfef08a,
    bannerGradient: 'linear-gradient(90deg, #f43f5e, #fb923c, #facc15)',
  },
};

function generateLoopPoints(seed, radiusX, radiusZ, lobes, lobeAmp, jitter = 0.14) {
  const count = 14;
  const pts = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const wave = Math.sin(a * lobes + seed * 1.37) * lobeAmp;
    const wave2 = Math.cos(a * (lobes + 1) - seed * 0.71) * (lobeAmp * 0.45);
    const rScale = 1 + wave + wave2 + Math.sin(i * 2.3 + seed) * jitter * 0.3;
    const x = Math.round(Math.cos(a) * radiusX * rScale);
    const z = Math.round(-Math.sin(a) * radiusZ * rScale);
    pts.push([x, z]);
  }
  return pts;
}

const TRACK_SPECS = [
  { level: 1, id: 'level_01_sunset_coast', name: 'Sunset Coast Loop', sig: 'apex_gt', theme: 'coast', weather: 'sunny', timeOfDay: 'day', laps: 2, traffic: 10, minSpd: 18, maxSpd: 25, pace: 0.75, rx: 280, rz: 190, lobes: 2, amp: 0.14, prize: 450, sub: 'Tutorial 1/3: Wide coastal highway — learn throttle, steering, and clean passes.' },
  { level: 2, id: 'level_02_neon_canyon', name: 'Neon Canyon Sprint', sig: 'volt_drift', theme: 'canyon', weather: 'sunny', timeOfDay: 'sunset', laps: 2, traffic: 14, minSpd: 19, maxSpd: 28, pace: 0.79, rx: 295, rz: 215, lobes: 3, amp: 0.16, prize: 550, sub: 'Tutorial 2/3: Sweeping canyon bends — practice braking and near-miss combos.' },
  { level: 3, id: 'level_03_harbor_run', name: 'Harbor Freight Run', sig: 'solaris_s4', theme: 'harbor', weather: 'cloudy', timeOfDay: 'day', laps: 2, traffic: 16, minSpd: 20, maxSpd: 30, pace: 0.82, rx: 310, rz: 200, lobes: 2, amp: 0.18, prize: 650, sub: 'Tutorial 3/3: Dockside straights — test handbrake drifting & earn your first upgrade.' },
  { level: 4, id: 'level_04_rust_valley', name: 'Rust Valley Speedway', sig: 'brawler_v8', theme: 'desert', weather: 'sunny', timeOfDay: 'day', laps: 2, traffic: 20, minSpd: 22, maxSpd: 34, pace: 0.85, rx: 340, rz: 210, lobes: 2, amp: 0.14, prize: 620, sub: 'Long desert straightaways rewarding raw V8 top-end pull.' },
  { level: 5, id: 'level_05_pine_ridge', name: 'Pine Ridge Rally', sig: 'kestrel_rs', theme: 'forest', weather: 'light_rain', timeOfDay: 'day', laps: 2, traffic: 22, minSpd: 21, maxSpd: 32, pace: 0.86, rx: 300, rz: 245, lobes: 4, amp: 0.20, prize: 700, sub: 'Misty mountain timberland with slick wet corners.' },
  { level: 6, id: 'level_06_mirage_flats', name: 'Mirage Salt Flats', sig: 'mirage_gt', theme: 'desert', weather: 'sunny', timeOfDay: 'sunset', laps: 2, traffic: 22, minSpd: 24, maxSpd: 36, pace: 0.87, rx: 370, rz: 220, lobes: 2, amp: 0.15, prize: 780, sub: 'Blistering desert heat and wide-open high-speed sweepers.' },
  { level: 7, id: 'level_07_metro_ring', name: 'Metro Inner Ring', sig: 'lynx_turbo', theme: 'city', weather: 'cloudy', timeOfDay: 'day', laps: 2, traffic: 26, minSpd: 22, maxSpd: 33, pace: 0.88, rx: 290, rz: 260, lobes: 3, amp: 0.22, prize: 860, sub: 'Dense downtown traffic corridors and rapid 90-degree bends.' },
  { level: 8, id: 'level_08_foundry_loop', name: 'Foundry Industrial Loop', sig: 'titan_hauler', theme: 'industrial', weather: 'fog', timeOfDay: 'day', laps: 2, traffic: 25, minSpd: 21, maxSpd: 34, pace: 0.89, rx: 330, rz: 240, lobes: 3, amp: 0.18, prize: 940, sub: 'Heavy steelworks district shrouded in low industrial haze.' },
  { level: 9, id: 'level_09_midnight_bay', name: 'Midnight Bay Express', sig: 'cipher_z', theme: 'night_neon', weather: 'sunny', timeOfDay: 'night', laps: 2, traffic: 26, minSpd: 24, maxSpd: 36, pace: 0.90, rx: 345, rz: 235, lobes: 3, amp: 0.19, prize: 1020, sub: 'Neon-lit bayfront expressway under a crisp midnight sky.' },
  { level: 10, id: 'level_10_storm_pass', name: 'Storm Pass Ascent', sig: 'valkyrie_suv', theme: 'alpine', weather: 'heavy_rain', timeOfDay: 'day', laps: 2, traffic: 24, minSpd: 22, maxSpd: 34, pace: 0.91, rx: 320, rz: 265, lobes: 4, amp: 0.22, prize: 1120, sub: 'Driving rain and standing water across high mountain switchbacks.' },
  { level: 11, id: 'level_11_azure_cliffs', name: 'Azure Cliffs Highway', sig: 'cortina_gt', theme: 'coast', weather: 'sunny', timeOfDay: 'sunset', laps: 2, traffic: 26, minSpd: 25, maxSpd: 38, pace: 0.92, rx: 380, rz: 230, lobes: 3, amp: 0.17, prize: 1220, sub: 'Golden-hour coastal cliffs with fast flowing S-bends.' },
  { level: 12, id: 'level_12_redline_strip', name: 'Redline Drag Strip', sig: 'diablo_muscle', theme: 'sunset_highway', weather: 'sunny', timeOfDay: 'sunset', laps: 3, traffic: 26, minSpd: 26, maxSpd: 40, pace: 0.93, rx: 410, rz: 210, lobes: 2, amp: 0.12, prize: 1320, sub: 'Twin mega-straights built for brutal acceleration battles.' },
  { level: 13, id: 'level_13_timberline', name: 'Timberline Gorge', sig: 'stratos_evo', theme: 'forest', weather: 'light_rain', timeOfDay: 'day', laps: 3, traffic: 26, minSpd: 24, maxSpd: 36, pace: 0.94, rx: 330, rz: 270, lobes: 4, amp: 0.23, prize: 1420, sub: 'Technical forest hairpins demanding rally-grade traction.' },
  { level: 14, id: 'level_14_skybridge', name: 'Skybridge Overpass', sig: 'phantom_v6', theme: 'city', weather: 'cloudy', timeOfDay: 'sunset', laps: 3, traffic: 28, minSpd: 26, maxSpd: 40, pace: 0.95, rx: 390, rz: 250, lobes: 3, amp: 0.16, prize: 1550, sub: 'Elevated multi-lane city expressway with high-speed weaving.' },
  { level: 15, id: 'level_15_prism_circuit', name: 'Prism Grand Circuit', sig: 'hyperion_rs', theme: 'night_neon', weather: 'sunny', timeOfDay: 'night', laps: 3, traffic: 28, minSpd: 27, maxSpd: 42, pace: 0.96, rx: 375, rz: 275, lobes: 3, amp: 0.20, prize: 1700, sub: 'Qualifier finale! Complete Level 15 to unlock Online Racing.' },
  { level: 16, id: 'level_16_neon_dock', name: 'Neon Docklands', sig: 'nebula_r', theme: 'night_neon', weather: 'light_rain', timeOfDay: 'night', laps: 3, traffic: 30, minSpd: 26, maxSpd: 40, pace: 0.97, rx: 360, rz: 265, lobes: 4, amp: 0.21, prize: 1850, sub: 'Slick rain-soaked asphalt reflecting neon dockside towers.' },
  { level: 17, id: 'level_17_frost_peak', name: 'Frost Peak Pass', sig: 'glacier_awd', theme: 'alpine', weather: 'fog', timeOfDay: 'day', laps: 3, traffic: 28, minSpd: 25, maxSpd: 39, pace: 0.98, rx: 355, rz: 280, lobes: 4, amp: 0.22, prize: 2000, sub: 'Freezing alpine fog with reduced visibility and icy hairpins.' },
  { level: 18, id: 'level_18_iron_gorge', name: 'Iron Gorge Circuit', sig: 'vanguard_gt', theme: 'canyon', weather: 'cloudy', timeOfDay: 'day', laps: 3, traffic: 30, minSpd: 27, maxSpd: 42, pace: 0.99, rx: 395, rz: 260, lobes: 3, amp: 0.19, prize: 2150, sub: 'Deep canyon walls and late-braking downhill zones.' },
  { level: 19, id: 'level_19_scorpion_dunes', name: 'Scorpion Dunes Run', sig: 'scorpion_sv', theme: 'desert', weather: 'sunny', timeOfDay: 'day', laps: 3, traffic: 30, minSpd: 28, maxSpd: 44, pace: 1.00, rx: 420, rz: 255, lobes: 3, amp: 0.18, prize: 2300, sub: 'Scorching desert highway with aggressive high-speed traffic.' },
  { level: 20, id: 'level_20_obsidian_tunnel', name: 'Obsidian Night Loop', sig: 'spectre_v10', theme: 'night_neon', weather: 'sunny', timeOfDay: 'night', laps: 3, traffic: 32, minSpd: 28, maxSpd: 44, pace: 1.01, rx: 405, rz: 285, lobes: 4, amp: 0.20, prize: 2500, sub: 'Fast nocturnal circuit with razor-thin overtaking windows.' },
  { level: 21, id: 'level_21_crown_boulevard', name: 'Crown Boulevard', sig: 'monarch_coupe', theme: 'city', weather: 'sunny', timeOfDay: 'sunset', laps: 3, traffic: 34, minSpd: 28, maxSpd: 45, pace: 1.02, rx: 430, rz: 270, lobes: 3, amp: 0.16, prize: 2700, sub: 'Downtown luxury avenue packed with fast commuter traffic.' },
  { level: 22, id: 'level_22_thunder_basin', name: 'Thunder Basin', sig: 'tempest_gt3', theme: 'industrial', weather: 'thunderstorm', timeOfDay: 'night', laps: 3, traffic: 32, minSpd: 27, maxSpd: 43, pace: 1.03, rx: 395, rz: 295, lobes: 4, amp: 0.22, prize: 2900, sub: 'Lightning storms and torrential rain test GT3 downforce.' },
  { level: 23, id: 'level_23_reactor_zone', name: 'Reactor Perimeter', sig: 'colossus_rs', theme: 'industrial', weather: 'heavy_rain', timeOfDay: 'day', laps: 3, traffic: 34, minSpd: 28, maxSpd: 44, pace: 1.04, rx: 410, rz: 290, lobes: 3, amp: 0.19, prize: 3100, sub: 'Heavy industrial traffic and brutal wet-weather braking zones.' },
  { level: 24, id: 'level_24_solar_express', name: 'Solar Expressway', sig: 'aurora_e', theme: 'sunset_highway', weather: 'sunny', timeOfDay: 'day', laps: 3, traffic: 34, minSpd: 30, maxSpd: 47, pace: 1.05, rx: 450, rz: 275, lobes: 2, amp: 0.15, prize: 3350, sub: 'Ultra-fast solar corridor built for instant electric torque.' },
  { level: 25, id: 'level_25_zenith_switchbacks', name: 'Zenith Switchbacks', sig: 'zenith_gtr', theme: 'alpine', weather: 'light_rain', timeOfDay: 'sunset', laps: 3, traffic: 32, minSpd: 28, maxSpd: 44, pace: 1.06, rx: 385, rz: 315, lobes: 5, amp: 0.24, prize: 3600, sub: 'Relentless high-altitude switchbacks with zero room for error.' },
  { level: 26, id: 'level_26_le_mans_bay', name: 'Endurance Bay Circuit', sig: 'kronos_lm', theme: 'coast', weather: 'cloudy', timeOfDay: 'sunset', laps: 3, traffic: 34, minSpd: 30, maxSpd: 48, pace: 1.07, rx: 465, rz: 295, lobes: 3, amp: 0.17, prize: 3850, sub: 'Long prototype-speed coastal straights and heavy braking chicanes.' },
  { level: 27, id: 'level_27_caldera_ring', name: 'Caldera Rim', sig: 'vulcan_x', theme: 'canyon', weather: 'sunny', timeOfDay: 'sunset', laps: 3, traffic: 35, minSpd: 31, maxSpd: 49, pace: 1.08, rx: 455, rz: 310, lobes: 4, amp: 0.19, prize: 4100, sub: 'Volcanic rim circuit with blistering corner exit speeds.' },
  { level: 28, id: 'level_28_apex_autodromo', name: 'Apex Autodromo', sig: 'nemesis_f1', theme: 'city', weather: 'sunny', timeOfDay: 'day', laps: 3, traffic: 34, minSpd: 31, maxSpd: 50, pace: 1.09, rx: 440, rz: 320, lobes: 4, amp: 0.21, prize: 4400, sub: 'Grand Prix-grade street circuit built for maximum G-force.' },
  { level: 29, id: 'level_29_eclipse_highway', name: 'Eclipse Stormway', sig: 'eclipse_proto', theme: 'night_neon', weather: 'thunderstorm', timeOfDay: 'night', laps: 3, traffic: 36, minSpd: 32, maxSpd: 51, pace: 1.11, rx: 475, rz: 315, lobes: 3, amp: 0.18, prize: 4750, sub: 'Pitch-black thunderstorm expressway with relentless elite rivals.' },
  { level: 30, id: 'level_30_sovereign_summit', name: 'Sovereign Summit', sig: 'sovereign_one', theme: 'sunset_highway', weather: 'heavy_rain', timeOfDay: 'sunset', laps: 3, traffic: 36, minSpd: 33, maxSpd: 52, pace: 1.13, rx: 485, rz: 330, lobes: 4, amp: 0.20, prize: 5200, sub: 'The 30th career crown event. Beat this to enter the Grand Finale.' },
];

export const TRACKS = [
  ...TRACK_SPECS.map((s) => {
    const themeObj = THEMES[s.theme] || THEMES.coast;
    return {
      id: s.id,
      level: s.level,
      isFinale: false,
      name: s.name,
      subtitle: s.sub,
      theme: s.theme,
      weather: s.weather,
      timeOfDay: s.timeOfDay,
      signatureCarId: s.sig,
      laps: s.laps,
      trafficCount: s.traffic,
      trafficMinSpeed: s.minSpd,
      trafficMaxSpeed: s.maxSpd,
      rivalPace: s.pace,
      prizes: [
        s.prize,
        Math.round(s.prize * 0.65),
        Math.round(s.prize * 0.42),
        Math.round(s.prize * 0.24),
      ],
      bannerGradient: themeObj.bannerGradient,
      skyColor: themeObj.skyColor,
      fogColor: themeObj.fogColor,
      groundColor: themeObj.groundColor,
      outerWaterColor: themeObj.outerWaterColor,
      curbColorA: themeObj.curbColorA,
      curbColorB: themeObj.curbColorB,
      roadHalfWidth: Math.max(9.8, 11.8 - s.level * 0.05),
      points: generateLoopPoints(s.level * 3 + 1, s.rx, s.rz, s.lobes, s.amp),
    };
  }),
  // RACE 31 — GRAND ENDURANCE FINALE
  {
    id: 'level_31_grand_finale',
    level: 31,
    isFinale: true,
    name: 'Apex Endurance Grand Finale',
    subtitle: 'Race 31: The ultimate 5-lap cross-region endurance gauntlet. Win to unlock Open-World Mode.',
    theme: 'night_neon',
    weather: 'thunderstorm',
    timeOfDay: 'night',
    signatureCarId: null, // No single car rigged; player must bring a fully upgraded top-tier car & skill
    laps: 5,
    trafficCount: 40,
    trafficMinSpeed: 33,
    trafficMaxSpeed: 54,
    rivalPace: 1.18,
    prizes: [12000, 7500, 4500, 2500],
    bannerGradient: 'linear-gradient(90deg, #facc15, #ef4444, #8b5cf6)',
    skyColor: 0x050816,
    fogColor: 0x0f172a,
    groundColor: 0x0f172a,
    outerWaterColor: 0x020617,
    curbColorA: 0xfacc15,
    curbColorB: 0xef4444,
    roadHalfWidth: 10.5,
    points: [
      [0, 0],
      [260, -25],
      [480, -135],
      [590, -320],
      [510, -520],
      [280, -610],
      [75, -510],
      [-140, -630],
      [-390, -560],
      [-550, -370],
      [-510, -140],
      [-340, -25],
      [-180, 45],
    ],
  },
];

export function getTrackById(id) {
  return TRACKS.find((t) => t.id === id) || TRACKS[0];
}
