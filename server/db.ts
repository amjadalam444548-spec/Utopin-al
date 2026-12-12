import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'utopian.db');
export const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'owner',
    preferences_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    package_id TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'draft',
    icon_color TEXT NOT NULL DEFAULT '#16A34A',
    icon_letter TEXT NOT NULL DEFAULT 'U',
    version_name TEXT NOT NULL DEFAULT '1.0.0',
    version_code INTEGER NOT NULL DEFAULT 1,
    min_sdk INTEGER NOT NULL DEFAULT 24,
    target_sdk INTEGER NOT NULL DEFAULT 35,
    has_unsaved_preview_changes INTEGER NOT NULL DEFAULT 0,
    screens_json TEXT NOT NULL DEFAULT '["Home"]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    last_pushed_at TEXT,
    latest_release_version TEXT,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS project_files (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    path TEXT NOT NULL,
    content TEXT NOT NULL,
    language TEXT NOT NULL DEFAULT 'kotlin',
    updated_at TEXT NOT NULL,
    UNIQUE(project_id, path),
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    model_used TEXT,
    changed_files_json TEXT NOT NULL DEFAULT '[]',
    snapshot_id TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS github_accounts (
    id TEXT PRIMARY KEY,
    user_id TEXT UNIQUE NOT NULL,
    github_username TEXT NOT NULL,
    github_name TEXT,
    github_avatar_url TEXT,
    encrypted_pat TEXT NOT NULL,
    connected_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS project_github_links (
    id TEXT PRIMARY KEY,
    project_id TEXT UNIQUE NOT NULL,
    user_id TEXT NOT NULL,
    repo_id INTEGER NOT NULL,
    repo_owner TEXT NOT NULL,
    repo_name TEXT NOT NULL,
    branch TEXT NOT NULL DEFAULT 'main',
    last_commit_sha TEXT,
    last_pushed_files_json TEXT NOT NULL DEFAULT '{}',
    connected_at TEXT NOT NULL,
    last_synced_at TEXT,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS sync_history (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    repo_owner TEXT NOT NULL,
    repo_name TEXT NOT NULL,
    branch TEXT NOT NULL,
    commit_sha TEXT,
    commit_message TEXT NOT NULL,
    files_added INTEGER NOT NULL DEFAULT 0,
    files_modified INTEGER NOT NULL DEFAULT 0,
    files_deleted INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL,
    error_message TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS build_runs (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    repo_owner TEXT NOT NULL,
    repo_name TEXT NOT NULL,
    branch TEXT NOT NULL,
    github_run_id INTEGER NOT NULL,
    html_url TEXT NOT NULL,
    status TEXT NOT NULL,
    conclusion TEXT,
    commit_sha TEXT,
    artifacts_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(project_id, github_run_id),
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS project_snapshots (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    label TEXT NOT NULL,
    trigger_type TEXT NOT NULL,
    files_json TEXT NOT NULL,
    metadata_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS release_records (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    package_id TEXT NOT NULL,
    version_name TEXT NOT NULL,
    version_code INTEGER NOT NULL,
    build_type TEXT NOT NULL DEFAULT 'aab',
    status TEXT NOT NULL,
    diagnostics_json TEXT NOT NULL DEFAULT '{}',
    error_log TEXT,
    artifact_name TEXT,
    play_track TEXT,
    play_edit_id TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS signing_configs (
    id TEXT PRIMARY KEY,
    project_id TEXT UNIQUE NOT NULL,
    user_id TEXT NOT NULL,
    key_alias TEXT NOT NULL,
    keystore_filename TEXT NOT NULL,
    encrypted_store_pass TEXT NOT NULL,
    encrypted_key_pass TEXT NOT NULL,
    encrypted_keystore_b64 TEXT,
    original_package_id TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS play_configs (
    id TEXT PRIMARY KEY,
    user_id TEXT UNIQUE NOT NULL,
    service_account_email TEXT NOT NULL,
    encrypted_service_account_json TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    project_id TEXT,
    type TEXT NOT NULL DEFAULT 'info',
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
`);

export interface UserPreferences {
  aiModel: string;
  thinkingDepth: 'LOW' | 'MEDIUM' | 'HIGH';
  defaultMinSdk: number;
  defaultTargetSdk: number;
  autoBackupBeforeEdit: boolean;
  defaultPreviewDevice: 'compact' | 'standard' | 'tablet';
  notifyOnPush: boolean;
  notifyOnRelease: boolean;
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  aiModel: 'gemini-4-hydrogen',
  thinkingDepth: 'MEDIUM',
  defaultMinSdk: 24,
  defaultTargetSdk: 35,
  autoBackupBeforeEdit: true,
  defaultPreviewDevice: 'standard',
  notifyOnPush: true,
  notifyOnRelease: true,
};
