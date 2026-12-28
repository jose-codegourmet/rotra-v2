-- The people on court in the games Compare lists (GET /api/players/{playerId}/compare). The player of a session entry is the one it was
-- made for, else the player its club record is linked to now: a person who registered after a game is a player in it, not a guest.
-- name: ListCompareEntries :many
SELECT e.id, e.name_snapshot,
       pl.id AS player_id, pl.avatar_ref, pl.profile_state, pl.profile_visibility,
       (a.player_id IS NOT NULL)::bool AS has_rtr_id
FROM session_players e
LEFT JOIN club_players cp ON cp.id = e.club_player_id
LEFT JOIN players pl ON pl.id = COALESCE(e.player_id_at_entry, cp.player_id)
LEFT JOIN player_id_allocations a ON a.player_id = pl.id
WHERE e.id = ANY (@entry_ids::uuid[]);
