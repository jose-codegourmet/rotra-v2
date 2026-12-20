-- D-2026-11-29-02: one running Queue Session at a time, at the match step, for an unclaimed player too.
-- An unclaimed player (no ROTRA account) is one shared entry (one RTR ID) across clubs, and their
-- match hold has an empty `player_id`, so two clubs could put them On court at once. The hold now
-- also keeps the person's own shared entry (with an account, at entry or on the club record, only
-- the one it claimed; without, the still unlinked club record's),
-- unique like `player_id`, so a second club's hold of the same person is refused by the index.
-- Additive only: one nullable column, its index and its foreign key; no row is written (no
-- production data yet, so no backfill). The trigger `active_player_holds_active_match` is
-- FOR EACH ROW and reads only `match_id`, and the REVOKE ALL on the table (20261031000700) covers
-- every column, so neither is repeated. Apply to a shared database only after human sign-off.

BEGIN;

-- AlterTable
ALTER TABLE "active_player_holds" ADD COLUMN "shared_entry_id" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "active_player_holds_shared_entry_id_key" ON "active_player_holds"("shared_entry_id");

-- AddForeignKey
ALTER TABLE "active_player_holds" ADD CONSTRAINT "active_player_holds_shared_entry_id_fkey" FOREIGN KEY ("shared_entry_id") REFERENCES "shared_player_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
