package queuewrites_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// One running Queue Session at a time at the match step, for a roster entry with no account at entry whose club record is linked to a
// ROTRA account later (D-2026-11-29-02). Such an entry is that account: its hold stores the account (player_id) and takes the account's
// hold lock, so the person cannot be On court at two clubs, whichever club's entry has the snapshot. An entry with an account at entry
// keeps that account even if its record is now linked to someone else, and an unlinked club-only record is still nobody another club
// knows.
//
// The scenarios are pdScenario's with Lapsed Club's Ben a club-only record (umBenClubOnly), so Ann alone decides. Ann has no claimed
// shared entry, so before the fix her snapshot-less entry had no key at all. A snapshot-less entry whose record is linked is the state an
// unlinked record added to the roster and linked afterwards leaves: player_id_at_entry stays empty, club_players.player_id is the account.

// lnGil is Q: a registered player neither club lists.
const lnGil = "d4000000-0000-4000-8000-000000000006"

// lnNoSnapshot empties the account at entry of these roster entries; their club records stay linked.
func lnNoSnapshot(entries ...string) string {
	return `UPDATE session_players SET player_id_at_entry = NULL WHERE id IN ('` + strings.Join(entries, "', '") + `')`
}

// lnSmash and lnLapsed are the two clubs' Put on court by hand of the match they share Ann in.
func lnSmash(e *writetest.Env, t *testing.T, op int) writetest.Request {
	return pdPlace(e, t, smash, aqS3, aqMatch2, aqCourt3, op)
}

func lnLapsed(e *writetest.Env, t *testing.T, op int) writetest.Request {
	return pdPlace(e, t, aqLapsedSubject, aqS8, aqLapsedMatch, aqCourt8, op)
}

// lnRefused checks w is 409 playingElsewhere and match is still waiting, holding nobody.
func lnRefused(t *testing.T, e *writetest.Env, what string, w *httptest.ResponseRecorder, match string) {
	t.Helper()
	if w.Code != http.StatusConflict {
		t.Fatalf("%s: %d %s, want 409", what, w.Code, w.Body.String())
	}
	if _, ok := errorFields(t, w)["playingElsewhere"]; !ok {
		t.Fatalf("%s: the refusal has no playingElsewhere: %s", what, w.Body.String())
	}
	if s := pdState(t, e, match); s != "waiting" {
		t.Fatalf("%s: the refused match is %s, want waiting", what, s)
	}
	if n := count(t, e, `SELECT count(*)::int FROM active_player_holds WHERE match_id = $1`, match); n != 0 {
		t.Fatalf("%s: the refused match holds %d players, want 0", what, n)
	}
}

// lnOK checks w is 200.
func lnOK(t *testing.T, what string, w *httptest.ResponseRecorder) {
	t.Helper()
	if w.Code != http.StatusOK {
		t.Fatalf("%s: %d %s, want 200", what, w.Code, w.Body.String())
	}
}

// lnHeldAs checks the hold of roster entry stores account.
func lnHeldAs(t *testing.T, e *writetest.Env, entry, account string) {
	t.Helper()
	if n := count(t, e, `SELECT count(*)::int FROM active_player_holds WHERE session_player_id = $1 AND player_id = $2`, entry, account); n != 1 {
		t.Fatalf("the hold of %s does not store the account %s", entry, account)
	}
}

// N1: one club puts Ann On court, then the other club's match with Ann is refused as playingElsewhere, in both orders, when Smash's
// entry of Ann has no snapshot (Lapsed Club's has her account) and when neither club's entry has one.
func TestLinkedRecordWithoutASnapshotIsHeldAsItsAccount(t *testing.T) {
	for _, c := range []struct {
		name  string
		extra []string
	}{
		{"Smash's entry has no snapshot", []string{lnNoSnapshot(pdAnnS3)}},
		{"neither club's entry has a snapshot", []string{lnNoSnapshot(pdAnnS3, pdAnnLapsed)}},
	} {
		t.Run(c.name, func(t *testing.T) {
			stmts := slices.Concat(pdScenario(t, false), umBenClubOnly, c.extra)
			e, seed := aqEnv(t, stmts)
			t.Run("Smash first", func(t *testing.T) {
				e.Reseed(t, seed, stmts)
				lnOK(t, "Smash's place", e.Do(lnSmash(e, t, 1)))
				lnHeldAs(t, e, pdAnnS3, osAnn)
				lnRefused(t, e, "Lapsed Club's place", e.Do(lnLapsed(e, t, 2)), aqLapsedMatch)
			})
			t.Run("Lapsed Club first", func(t *testing.T) {
				e.Reseed(t, seed, stmts)
				lnOK(t, "Lapsed Club's place", e.Do(lnLapsed(e, t, 3)))
				lnHeldAs(t, e, pdAnnLapsed, osAnn)
				lnRefused(t, e, "Smash's place", e.Do(lnSmash(e, t, 4)), aqMatch2)
			})
		})
	}
}

// N2: both clubs place at the same instant (umTwoClubs, umRounds rounds), by hand (one 200, one 409 playingElsewhere) and under Auto
// Queue (both 200, the losing club's match left waiting), never a server error or a deadlock.
func TestRaceTwoClubsPlaceTheSameLinkedPlayerWithoutASnapshot(t *testing.T) {
	umTwoClubs(t, slices.Concat(umBenClubOnly, []string{lnNoSnapshot(pdAnnS3)}), umAnnReg)
}

