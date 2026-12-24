-- The signed-in Player's own writes (go-writes-admin-player, Player slice): ports of the services in
-- packages/db/src/player/{profile,notifications,my-clubs,contact-change}.ts. Prisma stamps `updated_at` (@updatedAt) with the
-- application clock on every update, so each update here takes it as @now, as the Admin writes do.

-- name: GetPlayerPrivacy :one
-- tx.player.findUniqueOrThrow, no lock: the four privacy switches read the row and write it back, as the service does.
SELECT revision, hide_phone_from_clubs, profile_visibility, hidden_from_directory, show_profile_stats, show_weekly_performance
FROM players
WHERE id = @id;

-- name: SetPlayerPhoneHidden :exec
UPDATE players SET hide_phone_from_clubs = @hidden, revision = revision + 1, updated_at = @now WHERE id = @id;

-- name: SetPlayerProfileVisibility :exec
UPDATE players SET profile_visibility = @visibility::profile_visibility, revision = revision + 1, updated_at = @now WHERE id = @id;

-- name: SetPlayerHiddenFromDirectory :exec
UPDATE players SET hidden_from_directory = @hidden, revision = revision + 1, updated_at = @now WHERE id = @id;

-- name: SetPlayerStatsVisibility :exec
-- A switch that is not changing is passed as null and keeps its value; nothing changed is not a write.
UPDATE players
SET show_profile_stats = COALESCE(sqlc.narg('show_profile_stats')::boolean, show_profile_stats),
    show_weekly_performance = COALESCE(sqlc.narg('show_weekly_performance')::boolean, show_weekly_performance),
    revision = revision + 1, updated_at = @now
WHERE id = @id;

-- name: LockPlayerBanner :one
-- SELECT "id" FROM "players" ... FOR UPDATE, then findUniqueOrThrow: no row is not_found.
SELECT revision, banner_id FROM players WHERE id = @id FOR UPDATE;

-- name: SetPlayerBanner :exec
UPDATE players SET banner_id = @banner_id, revision = revision + 1, updated_at = @now WHERE id = @id;

-- name: IsProfileBannerPickable :one
-- isProfileBannerPickable: the banner exists, is shown and is not deleted.
SELECT EXISTS (SELECT 1 FROM profile_banners WHERE id = @id AND shown AND deleted_at IS NULL)::boolean AS pickable;

-- name: MarkMyNotificationsRead :execrows
-- updateMany of markPlayerNotificationsRead: the player's unread notifications inside the visible window, all of them or
-- the one id.
UPDATE player_notifications SET read_at = @now
WHERE player_id = @player_id AND created_at > @since AND read_at IS NULL
  AND (sqlc.narg('id')::uuid IS NULL OR id = sqlc.narg('id')::uuid);

-- name: FindVisibleNotification :one
SELECT id FROM player_notifications
WHERE player_id = @player_id AND created_at > @since AND id = @id;

-- name: MarkVerificationReminderRead :exec
-- The first mark wins (the reminder is state-derived, so its read time lives on the account).
UPDATE player_accounts SET verification_reminder_read_at = @now, updated_at = @now
WHERE player_id = @player_id AND verification_reminder_read_at IS NULL;

-- name: ClubExists :one
SELECT id FROM clubs WHERE id = @id;

-- name: GetClubPlayerLink :one
SELECT id, removed_at FROM club_players WHERE club_id = @club_id AND player_id = @player_id;

-- name: ReviveClubPlayer :exec
-- Join again after leaving: the row comes back, the history keeps one row per club and player.
UPDATE club_players SET removed_at = NULL, revision = revision + 1, updated_at = @now WHERE id = @id;

-- name: GetPlayerNames :one
SELECT full_name, nickname FROM players WHERE id = @id;

-- name: InsertSavedClubPlayer :exec
-- tx.clubPlayer.create of joinInTransaction: the player saved to the club, under their own name and nickname.
INSERT INTO club_players (id, club_id, player_id, display_name, nickname, added_at, created_at, updated_at)
VALUES (@id, @club_id, @player_id, @display_name, @nickname, @now, @now, @now);

-- name: RemoveClubPlayer :execrows
-- leaveMyClub: the row stays for history. The count says whether the player was in the club.
UPDATE club_players SET removed_at = @now, revision = revision + 1, updated_at = @now
WHERE club_id = @club_id AND player_id = @player_id AND removed_at IS NULL;

-- name: CancelPlayerPendingSlotTransfers :exec
-- leaveMyClub (#1018): every pending slot transfer the player is part of in this club (sender, or recipient or claimant of a link)
-- becomes cancelled, which also ends its link.
UPDATE session_slot_transfers SET status = 'cancelled', decided_at = @now
WHERE club_id = @club_id AND status = 'pending' AND (sender_player_id = @player_id OR recipient_player_id = @player_id);

-- name: EndPlayerTrustedHosts :exec
-- leaveMyClub: the club's current trusted-host rows of the player's record (one per club and player; already marked removed by
-- RemoveClubPlayer) and of records moved into it (Same person) end; history is kept. Session hosts are untouched.
UPDATE club_trusted_hosts t SET removed_at = @now, revision = t.revision + 1, updated_at = @now
FROM club_players cp
WHERE t.club_id = @club_id AND t.removed_at IS NULL AND cp.club_id = t.club_id AND cp.id = t.club_player_id
  AND (cp.player_id = @player_id OR cp.linked_to_club_player_id IN (
    SELECT own.id FROM club_players own WHERE own.club_id = @club_id AND own.player_id = @player_id
  ));

-- name: GetPlayerGenderState :one
-- setMyGender: tx.player.findUniqueOrThrow, no lock.
SELECT gender, revision FROM players WHERE id = @id;

-- name: SetPlayerGender :exec
UPDATE players SET gender = sqlc.narg('gender')::player_gender, revision = revision + 1, updated_at = @now WHERE id = @id;

-- name: LockPlayerDetails :one
-- saveMyGettingToKnowAnswers: the player's row is locked, then read.
SELECT revision, personal_details FROM players WHERE id = @id FOR UPDATE;

-- name: SetPlayerAnswers :exec
UPDATE players SET personal_details = @details::jsonb, details_version = 1, revision = revision + 1, updated_at = @now WHERE id = @id;

-- name: GetPlayerRevision :one
-- updatePlayerAvatar: readMyAccount, no lock. The write below holds the player to the revision read here.
SELECT revision FROM players WHERE id = @id;

-- name: SetPlayerPicture :execrows
-- updateMany of updatePlayerAvatar: no row means the player changed since it was read. avatar_previous_ref is the Admin app's and stays.
UPDATE players SET avatar_ref = sqlc.narg('avatar_ref'), revision = revision + 1, updated_at = @now
WHERE id = @id AND revision = @revision;

-- name: LockPlayer :exec
-- Waits for a running change of the player to end.
SELECT 1 FROM players WHERE id = @id FOR UPDATE;
