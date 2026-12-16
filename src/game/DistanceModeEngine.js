import * as THREE from 'three';
import { createPlayerCar, createSimpleVehicle } from './CarFactory.js';
import { DISTANCE_SCORING_RULES } from '../data/rulesRegistry.js';

const ROAD_HALF_WIDTH = 11.2;
const LANE_CENTERS = [-7.8, -2.6, 2.6, 7.8];
const CHUNK_LEN = 120;
const CHUNK_COUNT = 7;

function makeHighwayTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#1c2129';
  ctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 4200; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const v = 22 + Math.floor(Math.random() * 22);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Outer shoulder lines
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(14, 0, 8, 512);
  ctx.fillRect(490, 0, 8, 512);

  // Center double yellow
  ctx.fillStyle = '#eab308';
  ctx.fillRect(250, 0, 4, 512);
  ctx.fillRect(258, 0, 4, 512);

  // Dashed lane lines
  ctx.fillStyle = 'rgba(241, 245, 249, 0.8)';
  for (let y = 12; y < 512; y += 64) {
    ctx.fillRect(132, y, 5, 34);
    ctx.fillRect(375, y, 5, 34);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 5);
  return tex;
}

export class DistanceModeEngine {
  constructor(scene, carDef, effectiveStats, saveManager, soundManager, callbacks) {
    this.scene = scene;
    this.carDef = carDef;
    this.stats = effectiveStats;
    this.save = saveManager;
    this.sound = soundManager;
    this.callbacks = callbacks;

    this.group = new THREE.Group();
    this.active = false;
    this.cameraMode = 'chase';

    // Player physics on endless +Z highway
    this.pos = new THREE.Vector3(2.6, 0, 0);
    this.yaw = 0;
    this.speed = 0;
    this.lateralVel = 0;
    this.steerAngle = 0;
    this.drifting = false;
    this.bodyPitch = 0;
    this.bodyRoll = 0;
    this.shakeIntensity = 0;

    // Durability / HP
    this.maxHealth = 100;
    this.health = 100;

    // Progress & scoring
    this.elapsedSec = 0;
    this.distanceMeters = 0;
    this.score = 0;
    this.nearMissCount = 0;
    this.nearMissCombo = 0;
    this.comboTimer = 0;
    this.cleanDriveTimer = 0;

    // Streaming chunks & obstacles
    this.chunks = [];
    this.obstacles = []; // { type: 'traffic'|'barrier'|'narrow', mesh, x, z, hw, hd, speed, passed, nearMissed }
    this.nextSpawnZ = 140;
    this.roadTex = makeHighwayTexture();

    // Camera state
    this.camPos = new THREE.Vector3(2.6, 4, -8);
    this.camLook = new THREE.Vector3(2.6, 1, 12);
  }

  start(cameraMode = 'chase') {
    this.cleanup();
    this.active = true;
    this.cameraMode = cameraMode;
    this.scene.add(this.group);

    this.buildPlayer();
    this.buildStreamingChunks();
    this.nextSpawnZ = 135;

    // Pre-populate visible obstacles ahead
    while (this.nextSpawnZ < 320) {
      this.spawnFairObstaclePattern();
    }
    this.sound.setCarClass(this.carDef.carClass);
    this.sound.startEngine();
    this.sound.startMusic();
  }

  cleanup() {
    this.active = false;
    this.scene.remove(this.group);
    while (this.group.children.length > 0) {
      this.group.remove(this.group.children[0]);
    }
    this.chunks = [];
    this.obstacles = [];
  }

  setCameraMode(mode) {
    this.cameraMode = mode;
    if (this.visual) {
      const isCockpit = mode === 'cockpit';
      this.visual.exterior.visible = !isCockpit;
      this.visual.cockpit.visible = isCockpit;
    }
  }

  buildPlayer() {
    this.visual = createPlayerCar(this.carDef, this.save.getCarColor(this.carDef));
    this.mesh = this.visual.root;
    this.setCameraMode(this.cameraMode);
    this.group.add(this.mesh);
  }

