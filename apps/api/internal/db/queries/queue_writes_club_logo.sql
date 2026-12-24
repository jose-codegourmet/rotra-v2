-- Queue writes: the club logo (packages/db/src/admin/club-logo.ts).

-- name: GetClubRevision :one
-- updateClubLogo: the revision before an upload, not locked. SetClubLogo is held to it again under LockClub.
SELECT revision FROM clubs WHERE id = @id;

-- name: SetClubLogo :one
-- updateClubSettings with a logoRef: null clears it. It returns the columns of UpdateClubSettings, in its order.
UPDATE clubs SET logo_ref = @logo_ref, revision = revision + 1, updated_at = @now
WHERE id = @id
RETURNING id, name, logo_ref, default_players_per_court, default_entrance_fee_minor, currency, description, court_rules, post_template,
          self_check_in_enabled, revision;
