-- Ranked minimum at Finish (D-2026-12-14-02): Session done turns Record games off when a ranked
-- session has fewer than 2 live courts or fewer than 16 players present (or who played), so it
-- finishes Not ranked. The service writes `record_games = false` inside the Session done
-- transaction, while the row is still `active` (finalizeSession moves it straight to `completed`
-- afterwards); the mock passes through `finalizing`, so that state is allowed too.
--
-- Only the lock function's body changes: record_games may still change freely while prepared;
-- after that, exactly true -> false is allowed while the session is active or finalizing. Turning it
-- back on after Start, and any change once completed, invalid or cancelled, is still refused.
-- No table, column, constraint, trigger definition or row changes. Rollback: re-run the function
-- body from 20261119000100_session_record_games.
BEGIN;

CREATE OR REPLACE FUNCTION "queue_sessions_record_games_lock"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."state" = 'prepared' THEN
    RETURN NEW;
  END IF;
  IF OLD."state" IN ('active', 'finalizing') AND OLD."record_games" AND NOT NEW."record_games" THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'session % has started: record_games can only turn off at Session done', OLD."id" USING ERRCODE = 'restrict_violation';
END;
$$;
REVOKE ALL ON FUNCTION "queue_sessions_record_games_lock"() FROM PUBLIC;

COMMIT;
