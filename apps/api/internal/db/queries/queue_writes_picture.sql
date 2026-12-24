-- Queue writes: the picture of a club's own guest or unclaimed player (packages/db/src/queue/club-player-picture.ts).

-- name: GetClubPlayerPicture :one
-- loadRow: the saved player as it is now, not locked. The write below holds it to the revision read here.
SELECT cp.id, cp.display_name, cp.removed_at, cp.linked_to_club_player_id, cp.avatar_ref, cp.avatar_previous_ref, cp.revision,
       p.profile_state
FROM club_players cp LEFT JOIN players p ON p.id = cp.player_id
WHERE cp.club_id = @club_id AND cp.id = @id;

-- name: SetClubPlayerPicture :execrows
-- save: no row means the saved player changed since it was read.
UPDATE club_players
SET avatar_ref = @avatar_ref, avatar_previous_ref = @avatar_previous_ref, revision = revision + 1, updated_at = @now
WHERE club_id = @club_id AND id = @id AND revision = @revision;

-- name: ListPicturesInUse :many
-- removePhotos: those of @addresses that a saved player of any club or a player still has as current or previous picture.
SELECT cp.avatar_ref AS address FROM club_players cp WHERE cp.avatar_ref = ANY(@addresses::text[])
UNION SELECT cp.avatar_previous_ref FROM club_players cp WHERE cp.avatar_previous_ref = ANY(@addresses::text[])
UNION SELECT p.avatar_ref FROM players p WHERE p.avatar_ref = ANY(@addresses::text[])
UNION SELECT p.avatar_previous_ref FROM players p WHERE p.avatar_previous_ref = ANY(@addresses::text[]);
