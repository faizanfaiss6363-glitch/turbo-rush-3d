-- Turbo Rush 3D — PostgreSQL Database Schema (Neon / Supabase / Netlify DB)
-- Run this migration against your Postgres database before enabling live online features.

CREATE TABLE IF NOT EXISTS players (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name VARCHAR(24) UNIQUE NOT NULL,
  country CHAR(2) NOT NULL DEFAULT 'US',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_banned BOOLEAN NOT NULL DEFAULT FALSE,
  ban_reason TEXT
);

CREATE TABLE IF NOT EXISTS distance_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  distance_km NUMERIC(10, 2) NOT NULL,
  score INTEGER NOT NULL,
  survival_sec NUMERIC(10, 2) NOT NULL,
  near_misses INTEGER NOT NULL DEFAULT 0,
  car_id VARCHAR(48) NOT NULL,
  upgrades_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  rules_version VARCHAR(16) NOT NULL,
  is_test_record BOOLEAN NOT NULL DEFAULT FALSE,
  verified BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_distance_score ON distance_records (score DESC) WHERE is_test_record = FALSE AND verified = TRUE;
CREATE INDEX IF NOT EXISTS idx_distance_created ON distance_records (created_at DESC);

CREATE TABLE IF NOT EXISTS online_matches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_code VARCHAR(12) UNIQUE NOT NULL,
  track_id VARCHAR(64) NOT NULL,
  is_private BOOLEAN NOT NULL DEFAULT FALSE,
  status VARCHAR(20) NOT NULL DEFAULT 'waiting',
  players_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sentinel_incidents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id UUID REFERENCES players(id) ON DELETE SET NULL,
  category VARCHAR(64) NOT NULL,
  stage VARCHAR(32) NOT NULL,
  evidence_json JSONB NOT NULL,
  rules_version VARCHAR(16) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS admin_audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  action VARCHAR(64) NOT NULL,
  actor VARCHAR(64) NOT NULL DEFAULT 'owner',
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Friends & Race Invites (never expose email in public/friend queries)
ALTER TABLE players ADD COLUMN IF NOT EXISTS presence_status VARCHAR(20) NOT NULL DEFAULT 'offline';
ALTER TABLE players ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE TABLE IF NOT EXISTS friend_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  from_player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  to_player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  status VARCHAR(20) NOT NULL DEFAULT 'pending', -- pending | accepted | declined | expired
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '7 days'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (from_player_id, to_player_id)
);

CREATE TABLE IF NOT EXISTS friendships (
  player_a_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  player_b_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (player_a_id, player_b_id)
);

CREATE TABLE IF NOT EXISTS race_invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  from_player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  to_player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  lobby_code VARCHAR(16) NOT NULL,
  track_id VARCHAR(64) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending', -- pending | accepted | declined | expired | cancelled
  from_ready BOOLEAN NOT NULL DEFAULT FALSE,
  to_ready BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '60 seconds'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
