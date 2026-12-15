// Cloudflare Worker: HMAC-SHA256 Session Auth & D1 Player Profiles

export function corsHeaders(origin = '*') {
  return {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  };
}

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: corsHeaders() });
}

async function getSigningKey(secret) {
  const raw = new TextEncoder().encode(secret || 'dev-only-insecure-fallback-set-JWT_SECRET');
  return crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

function toB64Url(buf) {
  const bytes = buf instanceof ArrayBuffer ? new Uint8Array(buf) : buf;
  let str = '';
  for (const b of bytes) str += String.fromCharCode(b);
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64Url(str) {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function signSessionToken(payload, secret) {
  const header = toB64Url(new TextEncoder().encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const body = toB64Url(new TextEncoder().encode(JSON.stringify({ ...payload, exp: Date.now() + 7 * 86400_000 })));
  const key = await getSigningKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${header}.${body}`));
  return `${header}.${body}.${toB64Url(sig)}`;
}

export async function verifySessionToken(token, secret) {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const key = await getSigningKey(secret);
    const ok = await crypto.subtle.verify(
      'HMAC',
      key,
      fromB64Url(parts[2]),
      new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
    );
    if (!ok) return null;
    const payload = JSON.parse(new TextDecoder().decode(fromB64Url(parts[1])));
    if (!payload.exp || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

export async function requirePlayer(request, env) {
  const auth = request.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  return verifySessionToken(token, env.JWT_SECRET);
}

async function verifyGoogleCredential(credential) {
  if (!credential) return null;
  try {
    const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
    if (!res.ok) return null;
    const d = await res.json();
    if (!d.sub) return null;
    return {
      sub: String(d.sub),
      email: d.email_verified === 'true' || d.email_verified === true ? String(d.email || '') : '',
      name: String(d.name || ''),
    };
  } catch {
    return null;
  }
}

export async function handleGoogleAuth(request, env) {
  const body = await request.json().catch(() => ({}));
  const verified = await verifyGoogleCredential(body.credential);
  const googleSub = verified?.sub || String(body.googleSub || '').trim().slice(0, 64);
  const email = verified?.email || String(body.email || '').trim().slice(0, 255);

  if (!googleSub) {
    return json({ error: 'Valid Google account ID required.' }, 400);
  }

  const existing = await env.DB.prepare(
    'SELECT id, username, country, xp, credits, total_distance_km, best_distance_km, races_completed, wins, losses, achievements_json, save_json, is_banned FROM players WHERE google_sub = ?'
  ).bind(googleSub).first();

  let player = existing;
  let isNew = false;

  if (!player) {
    isNew = true;
    const id = crypto.randomUUID();
    const base = (verified?.name || email.split('@')[0] || 'Driver').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 14) || 'Driver';
    const username = `${base}_${googleSub.slice(-5)}`;
    await env.DB.prepare(
      `INSERT INTO players (id, google_sub, verified_email, username, country, presence_status, last_active_at)
       VALUES (?, ?, ?, ?, ?, 'online', datetime('now'))`
    ).bind(id, googleSub, email || null, username, 'US').run();

    player = await env.DB.prepare(
      'SELECT id, username, country, xp, credits, total_distance_km, best_distance_km, races_completed, wins, losses, achievements_json, save_json, is_banned FROM players WHERE id = ?'
    ).bind(id).first();
  } else {
    if (player.is_banned) {
      return json({ error: 'This account is suspended by Project Sentinel.' }, 403);
    }
    await env.DB.prepare(
      `UPDATE players SET verified_email = COALESCE(?, verified_email), presence_status = 'online', last_active_at = datetime('now') WHERE id = ?`
    ).bind(email || null, player.id).run();
  }

  const sessionToken = await signSessionToken(
    { playerId: player.id, username: player.username, googleSub },
    env.JWT_SECRET
  );

  return json({
    ok: true,
    isNew,
    sessionToken,
    player: {
      id: player.id,
      username: player.username,
      country: player.country,
      xp: player.xp,
      credits: player.credits,
      totalDistanceKm: player.total_distance_km,
      bestDistanceKm: player.best_distance_km,
      racesCompleted: player.races_completed,
      wins: player.wins,
      losses: player.losses,
      achievements: JSON.parse(player.achievements_json || '[]'),
      saveData: JSON.parse(player.save_json || '{}'),
    },
  });
}

export async function handleUpdateUsername(request, env) {
  const session = await requirePlayer(request, env);
  if (!session) return json({ error: 'Authentication required.' }, 401);

  const body = await request.json().catch(() => ({}));
  const username = String(body.username || '').trim();
  const country = String(body.country || 'US').toUpperCase().slice(0, 2);

  if (!/^[a-zA-Z0-9_-]{3,24}$/.test(username)) {
    return json({ error: 'Username must be 3-24 characters (letters, numbers, _ or -).' }, 400);
  }

  const clash = await env.DB.prepare('SELECT id FROM players WHERE LOWER(username) = LOWER(?) AND id != ?')
    .bind(username, session.playerId)
    .first();
  if (clash) {
    return json({ error: `Username "${username}" is already taken.` }, 409);
  }

  await env.DB.prepare("UPDATE players SET username = ?, country = ?, last_active_at = datetime('now') WHERE id = ?")
    .bind(username, country, session.playerId)
    .run();

  const sessionToken = await signSessionToken(
    { playerId: session.playerId, username, googleSub: session.googleSub },
    env.JWT_SECRET
  );

  return json({ ok: true, username, country, sessionToken });
}

export async function handleSaveProfile(request, env) {
  const session = await requirePlayer(request, env);
  if (!session) return json({ error: 'Authentication required.' }, 401);

  const body = await request.json().catch(() => ({}));
  if (!body.saveData || typeof body.saveData !== 'object') {
    return json({ error: 'Invalid saveData.' }, 400);
  }

  const serialized = JSON.stringify(body.saveData);
  if (serialized.length > 200_000) {
    return json({ error: 'Save payload too large.' }, 413);
  }

  await env.DB.prepare("UPDATE players SET save_json = ?, last_active_at = datetime('now') WHERE id = ?")
    .bind(serialized, session.playerId)
    .run();

  return json({ ok: true, savedAt: new Date().toISOString() });
}
