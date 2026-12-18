ALTER TABLE accounts ADD COLUMN disabled boolean NOT NULL DEFAULT false;
CREATE INDEX sessions_by_account ON sessions(account_id);
CREATE INDEX sessions_by_expiry ON sessions(expires_at);
CREATE INDEX invitations_by_expiry ON invitations(expires_at);
