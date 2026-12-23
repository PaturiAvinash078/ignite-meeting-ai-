-- CLARIO AI (Ignite Meeting AI) — Complete PostgreSQL / Supabase Schema
-- Idempotent migration script safe to run multiple times in Supabase SQL Editor.

CREATE TABLE IF NOT EXISTS users (
    id VARCHAR(36) PRIMARY KEY,
    full_name VARCHAR(120),
    email VARCHAR(255) UNIQUE,
    phone_number VARCHAR(32) UNIQUE,
    hashed_password VARCHAR(512),
    avatar_url TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    is_email_verified BOOLEAN NOT NULL DEFAULT FALSE,
    is_phone_verified BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_users_email ON users (email);
CREATE INDEX IF NOT EXISTS ix_users_phone_number ON users (phone_number);

CREATE TABLE IF NOT EXISTS oauth_accounts (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider VARCHAR(32) NOT NULL,
    provider_user_id VARCHAR(255) NOT NULL,
    provider_email VARCHAR(255),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_oauth_provider_uid UNIQUE (provider, provider_user_id)
);

CREATE INDEX IF NOT EXISTS ix_oauth_accounts_user_id ON oauth_accounts (user_id);

CREATE TABLE IF NOT EXISTS phone_otps (
    id VARCHAR(36) PRIMARY KEY,
    phone_number VARCHAR(32) NOT NULL,
    code_hash VARCHAR(128) NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    is_used BOOLEAN NOT NULL DEFAULT FALSE,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_phone_otps_phone_number ON phone_otps (phone_number);

CREATE TABLE IF NOT EXISTS meetings (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) REFERENCES users(id) ON DELETE CASCADE,
    title VARCHAR(255) NOT NULL,
    date_label VARCHAR(100) NOT NULL,
    source_type VARCHAR(32) NOT NULL DEFAULT 'Uploaded',
    format VARCHAR(24) NOT NULL DEFAULT 'MP4',
    duration VARCHAR(48) NOT NULL DEFAULT '15:00',
    duration_seconds INTEGER NOT NULL DEFAULT 900,
    platform VARCHAR(80) NOT NULL DEFAULT 'Clario Workspace',
    participants_json TEXT NOT NULL DEFAULT '[]',
    agenda TEXT NOT NULL DEFAULT '',
    scheduled_iso VARCHAR(64) NOT NULL DEFAULT '',
    reminder_minutes INTEGER NOT NULL DEFAULT 10,
    notified BOOLEAN NOT NULL DEFAULT FALSE,
    status VARCHAR(32) NOT NULL DEFAULT 'Completed',
    audio_filename VARCHAR(255),
    language VARCHAR(32) NOT NULL DEFAULT 'en',
    language_label VARCHAR(80) NOT NULL DEFAULT 'English',
    summary TEXT NOT NULL DEFAULT '',
    summary_text TEXT NOT NULL DEFAULT '',
    summary_points_json TEXT NOT NULL DEFAULT '[]',
    discussion_points_json TEXT NOT NULL DEFAULT '[]',
    decisions_json TEXT NOT NULL DEFAULT '[]',
    ai_decisions_json TEXT NOT NULL DEFAULT '[]',
    suggested_tasks_json TEXT NOT NULL DEFAULT '[]',
    transcript_json TEXT NOT NULL DEFAULT '[]',
    english_translation_json TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_meetings_user_id ON meetings (user_id);

CREATE TABLE IF NOT EXISTS tasks (
    id VARCHAR(36) PRIMARY KEY,
    meeting_id VARCHAR(36) NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
    user_id VARCHAR(36) REFERENCES users(id) ON DELETE CASCADE,
    title VARCHAR(255) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    assignee VARCHAR(120) NOT NULL DEFAULT 'Unassigned',
    priority VARCHAR(32) NOT NULL DEFAULT 'Medium',
    status VARCHAR(32) NOT NULL DEFAULT 'Pending',
    completed BOOLEAN NOT NULL DEFAULT FALSE,
    due_iso VARCHAR(32) NOT NULL DEFAULT '',
    due_date VARCHAR(64) NOT NULL DEFAULT '',
    source_quote TEXT NOT NULL DEFAULT '',
    source_time VARCHAR(32) NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_tasks_meeting_id ON tasks (meeting_id);
CREATE INDEX IF NOT EXISTS ix_tasks_user_id ON tasks (user_id);

CREATE TABLE IF NOT EXISTS user_settings (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL UNIQUE,
    notifications_json TEXT NOT NULL DEFAULT '{}',
    preferences_json TEXT NOT NULL DEFAULT '{}',
    ai_json TEXT NOT NULL DEFAULT '{}',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_user_settings_user_id ON user_settings (user_id);

CREATE TABLE IF NOT EXISTS support_tickets (
    id VARCHAR(36) PRIMARY KEY,
    category VARCHAR(80) NOT NULL,
    email VARCHAR(255) NOT NULL,
    message TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
