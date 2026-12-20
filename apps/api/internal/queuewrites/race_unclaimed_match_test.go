package queuewrites_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/player/identity"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// One running Queue Session at a time at the match step, for an unclaimed player too (D-2026-11-29-02). An unclaimed player has no
// ROTRA account, only a shared entry (one RTR ID) that every club's record of them points to, so their match hold has no player_id.
// The hold keeps the person's shared entry (active_player_holds.shared_entry_id, unique), and every writer of a hold takes the shared
// entry's hold lock ("shared-entry-hold:<id>") in one sorted order with the Players' ("player-hold:<id>"). So two clubs putting the same
// unclaimed player On court at once: one 200 and one 409 playingElsewhere by hand, the second club's match skipped under Auto Queue,
// and never a deadlock (40P01, a 500), also with several unclaimed or mixed players in crossed order.
//
// The scenarios are pdScenario's and afScenario's with Ann (and Ben) made unclaimed at both clubs: each club's record of them points to
// their shared entry and has no account, and their roster entries have no player_id_at_entry.

const (
	umEve         = ufEve // Ann, unclaimed: Eve's shared entry (eve@example.test)
	umEveEmail    = ufEveEmail
	umBenEntry    = "a6000000-0000-4000-8000-000000000919" // Ben, unclaimed: a shared entry of his own
	umAnnSmashCP  = "c6000000-0000-4000-8000-000000000003"
	umBenSmashCP  = "c6000000-0000-4000-8000-000000000004"
	umBenLapsedCP = "c6000000-0000-4000-8000-000000000920"
	umBenLapsed   = "a7000000-0000-4000-8000-000000000920"
	umAccount     = "d4000000-0000-4000-8000-000000000019" // the account Ann registers in the claim test
	umNoID        = "00000000-0000-4000-8000-000000000000"
	umRounds      = 25
)

// umBenEntryRow is Ben's shared entry.
const umBenEntryRow = `INSERT INTO shared_player_entries (id, email, rtr_id, creating_club_id, location_code_id, country_code, city_code, sync_date, sequence, allocated_at, claimed_player_id, claimed_at, retired_at, revision, created_at, updated_at) VALUES
 ('` + umBenEntry + `', 'ben.open@example.test', 'RTR-PH-CEB-102926-0019', '` + pdSmashClub + `', (SELECT id FROM location_codes WHERE country_code = 'PH' AND city_code = 'CEB'), 'PH', 'CEB', DATE '2026-10-29', 19, TIMESTAMPTZ '2026-10-29 05:00:00+00', NULL, NULL, NULL, 1, TIMESTAMPTZ '2026-10-29 05:00:00+00', TIMESTAMPTZ '2026-10-29 05:00:00+00')`

// umUnclaim makes the club records an unclaimed person's records of entry, and their roster entries carry no account.
func umUnclaim(entry string, records, rosterEntries []string) []string {
	quote := func(ids []string) string { return "'" + strings.Join(ids, "', '") + "'" }
	return []string{
		`UPDATE club_players SET player_id = NULL, shared_entry_id = '` + entry + `' WHERE id IN (` + quote(records) + `)`,
		`UPDATE session_players SET player_id_at_entry = NULL WHERE id IN (` + quote(rosterEntries) + `)`,
	}
}

var (
	// umAnnUnclaimed: Ann is Eve's shared entry at Smash (S3) and at Lapsed Club (S8).
	umAnnUnclaimed = umUnclaim(umEve, []string{umAnnSmashCP, pdAnnSaved}, []string{pdAnnS3, pdAnnLapsed})
	// umBenUnclaimed: Ben is his own shared entry at both clubs.
	umBenUnclaimed = append([]string{umBenEntryRow}, umUnclaim(umBenEntry, []string{umBenSmashCP, umBenLapsedCP}, []string{pdBenS3, umBenLapsed})...)
	// umBenClubOnly: Lapsed Club's Ben is a club-only record (no account, no shared entry): nobody Smash knows.
	umBenClubOnly = []string{
		`UPDATE club_players SET player_id = NULL WHERE id = '` + umBenLapsedCP + `'`,
		`UPDATE session_players SET player_id_at_entry = NULL WHERE id = '` + umBenLapsed + `'`,
	}
)

// umPerson is someone both clubs know, by account (player) or by shared entry (entry); umNoID for neither.
type umPerson struct{ name, player, entry string }

var (
	umAnnAsEve = umPerson{"Ann (unclaimed)", umNoID, umEve}
	umBenOpen  = umPerson{"Ben (unclaimed)", umNoID, umBenEntry}
	umAnnReg   = umPerson{"Ann (registered)", osAnn, umNoID}
)

