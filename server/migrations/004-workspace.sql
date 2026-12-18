ALTER TABLE accounts ADD COLUMN symbol text NOT NULL DEFAULT '橙';
ALTER TABLE accounts ADD COLUMN bio text NOT NULL DEFAULT '';
CREATE TABLE app_activity (
  owner uuid NOT NULL REFERENCES accounts(id), slug text NOT NULL,
  favorite boolean NOT NULL DEFAULT false, opened_at timestamptz,
  PRIMARY KEY(owner,slug)
);
CREATE TABLE team_projects (
  id uuid PRIMARY KEY, team_id uuid NOT NULL REFERENCES teams(id), name text NOT NULL,
  archived boolean NOT NULL DEFAULT false, UNIQUE(team_id,name), UNIQUE(team_id,id)
);
CREATE TRIGGER projects_changed AFTER INSERT OR UPDATE OR DELETE ON team_projects
  FOR EACH ROW EXECUTE FUNCTION invalidate_board();
ALTER TABLE tasks ADD COLUMN project_id uuid;
ALTER TABLE tasks ADD COLUMN priority text NOT NULL DEFAULT '普通' CHECK(priority IN ('低','普通','高','紧急'));
ALTER TABLE tasks ADD FOREIGN KEY(team_id,project_id) REFERENCES team_projects(team_id,id);
ALTER TABLE tasks ADD UNIQUE(team_id,id);
CREATE TABLE task_comments (
  id uuid PRIMARY KEY, team_id uuid NOT NULL, task_id uuid NOT NULL, author uuid NOT NULL,
  content text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(team_id,task_id) REFERENCES tasks(team_id,id),
  FOREIGN KEY(team_id,author) REFERENCES accounts(team_id,id)
);
CREATE INDEX comments_by_task ON task_comments(task_id,created_at);
CREATE TRIGGER comments_changed AFTER INSERT OR UPDATE OR DELETE ON task_comments
  FOR EACH ROW EXECUTE FUNCTION invalidate_board();
CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), team_id uuid NOT NULL, recipient uuid NOT NULL,
  task_id uuid NOT NULL, message text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  seen boolean NOT NULL DEFAULT false,
  FOREIGN KEY(team_id,task_id) REFERENCES tasks(team_id,id),
  FOREIGN KEY(team_id,recipient) REFERENCES accounts(team_id,id)
);
CREATE INDEX inbox_by_owner ON notifications(recipient,seen,created_at DESC);
CREATE INDEX events_by_time ON task_events(occurred_at,task_id);
CREATE TABLE agent_resources (
  id uuid PRIMARY KEY, owner uuid NOT NULL REFERENCES accounts(id),
  kind text NOT NULL CHECK(kind IN ('agent','document')), name text NOT NULL,
  content text NOT NULL, version integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(owner,kind,name)
);
ALTER TABLE hosted_runs ADD COLUMN settings_digest text;
ALTER TABLE hosted_runs ADD COLUMN sources jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE teams ADD COLUMN auto_briefs boolean NOT NULL DEFAULT false;
CREATE TABLE team_briefs (
  team_id uuid NOT NULL REFERENCES teams(id), period text NOT NULL CHECK(period IN ('day','week')),
  report_date date NOT NULL, content text NOT NULL, generated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(team_id,period,report_date)
);
CREATE TABLE model_preferences (
  owner uuid PRIMARY KEY REFERENCES accounts(id), model_id text NOT NULL
);
