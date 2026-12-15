// Netlify Function: Google Account Sign-In, Heartbeat & Globally Unique Display Name Registration
import { getPool, ensureSchema, jsonResponse } from './_db.js';

async function verifyGoogleToken(credential) {
  if (!credential) return null;
  try {
    const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
    if (!res.ok) return null;
    const data = await res.json();
    if (!data.sub) return null;
    return {
      sub: String(data.sub).slice(0, 64),
      email: data.email_verified === 'true' || data.email_verified === true ? String(data.email || '').slice(0, 255) : null,
      name: String(data.name || '').slice(0, 64),
    };
  } catch {
    return null;
  }
}

export async function handler(event) {
  if (event.httpMethod === 'OPTIONS') {
    return jsonResponse(204, {});
  }
  if (event.httpMethod !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed' });
  }

  const db = getPool();
  if (!db) {
    return jsonResponse(503, {
      configured: false,
      error: 'Backend database not configured. Set DATABASE_URL in Netlify environment variables (see SETUP_BACKEND.md).',
    });
  }

  try {
    await ensureSchema(db);
    const body = JSON.parse(event.body || '{}');
    const action = body.action || 'register_name';

    if (action === 'google_signin') {
      const verified = await verifyGoogleToken(body.credential);
      const googleSub = verified?.sub || String(body.googleSub || '').trim().slice(0, 64);
      const email = verified?.email || String(body.email || '').trim().slice(0, 255);
      if (!googleSub) {
        return jsonResponse(400, { error: 'Missing Google account ID.' });
      }

      const existing = await db.query(
        'SELECT id, display_name, country FROM players WHERE google_sub = $1',
        [googleSub]
      );
      if (existing.rows.length > 0) {
        const row = existing.rows[0];
        await db.query(
          'UPDATE players SET verified_email = COALESCE($1, verified_email), last_active_at = NOW() WHERE id = $2',
          [email || null, row.id]
        );
        return jsonResponse(200, {
          ok: true,
          isNew: false,
          playerId: row.id,
          displayName: row.display_name,
          country: row.country,
        });
      }

      // Create new player row with unique auto-generated starter username if none yet
      const baseHandle = (verified?.name || email.split('@')[0] || 'Driver')
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(0, 14) || 'Driver';
      const uniqueName = `${baseHandle}_${googleSub.slice(-5)}`;
      const ins = await db.query(
        'INSERT INTO players (google_sub, verified_email, display_name, country, presence_status, last_active_at) VALUES ($1, $2, $3, $4, $5, NOW()) ON CONFLICT (google_sub) DO UPDATE SET last_active_at = NOW() RETURNING id, display_name, country',
        [googleSub, email || null, uniqueName, 'US', 'online']
      );
      return jsonResponse(200, {
        ok: true,
        isNew: true,
        playerId: ins.rows[0].id,
        displayName: ins.rows[0].display_name,
        country: ins.rows[0].country,
      });
    }

    if (action === 'heartbeat') {
      const googleSub = String(body.googleSub || '').trim().slice(0, 64);
      if (googleSub) {
        await db.query(
          'UPDATE players SET last_active_at = NOW(), presence_status = $1 WHERE google_sub = $2',
          [body.status || 'online', googleSub]
        );
      }
      return jsonResponse(200, { ok: true });
    }

    // register_name
    const name = String(body.displayName || '').trim();
    const country = String(body.country || 'US').toUpperCase().slice(0, 2);
    const googleSub = body.googleSub ? String(body.googleSub).trim().slice(0, 64) : null;

    if (!/^[a-zA-Z0-9_-]{3,24}$/.test(name)) {
      return jsonResponse(400, { error: 'Display name must be 3-24 characters (letters, numbers, _ or -).' });
    }

    const existing = await db.query(
      'SELECT id, google_sub, display_name FROM players WHERE LOWER(display_name) = LOWER($1)',
      [name]
    );
    if (existing.rows.length > 0) {
      const row = existing.rows[0];
      if (!googleSub || (row.google_sub && row.google_sub !== googleSub)) {
        return jsonResponse(409, { error: `Username "${name}" is already taken.` });
      }
      await db.query('UPDATE players SET country = $1, last_active_at = NOW() WHERE id = $2', [country, row.id]);
      return jsonResponse(200, { ok: true, playerId: row.id, displayName: row.display_name, country });
    }

    if (googleSub) {
      const bySub = await db.query('SELECT id FROM players WHERE google_sub = $1', [googleSub]);
      if (bySub.rows.length > 0) {
        const upd = await db.query(
          'UPDATE players SET display_name = $1, country = $2, last_active_at = NOW() WHERE id = $3 RETURNING id, display_name, country',
          [name, country, bySub.rows[0].id]
        );
        return jsonResponse(200, { ok: true, playerId: upd.rows[0].id, displayName: upd.rows[0].display_name, country: upd.rows[0].country });
      }
    }

    const ins = await db.query(
      'INSERT INTO players (google_sub, display_name, country) VALUES ($1, $2, $3) RETURNING id, display_name, country',
      [googleSub, name, country]
    );
    return jsonResponse(200, {
      ok: true,
      playerId: ins.rows[0].id,
      displayName: ins.rows[0].display_name,
      country: ins.rows[0].country,
    });
  } catch (err) {
    return jsonResponse(500, { error: err.message || 'Database error' });
  }
}
