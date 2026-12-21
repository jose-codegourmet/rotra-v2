package publicreads

import (
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/db/sqlcgen"
)

// viewerRef is the signed-in Player a public read is made for; the zero value is a visitor.
type viewerRef struct {
	id pgtype.UUID
	ok bool
}

// isMasked is the masking rule of the public player reads (B-54), as isMasked in packages/db/src/player/masking.ts.
// An always-private player is masked for every caller but themself; a private one only for a caller who is not
// signed in. A masked player is sent as the masked name only: no full name or nickname, no playing level, no game
// history; the picture and the banner stay. Faces on game rows and the rank read follow D-2026-12-15-01 instead
// (owner, December 21, 2026): a signed-in viewer keeps a masked face's player ID (courtPlayer), and the rank read
// refuses an always-private player with 403 (requireProfileAccess).
func isMasked(visibility sqlcgen.ProfileVisibility, v viewerRef, playerID pgtype.UUID) bool {
	if v.ok && v.id == playerID {
		return false
	}
	if visibility == sqlcgen.ProfileVisibilityAlwaysPrivate {
		return true
	}
	return visibility == sqlcgen.ProfileVisibilityPrivate && !v.ok
}

// effectiveVisibility is effectiveVisibility in packages/data/src/player/visibility.rules.ts: an unclaimed player is
// public until they register (D-2026-11-16-04); Always private is always kept.
func effectiveVisibility(visibility sqlcgen.NullProfileVisibility, state sqlcgen.NullPlayerProfileState) sqlcgen.ProfileVisibility {
	if visibility.ProfileVisibility == sqlcgen.ProfileVisibilityAlwaysPrivate ||
		(state.Valid && state.PlayerProfileState == sqlcgen.PlayerProfileStateClaimed) {
		return visibility.ProfileVisibility
	}
	return sqlcgen.ProfileVisibilityPublic
}
