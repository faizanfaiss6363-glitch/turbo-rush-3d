// Cloudflare Worker: Server-Validated Friends, Requests, Blocking & Race Invites
import { json, requirePlayer } from './auth.js';

const MAX_FRIENDS = 100;
const MAX_PENDING_REQUESTS = 30;
const REQUEST_EXPIRY_DAYS = 30;
const INVITE_EXPIRY_SEC = 90;

function canonicalPair(idA, idB) {
  return idA < idB ? [idA, idB] : [idB, idA];
}

export async function handleFriendsState(request, env) {
  const session = await requirePlayer(request, env);
  if (!session) return json({ error: 'Authentication required.' }, 401);

  const pid = session.playerId;

  // Prune expired requests (>30 days) and expired invites (>90s)
  await env.DB.prepare("DELETE FROM friend_requests WHERE expires_at <= datetime('now')").run();
  await env.DB.prepare("DELETE FROM race_invites WHERE expires_at <= datetime('now')").run();
  await env.DB.prepare("UPDATE players SET last_active_at = datetime('now') WHERE id = ?").bind(pid).run();

  const friendsRes = await env.DB.prepare(
    `SELECT p.uid, p.username, p.xp, p.presence_status, p.last_active_at, p.current_room_code, p.country
     FROM friendships f
     JOIN players p ON p.id = CASE WHEN f.player_a_id = ? THEN f.player_b_id ELSE f.player_a_id END
     WHERE (f.player_a_id = ? OR f.player_b_id = ?) AND p.is_banned = 0
     ORDER BY p.last_active_at DESC`
  ).bind(pid, pid, pid).all();

  const incomingRes = await env.DB.prepare(
    `SELECT r.id, r.created_at, r.expires_at, p.uid, p.username, p.xp
     FROM friend_requests r
     JOIN players p ON p.id = r.from_player_id
     WHERE r.to_player_id = ? AND r.status = 'pending'
     ORDER BY r.created_at DESC`
  ).bind(pid).all();

  const outgoingRes = await env.DB.prepare(
    `SELECT r.id, r.created_at, r.expires_at, p.uid, p.username, p.xp
     FROM friend_requests r
     JOIN players p ON p.id = r.to_player_id
     WHERE r.from_player_id = ? AND r.status = 'pending'
     ORDER BY r.created_at DESC`
  ).bind(pid).all();

  const blockedRes = await env.DB.prepare(
    `SELECT p.uid, p.username
     FROM blocked_players b
     JOIN players p ON p.id = b.blocked_id
     WHERE b.blocker_id = ?`
  ).bind(pid).all();

  const invitesRes = await env.DB.prepare(
    `SELECT i.id, i.room_code, i.track_id, i.created_at, p.uid, p.username
     FROM race_invites i
     JOIN players p ON p.id = i.from_player_id
     WHERE i.to_player_id = ? AND i.status = 'pending'
     ORDER BY i.created_at DESC`
  ).bind(pid).all();

  return json({
    ok: true,
    friends: (friendsRes.results || []).map((f) => ({
      uid: f.uid,
      username: f.username,
      level: Math.floor((f.xp || 0) / 500) + 1,
      status: f.presence_status || 'offline',
      lastSeen: f.last_active_at,
      roomCode: f.current_room_code || null,
      country: f.country || 'US',
    })),
    incomingRequests: (incomingRes.results || []).map((r) => ({
      id: r.id,
      uid: r.uid,
      username: r.username,
      level: Math.floor((r.xp || 0) / 500) + 1,
      createdAt: r.created_at,
    })),
    outgoingRequests: (outgoingRes.results || []).map((r) => ({
      id: r.id,
      uid: r.uid,
      username: r.username,
      level: Math.floor((r.xp || 0) / 500) + 1,
      createdAt: r.created_at,
    })),
    blocked: blockedRes.results || [],
    incomingInvites: invitesRes.results || [],
  });
}

