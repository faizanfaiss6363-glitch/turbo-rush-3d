import * as THREE from 'three';
import { createPlayerCar } from './CarFactory.js';

export class PlayerCar {
  constructor(carDef, effectiveStats, track, options = {}) {
    this.carDef = carDef;
    this.stats = effectiveStats;
    this.track = track;

    this.visual = createPlayerCar(carDef, options.customColor ?? null);
    this.mesh = this.visual.root;

    this.maxHealth = effectiveStats.maxDurability || carDef.stats.durability || 100;
    const initPct = options.initialCondition ?? 100;
    this.health = Math.max(15, (initPct / 100) * this.maxHealth);
    this.shakeIntensity = 0;

    // Headlight SpotLight for night / storm visibility
    this.headlight = new THREE.SpotLight(0xfef9c3, 0, 75, Math.PI * 0.24, 0.45, 1.3);
    this.headlight.position.set(0, 0.85, 2.1);
    this.headlightTarget = new THREE.Object3D();
    this.headlightTarget.position.set(0, 0.2, 26);
    this.mesh.add(this.headlight);
    this.mesh.add(this.headlightTarget);
    this.headlight.target = this.headlightTarget;

    this.pos = new THREE.Vector3();
    this.yaw = 0;
    this.speed = 0;        // forward speed along car's heading (m/s)
    this.lateralVel = 0;   // slip/bounce lateral velocity
    this.steerAngle = 0;
    this.drifting = false;
    this.cameraMode = 'chase'; // 'chase' | 'cockpit'
    this.bodyPitch = 0;
    this.bodyRoll = 0;
    this.accelerating = false;
    this.braking = false;

    // Look around / orbit / look back state
    this.lookYaw = 0;
    this.lookPitch = 0;
    this.targetLookYaw = 0;
    this.targetLookPitch = 0;

    // Progress tracking
    this.hintIndex = 0;
    this.lastS = 0;
    this.unwrappedS = 0;
    this.currentLateral = 0;

    // Camera smoothing state
    this.camPos = new THREE.Vector3();
    this.camLook = new THREE.Vector3();
    this.camInitialized = false;

    this.resetToGrid();
  }

  resetToGrid() {
    const startSample = this.track.sampleAtS(4);
    this.pos.copy(startSample.pos).addScaledVector(startSample.right, 3.5);
    this.yaw = startSample.yaw;
    this.speed = 0;
    this.lateralVel = 0;
    this.steerAngle = 0;
    this.drifting = false;
    this.hintIndex = startSample.index;
    this.lastS = startSample.s;
    this.unwrappedS = startSample.s;
    this.currentLateral = 3.5;
    this.camInitialized = false;
    this.syncVisual(0);
  }

  setHeadlights(enabled) {
    this.headlight.intensity = enabled ? 4.2 : 0;
    if (this.visual.underglowMat) {
      this.visual.underglowMat.opacity = enabled ? 0.52 : 0.14;
    }
  }

  getConditionPercent() {
    return Math.round((this.health / this.maxHealth) * 100);
  }

  applyDamage(rawDamage, allowShake = true) {
    // Durability upgrade reduces effective damage
    const armorFactor = 100 / Math.max(80, this.maxHealth);
    this.health = Math.max(15, this.health - rawDamage * armorFactor);
    if (this.visual.paintMat) {
      const dmg = 1 - this.health / this.maxHealth;
      this.visual.paintMat.roughness = Math.min(0.65, 0.18 + dmg * 0.45);
      this.visual.paintMat.clearcoat = Math.max(0.25, 1.0 - dmg * 0.7);
    }
    if (allowShake) {
      this.shakeIntensity = Math.min(0.65, this.shakeIntensity + rawDamage * 0.025);
    }
  }

  setCameraMode(mode) {
    this.cameraMode = mode;
    const isCockpit = mode === 'cockpit';
    this.visual.exterior.visible = !isCockpit;
    this.visual.cockpit.visible = isCockpit;
    this.camInitialized = false;
  }

