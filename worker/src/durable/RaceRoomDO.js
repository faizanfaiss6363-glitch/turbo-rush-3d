import { DurableObject } from 'cloudflare:workers';
import { verifySessionToken } from '../auth.js';

export class RaceRoomDO extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS room_meta (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          code TEXT NOT NULL,
          name TEXT NOT NULL,
          mode TEXT NOT NULL DEFAULT 'race',
          track_id TEXT NOT NULL DEFAULT 'level_01_sunset_coast',
          is_private INTEGER NOT NULL DEFAULT 0,
          host_player_id TEXT NOT NULL,
          host_username TEXT NOT NULL,
          max_players INTEGER NOT NULL DEFAULT 5,
          status TEXT NOT NULL DEFAULT 'waiting',
          race_start_at INTEGER DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS room_results (
          player_id TEXT PRIMARY KEY,
          username TEXT NOT NULL,
          car_id TEXT NOT NULL,
          finish_time_sec REAL NOT NULL,
          rank INTEGER NOT NULL
        );
      `);
    });
  }

  async initRoom(meta) {
    this.ctx.storage.sql.exec(
      `INSERT INTO room_meta (id, code, name, mode, track_id, is_private, host_player_id, host_username, max_players, status, race_start_at)
       VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, 'waiting', 0)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         mode = excluded.mode,
         track_id = excluded.track_id,
         is_private = excluded.is_private,
         max_players = excluded.max_players`,
      meta.code,
      meta.name,
      meta.mode || 'race',
      meta.trackId || 'level_01_sunset_coast',
      meta.isPrivate ? 1 : 0,
      meta.hostPlayerId,
      meta.hostUsername,
      meta.maxPlayers || 5
    );
    await this.syncDirectory();
    return { ok: true };
  }

  getMeta() {
    return this.ctx.storage.sql.exec('SELECT * FROM room_meta WHERE id = 1').toArray()[0] || null;
  }

  async syncDirectory() {
    const meta = this.getMeta();
    if (!meta) return;
    const sockets = this.ctx.getWebSockets();
    const dir = this.env.ROOM_DIRECTORY.getByName('global');
    if (sockets.length === 0 && meta.status !== 'waiting') {
      await dir.removeRoom(meta.code);
      return;
    }
    await dir.upsertRoom({
      code: meta.code,
      name: meta.name,
      mode: meta.mode,
      trackId: meta.track_id,
      isPrivate: Boolean(meta.is_private),
      hostUsername: meta.host_username,
      playerCount: sockets.length,
      maxPlayers: meta.max_players,
      status: meta.status,
    });
  }

  async fetch(request) {
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 });
    }

    const url = new URL(request.url);
    const token = url.searchParams.get('token') || '';
    const session = await verifySessionToken(token, this.env.JWT_SECRET);
    if (!session) {
      return new Response('Unauthorized WebSocket session', { status: 401 });
    }

    const meta = this.getMeta();
    if (!meta) {
      return new Response('Room not found', { status: 404 });
    }

    const carId = (url.searchParams.get('carId') || 'apex_gt').slice(0, 48);
    const existingSockets = this.ctx.getWebSockets();

    // Prevent duplicate player sessions: replace previous socket if same playerId reconnects
    let activeCount = 0;
    for (const sock of existingSockets) {
      const att = sock.deserializeAttachment();
      if (att?.playerId === session.playerId) {
        try {
          sock.close(4001, 'Replaced by new session');
        } catch {
          // Ignore close error
        }
      } else {
        activeCount++;
      }
    }

    if (activeCount >= meta.max_players) {
      return new Response('Room is full', { status: 409 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    // WebSocket Hibernation API acceptance
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      playerId: session.playerId,
      username: session.username,
      carId,
      ready: false,
      connected: true,
      x: 0,
      z: 0,
      yaw: 0,
      speed: 0,
      lap: 1,
      prog: 0,
      finished: false,
      lastChatAt: 0,
    });

    await this.broadcastRoomState();
    await this.syncDirectory();

    return new Response(null, { status: 101, webSocket: client });
  }

  getPlayerRoster() {
    const list = [];
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment();
      if (att) {
        list.push({
          playerId: att.playerId,
          username: att.username,
          carId: att.carId,
          ready: Boolean(att.ready),
          connected: true,
          lap: att.lap || 1,
          prog: att.prog || 0,
          finished: Boolean(att.finished),
        });
      }
    }
    return list;
  }

  broadcast(payload, excludeWs = null) {
    const raw = JSON.stringify(payload);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === excludeWs) continue;
      try {
        ws.send(raw);
      } catch {
        // Ignore broken sockets
      }
    }
  }

  async broadcastRoomState() {
    const meta = this.getMeta();
    if (!meta) return;
    this.broadcast({
      t: 'room_state',
      room: {
        code: meta.code,
        name: meta.name,
        mode: meta.mode,
        trackId: meta.track_id,
        isPrivate: Boolean(meta.is_private),
        hostPlayerId: meta.host_player_id,
        status: meta.status,
        raceStartAt: meta.race_start_at,
      },
      players: this.getPlayerRoster(),
    });
  }

  async webSocketMessage(ws, message) {
    let msg = null;
    try {
      msg = JSON.parse(typeof message === 'string' ? message : new TextDecoder().decode(message));
    } catch {
      return;
    }
    const att = ws.deserializeAttachment();
    if (!att) return;

    if (msg.t === 'ping') {
      ws.send(JSON.stringify({ t: 'pong', ts: msg.ts || Date.now() }));
      return;
    }

    if (msg.t === 'ready') {
      att.ready = Boolean(msg.ready);
      if (msg.carId) att.carId = String(msg.carId).slice(0, 48);
      ws.serializeAttachment(att);
      await this.broadcastRoomState();
      return;
    }

    if (msg.t === 'start_race') {
      const meta = this.getMeta();
      if (!meta || meta.host_player_id !== att.playerId) return;
      const raceStartAt = Date.now() + 3500;
      this.ctx.storage.sql.exec("UPDATE room_meta SET status = 'racing', race_start_at = ? WHERE id = 1", raceStartAt);
      this.ctx.storage.sql.exec('DELETE FROM room_results');
      for (const s of this.ctx.getWebSockets()) {
        const a = s.deserializeAttachment();
        if (a) {
          a.finished = false;
          a.lap = 1;
          a.prog = 0;
          s.serializeAttachment(a);
        }
      }
      this.broadcast({ t: 'race_countdown', raceStartAt, trackId: meta.track_id, mode: meta.mode });
      await this.syncDirectory();
      return;
    }

    if (msg.t === 'pos') {
      // High-frequency movement & rotation relay (no DB writes!)
      att.x = Number(msg.x || 0);
      att.z = Number(msg.z || 0);
      att.yaw = Number(msg.yaw || 0);
      att.speed = Number(msg.speed || 0);
      att.lap = Number(msg.lap || 1);
      att.prog = Number(msg.prog || 0);
      ws.serializeAttachment(att);

      this.broadcast(
        {
          t: 'pos',
          id: att.playerId,
          u: att.username,
          c: att.carId,
          x: Math.round(att.x * 100) / 100,
          z: Math.round(att.z * 100) / 100,
          y: Math.round(att.yaw * 1000) / 1000,
          s: Math.round(att.speed * 10) / 10,
          l: att.lap,
          p: att.prog,
        },
        ws
      );
      return;
    }

    if (msg.t === 'chat') {
      const now = Date.now();
      if (now - (att.lastChatAt || 0) < 1200) {
        ws.send(JSON.stringify({ t: 'chat_err', error: 'Slow down — spam protection active.' }));
        return;
      }
      const clean = String(msg.text || '').replace(/[\r\n\t]/g, ' ').trim().slice(0, 200);
      if (!clean) return;
      att.lastChatAt = now;
      ws.serializeAttachment(att);
      this.broadcast({
        t: 'chat',
        from: att.username,
        playerId: att.playerId,
        text: clean,
        ts: now,
      });
      return;
    }

    if (msg.t === 'finish') {
      const meta = this.getMeta();
      if (!meta || att.finished) return;
      const elapsedSec = Math.max(0, (Date.now() - (meta.race_start_at || Date.now())) / 1000);
      // Anti-cheat minimum plausible race time guard (e.g. >= 10s for multi-lap race)
      if (elapsedSec < 8) {
        ws.send(JSON.stringify({ t: 'sentinel_reject', reason: 'Impossible finish time.' }));
        return;
      }

      att.finished = true;
      ws.serializeAttachment(att);

      const existingCount = this.ctx.storage.sql.exec('SELECT COUNT(*) AS c FROM room_results').one().c;
      const rank = existingCount + 1;
      this.ctx.storage.sql.exec(
        'INSERT OR REPLACE INTO room_results (player_id, username, car_id, finish_time_sec, rank) VALUES (?, ?, ?, ?, ?)',
        att.playerId,
        att.username,
        att.carId,
        Math.round(elapsedSec * 100) / 100,
        rank
      );

      // Persist validated race result to D1 once at race finish
      const isWin = rank === 1 ? 1 : 0;
      const xpGain = isWin ? 200 : Math.max(50, 150 - rank * 20);
      const crGain = isWin ? 500 : Math.max(100, 350 - rank * 50);
      try {
        await this.env.DB.prepare(
          `INSERT INTO race_records (id, player_id, track_id, best_time_sec, car_id, position, room_code)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        ).bind(crypto.randomUUID(), att.playerId, meta.track_id, elapsedSec, att.carId, rank, meta.code).run();

        await this.env.DB.prepare(
          `UPDATE players SET
             races_completed = races_completed + 1,
             wins = wins + ?,
             losses = losses + ?,
             xp = xp + ?,
             credits = credits + ?,
             last_active_at = datetime('now')
           WHERE id = ?`
        ).bind(isWin, isWin ? 0 : 1, xpGain, crGain, att.playerId).run();
      } catch {
        // Non-fatal if D1 write fails in local test
      }

      const results = this.ctx.storage.sql.exec('SELECT * FROM room_results ORDER BY rank ASC').toArray();
      this.broadcast({ t: 'race_results', results });
    }
  }

  async webSocketClose(ws) {
    const att = ws.deserializeAttachment();
    if (att) {
      this.broadcast({ t: 'player_left', playerId: att.playerId, username: att.username }, ws);
    }
    await this.broadcastRoomState();
    await this.syncDirectory();
  }

  async webSocketError(ws) {
    await this.webSocketClose(ws);
  }
}
