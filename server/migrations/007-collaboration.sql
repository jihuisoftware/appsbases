ALTER TABLE tasks ADD COLUMN starts date;
ALTER TABLE tasks ADD CONSTRAINT task_schedule CHECK (starts IS NULL OR (due IS NOT NULL AND starts<=due));

CREATE TABLE hub_files (
  id uuid PRIMARY KEY, team_id uuid NOT NULL, owner uuid NOT NULL,
  title text NOT NULL, folder text NOT NULL DEFAULT '', shared boolean NOT NULL DEFAULT false,
  bytes bytea NOT NULL, size integer NOT NULL CHECK(size=octet_length(bytes) AND size BETWEEN 1 AND 10485760),
  version integer NOT NULL DEFAULT 1, created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(team_id,owner) REFERENCES accounts(team_id,id)
);
CREATE INDEX files_by_owner ON hub_files(owner,created_at DESC);
CREATE INDEX files_by_team ON hub_files(team_id,created_at DESC) WHERE shared;
CREATE TABLE hub_messages (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id uuid NOT NULL, team_id uuid NOT NULL, sender uuid NOT NULL, recipient uuid,
  content text NOT NULL, attachment uuid REFERENCES hub_files(id) ON DELETE SET NULL,
  sent_at timestamptz NOT NULL DEFAULT now(), recalled boolean NOT NULL DEFAULT false,
  FOREIGN KEY(team_id,sender) REFERENCES accounts(team_id,id),
  FOREIGN KEY(team_id,recipient) REFERENCES accounts(team_id,id),
  UNIQUE(sender,id), CHECK(sender<>recipient)
);
CREATE INDEX hub_channel ON hub_messages(team_id,seq DESC) WHERE recipient IS NULL;
CREATE INDEX hub_incoming ON hub_messages(recipient,sender,seq DESC);
CREATE TABLE hub_reads (
  actor uuid NOT NULL REFERENCES accounts(id), channel text NOT NULL,
  through_seq bigint NOT NULL, PRIMARY KEY(actor,channel)
);
CREATE TABLE hub_events (
  id uuid PRIMARY KEY, team_id uuid NOT NULL, owner uuid NOT NULL,
  title text NOT NULL, note text NOT NULL DEFAULT '', shared boolean NOT NULL DEFAULT false,
  starts timestamptz NOT NULL, ends timestamptz NOT NULL CHECK(ends>starts),
  version integer NOT NULL DEFAULT 1,
  FOREIGN KEY(team_id,owner) REFERENCES accounts(team_id,id)
);
CREATE INDEX events_by_team_start ON hub_events(team_id,starts);
