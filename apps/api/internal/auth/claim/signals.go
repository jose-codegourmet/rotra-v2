package claim

import (
	"errors"

	"github.com/jackc/pgx/v5/pgconn"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/telemetry"
)

// What a claim tells telemetry (telemetry.AuthMetrics, docs/observability.md): the cause of a rerun and a conflict answered after it.
// Only a fixed word or a SQLSTATE is recorded, never a constraint name, an ID, a digest, an email, a phone or a name. Nothing here
// changes what a claim does or answers.

// rerunCause is the cause of a rerun on a transaction error asProblem made a conflict: the SQLSTATE of its Postgres error, else
// store.ErrLoginKeyTaken.
func rerunCause(err error) string {
	var pg *pgconn.PgError
	if errors.As(err, &pg) {
		return pg.Code
	}
	return telemetry.ClaimCauseLoginKeyTaken
}
