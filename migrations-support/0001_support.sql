-- The support inbox store, phase 1 (specs/support-inbox.md draft 8, 4.1).
-- Database spritebrew-support (dev: spritebrew-support-dev), bound to the
-- Pages app as SUPPORT_DB and to the sweeper Worker. Support text never goes
-- in the money ledger. Times are milliseconds since 1970 (UTC). Ids are
-- random; no table holds a name or a readable email address.

-- A conversation, owned by one account.
CREATE TABLE threads (
  id TEXT PRIMARY KEY,
  short_id TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL,
  -- One of the seven kinds, or NULL when the person chose none.
  kind TEXT CHECK (kind IS NULL OR kind IN ('bug', 'feature', 'style', 'feedback', 'question', 'refund', 'delete')),
  state TEXT NOT NULL CHECK (state IN ('new', 'open', 'answered', 'closed')),
  held INTEGER NOT NULL DEFAULT 0 CHECK (held IN (0, 1)),
  held_reason TEXT CHECK (held_reason IS NULL OR held_reason IN ('kind', 'screen', 'marked')),
  held_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_customer_at INTEGER,
  last_admin_at INTEGER,
  customer_unread INTEGER NOT NULL DEFAULT 0 CHECK (customer_unread IN (0, 1)),
  admin_unread INTEGER NOT NULL DEFAULT 0 CHECK (admin_unread IN (0, 1)),
  source_page TEXT CHECK (source_page IS NULL OR length(source_page) <= 100),
  source_client TEXT,
  app_version TEXT
);
CREATE INDEX threads_by_user ON threads (user_id, created_at);
CREATE INDEX threads_by_update ON threads (updated_at);

-- The messages of a thread, deleted with it.
CREATE TABLE messages (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL REFERENCES threads (id) ON DELETE CASCADE,
  author TEXT NOT NULL CHECK (author IN ('customer', 'admin')),
  admin_id TEXT,
  -- The key the sender makes for each send; a retry with it adds nothing.
  -- Unique per thread and author, so the person's keys and ours never meet.
  client_key TEXT,
  body TEXT NOT NULL,
  removed INTEGER NOT NULL DEFAULT 0 CHECK (removed IN (0, 1)),
  created_at INTEGER NOT NULL,
  UNIQUE (thread_id, author, client_key)
);
CREATE INDEX messages_by_thread ON messages (thread_id, created_at);

-- Every staff view and action, written before anything is shown.
CREATE TABLE admin_log (
  id TEXT PRIMARY KEY,
  admin_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'reader')),
  sid TEXT,
  action TEXT NOT NULL CHECK (action IN (
    'list', 'view_thread', 'view_card', 'view_email', 'copy_id', 'reply', 'set_state',
    'hold', 'lift_hold', 'remove_message', 'block', 'unblock', 'view_image',
    'report_hold', 'lift_report_hold', 'export_report', 'unblock_address'
  )),
  thread_id TEXT,
  target_user_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX admin_log_by_target ON admin_log (target_user_id);
CREATE INDEX admin_log_by_time ON admin_log (created_at);

-- Each notice: the email to us, the email to the person, the Discord ping.
-- A short state code only, never the provider's text.
CREATE TABLE mail_log (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL REFERENCES threads (id) ON DELETE CASCADE,
  message_id TEXT,
  channel TEXT NOT NULL CHECK (channel IN ('to_support', 'to_customer', 'discord')),
  state TEXT NOT NULL CHECK (state IN ('pending', 'sent', 'failed')),
  code TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX mail_log_by_channel ON mail_log (channel, created_at);
CREATE INDEX mail_log_by_thread ON mail_log (thread_id, channel, created_at);

-- An account an admin has stopped from writing (4.13 adds the hash).
CREATE TABLE blocks (
  user_id TEXT PRIMARY KEY,
  email_hash TEXT,
  -- The earlier hashes a Block again kept after the address changed, as a
  -- JSON array of hex strings (4.13; spec draft 10).
  earlier_hashes TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(earlier_hashes) AND json_type(earlier_hashes) = 'array'),
  created_at INTEGER NOT NULL
);

-- One screenshot per message (4.11), deleted with its thread and message.
CREATE TABLE attachments (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL REFERENCES threads (id) ON DELETE CASCADE,
  message_id TEXT NOT NULL UNIQUE REFERENCES messages (id) ON DELETE CASCADE,
  object_key TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL CHECK (type IN ('png', 'jpg')),
  bytes INTEGER NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  orientation INTEGER NOT NULL DEFAULT 1 CHECK (orientation BETWEEN 1 AND 8),
  sha256 TEXT NOT NULL,
  removed INTEGER NOT NULL DEFAULT 0 CHECK (removed IN (0, 1)),
  removed_by TEXT CHECK (removed_by IS NULL OR removed_by IN ('owner', 'customer')),
  created_at INTEGER NOT NULL
);
CREATE INDEX attachments_by_thread ON attachments (thread_id);

-- Names every object before the object exists (4.11).
CREATE TABLE uploads (
  object_key TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX uploads_by_user ON uploads (user_id);
CREATE INDEX uploads_by_time ON uploads (created_at);

-- A file held for a report (4.12). No foreign key: only the owner's lift
-- deletes it.
CREATE TABLE report_holds (
  object_key TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  thread_short_id TEXT NOT NULL,
  message_created_at INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  held_at INTEGER NOT NULL,
  note TEXT
);
CREATE INDEX report_holds_by_user ON report_holds (user_id);

-- A blocked address, as a keyed hash, with no account id (4.13).
CREATE TABLE blocked_emails (
  email_hash TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX blocked_emails_by_expiry ON blocked_emails (expires_at);

-- One row per run of the daily sweeper (4.14).
CREATE TABLE sweeps (
  id TEXT PRIMARY KEY,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  deleted INTEGER NOT NULL DEFAULT 0,
  left_past_retention INTEGER NOT NULL DEFAULT 0,
  failed_deletes INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX sweeps_by_start ON sweeps (started_at);
