-- Keep invalidation atomic even when older application versions write to these tables.
ALTER TABLE teams ADD COLUMN board_version uuid NOT NULL DEFAULT gen_random_uuid();
CREATE FUNCTION invalidate_board() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    UPDATE teams SET board_version = gen_random_uuid() WHERE id = OLD.team_id;
  ELSE
    UPDATE teams SET board_version = gen_random_uuid() WHERE id = NEW.team_id;
    IF TG_OP = 'UPDATE' AND OLD.team_id <> NEW.team_id THEN
      UPDATE teams SET board_version = gen_random_uuid() WHERE id = OLD.team_id;
    END IF;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER tasks_changed AFTER INSERT OR UPDATE OR DELETE ON tasks
  FOR EACH ROW EXECUTE FUNCTION invalidate_board();
CREATE TRIGGER members_changed AFTER INSERT OR UPDATE OR DELETE ON accounts
  FOR EACH ROW EXECUTE FUNCTION invalidate_board();
