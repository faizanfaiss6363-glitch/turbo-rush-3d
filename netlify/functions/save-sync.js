// Netlify Function: Cross-Device Per-Account Cloud Save & Restore
import { getPool, jsonResponse } from './_db.js';

export async function handler(event) {
  if (event.httpMethod === 'OPTIONS') {
    return jsonResponse(204, {});
  }

  const db = getPool();
  if (!db) {
    return jsonResponse(503, {
      configured: false,
      error: 'Cloud save sync requires DATABASE_URL in Netlify environment variables.',
    });
  }

  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS player_saves (
        google_sub VARCHAR(64) PRIMARY KEY,
        save_json JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    if (event.httpMethod === 'GET') {
      const sub = String(event.queryStringParameters?.googleSub || '').trim().slice(0, 64);
      if (!sub) return jsonResponse(400, { error: 'googleSub required' });
      const res = await db.query('SELECT save_json, updated_at FROM player_saves WHERE google_sub = $1', [sub]);
      if (res.rows.length === 0) {
        return jsonResponse(200, { found: false, save: null });
      }
      return jsonResponse(200, { found: true, save: res.rows[0].save_json, updatedAt: res.rows[0].updated_at });
    }

    if (event.httpMethod === 'POST') {
      const body = JSON.parse(event.body || '{}');
      const sub = String(body.googleSub || '').trim().slice(0, 64);
      if (!sub || !body.saveData) return jsonResponse(400, { error: 'googleSub and saveData required' });

      await db.query(
        `INSERT INTO player_saves (google_sub, save_json, updated_at)
         VALUES ($1, $2::jsonb, NOW())
         ON CONFLICT (google_sub) DO UPDATE SET save_json = EXCLUDED.save_json, updated_at = NOW()`,
        [sub, JSON.stringify(body.saveData)]
      );
      return jsonResponse(200, { ok: true, savedAt: new Date().toISOString() });
    }

    return jsonResponse(405, { error: 'Method not allowed' });
  } catch (err) {
    return jsonResponse(500, { error: err.message || 'Cloud save error' });
  }
}