// umHeldBy is how many matches hold the person, through any club's record of them. It reads the club records, not the hold's own
// columns, so it counts the same on code that writes no shared entry on a hold.
func umHeldBy(t *testing.T, e *writetest.Env, p umPerson) int {
	return count(t, e, `SELECT count(DISTINCT h.match_id)::int FROM active_player_holds h
	  JOIN session_players s ON s.id = h.session_player_id
	  JOIN club_players c ON c.club_id = s.club_id AND c.id = s.club_player_id
	  WHERE c.player_id = $1 OR c.shared_entry_id = $2`, p.player, p.entry)
}

// umCheck checks that won is On court, lost is still waiting in the queue holding nobody, and each person is held by one match.
func umCheck(t *testing.T, e *writetest.Env, round int, won, lost string, people ...umPerson) {
	t.Helper()
	if s := pdState(t, e, won); s != "on_court" {
		t.Fatalf("round %d: the winning match %s is %s, want on_court", round, won, s)
	}
	if s := pdState(t, e, lost); s != "waiting" {
		t.Fatalf("round %d: the losing match %s is %s, want waiting", round, lost, s)
	}
	if n := count(t, e, `SELECT count(*)::int FROM matches WHERE id = $1 AND queue_position IS NOT NULL AND placed_at IS NULL`, lost); n != 1 {
		t.Fatalf("round %d: the losing match %s is not in the queue", round, lost)
	}
	if n, _, _ := pdHolds(t, e, lost); n != 0 {
		t.Fatalf("round %d: the losing match %s holds %d players, want 0", round, lost, n)
	}
	for _, p := range people {
		if n := umHeldBy(t, e, p); n != 1 {
			t.Fatalf("round %d: %s is held by %d matches, want 1", round, p.name, n)
		}
	}
}

// umTwoClubs runs pdScenario's two-club race (Smash's S3 match 2 is Ann vs Ben; Lapsed Club's S8 match is Ben vs Ann) on a
// scenario where the people are unclaimed: by hand one 200 and one 409 playingElsewhere; under Auto Queue both 200, the shared
// match On court at one club and still in the queue at the other.
func umTwoClubs(t *testing.T, extra []string, people ...umPerson) {
	t.Run("by hand", func(t *testing.T) {
		stmts := append(pdScenario(t, false), extra...)
		e, seed := aqEnv(t, stmts)
		wins := map[string]int{}
		for i := range umRounds {
			e.Reseed(t, seed, stmts)
			got := e.DoAll([]writetest.Request{
				pdPlace(e, t, smash, aqS3, aqMatch2, aqCourt3, 2*i),
				pdPlace(e, t, aqLapsedSubject, aqS8, aqLapsedMatch, aqCourt8, 2*i+1),
			})
			noServerError(t, i, got)
			var refused *httptest.ResponseRecorder
			switch {
			case got[0].Code == http.StatusOK && got[1].Code == http.StatusConflict:
				refused = got[1]
				wins["smash"]++
				umCheck(t, e, i, aqMatch2, aqLapsedMatch, people...)
			case got[0].Code == http.StatusConflict && got[1].Code == http.StatusOK:
				refused = got[0]
				wins["lapsed"]++
				umCheck(t, e, i, aqLapsedMatch, aqMatch2, people...)
			default:
				t.Fatalf("round %d: Smash %d %s | Lapsed %d %s, want one 200 and one 409", i, got[0].Code, got[0].Body.String(), got[1].Code, got[1].Body.String())
			}
			if _, ok := errorFields(t, refused)["playingElsewhere"]; !ok {
				t.Fatalf("round %d: the refusal has no playingElsewhere: %s", i, refused.Body.String())
			}
		}
		t.Logf("%d rounds: %v", umRounds, wins)
	})
	t.Run("auto queue", func(t *testing.T) {
		stmts := append(pdScenario(t, true), extra...)
		e, seed := aqEnv(t, stmts)
		wins := map[string]int{}
		for i := range umRounds {
			e.Reseed(t, seed, stmts)
			got := e.DoAll([]writetest.Request{
				aqCourtFill(e, t, smash, aqS3, aqCourt3, aqCourt4),
				aqCourtFill(e, t, aqLapsedSubject, aqS8, aqCourt8),
			})
			noServerError(t, i, got)
			if got[0].Code != http.StatusOK || got[1].Code != http.StatusOK {
				t.Fatalf("round %d: Smash %d %s | Lapsed %d %s, want both 200", i, got[0].Code, got[0].Body.String(), got[1].Code, got[1].Body.String())
			}
			smashPlaced, lapsedPlaced := placedIDs(t, got[0]), placedIDs(t, got[1])
			switch {
			case slices.Equal(smashPlaced, []string{aqMatch1, aqMatch2}) && len(lapsedPlaced) == 0:
				wins["smash"]++
				umCheck(t, e, i, aqMatch2, aqLapsedMatch, people...)
			case slices.Equal(smashPlaced, []string{aqMatch1, aqMatch3}) && slices.Equal(lapsedPlaced, []string{aqLapsedMatch}):
				wins["lapsed"]++
				umCheck(t, e, i, aqLapsedMatch, aqMatch2, people...)
			default:
				t.Fatalf("round %d: Smash placed %v, Lapsed placed %v", i, smashPlaced, lapsedPlaced)
			}
		}
		t.Logf("%d rounds: %v", umRounds, wins)
	})
}

