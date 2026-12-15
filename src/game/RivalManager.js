import * as THREE from 'three';
import { createSimpleVehicle } from './CarFactory.js';

const RIVAL_DEFS = [
  { name: 'Vortex', color: 0x4f46e5, stripeColor: 0xe2e8f0, basePace: 0.99, startS: 44, lane: -3.5 },
  { name: 'Blaze', color: 0x15803d, stripeColor: 0xfacc15, basePace: 0.96, startS: 38, lane: 3.5 },
  { name: 'Nova', color: 0xb91c1c, stripeColor: 0xf8fafc, basePace: 0.93, startS: 32, lane: -3.5 },
  { name: 'Kestrel', color: 0x0369a1, stripeColor: 0xf8fafc, basePace: 0.91, startS: 26, lane: 3.5 },
  { name: 'Spectre', color: 0x334155, stripeColor: 0xf97316, basePace: 0.88, startS: 20, lane: -3.5 },
  { name: 'Apex-AI', color: 0xb45309, stripeColor: 0x18181b, basePace: 0.86, startS: 14, lane: 3.5 },
  { name: 'Phantom', color: 0x0f172a, stripeColor: 0x38bdf8, basePace: 0.84, startS: 10, lane: -3.5 },
];

export class RivalManager {
  constructor(track, trackDef) {
    this.track = track;
    this.def = trackDef;
    this.group = new THREE.Group();
    this.rivals = [];
    this.spawnRivals();
  }

  spawnRivals() {
    RIVAL_DEFS.forEach((rd, idx) => {
      const meshInfo = createSimpleVehicle({
        color: rd.color,
        type: 'racer',
        stripeColor: rd.stripeColor,
      });
      this.group.add(meshInfo.group);

      const rival = {
        name: rd.name,
        color: rd.color,
        s: rd.startS,
        unwrappedS: rd.startS,
        lane: rd.lane,
        targetLane: rd.lane,
        laneTimer: 1.5 + idx * 0.9,
        baseSpeed: 64 * this.def.rivalPace * rd.basePace,
        speed: 0,
        mesh: meshInfo.group,
        wheels: meshInfo.wheels,
        pos: new THREE.Vector3(),
        forward: new THREE.Vector3(),
        right: new THREE.Vector3(),
        hitCooldown: 0,
      };
      this.rivals.push(rival);
      this.syncTransform(rival);
    });
  }

  syncTransform(r) {
    const sample = this.track.sampleAtS(r.s);
    r.pos.copy(sample.pos).addScaledVector(sample.right, r.lane);
    r.forward.copy(sample.tangent);
    r.right.copy(sample.right);
    r.mesh.position.set(r.pos.x, 0, r.pos.z);
    r.mesh.rotation.y = sample.yaw;
  }

  update(dt, playerUnwrappedS, trafficVehicles) {
    const total = this.track.totalLength;

    for (const r of this.rivals) {
      if (r.hitCooldown > 0) r.hitCooldown -= dt;

      // Gentle lane switching to avoid slow traffic
      r.laneTimer -= dt;
      let blockedAhead = false;
      for (const tv of trafficVehicles) {
        const aheadDist = ((tv.s - r.s) % total + total) % total;
        if (aheadDist > 2 && aheadDist < 28 && Math.abs(tv.laneOffset - r.lane) < 3.0) {
          blockedAhead = true;
          break;
        }
      }

      if (blockedAhead || r.laneTimer <= 0) {
        r.laneTimer = 2.2 + Math.random() * 2.5;
        const choices = [-6.5, -2.5, 2.5, 6.5];
        r.targetLane = choices[Math.floor(Math.random() * choices.length)];
      }
      r.lane += (r.targetLane - r.lane) * Math.min(1, dt * 2.2);

      // Fair consistent pace (no catch-up cheating)
      const targetSpeed = r.baseSpeed;
      r.speed += (targetSpeed - r.speed) * Math.min(1, dt * 1.8);

      const ds = r.speed * dt;
      r.s = (r.s + ds) % total;
      r.unwrappedS += ds;
      const wheelSpin = ds / 0.36;
      r.wheels.forEach((w) => {
        w.spinGroup.rotation.x += wheelSpin;
      });
      this.syncTransform(r);
    }
  }

  checkPlayerBump(player) {
    let bumped = false;
    for (const r of this.rivals) {
      const dx = player.pos.x - r.pos.x;
      const dz = player.pos.z - r.pos.z;
      if (dx * dx + dz * dz > 25) continue;

      const localZ = dx * r.forward.x + dz * r.forward.z;
      const localX = dx * r.right.x + dz * r.right.z;

      if (Math.abs(localZ) < 4.2 && Math.abs(localX) < 1.9) {
        if (r.hitCooldown <= 0) {
          r.hitCooldown = 0.5;
          bumped = true;
          const penX = 1.9 - Math.abs(localX);
          const penZ = 4.2 - Math.abs(localZ);
          if (penX < penZ) {
            const sign = localX >= 0 ? 1 : -1;
            player.pos.addScaledVector(r.right, sign * (penX + 0.1));
            player.lateralVel += sign * 3;
          } else {
            const sign = localZ >= 0 ? 1 : -1;
            player.pos.addScaledVector(r.forward, sign * (penZ + 0.15));
            player.speed *= 0.88;
          }
        }
      }
    }
    return bumped;
  }

  getPlayerPosition(playerUnwrappedS) {
    let rank = 1;
    for (const r of this.rivals) {
      if (r.unwrappedS > playerUnwrappedS) {
        rank += 1;
      }
    }
    return rank;
  }
}
