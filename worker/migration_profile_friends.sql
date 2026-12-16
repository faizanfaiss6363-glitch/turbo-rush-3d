ALTER TABLE players ADD COLUMN uid TEXT;
ALTER TABLE players ADD COLUMN favorite_car TEXT NOT NULL DEFAULT 'c01';
ALTER TABLE players ADD COLUMN near_misses INTEGER NOT NULL DEFAULT 0;
ALTER TABLE players ADD COLUMN current_room_code TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_players_uid ON players(uid);

CREATE TABLE IF NOT EXISTS friend_requests (
  id TEXT PRIMARY KEY,
  sender_id TEXT NOT NULL,
  receiver_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  UNIQUE(sender_id, receiver_id)
);

CREATE TABLE IF NOT EXISTS friendships (
  player_a TEXT NOT NULL,
  player_b TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (player_a, player_b)
);

CREATE TABLE IF NOT EXISTS blocked_players (
  blocker_id TEXT NOT NULL,
  blocked_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (blocker_id, blocked_id)
);

CREATE TABLE IF NOT EXISTS race_invites (
  id TEXT PRIMARY KEY,
  sender_id TEXT NOT NULL,
  receiver_id TEXT NOT NULL,
  room_code TEXT NOT NULL,
  track_id TEXT NOT NULL DEFAULT 't01',
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL
);