// (a) The same unclaimed player (Ann, by Eve's shared entry) in a match at each club; Lapsed Club's Ben is nobody Smash knows, so
// Ann alone decides.
func TestRaceTwoClubsPlaceTheSameUnclaimedPlayer(t *testing.T) {
	umTwoClubs(t, slices.Concat(umAnnUnclaimed, umBenClubOnly), umAnnAsEve)
}

// (b) Two unclaimed players (Ann and Ben, two shared entries), named in opposite orders by the two clubs' matches.
func TestRaceTwoClubsPlaceMatchesSharingTwoUnclaimedPlayers(t *testing.T) {
	umTwoClubs(t, slices.Concat(umAnnUnclaimed, umBenUnclaimed), umAnnAsEve, umBenOpen)
}

// umProblems is afProblems for these people: a command that answered 500 or surfaced a deadlock, a person not held by exactly one
// match, a match On court without all its holds, or a hold of a match not On court.
func umProblems(t *testing.T, e *writetest.Env, got []*httptest.ResponseRecorder, people []umPerson) []string {
	t.Helper()
	problems := []string{}
	for i, name := range []string{"Smash's court fill (S3)", "Lapsed Club's court fill (S8)"} {
		w := got[i]
		body := w.Body.String()
		if w.Code >= 500 || strings.Contains(body, "40P01") || strings.Contains(strings.ToLower(body), "deadlock") {
			problems = append(problems, fmt.Sprintf("%s answered %d %s", name, w.Code, body))
			continue
		}
		if w.Code != http.StatusOK {
			problems = append(problems, fmt.Sprintf("%s answered %d %s, want 200", name, w.Code, body))
			continue
		}
		session := []string{aqS3, aqS8}[i]
		if placed, on := placedIDs(t, w), afOnCourt(t, e, session); !slices.Equal(placed, on) {
			problems = append(problems, fmt.Sprintf("%s answered placed %v, but %v are On court", name, placed, on))
		}
	}
	for _, p := range people {
		if n := umHeldBy(t, e, p); n != 1 {
			problems = append(problems, fmt.Sprintf("%s is held by %d matches, want 1", p.name, n))
		}
	}
	if n := count(t, e, `SELECT count(*)::int FROM matches m WHERE m.session_id IN ($1, $2) AND m.state = 'on_court'
	  AND (SELECT count(*) FROM active_player_holds h WHERE h.match_id = m.id)
	   <> (SELECT count(*) FROM match_participations p WHERE p.match_id = m.id AND p.left_at IS NULL)`, aqS3, aqS8); n != 0 {
		problems = append(problems, fmt.Sprintf("%d matches On court without all their player holds", n))
	}
	if n := count(t, e, `SELECT count(*)::int FROM active_player_holds h JOIN matches m ON m.id = h.match_id
	  WHERE h.session_id IN ($1, $2) AND m.state <> 'on_court'`, aqS3, aqS8); n != 0 {
		problems = append(problems, fmt.Sprintf("%d player holds of matches not On court", n))
	}
	return problems
}

// umCrossedFills runs afScenario's crossed fills (Smash: A1 Ann vs Gus, A2 Ben vs Gail; Lapsed Club: B1 Ben vs Larry, B2 Ann vs
// Lia) with extra applied: released at the same instant, and with the cross order forced by afPinned's gate.
func umCrossedFills(t *testing.T, extra []string, people ...umPerson) {
	for _, c := range []struct {
		name  string
		round func(e *writetest.Env, i int) []*httptest.ResponseRecorder
	}{
		{"same instant", func(e *writetest.Env, _ int) []*httptest.ResponseRecorder {
			return e.DoAll([]writetest.Request{afSmashFill(e, t), afLapsedFill(e, t)})
		}},
		{"crossed order pinned", func(e *writetest.Env, i int) []*httptest.ResponseRecorder { return afPinned(t, e, i) }},
	} {
		t.Run(c.name, func(t *testing.T) {
			stmts := append(afScenario(t), extra...)
			e, seed := aqEnv(t, stmts)
			outcomes := map[string]int{}
			for i := range umRounds {
				e.Reseed(t, seed, stmts)
				start := time.Now()
				got := c.round(e, i)
				took := time.Since(start)
				if problems := umProblems(t, e, got, people); len(problems) > 0 {
					outcomes["failed"]++
					t.Errorf("round %d (%v): %s", i, took.Round(time.Millisecond), strings.Join(problems, "; "))
					continue
				}
				outcomes[afWinner(t, e)]++
			}
			t.Logf("%d rounds: %v", umRounds, outcomes)
		})
	}
}

