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
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/player/fields"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writes"
)

// Admin Players › Archive / Restore: PATCH /api/players/archive (#1214). Port of
// apps/admin/src/app/api/players/archive/route.ts PATCH and setAdminPlayersArchived in packages/db/src/admin/players.ts.

const (
	archiveNotFound      = "Player not found. Reload the list."
	archiveNotSaved      = "Could not save."
	archiveReasonMissing = "Add a reason."
)

type archiveResult struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Success bool   `json:"success"`
	Error   string `json:"error,omitempty"`
}

// setArchived is the PATCH handler. The body must hold `ids` (an array of at most 1000 strings), `action` ("archive" or
// "restore") and `reason` (a string of at most 500 UTF-16 code units); anything else is `invalid` with no fields. A
// reason that is empty once trimmed is `invalid` on `reason`. Each distinct id, in the order first typed, gets one
// result: an id that is not a UUID is not found; otherwise one transaction tries it as a player with an RTR ID
// allocation, then an open shared entry, then an older club-only record. The same state again is not a write; a change
// raises the revision and records one audit event. A failed write is "Could not save." for that id alone.
func (s *server) setArchived(r *http.Request, p session.Principal) (writes.Result, error) {
	body, err := writes.ReadBody(r)
	if err != nil {
		return writes.Result{}, err
	}
	invalid := writes.Fail(httpapi.ErrInvalid, nil)
	rawIDs, isArray := body["ids"].([]any)
	if !isArray || len(rawIDs) > 1000 {
		return writes.Result{}, invalid
	}
	ids := make([]string, 0, len(rawIDs))
	for _, v := range rawIDs {
		id, ok := v.(string)
		if !ok {
			return writes.Result{}, invalid
		}
		ids = append(ids, id)
	}
	action, _ := body["action"].(string)
	if action != "archive" && action != "restore" {
		return writes.Result{}, invalid
	}
	rawReason, ok := body["reason"].(string)
	if !ok || utf16Len(rawReason) > 500 {
		return writes.Result{}, invalid
	}
	reason := fields.JSTrim(rawReason)
	if reason == "" {
		return writes.Result{}, writes.Fail(httpapi.ErrInvalid, map[string]string{"reason": archiveReasonMissing})
	}
	now := s.stamp()
	archivedAt := pgtype.Timestamptz{}
	event := "player.restored"
	if action == "archive" {
		archivedAt, event = now, "player.archived"
	}

	results := []archiveResult{}
	seen := map[string]bool{}
	for _, typed := range ids {
		if seen[typed] {
			continue
		}
		seen[typed] = true
		id, ok := strictUUID(typed)
		if !ok {
			results = append(results, archiveResult{ID: typed, Name: typed, Error: archiveNotFound})
			continue
		}
		name, found, err := s.archiveOne(r.Context(), p, id, typed, archivedAt, now, event, reason)
		switch {
		case err != nil:
			results = append(results, archiveResult{ID: typed, Name: typed, Error: archiveNotSaved})
		case !found:
			results = append(results, archiveResult{ID: typed, Name: typed, Error: archiveNotFound})
		default:
			results = append(results, archiveResult{ID: typed, Name: name, Success: true})
		}
	}
	return writes.Result{Body: struct {
		Results []archiveResult `json:"results"`
	}{results}}, nil
}

// archiveOne is one id's transaction: the player with an RTR ID allocation, else the open shared entry, else the older
// club-only record. archivedAt is the new state (invalid: restore). found is false when the id is none of these.
func (s *server) archiveOne(ctx context.Context, p session.Principal, id pgtype.UUID, typed string, archivedAt, now pgtype.Timestamptz, event, reason string) (name string, found bool, err error) {
	err = writes.InTx(ctx, s.pool, func(ctx context.Context, q *sqlcgen.Queries) error {
		audit := func(targetName string, rtrID *string) error {
			return s.recordAudit(ctx, q, p.AccountID, auditEvent{
				Action: event, TargetType: "player", TargetID: typed,
				Metadata: map[string]any{"name": targetName, "rtrId": rtrID, "reason": reason},
			})
		}
		player, err := q.LockPlayerForArchive(ctx, id)
		switch {
		case err == nil:
			if player.ArchivedAt.Valid != archivedAt.Valid {
				if err := q.SetPlayerArchived(ctx, sqlcgen.SetPlayerArchivedParams{ArchivedAt: archivedAt, Now: now, ID: id}); err != nil {
					return err
				}
				if err := audit(player.FullName, &player.RtrID); err != nil {
					return err
				}
			}
			name, found = player.FullName, true
			return nil
		case !errors.Is(err, pgx.ErrNoRows):
			return err
		}
		entry, err := q.FindOpenSharedEntryForArchive(ctx, id)
		switch {
		case err == nil:
			if entry.ArchivedAt.Valid != archivedAt.Valid {
				if err := q.SetSharedEntryArchived(ctx, sqlcgen.SetSharedEntryArchivedParams{ArchivedAt: archivedAt, Now: now, ID: id}); err != nil {
					return err
				}
				if err := audit(entry.Name, &entry.RtrID); err != nil {
					return err
				}
			}
			name, found = entry.Name, true
			return nil
		case !errors.Is(err, pgx.ErrNoRows):
			return err
		}
		record, err := q.FindClubOnlyRecordForArchive(ctx, id)
		switch {
		case errors.Is(err, pgx.ErrNoRows):
			return nil
		case err != nil:
			return err
		}
		if record.ArchivedAt.Valid != archivedAt.Valid {
			if err := q.SetClubPlayerArchived(ctx, sqlcgen.SetClubPlayerArchivedParams{ArchivedAt: archivedAt, Now: now, ID: id}); err != nil {
				return err
			}
			if err := audit(record.DisplayName, nil); err != nil {
				return err
			}
		}
		name, found = record.DisplayName, true
		return nil
	})
	return name, found, err
}
