# Turbo Rush 3D

An original 3D open-world racing and car-thief game built with **Three.js** and **Vite**.

## Getting Started

1. Install dependencies:
   ```bash
   npm install
   ```
2. Start the development server:
   ```bash
   npm run dev
   ```
3. Build for production:
   ```bash
   npm run build
   ```

## Implemented Systems

- **30-Level Career + Race 31 Grand Finale** (`src/data/tracks.js`): 30 distinct tracks across 10 visual themes (Coast, Canyon, Harbor, Desert, Forest, City, Industrial, Night Neon, Alpine, Sunset Highway) with progressive weather, time-of-day lighting, traffic, and AI rivals, culminating in **Race 31: Apex Endurance Grand Finale** (5 laps).
- **30 Distinct Cars & Signature Home-Track Pairing** (`src/data/cars.js`, `src/game/CarFactory.js`): 10 procedural body styles (`coupe`, `hatch`, `sedan`, `muscle`, `rally`, `super`, `hyper`, `suv`, `truck`, `openwheel`), each paired 1-to-1 with a home track where it holds a transparent performance advantage. Unlocking cars requires repeat wins on their home track plus Distance Mode progress.
- **6 Workshop Upgrades & Car Condition** (`src/data/upgrades.js`): Engine & Induction, Transmission & Gearset, Tires & Compound, Carbon-Ceramic Brakes, Suspension & Aero, and Reinforced Chassis, plus collision damage and garage repairs.
- **Driving, Cameras & Weather** (`src/game/PlayerCar.js`, `src/game/GameEngine.js`): Chase & Cockpit cameras (`V` or HUD button), dynamic headlights at night/rain/fog, wet-road reflections, rain particles, lightning flashes, tire drift smoke, and Graphics/Audio settings presets (`Low` to `Cinematic`).
- **Distance Mode** (`src/game/GameEngine.js`): Replayable endless highway survival mode scaling difficulty to `max(1, highestCompletedLevel - 2)` with anti-exploit credit caps.
- **Open-World Car-Thief Mode (Unlocked after Race 31)** (`src/game/OpenWorldSystem.js`): Connected 3D city & coastal world with on-foot character controller (`WASD`, `Shift` sprint, `Space` jump, `C` crouch, `F` enter/exit vehicles), stealable cars, car-focused missions, and a 1–5 star Police Wanted system with the **10-second stopped-car Busted countdown** during active pursuits.
- **Project Sentinel Anti-Cheat** (`src/data/rulesRegistry.js`, `src/security/SentinelMonitor.js`): Central versioned Game Rules & Physics Registry and 6-stage validation pipeline.
- **Backend Architecture (`netlify/functions/`, `db/schema.sql`, `SETUP_BACKEND.md`)**: Serverless API endpoints for globally unique player display names, Global Distance Mode Leaderboard, Online Racing matchmaking (2–5 humans + bot fill), Sentinel verification, and the hidden server-authenticated Owner-Only Developer Portal (`Ctrl+Shift+O` or `#owner-portal`).

## Pending / Backend Configuration Required

- **Online Racing, Global Distance Leaderboard, and Owner Portal** require configuring PostgreSQL (`DATABASE_URL`), `JWT_SECRET`, and `OWNER_ADMIN_TOKEN` in your Netlify environment (see `SETUP_BACKEND.md`). Without those environment variables, the client honestly reports that the live backend is unconfigured and does not fabricate online players or global rankings.