// (c) Two clubs' Auto Queue fills, two matches each, crossing two unclaimed players (Ann and Ben).
func TestRaceTwoClubsAutoQueueFillsCrossingTwoUnclaimedPlayers(t *testing.T) {
	umCrossedFills(t, slices.Concat(umAnnUnclaimed, umBenUnclaimed), umAnnAsEve, umBenOpen)
}

// (d) The same, with a mixed pair: Ann registered (her account's hold lock) and Ben unclaimed (his shared entry's), in crossed order.
func TestRaceTwoClubsAutoQueueFillsCrossingARegisteredAndAnUnclaimedPlayer(t *testing.T) {
	umCrossedFills(t, umBenUnclaimed, umAnnReg, umBenOpen)
}

// umClaim registers Ann's account and claims Eve's shared entry with it (identity.ClaimSharedEntry, as registration does): every club
// record of the entry joins the account. Ann's roster entries keep their snapshot (no player_id_at_entry), and her hold at Smash keeps
// the shared entry and no account.
func umClaim(t *testing.T, e *writetest.Env) {
	t.Helper()
	tx, err := e.Pool.Begin(e.Ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(e.Ctx) }()
	if _, err := identity.ClaimSharedEntry(e.Ctx, tx, uuid.MustParse(umAccount), []string{umEveEmail}, time.Date(2026, 11, 19, 4, 0, 0, 0, time.UTC)); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(e.Ctx); err != nil {
		t.Fatal(err)
	}
	if n := count(t, e, `SELECT count(*)::int FROM shared_player_entries WHERE id = $1 AND claimed_player_id = $2`, umEve, umAccount); n != 1 {
		t.Fatal("the claim did not claim Eve's shared entry")
	}
	if n := count(t, e, `SELECT count(*)::int FROM club_players WHERE id = $1 AND player_id = $2`, umAnnSmashCP, umAccount); n != 1 {
		t.Fatal("the claim did not join Smash's record of Ann to her account")
	}
}

// I7: a person who claims their shared entry (registers) while On court at Smash is still refused at Lapsed Club, whether Lapsed Club
// knows them by their new account (a record with no shared entry, added after the claim) or by the entry (joined to the account by the
// claim). Once Smash sends the match back to the queue, Lapsed Club can put them On court.
func TestUnclaimedPlayerWhoClaimsWhileOnCourtIsStillHeldAtAnotherClub(t *testing.T) {
	account := `INSERT INTO players (id, full_name, nickname, profile_visibility, profile_state, hide_phone_from_clubs, revision, created_at, updated_at) VALUES
	 ('` + umAccount + `', 'Ann Open', NULL, 'public', 'claimed', false, 1, TIMESTAMPTZ '2026-11-19 03:00:00+00', TIMESTAMPTZ '2026-11-19 03:00:00+00')`
	for _, c := range []struct {
		name   string
		lapsed []string // who Lapsed Club's record of Ann is
	}{
		{"known by the account at the other club", []string{
			`UPDATE club_players SET player_id = '` + umAccount + `', shared_entry_id = NULL WHERE id = '` + pdAnnSaved + `'`,
			`UPDATE session_players SET player_id_at_entry = '` + umAccount + `' WHERE id = '` + pdAnnLapsed + `'`,
		}},
		{"known by the shared entry at the other club", umUnclaim(umEve, []string{pdAnnSaved}, []string{pdAnnLapsed})},
	} {
		t.Run(c.name, func(t *testing.T) {
			stmts := slices.Concat(pdScenario(t, false), umBenClubOnly, []string{account},
				umUnclaim(umEve, []string{umAnnSmashCP}, []string{pdAnnS3}), c.lapsed)
			e, seed := aqEnv(t, stmts)
			e.Reseed(t, seed, stmts)
			if w := e.Do(pdPlace(e, t, smash, aqS3, aqMatch2, aqCourt3, 9001)); w.Code != http.StatusOK {
				t.Fatalf("Smash's place before the claim: %d %s", w.Code, w.Body.String())
			}
			umClaim(t, e)
			w := e.Do(pdPlace(e, t, aqLapsedSubject, aqS8, aqLapsedMatch, aqCourt8, 9002))
			if w.Code != http.StatusConflict {
				t.Fatalf("Lapsed Club's place after the claim: %d %s, want 409", w.Code, w.Body.String())
			}
			if _, ok := errorFields(t, w)["playingElsewhere"]; !ok {
				t.Fatalf("the refusal has no playingElsewhere: %s", w.Body.String())
			}
			if n := count(t, e, `SELECT count(*)::int FROM active_player_holds WHERE match_id = $1`, aqLapsedMatch); n != 0 {
				t.Fatalf("Lapsed Club's refused match holds %d players", n)
			}
			back := writetest.Request{
				Method: "POST", Path: "/api/sessions/" + aqS3 + "/matches/" + aqMatch2 + "/send-back", App: "club",
				Bearer: e.ClubPass(t, smash), Body: `{"operationId":"b9000000-0000-4000-8000-000000009003"}`,
			}
			if w := e.Do(back); w.Code != http.StatusOK {
				t.Fatalf("Smash's send back: %d %s", w.Code, w.Body.String())
			}
			if w := e.Do(pdPlace(e, t, aqLapsedSubject, aqS8, aqLapsedMatch, aqCourt8, 9004)); w.Code != http.StatusOK {
				t.Fatalf("Lapsed Club's place once Smash released Ann: %d %s", w.Code, w.Body.String())
			}
			if n := count(t, e, `SELECT count(*)::int FROM active_player_holds WHERE session_player_id = $1 AND shared_entry_id = $2`, pdAnnLapsed, umEve); n != 1 {
				t.Fatal("Lapsed Club's hold of Ann does not keep her shared entry")
			}
		})
	}
}

