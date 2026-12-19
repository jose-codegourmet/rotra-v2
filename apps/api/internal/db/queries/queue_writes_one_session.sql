-- One session at a time (D-2026-11-29-02, #1222, #1223): packages/db/src/queue/player-holds.ts, the match holds of
-- match-control.ts and the Player's join lock of public-session.ts.

-- name: ListPlayerHoldCandidates :many
-- playerHoldsIn: a player's places and pending requests in other unfinished sessions whose planned times overlap the target's,
-- across all clubs, led by the player's own rows (club_players by player and by shared entry, join requests by player). The
-- statement is the TypeScript's; playerHolds (one_session.go) decides what counts. A null id matches nothing.
WITH records AS (
  SELECT id, club_id FROM club_players
  WHERE player_id = sqlc.narg('player_id')::uuid OR shared_entry_id = sqlc.narg('shared_entry_id')::uuid
),
held AS (
  SELECT 'roster' AS kind, p.session_id, p.club_player_id, p.confirmed_at AS since
  FROM records c
  JOIN session_players p ON p.club_id = c.club_id AND p.club_player_id = c.id
  WHERE p.released_at IS NULL AND p.no_show_at IS NULL
  UNION ALL
  SELECT 'waitlist', w.session_id, w.club_player_id, w.added_at
  FROM records c
  JOIN queue_sessions q ON q.club_id = c.club_id
    AND q.scheduled_start_at < @end_at::timestamptz
    AND q.scheduled_end_at > @start_at::timestamptz
  JOIN session_waitlist w ON w.session_id = q.id AND w.club_player_id = c.id
  UNION ALL
  SELECT 'request', r.session_id, NULL, r.requested_at
  FROM session_join_requests r
  WHERE r.player_id = sqlc.narg('player_id')::uuid AND r.status = 'pending'
)
SELECT h.kind::text AS kind,
  LEAST(h.since, (
    SELECT MIN(r.requested_at) FROM session_join_requests r
    WHERE r.session_id = h.session_id AND r.status = 'confirmed'
      AND r.club_player_id = h.club_player_id
  ))::timestamptz AS since,
  s.id::text AS session_id, s.title AS session_title, s.state::text AS state,
  s.scheduled_start_at, s.scheduled_end_at,
  b.id::text AS club_id, b.name AS club_name
FROM held h
JOIN queue_sessions s ON s.id = h.session_id
JOIN clubs b ON b.id = s.club_id
WHERE s.state IN ('prepared', 'active', 'finalizing')
  AND s.scheduled_start_at < @end_at::timestamptz
  AND s.scheduled_end_at > @start_at::timestamptz
  AND s.scheduled_end_at > @now::timestamptz;

-- name: InsertActivePlayerHoldIfFree :execrows
-- insertPlayerHolds: createMany with skipDuplicates. A hold that already exists (this entry, or the player held by another
-- match) is left alone, so the transaction can still say why; the caller compares the count.
INSERT INTO active_player_holds (session_player_id, club_id, session_id, match_id, player_id, held_at)
VALUES (@session_player_id, @club_id, @session_id, @match_id, @player_id, @now)
ON CONFLICT DO NOTHING;

-- name: ListPlayerHoldsElsewhere :many
-- heldElsewhere: which of these players a match of another session holds now, and that session's club.
SELECT player_id, club_id FROM active_player_holds
WHERE player_id = ANY(@player_ids::uuid[]) AND session_id <> @session_id;

-- name: LockPlayerJoins :exec
-- lockPlayerJoins: one join at a time per Player, for the rest of the transaction. The key is the TypeScript's.
SELECT pg_advisory_xact_lock(hashtextextended('player-join:' || @player_id::text, 0));

-- name: LockSharedEntryJoins :exec
-- lockSharedEntryJoins: the same lock for an unclaimed player (no ROTRA account), by their shared entry, under a key of its own that
-- no Player's can be. The key is the TypeScript's.
SELECT pg_advisory_xact_lock(hashtextextended('shared-entry-join:' || @shared_entry_id::text, 0));

-- name: LockPlayerHold :exec
-- lockHolds: one writer of a Player's match hold at a time, for the rest of the transaction. Every insert and delete of a hold takes it
-- first, so an insert never waits on another transaction's uncommitted hold. Go only, under a key of its own.
SELECT pg_advisory_xact_lock(hashtextextended('player-hold:' || @player_id::text, 0));

-- name: TryLockPlayerHold :one
-- lockHolds: the same lock without waiting. False is another transaction writing a hold of this Player right now.
SELECT pg_try_advisory_xact_lock(hashtextextended('player-hold:' || @player_id::text, 0));

-- name: GetHeldSessionPage :one
-- requireNotHeld: the holding session's public slug and the state of its publication (empty when it has none).
SELECT s.public_slug, COALESCE(p.state::text, '')::text AS publication_state
FROM queue_sessions s
LEFT JOIN session_publications p ON p.session_id = s.id
WHERE s.id = @id;

-- name: GetJoinRequestForHold :one
-- otherSessionFor › identityOf: the join request the Queue Master is about to confirm.
SELECT club_id, session_id, player_id, placement, requested_at FROM session_join_requests WHERE id = @id;

-- name: PlayerExists :one
SELECT EXISTS (SELECT 1 FROM players WHERE id = @id);
