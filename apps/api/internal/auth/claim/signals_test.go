package claim_test

import (
	"maps"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"

	"github.com/jackc/pgx/v5"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/auth/claim"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/telemetry"
)

// The counters are process-wide: each test compares what moved across its own requests (no t.Parallel).

// claimDelta is how far the claim signals moved since before: reruns by cause, and conflicts answered.
func claimDelta(before telemetry.AuthSnapshot) (map[string]int64, int64) {
	after := telemetry.Auth().Snapshot()
	reruns := map[string]int64{}
	for k, v := range after.ClaimReruns {
		if n := v - before.ClaimReruns[k]; n != 0 {
			reruns[k] = n
		}
	}
	return reruns, after.ClaimConflictsAnswered - before.ClaimConflictsAnswered
}

func wantClaimDelta(t *testing.T, before telemetry.AuthSnapshot, reruns map[string]int64, answered int64) {
	t.Helper()
	gotReruns, gotAnswered := claimDelta(before)
	if !maps.Equal(gotReruns, reruns) || gotAnswered != answered {
		t.Fatalf("reruns %v answered %d, want %v and %d", gotReruns, gotAnswered, reruns, answered)
	}
}

// A claim that completes on its first pass moves neither signal.
func TestClaimSignalsFirstPassMovesNothing(t *testing.T) {
	e := newEnv(t)
	token, _ := e.recordLink(t, e.club(t, "Club"), recordOpts{phone: phoneA})
	before := telemetry.Auth().Snapshot()
	e.mustClaim(t, token, claimBody(nil))
	wantClaimDelta(t, before, map[string]int64{}, 0)
}

// A concurrent identical claim wins while this one is between its reads: one rerun (a field conflict), and the second pass signs in,
// so no conflict is answered.
func TestClaimSignalsRerunThatSucceeds(t *testing.T) {
	e := newEnv(t)
	token, _ := e.recordLink(t, e.club(t, "Club"), recordOpts{phone: phoneA})
	var fired atomic.Bool
	var winner *httptest.ResponseRecorder
	reset := claim.SetAfterLinkRead(func(at string) {
		if at == "link" && fired.CompareAndSwap(false, true) {
			winner = e.post(token, claimBody(nil))
		}
	})
	defer reset()
	before := telemetry.Auth().Snapshot()
	w := e.post(token, claimBody(nil))
	if winner == nil || winner.Code != http.StatusOK || w.Code != http.StatusOK {
		t.Fatalf("winner %v, this %d %s", winner, w.Code, w.Body.String())
	}
	wantClaimDelta(t, before, map[string]int64{telemetry.ClaimCauseFieldTaken: 1}, 0)
}

// The email belongs to another player already: the first pass's checks conflict and rerun, the second answers the conflict.
func TestClaimSignalsConflictAnsweredAfterTheRerun(t *testing.T) {
	e := newEnv(t)
	club := e.club(t, "Club")
	other, _ := e.recordLink(t, club, recordOpts{phone: "+639175550101"})
	e.mustClaim(t, other, claimBody(nil))
	token, _ := e.recordLink(t, club, recordOpts{phone: "+639175550102"})
	before := telemetry.Auth().Snapshot()
	wantErr(t, e.post(token, claimBody(nil)), http.StatusConflict, "conflict", fields1("email", msgEmailTaken))
	wantClaimDelta(t, before, map[string]int64{telemetry.ClaimCauseFieldTaken: 1}, 1)
}

// A different claimant takes the email between the link read and the transaction of the first pass: the transaction's own checks
// conflict (a field conflict), and the second pass's checks answer it.
func TestClaimSignalsDifferentClaimantBeforeTheTransaction(t *testing.T) {
	e := newEnv(t)
	club := e.club(t, "Club")
	other, _ := e.recordLink(t, club, recordOpts{phone: "+639175550101"})
	token, _ := e.recordLink(t, club, recordOpts{phone: "+639175550102"})
	var fired atomic.Bool
	reset := claim.SetAfterLinkRead(func(at string) {
		if at == "transaction" && fired.CompareAndSwap(false, true) {
			if w := e.post(other, claimBody(nil)); w.Code != http.StatusOK {
				t.Errorf("the other claim: %d %s", w.Code, w.Body.String())
			}
		}
	})
	defer reset()
	before := telemetry.Auth().Snapshot()
	wantErr(t, e.post(token, claimBody(nil)), http.StatusConflict, "conflict", fields1("email", msgEmailTaken))
	wantClaimDelta(t, before, map[string]int64{telemetry.ClaimCauseFieldTaken: 1}, 1)
}

// A different claimant's contact with the same email is written but not committed while the first pass runs its transaction: the
// insert waits on the unique key and fails with a unique violation once it commits. The rerun's cause is the SQLSTATE (never the
// constraint), and the second pass answers the conflict.
func TestClaimSignalsRerunCauseIsTheSQLSTATE(t *testing.T) {
	e := newEnv(t)
	token, _ := e.recordLink(t, e.club(t, "Club"), recordOpts{phone: phoneA})
	before := telemetry.Auth().Snapshot()
	w := e.holdThen(t, `WITH p AS (INSERT INTO players (id, full_name, updated_at) VALUES ('00000000-0000-4000-8000-0000000000ab', 'Other', now()) RETURNING id)
		INSERT INTO player_private_contacts (player_id, phone_e164, email, updated_at) SELECT id, '+639175550199', 'ana@example.com', now() FROM p`,
		func(pgx.Tx) {},
		func() *httptest.ResponseRecorder { return e.post(token, claimBody(nil)) })
	wantErr(t, w, http.StatusConflict, "conflict", fields1("email", msgEmailTaken))
	wantClaimDelta(t, before, map[string]int64{"23505": 1}, 1)
}

// A different claimant holds the email at the first pass's checks, lets it go, and takes it again between the second pass's checks and
// its transaction: the conflict is answered by the transaction's own re-check, after the rerun.
func TestClaimSignalsConflictAnsweredByTheSecondTransaction(t *testing.T) {
	e := newEnv(t)
	token, _ := e.recordLink(t, e.club(t, "Club"), recordOpts{phone: phoneA})
	const otherID = "00000000-0000-4000-8000-0000000000ac"
	take := func() {
		e.exec(t, `INSERT INTO players (id, full_name, updated_at) VALUES ($1, 'Other', now())`, otherID)
		e.exec(t, `INSERT INTO player_private_contacts (player_id, phone_e164, email, updated_at) VALUES ($1, '+639175550198', 'ana@example.com', now())`, otherID)
	}
	release := func() {
		e.exec(t, `DELETE FROM player_private_contacts WHERE player_id = $1`, otherID)
		e.exec(t, `DELETE FROM players WHERE id = $1`, otherID)
	}
	var links, txs atomic.Int32
	reset := claim.SetAfterLinkRead(func(at string) {
		switch {
		case at == "link" && links.Add(1) == 1:
			take()
		case at == "link":
			release()
		case at == "transaction" && txs.Add(1) == 1:
			take()
		}
	})
	defer reset()
	before := telemetry.Auth().Snapshot()
	wantErr(t, e.post(token, claimBody(nil)), http.StatusConflict, "conflict", fields1("email", msgEmailTaken))
	if links.Load() != 2 || txs.Load() != 1 {
		t.Fatalf("passes: %d link reads, %d transactions", links.Load(), txs.Load())
	}
	wantClaimDelta(t, before, map[string]int64{telemetry.ClaimCauseFieldTaken: 1}, 1)
}