// umCommand is a match command of the club of subject on match, with this body (an operationId is added).
func umCommand(e *writetest.Env, t *testing.T, subject, session, match, command string, op int, body map[string]any) writetest.Request {
	t.Helper()
	all := map[string]any{"operationId": fmt.Sprintf("b9000000-0000-4000-8000-%012d", op)}
	for k, v := range body {
		all[k] = v
	}
	raw, err := json.Marshal(all)
	if err != nil {
		t.Fatal(err)
	}
	return writetest.Request{Method: "POST", Path: "/api/sessions/" + session + "/matches/" + match + "/" + command, App: "club", Bearer: e.ClubPass(t, subject), Body: string(raw)}
}

// umWant checks w's status, and that a 409 says playingElsewhere exactly when elsewhere is set.
func umWant(t *testing.T, what string, w *httptest.ResponseRecorder, status int, elsewhere bool) {
	t.Helper()
	if w.Code != status {
		t.Fatalf("%s: %d %s, want %d", what, w.Code, w.Body.String(), status)
	}
	if status != http.StatusConflict {
		return
	}
	if _, ok := errorFields(t, w)["playingElsewhere"]; ok != elsewhere {
		t.Fatalf("%s: playingElsewhere %v, want %v: %s", what, ok, elsewhere, w.Body.String())
	}
}

