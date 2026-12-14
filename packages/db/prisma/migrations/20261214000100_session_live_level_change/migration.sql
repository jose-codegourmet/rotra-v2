-- Change a level during play (D-2026-12-14-01, owner December 14, 2026): the Queue Master may change
-- a roster player's level from Edit player while the session is active. The change appends a new
-- club assessment and selects it, so the entry's skill_level_id and assessment_id change while
-- level_locked_at stays as it is. Matches already made keep their teams.
-- session_players_level_lock: once locked, skill_level_id and assessment_id may change (the locked
-- CHECK still requires both to be non-null). Changing level_locked_at and releasing the entry stay
-- refused, except the one unlock Back to preparation needs (20261125000100), which is kept as is.
-- Nothing is dropped, rewritten or backfilled.

-- Hand-written: the level lock, with the Back to preparation unlock and live level changes.
CREATE OR REPLACE FUNCTION "session_players_level_lock"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."level_locked_at" IS NOT NULL
    AND NEW."level_locked_at" IS NULL
    AND NEW."skill_level_id" IS NOT DISTINCT FROM OLD."skill_level_id"
    AND NEW."assessment_id" IS NOT DISTINCT FROM OLD."assessment_id"
    AND NEW."released_at" IS NULL
    AND EXISTS (
      SELECT 1 FROM "queue_sessions" s
      WHERE s."id" = NEW."session_id" AND s."state" = 'prepared' AND s."started_at" IS NULL
    )
  THEN
    RETURN NEW;
  END IF;
  IF OLD."level_locked_at" IS NOT NULL AND (
    NEW."level_locked_at" IS DISTINCT FROM OLD."level_locked_at"
    OR NEW."released_at" IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'session player % has a locked level', OLD."id" USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION "session_players_level_lock"() FROM PUBLIC;
