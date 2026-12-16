DROP TABLE IF EXISTS friend_requests;
DROP TABLE IF EXISTS friendships;
DROP TABLE IF EXISTS blocked_players;
DROP TABLE IF EXISTS race_invites;

CREATE TABLE IF NOT EXISTS friend_requests (
  id TEXT PRIMARY KEY,
  from_player_id TEXT NOT NULL,
  to_player_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  UNIQUE(from_player_id, to_player_id)
);

CREATE TABLE IF NOT EXISTS friendships (
  player_a_id TEXT NOT NULL,
  player_b_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (player_a_id, player_b_id)
);

CREATE TABLE IF NOT EXISTS blocked_players (
  blocker_id TEXT NOT NULL,
  blocked_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (blocker_id, blocked_id)
);

CREATE TABLE IF NOT EXISTS race_invites (
  id TEXT PRIMARY KEY,
  from_player_id TEXT NOT NULL,
  to_player_id TEXT NOT NULL,
  room_code TEXT NOT NULL,
  track_id TEXT NOT NULL DEFAULT 't01',
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL
);
