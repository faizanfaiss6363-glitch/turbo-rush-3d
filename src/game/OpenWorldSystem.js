import * as THREE from 'three';
import { createPlayerCar, createSimpleVehicle, createPoliceCar } from './CarFactory.js';
import { CARS } from '../data/cars.js';
import { CHARACTER_LIMITS, POLICE_RULES } from '../data/rulesRegistry.js';

const DISTRICTS = [
  { name: 'Downtown Core', x: 0, z: 0, color: 0x1e293b },
  { name: 'Harbor Docks', x: 340, z: -260, color: 0x0f766e },
  { name: 'Industrial Yard', x: -340, z: -260, color: 0x57534e },
  { name: 'Sunset Beach', x: 360, z: 280, color: 0xfde68a },
  { name: 'Suburban Heights', x: -320, z: 260, color: 0x15803d },
];

const GARAGE_LOCATIONS = [
  { id: 'downtown_garage', name: 'Downtown Safehouse', x: -40, z: 60 },
  { id: 'harbor_garage', name: 'Harbor Chop-Shop', x: 310, z: -220 },
  { id: 'beach_garage', name: 'Coastal Villa Garage', x: 320, z: 240 },
];

const MISSION_TEMPLATES = [
  { id: 'm_steal_deliver', title: 'Hotwire & Deliver', type: 'deliver', desc: 'Steal the marked sports coupe and deliver it to the Downtown Safehouse.', reward: 1200, rep: 150 },
  { id: 'm_rare_clue', title: 'Clue Hunt: Ghost Hypercar', type: 'clue', desc: 'Clue: Parked near the Harbor shipping cranes under neon lights. Bring it home.', reward: 1800, rep: 220 },
  { id: 'm_escape_heat', title: 'Heatwave Escape', type: 'escape', desc: 'Lose a 3-star police pursuit and reach any Safehouse alive.', reward: 1500, rep: 200 },
  { id: 'm_timed_run', title: 'Midnight Express Run', type: 'timed', desc: 'Reach the Beach Checkpoint within 45 seconds.', reward: 1400, rep: 175 },
  { id: 'm_rival_recover', title: 'Rival Crew Recovery', type: 'recover', desc: 'Reclaim the stolen muscle car from the Industrial Yard.', reward: 1650, rep: 210 },
  { id: 'm_multi_heist', title: 'Syndicate Double Boost', type: 'heist', desc: 'Deliver 2 high-value vehicles to the Harbor Chop-Shop.', reward: 2600, rep: 320 },
];

export class OpenWorldSystem {
  constructor(scene, saveManager, soundManager, callbacks) {
    this.scene = scene;
    this.save = saveManager;
    this.sound = soundManager;
    this.callbacks = callbacks;

    this.group = new THREE.Group();
    this.active = false;

    // Player character state (on-foot)
    this.onFoot = false;
    this.charPos = new THREE.Vector3(0, 0, 15);
    this.charYaw = 0;
    this.charVelY = 0;
    this.charGrounded = true;
    this.stamina = CHARACTER_LIMITS.maxStamina;
    this.health = 100;
    this.walkPhase = 0;
    this.crouching = false;

    // Active vehicle state
    this.currentVehicle = null;
    this.vehicleSpeed = 0;
    this.vehicleYaw = 0;
    this.steerAngle = 0;

    // World entities
    this.parkedCars = [];
    this.policeCars = [];
    this.pedestrians = [];
    this.colliders = []; // { x, z, hw, hd }

    // Wanted & 10-second busted rule
    this.wantedStars = 0;
    this.wantedCooldown = 0;
    this.stoppedPursuitTimer = 0;

    // Active mission
    this.activeMission = null;
    this.missionTarget = new THREE.Vector3();
    this.missionTimer = 0;
    this.missionStep = 0;

    // Camera
    this.camPos = new THREE.Vector3(0, 8, 25);
    this.camLook = new THREE.Vector3(0, 1, 0);
  }

