ALTER TABLE invitations ADD COLUMN invite_id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE;
ALTER TABLE accounts ADD COLUMN access_version integer NOT NULL DEFAULT 1;
CREATE FUNCTION bump_access_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.access_version := OLD.access_version + 1;
  RETURN NEW;
END $$;
CREATE TRIGGER permissions_changed BEFORE UPDATE OF disabled,can_edit,admin,editorial_role ON accounts
  FOR EACH ROW EXECUTE FUNCTION bump_access_version();
CREATE TABLE admin_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  team_id uuid NOT NULL REFERENCES teams(id),
  actor uuid NOT NULL, subject uuid, action text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(team_id,actor) REFERENCES accounts(team_id,id),
  FOREIGN KEY(team_id,subject) REFERENCES accounts(team_id,id)
);
CREATE INDEX admin_events_by_team ON admin_events(team_id,id DESC);
-- Only aggregate daily page counts. No account, IP, referrer or search terms.
CREATE TABLE page_counts (
  day date NOT NULL, area text NOT NULL, opens bigint NOT NULL DEFAULT 0,
  PRIMARY KEY(day,area)
);