func TestRaceTwoClubsPlaceTheSameLinkedPlayerWithoutASnapshotAtEither(t *testing.T) {
	umTwoClubs(t, slices.Concat(umBenClubOnly, []string{lnNoSnapshot(pdAnnS3, pdAnnLapsed)}), umAnnReg)
}

// lnStart is Start match on a waiting match (the one-step start that places it on court).
func lnStart(e *writetest.Env, t *testing.T, subject, session, match, court string, op int) writetest.Request {
	t.Helper()
	raw, err := json.Marshal(map[string]any{"operationId": fmt.Sprintf("b9000000-0000-4000-8000-%012d", op), "courtIds": []string{court}})
	if err != nil {
		t.Fatal(err)
	}
	return writetest.Request{Method: "POST", Path: "/api/sessions/" + session + "/matches/" + match + "/start", App: "club", Bearer: e.ClubPass(t, subject), Body: string(raw)}
}

// N3: Start match on a waiting match rechecks the same identity: Smash's match with Ann's snapshot-less entry cannot start while Lapsed
// Club has her On court, and once Smash's has started, Lapsed Club's cannot.
func TestStartMatchRechecksALinkedPlayerWithoutASnapshot(t *testing.T) {
	stmts := slices.Concat(pdScenario(t, false), umBenClubOnly, []string{lnNoSnapshot(pdAnnS3)})
	e, seed := aqEnv(t, stmts)
	t.Run("Smash starts while Lapsed Club has her On court", func(t *testing.T) {
		e.Reseed(t, seed, stmts)
		lnOK(t, "Lapsed Club's place", e.Do(lnLapsed(e, t, 11)))
		lnRefused(t, e, "Smash's start", e.Do(lnStart(e, t, smash, aqS3, aqMatch2, aqCourt3, 12)), aqMatch2)
	})
	t.Run("Lapsed Club starts while Smash has her in a started match", func(t *testing.T) {
		e.Reseed(t, seed, stmts)
		lnOK(t, "Smash's start", e.Do(lnStart(e, t, smash, aqS3, aqMatch2, aqCourt3, 13)))
		lnHeldAs(t, e, pdAnnS3, osAnn)
		lnRefused(t, e, "Lapsed Club's start", e.Do(lnStart(e, t, aqLapsedSubject, aqS8, aqLapsedMatch, aqCourt8, 14)), aqLapsedMatch)
	})
}

// N5: guards. An entry with an account at entry (Ann) whose club record is now linked to someone else (Gil) is still held as Ann: Ann
// cannot play at Lapsed Club, Gil can. A club-only record (no account, no shared entry) is nobody Lapsed Club knows, as before.
func TestLinkedHoldKeepsTheAccountAtEntry(t *testing.T) {
	relinked := `UPDATE club_players SET player_id = '` + lnGil + `' WHERE id = '` + umAnnSmashCP + `'`
	t.Run("relinked record, Ann at the other club", func(t *testing.T) {
		stmts := slices.Concat(pdScenario(t, false), umBenClubOnly, []string{relinked})
		e, seed := aqEnv(t, stmts)
		e.Reseed(t, seed, stmts)
		lnOK(t, "Smash's place", e.Do(lnSmash(e, t, 21)))
		lnHeldAs(t, e, pdAnnS3, osAnn)
		if n := count(t, e, `SELECT count(*)::int FROM active_player_holds WHERE player_id = $1`, lnGil); n != 0 {
			t.Fatalf("Gil is held %d times, want 0", n)
		}
		lnRefused(t, e, "Lapsed Club's place of Ann", e.Do(lnLapsed(e, t, 22)), aqLapsedMatch)
	})
	t.Run("relinked record, Gil at the other club", func(t *testing.T) {
		stmts := slices.Concat(pdScenario(t, false), umBenClubOnly, []string{relinked,
			`UPDATE club_players SET player_id = '` + lnGil + `' WHERE id = '` + pdAnnSaved + `'`,
			`UPDATE session_players SET player_id_at_entry = '` + lnGil + `' WHERE id = '` + pdAnnLapsed + `'`,
		})
		e, seed := aqEnv(t, stmts)
		e.Reseed(t, seed, stmts)
		lnOK(t, "Smash's place", e.Do(lnSmash(e, t, 23)))
		lnHeldAs(t, e, pdAnnS3, osAnn)
		lnOK(t, "Lapsed Club's place of Gil", e.Do(lnLapsed(e, t, 24)))
		lnHeldAs(t, e, pdAnnLapsed, lnGil)
	})
	t.Run("club-only record", func(t *testing.T) {
		stmts := slices.Concat(pdScenario(t, false), umBenClubOnly, []string{
			`UPDATE club_players SET player_id = NULL, shared_entry_id = NULL WHERE id = '` + umAnnSmashCP + `'`,
			lnNoSnapshot(pdAnnS3),
		})
		e, seed := aqEnv(t, stmts)
		e.Reseed(t, seed, stmts)
		lnOK(t, "Smash's place", e.Do(lnSmash(e, t, 25)))
		if n := count(t, e, `SELECT count(*)::int FROM active_player_holds WHERE session_player_id = $1 AND player_id IS NULL AND shared_entry_id IS NULL`, pdAnnS3); n != 1 {
			t.Fatal("the club-only record's hold has a key")
		}
		lnOK(t, "Lapsed Club's place of Ann", e.Do(lnLapsed(e, t, 26)))
	})
}
