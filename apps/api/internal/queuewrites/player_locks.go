package queuewrites

import (
	"context"
	"errors"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/db/sqlcgen"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/player/fields"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/player/identity"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writes"
)

// One session at a time under simultaneous requests (D-2026-11-29-02). Port of lockPlayersToPlace in
// packages/db/src/queue/player-holds.ts. A Queue Master's add or confirm reads the player's holds in other sessions, and so does
// the Player's own join; each runs under its own session's lock, so two of them at two sessions would never see each other's
// uncommitted place. Every one of them therefore takes the player's join lock for each player it may place, before the session row:
// the same lock order as the join (player locks in ascending order of their keys, then the session row), so none of them can deadlock.
//
// Who the player is across clubs decides the lock (lockKeyOf): a ROTRA account's join lock (playerJoinKey, the key the Player's own
// join takes), else an unclaimed player's shared entry's (sharedEntryJoinKey, one RTR ID across clubs), under a key of its own. The keys
// of one command, of both kinds, are taken in one sorted order, each once. A guest has neither and takes no lock (never checked).
//
// The players are read with plain reads before the session is locked. A read that finds nothing, or an id that is not one, takes no
// lock, except a Player lookup id that is no Player's, which is taken as a shared entry's (as identityOf does) and locked even when it
// matches nothing; either way the command itself answers exactly as it did. A player found only under the session lock (their record changed after the
// first read) sends the command round again with that lock (playerLockNeeded). A shared entry the command itself creates is known to
// no other transaction until it commits, so it needs no lock (noteCreatedEntry).

// The lock keys: the text the advisory lock is taken on (LockPlayerJoins, LockSharedEntryJoins). They sort in one order everywhere.
const (
	playerJoinPrefix      = "player-join:"
	sharedEntryJoinPrefix = "shared-entry-join:"
)

func playerJoinKey(player pgtype.UUID) string { return playerJoinPrefix + player.String() }

func sharedEntryJoinKey(entry pgtype.UUID) string { return sharedEntryJoinPrefix + entry.String() }

// lockKeyOf is the join lock of who: their account's, else their shared entry's; empty for a guest (no lock).
func lockKeyOf(who holdIdentity) string {
	switch {
	case who.playerID.Valid:
		return playerJoinKey(who.playerID)
	case who.sharedEntryID.Valid:
		return sharedEntryJoinKey(who.sharedEntryID)
	}
	return ""
}

// The match hold locks (match_store.go, lockHolds), a key space of their own apart from the join locks: a Player's (LockPlayerHold) and
// an unclaimed player's shared entry's (LockSharedEntryHold). They sort in one order with each other, by the key's text.
const (
	playerHoldPrefix      = "player-hold:"
	sharedEntryHoldPrefix = "shared-entry-hold:"
)

func playerHoldKey(player pgtype.UUID) string { return playerHoldPrefix + player.String() }

func sharedEntryHoldKey(entry pgtype.UUID) string { return sharedEntryHoldPrefix + entry.String() }

// holdKeysOf is the hold locks of who, in ascending order: their account's and their shared entry's, each that they have; none for a
// guest. Unlike the join lock (lockKeyOf) a person with both takes both, so the same person meets the same shared entry key before and
// after they claim it (holdIdentitiesOf reads the shared entry their account claimed), and their account's key as before.
func holdKeysOf(who holdIdentity) []string {
	keys := []string{}
	if who.playerID.Valid {
		keys = append(keys, playerHoldKey(who.playerID))
	}
	if who.sharedEntryID.Valid {
		keys = append(keys, sharedEntryHoldKey(who.sharedEntryID))
	}
	return keys
}

// heldKeysOf is the hold locks of a stored hold: of the account and the shared entry written on it, which a delete of the row must take
// (who the entry is may have changed since it was written).
func heldKeysOf(h sqlcgen.ActivePlayerHold) []string {
	return holdKeysOf(holdIdentity{playerID: h.PlayerID, sharedEntryID: h.SharedEntryID})
}

// holdIdentitiesOf is who these roster entries of the locked session are across clubs, for their match holds (ListHoldIdentities): the
// entry's account (at entry, else the one the club record is linked to now), and the shared entry that account claimed; with no account
// at all, the still unlinked club record's shared entry. The hold stores the same account (insertHolds), so its locks and lookups agree.
// Always one person's own keys. An id that is no entry of the session is left out (a guest's zero identity).
func (t *txn) holdIdentitiesOf(entryIDs []pgtype.UUID) (map[pgtype.UUID]holdIdentity, error) {
	out := make(map[pgtype.UUID]holdIdentity, len(entryIDs))
	if len(entryIDs) == 0 {
		return out, nil
	}
	rows, err := t.q.ListHoldIdentities(t.ctx, sqlcgen.ListHoldIdentitiesParams{SessionID: t.sess.ID, Ids: entryIDs})
	if err != nil {
		return nil, err
	}
	for _, r := range rows {
		out[r.ID] = holdIdentity{playerID: r.PlayerID, sharedEntryID: r.SharedEntryID}
	}
	return out, nil
}

