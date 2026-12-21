package queuewrites_test

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"slices"
	"sort"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/auth/claim"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/auth/session"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/auth/store"
	httpapi "github.com/jose-codegourmet/rotra-v2/apps/api/internal/http"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/player/identity"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// A claim racing a placement at another club (D-2026-11-29-02; docs/database_design/product/transactions.md §3, "Known gap, and
// not a race"). These tests RECORD what the code does; they assert only setup invariants and that nothing answers a server
// error, a 40P01 or a deadlock. The answers and the holds left are written with t.Log.
//
// The scenario is pdScenario's with Ann unclaimed at Smash (club A): Smash's record of her points to Eve's shared entry E (umEve) and
// has no account, so once Smash puts S3 match 2 On court her hold is keyed on E (shared_entry_id = E, player_id NULL). Lapsed Club
// (club B) has Ann in its S8 match. Ann claims E, and Lapsed Club places its match. Who Lapsed Club's record of Ann is depends on the
// variant:
//
//   - real claim, by phone: the claim runs through POST /api/claim/{token} (auth/claim, writer.record) on a claim link of Smash's
//     record. That path creates Ann's account P inside the claim transaction, so no other club can list P by account before it commits.
//     Lapsed Club's record is a club-only record (no account, no shared entry) whose private phone is Ann's: the claim links it to P in
//     identity.LinkClubRecordsByPhone. Until then Lapsed Club's committed view is a record of nobody else.
//   - real claim, by shared entry: the same claim; Lapsed Club's record points to E, and the claim joins it to P in ClaimSharedEntry.
//   - stand-in claim, by account: P is committed beforehand and Lapsed Club already lists P by account. The claim is a test
//     transaction calling identity.ClaimSharedEntry(P, E's email), which is exactly what registration's joinRecords
//     (auth/register/register.go) runs in its own transaction after the account committed (and what umClaim does). It stands in for the
//     claim because the real auth/claim path cannot produce this state: there the account and the claim commit together.

const (
	cpOtherClub = "c9000000-0000-4000-8000-000000000003"
	cpBlockerCP = "c6000000-0000-4000-8000-000000000990" // Other Club's record with Ann's phone: the claim locks it in LinkClubRecordsByPhone
	cpLinkID    = "c5000000-0000-4000-8000-000000000990"
	cpPhone     = "+639990005501"
	cpToken     = "claim-race-token-ann-at-smash-000000000000001"
	cpRounds    = 25
	cpWait      = 3 * time.Second  // an answer later than this counts as "waiting"
	cpTimeout   = 20 * time.Second // nothing may take longer
)

// cpBuild mounts the Queue writes and the claim routes on one mux, as main wires them.
func cpBuild(pool *pgxpool.Pool, svc *session.Service, st *store.Store, log *slog.Logger, now func() time.Time) func(*http.ServeMux) {
	queue := build(pool, svc.Authenticator(), log, now)
	claims, err := claim.Register(claim.Deps{Pool: pool, Service: svc, Store: st, ReadLimiter: httpapi.NewRateLimiter(1_000_000, nil), Clock: now, Logger: log})
	if err != nil {
		panic(err)
	}
	return func(mux *http.ServeMux) {
		queue(mux)
		claims(mux)
	}
}

func cpEnv(t *testing.T, stmts []string) (*writetest.Env, string) {
	t.Helper()
	e := writetest.NewEnvFull(t, clock, cpBuild)
	e.Clubs = true
	seed := writetest.ReadSeed(t, "testdata", "queue.seed.sql")
	e.Reseed(t, seed, stmts)
	return e, seed
}

func cpInput(club, record string) string {
	return `INSERT INTO club_player_private_inputs (club_player_id, club_id, phone_e164, email, captured_at, state, updated_at) VALUES
	 ('` + record + `', '` + club + `', '` + cpPhone + `', NULL, TIMESTAMPTZ '2026-11-01 00:00:00+00', 'pending', TIMESTAMPTZ '2026-11-01 00:00:00+00')`
}

func cpDigestHex() string {
	d := sha256.Sum256([]byte(cpToken))
	return hex.EncodeToString(d[:])
}

