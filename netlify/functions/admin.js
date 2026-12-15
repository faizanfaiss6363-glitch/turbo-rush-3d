// Netlify Function: Owner-Only Developer & Admin Panel API
// Strictly requires server-side OWNER_ADMIN_TOKEN via Authorization: Bearer <token>.
import { getPool, ensureSchema, jsonResponse } from './_db.js';

export async function handler(event) {
  if (event.httpMethod === 'OPTIONS') {
    return jsonResponse(204, {});
  }
  if (event.httpMethod !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed' });
  }

  const configuredToken = process.env.OWNER_ADMIN_TOKEN;
  if (!configuredToken) {
    return jsonResponse(503, {
      authorized: false,
      configured: false,
      error: 'OWNER_ADMIN_TOKEN environment variable is not set on the server. Configure it in Netlify before enabling the Admin Panel.',
    });
  }

  const authHeader = event.headers?.authorization || event.headers?.Authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  if (!token || token !== configuredToken) {
    return jsonResponse(401, { authorized: false, error: 'Unauthorized: Invalid admin token.' });
  }

  const db = getPool();
  let totalUsers = 0;
  let activeUsers = 0;
  let users = [];

  if (db) {
    try {
      await ensureSchema(db);
      const countRes = await db.query(`
        SELECT
          COUNT(*)::int AS total_users,
          COUNT(*) FILTER (WHERE last_active_at >= NOW() - INTERVAL '15 minutes')::int AS active_users
        FROM players
      `);
      totalUsers = countRes.rows[0]?.total_users || 0;
      activeUsers = countRes.rows[0]?.active_users || 0;

      const listRes = await db.query(`
        SELECT
          p.display_name,
          p.verified_email,
          p.last_active_at,
          p.created_at,
          (s.save_json->>'highestCompletedLevel')::int AS highest_level,
          (s.save_json->>'credits')::int AS credits,
          (s.save_json->'distanceStats'->>'bestKm')::numeric AS best_km
        FROM players p
        LEFT JOIN player_saves s ON s.google_sub = p.google_sub
        ORDER BY p.last_active_at DESC
        LIMIT 200
      `);
      users = listRes.rows.map((r) => ({
        displayName: r.display_name,
        verifiedEmail: r.verified_email || '(not synced)',
        level: r.highest_level || 0,
        credits: r.credits || 0,
        bestKm: Number(r.best_km || 0),
        lastActiveAt: r.last_active_at,
      }));
    } catch (err) {
      return jsonResponse(500, { authorized: true, error: err.message });
    }
  }

  return jsonResponse(200, {
    authorized: true,
    databaseConfigured: Boolean(db),
    activeWindowMinutes: 15,
    totalUsers,
    activeUsers,
    users,
  });
}
