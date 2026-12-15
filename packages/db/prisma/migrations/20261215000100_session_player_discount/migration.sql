-- D-2026-12-15-03 / #1215: one roster player's discount for one session, set by the Queue Master on
-- Payments. It lives on the session's own roster entry, so it can't reach another session. `fixed`
-- is integer centavos (whole pesos); `percent` is 1 to 100. The club absorbs it: the session fee,
-- the break-even share and the head count never change. Private to the Queue Master's reads.
-- The amount due is derived at read time, never stored. Additive only: two nullable columns, no row
-- moved. Apply to a shared database only after human sign-off.

BEGIN;

CREATE TYPE "player_discount_type" AS ENUM ('fixed', 'percent');

ALTER TABLE "session_players" ADD COLUMN "discount_type" "player_discount_type";
ALTER TABLE "session_players" ADD COLUMN "discount_value" INTEGER;

-- Both set or both empty, and the value fits its type. The current fee's cap is the service's check:
-- the fee can drop later, and the amount due then stops at 0.
ALTER TABLE "session_players"
  ADD CONSTRAINT "session_players_discount_pair_check" CHECK (("discount_type" IS NULL) = ("discount_value" IS NULL));
ALTER TABLE "session_players"
  ADD CONSTRAINT "session_players_discount_value_check" CHECK (
    "discount_type" IS NULL
    OR ("discount_type" = 'fixed' AND "discount_value" > 0 AND "discount_value" % 100 = 0)
    OR ("discount_type" = 'percent' AND "discount_value" BETWEEN 1 AND 100)
  );

COMMIT;
