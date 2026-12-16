-- Cloudflare D1 (SQLite) Schema for Turbo Rush 3D Global Multiplayer

CREATE TABLE IF NOT EXISTS players (
  id TEXT PRIMARY KEY,
  google_sub TEXT UNIQUE,
  verified_email TEXT,
  username TEXT UNIQUE NOT NULL,
  country TEXT NOT NULL DEFAULT 'US',
  xp INTEGER NOT NULL DEFAULT 0,
  credits INTEGER NOT NULL DEFAULT 300,
  total_distance_km REAL NOT NULL DEFAULT 0,
  best_distance_km REAL NOT NULL DEFAULT 0,
  races_completed INTEGER NOT NULL DEFAULT 0,
  wins INTEGER NOT NULL DEFAULT 0,
  losses INTEGER NOT NULL DEFAULT 0,
  achievements_json TEXT NOT NULL DEFAULT '[]',
  save_json TEXT NOT NULL DEFAULT '{}',
  presence_status TEXT NOT NULL DEFAULT 'online',
  last_active_at TEXT NOT NULL DEFAULT (datetime('now')),
  is_banned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS race_records (
  id TEXT PRIMARY KEY,
  player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  track_id TEXT NOT NULL,
  best_time_sec REAL NOT NULL,
  car_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  room_code TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_race_records_track_time ON race_records (track_id, best_time_sec ASC);
CREATE INDEX IF NOT EXISTS idx_players_wins ON players (wins DESC, xp DESC);
CREATE INDEX IF NOT EXISTS idx_players_xp ON players (xp DESC);
CREATE INDEX IF NOT EXISTS idx_players_dist ON players (best_distance_km DESC);

CREATE TABLE IF NOT EXISTS distance_records (
  player_id TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
  distance_km REAL NOT NULL,
  score INTEGER NOT NULL,
  survival_sec REAL NOT NULL,
  near_misses INTEGER NOT NULL DEFAULT 0,
  car_id TEXT NOT NULL,
  rules_version TEXT NOT NULL,
  verified INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_distance_km ON distance_records (distance_km DESC, score DESC);

CREATE TABLE IF NOT EXISTS chat_reports (
  id TEXT PRIMARY KEY,
  reporter_id TEXT NOT NULL,
  reported_username TEXT NOT NULL,
  room_code TEXT NOT NULL,
  message TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT 'spam_or_abuse',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Step 2 & 3: Short UID, Profile Stats, Friends, Requests, Blocks & Race Invites
ALTER TABLE players ADD COLUMN uid TEXT;
ALTER TABLE players ADD COLUMN favorite_car TEXT DEFAULT 'apex_gt';
ALTER TABLE players ADD COLUMN near_misses INTEGER DEFAULT 0;
ALTER TABLE players ADD COLUMN current_room_code TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_players_uid ON players (uid);

CREATE TABLE IF NOT EXISTS friend_requests (
  id TEXT PRIMARY KEY,
  from_player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  to_player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending',
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (from_player_id, to_player_id)
);

CREATE TABLE IF NOT EXISTS friendships (
  player_a_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  player_b_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (player_a_id, player_b_id)
);

CREATE TABLE IF NOT EXISTS blocked_players (
  blocker_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  blocked_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (blocker_id, blocked_id)
);

CREATE TABLE IF NOT EXISTS race_invites (
  id TEXT PRIMARY KEY,
  from_player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  to_player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  room_code TEXT NOT NULL,
  track_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
