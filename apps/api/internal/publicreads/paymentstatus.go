package publicreads

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"sort"

	"github.com/jackc/pgx/v5"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/db/sqlcgen"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/rules/collate"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/rules/payment"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/rules/sessioncost"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/slotmoney"
)

// GET /api/public-sessions/{slug}/payment-status: the Share payment status page (#1010; owner decision 2026-11-22, #1015). A port of
// readPublicPaymentStatus in packages/db/src/queue/financials.ts: amounts per confirmed roster person with the name masked here, so a
// full name never leaves the server. Roster only (no waitlist, no no-shows); no contacts, ids, times or costs. A cancelled or invalid
// session reads `paymentStatus: null`; an unknown slug or a removed page is not found. A free player (D-2026-11-27-01) owes nothing, so
// the share leaves them out. A discounted person (#1215) is listed by status only, with no amounts. The answer is not shared between visitors: it is built for each read.

// paymentStatusRow is PaymentShareRow. A discounted person's row (#1215, amountlessShareRow) has the name, a null receivedMinor and the
// status alone: no waiver and no transfer flag, so nothing on it can be worked back to the discount.
type paymentStatusRow struct {
	Name          string `json:"name"`
	ReceivedMinor *int64 `json:"receivedMinor"`
	WaivedMinor   *int64 `json:"waivedMinor,omitempty"`
	ViaTransfer   *bool  `json:"viaTransfer,omitempty"`
	Status        string `json:"status,omitempty"`
}

// shareGroup is paymentShareEntry(row, amountDue).group for a row with amounts: "paid", "partial" or "unpaid".
func shareGroup(received *int64, waivedMinor int64, viaTransfer bool, due *int64) string {
	got := int64(0)
	if received != nil {
		got = max(*received, 0)
	}
	waived := max(waivedMinor, 0)
	if due == nil {
		// No fee set: any payment (or a slot taken over by transfer) counts as paid, no balance.
		if got > 0 || viaTransfer {
			return "paid"
		}
		return "unpaid"
	}
	var mark *payment.Mark
	if got > 0 || waived > 0 {
		mark = &payment.Mark{Amount: &got, Waived: waived}
	}
	switch payment.StatusOf(mark, due).Kind {
	case payment.Partial:
		return "partial"
	case payment.Unpaid:
		return "unpaid"
	}
	return "paid"
}

type paymentStatusDTO struct {
	AmountDue *int64             `json:"amountDue"`
	Rows      []paymentStatusRow `json:"rows"`
}

func (p *publicSessions) paymentStatus(w http.ResponseWriter, r *http.Request) {
	slug := r.PathValue("slug")
	if !validSlug(slug) {
		notFound(w)
		return
	}
	var out *paymentStatusDTO
	err := readTx(r.Context(), p.pool, func(q *sqlcgen.Queries) error {
		var err error
		out, err = buildPaymentStatus(r.Context(), q, slug)
		return err
	})
	switch {
	case err == nil:
		body, mErr := json.Marshal(struct {
			PaymentStatus *paymentStatusDTO `json:"paymentStatus"`
		}{out})
		if mErr != nil {
			failRead(w, r, p.log, "payment status encode failed", mErr)
			return
		}
		h := w.Header()
		h.Set("Cache-Control", "public, max-age=0, must-revalidate")
		h.Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(body)
	case errors.Is(err, errPageNotFound):
		notFound(w)
	case r.Context().Err() != nil:
		// the client left; there is nobody to answer
	default:
		failRead(w, r, p.log, "payment status read failed", err)
	}
}

func buildPaymentStatus(ctx context.Context, q *sqlcgen.Queries, slug string) (*paymentStatusDTO, error) {
	s, err := q.GetPublicSessionBySlug(ctx, slug)
	if errors.Is(err, pgx.ErrNoRows) || err == nil && s.PublicationDeleted {
		return nil, errPageNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("reading session: %w", err)
	}
	if s.State == sqlcgen.QueueSessionStateInvalid || s.State == sqlcgen.QueueSessionStateCancelled {
		return nil, nil
	}
	roster, err := q.ListPaymentStatusRoster(ctx, s.ID)
	if err != nil {
		return nil, fmt.Errorf("listing roster: %w", err)
	}
	courts, err := q.ListPublicSessionCourts(ctx, s.ID)
	if err != nil {
		return nil, fmt.Errorf("listing courts: %w", err)
	}
	est, err := publicEstimate(ctx, q, s, len(courts), len(roster))
	if err != nil {
		return nil, err
	}
	amountDue := sessioncost.AmountDue(est)
	// #1013: a transferred slot's carried cash counts for its holder once; waivers are never cash.
	ledger, err := slotmoney.Load(ctx, q, s.ID)
	if err != nil {
		return nil, fmt.Errorf("reading the slot ledger: %w", err)
	}
	rows := []paymentStatusRow{}
	for _, e := range roster {
		var discount *payment.Discount
		if e.DiscountType.Valid && e.DiscountValue.Valid {
			discount = &payment.Discount{Type: string(e.DiscountType.PlayerDiscountType), Value: int64(e.DiscountValue.Int32)}
		}
		due := payment.AmountDueFor(amountDue, discount)
		pay := ledger.PaymentOf(e.ID, due)
		if e.IsFree && pay.Mark == nil {
			continue
		}
		viaTransfer := len(pay.Chain) > 0
		var received *int64
		var waived int64
		if pay.Mark != nil {
			// A legacy mark with no amount counts as paid in full at today's amount due (#479).
			v := pay.Received(due)
			received, waived = &v, pay.Mark.Waived
		}
		name := maskPublicName(e.NameSnapshot)
		if discount != nil {
			// #1215: the status alone, against the person's own amount due.
			rows = append(rows, paymentStatusRow{Name: name, Status: shareGroup(received, waived, viaTransfer, due)})
			continue
		}
		rows = append(rows, paymentStatusRow{Name: name, ReceivedMinor: received, WaivedMinor: &waived, ViaTransfer: &viaTransfer})
	}
	sort.SliceStable(rows, func(i, j int) bool { return collate.Compare(rows[i].Name, rows[j].Name) < 0 })
	return &paymentStatusDTO{AmountDue: amountDue, Rows: rows}, nil
}
