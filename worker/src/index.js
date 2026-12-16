import { corsHeaders, json, requirePlayer, handleGuestAuth, handleGoogleAuth, handleUpdateUsername, handleGetPublicProfile, handleSaveProfile } from './auth.js';
import { handleGetLeaderboard, handleSubmitDistance } from './leaderboard.js';
import {
  handleFriendsState,
  handleSendFriendRequest,
  handleRespondFriendRequest,
  handleCancelFriendRequest,
  handleRemoveFriend,
  handleBlockPlayer,
  handleRaceInvite,
} from './friends.js';
import { RaceRoomDO } from './durable/RaceRoomDO.js';
import { RoomDirectoryDO } from './durable/RoomDirectoryDO.js';

export { RaceRoomDO, RoomDirectoryDO };

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    try {
      if (path === '/api/health') {
        return json({ ok: true, service: 'turbo-rush-3d-api', runtime: 'cloudflare-workers' });
      }

      // Auth & Player Profile
      if (path === '/api/auth/guest' && request.method === 'POST') {
        return handleGuestAuth(request, env);
      }
      if (path === '/api/auth/google' && request.method === 'POST') {
        return handleGoogleAuth(request, env);
      }
      if (path === '/api/auth/username' && request.method === 'POST') {
        return handleUpdateUsername(request, env);
      }
      if (path === '/api/profile' && request.method === 'GET') {
        return handleGetPublicProfile(request, env);
      }
      if (path === '/api/profile/save' && request.method === 'POST') {
        return handleSaveProfile(request, env);
      }

      // Friends, Requests, Blocking & Race Invites
      if (path === '/api/friends/state' && request.method === 'GET') {
        return handleFriendsState(request, env);
      }
      if (path === '/api/friends/request' && request.method === 'POST') {
        return handleSendFriendRequest(request, env);
      }
      if (path === '/api/friends/respond' && request.method === 'POST') {
        return handleRespondFriendRequest(request, env);
      }
      if (path === '/api/friends/cancel' && request.method === 'POST') {
        return handleCancelFriendRequest(request, env);
      }
      if (path === '/api/friends/remove' && request.method === 'POST') {
        return handleRemoveFriend(request, env);
      }
      if (path === '/api/friends/block' && request.method === 'POST') {
        return handleBlockPlayer(request, env);
      }
      if (path === '/api/friends/invite' && request.method === 'POST') {
        return handleRaceInvite(request, env);
      }

      // Worldwide Leaderboards
      if (path === '/api/leaderboard' && request.method === 'GET') {
        return handleGetLeaderboard(request, env);
      }
      if (path === '/api/leaderboard/distance' && request.method === 'POST') {
        return handleSubmitDistance(request, env);
      }

      // Room Directory & Creation
      if (path === '/api/rooms' && request.method === 'GET') {
        const dir = env.ROOM_DIRECTORY.getByName('global');
        const rooms = await dir.listPublicRooms();
        return json({ ok: true, rooms });
      }

      if (path === '/api/rooms' && request.method === 'POST') {
        const session = await requirePlayer(request, env);
        if (!session) return json({ error: 'Authentication required.' }, 401);

        const body = await request.json().catch(() => ({}));
        const code = Math.random().toString(36).slice(2, 8).toUpperCase();
        const name = String(body.name || `${session.username}'s Room`).trim().slice(0, 40);
        const mode = body.mode === 'openworld' ? 'openworld' : 'race';
        const trackId = String(body.trackId || 'level_01_sunset_coast').slice(0, 64);
        const isPrivate = Boolean(body.isPrivate);
        const maxPlayers = Math.min(8, Math.max(2, Number(body.maxPlayers || 5)));

        const roomStub = env.RACE_ROOM.getByName(code);
        await roomStub.initRoom({
          code,
          name,
          mode,
          trackId,
          isPrivate,
          hostPlayerId: session.playerId,
          hostUsername: session.username,
          maxPlayers,
        });

        return json({ ok: true, code, name, mode, trackId, isPrivate, maxPlayers });
      }

      // Chat Report Moderation
      if (path === '/api/chat/report' && request.method === 'POST') {
        const session = await requirePlayer(request, env);
        if (!session) return json({ error: 'Authentication required.' }, 401);
        const body = await request.json().catch(() => ({}));
        await env.DB.prepare(
          'INSERT INTO chat_reports (id, reporter_id, reported_username, room_code, message, reason) VALUES (?, ?, ?, ?, ?, ?)'
        ).bind(
          crypto.randomUUID(),
          session.playerId,
          String(body.reportedUsername || '').slice(0, 24),
          String(body.roomCode || '').slice(0, 12),
          String(body.message || '').slice(0, 200),
          String(body.reason || 'spam_or_abuse').slice(0, 64)
        ).run();
        return json({ ok: true, reported: true });
      }

      // Admin Panel (Server-verified OWNER_ADMIN_TOKEN)
      if (path === '/api/admin' && request.method === 'POST') {
        if (!env.OWNER_ADMIN_TOKEN) {
          return json({ authorized: false, error: 'OWNER_ADMIN_TOKEN secret not configured.' }, 503);
        }
        const auth = request.headers.get('Authorization') || '';
        const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
        if (!token || token !== env.OWNER_ADMIN_TOKEN) {
          return json({ authorized: false, error: 'Unauthorized' }, 401);
        }
        const counts = await env.DB.prepare(
          `SELECT COUNT(*) AS total_users,
                  SUM(CASE WHEN last_active_at >= datetime('now', '-15 minutes') THEN 1 ELSE 0 END) AS active_users
           FROM players`
        ).first();
        const usersRes = await env.DB.prepare(
          `SELECT username, verified_email, xp, credits, best_distance_km, wins, last_active_at
           FROM players ORDER BY last_active_at DESC LIMIT 200`
        ).all();
        return json({
          authorized: true,
          databaseConfigured: true,
          totalUsers: counts?.total_users || 0,
          activeUsers: counts?.active_users || 0,
          users: (usersRes.results || []).map((r) => ({
            displayName: r.username,
            verifiedEmail: r.verified_email || '(not synced)',
            level: Math.floor((r.xp || 0) / 500),
            credits: r.credits || 0,
            bestKm: r.best_distance_km || 0,
            lastActiveAt: r.last_active_at,
          })),
        });
      }

      // WebSocket Room Upgrade: /ws/room/:code
      if (path.startsWith('/ws/room/')) {
        const code = path.slice('/ws/room/'.length).trim().toUpperCase();
        if (!code) return new Response('Room code required', { status: 400 });
        const roomStub = env.RACE_ROOM.getByName(code);
        return roomStub.fetch(request);
      }

      return json({ error: 'Not found' }, 404);
    } catch (err) {
      return json({ error: err.message || 'Internal Worker error' }, 500);
    }
  },
};
