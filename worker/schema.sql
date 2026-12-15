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
