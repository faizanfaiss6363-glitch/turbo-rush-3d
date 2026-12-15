import * as THREE from 'three';
import { createSimpleVehicle } from './CarFactory.js';

const TRAFFIC_COLORS = [0x3b82f6, 0x10b981, 0xf59e0b, 0xec4899, 0x8b5cf6, 0xe2e8f0, 0x14b8a6];
const TRAFFIC_TYPES = ['sedan', 'sedan', 'van', 'truck'];
const LANES = [-7.8, -2.7, 2.7, 7.8];

export class TrafficManager {
  constructor(track, trackDef) {
    this.track = track;
    this.def = trackDef;
    this.group = new THREE.Group();
    this.vehicles = [];
    this.spawnTraffic();
  }

  spawnTraffic() {
    const count = this.def.trafficCount;
    const total = this.track.totalLength;
    const usableStart = 95;
    const usableSpan = total - 150;

    for (let i = 0; i < count; i++) {
      const laneIdx = i % LANES.length;
      const laneOffset = LANES[laneIdx];
      const baseS = usableStart + (i / count) * usableSpan + (Math.random() - 0.5) * 14;
      const s = ((baseS % total) + total) % total;

      // Outer lanes slightly slower, inner lanes slightly faster
      const laneBonus = laneIdx === 1 || laneIdx === 2 ? 3.5 : 0;
      const baseSpeed =
        this.def.trafficMinSpeed +
        Math.random() * (this.def.trafficMaxSpeed - this.def.trafficMinSpeed) +
        laneBonus;

      const type = TRAFFIC_TYPES[i % TRAFFIC_TYPES.length];
      const color = TRAFFIC_COLORS[i % TRAFFIC_COLORS.length];
      const meshInfo = createSimpleVehicle({ color, type });
      this.group.add(meshInfo.group);

      const v = {
        s,
        laneIdx,
        laneOffset,
        baseSpeed,
        speed: baseSpeed,
        length: meshInfo.length,
        width: meshInfo.width,
        mesh: meshInfo.group,
        wheels: meshInfo.wheels,
        pos: new THREE.Vector3(),
        forward: new THREE.Vector3(),
        right: new THREE.Vector3(),
        nearMissCooldown: 0,
        hitCooldown: 0,
      };
      this.vehicles.push(v);
      this.syncTransform(v);
    }
  }

  syncTransform(v) {
    const sample = this.track.sampleAtS(v.s);
    v.pos.copy(sample.pos).addScaledVector(sample.right, v.laneOffset);
    v.forward.copy(sample.tangent);
    v.right.copy(sample.right);
    v.mesh.position.set(v.pos.x, 0, v.pos.z);
    v.mesh.rotation.y = sample.yaw;
  }

  update(dt) {
    const total = this.track.totalLength;

    // Maintain safe spacing within each lane
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (v.nearMissCooldown > 0) v.nearMissCooldown -= dt;
      if (v.hitCooldown > 0) v.hitCooldown -= dt;

      let minGap = Infinity;
      let aheadSpeed = v.baseSpeed;

      for (let j = 0; j < this.vehicles.length; j++) {
        if (i === j) continue;
        const other = this.vehicles[j];
        if (other.laneIdx !== v.laneIdx) continue;
        const gap = ((other.s - v.s) % total + total) % total;
        if (gap > 0.1 && gap < minGap) {
          minGap = gap;
          aheadSpeed = other.speed;
        }
      }

      const desiredSpeed = minGap < 18 ? Math.min(v.baseSpeed, aheadSpeed * 0.92) : v.baseSpeed;
      v.speed += (desiredSpeed - v.speed) * Math.min(1, dt * 4);
      v.s = (v.s + v.speed * dt) % total;
      const wheelSpin = (v.speed * dt) / 0.36;
      v.wheels.forEach((w) => {
        w.spinGroup.rotation.x += wheelSpin;
      });
      this.syncTransform(v);
    }
  }

  checkPlayerInteractions(player) {
    const events = {
      collided: false,
      nearMisses: 0,
    };

    const pHalfL = 2.15;
    const pHalfW = 0.94;

    for (const v of this.vehicles) {
      const dx = player.pos.x - v.pos.x;
      const dz = player.pos.z - v.pos.z;
      // Quick broadphase reject
      if (dx * dx + dz * dz > 64) continue;

      const localZ = dx * v.forward.x + dz * v.forward.z;
      const localX = dx * v.right.x + dz * v.right.z;

      const hitL = v.length * 0.5 + pHalfL;
      const hitW = v.width * 0.5 + pHalfW;

      if (Math.abs(localZ) < hitL && Math.abs(localX) < hitW) {
        if (v.hitCooldown <= 0) {
          events.collided = true;
          v.hitCooldown = 0.9;
          v.nearMissCooldown = 2.0;

          const penZ = hitL - Math.abs(localZ);
          const penX = hitW - Math.abs(localX);

          if (penX < penZ) {
            // Side swipe: push laterally and trim slight speed
            const sign = localX >= 0 ? 1 : -1;
            player.pos.addScaledVector(v.right, sign * (penX + 0.15));
            player.speed *= 0.85;
            player.lateralVel += sign * 4;
          } else {
            // Rear/front bump: push longitudinally and match/reduce speed cleanly
            const sign = localZ >= 0 ? 1 : -1;
            player.pos.addScaledVector(v.forward, sign * (penZ + 0.25));
            if (sign < 0) {
              player.speed = Math.min(player.speed * 0.55, Math.max(10, v.speed * 0.8));
            } else {
              player.speed = Math.max(player.speed, v.speed * 1.1);
            }
          }
        }
      } else if (
        v.nearMissCooldown <= 0 &&
        v.hitCooldown <= 0 &&
        player.speed > 24 &&
        Math.abs(localZ) < hitL + 1.4 &&
        Math.abs(localX) < hitW + 2.4
      ) {
        v.nearMissCooldown = 3.5;
        events.nearMisses += 1;
      }
    }

    return events;
  }
}