export async function handleSendFriendRequest(request, env) {
  const session = await requirePlayer(request, env);
  if (!session) return json({ error: 'Authentication required.' }, 401);

  const body = await request.json().catch(() => ({}));
  const targetUid = String(body.targetUid || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{8}$/.test(targetUid)) {
    return json({ error: 'Invalid UID format (must be 8 uppercase letters/digits).' }, 400);
  }

  const target = await env.DB.prepare('SELECT id, uid, username, is_banned FROM players WHERE uid = ?').bind(targetUid).first();
  if (!target || target.is_banned) {
    return json({ error: 'UID not found.' }, 404);
  }
  if (target.id === session.playerId) {
    return json({ error: "You can't add yourself." }, 400);
  }

  // Check block list (either direction)
  const blocked = await env.DB.prepare(
    'SELECT 1 FROM blocked_players WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)'
  ).bind(session.playerId, target.id, target.id, session.playerId).first();
  if (blocked) {
    return json({ error: 'Unable to send friend request to this player.' }, 403);
  }

  // Check already friends
  const [a, b] = canonicalPair(session.playerId, target.id);
  const already = await env.DB.prepare('SELECT 1 FROM friendships WHERE player_a_id = ? AND player_b_id = ?').bind(a, b).first();
  if (already) {
    return json({ error: 'Already friends.' }, 409);
  }

  // Check duplicate pending request
  const dup = await env.DB.prepare(
    "SELECT 1 FROM friend_requests WHERE ((from_player_id = ? AND to_player_id = ?) OR (from_player_id = ? AND to_player_id = ?)) AND status = 'pending'"
  ).bind(session.playerId, target.id, target.id, session.playerId).first();
  if (dup) {
    return json({ error: 'Request already sent.' }, 409);
  }

  // Enforce limits & spam rate-limit
  const fCount = await env.DB.prepare('SELECT COUNT(*) AS c FROM friendships WHERE player_a_id = ? OR player_b_id = ?').bind(session.playerId, session.playerId).first();
  if ((fCount?.c || 0) >= MAX_FRIENDS) {
    return json({ error: `Friend limit reached (${MAX_FRIENDS}).` }, 400);
  }
  const pCount = await env.DB.prepare("SELECT COUNT(*) AS c FROM friend_requests WHERE from_player_id = ? AND status = 'pending'").bind(session.playerId).first();
  if ((pCount?.c || 0) >= MAX_PENDING_REQUESTS) {
    return json({ error: `Max pending requests reached (${MAX_PENDING_REQUESTS}).` }, 400);
  }
  const recent = await env.DB.prepare(
    "SELECT 1 FROM friend_requests WHERE from_player_id = ? AND created_at >= datetime('now', '-3 seconds')"
  ).bind(session.playerId).first();
  if (recent) {
    return json({ error: 'Please wait a moment before sending another request.' }, 429);
  }

  await env.DB.prepare(
    `INSERT INTO friend_requests (id, from_player_id, to_player_id, status, expires_at)
     VALUES (?, ?, ?, 'pending', datetime('now', '+${REQUEST_EXPIRY_DAYS} days'))`
  ).bind(crypto.randomUUID(), session.playerId, target.id).run();

  return json({ ok: true, sentTo: target.username, uid: target.uid });
}

export async function handleRespondFriendRequest(request, env) {
  const session = await requirePlayer(request, env);
  if (!session) return json({ error: 'Authentication required.' }, 401);

  const body = await request.json().catch(() => ({}));
  const reqId = String(body.requestId || '');
  const accept = Boolean(body.accept);

  const req = await env.DB.prepare(
    "SELECT * FROM friend_requests WHERE id = ? AND to_player_id = ? AND status = 'pending'"
  ).bind(reqId, session.playerId).first();
  if (!req) return json({ error: 'Friend request not found or expired.' }, 404);

  await env.DB.prepare('DELETE FROM friend_requests WHERE id = ?').bind(reqId).run();
  if (accept) {
    const [a, b] = canonicalPair(req.from_player_id, req.to_player_id);
    await env.DB.prepare('INSERT OR IGNORE INTO friendships (player_a_id, player_b_id) VALUES (?, ?)').bind(a, b).run();
  }
  return json({ ok: true, accepted: accept });
}