// lockJoinKey takes the advisory lock of one key.
func lockJoinKey(ctx context.Context, q *sqlcgen.Queries, key string) error {
	if id, ok := strings.CutPrefix(key, sharedEntryJoinPrefix); ok {
		return q.LockSharedEntryJoins(ctx, id)
	}
	return q.LockPlayerJoins(ctx, strings.TrimPrefix(key, playerJoinPrefix))
}

// playerLocks is a before step for lockedSessionAfter: it resolves who a command may place, so their join locks can be taken.
type playerLocks func(ctx context.Context, q *sqlcgen.Queries) ([]holdIdentity, error)

// lockFirst is the step itself: the join locks of the players resolve finds and of extra (keys an earlier run found under the session
// lock), each once, in ascending order of the key's text. It answers the keys it locked. A nil resolve finds none.
func (resolve playerLocks) lockFirst(extra []string) func(ctx context.Context, q *sqlcgen.Queries) ([]string, error) {
	return func(ctx context.Context, q *sqlcgen.Queries) ([]string, error) {
		var who []holdIdentity
		if resolve != nil {
			var err error
			if who, err = resolve(ctx, q); err != nil {
				return nil, err
			}
		}
		keys := slices.Clone(extra)
		for _, w := range who {
			if key := lockKeyOf(w); key != "" {
				keys = append(keys, key)
			}
		}
		slices.Sort(keys)
		keys = slices.Compact(keys)
		for _, key := range keys {
			if err := lockJoinKey(ctx, q, key); err != nil {
				return nil, err
			}
		}
		return keys, nil
	}
}

// maxPlayerLockRounds bounds the runs of a roster command that keeps finding players it did not lock; the last run's refusal is a
// server error.
const maxPlayerLockRounds = 5

// playerLockNeeded is the internal refusal of a run that found, under the session lock, a player whose join lock (key) it did not
// take: the one-session check would race. rosterCommandAfter runs the command again with that lock. Never an answer by itself.
type playerLockNeeded struct{ key string }

func (e *playerLockNeeded) Error() string {
	return "queuewrites: the join lock " + e.key + " was not taken before the session lock"
}

// requirePlayerLock is the guard of the one-session check: the check runs only for a player whose join lock this transaction holds.
// A guest needs none.
func (t *txn) requirePlayerLock(who holdIdentity) error {
	key := lockKeyOf(who)
	if key == "" || slices.Contains(t.lockedPlayers, key) {
		return nil
	}
	return &playerLockNeeded{key: key}
}

// noteCreatedEntry records a shared entry this transaction created: no other transaction can find it before the commit, and one that
// finds it after waits for its email or link lock first, so its place needs no join lock.
func (t *txn) noteCreatedEntry(entry pgtype.UUID) {
	t.lockedPlayers = append(t.lockedPlayers, sharedEntryJoinKey(entry))
}

// noRows reads a row that may be missing: missing is no error.
func noRows(err error) error {
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	return err
}

// savedPlayerOf is who a saved player of the club (Saved players) is across clubs, if anyone.
func savedPlayerOf(ctx context.Context, q *sqlcgen.Queries, club pgtype.UUID, clubPlayerText string) (holdIdentity, error) {
	id, ok := writes.ParseUUID(clubPlayerText)
	if !ok {
		return holdIdentity{}, nil
	}
	cp, err := q.GetQueueClubPlayerOfClub(ctx, sqlcgen.GetQueueClubPlayerOfClubParams{ClubID: club, ID: id})
	if err != nil {
		return holdIdentity{}, noRows(err)
	}
	return identityOfClubPlayer(cp), nil
}

// directoryPlayerOf is who a Player lookup add names: a ROTRA player, else the id is an unclaimed person's shared entry (identityOf).
func directoryPlayerOf(ctx context.Context, q *sqlcgen.Queries, profileText string) (holdIdentity, error) {
	id, ok := writes.ParseUUID(profileText)
	if !ok {
		return holdIdentity{}, nil
	}
	exists, err := q.PlayerExists(ctx, id)
	if err != nil {
		return holdIdentity{}, err
	}
	if exists {
		return holdIdentity{playerID: id}, nil
	}
	return holdIdentity{sharedEntryID: id}, nil
}

