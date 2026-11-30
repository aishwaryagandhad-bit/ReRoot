import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

const schema = `
  PRAGMA foreign_keys = ON;
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    full_name TEXT NOT NULL,
    identifier_type TEXT NOT NULL CHECK(identifier_type IN ('email', 'phone')),
    identifier_value TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('contributor', 'learner')),
    registration_consent_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    sid TEXT PRIMARY KEY,
    expires_at INTEGER NOT NULL,
    data TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS contributions (
    id TEXT PRIMARY KEY,
    author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL,
    language TEXT NOT NULL CHECK(language IN ('en', 'kn', 'hi')),
    transcript TEXT NOT NULL DEFAULT '',
    materials TEXT NOT NULL DEFAULT '',
    tools TEXT NOT NULL DEFAULT '',
    preparation TEXT NOT NULL DEFAULT '',
    steps TEXT NOT NULL DEFAULT '',
    tips TEXT NOT NULL DEFAULT '',
    mistakes TEXT NOT NULL DEFAULT '',
    safety TEXT NOT NULL DEFAULT '',
    regional_variations TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'published')),
    publish_consent_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    published_at TEXT
  );

  CREATE TABLE IF NOT EXISTS learning_modules (
    id TEXT PRIMARY KEY,
    contribution_id TEXT NOT NULL UNIQUE REFERENCES contributions(id) ON DELETE CASCADE,
    contributor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL,
    language TEXT NOT NULL CHECK(language IN ('en', 'kn', 'hi')),
    transcript TEXT NOT NULL DEFAULT '',
    materials TEXT NOT NULL DEFAULT '',
    tools TEXT NOT NULL DEFAULT '',
    preparation TEXT NOT NULL DEFAULT '',
    steps TEXT NOT NULL DEFAULT '',
    tips TEXT NOT NULL DEFAULT '',
    mistakes TEXT NOT NULL DEFAULT '',
    safety TEXT NOT NULL DEFAULT '',
    regional_variations TEXT NOT NULL DEFAULT '',
    completeness INTEGER NOT NULL DEFAULT 0 CHECK(completeness BETWEEN 0 AND 100),
    missing_fields TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS bookmarks (
    learner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    module_id TEXT NOT NULL REFERENCES learning_modules(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY (learner_id, module_id)
  );

  CREATE TABLE IF NOT EXISTS learning_progress (
    learner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    module_id TEXT NOT NULL REFERENCES learning_modules(id) ON DELETE CASCADE,
    completed INTEGER NOT NULL DEFAULT 0 CHECK(completed IN (0, 1)),
    updated_at TEXT NOT NULL,
    PRIMARY KEY (learner_id, module_id)
  );

  CREATE TABLE IF NOT EXISTS stories (
    id TEXT PRIMARY KEY,
    author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    module_id TEXT REFERENCES learning_modules(id) ON DELETE SET NULL,
    text TEXT NOT NULL DEFAULT '',
    learned TEXT NOT NULL DEFAULT '',
    difficulties TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS story_likes (
    story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY (story_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS story_comments (
    id TEXT PRIMARY KEY,
    story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
    author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS media (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    contribution_id TEXT REFERENCES contributions(id) ON DELETE CASCADE,
    story_id TEXT REFERENCES stories(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('image', 'audio')),
    filename TEXT NOT NULL UNIQUE,
    mime_type TEXT NOT NULL,
    byte_size INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    CHECK((contribution_id IS NOT NULL AND story_id IS NULL) OR
          (contribution_id IS NULL AND story_id IS NOT NULL))
  );

  CREATE INDEX IF NOT EXISTS contributions_author_idx ON contributions(author_id, updated_at DESC);
  CREATE INDEX IF NOT EXISTS modules_category_idx ON learning_modules(category);
  CREATE INDEX IF NOT EXISTS stories_module_idx ON stories(module_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS media_contribution_idx ON media(contribution_id);
  CREATE INDEX IF NOT EXISTS media_story_idx ON media(story_id);
`;

export function openDatabase(databasePath = process.env.DATABASE_PATH || "data/reroot.sqlite") {
  const resolvedPath = databasePath === ":memory:" ? databasePath : resolve(databasePath);
  if (resolvedPath !== ":memory:") mkdirSync(dirname(resolvedPath), { recursive: true });

  const db = new DatabaseSync(resolvedPath);
  db.exec(schema);

  let sessionSecret = process.env.SESSION_SECRET;
  if (!sessionSecret) {
    sessionSecret = db.prepare("SELECT value FROM settings WHERE key = 'session_secret'").get()?.value;
    if (!sessionSecret) {
      sessionSecret = randomBytes(48).toString("hex");
      db.prepare("INSERT INTO settings (key, value) VALUES ('session_secret', ?)").run(sessionSecret);
    }
  }

  db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(Date.now());
  return { db, sessionSecret };
}
