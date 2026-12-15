// Netlify Function: Global Distance Mode Leaderboard + Server-Side Sentinel Validation
import { computeAuthoritativeCarStats, DISTANCE_SCORING_RULES, RULES_VERSION } from '../../src/data/rulesRegistry.js';
import { getCarById } from '../../src/data/catalog.js';
import { getPool, ensureSchema, jsonResponse } from './_db.js';

export async function handler(event) {
  if (event.httpMethod === 'OPTIONS') {
    return jsonResponse(204, {});
  }

  const db = getPool();
  const configured = Boolean(db);

  if (event.httpMethod === 'GET') {
    const params = event.queryStringParameters || {};
    if (params.action === 'health') {
      return jsonResponse(200, { ok: true, configured, rulesVersion: RULES_VERSION });
    }

    if (!configured) {
      return jsonResponse(200, {
        configured: false,
        live: false,
        records: [],
        message: 'Global leaderboard requires DATABASE_URL (PostgreSQL). No fake records are generated.',
      });
    }

    try {
      await ensureSchema(db);
      const category = params.category || 'worldwide';
      const country = String(params.country || '').trim().toUpperCase().slice(0, 2);
      const search = String(params.search || '').trim();

      const where = ['r.is_test_record = FALSE', 'r.verified = TRUE', 'p.is_banned = FALSE'];
      const values = [];

      if (country) {
        values.push(country);
        where.push(`p.country = $${values.length}`);
      }
      if (search) {
        values.push(`%${search}%`);
        where.push(`p.display_name ILIKE $${values.length}`);
      }
      if (category === 'weekly') {
        where.push(`r.created_at >= NOW() - INTERVAL '7 days'`);
      } else if (category === 'monthly') {
        where.push(`r.created_at >= NOW() - INTERVAL '30 days'`);
      }

      // Project ONLY public fields — never email or private account details
      const sql = `
        SELECT p.display_name, p.country, r.distance_km, r.score, r.car_id, r.near_misses, r.survival_sec, r.created_at
        FROM distance_records r
        JOIN players p ON p.id = r.player_id
        WHERE ${where.join(' AND ')}
        ORDER BY r.distance_km DESC, r.score DESC, r.created_at ASC
        LIMIT 100
      `;
      const result = await db.query(sql, values);
      return jsonResponse(200, {
        configured: true,
        live: true,
        records: result.rows,
      });
    } catch (err) {
      return jsonResponse(500, {
        configured: true,
        live: false,
        records: [],
        error: err.message || 'Failed to query global leaderboard.',
      });
    }
  }

  if (event.httpMethod === 'POST') {
    try {
      const payload = JSON.parse(event.body || '{}');
      const carDef = getCarById(payload.carId);
      const authStats = computeAuthoritativeCarStats(carDef, payload.upgrades || {}, null, 'sunny', 1.0);
      const elapsedSec = Math.max(1, Number(payload.elapsedSec || 0));
      const distanceMeters = Number(payload.distanceMeters || 0);
      const nearMisses = Number(payload.nearMisses || 0);
      const score = Number(payload.score || 0);
      const distanceKm = Math.round((distanceMeters / 1000) * 100) / 100;

      const maxMeters = authStats.topSpeed * 1.15 * DISTANCE_SCORING_RULES.maxAllowedSpeedMargin * elapsedSec;
      const maxScore =
        distanceMeters * DISTANCE_SCORING_RULES.basePointsPerMeter +
        nearMisses * DISTANCE_SCORING_RULES.nearMissPoints +
        elapsedSec * DISTANCE_SCORING_RULES.cleanDriveBonusPerSec +
        500;

      if (distanceMeters > maxMeters || score > maxScore || distanceMeters < 0 || score < 0) {
        return jsonResponse(422, {
          accepted: false,
          sentinelFlag: 'PHYSICS_VALIDATION_FAILED',
          rulesVersion: RULES_VERSION,
        });
      }

      if (!configured) {
        return jsonResponse(503, {
          accepted: false,
          configured: false,
          error: 'Server validated run, but DATABASE_URL is not configured to persist global rankings.',
        });
      }

      const displayName = String(payload.displayName || '').trim();
      const accountId = payload.accountId ? String(payload.accountId).trim().slice(0, 64) : null;
      const country = String(payload.country || 'US').toUpperCase().slice(0, 2);
      if (!/^[a-zA-Z0-9_-]{3,24}$/.test(displayName)) {
        return jsonResponse(400, {
          accepted: false,
          error: 'Set a valid 3-24 character in-game username in Online/Account settings to post to the global leaderboard.',
        });
      }

      await ensureSchema(db);

      // Resolve or create player row by google_sub or display_name
      let playerId = null;
      if (accountId) {
        const bySub = await db.query('SELECT id, is_banned FROM players WHERE google_sub = $1', [accountId]);
        if (bySub.rows.length > 0) {
          if (bySub.rows[0].is_banned) {
            return jsonResponse(403, { accepted: false, error: 'Account banned by Project Sentinel.' });
          }
          playerId = bySub.rows[0].id;
        }
      }
      if (!playerId) {
        const byName = await db.query('SELECT id, google_sub, is_banned FROM players WHERE LOWER(display_name) = LOWER($1)', [displayName]);
        if (byName.rows.length > 0) {
          if (byName.rows[0].is_banned) {
            return jsonResponse(403, { accepted: false, error: 'Account banned by Project Sentinel.' });
          }
          if (accountId && byName.rows[0].google_sub && byName.rows[0].google_sub !== accountId) {
            return jsonResponse(409, { accepted: false, error: `Username "${displayName}" belongs to another account.` });
          }
          playerId = byName.rows[0].id;
        } else {
          const ins = await db.query(
            'INSERT INTO players (google_sub, display_name, country) VALUES ($1, $2, $3) RETURNING id',
            [accountId, displayName, country]
          );
          playerId = ins.rows[0].id;
        }
      }

      // Upsert best distance ONLY when the new distance beats the player's previous best
      const upsert = await db.query(
        `
        INSERT INTO distance_records (player_id, distance_km, score, survival_sec, near_misses, car_id, upgrades_json, rules_version)
        VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)
        ON CONFLICT (player_id) DO UPDATE SET
          distance_km = EXCLUDED.distance_km,
          score = EXCLUDED.score,
          survival_sec = EXCLUDED.survival_sec,
          near_misses = EXCLUDED.near_misses,
          car_id = EXCLUDED.car_id,
          upgrades_json = EXCLUDED.upgrades_json,
          rules_version = EXCLUDED.rules_version,
          created_at = NOW()
        WHERE EXCLUDED.distance_km > distance_records.distance_km
        RETURNING distance_km
        `,
        [playerId, distanceKm, Math.round(score), elapsedSec, nearMisses, payload.carId || 'apex_gt', JSON.stringify(payload.upgrades || {}), RULES_VERSION]
      );

      return jsonResponse(200, {
        accepted: true,
        verified: true,
        newPersonalBest: upsert.rows.length > 0,
        rulesVersion: RULES_VERSION,
      });
    } catch (err) {
      return jsonResponse(500, { accepted: false, error: err.message || 'Server error' });
    }
  }

  return jsonResponse(405, { error: 'Method not allowed' });
}