  buildStreamingChunks() {
    const roadMat = new THREE.MeshStandardMaterial({ map: this.roadTex, roughness: 0.72 });
    const groundMat = new THREE.MeshStandardMaterial({ color: 0x262d36, roughness: 0.95 });
    const railMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.65, roughness: 0.35 });
    const postMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.6 });
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xfef9c3 });

    for (let i = 0; i < CHUNK_COUNT; i++) {
      const chunk = new THREE.Group();
      const zStart = (i - 1) * CHUNK_LEN;
      chunk.position.z = zStart;

      const road = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_HALF_WIDTH * 2, CHUNK_LEN), roadMat);
      road.rotation.x = -Math.PI / 2;
      road.position.set(0, 0.01, CHUNK_LEN / 2);
      road.receiveShadow = true;
      chunk.add(road);

      const ground = new THREE.Mesh(new THREE.PlaneGeometry(240, CHUNK_LEN), groundMat);
      ground.rotation.x = -Math.PI / 2;
      ground.position.set(0, -0.05, CHUNK_LEN / 2);
      ground.receiveShadow = true;
      chunk.add(ground);

      // Guardrails
      [-ROAD_HALF_WIDTH - 0.5, ROAD_HALF_WIDTH + 0.5].forEach((gx) => {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.65, CHUNK_LEN), railMat);
        rail.position.set(gx, 0.55, CHUNK_LEN / 2);
        chunk.add(rail);
      });

      // Streetlights & roadside scenery every 40m
      const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.9 });
      const leafMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.85 });
      const bldgMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7, metalness: 0.25 });
      const winMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });

      for (let lz = 20; lz < CHUNK_LEN; lz += 40) {
        [-1, 1].forEach((side) => {
          const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 6.2, 6), postMat);
          pole.position.set(side * (ROAD_HALF_WIDTH + 1.4), 3.1, lz);
          chunk.add(pole);

          const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.16, 0.35), lampMat);
          lamp.position.set(side * (ROAD_HALF_WIDTH + 0.8), 6.15, lz);
          chunk.add(lamp);

          // Roadside trees
          const treeX = side * (ROAD_HALF_WIDTH + 6.5 + ((lz + i * 17) % 5));
          const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 2.2, 6), trunkMat);
          trunk.position.set(treeX, 1.1, lz + 10);
          chunk.add(trunk);
          const crown = new THREE.Mesh(new THREE.ConeGeometry(1.7, 4.2, 7), leafMat);
          crown.position.set(treeX, 3.8, lz + 10);
          chunk.add(crown);
        });
      }

      // Distant highway skyline buildings (1 pair per chunk)
      [-1, 1].forEach((side, sIdx) => {
        const bh = 14 + ((i + sIdx) % 3) * 8;
        const bw = 9 + ((i + sIdx) % 2) * 4;
        const bldg = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, 14), bldgMat);
        bldg.position.set(side * (ROAD_HALF_WIDTH + 22), bh * 0.5 - 0.05, CHUNK_LEN * 0.5);
        chunk.add(bldg);

        const strip = new THREE.Mesh(new THREE.BoxGeometry(0.3, bh * 0.72, 10), winMat);
        strip.position.set(side * (ROAD_HALF_WIDTH + 22 - bw * 0.5 - 0.1), bh * 0.5, CHUNK_LEN * 0.5);
        chunk.add(strip);
      });

      // Overhead highway gantry arch on every other chunk
      if (i % 2 === 0) {
        [-ROAD_HALF_WIDTH - 0.8, ROAD_HALF_WIDTH + 0.8].forEach((px) => {
          const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.45, 7.6, 0.45), postMat);
          pillar.position.set(px, 3.8, 12);
          chunk.add(pillar);
        });
        const beam = new THREE.Mesh(new THREE.BoxGeometry(ROAD_HALF_WIDTH * 2 + 2.2, 0.9, 0.5), postMat);
        beam.position.set(0, 7.4, 12);
        chunk.add(beam);
        const sign = new THREE.Mesh(
          new THREE.BoxGeometry(9.5, 1.7, 0.25),
          new THREE.MeshStandardMaterial({ color: 0x065f46, roughness: 0.5 })
        );
        sign.position.set(0, 7.4, 11.7);
        chunk.add(sign);
      }

      this.group.add(chunk);
      this.chunks.push({ group: chunk, zStart });
    }
  }

  createBarrierMesh(width = 4.2) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(width, 1.05, 1.1),
      new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.85 })
    );
    body.position.y = 0.52;
    body.castShadow = true;
    g.add(body);

    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(width + 0.04, 0.28, 1.14),
      new THREE.MeshStandardMaterial({ color: 0xf97316, emissive: 0xea580c, emissiveIntensity: 0.45 })
    );
    stripe.position.y = 0.85;
    g.add(stripe);

    // Warning beacons
    [-width * 0.38, width * 0.38].forEach((bx) => {
      const beacon = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.2, 0.24),
        new THREE.MeshBasicMaterial({ color: 0xfacc15 })
      );
      beacon.position.set(bx, 1.15, 0);
      g.add(beacon);
    });
    return g;
  }

  spawnFairObstaclePattern() {
    const km = this.distanceMeters / 1000;
    // Difficulty scales smoothly with distance: tighter spacing & faster traffic
    const difficulty = Math.min(1.0, km / 6.0);
    const spacing = 92 - difficulty * 46; // 92m down to 46m
    const z = this.nextSpawnZ;
    this.nextSpawnZ += spacing + Math.random() * 22;

    const roll = Math.random();
    const shuffledLanes = [...LANE_CENTERS].sort(() => Math.random() - 0.5);

    if (roll < 0.42) {
      // Moving Traffic (1 to 2 vehicles, always leaving 2+ lanes open)
      const count = difficulty > 0.35 && Math.random() < 0.55 ? 2 : 1;
      for (let i = 0; i < count; i++) {
        const laneX = shuffledLanes[i];
        const types = ['sedan', 'van', 'truck'];
        const t = types[Math.floor(Math.random() * types.length)];
        const colors = [0x334155, 0x475569, 0x1e3a8a, 0x7f1d1d, 0x14532d, 0xe2e8f0];
        const vis = createSimpleVehicle({
          type: t,
          color: colors[Math.floor(Math.random() * colors.length)],
        });
        const tz = z + i * 16;
        vis.group.position.set(laneX, 0, tz);
        this.group.add(vis.group);
        this.obstacles.push({
          type: 'traffic',
          mesh: vis.group,
          x: laneX,
          z: tz,
          hw: vis.width * 0.48,
          hd: vis.length * 0.48,
          speed: 18 + difficulty * 16 + Math.random() * 6,
          passed: false,
          nearMissed: false,
        });
      }
    } else if (roll < 0.74) {
      // Roadblock / Construction Barrier (blocks 1 or 2 lanes, NEVER all 4)
      const blockCount = difficulty > 0.25 && Math.random() < 0.6 ? 2 : 1;
      for (let i = 0; i < blockCount; i++) {
        const laneX = shuffledLanes[i];
        const bMesh = this.createBarrierMesh(4.4);
        bMesh.position.set(laneX, 0, z);
        this.group.add(bMesh);
        this.obstacles.push({
          type: 'barrier',
          mesh: bMesh,
          x: laneX,
          z,
          hw: 2.2,
          hd: 0.65,
          speed: 0,
          passed: false,
          nearMissed: false,
        });
      }
    } else {
      // Narrow Gap / Chicane: blocks 2 outer or 2 inner lanes, leaving a clear gap
      const gapIdx = Math.floor(Math.random() * 4);
      const blocked = LANE_CENTERS.filter((_, idx) => idx !== gapIdx && idx !== (gapIdx + 1) % 4).slice(0, 2);
      blocked.forEach((laneX) => {
        const bMesh = this.createBarrierMesh(4.5);
        bMesh.position.set(laneX, 0, z);
        this.group.add(bMesh);
        this.obstacles.push({
          type: 'narrow',
          mesh: bMesh,
          x: laneX,
          z,
          hw: 2.25,
          hd: 0.65,
          speed: 0,
          passed: false,
          nearMissed: false,
        });
      });
    }
  }

  update(dt, input, camera) {
    if (!this.active) return;

    this.elapsedSec += dt;
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.nearMissCombo = 0;
    }

    const throttle = input.up ? 1 : 0;
    const brake = input.down ? 1 : 0;
    const steerInput = (input.left ? 1 : 0) - (input.right ? 1 : 0);
    const handbrake = Boolean(input.handbrake);

    const sens = this.save.getSteeringSensitivity ? this.save.getSteeringSensitivity() : 1.0;
    this.steerAngle += (steerInput - this.steerAngle) * Math.min(1, dt * 14);

    // Distance-based speed boost challenge (+up to 15% top speed at high distance)
    const km = this.distanceMeters / 1000;
    const distanceSpeedScale = 1 + Math.min(0.15, km * 0.02);
    const effectiveTopSpeed = this.stats.topSpeed * distanceSpeedScale;

    if (throttle > 0) {
      const ratio = Math.max(0, this.speed) / effectiveTopSpeed;
      const pull = this.stats.accel * Math.max(0.24, 1.08 - ratio * 0.84);
      this.speed += pull * dt;
    } else if (brake > 0) {
      this.speed -= (this.speed > 1.5 ? 48 * (this.stats.braking || 1) : 18) * dt;
    } else {
      this.speed = Math.max(0, this.speed - 9.5 * dt);
    }

    if (handbrake && this.speed > 4) {
      this.speed -= 16 * dt;
    }
    this.speed = Math.max(-14, Math.min(effectiveTopSpeed, this.speed));

    const speedFactor = Math.min(1, Math.abs(this.speed) / 10);
    const revSign = this.speed >= -0.2 ? 1 : -1;
    this.drifting = Boolean(handbrake && Math.abs(this.speed) > 14 && Math.abs(steerInput) > 0.1);

    // Crisp direct highway lateral control: moves cleanly while held, stops sideways drift immediately on release
    const lateralSpeed = 13.5 * sens * this.stats.handling * speedFactor * (this.drifting ? 1.25 : 1.0) * revSign;
    this.pos.x += steerInput * lateralSpeed * dt;
    this.pos.z += this.speed * dt;
    this.distanceMeters = Math.max(this.distanceMeters, this.pos.z);

    // Visual-only subtle yaw tilt (snaps back straight immediately when released)
    const targetYaw = steerInput * 0.18 * speedFactor * revSign;
    this.yaw += (targetYaw - this.yaw) * Math.min(1, dt * (Math.abs(steerInput) > 0.05 ? 10 : 16));

    // Guardrail collision (gentle scrape penalty)
    const maxX = ROAD_HALF_WIDTH - 1.1;
    if (Math.abs(this.pos.x) > maxX) {
      this.pos.x = Math.sign(this.pos.x) * maxX;
      this.yaw *= -0.25;
      this.speed *= 0.88;
      this.applyCrashDamage(8);
    }

    // Stream road chunks ahead
    const minNeededZ = this.pos.z - CHUNK_LEN;
    let maxZ = -Infinity;
    for (const c of this.chunks) {
      if (c.zStart + CHUNK_LEN > maxZ) maxZ = c.zStart + CHUNK_LEN;
    }
    for (const c of this.chunks) {
      if (c.zStart + CHUNK_LEN < minNeededZ) {
        c.zStart = maxZ;
        c.group.position.z = c.zStart;
        maxZ += CHUNK_LEN;
      }
    }

    // Spawn obstacles far enough ahead to react
    while (this.nextSpawnZ < this.pos.z + 250) {
      this.spawnFairObstaclePattern();
    }

    // Update obstacles & check collisions / near-misses
    this.cleanDriveTimer += dt;
    this.score += Math.max(0, this.speed) * dt * DISTANCE_SCORING_RULES.basePointsPerMeter;
    if (this.cleanDriveTimer > 3) {
      this.score += DISTANCE_SCORING_RULES.cleanDriveBonusPerSec * dt;
    }

    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const ob = this.obstacles[i];
      if (ob.speed > 0) {
        ob.z += ob.speed * dt;
        ob.mesh.position.z = ob.z;
      }

      // Remove behind player
      if (ob.z < this.pos.z - 40) {
        this.group.remove(ob.mesh);
        this.obstacles.splice(i, 1);
        continue;
      }

      const dx = Math.abs(this.pos.x - ob.x);
      const dz = Math.abs(this.pos.z - ob.z);
      const hitX = ob.hw + 0.92;
      const hitZ = ob.hd + 2.05;

      if (dx < hitX && dz < hitZ) {
        // Collision!
        this.nearMissCombo = 0;
        this.cleanDriveTimer = 0;
        const relSpeed = Math.abs(this.speed - ob.speed);
        // High-speed head-on impact or barrier hit deals heavy damage
        const dmg = ob.type === 'traffic' ? Math.max(25, relSpeed * 1.4) : Math.max(45, relSpeed * 1.8);
        this.speed *= 0.35;
        this.pos.z -= 2.5;
        this.applyCrashDamage(dmg);
        if (ob.type !== 'traffic') {
          this.group.remove(ob.mesh);
          this.obstacles.splice(i, 1);
        }
        if (this.health <= 0) {
          this.endRun(true);
          return;
        }
      } else if (!ob.nearMissed && dz < hitZ + 1.4 && dx < hitX + 1.55 && this.speed > 20) {
        ob.nearMissed = true;
        this.nearMissCount += 1;
        this.nearMissCombo = Math.min(4, this.nearMissCombo + 1);
        this.comboTimer = 4.0;
        const pts = DISTANCE_SCORING_RULES.nearMissPoints * this.nearMissCombo;
        this.score += pts;
        this.sound.playNearMiss();
        this.callbacks.onToast?.(`NEAR MISS x${this.nearMissCombo}! +${pts} PTS`, 'nearmiss');
      }
    }

    // Visual sync (wheels, turn signals, brake lights, suspension)
    this.syncVisuals(dt, throttle, brake, steerInput, handbrake, effectiveTopSpeed);
    this.updateCamera(dt, camera, effectiveTopSpeed);
    this.sound.updateEngine(this.speed / effectiveTopSpeed, true, this.cameraMode === 'cockpit');

    const bestKm = Math.max(this.save.data.distanceStats.bestKm || 0, Math.round((this.distanceMeters / 1000) * 100) / 100);
    const estCredits = Math.min(
      DISTANCE_SCORING_RULES.maxCreditsPerRun,
      Math.floor((this.score / 1000) * DISTANCE_SCORING_RULES.creditsPer1000Score)
    );

    this.callbacks.onHudUpdate?.({
      mode: 'distance',
      speedKmh: Math.round(Math.abs(this.speed) * 3.6),
      speedRatio: Math.min(1, Math.abs(this.speed) / effectiveTopSpeed),
      distanceKm: (this.distanceMeters / 1000).toFixed(2),
      bestKm: bestKm.toFixed(2),
      distanceScore: Math.round(this.score),
      time: this.elapsedSec,
      raceCredits: estCredits,
      drifting: this.drifting,
      conditionPct: Math.max(0, Math.round(this.health)),
    });
  }

  applyCrashDamage(dmg) {
    this.health = Math.max(0, this.health - dmg);
    this.shakeIntensity = Math.min(0.8, this.shakeIntensity + dmg * 0.02);
    this.sound.playCrash();
    this.callbacks.onToast?.(`CRASH! HP ${Math.round(this.health)}%`, 'crash');
    if (this.visual?.paintMat) {
      const ratio = 1 - this.health / this.maxHealth;
      this.visual.paintMat.roughness = Math.min(0.68, 0.18 + ratio * 0.45);
    }
  }

  syncVisuals(dt, throttle, brake, steerInput, handbrake, effectiveTopSpeed) {
    this.mesh.position.copy(this.pos);
    this.mesh.rotation.y = this.yaw;

    const targetPitch = throttle > 0 ? -0.022 : brake > 0 ? 0.034 : 0;
    const targetRoll = -this.steerAngle * 0.045;
    this.bodyPitch += (targetPitch - this.bodyPitch) * Math.min(1, dt * 8);
    this.bodyRoll += (targetRoll - this.bodyRoll) * Math.min(1, dt * 9);
    this.visual.chassisGroup.rotation.x = this.bodyPitch;
    this.visual.chassisGroup.rotation.z = this.bodyRoll;

    const wheelSpin = (this.speed * dt) / 0.37;
    this.visual.wheels.forEach((w, idx) => {
      w.spinGroup.rotation.x += wheelSpin;
      if (idx < 2) w.pivotGroup.rotation.y = this.steerAngle * 0.45;
    });

    this.visual.tailMat.emissiveIntensity = brake || handbrake ? 2.8 : 0.9;
    const blinkOn = Math.floor(performance.now() / 320) % 2 === 0;
    if (this.visual.turnLeftMat && this.visual.turnRightMat) {
      const leftActive = steerInput > 0.25 && blinkOn;
      const rightActive = steerInput < -0.25 && blinkOn;
      this.visual.turnLeftMat.emissiveIntensity = leftActive ? 5.5 : 0.05;
      this.visual.turnRightMat.emissiveIntensity = rightActive ? 5.5 : 0.05;
      this.visual.turnLeftMat.color.setHex(leftActive ? 0xffb703 : 0x3b1a04);
      this.visual.turnRightMat.color.setHex(rightActive ? 0xffb703 : 0x3b1a04);
    }

    this.visual.steeringWheel.rotation.z = -this.steerAngle * 0.95;
    this.visual.speedFillBar.scale.x = Math.min(1, Math.max(0.04, Math.abs(this.speed) / effectiveTopSpeed));
  }

  updateCamera(dt, camera, effectiveTopSpeed) {
    const fwd = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const right = new THREE.Vector3(-Math.cos(this.yaw), 0, Math.sin(this.yaw));

    if (this.cameraMode === 'cockpit') {
      const eye = this.pos.clone().addScaledVector(right, -0.22).addScaledVector(fwd, 0.04);
      eye.y = 1.18;
      const tgt = eye.clone().addScaledVector(fwd, 32);
      tgt.y = 1.02;
      camera.position.copy(eye);
      camera.lookAt(tgt);
      const aspectBoost = camera.aspect < 1 ? Math.min(18, (1 - camera.aspect) * 28) : 0;
      const targetFov = 68 + aspectBoost + Math.min(10, Math.abs(this.speed) * 0.12);
      camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 8);
      camera.updateProjectionMatrix();
      return;
    }

    const ratio = Math.min(1, Math.abs(this.speed) / effectiveTopSpeed);
    const desiredPos = this.pos.clone().addScaledVector(fwd, -(7.6 + ratio * 1.4));
    desiredPos.y = 3.3 + ratio * 0.35;
    const desiredLook = this.pos.clone().addScaledVector(fwd, 12);
    desiredLook.y = 1.15;

    this.camPos.lerp(desiredPos, 1 - Math.exp(-9.5 * dt));
    this.camLook.lerp(desiredLook, 1 - Math.exp(-13 * dt));
    camera.position.copy(this.camPos);
    if (this.shakeIntensity > 0.01) {
      camera.position.x += (Math.random() - 0.5) * this.shakeIntensity;
      camera.position.y += (Math.random() - 0.5) * this.shakeIntensity * 0.6;
      this.shakeIntensity *= Math.exp(-9 * dt);
    }
    camera.lookAt(this.camLook);
    const aspectBoost = camera.aspect < 1 ? Math.min(18, (1 - camera.aspect) * 28) : 0;
    const targetFov = 62 + aspectBoost + ratio * 12;
    camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 7);
    camera.updateProjectionMatrix();
  }

  endRun(crashed = false) {
    this.active = false;
    this.callbacks.onDistanceRunEnded?.({
      crashed,
      distanceMeters: this.distanceMeters,
      elapsedSec: this.elapsedSec,
      nearMisses: this.nearMissCount,
      score: Math.round(this.score),
    });
  }
}
