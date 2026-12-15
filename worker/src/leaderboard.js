// Cloudflare Worker: Paginated Global Leaderboards + Server-Side Validation
import { json, requirePlayer } from './auth.js';

export async function handleGetLeaderboard(request, env) {
  const url = new URL(request.url);
  const category = url.searchParams.get('category') || 'distance';
  const country = (url.searchParams.get('country') || '').trim().toUpperCase().slice(0, 2);
  const search = (url.searchParams.get('search') || '').trim();
  const trackId = (url.searchParams.get('trackId') || 'level_01_sunset_coast').trim();
  const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10));
  const limit = Math.min(50, Math.max(5, parseInt(url.searchParams.get('limit') || '20', 10)));
  const offset = (page - 1) * limit;

  const filters = ['p.is_banned = 0'];
  const binds = [];
  if (country) {
    filters.push('p.country = ?');
    binds.push(country);
  }
  if (search) {
    filters.push('p.username LIKE ?');
    binds.push(`%${search}%`);
  }

  const whereSql = filters.join(' AND ');
  let rows = [];

  if (category === 'best_times') {
    const sql = `
      SELECT p.username, p.country, MIN(r.best_time_sec) AS best_time_sec, r.car_id, r.track_id
      FROM race_records r
      JOIN players p ON p.id = r.player_id
      WHERE ${whereSql} AND r.track_id = ?
      GROUP BY p.id
      ORDER BY best_time_sec ASC
      LIMIT ? OFFSET ?
    `;
    const res = await env.DB.prepare(sql).bind(...binds, trackId, limit, offset).all();
    rows = res.results || [];
  } else if (category === 'wins') {
    const sql = `
      SELECT p.username, p.country, p.wins, p.losses, p.races_completed, p.xp
      FROM players p
      WHERE ${whereSql}
      ORDER BY p.wins DESC, p.xp DESC
      LIMIT ? OFFSET ?
    `;
    const res = await env.DB.prepare(sql).bind(...binds, limit, offset).all();
    rows = res.results || [];
  } else if (category === 'xp') {
    const sql = `
      SELECT p.username, p.country, p.xp, p.wins, p.races_completed
      FROM players p
      WHERE ${whereSql}
      ORDER BY p.xp DESC, p.wins DESC
      LIMIT ? OFFSET ?
    `;
    const res = await env.DB.prepare(sql).bind(...binds, limit, offset).all();
    rows = res.results || [];
  } else if (category === 'overall') {
    const sql = `
      SELECT p.username, p.country, p.xp, p.wins, p.best_distance_km,
             (p.xp + p.wins * 250 + CAST(p.best_distance_km * 100 AS INTEGER)) AS overall_rating
      FROM players p
      WHERE ${whereSql}
      ORDER BY overall_rating DESC
      LIMIT ? OFFSET ?
    `;
    const res = await env.DB.prepare(sql).bind(...binds, limit, offset).all();
    rows = res.results || [];
  } else {
    // Default: distance (highest distance travelled first)
    const sql = `
      SELECT p.username, p.country, d.distance_km, d.score, d.car_id, d.near_misses, d.survival_sec, d.created_at
      FROM distance_records d
      JOIN players p ON p.id = d.player_id
      WHERE ${whereSql} AND d.verified = 1
      ORDER BY d.distance_km DESC, d.score DESC, d.created_at ASC
      LIMIT ? OFFSET ?
    `;
    const res = await env.DB.prepare(sql).bind(...binds, limit, offset).all();
    rows = res.results || [];
  }

  return json({
    ok: true,
    live: true,
    category,
    page,
    limit,
    records: rows,
  });
}

export async function handleSubmitDistance(request, env) {
  const session = await requirePlayer(request, env);
  if (!session) return json({ error: 'Authentication required to submit global records.' }, 401);

  const body = await request.json().catch(() => ({}));
  const elapsedSec = Math.max(1, Number(body.elapsedSec || 0));
  const distanceMeters = Number(body.distanceMeters || 0);
  const nearMisses = Math.max(0, Math.floor(Number(body.nearMisses || 0)));
  const score = Math.max(0, Math.floor(Number(body.score || 0)));
  const carId = String(body.carId || 'apex_gt').slice(0, 48);

  // Server-side Project Sentinel physics bound (max ~135 m/s = 486 km/h top tuned hypercar + margin)
  const maxPossibleMeters = 135 * elapsedSec + 30;
  const maxPossibleScore = distanceMeters * 0.6 + nearMisses * 500 + elapsedSec * 15 + 500;

  if (distanceMeters < 0 || distanceMeters > maxPossibleMeters || score > maxPossibleScore) {
    return json({ accepted: false, sentinelFlag: 'PHYSICS_VALIDATION_FAILED' }, 422);
  }

  const distanceKm = Math.round((distanceMeters / 1000) * 100) / 100;
  const xpGain = Math.min(400, Math.floor(distanceKm * 25 + nearMisses * 5));

  await env.DB.prepare(
    `INSERT INTO distance_records (player_id, distance_km, score, survival_sec, near_misses, car_id, rules_version, verified)
     VALUES (?, ?, ?, ?, ?, ?, '2.0.0', 1)
     ON CONFLICT(player_id) DO UPDATE SET
       distance_km = excluded.distance_km,
       score = excluded.score,
       survival_sec = excluded.survival_sec,
       near_misses = excluded.near_misses,
       car_id = excluded.car_id,
       created_at = datetime('now')
     WHERE excluded.distance_km > distance_records.distance_km`
  ).bind(session.playerId, distanceKm, score, elapsedSec, nearMisses, carId).run();

  await env.DB.prepare(
    `UPDATE players SET
       total_distance_km = ROUND(total_distance_km + ?, 2),
       best_distance_km = MAX(best_distance_km, ?),
       xp = xp + ?,
       last_active_at = datetime('now')
     WHERE id = ?`
  ).bind(distanceKm, distanceKm, xpGain, session.playerId).run();

  return json({ accepted: true, verified: true, distanceKm, xpGain });
}
