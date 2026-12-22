package queuewrites_test

import (
	"net/http"
	"testing"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// B2-2 (createClubPlayer and newPlayerOf in packages/db/src/queue/session-roster.ts): a New player add may carry the record's id,
// chosen on the device; one that passes the UUID test (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i) is the
// record's id, anything else falls back to the id derived from the operation. A retry of the operation carries the same id and finds
// the record it made.

const (
	prChosenID   = "C6000000-0000-4000-8000-0000000082AB" // upper case passes the /i test
	prChosenRow  = "c6000000-0000-4000-8000-0000000082ab"
	prNoHyphenID = "c60000000000400080000000000082ac"
)

func TestParityRosterNewPlayerUsesTheChosenRecordID(t *testing.T) {
	e, seed := oneSessionEnv(t)
	newPlayer := func(name, id string) map[string]any {
		return map[string]any{"source": "new", "name": name, "clubPlayerId": id}
	}
	single := func(op int, name, id string) writetest.Request { return osAdd(e, t, op, newPlayer(name, id)) }
	batch := func(op int, name, id string) writetest.Request {
		return ufBatchOf(e, t, osOtherSubject, osSession9, op, newPlayer(name, id))
	}
	rows := func(t *testing.T, sql string, args ...any) int { t.Helper(); return count(t, e, sql, args...) }
	for _, v := range []struct {
		name string
		req  func(op int, name, id string) writetest.Request
		ok   int
	}{{"single", single, http.StatusCreated}, {"batch", batch, http.StatusOK}} {
		t.Run(v.name+" chosen id", func(t *testing.T) {
			e.Reseed(t, seed, nil)
			for attempt := range 2 { // the second is a retry of the same operation with the same id
				if w := e.Do(v.req(8200, "Nia New", prChosenID)); w.Code != v.ok {
					t.Fatalf("attempt %d: %d %s", attempt, w.Code, w.Body.String())
				}
			}
			if n := rows(t, `SELECT count(*)::int FROM club_players WHERE id = $1 AND club_id = $2 AND display_name = 'Nia New'`, prChosenRow, osOtherClub); n != 1 {
				t.Errorf("%d records with the chosen id, want 1", n)
			}
			if n := rows(t, `SELECT count(*)::int FROM club_players WHERE club_id = $1 AND display_name = 'Nia New'`, osOtherClub); n != 1 {
				t.Errorf("%d records named Nia New, want 1 (the retry made none)", n)
			}
			if n := rows(t, `SELECT count(*)::int FROM session_players WHERE session_id = $1 AND club_player_id = $2`, osSession9, prChosenRow); n != 1 {
				t.Errorf("%d roster rows for the chosen record, want 1", n)
			}
		})
		t.Run(v.name+" id that fails the UUID test", func(t *testing.T) {
			e.Reseed(t, seed, nil)
			if w := e.Do(v.req(8201, "Nim New", prNoHyphenID)); w.Code != v.ok {
				t.Fatalf("%d %s", w.Code, w.Body.String())
			}
			if n := rows(t, `SELECT count(*)::int FROM club_players WHERE id = $1::uuid`, prNoHyphenID); n != 0 {
				t.Errorf("the record took an id that fails the UUID test")
			}
			if n := rows(t, `SELECT count(*)::int FROM club_players WHERE club_id = $1 AND display_name = 'Nim New'`, osOtherClub); n != 1 {
				t.Errorf("%d records named Nim New, want 1", n)
			}
		})
	}
}