  update(dt, input, isRacing) {
    const throttle = isRacing && input.up ? 1 : 0;
    const brake = isRacing && input.down ? 1 : 0;
    const steerInput = (input.left ? 1 : 0) - (input.right ? 1 : 0);
    const handbrake = isRacing && input.handbrake;
    this.accelerating = throttle > 0;
    this.braking = brake > 0 || handbrake;

    // Smooth steering wheel / front tire angle
    const targetSteer = steerInput * 1.0;
    this.steerAngle += (targetSteer - this.steerAngle) * Math.min(1, dt * 11);

    // Longitudinal acceleration & braking
    const brakeMult = this.stats.braking || 1.0;
    if (throttle > 0) {
      // Strong low-end pull tapering near top speed
      const speedRatio = Math.max(0, this.speed) / this.stats.topSpeed;
      const pull = this.stats.accel * Math.max(0.22, 1.08 - speedRatio * 0.85);
      this.speed += pull * dt;
    } else if (brake > 0) {
      if (this.speed > 1.5) {
        this.speed -= 48 * brakeMult * dt;
      } else {
        this.speed -= 20 * dt; // Reverse
      }
    } else {
      // Natural rolling drag
      const drag = 10.5 * dt;
      if (Math.abs(this.speed) <= drag) this.speed = 0;
      else this.speed -= Math.sign(this.speed) * drag;
    }

    if (handbrake && this.speed > 4) {
      this.speed -= 16 * brakeMult * dt;
    }

    // Clamp forward & reverse speeds
    this.speed = Math.max(-18, Math.min(this.stats.topSpeed, this.speed));

    // Steering yaw rate (scales cleanly with speed, boosted during handbrake drift)
    const speedFactor = Math.min(1, Math.abs(this.speed) / 14);
    const highSpeedStability = 1 - Math.min(0.42, (Math.abs(this.speed) / this.stats.topSpeed) * 0.42);
    const reverseSign = this.speed >= -0.2 ? 1 : -1;
    const driftBoost = handbrake && Math.abs(this.speed) > 12 ? 1.48 : 1.0;

    this.drifting = Boolean(handbrake && Math.abs(this.speed) > 14 && Math.abs(steerInput) > 0.1);

    const yawRate =
      this.steerAngle *
      2.15 *
      this.stats.handling *
      speedFactor *
      highSpeedStability *
      driftBoost *
      reverseSign;

    this.yaw += yawRate * dt;

    // Drift lateral slip (scaled by tire grip)
    const gripFactor = Math.max(0.5, this.stats.grip || 0.92);
    if (this.drifting) {
      this.lateralVel += -this.steerAngle * (16 - gripFactor * 4) * dt;
    } else {
      this.lateralVel *= Math.pow(0.015 / gripFactor, dt);
    }
    this.lateralVel = Math.max(-14, Math.min(14, this.lateralVel));

    const forward = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const right = new THREE.Vector3(-Math.cos(this.yaw), 0, Math.sin(this.yaw));

    this.pos.addScaledVector(forward, this.speed * dt);
    this.pos.addScaledVector(right, this.lateralVel * dt);

    // Track projection & smooth barrier collision
    const proj = this.track.projectPosition(this.pos, this.hintIndex);
    this.hintIndex = proj.index;
    this.currentLateral = proj.lateral;

    const maxLat = this.track.roadHalfWidth - 0.95;
    let hitBarrier = false;
    if (Math.abs(proj.lateral) > maxLat) {
      hitBarrier = true;
      const sign = Math.sign(proj.lateral);
      const clampedLat = sign * maxLat;
      const sample = proj.sample;
      // Place car cleanly back inside barrier
      const along =
        (this.pos.x - sample.pos.x) * sample.tangent.x +
        (this.pos.z - sample.pos.z) * sample.tangent.z;
      this.pos
        .copy(sample.pos)
        .addScaledVector(sample.tangent, along)
        .addScaledVector(sample.right, clampedLat);

      // Gentle steering correction back toward track tangent & mild scrape penalty
      const tangentYaw = Math.atan2(sample.tangent.x, sample.tangent.z);
      let yawDiff = tangentYaw - this.yaw;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
      this.yaw += yawDiff * 0.25;
      this.speed *= 0.9;
      this.lateralVel = -sign * 2.5;
    }

    // Update unwrapped progress around the loop
    const total = this.track.totalLength;
    let ds = proj.s - this.lastS;
    if (ds < -total * 0.5) ds += total;
    else if (ds > total * 0.5) ds -= total;
    this.unwrappedS += ds;
    this.lastS = proj.s;

    // Brake lights & turn signals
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

    // Suspension pitch & roll
    const targetPitch = throttle > 0 ? -0.024 : brake > 0 ? 0.036 : 0;
    const speedRatio = Math.min(1, Math.abs(this.speed) / this.stats.topSpeed);
    const targetRoll = -this.steerAngle * speedRatio * (this.drifting ? 0.075 : 0.048);
    this.bodyPitch += (targetPitch - this.bodyPitch) * Math.min(1, dt * 8);
    this.bodyRoll += (targetRoll - this.bodyRoll) * Math.min(1, dt * 9);

    this.syncVisual(dt);
    return { hitBarrier };
  }