export async function handleCancelFriendRequest(request, env) {
  const session = await requirePlayer(request, env);
  if (!session) return json({ error: 'Authentication required.' }, 401);
  const body = await request.json().catch(() => ({}));
  await env.DB.prepare('DELETE FROM friend_requests WHERE id = ? AND from_player_id = ?').bind(String(body.requestId || ''), session.playerId).run();
  return json({ ok: true });
}

export async function handleRemoveFriend(request, env) {
  const session = await requirePlayer(request, env);
  if (!session) return json({ error: 'Authentication required.' }, 401);
  const body = await request.json().catch(() => ({}));
  const target = await env.DB.prepare('SELECT id FROM players WHERE uid = ?').bind(String(body.targetUid || '').toUpperCase()).first();
  if (!target) return json({ error: 'Player not found.' }, 404);
  const [a, b] = canonicalPair(session.playerId, target.id);
  await env.DB.prepare('DELETE FROM friendships WHERE player_a_id = ? AND player_b_id = ?').bind(a, b).run();
  return json({ ok: true });
}

export async function handleBlockPlayer(request, env) {
  const session = await requirePlayer(request, env);
  if (!session) return json({ error: 'Authentication required.' }, 401);
  const body = await request.json().catch(() => ({}));
  const target = await env.DB.prepare('SELECT id FROM players WHERE uid = ?').bind(String(body.targetUid || '').toUpperCase()).first();
  if (!target || target.id === session.playerId) return json({ error: 'Invalid player.' }, 400);

  const [a, b] = canonicalPair(session.playerId, target.id);
  await env.DB.prepare('DELETE FROM friendships WHERE player_a_id = ? AND player_b_id = ?').bind(a, b).run();
  await env.DB.prepare('DELETE FROM friend_requests WHERE (from_player_id = ? AND to_player_id = ?) OR (from_player_id = ? AND to_player_id = ?)').bind(session.playerId, target.id, target.id, session.playerId).run();
  await env.DB.prepare('INSERT OR IGNORE INTO blocked_players (blocker_id, blocked_id) VALUES (?, ?)').bind(session.playerId, target.id).run();
  return json({ ok: true });
}

export async function handleRaceInvite(request, env) {
  const session = await requirePlayer(request, env);
  if (!session) return json({ error: 'Authentication required.' }, 401);
  const body = await request.json().catch(() => ({}));

  if (body.action === 'respond') {
    const inv = await env.DB.prepare("SELECT * FROM race_invites WHERE id = ? AND to_player_id = ? AND status = 'pending'")
      .bind(String(body.inviteId || ''), session.playerId).first();
    if (!inv) return json({ error: 'Invite expired or not found.' }, 404);
    await env.DB.prepare('DELETE FROM race_invites WHERE id = ?').bind(inv.id).run();
    return json({ ok: true, accepted: Boolean(body.accept), roomCode: inv.room_code, trackId: inv.track_id });
  }

  const target = await env.DB.prepare('SELECT id, username, presence_status FROM players WHERE uid = ?').bind(String(body.targetUid || '').toUpperCase()).first();
  if (!target) return json({ error: 'Friend not found.' }, 404);

  const [a, b] = canonicalPair(session.playerId, target.id);
  const isFriend = await env.DB.prepare('SELECT 1 FROM friendships WHERE player_a_id = ? AND player_b_id = ?').bind(a, b).first();
  if (!isFriend) return json({ error: 'You can only invite accepted friends.' }, 403);

  const blocked = await env.DB.prepare('SELECT 1 FROM blocked_players WHERE blocker_id = ? AND blocked_id = ?').bind(target.id, session.playerId).first();
  if (blocked) return json({ error: 'Cannot invite this player.' }, 403);

  await env.DB.prepare(
    `INSERT INTO race_invites (id, from_player_id, to_player_id, room_code, track_id, status, expires_at)
     VALUES (?, ?, ?, ?, ?, 'pending', datetime('now', '+${INVITE_EXPIRY_SEC} seconds'))`
  ).bind(crypto.randomUUID(), session.playerId, target.id, String(body.roomCode || '').toUpperCase(), String(body.trackId || 'level_01_sunset_coast')).run();

  return json({ ok: true, invited: target.username });
}
