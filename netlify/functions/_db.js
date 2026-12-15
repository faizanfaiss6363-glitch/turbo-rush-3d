import pg from 'pg';

const { Pool } = pg;

let pool = null;
let schemaReady = false;

export const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

export function jsonResponse(statusCode, body) {
  return {
    statusCode,
    headers: CORS_HEADERS,
    body: JSON.stringify(body),
  };
}

export function getPool() {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  if (!pool) {
    pool = new Pool({
      connectionString: url,
      ssl: url.includes('localhost') || url.includes('127.0.0.1') ? false : { rejectUnauthorized: false },
      max: 5,
    });
  }
  return pool;
}

export async function ensureSchema(db) {
  if (schemaReady) return;
  await db.query(`
    CREATE TABLE IF NOT EXISTS players (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      google_sub VARCHAR(64) UNIQUE,
      verified_email VARCHAR(255),
      display_name VARCHAR(24) UNIQUE NOT NULL,
      country CHAR(2) NOT NULL DEFAULT 'US',
      presence_status VARCHAR(20) NOT NULL DEFAULT 'offline',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      is_banned BOOLEAN NOT NULL DEFAULT FALSE,
      ban_reason TEXT
    );
    ALTER TABLE players ADD COLUMN IF NOT EXISTS google_sub VARCHAR(64) UNIQUE;
    ALTER TABLE players ADD COLUMN IF NOT EXISTS verified_email VARCHAR(255);

    CREATE TABLE IF NOT EXISTS player_saves (
      google_sub VARCHAR(64) PRIMARY KEY,
      save_json JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS distance_records (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      player_id UUID UNIQUE NOT NULL REFERENCES players(id) ON DELETE CASCADE,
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

    CREATE INDEX IF NOT EXISTS idx_distance_km ON distance_records (distance_km DESC, score DESC) WHERE is_test_record = FALSE AND verified = TRUE;
  `);
  schemaReady = true;
}
