CREATE TABLE IF NOT EXISTS teams (
  id uuid PRIMARY KEY, name text NOT NULL
);
CREATE TABLE IF NOT EXISTS accounts (
  id uuid PRIMARY KEY, team_id uuid NOT NULL REFERENCES teams(id),
  login text NOT NULL UNIQUE, display_name text NOT NULL,
  password_hash text NOT NULL, admin boolean NOT NULL DEFAULT false, can_edit boolean NOT NULL DEFAULT false,
  UNIQUE(team_id,id)
);
CREATE TABLE IF NOT EXISTS invitations (
  digest text PRIMARY KEY, team_id uuid NOT NULL REFERENCES teams(id),
  admin boolean NOT NULL DEFAULT false, can_edit boolean NOT NULL, expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  digest text PRIMARY KEY, account_id uuid NOT NULL REFERENCES accounts(id),
  expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS login_limits (
  source text PRIMARY KEY, starts_at timestamptz NOT NULL, attempts integer NOT NULL CHECK(attempts BETWEEN 1 AND 60)
);
CREATE INDEX IF NOT EXISTS login_limits_by_start ON login_limits(starts_at);
CREATE TABLE IF NOT EXISTS media_items (
  id uuid PRIMARY KEY, team_id uuid NOT NULL REFERENCES teams(id), asset_id uuid NOT NULL,
  title text NOT NULL, source text NOT NULL, duration double precision NOT NULL, captions boolean NOT NULL,
  viewer uuid, until timestamptz, published boolean NOT NULL DEFAULT false, version integer NOT NULL DEFAULT 1,
  FOREIGN KEY(team_id,viewer) REFERENCES accounts(team_id,id)
);
CREATE INDEX IF NOT EXISTS media_by_team ON media_items(team_id,published);
CREATE TABLE IF NOT EXISTS media_progress (
  actor uuid NOT NULL REFERENCES accounts(id), item uuid NOT NULL REFERENCES media_items(id),
  generation uuid NOT NULL, sequence integer NOT NULL DEFAULT 0, position double precision NOT NULL DEFAULT 0,
  PRIMARY KEY(actor,item)
);
CREATE TABLE IF NOT EXISTS media_leases (
  id uuid PRIMARY KEY, actor uuid NOT NULL REFERENCES accounts(id), item uuid NOT NULL REFERENCES media_items(id),
  version integer NOT NULL, preview boolean NOT NULL, expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS media_lease_expiry ON media_leases(expires_at);
CREATE TABLE IF NOT EXISTS media_bookmarks (
  id uuid PRIMARY KEY, actor uuid NOT NULL REFERENCES accounts(id), title text NOT NULL,
  url text NOT NULL, hls boolean NOT NULL, UNIQUE(actor,url,hls)
);
CREATE TABLE IF NOT EXISTS pets (
  id uuid PRIMARY KEY, owner uuid NOT NULL REFERENCES accounts(id), name text NOT NULL, species text NOT NULL,
  origin text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pets_by_owner ON pets(owner,created_at,id);
CREATE TABLE IF NOT EXISTS pet_entries (
  pet_id uuid NOT NULL REFERENCES pets(id), id uuid NOT NULL, activity text NOT NULL, note text NOT NULL,
  occurred_at timestamptz NOT NULL, zone text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  photo text, PRIMARY KEY(pet_id,id)
);
CREATE INDEX IF NOT EXISTS pet_timeline ON pet_entries(pet_id,occurred_at DESC,id DESC);
ALTER TABLE pets ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;
ALTER TABLE pets ADD COLUMN IF NOT EXISTS avatar text;
ALTER TABLE pets ADD COLUMN IF NOT EXISTS initial_digest text;
ALTER TABLE pet_entries ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;
ALTER TABLE pet_entries ADD COLUMN IF NOT EXISTS initial_digest text;
ALTER TABLE pet_entries ADD COLUMN IF NOT EXISTS last_change text;
CREATE TABLE IF NOT EXISTS pet_exports (
  id uuid PRIMARY KEY, owner uuid NOT NULL REFERENCES accounts(id), payload jsonb NOT NULL,
  slot integer NOT NULL CHECK(slot BETWEEN 1 AND 5), UNIQUE(owner,slot),
  expires_at timestamptz NOT NULL DEFAULT now()+interval '15 minutes'
);
CREATE INDEX IF NOT EXISTS pet_export_expiry ON pet_exports(expires_at);
CREATE INDEX IF NOT EXISTS pet_exports_by_owner ON pet_exports(owner,expires_at);
CREATE TABLE IF NOT EXISTS tasks (
  id uuid PRIMARY KEY, team_id uuid NOT NULL REFERENCES teams(id),
  title text NOT NULL, assignee uuid, due date, stage text NOT NULL,
  version integer NOT NULL DEFAULT 1, created_at timestamptz NOT NULL DEFAULT now(),
  CHECK(stage IN ('待处理','进行中','已完成')),
  FOREIGN KEY(team_id,assignee) REFERENCES accounts(team_id,id)
);
CREATE INDEX IF NOT EXISTS tasks_by_team ON tasks(team_id,created_at);
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS import_source text;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS import_key text;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS original_owner text;
CREATE UNIQUE INDEX IF NOT EXISTS tasks_by_import ON tasks(team_id,import_source,import_key);
CREATE TABLE IF NOT EXISTS task_events (
  task_id uuid NOT NULL REFERENCES tasks(id), version integer NOT NULL,
  actor uuid NOT NULL REFERENCES accounts(id), stage text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(task_id,version)
);
ALTER TABLE task_events ADD COLUMN IF NOT EXISTS before_task jsonb;
ALTER TABLE task_events ADD COLUMN IF NOT EXISTS after_task jsonb;
CREATE TABLE IF NOT EXISTS task_requests (
  actor uuid NOT NULL REFERENCES accounts(id), key uuid NOT NULL,
  payload text NOT NULL, result jsonb, PRIMARY KEY(actor,key)
);

ALTER TABLE teams ADD COLUMN IF NOT EXISTS editorial boolean NOT NULL DEFAULT false;
ALTER TABLE teams ADD COLUMN IF NOT EXISTS feedback_channel uuid;
CREATE UNIQUE INDEX IF NOT EXISTS one_feedback_channel ON teams ((true)) WHERE feedback_channel IS NOT NULL;
CREATE TABLE IF NOT EXISTS site_feedback (
  id uuid PRIMARY KEY, team_id uuid NOT NULL REFERENCES teams(id), request_id uuid NOT NULL UNIQUE,
  channel uuid NOT NULL, product text NOT NULL, message text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz, resolved_by uuid,
  FOREIGN KEY(team_id,resolved_by) REFERENCES accounts(team_id,id)
);
CREATE INDEX IF NOT EXISTS feedback_inbox ON site_feedback(team_id, (resolved_at IS NULL),created_at DESC,id DESC);
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS editorial_role text NOT NULL DEFAULT 'none'
  CHECK (editorial_role IN ('none','editor','publisher'));
CREATE TABLE IF NOT EXISTS works (
  id uuid PRIMARY KEY, team_id uuid NOT NULL REFERENCES teams(id), author uuid NOT NULL,
  draft integer NOT NULL, published integer, created_at timestamptz NOT NULL DEFAULT now(),
  changed_at timestamptz NOT NULL DEFAULT now(), FOREIGN KEY(team_id,author) REFERENCES accounts(team_id,id)
);
ALTER TABLE works ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'work' CHECK(kind IN ('work','profile'));
CREATE UNIQUE INDEX IF NOT EXISTS profile_by_author ON works(author) WHERE kind='profile';
CREATE UNIQUE INDEX IF NOT EXISTS single_public_profile ON works(kind) WHERE kind='profile' AND published IS NOT NULL;
CREATE TABLE IF NOT EXISTS work_revisions (
  work_id uuid NOT NULL REFERENCES works(id), version integer NOT NULL, title text NOT NULL,
  summary text NOT NULL, body text NOT NULL, cover text, PRIMARY KEY(work_id,version)
);
ALTER TABLE work_revisions ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT '';
ALTER TABLE work_revisions ADD COLUMN IF NOT EXISTS experience text NOT NULL DEFAULT '';
ALTER TABLE work_revisions ADD COLUMN IF NOT EXISTS cover_alt text NOT NULL DEFAULT '';
ALTER TABLE work_revisions ADD COLUMN IF NOT EXISTS cover_credit text NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS publication_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, work_id uuid NOT NULL REFERENCES works(id),
  actor uuid NOT NULL REFERENCES accounts(id), action text NOT NULL, version integer,
  occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS publication_history ON publication_events(work_id,id DESC);

CREATE TABLE IF NOT EXISTS agent_archives (
  id uuid PRIMARY KEY, owner uuid NOT NULL REFERENCES accounts(id),
  source text NOT NULL, local_id text NOT NULL, digest text NOT NULL,
  title text NOT NULL, messages jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(owner,source,local_id,digest)
);
CREATE INDEX IF NOT EXISTS agent_archives_by_owner ON agent_archives(owner,created_at DESC,id DESC);

CREATE TABLE IF NOT EXISTS hosted_topics (
  id uuid PRIMARY KEY, owner uuid NOT NULL REFERENCES accounts(id),
  title text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(owner,id)
);
CREATE INDEX IF NOT EXISTS hosted_topics_by_owner ON hosted_topics(owner,updated_at DESC);
ALTER TABLE hosted_topics ADD COLUMN IF NOT EXISTS seed jsonb NOT NULL DEFAULT '[]'::jsonb;
CREATE TABLE IF NOT EXISTS hosted_usage (
  owner uuid NOT NULL REFERENCES accounts(id), day date NOT NULL, used integer NOT NULL,
  PRIMARY KEY(owner,day)
);
CREATE TABLE IF NOT EXISTS hosted_runs (
  id uuid PRIMARY KEY, owner uuid NOT NULL, topic uuid NOT NULL,
  ordinal integer NOT NULL, question_id uuid NOT NULL, parent_id uuid, prompt text NOT NULL, model text NOT NULL,
  answer text NOT NULL DEFAULT '', status text NOT NULL DEFAULT 'running'
    CHECK(status IN ('running','complete','limited','stopped','failed','interrupted')),
  revision integer NOT NULL DEFAULT 0, lease_until timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz,
  input_tokens integer, output_tokens integer,
  FOREIGN KEY(owner,topic) REFERENCES hosted_topics(owner,id) ON DELETE CASCADE,
  UNIQUE(topic,ordinal)
);
CREATE INDEX IF NOT EXISTS hosted_active ON hosted_runs(lease_until) WHERE status='running';
ALTER TABLE hosted_runs ADD COLUMN IF NOT EXISTS first_text_at timestamptz;
ALTER TABLE hosted_runs ADD COLUMN IF NOT EXISTS failure_kind text;
CREATE TABLE IF NOT EXISTS hosted_retired_ids (id uuid PRIMARY KEY);
