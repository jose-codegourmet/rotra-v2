package queuewrites

import (
	"context"
	"errors"
	"net/http"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/auth/store"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/db/sqlcgen"
	httpapi "github.com/jose-codegourmet/rotra-v2/apps/api/internal/http"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/player/fields"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/player/identity"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/signedin"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writes"
)

// This file ports otherSessionFor of packages/db/src/queue/player-holds.ts and its Route Handler
// (apps/queue/src/app/api/sessions/[sessionId]/roster/other-session/route.ts): asked before an add or a confirm (D-2026-11-29-02).

func (s *server) registerOtherSession(rt *signedin.Router) {
	rt.Handle("POST /api/sessions/{sessionId}/roster/other-session", store.AudienceClub, s.club(s.otherSession))
}

// otherSessionQuestion is OtherSessionQuestion: who the Queue Master is about to add, as the Add player sheet knows them. Empty is none.
type otherSessionQuestion struct {
	clubPlayerID string
	// playerID is a Player lookup match: a registered player, or an unclaimed person's shared entry.
	playerID string
	email    string
	// socialLink wins over the email, as when the player is saved (#1019).
	socialLink string
	// requestID is a join request: only a hold that began before it counts.
	requestID string
}

// otherSession is POST roster/other-session: is this player already in another session at this time? It answers only
// `{ otherSession: 'other_club' | 'own_club' | null }`, never which club, which session or what kind of hold. A POST that writes nothing
// (the email stays out of the URL): it reads and locks nothing, and the add itself checks again (place). A guest, or anyone it can't
// find, is null.
func (s *server) otherSession(r *http.Request, club pgtype.UUID) (writes.Result, error) {
	body, err := writes.ReadBody(r)
	if err != nil {
		return writes.Result{}, err
	}
	question := otherSessionQuestion{
		clubPlayerID: body.Text("clubPlayerId"), playerID: body.Text("playerId"), email: body.Text("email"),
		socialLink: body.Text("socialLink"), requestID: body.Text("requestId"),
	}
	id, err := parseSessionID(r.PathValue("sessionId"))
	if err != nil {
		return writes.Result{}, err
	}
	var answer *string
	err = writes.InTx(r.Context(), s.pool, func(ctx context.Context, q *sqlcgen.Queries) error {
		sess, err := q.GetQueueSession(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) || (err == nil && sess.ClubID != club) {
			return writes.Fail(httpapi.ErrNotFound, nil)
		}
		if err != nil {
			return err
		}
		t := &txn{ctx: ctx, q: q, s: s, club: club, sess: sqlcgen.LockQueueSessionRow(sess)}
		if err := t.requireSessionAccess(); err != nil {
			return err
		}
		who, before, found, err := t.identityOf(question)
		if err != nil || !found {
			return err
		}
		holds, err := t.playerHoldsIn(who, holdTargetOf(t.sess), t.s.at())
		if err != nil {
			return err
		}
		if other := otherSessionOf(earlierHolds(holds, before), club.String()); other != "" {
			answer = &other
		}
		return nil
	})
	if err != nil {
		return writes.Result{}, err
	}
	return writes.Result{Body: map[string]*string{"otherSession": answer}}, nil
}

// identityOf is identityOf: the player the question names, and for a join request its time (only a hold that began before it counts).
// found is false for a guest, a Join from waitlist request (they already have their place here) or anyone it can't find. A join
// request of another club or session is not found.
func (t *txn) identityOf(question otherSessionQuestion) (who holdIdentity, before *int64, found bool, err error) {
	unclaimed := func(entry pgtype.UUID, err error) (holdIdentity, *int64, bool, error) {
		if errors.Is(err, pgx.ErrNoRows) {
			return holdIdentity{}, nil, false, nil
		}
		return holdIdentity{sharedEntryID: entry}, nil, err == nil, err
	}
	if question.requestID != "" {
		id, err := parseRowID(question.requestID)
		if err != nil {
			return who, nil, false, err
		}
		request, err := t.q.GetJoinRequestForHold(t.ctx, id)
		if errors.Is(err, pgx.ErrNoRows) || (err == nil && (request.ClubID != t.club || request.SessionID != t.sess.ID)) {
			return who, nil, false, writes.Fail(httpapi.ErrNotFound, nil)
		}
		if err != nil {
			return who, nil, false, err
		}
		// Join from waitlist: they already have their place in this session.
		if request.Placement == sqlcgen.JoinRequestPlacementFromWaitlist {
			return who, nil, false, nil
		}
		at := millis(request.RequestedAt)
		return holdIdentity{playerID: request.PlayerID}, &at, true, nil
	}
	if question.clubPlayerID != "" {
		id, err := parseRowID(question.clubPlayerID)
		if err != nil {
			return who, nil, false, err
		}
		cp, err := t.q.GetQueueClubPlayerOfClub(t.ctx, sqlcgen.GetQueueClubPlayerOfClubParams{ClubID: t.club, ID: id})
		if errors.Is(err, pgx.ErrNoRows) {
			return who, nil, false, nil
		}
		if err != nil {
			return who, nil, false, err
		}
		return identityOfClubPlayer(cp), nil, true, nil
	}
	if question.playerID != "" {
		id, err := parseRowID(question.playerID)
		if err != nil {
			return who, nil, false, err
		}
		registered, err := t.q.PlayerExists(t.ctx, id)
		if err != nil {
			return who, nil, false, err
		}
		if registered {
			return holdIdentity{playerID: id}, nil, true, nil
		}
		return holdIdentity{sharedEntryID: id}, nil, true, nil
	}
	if fields.JSTrim(question.socialLink) != "" {
		if link, ok := normalizeSocialLink(question.socialLink); ok {
			entry, err := t.q.GetOpenSharedEntryBySocialKey(t.ctx, pgtype.Text{String: link.Key, Valid: true})
			return unclaimed(entry.ID, err)
		}
	}
	email, ok := identity.NormalizeEmail(question.email)
	if !ok {
		return who, nil, false, nil
	}
	playerID, err := t.registeredPlayerByEmail(email)
	if err != nil {
		return who, nil, false, err
	}
	if playerID.Valid {
		return holdIdentity{playerID: playerID}, nil, true, nil
	}
	entry, err := t.q.GetOpenSharedEntryByEmail(t.ctx, pgtype.Text{String: email, Valid: true})
	return unclaimed(entry.ID, err)
}