// I4, I5: every Go writer of a hold at Lapsed Club refuses Ann, unclaimed and On court at Smash, as playingElsewhere: the one-step
// Start from waiting, Replace player on an On court match, Swap with the queue, and a substitution into a Playing match. Once Smash's
// match is done (Start, then Team wins), the substitution goes through and Lapsed Club's hold keeps her shared entry.
func TestUnclaimedPlayerOnCourtElsewhereIsRefusedByEveryHoldWriter(t *testing.T) {
	const l2 = "a4000000-0000-4000-8000-000000000951"
	stmts := slices.Concat(pdScenario(t, false), umAnnUnclaimed, umBenClubOnly, []string{
		// L2, Ben (club-only) vs Larry (a guest), behind Lapsed Club's match (Ben vs Ann) in the queue.
		`INSERT INTO matches (id, club_id, session_id, match_no, state, format, queue_position, origin, manual_protected, source_operation_id, created_at, updated_at, revision) VALUES
		 ('` + l2 + `', '` + pdLapsedClb + `', '` + aqS8 + `', 2, 'waiting', 'singles', 2, 'manual', false, 'a4100000-0000-4000-8000-000000000951', TIMESTAMPTZ '2026-11-19 03:30:00+00', TIMESTAMPTZ '2026-11-19 03:30:00+00', 1)`,
		`INSERT INTO match_participations (id, club_id, session_id, match_id, session_player_id, team, segment_no, joined_operation_id, joined_at, started_with_match, finished_with_match, created_at, updated_at) VALUES
		 ('a4200000-0000-4000-8000-000000000951', '` + pdLapsedClb + `', '` + aqS8 + `', '` + l2 + `', '` + umBenLapsed + `', 'A', 1, 'a4300000-0000-4000-8000-000000000951', TIMESTAMPTZ '2026-11-19 03:30:00+00', false, false, TIMESTAMPTZ '2026-11-19 03:30:00+00', TIMESTAMPTZ '2026-11-19 03:30:00+00'),
		 ('a4200000-0000-4000-8000-000000000952', '` + pdLapsedClb + `', '` + aqS8 + `', '` + l2 + `', '` + afLarry + `', 'B', 1, 'a4300000-0000-4000-8000-000000000951', TIMESTAMPTZ '2026-11-19 03:30:00+00', false, false, TIMESTAMPTZ '2026-11-19 03:30:00+00', TIMESTAMPTZ '2026-11-19 03:30:00+00')`,
	})
	e, seed := aqEnv(t, stmts)
	e.Reseed(t, seed, stmts)
	lapsed := func(match, command string, op int, body map[string]any) *httptest.ResponseRecorder {
		return e.Do(umCommand(e, t, aqLapsedSubject, aqS8, match, command, op, body))
	}
	umWant(t, "Smash's place of Ann", e.Do(pdPlace(e, t, smash, aqS3, aqMatch2, aqCourt3, 9101)), http.StatusOK, false)
	umWant(t, "Lapsed's one-step Start of Ann's match", lapsed(aqLapsedMatch, "start", 9102, map[string]any{"courtIds": []string{aqCourt8}}), http.StatusConflict, true)
	umWant(t, "Lapsed's place of L2", lapsed(l2, "place", 9103, map[string]any{"courtIds": []string{aqCourt8}}), http.StatusOK, false)
	umWant(t, "Lapsed's Replace player (Larry for Ann) on L2", lapsed(l2, "replace", 9104, map[string]any{"outId": afLarry, "inId": pdAnnLapsed}), http.StatusConflict, true)
	umWant(t, "Lapsed's Swap of L2 with Ann's match", lapsed(l2, "swap", 9105, map[string]any{"withMatchId": aqLapsedMatch}), http.StatusConflict, true)
	if s := pdState(t, e, aqLapsedMatch); s != "waiting" {
		t.Fatalf("Ann's match at Lapsed Club is %s after the refused swap, want waiting", s)
	}
	umWant(t, "Lapsed's Start of L2", lapsed(l2, "start", 9106, map[string]any{"courtIds": []string{}}), http.StatusOK, false)
	sub := map[string]any{"outId": afLarry, "inId": pdAnnLapsed, "creditTo": "none"}
	umWant(t, "Lapsed's substitution of Ann into L2", lapsed(l2, "substitution", 9107, sub), http.StatusConflict, true)
	if n := umHeldBy(t, e, umAnnAsEve); n != 1 {
		t.Fatalf("Ann is held by %d matches, want 1", n)
	}
	smashCmd := func(command string, op int, body map[string]any) *httptest.ResponseRecorder {
		return e.Do(umCommand(e, t, smash, aqS3, aqMatch2, command, op, body))
	}
	umWant(t, "Smash's Start of Ann's match", smashCmd("start", 9108, map[string]any{"courtIds": []string{}}), http.StatusOK, false)
	umWant(t, "Smash's Team wins", smashCmd("result", 9109, map[string]any{"winningTeam": "A"}), http.StatusOK, false)
	umWant(t, "Lapsed's substitution of Ann once Smash's match is done", lapsed(l2, "substitution", 9110, sub), http.StatusOK, false)
	if n := count(t, e, `SELECT count(*)::int FROM active_player_holds WHERE match_id = $1 AND session_player_id = $2 AND shared_entry_id = $3`, l2, pdAnnLapsed, umEve); n != 1 {
		t.Fatal("Lapsed Club's hold of Ann does not keep her shared entry")
	}
	if n := umHeldBy(t, e, umAnnAsEve); n != 1 {
		t.Fatalf("Ann is held by %d matches, want 1", n)
	}
}