// cpBase: Ann is E at Smash (no account); Lapsed Club's Ben is club-only (nobody Smash knows), so Ann alone decides.
func cpBase(t *testing.T) []string {
	return slices.Concat(pdScenario(t, false), umBenClubOnly, umUnclaim(umEve, []string{umAnnSmashCP}, []string{pdAnnS3}))
}

// cpRecordClaim is what the real claim needs: Smash's record of Ann has her phone and a claim link; Other Club has an older record
// with the same phone (the claim links records by phone oldest first, and a test can hold the claim there).
func cpRecordClaim() []string {
	return []string{
		cpInput(pdSmashClub, umAnnSmashCP),
		`INSERT INTO club_player_claim_links (id, club_id, club_player_id, token_digest, state, issued_at, expires_at, updated_at) VALUES
		 ('` + cpLinkID + `', '` + pdSmashClub + `', '` + umAnnSmashCP + `', decode('` + cpDigestHex() + `', 'hex'), 'active', TIMESTAMPTZ '2026-11-19 03:00:00+00', TIMESTAMPTZ '2026-11-26 00:00:00+00', TIMESTAMPTZ '2026-11-19 03:00:00+00')`,
		`INSERT INTO club_players (id, club_id, player_id, display_name, shared_entry_id, added_at, revision, created_at, updated_at) VALUES
		 ('` + cpBlockerCP + `', '` + cpOtherClub + `', NULL, 'Ann at Other', NULL, TIMESTAMPTZ '2026-09-15 00:00:00+00', 1, TIMESTAMPTZ '2026-09-15 00:00:00+00', TIMESTAMPTZ '2026-09-15 00:00:00+00')`,
		cpInput(cpOtherClub, cpBlockerCP),
	}
}

type cpVariant struct {
	name  string
	real  bool // the claim is POST /api/claim/{token}; else the stand-in (identity.ClaimSharedEntry on a committed account)
	stmts func(t *testing.T) []string
}

var cpVariants = []cpVariant{
	{"real claim, Lapsed Club knows Ann by her phone", true, func(t *testing.T) []string {
		return slices.Concat(cpBase(t), cpRecordClaim(), []string{
			`UPDATE club_players SET player_id = NULL, shared_entry_id = NULL WHERE id = '` + pdAnnSaved + `'`,
			`UPDATE session_players SET player_id_at_entry = NULL WHERE id = '` + pdAnnLapsed + `'`,
			cpInput(pdLapsedClb, pdAnnSaved),
		})
	}},
	{"real claim, Lapsed Club knows Ann by her shared entry", true, func(t *testing.T) []string {
		return slices.Concat(cpBase(t), cpRecordClaim(), umUnclaim(umEve, []string{pdAnnSaved}, []string{pdAnnLapsed}))
	}},
	{"stand-in claim, Lapsed Club knows Ann's committed account", false, func(t *testing.T) []string {
		return slices.Concat(cpBase(t), []string{
			`INSERT INTO players (id, full_name, nickname, profile_visibility, profile_state, hide_phone_from_clubs, revision, created_at, updated_at) VALUES
			 ('` + umAccount + `', 'Ann Open', NULL, 'public', 'claimed', false, 1, TIMESTAMPTZ '2026-11-19 03:00:00+00', TIMESTAMPTZ '2026-11-19 03:00:00+00')`,
			`UPDATE club_players SET player_id = '` + umAccount + `', shared_entry_id = NULL WHERE id = '` + pdAnnSaved + `'`,
			`UPDATE session_players SET player_id_at_entry = '` + umAccount + `' WHERE id = '` + pdAnnLapsed + `'`,
		})
	}},
}

var cpSeq atomic.Int64

// cpClaimRequest is Ann's POST of the claim form, with a registering email of its own (sign-in identities outlive a reseed).
func cpClaimRequest() writetest.Request {
	n := cpSeq.Add(1)
	body, _ := json.Marshal(map[string]any{
		"email": fmt.Sprintf("ann.claim.%d@example.test", n), "password": "correct horse battery staple", "phone": "",
		"fullName": "Ann Open", "nickname": "", "playingStyle": "", "experienceYears": nil, "experienceMonths": nil,
		"socialLinks": map[string]string{"facebook": "", "instagram": "", "youtube": "", "linkedin": ""},
	})
	return writetest.Request{
		Method: "POST", Path: "/api/claim/" + cpToken, App: "player", Body: string(body),
		Headers: map[string]string{"X-Real-IP": fmt.Sprintf("198.51.100.%d", n%250+1)},
	}
}

