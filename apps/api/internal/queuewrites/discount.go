package queuewrites

import (
	"encoding/json"
	"errors"
	"math"
	"net/http"
	"strconv"

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/db/sqlcgen"
	httpapi "github.com/jose-codegourmet/rotra-v2/apps/api/internal/http"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/rules/club"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/rules/payment"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/rules/sessioncost"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writes"
)

// POST /api/sessions/{sessionId}/payments/discount (Q-MONEY › Discount, #1215, D-2026-12-15-03): a port of setPlayerDiscount in
// packages/db/src/queue/financials.ts and of playerDiscountSchema in packages/schema/src/player-discount.ts. One roster entry's discount
// for this session, keyed by club player; null (or 0%) removes it. No payment mark is read or written.

// The messages of playerDiscountSchema.
const (
	discountTypeError    = "Choose Amount or Percent."
	discountValueError   = "Enter the discount."
	discountPercentError = "Enter a whole number from 1 to 100."
	discountNoFeeError   = "No fee for this session, so there is nothing to discount."
)

func discountFixedError(fee int64) string {
	return "Enter whole pesos, more than 0 and up to " + club.FormatPeso(fee) + "."
}

// zodTypeName is the name zod's English messages give the type of a JSON value (util.parsedType): a missing field is undefined.
func zodTypeName(v any, present bool) string {
	switch v.(type) {
	case nil:
		if !present {
			return "undefined"
		}
		return "null"
	case string:
		return "string"
	case bool:
		return "boolean"
	case []any:
		return "array"
	case json.Number:
		return "number"
	}
	return "object"
}

// jsNumber is a JSON number as the double JavaScript reads it (±Inf beyond its range); ok is false for anything else.
func jsNumber(v any) (float64, bool) {
	n, isNumber := v.(json.Number)
	if !isNumber {
		return 0, false
	}
	f, err := strconv.ParseFloat(string(n), 64)
	if err != nil && !errors.Is(err, strconv.ErrRange) {
		return 0, false
	}
	return f, true
}

// parsePlayerDiscount is playerDiscountSchema(fee).safeParse(raw): the discount (nil to remove it), or the first issue's message.
func parsePlayerDiscount(raw any, present bool, fee *int64) (*payment.Discount, string) {
	if raw == nil && present {
		return nil, ""
	}
	obj, isObject := raw.(map[string]any)
	if !isObject {
		return nil, "Invalid input: expected object, received " + zodTypeName(raw, present)
	}
	kind, _ := obj["type"].(string)
	if kind != "fixed" && kind != "percent" {
		return nil, discountTypeError
	}
	value, isNumber := jsNumber(obj["value"])
	if !isNumber || math.IsInf(value, 0) {
		return nil, discountValueError
	}
	if kind == "percent" {
		if value != math.Trunc(value) || value < 0 || value > 100 {
			return nil, discountPercentError
		}
		if value == 0 {
			return nil, ""
		}
	}
	if fee == nil || *fee == 0 {
		return nil, discountNoFeeError
	}
	if kind == "fixed" && (value != math.Trunc(value) || math.Abs(value) > 1<<53-1 || value <= 0 || math.Mod(value, 100) != 0 || value > float64(*fee)) {
		return nil, discountFixedError(*fee)
	}
	return &payment.Discount{Type: kind, Value: int64(value)}, ""
}

// entryDiscount is entryDiscount: a roster entry's discount, or nil.
func entryDiscount(t sqlcgen.NullPlayerDiscountType, v pgtype.Int4) *payment.Discount {
	if !t.Valid || !v.Valid {
		return nil
	}
	return &payment.Discount{Type: string(t.PlayerDiscountType), Value: int64(v.Int32)}
}

// setPlayerDiscount is POST .../payments/discount, setPlayerDiscount: checked against the current fee. Amounts received stay, and status,
// balance and totals follow the new amount due. Refused for a slot paid through a slot transfer or refunded (the guard of Plays free). A
// free entry keeps its discount with no effect. Setting the current value is a no-op.
func (s *server) setPlayerDiscount(r *http.Request, clubID pgtype.UUID) (writes.Result, error) {
	body, err := writes.ReadBody(r)
	if err != nil {
		return writes.Result{}, err
	}
	operation, player := body.Text("operationId"), body.Text("clubPlayerId")
	if !hyphenatedUUID.MatchString(operation) {
		return writes.Result{}, writes.Fail(httpapi.ErrInvalid, nil)
	}
	if !hyphenatedUUID.MatchString(player) {
		return writes.Result{}, writes.Fail(httpapi.ErrNotFound, nil)
	}
	raw, present := body["discount"]
	playerID, _ := writes.ParseUUID(player)
	type result struct {
		Discount *payment.Discount `json:"discount"`
	}
	out, err := s.inSession(r.Context(), clubID, r.PathValue("sessionId"), func(t *txn) (any, error) {
		if err := t.paymentOpen(); err != nil {
			return nil, err
		}
		entry, err := t.entryOf(playerID)
		if err != nil {
			return nil, err
		}
		if offRoster(entry) {
			return nil, writes.Fail(httpapi.ErrInvalid, map[string]string{"player": "Player not in this session."})
		}
		est, err := t.costFor()
		if err != nil {
			return nil, err
		}
		discount, refused := parsePlayerDiscount(raw, present, sessioncost.AmountDue(est))
		if refused != "" {
			return nil, writes.Fail(httpapi.ErrInvalid, map[string]string{"discount": refused})
		}
		saved := entryDiscount(entry.DiscountType, entry.DiscountValue)
		if (saved == nil) == (discount == nil) && (saved == nil || *saved == *discount) {
			return result{discount}, nil
		}
		if locked, err := t.paymentLockError(entry); err != nil {
			return nil, err
		} else if locked != "" {
			return nil, writes.Fail(httpapi.ErrConflict, map[string]string{"payment": payment.DiscountLockedError})
		}
		params := sqlcgen.SetSessionPlayerDiscountParams{Now: t.stamp(), ID: entry.ID}
		if discount != nil {
			params.DiscountType = sqlcgen.NullPlayerDiscountType{PlayerDiscountType: sqlcgen.PlayerDiscountType(discount.Type), Valid: true}
			params.DiscountValue = pgtype.Int4{Int32: int32(discount.Value), Valid: true}
		}
		if err := t.q.SetSessionPlayerDiscount(t.ctx, params); err != nil {
			return nil, err
		}
		return result{discount}, nil
	})
	return writes.Result{Body: out}, err
}