// One club with two records of one person: its record of Ann's account and its record of the shared entry she claimed, which the claim
// left unjoined because the club already listed the account (identity.ClaimSharedEntry). Both share her shared entry hold. Smash's S3
// match 1 is Ann (the entry's record) vs Gail, match 2 is Ann (the account's record) vs Ben. Auto Queue puts match 1 On court, skips
// match 2 (the same person) and places match 3; the command answers 200. By hand, match 2 is the general conflict (not another club's).
func TestOneClubsTwoRecordsOfOnePersonShareTheHold(t *testing.T) {
	const (
		annOldSaved = "c6000000-0000-4000-8000-000000000961"
		annOld      = "a7000000-0000-4000-8000-000000000961"
	)
	extra := []string{
		`UPDATE shared_player_entries SET claimed_player_id = '` + osAnn + `', claimed_at = TIMESTAMPTZ '2026-11-10 00:00:00+00', email = NULL WHERE id = '` + umEve + `'`,
		`INSERT INTO club_players (id, club_id, player_id, display_name, shared_entry_id, added_at, revision, created_at, updated_at) VALUES
		 ('` + annOldSaved + `', '` + pdSmashClub + `', NULL, 'Ann Old', '` + umEve + `', TIMESTAMPTZ '2026-11-01 00:00:00+00', 1, TIMESTAMPTZ '2026-11-01 00:00:00+00', TIMESTAMPTZ '2026-11-01 00:00:00+00')`,
		`INSERT INTO session_players (id, club_id, session_id, club_player_id, player_id_at_entry, name_snapshot, present, present_changed_at, skill_level_id, confirmed_at, joined_at, created_at, updated_at, revision) VALUES
		 ('` + annOld + `', '` + pdSmashClub + `', '` + aqS3 + `', '` + annOldSaved + `', NULL, 'Ann Old', true, TIMESTAMPTZ '2026-11-19 02:00:00+00', 3, TIMESTAMPTZ '2026-11-15 04:00:00+00', TIMESTAMPTZ '2026-11-15 04:00:00+00', TIMESTAMPTZ '2026-11-19 02:00:00+00', TIMESTAMPTZ '2026-11-19 02:00:00+00', 1)`,
		// Match 1's team A (Gus) becomes Ann's old record.
		`UPDATE match_participations SET session_player_id = '` + annOld + `' WHERE id = 'a4200000-0000-4000-8000-000000001000'`,
	}
	t.Run("auto queue", func(t *testing.T) {
		stmts := append(pdScenario(t, true), extra...)
		e, seed := aqEnv(t, stmts)
		e.Reseed(t, seed, stmts)
		w := e.Do(aqCourtFill(e, t, smash, aqS3, aqCourt3, aqCourt4))
		umWant(t, "Smash's court fill", w, http.StatusOK, false)
		if got := placedIDs(t, w); !slices.Equal(got, []string{aqMatch1, aqMatch3}) {
			t.Fatalf("Smash placed %v, want matches 1 and 3", got)
		}
		if s := pdState(t, e, aqMatch2); s != "waiting" {
			t.Fatalf("match 2 is %s, want waiting", s)
		}
		if n := count(t, e, `SELECT count(*)::int FROM active_player_holds WHERE shared_entry_id = $1`, umEve); n != 1 {
			t.Fatalf("Ann's shared entry is held %d times, want 1", n)
		}
	})
	t.Run("by hand", func(t *testing.T) {
		stmts := append(pdScenario(t, false), extra...)
		e, seed := aqEnv(t, stmts)
		e.Reseed(t, seed, stmts)
		umWant(t, "Smash's place of match 1", e.Do(pdPlace(e, t, smash, aqS3, aqMatch1, aqCourt3, 9201)), http.StatusOK, false)
		umWant(t, "Smash's place of match 2", e.Do(pdPlace(e, t, smash, aqS3, aqMatch2, aqCourt4, 9202)), http.StatusConflict, false)
	})
}

// I8: two different registered players are never one person. Smash saved Ann's record with Eve's email (her shared entry, open) and
// Ann's phone, and Ann's registration linked the record by phone (LinkClubPlayer: player_id set, shared_entry_id kept). Later a
// second person registered with Eve's email and claimed the entry (ClaimSharedEntry skips the record, already linked). Lapsed Club
// knows that second person by their account. The record's shared entry is not Ann's, so Ann at Smash and the second person at Lapsed
// Club are both put On court: by hand and under Auto Queue. Also when Smash's roster entry was made before the phone link (no account
// on the entry): the entry was claimed by an account other than the record's own, so it is not this record's person either.
func TestTwoRegisteredPlayersSharingARecordsEmailEntryAreNotOnePerson(t *testing.T) {
	setup := func(t *testing.T, auto bool, snapshot bool) []string {
		stmts := slices.Concat(pdScenario(t, auto), umBenClubOnly, []string{
			`INSERT INTO players (id, full_name, nickname, profile_visibility, profile_state, hide_phone_from_clubs, revision, created_at, updated_at) VALUES
			 ('` + umAccount + `', 'Eve Other', NULL, 'public', 'claimed', false, 1, TIMESTAMPTZ '2026-11-19 03:00:00+00', TIMESTAMPTZ '2026-11-19 03:00:00+00')`,
			// Smash's record of Ann: linked to her account by phone, still pointing to Eve's email entry.
			`UPDATE club_players SET shared_entry_id = '` + umEve + `' WHERE id = '` + umAnnSmashCP + `'`,
			// The second person claimed Eve's entry; Lapsed Club knows them by their account.
			`UPDATE shared_player_entries SET claimed_player_id = '` + umAccount + `', claimed_at = TIMESTAMPTZ '2026-11-19 03:00:00+00', email = NULL WHERE id = '` + umEve + `'`,
			`UPDATE club_players SET player_id = '` + umAccount + `', shared_entry_id = NULL WHERE id = '` + pdAnnSaved + `'`,
			`UPDATE session_players SET player_id_at_entry = '` + umAccount + `' WHERE id = '` + pdAnnLapsed + `'`,
		})
		if !snapshot {
			stmts = append(stmts, `UPDATE session_players SET player_id_at_entry = NULL WHERE id = '`+pdAnnS3+`'`)
		}
		return stmts
	}
	for _, snapshot := range []bool{true, false} {
		name := map[bool]string{true: "entry with Ann's account", false: "entry made before the phone link"}[snapshot]
		t.Run(name+" by hand", func(t *testing.T) {
			stmts := setup(t, false, snapshot)
			e, seed := aqEnv(t, stmts)
			e.Reseed(t, seed, stmts)
			umWant(t, "Smash's place of Ann", e.Do(pdPlace(e, t, smash, aqS3, aqMatch2, aqCourt3, 9301)), http.StatusOK, false)
			umWant(t, "Lapsed Club's place of the other person", e.Do(pdPlace(e, t, aqLapsedSubject, aqS8, aqLapsedMatch, aqCourt8, 9302)), http.StatusOK, false)
		})
		t.Run(name+" auto queue", func(t *testing.T) {
			stmts := setup(t, true, snapshot)
			e, seed := aqEnv(t, stmts)
			e.Reseed(t, seed, stmts)
			w := e.Do(aqCourtFill(e, t, smash, aqS3, aqCourt3, aqCourt4))
			umWant(t, "Smash's court fill", w, http.StatusOK, false)
			if got := placedIDs(t, w); !slices.Equal(got, []string{aqMatch1, aqMatch2}) {
				t.Fatalf("Smash placed %v, want matches 1 and 2", got)
			}
			w = e.Do(aqCourtFill(e, t, aqLapsedSubject, aqS8, aqCourt8))
			umWant(t, "Lapsed Club's court fill", w, http.StatusOK, false)
			if got := placedIDs(t, w); !slices.Equal(got, []string{aqLapsedMatch}) {
				t.Fatalf("Lapsed Club placed %v, want its match", got)
			}
		})
	}
}