func cpOp() int { return 70000 + int(cpSeq.Add(1)) }

func cpSmashPlace(t *testing.T, e *writetest.Env) writetest.Request {
	return pdPlace(e, t, smash, aqS3, aqMatch2, aqCourt3, cpOp())
}

func cpLapsedPlace(t *testing.T, e *writetest.Env) writetest.Request {
	return pdPlace(e, t, aqLapsedSubject, aqS8, aqLapsedMatch, aqCourt8, cpOp())
}

// cpStandInOpen begins the stand-in claim and runs identity.ClaimSharedEntry(P, E's email) in it, leaving it open. It answers the
// transaction, its backend pid and how many club records joined.
func cpStandInOpen(ctx context.Context, pool *pgxpool.Pool) (pgx.Tx, int, int, error) {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return nil, 0, 0, err
	}
	var pid int
	if err := tx.QueryRow(ctx, `SELECT pg_backend_pid()`).Scan(&pid); err != nil {
		_ = tx.Rollback(ctx)
		return nil, 0, 0, err
	}
	linked, err := identity.ClaimSharedEntry(ctx, tx, uuid.MustParse(umAccount), []string{umEveEmail}, clock)
	if err != nil {
		_ = tx.Rollback(ctx)
		return nil, 0, 0, err
	}
	return tx, pid, len(linked), nil
}

// cpResult is how a claim ended: an HTTP answer (real claim) or the stand-in's commit.
type cpResult struct {
	w      *httptest.ResponseRecorder
	linked int
	err    error
}

func (r cpResult) String() string {
	switch {
	case r.w != nil && r.w.Code == http.StatusOK:
		return "claim 200"
	case r.w != nil:
		return fmt.Sprintf("claim %d %s", r.w.Code, strings.TrimSpace(r.w.Body.String()))
	case r.err != nil:
		return "claim failed: " + r.err.Error()
	}
	return "claim committed"
}

// cpClaimFunc is the claim to run off the test goroutine (it touches no t): the real POST (req built beforehand) or the stand-in.
func cpClaimFunc(e *writetest.Env, v cpVariant, req writetest.Request) func() cpResult {
	if v.real {
		return func() cpResult { return cpResult{w: e.Do(req)} }
	}
	return func() cpResult {
		tx, _, n, err := cpStandInOpen(e.Ctx, e.Pool)
		if err != nil {
			return cpResult{err: err}
		}
		if err := tx.Commit(e.Ctx); err != nil {
			return cpResult{err: err}
		}
		return cpResult{linked: n}
	}
}