  syncVisual(dt) {
    this.mesh.position.set(this.pos.x, 0, this.pos.z);
    this.mesh.rotation.y = this.yaw;

    // Chassis suspension pitch & roll (wheels stay planted on ground)
    this.visual.chassisGroup.rotation.x = this.bodyPitch;
    this.visual.chassisGroup.rotation.z = this.bodyRoll;

    // Articulated wheel steering (pivotGroup.y) & crisp 5-spoke rolling spin (spinGroup.x)
    const wheelSpin = (this.speed * dt) / 0.37;
    this.visual.wheels.forEach((w, idx) => {
      w.spinGroup.rotation.x += wheelSpin;
      if (idx < 2) {
        w.pivotGroup.rotation.y = this.steerAngle * 0.46;
      }
    });

    // Exhaust turbo flame flicker when accelerating
    const flameStrength = this.accelerating ? 0.65 + Math.random() * 0.35 : 0;
    this.visual.flameMat.opacity = flameStrength;
    this.visual.exhaustFlames.forEach((f) => {
      f.visible = flameStrength > 0.05;
      f.scale.set(1, 0.75 + Math.random() * 0.5, 1);
    });

    // Cockpit steering wheel rotation & digital speed bar
    this.visual.steeringWheel.rotation.z = -this.steerAngle * 0.95;
    const speedRatio = Math.min(1, Math.max(0.04, Math.abs(this.speed) / this.stats.topSpeed));
    this.visual.speedFillBar.scale.x = speedRatio;
  }

  updateCamera(camera, dt, input = {}) {
    // Compute desired look offset from Q/E/B or mouse drag
    let keyLookYaw = 0;
    if (input.lookBack) keyLookYaw = Math.PI;
    else if (input.lookLeft) keyLookYaw = 1.15;
    else if (input.lookRight) keyLookYaw = -1.15;

    const desiredYaw = input.mouseDragging ? this.targetLookYaw : keyLookYaw;
    const desiredPitch = input.mouseDragging ? this.targetLookPitch : 0;
    const lookAlpha = 1 - Math.exp(-(input.mouseDragging ? 18 : 10) * dt);
    this.lookYaw += (desiredYaw - this.lookYaw) * lookAlpha;
    this.lookPitch += (desiredPitch - this.lookPitch) * lookAlpha;

    const viewYaw = this.yaw + this.lookYaw;
    const forward = new THREE.Vector3(Math.sin(viewYaw), 0, Math.cos(viewYaw));
    const carForward = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const carRight = new THREE.Vector3(-Math.cos(this.yaw), 0, Math.sin(this.yaw));

    if (this.cameraMode === 'cockpit') {
      // Driver eye position inside cockpit (+0.22 left, 1.18m high, 0.04m forward)
      const eyePos = this.pos
        .clone()
        .addScaledVector(carRight, -0.22)
        .addScaledVector(carForward, 0.04);
      eyePos.y = 1.18;

      const target = eyePos.clone().addScaledVector(forward, 28);
      target.y = 1.02 + this.lookPitch * 10;

      camera.position.copy(eyePos);
      camera.lookAt(target);
      const aspectBoost = camera.aspect < 1 ? Math.min(18, (1 - camera.aspect) * 28) : 0;
      const targetFov = 68 + aspectBoost + Math.min(12, Math.abs(this.speed) * 0.14);
      camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 8);
      camera.updateProjectionMatrix();
      return;
    }

    // Third-person chase view (supports orbiting / looking around the car!)
    const speedRatio = Math.min(1, Math.abs(this.speed) / this.stats.topSpeed);
    const chaseDist = 7.5 + speedRatio * 1.4;
    const chaseHeight = Math.max(1.3, 3.25 + speedRatio * 0.35 + this.lookPitch * 3.5);

    const desiredPos = this.pos.clone().addScaledVector(forward, -chaseDist);
    desiredPos.y = chaseHeight;

    const desiredLook =
      Math.abs(this.lookYaw) > 0.2
        ? this.pos.clone().setY(1.05)
        : this.pos.clone().addScaledVector(forward, 11).setY(1.15);

    if (!this.camInitialized || Math.abs(this.lookYaw) > 0.08 || input.mouseDragging) {
      this.camPos.copy(desiredPos);
      this.camLook.copy(desiredLook);
      this.camInitialized = true;
    } else {
      const posAlpha = 1 - Math.exp(-9.5 * dt);
      const lookAlpha2 = 1 - Math.exp(-13 * dt);
      this.camPos.lerp(desiredPos, posAlpha);
      this.camLook.lerp(desiredLook, lookAlpha2);
    }

    camera.position.copy(this.camPos);
    const highSpeedShake = speedRatio > 0.76 ? (speedRatio - 0.76) * 0.12 : 0;
    const totalShake = Math.max(this.shakeIntensity, highSpeedShake);
    if (totalShake > 0.005 && input.allowShake !== false) {
      camera.position.x += (Math.random() - 0.5) * totalShake;
      camera.position.y += (Math.random() - 0.5) * totalShake * 0.7;
      this.shakeIntensity *= Math.exp(-9 * dt);
    } else {
      this.shakeIntensity = 0;
    }
    camera.lookAt(this.camLook);

    const aspectBoost = camera.aspect < 1 ? Math.min(18, (1 - camera.aspect) * 28) : 0;
    const targetFov = 62 + aspectBoost + speedRatio * 14;
    camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 7);
    camera.updateProjectionMatrix();
  }
}
