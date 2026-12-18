CREATE TABLE IF NOT EXISTS comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  path TEXT NOT NULL,
  parent_id INTEGER DEFAULT NULL,
  nick TEXT NOT NULL,
  email_hash TEXT NOT NULL,
  website TEXT DEFAULT '',
  content TEXT NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_comments_path_created
  ON comments (path, created_at);
