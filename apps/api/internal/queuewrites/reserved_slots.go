package queuewrites

import (
	"math"
	"net/http"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/db/sqlcgen"
	httpapi "github.com/jose-codegourmet/rotra-v2/apps/api/internal/http"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writes"
)

// This file ports releaseReservedSlots of packages/db/src/queue/session-roster.ts with its Route Handler
// apps/queue/src/app/api/sessions/[sessionId]/reserved-slots/release/route.ts (D-2026-12-03-01, D-RELEASE-RESERVED).

// releaseReservedSlots is POST /api/sessions/{sessionId}/reserved-slots/release, Q-PREPARE Release one / Release all reserved slots. The
// body is `{ count: number | "all", operationId? }`; prepared sessions only (an active session is a conflict). count is clamped to the reserved
// slots still unassigned; the freed slots (and any other ordinary open slot) fill from the front of the waitlist, skipping entries without a
// level, in the same transaction. Repeat-safe on operationId: the promotions derive from it, and a second call finds fewer or none.
func (s *server) releaseReservedSlots(r *http.Request, club pgtype.UUID) (writes.Result, error) {
	body, err := writes.ReadBody(r)
	if err != nil {
		return writes.Result{}, err
	}
	// `body.count === 'all' ? 'all' : int(body.count)`: anything but the text "all" or a JSON number is NaN.
	all := body["count"] == "all"
	count := math.NaN()
	if !all {
		count = number(body["count"])
	}
	if !all && (!isInteger(count) || count < 1) {
		return writes.Result{}, writes.Fail(httpapi.ErrInvalid, map[string]string{"count": "Choose how many reserved slots to release."})
	}
	operationID := body.Text("operationId")
	if operationID == "" {
		operationID = uuid.NewString() // crypto.randomUUID(): no operation id, no repeat safety
	}
	out, err := s.rosterCommand(r.Context(), club, r.PathValue("sessionId"), func(t *txn) (any, error) {
		if t.sess.State != sqlcgen.QueueSessionStatePrepared {
			return nil, writes.Fail(httpapi.ErrConflict, map[string]string{"reservedSlots": "Only a prepared session has reserved slots to release."})
		}
		held := max(0, int64(t.sess.ReservedSlots))
		released := held
		if !all && count < float64(held) {
			released = int64(count)
		}
		if released > 0 {
			if err := t.q.SetQueueSessionReservedSlots(t.ctx, sqlcgen.SetQueueSessionReservedSlotsParams{ReservedSlots: int32(held - released), Now: t.stamp(), ID: t.sess.ID}); err != nil {
				return nil, err
			}
		}
		open, err := t.ordinaryOpenOf()
		if err != nil {
			return nil, err
		}
		filled, err := t.fillFromWaitlist(open, operationID)
		if err != nil {
			return nil, err
		}
		return map[string]int64{"released": released, "filled": int64(filled)}, nil
	})
	return writes.Result{Body: out}, err
}
