// Cloudflare Worker: HMAC-SHA256 Session Auth, Permanent Short UIDs & D1 Profiles

const UID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 chars, no 0/O/1/I
const PROFANITY_LIST = ['fuck', 'shit', 'bitch', 'asshole', 'nigger', 'cunt', 'slut', 'whore'];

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

export function sanitizeText(str, maxLen = 24) {
  return String(str || '').replace(/[<>&"'`]/g, '').trim().slice(0, maxLen);
}

export function containsProfanity(str) {
  const lower = String(str || '').toLowerCase();
  return PROFANITY_LIST.some((w) => lower.includes(w));
}

export async function generateUniqueUid(env) {
  for (let attempt = 0; attempt < 12; attempt++) {
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    let uid = '';
    for (let i = 0; i < 8; i++) {
      uid += UID_ALPHABET[bytes[i] % UID_ALPHABET.length];
    }
    const exists = await env.DB.prepare('SELECT 1 FROM players WHERE uid = ?').bind(uid).first();
    if (!exists) return uid;
  }
  throw new Error('Failed to generate unique UID');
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

async function formatPlayerProfile(env, playerRow) {
  const friendCountRow = await env.DB.prepare(
    'SELECT COUNT(*) AS c FROM friendships WHERE player_a_id = ? OR player_b_id = ?'
  ).bind(playerRow.id, playerRow.id).first();
  const bestTimeRow = await env.DB.prepare(
    'SELECT MIN(best_time_sec) AS t FROM race_records WHERE player_id = ?'
  ).bind(playerRow.id).first();

  return {
    id: playerRow.id,
    uid: playerRow.uid,
    username: playerRow.username,
    country: playerRow.country || 'US',
    xp: playerRow.xp || 0,
    level: Math.floor((playerRow.xp || 0) / 500) + 1,
    credits: playerRow.credits || 0,
    totalDistanceKm: playerRow.total_distance_km || 0,
    bestDistanceKm: playerRow.best_distance_km || 0,
    racesCompleted: playerRow.races_completed || 0,
    wins: playerRow.wins || 0,
    losses: playerRow.losses || 0,
    nearMisses: playerRow.near_misses || 0,
    favoriteCar: playerRow.favorite_car || 'apex_gt',
    bestTimeSec: bestTimeRow?.t || null,
    presenceStatus: playerRow.presence_status || 'online',
    lastActiveAt: playerRow.last_active_at,
    currentRoomCode: playerRow.current_room_code || null,
    friendCount: friendCountRow?.c || 0,
    achievements: JSON.parse(playerRow.achievements_json || '[]'),
  };
}

export async function handleGuestAuth(request, env) {
  const body = await request.json().catch(() => ({}));
  const existingSession = body.sessionToken ? await verifySessionToken(body.sessionToken, env.JWT_SECRET) : null;

  if (existingSession?.playerId) {
    const row = await env.DB.prepare('SELECT * FROM players WHERE id = ?').bind(existingSession.playerId).first();
    if (row) {
      if (!row.uid) {
        const uid = await generateUniqueUid(env);
        await env.DB.prepare('UPDATE players SET uid = ? WHERE id = ?').bind(uid, row.id).run();
        row.uid = uid;
      }
      await env.DB.prepare("UPDATE players SET presence_status = 'online', last_active_at = datetime('now') WHERE id = ?").bind(row.id).run();
      return json({ ok: true, sessionToken: body.sessionToken, player: await formatPlayerProfile(env, row) });
    }
  }

  const id = crypto.randomUUID();
  const uid = await generateUniqueUid(env);
  const username = `Guest_${uid.slice(0, 5)}`;
  await env.DB.prepare(
    `INSERT INTO players (id, uid, username, country, presence_status, last_active_at)
     VALUES (?, ?, ?, 'US', 'online', datetime('now'))`
  ).bind(id, uid, username).run();

  const row = await env.DB.prepare('SELECT * FROM players WHERE id = ?').bind(id).first();
  const sessionToken = await signSessionToken({ playerId: id, uid, username }, env.JWT_SECRET);
  return json({ ok: true, isNew: true, sessionToken, player: await formatPlayerProfile(env, row) });
}

export async function handleGoogleAuth(request, env) {
  const body = await request.json().catch(() => ({}));
  const verified = await verifyGoogleCredential(body.credential);
  const googleSub = verified?.sub || String(body.googleSub || '').trim().slice(0, 64);
  const email = verified?.email || String(body.email || '').trim().slice(0, 255);
  if (!googleSub) return json({ error: 'Valid Google account ID required.' }, 400);

  const guestSession = body.guestSessionToken ? await verifySessionToken(body.guestSessionToken, env.JWT_SECRET) : null;
  let player = await env.DB.prepare('SELECT * FROM players WHERE google_sub = ?').bind(googleSub).first();
  let isNew = false;

  if (!player && guestSession?.playerId) {
    // Upgrade existing guest row to Google account while preserving permanent UID!
    const guestRow = await env.DB.prepare('SELECT * FROM players WHERE id = ? AND google_sub IS NULL').bind(guestSession.playerId).first();
    if (guestRow) {
      await env.DB.prepare(
        "UPDATE players SET google_sub = ?, verified_email = ?, presence_status = 'online', last_active_at = datetime('now') WHERE id = ?"
      ).bind(googleSub, email || null, guestRow.id).run();
      player = await env.DB.prepare('SELECT * FROM players WHERE id = ?').bind(guestRow.id).first();
    }
  }

  if (!player) {
    isNew = true;
    const id = crypto.randomUUID();
    const uid = await generateUniqueUid(env);
    const base = (verified?.name || email.split('@')[0] || 'Driver').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 14) || 'Driver';
    const username = `${base}_${uid.slice(0, 4)}`;
    await env.DB.prepare(
      `INSERT INTO players (id, uid, google_sub, verified_email, username, country, presence_status, last_active_at)
       VALUES (?, ?, ?, ?, ?, 'US', 'online', datetime('now'))`
    ).bind(id, uid, googleSub, email || null, username).run();
    player = await env.DB.prepare('SELECT * FROM players WHERE id = ?').bind(id).first();
  } else {
    if (player.is_banned) return json({ error: 'This account is suspended by Project Sentinel.' }, 403);
    if (!player.uid) {
      const uid = await generateUniqueUid(env);
      await env.DB.prepare('UPDATE players SET uid = ? WHERE id = ?').bind(uid, player.id).run();
      player.uid = uid;
    }
    await env.DB.prepare(
      "UPDATE players SET verified_email = COALESCE(?, verified_email), presence_status = 'online', last_active_at = datetime('now') WHERE id = ?"
    ).bind(email || null, player.id).run();
  }

  const sessionToken = await signSessionToken(
    { playerId: player.id, uid: player.uid, username: player.username, googleSub },
    env.JWT_SECRET
  );

  const profile = await formatPlayerProfile(env, player);
  return json({
    ok: true,
    isNew,
    sessionToken,
    player: { ...profile, saveData: JSON.parse(player.save_json || '{}') },
  });
}

export async function handleUpdateUsername(request, env) {
  const session = await requirePlayer(request, env);
  if (!session) return json({ error: 'Authentication required.' }, 401);

  const body = await request.json().catch(() => ({}));
  const username = sanitizeText(body.username, 24);
  const country = String(body.country || 'US').toUpperCase().slice(0, 2);
  const favoriteCar = body.favoriteCar ? String(body.favoriteCar).slice(0, 48) : null;

  if (!/^[a-zA-Z0-9_-]{3,24}$/.test(username)) {
    return json({ error: 'Display name must be 3-24 characters (letters, numbers, _ or -).' }, 400);
  }
  if (containsProfanity(username)) {
    return json({ error: 'Please choose an appropriate display name.' }, 400);
  }

  const clash = await env.DB.prepare('SELECT id FROM players WHERE LOWER(username) = LOWER(?) AND id != ?')
    .bind(username, session.playerId)
    .first();
  if (clash) return json({ error: `Username "${username}" is already taken.` }, 409);

  await env.DB.prepare(
    "UPDATE players SET username = ?, country = ?, favorite_car = COALESCE(?, favorite_car), last_active_at = datetime('now') WHERE id = ?"
  ).bind(username, country, favoriteCar, session.playerId).run();

  const sessionToken = await signSessionToken(
    { playerId: session.playerId, uid: session.uid, username, googleSub: session.googleSub },
    env.JWT_SECRET
  );
  return json({ ok: true, username, country, sessionToken });
}

export async function handleGetPublicProfile(request, env) {
  const url = new URL(request.url);
  const uid = String(url.searchParams.get('uid') || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{6,12}$/.test(uid)) {
    return json({ error: 'Invalid UID format.' }, 400);
  }
  const row = await env.DB.prepare('SELECT * FROM players WHERE uid = ? AND is_banned = 0').bind(uid).first();
  if (!row) return json({ error: 'Player UID not found.' }, 404);
  return json({ ok: true, profile: await formatPlayerProfile(env, row) });
}

export async function handleSaveProfile(request, env) {
  const session = await requirePlayer(request, env);
  if (!session) return json({ error: 'Authentication required.' }, 401);
  const body = await request.json().catch(() => ({}));
  if (!body.saveData || typeof body.saveData !== 'object') return json({ error: 'Invalid saveData.' }, 400);

  const serialized = JSON.stringify(body.saveData);
  if (serialized.length > 200_000) return json({ error: 'Save payload too large.' }, 413);

  const favCar = body.saveData.selectedCarId ? String(body.saveData.selectedCarId).slice(0, 48) : 'apex_gt';
  const status = body.presenceStatus ? String(body.presenceStatus).slice(0, 20) : 'online';
  const roomCode = body.roomCode ? String(body.roomCode).slice(0, 12) : null;

  await env.DB.prepare(
    "UPDATE players SET save_json = ?, favorite_car = ?, presence_status = ?, current_room_code = ?, last_active_at = datetime('now') WHERE id = ?"
  ).bind(serialized, favCar, status, roomCode, session.playerId).run();

  return json({ ok: true, savedAt: new Date().toISOString() });
}
