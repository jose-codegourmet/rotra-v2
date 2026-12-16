-- Reserved session slots (D-2026-12-03-01, #1216): the slots the Queue Master holds back for players
-- they expect, as one count of the reserved slots still unassigned. Additive: one NOT NULL integer
-- column with a default (every existing session reads 0, no backfill) and a CHECK that it is never
-- negative. Ordinary open slots stay derived (slots − live roster − reserved_slots). Nothing is
-- dropped or rewritten.
BEGIN;

ALTER TABLE "queue_sessions" ADD COLUMN "reserved_slots" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "queue_sessions" ADD CONSTRAINT "queue_sessions_reserved_slots_check" CHECK ("reserved_slots" >= 0);

COMMIT;
