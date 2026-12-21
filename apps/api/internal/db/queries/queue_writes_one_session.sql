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
-- insertPlayerHolds: createMany with skipDuplicates. A hold that already exists (this entry, or the player or the shared entry
-- held by another match) is left alone, so the transaction can still say why; the caller compares the count.
INSERT INTO active_player_holds (session_player_id, club_id, session_id, match_id, player_id, shared_entry_id, held_at)
VALUES (@session_player_id, @club_id, @session_id, @match_id, @player_id, @shared_entry_id, @now)
ON CONFLICT DO NOTHING;

-- name: ListPlayerHoldsElsewhere :many
-- heldElsewhere: which of these people (by account or by shared entry) a match of another session holds now, and that session's club.
SELECT player_id, shared_entry_id, club_id FROM active_player_holds
WHERE (player_id = ANY(@player_ids::uuid[]) OR shared_entry_id = ANY(@shared_entry_ids::uuid[])) AND session_id <> @session_id;

-- name: ListPersonHoldsInSession :many
-- heldInSession: the holds in this session of these people (by account or by shared entry). One club can list a person twice (its
-- record of their shared entry, left unjoined at the claim because the club already listed the account), and both records share the
-- one shared entry hold.
SELECT session_player_id, player_id, shared_entry_id FROM active_player_holds
WHERE session_id = @session_id AND (player_id = ANY(@player_ids::uuid[]) OR shared_entry_id = ANY(@shared_entry_ids::uuid[]));

-- name: ListHoldIdentities :many
-- holdIdentitiesOf: who these roster entries of the session are across clubs, for their match holds (D-2026-11-29-02), always one
-- person's own keys. The account key is the entry's account: the one at entry, else the one the club record is linked to now (a record
-- added unlinked and linked later), as stored on the hold. An entry with an account at entry keeps it even when its record is now linked
-- to someone else. The shared entry key goes by that same account: with an account, only the shared entry that account claimed,
-- never the record's (a record linked by phone can keep someone else's email entry); with none (the record is still unlinked), the
-- record's shared entry, which is that unclaimed person's, or, once claimed, the claimant's (the claim leaves a record unjoined only
-- when the club already lists the claimant). So one person keeps one shared entry key before and after they claim it, whichever
-- club's record a session lists. A guest or a club-only record has neither.
SELECT p.id, COALESCE(p.player_id_at_entry, c.player_id)::uuid AS player_id,
  (CASE
    WHEN COALESCE(p.player_id_at_entry, c.player_id) IS NOT NULL THEN (
      SELECT e.id FROM shared_player_entries e WHERE e.claimed_player_id = COALESCE(p.player_id_at_entry, c.player_id)
    )
    ELSE c.shared_entry_id
  END)::uuid AS shared_entry_id
FROM session_players p
JOIN club_players c ON c.club_id = p.club_id AND c.id = p.club_player_id
WHERE p.session_id = @session_id AND p.id = ANY(@ids::uuid[]);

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

-- name: LockSharedEntryHold :exec
-- lockHolds: the same lock for an unclaimed player's shared entry, under a key of its own that no Player's can be. A hold that has
-- both an account and a shared entry takes both. Go only.
SELECT pg_advisory_xact_lock(hashtextextended('shared-entry-hold:' || @shared_entry_id::text, 0));

-- name: TryLockSharedEntryHold :one
-- lockHolds: the same lock without waiting. False is another transaction writing a hold of this shared entry right now.
SELECT pg_try_advisory_xact_lock(hashtextextended('shared-entry-hold:' || @shared_entry_id::text, 0));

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
