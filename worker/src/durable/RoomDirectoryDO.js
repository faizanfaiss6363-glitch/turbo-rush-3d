import { DurableObject } from 'cloudflare:workers';

export class RoomDirectoryDO extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS rooms (
          code TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          mode TEXT NOT NULL,
          track_id TEXT NOT NULL,
          is_private INTEGER NOT NULL DEFAULT 0,
          host_username TEXT NOT NULL,
          player_count INTEGER NOT NULL DEFAULT 1,
          max_players INTEGER NOT NULL DEFAULT 5,
          status TEXT NOT NULL DEFAULT 'waiting',
          updated_at INTEGER NOT NULL
        );
      `);
    });
  }

  async upsertRoom(room) {
    const now = Date.now();
    this.ctx.storage.sql.exec(
      `INSERT INTO rooms (code, name, mode, track_id, is_private, host_username, player_count, max_players, status, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(code) DO UPDATE SET
         name = excluded.name,
         mode = excluded.mode,
         track_id = excluded.track_id,
         is_private = excluded.is_private,
         host_username = excluded.host_username,
         player_count = excluded.player_count,
         max_players = excluded.max_players,
         status = excluded.status,
         updated_at = excluded.updated_at`,
      room.code,
      room.name,
      room.mode || 'race',
      room.trackId || 'level_01_sunset_coast',
      room.isPrivate ? 1 : 0,
      room.hostUsername,
      room.playerCount ?? 1,
      room.maxPlayers ?? 5,
      room.status || 'waiting',
      now
    );
    return { ok: true };
  }

  async removeRoom(code) {
    this.ctx.storage.sql.exec('DELETE FROM rooms WHERE code = ?', code);
    return { ok: true };
  }

  async listPublicRooms() {
    const cutoff = Date.now() - 15 * 60_000;
    this.ctx.storage.sql.exec("DELETE FROM rooms WHERE updated_at < ? OR (player_count <= 0 AND status != 'waiting')", cutoff);
    const rows = this.ctx.storage.sql
      .exec(
        `SELECT code, name, mode, track_id, host_username, player_count, max_players, status, updated_at
         FROM rooms WHERE is_private = 0 ORDER BY updated_at DESC LIMIT 30`
      )
      .toArray();
    return rows;
  }

  async getRoomMeta(code) {
    const rows = this.ctx.storage.sql.exec('SELECT * FROM rooms WHERE code = ?', code).toArray();
    return rows[0] || null;
  }
}