// I8: a registered player and an unclaimed person are not one person because a club's record of the one kept the other's email
// entry. Smash's record of Ann has Eve's email (Eve's open shared entry) and Ann's phone; Smash's roster entry was made before Ann
// registered (no account on it), and Ann's registration linked the record by phone (player_id set, shared_entry_id kept). Eve, still
// unclaimed, is on Lapsed Club's roster by her shared entry. Ann at Smash and Eve at Lapsed Club both go On court, in either order,
// by hand and under Auto Queue.
func TestARegisteredPlayersRecordWithSomeoneElsesEmailEntryIsNotThatPerson(t *testing.T) {
	setup := func(t *testing.T, auto bool) []string {
		return slices.Concat(pdScenario(t, auto), umBenClubOnly, []string{
			`UPDATE club_players SET shared_entry_id = '` + umEve + `' WHERE id = '` + umAnnSmashCP + `'`,
			`UPDATE session_players SET player_id_at_entry = NULL WHERE id = '` + pdAnnS3 + `'`,
		}, umUnclaim(umEve, []string{pdAnnSaved}, []string{pdAnnLapsed}))
	}
	smashPlace := func(e *writetest.Env) writetest.Request { return pdPlace(e, t, smash, aqS3, aqMatch2, aqCourt3, 9401) }
	lapsedPlace := func(e *writetest.Env) writetest.Request {
		return pdPlace(e, t, aqLapsedSubject, aqS8, aqLapsedMatch, aqCourt8, 9402)
	}
	smashFill := func(e *writetest.Env) writetest.Request { return aqCourtFill(e, t, smash, aqS3, aqCourt3, aqCourt4) }
	lapsedFill := func(e *writetest.Env) writetest.Request { return aqCourtFill(e, t, aqLapsedSubject, aqS8, aqCourt8) }
	for _, c := range []struct {
		name  string
		auto  bool
		first func(e *writetest.Env) writetest.Request
		then  func(e *writetest.Env) writetest.Request
	}{
		{"by hand, Smash first", false, smashPlace, lapsedPlace},
		{"by hand, Lapsed Club first", false, lapsedPlace, smashPlace},
		{"auto queue, Smash first", true, smashFill, lapsedFill},
		{"auto queue, Lapsed Club first", true, lapsedFill, smashFill},
	} {
		t.Run(c.name, func(t *testing.T) {
			stmts := setup(t, c.auto)
			e, seed := aqEnv(t, stmts)
			e.Reseed(t, seed, stmts)
			umWant(t, "the first club's command", e.Do(c.first(e)), http.StatusOK, false)
			umWant(t, "the second club's command", e.Do(c.then(e)), http.StatusOK, false)
			for _, m := range []string{aqMatch2, aqLapsedMatch} {
				if s := pdState(t, e, m); s != "on_court" {
					t.Fatalf("match %s is %s, want on_court", m, s)
				}
			}
		})
	}
}
