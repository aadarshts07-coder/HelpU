-- ============================================================================
-- HELP U Secure Google OAuth 2.0 + 6-Digit Email Verification Schema & RLS
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Users table (isolated per unique user_id & email)
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  avatar_url TEXT,
  google_id TEXT UNIQUE,
  auth_provider TEXT NOT NULL DEFAULT 'google',
  status TEXT NOT NULL DEFAULT 'UNVERIFIED' CHECK (status IN ('UNVERIFIED', 'ACTIVE', 'SUSPENDED')),
  email_verified_at TIMESTAMPTZ,
  last_login_at TIMESTAMPTZ,
  verification_locked_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users (LOWER(email));
CREATE INDEX IF NOT EXISTS idx_users_google_id ON users (google_id);

-- 2. Verification Codes table (stores ONLY hashed 6-digit codes, 10-min expiry, max 5 attempts)
CREATE TABLE IF NOT EXISTS verification_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  is_resend BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_verification_codes_user_created ON verification_codes (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_verification_codes_email_created ON verification_codes (LOWER(email), created_at DESC);

-- 3. Revocable User Sessions table (for short-lived JWT + refresh token rotation & logout)
CREATE TABLE IF NOT EXISTS user_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  refresh_token_hash TEXT NOT NULL UNIQUE,
  ip_address TEXT,
  user_agent TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  last_used_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_user_active ON user_sessions (user_id, revoked_at);

-- 4. Row-Level Security (Strict User Data Isolation)
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE verification_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_sessions ENABLE ROW LEVEL SECURITY;

-- Users can only read/update their own record
CREATE POLICY users_self_select ON users
  FOR SELECT USING (auth.uid() = id);
CREATE POLICY users_self_update ON users
  FOR UPDATE USING (auth.uid() = id);

-- Verification codes and sessions are strictly server-managed (deny direct client access)
CREATE POLICY verification_codes_no_direct_access ON verification_codes
  FOR ALL USING (FALSE);
CREATE POLICY user_sessions_self_select ON user_sessions
  FOR SELECT USING (auth.uid() = user_id);
