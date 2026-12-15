import {
  RULES_VERSION,
  computeAuthoritativeCarStats,
  DISTANCE_SCORING_RULES,
  CHARACTER_LIMITS,
} from '../data/rulesRegistry.js';
import { getCarById } from '../data/catalog.js';

/**
 * PROJECT SENTINEL — Client-Side Telemetry Collector & 6-Stage Validation Engine
 * Authoritative enforcement always lives on the server (netlify/functions/sentinel.js).
 */
export class SentinelMonitor {
  constructor() {
    this.rulesVersion = RULES_VERSION;
    this.telemetryBuffer = [];
    this.incidents = [];
    this.stageCounts = { detected: 0, validated: 0, rechecked: 0, confirmed: 0 };
    this.lastSample = null;
  }

  resetSession() {
    this.telemetryBuffer = [];
    this.lastSample = null;
  }

  recordTelemetry(sample) {
    // sample: { timestamp, mode, carId, upgrades, trackId, weather, speedMs, x, z, onFoot }
    this.telemetryBuffer.push(sample);
    if (this.telemetryBuffer.length > 180) {
      this.telemetryBuffer.shift();
    }

    const anomaly = this.evaluateSample(sample, this.lastSample);
    this.lastSample = sample;
    if (anomaly) {
      this.processSixStagePipeline(anomaly, sample);
    }
    return anomaly;
  }

  evaluateSample(sample, prev) {
    if (sample.onFoot) {
      if (sample.speedMs > CHARACTER_LIMITS.runSpeed * 1.25) {
        return { category: 'ON_FOOT_SPEED_ANOMALY', measured: sample.speedMs, limit: CHARACTER_LIMITS.runSpeed };
      }
      return null;
    }

    const carDef = getCarById(sample.carId);
    const authStats = computeAuthoritativeCarStats(carDef, sample.upgrades, sample.trackId, sample.weather, 1.0);
    const maxAllowedSpeed = authStats.topSpeed * DISTANCE_SCORING_RULES.maxAllowedSpeedMargin;

    // Stage 1: Speed check against authoritative rules registry
    if (sample.speedMs > maxAllowedSpeed + 2.5) {
      return {
        category: 'IMPOSSIBLE_VEHICLE_SPEED',
        measured: Math.round(sample.speedMs * 3.6),
        limit: Math.round(maxAllowedSpeed * 3.6),
      };
    }

    // Stage 1b: Teleportation check
    if (prev && prev.timestamp && sample.timestamp > prev.timestamp) {
      const dt = (sample.timestamp - prev.timestamp) / 1000;
      if (dt > 0.05 && dt < 2.0) {
        const dist = Math.hypot(sample.x - prev.x, sample.z - prev.z);
        const maxDist = maxAllowedSpeed * dt * 1.35 + 6;
        if (dist > maxDist) {
          return {
            category: 'TELEPORTATION_DETECTED',
            measured: Math.round(dist),
            limit: Math.round(maxDist),
          };
        }
      }
    }

    return null;
  }

  processSixStagePipeline(anomaly, sample) {
    this.stageCounts.detected += 1;
    // Stage 2 & 3: Recheck last 3 telemetry samples before confirming
    const recent = this.telemetryBuffer.slice(-3);
    const repeated = recent.filter((s) => this.evaluateSample(s, null) !== null).length >= 2;
    this.stageCounts.validated += 1;

    if (repeated) {
      this.stageCounts.rechecked += 1;
      this.stageCounts.confirmed += 1;
      this.incidents.unshift({
        id: `inc_${Date.now()}`,
        timestamp: new Date().toISOString(),
        rulesVersion: this.rulesVersion,
        stage: 'STAGE_5_CONFIRMED',
        category: anomaly.category,
        measured: anomaly.measured,
        limit: anomaly.limit,
        carId: sample.carId,
      });
      if (this.incidents.length > 30) this.incidents.pop();
    }
  }

  validateDistanceRunPayload({ carId, upgrades, distanceMeters, elapsedSec, nearMisses, score }) {
    const carDef = getCarById(carId);
    const authStats = computeAuthoritativeCarStats(carDef, upgrades, null, 'sunny', 1.0);
    const maxTheoreticalMeters = authStats.topSpeed * DISTANCE_SCORING_RULES.maxAllowedSpeedMargin * Math.max(1, elapsedSec);
    if (distanceMeters > maxTheoreticalMeters) {
      return { valid: false, reason: 'DISTANCE_EXCEEDS_PHYSICS_LIMIT' };
    }
    const maxTheoreticalScore =
      distanceMeters * DISTANCE_SCORING_RULES.basePointsPerMeter +
      nearMisses * DISTANCE_SCORING_RULES.nearMissPoints +
      elapsedSec * DISTANCE_SCORING_RULES.cleanDriveBonusPerSec +
      500;
    if (score > maxTheoreticalScore) {
      return { valid: false, reason: 'SCORE_EXCEEDS_RULES_LIMIT' };
    }
    return { valid: true, rulesVersion: this.rulesVersion };
  }
}
