package adminwrites

import (
	"context"
	"errors"
	"net/http"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/auth/session"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/db/sqlcgen"
	httpapi "github.com/jose-codegourmet/rotra-v2/apps/api/internal/http"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writes"
)

// Admin Players › Set gender: PATCH /api/players/gender (D-2026-11-19-01). Port of
// apps/admin/src/app/api/players/gender/route.ts PATCH and setAdminPlayersGender / setUnclaimedGender in
// packages/db/src/admin/players.ts.

const (
	genderNotFound   = "Player not found. Reload the list."
	genderNotSaved   = "Could not save."
	genderAuditEvent = "player.gender_set"
)

type genderResult struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Success bool   `json:"success"`
	Error   string `json:"error,omitempty"`
}

// setGender is the PATCH handler. The body must hold `ids` (an array of at most 1000 strings) and `gender` ("male",
// "female" or null); anything else is `invalid` with no fields. Each distinct id, in the order first typed, gets one
// result: an id that is not a UUID is not found; a player with an RTR ID allocation is set on players.gender; otherwise
// the id is tried as an unclaimed person with no player row (an open shared entry, or a club-only record), set on every
// current club record of that person. The same value again is not a write. A failed write is "Could not save." for
// that id alone; it is never an error answer.
func (s *server) setGender(r *http.Request, p session.Principal) (writes.Result, error) {
	body, err := writes.ReadBody(r)
	if err != nil {
		return writes.Result{}, err
	}
	rawIDs, isArray := body["ids"].([]any)
	if !isArray || len(rawIDs) > 1000 {
		return writes.Result{}, writes.Fail(httpapi.ErrInvalid, nil)
	}
	ids := make([]string, 0, len(rawIDs))
	for _, v := range rawIDs {
		id, ok := v.(string)
		if !ok {
			return writes.Result{}, writes.Fail(httpapi.ErrInvalid, nil)
		}
		ids = append(ids, id)
	}
	var gender sqlcgen.NullPlayerGender
	switch v, given := body["gender"]; {
	case !given:
		return writes.Result{}, writes.Fail(httpapi.ErrInvalid, nil)
	case v == nil:
	case v == "male" || v == "female":
		gender = sqlcgen.NullPlayerGender{PlayerGender: sqlcgen.PlayerGender(v.(string)), Valid: true}
	default:
		return writes.Result{}, writes.Fail(httpapi.ErrInvalid, nil)
	}

	results := []genderResult{}
	seen := map[string]bool{}
	for _, typed := range ids {
		if seen[typed] {
			continue
		}
		seen[typed] = true
		id, ok := strictUUID(typed)
		if !ok {
			results = append(results, genderResult{ID: typed, Name: typed, Error: genderNotFound})
			continue
		}
		name, found, err := s.setPlayerGender(r.Context(), p, id, typed, gender)
		if err == nil && !found {
			name, found, err = s.setUnclaimedGender(r.Context(), p, id, typed, gender)
		}
		switch {
		case err != nil:
			results = append(results, genderResult{ID: typed, Name: typed, Error: genderNotSaved})
		case !found:
			results = append(results, genderResult{ID: typed, Name: typed, Error: genderNotFound})
		default:
			results = append(results, genderResult{ID: typed, Name: name, Success: true})
		}
	}
	return writes.Result{Body: struct {
		Results []genderResult `json:"results"`
	}{results}}, nil
}

// genderValue is a gender in audit metadata: the text, or JSON null.
func genderValue(g sqlcgen.NullPlayerGender) any {
	if !g.Valid {
		return nil
	}
	return string(g.PlayerGender)
}

// setPlayerGender is the first transaction: lock the player, and for one with an RTR ID allocation set players.gender
// (raising the revision) with one audit event when it changes. found is false for no player or no allocation.
func (s *server) setPlayerGender(ctx context.Context, p session.Principal, id pgtype.UUID, typed string, gender sqlcgen.NullPlayerGender) (name string, found bool, err error) {
	err = writes.InTx(ctx, s.pool, func(ctx context.Context, q *sqlcgen.Queries) error {
		row, err := q.LockPlayerForGender(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		if !row.Allocated {
			return nil
		}
		if row.Gender != gender {
			if err := q.SetPlayerGender(ctx, sqlcgen.SetPlayerGenderParams{Gender: gender, Now: s.stamp(), ID: id}); err != nil {
				return err
			}
			if err := s.recordAudit(ctx, q, p.AccountID, auditEvent{
				Action: genderAuditEvent, TargetType: "player", TargetID: typed,
				Metadata: map[string]any{"name": row.FullName, "before": genderValue(row.Gender), "gender": genderValue(gender)},
			}); err != nil {
				return err
			}
		}
		name, found = row.FullName, true
		return nil
	})
	return name, found, err
}

// setUnclaimedGender is setUnclaimedGender: the current, unlinked club records of an open shared entry (id is the entry
// id), or the one club-only record (id is the club player id). Every record whose gender differs is set, with one audit
// event for the person; the name and the "before" are the first record's. found is false when neither exists.
func (s *server) setUnclaimedGender(ctx context.Context, p session.Principal, id pgtype.UUID, typed string, gender sqlcgen.NullPlayerGender) (name string, found bool, err error) {
	err = writes.InTx(ctx, s.pool, func(ctx context.Context, q *sqlcgen.Queries) error {
		type record struct {
			id     pgtype.UUID
			name   string
			gender sqlcgen.NullPlayerGender
		}
		var records []record
		_, err := q.FindOpenSharedEntryForGender(ctx, id)
		switch {
		case err == nil:
			rows, err := q.ListGenderRecordsOfEntry(ctx, id)
			if err != nil {
				return err
			}
			for _, r := range rows {
				records = append(records, record{r.ID, r.DisplayName, r.Gender})
			}
		case errors.Is(err, pgx.ErrNoRows):
			rows, err := q.ListGenderRecordOfClubOnly(ctx, id)
			if err != nil {
				return err
			}
			for _, r := range rows {
				records = append(records, record{r.ID, r.DisplayName, r.Gender})
			}
		default:
			return err
		}
		if len(records) == 0 {
			return nil
		}
		first := records[0]
		changed := false
		for _, rec := range records {
			if rec.gender == gender {
				continue
			}
			changed = true
			if err := q.SetClubPlayerGender(ctx, sqlcgen.SetClubPlayerGenderParams{Gender: gender, Now: s.stamp(), ID: rec.id}); err != nil {
				return err
			}
		}
		if changed {
			if err := s.recordAudit(ctx, q, p.AccountID, auditEvent{
				Action: genderAuditEvent, TargetType: "player", TargetID: typed,
				Metadata: map[string]any{"name": first.name, "before": genderValue(first.gender), "gender": genderValue(gender)},
			}); err != nil {
				return err
			}
		}
		name, found = first.name, true
		return nil
	})
	return name, found, err
}
