-- D-2026-11-19-01 (owner, November 30, 2026: Admin Set gender "should still work since they are
-- unclaimed"). Optional gender on a club's own guest or unclaimed record. A linked row (`player_id`
-- set) reads `players.gender` instead. Additive: every existing row stays null (not given).
BEGIN;

ALTER TABLE "club_players" ADD COLUMN "gender" "player_gender";

COMMIT;
