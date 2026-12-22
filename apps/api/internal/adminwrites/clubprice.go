package adminwrites

import (
	"context"
	"errors"
	"math"
	"net/http"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/auth/session"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/auth/store"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/db/sqlcgen"
	httpapi "github.com/jose-codegourmet/rotra-v2/apps/api/internal/http"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/liveupdates"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/rules/club"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/signedin"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writes"
)

// Club price: PATCH /api/clubs/{clubId}/price (A-CLUB-PRICE, Save price). Port of
// apps/admin/src/app/api/clubs/[clubId]/price/route.ts and setClubPricing in packages/db/src/admin/clubs.ts. Later
// payments start from the new price; recorded license terms keep their amounts. The answer is the directory read of
// signedin.

func (s *server) registerClubPrice(rt *signedin.Router) {
	rt.Handle("PATCH /api/clubs/{clubId}/price", store.AudienceAdmin, s.admin(s.setClubPrice))
}

// priceSide is one side of the audit metadata: the stored price, a club that never had paid amounts giving null.
type priceSide struct {
	Pricing      string `json:"pricing"`
	MonthlyMinor *int32 `json:"monthlyMinor"`
	YearlyMinor  *int32 `json:"yearlyMinor"`
}

func int4Ptr(v pgtype.Int4) *int32 {
	if !v.Valid {
		return nil
	}
	return &v.Int32
}

// setClubPrice is the PATCH handler. The order is the TypeScript's: the club ID in the path (36 hex digits and
// dashes, else `not_found`), the JSON body, then validatePricing (`invalid` on `price`) before any read. A price that
// is not `{pricing: 'free'}` is a paid one, its amounts read with int(): a value that is not a number is NaN.
//
// Then one transaction: the audit event of the command (looked up by the command ID alone, before the lock), the club
// row lock (a missing club is `not_found`), a repeated command answers the club unchanged with no revision check, the
// revision check, the update (Free keeps the last paid amounts), and the `club.price_changed` event with the price
// before and after. The answer is the club as the directory reads it after the commit; a club gone by then is
// `not_found`.
//
// A club ID or command ID Postgres refuses (22P02) is `not_found`, as the route answers a malformed id. An amount
// beyond the 32-bit column is an unexpected error in both.
func (s *server) setClubPrice(r *http.Request, p session.Principal) (writes.Result, error) {
	raw := r.PathValue("clubId")
	if !looseClubID.MatchString(raw) {
		return writes.Result{}, writes.Fail(httpapi.ErrNotFound, nil)
	}
	body, err := writes.ReadBody(r)
	if err != nil {
		return writes.Result{}, err
	}
	price := body.Object("price")
	free := price.Text("pricing") == "free"
	monthly, yearly := price.Number("monthly"), price.Number("yearly")
	if !free {
		if msg, ok := club.CheckPaid(monthly, yearly); !ok {
			return writes.Result{}, writes.Fail(httpapi.ErrInvalid, map[string]string{"price": msg})
		}
	}
	expected := body.Text("expectedRevision")
	err = writes.InTx(r.Context(), s.pool, func(ctx context.Context, q *sqlcgen.Queries) error {
		command, ok := pgUUID(body.Text("sourceCommandId"))
		if !ok {
			return writes.Fail(httpapi.ErrNotFound, nil)
		}
		_, err := q.GetAdminAuditEventByCommand(ctx, command)
		done := err == nil
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		clubID, ok := pgUUID(raw)
		if !ok {
			return writes.Fail(httpapi.ErrNotFound, nil)
		}
		c, err := q.LockClubForPrice(ctx, clubID)
		if errors.Is(err, pgx.ErrNoRows) {
			return writes.Fail(httpapi.ErrNotFound, nil)
		}
		if err != nil {
			return err
		}
		liveupdates.Note(ctx, c.ID, pgtype.UUID{}) // the club's price and the Admin lists change
		if done {
			return nil
		}
		if err := writes.RequireRevision(c.Revision, expected); err != nil {
			return err
		}
		before := priceSide{string(c.LicensePricing), int4Ptr(c.LicenseMonthlyMinor), int4Ptr(c.LicenseYearlyMinor)}
		var after priceSide
		if free {
			u, err := q.SetClubFreePrice(ctx, sqlcgen.SetClubFreePriceParams{ID: c.ID, UpdatedAt: s.stamp()})
			if err != nil {
				return err
			}
			after = priceSide{string(u.LicensePricing), int4Ptr(u.LicenseMonthlyMinor), int4Ptr(u.LicenseYearlyMinor)}
		} else {
			if monthly > math.MaxInt32 || yearly > math.MaxInt32 { // the columns are 32-bit integers; Prisma fails the write
				return errors.New("club price does not fit the column")
			}
			u, err := q.SetClubPaidPrice(ctx, sqlcgen.SetClubPaidPriceParams{
				ID: c.ID, LicenseMonthlyMinor: pgtype.Int4{Int32: int32(monthly), Valid: true},
				LicenseYearlyMinor: pgtype.Int4{Int32: int32(yearly), Valid: true}, UpdatedAt: s.stamp(),
			})
			if err != nil {
				return err
			}
			after = priceSide{string(u.LicensePricing), int4Ptr(u.LicenseMonthlyMinor), int4Ptr(u.LicenseYearlyMinor)}
		}
		return s.recordAudit(ctx, q, p.AccountID, auditEvent{
			Action: "club.price_changed", TargetType: "club", TargetID: uuid.UUID(c.ID.Bytes).String(), SourceCommandID: command,
			Metadata: map[string]any{"before": before, "after": after},
		})
	})
	if err != nil {
		return writes.Result{}, err
	}
	clubID, _ := pgUUID(raw)
	clubs, err := signedin.ReadAdminClubDirectory(r.Context(), sqlcgen.New(s.pool), clubID)
	if err != nil {
		return writes.Result{}, err
	}
	if len(clubs) == 0 {
		return writes.Result{}, writes.Fail(httpapi.ErrNotFound, nil)
	}
	return writes.Result{Body: struct {
		Club signedin.AdminClub `json:"club"`
	}{clubs[0]}}, nil
}