  start() {
    this.cleanup();
    this.active = true;
    this.scene.add(this.group);
    this.buildCityWorld();
    this.buildCharacterMesh();
    this.spawnStarterVehicle();
    this.spawnStealableCars();
    this.spawnPedestrians();
    this.startNextMission(0);
    this.sound.startEngine();
  }

  cleanup() {
    this.active = false;
    this.sound.stopSiren();
    this.scene.remove(this.group);
    while (this.group.children.length > 0) {
      this.group.remove(this.group.children[0]);
    }
    this.parkedCars = [];
    this.policeCars = [];
    this.pedestrians = [];
    this.colliders = [];
    this.wantedStars = 0;
    this.stoppedPursuitTimer = 0;
  }

  buildCityWorld() {
    // Ground
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(1800, 1800),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.92 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.group.add(ground);

    // Coastal Ocean on East/South-East
    const ocean = new THREE.Mesh(
      new THREE.PlaneGeometry(900, 1800),
      new THREE.MeshStandardMaterial({ color: 0x0369a1, roughness: 0.2, metalness: 0.2 })
    );
    ocean.rotation.x = -Math.PI / 2;
    ocean.position.set(820, -0.05, 0);
    this.group.add(ocean);

    // Road Grid (avenues every 120m)
    const roadMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.78 });
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
    for (let c = -480; c <= 480; c += 120) {
      const roadX = new THREE.Mesh(new THREE.PlaneGeometry(1100, 18), roadMat);
      roadX.rotation.x = -Math.PI / 2;
      roadX.position.set(0, 0.02, c);
      roadX.receiveShadow = true;
      this.group.add(roadX);

      const lineX = new THREE.Mesh(new THREE.PlaneGeometry(1100, 0.35), lineMat);
      lineX.rotation.x = -Math.PI / 2;
      lineX.position.set(0, 0.03, c);
      this.group.add(lineX);

      const roadZ = new THREE.Mesh(new THREE.PlaneGeometry(18, 1100), roadMat);
      roadZ.rotation.x = -Math.PI / 2;
      roadZ.position.set(c, 0.022, 0);
      roadZ.receiveShadow = true;
      this.group.add(roadZ);

      const lineZ = new THREE.Mesh(new THREE.PlaneGeometry(0.35, 1100), lineMat);
      lineZ.rotation.x = -Math.PI / 2;
      lineZ.position.set(c, 0.032, 0);
      this.group.add(lineZ);
    }

    // City Blocks & Skyscrapers
    const winMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    for (let bx = -420; bx <= 420; bx += 120) {
      for (let bz = -420; bz <= 420; bz += 120) {
        if (Math.abs(bx) < 30 && Math.abs(bz) < 30) continue; // Center plaza
        const distCenter = Math.hypot(bx, bz);
        const h = distCenter < 220 ? 28 + ((Math.abs(bx + bz) * 7) % 36) : 10 + ((Math.abs(bx * 3 + bz) * 5) % 16);
        const w = 44;
        const color = distCenter < 220 ? 0x1e293b : bx > 200 ? 0x475569 : 0x334155;
        const bldg = new THREE.Mesh(
          new THREE.BoxGeometry(w, h, w),
          new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.3 })
        );
        bldg.position.set(bx, h / 2, bz);
        bldg.castShadow = true;
        bldg.receiveShadow = true;
        this.group.add(bldg);
        this.colliders.push({ x: bx, z: bz, hw: w / 2 + 1.2, hd: w / 2 + 1.2 });

        // Window bands
        const floors = Math.floor(h / 6);
        for (let f = 1; f < floors; f++) {
          const band = new THREE.Mesh(new THREE.BoxGeometry(w + 0.3, 0.7, w + 0.3), winMat);
          band.position.set(bx, f * 5.5, bz);
          this.group.add(band);
        }
      }
    }

    // Safehouse / Garage Beacons
    GARAGE_LOCATIONS.forEach((g) => {
      const pad = new THREE.Mesh(
        new THREE.CylinderGeometry(7, 7, 0.2, 24),
        new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.45 })
      );
      pad.position.set(g.x, 0.1, g.z);
      this.group.add(pad);
    });

    // Mission Marker Beacon
    this.missionBeacon = new THREE.Mesh(
      new THREE.CylinderGeometry(2.2, 2.2, 28, 16, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.45, side: THREE.DoubleSide })
    );
    this.group.add(this.missionBeacon);
  }

  buildCharacterMesh() {
    this.charGroup = new THREE.Group();
    const shirtColor = this.save.data.openWorld?.outfitColor || 0x3b82f6;
    const torso = new THREE.Mesh(
      new THREE.BoxGeometry(0.55, 0.72, 0.32),
      new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.6 })
    );
    torso.position.y = 1.15;
    torso.castShadow = true;
    this.charGroup.add(torso);

    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 12, 12),
      new THREE.MeshStandardMaterial({ color: 0xf1c27d, roughness: 0.7 })
    );
    head.position.y = 1.72;
    head.castShadow = true;
    this.charGroup.add(head);

    this.leftLeg = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, 0.75, 0.22),
      new THREE.MeshStandardMaterial({ color: 0x1e293b })
    );
    this.leftLeg.position.set(-0.15, 0.4, 0);
    this.rightLeg = this.leftLeg.clone();
    this.rightLeg.position.x = 0.15;
    this.charGroup.add(this.leftLeg, this.rightLeg);

    this.charGroup.visible = false;
    this.group.add(this.charGroup);
  }

  spawnStarterVehicle() {
    const carDef = CARS.find((c) => c.id === this.save.data.selectedCarId) || CARS[0];
    const vis = createPlayerCar(carDef, this.save.getCarColor(carDef));
    vis.root.position.set(0, 0, 0);
    this.group.add(vis.root);
    this.currentVehicle = {
      carDef,
      visual: vis,
      mesh: vis.root,
      pos: new THREE.Vector3(0, 0, 0),
      yaw: 0,
      stolen: false,
      value: 1500,
    };
    this.onFoot = false;
  }

  spawnStealableCars() {
    const spots = [
      { x: 60, z: 0, carIdx: 2, security: 1, value: 900 },
      { x: 0, z: -120, carIdx: 3, security: 2, value: 1400 },
      { x: 340, z: -240, carIdx: 14, security: 3, value: 2600 },
      { x: -340, z: -240, carIdx: 7, security: 2, value: 1600 },
      { x: 360, z: 240, carIdx: 19, security: 4, value: 3800 },
      { x: -300, z: 240, carIdx: 11, security: 2, value: 1800 },
    ];
    spots.forEach((sp, idx) => {
      const carDef = CARS[sp.carIdx % CARS.length];
      const vis = createSimpleVehicle({ type: 'racer', color: carDef.color, stripeColor: carDef.stripeColor });
      vis.group.position.set(sp.x, 0, sp.z);
      vis.group.rotation.y = (idx * Math.PI) / 2;
      this.group.add(vis.group);
      this.parkedCars.push({
        id: `steal_${idx}`,
        carDef,
        mesh: vis.group,
        pos: new THREE.Vector3(sp.x, 0, sp.z),
        yaw: (idx * Math.PI) / 2,
        security: sp.security,
        value: sp.value,
        stolen: false,
      });
    });
  }

  spawnPedestrians() {
    for (let i = 0; i < 18; i++) {
      const ped = new THREE.Mesh(
        new THREE.CylinderGeometry(0.25, 0.25, 1.65, 8),
        new THREE.MeshStandardMaterial({ color: i % 2 === 0 ? 0xe2e8f0 : 0x94a3b8 })
      );
      const px = ((i * 73) % 400) - 200;
      const pz = ((i * 137) % 400) - 200;
      ped.position.set(px, 0.85, pz);
      this.group.add(ped);
      this.pedestrians.push({ mesh: ped, dir: i % 2 === 0 ? 1 : -1, axis: i % 3 === 0 ? 'x' : 'z' });
    }
  }

  startNextMission(idx) {
    const m = MISSION_TEMPLATES[idx % MISSION_TEMPLATES.length];
    this.activeMission = { ...m, index: idx };
    this.missionStep = 0;
    this.missionTimer = m.type === 'timed' ? 45 : 0;
    if (m.type === 'deliver' || m.type === 'recover') {
      const targetCar = this.parkedCars[idx % this.parkedCars.length];
      this.missionTarget.copy(targetCar.pos);
    } else if (m.type === 'clue') {
      this.missionTarget.set(340, 0, -240);
    } else if (m.type === 'timed') {
      this.missionTarget.set(360, 0, 240);
    } else {
      this.missionTarget.set(GARAGE_LOCATIONS[0].x, 0, GARAGE_LOCATIONS[0].z);
    }
    this.missionBeacon.position.set(this.missionTarget.x, 14, this.missionTarget.z);
    this.callbacks.onToast?.(`MISSION: ${m.title}`);
  }

  toggleVehicleEntry() {
    if (!this.onFoot && this.currentVehicle) {
      // Exit vehicle
      const right = new THREE.Vector3(-Math.cos(this.vehicleYaw), 0, Math.sin(this.vehicleYaw));
      this.charPos.copy(this.currentVehicle.pos).addScaledVector(right, 2.2);
      this.charPos.y = 0;
      this.charYaw = this.vehicleYaw;
      this.onFoot = true;
      this.charGroup.visible = true;
      this.vehicleSpeed = 0;
      return;
    }

    // Try to enter nearest parked car or currentVehicle
    let best = null;
    let bestDist = 4.8;
    if (this.currentVehicle) {
      const d = this.charPos.distanceTo(this.currentVehicle.pos);
      if (d < bestDist) {
        bestDist = d;
        best = { isCurrent: true, ref: this.currentVehicle };
      }
    }
    for (const pc of this.parkedCars) {
      const d = this.charPos.distanceTo(pc.pos);
      if (d < bestDist) {
        bestDist = d;
        best = { isCurrent: false, ref: pc };
      }
    }

    if (best) {
      if (!best.isCurrent) {
        const pc = best.ref;
        if (!pc.stolen) {
          pc.stolen = true;
          this.triggerWanted(pc.security >= 3 ? 2 : 1, 'THEFT WITNESSED!');
        }
        this.currentVehicle = pc;
      }
      this.vehicleYaw = this.currentVehicle.yaw;
      this.vehicleSpeed = 0;
      this.onFoot = false;
      this.charGroup.visible = false;
    }
  }

  triggerWanted(stars, reason = 'POLICE PURSUIT') {
    this.wantedStars = Math.min(POLICE_RULES.maxWantedStars, Math.max(this.wantedStars, stars));
    this.wantedCooldown = 20;
    this.callbacks.onToast?.(`★ WANTED LEVEL ${this.wantedStars}: ${reason}`);
    while (this.policeCars.length < Math.min(4, this.wantedStars + 1)) {
      const pCar = createPoliceCar();
      const angle = Math.random() * Math.PI * 2;
      const px = (this.onFoot ? this.charPos.x : this.currentVehicle.pos.x) + Math.cos(angle) * 65;
      const pz = (this.onFoot ? this.charPos.z : this.currentVehicle.pos.z) + Math.sin(angle) * 65;
      pCar.group.position.set(px, 0, pz);
      this.group.add(pCar.group);
      this.policeCars.push({ ...pCar, pos: new THREE.Vector3(px, 0, pz), yaw: 0, speed: 34 });
    }
  }

  clearWanted() {
    this.wantedStars = 0;
    this.stoppedPursuitTimer = 0;
    this.sound.stopSiren();
    for (const p of this.policeCars) {
      this.group.remove(p.group);
    }
    this.policeCars = [];
  }

  update(dt, input, camera) {
    if (!this.active) return;

    const playerPos = this.onFoot ? this.charPos : this.currentVehicle.pos;

    if (this.onFoot) {
      this.updateOnFoot(dt, input);
    } else {
      this.updateInVehicle(dt, input);
    }

    // Update pedestrians
    for (const ped of this.pedestrians) {
      ped.mesh.position[ped.axis] += ped.dir * 1.4 * dt;
      if (Math.abs(ped.mesh.position[ped.axis]) > 240) ped.dir *= -1;
    }

    // Update Police & 10-Second Busted Rule
    this.updatePolice(dt, playerPos);

    // Update Mission
    this.updateMission(dt, playerPos);

    // Update Camera
    this.updateCamera(dt, camera);

    // Engine sound
    const spdRatio = this.onFoot ? 0 : Math.abs(this.vehicleSpeed) / 70;
    this.sound.updateEngine(spdRatio, !this.onFoot, false);

    // Emit HUD
    this.callbacks.onOpenWorldHud?.({
      onFoot: this.onFoot,
      speedKmh: this.onFoot ? 0 : Math.round(Math.abs(this.vehicleSpeed) * 3.6),
      wantedStars: this.wantedStars,
      bustedCountdown: this.wantedStars > 0 && !this.onFoot && this.stoppedPursuitTimer > 0.5
        ? Math.max(0, POLICE_RULES.bustedCountdownSeconds - this.stoppedPursuitTimer)
        : null,
      health: Math.round(this.health),
      stamina: Math.round(this.stamina),
      mission: this.activeMission,
      missionTimer: this.missionTimer,
      district: this.getDistrictName(playerPos),
    });
  }

  getDistrictName(pos) {
    let best = DISTRICTS[0];
    let bestD = Infinity;
    for (const d of DISTRICTS) {
      const dist = Math.hypot(pos.x - d.x, pos.z - d.z);
      if (dist < bestD) {
        bestD = dist;
        best = d;
      }
    }
    return best.name;
  }

  updateOnFoot(dt, input) {
    const sprinting = input.shift && this.stamina > 5;
    this.crouching = Boolean(input.crouch);
    const maxSpd = this.crouching
      ? CHARACTER_LIMITS.crouchSpeed
      : sprinting
        ? CHARACTER_LIMITS.runSpeed
        : CHARACTER_LIMITS.walkSpeed;

    if (sprinting && (input.up || input.down || input.left || input.right)) {
      this.stamina = Math.max(0, this.stamina - 22 * dt);
    } else {
      this.stamina = Math.min(CHARACTER_LIMITS.maxStamina, this.stamina + 16 * dt);
    }

    const turn = (input.left ? 1 : 0) - (input.right ? 1 : 0);
    this.charYaw += turn * 3.0 * dt;
    const move = (input.up ? 1 : 0) - (input.down ? 0.6 : 0);
    const fwd = new THREE.Vector3(Math.sin(this.charYaw), 0, Math.cos(this.charYaw));
    this.charPos.addScaledVector(fwd, move * maxSpd * dt);
    this.charPos.x = Math.max(-540, Math.min(540, this.charPos.x));
    this.charPos.z = Math.max(-540, Math.min(540, this.charPos.z));

    if (input.handbrake && this.charGrounded) {
      this.charVelY = CHARACTER_LIMITS.jumpVel;
      this.charGrounded = false;
    }
    if (!this.charGrounded) {
      this.charVelY -= 19.6 * dt;
      this.charPos.y += this.charVelY * dt;
      if (this.charPos.y <= 0) {
        this.charPos.y = 0;
        this.charVelY = 0;
        this.charGrounded = true;
      }
    }

    // Building collision push-out
    this.resolveBuildingCollisions(this.charPos, 0.8);

    this.charGroup.position.copy(this.charPos);
    this.charGroup.rotation.y = this.charYaw;
    this.charGroup.scale.y = this.crouching ? 0.68 : 1.0;
    if (Math.abs(move) > 0.1) {
      this.walkPhase += dt * (sprinting ? 14 : 8);
      this.leftLeg.rotation.x = Math.sin(this.walkPhase) * 0.6;
      this.rightLeg.rotation.x = -Math.sin(this.walkPhase) * 0.6;
    } else {
      this.leftLeg.rotation.x = 0;
      this.rightLeg.rotation.x = 0;
    }
  }

  updateInVehicle(dt, input) {
    const v = this.currentVehicle;
    const stats = v.carDef.stats;
    const throttle = input.up ? 1 : 0;
    const brake = input.down ? 1 : 0;
    const steer = (input.left ? 1 : 0) - (input.right ? 1 : 0);

    if (throttle > 0) {
      this.vehicleSpeed += stats.accel * 0.85 * dt;
    } else if (brake > 0) {
      this.vehicleSpeed -= (this.vehicleSpeed > 1 ? 45 : 20) * dt;
    } else {
      this.vehicleSpeed *= Math.pow(0.25, dt);
    }
    if (input.handbrake && Math.abs(this.vehicleSpeed) > 3) {
      this.vehicleSpeed *= Math.pow(0.45, dt);
    }
    this.vehicleSpeed = Math.max(-18, Math.min(stats.topSpeed, this.vehicleSpeed));

    this.steerAngle += (steer - this.steerAngle) * Math.min(1, dt * 10);
    const speedFactor = Math.min(1, Math.abs(this.vehicleSpeed) / 10);
    const revSign = this.vehicleSpeed >= -0.2 ? 1 : -1;
    this.vehicleYaw += this.steerAngle * 2.1 * stats.handling * speedFactor * revSign * dt;

    const fwd = new THREE.Vector3(Math.sin(this.vehicleYaw), 0, Math.cos(this.vehicleYaw));
    v.pos.addScaledVector(fwd, this.vehicleSpeed * dt);
    v.pos.x = Math.max(-540, Math.min(540, v.pos.x));
    v.pos.z = Math.max(-540, Math.min(540, v.pos.z));

    const hit = this.resolveBuildingCollisions(v.pos, 2.1);
    if (hit && Math.abs(this.vehicleSpeed) > 12) {
      this.vehicleSpeed *= -0.35;
      this.sound.playCrash();
    }

    v.yaw = this.vehicleYaw;
    v.mesh.position.copy(v.pos);
    v.mesh.rotation.y = v.yaw;
  }

  resolveBuildingCollisions(pos, radius) {
    let hit = false;
    for (const c of this.colliders) {
      const dx = pos.x - c.x;
      const dz = pos.z - c.z;
      const ox = c.hw + radius - Math.abs(dx);
      const oz = c.hd + radius - Math.abs(dz);
      if (ox > 0 && oz > 0) {
        hit = true;
        if (ox < oz) pos.x += Math.sign(dx || 1) * ox;
        else pos.z += Math.sign(dz || 1) * oz;
      }
    }
    return hit;
  }

  updatePolice(dt, playerPos) {
    if (this.wantedStars <= 0) {
      this.stoppedPursuitTimer = 0;
      this.sound.updateSiren(dt, false);
      return;
    }

    this.sound.updateSiren(dt, true);
    const t = performance.now() * 0.012;
    let anyClose = false;

    for (const p of this.policeCars) {
      const toPlayer = new THREE.Vector3().subVectors(playerPos, p.pos);
      const dist = toPlayer.length();
      if (dist < 75) anyClose = true;
      toPlayer.normalize();
      const targetYaw = Math.atan2(toPlayer.x, toPlayer.z);
      p.yaw = targetYaw;
      const spd = dist > 18 ? 36 + this.wantedStars * 3 : 22;
      p.pos.addScaledVector(toPlayer, spd * dt);
      p.group.position.copy(p.pos);
      p.group.rotation.y = p.yaw;
      p.redLight.visible = Math.sin(t) > 0;
      p.blueLight.visible = Math.sin(t) <= 0;

      if (dist < 3.6 && !this.onFoot) {
        this.vehicleSpeed *= 0.85;
      }
    }

    // 10-Second Busted Rule: ONLY during active pursuit while in a vehicle
    if (!this.onFoot && Math.abs(this.vehicleSpeed) < POLICE_RULES.bustedStopSpeedThreshold) {
      this.stoppedPursuitTimer += dt;
      if (this.stoppedPursuitTimer >= POLICE_RULES.bustedCountdownSeconds) {
        this.callbacks.onToast?.('BUSTED! Police impounded your vehicle.');
        this.clearWanted();
        this.save.spendCredits(Math.min(this.save.data.credits, 250));
        this.currentVehicle.pos.set(0, 0, 0);
        this.vehicleSpeed = 0;
      }
    } else {
      this.stoppedPursuitTimer = Math.max(0, this.stoppedPursuitTimer - dt * 2.5);
    }

    // Cooldown if out of sight
    if (!anyClose) {
      this.wantedCooldown -= dt;
      if (this.wantedCooldown <= 0) {
        this.clearWanted();
        this.callbacks.onToast?.('PURSUIT EVADED!');
      }
    } else {
      this.wantedCooldown = 14;
    }
  }

  updateMission(dt, playerPos) {
    if (!this.activeMission) return;
    if (this.activeMission.type === 'timed') {
      this.missionTimer -= dt;
      if (this.missionTimer <= 0) {
        this.callbacks.onToast?.('MISSION FAILED: Time expired!');
        this.startNextMission(this.activeMission.index);
        return;
      }
    }

    const dist = playerPos.distanceTo(this.missionTarget);
    if (dist < 10) {
      if (this.missionStep === 0 && (this.activeMission.type === 'deliver' || this.activeMission.type === 'recover')) {
        this.missionStep = 1;
        this.missionTarget.set(GARAGE_LOCATIONS[0].x, 0, GARAGE_LOCATIONS[0].z);
        this.missionBeacon.position.set(this.missionTarget.x, 14, this.missionTarget.z);
        this.triggerWanted(2, 'STOLEN VEHICLE');
        this.callbacks.onToast?.('Deliver the car to Downtown Safehouse!');
      } else {
        this.save.addCredits(this.activeMission.reward);
        this.save.data.openWorld.reputation += this.activeMission.rep;
        this.save.save();
        this.clearWanted();
        this.sound.playFinish();
        this.callbacks.onToast?.(`MISSION COMPLETE! +${this.activeMission.reward} CR`);
        this.startNextMission(this.activeMission.index + 1);
      }
    }
  }

  updateCamera(dt, camera) {
    const targetPos = this.onFoot ? this.charPos : this.currentVehicle.pos;
    const yaw = this.onFoot ? this.charYaw : this.vehicleYaw;
    const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const dist = this.onFoot ? 5.2 : 8.5;
    const height = this.onFoot ? 2.6 : 3.6;

    const desiredPos = targetPos.clone().addScaledVector(fwd, -dist);
    desiredPos.y = height;
    const desiredLook = targetPos.clone().addScaledVector(fwd, 8);
    desiredLook.y = 1.2;

    this.camPos.lerp(desiredPos, 1 - Math.exp(-8 * dt));
    this.camLook.lerp(desiredLook, 1 - Math.exp(-10 * dt));
    camera.position.copy(this.camPos);
    camera.lookAt(this.camLook);
  }
}
