package queuewrites

import (
	"context"
	"errors"
	"slices"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/db/sqlcgen"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/player/fields"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/player/identity"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writes"
)

// One session at a time under simultaneous requests (D-2026-11-29-02). Port of lockPlayersToPlace in
// packages/db/src/queue/session-roster.ts. A Queue Master's add or confirm reads the player's holds in other sessions, and so does
// the Player's own join; each runs under its own session's lock, so two of them at two sessions would never see each other's
// uncommitted place. Every one of them therefore takes the Player's join lock (lockPlayerJoins, the key the join takes) for each
// registered player it may place, before the session row: the same lock order as the join (player locks in ascending id order,
// then the session row), so none of them can deadlock.
//
// The ids are read with plain reads before the session is locked. A read that finds nothing, or an id that is not one, takes no
// lock: the command itself answers exactly as it did. A guest or an unclaimed player (no ROTRA account) takes no lock, so two
// clubs placing one unclaimed person (one shared entry, one RTR ID) at once are not serialized.

// playerLocks is a before step for lockedSessionAfter: it resolves the registered players a command may place and locks them.
type playerLocks func(ctx context.Context, q *sqlcgen.Queries) ([]pgtype.UUID, error)

// lockFirst is the step itself: the join locks of the players resolve finds and of extra (players an earlier run found under the
// session lock), each once, in ascending order of the id's text. It answers the players it locked. A nil resolve finds none.
func (resolve playerLocks) lockFirst(extra []string) func(ctx context.Context, q *sqlcgen.Queries) ([]string, error) {
	return func(ctx context.Context, q *sqlcgen.Queries) ([]string, error) {
		var ids []pgtype.UUID
		if resolve != nil {
			var err error
			if ids, err = resolve(ctx, q); err != nil {
				return nil, err
			}
		}
		keys := slices.Clone(extra)
		for _, id := range ids {
			if id.Valid {
				keys = append(keys, id.String())
			}
		}
		slices.Sort(keys)
		keys = slices.Compact(keys)
		for _, key := range keys {
			if err := q.LockPlayerJoins(ctx, key); err != nil {
				return nil, err
			}
		}
		return keys, nil
	}
}

// maxPlayerLockRounds bounds the runs of a roster command that keeps finding players it did not lock; the last run's refusal is a
// server error.
const maxPlayerLockRounds = 5

// playerLockNeeded is the internal refusal of a run that found, under the session lock, a registered player whose join lock it did
// not take: the one-session check would race. rosterCommandAfter runs the command again with that lock. Never an answer by itself.
type playerLockNeeded struct{ playerID string }

func (e *playerLockNeeded) Error() string {
	return "queuewrites: the join lock of player " + e.playerID + " was not taken before the session lock"
}

// requirePlayerLock is the guard of the one-session check: the check runs only for a player whose join lock this transaction holds.
// A guest or an unclaimed player (no ROTRA account) needs none.
func (t *txn) requirePlayerLock(player pgtype.UUID) error {
	if !player.Valid || slices.Contains(t.lockedPlayers, player.String()) {
		return nil
	}
	return &playerLockNeeded{playerID: player.String()}
}

// noRows reads a row that may be missing: missing is no error.
func noRows(err error) error {
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	return err
}

// savedPlayerOf is the registered player of a saved player of the club (Saved players), if any.
func savedPlayerOf(ctx context.Context, q *sqlcgen.Queries, club pgtype.UUID, clubPlayerText string) (pgtype.UUID, error) {
	id, ok := writes.ParseUUID(clubPlayerText)
	if !ok {
		return pgtype.UUID{}, nil
	}
	cp, err := q.GetQueueClubPlayerOfClub(ctx, sqlcgen.GetQueueClubPlayerOfClubParams{ClubID: club, ID: id})
	if err != nil {
		return pgtype.UUID{}, noRows(err)
	}
	return cp.PlayerID, nil
}

// directoryPlayerOf is the profile a Player lookup add names when it is a ROTRA player (not an unclaimed person's shared entry).
func directoryPlayerOf(ctx context.Context, q *sqlcgen.Queries, profileText string) (pgtype.UUID, error) {
	id, ok := writes.ParseUUID(profileText)
	if !ok {
		return pgtype.UUID{}, nil
	}
	exists, err := q.PlayerExists(ctx, id)
	if err != nil || !exists {
		return pgtype.UUID{}, err
	}
	return id, nil
}

