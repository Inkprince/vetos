-- Concurrent inserts checked by an exclusion constraint can deadlock: each waits for the other's
-- uncommitted row, and PostgreSQL only notices after deadlock_timeout. Taking a lock per person first
-- makes competing writers queue, so every loser gets an immediate, ordinary conflict.
CREATE FUNCTION app.lock_calendar() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  person uuid;
  previous uuid;
BEGIN
  IF TG_TABLE_NAME = 'appointments' THEN
    person := NEW.vet_id;
    previous := CASE WHEN TG_OP = 'UPDATE' THEN OLD.vet_id END;
  ELSE
    person := NEW.user_id;
    previous := CASE WHEN TG_OP = 'UPDATE' THEN OLD.user_id END;
  END IF;
  -- A fixed order, so moving between two calendars cannot deadlock with the reverse move.
  PERFORM pg_advisory_xact_lock(key) FROM (
    SELECT DISTINCT hashtextextended(TG_TABLE_NAME || id::text, 0) AS key
    FROM unnest(ARRAY[person, previous]) AS id WHERE id IS NOT NULL ORDER BY 1) AS keys;
  RETURN NEW;
END $$;

CREATE TRIGGER lock_calendar BEFORE INSERT OR UPDATE OF vet_id, start_time, end_time, status ON appointments
  FOR EACH ROW EXECUTE FUNCTION app.lock_calendar();
CREATE TRIGGER lock_calendar BEFORE INSERT OR UPDATE OF user_id, start_time, end_time ON shifts
  FOR EACH ROW EXECUTE FUNCTION app.lock_calendar();