// cpPlaceDesc is Lapsed Club's placement answer: placed, refused as playingElsewhere, or anything else as is.
func cpPlaceDesc(w *httptest.ResponseRecorder) string {
	if w.Code == http.StatusOK {
		return "B placed 200"
	}
	var body struct {
		Error struct {
			Code   string         `json:"code"`
			Fields map[string]any `json:"fields"`
		} `json:"error"`
	}
	if json.Unmarshal(w.Body.Bytes(), &body) == nil && body.Error.Code != "" {
		keys := []string{}
		for k := range body.Error.Fields {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		if slices.Contains(keys, "playingElsewhere") {
			return fmt.Sprintf("B refused %d playingElsewhere", w.Code)
		}
		return fmt.Sprintf("B refused %d %s %v", w.Code, body.Error.Code, keys)
	}
	return fmt.Sprintf("B %d %s", w.Code, strings.TrimSpace(w.Body.String()))
}

// cpServerProblem is a 500, a 40P01 or a deadlock in an answer, else "".
func cpServerProblem(what string, w *httptest.ResponseRecorder) string {
	body := w.Body.String()
	if w.Code >= 500 || strings.Contains(body, "40P01") || strings.Contains(strings.ToLower(body), "deadlock") {
		return fmt.Sprintf("%s answered %d %s", what, w.Code, body)
	}
	return ""
}

func cpClaimProblem(r cpResult) string {
	if r.w != nil {
		return cpServerProblem("the claim", r.w)
	}
	var pg *pgconn.PgError
	if r.err != nil && (errors.As(r.err, &pg) && pg.Code == "40P01" || strings.Contains(strings.ToLower(r.err.Error()), "deadlock")) {
		return "the stand-in claim: " + r.err.Error()
	}
	return ""
}

// cpLabels names the ids the logs show; P is whoever claimed E (or the stand-in's account).
func cpLabels(t *testing.T, e *writetest.Env) map[string]string {
	t.Helper()
	labels := map[string]string{
		pdAnnS3: "Ann@Smash", pdBenS3: "Ben@Smash", pdAnnLapsed: "Ann@Lapsed", umBenLapsed: "Ben@Lapsed",
		pdSmashClub: "Smash", pdLapsedClb: "Lapsed", aqMatch2: "S3 match 2", aqLapsedMatch: "S8 match",
		umAccount: "P", umEve: "E", osBen: "Ben's account", "": "NULL",
	}
	var p string
	if err := e.Pool.QueryRow(e.Ctx, `SELECT COALESCE(claimed_player_id::text, '') FROM shared_player_entries WHERE id = $1`, umEve).Scan(&p); err != nil {
		t.Fatal(err)
	}
	if p != "" {
		labels[p] = "P"
	}
	return labels
}

func cpLabel(labels map[string]string, id string) string {
	if l, ok := labels[id]; ok {
		return l
	}
	return id
}

type cpHold struct{ who, club, match, player, entry string }

// cpHolds is every row of active_player_holds, labeled.
func cpHolds(t *testing.T, e *writetest.Env) []cpHold {
	t.Helper()
	labels := cpLabels(t, e)
	rows, err := e.Pool.Query(e.Ctx, `SELECT session_player_id::text, club_id::text, match_id::text, COALESCE(player_id::text, ''), COALESCE(shared_entry_id::text, '')
	  FROM active_player_holds ORDER BY club_id, match_id, session_player_id`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var out []cpHold
	for rows.Next() {
		var h cpHold
		if err := rows.Scan(&h.who, &h.club, &h.match, &h.player, &h.entry); err != nil {
			t.Fatal(err)
		}
		out = append(out, cpHold{cpLabel(labels, h.who), cpLabel(labels, h.club), cpLabel(labels, h.match), cpLabel(labels, h.player), cpLabel(labels, h.entry)})
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	return out
}

func (h cpHold) String() string {
	return fmt.Sprintf("%s club=%s match=%s player_id=%s shared_entry_id=%s", h.who, h.club, h.match, h.player, h.entry)
}

// cpAnnHolds is the holds of Ann's two roster entries, as the outcome's key: who holds her and by which keys.
func cpAnnHolds(holds []cpHold) string {
	parts := []string{}
	for _, h := range holds {
		if h.who == "Ann@Smash" || h.who == "Ann@Lapsed" {
			parts = append(parts, fmt.Sprintf("%s(player_id=%s, shared_entry_id=%s)", h.club, h.player, h.entry))
		}
	}
	switch len(parts) {
	case 0:
		return "Ann held nowhere"
	case 2:
		return "BOTH clubs hold Ann: " + strings.Join(parts, " + ")
	}
	return "Ann held once: " + parts[0]
}

// cpOutcome is one run's signature (the claim's answer, Lapsed Club's answer, Ann's holds) and the lines to log.
func cpOutcome(t *testing.T, e *writetest.Env, c cpResult, b *httptest.ResponseRecorder) (string, []string) {
	t.Helper()
	holds := cpHolds(t, e)
	sig := fmt.Sprintf("%s | %s | %s", c, cpPlaceDesc(b), cpAnnHolds(holds))
	labels := cpLabels(t, e)
	var player, entry string
	if err := e.Pool.QueryRow(e.Ctx, `SELECT COALESCE(player_id::text, ''), COALESCE(shared_entry_id::text, '') FROM club_players WHERE id = $1`, pdAnnSaved).Scan(&player, &entry); err != nil {
		t.Fatal(err)
	}
	lines := []string{
		"claim: " + c.String(),
		fmt.Sprintf("Lapsed Club's placement: %s (%d %s)", cpPlaceDesc(b), b.Code, strings.TrimSpace(b.Body.String())),
		fmt.Sprintf("Lapsed Club's record of Ann now: player_id=%s shared_entry_id=%s", cpLabel(labels, player), cpLabel(labels, entry)),
	}
	for _, h := range holds {
		lines = append(lines, "hold: "+h.String())
	}
	return sig, lines
}

func cpLog(t *testing.T, what, sig string, lines []string) {
	t.Helper()
	t.Logf("%s\n  outcome: %s\n  %s", what, sig, strings.Join(lines, "\n  "))
}

// cpReady reseeds and puts Smash's match 2 On court: Ann's hold there is keyed on E alone (a setup invariant).
func cpReady(t *testing.T, e *writetest.Env, seed string, stmts []string) {
	t.Helper()
	e.Reseed(t, seed, stmts)
	if w := e.Do(cpSmashPlace(t, e)); w.Code != http.StatusOK {
		t.Fatalf("Smash's place of match 2: %d %s", w.Code, w.Body.String())
	}
	if n := count(t, e, `SELECT count(*)::int FROM active_player_holds WHERE session_player_id = $1 AND player_id IS NULL AND shared_entry_id = $2`, pdAnnS3, umEve); n != 1 {
		t.Fatalf("Smash's hold of Ann is not keyed on E alone (%d rows)", n)
	}
}

func cpAwait[T any](t *testing.T, ch <-chan T, what string) T {
	t.Helper()
	select {
	case v := <-ch:
		return v
	case <-time.After(cpTimeout):
		t.Fatalf("%s never answered", what)
		var zero T
		return zero
	}
}

// cpWaiters is the backends other than skip that wait on pid's locks.
func cpWaiters(t *testing.T, e *writetest.Env, pid int) []int {
	t.Helper()
	rows, err := e.Pool.Query(e.Ctx, `SELECT pid FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid)) ORDER BY pid`, pid)
	if err != nil {
		t.Fatal(err)
	}
	pids, err := pgx.CollectRows(rows, pgx.RowTo[int])
	if err != nil {
		t.Fatal(err)
	}
	return pids
}

// cpPlaceWhileOpen sends Lapsed Club's placement while the claim (backend claimPid) is open. It answers the placement's answer
// channel and logs whether it answered at once or waited on the claim.
func cpPlaceWhileOpen(t *testing.T, e *writetest.Env, claimPid int) <-chan *httptest.ResponseRecorder {
	t.Helper()
	req := cpLapsedPlace(t, e)
	done := make(chan *httptest.ResponseRecorder, 1)
	go func() { done <- e.Do(req) }()
	select {
	case w := <-done:
		t.Logf("Lapsed Club's placement answered while the claim was open (%d)", w.Code)
		done <- w
	case <-time.After(cpWait):
		t.Logf("Lapsed Club's placement had not answered after %v; backends waiting on the claim (pid %d): %v", cpWait, claimPid, cpWaiters(t, e, claimPid))
	}
	return done
}

// O2: the claim has written the claimant and is not committed; Lapsed Club places Ann's match; then the claim commits.
func TestClaimHeldOpenWhileAnotherClubPlaces(t *testing.T) {
	for _, v := range cpVariants {
		t.Run(v.name, func(t *testing.T) {
			stmts := v.stmts(t)
			e, seed := cpEnv(t, stmts)
			cpReady(t, e, seed, stmts)
			var claimRes cpResult
			var b *httptest.ResponseRecorder
			if v.real {
				claimRes, b = cpRealClaimHeldOpen(t, e)
			} else {
				tx, pid, n, err := cpStandInOpen(e.Ctx, e.Pool)
				if err != nil {
					t.Fatalf("the stand-in claim: %v", err)
				}
				defer func() { _ = tx.Rollback(e.Ctx) }()
				if n != 1 {
					t.Fatalf("the stand-in claim joined %d club records, want 1 (Smash's)", n)
				}
				done := cpPlaceWhileOpen(t, e, pid)
				select {
				case b = <-done:
				default:
				}
				err = tx.Commit(e.Ctx)
				claimRes = cpResult{linked: n, err: err}
				if b == nil {
					b = cpAwait(t, done, "Lapsed Club's placement")
				}
			}
			if p := cpServerProblem("Lapsed Club's placement", b); p != "" {
				t.Fatal(p)
			}
			if p := cpClaimProblem(claimRes); p != "" {
				t.Fatal(p)
			}
			sig, lines := cpOutcome(t, e, claimRes, b)
			cpLog(t, "claim held open, Lapsed Club places, claim commits", sig, lines)
		})
	}
}

// cpRealClaimHeldOpen runs the real claim and holds it in LinkClubRecordsByPhone (after ClaimSharedEntry wrote E's claim and joined
// Smash's record) with a test transaction locking Other Club's record; Lapsed Club places; then the lock is released.
func cpRealClaimHeldOpen(t *testing.T, e *writetest.Env) (cpResult, *httptest.ResponseRecorder) {
	t.Helper()
	blk, err := e.Pool.Begin(e.Ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = blk.Rollback(e.Ctx) }()
	if _, err := blk.Exec(e.Ctx, `SELECT 1 FROM club_players WHERE id = $1 FOR UPDATE`, cpBlockerCP); err != nil {
		t.Fatal(err)
	}
	var blkPid int
	if err := blk.QueryRow(e.Ctx, `SELECT pg_backend_pid()`).Scan(&blkPid); err != nil {
		t.Fatal(err)
	}
	req := cpClaimRequest()
	claimDone := make(chan *httptest.ResponseRecorder, 1)
	go func() { claimDone <- e.Do(req) }()
	var claimPid int
	waitFor(t, e, func() bool {
		select {
		case w := <-claimDone:
			t.Fatalf("the claim answered before it reached Other Club's record: %d %s", w.Code, w.Body.String())
		default:
		}
		if pids := cpWaiters(t, e, blkPid); len(pids) == 1 {
			claimPid = pids[0]
			return true
		}
		return false
	})
	// Setup invariants: the waiting claim has written E's claim (shared_player_entries) and the club records; none of it is committed.
	for _, rel := range []string{"shared_player_entries", "club_players", "players"} {
		if n := count(t, e, `SELECT count(*)::int FROM pg_locks WHERE pid = $1 AND locktype = 'relation' AND relation = $2::regclass AND mode = 'RowExclusiveLock'`, claimPid, rel); n != 1 {
			t.Fatalf("the waiting claim (pid %d) has not written %s", claimPid, rel)
		}
	}
	if n := count(t, e, `SELECT count(*)::int FROM shared_player_entries WHERE id = $1 AND claimed_player_id IS NULL`, umEve); n != 1 {
		t.Fatal("E's claim is visible before the claim committed")
	}
	var query string
	if err := e.Pool.QueryRow(e.Ctx, `SELECT query FROM pg_stat_activity WHERE pid = $1`, claimPid).Scan(&query); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(query, "ListUnclaimedRecordsByPhone") && !strings.Contains(query, "pi.phone_e164") {
		t.Logf("the claim waits in: %.120s", query)
	}
	t.Logf("the claim (pid %d) wrote E's claim and waits in LinkClubRecordsByPhone on Other Club's record (pid %d)", claimPid, blkPid)
	done := cpPlaceWhileOpen(t, e, claimPid)
	var b *httptest.ResponseRecorder
	select {
	case b = <-done:
	default:
	}
	if err := blk.Rollback(e.Ctx); err != nil {
		t.Fatal(err)
	}
	c := cpResult{w: cpAwait(t, claimDone, "the claim")}
	if b == nil {
		b = cpAwait(t, done, "Lapsed Club's placement")
	}
	return c, b
}

// cpSerial runs one serial order on a fresh state: Lapsed Club places then the claim commits (placeFirst), or the reverse.
func cpSerial(t *testing.T, e *writetest.Env, seed string, stmts []string, v cpVariant, placeFirst bool) (string, []string) {
	t.Helper()
	cpReady(t, e, seed, stmts)
	runClaim := func() cpResult {
		r := cpClaimFunc(e, v, cpClaimRequest())()
		if p := cpClaimProblem(r); p != "" {
			t.Fatal(p)
		}
		if r.err != nil {
			t.Fatalf("the stand-in claim: %v", r.err)
		}
		return r
	}
	var c cpResult
	var b *httptest.ResponseRecorder
	if placeFirst {
		b = e.Do(cpLapsedPlace(t, e))
		c = runClaim()
	} else {
		c = runClaim()
		b = e.Do(cpLapsedPlace(t, e))
	}
	if p := cpServerProblem("Lapsed Club's placement", b); p != "" {
		t.Fatal(p)
	}
	return cpOutcome(t, e, c, b)
}

var cpOrders = []struct {
	name       string
	placeFirst bool
}{{"Lapsed Club places, then the claim", true}, {"the claim, then Lapsed Club places", false}}

// O3 (and the other serial order, for O5): nothing concurrent.
func TestClaimAndPlacementInSerialOrder(t *testing.T) {
	for _, v := range cpVariants {
		t.Run(v.name, func(t *testing.T) {
			stmts := v.stmts(t)
			e, seed := cpEnv(t, stmts)
			for _, o := range cpOrders {
				sig, lines := cpSerial(t, e, seed, stmts, v, o.placeFirst)
				cpLog(t, o.name, sig, lines)
			}
		})
	}
}

// O4: the claim and Lapsed Club's placement released at the same instant, cpRounds times on a fresh state each. It fails on a 500, a
// 40P01 or a deadlock, and logs the count of each outcome and whether a serial order gives it. "same instant" releases both together;
// the faster request tends to win every round (the stand-in claim is one short transaction, the real claim hashes a password first), so
// "staggered" also delays the faster one by a growing offset per round (0 to 24 steps) to sweep the interleavings in between.
func TestRaceClaimAndPlacement(t *testing.T) {
	for _, v := range cpVariants {
		for _, mode := range []string{"same instant", "staggered"} {
			t.Run(v.name+", "+mode, func(t *testing.T) { cpRace(t, v, mode == "staggered") })
		}
	}
}

func cpRace(t *testing.T, v cpVariant, staggered bool) {
	stmts := v.stmts(t)
	e, seed := cpEnv(t, stmts)
	serial := map[string][]string{}
	for _, o := range cpOrders {
		sig, _ := cpSerial(t, e, seed, stmts, v, o.placeFirst)
		serial[sig] = append(serial[sig], o.name)
	}
	// The stand-in claim is the faster request, the real claim the slower one.
	step, delayClaim := time.Millisecond, true
	if v.real {
		step, delayClaim = 2*time.Millisecond, false
	}
	outcomes := map[string]int{}
	for i := range cpRounds {
		cpReady(t, e, seed, stmts)
		runClaim := cpClaimFunc(e, v, cpClaimRequest())
		place := cpLapsedPlace(t, e)
		var claimDelay, placeDelay time.Duration
		if staggered && delayClaim {
			claimDelay = time.Duration(i) * step
		} else if staggered {
			placeDelay = time.Duration(i) * step
		}
		start := make(chan struct{})
		claimDone := make(chan cpResult, 1)
		placeDone := make(chan *httptest.ResponseRecorder, 1)
		go func() { <-start; time.Sleep(claimDelay); claimDone <- runClaim() }()
		go func() { <-start; time.Sleep(placeDelay); placeDone <- e.Do(place) }()
		close(start)
		c := cpAwait(t, claimDone, fmt.Sprintf("round %d: the claim", i))
		b := cpAwait(t, placeDone, fmt.Sprintf("round %d: Lapsed Club's placement", i))
		failed := false
		for _, p := range []string{cpClaimProblem(c), cpServerProblem("Lapsed Club's placement", b)} {
			if p != "" {
				t.Errorf("round %d: %s", i, p)
				failed = true
			}
		}
		if c.err != nil && !failed {
			t.Errorf("round %d: the stand-in claim: %v", i, c.err)
		}
		sig, lines := cpOutcome(t, e, c, b)
		if outcomes[sig] == 0 {
			cpLog(t, fmt.Sprintf("round %d (claim +%v, placement +%v), first of its outcome", i, claimDelay, placeDelay), sig, lines)
		}
		outcomes[sig]++
	}
	sigs := make([]string, 0, len(outcomes))
	for s := range outcomes {
		sigs = append(sigs, s)
	}
	sort.Strings(sigs)
	report := []string{}
	for _, s := range sigs {
		where := "NO serial order gives it"
		if o, ok := serial[s]; ok {
			where = "serial order: " + strings.Join(o, "; ")
		}
		report = append(report, fmt.Sprintf("%2d x %s   [%s]", outcomes[s], s, where))
	}
	serialSigs := []string{}
	for s, o := range serial {
		serialSigs = append(serialSigs, strings.Join(o, "; ")+": "+s)
	}
	sort.Strings(serialSigs)
	t.Logf("serial outcomes:\n  %s\n%d rounds:\n  %s", strings.Join(serialSigs, "\n  "), cpRounds, strings.Join(report, "\n  "))
}