// newPlayerOf is who a New player add may place: the record a retry already made, else the open shared entry whose key its social
// link is (the link decides who they are), else the registered player whose email it is (createClubPlayer links them), else the open
// shared entry of that email. A new email or link makes a new entry (noteCreatedEntry).
func newPlayerOf(ctx context.Context, q *sqlcgen.Queries, club pgtype.UUID, in newPlayerAdd) (holdIdentity, error) {
	cp, err := q.GetQueueClubPlayerOfClub(ctx, sqlcgen.GetQueueClubPlayerOfClubParams{ClubID: club, ID: newClubPlayerID(in.operationID, in.person)})
	if err == nil {
		return identityOfClubPlayer(cp), nil
	}
	if err := noRows(err); err != nil {
		return holdIdentity{}, err
	}
	if typed := fields.JSTrim(in.person.socialLink); typed != "" {
		link, ok := normalizeSocialLink(typed)
		if !ok {
			return holdIdentity{}, nil
		}
		entry, err := q.GetOpenSharedEntryBySocialKey(ctx, pgtype.Text{String: link.Key, Valid: true})
		if err != nil {
			return holdIdentity{}, noRows(err)
		}
		return holdIdentity{sharedEntryID: entry.ID}, nil
	}
	email, _ := identity.NormalizeEmail(fields.JSTrim(in.person.email))
	if email == "" {
		return holdIdentity{}, nil
	}
	player, err := registeredPlayerByEmailIn(ctx, q, email)
	if err != nil || player.Valid {
		return holdIdentity{playerID: player}, err
	}
	entry, err := q.GetOpenSharedEntryByEmail(ctx, pgtype.Text{String: email, Valid: true})
	if err != nil {
		return holdIdentity{}, noRows(err)
	}
	return holdIdentity{sharedEntryID: entry.ID}, nil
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

// requestPlayerOf is the Player of a join request of the club, if it has one (a guest's has none). A request never names a shared
// entry: it is a signed-in Player's or a guest's.
func requestPlayerOf(ctx context.Context, q *sqlcgen.Queries, club pgtype.UUID, requestText string) (holdIdentity, error) {
	id, ok := writes.ParseUUID(requestText)
	if !ok {
		return holdIdentity{}, nil
	}
	r, err := q.GetJoinRequestForHold(ctx, id)
	if err != nil || r.ClubID != club {
		return holdIdentity{}, noRows(err)
	}
	return holdIdentity{playerID: r.PlayerID}, nil
}

// addPlayerOf is who an add may place, by its source.
func addPlayerOf(ctx context.Context, q *sqlcgen.Queries, club pgtype.UUID, src addSource) (holdIdentity, error) {
	switch {
	case src.saved != nil:
		return savedPlayerOf(ctx, q, club, src.saved.clubPlayerID)
	case src.directory != nil:
		return directoryPlayerOf(ctx, q, src.directory.playerID)
	case src.newPlayer != nil:
		return newPlayerOf(ctx, q, club, *src.newPlayer)
	}
	return holdIdentity{}, nil
}

// addLocks is the step of a single add.
func addLocks(club pgtype.UUID, src addSource) playerLocks {
	return func(ctx context.Context, q *sqlcgen.Queries) ([]holdIdentity, error) {
		who, err := addPlayerOf(ctx, q, club, src)
		return []holdIdentity{who}, err
	}
}

// requestLocks is the step of a single confirm.
func requestLocks(club pgtype.UUID, requestText string) playerLocks {
	return func(ctx context.Context, q *sqlcgen.Queries) ([]holdIdentity, error) {
		who, err := requestPlayerOf(ctx, q, club, requestText)
		return []holdIdentity{who}, err
	}
}

// batchLocks is the step of a roster batch: every add's and every confirm's player, registered and unclaimed together.
func batchLocks(club pgtype.UUID, operations []rosterOperation) playerLocks {
	return func(ctx context.Context, q *sqlcgen.Queries) ([]holdIdentity, error) {
		out := make([]holdIdentity, 0, len(operations))
		for _, op := range operations {
			var who holdIdentity
			var err error
			switch op.op {
			case "add":
				who, err = addPlayerOf(ctx, q, club, addSource{saved: op.saved, directory: op.directory, newPlayer: op.newPlayer})
			case "acceptRequest":
				who, err = requestPlayerOf(ctx, q, club, op.requestID)
			default:
				continue
			}
			if err != nil {
				return nil, err
			}
			out = append(out, who)
		}
		return out, nil
	}
}
