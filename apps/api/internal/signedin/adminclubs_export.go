package signedin

import (
	"context"

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/db/sqlcgen"
)

// The Admin club read the Admin club writes answer with: the same directory row GET /api/clubs/{clubId} sends, shared
// here so a write can never disagree with a read about what a club looks like.

// AdminClub is a row of the club directory (the `club` of GET /api/clubs/{clubId}).
type AdminClub = adminClubDTO

// ReadAdminClubDirectory is readAdminClubDirectory narrowed to one club: the club, or none.
func ReadAdminClubDirectory(ctx context.Context, q *sqlcgen.Queries, clubID pgtype.UUID) ([]AdminClub, error) {
	return adminClubDirectory(ctx, q, clubID)
}
