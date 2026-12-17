-- Admin Players › Archive and Restore in real mode (owner, November 30, 2026: "realmode please").
-- Reversible hiding of an identity: a registered or allocated player, an unclaimed person's shared
-- entry, or an older club-only record. Additive: every existing row stays null (current).
BEGIN;

ALTER TABLE "players" ADD COLUMN "archived_at" TIMESTAMPTZ(6);
ALTER TABLE "shared_player_entries" ADD COLUMN "archived_at" TIMESTAMPTZ(6);
ALTER TABLE "club_players" ADD COLUMN "archived_at" TIMESTAMPTZ(6);

COMMIT;