// newPlayerOf is the registered player a New player add may place: the record a retry already made, else the registered player
// whose email it is (createClubPlayer links them). A social link never links a registered player.
func newPlayerOf(ctx context.Context, q *sqlcgen.Queries, club pgtype.UUID, in newPlayerAdd) (pgtype.UUID, error) {
	cp, err := q.GetQueueClubPlayerOfClub(ctx, sqlcgen.GetQueueClubPlayerOfClubParams{ClubID: club, ID: derivedID(in.operationID, "club-player")})
	if err == nil {
		return cp.PlayerID, nil
	}
	if err := noRows(err); err != nil {
		return pgtype.UUID{}, err
	}
	if fields.JSTrim(in.person.socialLink) != "" {
		return pgtype.UUID{}, nil
	}
	email, _ := identity.NormalizeEmail(fields.JSTrim(in.person.email))
	if email == "" {
		return pgtype.UUID{}, nil
	}
	return registeredPlayerByEmailIn(ctx, q, email)
}

// registeredPlayerByEmailIn is registeredPlayerByEmail on any queries.
func registeredPlayerByEmailIn(ctx context.Context, q *sqlcgen.Queries, email string) (pgtype.UUID, error) {
	id, err := q.GetRegisteredPlayerByContactEmail(ctx, pgtype.Text{String: email, Valid: true})
	if err == nil {
		return id, nil
	}
	if err := noRows(err); err != nil {
		return pgtype.UUID{}, err
	}
	id, err = q.GetRegisteredPlayerByGoogleEmail(ctx, pgtype.Text{String: email, Valid: true})
	if err != nil {
		return pgtype.UUID{}, noRows(err)
	}
	return id, nil
}

// requestPlayerOf is the Player of a join request of the club, if it has one (a guest's has none).
func requestPlayerOf(ctx context.Context, q *sqlcgen.Queries, club pgtype.UUID, requestText string) (pgtype.UUID, error) {
	id, ok := writes.ParseUUID(requestText)
	if !ok {
		return pgtype.UUID{}, nil
	}
	r, err := q.GetJoinRequestForHold(ctx, id)
	if err != nil || r.ClubID != club {
		return pgtype.UUID{}, noRows(err)
	}
	return r.PlayerID, nil
}

// addPlayerOf is the registered player an add may place, by its source.
func addPlayerOf(ctx context.Context, q *sqlcgen.Queries, club pgtype.UUID, src addSource) (pgtype.UUID, error) {
	switch {
	case src.saved != nil:
		return savedPlayerOf(ctx, q, club, src.saved.clubPlayerID)
	case src.directory != nil:
		return directoryPlayerOf(ctx, q, src.directory.playerID)
	case src.newPlayer != nil:
		return newPlayerOf(ctx, q, club, *src.newPlayer)
	}
	return pgtype.UUID{}, nil
}

// addLocks is the step of a single add.
func addLocks(club pgtype.UUID, src addSource) playerLocks {
	return func(ctx context.Context, q *sqlcgen.Queries) ([]pgtype.UUID, error) {
		id, err := addPlayerOf(ctx, q, club, src)
		return []pgtype.UUID{id}, err
	}
}

// requestLocks is the step of a single confirm.
func requestLocks(club pgtype.UUID, requestText string) playerLocks {
	return func(ctx context.Context, q *sqlcgen.Queries) ([]pgtype.UUID, error) {
		id, err := requestPlayerOf(ctx, q, club, requestText)
		return []pgtype.UUID{id}, err
	}
}

// batchLocks is the step of a roster batch: every add's and every confirm's player.
func batchLocks(club pgtype.UUID, operations []rosterOperation) playerLocks {
	return func(ctx context.Context, q *sqlcgen.Queries) ([]pgtype.UUID, error) {
		ids := make([]pgtype.UUID, 0, len(operations))
		for _, op := range operations {
			var id pgtype.UUID
			var err error
			switch op.op {
			case "add":
				id, err = addPlayerOf(ctx, q, club, addSource{saved: op.saved, directory: op.directory, newPlayer: op.newPlayer})
			case "acceptRequest":
				id, err = requestPlayerOf(ctx, q, club, op.requestID)
			default:
				continue
			}
			if err != nil {
				return nil, err
			}
			ids = append(ids, id)
		}
		return ids, nil
	}
}
